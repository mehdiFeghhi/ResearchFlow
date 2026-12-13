# ResearchFlow — Production Readiness Audit

**Repository:** `https://github.com/mehdiFeghhi/ResearchFlow`  
**Audited commit:** `0c620a20b5880386612318de75265375541448c3` (`main`)  
**Audit branch/worktree:** `audit/production-readiness` at
`/home/mehd/Researcher_Lab/paper-viewer-audit`  
**Audit date:** 2026-12-13  
**Auditor:** independent production-readiness review (evidence-driven)  
**Companion plan:** [`PRODUCTION-READINESS-REMEDIATION-PLAN.md`](./PRODUCTION-READINESS-REMEDIATION-PLAN.md)

---

## M12 update (2026-12-14)

This document remains the factual audit of `0c620a2`. M12 re-verified and remediated the
release blockers on top of the M11 branch. The current status is tracked in
[`M12-PRIVATE-BETA-READINESS-REPORT.md`](./M12-PRIVATE-BETA-READINESS-REPORT.md).

| Finding area | Audit value | M12 status |
|---|---|---|
| Deployment artifact | NOT VERIFIED | Docker image/Compose verified in M11 CI; M12 changed the stack and requires a new CI run |
| Browser evidence | NOT VERIFIED | Release-critical Playwright suites pass; broad suite has pre-existing harness defects |
| OCI sandbox | NOT VERIFIED | **Verified** on two real `crun` sandboxes (51/51 checks) |
| GitHub controls | FAIL | Still **NOT VERIFIED** (no authenticated administrator; no rulesets, PVR disabled); CODEOWNERS and a CodeQL workflow were added |
| Session revocation | FAIL | **Implemented and verified** with a canonical `Session` model |
| CSP | FAIL | **Implemented** as a per-request script nonce; inline styles remain justified |
| MinIO least privilege | FAIL | **Implemented and verified**; app identity is bucket-scoped |
| Approval concurrency | FAIL | **Implemented and verified** with an atomic `EXECUTING` claim |
| Zod advisory | FAIL | Runtime `zod` upgraded to **4.6.7**; remaining advisories are tooling-only |
| Backups/monitoring/alerting | FAIL | Scheduled timers, executable restore drill, metrics endpoint and tested webhook alerts added |

The production-release verdict for the audited commit is unchanged. The Private Beta verdict
is in the M12 report.

---

## 1. Executive summary

ResearchFlow is a substantial, well-engineered collaborative research workstation. The
central Workspace tenancy model, the SSRF-safe outbound transport, the Hermes sandbox
descriptor policy, the two-phase approval model, the append-only audit trail, and the
database migration chain are all real, tested controls — not documentation claims. On the
audited commit the default and database-gated Vitest suites pass, the Prisma schema has
zero drift across 72 migrations, the production Next.js build succeeds, and the four-job
GitHub Actions pipeline is green.

This audit nevertheless reaches a **negative production-release verdict**. The reasons are
not hidden defects in the domain code; they are missing release evidence and missing
operational controls:

- The shipped deployment artifact was never built or run. Docker/Podman, `syft`, and
  `trivy` were unavailable, so no image was built, scanned, or started, and the Compose
  and systemd paths are statically reviewed only.
- No browser end-to-end test was executed, although 53 Playwright specs exist. Core user
  workflows are covered by unit/component/DB tests, not by a running browser.
- No live Hermes model run, OCI sandbox run, Qdrant query, BGE-M3 embedding, or SearXNG
  search was performed. Live retrieval quality and model-level prompt-injection
  resilience are therefore unmeasured.
- The GitHub repository has no ruleset, no required checks, and private vulnerability
  reporting is verified disabled; secret scanning, push protection, Dependabot alerts, and
  CodeQL could not be verified.
- Authentication endpoints have no rate limiting or lockout; sessions have no server-side
  revocation; there is no CSP or baseline security-header configuration; the resolved
  `zod` 3.25.76 advisory is reachable through unbounded request arrays; and the embedding
  service starts with authentication disabled unless an operator sets a key.
- There is no metrics/tracing/error-reporting integration, no alerting, no scheduled audit
  spool drain, and no backup scheduler or freshness monitor in the repository.

**Overall production-readiness verdict: FAIL (not production-ready).**  
**Recommended release category: 2 — INTERNAL TESTING READY.**  
**Path to the next category:** close the P0 items in the remediation plan, then re-run
this audit's evidence set on the resulting commit.

The detailed limitation is important: this is not a finding that the authorization model
is broken. No cross-tenant authorization bypass, unauthenticated data path, SSRF bypass, or
sandbox-boundary failure was found in the reviewed code and sampled routes. That is an
absence-of-evidence statement, not a proof of absence: 150 route handlers were not
exhaustively line-by-line reviewed, and no live penetration test was performed. The
blockers are release engineering, operational maturity, and the absence of live/Browser
evidence.

---

## 2. Verified repository baseline

### 2.1 Git state

| Item | Value | Evidence |
|---|---|---|
| Canonical remote | `github.com/mehdiFeghhi/ResearchFlow` | `git remote -v` |
| Remote `main` | `0c620a20b5880386612318de75265375541448c3` | `git rev-parse origin/main` |
| Expected remote `main` | `0c620a20b5880386612318de75265375541448c3` | matched |
| Remote branches | `main` only | GitHub API `/branches` |
| Local `main` worktree | `paper-viewer-m4` at `00d39c73e59bbc5f93a179da8a04477cc28aa358` | `git worktree list` |
| Local `main` divergence | **behind 7, ahead 0** | `git rev-list --left-right --count main...origin/main` → `0 7` |
| Preserved branch `feat/m2-multilingual-lexical` | `ff0436b95911db46f3b6c2e5f255042c48f24dd4` | unchanged |
| Preserved branch `feat/m10c1-hermes-live-validation` | `b085c72df9a044977643726d9e5e498432d80ade` | unchanged |
| Preserved branch `feat/m7-private-pdf-storage` | `b600e3643b36643a0a6efc6861050181dafd144f` | unchanged |
| Audit worktree | `/home/mehd/Researcher_Lab/paper-viewer-audit` | created from `origin/main` |
| Audit branch | `audit/production-readiness` | based on `0c620a2`, clean |
| Remote `feat/m11-production-readiness` | deleted (stale ref pruned) | `git fetch --prune` |

The primary worktree `/home/mehd/Researcher_Lab/paper-viewer` remains on
`feat/m2-multilingual-lexical` with its pre-existing uncommitted user changes
(`apps/web/package.json`, architecture docs, `docs/product/`, `services/`). It was not
modified, reset, cleaned, or checked out over. The three preserved worktrees were not
modified. The M10-C1 worktree intentionally has uncommitted M10-C1 work and was left
untouched.

### 2.2 Local `main` is behind remote `main`

The local `main` ref (`00d39c7`) is an ancestor of remote `main` (`0c620a2`). The seven
remote commits are:

```
0c620a2 docs: record the Dependabot trial and removal
21ed384 chore(ci): remove unreviewed Dependabot version PRs
1c3e6f8 chore(ci): ignore major Dependabot updates
0079afe docs: clarify the DB-enabled test count
24b44c6 docs: correct readiness, deployment, security, and attribution records
b3c24b5 chore(build): remediate dependency advisories and harden CI/containers
e7a8759 fix(security): harden authorization, sessions, approvals, and external content
```

This is a strict fast-forward, not a divergence. **Recommended safe synchronization** (do
not run it as part of this audit):

```bash
cd /home/mehd/Researcher_Lab/paper-viewer-m4
git fetch origin --prune
git status --porcelain        # must be empty
git merge --ff-only origin/main
git rev-parse HEAD              # expect 0c620a2...
```

If the `paper-viewer-m4` worktree ever has uncommitted changes, commit or stash them
first; do not force the update. The audit deliberately did **not** fast-forward it,
because that would modify an existing worktree outside the audit scope.

### 2.3 Audit environment

