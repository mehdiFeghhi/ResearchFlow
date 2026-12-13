#!/usr/bin/env bash
# M12 — scheduled backup wrapper with explicit failure reporting.
#
#   deploy/scripts/backup-run.sh \
#     --env-file /var/lib/researchflow/config/production.env \
#     --out /var/backups/researchflow --retain-days 14
#
# The underlying backup.sh is unchanged: it produces the encrypted artifacts
# and manifest. This wrapper records a machine-readable failure, sends the
# configured alert, and leaves a non-zero exit so systemd also marks the unit
# failed. A missing webhook is reported as non-delivery, never as success.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENV_FILE="/var/lib/researchflow/config/production.env"
OUT=""
RETAIN_DAYS=14

while [ $# -gt 0 ]; do
  case "$1" in
    --env-file) ENV_FILE="$2"; shift 2 ;;
    --out) OUT="$2"; shift 2 ;;
    --retain-days) RETAIN_DAYS="$2"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

[ -n "$OUT" ] || { echo "--out is required" >&2; exit 2; }
mkdir -p "$OUT"

started="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
set +e
"$REPO/deploy/scripts/backup.sh" --env-file "$ENV_FILE" --out "$OUT" --retain-days "$RETAIN_DAYS"
status=$?
set -e
if [ "$status" -eq 0 ]; then
  exit 0
fi

failed_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
message="Scheduled ResearchFlow backup failed (exit $status, started $started)"
python3 - "$OUT" "$message" "$failed_at" <<'PY'
import json, pathlib, sys
out = pathlib.Path(sys.argv[1])
(out / "last-failure.json").write_text(json.dumps({
    "ok": False,
    "message": sys.argv[2],
    "failedAt": sys.argv[3],
}, indent=2) + "\n")
PY
python3 "$REPO/deploy/scripts/notify.py" --env-file "$ENV_FILE" \
  --kind backup-failed --message "$message" || true
exit "$status"
