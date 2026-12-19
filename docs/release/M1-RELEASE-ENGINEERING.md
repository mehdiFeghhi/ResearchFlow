# M1 — Release Engineering and v0.1.0 Release Plan

> **Historical M1 plan (2026-12-16/17).** Current release state, 9 required checks, 83 migrations, release package and pending acceptance conditions are in [`V0.1.0-RELEASE-DECISION.md`](./V0.1.0-RELEASE-DECISION.md), [`V0.1.0-RELEASE-VALIDATION-REPORT.md`](./V0.1.0-RELEASE-VALIDATION-REPORT.md), [`V0.1.0-RELEASE-NOTES.md`](./V0.1.0-RELEASE-NOTES.md) and [`RELEASE_PROCESS.md`](../engineering/RELEASE_PROCESS.md). No `v0.1.0` tag/release exists.

**Date:** 2026-12-16 (updated 2026-12-17)
**Scope:** Release metadata/versioning policy refresh, prepared release workflow, image-tag alignment, changelog/release notes,
database upgrade CI, artifact/provenance policy, rollback expectations and the tracked M2 visual workstream.
**Status:** release engineering prepared; **no `v0.1.0` tag or GitHub Release was created or published in M1**.

## 1. Version source of truth and release candidate naming

| Artifact | Authority | v0.1.0 plan |
|---|---|---|
| Application version | Git tag `vX.Y.Z` (annotated) | `v0.1.0` on the final validated `main` commit in the final release milestone; not created in M1 |
| Release notes | `CHANGELOG.md` + `docs/release/V0.1.0-RELEASE-NOTES.md` + GitHub Release body | prepared untagged in M1; final notes updated with release evidence/tag before publication |
| App container image | `ghcr.io/<owner>/researchflow-app:<version>` for publication; local/Compose build tag `researchflow-app:0.1.0-rc.1` while untagged | immutable digest recorded at publish; no `latest`-only reference |
| Compose reference | `docker-compose.prod.yml` `x-app-image` | aligned to `researchflow-app:0.1.0-rc.1` (release-candidate local tag; update to `0.1.0` only with the final release cut) |
| Hermes image | `services/hermes/runtime-manifest.json` + `runtime-image.lock.json` | `researchflow/hermes-agent:1.0.0-rf.4`, manifest digest `sha256:fe013fdb29379de463149e2bcffcf8c25d74d0c0f46167e170ac6756d6514bc0`; independent version line |
| Plugin | `services/hermes-plugin/pyproject.toml` (with `plugin.yaml` + schema validation) | `researchflow_hermes` 1.4.0, 36 tools |
| Database schema | ordered Prisma migrations; `packages/db/upgrade-baselines.json` for upgrade rehearsal | 82 migrations on the M1 final candidate (81 before M1 locking migration); forward-only |
| External components | Compose pins | PostgreSQL `16-alpine`; Qdrant `researchflow-qdrant:v1.20.3` (pinned release asset, SHA-256 verified); SearXNG `2026.12.12-24d2ed53d@sha256:2c7656ab9a5f6d50783c9345174d126c070de859ac784045b603b90db7effcd0`; BGE-M3 `BAAI/bge-m3@5617a9f61b028005a4858fdac845db406aefb181`; embedding wrapper `1.0.0` independent service |

Root `package.json` remains `private` and is not the app version source. RC image tag convention is
`<version>-rc.<n>` (prepared local/CI tag `0.1.0-rc.1`); the final release image tag is `0.1.0` and must resolve to the
recorded immutable digest.

## 2. Immutable references and provenance association

- **Git commit ↔ tag:** annotated `v0.1.0` tag must point at the release commit on `main`; tag must match
  `HEAD` in the release workflow (`git describe --tags --exact-match HEAD`) and cannot be moved or reused.
- **Commit ↔ image:** CI builds with `--pull --iidfile image-id.txt`, scans the exact tag, then verifies
  `docker image inspect --format '{{.Id}}' <tag>` equals `image-id.txt`. The same job pushes that tag to GHCR and records
  the resolved `RepoDigest` in `image-digest.txt`; CI/release artifacts retain SBOM, scan JSON and summary alongside it.
- **Tag ↔ release:** `.github/workflows/release.yml` is manual (`workflow_dispatch`), defaults `publish: false`, never
  creates a tag, requires an existing matching tag and all 8 required checks green on the commit when `publish: true`,
  uses `environment: release`, and creates the GitHub Release from the prepared notes plus SBOM/scan/image-ID/digest
  assets. **Prepared in M1 and not executed/published.**

