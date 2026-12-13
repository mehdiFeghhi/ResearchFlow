# Container Governance

**Status:** Active policy
**Owner:** Repository maintainers
**Last audited:** 2026-12-13
**Baseline:** `main` @ `b085c72df9a044977643726d9e5e498432d80ade`

This document inventories every image used by ResearchFlow, distinguishes
application-owned images from third-party runtimes and development-only images,
and records hardening gaps. No container was rebuilt, retagged, or deployed in
this milestone. Docker was not installed in the audit environment, so the
inventory is based on tracked Dockerfiles, Compose files, and documentation.

---

## 1. Image inventory

### 1.1 Application-owned images

| Image | Built from | Version pin | Base image | Runtime user | Assessment |
|---|---|---|---|---|---|
| `researchflow-app:1.0.0` | `Dockerfile` | Explicit tag; no registry digest yet | `node:22-bookworm-slim` (tag only) | `nextjs` UID 1001 | Non-root and healthchecked, but single-stage and not digest-pinned |
| `researchflow-embedding:1.0.0` | `services/embedding-service/Dockerfile` | Explicit tag | `python:3.12-slim-bookworm` (tag only) | `embedding` UID 10001 | Non-root and healthchecked; Python requirements are unpinned; default CUDA torch wheel is large |
| `researchflow/hermes-agent:1.0.0-rf.3` | `services/hermes/Dockerfile` | `1.0.0-rf.N` line; Hermes upstream commit pinned | `python:3.14-slim` (tag only, overridable) | `hermes` | Strongest image: pinned upstream commit, verified license, SBOM, non-root, OCI sandbox tooling |
| `ghcr.io/.../researchflow-app:<version>` | Published form of the app image | Not yet published | Same | Same | Release process requires version + digest |

The app image is also used for four Compose roles: `migrate`, `app`, `worker`,
and `external-search`. They share the same code but run different commands and
receive different environments.

### 1.2 Third-party runtime images

| Image | Role | Pin | Notes |
|---|---|---|---|
| `ghcr.io/searxng/searxng:2026.12.12-24d2ed53d@sha256:2c7656ab9a5f6d50783c9345174d126c070de859ac784045b603b90db7effcd0` | Search backend | Tag **and** index digest | Reference implementation for image pinning |

SearXNG is the only third-party image pinned by digest. Its Compose service
also runs read-only, UID 977, with all capabilities dropped,
`no-new-privileges`, memory/CPU/pids limits, a healthcheck, and no published
port. This is the target pattern for other production images.

### 1.3 Infrastructure images

| Image | Role | Pin | Notes |
|---|---|---|---|
| `postgres:16-alpine` | Primary database | Major tag only; no digest | Mutable tag; no resource limits; no read-only filesystem |
| `minio/minio:RELEASE.2025-04-22T22-12-26Z` | S3-compatible object storage | Release tag; no digest | Mutable tag; root credentials from environment |
| `minio/mc:RELEASE.2025-04-22T22-12-26Z` | One-shot bucket creation | Release tag; no digest | Short-lived container; least concern |
| `qdrant/qdrant:v1.20.3` | Derived vector index | Version tag; no digest | API key required by Compose; no resource limits |
| `postgres` service in CI | CI database | `postgres:16` | CI-only, disposable |

### 1.4 Development-only images

| Image | Role | Pin | Notes |
|---|---|---|---|
| `redis:7-alpine` | Local development only | Major tag | Not used by the application; absent from the production stack. Published port, no auth. Never expose it. |
| `minio/mc` | Local bucket setup | **Untagged** | Floating tag; acceptable only because it is development-only, but it should still be pinned for reproducibility |

The development Compose file also hardcodes `minioadmin` / `minioadmin`. This is
a documented local default, not a production credential. It must never be
reused outside local development.

## 2. Dockerfile assessment

### 2.1 Application `Dockerfile`

