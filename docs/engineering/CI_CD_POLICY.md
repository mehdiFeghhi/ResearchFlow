# CI/CD Policy

**Status:** Active policy
**Owner:** Repository maintainers
**Last audited:** 2026-12-13
**Baseline:** `main` @ `b085c72df9a044977643726d9e5e498432d80ade`

This document inventories the GitHub Actions workflows, records their current
state, defines the checks required before merging, and separates continuous
integration from deployment. A workflow that builds an artifact must never be
mistaken for authorisation to deploy it.

---

## 1. Workflow inventory

| Workflow | File | Class | Triggers | Permissions | Status at audit |
|---|---|---|---|---|---|
| CI | `.github/workflows/ci.yml` | Required CI / test / build / Python contracts | `push` to `main`, every `pull_request` | `contents: read` | **Green at `00d39c7`** |
| digest-trigger | `.github/workflows/digest-trigger.yml` | Operational schedule (touches production) | `schedule` (weekdays), `workflow_dispatch` | `{}` (none) | Active; not a release workflow |

There are no deployment, release, security, or obsolete/duplicate workflows.

### 1.1 CI jobs

| Job | Name shown to branch protection | Timeout | What it does |
|---|---|---|---|
| `static` | `Static checks and standard tests` | 15 min | frozen install, Prisma generate/validate, typecheck, unit tests |
| `database` | `PostgreSQL migrations and DB-gated tests` | 35 min | PostgreSQL 16 service, disposable DBs, migrate deploy, migration/drift checks, DB-gated tests |
| `build` | `Production build` | 25 min | frozen install, Prisma generate, Next.js production build |

Shared controls:

- `concurrency` cancels superseded runs on the same ref;
- Node.js 22 and the lockfile-pinned pnpm are used;
- `pnpm install --frozen-lockfile` is mandatory;
- no repository secrets are used;
- no artifacts are uploaded;
- no deployment occurs.

### 1.2 digest-trigger

This workflow calls the deployed application's `/api/cron/daily-digest`
endpoint with `CRON_SECRET` and `APP_URL`. It can cause production data changes
(digest generation and push). It is **operational automation**, not CI and not a
release workflow. It must never be repurposed to deploy a build.

## 2. CI status

### 2.1 Baseline failure (resolved)

GitHub Actions run **`49047367553`** on `main` at `b085c72` concluded
`failure`:

| Job | Result | Failing step |
|---|---|---|
| `Static checks and standard tests` | failure | `Standard unit tests` |
| `PostgreSQL migrations and DB-gated tests` | failure | `DB-gated packages/db tests` |
| `Production build` | success | — |

The database job failed because several DB-gated suites truncate `Workspace`
or `User`, and PostgreSQL fires `TRUNCATE ... CASCADE` into the append-only
`ActivitySessionEvent` table. The unit job failed because the Arabic, French,
and German catalogs gained the intentional `settingsNav` and `settingsAgent`
namespaces while the fallback test still asserted that `agent` was the only
top-level key.

### 2.2 Resolution (PR #6)

