#!/usr/bin/env python3
"""CPU load generator for the M9-B.5 resource-governance benchmark.

Runs N CPU-bound child processes for a fixed wall-clock duration and reports
the aggregate CPU time they consumed. ``cores_used`` is CPU-seconds divided by
wall-seconds: with a one-CPU affinity ceiling it is ~1.0 regardless of N; with
no ceiling it approaches N.

This script is executed inside the OCI sandbox by ``verify-runtime.py``; it is
not part of the production image and holds no secrets.
"""
from __future__ import annotations

import json
import os
import resource
import sys
import time


def spin(deadline: float) -> None:
    value = 0
    while time.monotonic() < deadline:
        value += 1


def main() -> None:
    workers = int(sys.argv[1]) if len(sys.argv) > 1 else 8
    seconds = float(sys.argv[2]) if len(sys.argv) > 2 else 5.0
    start = time.monotonic()
    deadline = start + seconds
    # Plain fork: no shared-memory locks are needed, so the benchmark works in
    # a read-only sandbox that does not mount /dev/shm.
    children: list[int] = []
    for _ in range(workers):
        pid = os.fork()
        if pid == 0:
            try:
                spin(deadline)
            finally:
                os._exit(0)
        children.append(pid)
    statuses = []
    for pid in children:
        _, status = os.waitpid(pid, 0)
        statuses.append(status)
    wall = time.monotonic() - start
    usage = resource.getrusage(resource.RUSAGE_CHILDREN)
    cpu = usage.ru_utime + usage.ru_stime
    print(
        json.dumps(
            {
                "workers": workers,
                "wallSeconds": round(wall, 3),
                "cpuSeconds": round(cpu, 3),
                "coresUsed": round(cpu / wall, 3) if wall > 0 else None,
                "cpusAllowed": len(os.sched_getaffinity(0)),
                "pid": os.getpid(),
                "childFailures": sum(1 for status in statuses if status != 0),
            }
        )
    )


if __name__ == "__main__":
    main()
