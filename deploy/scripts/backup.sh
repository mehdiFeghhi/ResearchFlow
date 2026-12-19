#!/usr/bin/env bash
# M9-B.6 — consistent, encrypted backup for ResearchFlow.
#
# Backs up:
#   * PostgreSQL (custom-format dump + globals/roles);
#   * the S3/MinIO object bucket (every object, hashed);
#   * Qdrant snapshots (derived, but useful for fast recovery);
#   * deployment configuration, including the LLM/embedding KEK material;
#   * per-user Hermes homes (native MEMORY.md/USER.md, skills, pending writes).
#
# Everything is encrypted with GPG symmetric AES-256. The passphrase file is
# NOT part of the backup and must be stored separately. The manifest contains
# only metadata and ciphertext hashes.
#
#   RESEARCHFLOW_BACKUP_PASSPHRASE_FILE=/secure/backup.pass \
#   deploy/scripts/backup.sh --env-file /var/lib/researchflow/config/production.env \
#     --out /var/backups/researchflow
#
# Exit code is non-zero if any artifact fails.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENV_FILE="/var/lib/researchflow/config/production.env"
OUT=""
ALLOW_UNENCRYPTED=0
RETAIN_DAYS=0
TSX="$REPO/packages/db/node_modules/.bin/tsx"
[ -x "$TSX" ] || TSX="$REPO/apps/web/node_modules/.bin/tsx"

while [ $# -gt 0 ]; do
  case "$1" in
    --env-file) ENV_FILE="$2"; shift 2 ;;
    --out) OUT="$2"; shift 2 ;;
    --allow-unencrypted) ALLOW_UNENCRYPTED=1; shift ;;
    --retain-days) RETAIN_DAYS="$2"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

[ -n "$OUT" ] || { echo "--out is required" >&2; exit 2; }
[ -f "$ENV_FILE" ] || { echo "missing env file: $ENV_FILE" >&2; exit 2; }
# shellcheck disable=SC1090
set -a; . "$ENV_FILE"; set +a

# M12 — prefer the read-only backup identity when provisioning created one.
# The application identity has delete/write permissions a backup does not need.
if [ -n "${BACKUP_ACCESS_KEY_ID:-}" ] && [ -n "${BACKUP_SECRET_ACCESS_KEY:-}" ]; then
  export S3_ACCESS_KEY_ID="$BACKUP_ACCESS_KEY_ID"
  export S3_SECRET_ACCESS_KEY="$BACKUP_SECRET_ACCESS_KEY"
fi

PG_URL="${DATABASE_URL%%\?*}"
PASS_FILE="${RESEARCHFLOW_BACKUP_PASSPHRASE_FILE:-}"
if [ -z "$PASS_FILE" ] && [ "$ALLOW_UNENCRYPTED" -ne 1 ]; then
  echo "RESEARCHFLOW_BACKUP_PASSPHRASE_FILE is required (or pass --allow-unencrypted for a local drill)" >&2
  exit 2
fi
if [ -n "$PASS_FILE" ] && [ ! -r "$PASS_FILE" ]; then
  echo "passphrase file is not readable: $PASS_FILE" >&2
  exit 2
fi

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DEST="$OUT/$STAMP"
mkdir -p "$DEST"
chmod 0700 "$DEST"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/rf-backup.XXXXXX")"
chmod 0700 "$WORK"
cleanup() { rm -rf "$WORK"; }
trap cleanup EXIT

encrypt() {
  local source="$1" target="$2"
  if [ -n "$PASS_FILE" ]; then
    gpg --batch --yes --quiet --symmetric --cipher-algo AES256 \
      --passphrase-file "$PASS_FILE" --output "$target" "$source"
  else
    cp "$source" "$target"
  fi
}

sha256_of() { sha256sum "$1" | cut -d' ' -f1; }

echo "1/6 PostgreSQL dump" >&2
pg_dump --format=custom --no-owner --no-acl --file "$WORK/postgres.dump" "$PG_URL"
encrypt "$WORK/postgres.dump" "$DEST/postgres.dump.gpg"
rm -f "$WORK/postgres.dump"
pg_dumpall --globals-only --no-role-passwords --file "$WORK/globals.sql" 2>/dev/null || \
  pg_dumpall --globals-only --file "$WORK/globals.sql"
encrypt "$WORK/globals.sql" "$DEST/globals.sql.gpg"
rm -f "$WORK/globals.sql"

