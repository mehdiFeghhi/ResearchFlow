# Backup and Restore

ResearchFlow ships operator scripts under `deploy/scripts/`:

- `backup.sh` — encrypted backup of PostgreSQL, S3/MinIO objects, Qdrant snapshots (if configured), configuration files, and Hermes homes (if configured).
- `restore-verify.sh` — restores a backup into an **isolated** target and verifies PostgreSQL counts, S3 object hashes, and Hermes-home hashes.
- `backup-run.sh`, `healthcheck-alert.sh`, `healthcheck.py`, `notify.py` — scheduled wrapper, alerting and health checks.

## 1. Requirements

- Host tools: `pg_dump`, `pg_dumpall`, `psql`, `createdb`, `dropdb`, `pg_restore`, `gpg`, `python3`, `curl`, and repository dependencies installed (`pnpm install --frozen-lockfile`), including the workspace `tsx` binary.
- `RESEARCHFLOW_BACKUP_PASSPHRASE_FILE` pointing to a readable passphrase file (mode 0600) for encrypted backups. Store the passphrase **separately** from the backups.
- `RESEARCHFLOW_BACKUP_PASSPHRASE_FILE` is present in `deploy/env/production.env.example` as an explicit path (`/var/lib/researchflow/config/backup.pass`); create the passphrase file separately, never inside the backup destination, and keep a secure copy out of band. `backup.sh` refuses without a readable passphrase file unless `--allow-unencrypted` is passed for a local drill.
- An env file (`--env-file`) with `DATABASE_URL`, S3 settings and optional `QDRANT_URL`/`QDRANT_API_KEY`, `AGENT_SANDBOX_ROOT`. Optional Qdrant/S3 variables may be absent; `backup.sh` handles an unset `QDRANT_URL`.

## 2. Backup

```bash
RESEARCHFLOW_BACKUP_PASSPHRASE_FILE=/secure/backup.pass \
deploy/scripts/backup.sh \
  --env-file /path/to/.env \
  --out /var/backups/researchflow \
  --retain-days 14
```

- Writes a timestamped directory (`YYYYMMDDTHHMMSSZ/`) containing GPG AES-256 encrypted artifacts and a manifest with ciphertext SHA-256 hashes and non-secret counts. The configuration archive contains the env file/KEK material, so protect backups accordingly.
- `--retain-days N` deletes only older timestamp-named directories after a successful backup (0 keeps everything). Prune only after a verified restore.
- Writes `last-success.json` in the output root (used by metrics/healthcheck alerts).

## 3. Restore drill (isolated target)

```bash
RESEARCHFLOW_BACKUP_PASSPHRASE_FILE=/secure/backup.pass \
deploy/scripts/restore-verify.sh \
  --env-file /path/to/.env \
  --backup /var/backups/researchflow/<timestamp> \
  --target-db researchflow_restore_verify \
  --target-bucket paper-pdfs-restore \
  --recreate
```

Safety behavior implemented after the release audit (PR #31):

- Refuses a `--target-db` equal to the live `DATABASE_URL` database or `POSTGRES_DB`, and a `--target-bucket` equal to the live `S3_BUCKET`.
- Requires the target DB name to include an isolation marker (`restore`, `verify`, `test`, `drill`, `scratch`, `tmp`) unless `--allow-nonstandard-target` is explicitly passed.
- Refuses encrypted backups when no passphrase file is configured.
- Extracts `globals.sql` for inspection but applies cluster roles only with `--restore-globals` (the canonical dump restores with `--no-owner --no-acl`). Alternative: pre-provision matching roles.
- If Qdrant snapshots are present, pass `--target-qdrant-url` and `--target-qdrant-api-key` pointing at an isolated Qdrant.
- Writes `restore-report.json` into the backup directory. A backup is not accepted until the drill passes.

## 4. Verified rehearsal (2026-12-16)

Against the disposable PostgreSQL/MinIO clean-install rehearsal (1 user, 1 workspace, 1 paper, 1 file, 2 chunks, 1 S3 object, 1323 bytes):

1. `backup.sh --env-file <rehearsal .env> --out <tmp>/out` with a GPG passphrase file → exit 0, encrypted manifest with 4 artifacts (`postgres.dump.gpg`, `globals.sql.gpg`, `s3.tar.gpg`, `config.tar.gpg`), `s3Objects: 1`, `encryption: gpg-symmetric-aes256`.
2. `restore-verify.sh --target-db rf_release_restore_verify --target-bucket rf-release-restore --recreate` → exit 0; `restore-report.json`: `"ok": true`; expected/restored counts equal (`users:1, workspaces:1, papers:1, documents:1, documentChunks:2, ...`); S3 verification `ok: true, expected:1, verified:1, failed:0, totalBytes:1323`; Hermes `restored:false` (no `AGENT_SANDBOX_ROOT`); `failures: []`.
3. Guard tests: live DB target refused (exit 2), live bucket target refused (exit 2), non-isolated DB name refused (exit 2).

**Limitations:** the rehearsal did not include Qdrant snapshots, Hermes homes or applying cluster globals; it used a single generated MinIO identity rather than a separate restore identity. The restore target was a fresh local PostgreSQL database; no retention deletion was exercised. Back up the passphrase and `LLM_KEY_ENCRYPTION_SECRET` separately from backup artifacts. On the M1 final candidate, shell syntax (`bash -n`) passed for the backup/restore scripts; an automated CI shell-script test suite was not added and remains a documented limitation (see `docs/release/M1-BLOCKER-RESOLUTION-REPORT.md`, H-05).

## 5. Restore to a new host (disaster recovery)

1. Provision new PostgreSQL/MinIO/Qdrant/data paths and host tools/dependencies.
2. Restore the backup into isolated targets with `restore-verify.sh` first; confirm the report is `ok`.
3. Point the app's `DATABASE_URL`, S3 settings, Qdrant settings and configuration (including KEK and `AUTH_SECRET`) at the restored targets.
4. Start app/worker, verify `/api/health`, sign-in, Library PDF download, and worker processing.
5. Rotate credentials if compromise is suspected; invalidate sessions via user/admin controls.
