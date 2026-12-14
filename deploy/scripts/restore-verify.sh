#!/usr/bin/env bash
# M9-B.6 — restore a ResearchFlow backup into an ISOLATED target and verify it.
#
# This is the executable half of the restore drill. It never restores over the
# production database or bucket: the caller must pass new target names.
#
#   deploy/scripts/restore-verify.sh \
#     --backup /var/backups/researchflow/20261212T190000Z \
#     --target-db researchflow_restore_verify \
#     --target-bucket paper-pdfs-restore \
#     --target-qdrant-url http://127.0.0.1:6334 \
#     --target-qdrant-api-key "$QDRANT_RESTORE_KEY" \
#     --recreate
#
# The script decrypts the backup into a 0700 work directory, restores
# PostgreSQL and every S3 object, restores Qdrant snapshots, and compares
# canonical row counts and object hashes with the backup manifest. It does not
# start an application; run `apps/web/scripts/m9b6-retrieval-check.ts` against
# the restored instance afterwards.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENV_FILE="/var/lib/researchflow/config/production.env"
BACKUP=""
TARGET_DB=""
TARGET_BUCKET=""
TARGET_QDRANT_URL=""
TARGET_QDRANT_KEY="${QDRANT_RESTORE_API_KEY:-}"
TARGET_HERMES_ROOT=""
RECREATE=0
TARGET_S3_ACCESS_KEY=""
TARGET_S3_SECRET_KEY=""
TSX="$REPO/node_modules/.pnpm/tsx@4.22.4/node_modules/tsx/dist/cli.mjs"

while [ $# -gt 0 ]; do
  case "$1" in
    --env-file) ENV_FILE="$2"; shift 2 ;;
    --backup) BACKUP="$2"; shift 2 ;;
    --target-db) TARGET_DB="$2"; shift 2 ;;
    --target-bucket) TARGET_BUCKET="$2"; shift 2 ;;
    --target-qdrant-url) TARGET_QDRANT_URL="$2"; shift 2 ;;
    --target-qdrant-api-key) TARGET_QDRANT_KEY="$2"; shift 2 ;;
    --target-hermes-root) TARGET_HERMES_ROOT="$2"; shift 2 ;;
    --target-s3-access-key) TARGET_S3_ACCESS_KEY="$2"; shift 2 ;;
    --target-s3-secret-key) TARGET_S3_SECRET_KEY="$2"; shift 2 ;;
    --recreate) RECREATE=1; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

[ -n "$BACKUP" ] || { echo "--backup is required" >&2; exit 2; }
[ -n "$TARGET_DB" ] || { echo "--target-db is required" >&2; exit 2; }
[ -n "$TARGET_BUCKET" ] || { echo "--target-bucket is required" >&2; exit 2; }
[ -f "$BACKUP/manifest.json" ] || { echo "missing $BACKUP/manifest.json" >&2; exit 2; }
# shellcheck disable=SC1090
set -a; . "$ENV_FILE"; set +a

# M12 — an isolated restore may use a dedicated restore/admin identity. It is
# never the application's runtime identity, which is scoped to the live bucket.
if [ -n "$TARGET_S3_ACCESS_KEY" ]; then
  export S3_ACCESS_KEY_ID="$TARGET_S3_ACCESS_KEY"
fi
if [ -n "$TARGET_S3_SECRET_KEY" ]; then
  export S3_SECRET_ACCESS_KEY="$TARGET_S3_SECRET_KEY"
fi

PASS_FILE="${RESEARCHFLOW_BACKUP_PASSPHRASE_FILE:-}"
if [ -n "$PASS_FILE" ] && [ ! -r "$PASS_FILE" ]; then
  echo "passphrase file is not readable: $PASS_FILE" >&2
  exit 2
fi

WORK="$(mktemp -d "${TMPDIR:-/tmp}/rf-restore.XXXXXX")"
chmod 0700 "$WORK"
cleanup() { rm -rf "$WORK"; }
trap cleanup EXIT

decrypt() {
  local source="$1" target="$2"
  if [ -n "$PASS_FILE" ]; then
    gpg --batch --yes --quiet --decrypt --passphrase-file "$PASS_FILE" --output "$target" "$source"
  else
    cp "$source" "$target"
  fi
}

