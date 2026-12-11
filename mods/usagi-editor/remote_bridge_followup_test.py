import importlib.util
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location('remote_bridge_followup', Path(__file__).with_name('remote_bridge.py'))
BRIDGE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(BRIDGE)


class PostReplacementDiagnosticsTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.target = self.root / 'target'
        self.target.write_bytes(b'old')

    def test_directory_fsync_failure_is_unknown_with_reason(self):
        real_fsync = os.fsync
        def fsync(fd):
            if os.fstat(fd).st_mode & 0o170000 == 0o040000:
                raise OSError('directory fsync failed')
            return real_fsync(fd)
        with patch.object(BRIDGE.os, 'fsync', side_effect=fsync):
            result = BRIDGE.replace_checked(self.target, BRIDGE.digest(b'old'), b'new')
        self.assertEqual(result, {'status': 'unknown', 'reason': 'directory-fsync'})
        self.assertEqual(self.target.read_bytes(), b'new')

    def test_final_verification_mismatch_is_unknown_with_reason(self):
        real_read = BRIDGE.read_target
        calls = 0
        def read_target(*args):
            nonlocal calls
            calls += 1
            result = real_read(*args)
            return (*result[:1], b'not-draft', *result[2:]) if calls == 3 else result
        with patch.object(BRIDGE, 'read_target', side_effect=read_target):
            result = BRIDGE.replace_checked(self.target, BRIDGE.digest(b'old'), b'new')
        self.assertEqual(result, {'status': 'unknown', 'reason': 'final-verification'})


if __name__ == '__main__':
    unittest.main()
