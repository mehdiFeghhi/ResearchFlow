# Versioning Policy

**Status:** Active policy — v0.1.0 release candidate **CONDITIONAL GO** for documented self-hosted Profile A; tag/publication not authorized (human acceptance/REL-10 pending)
**Owner:** Repository maintainers
**Last reviewed:** 2026-12-19
**Baseline:** verified `main` `bf882f92a7a3f74af0d99d9f588cdf43f3b95227` + release-governance authorization package (`docs/reports/release-governance/V0.1.0-RELEASE-MANIFEST.md`)

ResearchFlow uses [Semantic Versioning 2.0.0](https://semver.org/): `MAJOR.MINOR.PATCH`, with pre-release identifiers
such as `0.1.0-rc.1` / `1.0.0-rc.1`. Git tags use a `v` prefix: `v0.1.0`. Versioning is independent from Hermes,
SearXNG, embedding models, or container base images.

## 1. Current recommendation

The first official release is **`v0.1.0`**. Evidence supports a `0.x` line: the product is usable/self-hostable, while
the public HTTP, environment and plugin/tool contracts may still evolve. `v0.1.0` is not tagged until the final release
milestone records that all gates in `RELEASE_PROCESS.md` passed.

Do not tag `1.0.0` until: required CI checks are merge-enforced and green; no unaccepted critical/high vulnerability
affects production runtime; migration compatibility has been exercised by real upgrade/restore drills; public HTTP,
environment, and Hermes tool contracts are documented stable; the release process has been executed end-to-end; and a
supported upgrade path from the previous minor exists.

## 2. Breaking changes

Breaking changes include removing/renaming API fields/endpoints/error codes; changing auth/session/CSRF/authorization,
pagination/filtering/rate-limit/default-visibility behavior; adding required env variables, removing/renaming variables,
changing meanings/defaults; incompatible schema changes (drops/renames/tightening without backfill/encoding changes/editing
applied migrations); Hermes tool names/schemas/approval/evidence formats, external-search or embedding contracts;
deployment changes (Compose service/volume/network/port names, entrypoint/health endpoint/runtime user, supported
topology). Docs/tests/internal refactors preserving these are not breaking.

## 3. Version increments

| Change | `0.x` line | `1.x` line |
|---|---|---|
| Breaking external contract | MINOR | MAJOR |
| Backward-compatible feature | MINOR | MINOR |
| Backward-compatible fix/security patch | PATCH | PATCH |
| Pre-release | `0.2.0-rc.1` | `2.0.0-rc.1` |
| Build metadata only | Do not version; use image digest | Same |

Tags are immutable: never move/delete/reuse a published tag. Version is assigned at release cut from the release commit.
Never publish `latest` as the only production identifier; use explicit version and immutable digest.

## 4. Source of truth and current alignment

| Artifact | Authority | Current value / plan |
|---|---|---|
| Application version | Annotated Git tag `vX.Y.Z` | `v0.1.0` planned; **not created** in M1 |
| Release notes | `CHANGELOG.md` + `docs/release/V0.1.0-RELEASE-NOTES.md` + GitHub Release | Prepared untagged candidate in M1; finalized at release |
| App container image | `ghcr.io/<owner>/researchflow-app:<version>` | Published by manual release workflow with digest recorded; local/Compose RC tag `researchflow-app:0.1.0-rc.1` |
| Compose stack | `docker-compose.prod.yml` | `researchflow-app:0.1.0-rc.1` aligned to RC plan; update only with final release cut |
| Hermes runtime image | `services/hermes/runtime-manifest.json` + `runtime-image.lock.json` | `researchflow/hermes-agent:1.0.0-rf.4` @ `sha256:fe013fdb…514bc0`; independent version line |
| Plugin | `services/hermes-plugin/pyproject.toml` (with `plugin.yaml`/schema validation) | `researchflow_hermes` 1.4.0, 36 tools |
| External Search Service | `EXTERNAL_SEARCH_SERVICE_VERSION` | Independent service version `1.0.0` |
| Database schema | Ordered Prisma migrations + `packages/db/upgrade-baselines.json` | **83 migrations on current main** (82 on M1 final candidate); forward-only |
| Embedding service/model | Service-independent; model identity in env | Wrapper `1.0.0`; `BAAI/bge-m3` @ `5617a9f6…`, 1024 dims, Cosine, L2, `m5-v1` |
| SearXNG | Compose tag+digest | `2026.12.12-24d2ed53d@sha256:2c7656ab…ffcd0` |
| Base images | `Dockerfile`/governance | App Node base digest pinned; other service images tag-pinned gaps documented in `CONTAINER_GOVERNANCE.md` |

Root `package.json` is `private` and is not the app version source. Do not add a second app version there unless runtime
consumes it.

## 5. Release candidate and image tags

- Pre-release candidate tags use `v<version>-rc.<n>`; candidate **image** tags use `<version>-rc.<n>`
  (`researchflow-app:0.1.0-rc.1` is the prepared local/CI build tag). An RC tag does not authorise final publication.
- Final release image tag is `<version>` (`0.1.0`); publication resolves the immutable `RepoDigest`
  (`ghcr.io/...@sha256:...`) and records it in `image-digest.txt`/release assets.
- A convenience tag, if any, must point to the same digest and never replace immutable version/digest references.
- `docker-compose.prod.yml` must use explicit version references; operators pin the reviewed digest for rollout.

## 6. Database migration compatibility

ResearchFlow uses Prisma forward-only migrations in `packages/db/prisma/migrations`:

1. **Append-only:** never edit an already-applied migration; correct with a new migration. Historical exception
   `20261124140000_cutover_marker_repair` is not precedent.
2. **Expand/contract:** destructive changes span releases (add/backfill/dual-read/remove later).
3. **N-1 compatibility:** previous minor can read new minor's schema during rolling upgrade unless release notes declare a
   maintenance window.
4. **Test both paths in CI:** fresh database apply all migrations + drift check; general upgrade rehearsal from supported
   baseline (`packages/db/upgrade-baselines.json`) applies baseline, seeds fixture, applies remaining migrations, verifies
   preservation/status/drift (`deploy/scripts/upgrade-rehearsal.sh` in required database job). Current baseline
   `pre-galaxy-main` = migration `20261216090000_admin_session_revocation` (80).
5. **No `prisma db push` in production;** use `prisma migrate deploy` explicitly.
6. **Backup first:** release migrating data requires verified backup and restore check; restore drill script verified.
7. **Destructive operations require explicit approval/runbook;** update baseline file deliberately for the next release.

Migration compatibility belongs to the application release, not a separately versioned database product.

## 7. Component version boundaries

A ResearchFlow release pins the combination; it does not claim to own external versions. Release notes state exact Hermes
commit/image, plugin version/tools, SearXNG tag/digest, embedding model revision and database migration count. Upgrading
external components is a separate change with its own validation, never incidental to an app version bump. The app must
fail closed when an external capability is unavailable and not silently substitute a model/service. Do not introduce
compatibility layers or duplicate domain models to bridge external version drift.

## 8. Release lines and support

Maintain one active minor line plus previous minor for security fixes during `0.x`; a line is supported until the next
minor is stable for a release cycle or owner declares end-of-life. Backport security fixes only when applicable/tested; no
long-term support promise before `1.0.0`.

## 9. Tagging procedure and checklist

After final release-manager go/no-go on validated `main`: create annotated `v0.1.0` on that commit, push tag, run manual
`.github/workflows/release.yml` on the tag with `publish: true` to build/scan/record digest and create GitHub Release from
prepared notes. Do not tag dirty/non-main/unvalidated commits; do not move tags.

- [x] `1.0.0` rejected for v0.1.0; `0.1.0` line adopted.
- [x] Breaking-change definition and compatibility policy cover API/config/DB/agent/deployment.
- [x] Fresh + upgrade rehearsal CI and drift checks implemented.
- [x] External component boundaries and current pins aligned with manifest/lock/env/docs.
- [x] Image RC tag/metadata alignment prepared; no `v0.1.0` tag created yet.
- [ ] Final release tag/publication after release gates pass.