| Capability | State |
|---|---|
| Node | `v24.13.0` |
| pnpm | `10.30.3` (via corepack) |
| Python | `3.10.12` |
| PostgreSQL | `16.14` on `localhost:5432` |
| Docker / Podman | **not installed** |
| `syft` / `trivy` | **not installed** |
| Playwright browsers | **not installed** (`~/.cache/ms-playwright` absent) |
| GitHub CLI auth | **not authenticated** (no token) |
| Disk | 17 GB free (86% used) |

Disposable databases used for validation: `audit_app_test`, `audit_suite_test`,
`audit_p3t01_upgrade_test`. No production database was contacted. No production migration
was executed.

---

## 3. Domain-by-domain assessment

### 3.1 A — Security and authorization

**Verdict: PASS WITH DOCUMENTED LIMITATIONS.**

#### Authentication and session lifecycle

- The session cookie is an HMAC-SHA256 envelope over `{userId, defaultWorkspaceId?, exp?}`,
  `httpOnly`, `SameSite=Lax`, `Secure` when `NODE_ENV=production`, with `maxAge` matching
  the 30-day TTL (`apps/web/lib/session.ts:25-36,115-138`). Signature comparison uses
  `timingSafeEqual` (`:53-64`).
- The middleware only adds correlation IDs; it does not authenticate
  (`apps/web/middleware.ts:17-34`). Every route must enforce auth itself, and the route
  audit below confirms the central resolver is used.
- A token without an `exp` claim is still accepted (`session.ts:10-11,80-99`). There is no
  session version and no revocation: a password change or reset leaves every other session
  valid (`apps/web/app/api/settings/password/route.ts:15-23`). See SEC-02.

#### Workspace and Project authorization

- `getWorkspaceContext()` is the single tenant resolver. The route workspace ID is
  authoritative; a non-member receives 404 with no fallback. It re-reads an ACTIVE
  membership and a non-deleted Workspace on every request, with no cross-request cache
  (`apps/web/lib/workspace-context.ts:93-165`).
- Session/default workspace selection filters to ACTIVE, non-deleted workspaces and
  deterministic ordering; a stale hint cannot grant access (`:134-164`).
- `writable` is `workspace.status === "ACTIVE" && deletedAt === null` (`:74`);
  `requireWritableWorkspaceContext` rejects archived workspaces with 403
  (`:222-235`), and `resolveApiWorkspace(..., { writable: true })` is the shared helper
  (`apps/web/lib/api-workspace.ts:13-44`).
- Legacy routes without a `/w/{id}` segment use `getCurrentUser()`, which flattens the same
  resolver against the session-default workspace; it does not query membership directly
  (`apps/web/lib/auth.ts:14-32`). This preserves authorization while creating the
  product-level ambiguity described in FE-02.

#### Cross-member data access

The M11 fix for the time-report filter bypass is present: a non-owner/admin `userId`
filter is rejected with 403 (`apps/web/lib/activity/reports.ts:128-135`), and the
non-admin aggregate is forced to the viewer's own rows (`:212-213`). Research outputs and
library resources resolve visibility from the canonical access services, and paper access
is workspace-scoped (`apps/web/lib/paper-access.ts:22-57`). No cross-tenant read path was
found in the sampled route set; 150 route handlers were not exhaustively line-by-line
reviewed, so this is not a proof of absence.

#### Archived workspace read-only

`writable` is enforced on all `/api/w/{workspaceId}` mutations sampled (projects, tasks,
findings, reports, files, agent routes). Legacy routes resolve only ACTIVE workspaces for
the default path, so they cannot mutate an archived workspace. No archived-write bypass
was found.

#### Agent authorization and sandbox isolation

- The sandbox token is `rf1.<sandboxId>.<HMAC>` with a 32-byte secret, constant-time
  verification, and a strict sandbox-id pattern (`apps/web/lib/agent/security.ts:41-60`).
  Identity fields in model/tool arguments are rejected (`:100-108`).
- The Tool Gateway authenticates the sandbox, resolves `session_id` to the agent/user's
  active run, revalidates the Workspace and ACTIVE membership, rejects model-supplied
  identity, validates a strict tool schema, enforces the action policy and per-run tool
  budget, and audits denials (`apps/web/lib/agent/tool-gateway.ts:47-120,220-349`).
- The sandbox descriptor policy is fail-closed: non-root, per-user home under
  `AGENT_SANDBOX_ROOT`, no repository overlap, loopback-only cleartext, required egress
  allowlist, process driver refused in production, and OCI runtime/rootfs/digest required
  (`apps/web/lib/agent/sandbox/policy.ts:26-110`).
- The database enforces at most one active run per conversation and per agent with partial
  unique indexes
  (`packages/db/prisma/migrations/20261210235818_m9a_hermes_foundation/migration.sql:423-431`,
  verified present in the migrated schema). This makes the LLM proxy's
  `orderBy createdAt desc` active-run resolution deterministic.

#### Approval lifecycle, expiry, and targetHash

- Staging persists the exact payload, a canonical `payloadHash`, a target description, and
  a `targetHash` of the reviewed task/report/finding content; the artifact is created and
  the run moves to `WAITING_APPROVAL`
  (`apps/web/lib/agent/actions/approvals.ts:244-364`).
- Decision re-checks the requesting user, the payload hash, the target hash, the
  expiration (including an already-`APPROVED` row), the run status, the manifest/policy,
  the stored schema, and the live Workspace/membership via
  `buildTrustedToolContext` (`:534-698`; `apps/web/lib/agent/actions/execution.ts:12-78`).
- A changed draft is refused; an expired `APPROVED` row is moved to `EXPIRED` and cannot
  execute (`approvals.ts:631-664`).
- **Residual:** concurrent decisions after the row reaches `APPROVED` are not serialized by
  an execution claim, so duplicate canonical execution is possible (SEC/AGT-02).

#### External content trust boundary

- Search/fetch output is labelled `untrusted`, `contentTrust: UNTRUSTED_EXTERNAL`, and
  wrapped in `<<<BEGIN_UNTRUSTED_EXTERNAL_DATA>>>` / `<<<END_UNTRUSTED_EXTERNAL_DATA>>>`
  (`apps/web/lib/agent/tools/external-tools.ts:51-59,126-178`).
- Credential-shaped queries/URLs are rejected before egress (`:62-72,192-197`).
- External results never enter the canonical evidence/citation ledger; citations resolve
  only to canonical chunks (`apps/web/lib/agent/tools/evidence-store.ts`,
  `apps/web/lib/retrieval-v2/citation.ts`).
- **Residual:** the delimiters are not escaped, so hostile text can include the closing
  marker or imitate framing (AGT-03). This is a prompt-injection residual, not a citation
  integrity failure.

#### SSRF and credential leakage

`safeFetchUrl` is a strong control (`apps/web/lib/safe-fetch-url.ts`): HTTP/HTTPS only,
credentials-in-URL rejected, a comprehensive IPv4/IPv6 special/private/loopback/
link-local/metadata/translation blocklist, fail-closed parsing, whole-host rejection on any
mixed DNS answer, connection pinning to the validated IP with SNI/certificate identity
preserved, manual redirect revalidation, cross-origin sensitive-header stripping,
credentialed-request 3xx rejection, connect/header timeouts, and an optional streaming
byte cap (`:152-294,300-421,427-489,609-709,757-881`). No bypass was found.

Provider keys are AES-256-GCM envelopes with a versioned KEK, decrypted server-only, and
bound to the exact saved destination (`apps/web/lib/llm-key-store.ts:38-120`). The LLM
proxy forwards the key only to the approved provider and never returns it
(`apps/web/lib/agent/llm-proxy.ts:177-250`). The sandbox never receives the key.

#### LLM Proxy authorization and validation