## 3. Changelog and release-note requirements

`CHANGELOG.md` contains the prepared `0.1.0` section marked **untagged release candidate** with Added/Changed/Fixed/
Security/Known issues and links to the release plan/notes. `docs/release/V0.1.0-RELEASE-NOTES.md` contains draft release
notes with component pins, installation/upgrade links, support scope and limitations; no digest is fabricated (the
publication job records the actual GHCR digest in `image-digest.txt`).

Before final publication the release manager must: replace any untagged wording, record final commit/CI/scan evidence,
attach SBOM/scan/digest, and confirm the Agent support statement and M2 follow-up remain accurate.

## 4. Security and dependency gates

- **Container scan policy gate:** `.github/workflows/deploy-smoke.yml` (and prepared release workflow) runs Trivy JSON
  for CRITICAL/HIGH with unfixed included; `deploy/scripts/check_image_vulns.py` enforces:
  - CRITICAL always blocks and cannot be excepted;
  - HIGH blocks unless a finding-specific exception in `deploy/security/image-scan-exceptions.json` matches
    vulnerability ID + package (optional installed version) and has owner, justification and unexpired `reviewBy` date;
  - output summary/SBOM/Trivy JSON/image ID are retained as CI artifacts.
  Current image policy: CRITICAL=0; HIGH=10 individually owned exceptions for unfixed Debian base packages
  (`dpkg`, `gzip`, `libacl1`, `libncursesw6`/`libtinfo6`/`ncurses-base`/`ncurses-bin`, `libsystemd0`/`libudev1`,
  `perl-base`) with no fixed Debian bookworm version and outside the app/worker runtime path; owner `release-manager`,
  review by `2027-03-31`. Unused/expired exceptions are surfaced; critical exceptions are rejected. See
  `docs/security/M1-CONTAINER-SECURITY-REPORT.md` and `docs/security/M1-DEPENDENCY-SECURITY-REPORT.md`.
- **Production dependency audit:** CI static job runs `pnpm audit --prod --audit-level high`. Prisma tooling overrides
  `deepmerge-ts` 8.0.2 and `effect` 3.22.1 remove the two High advisories; production image prunes devDependencies and
  removes npm/corepack/pnpm from runtime.
- **Required checks (ruleset `main-protection` 29466749, strict up-to-date):** Static checks and standard tests;
  PostgreSQL migrations and DB-gated tests (now including general upgrade rehearsal); Python service contract tests;
  Production build; Build, SBOM and scan the application image; Start the Compose stack and exercise first use;
  Analyze (javascript-typescript); Analyze (python).

## 5. Database upgrade and migration compatibility

- Migrations remain append-only/forward-only. `packages/db/upgrade-baselines.json` names the supported previous schema
  baseline (`pre-galaxy-main`: `20261216090000_admin_session_revocation`, 80 migrations).
- Required CI database job creates a disposable `ci_upgrade_baseline_test` database and runs
  `deploy/scripts/upgrade-rehearsal.sh`: applies all baseline migrations from a temporary baseline migration set, seeds
  canonical User/Workspace/Membership/Paper rows, applies all remaining migrations to current schema, verifies fixture
  preservation, applied/failed migration counts, `prisma migrate status` and zero drift (`migrate diff --exit-code`).
- Upgrade rehearsal executed locally on disposable PostgreSQL 16: baseline 80/current 81 on the branch base; final main
  includes the M1 lock-token migration (total 82) and the same script/tests exercise both remaining migrations. The
  baseline file must be updated deliberately in the release PR for the next release line.
- Rollback: restore the verified pre-upgrade backup into an isolated target (never auto-down-migrate); image rollback
  alone does not reverse schema changes.

## 6. Release artifact inventory and retention

| Artifact | Source | Retention |
|---|---|---|
| Annotated Git tag `v0.1.0` + GitHub auto source archives | Manual after go/no-go | Permanent |
| GitHub Release notes/body | `docs/release/V0.1.0-RELEASE-NOTES.md`/`CHANGELOG.md` | Permanent |
| App image (GHCR) by version + digest | Release workflow (`ghcr.io/<owner>/researchflow-app:0.1.0@sha256:...`) | Support life of release line |
| SPDX SBOM (`researchflow-app.spdx.json`) | CI/release artifact + release asset | Permanent with release |
| Trivy JSON report + policy summary (`trivy-image.json`, `image-scan-summary.txt`) | CI/release artifact + release asset | ≥1 year |
| Built image ID + resolved RepoDigest (`image-id.txt`, `image-digest.txt`) | CI/release artifact + release asset | Permanent with release |
| Hermes OCI manifest/index/config/layer/archive digests + lock | `services/hermes/runtime-image.lock.json` in repo; archive hash; optional OCI archive outside repo | Permanent with release line |
| Validation/audit/operator documents | `docs/release`, `docs/security`, `docs/agents`, `docs/deployment`, `docs/operations` | Tracked in repo |
| Build/CI logs | GitHub Actions runs on release commit | ≥1 year |

