import base64
import fcntl
import hashlib
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import unittest

BRIDGE = Path(__file__).with_name('remote_bridge.py')


def worker(path, expected, data):
    request = {'path': str(path), 'expected': hashlib.sha256(expected).hexdigest(),
               'data': base64.b64encode(data).decode('ascii')}
    p = subprocess.run([sys.executable, BRIDGE, 'worker'], input=json.dumps(request),
                       capture_output=True, text=True, check=True, timeout=5)
    return json.loads(p.stdout)


class RemoteBridgeTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix='usagi-save-test-')
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.file = self.root / 'file with spaces; not a command.txt'
        self.baseline = '\ufeffOne\r\n'.encode()
        self.file.write_bytes(self.baseline)

    def test_save_preserves_bytes_and_mode_and_leaves_no_temporary_file(self):
        self.file.chmod(0o751)
        draft = '\ufeffTwo 🐇\r\n'.encode()
        self.assertEqual(worker(self.file, self.baseline, draft)['status'], 'ok')
        self.assertEqual(self.file.read_bytes(), draft)
        self.assertEqual(stat.S_IMODE(self.file.stat().st_mode), 0o751)
        self.assertEqual(list(self.root.iterdir()), [self.file])

    def test_changed_and_deleted_files_are_not_replaced_or_created(self):
        self.file.write_bytes(b'agent edit')
        self.assertEqual(worker(self.file, self.baseline, b'draft')['status'], 'conflict')
        self.assertEqual(self.file.read_bytes(), b'agent edit')
        self.file.unlink()
        self.assertEqual(worker(self.file, self.baseline, b'draft')['status'], 'conflict')
        self.assertFalse(self.file.exists())

    def test_declines_symlinks_and_hardlinks(self):
        symlink = self.root / 'symlink'
        symlink.symlink_to(self.file)
        self.assertEqual(worker(symlink, self.baseline, b'draft')['status'], 'refused')
        self.assertTrue(symlink.is_symlink())
        (self.root / 'hardlink').hardlink_to(self.file)
        self.assertEqual(worker(self.file, self.baseline, b'draft')['status'], 'refused')
        self.assertEqual(self.file.read_bytes(), self.baseline)

    def test_rejects_oversized_or_binary_draft_without_touching_disk(self):
        for draft in [b'x' * (1024 * 1024 + 1), b'a\x00b', b'\xff']:
            self.assertEqual(worker(self.file, self.baseline, draft)['status'], 'refused')
            self.assertEqual(self.file.read_bytes(), self.baseline)

    def test_staging_is_private_and_cleanup_refuses_invalid_locations(self):
        call = lambda *args: subprocess.run([sys.executable, BRIDGE, *args], capture_output=True,
                                            text=True, check=True, timeout=5)
        name = json.loads(call('prepare', self.root).stdout)['stage']
        stage = self.root / name
        self.assertEqual(stat.S_IMODE(stage.stat().st_mode), 0o700)
        (stage / 'snapshot').write_bytes(self.baseline)
        (stage / 'draft').write_bytes(b'test')
        self.assertEqual(json.loads(call('cleanup', self.root, name).stdout)['status'], 'ok')
        self.assertFalse(stage.exists())
        self.assertEqual(json.loads(call('cleanup', self.root, '..').stdout)['status'], 'refused')
        self.assertEqual(self.file.read_bytes(), self.baseline)

    def test_new_staging_is_private_under_restrictive_umask(self):
        result = subprocess.run([sys.executable, BRIDGE, 'prepare', str(self.root)],
                                capture_output=True, text=True, check=True, timeout=5,
                                preexec_fn=lambda: os.umask(0o777))
        name = json.loads(result.stdout)['stage']
        self.assertEqual(stat.S_IMODE((self.root / name).stat().st_mode), 0o700)

    def test_a_concurrent_usagi_save_holding_the_directory_lock_is_refused(self):
        fd = os.open(self.root, os.O_RDONLY | os.O_DIRECTORY)
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            self.assertEqual(worker(self.file, self.baseline, b'draft')['status'], 'refused')
            self.assertEqual(self.file.read_bytes(), self.baseline)
        finally:
            os.close(fd)
        self.assertEqual(worker(self.file, self.baseline, b'draft')['status'], 'ok')


if __name__ == '__main__':
    unittest.main()
