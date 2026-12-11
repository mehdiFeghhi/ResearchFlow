#!/usr/bin/env python3
"""Create the non-root Hermes identity without shadow-utils in the slim image."""
from __future__ import annotations

import errno
import os
import pathlib

UID = 10001
GID = 10001
HOME = pathlib.Path("/home/hermes")


def append_if_missing(path: str, marker: str, line: str) -> None:
    text = pathlib.Path(path).read_text()
    if marker not in text.split(":"):
        with open(path, "a", encoding="utf-8") as handle:
            handle.write(line)


def chown(path: str) -> None:
    # A normal rootful build can set this. The unprivileged Buildah chroot used
    # for M9-A.1 validation maps only UID 0, so EINVAL is expected there; the
    # exported rootfs is later run through a UID-mapped namespace owned by the
    # sandbox user.
    try:
        os.chown(path, UID, GID)
    except OSError as exc:
        if exc.errno not in (errno.EINVAL, errno.EPERM):
            raise


def main() -> None:
    append_if_missing("/etc/group", "hermes", "hermes:x:10001:\n")
    append_if_missing("/etc/passwd", "hermes", "hermes:x:10001:10001::/home/hermes:/bin/sh\n")
    HOME.mkdir(parents=True, exist_ok=True)
    (HOME / ".hermes" / "plugins").mkdir(parents=True, exist_ok=True)
    for root, dirs, files in os.walk(HOME):
        chown(root)
        for name in dirs:
            chown(os.path.join(root, name))
        for name in files:
            chown(os.path.join(root, name))


if __name__ == "__main__":
    main()
