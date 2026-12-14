# ResearchFlow — Production Readiness Remediation Plan

**Repository:** `https://github.com/mehdiFeghhi/ResearchFlow`  
**Audited commit:** `0c620a20b5880386612318de75265375541448c3` (`main`)  
**Audit date:** 2026-12-13  
**Companion report:** [`PRODUCTION-READINESS-AUDIT.md`](./PRODUCTION-READINESS-AUDIT.md)  
**Release category after this plan's P0 items:** Private Beta Ready  
**Current release category:** Internal Testing Ready

This plan converts the audit findings into ordered, verifiable work. Every task has an
owner role (the repository currently has one maintainer, so "Owner" means the maintainer
until other roles exist) and acceptance criteria that can be checked without reading the
audit narrative. Nothing in this plan authorizes a production migration, a production
deploy, or a change to production data.

Priority meanings:

- **P0 — Release blocker.** Must be closed before any user outside the maintainer's own
  controlled test environment can access a deployment.
- **P1 — Required before broader production use.** Must be closed before a limited
  production rollout beyond a small invited beta cohort, or explicitly risk-accepted in
  writing by the owner.
- **P2 — Important improvement.** Should be scheduled; does not block a controlled beta.
- **P3 — Post-release improvement.** Documentation, polish, and long-term hardening.

---

## P0 — Release blockers

### P0-01 — Prove a deployable artifact on a disposable host

**Finding:** DEP-01 (Containers/Deployment: NOT VERIFIED).  
**Why blocking:** No container image, Compose stack, systemd unit set, or Vercel
deployment has been built or run from this commit in the audit environment. A green
Next.js build is not evidence that the shipped artifact starts, migrates, serves, and
survives a restart.

**Work:**

1. On a disposable host with Docker Engine (or Podman) available, build
   `researchflow-app:1.0.0` from the repository `Dockerfile` with no cache.
2. Bring up the production Compose data plane (PostgreSQL, MinIO, Qdrant; embedding and
   SearXNG only if those features are in scope) and the application plane with
   `AGENT_ENABLED=false`.
3. Run the one-shot `migrate` service and confirm the app starts only after the database
   is healthy.
4. Exercise: first-run bootstrap, login, workspace creation, PDF upload → extraction →
   chunking, private PDF range delivery, and a restart with the same named volumes.
5. Record image digests, container UIDs, effective capabilities, health-check results,
   and the exact commands in `docs/audits/` or the deployment record.

**Acceptance criteria:**

- `docker build` exits 0; `docker compose -f docker-compose.prod.yml up -d` reaches all
  required health checks `healthy`.
- `/api/health` returns HTTP 200 with `status: "ok"` from inside the app container.
- A PDF uploaded through the UI is stored in MinIO, extracted by the worker, and remains
  readable after `docker compose restart app worker`.
- `docker inspect` shows the app/worker/migrate containers running as UID 1001 with
  `CapDrop: [ALL]` and `no-new-privileges`.
- The app container stops within the configured 40 s grace period without orphaning a
  database connection or a half-written audit spool.
- The exact image digest(s) and the Compose run log are committed under `docs/audits/`.

**Fallback if containers are out of scope:** prove the Vercel path end-to-end (build,
install, cron authentication, health, upload) and record that the Agent and Document
Intelligence structured path are explicitly unsupported there. The same acceptance
evidence is required for whichever path is declared supported.

---

### P0-02 — Execute the Playwright smoke suite on a seeded stack

**Finding:** FE-01 (Frontend: NOT VERIFIED).  
**Why blocking:** 53 specs exist, but none was executed. The product's core workflows
have unit/DB coverage, not browser coverage.

**Work:**

1. Install Chromium with
   `pnpm --filter @paper-viewer/web exec playwright install chromium`.
2. Seed a disposable stack with the fixture data the specs expect (see
   `apps/web/tests/fixtures` and the opt-in environment variables in the specs).
3. Run a smoke subset first: `auth.spec.ts`, `workspace-isolation.spec.ts`,
   `library-lifecycle.spec.ts`, `annotations.spec.ts`, `research-tasks.spec.ts`,
   `activity-journal.spec.ts`, `journey.spec.ts`, `search-workflow.spec.ts`, and
   `agent-approvals-m9d.spec.ts`.
4. Add a CI job (or a required manual gate) that runs the smoke subset against a seeded
   disposable database and object store.

**Acceptance criteria:**

