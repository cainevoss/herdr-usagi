"""Usagi's Linux remote save worker and local stdin bridge. Standard library only."""
import base64
import errno
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import stat
import subprocess
import sys


LIMIT = 1024 * 1024
STAGE = re.compile(r'\.usagi-save-(?:[a-z0-9_]{8}|[0-9a-f]{32})')


class Refused(Exception):
    pass


class Conflict(Exception):
    pass


def digest(data):
    return hashlib.sha256(data).hexdigest()


def validate_text(data):
    if len(data) > LIMIT or b'\0' in data:
        raise Refused('Only UTF-8 text up to 1 MiB can be saved.')
    try:
        data.decode('utf-8')
    except UnicodeDecodeError as error:
        raise Refused('Only UTF-8 text can be saved.') from error
    return data


def fingerprint(info):
    return (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns,
            info.st_mode, info.st_uid, info.st_gid, info.st_nlink)


def extended_attributes(fd):
    """Return xattrs, refusing when the host/filesystem cannot establish them."""
    if not hasattr(os, 'listxattr'):
        raise Refused('This host cannot safely inspect file metadata.')
    try:
        return os.listxattr(fd)
    except OSError as error:
        unsupported = {errno.ENOTSUP, errno.EOPNOTSUPP}
        if error.errno in unsupported:
            # ENOTSUP means this filesystem does not implement xattrs; other
            # errors (including API/permission failures) leave metadata unknown.
            return []
        raise Refused('Could not safely inspect file metadata.') from error


def supported_metadata(fd):
    """Inspect and return the only supported xattr state: SELinux or none."""
    labels = {}
    for attr in extended_attributes(fd):
        if attr != 'security.selinux':
            raise Refused('Files with unsupported extended attributes are not supported.')
        try:
            if not hasattr(os, 'getxattr'):
                raise Refused('This host cannot safely inspect the SELinux label.')
            labels[attr] = os.getxattr(fd, attr)
        except Refused:
            raise
        except OSError as error:
            raise Refused('Could not safely inspect the SELinux label.') from error
    return labels


def read_target(dir_fd, name):
    attrs = os.stat(name, dir_fd=dir_fd, follow_symlinks=False)
    if not stat.S_ISREG(attrs.st_mode) or attrs.st_nlink != 1:
        raise Refused('Save requires a regular file with one link.')
    fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=dir_fd)
    with os.fdopen(fd, 'rb') as current:
        before = os.fstat(fd)
        if fingerprint(before) != fingerprint(attrs):
            raise Conflict('The target changed while it was opened.')
        if before.st_uid != os.geteuid() or not before.st_mode & stat.S_IWUSR:
            raise Refused('Save requires a file you own and can write.')
        labels = supported_metadata(fd)
        if before.st_mode & (stat.S_ISUID | stat.S_ISGID | stat.S_ISVTX):
            raise Refused('Files with special mode bits or extended attributes are not supported.')
        data = current.read(LIMIT + 1)
        if fingerprint(os.fstat(fd)) != fingerprint(before):
            raise Conflict('The file changed while it was read.')
    return before, validate_text(data), labels


def replace_checked(path, expected, draft):
    path = Path(path)
    if not path.is_absolute() or not path.name:
        raise Refused('Save requires an absolute file path.')
    try:
        if path.resolve(strict=True) != path:
            raise Refused('Saving through a symlink is not supported.')
        dir_fd = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    except FileNotFoundError as error:
        raise Conflict('The remote file was removed or moved.') from error
    temp = None
    replaced = False
    try:
        try:
            fcntl.flock(dir_fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as error:
            raise Refused('Another Usagi save is active in this folder. Try again when it finishes.') from error
        original, content, labels = read_target(dir_fd, path.name)
        if digest(content) != expected:
            raise Conflict('The remote file changed outside Usagi.')
        name = '.usagi-write-' + secrets.token_hex(16)
        fd = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
                     0o600, dir_fd=dir_fd)
        temp = name
        with os.fdopen(fd, 'wb') as output:
            output.write(draft)
            # Never mutate xattrs: inherited ACLs or differing labels refuse.
            if supported_metadata(fd) != labels:
                raise Refused('The staged file metadata does not match the target.')
            if os.fstat(fd).st_gid != original.st_gid:
                os.fchown(fd, -1, original.st_gid)
            os.fchmod(fd, stat.S_IMODE(original.st_mode))
            output.flush()
            os.fsync(fd)
        # Recheck immediately before rename. This is not a filesystem CAS against
        # an unrelated writer racing the final check-to-rename interval.
        current, current_text, current_labels = read_target(dir_fd, path.name)
        if (fingerprint(current) != fingerprint(original) or digest(current_text) != expected
                or current_labels != labels
                or not os.path.samestat(os.fstat(dir_fd), os.stat(path.parent, follow_symlinks=False))):
            raise Conflict('The remote file or its folder changed while saving.')
        os.replace(temp, path.name, src_dir_fd=dir_fd, dst_dir_fd=dir_fd)
        temp = None
        replaced = True
        try:
            os.fsync(dir_fd)
        except OSError:
            # Replacement happened; do not claim success or suppress durability failure.
            return {'status': 'unknown', 'reason': 'directory-fsync'}
        try:
            _, saved, saved_labels = read_target(dir_fd, path.name)
        except (OSError, Conflict, Refused):
            return {'status': 'unknown', 'reason': 'final-verification'}
        if (saved != draft or saved_labels != labels
                or not os.path.samestat(os.fstat(dir_fd), os.stat(path.parent, follow_symlinks=False))):
            return {'status': 'unknown', 'reason': 'final-verification'}
        return {'status': 'ok'}
    except (OSError, Conflict, Refused) as error:
        if replaced:
            return {'status': 'unknown'}
        if isinstance(error, FileNotFoundError):
            raise Conflict('The remote file was removed or moved.') from error
        raise
    finally:
        try:
            if temp:
                try:
                    os.unlink(temp, dir_fd=dir_fd)
                except FileNotFoundError:
                    pass
        finally:
            os.close(dir_fd)