echo "1/6 decrypt and verify artifacts" >&2
python3 - "$BACKUP" "$WORK" <<'PY'
import hashlib, json, pathlib, sys
backup = pathlib.Path(sys.argv[1]); work = pathlib.Path(sys.argv[2])
manifest = json.loads((backup / "manifest.json").read_text())
for artifact in manifest["artifacts"]:
    path = backup / artifact["file"]
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    if digest != artifact["sha256"]:
        raise SystemExit(f"ciphertext hash mismatch: {artifact['file']}")
print(json.dumps({"artifactsVerified": len(manifest["artifacts"])}))
PY
for name in postgres.dump globals.sql s3.tar qdrant.tar config.tar hermes-homes.tar; do
  [ -f "$BACKUP/$name.gpg" ] || [ -f "$BACKUP/$name" ] || continue
  if [ -f "$BACKUP/$name.gpg" ]; then decrypt "$BACKUP/$name.gpg" "$WORK/$name"; else cp "$BACKUP/$name" "$WORK/$name"; fi
done

echo "2/6 PostgreSQL restore into $TARGET_DB" >&2
if psql -d postgres -Atc "select 1 from pg_database where datname='$TARGET_DB'" | grep -q 1; then
  [ "$RECREATE" -eq 1 ] || { echo "target database exists; pass --recreate" >&2; exit 2; }
  dropdb "$TARGET_DB"
fi
createdb "$TARGET_DB"
pg_restore --no-owner --no-acl --exit-on-error -d "$TARGET_DB" "$WORK/postgres.dump"

echo "3/6 S3 object restore into $TARGET_BUCKET" >&2
mkdir -p "$WORK/s3"
tar -C "$WORK/s3" -xf "$WORK/s3.tar"
# The restore target may not exist; create it with the explicit restore
# identity before writing objects. The application identity cannot do this.
S3_BUCKET="$TARGET_BUCKET" node "$REPO/packages/storage/scripts/create-bucket.mjs" >/dev/null
S3_BUCKET="$TARGET_BUCKET" node "$TSX" "$REPO/packages/storage/scripts/storage-cli.ts" restore --dir "$WORK/s3" --bucket "$TARGET_BUCKET" > "$WORK/s3-restore.json"
S3_BUCKET="$TARGET_BUCKET" node "$TSX" "$REPO/packages/storage/scripts/storage-cli.ts" verify --dir "$WORK/s3" --bucket "$TARGET_BUCKET" > "$WORK/s3-verify.json"
cat "$WORK/s3-verify.json"

echo "4/6 Qdrant snapshot restore" >&2
QDRANT_RESULT='{"collections":[]}'
if [ -f "$WORK/qdrant.tar" ]; then
  mkdir -p "$WORK/qdrant"
  tar -C "$WORK/qdrant" -xf "$WORK/qdrant.tar"
  [ -n "$TARGET_QDRANT_URL" ] || { echo "--target-qdrant-url is required to restore snapshots" >&2; exit 2; }
  [ -n "$TARGET_QDRANT_KEY" ] || { echo "--target-qdrant-api-key is required" >&2; exit 2; }
  QDRANT_RESULT="$(python3 - "$WORK/qdrant" "$TARGET_QDRANT_URL" "$TARGET_QDRANT_KEY" "$RECREATE" <<'PY'
import json, pathlib, subprocess, sys, urllib.request
root = pathlib.Path(sys.argv[1]); url = sys.argv[2].rstrip("/"); key = sys.argv[3]; recreate = sys.argv[4] == "1"
result = []
for line in (root / "manifest.jsonl").read_text().splitlines():
    if not line.strip(): continue
    entry = json.loads(line)
    collection = entry["collection"]
    if recreate:
        req = urllib.request.Request(f"{url}/collections/{collection}", method="DELETE", headers={"api-key": key})
        try:
            urllib.request.urlopen(req, timeout=30)
        except Exception:
            pass
    path = root / entry["snapshot"]
    subprocess.run([
        "curl", "-fsS", "-X", "POST",
        f"{url}/collections/{collection}/snapshots/upload?priority=snapshot",
        "-H", f"api-key: {key}",
        "-F", f"snapshot=@{path}"
    ], check=True, capture_output=True)
    info = json.load(urllib.request.urlopen(urllib.request.Request(
        f"{url}/collections/{collection}", headers={"api-key": key}), timeout=30))
    result.append({"collection": collection, "points": info["result"]["points_count"],
                   "dimensions": info["result"]["config"]["params"]["vectors"]["size"]})
