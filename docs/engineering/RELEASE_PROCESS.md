# Release Process

**Status:** Active policy — **no release is currently authorised**
**Owner:** Release manager
**Last audited:** 2026-12-13
**Baseline:** `main` @ `b085c72df9a044977643726d9e5e498432d80ade`

This document defines how ResearchFlow is released. It separates **release
criteria** from **release automation**: a green workflow is necessary but never
sufficient. A release is published only when the release manager records that
every gate below passed on the release commit.

The first planned version is `v0.1.0` (see
[`VERSIONING_POLICY.md`](./VERSIONING_POLICY.md)). It is **not ready** today.

---

## 1. Release roles

| Role | Responsibility |
|---|---|
| Release manager | Owns the checklist, version, tag, release notes, and go/no-go |
| Engineering reviewer | Confirms code, tests, migrations, and compatibility |
| Security reviewer | Confirms dependency, secret, and container findings |
| Operator | Confirms backup/restore and deployment prerequisites; performs deployment |

For a small project one person may hold more than one role, but the go/no-go
evidence must still be recorded in the release PR.

## 2. Release blockers at audit

| ID | Blocker | Evidence | Required before |
|---|---|---|---|
| REL-01 | ~~`main` CI fails~~ **Resolved in PR #6 (`af19d5b`)** | All three CI jobs pass on the merge commit | — |
| REL-02 | Branch protection absent | `main.protected = false`; 0 rulesets | Any tag |
| REL-03 | Production dependency vulnerabilities unresolved | `pnpm audit --prod`: 69 advisory records, 5 critical / 45 high affected package instances | Runtime release |
| REL-04 | Docker build/scan not executable here | `docker` not installed; no image digest or SBOM for the app image | Image publication |
| REL-05 | ~~Vercel production build runs migrations~~ **Resolved in PR #6** | `vercel.json` now only generates Prisma Client and builds Next.js; migrations use `pnpm db:migrate:deploy` | — |
| REL-06 | No prior release rehearsal | 0 tags, 0 releases, no changelog entry for a version | First stable release |

REL-01 and REL-05 are closed. Until REL-02, REL-03, REL-04, and REL-06 are
closed, the release decision is **NO-GO**.

## 3. Release criteria (all must pass)

### 3.1 Product and scope

- [ ] Release scope is recorded in a release PR with linked issues/decisions.
- [ ] No unfinished feature is presented as complete in README or release notes.
- [ ] Breaking changes are identified and versioned per policy.
- [ ] Supported upgrade path is documented (including `0.x` caveats).

### 3.2 Code quality

- [ ] `pnpm install --frozen-lockfile` succeeds from a clean checkout.
- [ ] `pnpm --filter @paper-viewer/db prisma:generate` succeeds.
- [ ] Prisma schema validation passes.
- [ ] Typecheck/lint (`pnpm -r lint`) passes.
- [ ] Unit tests (`pnpm -r test`) pass.
- [ ] Database-gated tests pass against disposable PostgreSQL 16 databases.
- [ ] Production build (`pnpm --filter @paper-viewer/web build`) succeeds.
- [ ] No required CI check is skipped or allowed to fail.

### 3.3 Database

- [ ] All migrations apply to a fresh database.
- [ ] All migrations apply to a database at the previous release.
- [ ] `prisma migrate status` reports no pending/failed migration.
- [ ] `prisma migrate diff --exit-code` reports no schema drift.
- [ ] Backup and restore were verified for any release that migrates data.
- [ ] Destructive changes have an explicit runbook and approval.

### 3.4 Security

- [ ] No unaccepted critical/high vulnerability in the production image or
  runtime dependencies.
- [ ] Secret scan is clean (tracked files and new commits).
- [ ] Image scan is clean or every finding has a written acceptance.
- [ ] SBOM is generated and attached to the release.
- [ ] No credential is present in build args, image layers, compose files, or
  release notes.

### 3.5 Containers and deployment

- [ ] Every production image uses an explicit version and, for rollout, a
  digest.
- [ ] Base images and external service images are pinned.
- [ ] Compose configuration validates (`docker compose config`).
- [ ] Migrations run as an explicit step, not implicitly during app build.
- [ ] Health checks and rollback procedure are verified.
- [ ] The release does not deploy to production automatically.

### 3.6 Documentation

- [ ] `CHANGELOG.md` has an entry for the version.
- [ ] Release notes list changes, breaking changes, known issues, and the exact
  component versions (Hermes, SearXNG, embedding model, schema).
