#!/usr/bin/env bash
# M1 — general database upgrade rehearsal.
#
# Applies every migration up to the checked-in supported baseline to a
# disposable database, seeds canonical rows, then applies the remaining
# migrations to the current schema and verifies data preservation, migration
# status and zero schema drift. Used by the required CI database job and
# runnable locally against a disposable PostgreSQL database.
#
#   UPGRADE_BASELINE_DATABASE_URL=postgresql://.../ci_upgrade_baseline_test \
#     deploy/scripts/upgrade-rehearsal.sh
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BASELINE_FILE="$REPO/packages/db/upgrade-baselines.json"
URL="${UPGRADE_BASELINE_DATABASE_URL:-}"
[ -n "$URL" ] || { echo "UPGRADE_BASELINE_DATABASE_URL is required" >&2; exit 2; }

# Disposable-target safety: never run this destructive fixture against a
# production-looking database. The database name must contain both markers.
PSQL_URL="${URL%%\?*}"
DB_NAME="$(python3 - "$URL" <<'PY'
import sys, urllib.parse
u = urllib.parse.urlparse(sys.argv[1])
name = u.path.lstrip("/")
print(name)
PY
)"
[ -n "$DB_NAME" ] || { echo "cannot parse database name from URL" >&2; exit 2; }
case "$DB_NAME" in
  *upgrade*test*|*test*upgrade*) ;;
  *)
    echo "refusing upgrade rehearsal target '$DB_NAME': database name must contain 'upgrade' and 'test'" >&2
    exit 2
    ;;
esac

BASELINE_MIGRATION="$(python3 - "$BASELINE_FILE" <<'PY'
import json, sys
data = json.load(open(sys.argv[1]))
baselines = data.get("supportedUpgradeBaselines") or []
if not baselines:
    raise SystemExit("no supportedUpgradeBaselines configured")
print(baselines[0]["migration"])
PY
)"
BASELINE_MIGRATION_EXISTS=0
for dir in "$REPO"/packages/db/prisma/migrations/*/; do
  if [ "$(basename "$dir")" = "$BASELINE_MIGRATION" ]; then
    BASELINE_MIGRATION_EXISTS=1
    break
  fi
done
[ "$BASELINE_MIGRATION_EXISTS" -eq 1 ] || {
  echo "baseline migration '$BASELINE_MIGRATION' not found in prisma/migrations" >&2
  exit 2
}

TMP="$(mktemp -d "${TMPDIR:-/tmp}/researchflow-upgrade-XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/migrations"
cp "$REPO/packages/db/prisma/schema.prisma" "$TMP/schema.prisma"
cp "$REPO/packages/db/prisma/migrations/migration_lock.toml" "$TMP/migrations/migration_lock.toml"

baseline_count=0
total_count=0
for dir in "$REPO"/packages/db/prisma/migrations/*/; do
  name="$(basename "$dir")"
  total_count=$((total_count + 1))
  if [ "$name" = "$BASELINE_MIGRATION" ]; then
    cp -R "$dir" "$TMP/migrations/$name"
    baseline_count=$total_count
    break
  fi
  cp -R "$dir" "$TMP/migrations/$name"
done
[ "$baseline_count" -gt 0 ] || { echo "failed to copy baseline migrations" >&2; exit 2; }
# Count all migrations after the baseline too (for the summary/assertion).
total_count="$(find "$REPO/packages/db/prisma/migrations" -mindepth 1 -maxdepth 1 -type d | wc -l | tr -d ' ')"
[ "$total_count" -gt "$baseline_count" ] || {
  echo "no migrations after baseline '$BASELINE_MIGRATION' (total=$total_count)" >&2
  exit 2
}

echo "== baseline: $BASELINE_MIGRATION ($baseline_count of $total_count migrations) =="
DATABASE_URL="$URL" DIRECT_URL="$URL" \
  pnpm --filter @paper-viewer/db exec prisma migrate deploy --schema "$TMP/schema.prisma"

applied_baseline="$(psql "$PSQL_URL" -Atc 'select count(*) from "_prisma_migrations" where finished_at is not null;')"
[ "$applied_baseline" -eq "$baseline_count" ] || {
  echo "baseline migration count mismatch: applied=$applied_baseline expected=$baseline_count" >&2
  exit 1
}

