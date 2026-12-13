#!/usr/bin/env bash
# M12 — periodic health check plus freshness alerting.
#
#   deploy/scripts/healthcheck-alert.sh \
#     --env-file /var/lib/researchflow/config/production.env \
#     --backup-dir /var/backups/researchflow --max-backup-age-hours 36
#
# Emits the healthcheck JSON to stdout, stores the last result under the data
# root, and sends one alert per failing condition. It exits non-zero if any
# required check fails or the newest successful backup is stale.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENV_FILE="/var/lib/researchflow/config/production.env"
BACKUP_DIR=""
MAX_AGE_HOURS=36
STATE_DIR=""
APP_URL=""
SKIP_SYSTEMD=0

while [ $# -gt 0 ]; do
  case "$1" in
    --env-file) ENV_FILE="$2"; shift 2 ;;
    --backup-dir) BACKUP_DIR="$2"; shift 2 ;;
    --max-backup-age-hours) MAX_AGE_HOURS="$2"; shift 2 ;;
    --state-dir) STATE_DIR="$2"; shift 2 ;;
    --app-url) APP_URL="$2"; shift 2 ;;
    --skip-systemd) SKIP_SYSTEMD=1; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

[ -f "$ENV_FILE" ] || { echo "missing env file: $ENV_FILE" >&2; exit 2; }
[ -n "$STATE_DIR" ] || STATE_DIR="$(dirname "$ENV_FILE")/../run"
mkdir -p "$STATE_DIR"

HEALTH_ARGS=(--env-file "$ENV_FILE")
[ -n "$APP_URL" ] && HEALTH_ARGS+=(--app-url "$APP_URL")
[ "$SKIP_SYSTEMD" -eq 1 ] && HEALTH_ARGS+=(--skip-systemd)

set +e
python3 "$REPO/deploy/scripts/healthcheck.py" "${HEALTH_ARGS[@]}" > "$STATE_DIR/health-last.json"
health_status=$?
set -e

failed=0
if [ "$health_status" -ne 0 ]; then
  failed=1
  message="$(python3 - "$STATE_DIR/health-last.json" <<'PY'
import json, sys
try:
    body = json.load(open(sys.argv[1]))
    print("ResearchFlow health check failed: " + ", ".join(body.get("failures", [])))
except Exception:
    print("ResearchFlow health check failed: unreadable output")
PY
)"
  python3 "$REPO/deploy/scripts/notify.py" --env-file "$ENV_FILE" \
    --kind health-failed --message "$message" || true
fi

if [ -n "$BACKUP_DIR" ] && [ -f "$BACKUP_DIR/last-success.json" ]; then
  stale="$(python3 - "$BACKUP_DIR/last-success.json" "$MAX_AGE_HOURS" <<'PY'
import datetime, json, sys
try:
    body = json.load(open(sys.argv[1]))
    at = datetime.datetime.fromisoformat(body["completedAt"])
    if at.tzinfo is None:
        at = at.replace(tzinfo=datetime.timezone.utc)
    age = (datetime.datetime.now(datetime.timezone.utc) - at).total_seconds() / 3600
    print("stale" if age > float(sys.argv[2]) else "fresh")
except Exception:
    print("stale")
PY
)"
  if [ "$stale" = "stale" ]; then
    failed=1
    python3 "$REPO/deploy/scripts/notify.py" --env-file "$ENV_FILE" \
      --kind backup-stale \
      --message "ResearchFlow has no successful backup newer than ${MAX_AGE_HOURS}h" || true
  fi
elif [ -n "$BACKUP_DIR" ]; then
  failed=1
  python3 "$REPO/deploy/scripts/notify.py" --env-file "$ENV_FILE" \
    --kind backup-stale --message "ResearchFlow backup status file is missing" || true
fi

cat "$STATE_DIR/health-last.json"
exit "$failed"
