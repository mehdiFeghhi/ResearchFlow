# Backup and Restore

ResearchFlow ships operator scripts under `deploy/scripts/`:

- `backup.sh` — encrypted backup of PostgreSQL, S3/MinIO objects, Qdrant snapshots (if configured), configuration files, and Hermes homes (if configured).
- `restore-verify.sh` — restores a backup into an **isolated** target and verifies PostgreSQL counts, S3 object hashes, Qdrant points/dimensions, and Hermes-home hashes.
- `backup-run.sh`, `healthcheck-alert.sh`, `healthcheck.py`, `notify.py` — scheduled wrapper, alerting and health checks.
- `deploy/systemd/researchflow-backup.timer` / `.service` and `researchflow-healthcheck.timer` / `.service` — example daily backup (02:30 UTC, randomized up to 20 min, `Persistent=true`) and 5-minute health/freshness checks.

> **Status:** encrypted backup and isolated restore are **verified on a small disposable loopback fixture**. Production off-host backup, system-wide timer installation, production passphrase/KEK custody, capacity monitoring and scheduled restore drills are **not yet operational until the operator configures and verifies them on the real host**. A backup is not accepted as protection until a restore drill passes.

## 1. Requirements

- Host tools: `pg_dump`, `pg_dumpall`, `psql`, `createdb`, `dropdb`, `pg_restore`, `gpg`, `python3`, `curl`, and repository dependencies installed (`pnpm install --frozen-lockfile`), including the workspace `tsx` binary.
- `RESEARCHFLOW_BACKUP_PASSPHRASE_FILE` pointing to a readable passphrase file (mode 0600) for encrypted backups. Store the passphrase **separately** from the backups.
- `RESEARCHFLOW_BACKUP_PASSPHRASE_FILE` is present in `deploy/env/production.env.example` as an explicit path (`/var/lib/researchflow/config/backup.pass`); create the passphrase file separately, never inside the backup destination, and keep a secure copy out of band. `backup.sh` refuses without a readable passphrase file unless `--allow-unencrypted` is passed for a local drill.
- An env file (`--env-file`) with `DATABASE_URL`, S3 settings and optional `QDRANT_URL`/`QDRANT_API_KEY`, `AGENT_SANDBOX_ROOT`. Optional Qdrant/S3 variables may be absent; `backup.sh` handles an unset `QDRANT_URL`.
- A backup identity with read-only object access (`BACKUP_ACCESS_KEY_ID`/`BACKUP_SECRET_ACCESS_KEY`), separate from the bucket-scoped application identity and MinIO root identity.
- Sufficient free space at the backup destination for the compressed/encrypted database dump, objects, Qdrant snapshots and configuration archive.

## 2. Backup

```bash
RESEARCHFLOW_BACKUP_PASSPHRASE_FILE=/secure/backup.pass \
deploy/scripts/backup.sh \
  --env-file /path/to/.env \
  --out /var/backups/researchflow \
  --retain-days 14
```

- Writes a timestamped directory (`YYYYMMDDTHHMMSSZ/`) containing GPG AES-256 encrypted artifacts and a manifest with ciphertext SHA-256 hashes and non-secret counts. Artifacts include `postgres.dump.gpg`, `globals.sql.gpg`, `s3.tar.gpg`, `qdrant.tar.gpg`, `config.tar.gpg` and (when Agent homes exist) `hermes-homes.tar.gpg`.
- **The configuration archive contains the env file/KEK material by design**; protect backups accordingly and store the backup passphrase and `LLM_KEY_ENCRYPTION_SECRET` with separate custody from the backups and database.
- `--retain-days N` deletes only older timestamp-named directories after a successful backup (0 keeps everything). Prune only after a verified restore. Default wrapper retention is 14 days; choose and document an off-host retention policy.
- Writes `last-success.json` in the output root (used by metrics/healthcheck alerts). `backup-run.sh` writes `last-failure.json` and calls `notify.py` on failure; a missing webhook is reported as non-delivery, never success.

## 3. Restore drill (isolated target)

```bash
RESEARCHFLOW_BACKUP_PASSPHRASE_FILE=/secure/backup.pass \
deploy/scripts/restore-verify.sh \
  --env-file /path/to/.env \
  --backup /var/backups/researchflow/<timestamp> \
  --target-db researchflow_restore_verify \
  --target-bucket paper-pdfs-restore \
  --target-qdrant-url http://127.0.0.1:16343 \
  --target-qdrant-api-key <isolated-target-key> \
  --recreate
```

