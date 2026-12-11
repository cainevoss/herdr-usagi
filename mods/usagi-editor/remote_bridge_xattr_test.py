import errno
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location('remote_bridge', Path(__file__).with_name('remote_bridge.py'))
BRIDGE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(BRIDGE)


class MetadataInspectionTests(unittest.TestCase):
    def inspect(self, names, values=None, error=None):
        values = values or {}
        def listing(fd):
            if error:
                raise error
            return names
        with patch.object(BRIDGE.os, 'listxattr', side_effect=listing), \
             patch.object(BRIDGE.os, 'getxattr', side_effect=lambda fd, key: values[key]):
            return BRIDGE.supported_metadata(123)

    def test_matching_selinux_label_is_read_from_fd(self):
        self.assertEqual(self.inspect(['security.selinux'], {'security.selinux': b'label'}),
                         {'security.selinux': b'label'})

    def test_no_xattrs_is_supported(self):
        self.assertEqual(self.inspect([]), {})

    def test_inherited_acl_is_refused(self):
        with self.assertRaises(BRIDGE.Refused):
            self.inspect(['system.posix_acl_access'])

    def test_unsupported_filesystem_means_no_xattrs(self):
        self.assertEqual(self.inspect([], error=OSError(errno.EOPNOTSUPP, 'unsupported')), {})

    def test_non_unsupported_inspection_error_fails_closed(self):
        with self.assertRaises(BRIDGE.Refused):
            self.inspect([], error=OSError(errno.EIO, 'inspection failed'))


if __name__ == '__main__':
    unittest.main()