The proxy authenticates the sandbox token, resolves the single active run, re-checks the
ACTIVE Workspace and ACTIVE membership (M11 fix), rejects provider-override body keys,
bounds message count, clamps output tokens, enforces a 1 MiB `Content-Length` cap, applies
a per-run in-memory rate limit, requires HTTPS except for an explicitly loopback provider,
and never returns the provider error body
(`apps/web/lib/agent/llm-proxy.ts:52-258`). The body cap is header-based; a chunked body
without `Content-Length` is not capped before `request.json()` (SEC-03).

#### API rate limiting and abuse controls

Only the external-search service and the per-run LLM proxy have application rate limits
(`apps/web/lib/external-research/server.ts:140`,
`apps/web/lib/agent/llm-proxy.ts:39-50`). Login, forgot-password, reset-password, and
bootstrap have none (SEC-01).

#### Secrets and environment configuration

No live credential was found in tracked files. `.env` is not tracked. Provider keys are
encrypted and destination-bound. Logs are redacted and bounded
(`apps/web/lib/logging/redact.ts`, `apps/web/lib/agent/security.ts:110-160`). The remaining
risk is that `.env.example` placeholder values pass validation (SEC-06) and the Compose
embedding service does not set an API key (SEC-05).

#### Dependency vulnerabilities

`pnpm audit --json` reports **4 records: 0 critical / 3 high / 1 moderate**; production
scope reports **3 high**:

| Package | Scope | Advisory | Path |
|---|---|---|---|
| `zod` 3.25.76 | Runtime | GHSA-mrhx-c7xc-m3w5 (memory exhaustion) | `apps/web > zod`; also `@vercel/blob > @vercel/oidc > @vercel/cli-config > zod` 4.1.11 |
| `deepmerge-ts` 7.1.5 | Prisma CLI | GHSA-ggr8-5vv4-36mx (stack exhaustion) | `packages/db > prisma > @prisma/config` |
| `effect` 3.21.0 | Prisma CLI | GHSA-7589-6fvf-x4pw (ReDoS) | `packages/db > prisma > @prisma/config` |
| `postcss-selector-parser` <6.1.5 | Dev | GHSA-rj75-hqrm-r3gf (CPU exhaustion) | `apps/web > tailwindcss` |

The Zod advisory is analysed in §4.1. The two Prisma-CLI highs are not in the application
runtime; the PostCSS record is dev-only.

---

### 3.2 B — CI/CD and GitHub repository security

**Verdict: FAIL.**

#### Workflows

`.github/workflows/ci.yml` has four jobs, all green on `0c620a2`:
Static checks and standard tests; PostgreSQL migrations and DB-gated tests; Production
build; Python service contract tests. Actions are pinned to commit SHAs
(`actions/checkout`, `pnpm/action-setup`, `actions/setup-node`), `persist-credentials:
false`, `permissions: contents: read`, and install is `pnpm install --frozen-lockfile`
(`.github/workflows/ci.yml:12-53,82-95,233-252`). The database job creates three
disposable `*test*` databases, applies all migrations, checks migration count/status/drift,
and sets the previously omitted gate variables
(`:100-223`). The Python job runs the Hermes plugin contract tests and the embedding
fake-embedder tests (`:254-274`). `digest-trigger.yml` uses `permissions: {}` and only
`curl`/`jq`; it fails closed if `APP_URL` is unset.

There is **no container build/scan job** and **no Playwright E2E job**.

#### Verified repository controls

| Control | Observed | Status |
|---|---|---|
| Remote branches | `main` only | **Verified** |
| Open PRs / issues | 0 / 0 | **Verified** |
| Repository rulesets | `[]` | **Verified: none** |
| Classic `main` branch protection | `401 Requires authentication` | **NOT VERIFIED** |
| Private vulnerability reporting | `{"enabled": false}` | **Verified: disabled** |
| Secret scanning alerts | `401` | **NOT VERIFIED** |
| Code scanning / CodeQL alerts | `401` | **NOT VERIFIED** |
| Dependabot alerts | `401` | **NOT VERIFIED** |
| Automated security fixes | `401` | **NOT VERIFIED** |
| Dependabot config | `404` | **Verified: absent** |
| `CODEOWNERS` | not found | **Verified: absent** |
| Final `main` check runs | 4/4 `success` | **Verified** |

The public API cannot read branch protection or the security-feature endpoints without
admin authentication, so they are marked NOT VERIFIED rather than assumed enabled. The
absence of rulesets and the verified-disabled private vulnerability reporting are concrete
gaps. This is CICD-01.

#### Reproducibility

The lockfile is committed and `--frozen-lockfile` is used in CI, Vercel, and the Dockerfile.
The embedding Python service uses range requirements (`>=`) rather than a lockfile, so its
build is not reproducible (DEP-02).

---

### 3.3 C — Database and migrations

**Verdict: PASS (with a forward-only caveat).**

- Migration count: **72** directories plus `migration_lock.toml`.
- Three fresh disposable databases (`audit_app_test`, `audit_suite_test`,
  `audit_p3t01_upgrade_test`) were created. `prisma migrate deploy` applied all 72
  migrations to each with no failure.
- `prisma migrate status` reports “Database schema is up to date!”.
- `prisma migrate diff --from-url ... --to-schema-datamodel ... --exit-code` reports
  **“No difference detected.”**
- `_prisma_migrations`: **72 applied, 0 failed**.
- `prisma validate` passes with a disposable `DATABASE_URL`.
- Append-only triggers for `AuditEvent`, `MigrationIssueEvent`, and `ActivitySessionEvent`
  are present. A direct probe on the disposable database confirmed that `UPDATE` and
  `DELETE` on `AuditEvent` raise `AuditEvent is append-only`
  (`packages/db/prisma/migrations/20261123120000_audit_append_only/migration.sql:12-34`).
- Destructive history exists but is old and already applied: a column drop
  (`20260811083618_llm_config_drop_llmfileid`) and a table drop
  (`20260811142130_drop_paper_keynotes`). No migration file was edited.
- Migration policy: the Vercel build and Docker build run only `prisma generate` plus the
  Next build; the explicit production command is `pnpm db:migrate:deploy`
  (`vercel.json:2-4`, `package.json`, `Dockerfile:46-48`). Compose runs a one-shot
  `prisma migrate deploy` after PostgreSQL is healthy.
- **Caveat:** the policy is forward-only; there is no automated rollback test. A rollback
  is restore-from-backup or a new forward migration. This is documented and acceptable for
  the beta, but it must be rehearsed (P1-04).
- No production migration or production database contact occurred.

Test-database safety is good: destructive suites assert that the target database name
contains `test`/the suite token and (for most) that it is not the same URL as
`DATABASE_URL` (for example `packages/db/tests/document-tenancy.db.test.ts:18-30`).

---

### 3.4 D — Containers and deployment

**Verdict: NOT VERIFIED.**

Docker, Podman, `syft`, and `trivy` are not installed. **No image was built, pulled, run,
or scanned; the Compose stack and systemd units were not executed.** All statements below
are static inspection.

| Service | Image / pin | Non-root | Read-only | Caps / NNP | Limits | Health | Notes |
|---|---|---|---|---|---|---|---|
| app / worker / migrate | `researchflow-app:1.0.0` | Yes (1001) | No | `cap_drop: ALL`, NNP | No | app/worker yes | Same image; worker `pgrep`, app `/api/health` |
| external-search | same image | Yes | Yes | `ALL`, NNP | 512m/1 CPU/256 pids | `/healthz` | no DB/S3/LLM secrets |
| SearXNG | tag **and digest** | Yes (977) | Yes | `ALL`, NNP | 512m/1 CPU/256 pids | `/healthz` | the only digest-pinned third-party image |
| embedding | `researchflow-embedding:1.0.0` | Yes (10001) | No | No | No | `/health` | **auth disabled unless key set**; CUDA torch by default |
| postgres | `postgres:16-alpine` | image default | No | No | No | `pg_isready` | 30 s stop grace |
| minio | release tag | image default | No | No | No | `/minio/health/ready` | root credentials from env |
| qdrant | `v1.20.3` | image default | No | No | No | `/readyz` | API key required |

