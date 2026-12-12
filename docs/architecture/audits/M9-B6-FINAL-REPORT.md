# M9-B.6 — Deployment Environment Readiness — Final Report

**Verdict:** `PASS WITH DOCUMENTED LIMITATIONS`
**Date:** 2026-12-12
**Repository:** `github.com/mehdiFeghhi/ResearchFlow`
**Baseline:** `main` at `fa3a848d70dbf4435f09bc30b75d6c7cc8052f9d` (M9-B.5)
**Hermes image:** `researchflow/hermes-agent:1.0.0-rf.3`
**Image digest:** `sha256:23c30af4feb3fe75277dbf0f9ee0f2a7e7d148fbf6fea0699c1dc9b072d8f882`

---

## 1. Executive summary

M9-B.6 turns the validated M9-B.5 runtime into a deployable, persistent
production-like environment and proves it with real services.

| Readiness gate | Result |
|---|---|
| Reproducible production deployment | **PASS with limitation** — host-native systemd application plane + persistent data plane; Compose and embedding image provided but not executed (no container engine on the validation host) |
| Persistent canonical storage | **PASS** — PostgreSQL restart preserved every row |
| Durable document storage | **PASS** — real upload, MinIO SHA-256 verified before/after restart |
| Functional dense and hybrid retrieval | **PASS** — dense rebuilt from PostgreSQL; hybrid mode, full coverage, canonical citations, pagination |
| Real OCI Agent execution | **PASS** — English run `SUCCEEDED`, canonical citations, one core, seccomp, Landlock |
| Verified security controls | **PASS with limitations** — Landlock and CPU affinity enforced; AppArmor and cgroup quota need root prerequisites |
| Backup and isolated restore | **PASS** — encrypted backup, fresh DB/bucket/Qdrant, identical counts and object hashes, retrieval re-tested |
| Production-like end-to-end validation | **PASS with limitation** — production build through systemd and real HTTP APIs; browser-over-TLS suite not run on this host |
| Deployment documentation | **PASS** — architecture, prerequisites, install, operations, backup/restore, upgrade/rollback, checklist |

The verdict is not a plain `PASS` for three reasons, each stated precisely in
§9: AppArmor cannot be loaded unprivileged here, the cgroup `cpu` controller is
not delegated (the affinity ceiling is enforced instead), and the Compose file
could not be executed because Docker/Podman is not installed on the validation
host. None of these is silently bypassed; every control that is claimed is
measured, and every control that is not available fails closed or is documented
as a host prerequisite.

## 2. What was implemented

| Area | Change |
|---|---|
| Deployment model | Documented hybrid topology: host-native app/worker/Hermes supervisor under systemd; stateful data plane in containers with persistent volumes (native on this host) |
| Compose | Reworked `docker-compose.prod.yml`: pinned Qdrant with API key and health check, optional BGE-M3 embedding service, app/worker health checks, shared environment anchor, log rotation, explicit Agent-runtime rule |
| Embedding image | New `services/embedding-service/Dockerfile` (non-root, model mounted read-only, identity validated at startup) |
| systemd | New `deploy/systemd/` units for app, worker, Qdrant, MinIO and embedding, plus `install-systemd.sh` |
| Configuration | New `deploy/env/production.env.example`; `.env.example` Agent/OCI section corrected (`oci`, OCI paths, digest, CPU/Landlock) |
| Health | New `deploy/scripts/healthcheck.py` covering app, PostgreSQL, MinIO, Qdrant, embedding, worker and sandbox posture |
| Backup | New encrypted `deploy/scripts/backup.sh` (PostgreSQL + globals, every S3 object, Qdrant snapshots, config/KEK bundle) |
| Restore | New `deploy/scripts/restore-verify.sh` (decrypt, fresh DB/bucket/Qdrant, row-count and object-hash comparison) |
| Dense rebuild | New `apps/web/scripts/m9b6-reindex.ts` — deterministic rebuild from canonical chunks with strict identity checks |
| Retrieval acceptance | New `apps/web/scripts/m9b6-retrieval-check.ts` — hybrid/dense/citation/pagination/isolation probes against a live HTTP deployment |
| Docs | `PRODUCTION-DEPLOYMENT.md`, `PRODUCTION-READINESS-CHECKLIST.md`, updates to `HERMES-OCI-OPERATIONS.md` and `DEPLOYMENT.md` |

