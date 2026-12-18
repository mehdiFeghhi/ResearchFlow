# ResearchFlow — Backup and Disaster Recovery Report

**Date:** 2026-12-19
**Milestone:** Production Deployment & Operational Acceptance — Phase E
**Baseline:** `b3ba7cac9a739809fcf7f40bfed4816ccbd37a9b`; operational fixes PR [#53](https://github.com/mehdiFeghhi/ResearchFlow/pull/53)
**Verdict:** **PASS WITH DOCUMENTED LIMITATIONS** — encrypted backup, integrity verification, isolated restoration of PostgreSQL + MinIO + Qdrant + configuration + Hermes homes, and restored application startup/critical workflow were demonstrated. Scale/network RTO, off-host storage, scheduled alert webhook and large-data tests remain operator responsibilities.

---

## 1. Procedure and safety

- Scripts reviewed and used from the repository: `deploy/scripts/backup.sh`, `restore-verify.sh`, `backup-run.sh`, `healthcheck.py`, `notify.py`, systemd backup/healthcheck timer units.
- Backup set: PostgreSQL custom dump (`pg_dump --format=custom` + globals), every S3/MinIO object with manifest counts, Qdrant collection snapshots, deployment config files (including KEK material), per-user Hermes homes (selected memory/skills/pending/config/ownership files), and a manifest with ciphertext SHA-256 hashes and non-secret counts.
- Encryption: GPG symmetric AES-256 using a separate mode-0600 passphrase file outside the backup destination; the passphrase file was not included in backup artifacts. Reports contain no secret values.
- Isolation: all databases, buckets, Qdrant instances and backup targets were disposable local resources (`/tmp/opencode/rf-prod-accept`) on loopback; no production or user data was touched. Restore tested into a new database (`rf_prod_accept_restore_verify`), new bucket (`rf-accept-pdfs-restore`), separate restore Qdrant instance (port 16343), and separate bucket/DB for the Hermes-home test.
- Guard check: `restore-verify.sh` invoked with the live target database (`rf_prod_accept_app`) was refused with exit code 2: `refusing to restore over the live database 'rf_prod_accept_app'`. Restore refuses encrypted backups without passphrase, live DB/bucket targets, and non-isolated-looking target DB names unless explicitly overridden.

## 2. Executed backup / restore rehearsals

Local application data at backup time: 1 owner workspace, 1 sample PDF paper with 2 extracted chunks, 1 embedding generation and 2 embeddings, 2 registered users (second from SMTP signup test), 1 private object (1,323 bytes), Qdrant collection with 2 points (1024-dim), and after Agent test 2 per-user Hermes home directories.

| Test | Result | Measured details |
|---|---|---|
| Backup #1 (core: PostgreSQL + S3 + Qdrant + config) | **PASS** | Completed in ~3 s; 5 encrypted artifacts (`postgres.dump.gpg`, `globals.sql.gpg`, `s3.tar.gpg`, `qdrant.tar.gpg`, `config.tar.gpg`) + `manifest.json`; `s3Objects: 1`; manifest counts matched DB; encryption `gpg-symmetric-aes256`; `last-success.json` written. |
| Restore #1 into clean isolated targets | **PASS** | Completed in ~9 s; exit 0; `restore-report.json` `ok: true`; expected counts == restored counts (`users:2, workspaces:1, papers:1, documents:1, documentChunks:2, embeddings:2, embeddingGenerations:1, agentRuns:0, agentEvents:0, agentConversations:0`); S3 verify `expected:1, verified:1, failed:0, totalBytes:1323`; Qdrant restore `{"collection":"rf_chunks_a0eb1a1b566434da","points":2,"dimensions":1024}`; failures `[]`. |
| Backup #2 including Hermes homes | **PASS** | Completed in ~4 s; 6 encrypted artifacts including `hermes-homes.tar.gpg`; Hermes summary `homes: 2, files: 616, bytes: 5367282`; S3 object count 1. |
| Restore #2 including Hermes homes | **PASS** | Completed in ~10 s into fresh DB/bucket/hermes root; `ok: true`; S3 verify 1/1 verified; Hermes homes restored `files: 616, verified: 616, failed: 0, failures: []`; DB counts matched; Qdrant snapshot restored 2 points. |
| Restored application startup | **PASS** | Started a second production Next.js 16.5.3 instance on port 3301 pointed at restored DB/bucket/Qdrant; `/api/health` 200 `{"status":"ok",...}`. Initial attempt intentionally/accidentally used MinIO root as app identity and production startup refused it (positive fail-closed validation); provisioned an isolated target bucket-scoped identity and restarted successfully. |
| Restored critical workflow | **PASS** | Authenticated login with restored owner credentials returned 303; authenticated private PDF download SHA-256 matched `a0bf083757c3802677b00ac5c641a9afc8269bfa3d12cb3ed19d96f6b56b8894`; hybrid retrieval via restored Qdrant passed **10/10 checks** (`mode=hybrid`, 2 items, canonical citations, full coverage) using restored DB/bucket/Qdrant. |

## 3. RPO / RTO assessment

- **Backup cadence / RPO:** repository systemd timer `researchflow-backup.timer` is configured daily at 02:30 UTC with up to 20 min randomized delay and `Persistent=true`; retention is operator-controlled (`--retain-days`, default wrapper 14 days, documentation recommends off-host copy). With daily backups, nominal RPO is up to ~24 hours unless the operator schedules more frequent backups or WAL/continuous archiving (not currently implemented in scripts). No off-host copy was configured/tested in this local rehearsal.
- **Restore timing / RTO:** measured local disposable restore took ~9–10 s plus restored app startup (<1 s health) for a tiny fixture on loopback; backup took ~3–4 s. These numbers demonstrate the procedure and are **not** a production sizing guarantee; production RTO depends on dataset size, object count, network/storage throughput, Qdrant snapshot size, secret custody/decryption, DNS/proxy switch-over and operator response time. One clear operational runbook step remains: stop writes / isolate before restoring production and repoint app/worker/Qdrant config at restored targets.
- **Failure detection:** backup freshness is written to `last-success.json` and exposed as `researchflow_backup_age_seconds` (verified via `/api/metrics`); `backup-run.sh` writes `last-failure.json` and calls `notify.py` on failure; `healthcheck-alert.sh` alerts on stale backup. Live alert webhook delivery was not tested (no webhook credentials).

## 4. Limitations / conditions

1. **Fixture scale:** local rehearsal used a small disposable dataset on loopback; no large object-count / Qdrant-size / concurrent-load restore benchmark was performed.
2. **Off-host and scheduling:** timer definitions and scripts were reviewed; systemd timers were not installed/enabled in the disposable session. Operator must schedule, monitor backup age, store backups/keys off-host and test restores periodically.
3. **Alert webhook:** notification code was exercised only at script/unit level; no real webhook endpoint or paging delivery.
4. **Configuration secrets:** the encrypted config archive contains KEK/secrets by design; backup access is sensitive and passphrase/KEK must be stored separately with documented custody.
5. **Qdrant authoritative rebuild:** snapshot restore was demonstrated; PostgreSQL is canonical and `m9b6-reindex.ts` exists for rebuild. A full rebuild-from-PostgreSQL-only path was not executed in this milestone (snapshot restore passed).
6. **Globals/roles:** restore script extracts `globals.sql` and does not apply cluster roles unless `--restore-globals` is passed; local cluster used trust/disposable roles. Production should provision roles explicitly or use the documented flag.
7. **Rollback/upgrade:** backup restore is the validated rollback path; no in-place schema rollback exists (migrations are forward-only).

## 5. Conclusion

A complete encrypted backup and isolated restore rehearsal — including application startup, private PDF integrity, hybrid retrieval via restored Qdrant, and Hermes-home hash verification — succeeded with no failures. The procedure qualifies as a working disaster-recovery baseline with the operator duties and scale/environment limitations above explicitly recorded.
