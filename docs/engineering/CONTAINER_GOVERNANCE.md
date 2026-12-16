# Container Governance

**Status:** Active policy
**Owner:** Repository maintainers / release security reviewer
**Last reviewed:** 2026-12-17
**Evidence:** `docs/security/M1-CONTAINER-SECURITY-REPORT.md`, `docs/release/M1-RELEASE-ENGINEERING.md`.

## 1. Image inventory and current posture

| Image | Location | Version/tag plan | Base/runtime posture |
|---|---|---|---|
| ResearchFlow app | `Dockerfile`, `docker-compose.prod.yml` | RC build tag `researchflow-app:0.1.0-rc.1`; release `ghcr.io/<owner>/researchflow-app:0.1.0` with digest | Multi-stage build: builder (full deps, Next build), prod-deps (production-only deps + Prisma generate with OpenSSL), runtime from digest-pinned `public.ecr.aws/docker/library/node:22-bookworm-slim@sha256:bb1bfa8e…04e27070`, OS `apt-get upgrade` + runtime-only packages, npm/corepack/pnpm/yarn removed, unused `zlib1g` purged, non-root UID/GID 1001, cap_drop ALL, no-new-privileges, healthcheck, loopback published port only |
| ResearchFlow embedding | `services/embedding-service/Dockerfile`, Compose profile `embedding` | Independent service `researchflow-embedding:1.0.0` | Python wrapper serving BGE-M3; requires model files volume and API key; base/ranges tag-pinned gaps remain |
| ResearchFlow Hermes agent | `services/hermes/runtime-manifest.json`, `runtime-image.lock.json`, offline `build-oci-image.py`; alternative `services/hermes/Dockerfile` | Independent `researchflow/hermes-agent:1.0.0-rf.4`, manifest digest `sha256:fe013fdb…514bc0` | Pinned Hermes v1.0.0 commit, locked venv Python 3.14.0, plugin 1.4.0/36 tools, deterministic minimal rootfs, seccomp/Landlock/crun/systemd user scope, UID 10001, read-only root, no capabilities after setup; reproducible lock verified twice |
| MinIO | `deploy/minio/Dockerfile`, Compose | `researchflow-minio:RELEASE.2025-10-15T17-29-55Z` | Source-built from pinned release; builder Debian/golang bases tag-pinned; non-root? check unit/Compose has cap_drop/no-new-privileges; used only data plane; bucket-scoped app credentials provisioned separately |
| SearXNG (optional) | Compose `external-search` profile | `ghcr.io/searxng/searxng:2026.12.12-24d2ed53d@sha256:2c7656ab…ffcd0` | Pinned tag + digest, internal-only networks/no published port, secret required via env, AGPL upstream unmodified |
| PostgreSQL | Compose | `public.ecr.aws/docker/library/postgres:16-alpine` (official ECR mirror, tag-pinned) | Internal network only; healthcheck; persistent volume; no host port published |
| Qdrant | Compose | `researchflow-qdrant:v1.20.3` (built from pinned Qdrant v1.20.3 release asset with verified SHA-256) (tag-pinned; digest gap) | Internal network; derived index; no host port published |
| Dev Compose | `docker-compose.yml` | Development only | Not for production/release |

## 2. Application image hardening details

- **Dependency minimization:** builder installs devDependencies for Next build; `prod-deps` stage runs
  `pnpm install --prod --frozen-lockfile` and generates Prisma Client after installing OpenSSL (so OpenSSL 3 query engine
  matches runtime); runtime copies only production node_modules, generated client, Next build/source archive.
- **No package manager in runtime:** Compose migrate invokes `node packages/db/node_modules/prisma/build/index.js ...`;
  worker invokes `node apps/web/node_modules/tsx/dist/cli.mjs ...`; `prisma` and `tsx` are production dependencies of the
  shared image. npm, corepack, pnpm shims and `/opt/yarn-*` are removed.
- **OS refresh:** runtime runs `apt-get -y upgrade` and installs only `ca-certificates`, `openssl`, `procps`; the 16 fixed
  Debian HIGH findings from the original scan are eliminated. `zlib1g` (CVE-2023-45853 `will_not_fix` MiniZip issue not
  built by Debian; Node/Prisma do not link libz) is purged rather than suppressed.
- **Runtime privileges:** UID/GID `nextjs` 1001, `USER nextjs`, Compose `cap_drop: ALL`, `no-new-privileges:true`,
  `mem_limit`/`pids_limit`, app publishes `127.0.0.1:3000` only, worker no ports, stop grace period, JSON log rotation.
