# M10-C — External Research Consent and Budgets

**Status:** implemented
**Date:** 2026-12-13
**Milestone:** M10-C
**Companion:** `M10-HERMES-EXTERNAL-SEARCH-TOOLS.md`

---

## 1. Consent model

### 1.1 Decision

External research is **disabled by default for every Workspace**, including all
existing Workspaces. An OWNER or ADMIN may enable it. The decision is stored
server-side and is auditable; an Agent or LLM can never grant it.

This is the smallest mechanism that satisfies the M10-A/M10-C requirements
without introducing a second permissions system:

- Existing `WorkspaceMembership` roles remain authoritative.
- `canManageWorkspaceSettings` (`packages/core/src/permissions.ts`) restricts
  changes to OWNER/ADMIN.
- The setting is Workspace-scoped, not user-scoped or conversation-scoped.
- Missing row = disabled. A disabled row is retained as explicit revocation
  context.

### 1.2 Schema

`packages/db/prisma/schema.prisma`:

```prisma
model WorkspaceAgentSettings {
  id                          String    @id @default(cuid())
  workspaceId                 String    @unique
  externalResearchEnabled     Boolean   @default(false)
  externalResearchEnabledAt   DateTime?
  externalResearchEnabledById String?
  createdAt                   DateTime  @default(now())
  updatedAt                   DateTime  @updatedAt

  workspace                 Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  externalResearchEnabledBy User?     @relation("WorkspaceExternalResearchConsentBy", fields: [externalResearchEnabledById], references: [id], onDelete: SetNull)

  @@index([externalResearchEnabledById])
}
```

Migration: `packages/db/prisma/migrations/20261213140000_m10c_external_research_consent/migration.sql`.

It also adds the audit action `AGENT_EXTERNAL_RESEARCH_CONSENT_UPDATED`.

**Compatibility:** no existing row is created or backfilled. Existing
Workspaces therefore fail closed. Deleting a Workspace cascades the settings
row; deleting the enabling user sets the actor FK to null without erasing the
current consent state.

### 1.3 Authorization and API

Route: `apps/web/app/api/settings/agent/route.ts`.

| Method | Authorization | Behavior |
|---|---|---|
| `GET` | Workspace OWNER/ADMIN | Returns `{ externalResearchEnabled, updatedAt }`; no row → `false` |
| `PUT` | Workspace OWNER/ADMIN, writable Workspace | Strict `{ externalResearchEnabled: boolean }`; upserts and audits |

The route resolves the Workspace from the signed session
(`getWorkspaceContext({ allowSessionDefault: true })`), never from a body or
query parameter. A member receives `403`. An archived Workspace cannot be
changed.

The service functions live in `apps/web/lib/agent/consent.ts`:

- `getExternalResearchConsent(db, workspaceId)`;
- `setExternalResearchConsent({ … })` — upsert + `recordAuditSafe` with
  `AGENT_EXTERNAL_RESEARCH_CONSENT_UPDATED` and `{ externalResearchEnabled }`.

### 1.4 UI

- Page: `apps/web/app/(dashboard)/settings/agent/page.tsx`.
- Form: `apps/web/components/external-research-settings-form.tsx`.
- Navigation: `apps/web/app/(dashboard)/settings/layout.tsx` adds “Agent” under
  the admin-only section.
- The form explains that queries leave the deployment, that private documents,
  notes, secrets and personal data must not be placed in a query, and that
  external results are unverified and never ResearchFlow evidence.
- Messages are present in `en`, `zh`, `fa`, `ar`, `fr` and `de`; the existing
  locale fallback fills any missing catalogue entries. Persian/Arabic remain RTL.

### 1.5 Revocation semantics

- New calls: the reservation transaction reads consent and rejects with
  `FORBIDDEN` before any external request.
- Active calls: the Tool Gateway's 500 ms watcher reads the row and aborts the
  tool signal. The M10-B client aborts its HTTP request, and the service aborts
  SearXNG or `safeFetchUrl`.
- Partial results: an aborted call is recorded `FAILED`; its result is not
  presented as a completed result. Its reserved bytes are released to zero.
- The revoked call's failure is auditable (`AGENT_TOOL_CALLED`, outcome
  `FAILURE`) and the consent change is independently audited.
- Consent revocation does not delete prior execution records, but it prevents
  new external operations.

---

## 2. Query privacy boundary

The Agent may use authorized research context to *formulate* a query, but the
initial M10-C implementation transmits only:

- the explicit `query` string (1–512 characters);
- the selected language/category/result limit;
- an opaque request id.

It never automatically copies document text, chunk text, notes, findings,
report bodies, emails, tokens or internal URLs into the external payload. The
system prompt instructs the model accordingly, and the tool schema has no field
for context documents. This is a prompt/model boundary, not a hard proof that a
model will never compose a query containing sensitive text; the Tool Gateway
cannot semantically classify arbitrary query text. Workspace administrators are
told this when enabling consent, and M10-D/M10-E should add query governance
and evaluation.

Operational logs never contain query text. The explicit query is retained in
`AgentToolCall.inputPreview` as execution provenance, subject to the existing
redaction and bounding; it is not a user-visible research artifact.

---

## 3. Budget model

### 3.1 Configuration

`apps/web/lib/agent/config.ts` adds server-only fields read from `process.env`:

