# ResearchFlow — Deployment Rehearsal Evidence

**Date:** 2026-12-19
**Baseline:** `ca01676f0d074afab2ffb75ce07c202e731d94c5` (`main`, PR #55)
**Fix branch:** `fix/deployment-config-and-restore` (PR #56, commit `3f9db53fd96c08a8f2d799be87a4d2d8fcc6e9d3`); merged `main` `65591310825694befdf42d0865a6219f44429b44`
**Execution environment:** isolated `/tmp/opencode/rf-prq-stage` + `/tmp/opencode/rf-prq-worktree`; loopback-only; host has no Docker daemon; existing user services on ports 5432/6333/9000/11434 were not touched.

> **No public deployment, production credential, tag, release or registry publication occurred.** Production-like secrets were generated locally only for this rehearsal and were never committed; a scan of rehearsal logs/evidence for all 20 generated secret values found **0 leaks** (alert receiver capture excluded because it is the test endpoint itself, which records its own bearer token header).

---

## 1. Component topology of the rehearsal

| Component | Detail |
|---|---|
| PostgreSQL | 16.14 isolated cluster, port 25432, users `rfadmin`/`rfapp`, DB `rf_prq_app`; upgrade test DB `rf_prq_upgrade_test` |
| MinIO | local binary `RELEASE.2025-09-07T16-13-09Z`, ports 29000/29001; bucket `rf-prq-pdfs` provisioned via repo `deploy/minio/provision.sh`; separate bucket-scoped app identity, read-only backup identity, separate restore identity |
| Qdrant | exact `v1.20.3`, ports 26333/26334, API key enforced; separate restore Qdrant instance port 26343 with separate key |
| Embedding | real BGE-M3 model (`/home/mehd/models/bge-m3`), `m5-v1`, 1024-d L2, port 28001, API key required |
| SMTP | local TLS STARTTLS + AUTH server port 22525, capturing messages |
| Alert receiver | local HTTP webhook port 28091, bearer auth, records JSONL |
| Reverse proxy | Apache TLS 1.3 with local CA on port 23443, HSTS/CSP headers, XFF overwrite |
| App | clean exact-lockfile build, Node `v24.24.0`, Next.js `16.5.3`, production build + start, port 23000 |
| Worker | `task-worker.ts` separate process consuming queued document processing |
| Env | `/tmp/opencode/rf-prq-stage/env/production.env` derived from `deploy/env/production.env.example`; template-defect copy retained separately |

---

## 2. Fresh initialization, configuration, migrations, startup

| Step | Evidence observed | Result |
|---|---|---|
| Exact lockfile install/build | `pnpm install --frozen-lockfile` in clean worktree; Next.js `16.5.3`; Node `v24.24.0`; production build succeeded | **PASS** |
| Fresh DB init | 83 migrations applied to empty DB `rf_prq_app` | **PASS** |
| Upgrade DB init | 80-migration DB migrated to 83 migrations without destructive changes | **PASS** |
| Template-derived production config | On `ca01676`, validation failed: `EMBEDDING_SERVICE_API_KEY is required when EMBEDDING_SERVICE_URL is configured` (template had URL enabled with blank key). After PR #56 template fix, validation passes | **FIXED in PR #56** |
| Weak-secret fail-closed | `AUTH_SECRET=CHANGE_ME_AUTH_SECRET` → `CRITICAL APPLICATION_CONFIGURATION_INVALID` structured log, `/api/health` 500, startup refused | **PASS** |
| App startup health | `/api/health` 200 `{"status":"ok","checks":{"env":"ok","database":"ok","logSink":"ok","auditSpoolPending":0}}` | **PASS** |
| MinIO provisioning | Repo provision script created bucket/policies; forbidden bucket and admin calls denied for app/backup identities | **PASS** |
| TLS proxy | TLS 1.3 local CA; HSTS/CSP/security headers; plain HTTP 400; XFF overwrite configured | **PASS (local CA)** |
| Embedding service auth | unauth `/embed` 401; authenticated returned 2×1024-d vectors | **PASS** |
| Qdrant auth | unauth API 401 | **PASS** |

---

## 3. Functional workflow rehearsal — 47/47 checks passed

Script `/tmp/opencode/rf-prq-stage/rehearsal.py`; log `evidence/rehearsal-workflow.log`; state `evidence/workflow-state.json`.

| Area | Checks | Result |
|---|---|---|
| Bootstrap / owner init | `/bootstrap` creates initial owner (303→`/`), secure session cookie, workspace "Research Team" initialized; second `/bootstrap` does not create another owner (303→`/login`) | **4/4 PASS** |
| Login / logout / session scoping | valid login 303; second owner session reads workspaces 200; logout revokes current session only | **4/4 PASS** |
| Signup / email verification / workspace | generic accepted 202; unverified has no workspace and cannot create one (`403 EMAIL_UNVERIFIED`); over local TLS SMTP; verification token single-use; verified member creates second workspace 201 | **7/7 PASS** |
| Password reset / revocation | generic redirect; reset email delivered over TLS SMTP; reset completes; previous sessions revoked; new password works; old password rejected | **5/5 PASS** |
| Tenant isolation | non-member API 404; owner reading foreign workspace B 404; unauth PDF 401; cross-tenant PDF 404 | **4/4 PASS** |
| PDF upload / worker processing | upload 200, SHA-256 `a0bf083757c3802677b00ac5c641a9afc8269bfa3d12cb3ed19d96f6b56b8894`; worker processed to `READY` (2 pages, `unpdf@1.6.2`, chunk set/embedding generation ready); owner private download SHA matches | **4/4 PASS** |
| Hybrid retrieval | `mode=hybrid`, `degraded=[]`, 1 eligible doc covered, 2 dense candidates validated, 2 canonical evidence items | **2/2 PASS** |
| Research task | task created 201 (`TODO`, `HIGH`) | **1/1 PASS** |
| Journey | Journey created 201; owner path created; task node added; snapshot returns path; paper node added | **5/5 PASS** |
| Galaxy | internal library search returns uploaded paper | **1/1 PASS** |
| LLM provider | Ollama workspace connection created 201; connection test returned 2 models healthy; draft test succeeded | **3/3 PASS** |
| Agent | `AGENT_ENABLED=false` → conversation create 404 `AGENT_DISABLED`, conversation creation disabled | **2/2 PASS** |
| Metrics auth | unauth 404; cookie-only 404; bearer 200 with gauges | **3/3 PASS** |
| Platform admin | owner `/api/admin/health` 200; non-platform member 403 | **2/2 PASS** |

**Total: 47 passed, 0 failed.**

Additional evidence:

- **Retrieval check script:** `apps/web/scripts/m9b6-retrieval-check.ts` run through the TLS proxy against the rehearsal instance; output stored in `evidence/retrieval-check.json`.
- **Scholarly discovery:** live `POST /galaxy/search` with scholarly scope returned OpenAlex results (3 items); unknown provider rejected `400 INVALID_PROVIDER`. Live search depends on outbound internet and is an optional capability.
- **Admin UI APIs:** `/api/admin/overview`, `/logs`, `/audit`, `/health`, `/providers` all returned 200 for the platform owner.
- **Metrics after backup:** `researchflow_backup_age_seconds 187.047`, `researchflow_database_up 1`, `researchflow_audit_spool_pending 0`, task counts zero, agent run counts zero.

---

## 4. Restart, outage and recovery evidence

| Scenario | Action | Observed behavior | Recovery | Result |
|---|---|---|---|---|
| App + worker restart | Killed app and worker; verified port down (`health_while_down=000`, curl HTTP 000); restarted both | Health recovered 200 | Session cookie still valid after restart; workspace list 200; PDF byte-identical SHA; retrieval `mode=hybrid` | **PASS** |
| Worker outage / backlog | Killed worker; uploaded new PDF via API | Upload accepted; processing state remained `QUEUED` while worker down (no silent loss) | Restarted worker → state reached `READY`; hybrid retrieval returned 2 items for original paper | **PASS** |
| MinIO outage | Killed MinIO | `/api/health` stayed 200 (DB/log sink healthy); PDF download returned 503 with structured `STORAGE_DOWNLOAD_FAILED` log (`ECONNREFUSED`, retryable infrastructure category) | Restart MinIO → PDF download 200 | **PASS** |
| Qdrant outage | Killed Qdrant | Health 200; retrieval degraded gracefully to `mode=lexical`, `degraded=[{"code":"dense-unavailable","retriever":"dense"}]` | Restart Qdrant → `mode=hybrid`, `degraded=[]` | **PASS** |
| Embedding outage | Killed embedding service | Health 200; retrieval degraded to `mode=lexical`, `degraded=[{"code":"embedding-failed","retriever":"dense"}]` | Restart embedding → `mode=hybrid`, `degraded=[]` | **PASS** |
| PostgreSQL outage | Stopped PostgreSQL | `/api/health` 503 `{"status":"error","checks":{"env":"ok","database":"error","logSink":"ok","auditSpoolPending":0}}`; app process stayed alive (no crash loop) | Started PostgreSQL → health 200; workspaces 200; PDF 200; retrieval `hybrid` | **PASS** |
| Invalid configuration | Started app with weak `AUTH_SECRET` | Structured `CRITICAL APPLICATION_CONFIGURATION_INVALID`; `/api/health` 500; process did not serve requests; supervisor timeout would kill lingering process | Fail-closed | **PASS** |

Application log evidence showed structured error context without secret leakage (e.g. `AUTHORIZATION_SECURITY AUTHZ_ACCESS_DENIED`, `FILE_STORAGE STORAGE_DOWNLOAD_FAILED`, `EXTERNAL_INTEGRATIONS INTEGRATION_REQUEST_FAILED`).

---

## 5. Backup and restore rehearsal

### 5.1 Backup

**Pre-fix failure reproduced on `ca01676`:**

```
1/6 PostgreSQL dump
2/6 S3/MinIO objects
3/6 Qdrant snapshots
4/6 configuration
5/6 Hermes homes
Traceback ... FileNotFoundError: '/tmp/rf-backup.../hermes/homes-manifest.json'
```

`backup-run.sh` exited 1, wrote `last-failure.json`, and delivered `backup-failed` alert (HTTP 200, bearer token). Cause: `backup.sh` assumed the Hermes home directory existed whenever `AGENT_SANDBOX_ROOT` existed.

**After PR #56 fix (`backup.sh` creates the directory):**

```
1/6 PostgreSQL dump
2/6 S3/MinIO objects
3/6 Qdrant snapshots
4/6 configuration
5/6 Hermes homes
6/6 manifest
{"ok": true, "destination": ".../backups/20261219T162917Z", "artifacts": 6, "s3Objects": 2, "encryption": "gpg-symmetric-aes256"}
```

Artifacts (all encrypted, SHA-256 recorded in `manifest.json`):

| Artifact | Bytes | SHA-256 |
|---|---|---|
| `config.tar.gpg` | 5,178 | `73e76af644206b2f2f572630159b4ad70b58928e8efffd7f767cd134f0782872` |
| `globals.sql.gpg` | 400 | `00affa355ad77c164abe90c907c666c7a9f0213cf15a0ebea543c8e95f0cc284` |
| `hermes-homes.tar.gpg` | 251 | `6f453ce5acf3c0f93b330a73b993f129df0b709b6619a09f57287ace43a4fbe2` |
| `postgres.dump.gpg` | 88,491 | `e18189aa2c758b1be0bea034098b6bbaca9f50509c75f158e8d5ff346377e282` |
| `qdrant.tar.gpg` | 181,042 | `1f35fd978e5520e690d1e9b215d595b69bf0385c998c4c5fad770a0f8155a916` |
| `s3.tar.gpg` | 3,905 | `81d1029e0231716b0352e2b9cf7a5c719d947e5b12b165f28d22560dbf59c891` |

Manifest counts: users 2, workspaces 2, papers 2, documents 2, documentChunks 14, embeddings 14, embeddingGenerations 2, agentRuns/Events/Conversations 0; S3 objectCount 2, totalBytes 31,001; Hermes homes 0. `last-success.json` written with backup ID `20261219T162917Z`.

### 5.2 Restore — pre-fix defect reproduced safely

On `ca01676`, `restore-verify.sh` was executed with isolated env and `PGHOST=127.0.0.1 PGPORT=1 ...` guard (so libpq defaults could not reach any real cluster). Output:

```
2/6 PostgreSQL restore into rf_prq_restore_verify
psql: error: connection to server at "127.0.0.1", port 1 failed: Connection refused
createdb: error: connection to server at "127.0.0.1", port 1 failed: Connection refused
```

Confirms the script ignored `DATABASE_URL` host/port (and would have used the default local cluster/port 5432). Target DB was not created on the isolated server.

### 5.3 Restore — after PR #56 fix

Executed into isolated target DB `rf_prq_restore_verify` (on port 25432), isolated bucket `rf-prq-restore` with bucket-scoped restore identity, separate Qdrant port 26343 with separate API key.

```
1/6 decrypt and verify artifacts
{"artifactsVerified": 6, "encryption": "gpg-symmetric-aes256"}
2/6 PostgreSQL restore into rf_prq_restore_verify
3/6 S3 object restore into rf-prq-restore
{"ok":true,"command":"verify","bucket":"rf-prq-restore","expected":2,"verified":2,"failed":0,"totalBytes":31001}
4/6 Qdrant snapshot restore
{"collections": [{"collection": "rf_chunks_a0eb1a1b566434da", "points": 14, "dimensions": 1024}]}
5/6 Hermes homes
{"ok": true, "restored": true, ... "files": 0, "verified": 0, "failed": 0, "failures": []}
6/6 canonical verification
{"ok": true, "targetDatabase": "rf_prq_restore_verify", "targetBucket": "rf-prq-restore",
 "expectedCounts": {...}, "restoredCounts": {...equal...}, "s3": {...2/2...}, "failures": []}
restore verified; report: .../restore-report.json
```

Notes: the application role `rfapp` lacked `CREATEDB` on first attempt (`ERROR: permission denied to create database`), so the isolated rehearsal granted `CREATEDB` to `rfapp` for the restore target; this operational requirement is now documented (use a dedicated restore/admin role or grant target DB creation). Live-DB guard prevents restoring over `rf_prq_app`.

**Restored application smoke** (app process started against restored DB/S3/Qdrant on port 23001):

```
restored_health={"status":"ok","checks":{"env":"ok","database":"ok","logSink":"ok","auditSpoolPending":0}}
restored_workspaces=200
restored_pdf_sha=a0bf083757c3802677b00ac5c641a9afc8269bfa3d12cb3ed19d96f6b56b8894
restored_retrieval_mode=hybrid items=5 degraded=[]
```

**Merged-main re-verification:** after PR #56 merged (`main` = `65591310825694befdf42d0865a6219f44429b44`), `deploy/scripts/restore-verify.sh` from merged `main` was executed again with `--recreate` against the isolated target DB/bucket/Qdrant; exit 0, report `ok:true`, counts equal, S3 verified 2/2, `failures:[]`. Log: `evidence/restore-merged-main.log`.

### 5.4 Safety guards (fixed script)

| Guard | Command outcome |
|---|---|
| Target equals live database | exit 2: `refusing to restore over the live database 'rf_prq_app'` |
| Target equals live bucket | exit 2: `refusing to restore over the live bucket 'rf-prq-pdfs'` |
| Corrupted/tampered backup ciphertext | exit 1: `ciphertext hash mismatch: postgres.dump.gpg` |

### 5.5 Backup/alert checks

- `healthcheck-alert.sh --app-url ... --backup-dir ... --max-backup-age-hours 36 --state-dir ... --skip-systemd` with no backup status → exit 1 and `backup-stale` webhook `"ResearchFlow backup status file is missing"`.
- After successful backup, `--max-backup-age-hours 0` → exit 1 and `backup-stale` webhook (`ResearchFlow has no successful backup newer than 0h`), proving age-threshold alert path.
- `notify.py --kind rehearsal` → `{"delivered": true, "status": 200, "kind": "rehearsal"}`.
- Alert receiver captured: `backup-failed` (from pre-fix crash), `backup-stale` (missing status), `backup-stale` (age threshold), `rehearsal`, all with expected bearer token.

---

## 6. Cleanup and isolation

All rehearsal services ran on non-default loopback ports from `/tmp/opencode/rf-prq-stage`; existing user services were not started/stopped. No generated secret was committed. The primary repository working tree was not used for edits or builds; deliverables live in an isolated docs worktree/branch.

---

## 7. Rehearsal verdict

**PASS for all executed scenarios after PR #56 fixes**, with evidence preserved in the staging directory referenced above. Failures/limitations are recorded in [`OUTSTANDING-ISSUES-REGISTER.md`](./OUTSTANDING-ISSUES-REGISTER.md) and begin with:
- no local Docker runtime (container runtime behavior verified by CI + static review);
- public host/DNS/public CA TLS/firewall not validated;
- off-host backup, schedules, production key custody and external monitoring not operational;
- hosted/paid integrations and Agent production enablement not validated/authorized.