- The smoke subset passes with zero failures on the audited commit.
- The run log and the exact commit SHA are recorded in `docs/audits/`.
- A failing smoke test blocks the release checklist; it is not waived by unit-test
  success.
- The 5 opt-in specs (`agent-runtime`, `agent-research`, `agent-research-ui`,
  `agent-m9b3-runtime`, `private-pdf-workflow`) are either run with their required
  infrastructure or explicitly marked NOT VERIFIED in the release record.

---

### P0-03 — Enforce GitHub repository security controls

**Finding:** CICD-01 (CI/CD and repository security: FAIL).  
**Why blocking:** `main` has no ruleset or required checks, private vulnerability
reporting is verified disabled, and secret scanning, push protection, Dependabot alerts,
and CodeQL could not be verified. CI is therefore advisory, not merge-enforced.

**Work (repository owner, GitHub UI or an authenticated admin token):**

1. Apply a ruleset to `main`:
   - require a pull request before merging;
   - require at least 1 approving review (or the documented single-maintainer exception);
   - require conversation resolution;
   - require the four CI checks: `Static checks and standard tests`,
     `PostgreSQL migrations and DB-gated tests`, `Production build`, and
     `Python service contract tests`;
   - block force-push and deletion;
   - include administrators.
2. Enable secret scanning and push protection.
3. Enable Dependabot alerts and security updates. If a version-update config is added,
   it must restrict major upgrades until reviewed (the earlier trial opened seven
   unreviewed major PRs and was removed).
4. Enable CodeQL code scanning for JavaScript/TypeScript and Python.
5. Enable private vulnerability reporting so `SECURITY.md` step 1 is true.
6. Add `CODEOWNERS` for security-sensitive paths (auth, agent, Prisma, workflows,
   deployment).

**Acceptance criteria:**

- An unauthenticated or non-admin push to `main` is rejected.
- A pull request with a failing required check cannot merge.
- `GET /repos/{owner}/{repo}/rulesets` returns a ruleset that targets `refs/heads/main`
  and includes the required checks.
- Secret scanning, push protection, Dependabot alerts, CodeQL, and private vulnerability
  reporting all read back as enabled with an authenticated admin token.
- The settings are recorded with a date and the API responses in `docs/audits/`.

---

### P0-04 — Validate live retrieval and, if in scope, the live Agent runtime

**Findings:** AGT-01, RET-01 (Agent runtime and Retrieval: NOT VERIFIED).  
**Why blocking:** Unit and DB tests use fakes. No live Hermes model call, OCI sandbox,
BGE-M3 embedding, Qdrant query, or SearXNG search was executed. Prompt-injection
resilience and retrieval quality are therefore unmeasured.

**Work:**

1. On a disposable host, start Qdrant and the BGE-M3 embedding service with a pinned model
   revision. Run `m9b6-reindex.ts --dry-run`, then a real reindex against a disposable
   database.
2. Run the retrieval acceptance check: `mode: hybrid`, non-zero dense candidates and
   validated hits, canonical citation revalidation, and a denied cross-workspace query.
3. If the Agent is part of the release scope, run the host-native OCI/systemd path:
   one real `SUCCEEDED` run with canonical citations, a cancellation to `CANCELLED`, a
   killed worker to `PAUSED`, and a two-user isolation check.
4. Run a documented prompt-injection probe: place hostile instructions in an external
   page, confirm they remain untrusted, cannot become canonical evidence, and cannot
   trigger a sensitive action without approval.

**Acceptance criteria:**

- Reindex completes and Qdrant point count equals the canonical embedding count for the
  disposable workspace.
- The retrieval check returns `mode: hybrid` with dense coverage `full` (or `partial`
  with a written reason) and every citation resolves to a current canonical chunk.
- A cross-workspace retrieval request returns 404/403.
- The Agent run evidence (run id, terminal status, citation ids) is recorded; if the Agent
  is out of scope, the release record says so explicitly.
- The injection probe result is recorded; a failure is a release blocker, not a note.

---

### P0-05 — Reject placeholder secrets and authenticate the embedding service

**Findings:** SEC-05, SEC-06 (Security: Medium).  
**Why blocking:** `AUTH_SECRET`, MinIO root credentials, and S3 keys in `.env.example`
pass validation unchanged. A copy-paste deployment can start with a public, known session
signing key and `minioadmin` object-store credentials. The Compose embedding service
starts with authentication disabled.

**Work:**

1. At startup, reject known placeholder values for `AUTH_SECRET`, `INGEST_API_KEY`,
   `MINIO_ROOT_PASSWORD`, `S3_SECRET_ACCESS_KEY`, and any `CHANGE_ME*` value.