## 7. Prepared release workflow behavior (not run/published in M1)

`.github/workflows/release.yml`:

- Triggers only on `workflow_dispatch` with `version`, `notes_file` and boolean `publish` (default `false`).
- Validates `0.x` version and notes file; when `publish: true` requires an existing exact `v<version>` tag at `HEAD` and
  all 8 required checks successful on that commit.
- Builds `researchflow-app:${VERSION}` with `--pull --iidfile`, generates SPDX SBOM, scans CRITICAL/HIGH with the policy
  gate, verifies scanned tag matches built image ID, and uploads artifacts.
- Only when `publish: true`: logs in to GHCR with the job token, pushes `ghcr.io/<owner>/researchflow-app:<version>`,
  records `RepoDigest` in `image-digest.txt`, creates the GitHub Release for the existing tag with the prepared notes,
  and uploads SBOM/scan/summary/image ID/digest to the release. It never deploys and never creates a Git tag.
- Required secrets/variables are limited to the workflow's `GITHUB_TOKEN` (permissions `contents: write`,
  `packages: write`, `actions: read`) and a protected `release` environment for publication; no provider credentials.

## 8. Release gate checklist for final candidate milestone

1. All 8 required checks green on final `main` (CI, upgrade rehearsal, DB-gated tests, Python, production build, image
   scan policy, Compose first-use, CodeQL JS/TS/Python).
2. Full local/CI final regression and manual browser QA recorded in `M1-FINAL-REGRESSION-REPORT.md` (lint/unit, Prisma
   validate/generate, fresh migration, upgrade rehearsal/drift, full DB-gated suites, Python tests, canonical 47 Playwright
   or verified replacement, English LTR/Persian RTL/responsive/keyboard/a11y interactions).
3. No unresolved CRITICAL image findings; every HIGH exception active, owned and justified; dependency audit clean or
   explicit accepted risk; SBOM/image digest retained.
4. Agent production path validated with pinned `1.0.0-rf.4`/plugin 1.4.0/36 tools and documented prerequisites, or
   explicitly excluded (M1 evidence supports host-native OCI inclusion with limitations; `AGENT_ENABLED=false` default).
5. README/operator docs reflect final pins, supported topology, upgrade/backup/restore procedures and limitations.
6. Changelog/release notes finalized; final release tag plan recorded; explicit go/no-go by release manager; no release
   published before all gates pass.
7. M2 visual workstream remains tracked in `docs/release/ROADMAP.md`; it is not claimed complete by M1.

## 9. Rollback and recovery expectations

- **App release rollback:** redeploy previous immutable image digest; do not move/delete release tag; keep previous
  SBOM/scan artifacts for the support line.
- **Database:** migrations are forward-only; restore pre-migration verified backup into an isolated target if necessary
  (see `docs/deployment/BACKUP-AND-RESTORE.md`), then ship a forward fix.
- **Hermes runtime:** restore previous `AGENT_OCI_ROOTFS` + `AGENT_OCI_IMAGE_DIGEST` and restart worker; stop new
  sandbox scopes; never fall back to the process driver in production.
- **Release failure:** if publication partially fails (image pushed, release creation failed), record incident and fix
  forward; do not reuse/move tag; verify whether GHCR digest exists before retry.

## 10. Tracked M2 visual workstream

`docs/release/ROADMAP.md` now explicitly tracks **M2 — Galaxy & Journey Visual Redesign and Walkthrough Production**:
classical scholarly paper objects in a deep 3D interstellar Galaxy (no planets/spheres/generic nodes/cards), elevated
top-down/isometric Persian Carpet Journey presentation with multiple visible nodes/paths and a coherent workflow, full
re-recording of the walkthrough using the final integrated app, replacement of the GitHub walkthrough video asset, and
updated screenshots/references. M1 does not implement or claim completion of M2.
