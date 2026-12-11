#!/usr/bin/env python3
"""Record the upstream MIT notice and pinned commit in the runtime image."""
from __future__ import annotations

import pathlib
import sys

ROOT = pathlib.Path("/opt/hermes")
OUT = pathlib.Path("/opt/researchflow")


def main() -> None:
    candidates = list(ROOT.glob("LICENSE*"))
    if not candidates:
        print("Hermes LICENSE not found in the installed source", file=sys.stderr)
        raise SystemExit(1)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "HERMES-LICENSE").write_text(candidates[0].read_text())
    (OUT / "HERMES-COMMIT").write_text("2e0157dd930767521e3f9ed1a7f61a7b59a0576d\n")


if __name__ == "__main__":
    main()