**Static positives:** the app port is published only on `127.0.0.1:3000`
(`docker-compose.prod.yml:225`); the app/worker/migrate roles drop all capabilities and
set `no-new-privileges` (`:187-190,234-237,278-281`); the Dockerfile creates the log
directory before the volume mount and runs as UID 1001 (`Dockerfile:24-25,54-60`);
external-search and SearXNG are read-only with tmpfs and resource limits
(`:300-341,347-398`); Qdrant and SearXNG require secrets and fail closed.

**Static gaps:**

- Most images are tag-only, not digest-pinned. The base `node:22-bookworm-slim` is
  tag-only.
- The app image is single-stage and ships dev dependencies and source. `prisma` and `tsx`
  are needed by the migrate/worker roles, so a naive production-only prune is unsafe;
  this needs a deliberate multi-stage split (DEP-02/P1-09).
- No resource limits on PostgreSQL, MinIO, Qdrant, embedding, app, or worker; an OOM kill
  is left to the host.
- No reverse-proxy/TLS configuration exists in the repository. TLS, HSTS, and trusted
  proxy handling are external operator assumptions.
- MinIO root credentials are used by the app; `minioadmin` is accepted if the operator
  copies `.env.example`.
- The embedding service has no API key in Compose and allows unauthenticated requests.
- The app has no custom SIGTERM drain; it relies on Next's handling while `pnpm` is PID 1.
  The worker has an explicit graceful stop (`apps/web/scripts/task-worker.ts:34-44`).
- The systemd units other than external-search lack sandboxing directives; the app unit
  claims loopback binding while `next start` uses `0.0.0.0`.
- The systemd installer references `config/minio.env`, `config/embedding.env`, and a
  Qdrant config that have no committed templates, and no `.timer` units exist.

**Claims that cannot be verified without a container runtime:** image build success and
digest resolution; effective UIDs; health-check pass/fail; capability drop compatibility
with Prisma; `pnpm` SIGTERM forwarding; named-volume ownership; service startup ordering;
`/api/health` in-container; backup/restore scripts on a Compose-only host; Vercel
`outputDirectory`/cron behavior; OOM behavior.

---

### 3.5 E — Agent runtime and Hermes

**Verdict: NOT VERIFIED (live); PASS WITH DOCUMENTED LIMITATIONS (static + automated).**

The M9 implementation is real and carefully bounded:

- **Lifecycle:** the worker claims `QUEUED` runs atomically, increments the attempt, sets
  `RUNNING` and a heartbeat, monitors every 5 s, and persists `PAUSED`
  (`runtime_worker_lost`) if the heartbeat is stale
  (`apps/web/lib/agent/worker.ts:56-202`). A run timeout is enforced
  (`AGENT_RUN_TIMEOUT_MS`, default 300 s).
- **Per-user isolation:** one `AgentSandbox` per agent and per user (`@unique`), a
  per-user home under `AGENT_SANDBOX_ROOT`, and the OCI descriptor policy above.
- **Ownership:** conversations are bound to one agent, user, and Workspace; the gateway
  resolves the session to the agent/user's active run and revalidates the Workspace and
  membership (`tool-gateway.ts:89-150`).
- **Event persistence and replay:** `AgentRunEvent` has `@@unique([runId, seq])` and
  `@@unique([runId, source, hermesEventSeq])`; the bridge persists bounded previews and
  the SSE route replays from a cursor. Reconnect reads up to 20,000 events and missing
  terminal frames are reconciled (`apps/web/lib/agent/event-bridge.ts`,
  `apps/web/app/api/w/[workspaceId]/agent/runs/[runId]/events/route.ts`).
- **Cancellation and recovery:** `QUEUED` → `CANCELLED`; running → `CANCELLING` → runtime
  `stopRun`; a dead worker yields `PAUSED` and requires explicit recovery. There is no
  hard timeout if the worker dies mid-`CANCELLING` (OBS-01).
- **Approvals:** as in §3.1.
- **Tool Gateway:** as in §3.1; per-run budgets, external consent/budgets under an advisory
  lock, and audit.
- **LLM Proxy:** as in §3.1; no provider key in the sandbox.
- **Artifact/filesystem isolation:** the artifact payload is JSON; the sandbox home is
  outside the repository; the OCI spec uses namespaces, read-only rootfs, no final
  capabilities, seccomp, rlimits, masked `/proc`/`/sys`, and a private network namespace.
- **Observability:** run status, heartbeat, events, and audit exist; there is no global
  stuck-run sweeper, no run metrics, and no alerting (OBS-01).

**Verified by tests:** sandbox policy/OCI spec, tool gateway, memory/skills, LLM proxy,
approvals, agent foundation/worker, and plugin contract tests are covered by unit and
DB-gated suites. **Not verified:** a real Hermes model call, a real OCI/systemd sandbox,
live cancellation/recovery, and model-level prompt-injection resilience. No live result is
claimed.

---

### 3.6 F — Retrieval and external search

**Verdict: NOT VERIFIED (live); PASS WITH DOCUMENTED LIMITATIONS (static + automated).**

- **Qdrant:** all calls use `safeFetchUrl`; the API key is sent as `api-key`; a missing key
  is a configuration error; HTTP is allowed only for an explicitly trusted private host
  (`apps/web/lib/qdrant/client.ts:226-265`, `apps/web/lib/qdrant/config.ts:120-142`).
- **Tenant filtering:** search is rejected without an explicit `workspaceId`; the server
  builds workspace + authorized-paper + generation + fingerprint + schema filters; every
  hit is revalidated against canonical PostgreSQL (`Embedding` + current `DocumentChunk`)
  (`apps/web/lib/qdrant/client.ts:170-206,428-461`,
  `apps/web/lib/retrieval-v2/dense.ts:94-148,206-344`).
- **Hybrid retrieval:** lexical PostgreSQL + dense Qdrant, fused with RRF (k=60); limits
  are query 2k, limit 50, lexical depth 100, dense fetch 200/validate 100, per-paper cap 5,
  scope 1,000; results carry canonical chunk IDs, page/block/bbox, document/version/hash,
  chunker/extraction provenance, and typed citations
  (`apps/web/lib/retrieval-v2/service.ts`, `fusion.ts`, `citation.ts`).
- **Embedding service:** BGE-M3, 1024 dims, batch 32, 32k chars, 8 MiB request cap, model
  loaded once, health 503 until ready (`services/embedding-service/...`). Auth is
  constant-time but **optional** when `EMBEDDING_SERVICE_API_KEY` is unset (SEC-05).
- **External search:** loopback by default; a required shared bearer token (≥32 chars,
  constant-time) protects `/v1/search`, `/v1/fetch`, and `/metrics`; `/healthz`/`/readyz`
  are open; the service fails closed if the token is missing
  (`apps/web/lib/external-research/config.ts:63-71`, `server.ts:178-230,303-322`).
- **URL/fetch isolation:** the external fetch path adds HTTPS, ports 80/443, an
  HTML/text/PDF content-type allowlist, identity encoding, a body deadline, and
  metadata-only PDF handling (`apps/web/lib/external-research/page-fetch.ts`).
- **Untrusted content:** labelled and delimited; never canonical evidence; citation
  handles are validated against the canonical ledger.
- **Failure behavior:** dense failures degrade to lexical with explicit codes; both down →
  503/504; external errors are stable and sanitized
  (`apps/web/lib/retrieval-v2/service.ts:213-232,512-578,759-790`).
- **Residual:** external-service rate limits are global, not per workspace/run; a holder
  of the internal token bypasses per-run budgets (RET-01). Qdrant deletes are by point ID
  only, with no workspace filter in the delete request (defence-in-depth).

**Not verified:** a live Qdrant query, a live BGE-M3 embedding, a live SearXNG search, and
retrieval quality/ranking. Unit/DB tests use fakes; passing them does not establish live
behavior.

---

### 3.7 G — Frontend and user workflows

**Verdict: PASS WITH DOCUMENTED LIMITATIONS.**

The product has a real spine, not a bag of endpoints:

- One `AppShell`/nav, a mobile hamburger, an activity timer bar, a workspace switcher, and
  a workspace-authoritative `/w/[workspaceId]` tree with server-side context resolution
  (`apps/web/app/w/[workspaceId]/layout.tsx`).
- Workflows with loading, empty, and error states: authentication (login, bootstrap,
  forgot/reset, invite), workspace creation/switching/members, projects, research tasks
  (board/list/table, dependencies, deliverables, assignment), library upload and
  processing status, paper reader with private PDF/range/annotations/comments, retrieval
  search, journey paths, time tracking/reports, agent conversations/runs/approvals/
  artifacts, and reading reports/findings.
- The workspace switcher revalidates membership, updates the signed default, and rewrites
  the `/w/{id}` segment (`apps/web/components/workspace-switcher.tsx:60-96`).

**Seams:**

- Two API generations coexist: legacy session-default routes (`/api/papers`, `/api/tasks`,
  `/api/settings/*`) and workspace-authoritative `/api/w/{id}` routes. A direct deep-link
  to `/w/B` while the session default is A can make a legacy component act on A (FE-02).
  This is a data-placement/UX risk within a user's own memberships, not a cross-tenant
  read.
- Workspace archive/rename/delete are API-only; the switcher hides non-ACTIVE workspaces,
  so an archived workspace is hard to reach for restore.
- "Project membership" is only Project Lead; there is no project roster.
- Journey is a linear path timeline, while the graph is a separate Topics surface.
- Localization: `en` and `zh` have all 52 namespaces; `fa` has 6; `ar`, `fr`, and `de`
  have 3. The UI falls back to English for most keys. RTL `dir` is correct, but 128
  physical-direction utility classes remain (FE-03).
- No root `app/error.tsx`, `app/global-error.tsx`, or `app/not-found.tsx`; some route
  boundaries hard-code English (FE-04).

**Playwright:** 53 specs exist (`apps/web/tests`), including auth, workspace isolation,
library lifecycle/security, PDF/annotations, projects/tasks, search, journey, activity,
and agent approvals. **None was executed** because Chromium is not installed and no seeded
stack was available. No browser workflow is reported as passing. FE-01.

---

### 3.8 H — Observability and operations

**Verdict: FAIL.**

**Strong:** a canonical JSON logger with levels, correlation IDs, redaction, optional
JSONL rotation, and retention; process-level uncaught-exception/unhandled-rejection
records; an append-only `AuditEvent` with request/trace IDs and a durable audit spool;
background-job heartbeat/stale-requeue/retry/backoff; agent run heartbeat/status/events;
health endpoints for the app (env, DB, log sink, audit spool) and the Python services.

**Gaps:**

- **No error reporting** (no Sentry/OTel SDK), **no metrics**, and **no tracing exporter**.
  Only 11 of 150 routes are wrapped with request logging.
- **No alerting**: no alert rules, thresholds, paging, email, or on-call hooks. Slow
  requests/DB queries only emit WARN logs.
- **Health is partial:** `/api/health` does not check Qdrant, MinIO, the embedding service,
  the worker, or the queue. A dead dependency can leave the app “healthy.”
- **Audit spool drain is manual** (`pnpm audit:spool:drain`); no schedule or alert for a
  growing backlog.
- **No dead-letter queue**; terminal job failures are visible only in logs/DB.
- **No backup scheduler or freshness monitor**; `backup.sh`/`restore-verify.sh` exist, but
  no `.timer` is committed and `healthcheck.py` does not check backup age.
- **Agent stuck detection** is claim-collision-based; there is no global sweeper or alert.
- **No operational log query endpoint**; the query module is not wired.

This is OBS-01 and is a release blocker for any deployment where failures must be noticed.

---

### 3.9 I — Performance and scalability

**Verdict: PASS WITH DOCUMENTED LIMITATIONS.**

No benchmarks were invented. Static evidence identifies:

1. **O(library) duplicate scan under advisory locks** on every upload/save
   (`apps/web/lib/library-dedup.ts:53-64`,
   `apps/web/lib/paper-publication.ts:388-393,467-468`). Latency and lock hold time grow
   with library size; uploads in one workspace serialize.
2. **N+1 extraction persistence**: one validation query + one insert per page and per
   block (`apps/web/lib/documents/document-task-handlers.ts:464-499`,
   `packages/db/src/extraction.ts:989-1000,1049-1067`). A 100-page/20-block PDF is
   thousands of sequential queries.
3. **Agent event write amplification and replay**: several DB statements per event; a
   reconnect loads up to 20,000 events (`apps/web/lib/agent/event-bridge.ts:32-123`).
4. **SSE polling**: each open run stream polls every 1 s with ~8 queries/s for up to 10
   minutes (`apps/web/app/api/w/[workspaceId]/agent/runs/[runId]/events/route.ts:58-92`,
   `apps/web/lib/agent/service.ts:368-457`).
5. **Shared two-slot FIFO worker** with `findFirst` + conditional update, no
   `SKIP LOCKED`, no tenant fairness (`apps/web/lib/background/config.ts:22-26`,
   `worker.ts:225-232`, `store.ts:130-147`). Long agent/document jobs head-of-line block
   embeddings and other workspaces.
6. **Whole-file buffering** on upload/store/verify; peak memory is several copies of a
   50 MB PDF per concurrent upload (`apps/web/app/api/papers/route.ts:400-407`,
   `apps/web/lib/private-storage.ts:193-214,279-359`).
7. **Unbounded annotation lists** including comments/labels and the `areaImage` column
   (`apps/web/app/api/papers/[paperId]/annotations/route.ts:96-103`).
8. **Unbounded per-workspace cron scans** (`embedding/reconcile.ts:211-215`,
   `daily-digest.ts:246-251`, `pdf-snapshot.ts:221-268`).
9. **No Prisma pool sizing / PgBouncer**; the default per-process pool is untuned for a
   serverless app plus a long-lived worker.
10. **Missing index candidates**: `AgentApproval(status, expiresAt)`,
    `LibraryResource(workspaceId, createdAt/id)`, `PaperFile(ownerWorkspaceId, paperId,
    createdAt)`, `WorkspacePaper(workspaceId, state)`.

Positive controls: retrieval-v2 wraps SQL in `statement_timeout` and a hard deadline; the
agent worker uses `AbortController` and a run timeout; background retries use capped
exponential backoff; S3 PDF delivery supports `Range` streaming; one active run per agent
is enforced by a partial unique index. PERF-01.

---

## 4. Security findings

Severity reflects this deployment's intended use (a small invited research team). A public
multi-tenant deployment would raise the reachability-sensitive items.

### 4.1 The Zod advisory (GHSA-mrhx-c7xc-m3w5 / CVE-2023-54404)

**Question:** which dependency paths introduce it, is it reachable, do input limits
mitigate it, is a Zod 4 migration required, and is the residual risk acceptable?

**Dependency paths.** The runtime path is `apps/web > zod`, declared as `^3.24.1` and
resolved to **3.25.76**. A second path,
`apps/web > @vercel/blob > @vercel/oidc > @vercel/cli-config > zod`, resolves to 4.1.11;
that path is tooling/CLI, not request validation. `packages/core` also declares
`zod ^3.24.1` and resolves the same 3.25.76.

**Advisory mechanics.** The advisory affects `< 4.6.6`. It triggers when an application
validates a **large array whose schema has no length constraint**; the array parser
accumulates a validation issue for every failing element with no cap or early termination.
The patched version is 4.6.6; there is no patched 3.x release.

**Reachability.** Two request-reachable unbounded arrays exist:

- `apps/web/app/api/papers/[paperId]/annotations/route.ts:32`
  (`rects: z.array(scaledRect)`), reachable by any authenticated member against a paper
  they can mutate.
- `apps/web/app/api/papers/ingest/route.ts:19,29`
  (`authors: z.array(z.string())`, `keywords: z.array(z.string())`), reachable only with
  the deployment-wide ingest API key.

Most other arrays are bounded (`.max(...)`), so the advisory is not universally reachable.

