#!/usr/bin/env bash
# M9-B.6 — install the host-native ResearchFlow units for a user account.
#
# The Agent runtime is not containerized: the OCI driver needs
# `systemd-run --user`, `unshare` and `crun` on the host. This installer
# materializes the unit templates in `deploy/systemd/` with absolute paths and
# enables them. It never writes secrets; the caller provisions
# `$DATA_ROOT/config/production.env` (mode 0600) first.
#
#   deploy/scripts/install-systemd.sh \
#     --repo /opt/researchflow \
#     --data-root /var/lib/researchflow \
#     --crun /usr/local/bin/crun \
#     --pnpm /usr/local/bin/pnpm \
#     --python /opt/researchflow-embedding/bin/python \
#     --minio /usr/local/bin/minio \
#     --qdrant /usr/local/bin/qdrant
set -euo pipefail

REPO=""
DATA_ROOT=""
CRUN="/usr/local/bin/crun"
PNPM="$(command -v pnpm || true)"
PYTHON="python3"
MINIO="/usr/local/bin/minio"
QDRANT="/usr/local/bin/qdrant"
UNITS="researchflow-app researchflow-worker researchflow-qdrant researchflow-minio researchflow-embedding"

while [ $# -gt 0 ]; do
  case "$1" in
    --repo) REPO="$2"; shift 2 ;;
    --data-root) DATA_ROOT="$2"; shift 2 ;;
    --crun) CRUN="$2"; shift 2 ;;
    --pnpm) PNPM="$2"; shift 2 ;;
    --python) PYTHON="$2"; shift 2 ;;
    --minio) MINIO="$2"; shift 2 ;;
    --qdrant) QDRANT="$2"; shift 2 ;;
    --units) UNITS="$2"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

[ -n "$REPO" ] || { echo "--repo is required" >&2; exit 2; }
[ -n "$DATA_ROOT" ] || { echo "--data-root is required" >&2; exit 2; }
[ -f "$DATA_ROOT/config/production.env" ] || {
  echo "missing $DATA_ROOT/config/production.env (provision it with mode 0600 first)" >&2
  exit 2
}

install -d -m 0700 "$HOME/.config/systemd/user"
mkdir -p "$DATA_ROOT/logs" "$DATA_ROOT/run"

for unit in $UNITS; do
  template="$REPO/deploy/systemd/$unit.service"
  [ -f "$template" ] || { echo "missing template $template" >&2; exit 2; }
  sed \
    -e "s|@REPO@|$REPO|g" \
    -e "s|@DATA_ROOT@|$DATA_ROOT|g" \
    -e "s|@CRUN@|$CRUN|g" \
    -e "s|@PNPM@|$PNPM|g" \
    -e "s|@PYTHON@|$PYTHON|g" \
    -e "s|@MINIO@|$MINIO|g" \
    -e "s|@QDRANT@|$QDRANT|g" \
    "$template" > "$HOME/.config/systemd/user/$unit.service"
  chmod 0644 "$HOME/.config/systemd/user/$unit.service"
done

systemctl --user daemon-reload
for unit in $UNITS; do
  systemctl --user enable "$unit.service" >/dev/null 2>&1 || true
done

echo "installed units: $UNITS"
