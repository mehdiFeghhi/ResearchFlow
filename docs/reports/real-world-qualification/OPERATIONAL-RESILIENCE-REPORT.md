# ResearchFlow — Operational Resilience Report (Backup, Recovery, Monitoring)

**Date:** 2026-12-19
**Milestone:** Real-World Deployment & Release Candidate Qualification — Phase E
**Baseline:** `b82c541b6fbef05d3b3d0936253327f1c86e6340` (`main`)
**Environment:** Isolated staging deployment with actual repository backup/restore scripts, encrypted passphrase file, local alert receiver, separate restore PostgreSQL DB/bucket/Qdrant instance.
**Verdict:** **PASS WITH DOCUMENTED LIMITATIONS** — encrypted backup, integrity verification, isolated restore, restored application workflow, disaster/failure recovery, and webhook alerts passed on the staging configuration. Backup/restore scale is a small synthetic fixture; off-host storage, installed timers, public/pager alerting, and real disk-exhaustion testing remain operator duties/limitations.

---

## 1. Backup automation readiness

| Capability | Status | Evidence / note |
|---|---|---|
| Scheduled PostgreSQL backup | **PASS (procedure)** | `deploy/scripts/backup.sh` runs `pg_dump --format=custom` + `pg_dumpall --globals-only`; systemd `researchflow-backup.timer` defined daily 02:30 UTC with randomized delay and `Persistent=true`; timer not installed in system-wide host session during this disposable staging validation. |
| MinIO/object backup | **PASS** | Storage CLI backed up every object (29 objects, 95,077 bytes) with SHA-256 manifest; used read-only backup identity, not app identity. |
| Qdrant backup | **PASS** | Snapshot created and included for collection `rf_chunks_a0eb1a1b566434da` (78 points, 1024 dims); Qdrant is derived and PostgreSQL remains canonical. |
| Configuration backup | **PASS** | Configuration archive included deployment env/config files encrypted inside artifact; contains KEK by design, protected by backup passphrase. |
| Hermes homes backup | **PASS (synthetic)** | Synthetic Hermes home (1 home, 3 selected files, 170 bytes) archived, manifest hashed (`hermes-homes.tar.gpg`). Agent is disabled in default Profile A production. |
| Encryption | **PASS** | GPG symmetric AES-256 for all 6 artifacts; passphrase file mode 0600 stored outside backup destination; manifest holds ciphertext hashes/counts only. |
| Retention | **PASS (script)** | `backup-run.sh --retain-days 14` and timestamp-directory-only retention logic reviewed/tested; no historical backup deletion performed. |
| Off-host storage | **NOT TESTED / OPERATOR DUTY** | No off-host destination/credentials available; local staging backup directory only. |
| Backup integrity verification | **PASS** | Restore verifies ciphertext SHA-256 of all 6 artifacts before decryption; corrupted artifact test failed at `ciphertext hash mismatch: postgres.dump.gpg` (exit 1) before touching targets; canonical counts/S3 hash/Qdrant point/Hermes file hash checks passed. |
| Failure notification | **PASS** | Real and simulated backup failures wrote `last-failure.json` and delivered `backup-failed` webhook (HTTP 200, bearer token present). |

---

## 2. Executed backup and restore exercise (actual staging configuration)

Data snapshot at backup time: 16 users, 6 workspaces, 29 papers/documents/generations, 78 document chunks, 78 embeddings, 29 private PDF objects (95,077 bytes), 1 synthetic Hermes home (3 files), Qdrant collection with 78 points.

