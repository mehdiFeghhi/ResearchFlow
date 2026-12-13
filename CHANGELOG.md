# Changelog

All notable changes to ResearchFlow are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html)
as defined in [`docs/engineering/VERSIONING_POLICY.md`](docs/engineering/VERSIONING_POLICY.md).

No release has been tagged yet. The first planned version is `0.1.0`, after the
release blockers in [`docs/engineering/RELEASE_PROCESS.md`](docs/engineering/RELEASE_PROCESS.md)
are closed.

## [Unreleased]

### Added

- Repository governance policies under `docs/engineering/`:
  repository, branch, versioning, release, dependency, security, container, and
  CI/CD policy.
- This changelog.

### Changed

- Pinned GitHub Actions to immutable commit SHAs in
  `.github/workflows/ci.yml` and disabled persisted checkout credentials.
- Extended `.gitignore` to cover local environment variants (`.env.*`, keeping
  `.env.example`) and standalone `*.log` files.
- Removed `prisma migrate deploy` from the Vercel build command; production
  migrations now run explicitly through `pnpm db:migrate:deploy`.

### Fixed

- Updated the Arabic/French/German fallback test for the intentional
  `settingsNav` and `settingsAgent` namespaces.
- Added a shared disposable-database helper that disables only `BEFORE TRUNCATE`
  guards for one reset and restores them immediately. Every DB-gated suite now
  truncates fixtures without violating the append-only
  `ActivitySessionEvent` invariant.

### Security

- Recorded the repository security baseline, including the absence of branch
  protection and the disabled private-vulnerability-reporting setting.
- M11 reduced `pnpm audit` from 8 critical / 49 high advisory records to
  0 critical / 3 high; the remaining Zod 3 runtime advisory and two Prisma-CLI
  findings are documented as accepted follow-ups.
- M11 closed a cross-member activity-report filter bypass, enforced archived
  workspace read-only on agent mutations, re-checked Workspace/membership in
  the LLM proxy, serialized first-run bootstrap, and added a 30-day session
  expiry.
- Approvals now bind to a `targetHash` of the reviewed canonical content, and
  expired `APPROVED` rows cannot execute.
- External search/fetch text is wrapped in explicit untrusted-data delimiters,
  and credential-shaped query/URL text is refused before egress.

### Changed (M11)

- Added the missing DB gate variables to CI and a Python contract-test job.
- Hardened the app container roles with `cap_drop: [ALL]` and
  `no-new-privileges`; installed `procps`; created the non-root log directory
  before the volume mount; added stateful stop grace periods.
- Frozen-lockfile install for Vercel; corrected the Compose environment
  template instruction and the localized documentation links.
- README verification/status claims, S3/Blob requirements, Playwright command,
  OCR wording, plugin manifest (30 tools), and attribution details corrected.

### Known issues

- Branch protection and the recommended GitHub security settings are still not
  enabled.
- `next`, `sharp`, `zod`, `undici`, and `tar` have unresolved production
  advisory records.
- No tagged release, image scan, or SBOM exists yet.
