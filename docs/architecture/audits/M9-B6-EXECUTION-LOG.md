# M9-B.6 — Execution Log

**Date:** 2026-12-12
**Branch:** `feat/m9b6-deployment-readiness`
**Baseline:** `main` `fa3a848d70dbf4435f09bc30b75d6c7cc8052f9d`
**Feature commit:** `9a3e22eb506df444ac0c1a95ca7acf85a1aac18e`
**Merge commit:** `af03ccdff46ddcedc6739200eb27a7f92d41ee3c`
**Post-merge tree:** `973a61af174df2573a34e8c734b5e71dd155383c`

## 0. Scope discipline

Work was limited to deployment readiness: infrastructure, persistence,
security revalidation, backup/restore, observability and documentation. No
M9-C feature, no Agent architecture change, no retrieval-model change and no UI
work.

## 1. Repository and host audit

| Check | Result |
|---|---|
| `git status` | clean on `main`; M9-B.5 present (`fa3a848`) |
| Remote `main` | `fa3a848d70dbf4435f09bc30b75d6c7cc8052f9d` |
| Unrelated worktree | `paper-viewer` at `ff0436b`, 14 uncommitted changes — untouched |
| Docker / Podman | not installed |
| crun | 1.31 static bundle at `/tmp/opencode/podman-static/...` |
| systemd user manager | running; scopes work |
| PostgreSQL | native 16.14, persistent Homebrew data directory |
| MinIO | native `RELEASE.2025-09-07T16-13-09Z`; no `mc` client |
| Qdrant | native 1.19.2 on a temporary path; **no collections** |
| Embedding | BAAI/bge-m3, 5617a9f6…, 1024 dims, live |
| App/worker | stopped; production build absent |
| Dense metadata | 132 `Embedding` rows / 44 generations in PostgreSQL |

The empty Qdrant volume was the same M9-B.5 limitation, now recoverable from
canonical PostgreSQL.

## 2. Plan and branch

Created `docs/architecture/audits/M9-B6-READINESS-PLAN.md`, then branched
`feat/m9b6-deployment-readiness`. Persistent root created at
`/home/mehd/researchflow` for validation (documented production default
`/var/lib/researchflow`).

## 3. Deployment artifacts

- Rewrote `docker-compose.prod.yml`: Qdrant with API key/health/volumes,
  optional embedding profile, app/worker health checks, pinned tags, shared
  env anchor, log rotation, explicit host-native Agent rule.
- Added `services/embedding-service/Dockerfile`.
- Added `deploy/systemd/researchflow-{app,worker,qdrant,minio,embedding}.service`.
- Added `deploy/scripts/install-systemd.sh`, `healthcheck.py`, `backup.sh`,
  `restore-verify.sh`, `storage-cli.ts` (in the storage package for dependency
  resolution).
- Added `deploy/env/production.env.example`.
- Corrected `.env.example`: driver `oci`, OCI runtime paths/digest, CPU and
  Landlock settings, plugin path note.

## 4. Persistent data plane

1. Cloned the evaluation database into `researchflow_m9b6_prod` with
   `pg_dump -Fc` / `pg_restore`; `prisma migrate deploy` reported no pending
   migrations.
2. Moved Qdrant to `/home/mehd/researchflow/qdrant` with a new API key and
   persistent storage/snapshots.
3. Started MinIO with `/home/mehd/researchflow/minio/data`; created
   `paper-pdfs` and `paper-pdfs-restore` through the S3 CLI.
4. Installed and started app/worker/Qdrant/MinIO as systemd user units.
5. `/api/health` → `{"status":"ok"}`.

## 5. Dense index rebuild

`apps/web/scripts/m9b6-reindex.ts`:
- dry run: 44 generations, 3 points each, one collection
  `rf_chunks_a0eb1a1b566434da`;
- real run: **132 points**, 1024 dims, Cosine; generations marked READY and
  embeddings UPSERTED.
- Qdrant collection verified: `points_count=132`, `size=1024`,
  `distance=Cosine`.

## 6. Production build and service model

`pnpm --filter @paper-viewer/web build` failed once because the new retrieval
probe selected a non-existent `DocumentChunk.documentVersion` relation. Fixed
by resolving the version and current pointer explicitly; rebuild succeeded.
The build typechecks `apps/web/scripts`, so the probe is covered.

Systemd units started successfully. Required config gap found at runtime:
`AGENT_HERMES_PLUGIN_PATH` was missing from the production env, so the first
Agent run failed closed with
`The ResearchFlow Hermes plugin source is missing`. Added the setting; the run
then succeeded. `.env.example` now documents the production requirement.

## 7. Real document upload