| Measurement | Result |
|---|---|
| Backup command | `deploy/scripts/backup-run.sh --env-file .../production.env --out .../backups --retain-days 14` |
| Backup duration | **3,333 ms** (~3.3 s) |
| Backup artifacts | 6 encrypted artifacts (`postgres.dump.gpg`, `globals.sql.gpg`, `s3.tar.gpg`, `qdrant.tar.gpg`, `config.tar.gpg`, `hermes-homes.tar.gpg`) + `manifest.json` |
| Manifest verification | `encryption: gpg-symmetric-aes256`; counts users 16, workspaces 6, papers 29, documents 29, documentChunks 78, embeddings 78, embeddingGenerations 29, agentRuns 0; `s3Objects: 29`; `hermesHomes: 1 / 3 files` |
| Backup freshness metric | `/api/metrics` `researchflow_backup_age_seconds 0.07` immediately after success; `last-success.json` written |
| Restore command | `deploy/scripts/restore-verify.sh ... --target-db rf_rwq_restore_verify --target-bucket rf-rwq-pdfs-restore --target-qdrant-url http://127.0.0.1:16343 ... --recreate` |
| Restore duration | **9,180 ms** (~9.2 s) |
| Restore target isolation | Separate PostgreSQL DB on isolated cluster `127.0.0.1:15432`, separate bucket `rf-rwq-pdfs-restore` with bucket-scoped restore identity, separate Qdrant instance `127.0.0.1:16343`, separate Hermes restore root. Live app DB/bucket untouched. |
| Restore verification | Artifacts verified 6/6; expected counts == restored counts for all 10 tracked tables; S3 verify `expected:29 verified:29 failed:0 totalBytes:95077`; Qdrant `{"collection":"rf_chunks_...","points":78,"dimensions":1024}`; Hermes `files:3 verified:3 failed:0`; `ok:true`, `failures:[]`. |
| Restored application | Separate production Next.js 16.5.3 instance on `127.0.0.1:3301` pointed at restored DB/bucket/Qdrant/embedding: health 200 `status:ok`; login 303; private PDF download 200 with SHA-256 `a0bf0837…b8894` matching original; hybrid retrieval check **11/11** pass (`mode=hybrid`). |
| Restore guards | Live-target guard: restoring over `rf_rwq_app` refused with **exit 2** `refusing to restore over the live database`; corrupted backup artifact refused exit 1 before restore. |

### Objective measurements

- **Measured RPO:** Nominal ≤24 hours with the repository's daily timer (02:30 UTC) and no WAL/continuous archiving; off-host copy not configured. Actual data at risk window depends on operator schedule; no production-scale change rate was measured.
- **Measured RTO:** ~9.2 s restore + <1 s restored app health for the small loopback fixture, plus operator time to stop writes, switch services, and validate. This is a procedure demonstration, **not** a large-dataset sizing guarantee.
- **Data consistency:** Canonical DB counts, object SHA-256 hashes, Qdrant snapshot points/dimensions, Hermes home hashes, PDF download SHA, and hybrid retrieval citations all matched after restore.

---

## 3. Disaster and failure scenarios

| # | Scenario | Method | Result |
|---|---|---|---|
| 1 | PostgreSQL loss | Stop isolated PostgreSQL; `/api/health` 503 `database:error`; app stayed alive; restart | **PASS** — health 200, session 200, PDF SHA unchanged |
| 2 | MinIO loss | Stop MinIO; health 200 (by design); download 503 controlled error; restart | **PASS** — download 200, SHA unchanged |
| 3 | Qdrant loss | Stop Qdrant; retrieval degraded lexical `dense-unavailable`; restart | **PASS** — hybrid recovered, points retained |
| 4 | Application loss | SIGTERM app (~105 ms); restart | **PASS** — health 200, session/PDF intact |
| 5 | Worker loss | SIGTERM worker (~108 ms); queued upload remained QUEUED; restart | **PASS** — processing READY, embedding queue drained, no orphan process |
| 6 | Host restart | Actual OS reboot not performed on shared workstation; full stack stop/start simulated | **PASS (simulated)** — stop 653 ms, cold start 10,921 ms; all state/session/PDF/retrieval preserved |
| 7 | Interrupted/failed backup | Real failure during setup misconfiguration (exit 1) and simulated storage/write failure with `ulimit -f 64` (pg_dump file size exceeded, exit 153) | **PASS** — `last-failure.json` written, `backup-failed` alert delivered HTTP 200; successful backup not overwritten (separate output dir for capacity test) |
| 8 | Failed restore | Live DB target guard; corrupted artifact copy | **PASS** — exit 2 refusal / exit 1 ciphertext hash mismatch before restore; no target mutation |
| 9 | Storage capacity exhaustion | Actual disk fill **not performed** (shared host disk safety); simulated file-write limit via `ulimit -f 64` during backup | **PASS WITH LIMITATION** — write failure detected, failure recorded/alerted; app outage behavior on full disk not tested; no built-in disk capacity alert |

---

## 4. Monitoring and alerting validation

