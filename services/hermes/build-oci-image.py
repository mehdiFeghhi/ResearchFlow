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
import re
import shutil
import stat
import subprocess
import sys
import tarfile

SCRIPT_DIR = pathlib.Path(__file__).resolve().parent
DEFAULT_MANIFEST = SCRIPT_DIR / "runtime-manifest.json"


def load_manifest(path: pathlib.Path = DEFAULT_MANIFEST) -> dict:
    try:
        manifest = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise SystemExit(f"cannot read runtime manifest {path}: {exc}") from exc
    if manifest.get("schemaVersion") != 1:
        raise SystemExit("runtime manifest must have schemaVersion 1")
    for section in ("upstream", "image", "plugin", "runtime", "build"):
        if not isinstance(manifest.get(section), dict):
            raise SystemExit(f"runtime manifest is missing {section}")
    return manifest


MANIFEST = load_manifest()
IMAGE_NAME = MANIFEST["image"]["repository"]
HERMES_VERSION = str(MANIFEST["upstream"]["version"])
HERMES_COMMIT = str(MANIFEST["upstream"]["commit"])
HERMES_TAG = f"v{HERMES_VERSION}" if not HERMES_VERSION.startswith("v") else HERMES_VERSION
DEFAULT_IMAGE_TAG = str(MANIFEST["image"]["tag"])
PLUGIN_NAME = str(MANIFEST["plugin"]["package"])
PLUGIN_EXPECTED_TOOLS = int(MANIFEST["plugin"]["expectedToolCount"])
PYTHON_VERSION = str(MANIFEST["runtime"]["pythonVersion"])
SANDBOX_UID = int(MANIFEST["runtime"]["sandboxUid"])
PLUGIN_VERSION = ""


def sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


MANIFEST_SHA256 = sha256_text(DEFAULT_MANIFEST.read_text(encoding="utf-8"))


def validate_plugin(plugin: pathlib.Path) -> tuple[str, list[str]]:
    """Validate plugin packaging metadata against the canonical manifest.

    The plugin version is authoritative in ``pyproject.toml``; ``plugin.yaml``
    and the registered tool schemas must agree, and the declared tool count must
    match the manifest. A mismatch fails the build before any image is made.
    """
    pyproject_path = plugin / "pyproject.toml"
    if not pyproject_path.is_file():
        raise SystemExit(f"missing plugin metadata: {pyproject_path}")
    pyproject_text = pyproject_path.read_text(encoding="utf-8")
    project_match = re.search(r"(?ms)^\[project\]\s*\n(.*?)(?=^\[|\Z)", pyproject_text)
    project_section = project_match.group(1) if project_match else ""
    name_match = re.search(r'^name\s*=\s*"([^"]+)"', project_section, flags=re.M)
    version_match_pyproject = re.search(
        r'^version\s*=\s*"([^"]+)"', project_section, flags=re.M
    )
    package_name = name_match.group(1) if name_match else None
    if package_name != PLUGIN_NAME:
        raise SystemExit(f"plugin package mismatch: {package_name!r} != {PLUGIN_NAME!r}")
    version = (version_match_pyproject.group(1) if version_match_pyproject else "").strip()
    if not version:
        raise SystemExit("plugin pyproject.toml has no version")

    manifest_path = plugin / "researchflow_hermes" / "plugin.yaml"
    if not manifest_path.is_file():
        raise SystemExit(f"missing plugin manifest: {manifest_path}")
    manifest_text = manifest_path.read_text(encoding="utf-8")
    version_match = re.search(r"^version:\s*(\S+)\s*$", manifest_text, flags=re.M)
    if not version_match or version_match.group(1) != version:
        raise SystemExit(
            f"plugin.yaml version {version_match.group(1) if version_match else 'missing'!r} "
            f"does not match pyproject version {version!r}"
        )
    declared_tools = re.findall(
        r"^  -\s+(research_[a-z0-9_]+)\s*$", manifest_text, flags=re.M
    )
    if len(declared_tools) != len(set(declared_tools)):
        raise SystemExit("plugin.yaml declares duplicate tools")
    if len(declared_tools) != PLUGIN_EXPECTED_TOOLS:
        raise SystemExit(
            f"plugin.yaml declares {len(declared_tools)} tools; runtime manifest expects {PLUGIN_EXPECTED_TOOLS}"
        )

    sys.path.insert(0, str(plugin.resolve()))
    try:
        schemas = __import__("researchflow_hermes.tools.schemas", fromlist=["TOOLS"])
        schema_tools = [str(tool["name"]) for tool in schemas.TOOLS]
    except Exception as exc:  # pragma: no cover - defensive build guard
        raise SystemExit(f"cannot import plugin tool schemas: {exc}") from exc
    finally:
        sys.path.remove(str(plugin.resolve()))
    if len(schema_tools) != PLUGIN_EXPECTED_TOOLS or len(schema_tools) != len(set(schema_tools)):
        raise SystemExit(
            f"registered tool schemas count {len(schema_tools)} does not match manifest {PLUGIN_EXPECTED_TOOLS}"
        )
    if set(schema_tools) != set(declared_tools):
        missing = sorted(set(schema_tools) - set(declared_tools))
        extra = sorted(set(declared_tools) - set(schema_tools))
        raise SystemExit(f"plugin.yaml tools drift from registered schemas: missing={missing} extra={extra}")
    return version, sorted(schema_tools)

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