- **Pinned node base:** `node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070`
  (currently the official tag manifest digest; update deliberately).
- **Build context exclusions:** `.dockerignore` excludes `.env*` (except `.env.example`), `.git`, node_modules, `.next`,
  logs, Compose/docs; build-time DB URLs are non-secret placeholders.

## 3. Vulnerability scanning and exception policy (enforceable gate)

- CI builds the actual production image with `docker build --pull --iidfile image-id.txt`, records the image ID, generates
  SPDX SBOM via `anchore/sbom-action`, runs Trivy JSON on `CRITICAL,HIGH` with `ignore-unfixed: false`, and evaluates it
  with `deploy/scripts/check_image_vulns.py` (same gate in prepared release workflow).
- Policy: **CRITICAL always blocks and cannot be excepted**; HIGH blocks unless a finding-specific exception in
  `deploy/security/image-scan-exceptions.json` matches vulnerability ID + package (optional installed version) and has
  non-empty owner, justification and unexpired `reviewBy` date. CRITICAL exceptions are invalid; invalid/expired policy
  input fails closed. CI artifact `image-scan` retains SBOM, Trivy JSON, policy summary and image ID on success/failure;
  scanned tag identity is verified against built image ID.
- **Current disposition (M1):** 0 CRITICAL; 10 HIGH exceptions for unfixed Debian base package advisories
  (`dpkg`, `gzip`, `libacl1`, `libncursesw6`/`libtinfo6`/`ncurses-base`/`ncurses-bin`, `libsystemd0`/`libudev1`,
  `perl-base`). All have no fixed Debian bookworm version, are outside the Node/Prisma app/worker runtime path and run
  non-root with cap_drop ALL; owner `release-manager`, reviewBy `2027-03-31`. Exceptions are visible in summary output
  (unused exceptions also reported) and expire/re-review; never silent/permanent.
- **Why acceptable:** all previously reported Critical/High actionable findings (npm/corepack/pnpm bundled deps, Prisma
  tooling transitive advisories, fixed Debian packages) are eliminated; remaining base OS advisories are individually
  reviewed with explicit expiry.

## 4. Supply chain, SBOM and provenance

- App image: SPDX SBOM + Trivy JSON + policy summary + built image ID are CI/release artifacts; publication resolves GHCR
  `RepoDigest` into `image-digest.txt` attached to GitHub Release. Base image digest pinned; Actions pinned to immutable
  commit SHAs; `pnpm-lock.yaml` frozen install.
- Hermes image: `runtime-manifest.json` pins upstream version/commit/image tag/tool count; `runtime-image.lock.json`
  records manifest/index/config/layer/archive digests, plugin version/tool count, Python and manifest hash; reproducible
  deterministic build verified by two builds; plugin tests/manifest tests run in CI. OCI rootfs executed through production
  driver for isolation/tool/runtime validation.
- Embedding service Python requirements use version ranges and its Dockerfile base is tag-only; MinIO builder bases and
  Postgres/Qdrant tags are not digest-pinned. These are documented reproducibility gaps for future releases (not hidden).

## 5. Compose and deployment assessment

`docker-compose.prod.yml` defines production core stack (Postgres, MinIO, minio-provision, migrate, app, worker, Qdrant)
and optional `embedding`/`external-search` profiles; app/worker build from `Dockerfile` and use explicit
`researchflow-app:0.1.0-rc.1` RC tag. Migration is one-shot explicit `migrate` service using Node/Prisma CLI. App depends
on healthy Postgres + successful minio-provision/migrate; MinIO identities separate root vs bucket-scoped app/backup.
Agent is explicitly unsupported in Compose; host-native OCI only. CI Deployment smoke exercises config validation, image
build, MinIO scoped identity, migrations, health, bootstrap/upload/extraction/private PDF, session revocation, metrics auth,
restart persistence, teardown.

## 6. Release requirements

- [ ] Required CI image job passes policy gate on release commit; artifacts retained.
- [ ] No unresolved CRITICAL finding; every HIGH exception active, owned, justified, expiring/reviewed.
- [ ] Release image built from reviewed commit, scanned image ID verified, immutable GHCR digest recorded and attached with
  SBOM/scan artifacts.
- [ ] Compose smoke green; operator deployment uses explicit digest behind TLS loopback proxy; no secrets in build args/layers.
- [ ] Hermes image pin matches manifest/lock/plugin when Agent is enabled; demo/old images are not silently substituted.