echo "== seeding fixture on baseline schema =="
# SQL is used here because the current Prisma Client selects columns added by
# migrations after the baseline (e.g. Galaxy columns on Paper).
psql "$PSQL_URL" -At -v ON_ERROR_STOP=1 <<'SQL' > "$TMP/fixture-seed.json"
INSERT INTO "User" ("id", "email", "passwordHash", "name", "createdAt", "updatedAt")
VALUES ('m1_upgrade_user', 'm1-upgrade-fixture@example.test', 'upgrade-fixture-not-a-login', 'M1 Upgrade Fixture', NOW(), NOW());
INSERT INTO "Workspace" ("id", "name", "status", "createdById", "createdAt", "updatedAt")
VALUES ('m1_upgrade_ws', 'M1 Upgrade Fixture Workspace', 'ACTIVE', 'm1_upgrade_user', NOW(), NOW());
INSERT INTO "WorkspaceMembership" ("id", "workspaceId", "userId", "role", "status", "createdAt")
VALUES ('m1_upgrade_membership', 'm1_upgrade_ws', 'm1_upgrade_user', 'owner', 'ACTIVE', NOW());
INSERT INTO "Paper" ("id", "title", "authors", "source", "sourceId", "createdAt", "updatedAt")
VALUES ('m1_upgrade_paper', 'M1 Upgrade Fixture Paper', '[{"name":"Upgrade Fixture"}]'::jsonb, 'test', 'm1-upgrade-fixture', NOW(), NOW());
SELECT '{"seeded":true,"userId":"m1_upgrade_user","workspaceId":"m1_upgrade_ws","membershipId":"m1_upgrade_membership","paperId":"m1_upgrade_paper"}';
SQL
# psql -At emits the JSON row plus an INSERT/command tag summary line; keep the JSON line only.
grep '^{' "$TMP/fixture-seed.json" | tail -1 > "$TMP/fixture-seed-clean.json"
mv "$TMP/fixture-seed-clean.json" "$TMP/fixture-seed.json"
cat "$TMP/fixture-seed.json"

echo "== applying remaining migrations to current schema =="
DATABASE_URL="$URL" DIRECT_URL="$URL" \
  pnpm --filter @paper-viewer/db exec prisma migrate deploy \
    --schema "$REPO/packages/db/prisma/schema.prisma"

applied_total="$(psql "$PSQL_URL" -Atc 'select count(*) from "_prisma_migrations" where finished_at is not null;')"
failed_total="$(psql "$PSQL_URL" -Atc 'select count(*) from "_prisma_migrations" where finished_at is null;')"
[ "$applied_total" -eq "$total_count" ] || {
  echo "post-upgrade migration count mismatch: applied=$applied_total expected=$total_count" >&2
  exit 1
}
[ "$failed_total" -eq 0 ] || { echo "failed migrations after upgrade: $failed_total" >&2; exit 1; }

echo "== verifying fixture, status and drift =="
DATABASE_URL="$URL" DIRECT_URL="$URL" \
  pnpm --filter @paper-viewer/db exec tsx scripts/upgrade-fixture.ts > "$TMP/fixture-verify.json"
cat "$TMP/fixture-verify.json"
python3 - "$TMP/fixture-verify.json" <<'PY'
import json, sys
result = json.load(open(sys.argv[1]))
if not result.get("verified"):
    raise SystemExit("fixture verification failed after upgrade")
PY

DATABASE_URL="$URL" DIRECT_URL="$URL" \
  pnpm --filter @paper-viewer/db exec prisma migrate status --schema "$REPO/packages/db/prisma/schema.prisma"
DATABASE_URL="$URL" DIRECT_URL="$URL" \
  pnpm --filter @paper-viewer/db exec prisma migrate diff \
    --from-url "$URL" \
    --to-schema-datamodel "$REPO/packages/db/prisma/schema.prisma" \
    --exit-code

python3 - "$BASELINE_MIGRATION" "$baseline_count" "$total_count" "$applied_total" "$failed_total" "$TMP/fixture-seed.json" "$TMP/fixture-verify.json" <<'PY'
import json, sys
baseline, baseline_count, total, applied, failed, seed_path, verify_path = sys.argv[1:]
print(json.dumps({
    "ok": True,
    "baselineMigration": baseline,
    "baselineMigrations": int(baseline_count),
    "totalMigrations": int(total),
    "appliedMigrations": int(applied),
    "failedMigrations": int(failed),
    "drift": "none",
    "fixtureSeed": json.load(open(seed_path)),
    "fixtureVerify": json.load(open(verify_path))
}, indent=2))
PY
