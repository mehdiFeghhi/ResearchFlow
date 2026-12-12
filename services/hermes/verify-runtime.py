#!/usr/bin/env python3
"""Reproducible OCI runtime verification for the Hermes sandbox (M9-B.5).

Runs the real image rootfs under ``crun`` with the production seccomp profile,
UID 10001, zero capabilities, no_new_privs and Landlock confinement, then:

* executes the CPU benchmark with a one-CPU ceiling and without a ceiling,
  proving the affinity limit is enforced; and
* prints the runtime facts written by ``landlock-confine``.

The sandbox directory of this repository is mounted read-only at /opt/bench so
the benchmark and this verifier are auditable in-tree. Nothing is written to
the image or the host outside a temporary bundle.

Example:
  python3 services/hermes/verify-runtime.py \
    --crun /path/to/crun \
    --rootfs /path/to/runtime-rootfs \
    --seccomp services/hermes/seccomp.json
"""
from __future__ import annotations

import argparse
import json
import pathlib
import shutil
import subprocess
import tempfile


def build_spec(args: argparse.Namespace, home: pathlib.Path, sockets: pathlib.Path, bundle: pathlib.Path, bench_dir: pathlib.Path, cores: int, workdir: str) -> dict:
    seccomp = json.loads(args.seccomp.read_text())
    # crun applies the profile; only the x86_64 architecture is used.
    if "architectures" in seccomp:
        seccomp["architectures"] = [a for a in seccomp["architectures"] if a == "SCMP_ARCH_X86_64"]
    return {
        "ociVersion": "1.0.2",
        "process": {
            "terminal": False,
            "user": {"uid": args.uid, "gid": args.uid},
            "args": [
                "/usr/local/bin/capsdrop",
                "/usr/local/bin/landlock-confine",
                "--",
                "/opt/hermes/.venv/bin/python",
                workdir,
                str(args.workers),
                str(args.seconds),
            ],
            "env": [
                "PATH=/opt/hermes/.venv/bin:/usr/local/bin:/bin",
                "HOME=/home/hermes",
                "HERMES_HOME=/home/hermes",
                f"RESEARCHFLOW_CPU_CORES={cores}",
                "LANG=C.UTF-8",
            ],
            "cwd": "/opt/hermes",
            "capabilities": {
                "bounding": [],
                "effective": [],
                "inheritable": [],
                "permitted": [],
                "ambient": [],
            },
            "rlimits": [
                {"type": "RLIMIT_NOFILE", "hard": 4096, "soft": 4096},
                {"type": "RLIMIT_NPROC", "hard": 512, "soft": 512},
            ],
            "noNewPrivileges": True,
        },
        "root": {"path": str(args.rootfs), "readonly": True},
        "hostname": "rf-verify",
        "mounts": [
            {"destination": "/proc", "type": "proc", "source": "proc", "options": ["nosuid", "noexec", "nodev"]},
            {"destination": "/dev", "type": "bind", "source": "/dev", "options": ["rbind", "ro", "nosuid", "noexec"]},
            {"destination": "/tmp", "type": "tmpfs", "source": "tmpfs", "options": ["nosuid", "nodev", "mode=1777", "size=64m"]},
            {"destination": "/sys", "type": "bind", "source": "/sys", "options": ["rbind", "ro", "nosuid", "noexec", "nodev"]},
            {"destination": "/home/hermes", "type": "bind", "source": str(home), "options": ["rbind", "rw", "nosuid", "nodev"]},
            {"destination": "/run/rf", "type": "bind", "source": str(sockets), "options": ["rbind", "rw", "nosuid", "nodev"]},
            {"destination": "/opt/bench", "type": "bind", "source": str(bench_dir), "options": ["rbind", "ro", "nosuid", "nodev"]},
        ],
        "linux": {
            "namespaces": [{"type": t} for t in ("user", "pid", "ipc", "uts", "mount", "network")],
            "uidMappings": [{"containerID": args.uid, "hostID": 0, "size": 1}],
            "gidMappings": [{"containerID": args.uid, "hostID": 0, "size": 1}],
            "cgroupsPath": "",
            "resources": {},
            "seccomp": seccomp,
            "maskedPaths": ["/proc/kcore", "/proc/acpi", "/proc/interrupts", "/proc/keys", "/proc/timer_list", "/proc/sched_debug", "/sys/firmware"],
            "readonlyPaths": ["/proc/sys", "/proc/sysrq-trigger"],
        },
    }


def run_once(args: argparse.Namespace, cores: int) -> dict:
    bundle = pathlib.Path(tempfile.mkdtemp(prefix="m9b5-verify-"))
    try:
        home = bundle / "home"
        sockets = bundle / "sockets"
        home.mkdir(mode=0o700)
        sockets.mkdir(mode=0o700)
        spec = build_spec(args, home, sockets, bundle, args.bench_dir, cores, args.script)
        (bundle / "config.json").write_text(json.dumps(spec, indent=2) + "\n")
        result = subprocess.run(
            ["unshare", "-Ur", str(args.crun), "--root", str(bundle / "state"), "run",
             "--bundle", str(bundle), f"verify-{cores}"],
            capture_output=True, text=True, timeout=args.timeout,
        )
        if result.returncode != 0:
            raise SystemExit(f"crun failed ({result.returncode}): {result.stderr.strip()}")
        lines = [line for line in result.stdout.splitlines() if line.strip().startswith("{")]
        if not lines:
            raise SystemExit(f"no benchmark output: {result.stdout!r} {result.stderr!r}")
        report = json.loads(lines[-1])
        facts_path = home / "runtime-facts.json"
        report["facts"] = json.loads(facts_path.read_text()) if facts_path.exists() else None
        return report
    finally:
        shutil.rmtree(bundle, ignore_errors=True)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--crun", type=pathlib.Path, required=True)
    parser.add_argument("--rootfs", type=pathlib.Path, required=True)
    parser.add_argument("--seccomp", type=pathlib.Path, required=True)
    parser.add_argument("--bench-dir", type=pathlib.Path, default=pathlib.Path(__file__).parent / "sandbox")
    parser.add_argument("--script", default="/opt/bench/cpu-bench.py")
    parser.add_argument("--uid", type=int, default=10001)
    parser.add_argument("--workers", type=int, default=8)
    parser.add_argument("--seconds", type=float, default=5.0)
    parser.add_argument("--timeout", type=int, default=180)
    args = parser.parse_args()

    governed = run_once(args, cores=1)
    control = run_once(args, cores=64)
    verdict = {
        "governed": governed,
        "control": control,
        "enforced": bool(governed.get("coresUsed") is not None
                         and governed["coresUsed"] <= 1.2
                         and control.get("coresUsed") is not None
                         and control["coresUsed"] >= 4.0),
        "landlockAbi": (governed.get("facts") or {}).get("landlockAbi"),
        "landlockEnforced": (governed.get("facts") or {}).get("landlockEnforced"),
    }
    print(json.dumps(verdict, indent=2))
    if not verdict["enforced"]:
        raise SystemExit("CPU affinity ceiling was not enforced")


if __name__ == "__main__":
    main()
