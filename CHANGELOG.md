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

### Security

- Recorded the repository security baseline, including the absence of branch
  protection and the disabled private-vulnerability-reporting setting.
- Documented dependency advisories that must be remediated before a stable
  release. No dependency upgrade was performed in this change.

### Known issues

- `main` CI is failing: one unit-test contract mismatch and one DB-gated test
  that conflicts with the append-only `ActivitySessionEvent` trigger.
- `next`, `sharp`, `zod`, `undici`, and `tar` have unresolved production
  advisory records.