PR [#6](https://github.com/mehdiFeghhi/ResearchFlow/pull/6) merged at
`af19d5b5c4a78264c54c6925cfdd9f432ffdcc2b`:

- `apps/web/app/messages.test.ts` now accepts the intentional namespaces,
  requires complete `agent`/`settingsAgent` parity, and validates ICU
  placeholders for every translated key.
- `test-support/truncate-fixtures.ts` disables only `BEFORE TRUNCATE` triggers
  for the duration of one disposable-database reset and re-enables them in
  `finally`. UPDATE/DELETE append-only guards are never disabled.
- Every DB-gated suite that truncates `Workspace`/`User` uses that helper and
  retains its disposable-database assertion.

Verification on fresh disposable PostgreSQL 16 databases:

| Check | Result |
|---|---|
| `Static checks and standard tests` | success |
| `PostgreSQL migrations and DB-gated tests` | success |
| `Production build` | success |
| Full DB suite (`32 passed | 1 skipped` files) | `306 passed | 9 skipped` |
| Full unit suite | `1,993 passed | 727 skipped` |

### 2.3 Current state

`main` at `af19d5b` is green: all three CI jobs pass on the same commit. The
same is true at `00d39c7`. A green `Production build` alone is still not a
release authorisation; see [`RELEASE_PROCESS.md`](./RELEASE_PROCESS.md).

### 2.4 M11 hardening update

M11 (branch `feat/m11-production-readiness`, based on `00d39c7`) changes the
pipeline without weakening any assertion:

- adds the previously omitted DB gate variables (`T3_5`, `T3_6`, `T3_7`,
  `M9A`, `M9B`, `M9D`, `M10C`, `JOURNEY`) so those DB-gated suites execute in
  CI instead of self-skipping;
- maps `M8_TEST_DATABASE_URL` to the app disposable database because the M8
  append-only fixture guard requires `DATABASE_URL === M8_TEST_DATABASE_URL`;
  the job still runs files sequentially;
- adds a stdlib Python job for the Hermes plugin contract tests and the
  embedding-service fake-embedder contract tests;
- keeps `--frozen-lockfile`, pinned Actions, read-only token permissions, and
  the explicit disposable-database guard.

The M11 Verification section of `M11-FINAL-REPORT.md` records the local run at
the branch commit. Branch protection and required-check enforcement remain an
owner/admin action because the anonymous REST API cannot read or write them.

## 3. Required checks for `main`

After the two failures are fixed, configure these as required status checks:

1. `Static checks and standard tests`
2. `PostgreSQL migrations and DB-gated tests`
3. `Production build`

Rules:

- Checks must pass on the exact commit being merged.
- Do not use "allow administrators to bypass" for required checks.
- Renaming a job changes the check name and silently breaks branch protection.
  Rename jobs only with a matching protection update.
- Do not mark a flaky test as required until its flakiness is fixed. Quarantine
  it explicitly and record why.
- A required check that cannot run (for example, an external service outage)
  blocks the merge; it is not treated as success.

## 4. Gaps in the current pipeline

| Gap | Impact | Recommendation | Priority |
|---|---|---|---|
| No ESLint | `lint` is `tsc --noEmit` only; style and some correctness rules are not checked | Add ESLint with a reviewed config, then add a CI step | P1 |
| No E2E in CI | Playwright exists but is not run on PRs | Add a bounded smoke suite on PRs; full suite nightly | P1 |
| No secret scan | A secret can be committed and merged | Add gitleaks or GitHub secret scanning + push protection | P0 |
| No dependency audit | Vulnerable dependencies merge silently | Add `pnpm audit --prod` with an explicit allowlist | P0 |
| No SAST | Code-level issues found late | Enable CodeQL for JS/TS | P1 |
| No container build/scan | The shipped image is never validated on PRs | Build on release tags; scan and retain SBOM | P1 |
| No coverage threshold | Regressions in test coverage are invisible | Report coverage; do not set a blocking threshold until stable | P2 |
| No migration-downgrade test | Only forward migration is tested | Document forward-only policy; test restore instead | P2 |
| No artifact retention | Build/test evidence disappears | Upload release evidence with 90-day retention | P2 |
| No scheduled dependency/security run | New advisories are not noticed | Weekly Dependabot + CodeQL schedule | P1 |

## 5. Proposed pipeline

```text
pull_request / push main
        │
        ├── static: install → prisma generate/validate → typecheck → unit
        ├── database: postgres 16 → disposable DBs → migrate → drift → DB tests
        ├── build: install → prisma generate → next build
        ├── security: secret scan → prod dependency audit → CodeQL
        └── e2e (smoke): Playwright against a disposable build
                          │
                          └── all required checks green
                                  │
                              merge to main
                                  │
                          release tag v*.*.*
                                  │
                    release workflow (manual gate)
                    build → scan → SBOM → publish by version+digest
                                  │
                       GitHub Release (no deployment)
```

Deployment remains a separate operator action.

## 6. Security and permissions

Current controls:

- `permissions: contents: read` on CI; `permissions: {}` on digest-trigger.
- No repository secrets are exposed to CI.
- `actions/checkout` now uses `persist-credentials: false`, so the job token is
  not left in `.git/config`.
- Third-party Actions are pinned to immutable commit SHAs.
- Actions are limited to `actions/checkout`, `actions/setup-node`, and
  `pnpm/action-setup`.

Rules:

1. Default to the least privilege that makes the job work.
2. Grant `contents: write`, `packages: write`, `id-token: write`, or
   `security-events: write` only to the specific job that needs it.
3. Never expose repository secrets to `pull_request` workflows from forks.
4. Do not run untrusted PR code with a write-scoped token.
5. Pin every Action to a commit SHA. Update the SHA deliberately and record the
   version in a comment.
6. Do not add a third-party Action that is not actively maintained or verified.
7. Do not cache `node_modules`; cache only the package-manager store through the
   supported setup action.
8. Do not upload secrets, `.env` files, database dumps, or model weights as
   artifacts.

### Changes applied in this milestone

`.github/workflows/ci.yml`:

| Before | After |
|---|---|
| `actions/checkout@v4` | `actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4` + `persist-credentials: false` |
| `actions/setup-node@v4` | `actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4` |
| `pnpm/action-setup@v4` | `pnpm/action-setup@b906affcce14559ad1aafd4ab0e942779e9f58b1 # v4` |

No job, trigger, permission, test, or build command was changed. The workflow
was parsed as YAML after the edit, and the SHAs were resolved from the upstream
repositories on 2026-12-13.

## 7. Deployment safety

There is no deployment workflow in this repository. Two mechanisms can still
affect production:

1. **Vercel Git integration.** If `main` is connected to a Vercel production
   project, a merge can deploy the app. Since PR #6, the Vercel build no longer
   runs `prisma migrate deploy`; it only generates Prisma Client and builds
   Next.js. Schema changes must be applied explicitly with
   `pnpm db:migrate:deploy` before deployment.
2. **digest-trigger.** The scheduled workflow calls a production endpoint with a
   real secret.

Therefore:

- Keep production migrations out of build commands. A build, preview, or Git
  push must never mutate the production database.
- Do not add an automatic deploy job. If deployment automation is introduced,
  it must use a protected `release` environment, a manual approval, and an
  explicit image digest.
- A release workflow may publish artifacts but must not deploy them.
- Confirm the Vercel production-branch mapping before relying on a merge as a
  deployment trigger. No GitHub deployments, deployment hooks, or deployment
  statuses were observed at audit time.

This milestone did not add deployment automation. The merge that integrated
PR #6 could not run a production migration because the build command no longer
contains one.

## 8. Caching, concurrency, and artifacts

| Control | Current | Policy |
|---|---|---|
| Concurrency | `ci-${workflow}-${ref}`, cancel in progress | Keep; required checks should evaluate the latest commit |
| Cache | `actions/setup-node` pnpm store cache | Keep; do not cache `node_modules` or build output |
| Artifacts | None | Add SBOM/scan reports for releases; retain 90 days |
| Logs | Default GitHub retention | Keep at least the release support window for release runs |
| Timeouts | 15/35/25 minutes | Keep; fail rather than hang |
| Failure behaviour | Jobs run independently | Keep; do not mask a failed job with `continue-on-error` |

## 9. Validation commands

```bash
# YAML syntax (PyYAML available; actionlint not installed here)
python3 -c "import yaml; yaml.safe_load(open('.github/workflows/ci.yml')); print('OK')"
python3 -c "import yaml; yaml.safe_load(open('.github/workflows/digest-trigger.yml')); print('OK')"

# Confirm no floating action tags remain
grep -rhoE 'uses: [^ ]+' .github/workflows/*.yml

# Reproduce the local checks
pnpm install --frozen-lockfile
pnpm --filter @paper-viewer/db prisma:generate
pnpm -r lint
pnpm -r test
```

`actionlint` was not available; install it in CI or locally before relying on
schema-level workflow validation.

## 10. Definition of a green `main`

`main` is green only when:

- all three CI jobs pass on the same commit;
- the required checks are enforced by branch protection;
- no required check is skipped, cancelled, or allowed to fail;
- the failing tests in §2 are fixed and have a regression test;
- the workflow file itself is reviewed and pinned.

At M10-C.3 close, all three jobs pass on `main` at `af19d5b`. The remaining
enforcement step is branch protection, which is still absent.
