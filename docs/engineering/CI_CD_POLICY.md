# CI/CD Policy

**Status:** Active policy
**Owner:** Repository maintainers
**Last reviewed:** 2026-12-17
**Baseline:** M1 release-hardening candidate

This policy describes the actual GitHub Actions workflows, required checks, security gates and release automation. A
green check is necessary but not sufficient for release; human go/no-go and operational evidence are still required.

## 1. Workflow inventory

| Workflow | Trigger | Purpose |
|---|---|---|
| `.github/workflows/ci.yml` | `push` to `main`, `pull_request` | Static checks/tests, PostgreSQL migrations + DB-gated tests + general upgrade rehearsal, production build, Python contract tests, browser E2E release-critical Playwright suites |
| `.github/workflows/codeql.yml` | `push`/`pull_request` to `main`, weekly schedule | CodeQL analysis for `javascript-typescript` and `python` |
| `.github/workflows/deploy-smoke.yml` | `push` to `main`, `pull_request`, manual dispatch | Application image build/SBOM/policy-gated Trivy scan; Compose stack first-use smoke |
| `.github/workflows/digest-trigger.yml` | weekday schedule/manual | Optional operator deployment daily-digest trigger; requires repo `vars.APP_URL` + `secrets.CRON_SECRET` |
| `.github/workflows/release.yml` | manual `workflow_dispatch` only | Prepared non-publishing-by-default release build/scan/artifact flow; publish conditionally for an existing release tag |

Dead push filters for old feature branches were removed; workflows run on `main`/PRs (CodeQL also scheduled).

## 2. CI jobs (`ci.yml`)

- **Static checks and standard tests:** frozen pnpm install, Prisma generate, `prisma validate`, `pnpm audit --prod
  --audit-level high`, `pnpm -r lint`, `pnpm -r test`.
- **PostgreSQL migrations and DB-gated tests:** disposable PostgreSQL 16 service, three fresh databases plus dedicated
  `ci_upgrade_baseline_test`; applies all migrations to fresh databases; verifies migration count/history/observability
  columns and `prisma migrate diff --exit-code`; runs `deploy/scripts/upgrade-rehearsal.sh` from supported baseline
  (`packages/db/upgrade-baselines.json`) with SQL-seeded fixture, full upgrade, fixture preservation and drift/status;
  configures all `*_TEST_DATABASE_URL` gates (including `BACKGROUND_TEST_DATABASE_URL` and Galaxy) and runs DB-gated
  packages/db and apps/web suites.
- **Python service contract tests:** Hermes plugin contract tests, Hermes runtime manifest/initializer tests, image
  vulnerability policy tests (stdlib), embedding service contract tests in a venv with pinned numpy (fake embedder; real
  model smoke opt-in only).
- **Production build:** frozen install, Prisma generate, Next.js production build.
- **Browser E2E (`Browser E2E`):** disposable PostgreSQL 16 database, Playwright Chromium install, production build and local production server, then release-critical browser suites (auth/theme/workspace isolation, Galaxy/Journey, PDF reader, tasks/draft safety/projects, activity/time, members, researchers, profile/password, topics/security) run serially against the running build with external providers/Agent disabled.

## 3. Required checks and repository protection

Ruleset `main-protection` (`29466749`, active) requires deletion/non-fast-forward blocking, pull requests (merge/squash),
and strict up-to-date status checks with these 9 required contexts:

1. `Static checks and standard tests`
2. `PostgreSQL migrations and DB-gated tests`
3. `Python service contract tests`
4. `Production build`
5. `Build, SBOM and scan the application image`
6. `Start the Compose stack and exercise first use`
7. `Analyze (javascript-typescript)`
8. `Analyze (python)`
9. `Browser E2E`

Do not rename required job/check contexts without updating the ruleset. Use PRs against `main`, wait for required checks,
review diff, merge with normal merge/squash policy; do not force-push or delete unmerged branches.

## 4. Container security gate (`deploy-smoke.yml` image job)

- Builds the actual production image (`docker build --pull --iidfile image-id.txt -t researchflow-app:0.1.0-rc.1 .`),
  generates SPDX SBOM, and runs Trivy JSON for `CRITICAL,HIGH` with `ignore-unfixed: false`.
- `deploy/scripts/check_image_vulns.py` evaluates the report against `deploy/security/image-scan-exceptions.json`:
  CRITICAL findings always fail and cannot be excepted; HIGH findings fail unless a finding-specific exception matches
  vulnerability ID + package (and optional installed version) with owner, justification and unexpired `reviewBy` date.
  Critical exceptions are rejected by validation. Policy input/errors fail the job.
- Artifact `image-scan` retains `researchflow-app.spdx.json`, `trivy-image.json`, `image-scan-summary.txt`, `image-id.txt`
  (on failure too); the job verifies `docker image inspect` for the scanned tag equals `image-id.txt`.