### 4.1 Implemented and exercised

| Signal / alert | Validation | Result |
|---|---|---|
| Application health probe | `healthcheck.py` against staging: app 200, PostgreSQL (via app), MinIO 200, Qdrant 200 (1 collection), embedding 200 ready model BAAI/bge-m3, worker systemd check skipped for native staging, sandbox posture 0 problems, Hermes homes bound | **PASS** (`ok: true`, failures `[]`) |
| Database connectivity | `/api/health` 503 with `database:error` during PostgreSQL stop; `researchflow_database_up` metric 1 during normal operation | **PASS** |
| Dependency health alert | MinIO stopped → `healthcheck-alert.sh` exit 1, `health-failed` webhook delivered with message `ResearchFlow health check failed: minio` and bearer token present; restarted MinIO → healthy | **PASS** |
| Backup freshness alert | `healthcheck-alert.sh --max-backup-age-hours 0` against older backup → exit 1, `backup-stale` webhook delivered; normal 36 h threshold exit 0 no alert | **PASS** |
| Backup failure alert | `backup-run.sh` failure(s) → `backup-failed` webhook delivered HTTP 200 (2 events observed, authenticated); `last-failure.json` written | **PASS** |
| Metrics endpoint | Unauthenticated/wrong token → 404; correct bearer → 200 with `researchflow_up`, `researchflow_database_up`, `researchflow_audit_spool_pending`, `researchflow_backup_age_seconds`, `researchflow_http_requests_total`, `researchflow_background_tasks{status}`, `researchflow_agent_runs{status}`; no secret-shaped content | **PASS** (bearer auth) |
| Audit trail | Workspace audit endpoint owner-only and platform audit admin-only; mutations recorded; audit spool pending metric exists | **PASS** |
| Alert payload security | Local receiver captured JSON with `source`, `kind`, `message`, `at` only; no environment/secret values; bearer token header present when configured | **PASS** |

### 4.2 Monitoring gaps (not built-in / operator responsibility)

The current repository health/alert scripts do **not** implement dedicated checks/alerts for:

- disk/filesystem capacity exhaustion,
- TLS certificate expiry,
- high CPU/memory thresholds (metrics/health grep found no such checks; container memory/PID limits are configured but no built-in alerting),
- queue backlog thresholds (metrics expose `researchflow_background_tasks` gauge; no built-in threshold alert),
- repeated authentication failures (rate limiting/logs exist; no built-in alert webhook),
- failed migration alerting (one-shot migrate service exits non-zero, no dedicated alert script).

Operators must configure external monitoring/alerting for these items (or proxy/container platform alerts). This is a documented operational limitation, not a claimed capability. Also, the alert webhook was a local receiver; no real pager/Slack/SIEM credential was available.

---

## 5. Limitations and operator duties

1. **Backup scale:** staging fixture is small (~100 KB objects, 78 embeddings); no large dataset/object-count/Qdrant/network RTO benchmark.
2. **Off-host and timers:** `researchflow-backup.timer`/`healthcheck.timer` definitions were not installed/enabled in system-wide host session; operator must install, schedule, monitor backup age, store backups and passphrase off-host with separate custody, and run periodic restore drills.
3. **Alert webhook:** tested against local loopback receiver with token; external webhook/Slack/ntfy/SIEM delivery not validated.
4. **Disk exhaustion:** simulated write failure only; real full-disk behavior and capacity alerts not validated.
5. **Restore operations:** procedure requires stopping writes/isolating before production restore and repointing services; no in-place rollback or live hot-standby failover.
6. **Qdrant canonical rebuild:** snapshot restore demonstrated; PostgreSQL-only full reindex path not executed in this milestone.
7. **Host restart:** full-stack stop/start simulation, not OS reboot.

---

## 6. Conclusion

Using the repository's actual deployment configuration and backup/restore scripts, the encrypted backup produced six verified artifacts and an isolated restore reproduced database counts, MinIO object hashes, Qdrant points/dimensions, Hermes home hashes, restored app health/login/private PDF SHA, and hybrid retrieval. Failure injection and alert delivery confirmed backup failure/health/staleness alerts and restore safety guards. Remaining gaps are scale/off-host/timer installation and external monitoring for capacity/certificate/resource/queue/auth-failure conditions, which are explicit operator duties and documented limitations.