| Property | State | Assessment |
|---|---|---|
| Base image pinning | `node:22-bookworm-slim` | Tag only; pin a digest for reproducible release builds |
| Multi-stage build | **No** — install, build, and runtime share one stage | Dev dependencies and build tooling remain in the runtime image; larger attack surface |
| Non-root execution | `USER nextjs` (UID 1001) | Good |
| Secrets in image | Build args are non-secret placeholders; `.env` excluded by `.dockerignore` | Good |
| Healthcheck | `/api/health` | Good |
| Read-only filesystem | Not set in Compose | The app writes logs; read-only requires tmpfs/log volume design |
| Capabilities | Not dropped in Compose | Add `cap_drop: [ALL]` and `security_opt: [no-new-privileges:true]` |
| Resource limits | Not set in Compose | Add memory/CPU/pids limits |
| Reproducibility | `--frozen-lockfile`, pinned pnpm | Good for npm; base digest and `apt` package versions remain unpinned |
| Dependency provenance | pnpm lockfile | Good |

A multi-stage runtime image is recommended before `1.0.0`. It must preserve the
Prisma client, Next.js standalone output or production `node_modules`, and the
`pnpm start` command. That change requires a full build and runtime smoke test;
it is not a governance-only edit.

### 2.2 Embedding service `Dockerfile`

| Property | State | Assessment |
|---|---|---|
| Base image pinning | `python:3.12-slim-bookworm` | Tag only |
| Requirements pinning | `sentence-transformers>=5.0`, `torch>=2.0`, `numpy>=1.26` | **Not reproducible**; the same image tag can resolve to different versions |
| Torch index | Default CUDA wheel (`cu124`) | Large image even for CPU deployments; CPU build is opt-in via build arg |
| Non-root | `USER embedding` (UID 10001) | Good |
| Model download | None; model must be mounted | Good fail-closed design |
| Healthcheck | `/health` | Good |
| Compose hardening | No `cap_drop`, no `read_only`, no resource limits | Needs hardening |

Pin exact versions and hashes before this image is called reproducible. The
model identity is already pinned (`BAAI/bge-m3` revision `5617a9f6…`, 1024
dimensions, `m5-v1`).

### 2.3 Hermes runtime `Dockerfile`

