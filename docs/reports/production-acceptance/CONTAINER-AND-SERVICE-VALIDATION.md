# ResearchFlow — Container and Service Validation Report

**Date:** 2026-12-19
**Milestone:** Production Deployment & Operational Acceptance — Phase B
**Baseline:** `b3ba7cac9a739809fcf7f40bfed4816ccbd37a9b`; operational fixes in PR [#53](https://github.com/mehdiFeghhi/ResearchFlow/pull/53) code commit `6969805`
**Verdict:** **PASS WITH DOCUMENTED LIMITATIONS** — all locally executable service validations passed; actual Docker image/Compose execution was validated by required CI Deployment smoke because the local host has no working container runtime. This distinction is explicit below.

---

## 1. What was executed locally vs CI-only

| Area | Local execution | Required CI evidence (PR #53 code commit `6969805`) |
|---|---|---|
| Docker production image build/metadata/SBOM/Trivy | **Not executable locally**: `docker` CLI/daemon absent; Podman 6.2.1 rootless startup fails (`newuidmap` missing) and nested user-namespace fallback cannot map image UID/GID ownership. | Deployment smoke run `50393176492` job **Build, SBOM and scan the application image** = `success` (image ID `sha256:34ffc06d780337d82c1bfdce83497406bc092c817c4a6e48c6ebd15c13cf750e`; policy PASS CRITICAL=0/HIGH=10 accepted, 0 blocking). |
| Docker Compose first-use stack | **Not executable locally** for the same reason. | Deployment smoke run `50393176492` job **Start the Compose stack and exercise first use** = `success`: config validation, app image build, pinned MinIO build/provision, pinned Qdrant build/health/`readyz`, 83 migrations, app+worker startup, bootstrap/upload/extraction/private PDF, session revocation, metrics, restart persistence, teardown. |
| Native production app/worker runtime | **PASS** on Node 24.24.0 + Next.js 16.5.3 production build with PostgreSQL 16.14, MinIO, Qdrant v1.20.3, real BGE-M3 service, Apache TLS proxy. | Production build job also `success`. |
| PostgreSQL (fresh/upgrade/restart/outage) | **PASS** locally on isolated clusters. | PostgreSQL migrations/DB-gated tests job `success` includes fresh and upgrade rehearsal. |
| MinIO / S3 private objects | **PASS** locally on isolated MinIO with bucket-scoped app and read-only backup identities (created with an equivalent madmin-go helper; actual `minio-provision` shell/mc path executed in CI Compose smoke). | Compose smoke `success` executes pinned MinIO build + `minio-provision` and bucket-scoped identity verification. |
| Qdrant v1.20.3 | **PASS** locally using exact official v1.20.3 musl asset with SHA-256 verification; collection init/persistence/outage/recovery validated. | Compose smoke `success` builds pinned Qdrant image and verifies health/`readyz`. |
| Hermes Agent OCI | **PASS** smoke + adversarial isolation **51/51** with verified cached rootfs (plugin 1.4.0/36 tools); disabled-by-default 404 verified; full local 7B conversational turn failed truthfully (limitation, see §6). | Python contract tests + image policy tests `success`; rootfs build pipeline unchanged. |

> **Local container limitation:** This milestone did not fabricate Docker validation. The local host has no Docker daemon; rootless Podman was attempted with user/mount namespaces and a private `/run`, but image layer extraction requires subordinate UID/GID mappings (`newuidmap` absent). Therefore container packaging evidence rests on the actual required CI Docker/Compose jobs, while local evidence covers service behavior and the exact production application build natively.

## 2. Docker image / runtime posture

- **Verified from Dockerfile and CI image build:** runtime base digest-pinned `public.ecr.aws/docker/library/node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8` (Node 24.24.0); `USER nextjs` (UID/GID 1001); npm/corepack/pnpm/yarn removed; runtime packages limited to ca-certificates/openssl/procps; `HEALTHCHECK` uses Node fetch to `/api/health`; `CMD` execs Next directly so PID 1 receives SIGTERM; `.next/node_modules` Turbopack aliases retained; build context excludes `.env*`.
- **Local Node 24.24.0 / Next.js 16.5.3 verification:** official Node 24.24.0 tarball SHA-256 verified; production `next build` warning-free; `next start` on 127.0.0.1 served `/api/health`, auth, TLS-proxied pages, and PDFs; local `.next/node_modules` contained `@prisma/client-4e554655281e05c3`, `@aws-sdk/client-s3-5d2e128c18ecb929`, `playwright-core-97c16874e7a7225b` aliases. `.env` files are excluded from the likely runtime build context by `.dockerignore`.
- **Startup validation:** production process refused to start with `S3_ACCESS_KEY_ID` equal to the MinIO root identity; restart with proper bucket-scoped identity succeeded. Invalid/placeholder configuration rejection was observed live, not only unit-tested.
- **Graceful termination:** SIGTERM to the production app PID caused clean exit in 207 ms (no hang); worker logged `WORKER_SHUTDOWN_SIGNAL` and exited in 206 ms; Compose defines 40 s/60 s grace periods.
- **Runtime image aliases:** Next 16 external-package alias preservation is exercised by CI Compose smoke (app health passed); local production build/start also loaded Prisma and PDF/storage packages successfully.

## 3. PostgreSQL validation

| Test | Result | Evidence |
|---|---|---|
| Fresh initialization + full migration | **PASS** | Isolated PostgreSQL 16.14 cluster on 127.0.0.1:15432; `prisma migrate deploy` applied all **83** migrations, 0 failed. |
| Upgrade from previous supported schema | **PASS** | `deploy/scripts/upgrade-rehearsal.sh` against `rf_prod_accept_upgrade_test`: baseline 80 migrations (`20261216090000_admin_session_revocation`) → 83 total; `failedMigrations: 0`, `drift: "none"`, fixture user/workspace/paper verified intact. Current production app started against upgraded DB and `/api/health` returned `{"status":"ok",...}`. |
| Persistence after restart | **PASS** | Stopped/restarted isolated PostgreSQL; live session cookie still authorized workspace lookup, private PDF downloaded with expected SHA-256, restored app retrieval worked. |
| Application behavior when PostgreSQL unavailable | **PASS** | With DB stopped: main app `/api/health` → HTTP 503 `database: "error"`; a fresh app started while DB was down (process alive, health 503) then recovered to HTTP 200 when DB restarted. |
| Recovery after restoration | **PASS** | Main app health returned 200; authenticated PDF download matched `a0bf0837…b8894`. |
| DB-gated tests / migrations in CI | **PASS** | Required CI jobs on PR #53 code commit `6969805`: CI run `50393176752` `PostgreSQL migrations and DB-gated tests` = `success`. |

## 4. MinIO / S3 validation

- Isolated MinIO used data dir `/tmp/opencode/rf-prod-accept/minio-data`, ports 19000/19001, generated root credentials. **Local binary version:** `RELEASE.2025-09-07T16-13-09Z` (not the Compose-pinned `RELEASE.2025-10-15T17-29-55Z`; the pinned image/provisioning is validated by CI Compose smoke).
- **Bucket provisioning:** `rf-accept-pdfs` created; bucket-scoped application key (`app…`) and read-only backup key (`bak…`) created with madmin-go policies equivalent to `deploy/minio/provision.sh` (the script's `mc` binary was unavailable locally: Go module build timed out and the prebuilt download endpoint stalled). Local verification: app identity could list/write its bucket and **could not create a new bucket** (`AccessDenied`); backup identity read 1 object / 1,323 bytes through the storage CLI. The actual `minio-provision` service and bucket-scoped identity check passed in CI Compose smoke.
- **Application integration:** uploaded `sample-paper.pdf` via app API to MinIO; worker extracted/processed it; private download returned exact SHA-256 `a0bf083757c3802677b00ac5c641a9afc8269bfa3d12cb3ed19d96f6b56b8894`; object stored under private workspace/paper key (`workspaces/…/papers/…/files/…pdf`), 1,323 bytes.
- **Restart/persistence:** stopped and restarted isolated MinIO with the same data directory; authenticated PDF download still succeeded with exact SHA-256.
- **Failure handling/recovery:** while MinIO was stopped, `/api/health` remained 200 (env+DB only by design) and paper download returned **HTTP 503** without crashing app; after MinIO restart, download recovered. Private object storage integrity and Compose smoke passed in CI.

## 5. Qdrant validation

- Exact production artifact downloaded: `qdrant-x86_64-unknown-linux-musl.tar.gz` v1.20.3; SHA-256 verified against `3d0dc4b50492afa37fb4657a605211e86c8e4c9ba53f31161f72ed5c60fc24a2`; isolated instance on port 16333/16334 with API key and isolated storage.
- **Collection initialization:** worker's real BGE-M3 embedding index task completed; collection `rf_chunks_a0eb1a1b566434da` created with 2 points and 1024-dimension Cosine vectors.
- **Retrieval integration:** `m9b6-retrieval-check.ts` against deployed app: `mode=hybrid`, dense candidates=2/validated=2, no degradation, coverage full 1/1, 2/2 canonical PostgreSQL citations, pagination pass, paper scope pass — **all 10 checks passed**.
- **Restart/persistence:** stopped/restarted Qdrant with same storage; collection and points remained; hybrid retrieval passed again (2 items, all 10 checks).
- **Failure handling/recovery:** with Qdrant stopped, retrieval did not crash: returned mode `lexical` with degradation `[{"code":"dense-unavailable","retriever":"dense"}]`; after restart, hybrid retrieval recovered with 2 items. Restore target Qdrant instance (port 16343) restored snapshot with 2 points/1024 dimensions and restored app retrieval passed 10/10 checks.
- **Compose Qdrant build/health:** CI Compose smoke `success` built pinned image and verified `/readyz` (local Qdrant binary version is exact v1.20.3 but not a local container run).

## 6. Hermes Agent OCI runtime validation

Validation preserved the existing integrated Hermes/OCI architecture (no reimplementation) using the cached verified rootfs (`/home/mehd/.cache/m1-hermes/runtime-rootfs`, manifest digest `sha256:fe013fdb29379de463149e2bcffcf8c25d74d0c0f46167e170ac6756d6514bc0`, plugin 1.4.0/36 tools).

| Check | Result | Evidence |
|---|---|---|
| Disabled-by-default behavior | **PASS** | Production app with `AGENT_ENABLED=false`: `GET /api/w/:ws/agent` → 404 `AGENT_DISABLED`; `POST …/agent/conversations` → 404; code default `boolFromEnv(env, "AGENT_ENABLED", false)`. |
| Host prerequisites / image availability | **PASS WITH HOST LIMITATION** | `crun` 1.31, Landlock ABI 7 (`enforced: true`), `unshare -Ur`, `systemd-run --user --scope` working, seccomp available, verified rootfs present. CPU cgroup controller is not delegated (`cpu.max` not writable; documented host limitation, affinity ceiling applied); AppArmor not enforced unprivileged (documented). |
| Container startup / config injection / health | **PASS** | `m9b4-oci-smoke.ts`: sandbox health `true`, runtime `1.0.0@fe013fdb29379de4631+ll7`, ingress unauthorized 401 / authorized 404, total 11,184 ms; stopped cleanly. |
| Network connectivity / isolation / lifecycle | **PASS** | `m12-oci-isolation.ts` with two sandboxes and security probe: **51/51 checks PASS**. Distinct mnt/net/pid/user/ipc/uts namespaces; Landlock enforced; caps 0; no-new-privs 1; seccomp 2; read-only rootfs; `/etc/shadow`/host repo/runtime sockets unreachable; Ollama/Postgres/internet/host gateway blocked; Tool Gateway and LLM Proxy return 401 unauthenticated; allowlist path 403; kill→health down→re-provision with new PID; missing rootfs fails closed `UNAVAILABLE`; cleanup/stop completed. |
| Provider configuration | **PASS (shared provider API/adapter); local Agent turn limitation** | Real Ollama provider connection created for workspace and `/models` test returned HEALTHY (2 models); real streaming and tool-call execution through production provider adapter succeeded. Full Agent conversational turn with local `qwen2.5:7b-m1` (16,384 context) and derived 32,768-context variant failed truthfully with `empty_final_answer` (Hermes logged `notification_no_reply`/empty response, emitted no tool call, ResearchFlow marked run FAILED rather than success). This is a local-model/tool-schema limitation, not an OCI isolation failure; OCI smoke/isolation and truthful failure handling passed. |
| Graceful shutdown / cleanup | **PASS** | Smoke driver stopped sandbox; isolation cleanup stopped scopes/containers; leftover active test scope stopped explicitly after failed conversational attempt; systemd scope check clean. |
| Host-native full Agent conversation | **FAILED (local model capability)** | Not claimed successful. Requires a tool-capable model/provider with demonstrated Agent context/tool behavior (see `EXTERNAL-INTEGRATION-VALIDATION.md`). |

## 7. Explicit gaps / limitations

1. Local Docker image build, container metadata inspection and Compose runtime were **not executed locally** (no Docker; Podman rootless blocked by missing `newuidmap`); actual CI Deployment smoke (image build/SBOM/Trivy policy/Compose first-use smoke) passed on PR #53 code commit.
2. Local MinIO version differs from Compose-pinned MinIO; local bucket-scoped identities were created with an equivalent madmin-go helper because `mc` could not be built/downloaded within network timeouts. CI Compose smoke validates the actual pinned MinIO image and `minio-provision` script.
3. Full Agent conversational turn with the available local 7B model failed `empty_final_answer` at both 16k and 32k context; only OCI provisioning/isolation/auth/cleanup and truthful failure were validated here. A hosted or larger tool-capable model was not available.
4. Container-associated HIGH exceptions remain accepted by policy (see `SECURITY-ACCEPTANCE-REPORT.md`); no new High/Critical finding appeared in the PR #53 scan.

## 8. Conclusion

Local service validation (PostgreSQL, MinIO, Qdrant, real embedding service, production app/worker, TLS proxy, Agent OCI isolation) passed with the documented environment notes, and the required CI image/Compose smoke passed on the tested fix commit. Container execution remains a CI-validated rather than locally executed evidence source, and the local 7B Agent conversation is explicitly unsuccessful/limited; the milestone therefore records **PASS WITH DOCUMENTED LIMITATIONS** for this phase.
