import importlib.util
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('preview', Path(__file__).with_name('preview.py'))
assert spec is not None and spec.loader is not None
preview = importlib.util.module_from_spec(spec)
spec.loader.exec_module(preview)


class PreviewTests(unittest.TestCase):
    def test_cache_collision_never_removes_existing_asset(self):
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as root:
            source = Path(root) / 'source.png'
            subprocess.run(['magick', '-size', '1x1', 'xc:red', str(source)], check=True)
            with patch.object(preview.secrets, 'token_hex', return_value='a' * 32):
                result = preview.create(root, '', str(source))
                asset = Path(root) / result['asset']
                original = asset.read_bytes()
                with self.assertRaises(FileExistsError):
                    preview.create(root, '', str(source))
                self.assertEqual(asset.read_bytes(), original)

    def test_preview_is_removable_under_restrictive_umask(self):
        with tempfile.TemporaryDirectory() as root:
            source = Path(root) / 'source.png'
            subprocess.run(['magick', '-size', '1x1', 'xc:red', str(source)], check=True)
            old = os.umask(0o777)
            try:
                asset = preview.create(root, '', str(source))['asset']
            finally:
                os.umask(old)
            self.assertEqual((Path(root) / asset).stat().st_mode & 0o777, 0o600)
            preview.remove(root, asset)

    def test_decoder_capture_stops_on_excess_output(self):
        with self.assertRaisesRegex(ValueError, 'output exceeds'):
            preview.bounded_decode([sys.executable, '-c', 'import os; os.write(1, b"x" * 1000000)'], b'', 2, 1024)

    def test_decoder_capture_can_drain_and_feed_concurrently(self):
        command = [sys.executable, '-c', 'import sys; sys.stdout.buffer.write(sys.stdin.buffer.read())']
        data = b'x' * 200000
        self.assertEqual(preview.bounded_decode(command, data, 2, len(data)), data)

    def test_decoder_capture_honors_deadline_after_output_closes(self):
        command = [sys.executable, '-c', 'import os,time; os.close(1); time.sleep(10)']
        with self.assertRaises(subprocess.TimeoutExpired):
            preview.bounded_decode(command, b'', 0.2, 1024)

    def test_invalid_decoder_output_does_not_leave_cache(self):
        from unittest.mock import patch
        with tempfile.TemporaryDirectory(prefix='usagi-%[literal]-') as root:
            source = Path(root) / 'source.png'
            source.write_bytes(b'\x89PNG\r\n\x1a\n')
            with patch.object(preview, 'bounded_decode', return_value=b'not a PNG') as run:
                with self.assertRaisesRegex(ValueError, 'invalid PNG'):
                    preview.create(root, '', str(source))
                self.assertEqual(run.call_args.args[0][-1], 'PNG:-')
            self.assertEqual(list(Path(root).iterdir()), [source])

    def test_cli_rejects_missing_and_extra_arguments_as_json(self):
        for args in ([], ['read'], ['read', '/x', 'extra'], ['remove'], ['remove', 'home', 'asset', 'extra']):
            with self.subTest(args=args):
                result = preview.main(args)
                self.assertEqual(set(result), {'error'})

    def test_additional_raster_formats_render_as_a_single_png(self):
        with tempfile.TemporaryDirectory() as root:
            for fmt in ('WEBP', 'GIF', 'BMP', 'TIFF', 'ICO'):
                with self.subTest(format=fmt):
                    source = Path(root) / 'misleading.png'
                    frames = ['xc:red', 'xc:blue'] if fmt in ('WEBP', 'GIF', 'TIFF') else ['xc:red']
                    subprocess.run(['magick', '-size', '64x48', *frames, f'{fmt}:{source}'], check=True)
                    original = source.read_bytes()
                    result = preview.create(root, '', str(source))
                    asset = Path(root) / result['asset']
                    self.assertEqual(result['format'], fmt)
                    self.assertEqual((result['width'], result['height']), (64, 48))
                    red, blue = map(float, subprocess.check_output([
                        'magick', str(asset), '-format', '%[fx:p{10,10}.r] %[fx:p{10,10}.b]', 'info:'
                    ]).split())
                    self.assertGreater(red, .9)
                    self.assertLess(blue, .1)
                    self.assertEqual(list(asset.parent.iterdir()), [asset])
                    self.assertEqual(source.read_bytes(), original)
                    preview.remove(root, result['asset'])

    def test_png_and_jpeg_produce_private_png_assets_and_remove_them(self):
        with tempfile.TemporaryDirectory() as root:
            for fmt in ('PNG', 'JPEG'):
                source = Path(root) / f'photo with spaces.{fmt.lower()}'
                subprocess.run(['magick', '-size', '64x48', 'xc:red', f'{fmt}:{source}'], check=True)
                original = source.read_bytes()
                result = preview.create(root, '', str(source))
                asset = Path(root) / result['asset']
                self.assertEqual(result['format'], fmt)
                self.assertEqual((result['width'], result['height']), (64, 48))
                self.assertEqual(asset.read_bytes()[:8], b'\x89PNG\r\n\x1a\n')
                self.assertEqual(asset.parent.stat().st_mode & 0o777, 0o700)
                self.assertEqual(source.read_bytes(), original)
                preview.remove(root, result['asset'])
                self.assertFalse(asset.parent.exists())

    def test_rejects_malformed_remote_json_and_non_object_payload(self):
        from unittest.mock import patch
        for payload in (b'{', b'[]', b'{"data": 3}', b'{"data": "%%%"}'):
            with self.subTest(payload=payload), patch.object(preview.subprocess, 'run', return_value=type('Result', (), {'returncode': 0, 'stdout': payload})()):
                with self.assertRaises(ValueError):
                    preview.fetch('machine', '/image.png')

    def test_reports_valid_remote_reader_error(self):
        from unittest.mock import patch
        response = subprocess.CompletedProcess([], 0, stdout=b'{"error":"Image exceeds the 4 MiB preview limit."}')
        with patch.object(preview.subprocess, 'run', return_value=response):
            with self.assertRaisesRegex(ValueError, '4 MiB'):
                preview.fetch('machine', '/image.png')

    def test_local_preview_accepts_an_image_over_the_remote_limit(self):
        with tempfile.TemporaryDirectory() as root:
            source = Path(root) / 'large.bmp'
            subprocess.run(['magick', '-size', '1600x1000', 'xc:red', '-type', 'TrueColor', f'BMP3:{source}'], check=True)
            self.assertGreater(source.stat().st_size, 4 * 1024 * 1024)
            result = preview.create(root, '', str(source))
            self.assertEqual((result['width'], result['height']), (1600, 1000))
            self.assertEqual((Path(root) / result['asset']).read_bytes()[:8], b'\x89PNG\r\n\x1a\n')

    def test_local_and_remote_reader_report_their_own_input_limits(self):
        with tempfile.TemporaryDirectory() as root:
            source = Path(root) / 'large.bmp'
            with source.open('wb') as stream:
                stream.truncate(4 * 1024 * 1024 + 1)
            self.assertIn('4 MiB', preview.main(['read', str(source)])['error'])
            with source.open('wb') as stream:
                stream.truncate(32 * 1024 * 1024 + 1)
            self.assertIn('32 MiB', preview.main(['create', root, '', str(source)])['error'])

    def test_rejects_non_images_and_nonregular_files(self):
        with tempfile.TemporaryDirectory() as root:
            p = Path(root) / 'bad.png'
            p.write_bytes(b'<svg/>')
            with self.assertRaisesRegex(ValueError, 'supported raster'):
                preview.create(root, '', str(p))
            p.write_bytes(b'\x89PNG\r\n\x1a\n')
            with self.assertRaisesRegex(ValueError, 'decode'):
                preview.create(root, '', str(p))
            p.unlink()
            os.mkfifo(p)
            with self.assertRaisesRegex(ValueError, 'regular'):
                preview.create(root, '', str(p))
            with self.assertRaises(ValueError):
                preview.remove(root, '../bad.png')
            self.assertEqual(list(Path(root).iterdir()), [p])

    def test_4k_raster_decodes_with_bounded_budget_and_valid_png_dimensions(self):
        with tempfile.TemporaryDirectory() as root:
            source = Path(root) / 'wide.png'
            subprocess.run(['magick', '-size', '3840x2160', 'xc:red', f'PNG:{source}'], check=True)
            result = preview.create(root, '', str(source))
            asset = Path(root) / result['asset']
            self.assertEqual((result['width'], result['height']), (1600, 900))
            self.assertEqual(asset.read_bytes()[:8], b'\x89PNG\r\n\x1a\n')
            preview.remove(root, result['asset'])


if __name__ == '__main__':
    unittest.main()