| Property | State | Assessment |
|---|---|---|
| Upstream pin | Commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`, `uv.lock` | Strong |
| Base image | `python:3.14-slim`, overridable by `PYTHON_IMAGE` | Tag only; pin digest for release |
| Multi-stage | Yes (build + runtime) | Good |
| Non-root | `USER hermes` | Good |
| License verification | `verify_license.py` fails the build if the upstream notice is missing | Strong |
| SBOM | `uv pip freeze` recorded in the image | Good |
| Runtime isolation | OCI sandbox with seccomp/Landlock, per-user scope | Strong; host-native systemd topology |
| Secrets | No ResearchFlow source, database credential, or provider key in the image | Good |

This image is the best example of reproducible external-runtime packaging in the
repository. A digest-pinned base image is the remaining improvement.

## 3. Compose assessment

### Production (`docker-compose.prod.yml`)

Strengths:

- no database, object-store, Qdrant, or SearXNG port published to the host;
- app bound to `127.0.0.1:3000` only;
- explicit image versions (no `latest`);
- healthchecks on stateful services and the app;
- named volumes for state;
- separate `search_api` (internal) and `search_egress` networks;
- `external-search` receives only the variables it needs, not database or LLM
  secrets;
- `read_only`, `cap_drop: [ALL]`, and `no-new-privileges` on `searxng` and
  `external-search`;
- resource limits on `searxng` and `external-search`;
- one-shot `migrate` before `app` and `worker`;
- log rotation configured.

Gaps:

| Gap | Affected services | Risk | Recommendation |
|---|---|---|---|
| No digest pins | `postgres`, `minio`, `minio/mc`, `qdrant`, app, embedding, Hermes base | Mutable tag changes the runtime | Pin tag + digest for production |
| No resource limits | `postgres`, `minio`, `qdrant`, `embedding`, `app`, `worker`, `migrate` | One process can starve the host | Add `mem_limit`, `cpus`, `pids_limit` calibrated per host |
| No capability drop | `postgres`, `minio`, `qdrant`, `embedding`, `app`, `worker`, `migrate` | Unnecessary capabilities | Add `cap_drop: [ALL]` where the image permits |
| No `no-new-privileges` | Same set | Privilege escalation surface | Add `security_opt: [no-new-privileges:true]` |
| Secrets via environment | app, worker, migrate (`env_file: .env`) | Visible in `docker inspect` and process environment | Prefer an external secret store or restricted env file; document the residual risk |
| No `read_only` | app, worker, embedding | Writable root filesystem | Add with explicit writable volumes/tmpfs after testing |
| Single-stage app image | app/worker/migrate/external-search | Dev tooling in runtime | Multi-stage build |
| No image scan/SBOM in build | All | Unknown OS/library CVEs | Add Trivy/Grype + Syft to release |

### Development (`docker-compose.yml`)

- Intended for local development only.
- Redis is unused by the application and absent from production.
- `minio/mc` is untagged.
- Credentials are hardcoded local defaults.
- Ports are published to the host.

Do not deploy this file. Its existence is fine; its defaults must not be copied
to production.

## 4. Critical external versions and digests

| Component | Version | Digest / revision | Source |
|---|---|---|---|
| PostgreSQL | 16 (alpine) | Not pinned | `docker-compose.prod.yml` |
| MinIO | `RELEASE.2025-04-22T22-12-26Z` | Not pinned | Compose |
| MinIO client | `RELEASE.2025-04-22T22-12-26Z` | Not pinned | Compose |
| Qdrant | `v1.20.3` | Not pinned | Compose |
| SearXNG | `2026.12.12-24d2ed53d` | `sha256:2c7656ab9a5f6d50783c9345174d126c070de859ac784045b603b90db7effcd0` | `docs/architecture/M10-SEARXNG-DEPLOYMENT.md` |
| Hermes | v1.0.0 @ `2e0157dd…` | Image `1.0.0-rf.3`; documented digest `sha256:23c30af4…d8f882` | `docs/architecture/PRODUCTION-DEPLOYMENT.md` |
| BGE-M3 | revision `5617a9f61b028005a4858fdac845db406aefb181` | 1024 dims, Cosine, L2, `m5-v1` | Compose / M5 docs |
| vLLM / Qwen | Operator-owned shared service | Not defined here | T3-4a docs; **do not modify** |
| VisionFlow | Not referenced in `main` | — | — |

## 5. Recommendations (prioritised)

| Priority | Action | Reason | Validation |
|---|---|---|---|
| P0 | Pin production image digests | Supply-chain integrity | Pull by digest; `docker image inspect` |
| P0 | Add app/worker/embedding resource limits, `cap_drop`, `no-new-privileges` | Host protection | `docker compose config`; runtime smoke |
| P0 | Pin embedding Python requirements | Reproducibility | Rebuild and verify model identity/health |
| P1 | Multi-stage app image | Smaller attack surface | Build, start, healthcheck, PDF flow |
| P1 | Add image scanning and SBOM to release | Vulnerability visibility | Trivy/Grype + Syft report |
| P1 | Pin `minio/mc` in development Compose | Reproducibility | `docker compose config` |
| P2 | Evaluate read-only root filesystems | Immutable runtime | Log/tmp volume test |
| P2 | Pin base images for Hermes/embedding/app | Reproducible builds | Rebuild reproducibility check |
| P3 | Remove unused Redis from development or label it clearly | Reduce confusion | Confirm no code references |

Do not upgrade Hermes, SearXNG, vLLM, Qwen, or the base images during a
governance change. Each upgrade is a separate compatibility decision.

## 6. Validation performed

```bash
python3 -c "import yaml; yaml.safe_load(open('docker-compose.yml')); print('OK')"
python3 -c "import yaml; yaml.safe_load(open('docker-compose.prod.yml')); print('OK')"
```

Both Compose files parse as YAML. `docker compose config` could not be run
because Docker is not installed in the audit environment. No image was built,
pulled, or scanned.

## 7. Release requirement

A release may publish an app image only when:

- the image is built from the release commit;
- the base image is pinned;
- the image is scanned and the SBOM is retained;
- the digest is recorded in the release notes;
- production Compose references the version and, for rollout, the digest;
- the image runs as non-root and passes its healthcheck;
- no secret is present in any layer.

`latest` must never be the only production identifier.