No Agent feature, retrieval model, UI, memory, skill, approval or web-search
work was added. The Hermes pin, plugin 1.1.0 and 13 read-only tools are
unchanged.

## 3. Supported topology (validated)

```text
TLS reverse proxy → 127.0.0.1:3000
  researchflow-app.service      Next.js production server
  researchflow-worker.service   Background tasks + Hermes OCI supervisor
    └─ rf-hermes-<sandbox>.scope
         └─ unshare -Ur → crun → Hermes (seccomp, Landlock, 1 CPU)
  PostgreSQL (canonical) · MinIO (documents) · Qdrant (derived) · BGE-M3
```

The application plane is host-native because the OCI driver uses
`systemd-run --user`, `unshare -Ur` and `crun`. A containerized app would need a
privileged nested runtime, which is rejected. With the Agent enabled, the
Compose `app`/`worker` services are explicitly out of scope; without the Agent
they remain valid. There is no process-driver fallback: a missing runtime,
image, seccomp profile, Landlock domain or CPU ceiling yields `UNAVAILABLE`.

## 4. Host capability evidence

| Item | Observed |
|---|---|
| OS / kernel | Pop!_OS 22.04 LTS / 6.17.9 |
| LSM stack | `lockdown,capability,landlock,yama,apparmor,ima,evm` |
| Landlock | **ABI 7**, unprivileged `restrict_self` works |
| AppArmor | kernel-enabled (`Y`); unprivileged profile load refused; not enforced |
| SELinux | absent |
| Seccomp | `CONFIG_SECCOMP=y`; sandboxes report mode 2, one filter |
| User namespaces | `max_user_namespaces=125736`; `unshare -Ur` works |
| cgroup | v2; user slice delegates `memory pids`; `cpu` not delegated |
| `CPUQuota=50%` scope | accepted but **no `cpu.max`/`cpu.weight` files** → inert |
| OCI runtime | `crun 1.31` |
| systemd | 249 user manager; `systemd-run --user --scope` works |
| Container engine | Docker/Podman **not installed** on this host |

## 5. Security validation

Fresh probe from a real sandbox on the persistent roots:

| Control | Measured |
|---|---|
| User | container `uid=10001 gid=10001`; host uid 1000 |
| Capabilities | `CapInh/Prm/Eff/Bnd/Amb = 0000000000000000` |
| `NoNewPrivs` | 1 |
| Seccomp | mode 2, 1 filter |
| Landlock | ABI **7**, `landlockEnforced=true`; exec → `errno 13`, TCP → `errno 13` |
| CPU | `Cpus_allowed_list: 0`; benchmark **0.994 core governed vs 7.991 unbound** |
| Root filesystem | read-only (`EROFS` 30); `/home/hermes` and `/tmp` writable |
| Secrets | `/etc/shadow` absent; host repository absent |
| Egress | Tool Gateway `401`, LLM Proxy `401`, non-allowlisted path `403`; Ollama/PostgreSQL/internet `Permission denied`; host gateway unreachable |
| Two-user isolation | **15/15** |
| Host cross-check | both sandboxes: zero caps, NNP 1, seccomp 2, one CPU, 1 GiB, 512 PIDs |
| Sandbox verification | `problems: []` for both users |

Lifecycle and recovery on the persistent roots:

| Scenario | Result |
|---|---|
| SSE replay | 202 events, resume from 5 → 196, **0 duplicates**, contiguous |
| Cancellation | `RUNNING` → `POST /cancel` 200 → **CANCELLED** |
| Kill / recovery | SIGKILL → **PAUSED**; next run new PID `195119`, new endpoint `:45751` → **SUCCEEDED** |
| Worker restart | running containers survive, stale relays are detected and re-provisioned on the next run |

