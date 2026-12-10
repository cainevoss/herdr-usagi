"""Render bounded raster previews into Herdr's local asset root."""
import base64
import json
import os
from pathlib import Path
import re
import secrets
import selectors
import stat
import subprocess
import sys
import time


MIB = 1024 * 1024
LOCAL_LIMIT = 32 * MIB
# Remote input is returned as base64 JSON within Herdr Core's stdout budget.
REMOTE_LIMIT = 4 * MIB
ASSET = re.compile(r'\.usagi-preview-(?:[a-z0-9_]{8}|[0-9a-f]{32})/image\.png')


def read_image(path, limit):
    if not os.path.isabs(path):
        raise ValueError('An absolute image path is required.')
    too_large = f'Image exceeds the {limit // MIB} MiB preview limit.'
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as stream:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode):
            raise ValueError('Only regular image files can be previewed.')
        if info.st_size > limit:
            raise ValueError(too_large)
        data = stream.read(limit + 1)
    if len(data) > limit:
        raise ValueError(too_large)
    return data


def fetch(machine, path):
    if not machine:
        return read_image(path, LOCAL_LIMIT)
    # Run only the bounded reader on the source machine; decode locally.
    code = Path(__file__).read_text(encoding='utf-8')
    result = subprocess.run(['hc', 'exec', '--on=' + machine, '--timeout', '7',
                             'python3', '-c', code, 'read', path],
                            capture_output=True, timeout=9, check=False)
    if result.returncode != 0:
        raise ValueError('Could not read the remote image.')
    try:
        report = json.loads(result.stdout)
    except ValueError as error:
        raise ValueError('Invalid remote image response.') from error
    if not isinstance(report, dict):
        raise ValueError('Invalid remote image response.')
    if 'error' in report:
        if isinstance(report['error'], str):
            raise ValueError(report['error'])
        raise ValueError('Invalid remote image response.')
    encoded = report.get('data')
    if not isinstance(encoded, str):
        raise ValueError('Invalid remote image response.')
    try:
        data = base64.b64decode(encoded, validate=True)
    except ValueError as error:
        raise ValueError('Invalid remote image response.') from error
    if len(data) > REMOTE_LIMIT:
        raise ValueError(f'Image exceeds the {REMOTE_LIMIT // MIB} MiB preview limit.')
    return data


def bounded_decode(args, data, timeout, limit):
    deadline = time.monotonic() + timeout
    output = bytearray()
    remaining_input = memoryview(data)
    with subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, bufsize=0) as process:
        assert process.stdin is not None and process.stdout is not None
        try:
            with selectors.DefaultSelector() as io:
                for stream, mode in ((process.stdin, selectors.EVENT_WRITE), (process.stdout, selectors.EVENT_READ)):
                    os.set_blocking(stream.fileno(), False)
                    io.register(stream, mode)
                while io.get_map():
                    remaining = deadline - time.monotonic()
                    if remaining <= 0 or not (events := io.select(remaining)):
                        raise subprocess.TimeoutExpired(args, timeout)
                    for key, mode in events:
                        stream = process.stdin if mode == selectors.EVENT_WRITE else process.stdout
                        try:
                            if mode == selectors.EVENT_WRITE:
                                if remaining_input:
                                    remaining_input = remaining_input[os.write(key.fd, remaining_input[:65536]):]
                                if remaining_input:
                                    continue
                            else:
                                chunk = os.read(key.fd, min(65536, limit + 1 - len(output)))
                                if chunk:
                                    output.extend(chunk)
                                    if len(output) > limit:
                                        raise ValueError('Image decoder output exceeds the preview limit.')
                                    continue
                        except BlockingIOError:
                            continue
                        except BrokenPipeError:
                            pass
                        io.unregister(stream)
                        stream.close()
            if process.wait(timeout=max(0, deadline - time.monotonic())) != 0:
                raise ValueError('Could not decode image within the preview limits.')
        finally:
            if process.poll() is None:
                process.kill()
    return output


def create(home, machine, path):
    data = fetch(machine, path)
    if data.startswith(b'\x89PNG\r\n\x1a\n'):
        fmt = 'PNG'
    elif data.startswith(b'\xff\xd8\xff'):
        fmt = 'JPEG'
    elif data.startswith(b'RIFF') and data[8:12] == b'WEBP':
        fmt = 'WEBP'
    elif data.startswith((b'GIF87a', b'GIF89a')):
        fmt = 'GIF'
    elif data.startswith(b'BM'):
        fmt = 'BMP'
    elif data.startswith((b'II*\0', b'MM\0*', b'II+\0', b'MM\0+')):
        fmt = 'TIFF'
    elif data.startswith(b'\0\0\1\0'):
        fmt = 'ICO'
    else:
        raise ValueError('Preview requires a supported raster image.')
    directory = None
    try:
        try:
            output = bounded_decode(['magick', '-limit', 'width', '8192', '-limit', 'height', '8192',
                              '-limit', 'memory', '512MiB', '-limit', 'map', '0', '-limit', 'disk', '0',
                              '-limit', 'thread', '2', f'{fmt}:-[0]', '-delete', '1--1', '-auto-orient', '-strip',
                              '-thumbnail', '1600x1600>', '-depth', '8', 'PNG:-'], data, 8, 16 * 1024 * 1024)
        except FileNotFoundError as error:
            raise ValueError('Image preview requires ImageMagick (magick).') from error

        if (len(output) < 24 or output[:8] != b'\x89PNG\r\n\x1a\n' or output[12:16] != b'IHDR'):
            raise ValueError('Image decoder returned an invalid PNG.')
        width = int.from_bytes(output[16:20], 'big')
        height = int.from_bytes(output[20:24], 'big')
        if not (0 < width <= 1600 and 0 < height <= 1600):
            raise ValueError('Image decoder returned invalid PNG dimensions.')
        candidate = Path(home) / ('.usagi-preview-' + secrets.token_hex(16))
        candidate.mkdir(mode=0o700)
        directory = candidate
        directory.chmod(0o700)
        asset = directory / 'image.png'
        fd = os.open(asset, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, 'wb') as stream:
            os.fchmod(stream.fileno(), 0o600)
            stream.write(output)
        return {'asset': f'{directory.name}/image.png', 'format': fmt,
                'width': width, 'height': height}
    except BaseException:
        if directory is not None:
            asset = directory / 'image.png'
            asset.unlink(missing_ok=True)
            directory.rmdir()
        raise


def remove(home, asset):
    if not ASSET.fullmatch(asset):
        raise ValueError('Invalid preview cache reference.')
    path = Path(home) / asset
    try:
        info = path.parent.lstat()
    except FileNotFoundError:
        return
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.geteuid() or stat.S_IMODE(info.st_mode) != 0o700:
        raise ValueError('Invalid preview directory.')
    path.unlink(missing_ok=True)
    path.parent.rmdir()


def main(args):
    try:
        if not args:
            raise ValueError('Invalid preview operation.')
        expected = {'read': 2, 'create': 4, 'remove': 3}
        if args[0] not in expected or len(args) != expected[args[0]]:
            raise ValueError('Invalid preview arguments.')
        if args[0] == 'read':
            return {'data': base64.b64encode(read_image(args[1], REMOTE_LIMIT)).decode('ascii')}
        if args[0] == 'create':
            return create(*args[1:])
        if args[0] == 'remove':
            remove(*args[1:])
            return {'ok': True}
        raise ValueError('Invalid preview operation.')
    except (OSError, ValueError, subprocess.TimeoutExpired) as error:
        return {'error': str(error)}


if __name__ == '__main__':
    print(json.dumps(main(sys.argv[1:])))