def package_owner(image_path: str) -> str | None:
    """Return the Ubuntu package that owns this path on the build host."""
    candidates = [image_path]
    for prefix, alternate in (
        ("/lib/", "/usr/lib/"),
        ("/usr/lib/", "/lib/"),
        ("/bin/", "/usr/bin/"),
        ("/usr/bin/", "/bin/"),
    ):
        if image_path.startswith(prefix):
            candidates.append(alternate + image_path[len(prefix):])
    for candidate in candidates:
        result = subprocess.run(["dpkg", "-S", candidate], capture_output=True, text=True)
        if result.returncode == 0 and result.stdout.strip():
            return result.stdout.split(":", 1)[0].strip()
    return None


def write_package_manifest(
    root: pathlib.Path, version_overrides: dict[str, str] | None = None
) -> list[dict[str, str]]:
    """Record the exact packages whose files are bundled in the image.

    The image is not a distribution install, but every shared library and the
    BusyBox binary are copied verbatim from a versioned Ubuntu package. Writing
    real package provenance lets an OS-package vulnerability scanner match the
    bundled files against the distribution advisory database instead of
    guessing from binary strings. It does not claim files the image omits.
    """
    packages: set[str] = set()
    library_names: set[str] = set()
    for path in sorted(root.rglob("*")):
        if path.is_symlink() or not path.is_file():
            continue
        relative = "/" + str(path.relative_to(root))
        if relative.startswith(("/opt/", "/proc/", "/sys/", "/var/lib/dpkg/")):
            continue
        if ".so" in path.name:
            library_names.add(path.name)
        owner = package_owner(relative)
        if owner:
            packages.add(owner.split(":")[0])
    # Files copied as a unit from a package that dpkg does not track by path.
    for explicit in ("ca-certificates", "tzdata", "busybox-static"):
        packages.add(explicit)
    # The image ships only openssl.cnf, not libssl/libcrypto: claiming the
    # openssl package would report CVEs for code that is not present. CPython
    # links its TLS stack statically; that is recorded separately in the SBOM.
    if not any(name.startswith(("libssl", "libcrypto")) for name in library_names):
        packages.discard("openssl")

    overrides = version_overrides or {}
    entries: list[dict[str, str]] = []
    stanzas: list[str] = []
    for name in sorted(packages):
        result = subprocess.run(
            ["dpkg-query", "-s", name], capture_output=True, text=True
        )
        if result.returncode != 0 or not result.stdout.strip():
            continue
        stanza = result.stdout.strip()
        if name in overrides:
            stanza = re.sub(r"^Version: .*$", f"Version: {overrides[name]}", stanza, count=1, flags=re.M)
        stanzas.append(stanza)
        fields: dict[str, str] = {}
        for line in stanza.splitlines():
            if line.startswith((" ", "\t")):
                continue
            key, _, value = line.partition(":")
            fields[key.strip()] = value.strip()
        entries.append(
            {
                "name": fields.get("Package", name),
                "version": overrides.get(name, fields.get("Version", "")),
                "architecture": fields.get("Architecture", ""),
                "source": fields.get("Source", fields.get("Package", name)),
            }
        )

    dpkg = root / "var/lib/dpkg"
    dpkg.mkdir(parents=True, exist_ok=True)
    # dpkg separates records with a blank line; without it every package after
    # the first would be parsed as fields of the first.
    (dpkg / "status").write_text("\n\n".join(stanzas) + "\n\n")

    os_release = (
        'PRETTY_NAME="Ubuntu 22.04.5 LTS"\n'
        'NAME="Ubuntu"\n'
        'VERSION_ID="22.04"\n'
        'VERSION="22.04.5 LTS (Jammy Jellyfish)"\n'
        "VERSION_CODENAME=jammy\n"
        "ID=ubuntu\n"
        "ID_LIKE=debian\n"
        'HOME_URL="https://www.ubuntu.com/"\n'
        'SUPPORT_URL="https://help.ubuntu.com/"\n'
        'BUG_REPORT_URL="https://bugs.launchpad.net/ubuntu/"\n'
        "UBUNTU_CODENAME=jammy\n"
    )
    (root / "etc/os-release").write_text(os_release)
    usr_lib = root / "usr/lib"
    usr_lib.mkdir(parents=True, exist_ok=True)
    (usr_lib / "os-release").write_text(os_release)

    evidence = root / "opt/researchflow/packages.json"
    evidence.parent.mkdir(parents=True, exist_ok=True)
    evidence.write_text(json.dumps(entries, indent=2) + "\n")
    return entries


