# Upgrading ResearchFlow

ResearchFlow database migrations are **forward-only**. There is no automatic down-migration: roll back by restoring a verified backup or shipping a new forward migration.

## 1. Before upgrading

1. Read the release notes/`CHANGELOG.md` and check for new required environment variables or policy changes (`.env.example`, `deploy/env/production.env.example`).
2. Take a fresh backup and confirm you have a recent verified restore drill:
   ```bash
   RESEARCHFLOW_BACKUP_PASSPHRASE_FILE=/secure/backup.pass \
   deploy/scripts/backup.sh --env-file /path/to/.env --out /var/backups/researchflow
   ```
   Never treat an untested backup as protection. See [`BACKUP-AND-RESTORE.md`](./BACKUP-AND-RESTORE.md).
3. Confirm the current instance is healthy (`curl -fsS http://127.0.0.1:3000/api/health`).
4. Record the currently deployed image tag/digest and migration count:
   ```bash
   docker compose -f docker-compose.prod.yml exec -T postgres \
     psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc 'select count(*) from "_prisma_migrations" where finished_at is not null;'
   ```

## 2. Upgrade procedure (Compose)

```bash
# 1) Fetch the reviewed release/source and rebuild the image.
git fetch origin --tags
git switch main            # or the reviewed release tag/branch
git pull --ff-only
docker compose -f docker-compose.prod.yml build app

# 2) Apply migrations explicitly as a one-shot step.
docker compose -f docker-compose.prod.yml run --rm migrate

# 3) Recreate app/worker with the new image.
docker compose -f docker-compose.prod.yml up -d app worker

# 4) Verify.
docker compose -f docker-compose.prod.yml ps
curl -fsS http://127.0.0.1:3000/api/health
```

The `migrate` service runs `prisma migrate deploy`; it is idempotent and applies only pending migrations. Never run `prisma migrate dev` or `prisma db push` against production.

## 3. Native/systemd upgrade

```bash
git fetch origin && git switch main && git pull --ff-only
pnpm install --frozen-lockfile
pnpm db:generate
set -a; . ./.env; set +a
pnpm db:migrate:deploy
pnpm --filter @paper-viewer/web build
# restart app and worker services (systemd or your process manager)
```

## 4. Verification after upgrade

- `/api/health` reports `status: "ok"`.
- `prisma migrate status` (or the migration count query) shows all migrations applied, zero failed (`select count(*) from "_prisma_migrations" where finished_at is null` = 0).
- Sign in, open Library, confirm existing papers/PDFs and workspace data are intact.
- Upload or reprocess a document; confirm worker completes without errors.
- Run a restore drill from the pre-upgrade backup into an isolated target if the migration touched critical data.

## 5. Migration evidence and gaps

- Current schema baseline at audit time: **81 migrations** (latest `20261216120000_literature_discovery_galaxy`, additive tables/indexes). A fresh disposable PostgreSQL 16 database applied all 81 migrations with zero drift (`prisma migrate diff --exit-code` reported no difference) and 0 failed entries during the clean-install rehearsal on 2026-12-16.
- A previous milestone recorded an **80 → 81** upgrade rehearsal with no schema drift; that rehearsal was manual and is **not yet an automated CI job** (audit finding H-06). CI currently validates fresh-database migration application and drift, and runs an earlier-baseline upgrade test fixture (`P3_T01_UPGRADE_DATABASE_URL`). Add a general previous-release baseline job before relying on CI alone.
- For historical destructive migrations and legacy data moves, follow [`../P1-LEGACY-MIGRATION-RUNBOOK.md`](../P1-LEGACY-MIGRATION-RUNBOOK.md) and do not edit applied migrations.
- **Rollback:** restore the pre-upgrade backup into a verified target, or ship a new forward migration. Image rollback alone does not undo schema changes.

## 6. Release cadence

`v0.1.0` will be the first semantic-version release; `0.x` minor releases may include breaking contract changes per `docs/engineering/VERSIONING_POLICY.md`. Always read release notes and back up before upgrading.