echo "2/6 S3/MinIO objects" >&2
if [ ! -x "$TSX" ]; then
  echo "missing tsx binary under packages/db or apps/web node_modules" >&2
  exit 2
fi
EMBEDDING_SERVICE_URL="${EMBEDDING_SERVICE_URL:-}" QDRANT_URL="${QDRANT_URL:-}" \
  "$TSX" "$REPO/packages/storage/scripts/storage-cli.ts" backup --dir "$WORK/s3" > "$WORK/s3-summary.json"
tar -C "$WORK/s3" -cf "$WORK/s3.tar" .
encrypt "$WORK/s3.tar" "$DEST/s3.tar.gpg"
rm -rf "$WORK/s3" "$WORK/s3.tar"

echo "3/6 Qdrant snapshots" >&2
mkdir -p "$WORK/qdrant"
QDRANT_URL="${QDRANT_URL:-}"
QDRANT_URL="${QDRANT_URL%/}"
QDRANT_SUMMARY='{"collections":[]}'
if [ -n "$QDRANT_URL" ]; then
  COLLECTIONS="$(curl -fsS -H "api-key: $QDRANT_API_KEY" "$QDRANT_URL/collections" \
    | python3 -c 'import json,sys; print("\n".join(c["name"] for c in json.load(sys.stdin)["result"]["collections"]))')"
  : > "$WORK/qdrant/manifest.jsonl"
  for collection in $COLLECTIONS; do
    snapshot="$(curl -fsS -X POST -H "api-key: $QDRANT_API_KEY" \
      "$QDRANT_URL/collections/$collection/snapshots" \
      | python3 -c 'import json,sys; print(json.load(sys.stdin)["result"]["name"])')"
    curl -fsS -H "api-key: $QDRANT_API_KEY" \
      -o "$WORK/qdrant/$snapshot" "$QDRANT_URL/collections/$collection/snapshots/$snapshot"
    python3 - "$collection" "$snapshot" "$WORK/qdrant/$snapshot" >> "$WORK/qdrant/manifest.jsonl" <<'PY'
import hashlib, json, pathlib, sys
collection, snapshot, path = sys.argv[1:4]
data = pathlib.Path(path).read_bytes()
print(json.dumps({"collection": collection, "snapshot": snapshot, "bytes": len(data),
                  "sha256": hashlib.sha256(data).hexdigest()}))
PY
  done
  tar -C "$WORK/qdrant" -cf "$WORK/qdrant.tar" .
  encrypt "$WORK/qdrant.tar" "$DEST/qdrant.tar.gpg"
  rm -rf "$WORK/qdrant" "$WORK/qdrant.tar"
fi

echo "4/6 configuration" >&2
CONFIG_ROOT="$(dirname "$ENV_FILE")"
CONFIG_FILES=("$(basename "$ENV_FILE")")
for optional in minio.env embedding.env seccomp.json qdrant/config.yaml; do
  [ -f "$CONFIG_ROOT/$optional" ] && CONFIG_FILES+=("$optional")
done
tar -C "$CONFIG_ROOT" -cf "$WORK/config.tar" "${CONFIG_FILES[@]}"
encrypt "$WORK/config.tar" "$DEST/config.tar.gpg"
rm -f "$WORK/config.tar"

echo "5/6 Hermes homes" >&2
printf '{"homes":0,"files":0,"bytes":0}' > "$WORK/hermes-summary.json"
if [ -n "${AGENT_SANDBOX_ROOT:-}" ] && [ -d "$AGENT_SANDBOX_ROOT" ]; then
  python3 - "$AGENT_SANDBOX_ROOT" "$WORK/hermes" "$WORK/hermes-summary.json" <<'PY'
import hashlib, json, pathlib, shutil, sys
source = pathlib.Path(sys.argv[1])
dest = pathlib.Path(sys.argv[2])
summary_path = pathlib.Path(sys.argv[3])
selected = (".researchflow-home.json", "config.yaml", "SOUL.md", "memories", "skills", "pending")
files = []
homes = 0
for home in sorted(source.iterdir()):
    if home.is_symlink() or not home.is_dir():
        continue
    homes += 1
    for name in selected:
        item = home / name
        if item.is_symlink():
            continue
        if item.is_file():
            relative = pathlib.Path(home.name) / name
            target = dest / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(item, target)
            files.append(relative)
        elif item.is_dir():
            for path in sorted(item.rglob("*")):
                if path.is_symlink() or not path.is_file():
                    continue
                relative = pathlib.Path(home.name) / path.relative_to(home)
                target = dest / relative
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(path, target)
                files.append(relative)