2. Require `EMBEDDING_SERVICE_API_KEY` when the embedding service is enabled, set it in
   `docker-compose.prod.yml`, and make the Python service refuse to start without it in
   production mode.
3. Create a scoped MinIO service account for the app instead of using root credentials.
4. Raise `AUTH_SECRET` minimum length to the documented 32 bytes and keep a separate
   `AGENT_INTERNAL_SECRET` (do not silently fall back to `AUTH_SECRET`).

**Acceptance criteria:**

- Starting the app with any documented placeholder secret fails fast with an actionable
  error and does not serve traffic.
- A production Compose start with `EMBEDDING_SERVICE_API_KEY` unset fails the embedding
  health check or the service startup.
- An unauthenticated `POST /v1/embeddings` to the embedding service returns 401.
- The app uses a non-root MinIO credential that can access only the configured bucket.
- Unit tests cover each rejected placeholder.

---

### P0-06 — Bound request bodies and constrained collections

**Finding:** SEC-03 (Security: Medium).  
**Why blocking:** The resolved runtime `zod` is `3.25.76`, affected by
GHSA-mrhx-c7xc-m3w5 (`< 4.6.6`). The app has unbounded array schemas
(`annotations.position.rects`, ingest `authors`/`keywords`) and no application-level
request-body cap. A local reproduction of the library behavior produced 600,000 issue
objects and ~200 MB heap from 100,000 empty objects.

**Work:**

1. Add `.max()` to every unbounded array reachable from a request body, starting with
   `apps/web/app/api/papers/[paperId]/annotations/route.ts` and
   `apps/web/app/api/papers/ingest/route.ts`.
2. Add a shared request-body reader that enforces a byte cap for every `request.json()`
   route (and a smaller cap for agent/internal routes).
3. Configure the reverse proxy / platform body limit (for example
   `client_max_body_size`) to a value consistent with `MAX_PDF_UPLOAD_MB`.
4. Plan the Zod 4 migration (v3 has no patched release for this advisory) and re-run the
   full suite. The array/body caps are the immediate mitigation; the migration is the
   durable fix.

**Acceptance criteria:**

- Every `z.array(...)` in non-test application code has a `.max()` bound or a written
  justification.
- A request body above the configured cap is rejected with HTTP 413 before JSON parsing.
- The reproduction no longer allocates unbounded issues: validating the maximum permitted
  array size completes within a documented memory bound.
- `pnpm audit` no longer reports the `zod` advisory, or the release record documents the
  Zod 4 migration as complete with a new audit result.

---

### P0-07 — Add authentication rate limiting and lockout

**Finding:** SEC-01 (Security: Medium).  
**Why blocking:** Login, forgot-password, reset-password, and bootstrap have no rate
limiting or lockout. `bcryptjs` at cost 12 is CPU-expensive and runs on the Node event
loop; an unauthenticated flood can degrade the whole process. Login also skips the bcrypt
comparison for unknown accounts, creating a timing oracle.

**Work:**

1. Add per-IP and per-account rate limits to login, forgot-password, reset-password, and
   bootstrap, at the edge/WAF and in the app (the app limit must work when no proxy is
   present).
2. Add a short, bounded lockout/backoff after repeated failures without creating a
   permanent denial-of-service vector for a known account.
3. Perform a dummy bcrypt comparison when the user does not exist so the response timing
   is comparable.
4. Log and audit rate-limit denials.

**Acceptance criteria:**

- Exceeding the configured login attempts returns HTTP 429 with `Retry-After` and does not
  reveal whether the account exists.
- The unknown-account and wrong-password paths have comparable timing in a measured test.
- A forgot-password flood does not send more than the configured number of emails per
  address per window.
- Rate-limit denials appear in the audit log.

---

## P1 — Required before broader production use

### P1-01 — Add server-side session revocation

**Finding:** SEC-02. Sessions are HMAC envelopes with a 30-day expiry, but a password
change or reset does not revoke other sessions, and tokens without an `exp` claim remain
valid indefinitely. **Work:** add a per-user session version/epoch checked on every
request, increment it on password change/reset and on an explicit "sign out everywhere"
action, and reject legacy tokens without an expiry after a cutover date. **Acceptance:** a
password change invalidates every other session within one request; a token minted before
the change returns 401; the cutover behaviour is covered by tests.

### P1-02 — Add a Content-Security-Policy and baseline security headers