Safety behavior implemented after the release audit (PR #31):

- Refuses a `--target-db` equal to the live `DATABASE_URL` database or `POSTGRES_DB`, and a `--target-bucket` equal to the live `S3_BUCKET`.
- Requires the target DB name to include an isolation marker (`restore`, `verify`, `test`, `drill`, `scratch`, `tmp`) unless `--allow-nonstandard-target` is explicitly passed.
- Refuses encrypted backups when no passphrase file is configured; verifies ciphertext hashes and refuses corrupt artifacts before touching targets.
- Extracts `globals.sql` for inspection but applies cluster roles only with `--restore-globals` (the canonical dump restores with `--no-owner --no-acl`). Alternative: pre-provision matching roles.
- If Qdrant snapshots are present, pass `--target-qdrant-url` and `--target-qdrant-api-key` pointing at an isolated Qdrant.
- All PostgreSQL commands (`psql`, create/drop target database, `pg_restore`) derive host/port/user/password from `DATABASE_URL` in `--env-file` and replace only the database name with the isolated target; libpq `PGHOST`/`PGPORT` defaults are not relied on. The role in `DATABASE_URL` must have permission to create/drop the isolated target database (for example a dedicated restore/admin role; `CREATE DATABASE`/`DROP DATABASE` are not granted by default to an application role).
- The script creates the target bucket with the S3 credentials from `--env-file` unless you pass `--target-s3-access-key` and `--target-s3-secret-key`. In Compose the application identity is bucket-scoped to the live bucket and cannot create a separate restore bucket: pre-provision the isolated target bucket and pass a bucket-scoped restore identity via those flags (recommended), or use drill-only credentials permitted to create/use the target bucket. Never use the live app credentials as a restore admin.
- Writes `restore-report.json` into the backup directory. A backup is not accepted until the drill passes.

## 4. Verified rehearsal evidence

### 4.1 Historical rehearsal (2026-12-16, M1)

Disposable PostgreSQL/MinIO clean-install fixture (1 user, 1 workspace, 1 paper, 2 chunks, 1 S3 object 1,323 bytes): encrypted backup produced 4 artifacts; isolated restore verified equal counts, S3 `1/1` hash, `"ok": true`; guard tests refused live DB/live bucket/non-isolated target names. That rehearsal did **not** include Qdrant snapshots, Hermes homes or applying cluster globals.

### 4.2 Full staging rehearsal (2026-12-19, real-world qualification)

Recorded in [`OPERATIONAL-RESILIENCE-REPORT.md`](../reports/real-world-qualification/OPERATIONAL-RESILIENCE-REPORT.md) and [`BACKUP-AND-DISASTER-RECOVERY-REPORT.md`](../reports/production-acceptance/BACKUP-AND-DISASTER-RECOVERY-REPORT.md):

- Staging data: 16 users, 6 workspaces, 29 papers/documents/generations, 78 document chunks/embeddings, 29 private PDF objects (95,077 bytes), 1 synthetic Hermes home (3 files), Qdrant collection with 78 points (1024-dim).
- `backup-run.sh --env-file .../production.env --out .../backups --retain-days 14`: completed in **3,333 ms**; 6 encrypted GPG AES-256 artifacts + manifest; `s3Objects: 29`; counts matched DB; `/api/metrics` `researchflow_backup_age_seconds 0.07` immediately after success; `last-success.json` written.
- `restore-verify.sh` into isolated DB `rf_rwq_restore_verify`, separate bucket `rf-rwq-pdfs-restore`, separate Qdrant instance (port 16343) and separate Hermes root: completed in **9,180 ms**; artifacts verified 6/6; expected counts == restored counts across 10 tracked tables; S3 `expected:29 verified:29 failed:0 totalBytes:95077`; Qdrant `{"points":78,"dimensions":1024}`; Hermes `files:3 verified:3 failed:0`; `ok:true`, `failures:[]`.
- Restored application (separate production instance on port 3301 pointed at restored DB/bucket/Qdrant/embedding): health 200, login 303, private PDF download SHA-256 matched fixture, hybrid retrieval **11/11** pass.
- Guards: live-DB target refused exit 2; corrupted backup artifact refused exit 1 before restore; independent production-acceptance rehearsal also verified Hermes homes 616/616 files and live-bucket guard.
- Alert delivery: real/simulated backup failure wrote `last-failure.json` and delivered `backup-failed` webhook (HTTP 200, bearer token present) to a local authenticated receiver; stale-backup alert with `--max-backup-age-hours 0` delivered `backup-stale`; dependency-health failure delivered `health-failed`; payload contained only `source`, `kind`, `message`, `at`, no secrets.
- Limitations: tiny fixture on loopback; timer definitions were not installed/enabled system-wide in the disposable validation session; **off-host copy was not configured/tested**; webhook was a local receiver, not a production pager/SIEM; real disk exhaustion was not tested (simulated with `ulimit` write failure).

## 5. Production operational requirements (not yet operational until verified on the host)

| Requirement | Current capability / evidence | Production status / operator action |
|---|---|---|
| **Backup schedule** | Repository systemd timer daily 02:30 UTC with up to 20 min randomized delay and `Persistent=true`; wrapper/manual scripts tested. | **Operator must install/enable and monitor the timer** (or equivalent scheduler). A more frequent schedule may be chosen; no WAL/continuous archiving is implemented. |
| **Off-host destination** | Scripts support any `--out` directory; staging wrote only to local `/tmp` and no off-host copy exists. | **NOT operational/verified.** Configure encrypted backup copy to a separate host/object store with access controls; verify integrity and restore from that copy. |
| **Encryption and key management** | GPG symmetric AES-256; passphrase file mode 0600 outside destination; manifest hashes ciphertext; encrypted config archive contains KEK; separate `LLM_KEY_ENCRYPTION_SECRET`. | Operator owns passphrase/KEK custody (separate from backups), rotation/escrow and revocation procedure; losing passphrase/KEK makes backups/provider keys unrecoverable; protect artifact access. No HSM/cloud KMS integration claimed. |
| **Retention policy** | `--retain-days` (default wrapper 14 days) deletes only older timestamp directories after success; prune only after verified restore. | Operator chooses retention satisfying policy, verifies pruning and keeps at least one recent restore-verified off-host copy. |
| **Restore procedure** | `restore-verify.sh` isolated-target guards, hash/count verification, optional Qdrant/Hermes, restored-app workflow validated on fixture. | Stop writes/isolate production, restore into verified isolated target (or planned cutover), repoint app/worker/storage/Qdrant configs, validate login/PDF/retrieval, record report/duration. No in-place schema rollback or hot standby. |
| **Restore verification** | Counts, S3 hashes, Qdrant points/dimensions, Hermes file hashes, restored app login/PDF SHA/hybrid retrieval passed. | Repeat on a schedule (e.g. after schema/upgrade changes and at least periodically); record dataset size, duration, report path. |
| **RPO / RTO assumptions** | Daily timer implies **nominal RPO up to ~24 h** (no WAL/continuous archiving). Measured restore ~9.2 s + <1 s health on a tiny loopback fixture; backup ~3.3 s. | **Not a guaranteed production SLA.** Actual RPO depends on schedule/off-host lag; RTO depends on dataset size, object count, network/storage throughput, Qdrant snapshot size, key custody/decryption, operator response and cutover time. Accept or improve; no production-scale benchmark was run. |
| **Backup failure detection** | `backup-run.sh` records `last-failure.json`, exits non-zero, invokes `notify.py`; `last-success.json` freshness exposed via `/api/metrics`; `healthcheck-alert.sh` alerts on stale/missing status. Local authenticated webhook delivery verified. | Configure production alert destination and test; monitor backup job exit/units; do not treat missing webhook as success. |
| **Storage capacity monitoring** | No built-in disk/capacity alert; disk-full behavior on app was not tested; simulated write failure during backup was detected/alerted. | Operator must externally monitor host/filesystem/volume free space/inodes, backup destination capacity/growth and log/audit-spool volume; alert before exhaustion; test pruning/off-host transfer. |

## 6. Restore to a new host (disaster recovery)

1. Provision new PostgreSQL/MinIO/Qdrant/data paths and host tools/dependencies.
2. Restore the backup into isolated targets with `restore-verify.sh` first; confirm the report is `ok` and hashes/counts match.
3. Point the app's `DATABASE_URL`, S3 settings, Qdrant settings and configuration (including KEK and `AUTH_SECRET`) at the restored targets.
4. Start app/worker, verify `/api/health`, sign-in, Library PDF download, worker processing and hybrid/lexical retrieval.
5. Rotate credentials if compromise is suspected; invalidate sessions via user/admin controls.
6. Keep the pre-restore state isolated until validation is complete; record the drill/incident outcome.
