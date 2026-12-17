#!/usr/bin/env bash
# M9-B.6 — install the host-native ResearchFlow units for a user account.
#
# The Agent runtime is not containerized: the OCI driver needs
# `systemd-run --user`, `unshare` and `crun` on the host. This installer
# materializes the unit templates in `deploy/systemd/` with absolute paths and
# enables the core units. It never writes secrets; the caller provisions
# `$DATA_ROOT/config/production.env` (mode 0600) first, and this script
# materializes missing service config templates (minio.env, embedding.env,
# external-search.env, qdrant/config.yaml) with placeholders for review.
# Pass `--with-external-search` to enable the optional external-search unit;
# its unit and config template are always installed so it is not omitted.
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
umask 077

REPO=""
DATA_ROOT=""
CRUN="/usr/local/bin/crun"
PNPM="$(command -v pnpm || true)"
PYTHON="python3"
MINIO="/usr/local/bin/minio"
QDRANT="/usr/local/bin/qdrant"
UNITS="researchflow-app researchflow-worker researchflow-qdrant researchflow-minio researchflow-embedding"
EXTERNAL_SEARCH_UNIT="researchflow-external-search"
ENABLE_EXTERNAL_SEARCH=0
TIMERS="researchflow-backup.timer researchflow-healthcheck.timer"
ALERT_TEMPLATE="researchflow-alert@.service"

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
    --with-external-search) ENABLE_EXTERNAL_SEARCH=1; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

[ -n "$REPO" ] || { echo "--repo is required" >&2; exit 2; }
[ -n "$DATA_ROOT" ] || { echo "--data-root is required" >&2; exit 2; }
[ -f "$DATA_ROOT/config/production.env" ] || {
  echo "missing $DATA_ROOT/config/production.env (provision it with mode 0600 first)" >&2
  exit 2
}

if [ "$ENABLE_EXTERNAL_SEARCH" = "1" ]; then
  case " $UNITS " in
    *" $EXTERNAL_SEARCH_UNIT "*) ;;
    *) UNITS="$UNITS $EXTERNAL_SEARCH_UNIT" ;;
  esac
fi
INSTALL_UNITS="$UNITS"
case " $INSTALL_UNITS " in
  *" $EXTERNAL_SEARCH_UNIT "*) ;;
  *) INSTALL_UNITS="$INSTALL_UNITS $EXTERNAL_SEARCH_UNIT" ;;
esac

install -d -m 0700 "$HOME/.config/systemd/user"
install -d -m 0700 "$DATA_ROOT/config" "$DATA_ROOT/qdrant/storage" "$DATA_ROOT/qdrant/snapshots"
mkdir -p "$DATA_ROOT/logs" "$DATA_ROOT/run" "$DATA_ROOT/backups"

# Materialize missing service configuration from committed templates without
# ever overwriting operator-owned files. Secrets stay placeholders until the
# operator replaces them.
install_config_template() {
  template="$1"
  destination="$2"
  mode="$3"
  substitute_root="${4:-false}"
  if [ -f "$destination" ]; then
    echo "keeping existing $destination"
    return 0
  fi
  [ -f "$template" ] || { echo "missing config template $template" >&2; exit 2; }
  if [ "$substitute_root" = "true" ]; then
    sed -e "s|@DATA_ROOT@|$DATA_ROOT|g" "$template" > "$destination"
    chmod "$mode" "$destination"
  else
    install -m "$mode" "$template" "$destination"
  fi
  echo "created $destination from $template; edit placeholders before starting services"
}

install_config_template "$REPO/deploy/env/minio.env.example" "$DATA_ROOT/config/minio.env" 0600
install_config_template "$REPO/deploy/env/embedding.env.example" "$DATA_ROOT/config/embedding.env" 0600
install_config_template "$REPO/deploy/env/external-search.env.example" "$DATA_ROOT/config/external-search.env" 0600
install_config_template "$REPO/deploy/env/qdrant.yaml.example" "$DATA_ROOT/qdrant/config.yaml" 0600 true

for unit in $INSTALL_UNITS; do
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

# M12 operational units. The alert template is installed once; timers are
# enabled and started so a backup cannot silently never run.
for unit in $ALERT_TEMPLATE $TIMERS; do
  template="$REPO/deploy/systemd/$unit"
  [ -f "$template" ] || { echo "missing template $template" >&2; exit 2; }
  sed \
    -e "s|@REPO@|$REPO|g" \
    -e "s|@DATA_ROOT@|$DATA_ROOT|g" \
    "$template" > "$HOME/.config/systemd/user/$unit"
  chmod 0644 "$HOME/.config/systemd/user/$unit"
done

systemctl --user daemon-reload
for unit in $UNITS; do
  systemctl --user enable "$unit.service" >/dev/null 2>&1 || true
done
for timer in $TIMERS; do
  systemctl --user enable --now "$timer" >/dev/null 2>&1 || {
    echo "warning: could not start $timer; enable it manually after reviewing production.env" >&2
  }
done

echo "installed units: $INSTALL_UNITS"
echo "enabled units: $UNITS"
echo "installed timers: $TIMERS"
