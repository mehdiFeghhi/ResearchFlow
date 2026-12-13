# Versioning Policy

**Status:** Active policy
**Owner:** Repository maintainers
**Last audited:** 2026-12-13
**Baseline:** `main` @ `b085c72df9a044977643726d9e5e498432d80ade`

ResearchFlow uses [Semantic Versioning 2.0.0](https://semver.org/):
`MAJOR.MINOR.PATCH`, with pre-release identifiers such as
`1.0.0-rc.1`. Git tags use a `v` prefix: `v0.1.0`.

The purpose of this policy is to make releases predictable without coupling
ResearchFlow's version to Hermes, SearXNG, vLLM, Qwen, VisionFlow, or any
container base image.

---

## 1. Current recommendation

**Do not tag `1.0.0` yet.** The first official release should be **`v0.1.0`**
after the release blockers in §6 are closed.

Evidence for a `0.x` line:

- `README.md` labels the project **"active development"** and marks several
  roadmap areas **"In Progress"** or **"Planned"** (document intelligence,
  retrieval/evidence, knowledge graph, agentic research).
- `main` CI is green at `00d39c7`, but branch protection and required checks are
  not enabled, so the green state is not merge-enforced.
- There is no prior tag, GitHub Release, or changelog history.
- Production deployment documentation and the dependency audit contain
  unresolved security and operational findings (`SECURITY_POSTURE.md`,
  `DEPENDENCY_GOVERNANCE.md`).
- The public HTTP surface, environment-variable surface, and plugin/tool
  contracts have not been declared stable.

A `0.x` version communicates the truth: the product is usable and deployed, but
its external contracts may still change in a minor release.

`1.0.0` is justified only when all of the following are true:

1. Required CI checks are green on `main` and enforced by branch protection.
2. No unaccepted critical or high vulnerability affects the production runtime.
3. The database migration compatibility policy has been exercised in a real
   upgrade and restore drill.
4. The public HTTP API, environment contract, and Hermes tool contract are
   documented as stable.
5. The release process has been executed successfully at least once from a
   release branch, including artifact publication and post-release verification.
6. A supported upgrade path from the previous minor release is documented.

Until then, `0.x` is the correct signal. This is a deliberate decision, not a
placeholder.

## 2. What counts as a breaking change

A change is breaking when an existing deployment, client, integration, or
stored dataset cannot continue without operator action. Examples:

### HTTP/API and authentication

- removing or renaming an endpoint, request field, response field, or error
  code;
- changing authentication, session, CSRF, or authorization semantics;
- changing pagination, filtering, rate limits, or default visibility in a way
  that changes results.

### Environment and configuration

- adding a new **required** environment variable;
- removing or renaming an existing variable;
- changing the meaning, format, or accepted values of an existing variable;
- changing a default that alters security or data behaviour.

### Database

- dropping or renaming a table, column, enum value, index, or constraint that a
  previous release still reads;
- tightening a constraint on existing data without a backfill;
- changing a stored value's meaning or encoding;
- changing migration ordering or editing an applied migration.

### Agent, plugin, and external-service contracts

- changing the Hermes tool names, schemas, approval semantics, or evidence
  handle format;
- changing the external-search request/response contract or its authentication;
- changing the embedding model identity, dimensions, normalisation, or distance
  metric (`EMBEDDING_SERVICE_API_VERSION`).

### Deployment

- renaming a Compose service, volume, network, or published port;
- changing the image entrypoint, health endpoint, or required runtime user;
- changing the supported topology (for example, host-native Agent runtime).

Documentation-only changes, test-only changes, and internal refactors that keep
all of the above intact are not breaking.

## 3. Version increments

| Change | `0.x` line | `1.x` line |
|---|---|---|
| Breaking external contract | MINOR (`0.3.0` → `0.4.0`) | MAJOR (`1.4.0` → `2.0.0`) |
| Backward-compatible feature | MINOR | MINOR |
| Backward-compatible fix/security patch | PATCH | PATCH |
| Pre-release | `0.2.0-rc.1` | `2.0.0-rc.1` |
| Build metadata only | Do not create a version; use image digest | Same |

Rules:

- A release tag is immutable. Never move, delete, or reuse a published tag.
- A version is assigned once, at release cut, from the release branch.
- Never publish `latest` as the only production identifier. Use the explicit
  version and, for deployment, the immutable image digest.
- Security fixes may ship as a PATCH even when the fix is urgent; the release
  notes must identify the affected versions and the fixed version.

## 4. Source of truth

| Artifact | Source of truth | Rule |
|---|---|---|
| Application version | Git tag `vX.Y.Z` | Authoritative; tag and GitHub Release must match |
| Release notes | `CHANGELOG.md` + GitHub Release | Generated from the same release commit |
| Container image | `ghcr.io/<owner>/researchflow-app:X.Y.Z` | Tag equals the app version; pin the digest in production |
| Compose stack | `docker-compose.prod.yml` | Image references use explicit versions, never floating tags |
| Hermes image | `researchflow/hermes-agent:<hermes>-rf.<n>` | Independent version, derived from the pinned Hermes commit |
| Plugin | `services/hermes-plugin/pyproject.toml` | Independent semantic version |
| External search service | `EXTERNAL_SEARCH_SERVICE_VERSION` | Independent service version; documented in its release notes |
| Database schema | Ordered migration directory | Schema version described in release notes; never reordered |

Root `package.json` is `private: true` and currently has no `version` field. It
is **not** the release version source. Do not add a version there unless the
build starts consuming it; a second source of truth would drift.

### Current metadata inconsistencies (must be resolved at release time)

| Location | Current value | Finding |
|---|---|---|
| `docker-compose.prod.yml` | `researchflow-app:1.0.0` | Claims `1.0.0` with no tag or release behind it |
| `docker-compose.prod.yml` | `researchflow-embedding:1.0.0` | Independent service; acceptable, but must be documented |
| `services/hermes/Dockerfile` header example | `1.0.0-rf.1` | Documentation says `1.0.0-rf.3` |
| `docs/architecture/PRODUCTION-DEPLOYMENT.md` | Hermes `1.0.0-rf.3` | Actual validated image |
| `services/hermes-plugin/pyproject.toml` | `1.2.0` | Production doc still says `1.1.0` |
| `.env.example` | `EXTERNAL_SEARCH_SERVICE_VERSION` default `1.0.0` | Service version is not tied to an app tag |
| Git tags / releases | none | No authoritative app version exists |

The release manager must align the app image tag with the release tag and
update the Hermes/plugin documentation. Container image labels are not a
substitute for a Git tag.

## 5. Database migration compatibility

ResearchFlow uses Prisma with forward-only migrations in
`packages/db/prisma/migrations` (73 migrations at audit).

Policy:

1. **Append-only.** Once a migration is merged and deployed, never edit it.
   Correct it with a new migration. The documented marker-repair migration
   (`20261124140000_cutover_marker_repair`) is a historical exception, not a
   precedent.
2. **Expand/contract.** Destructive changes span at least two releases:
   add the new structure and backfill; keep both readable; remove the old
   structure in a later major/minor release.
3. **N-1 compatibility.** A running previous minor version must be able to read
   the schema produced by the new minor version during a rolling upgrade, or
   the release notes must declare a maintenance window.
4. **Test both paths.** CI must apply all migrations to a fresh database and to
   a database at the previous release, then check for schema drift
   (`prisma migrate diff --exit-code`). The existing CI database job does this.
5. **No `prisma db push` in production.** Use `prisma migrate deploy`.
6. **Backup first.** A release that migrates data requires a verified backup
   and a restore check before the migration.
7. **Destructive operations require explicit approval.** Dropping tables or
   columns, rewriting large tables, or changing enum values requires a release
   note, an operator runbook, and sign-off.

Migration compatibility is a property of the **application release**, not an
independently versioned database product.

## 6. Component version boundaries

ResearchFlow is a composition of independently evolving parts. A ResearchFlow
release pins the combination; it does not claim to own the external versions.

| Component | Ownership | Version scheme | Current pin / evidence | Coupled to app release? |
|---|---|---|---|---|
| ResearchFlow application (`apps/web` + packages) | ResearchFlow | SemVer, this policy | No tag; `main` `b085c72` | **Yes — this is the release** |
| ResearchFlow database schema | ResearchFlow | Ordered migrations | 73 migrations through `20261213140000_m10c_external_research_consent` | Yes; shipped with the app |
| Hermes Agent runtime | External (Nous Research, MIT) | Upstream v1.0.0 at commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`; image `researchflow/hermes-agent:1.0.0-rf.3` | `services/hermes/Dockerfile`, `docs/architecture/PRODUCTION-DEPLOYMENT.md` | No; pinned per app release |
| `researchflow_hermes` plugin | ResearchFlow | SemVer | `1.2.0` in `services/hermes-plugin/pyproject.toml` | No; compatible range documented per release |
| External Search Service | ResearchFlow | Own SemVer | `EXTERNAL_SEARCH_SERVICE_VERSION` default `1.0.0`; M10-B | No |
| SearXNG | External (AGPL-3.0-or-later) | Upstream tag + digest | `2026.12.12-24d2ed53d` @ `sha256:2c7656…ffcd0` | No; pinned, never auto-updated |
| Search service adapter runtime (Perplexica/Vane reference) | External reference only | Not a runtime dependency | `docs/architecture/M10-PERPLEXICA-TECHNICAL-ASSESSMENT.md` | No |
| BGE-M3 embedding service | ResearchFlow-owned wrapper; model external | Service `1.0.0`; model revision `5617a9f6…`, 1024 dims, Cosine, L2, `m5-v1` | `services/embedding-service`, `docker-compose.prod.yml` | No; model change is a data-compatibility event |
| Shared vLLM / Qwen deployment | External shared infrastructure | Operator-owned | Referenced only through `OCR_*` configuration and T3-4a docs | **No — do not modify or pin from this repo** |
| VisionFlow | External, not referenced in `main` | Not defined here | No code or config reference at audit | No |
| Docling sidecar | ResearchFlow-owned service; model external | Service follows app; model `ibm-granite/granite-docling-258M` | `services/docling` is **not tracked** in `main` at audit; T3-4a work is in the primary worktree only | No |
| Deployment configuration (`docker-compose*.yml`, `deploy/`) | ResearchFlow | Versioned with the app, operator overrides allowed | `deploy/`, Compose files | Yes, but operator-specific values are not release artifacts |
| Container base images | Third party | Pinned tag; digest recommended | See [`CONTAINER_GOVERNANCE.md`](./CONTAINER_GOVERNANCE.md) | No |

### Rules that prevent accidental coupling

1. A ResearchFlow release note states the exact Hermes commit/image, SearXNG
   tag/digest, embedding model revision, and database release. It does not
   reuse those versions as the ResearchFlow version.
2. Upgrading Hermes, SearXNG, vLLM, Qwen, VisionFlow, or a base image is a
   separate change with its own validation. It is never an incidental part of
   an app version bump.
3. The app must fail closed when an external capability is unavailable; it must
   not silently substitute a model or service.
4. Do not introduce compatibility layers or duplicate domain models to bridge
   external version drift. Adopt or reject an external version explicitly.

## 7. Release lines and support

- Maintain one active minor release line plus the previous minor for security
  fixes during the `0.x` period.
- A release line is supported until the next minor has been stable for at least
  one release cycle or the owner declares it end-of-life.
- Security fixes are backported only when the fix is applicable and tested on
  that line; otherwise the line is declared unsupported in the release notes.
- No long-term-support promise is made before `1.0.0`.

## 8. Tagging procedure (summary)

Detailed steps are in [`RELEASE_PROCESS.md`](./RELEASE_PROCESS.md).

```bash
# From the release commit, after all gates pass
git tag -a v0.1.0 -m "ResearchFlow v0.1.0"
git push origin v0.1.0
```

Do not tag a commit that is not on `main`, do not tag a dirty worktree, and do
not create a GitHub Release until the tag and artifacts are verified.

## 9. Verification checklist for this policy

- [x] Current product state evaluated against release criteria.
- [x] `1.0.0` explicitly rejected for now.
- [x] Breaking-change definition covers API, config, DB, agent, deployment.
- [x] Database migration compatibility defined.
- [x] External component boundaries documented.
- [ ] Version metadata aligned (blocked on first release).
- [ ] First tag created (blocked on CI and security remediation).
