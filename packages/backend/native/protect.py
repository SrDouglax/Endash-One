import ctypes as c
import os
import stat
import sys

libc = c.CDLL(None, use_errno=True)
create, add, restrict = 444, 445, 446
all_access = (1 << 15) - 1
file_access = 1 | 2 | 4 | (1 << 14)
parent_access = 8 | sum(1 << bit for bit in range(6, 13))
read_only = 1 | 4 | 8

class Rule(c.Structure):
    _pack_ = 1
    _fields_ = [('rights', c.c_uint64), ('fd', c.c_int)]

def checked(value):
    if value < 0:
        raise OSError(c.get_errno())
    return value

def grant(policy, path, rights):
    fd = os.open(path, os.O_PATH | os.O_CLOEXEC | os.O_NOFOLLOW)
    try:
        info = os.fstat(fd)
        if stat.S_ISLNK(info.st_mode):
            return
        if not stat.S_ISDIR(info.st_mode):
            rights &= file_access
        if rights:
            rule = Rule(rights, fd)
            checked(libc.syscall(add, policy, 1, c.byref(rule), 0))
    finally:
        os.close(fd)

def allow_except(policy, root, blocked, readonly):
    if root in blocked:
        return
    rights = read_only if any(root == p or root.startswith(p + '/') for p in readonly) else all_access
    prefix = root.rstrip('/') + '/'
    paths = [p for p in blocked + readonly if p.startswith(prefix)]
    if not paths:
        grant(policy, root, rights)
        return
    grant(policy, root, parent_access & rights)
    for entry in os.scandir(root):
        if not entry.is_symlink():
            try:
                allow_except(policy, entry.path, blocked, readonly)
            except FileNotFoundError:
                continue

def protect():
    if libc.syscall(create, 0, 0, 1) < 3:
        raise OSError()
    mask = c.c_uint64(all_access)
    policy = checked(libc.syscall(create, c.byref(mask), c.sizeof(mask), 0))
    blocked = [os.path.realpath(p) for p in sys.argv[3:]]
    allow_except(policy, '/', blocked, [os.path.realpath(sys.argv[2])])
    for path in ['/dev/null', '/dev/zero', '/dev/random', '/dev/urandom']:
        if os.path.exists(path):
            grant(policy, path, file_access)
    checked(libc.prctl(38, 1, 0, 0, 0))
    checked(libc.syscall(restrict, policy, 0))
    os.close(policy)

try:
    protect()
except OSError:
    sys.exit(125)
os.execv('/bin/sh', ['sh', '-c', sys.argv[1]])