Vulnerability state is unchanged because the image digest is unchanged:
Trivy 0.77.0 rescanned the persistent rootfs — **0 critical, 0 high**, 62
medium, 2 low; Python 0. The full list and rationale remain in
`M9-B5-VULNERABILITY-SCAN.json`.

## 6. Storage and retrieval

### 6.1 Persistent state

| Service | Persistence evidence |
|---|---|
| PostgreSQL | restarted via `pg_ctl`; users/workspaces/papers/chunks/embeddings/runs unchanged |
| MinIO | object `workspaces/…/c04d931f….pdf` (692 bytes) SHA-256 matched before and after restart |
| Qdrant | collection `rf_chunks_a0eb1a1b566434da` survived restart: 133 points, 1024 dims, Cosine |
| Hermes | rootfs, state, bundles and per-user homes moved to `/home/mehd/researchflow/hermes` (documented default `/var/lib/researchflow/hermes`) |

### 6.2 Dense rebuild from canonical records

The previous session's Qdrant volume was empty. `m9b6-reindex.ts` rebuilt it
from canonical `DocumentChunk` text and the immutable generation identity:
**44 READY generations / 132 points / 1024 dims**, no model or dimension
change. The check refuses any mismatch between the stored generation and the
active embedding identity.

### 6.3 Retrieval acceptance (production)

| Check | Result |
|---|---|
| Mode | **hybrid** |
| Degradations | none |
| Dense candidates / validated | 48 / 48 |
| Dense coverage | **full**, 16/16 documents |
| Dense contribution | all sampled items `both` |
| Canonical citation revalidation | 4/4 against current PostgreSQL chunks |
| Pagination | 8 items across 4 disjoint pages, cursor terminates |
| Paper scope | stays inside the requested paper |
| Cross-workspace | 404 |

After restart: 46/46 dense candidates (the uploaded version changed the
corpus), coverage still full, all checks pass.

### 6.4 Real document upload

Uploaded a 692-byte PDF to `…-paper-15`; the worker extracted it
(`unpdf@1.6.2`, 1 page), created a READY document version and indexed the new
chunk. MinIO object SHA-256 `c04d931f…` equals the PostgreSQL `PaperFile.sha256`.

## 7. Backup and isolated restore

Encrypted with GPG symmetric AES-256 (passphrase held in a separate 0600 file;
never in the backup):

| Artifact | Size |
|---|---|
| `postgres.dump.gpg` | 695,662 bytes |
| `globals.sql.gpg` | 399 bytes |
| `s3.tar.gpg` | 1,146 bytes |
| `qdrant.tar.gpg` | 1,262,793 bytes |
| `config.tar.gpg` | 4,990 bytes |

Restore target: fresh database `researchflow_m9b6_restore`, fresh bucket
`paper-pdfs-restore`, isolated Qdrant on `127.0.0.1:6340`, second app instance
on `127.0.0.1:3001`.

| Verification | Result |
|---|---|
| Ciphertext manifest hashes | 5/5 |
| Users / workspaces / papers | 4 / 4 / 44 — identical |
| Documents / chunks / embeddings | 44 / 133 / 133 — identical |
| Embedding generations | 45 — identical |
| Agent runs / events / conversations | 78 / 11,131 / 82 — identical |
| S3 objects | 1/1, SHA-256 verified |
| Qdrant | 133 points, 1024 dims |
| Restored retrieval | hybrid, 46/46 dense, full coverage, citations canonical, pagination disjoint, cross-workspace 404 |

`restore-report.json` is stored next to the backup. A backup is only accepted
after this drill.

## 8. Functional and application validation