Created a minimal valid PDF and uploaded it to `…-paper-15` through
`POST /api/w/<ws>/files` with a real session cookie.
- object key `workspaces/…/files/c04d931f….pdf`, 692 bytes;
- worker extracted with `unpdf@1.6.2`, 1 page, version READY;
- chunking and embedding.index jobs completed;
- MinIO SHA-256 equals `PaperFile.sha256`.

## 8. Agent runtime on persistent roots

| Run | Result |
|---|---|
| English | `SUCCEEDED`, 1 tool, 202 events, 5 canonical citations |
| User B | `SUCCEEDED`, no workspace-A data |
| Isolation | **15/15** |
| Replay | 202 events; resume 5 → 196; 0 duplicates |
| Cancellation | `CANCELLED` |
| Kill/recovery | `PAUSED` → new PID 195119 / `:45751` → `SUCCEEDED` |
| Security probe | ABI 7, exec/TCP EACCES, zero caps, seccomp 2, egress 401/403, no host route |
| CPU benchmark | 0.994 core governed vs 7.991 unbound |

Two isolation failures appeared twice and were diagnosed, not ignored:
1. The first 13/15 was caused by running isolation concurrently with the
   lifecycle suite, which re-provisions sandboxes. Re-running alone after both
   users had live sandboxes returned 15/15.
2. After a worker restart, sandbox B's container survived but its in-process
   host relay did not, so direct endpoint probes failed. Running one B request
   re-provisioned the relay (new PID/endpoint); isolation then returned 15/15.
   This behavior is now documented in the operations guide.

## 9. Host security prerequisites

- Landlock ABI 7 present; probe enforced.
- AppArmor: kernel enabled; `apparmor_parser` refuses without root; no profile
  attached. Documented root procedure; Landlock remains the enforced MAC.
- cgroup: user slice delegates `memory pids`; a `CPUQuota=50%` scope had **no**
  `cpu.max` or `cpu.weight`, confirming the quota is inert. Affinity ceiling is
  enforced and measured.
- No Docker/Podman: Compose could not be executed; the host-native data plane
  was exercised instead with the same endpoints and persistence contracts.

## 10. Backup and restore drill

Backup:
- PostgreSQL custom dump 695,662 B; globals 399 B;
- S3 objects 1,146 B; Qdrant snapshot 1,262,793 B; config 4,990 B;
- all encrypted with GPG AES-256; manifest hashes recorded; passphrase in a
  separate 0600 file.

Restore:
- fresh DB `researchflow_m9b6_restore`, fresh bucket `paper-pdfs-restore`,
  isolated Qdrant `:6340`, second app `:3001`;
- 5/5 ciphertext hashes; row counts identical for all ten checked tables;
- 1/1 object hash verified; 133 Qdrant points at 1024 dims;
- restored retrieval: hybrid, 46/46 dense, full coverage, citations canonical,
  pagination disjoint, cross-workspace 404.

Defects fixed during the drill:
- `pg_dump` rejects Prisma's `?schema=public`; the scripts strip the query
  string for libpq tools.
- The backup/restore count query referenced a non-existent `AgentEvent` table;
  corrected to `AgentRunEvent`.
- A second Qdrant instance could not bind `:6334` because the primary uses it
  for gRPC; the isolated instance was moved to `:6340/6341`.

## 11. Restart and persistence

Restarted Qdrant, MinIO, app, worker and PostgreSQL. After restart:
- health matrix `ok`;
- document object still present and hash-identical;
- 133 chunks / 133 embeddings / 11,131 events preserved;
- retrieval still hybrid with full dense coverage.

## 12. Tests

| Suite | Result |
|---|---|
| Web | **1547 passed / 444 skipped** (183 files passed, 42 skipped) |
| Core | **233 passed** |
| Database | **110 passed / 205 skipped** |
| Storage | **2 passed** |
| Agent (targeted) | **90 passed** |
| Lint / typecheck | pass |
| Production build | pass |
| Prisma validate | pass |
| `git diff --check` | pass |
| Python compile / shell syntax | pass |

## 13. Remaining host actions

1. Load an AppArmor (or SELinux) profile as root and re-verify.
2. Delegate the `cpu` controller and verify `cpu.max`.
3. Install Docker/Compose on the target host and execute the Compose data plane.
4. Terminate TLS and run the browser suite over HTTPS.
5. Confirm the deployed Qdrant minor version (1.20.3 pinned; 1.19.2 validated).
6. Keep the KEK and backup passphrase off-host in separate stores.

## 14. Verdict

`PASS WITH DOCUMENTED LIMITATIONS`. All acceptance gates were exercised with
real services; the remaining gaps are host prerequisites, not untested
application claims. No M9-C work was started.