**Local reproduction (library behavior, not a live HTTP request).** Using the installed
`zod@3.25.76` and the exact `scaledRect` shape with an array of `{}` values:

| Elements | Issues | Time | Heap |
|---:|---:|---:|---:|
| 10,000 | 60,000 | 46 ms | 20 MB |
| 50,000 | 300,000 | 166 ms | 87 MB |
| 100,000 | 600,000 | 278 ms | 200 MB |

The amplification is roughly 600 issue objects and ~2 KB of heap per input object. A small
JSON body (100,000 `{}` is ~300 KB) can allocate ~200 MB in under 300 ms; a multi-megabyte
body can exhaust the process. The annotation route has only a `Content-Length` check in
the agent routes, not here, and Next.js route handlers have no default body-size cap.

**Do existing limits mitigate it?** Partially. Vercel imposes a request-body limit
(4.5 MB for serverless functions), and the reverse proxy can impose `client_max_body_size`;
self-hosted Next.js does not. The annotation route has no application cap and its array is
unbounded. Therefore the advisory is **reachable** in the self-hosted deployment, at
minimum as an authenticated availability attack by a workspace member.

**Is a Zod 4 migration required?** For a durable fix, yes: 3.x has no patch. For an
immediate mitigation, adding `.max()` to every request array and a shared body cap removes
the unbounded-collection trigger without a framework-wide migration. A Zod 4 migration is a
separate, high-risk change (schemas and error shapes) and should not be smuggled into a
release.

**Residual risk for the intended deployment.** With `.max()` bounds and a proxy body cap,
the residual is **acceptable for a closed beta**; without them, it is **not acceptable**
for any deployment with untrusted members. Status: **open, P0-06**.

### 4.2 Findings register

#### High

| ID | Domain | Finding | Evidence | Actual | Expected | Impact | Remediation | Mandatory |
|---|---|---|---|---|---|---|---|---|
| DEP-01 | Deployment | No deployable artifact was built or run; no image scan/SBOM; most images tag-only | `Dockerfile`, `docker-compose.prod.yml`; no Docker/Podman/syft/trivy | Static review only | Built, started, health-checked artifact with scan | A release may fail at startup, migration, volume ownership, or shutdown | P0-01, P1-09 | Yes |
| CICD-01 | CI/CD | `main` unprotected; no ruleset; private vulnerability reporting disabled; secret scanning/CodeQL/Dependabot unverified | GitHub API: rulesets `[]`, `private-vulnerability-reporting {enabled:false}`, others 401 | CI advisory only | Merge-enforced checks + security features enabled | Unreviewed/force-pushed changes; no private disclosure route | P0-03 | Yes |
| FE-01 | Frontend | No browser E2E executed; 53 specs exist; no CI E2E job | `apps/web/tests`; `.github/workflows/ci.yml` | Unit/DB only | Seeded smoke suite green | Core workflows may be broken in a browser | P0-02 | Yes |
| AGT-01 / RET-01 | Agent/Retrieval | No live Hermes/model/OCI or live Qdrant/BGE-M3/SearXNG run | Fakes in tests; no live env | Unmeasured | Live run + retrieval acceptance | Sandbox/runtime/retrieval failures and injection behavior unknown | P0-04 | Yes |

#### Medium

| ID | Domain | Finding | Evidence | Actual | Expected | Impact | Remediation | Mandatory |
|---|---|---|---|---|---|---|---|---|
| SEC-01 | Security | No auth rate limiting/lockout; unknown-user login skips bcrypt; cost-12 pure-JS bcrypt | `apps/web/app/api/auth/login/route.ts:41`; `password-policy.ts:15` | Unlimited attempts | 429 + lockout + constant-time path | Brute force and CPU exhaustion | P0-07 | Yes |
| SEC-02 | Security | No server-side session revocation; legacy no-`exp` tokens valid indefinitely | `apps/web/lib/session.ts:10-11,80-99`; `settings/password/route.ts:15-23` | Old sessions survive password change | All other sessions invalidated | Stolen session persists | P1-01 | P1 |
| SEC-03 | Security | Unbounded request arrays + no app body cap; Zod 3.25.76 advisory reachable | `annotations/route.ts:32`; `ingest/route.ts:19,29`; reproduction table §4.1 | ~200 MB heap from 300 KB body | Bounded arrays/body | Authenticated OOM | P0-06 | Yes |
| SEC-04 | Security | No CSP or baseline security headers | `apps/web/next.config.mjs:12-15`; no `headers()` | No headers | CSP/HSTS/nosniff/frame-ancestors | XSS impact, clickjacking, no HSTS | P1-02 | P1 |
| SEC-05 | Security | Embedding service auth optional; Compose omits key | `services/.../service.py:113-125`; `docker-compose.prod.yml:140-152` | Unauthenticated embeddings | 401 without key | Internal abuse / data exfil if network reached | P0-05 | Yes |
| SEC-06 | Security | Placeholder secrets pass validation; MinIO defaults accepted | `apps/web/lib/env.ts:15`; `.env.example:19,50,56-57`; compose `:82-83` | Known secret can be deployed | Startup rejects placeholders | Session forgery / object-store takeover | P0-05 | Yes |
| SEC-07 | Security | `AUTH_SECRET` min 16; agent secret falls back to it | `env.ts:15`; `agent/config.ts:149-150` | 16-byte minimum, shared secret | 32-byte, domain-separated | Weaker key; cross-protocol reuse | P0-05/P3-01 | P1 |
| SEC-08 | Security | LLM proxy rate limit is an in-process Map, never evicted, per-instance | `llm-proxy.ts:39-50` | Per-process only | Shared/evicted limiter | Bypass with multiple instances; slow memory growth | P1-08 | P1 |
| OBS-01 | Operations | No metrics/tracing/error reporting/alerting; health misses dependencies/worker; manual audit drain; no backup monitor | `apps/web/lib/logging/*`; `app/api/health/route.ts:17-63`; `deploy/scripts/backup.sh` | Failures can be invisible | Metrics + alerts + freshness checks | Outages/backup loss go unnoticed | P1-03/P1-04 | P1 |
| PERF-01 | Performance | O(library) dedupe under locks; extraction N+1; SSE polling; two-slot worker; whole-file buffering | §3.9 | Scales poorly with library/PDF/concurrency | Indexed/batched/streamed | Latency, lock contention, OOM | P1-07 | P1 |
| AGT-02 | Agent | Concurrent approvals can double-execute | `approvals.ts:618-673` | Race window after `APPROVED` | Single execution claim | Duplicate canonical writes/audit | P1-05 | P1 |
| AGT-03 | Agent | Untrusted delimiters not escaped; no semantic DLP; external text can influence AUTO writes | `external-tools.ts:54-59` | Plain-text fence | Structural fence / escaping | Prompt injection influences prose | P1-06 | P1 |
| RET-01 | Retrieval | External search limits are global; token holder bypasses per-run budgets; Qdrant delete is ID-only | `external-research/server.ts`; `qdrant/client.ts:374-382` | Global limiter | Per-workspace/run limits + scoped delete | Abuse / accidental cross-tenant delete | P1-08 | P1 |

#### Low and informational

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| FE-02 | Low | Dual API generations / session-default vs `/w/{id}` can target a different workspace than displayed | `app-shell.tsx`; `auth.ts`; legacy routes |
| FE-03 | Low | Only `en`/`zh` fully localized; `fa` 6 namespaces, `ar`/`fr`/`de` 3; 128 physical-direction classes | `apps/web/messages/*.json`; `layout.tsx` |
| FE-04 | Low | No root error/not-found boundary; some boundaries hard-code English | `apps/web/app` tree |
| OPS-01 | Low | No `CODEOWNERS`; single maintainer; required review not enforceable | GitHub API |
| DEP-02 | Low | Dockerfile single-stage ships dev deps/source; base image tag-only; embedding requirements unpinned | `Dockerfile`; `services/embedding-service/requirements.txt` |
| DOC-01 | Low | Deployment guide mixes legacy/current; localized docs historical; machine paths in old audits | `docs/DEPLOYMENT.md`; `docs/README.zh-CN.md` |
| INFO-01 | Info | Positive: central tenancy, SSRF, approval binding, append-only audit, sandbox policy, 72 migrations, 4/4 CI | see §3 |