| Env | Default | Range | Meaning |
|---|---|---|---|
| `AGENT_EXTERNAL_SEARCH_MAX_PER_RUN` | 6 | 1–30 | Search calls per run |
| `AGENT_EXTERNAL_FETCH_MAX_PER_RUN` | 4 | 1–20 | Fetch calls per run |
| `AGENT_EXTERNAL_MAX_RESULTS_PER_SEARCH` | 6 | 1–10 | Results requested from the service |
| `AGENT_EXTERNAL_MAX_TOTAL_BYTES` | 262,144 | 16 KiB–4 MiB | Reserved/actual external content per run |
| `AGENT_EXTERNAL_PAGE_MAX_BYTES` | 262,144 | 16 KiB–2 MiB | Per-page request cap |
| `AGENT_EXTERNAL_MAX_FETCH_TEXT_CHARS` | 12,000 | 1,000–100,000 | Model-visible text per fetch |
| `AGENT_EXTERNAL_SEARCH_TIMEOUT_MS` | 15,000 | 1–60 s | Search budget |
| `AGENT_EXTERNAL_FETCH_TIMEOUT_MS` | 20,000 | 1–60 s | Fetch budget |
| `AGENT_EXTERNAL_TOTAL_TIMEOUT_MS` | 60,000 | 5–300 s | Ceiling applied to each external operation |
| `AGENT_EXTERNAL_MAX_CONCURRENCY` | 2 | 1–8 | Simultaneous external calls per run |

The M10-B service also enforces its own result/byte/time caps; the effective
limit is the smaller of the Agent and service limits.

### 3.2 Reservation algorithm

`apps/web/lib/agent/tools/external-budget.ts` →
`reserveExternalResearchCall`:

1. Start a short PostgreSQL transaction.
2. `SELECT pg_advisory_xact_lock(hashtext(runId))` serializes reservations for
   one run across concurrent requests and app replicas.
3. Read `WorkspaceAgentSettings`; reject if consent is not true.
4. Load the existing `AgentToolCall` (idempotency key / Hermes tool-call id) and
   count other `RUNNING`/`SUCCEEDED` external calls.
5. Recheck the global tool-call ceiling.
6. Enforce search/fetch count, concurrency and
   `reservedBytes + maxResultBytes <= maxTotalBytes`.
7. Update or create the `AgentToolCall` with `status = RUNNING`,
   `authorization = ALLOWED`, and a conservative `resultBytes` reservation.
8. Commit before the network operation. The long-running call never holds a DB
   transaction or advisory lock.

After execution, the gateway replaces `resultBytes` with the actual bounded
result size. On failure it writes `resultBytes = 0`, releasing the reservation.

**Why reserve maximum bytes?** It is conservative and race-safe: an in-flight
fetch cannot be hidden from a parallel reservation. The cost is that a large
reservation may reject a call earlier than an exact byte count would; this is
preferable to overrunning the Workspace's content ceiling.

### 3.3 Retries

There is no automatic retry inside the tool or gateway. Transient provider
failures (unavailable/timeout) are returned as `UNAVAILABLE`; Hermes may decide
to issue another tool call, which consumes the same budgets. Permanent failures
(consent, validation, identity fields, SSRF, unsupported content) are not
retried. This avoids hidden cost and makes budget consumption explicit.

### 3.4 Cancellation and budget release

- Run cancellation or consent revocation aborts the operation and releases the
  reservation.
- A gateway timeout aborts the controller and is recorded as a failure.
- A process crash mid-call leaves the row `RUNNING` with its reservation; the
  run is paused/stale and the conservative reservation remains. This fails
  closed rather than allowing a retry to bypass the ceiling.

---

## 4. Audit

| Event | When | Content |
|---|---|---|
| `AGENT_EXTERNAL_RESEARCH_CONSENT_UPDATED` | OWNER/ADMIN enables/revokes | Workspace, actor, `{ externalResearchEnabled }` |
| `AGENT_TOOL_CALLED` | External search/fetch success or failure | Tool, run id, result bytes, latency, error code |
| `AGENT_TOOL_DENIED` | Consent/budget/identity/schema denial | Tool, reason (e.g. `consent_required`), run id |

No page text, query text, token, upstream body or hidden reasoning is written to
AuditEvent or Activity. External research is Agent execution, not human time
tracking.

---

## 5. Tests

`apps/web/lib/agent/m10c-external-research.db.test.ts` covers:

- missing consent → `FORBIDDEN`, `DENIED` tool-call row, reason
  `consent_required`, zero service calls;
- successful search with Bearer service auth and untrusted labels;
- Persian query/language pass-through;
- identity-field and unsupported-category rejection before any service call;
- fetch text truncation and content hash;
- provider failure, service auth failure and blocked target mapping;
- per-run search limit under repeated calls;
- total-byte reservation across calls;
- concurrency ceiling with two parallel calls;
- run cancellation aborting the real service request and releasing bytes;
- consent revocation aborting an active call;
- caller-disconnect signal propagation;
- fail-closed when the deployment client is not configured;
- no `AgentEvidence`/`AgentArtifact` promotion and no page text in audit rows.

`apps/web/app/api/settings/agent/route.test.ts` covers 401, 403, default false,
owner enable, strict validation and archived Workspace rejection.

---

## 6. Product decisions still required

M10-C chooses the conservative per-Workspace model. The following remain
product decisions for M10-D/M10-F:

1. Should consent be per-user or per-conversation in addition to per-Workspace?
2. Should enabling require a second confirmation showing the third-party
   providers and retention policy?
3. Should the Workspace be able to select a paid search provider instead of
   SearXNG?
4. What query categories/content must be blocked before transmission?
5. What is the retention policy for `AgentToolCall.inputPreview` queries?
6. Who owns the external-search cost and provider quota?
