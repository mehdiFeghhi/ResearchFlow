#!/usr/bin/env python3
"""Fetch and verify the pinned Ubuntu security updates for the Hermes image.

Reads ``security-updates.json``, downloads each package over IPv4, verifies the
SHA-256, and extracts it into a rootfs-shaped overlay directory that
``build-oci-image.py --overlay-dir`` consumes. Prints the versions file to pass
with ``--package-versions``.

The manifest is deliberately explicit: a build cannot silently pick up a
different package mirror, version or digest.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import pathlib
import shutil
import subprocess
import sys


def sha256(path: pathlib.Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--manifest", type=pathlib.Path, default=pathlib.Path(__file__).parent / "security-updates.json")
    parser.add_argument("--out", type=pathlib.Path, required=True)
    args = parser.parse_args()

    manifest = json.loads(args.manifest.read_text())
    downloads = args.out / "debs"
    overlay = args.out / "overlay"
    downloads.mkdir(parents=True, exist_ok=True)
    shutil.rmtree(overlay, ignore_errors=True)
    overlay.mkdir(parents=True)

    versions: dict[str, str] = {}
    for entry in manifest["packages"]:
        name = entry["name"]
        deb = downloads / f"{name}_{entry['version']}_amd64.deb"
        if not deb.exists():
            subprocess.run(
                ["curl", "-4", "-sSL", "--retry", "5", "--retry-all-errors", "-o", str(deb), entry["url"]],
                check=True,
            )
        actual = sha256(deb)
        if actual != entry["sha256"]:
            raise SystemExit(f"{name}: sha256 {actual} != pinned {entry['sha256']}")
        extract = args.out / "packages" / name
        shutil.rmtree(extract, ignore_errors=True)
        extract.mkdir(parents=True)
        subprocess.run(["dpkg-deb", "-x", str(deb), str(extract)], check=True)
        # Merge into one rootfs-shaped tree.
        shutil.copytree(extract, overlay, dirs_exist_ok=True, symlinks=True)
        versions[name] = entry["version"]
        print(f"{name} {entry['version']} verified")

    versions_file = args.out / "versions.json"
    versions_file.write_text(json.dumps(versions, indent=2) + "\n")
    print(f"overlay: {overlay}")
    print(f"versions: {versions_file}")


if __name__ == "__main__":
    sys.exit(main())