- [ ] Environment-variable changes are reflected in `.env.example` and
  `deploy/env/*.env.example`.
- [ ] Operational runbooks are current.

## 4. Release workflow

The following is the required sequence. Commands are run from a clean checkout
of the release commit.

### Step 1 — Freeze and prepare

```bash
git fetch origin --prune
git switch main
git pull --ff-only
git status --short          # must be empty
```

Create `release/<x.y.z>` from `main`. Only release metadata (version,
changelog, release notes) may change on this branch.

### Step 2 — Release readiness checks

```bash
pnpm install --frozen-lockfile
pnpm --filter @paper-viewer/db prisma:generate
pnpm --filter @paper-viewer/db exec prisma validate --schema prisma/schema.prisma
pnpm -r lint
pnpm -r test
pnpm --filter @paper-viewer/web build
```

The database suite requires disposable PostgreSQL databases. Use the CI
procedure; never point release checks at production.

### Step 3 — Database migration validation

```bash
# Fresh database
DATABASE_URL="$FRESH_DB" DIRECT_URL="$FRESH_DB" \
  pnpm --filter @paper-viewer/db exec prisma migrate deploy --schema prisma/schema.prisma

# Upgrade database (previous release schema + data fixture)
DATABASE_URL="$UPGRADE_DB" DIRECT_URL="$UPGRADE_DB" \
  pnpm --filter @paper-viewer/db exec prisma migrate deploy --schema prisma/schema.prisma

# Drift check
pnpm --filter @paper-viewer/db exec prisma migrate diff \
  --from-url "$UPGRADE_DB" \
  --to-schema-datamodel prisma/schema.prisma \
  --exit-code
```

Record the migration count, applied count, failed count, and the drift result.

### Step 4 — Production build and image

```bash
docker build --pull \
  --build-arg DATABASE_URL="postgresql://build:build@127.0.0.1:5432/build" \
  --build-arg DIRECT_URL="postgresql://build:build@127.0.0.1:5432/build" \
  -t researchflow-app:<x.y.z> .

docker image inspect researchflow-app:<x.y.z> --format '{{.Id}}'
```

Build the embedding image only if it changed. Build the Hermes image only if
its pinned commit or plugin changed.

### Step 5 — Image scanning and SBOM

Use a current scanner (Trivy, Grype, or equivalent) and retain the report:

```bash
trivy image --severity CRITICAL,HIGH --exit-code 1 researchflow-app:<x.y.z>
syft researchflow-app:<x.y.z> -o spdx-json > researchflow-app-<x.y.z>.spdx.json
```

If the scanner is unavailable, the release cannot claim a scanned image. Record
the limitation; do not write "scanned" without evidence.

Optionally sign the image and attach provenance (cosign / build attestations).
Signing is recommended before `1.0.0`.

### Step 6 — Publish immutable artifacts

- Push to the registry with the explicit version, then resolve and record the
  digest:

```bash
docker tag researchflow-app:<x.y.z> ghcr.io/<owner>/researchflow-app:<x.y.z>
docker push ghcr.io/<owner>/researchflow-app:<x.y.z>
docker inspect --format='{{index .RepoDigests 0}}' ghcr.io/<owner>/researchflow-app:<x.y.z>
```

- Do **not** publish `latest` as the only identifier. If a convenience tag is
  published, it must point at the same digest and must never be the production
  reference.
- Retain the image digest, SBOM, scan report, and build logs for the release.

### Step 7 — Git tag

```bash
git tag -a v<x.y.z> -m "ResearchFlow v<x.y.z>" <release-commit>
git push origin v<x.y.z>
```

The tag commit must be on `main` and the worktree must be clean. Tags are
immutable.

### Step 8 — GitHub Release

- Title: `ResearchFlow v<x.y.z>`.
- Body: changelog, breaking changes, known issues, component pins, image
  digest, SBOM link, scan result, upgrade/migration notes.
- Mark pre-releases as pre-release.
- Do not attach secrets, `.env` files, database dumps, or model weights.

### Step 9 — Post-release verification

- [ ] Tag and GitHub Release point at the intended commit.
- [ ] Image digest in the release notes resolves.
- [ ] A clean environment can pull and start the image with documented
  configuration.
- [ ] `/api/health` returns healthy.
- [ ] Migrations are applied once and are idempotent on restart.
- [ ] Backup/restore still works.
- [ ] Rollback to the previous image digest is possible.

### Step 10 — Deployment (separate authorisation)