**Finding:** SEC-04. `next.config.mjs` sets no `headers()`. **Work:** add CSP,
`Strict-Transport-Security`, `X-Content-Type-Options`, `X-Frame-Options`/`frame-ancestors`,
`Referrer-Policy`, and a Permissions-Policy. Allow the PDF worker/blob origins the viewer
actually needs. **Acceptance:** response headers are present in a production build; the
PDF viewer, annotations, and external markdown images still work; `next build` passes.

### P1-03 — Add production alerting, metrics, and dependency health checks

**Finding:** OBS-01. There is no metrics/tracing SDK, no alerting, no error tracker, and
`/api/health` does not check Qdrant, MinIO, the embedding service, the worker, or the
queue. **Work:** export Prometheus or OTel metrics for request latency/errors, DB pool,
worker queue depth, agent run states, and audit-spool backlog; add alert rules for
5xx rate, DB down, queue age, stuck runs, and backup staleness; extend readiness to the
dependencies that the release actually uses; wire the audit-spool drain and backup to a
timer with a freshness alert. **Acceptance:** a disposable stack emits metrics and a
simulated DB/queue failure produces an alert within the documented window; the release
record includes the alert rules.

### P1-04 — Schedule and monitor backups

**Finding:** OBS-01 / DEP-02. `backup.sh` and `restore-verify.sh` exist, but no `.timer`
or scheduler is committed and nothing checks backup freshness. **Work:** commit systemd
timer units (or a documented cron) for backup and for a periodic restore verification;
add a freshness check to `healthcheck.py`/alerting. **Acceptance:** a backup runs on
schedule on the target host; a deliberately missed backup raises an alert; a restore drill
passes and writes `restore-report.json`.

### P1-05 — Serialize approval execution

**Finding:** AGT-02. Two concurrent `APPROVE` decisions can both pass the `APPROVED` check
and execute the canonical action twice. **Work:** claim the artifact with a conditional
`updateMany` from `APPROVED`/`PROPOSED` to an `EXECUTING` state (or use a row lock), and
make the domain operation idempotent. **Acceptance:** a concurrency test with two
simultaneous approvals produces exactly one canonical mutation and one executed artifact;
the second request returns the replayed result.

### P1-06 — Escape or fence external untrusted content structurally

**Finding:** AGT-03. The delimiters are plain text and are not escaped, so hostile content
can include the closing marker or imitate system framing. **Work:** escape the delimiter
sequence inside content, or pass external text as structured data with an explicit
untrusted role rather than interpolated prose; keep the canonical-evidence rejection.
**Acceptance:** a page containing the closing delimiter and fake tool/system text cannot
break the boundary in a recorded probe; external content still cannot create a citation.

### P1-07 — Address the highest-impact scalability risks

**Finding:** PERF-01. The library dedupe scan is O(library size) under advisory locks,
extraction persistence is N+1, agent SSE polls every second per tab, and the background
worker has two slots with no `SKIP LOCKED` or tenant fairness. **Work:** replace the
dedupe scan with indexed normalized keys; batch extraction writes; push agent events
instead of polling; use `FOR UPDATE SKIP LOCKED` claims and per-type concurrency.
**Acceptance:** a seeded large-library benchmark documents the improvement; concurrent
uploads in one workspace do not serialize on a full scan; extraction query count per page
is bounded; two workers never claim the same task.

### P1-08 — Fix external-search and Qdrant defense-in-depth gaps

**Finding:** RET-01 / SEC-05. The external-search service rate limit is global; a holder
of the internal token bypasses per-run consent/budgets. Qdrant point deletion is by id
only, with no workspace filter in the delete request. **Work:** add per-workspace/per-run
limits at the service, scope deletes to the workspace payload filter, and record the
internal-token rotation procedure. **Acceptance:** a token holder cannot exceed the
service limit; a delete request for a point outside the workspace is a no-op; tests cover
both.

### P1-09 — Pin and scan the application image

**Finding:** DEP-02. The Dockerfile is single-stage and ships dev dependencies and source;
base images are tag-only; no app-image SBOM or scan exists. **Work:** split build/runtime
stages or prune safely (keeping the Prisma CLI/tsx needed by migrate/worker roles), pin
base images by digest, generate an SBOM, and run Trivy/Grype in CI. **Acceptance:** the
final image contains no dev-only test tooling that is not required at runtime; the base
digests are pinned; the SBOM and scan report are attached to the release; the scan has no
unaccepted critical/high finding.

---