---

## 5. Test and CI evidence

### 5.1 Commands and results actually executed

| Command | Exit | Result |
|---|---:|---|
| `corepack pnpm install --frozen-lockfile` | 0 | Lockfile up to date; 419 packages |
| `corepack pnpm --filter @paper-viewer/db prisma:generate` | 0 | Prisma Client 6.19.3 generated |
| `prisma validate` (disposable `DATABASE_URL`) | 0 | Schema valid |
| `prisma migrate deploy` on 3 fresh disposable DBs | 0 | 72/72 applied, 0 failed |
| `prisma migrate status` | 0 | Up to date |
| `prisma migrate diff --exit-code` | 0 | No difference |
| `corepack pnpm -r lint` | 0 | All 4 packages pass |
| `corepack pnpm -r test` (default, gates off) | 0 | **1,997 passed / 731 skipped** across 235 passed + 66 skipped files |
| DB-gated Vitest run (all gate variables, CI flags) | 0 | `packages/db` 315/315; `apps/web` 2,158 passed / 20 skipped; combined **2,708 passed / 20 skipped** |
| `corepack pnpm --filter @paper-viewer/web build` | 0 | Production Next.js build passed |
| `pnpm audit --json` | 1 (advisories) | 4 records: 0 critical / 3 high / 1 moderate |
| `pnpm audit --prod --json` | 1 (advisories) | 3 records: 3 high |
| GitHub API check runs on `0c620a2` | 0 | 4/4 `success` |
| Append-only probe (`UPDATE`/`DELETE` on `AuditEvent`) | expected error | Both rejected with `AuditEvent is append-only` |
| Zod reproduction (10k/50k/100k empty rects) | 0 | 60k/300k/600k issues; 20/87/200 MB |

Default suite breakdown (verified):

| Package | Files passed / skipped | Tests passed / skipped |
|---|---|---|
| `packages/core` | 22 / 0 | 233 / 0 |
| `packages/storage` | 2 / 0 | 2 / 0 |
| `packages/db` | 17 / 16 | 110 / 205 |
| `apps/web` | 194 / 50 | 1,652 / 526 |
| **Total** | **235 / 66** | **1,997 / 731** |

Skipped cases are service gates (Qdrant, live SearXNG, real BGE-M3) or DB gates that are
unset in the default run; they are not failures.

### 5.2 DB-gated run

The first DB-gated attempt was run without the CI serialization flags and produced
cross-file deadlocks and TRUNCATE-trigger races because many suites reset shared fixtures.
It was rerun against freshly recreated disposable databases with the CI flags
(`vitest run --maxWorkers=1 --no-file-parallelism`). The result of the corrected run is
recorded below.

**Corrected DB-gated result:** `packages/db` **33 files passed, 315 tests passed, 0
skipped**; `apps/web` **239 files passed / 5 skipped, 2,158 tests passed / 20 skipped**,
exit code 0. Both were run with `vitest run --maxWorkers=1 --no-file-parallelism` against
the disposable databases. Combined with the default packages, the DB-enabled total is
**2,708 passed / 20 skipped**, matching the M11 baseline.

An earlier attempt without the serialization flags produced cross-file deadlocks and
TRUNCATE-trigger races; that was a test-invocation issue, not a product failure. The
corrected CI-equivalent run is the result reported above.

### 5.3 CI

GitHub Actions run **`49142661849`** on `0c620a2` completed with all four jobs `success`:

| Job | Conclusion | Started → completed |
|---|---|---|
| Static checks and standard tests | success | 17:47:50 → 17:49:26 |
| PostgreSQL migrations and DB-gated tests | success | 17:47:49 → 17:50:28 |
| Production build | success | 17:47:49 → 17:49:40 |
| Python service contract tests | success | 17:47:50 → 17:52:15 |

The remote workflow blobs match the local audited commit (`ci.yml` `d5d6bcf`,
`digest-trigger.yml` `4cfd0ea`).

### 5.4 Tests not executed

| Test | Why not |
|---|---|
| Playwright E2E (53 specs) | Chromium not installed; no seeded disposable stack; no server owned by this worktree |
| Docker build / Compose / systemd | Docker/Podman not installed |
| Image SBOM/scan (`syft`/`trivy`) | Tools not installed |
| Live Hermes model run / live OCI sandbox | No live runtime/model credentials or host capability validation |
| Live Qdrant / BGE-M3 / SearXNG | No live services; tests use fakes |
| Restore drill | No target host; not run |
| Load/performance benchmarks | No benchmark environment; no invented numbers |

These are **NOT VERIFIED**, not PASS.

---

## 6. Deployment verification

- **Vercel path:** `vercel.json` builds with `pnpm db:generate && pnpm --filter
  @paper-viewer/web build`, installs with `--frozen-lockfile`, and does not run
  migrations (`vercel.json:1-5`). Six cron entries exist (two identical `daily-digest`
  paths). No Vercel deployment was performed. The Vercel path excludes Document
  Intelligence structured parsing and the host-native Agent.
- **Compose path:** one-shot `migrate`, app on `127.0.0.1:3000`, worker, data plane with
  health checks, named volumes, cap drops, and stop grace periods. Not executed.
- **systemd path:** units and an installer exist; the Agent uses the host-native OCI
  driver. Not executed. Only external-search has hardening directives; several config
  templates referenced by the units are absent.
- **Migrations:** explicit `pnpm db:migrate:deploy`; builds do not migrate. Verified.
- **Health/readiness:** `/api/health` checks env, DB, log sink, and audit spool; embedding
  and external-search expose `/health`/`/healthz`/`/readyz`. It does not check Qdrant,
  MinIO, the worker, or the queue.
- **Backup/restore:** scripts and a checklist exist; no scheduler and no restore drill
  were executed.
- **TLS/reverse proxy:** no configuration in the repository; an external operator
  assumption. No HSTS.
- **Production deploy:** not performed. No production migration was executed.

---

## 7. Unverified claims and environmental limitations

The following claims are **not** made by this audit:

1. That a container image builds, starts, migrates, serves, or survives a restart. (No
   Docker/Podman.)
2. That the Compose or systemd topology is operable, including volume ownership, health
   checks, capability compatibility, SIGTERM forwarding, and backup scripts on a
   Compose-only host.
3. That any browser workflow works end-to-end. (No Chromium, no seeded stack.)
4. That a live Hermes model run, OCI sandbox, cancellation, recovery, or prompt-injection
   defense works. (No live runtime.)
5. That live Qdrant retrieval, BGE-M3 embeddings, or SearXNG search work or produce good
   results. (Fakes only.)
6. That branch protection, secret scanning, push protection, CodeQL, or Dependabot are
   enabled. (401 without admin auth.)
7. That a backup/restore drill passes.
8. That the app meets any throughput, latency, or concurrency target.
9. That the Vercel `outputDirectory`/cron behavior is correct in a real project.
10. That the localized `fa`/`ar`/`fr`/`de` UI is complete.

The audit environment is capable of: Node/pnpm TypeScript checks, Vitest, Prisma
validation/migrations against disposable PostgreSQL, a Next.js production build, Python
stdlib contract tests, GitHub public API reads, and static inspection. It is not capable
of: containers, image scanning, browsers, live model/vector/search services, or
authenticated GitHub administration.

---

## 8. Risk register

