# Container Governance

**Status:** Active policy — current main scan policy PASS (0 CRITICAL/10 unchanged owned HIGH exceptions); ACC-01 acceptance pending explicit release-manager sign-off
**Owner:** Repository maintainers / release security reviewer
**Last reviewed:** 2026-12-19
**Evidence:** `docs/security/M1-CONTAINER-SECURITY-REPORT.md`, `docs/release/M1-RELEASE-ENGINEERING.md`, `docs/release/V0.1.0-RELEASE-VALIDATION-REPORT.md`, `docs/reports/final-production-readiness/SECURITY-AND-RESIDUAL-RISK-ASSESSMENT.md`, `docs/reports/release-governance/SECURITY-RISK-ACCEPTANCE-REGISTER.md`.

## 1. Image inventory and current posture

| Image | Location | Version/tag plan | Base/runtime posture |
|---|---|---|---|
| ResearchFlow app | `Dockerfile`, `docker-compose.prod.yml` | RC build tag `researchflow-app:0.1.0-rc.1`; release `ghcr.io/<owner>/researchflow-app:0.1.0` with digest | Multi-stage build: builder (full deps, Next build), prod-deps (production-only deps + Prisma generate with OpenSSL), runtime from digest-pinned `public.ecr.aws/docker/library/node:24-bookworm-slim@sha256:115c0283…d27b8`, OS `apt-get upgrade` + runtime-only packages, npm/corepack/pnpm/yarn removed, unused `zlib1g` purged, non-root UID/GID 1001, cap_drop ALL, no-new-privileges, healthcheck, loopback published port only |
| ResearchFlow embedding | `services/embedding-service/Dockerfile`, Compose profile `embedding` | Independent service `researchflow-embedding:1.0.0` | Python wrapper serving BGE-M3; requires model files volume and API key; base/ranges tag-pinned gaps remain |
| ResearchFlow Hermes agent | `services/hermes/runtime-manifest.json`, `runtime-image.lock.json`, offline `build-oci-image.py`; alternative `services/hermes/Dockerfile` | Independent `researchflow/hermes-agent:1.0.0-rf.4`, manifest digest `sha256:fe013fdb…514bc0` | Pinned Hermes v1.0.0 commit, locked venv Python 3.14.0, plugin 1.4.0/36 tools, deterministic minimal rootfs, seccomp/Landlock/crun/systemd user scope, UID 10001, read-only root, no capabilities after setup; reproducible lock verified twice |
| MinIO | `deploy/minio/Dockerfile`, Compose | `researchflow-minio:RELEASE.2025-10-15T17-29-55Z` | Source-built from pinned MinIO release tag and pinned `mc` pseudo-version; builder Debian/golang bases tag-pinned (digest gap documented); Compose applies `cap_drop: ALL` and `no-new-privileges`; used only for the data plane; bucket-scoped app/backup identities are provisioned separately by `minio-provision` |
| SearXNG (optional) | Compose `external-search` profile | `ghcr.io/searxng/searxng:2026.12.12-24d2ed53d@sha256:2c7656ab…ffcd0` | Pinned tag + digest, internal-only networks/no published port, secret required via env, AGPL upstream unmodified |
| PostgreSQL | Compose | `public.ecr.aws/docker/library/postgres:16-alpine` (official ECR mirror, tag-pinned) | Internal network only; healthcheck; persistent volume; no host port published |
| Qdrant | `deploy/qdrant/Dockerfile`, Compose | `researchflow-qdrant:v1.20.3` | Built from the official Qdrant v1.20.3 **static-pie musl** release asset with SHA-256 `3d0dc4b50492afa37fb4657a605211e86c8e4c9ba53f31161f72ed5c60fc24a2` verified against GitHub release metadata; `public.ecr.aws/docker/library/debian:bookworm-slim` base, non-root UID 10001, owned `/qdrant/storage` + `/qdrant/snapshots`, `cap_drop: ALL`, `no-new-privileges`; Compose healthcheck and CI `readyz` gate; internal network, no host port |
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
- **Pinned node base:** `node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8` (Node.js 24.24.0 LTS)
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
- **Current disposition (M1 final candidate):** 0 CRITICAL; 10 HIGH exceptions for unfixed Debian base package advisories
  (`dpkg`, `gzip`, `libacl1`, `libncursesw6`/`libtinfo6`/`ncurses-base`/`ncurses-bin`, `libsystemd0`/`libudev1`,
  `perl-base`). All have no fixed Debian bookworm version, are outside the Node/Prisma app/worker runtime path and run
  non-root with cap_drop ALL; owner `release-manager`, reviewBy `2027-03-31`. Exceptions are visible in summary output
  (unused exceptions also reported) and expire/re-review; never silent/permanent.
- **Current main evidence (`bf882f92a7a3f74af0d99d9f588cdf43f3b95227`, Deployment smoke run `50514889642`):** scan PASS with image ID `sha256:d80c465e07d36e3a84289ec277915ec681ccff001ccc426b64602b191e82b9ae`, 0 CRITICAL / 10 matching accepted HIGH exceptions (unchanged file `b8b34f...c69c0`) / 0 blocking; SPDX SBOM, Trivy JSON, policy summary and image ID retained as CI artifacts. Rebuild image ID differs from earlier candidates due to OS package refresh while the finding set matches. ACC-01 acceptance for public release is **pending explicit human sign-off** (`docs/reports/release-governance/SECURITY-RISK-ACCEPTANCE-REGISTER.md`, `docs/release/V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md`). Earlier candidate evidence (`2a32176`, run `50417764413`, image ID `sha256:1063a5c3…fb910`) and historical M1 evidence (`f94316a`, run `49934194604`, image ID `sha256:0a411d75…c106d9`) remain in the dated reports.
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
  Postgres tags are not digest-pinned. Qdrant uses a pinned-source static musl release asset with verified SHA-256 and a
  Debian point-release base tag; base-image digest pinning for these service images remains a documented reproducibility
  gap for future releases (not hidden).

## 5. Compose and deployment assessment

`docker-compose.prod.yml` defines production core stack (Postgres, MinIO, minio-provision, migrate, app, worker, Qdrant)
and optional `embedding`/`external-search` profiles; app/worker build from `Dockerfile` and use explicit
`researchflow-app:0.1.0-rc.1` RC tag. Migration is one-shot explicit `migrate` service using Node/Prisma CLI. App depends
on healthy Postgres + successful minio-provision/migrate; MinIO identities separate root vs bucket-scoped app/backup.
Agent is explicitly unsupported in Compose; host-native OCI only (`AGENT_ENABLED=false` default; Agent production profile
validated conditionally per `docs/agents/M1-HERMES-PRODUCTION-READINESS.md`). CI Deployment smoke exercises config
validation, image build, MinIO scoped identity, pinned Qdrant image build + health/`readyz` gate, migrations, health,
bootstrap/upload/extraction/private PDF, session revocation, metrics auth, restart persistence, teardown.

## 6. Release requirements

- [ ] Required CI image job passes policy gate on release commit; artifacts retained.
- [ ] No unresolved CRITICAL finding; every HIGH exception active, owned, justified, expiring/reviewed.
- [ ] Release image built from reviewed commit, scanned image ID verified, immutable GHCR digest recorded and attached with
  SBOM/scan artifacts.
- [ ] Compose smoke green; operator deployment uses explicit digest behind TLS loopback proxy; no secrets in build args/layers.
- [ ] Hermes image pin matches manifest/lock/plugin when Agent is enabled; demo/old images are not silently substituted.