## P2 — Important improvements

### P2-01 — Resolve the dual API-generation / workspace-context ambiguity

**Finding:** FE-02. Legacy routes use the session-default workspace; `/w/{id}` routes use
the URL workspace. Deep-linking to another workspace without switching can make legacy
components act on the previous default. **Work:** migrate the remaining legacy pages and
components to `/api/w/{id}` or make the layout synchronize the default on navigation and
show the active workspace on every legacy page. **Acceptance:** a browser test deep-links
to `/w/B` and confirms every mutation targets B, or the legacy pages are removed.

### P2-02 — Complete localization and RTL

**Finding:** FE-03. Only `en` and `zh` have all 52 namespaces; `fa` has 6 and `ar`/`fr`/`de`
have 3. 128 physical-direction classes remain. **Work:** either complete the translations
or reduce the advertised locale list to the fully supported set; replace physical
direction utilities with logical ones. **Acceptance:** every advertised locale has all
namespaces or is marked beta; an RTL browser pass shows no clipped or reversed controls.

### P2-03 — Add root error and not-found boundaries

**Finding:** FE-04. There is no `app/error.tsx`, `app/global-error.tsx`, or
`app/not-found.tsx`; several route boundaries hard-code English. **Work:** add localized
root boundaries and loading states. **Acceptance:** a forced render error shows a branded,
localized recovery page; a 404 shows the branded not-found page.

### P2-04 — Reduce documentation and deployment-guide drift

**Finding:** DOC-01. `docs/DEPLOYMENT.md` mixes legacy and current instructions; localized
Chinese docs are historical; machine-specific paths remain in old audit reports.
**Work:** split current vs historical deployment guides, re-translate or archive localized
docs, and scrub `/home/mehd` paths from active documentation. **Acceptance:** a link/claim
check passes; no active guide contains a machine-specific path; the README points to the
current guide only.

### P2-05 — Harden worker lifecycle and dead-letter handling

**Finding:** OBS-01 / PERF-01. Terminal failures have no dead-letter queue or operator
surface. **Work:** add a DLQ view/table, a retry-exhaustion alert, and a documented
requeue procedure. **Acceptance:** an exhausted job is visible without a database query
and can be requeued by an operator with an audit record.

### P2-06 — Add a secret scanner to CI

**Finding:** SEC-06. No gitleaks/trufflehog job exists. **Work:** add a pinned secret scan
on pull requests and pushes. **Acceptance:** a seeded fake credential in a test branch is
detected and blocks the check; the scan has no unaccepted findings on `main`.

---

## P3 — Post-release improvements

### P3-01 — Consolidate the session and agent HMAC secrets

Use distinct keys with explicit key ids and rotation, rather than allowing the agent
internal secret to fall back to `AUTH_SECRET`.

### P3-02 — Add semantic DLP and candidate-handle binding for external research

Bind external candidates to opaque handles and add a semantic data-loss-prevention pass
before egress, beyond the current credential-shape check.

### P3-03 — Add backup/restore drills to the release cadence

Make the restore drill a recurring, recorded exercise, not a one-time checklist item.

### P3-04 — Revisit Playwright coverage for agent and private-PDF opt-in specs

Run the gated specs on a nightly schedule with the required infrastructure and publish
the results.

### P3-05 — Add performance budgets and benchmarks

Formalize the large-library, extraction, and SSE benchmarks from P1-07 as repeatable
budgets in CI.

---

## Release gate summary

| Gate | Current | Required for Private Beta |
|---|---|---|
| Container/deployment artifact executed | NOT VERIFIED | P0-01 |
| Playwright smoke green | NOT VERIFIED | P0-02 |
| `main` protected + required checks | FAIL | P0-03 |
| Live retrieval (and Agent if in scope) | NOT VERIFIED | P0-04 |
| Placeholder secrets rejected; embedding auth | FAIL | P0-05 |
| Body/array bounds / Zod advisory | FAIL | P0-06 |
| Auth rate limiting | FAIL | P0-07 |
| Session revocation | FAIL | P1-01 (may be risk-accepted for a closed beta) |
| CSP/security headers | FAIL | P1-02 (may be risk-accepted for a closed beta) |
| Alerting + backup monitoring | FAIL | P1-03/P1-04 (may be risk-accepted for a closed beta) |

The owner may explicitly risk-accept a P1 item for a closed, invited beta, but the
acceptance must name the item, the compensating control, the expiry date, and the person
who accepted it. P0 items are not waivable for a release that any external user can reach.
