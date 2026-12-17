# Dependency Governance

**Status:** Active policy
**Owner:** Repository maintainers / release security reviewer
**Last reviewed:** 2026-12-17
**Evidence:** `docs/security/M1-DEPENDENCY-SECURITY-REPORT.md`.

## 1. Inventory

### Node.js / pnpm workspace
- Node.js 22 base/runtime (local validation host may use newer; CI uses Node 22); pnpm `10.30.3` via `packageManager` and
  Corepack for builds only (not shipped in production runtime image).
- Workspace packages: root (Next dependency, tooling devDependencies), `apps/web` (Next.js 15, React 19, next-intl,
  Prisma client, three, pdfjs-dist, resend, zod 4.6.7, etc.), `packages/db` (`@prisma/client` + Prisma CLI 6.19.3,
  runtime prod dependencies), `packages/core`, `packages/storage`. `tsx` and `prisma` are production dependencies because
  the shared production image invokes worker/migrations directly with Node (no pnpm in runtime).
- Lockfile `pnpm-lock.yaml` committed; frozen-lockfile in CI/build. `.dockerignore`/multi-stage build prunes devDependencies.

### Python
- `services/hermes-plugin`: stdlib-only package (`researchflow_hermes` 1.4.0, 36 tools); plugin contract tests.
- `services/embedding-service`: wrapper requirements are version ranges (not fully pinned); CI installs pinned numpy 2.2.6
  for fake-embedder contract tests; real BGE-M3 model smoke opt-in only.
- Hermes runtime venv: locked upstream `uv.lock` + pinned Hermes v1.0.0 commit; offline image build records plugin/tool
  metadata/lock provenance in `services/hermes/runtime-image.lock.json`; Python 3.14.0 pinned in runtime manifest.

### Containers and external images
- App Node base digest pinned; app image scanned by policy gate. External images: SearXNG tag+digest pinned; PostgreSQL 16
  alpine, Qdrant v1.20.3, MinIO release source build, embedding Python base and Hermes Dockerfile Python base remain
  tag-pinned gaps (documented in `CONTAINER_GOVERNANCE.md`).

### GitHub Actions and external services
- All workflow actions pinned to immutable commit SHAs with tag comments; checkouts disable persisted credentials.
- External scholarly providers: OpenAlex/Crossref/arXiv enabled by default when reachable; Semantic Scholar disabled by
  default with license acknowledgement/persistent-cache controls (`GALAXY-PROVIDER-LICENSING.md`). Optional embedding,
  external search/SearXNG, email, LLM provider, Docling sidecar. No centralized provider credentials ship.

## 2. Vulnerability audit and current disposition

### Production Node.js audit
`pnpm audit --prod --audit-level high` is **clean** after M1 overrides:

```json
"overrides": {
  "deepmerge-ts": "8.0.2",
  "effect": "3.22.1"
}
```

The merged `package.json` overrides and `pnpm-lock.yaml` resolve `deepmerge-ts@8.0.2` and `effect@3.22.1` (actual merged lockfile version verified; `effect` 3.22.1, not 3.22.2) under `@prisma/config@6.19.3` / Prisma 6.19.3 tooling. Previously two High advisories entered via Prisma CLI tooling underneath `@prisma/client` (`deepmerge-ts` 7.1.5 CVE-2026-40345; `effect` 3.21.0 CVE-2026-121707). M1 upgrades both via pnpm overrides to patched versions (`8.0.2`, `3.22.1`) that are compatible with Prisma 6.19.3; verified `prisma validate`, `prisma generate`, fresh migration deploy, schema status/drift, production build, DB-gated suites and CI. On the final candidate, `pnpm audit --prod --audit-level high` returned `No known vulnerabilities found` and `pnpm audit --prod --json` reported 353 production dependencies with 0 advisories. CI static job enforces `pnpm audit --prod --audit-level high`. See `docs/security/M1-DEPENDENCY-SECURITY-REPORT.md`.

### Container scan
App image reduced from 3 CRITICAL / 94 HIGH findings (single-stage with devDependencies + npm/corepack/pnpm + stale base) to
**0 CRITICAL**, with 10 individually owned, justified, unexpired HIGH exceptions for unfixed Debian base packages; see
`docs/security/M1-CONTAINER-SECURITY-REPORT.md`. Policy gate fails on any new CRITICAL or unreviewed/expired HIGH; no
ignore-unfixed suppression, no critical exceptions.

### Python / service dependencies
- Hermes upstream v1.0.0 commit pinned; plugin has no third-party Python runtime dependencies; stdlib contract tests.
- Embedding wrapper requirements ranges remain a reproducibility gap; real model/BGE-M3 smoke not run in CI; operator
  should obtain models from trusted source and run smoke check in their environment.
- Actions pinned to SHAs (no floating tags).
- Secret scanning/push protection/Dependabot security updates/private vulnerability reporting enabled server-side; no
  committed `dependabot.yml`; review workflow changes deliberately.

## 3. Upgrade rules

1. Use supported/maintained versions; do not blindly upgrade incompatible majors (e.g. Prisma major config/client changes)
   without full validation; avoid introducing duplicate models/compat layers to mask drift.
2. Update lockfile with `pnpm install` and commit; CI uses `--frozen-lockfile`; run lint, unit, DB-gated suites, production
   build, image build/scan policy and Python tests.
3. Prisma: verify schema validate, client generate, migrations fresh + upgrade rehearsal + drift, DB tests, build.
4. External images: update tag/digest deliberately; update manifest/lock/env/docs pins (tests enforce manifest/plugin/pin
   consistency). Never rely on floating `latest`.
5. Security exceptions: finding-specific (CVE/advisory + package), justified, owned, with review/expiry date; never broaden
   to package families; critical findings cannot be excepted; remove stale exceptions when fixed/unused.
6. Secret/credential updates: rotate via deployment procedures; never commit real credentials; `.env.example` only
   placeholders or blank optional values (production validation tests).

## 4. Verification commands

```bash
pnpm install --frozen-lockfile
pnpm db:generate
pnpm --filter @paper-viewer/db exec prisma validate --schema prisma/schema.prisma
pnpm audit --prod --audit-level high
pnpm -r lint
pnpm -r test
pnpm --filter @paper-viewer/web build

# Python contract tests
python3 -m unittest discover -s services/hermes-plugin/tests -v
python3 -m unittest discover -s services/hermes/tests -v
python3 -m unittest discover -s deploy/scripts -p 'test_*.py' -v
(cd services/embedding-service && python3 -m unittest discover -s tests -v)

# Container policy (report produced by CI Trivy artifact or local trivy)
python3 deploy/scripts/check_image_vulns.py --report trivy-image.json \
  --exceptions deploy/security/image-scan-exceptions.json

# Hermes lock/manifest consistency
python3 -m unittest services/hermes/tests/test_runtime_manifest.py -v
```

## 5. Remaining gaps / follow-ups

- Add pinned requirements + base digest for embedding service and digest pins for MinIO/Postgres/Hermes Docker base
  images in a future release cycle (Qdrant's official release asset is already SHA-256 pinned).
- Optional paid hosted LLM/email/SearXNG/real embedding live validation remains operator/environment dependent; local Ollama production OCI tool runs were exercised in M1 final-candidate validation with adequate model context (see `docs/agents/M1-HERMES-PRODUCTION-READINESS.md`).
- Re-review the ten Debian base HIGH exceptions by 2027-03-31 or sooner when Debian publishes fixes/base update.
- Consider repository Dependabot config and secret scanning non-provider/validity checks as future hardening.