print(json.dumps({"collections": result}))
PY
)"
  echo "$QDRANT_RESULT"
fi

echo "5/6 Hermes homes" >&2
printf '{"ok":true,"restored":false,"files":0,"failed":0}' > "$WORK/hermes-verify.json"
if [ -f "$WORK/hermes-homes.tar" ]; then
  TARGET_HERMES="${TARGET_HERMES_ROOT:-$WORK/hermes-restored}"
  install -d -m 0700 "$TARGET_HERMES"
  tar -C "$TARGET_HERMES" -xf "$WORK/hermes-homes.tar"
  python3 - "$TARGET_HERMES" "$WORK/hermes-verify.json" <<'PY'
import hashlib, json, pathlib, sys
root = pathlib.Path(sys.argv[1])
out = pathlib.Path(sys.argv[2])
manifest = json.loads((root / "homes-manifest.json").read_text())
verified = 0
failures = []
for entry in manifest.get("files", []):
    path = root / entry["path"]
    try:
        data = path.read_bytes()
    except OSError:
        failures.append(f"missing: {entry['path']}")
        continue
    if len(data) != entry["bytes"] or hashlib.sha256(data).hexdigest() != entry["sha256"]:
        failures.append(f"hash mismatch: {entry['path']}")
    else:
        verified += 1
report = {"ok": not failures, "restored": True, "root": str(root),
          "files": len(manifest.get("files", [])), "verified": verified, "failed": len(failures),
          "failures": failures}
out.write_text(json.dumps(report, indent=2) + "\n")
print(json.dumps(report))
if failures:
    raise SystemExit(1)
PY
fi

echo "6/6 canonical verification" >&2
python3 - "$WORK" "$TARGET_DB" "$BACKUP" "$TARGET_BUCKET" <<'PY'
import json, pathlib, subprocess, sys
work = pathlib.Path(sys.argv[1]); target_db = sys.argv[2]; backup = pathlib.Path(sys.argv[3]); bucket = sys.argv[4]
manifest = json.loads((backup / "manifest.json").read_text())
query = """select json_build_object(
  'users',(select count(*) from "User"),
  'workspaces',(select count(*) from "Workspace"),
  'papers',(select count(*) from "Paper"),
  'documents',(select count(*) from "Document"),
  'documentChunks',(select count(*) from "DocumentChunk"),
  'embeddings',(select count(*) from "Embedding"),
  'embeddingGenerations',(select count(*) from "EmbeddingGeneration"),
  'agentRuns',(select count(*) from "AgentRun"),
  'agentEvents',(select count(*) from "AgentRunEvent"),
  'agentConversations',(select count(*) from "AgentConversation"))"""
restored = json.loads(subprocess.check_output(["psql", "-d", target_db, "-Atc", query], text=True))
s3_verify = json.loads((work / "s3-verify.json").read_text())
hermes_verify = json.loads((work / "hermes-verify.json").read_text()) if (work / "hermes-verify.json").exists() else {}
failures = []
for key, expected in (manifest.get("counts") or {}).items():
    if restored.get(key) != expected:
        failures.append(f"{key}: expected {expected}, got {restored.get(key)}")
if (manifest.get("s3") or {}).get("objectCount") not in (None, 0) and not s3_verify.get("ok"):
    failures.append("S3 object hash verification failed")
if hermes_verify.get("restored") and not hermes_verify.get("ok"):
    failures.append("Hermes home restore verification failed")
report = {
    "ok": not failures,
    "targetDatabase": target_db,
    "targetBucket": bucket,
    "expectedCounts": manifest.get("counts"),
    "restoredCounts": restored,
    "s3": s3_verify,
    "hermes": hermes_verify,
    "failures": failures,
}
(work / "restore-report.json").write_text(json.dumps(report, indent=2) + "\n")
print(json.dumps(report, indent=2))
if failures:
    raise SystemExit(1)
PY
cp "$WORK/restore-report.json" "$BACKUP/restore-report.json"
echo "restore verified; report: $BACKUP/restore-report.json" >&2
