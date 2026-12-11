#!/usr/bin/env python3
"""Download and verify the pinned Hermes source archive for the image build."""
from __future__ import annotations

import hashlib
import os
import pathlib
import tarfile
import urllib.request

URL = os.environ["HERMES_SOURCE_URL"]
EXPECTED = os.environ.get("HERMES_SOURCE_SHA256", "")
DEST = pathlib.Path("/opt/hermes")
ARCHIVE = pathlib.Path("/tmp/hermes-src.tar.gz")


def main() -> None:
    last: Exception | None = None
    for _attempt in range(4):
        try:
            with urllib.request.urlopen(URL, timeout=600) as response:
                ARCHIVE.write_bytes(response.read())
            break
        except Exception as exc:  # pragma: no cover - retry path
            last = exc
    else:
        raise SystemExit(f"source download failed: {last}")

    if EXPECTED:
        actual = hashlib.sha256(ARCHIVE.read_bytes()).hexdigest()
        if actual != EXPECTED:
            raise SystemExit(f"source checksum mismatch: {actual} != {EXPECTED}")

    DEST.mkdir(parents=True, exist_ok=True)
    with tarfile.open(ARCHIVE, "r:gz") as tar:
        members = tar.getmembers()
        if not members:
            raise SystemExit("empty source archive")
        top = members[0].name.split("/")[0]
        for member in members:
            parts = pathlib.PurePosixPath(member.name).parts
            if not parts or parts[0] != top:
                raise SystemExit(f"unexpected archive member: {member.name}")
        tar.extractall(DEST, filter="data")

    staging = DEST / top
    if staging.is_dir():
        for child in staging.iterdir():
            child.rename(DEST / child.name)
        staging.rmdir()
    ARCHIVE.unlink()


if __name__ == "__main__":
    main()
