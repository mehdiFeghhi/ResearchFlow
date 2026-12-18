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

- Current schema on stabilized `main` has **83 migrations** (latest `20261217090000_m2_3_theme_preference`, following `20261216210000_m1_background_task_lease_fencing` and `20261216120000_literature_discovery_galaxy`). Fresh disposable PostgreSQL 16 databases applied all 83 migrations with 0 failed entries and zero drift (`prisma migrate diff --exit-code` reported no difference) during the Production Deployment & Operational Acceptance rehearsal on 2026-12-19.
- The supported previous baseline is recorded in [`packages/db/upgrade-baselines.json`](../../packages/db/upgrade-baselines.json): `pre-galaxy-main` = `20261216090000_admin_session_revocation` (80 migrations). The required CI database job creates a dedicated disposable `ci_upgrade_baseline_test` database and runs `deploy/scripts/upgrade-rehearsal.sh`, which applies the 80 baseline migrations, seeds canonical fixture rows, applies the three remaining migrations to reach **83**, verifies fixture preservation, migration counts and zero drift. The upgrade rehearsal passed locally on disposable PostgreSQL 16 (**80 → 83**, `failedMigrations: 0`, `drift: none`, fixture verified) and the upgraded database booted the production build with `/api/health` returning `status: "ok"`.
- To update the baseline for a future release line, change `packages/db/upgrade-baselines.json` deliberately in the release PR and keep the seeded fixture compatible; never edit an already-applied migration. See [`../release/M1-RELEASE-ENGINEERING.md`](../release/M1-RELEASE-ENGINEERING.md) and [`../engineering/VERSIONING_POLICY.md`](../engineering/VERSIONING_POLICY.md).
- For historical destructive migrations and legacy data moves, follow [`../P1-LEGACY-MIGRATION-RUNBOOK.md`](../P1-LEGACY-MIGRATION-RUNBOOK.md) and do not edit applied migrations.
- **Rollback:** restore the pre-upgrade backup into a verified target, or ship a new forward migration. Image rollback alone does not undo schema changes.

## 6. Release cadence

`v0.1.0` will be the first semantic-version release; `0.x` minor releases may include breaking contract changes per `docs/engineering/VERSIONING_POLICY.md`. Always read release notes and back up before upgrading.