def worker():
    raw = sys.stdin.buffer.read(2 * LIMIT + 1)
    if len(raw) > 2 * LIMIT:
        raise Refused('Request is too large.')
    try:
        request = json.loads(raw)
        path, expected, encoded = (request[k] for k in ('path', 'expected', 'data'))
        if not isinstance(path, str) or not re.fullmatch(r'[0-9a-f]{64}', expected):
            raise ValueError
        draft = validate_text(base64.b64decode(encoded, validate=True))
    except (ValueError, KeyError, TypeError) as error:
        raise Refused('Invalid remote save request.') from error
    return replace_checked(path, expected, draft)


def stage_path(home, name):
    if not STAGE.fullmatch(name):
        raise Refused('Invalid private staging directory.')
    path = Path(home) / name
    try:
        info = path.lstat()
    except FileNotFoundError:
        return None
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.geteuid() or stat.S_IMODE(info.st_mode) != 0o700:
        raise Refused('Local save staging is not private.')
    return path


def cleanup(home, name):
    stage = stage_path(home, name)
    if stage is not None:
        for file in ('snapshot', 'draft'):
            (stage / file).unlink(missing_ok=True)
        stage.rmdir()
    return {'status': 'ok'}


def read_stage(path):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as stream:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise Refused('Invalid staged file.')
        return validate_text(stream.read(LIMIT + 1))


def forward(home, name, machine, path):
    if not machine or not path.startswith('/'):
        raise Refused('Remote save requires a named machine and absolute path.')
    stage = stage_path(home, name)
    if stage is None:
        raise Refused('Save staging was removed before sending the draft.')
    try:
        expected = digest(read_stage(stage / 'snapshot'))
        draft = read_stage(stage / 'draft')
    finally:
        cleanup(home, name)
    request = json.dumps({'path': path, 'expected': expected,
                          'data': base64.b64encode(draft).decode('ascii')}).encode()
    # Only fixed worker source is in argv. Path and both content proofs travel on stdin.
    source = Path(__file__).read_text(encoding='utf-8')
    try:
        result = subprocess.run(['hc', 'exec', '--on=' + machine, '--timeout', '10', '-i',
                                 'python3', '-c', source, 'worker'],
                                input=request, capture_output=True, timeout=13, check=False)
        ack = json.loads(result.stdout) if result.returncode == 0 else None
        if isinstance(ack, dict) and ack.get('status') in ('ok', 'refused', 'conflict', 'unknown'):
            return ack
        return {'status': 'unknown', 'reason': 'transport-exit' if result.returncode else 'invalid-ack'}
    except subprocess.TimeoutExpired:
        return {'status': 'unknown', 'reason': 'timeout'}
    except ValueError:
        return {'status': 'unknown', 'reason': 'invalid-ack'}


def main(argv):
    try:
        if argv == ['worker']:
            return worker()
        if len(argv) == 2 and argv[0] == 'prepare':
            stage = Path(argv[1]) / ('.usagi-save-' + secrets.token_hex(16))
            stage.mkdir(mode=0o700)
            # mkdir succeeded for this unpredictable exclusive name, so this
            # process owns the new directory; normalize away restrictive umask.
            stage.chmod(0o700)
            return {'status': 'ok', 'stage': stage.name}
        if len(argv) == 3 and argv[0] == 'cleanup':
            return cleanup(*argv[1:])
        if len(argv) == 5 and argv[0] == 'save':
            return forward(*argv[1:])
        raise Refused('Invalid save operation.')
    except Conflict as error:
        return {'status': 'conflict', 'message': str(error)}
    except (Refused, OSError, RuntimeError, ValueError) as error:
        return {'status': 'refused', 'message': str(error)}


if __name__ == '__main__':
    print(json.dumps(main(sys.argv[1:])))