Publishing a release does not deploy it. Deployment is a separate operator
action with its own change window and approval. ResearchFlow's documented
production topology is host-native systemd for the Agent plane and Compose for
the data plane; see `docs/architecture/PRODUCTION-DEPLOYMENT.md`.

## 5. Reproducibility requirements

- `pnpm-lock.yaml` is committed and installed with `--frozen-lockfile`.
- `services/hermes` builds from a pinned commit and upstream `uv.lock`.
- The Hermes image records `uv pip freeze` output as `/opt/researchflow/sbom.txt`.
- Docker base images are pinned by digest for a reproducible release (see
  [`CONTAINER_GOVERNANCE.md`](./CONTAINER_GOVERNANCE.md)).
- Python requirements for the embedding service must be pinned before it can be
  called reproducible. They are currently ranges (`>=`).
- Build arguments contain placeholders only; real secrets arrive at runtime.
- Release artifacts are identified by digest, not only by tag.

## 6. Artifact retention

| Artifact | Retention | Location |
|---|---|---|
| Git tag | Permanent | GitHub |
| GitHub Release + notes | Permanent | GitHub Releases |
| App image by version and digest | At least the support life of the release line | GHCR |
| SBOM | Permanent with the release | Release assets or artifact store |
| Scan report | At least 1 year | Release assets or artifact store |
| Build/test logs | At least 1 year | CI run / artifact store |
| Migration evidence | Permanent with the release | Release record |
| Backup/restore evidence | At least 1 year | Operations record |

## 7. Rollback

1. Stop new work and declare the incident.
2. Re-deploy the previous **digest**, not `latest`.
3. Do **not** roll back the database automatically. Migrations are forward-only;
   restore from the verified pre-migration backup if the schema is incompatible.
4. Record the failed version, digest, timeline, and data impact.
5. Fix forward in a new patch/pre-release; never move the failed tag.

## 8. Proposed release automation (not implemented)

A future `.github/workflows/release.yml` should:

- trigger on `push` of tags matching `v*.*.*` and on `workflow_dispatch` with a
  `confirm` input;
- run the full CI matrix before publishing;
- use `permissions: contents: read` by default, and grant
  `packages: write` / `contents: write` only to the publish job;
- use `environment: release` with required reviewers;
- pin every action to a commit SHA;
- build and scan the image, generate an SBOM, and push by explicit version;
- create the GitHub Release from the recorded notes;
- never run a deployment step.

It is **not added in this milestone** because:

1. `main` CI is green at `00d39c7`, but `main` has no branch protection or
   required-check ruleset, so a release workflow could still publish a commit
   that was never gated by CI.
2. Docker is unavailable in the audit environment, so the build cannot be
   validated.
3. Registry credentials and a protected `release` environment are not
   configured or verifiable.
4. Publishing automation before release criteria are enforceable would create
   exactly the "workflow succeeded, therefore release" failure this policy
   forbids.

The workflow may be added only after REL-02 through REL-04 are closed.

## 9. Production-deployment safety

Two mechanisms can still affect production outside a release:

1. **Vercel Git integration.** If `main` is connected to Vercel production, a
   merge can deploy the app. Since PR #6, the Vercel build does **not** run
   `prisma migrate deploy`; it only generates Prisma Client and builds Next.js.
   Schema changes require an explicit `pnpm db:migrate:deploy` before
   deployment.
2. `.github/workflows/digest-trigger.yml` calls the production digest endpoint
   on a schedule using repository secrets/variables.

Therefore:

- Keep migrations out of build commands. A build, preview, or Git push must not
  mutate production.
- Confirm the Vercel production-branch mapping before treating a merge as a
  deployment trigger. No GitHub deployments, hooks, or deployment statuses were
  observed at audit time.
- Prefer an explicit deployment workflow with environment protection.
- The `digest-trigger` workflow is operational automation, not a release
  workflow. It must not be repurposed for releases.

## 10. First-release rehearsal plan

After CI and security blockers are fixed:

1. Run the full checklist on a `release/0.1.0` branch.
2. Build and scan images in a disposable environment.
3. Publish to a private/staging registry first.
4. Verify a clean install from the published digest.
5. Run a migration upgrade and restore drill.
6. Only then tag `v0.1.0` and publish the GitHub Release.

## 11. Evidence to attach to every release

- release commit SHA and tag object SHA;
- CI run URL and conclusion;
- migration counts and drift-check output;
- image repository, tag, and digest;
- SBOM path and scan summary;
- backup/restore evidence;
- known issues and accepted risks;
- reviewer names and go/no-go timestamp.