def build_helpers(source_dir: pathlib.Path, root: pathlib.Path) -> None:
    bin_dir = root / "usr/local/bin"
    bin_dir.mkdir(parents=True, exist_ok=True)
    for name in ("netup", "capsdrop", "sandbox-probe", "landlock-confine"):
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
    root_prefix = str(root.resolve()) + os.sep
    # ldd runs against the copied tree, so a library resolved through $ORIGIN
    # already lives inside the image. Copying it again under its absolute image
    # path would create a nested tree and make the layer depend on --out.
    libs = {
        lib
        for lib in ldd_closure([b for b in binaries if b.is_file()])
        if not str(pathlib.Path(lib).resolve()).startswith(root_prefix)
    }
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

    # Security updates overlay: replace only files the image already ships, so
    # an update cannot silently add surface. The overlay is verified by digest
    # before the build and the versions are recorded in the package manifest.
    if args.overlay_dir:
        applied = 0
        for path in sorted(args.overlay_dir.rglob("*")):
            if path.is_symlink() or not path.is_file():
                continue
            relative = path.relative_to(args.overlay_dir)
            target = root / relative
            if not target.exists():
                continue
            shutil.copy2(path, target, follow_symlinks=True)
            target.chmod(0o755 if path.stat().st_mode & 0o111 else 0o644)
            applied += 1
        # The loader is shipped as one real file under /lib64.
        loader = args.overlay_dir / "lib/x86_64-linux-gnu/ld-linux-x86-64.so.2"
        loader_target = root / "lib64/ld-linux-x86-64.so.2"
        if loader.is_file() and loader_target.exists():
            shutil.copy2(loader, loader_target)
            applied += 1
        print(f"applied {applied} security-update files", flush=True)

    # The editable install records version 0.0.0 while the runtime is the
    # pinned v1.0.0 tag. Correct the metadata so SBOM and CVE matching use the
    # real version; no Hermes code is changed. The source egg-info is a build
    # artifact with the same stale version and is not used at runtime.
    shutil.rmtree(root / "opt/hermes/hermes_agent.egg-info", ignore_errors=True)
    dist = root / "opt/hermes/.venv/lib/python3.14/site-packages"
    for metadata in dist.glob("hermes_agent-*.dist-info/METADATA"):
        text = metadata.read_text()
        metadata.write_text(
            re.sub(r"^Version: .*$", f"Version: {HERMES_TAG.lstrip('v')}", text, count=1, flags=re.M)
        )

    # pip is a build-time installer, never used by the locked runtime and never
    # reachable in the sandbox. Removing it removes an unnecessary attack
    # surface and its advisories from the image.
    for leftover in (
        root / "opt/python/lib/python3.14/site-packages/pip",
        *root.glob("opt/python/lib/python3.14/site-packages/pip-*.dist-info"),
    ):
        if leftover.is_dir():
            shutil.rmtree(leftover, ignore_errors=True)
        elif leftover.exists():
            leftover.unlink()
    for script in ("pip", "pip3", "pip3.14"):
        candidate = root / "opt/python/bin" / script
        if candidate.exists() or candidate.is_symlink():
            candidate.unlink()

    print("writing package provenance", flush=True)
    overrides = {}
    if args.package_versions:
        overrides = json.loads(args.package_versions.read_text())
    packages = write_package_manifest(root, overrides)
    print(f"recorded {len(packages)} OS packages", flush=True)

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
    security_label = ""
    if args.package_versions and args.package_versions.exists():
        versions = json.loads(args.package_versions.read_text())
        security_label = ",".join(f"{name}={version}" for name, version in versions.items())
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
                "com.researchflow.plugin.tools": str(PLUGIN_EXPECTED_TOOLS),
                "com.researchflow.runtime.manifest.sha256": MANIFEST_SHA256,
                "com.researchflow.python.version": PYTHON_VERSION,
                "com.researchflow.sandbox.uid": str(SANDBOX_UID),
                "com.researchflow.mac": "landlock",
                "com.researchflow.cpu.governor": "affinity+optional-cgroup-quota",
                "com.researchflow.packages.manifest": "/var/lib/dpkg/status",
                **(
                    {"com.researchflow.security.updates": security_label}
                    if security_label
                    else {}
                ),
            },
        },
        "rootfs": {"type": "layers", "diff_ids": [f"sha256:{layer_digest}"]},
        "history": [
            {
                "created": created,
                "created_by": "researchflow M1 reproducible offline build",
                "comment": f"pinned Hermes {HERMES_TAG} source + locked venv + plugin {PLUGIN_VERSION}",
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
    print("writing deterministic OCI archive", flush=True)
    archive_digest, _ = deterministic_tar(oci, archive)

    return {
        "image": f"{IMAGE_NAME}:{args.tag}",
        "tag": args.tag,
        "manifest_digest": f"sha256:{manifest_digest}",
        "index_digest": f"sha256:{index_digest}",
        "config_digest": f"sha256:{config_digest}",
        "layer_digest": f"sha256:{layer_digest}",
        "layer_size": layer_size,
        "archive": str(archive),
        "archive_sha256": archive_digest,
        "oci_layout": str(oci),
        "rootfs": str(root),
        "hermes": {"tag": HERMES_TAG, "version": HERMES_VERSION, "commit": HERMES_COMMIT},
        "plugin": {
            "name": PLUGIN_NAME,
            "version": PLUGIN_VERSION,
            "toolCount": PLUGIN_EXPECTED_TOOLS,
        },
        "plugin_version": PLUGIN_VERSION,
        "plugin_tool_count": PLUGIN_EXPECTED_TOOLS,
        "python_version": PYTHON_VERSION,
        "sandbox_uid": SANDBOX_UID,
        "runtime_manifest_sha256": MANIFEST_SHA256,
    }


def build_lock(metadata: dict) -> dict:
    """Stable, path-free provenance record suitable for committing to the repo."""
    return {
        "schemaVersion": 1,
        "image": metadata["image"],
        "tag": metadata["tag"],
        "manifest_digest": metadata["manifest_digest"],
        "index_digest": metadata["index_digest"],
        "config_digest": metadata["config_digest"],
        "layer_digest": metadata["layer_digest"],
        "layer_size": metadata["layer_size"],
        "archive_sha256": metadata["archive_sha256"],
        "hermes": metadata["hermes"],
        "plugin": metadata["plugin"],
        "python_version": metadata["python_version"],
        "sandbox_uid": metadata["sandbox_uid"],
        "runtime_manifest_sha256": metadata["runtime_manifest_sha256"],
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
    parser.add_argument("--overlay-dir", type=pathlib.Path)
    parser.add_argument("--package-versions", type=pathlib.Path)
    parser.add_argument("--tag", default=DEFAULT_IMAGE_TAG)
    parser.add_argument("--lock-out", type=pathlib.Path)
    parser.add_argument("--extract", action="store_true")
    args = parser.parse_args()
    if args.tag != DEFAULT_IMAGE_TAG:
        raise SystemExit(
            f"--tag {args.tag!r} does not match runtime-manifest.json image tag {DEFAULT_IMAGE_TAG!r}"
        )
    # Validate the plugin packaging/tool manifest before creating any output.
    global PLUGIN_VERSION
    PLUGIN_VERSION, _tool_names = validate_plugin(args.plugin)
    args.out.mkdir(parents=True, exist_ok=True)

    root = build_rootfs(args)
    metadata = build_image(args, root)
    (args.out / "image-meta.json").write_text(json.dumps(metadata, indent=2) + "\n")
    if args.lock_out:
        args.lock_out.parent.mkdir(parents=True, exist_ok=True)
        args.lock_out.write_text(json.dumps(build_lock(metadata), indent=2) + "\n")
    if args.extract:
        extract(args, metadata)
    print(json.dumps(metadata, indent=2))


if __name__ == "__main__":
    main()