entries = []
total = 0
dest.mkdir(parents=True, exist_ok=True)
for relative in files:
    data = (dest / relative).read_bytes()
    total += len(data)
    entries.append({"path": relative.as_posix(), "bytes": len(data),
                    "sha256": hashlib.sha256(data).hexdigest()})
(dest / "homes-manifest.json").write_text(json.dumps({"files": entries}, indent=2) + "\n")
summary_path.write_text(json.dumps({"homes": homes, "files": len(entries), "bytes": total}) + "\n")
PY
  if [ -f "$WORK/hermes/homes-manifest.json" ]; then
    tar -C "$WORK/hermes" -cf "$WORK/hermes-homes.tar" .
    encrypt "$WORK/hermes-homes.tar" "$DEST/hermes-homes.tar.gpg"
    rm -rf "$WORK/hermes" "$WORK/hermes-homes.tar"
  fi
fi

echo "6/6 manifest" >&2
psql "$PG_URL" -Atc "select json_build_object(
  'users',(select count(*) from \"User\"),
  'workspaces',(select count(*) from \"Workspace\"),
  'papers',(select count(*) from \"Paper\"),
  'documents',(select count(*) from \"Document\"),
  'documentChunks',(select count(*) from \"DocumentChunk\"),
  'embeddings',(select count(*) from \"Embedding\"),
  'embeddingGenerations',(select count(*) from \"EmbeddingGeneration\"),
  'agentRuns',(select count(*) from \"AgentRun\"),
  'agentEvents',(select count(*) from \"AgentRunEvent\"),
  'agentConversations',(select count(*) from \"AgentConversation\"))" > "$WORK/counts.json"
python3 - "$DEST" "$WORK/s3-summary.json" "$DATABASE_URL" "$WORK/counts.json" "$WORK/hermes-summary.json" <<'PY'
import hashlib, json, pathlib, sys
dest = pathlib.Path(sys.argv[1])
s3 = json.loads(pathlib.Path(sys.argv[2]).read_text()) if pathlib.Path(sys.argv[2]).exists() else {}
db_url = sys.argv[3]
counts = json.loads(pathlib.Path(sys.argv[4]).read_text()) if pathlib.Path(sys.argv[4]).exists() else {}
hermes = json.loads(pathlib.Path(sys.argv[5]).read_text()) if pathlib.Path(sys.argv[5]).exists() else {}
artifacts = []
for path in sorted(dest.glob("*.gpg")):
    data = path.read_bytes()
    artifacts.append({"file": path.name, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()})
manifest = {
    "createdAt": __import__("datetime").datetime.now(__import__("datetime").timezone.utc).isoformat(),
    "database": db_url.split("?")[0].rsplit("/", 1)[-1],
    "counts": counts,
    "s3": {"objectCount": s3.get("objectCount"), "totalBytes": s3.get("totalBytes")},
    "hermesHomes": hermes,
    "encryption": "gpg-symmetric-aes256" if any(a["file"].endswith(".gpg") for a in artifacts) else "none",
    "artifacts": artifacts,
}
(dest / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
print(json.dumps({"ok": True, "destination": str(dest), "artifacts": len(artifacts),
                  "s3Objects": manifest["s3"]["objectCount"], "encryption": manifest["encryption"]}))
PY

# M12 — retention is explicit and only deletes timestamp-named backup
# directories under the configured output root. It never touches the current
# backup or a directory that does not match the timestamp convention.
if [ "$RETAIN_DAYS" -gt 0 ]; then
  find "$OUT" -mindepth 1 -maxdepth 1 -type d -name '20*T*Z' -mtime "+$RETAIN_DAYS" \
    -exec rm -rf -- {} + 2>/dev/null || true
fi

python3 - "$OUT" "$DEST" "$RETAIN_DAYS" <<'PY'
import datetime, json, pathlib, sys
out = pathlib.Path(sys.argv[1]); dest = pathlib.Path(sys.argv[2]); retain = int(sys.argv[3])
(out / "last-success.json").write_text(json.dumps({
    "ok": True,
    "backup": dest.name,
    "completedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    "retentionDays": retain,
}, indent=2) + "\n")
PY
