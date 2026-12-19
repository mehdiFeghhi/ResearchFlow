# ResearchFlow — Real-World Deployment Environment Assessment

**Date:** 2026-12-19
**Milestone:** Real-World Deployment & Release Candidate Qualification — Phase A
**Baseline:** `b82c541b6fbef05d3b3d0936253327f1c86e6340` (`main`)
**Previous verdict:** `READY WITH DOCUMENTED LIMITATIONS` (PR #53, Production Deployment & Operational Acceptance)
**Scope:** Repository baseline verification, prior evidence review, infrastructure inventory, deployment topology, and staging-environment decision.

---

## 1. Canonical baseline verification

| Check | Result |
|---|---|
| Working tree | Clean on `main` at `b82c541b6fbef05d3b3d0936253327f1c86e6340` |
| Remote synchronization | `origin/main` equals `HEAD` (`git ls-remote origin refs/heads/main` verified before worktree creation) |
| Branch / worktrees | Only `main` worktree at baseline; isolated worktree created later under `/tmp/opencode/rf-rwq` on `feat/real-world-qualification` |
| Preserved local state | Existing stash `stash@{0}` left untouched; no historical branch, tag, archive, or report deleted or modified |
| CI on baseline `main` | 9/9 required checks `success` on `b82c541` (CI run `50398949925`, Deployment smoke `50398949947`, CodeQL `50398949926`) |
| Prior evidence reviewed | `docs/reports/release-readiness/*` including `ISSUE-REGISTER.md`; `docs/reports/production-acceptance/*` including `FINAL-OPERATIONAL-ACCEPTANCE-REPORT.md` |
| Prior resolved defects | ISSUE-01..13 resolved (including PR #53 SMTP STARTTLS and Compose external-search fixes) |
| Prior accepted limitations carried in | `ACC-01` (10 Debian HIGH container exceptions), `ACC-02` (operational/security accepted risks), `ACC-03` (local 7B Agent conversational failure), `LIM-01..LIM-09` |

The baseline evidence was treated as authoritative for completed tests. This milestone re-ran fresh staging validation only where current evidence was required to establish real-host, multi-researcher, security, resilience, workflow, AI, and capacity qualification.

---

## 2. Available infrastructure inventory

### 2.1 Host

| Item | Observed |
|---|---|
| Platform | `pop-os`, Linux `6.17.9-76061709-generic`, x86_64 |
| CPU | Intel Core 5 210H, 12 logical CPUs / threads |
| Memory | 30 GiB RAM (~21 GiB available at start), 24 GiB swap |
| Storage | Root filesystem 79 GB (22 GB free at start), `/home` 114 GB (16 GB free at start) |
| GPU | NVIDIA GeForce RTX 4050 Laptop GPU (6 GB VRAM) and Intel integrated GPU; both available only to local processes on this workstation |
| Container runtime | **Docker CLI/daemon absent**; rootless Podman 6.2.1 installed but cannot run containers (missing working `conmon` and `newuidmap`); no passwordless `sudo` |
| Native runtimes | Node.js host default `v24.13.0` (below repository `>=24.15.0` engines contract; official Node `v24.24.0` tarball downloaded and SHA-256 verified `e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17`); pnpm 10.30.3 |
| Data-plane binaries | PostgreSQL 16.14 (Homebrew); MinIO binary `RELEASE.2025-09-07T16-13-09Z` (local binary differs from Compose-pinned `RELEASE.2025-10-15T17-29-55Z`; CI validates pinned image); Qdrant static binary v1.20.3; BGE-M3 model files (`/home/mehd/models/bge-m3`, revision `5617a9f61b028005a4858fdac845db406aefb181`, 1024 dims) |
| ML runtimes | Python environment with `torch 2.9.0+cu128`, `sentence-transformers 5.1.1`; local Ollama (`qwen2.5:7b-*`); vLLM 0.32.0 with local `Qwen3.5-4B-AWQ-4bit` model |
| TLS / crypto / proxy | OpenSSL 3.6.3; Apache 2.4.52; GPG; OpenSSL-generated local CA |
| CLI / network | `gh` authenticated as `mehdiFeghhi`; outbound HTTPS to GitHub/nodejs.org/proxy.golang.org worked; `dl.min.io` timed out (MinIO admin helper built from cached Go modules instead) |

Pre-existing user services (PostgreSQL 5432, MinIO 9000, Qdrant 6333, Redis 6379, Ollama 11434, Apache port 80) were inventoried and **not modified**. All staging services were started on distinct loopback ports and isolated directories under `/tmp/opencode/rf-rwq-stage`.

### 2.2 Infrastructure not available / not authorized

| Item | Status |
|---|---|
| Documented authorized remote staging/production server | **None documented**; SSH config entries exist but no deployment authorization was recorded, so no remote connection or deployment was attempted |
| Public DNS ownership / changes | Not available / not authorized |
| Public CA certificate | Not available; local CA only |
| Public firewall / exposure authorization | Not authorized; staging kept loopback-only |
| Off-host backup destination | Not available; encrypted backups written only to isolated local staging directory |
| External alert webhook / pager / SIEM | No production endpoint/credential available; local HTTPS-less loopback webhook receiver used for staging delivery validation |
| Hosted/paid LLM, external embedding API, external SMTP relay, SearXNG live container, keyed scholarly provider credentials | Not available; local real vLLM, BGE-M3, local TLS SMTP, public scholarly APIs tested instead |
| Docker-capable host for local container execution | Unavailable; required CI Deployment smoke remains authoritative for production image/SBOM/Trivy/Compose |

**Decision:** Use the strongest reproducible isolated local staging environment available: a native production topology (Node 24.24.0 + Next.js 16.5.3 production build, isolated PostgreSQL 16.14, isolated MinIO, isolated Qdrant v1.20.3, real BGE-M3 embedding service, local TLS SMTP, local vLLM for AI/Agent, loopback Apache TLS reverse proxy) with separately generated disposable credentials. Continue documenting limitations where a real remote host or public exposure would be required. No public deployment, release, registry push, or tag was performed.

---

## 3. Target deployment topology (supported self-hosted architecture)

### 3.1 Service boundaries and network segmentation

| Service | Role | Exposure in supported self-hosted Profile A | Internal-only validation evidence |
|---|---|---|---|
| Next.js application (`apps/web`) | UI, API routes, auth/session, retrieval, Agent proxy/gateway when enabled | Compose publishes `127.0.0.1:3000` only; TLS terminated by operator reverse proxy | Staging bound `127.0.0.1:3300`; only Apache TLS proxy on `127.0.0.1:18443`; LAN probes to 3300/18443 refused |
| Background worker (`task-worker.ts`) | Extraction, chunking, embedding index, website/agent jobs | No published ports; same image as app in Compose | Staging loopback process; no listener |
| PostgreSQL 16 | Canonical relational data (users, workspaces, papers, versions, tasks, audits, sessions) | Internal Compose service; no host port | Staging `127.0.0.1:15432`, password authentication; wrong password rejected |
| MinIO / S3 | Private PDF/object storage; bucket-scoped app identity, read-only backup identity | Internal Compose service; no host port | Staging `127.0.0.1:19000` API / `127.0.0.1:19001` console; anonymous HTTP 403; bucket-scoped policy enforced |
| Qdrant v1.20.3 | Derived vector index (canonical rebuild source is PostgreSQL) | Internal Compose service; no host port | Staging `127.0.0.1:16333` / gRPC `16334`, API key required (unauth/wrong key 401) |
| Embedding service `embedding` profile | Optional OpenAI-compatible BGE-M3 inference | Optional profile only; no published port | Staging `127.0.0.1:18001`, bearer key required for embeddings; health public by design |
| External-search service + SearXNG `external-search` profile | Optional authenticated internal search service and SearXNG egress | No published ports; `search_api` internal network, egress-only network for SearXNG | Node-only service tested on loopback `18090` (health 200, degraded ready 503, unauth 401, provider-unavailable 502, graceful SIGTERM); live SearXNG container not available locally |
| Reverse proxy | Operator-owned TLS termination, header overwrite, request limits | Public-facing operator component | Apache 2.4.52 TLS 1.3 loopback `127.0.0.1:18443`; `X-Forwarded-For` overwritten; HSTS/CSP/security headers verified |
| Optional Hermes Agent runtime | Host-native OCI per-user sandbox (not Compose) | Disabled by default (`AGENT_ENABLED=false`); host-native only; loopback relay | Isolated Agent staging instance on loopback `3000` with `crun 1.31`, runtime-rootfs `1.0.0-rf.4` / plugin 1.4.0 / 36 tools; no sandbox network route to host/Ollama/Postgres/internet |
| SMTP / email | Optional transactional email for verification/reset/invites | Operator-supplied external relay or TLS SMTP | Staging local STARTTLS + AUTH PLAIN TLS server `127.0.0.1:12525`, CA-signed certificate trusted by app |
| LLM provider | Provider-agnostic external API or local OpenAI-compatible server | Operator/workspace configured | Staging local vLLM `Qwen3.5-4B-AWQ-4bit` loopback `18050`; local Ollama `qwen2.5:7b-*` on `11434` (pre-existing) |
| Redis | Not required by the supported Compose application stack | Not part of ResearchFlow Compose | Host Redis 6379 was a pre-existing user service and was not used or modified by staging |

### 3.2 Persistent volumes / state

| State | Compose definition | Staging equivalent |
|---|---|---|
| PostgreSQL data | Named volume `postgres_data` | Isolated `pgdata` directory + password-authenticated role/database |
| MinIO objects | Named volume `minio_data` | Isolated `minio-data` directory; bucket `rf-rwq-pdfs`; separate restore bucket |
| Qdrant storage/snapshots | Named volumes `qdrant_data`, `qdrant_snapshots` | Isolated storage/snapshot directories on ports `16333/16334`; separate restore instance `16343/16344` |
| Embedding model | Named volume `embedding_model` | Read-only local BGE-M3 model path (model files not copied into Git or artifacts) |
| Application/worker logs & audit spool | Named volume `app_logs` | Isolated `logs/` and audit spool directory, mode-protected |
| Backups | Operator-selected directory/off-host storage | Isolated local `backups/` with mode-0600 passphrase file outside backup destination; off-host copy not available |
| Agent sandboxes/Hermes homes | Host-native paths outside Compose | Isolated `agent/` sandbox/state/bundle roots for qualification only; cleaned to `STOPPED` afterward |

### 3.3 Startup and failure dependencies

- **Startup order:** PostgreSQL → MinIO → one-shot MinIO identity/bucket provisioning → Qdrant (independent optional index) → one-shot Prisma migration → app; worker depends on migration; optional embedding/external-search/SearXNG profiles are enabled explicitly.
- **Canonical vs derived:** PostgreSQL is canonical; MinIO holds private document bytes; Qdrant is derived and rebuildable; the app tolerates Qdrant/embedding outages by degrading retrieval to lexical and recovers to hybrid when the dependency returns. `/api/health` intentionally checks env + database only, so object/vector/embedding failures are surfaced by dependent routes and `healthcheck.py` rather than making liveness flap.
- **Failure dependencies:** PostgreSQL outage makes `/api/health` 503 and blocks API mutations; MinIO outage returns 503 on private PDF routes while health stays 200; Qdrant/embedding outage degrades retrieval to lexical; worker outage leaves document tasks queued until a worker resumes; SMTP outage fails verification/reset delivery truthfully without fabricating success.
- **Agent dependency:** host-native OCI profile requires `crun`, user namespaces, Landlock, systemd user scopes, pinned rootfs/image digest, explicit `AGENT_INTERNAL_SECRET`, and a tool-capable model with sufficient served context. Compose intentionally rejects Agent.

### 3.4 Resource requirements (planning baseline)

Initial documented estimate remains 4 CPU / 8 GB RAM / ~40 GB disk for core Profile A, excluding model files (~2.3 GB BGE-M3) and optional GPU/LLM memory. Phase H measured actual staging consumption on the 12-logical-CPU / 30 GiB host and provides profile-specific recommendations; the initial 4-vCPU estimate is **not** a measured capacity guarantee when CPU embedding is enabled (BGE-M3 used ~5 CPU cores on average during retrieval-heavy load).

---

## 4. Staging environment built for this milestone

- Isolated worktree `/tmp/opencode/rf-rwq` (branch `feat/real-world-qualification`), production build with Node 24.24.0, Next.js 16.5.3, React 19.2.7, 83 Prisma migrations.
- Isolated PostgreSQL 16.14 `rf_rwq_app` plus isolated restore/upgrade-test databases on loopback `15432`.
- Isolated MinIO bucket `rf-rwq-pdfs` with:
  - bucket-scoped application identity (no root credentials in app env),
  - read-only backup identity,
  - bucket-scoped restore identity for isolated recovery verification.
- Isolated Qdrant v1.20.3 with API key and telemetry/CORS disabled; separate restore instance.
- Real BGE-M3 embedding service (CPU, pinned model revision).
- Local Apache TLS proxy with locally generated CA/server certificate (30-day validity), HSTS, CSP nonce/strict-dynamic, XFO deny, nosniff, referrer/permissions policy, `X-Forwarded-For` overwrite, `X-Forwarded-Proto: https`.
- Local TLS SMTP capture server (STARTTLS + AUTH PLAIN, CA-signed).
- Local alert webhook receiver for operational alert delivery validation.
- Local vLLM 0.32.0 serving `Qwen3.5-4B-AWQ-4bit` (language-model-only, 16,384 context, automatic tool choice with `qwen3_coder` parser, loopback) for LLM/Agent qualification.
- All generated secrets live in mode-0600 files under `/tmp/opencode/rf-rwq-stage/env`, outside Git; reports contain no credential values. All test accounts/documents are synthetic.

---

## 5. Infrastructure gaps and constraints

1. **No Docker locally** — actual Docker image build, SBOM, Trivy policy, and Compose first-use smoke are verified by required CI on baseline `main` (`b82c541`, run `50398949947`, success) and, for repository changes, on the PR. Local runtime used the same application build and service definitions natively.
2. **No authorized remote host / public exposure** — no public DNS, public CA TLS, firewall change, off-host backup, or public deployment was performed. Local TLS proxy validation is representative but not a public production TLS/DNS certification.
3. **Local MinIO binary version differs from the pinned Compose image** — CI remains authoritative for pinned `minio-provision` and image packaging.
4. **Hosted external services unavailable** — paid LLM/embedding APIs, external SMTP relay/Resend, live SearXNG runtime, and keyed scholarly provider credentials were not available; local real vLLM, BGE-M3, TLS SMTP, and public scholarly APIs were exercised.
5. **Shared-host safety** — no actual OS reboot, real disk-fill, or root firewall/netem packet-loss tests were performed; equivalent full-stack restart, write-failure simulation via `ulimit`, and service-stop dependency failures were used instead.

---

## 6. Conclusion

The available infrastructure supports a strong isolated, non-public staging deployment equivalent to the supported self-hosted Profile A topology (plus optional BGE-M3 and host-native OCI Agent validation). No authorized remote/public deployment environment was available, so real-host public TLS/DNS/firewall and off-host durability remain operator/release-manager conditions. All staging validation was reproducible without modifying the application architecture or using real researcher data.