| Risk | Likelihood | Impact | Exposure | Owner | Status |
|---|---|---|---|---|---|
| Deployment artifact fails on first real host | Medium | High | Release | Platform | Open (DEP-01) |
| Browser workflow regression ships unnoticed | High | Medium | Users | QA/Frontend | Open (FE-01) |
| Unprotected `main` / unreviewed change | Medium | High | Supply chain | Owner | Open (CICD-01) |
| Live Agent/retrieval fails or is unsafe | Medium | High | Users | Agent/Platform | Open (AGT-01/RET-01) |
| Auth brute force / CPU exhaustion | Medium | Medium | Internet | Security | Open (SEC-01) |
| Stolen session survives password change | Low | High | Account | Security | Open (SEC-02) |
| Authenticated memory exhaustion via Zod arrays | Medium | Medium | Members | App | Open (SEC-03) |
| XSS impact amplified by no CSP | Low | Medium | Users | Security | Open (SEC-04) |
| Internal embedding abuse | Low | Medium | Internal | Platform | Open (SEC-05) |
| Placeholder secret deployed | Medium | High | Deployment | Operator | Open (SEC-06) |
| Outage/backup loss goes unnoticed | Medium | High | Operations | Operator | Open (OBS-01) |
| Scaling wall at library/PDF/concurrency growth | Medium | Medium | Growth | App/Platform | Open (PERF-01) |
| Duplicate approval execution | Low | Medium | Data integrity | Agent | Open (AGT-02) |
| Prompt injection influences prose | Medium | Low/Medium | Agent | Agent | Open (AGT-03) |

---

## 9. Prioritized remediation plan

The full, acceptance-criteria-bearing plan is in
[`PRODUCTION-READINESS-REMEDIATION-PLAN.md`](./PRODUCTION-READINESS-REMEDIATION-PLAN.md).
Summary:

- **P0 (release blockers):** prove a deployable artifact; run Playwright smoke; enforce
  GitHub rulesets/security features; validate live retrieval (and the Agent if in scope);
  reject placeholder secrets + authenticate embeddings; bound bodies/arrays (Zod);
  add auth rate limiting.
- **P1 (before broader use):** session revocation; CSP/security headers; metrics/alerting
  and dependency health; scheduled/monitored backups; serialized approvals; structural
  untrusted-content fencing; scalability fixes; external/Qdrant defence-in-depth; image
  pinning/scanning.
- **P2:** dual API-generation cleanup; localization/RTL; root error boundaries; docs;
  DLQ; CI secret scanner.
- **P3:** key rotation; semantic DLP; recurring restore drills; nightly E2E; performance
  budgets.

---

## 10. Final release recommendation

### Verdict

**FAIL — not production-ready.**

This is a release-evidence verdict, not a condemnation of the codebase. The security and
domain architecture is stronger than most pre-release products: central tenancy, SSRF
pinning, exact-payload approvals, append-only audit, a fail-closed sandbox policy, and a
clean migration chain are all present and tested. But a production release requires
evidence that the shipped artifact runs, that the browser workflows work, that the live
Agent/retrieval stack behaves, and that repository and operational controls will catch a
failure. That evidence does not exist yet.

### Recommended release category

**2 — INTERNAL TESTING READY.**

Evidence required for this category (all present):

- The canonical commit is identified and reproducible.
- Type checks, unit/component tests, DB-gated tests, schema validation, migrations on a
  fresh database, and the production build pass.
- The app can be run by the maintainer against a disposable local stack for internal
  testing.
- No known critical vulnerability or cross-tenant authorization bypass is open.

Evidence still required for **3 — PRIVATE BETA READY** (the hard blockers):

1. A deployable artifact (Compose or Vercel) built, started, health-checked, and
   restart-tested on a disposable host (P0-01).
2. A seeded Playwright smoke suite green, with the run recorded (P0-02).
3. `main` protected with required checks; secret scanning/push protection, Dependabot
   alerts, CodeQL, and private vulnerability reporting enabled (P0-03).
4. A live retrieval acceptance run (and a live Agent run if the Agent is in scope) (P0-04).
5. Placeholder secrets rejected at startup and the embedding service authenticated
   (P0-05).
6. Request arrays/body sizes bounded, or the Zod advisory otherwise demonstrably
   mitigated (P0-06).
7. Authentication rate limiting and lockout in place (P0-07).

P1 items (session revocation, CSP, alerting/backup monitoring, approval serialization,
scalability) may be risk-accepted for a closed, invited beta only with a written,
time-bounded acceptance naming a compensating control. They are not waivable for an open
or limited production release.

### What would change this verdict

A re-audit on a commit that closes P0-01 through P0-07, with the container build log, the
Playwright run, the live retrieval/Agent evidence, the GitHub ruleset API response, and a
fresh `pnpm audit` attached, would be eligible for **PRIVATE BETA READY**. It would not be
eligible for **LIMITED PRODUCTION READY** until the P1 operational controls are closed.

---

## Appendix A — Readiness matrix

| Domain | Verdict | Evidence | Principal residual |
|---|---|---|---|
| A. Security and authorization | **PASS WITH DOCUMENTED LIMITATIONS** | Central resolver, SSRF tests, approval binding, session expiry, sandbox policy, audit triggers | Auth rate limiting; revocation; CSP; Zod arrays; embedding auth |
| B. CI/CD and repository security | **FAIL** | 4/4 green jobs, pinned Actions, frozen lockfile | No ruleset/protection; private reporting disabled; scanning unverified |
| C. Database and migrations | **PASS** | 72 migrations, 3 fresh DBs, zero drift, append-only probe | Forward-only; no rollback drill |
| D. Containers and deployment | **NOT VERIFIED** | Static review; hardening present | No build/run/scan; tag-only images; no limits; embedding auth |
| E. Agent runtime and Hermes | **NOT VERIFIED (live)** / **PASS WITH LIMITATIONS (static)** | Worker, gateway, proxy, approvals, partial unique indexes | No live model/OCI; duplicate approval execution |
| F. Retrieval and external search | **NOT VERIFIED (live)** / **PASS WITH LIMITATIONS (static)** | Qdrant tenant filter, RRF, canonical revalidation, SSRF-safe fetch | No live Qdrant/BGE-M3/SearXNG; global service limits |
| G. Frontend and workflows | **PASS WITH DOCUMENTED LIMITATIONS** | App shell, `/w/{id}` tree, states, 53 specs | No E2E; dual API trees; localization; error boundaries |
| H. Observability and operations | **FAIL** | Structured logs, audit, health, job heartbeats | No metrics/tracing/alerting; partial health; manual drain; no backup monitor |
| I. Performance and scalability | **PASS WITH DOCUMENTED LIMITATIONS** | Timeouts, abort, backoff, range streaming, run uniqueness | O(library) dedupe, N+1 extraction, SSE polling, worker fairness, buffering |

## Appendix B — Dependency audit detail

```
pnpm audit --json        # 4 records: 0 critical / 3 high / 1 moderate
pnpm audit --prod --json # 3 records: 0 critical / 3 high
```

| Package | Resolved | Scope | Advisory |
|---|---|---|---|
| `zod` | 3.25.76 / 4.1.11 | Runtime (web) / tooling | GHSA-mrhx-c7xc-m3w5 |
| `deepmerge-ts` | 7.1.5 | Prisma CLI | GHSA-ggr8-5vv4-36mx |
| `effect` | 3.21.0 | Prisma CLI | GHSA-7589-6fvf-x4pw |
| `postcss-selector-parser` | <6.1.5 | Dev (Tailwind) | GHSA-rj75-hqrm-r3gf |

## Appendix C — Positive controls worth preserving

- `getWorkspaceContext` is the only tenancy resolver; route IDs are authoritative and
  membership is re-read per request.
- `safeFetchUrl` pins the validated IP, revalidates every redirect, and strips sensitive
  headers cross-origin.
- Approval execution re-reads the target and binds to `targetHash`; expired `APPROVED`
  rows cannot execute.
- The audit trail is append-only at the database trigger level (verified).
- The sandbox descriptor policy is fail-closed and the process driver is refused in
  production.
- One active run per agent/conversation is enforced by partial unique indexes.
- Destructive DB tests refuse non-disposable database names.
- CI pins Actions to SHAs, uses `--frozen-lockfile`, and runs DB-gated and Python jobs.
