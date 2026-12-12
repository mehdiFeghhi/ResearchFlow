#!/usr/bin/env python3
"""Build a reproducible, minimal OCI image for the pinned Hermes runtime.

The build is offline and uses the already verified inputs:

* the pinned Hermes v1.0.0 source tree (git blob SHAs verified by M9-B.3),
* the locked Python 3.14 virtual environment built from ``uv.lock``,
* the ResearchFlow Hermes plugin,
* a minimal glibc/libssl closure, BusyBox, and the sandbox helpers.

It writes an OCI image layout plus an OCI archive and prints the immutable
manifest digest. The image layer is the exact tree that the runtime executes:
``extract-runtime-rootfs`` (below) unpacks the layer for ``crun`` and verifies
the digest first.

This script does not pull from a registry and does not need a container
runtime. It is deliberately explicit so the build can be audited and repeated.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import pathlib
import shutil
import stat
import subprocess
import sys
import tarfile

IMAGE_NAME = "researchflow/hermes-agent"
HERMES_COMMIT = "2e0157dd930767521e3f9ed1a7f61a7b59a0576d"
HERMES_TAG = "v1.0.0"
PLUGIN_VERSION = "1.1.0"
PYTHON_VERSION = "3.14.0"
SANDBOX_UID = 10001

BUSYBOX_APPLETS = [
    "sh", "ls", "cat", "cp", "mv", "rm", "mkdir", "rmdir", "ln", "chmod",
    "chown", "sleep", "date", "env", "id", "ps", "grep", "sed", "awk",
    "head", "tail", "wc", "sort", "uniq", "tr", "cut", "find", "xargs",
    "true", "false", "test", "printf", "echo", "tee", "touch", "stat",
    "readlink", "dirname", "basename", "mktemp", "seq", "timeout",
]

EXTRA_LIBS = [
    "libnss_files.so.2",
    "libnss_dns.so.2",
    "libnss_compat.so.2",
    "libgcc_s.so.1",
    "libstdc++.so.6",
]


def sha256_file(path: pathlib.Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def run(command: list[str], **kwargs) -> subprocess.CompletedProcess:
    return subprocess.run(command, check=True, text=True, **kwargs)


def copy_tree(source: pathlib.Path, target: pathlib.Path, skip: set[str] | None = None) -> None:
    skip = skip or set()

    def ignore(directory: str, names: list[str]) -> set[str]:
        ignored = {name for name in names if name in skip}
        if "__pycache__" in names:
            ignored.add("__pycache__")
        return ignored

    shutil.copytree(source, target, symlinks=True, ignore=ignore)


def ldd_closure(binaries: list[pathlib.Path]) -> set[str]:
    libs: set[str] = set()
    for binary in binaries:
        result = subprocess.run(["ldd", str(binary)], capture_output=True, text=True)
        for line in result.stdout.splitlines():
            line = line.strip()
            if "=> /" in line:
                libs.add(line.split("=> ", 1)[1].split(" (", 1)[0])
            elif line.startswith("/lib/") or line.startswith("/lib64/"):
                libs.add(line.split(" (", 1)[0])
    return libs


def build_helpers(source_dir: pathlib.Path, root: pathlib.Path) -> None:
    bin_dir = root / "usr/local/bin"
    bin_dir.mkdir(parents=True, exist_ok=True)
    for name in ("netup", "capsdrop", "sandbox-probe"):
        run([
            "gcc", "-static", "-O2", "-Wall", "-o", str(bin_dir / name),
            str(source_dir / f"{name}.c"),
        ])
        kind = run(["file", str(bin_dir / name)], capture_output=True).stdout
        if "statically linked" not in kind:
            raise SystemExit(f"{name} is not statically linked: {kind}")
    for name in ("socket-bridge.py", "hermes-entrypoint.sh"):
        shutil.copy2(source_dir / name, bin_dir / name)
        (bin_dir / name).chmod(0o755)


def build_rootfs(args: argparse.Namespace) -> pathlib.Path:
    root = args.out / "rootfs"
    if root.exists():
        shutil.rmtree(root)
    root.mkdir(parents=True)

    print("copying Python", flush=True)
    copy_tree(args.python, root / "opt/python")

    print("copying Hermes source", flush=True)
    copy_tree(args.source, root / "opt/hermes", skip={".venv", ".git"})

    print("copying virtual environment", flush=True)
    copy_tree(args.source / ".venv", root / "opt/hermes/.venv")

    print("copying plugin", flush=True)
    copy_tree(args.plugin, root / "opt/researchflow/hermes-plugin")

    # The venv is relocatable once the interpreter symlink, pyvenv.cfg and the
    # editable-install mapping point at the image paths.
    venv = root / "opt/hermes/.venv"
    python = root / "opt/python/bin/python3.14"
    for name in ("python", "python3", "python3.14"):
        link = venv / "bin" / name
        if link.is_symlink() or link.exists():
            link.unlink()
    (venv / "bin/python").symlink_to("/opt/python/bin/python3.14")
    (venv / "bin/python3").symlink_to("python")
    (venv / "bin/python3.14").symlink_to("python")
    if not python.exists():
        raise SystemExit(f"missing interpreter: {python}")

    config = venv / "pyvenv.cfg"
    text = config.read_text()
    lines = []
    for line in text.splitlines():
        if line.startswith("home ="):
            lines.append("home = /opt/python/bin")
        else:
            lines.append(line)
    config.write_text("\n".join(lines) + "\n")

    old_shebang_prefixes = (
        f"#!{args.source}/.venv/bin/python",
        f"#!{args.python}/bin/python",
    )
    for script in (venv / "bin").iterdir():
        if not script.is_file() or script.is_symlink():
            continue
        try:
            content = script.read_text()
        except (UnicodeDecodeError, OSError):
            continue
        if content.startswith("#!"):
            first, _, rest = content.partition("\n")
            if any(first.startswith(prefix) for prefix in old_shebang_prefixes):
                script.write_text("#!/opt/hermes/.venv/bin/python\n" + rest)

    # Rewrite absolute source paths in text metadata (editable finder, .pth).
    for path in (venv / "lib/python3.14/site-packages").rglob("*"):
        if not path.is_file() or path.is_symlink():
            continue
        if path.suffix not in {".py", ".pth", ".txt", ".json", ".cfg"}:
            continue
        try:
            content = path.read_text()
        except (UnicodeDecodeError, OSError):
            continue
        if str(args.source) in content:
            path.write_text(content.replace(str(args.source), "/opt/hermes"))

    print("copying shared libraries", flush=True)
    binaries = [python]
    binaries += list((venv / "lib/python3.14/site-packages").rglob("*.so*"))
    binaries += list((root / "opt/python/lib/python3.14").rglob("*.so"))
    libs = ldd_closure([b for b in binaries if b.is_file()])
    for extra in EXTRA_LIBS:
        for base in ("/lib/x86_64-linux-gnu", "/usr/lib/x86_64-linux-gnu"):
            candidate = pathlib.Path(base) / extra
            if candidate.exists():
                libs.add(str(candidate))
                break
    for lib in sorted(libs):
        source = pathlib.Path(lib)
        if not source.exists():
            raise SystemExit(f"missing shared library: {lib}")
        target = root / lib.lstrip("/")
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, target, follow_symlinks=True)

    print("installing BusyBox", flush=True)
    bin_dir = root / "bin"
    bin_dir.mkdir(parents=True, exist_ok=True)
    shutil.copy2("/usr/bin/busybox", bin_dir / "busybox")
    for applet in BUSYBOX_APPLETS:
        link = bin_dir / applet
        if link.exists() or link.is_symlink():
            link.unlink()
        link.symlink_to("busybox")

    print("writing system files", flush=True)
    etc = root / "etc"
    (etc / "ssl/certs").mkdir(parents=True, exist_ok=True)
    (etc / "passwd").write_text(
        "root:x:0:0:root:/root:/bin/sh\n"
        f"hermes:x:{SANDBOX_UID}:{SANDBOX_UID}:Hermes Sandbox:/home/hermes:/bin/sh\n"
    )
    (etc / "group").write_text(f"root:x:0:\nhermes:x:{SANDBOX_UID}:\n")
    (etc / "nsswitch.conf").write_text("passwd: files\ngroup: files\nhosts: files dns\n")
    (etc / "hosts").write_text("127.0.0.1 localhost\n::1 localhost\n")
    (etc / "resolv.conf").write_text("")
    for candidate in ("/etc/ssl/certs/ca-certificates.crt", "/etc/ssl/openssl.cnf"):
        if pathlib.Path(candidate).exists():
            shutil.copy2(candidate, root / candidate.lstrip("/"))
    for zone in ("UTC", "Etc/UTC"):
        target = root / "usr/share/zoneinfo" / zone
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(pathlib.Path("/usr/share/zoneinfo") / zone, target)
    (etc / "localtime").symlink_to("/usr/share/zoneinfo/UTC")

    print("building sandbox helpers", flush=True)
    build_helpers(args.sandbox_dir, root)
    shutil.copy2(args.seccomp, root / "opt/researchflow/seccomp.json")
    shutil.copy2(args.source / "LICENSE", root / "opt/researchflow/HERMES-LICENSE")

    for directory, mode in (
        ("home/hermes", 0o700),
        ("run/rf", 0o700),
        ("tmp", 0o1777),
        ("proc", 0o555),
        ("dev", 0o755),
        ("sys", 0o555),
        ("root", 0o700),
    ):
        path = root / directory
        path.mkdir(parents=True, exist_ok=True)
        path.chmod(mode)

    return root


def deterministic_tar(root: pathlib.Path, target: pathlib.Path) -> tuple[str, int]:
    """Write a sorted, normalized tar and return (sha256, size)."""
    entries: list[pathlib.Path] = []
    for base, dirs, files in os.walk(root):
        dirs.sort()
        files.sort()
        for name in dirs + files:
            entries.append(pathlib.Path(base) / name)
    entries.sort(key=lambda p: str(p.relative_to(root)))

    digest = hashlib.sha256()
    size = 0
    with target.open("wb") as raw:
        with tarfile.open(fileobj=raw, mode="w", format=tarfile.PAX_FORMAT) as tar:
            for path in entries:
                relative = path.relative_to(root)
                info = tarfile.TarInfo(str(relative))
                info.uid = 0
                info.gid = 0
                info.uname = ""
                info.gname = ""
                info.mtime = 0
                stat_result = path.lstat()
                info.mode = stat.S_IMODE(stat_result.st_mode)
                if path.is_symlink():
                    info.type = tarfile.SYMTYPE
                    info.linkname = os.readlink(path)
                    tar.addfile(info)
                elif path.is_dir():
                    info.type = tarfile.DIRTYPE
                    tar.addfile(info)
                elif path.is_file():
                    info.type = tarfile.REGTYPE
                    info.size = stat_result.st_size
                    with path.open("rb") as handle:
                        tar.addfile(info, handle)
                else:
                    continue
    size = target.stat().st_size
    with target.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest(), size


def write_json(path: pathlib.Path, value: dict) -> tuple[str, int]:
    payload = json.dumps(value, indent=2, sort_keys=True).encode() + b"\n"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(payload)
    return hashlib.sha256(payload).hexdigest(), len(payload)


def build_image(args: argparse.Namespace, root: pathlib.Path) -> dict:
    layer_tar = args.out / f"layer-{args.tag}.tar"
    print("creating deterministic layer", flush=True)
    layer_digest, layer_size = deterministic_tar(root, layer_tar)

    oci = args.out / "oci"
    if oci.exists():
        shutil.rmtree(oci)
    blobs = oci / "blobs/sha256"
    blobs.mkdir(parents=True)
    shutil.copy2(layer_tar, blobs / layer_digest)

    created = "2026-12-12T00:00:00Z"
    config = {
        "created": created,
        "architecture": "amd64",
        "os": "linux",
        "config": {
            "User": f"{SANDBOX_UID}:{SANDBOX_UID}",
            "WorkingDir": "/opt/hermes",
            "Env": [
                "PATH=/opt/hermes/.venv/bin:/usr/local/bin:/bin",
                "HOME=/home/hermes",
                "HERMES_HOME=/home/hermes",
                "LANG=C.UTF-8",
                "LC_ALL=C.UTF-8",
                "TZ=UTC",
                "PYTHONUNBUFFERED=1",
                "PYTHONDONTWRITEBYTECODE=1",
            ],
            "Entrypoint": ["/usr/local/bin/hermes-entrypoint.sh"],
            "Labels": {
                "org.opencontainers.image.title": IMAGE_NAME,
                "org.opencontainers.image.version": args.tag,
                "org.opencontainers.image.revision": HERMES_COMMIT,
                "org.opencontainers.image.source": "https://github.com/NousResearch/hermes-agent",
                "org.opencontainers.image.licenses": "MIT",
                "com.researchflow.hermes.tag": HERMES_TAG,
                "com.researchflow.hermes.commit": HERMES_COMMIT,
                "com.researchflow.plugin.version": PLUGIN_VERSION,
                "com.researchflow.python.version": PYTHON_VERSION,
                "com.researchflow.sandbox.uid": str(SANDBOX_UID),
            },
        },
        "rootfs": {"type": "layers", "diff_ids": [f"sha256:{layer_digest}"]},
        "history": [
            {
                "created": created,
                "created_by": "researchflow M9-B.4 reproducible offline build",
                "comment": "pinned Hermes v1.0.0 source + locked venv + plugin",
            }
        ],
    }
    config_digest, config_size = write_json(blobs / "config.json.tmp", config)
    (blobs / "config.json.tmp").rename(blobs / config_digest)

    manifest = {
        "schemaVersion": 2,
        "mediaType": "application/vnd.oci.image.manifest.v1+json",
        "config": {
            "mediaType": "application/vnd.oci.image.config.v1+json",
            "digest": f"sha256:{config_digest}",
            "size": config_size,
        },
        "layers": [
            {
                "mediaType": "application/vnd.oci.image.layer.v1.tar",
                "digest": f"sha256:{layer_digest}",
                "size": layer_size,
            }
        ],
        "annotations": {
            "org.opencontainers.image.ref.name": args.tag,
        },
    }
    manifest_digest, manifest_size = write_json(blobs / "manifest.json.tmp", manifest)
    (blobs / "manifest.json.tmp").rename(blobs / manifest_digest)

    index = {
        "schemaVersion": 2,
        "mediaType": "application/vnd.oci.image.index.v1+json",
        "manifests": [
            {
                "mediaType": "application/vnd.oci.image.manifest.v1+json",
                "digest": f"sha256:{manifest_digest}",
                "size": manifest_size,
                "annotations": {"org.opencontainers.image.ref.name": args.tag},
            }
        ],
    }
    index_digest, index_size = write_json(oci / "index.json", index)
    (oci / "oci-layout").write_text(json.dumps({"imageLayoutVersion": "1.0.0"}) + "\n")

    archive = args.out / f"{IMAGE_NAME.replace('/', '-')}-{args.tag}.oci.tar"
    print("writing OCI archive", flush=True)
    with tarfile.open(archive, "w") as tar:
        tar.add(oci / "oci-layout", arcname="oci-layout")
        tar.add(oci / "index.json", arcname="index.json")
        tar.add(oci / "blobs", arcname="blobs")

    return {
        "image": f"{IMAGE_NAME}:{args.tag}",
        "tag": args.tag,
        "manifest_digest": f"sha256:{manifest_digest}",
        "index_digest": f"sha256:{index_digest}",
        "config_digest": f"sha256:{config_digest}",
        "layer_digest": f"sha256:{layer_digest}",
        "layer_size": layer_size,
        "archive": str(archive),
        "archive_sha256": sha256_file(archive),
        "oci_layout": str(oci),
        "rootfs": str(root),
        "hermes": {"tag": HERMES_TAG, "commit": HERMES_COMMIT},
        "plugin_version": PLUGIN_VERSION,
        "python_version": PYTHON_VERSION,
        "sandbox_uid": SANDBOX_UID,
    }


def extract(args: argparse.Namespace, metadata: dict) -> None:
    target = args.out / "runtime-rootfs"
    if target.exists():
        shutil.rmtree(target)
    target.mkdir(parents=True)
    layer = pathlib.Path(metadata["oci_layout"]) / "blobs/sha256" / metadata["layer_digest"].split(":", 1)[1]
    digest = sha256_file(layer)
    if f"sha256:{digest}" != metadata["layer_digest"]:
        raise SystemExit("layer digest mismatch; refusing to extract")
    with tarfile.open(layer) as tar:
        # The layer was produced locally from verified inputs and its digest
        # was just checked; no untrusted archive is extracted here.
        tar.extractall(target)
    print(f"extracted verified layer to {target}", flush=True)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=pathlib.Path, required=True)
    parser.add_argument("--python", type=pathlib.Path, required=True)
    parser.add_argument("--plugin", type=pathlib.Path, required=True)
    parser.add_argument("--sandbox-dir", type=pathlib.Path, required=True)
    parser.add_argument("--seccomp", type=pathlib.Path, required=True)
    parser.add_argument("--out", type=pathlib.Path, required=True)
    parser.add_argument("--tag", default="1.0.0-rf.2")
    parser.add_argument("--extract", action="store_true")
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)

    root = build_rootfs(args)
    metadata = build_image(args, root)
    (args.out / "image-meta.json").write_text(json.dumps(metadata, indent=2) + "\n")
    if args.extract:
        extract(args, metadata)
    print(json.dumps(metadata, indent=2))


if __name__ == "__main__":
    main()