- Current disposition on final `main` `f94316a` (Deployment smoke run `49934194604`): Trivy 0.70.0, 0 CRITICAL, 10
  owned HIGH exceptions (review by 2027-03-31) for unfixed Debian base package advisories, 0 blocking findings; image ID
  `sha256:0a411d7581a89d5d36c36a73c16b56dece024c2b298e281fe2fc430055c106d9`; no scanner suppression/broad family hiding.
  See `docs/security/M1-CONTAINER-SECURITY-REPORT.md`.

## 5. Deployment smoke (`deploy-smoke.yml` compose job)

Builds the image, validates `docker compose -f docker-compose.prod.yml config --quiet`, starts PostgreSQL, MinIO (source
build with pinned version), `minio-provision` (bucket + bucket-scoped app identity verified with `mc` admin/bucket-create
negation), Qdrant (built from the pinned official static-pie musl v1.20.3 release asset with verified SHA-256), one-shot
`migrate`, then `app` and `worker`. An explicit Qdrant health gate waits for the container healthcheck and probes
authenticated `/readyz` (failing with bounded Qdrant logs if unhealthy) before migrations. Exercises `/api/health`,
first-user bootstrap, sample PDF upload/extraction/private PDF SHA-256 download, session revocation via password
change/logout, metrics auth (404 unauthenticated, bearer scrape, no secret-shaped output), restart persistence, and tears
down. Failure diagnostics are bounded/truncated before posting a check-run. Agent is intentionally disabled in Compose.

## 6. Release workflow (`release.yml`, prepared not published in M1)

- Manual `workflow_dispatch` only: inputs `version`, `notes_file`, boolean `publish` (default `false`). No tag push trigger,
  no tag creation, no deployment.
- Validates `0.x` version and notes file. When `publish: true`, requires an existing exact `v<version>` tag at `HEAD` and
  verifies all 9 required check conclusions are `success` on the commit.
- Builds/scans/SBOM/policy-verifies the image and uploads artifacts. Publication steps are conditional on `publish: true`
  and `environment: release`: GHCR login/push, immutable `RepoDigest` recorded in `image-digest.txt`, GitHub Release for
  existing tag from notes, upload SBOM/scan/summary/image ID/digest. No `latest`-only tag. See `M1-RELEASE-ENGINEERING.md`.

## 7. Permissions, pinning, concurrency, and artifacts

- GitHub Actions pinned to immutable commit SHAs (tag only as readability comment); checkouts disable persisted
  credentials; top-level permissions default `contents: read` except job-scoped needs.
- Workflows use `concurrency` groups; Deploy smoke cancels superseded PR runs; release/digest behave deliberately.
- `digest-trigger.yml` is optional operational automation and fails scheduled runs until `APP_URL`/`CRON_SECRET` are
  configured; it is not a release workflow or required check.
- Actions artifacts have retention managed by GitHub; release SBOM/scan/digest are attached to GitHub Release as release
  assets for retention (see `M1-RELEASE-ENGINEERING.md`).

## 8. Known CI limitations

- Required checks validate fresh DB, upgrade baseline rehearsal, Compose first-use smoke and the focused release-critical
  browser E2E suite. The browser job does not run live-provider/opt-in specs, website-rendering/MinIO scenarios, or manual
  cross-browser/device/screen-reader QA; those remain documented release-report limitations.
- Container scan policy currently scans the app image; embedding/MinIO/Hermes image scans are not all required CI jobs
  (Hermes offline build produces lock/SBOM/provenance; image base gaps documented in `CONTAINER_GOVERNANCE.md`).
- No `dependabot.yml` in repo; server-side Dependabot security updates, secret scanning/push protection, private
  vulnerability reporting and CodeQL are enabled. Secret scanning non-provider patterns/validity checks remain optional
  hardening.
- Local validation hosts may lack Docker/Podman; do not claim local container rehearsal when only CI smoke ran.

## 9. Local validation commands

```bash
# Static/standard tests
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

# Database fresh + upgrade rehearsal on disposable databases
UPGRADE_BASELINE_DATABASE_URL="postgresql://.../your_upgrade_test_db" deploy/scripts/upgrade-rehearsal.sh

# Workflow YAML syntax and relative-link checks
python3 -c "import yaml,glob; [yaml.safe_load(open(f)) for f in glob.glob('.github/workflows/*.yml')]"
```

## 10. Definition of green `main`

All 9 required checks success on latest `main` commit; CodeQL/secret scanning no unresolved critical alerts; Deploy smoke
image policy passes with no critical findings and only active owned HIGH exceptions; PRs merged under ruleset. Release
still requires explicit human gates and final candidate evidence.