| Scenario | Result |
|---|---|
| Production build | `next build` succeeded |
| App under systemd | `researchflow-app.service` active; `/api/health` `{"status":"ok"}` |
| Worker under systemd | active; document extraction, chunking, embedding and Agent jobs completed |
| Health matrix | app, PostgreSQL, MinIO, Qdrant, embedding, worker, sandboxes all `ok` |
| Authentication | form login → signed session cookie; 303 redirect |
| Workspace isolation | 15/15 checks |
| English Agent run | `SUCCEEDED`, 1 tool call, 202 events, **5 canonical citations** |
| Second user | `SUCCEEDED`, no workspace-A data |
| Replay / cancel / kill-recovery | pass (see §5) |
| Restart persistence | all checks pass after restarting app, worker, Qdrant, MinIO and PostgreSQL |

The browser suite over HTTPS was not run on this host: production cookies are
`Secure`, and the validation host has no TLS terminator. The M9-B.5 Chromium
evidence (4/4) remains valid for the same application and image; the deployment
checklist requires an HTTPS browser run on the target host.

## 9. Tests

| Suite | Result |
|---|---|
| Web (vitest) | **1547 passed / 444 skipped**; 183 files passed, 42 skipped |
| Core | **233 passed** |
| Database | **110 passed / 205 skipped** |
| Storage | **2 passed** |
| Agent (targeted) | **90 passed** |
| Lint / typecheck | `pnpm -r lint` pass |
| Production build | `next build` pass |
| Prisma validate | pass |
| Python compile / shell syntax | pass |
| `git diff --check` | clean |

## 10. Known limitations and required deployment-host actions

1. **AppArmor (root):** load a profile with `apparmor_parser` as root and attach
   it to the sandbox process; verify `/proc/<pid>/attr/current`. Until then,
   Landlock is the enforced MAC.
2. **cgroup CPU quota (root):** delegate the `cpu` controller to the service
   slice, set `AGENT_OCI_CPU_QUOTA_MICROS`, and confirm `runtime-verification`
   reports `controllerAvailable: true` and a numeric `cpu.max`.
3. **Compose execution:** install Docker Engine + Compose on the target host and
   run `docker compose config` and the data-plane stack. The validation host had
   no container engine; the native data plane was executed instead.
4. **TLS browser E2E:** terminate TLS and run the Chromium suite against the
   HTTPS host.
5. **Qdrant minor version:** validation ran 1.19.2; Compose pins 1.20.3. Confirm
   the deployed version during rollout.
6. **Residual OS findings:** 64 medium/low, no reachable path in the sandbox;
   see `M9-B5-VULNERABILITY-SCAN.json`.
7. **Hosted LLM provider:** still not exercised (no credential); Qwen3 through
   the LLM Proxy remains the functional provider.

## 11. Image and Git

**Image:** `researchflow/hermes-agent:1.0.0-rf.3`
`sha256:23c30af4feb3fe75277dbf0f9ee0f2a7e7d148fbf6fea0699c1dc9b072d8f882`
(layer `56ba6b3a…`, 373,227,520 bytes)

| Item | SHA |
|---|---|
| Feature branch | `feat/m9b6-deployment-readiness` |
| Feature commit | `9a3e22eb506df444ac0c1a95ca7acf85a1aac18e` |
| Remote feature | `9a3e22eb506df444ac0c1a95ca7acf85a1aac18e` |
| Merge commit (`--no-ff`) | `af03ccdff46ddcedc6739200eb27a7f92d41ee3c` |
| Post-merge tree equality | `973a61af174df2573a34e8c734b5e71dd155383c` (feature = main) |
| Final remote `main` | docs-only SHA metadata commit; exact SHA in the delivery response |

Artifacts: `M9-B6-FINAL-REPORT.md`, `M9-B6-EXECUTION-LOG.md`,
`M9-B6-DEPLOYMENT-READINESS.json`, `M9-B6-SECURITY-VALIDATION.json`,
`M9-B6-RESTORE-VALIDATION.json`, `M9-B6-READINESS-PLAN.md`, production
deployment guide and checklist, `deploy/` units/scripts/templates.

## 12. Recommendation

The deployment is **ready for a production host rollout after the seven
host prerequisites in §10 are completed**. The two security gaps are
host-configuration items with validated fallbacks already enforced; they must
not be described as fixed until the root procedures have been run and verified.

Stop after M9-B.6. Do not begin M9-C without explicit authorization.
