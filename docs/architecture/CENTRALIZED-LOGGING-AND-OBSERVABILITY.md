# Centralized Logging, Observability & Audit Infrastructure

**Status:** Observability v1 implemented (2026-12-03)  
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`  
**Branch:** `feat/llm-api-key-encryption`  
**Baseline HEAD:** `c04eccd01e73af0bb7373f029dc62e6912795c57`

This document describes the implemented logging foundation and the parts that
remain future work. It is deliberately explicit about the difference between
**operational logs** and **audit events**, because they have different trust,
retention and access requirements.

---

## 1. Architecture overview

ResearchFlow is a Next.js modular monolith (`apps/web`) plus an independent
worker process sharing the same codebase, PostgreSQL, and private object storage.
Observability v1 follows the same shape: one canonical logging contract, two
delivery paths, no new runtime service required for a small self-hosted install.

```mermaid
flowchart LR
  subgraph App["app process (Next.js)"]
    H["HTTP route wrapper<br/>requestId / traceId / spanId"]
    SVC["Domain services<br/>storage · extraction · LLM · auth · authz"]
    LOG["Canonical logger<br/>schema · levels · redaction"]
    AUD["AuditEvent writer<br/>outcome · event · correlation"]
  end

  subgraph Worker["worker process"]
    WK["Task worker<br/>jobId correlation"]
    WLOG["Canonical logger"]
  end

  subgraph Persist["Persistence"]
    OUT["stdout / stderr<br/>JSON records"]
    FILE["Durable JSONL files<br/>daily + size rotation"]
    PG[("PostgreSQL<br/>append-only AuditEvent")]
    SPOOL["Fsynced audit spool<br/>failure fallback"]
  end

  H --> LOG
  SVC --> LOG
  SVC --> AUD
  WK --> WLOG
  LOG --> OUT
  LOG --> FILE
  WLOG --> OUT
  WLOG --> FILE
  AUD --> PG
  AUD -. "insert fails" .-> SPOOL
  SPOOL -. "pnpm audit:spool:drain" .-> PG
```

### Selected architecture

**Hybrid: structured stdout/stderr + optional durable JSONL + PostgreSQL audit +
local audit spool.**

- Every process writes the same canonical JSON record to stdout/stderr. This is
  the 12-factor default and works with Docker's log driver, journald, Loki,
  Fluent Bit or an OpenTelemetry collector without changing application code.
- When `LOG_DIR` is configured (the production Compose stack mounts
  `/app/logs`), the process also appends to durable daily JSONL files. Files are
  per-process, size-rotated, and pruned by category-specific retention.
- Important business/security actions are written to the existing append-only
  PostgreSQL `AuditEvent` table, not to the operational file stream.
- If PostgreSQL cannot accept an audit row, the complete payload is fsynced to a
  local spool before the caller is told delivery failed. `pnpm audit:spool:drain`
  replays it.

### Why not store every operational log in PostgreSQL?

Operational logs are high-volume and write-heavy. Putting them in the canonical
application database would:

- add write amplification and vacuum/index pressure to the source of truth;
- couple ordinary business latency to logging volume;
- make retention an application-table problem;
- risk filling the same disk/backup set that holds domain data.

PostgreSQL is used only for the low-volume, high-value audit trail.

### Why not add Loki/OpenSearch/OpenTelemetry now?

The initial deployment is a small self-hosted Compose stack. Adding a collector
stack would increase operational surface without a current query need. The
canonical record is JSON with W3C-compatible trace identifiers, so those systems
can be added later as collectors/scrapers without changing call sites. Full
OpenTelemetry SDK spans are intentionally deferred (see §15).

---

## 2. Logging taxonomy

Categories are stable strings; a record has exactly one category and one
subsystem.

| Category | Purpose | Typical subsystem |
|---|---|---|
| `APPLICATION` | startup, shutdown, config validation, fatal exceptions | `SYSTEM` |
| `HTTP_API` | inbound request lifecycle, status, duration, validation | `API` |
| `AUTHENTICATION` | login/logout, session/token validation | `AUTH` |
| `AUTHORIZATION_SECURITY` | permission denials, workspace isolation, audit viewing | `AUTHORIZATION`, `AUDIT` |
| `USER_ACTIVITY_AUDIT` | audit catalog and audit delivery | `AUDIT` |
| `DATABASE` | connectivity, query errors, slow queries | `DATABASE` |
| `FILE_STORAGE` | upload/download/delete, configuration, verification | `PDF_STORAGE`, `OBJECT_STORAGE` |
| `DOCUMENT_INGESTION` | source validation, download, PDF validation, persistence | `INGESTION` |
| `DOCUMENT_EXTRACTION` | parser selection, extraction result, OCR signal | `EXTRACTION` |
| `AI_AND_LLM` | provider/model selection, request lifecycle, retries, token usage | `LLM` |
| `TASKS_AND_BACKGROUND_JOBS` | job create/start/complete/fail/retry/cancel | `WORKER` |
| `EXTERNAL_INTEGRATIONS` | outbound HTTP, email, Feishu, catalog feeds | `INTEGRATIONS` |
| `PERFORMANCE_AND_HEALTH` | slow requests/operations, health probes | `API`, `SYSTEM` |

### Event catalog (implemented)

Event identifiers are constants in `apps/web/lib/logging/types.ts`
(`LOG_EVENTS`). They are additive and never renamed.

| Area | Events |
|---|---|
| Application | `APPLICATION_STARTED`, `APPLICATION_STOPPING`, `APPLICATION_CONFIGURATION_INVALID`, `APPLICATION_UNEXPECTED_EXCEPTION`, `APPLICATION_UNHANDLED_REJECTION`, `APPLICATION_LOGGING_SINK_DEGRADED` |
| HTTP | `HTTP_REQUEST_STARTED`, `HTTP_REQUEST_COMPLETED`, `HTTP_REQUEST_FAILED`, `HTTP_VALIDATION_FAILED`, `HTTP_RATE_LIMITED` |
| Auth | `AUTH_LOGIN_SUCCEEDED`, `AUTH_LOGIN_FAILED`, `AUTH_LOGOUT`, `AUTH_SESSION_CREATED`, `AUTH_TOKEN_INVALID`, `AUTH_PROVIDER_FAILED` |
| Security | `AUTHZ_ACCESS_DENIED`, `AUTHZ_REPEATED_DENIAL`, `AUTHZ_PERMISSION_CHANGED`, `AUDIT_LOG_VIEWED` |
| Audit delivery | `AUDIT_EVENT_WRITTEN`, `AUDIT_EVENT_WRITE_FAILED`, `AUDIT_EVENT_SPOOLED`, `AUDIT_SPOOL_DRAINED`, `AUDIT_SPOOL_DRAIN_FAILED` |
| Database | `DB_CONNECTION_FAILED`, `DB_QUERY_FAILED`, `DB_SLOW_QUERY`, `DB_TRANSACTION_FAILED`, `DB_CONSTRAINT_VIOLATION` |
| Storage | `STORAGE_UPLOAD_STARTED/COMPLETED/FAILED`, `STORAGE_DOWNLOAD_COMPLETED/FAILED`, `STORAGE_OBJECT_DELETED`, `STORAGE_CONFIGURATION_MISSING`, `STORAGE_CONNECTIVITY_FAILED`, `STORAGE_METADATA_PERSISTENCE_FAILED`, `PRIVATE_PDF_STORAGE_FAILED` |
| Ingestion | `INGESTION_STARTED`, `INGESTION_SOURCE_VALIDATED`, `INGESTION_DOWNLOAD_COMPLETED`, `INGESTION_PDF_VALIDATED`, `INGESTION_STORAGE_PERSISTED`, `INGESTION_COMPLETED`, `INGESTION_FAILED` |
| Extraction | `EXTRACTION_STARTED`, `EXTRACTION_COMPLETED`, `EXTRACTION_PARSER_SELECTED`, `EXTRACTION_OCR_REQUIRED`, `EXTRACTION_FAILED`; T3-2 lifecycle: `EXTRACTION_RUN_CREATED`, `EXTRACTION_ACTIVATED`, `DOCUMENT_VERSION_ACTIVATED`; T3-3 chunk lifecycle: `CHUNK_SET_CREATED`, `CHUNK_SET_READY`, `CHUNK_SET_FAILED`, `CHUNK_SET_ACTIVATED` |
| AI/LLM | `LLM_PROVIDER_SELECTED`, `LLM_MODEL_SELECTED`, `LLM_REQUEST_STARTED/COMPLETED/FAILED`, `LLM_RATE_LIMITED`, `LLM_RETRY`, `LLM_TIMEOUT`, `LLM_TOOL_INVOKED`, `LLM_OUTPUT_VALIDATION_FAILED` |
| Jobs | `JOB_CREATED`, `JOB_STARTED`, `JOB_COMPLETED`, `JOB_FAILED`, `JOB_RETRIED`, `JOB_CANCELLED`, `JOB_TIMEOUT` |
| Integrations | `INTEGRATION_REQUEST_STARTED/COMPLETED/FAILED`, `INTEGRATION_TIMEOUT`, `INTEGRATION_RATE_LIMITED`, `INTEGRATION_BLOCKED_REQUEST`, `INTEGRATION_CONFIGURATION_FAILED` |
| Health/performance | `HEALTH_CHECK_COMPLETED`, `PERFORMANCE_SLOW_OPERATION` |

---

## 3. Canonical event schema

Implemented in `apps/web/lib/logging/types.ts`, built by
`buildLogRecord()` in `apps/web/lib/logging/logger.ts`.

```json
{
  "timestamp": "2026-12-03T20:30:00.000Z",
  "level": "ERROR",
  "category": "FILE_STORAGE",
  "subsystem": "PDF_STORAGE",
  "event": "PRIVATE_PDF_STORAGE_FAILED",
  "message": "Private PDF storage operation failed",
  "environment": "production",
  "service": "researchflow-api",
  "version": "1.2.3",
  "outcome": "FAILURE",
  "requestId": "req_...",
  "traceId": "trace_...",
  "spanId": "span_...",
  "jobId": "job_...",
  "userId": "...",
  "workspaceId": "...",
  "resourceType": "Paper",
  "resourceId": "...",
  "operation": "storePrivatePdf",
  "durationMs": 1240,
  "error": {
    "code": "STORAGE_BACKEND_UNAVAILABLE",
    "type": "StorageConfigurationError",
    "category": "INFRASTRUCTURE",
    "message": "safe, redacted message",
    "retryable": "UNKNOWN"
  },
  "metadata": { "backend": "s3", "byteLength": 1660578 }
}
```

### Field rules

| Field | Rule |
|---|---|
| `timestamp` | ISO-8601 UTC with milliseconds (`Date.toISOString()`). |
| `level` | `DEBUG`, `INFO`, `WARN`, `ERROR`, `CRITICAL`. |
| `category` | One of the taxonomy values above. |
| `subsystem` | One of `LOG_SUBSYSTEMS`; identifies the component. |
| `event` | Stable identifier from `LOG_EVENTS`; never a free-form phrase. |
| `message` | Short human-readable, already redacted. |
| `environment` | `NODE_ENV` (or `development`). |
| `service` | `LOG_SERVICE_NAME`, default `researchflow-web`; worker uses `researchflow-worker`. |
| `version` | `APP_VERSION`/package version, default `dev`. |
| `outcome` | `SUCCESS`, `FAILURE`, `DENIED`, `PARTIAL`, `UNKNOWN`; inferred from `error` when omitted. |
| `requestId`/`traceId`/`spanId` | Propagated via `AsyncLocalStorage` and W3C `traceparent`. |
| `jobId` | Background job correlation; worker promotes `taskId` to `jobId`. |
| `userId`/`workspaceId` | Identity/tenant scope; never inferred from client input. |
| `resourceType`/`resourceId` | Affected domain object (`Paper`, `BackgroundTask`, `Workspace`, …). |
| `operation` | Stable operation name within the subsystem. |
| `durationMs` | Non-negative integer milliseconds. |
| `error` | Structured, redacted; stack only when `LOG_INCLUDE_STACKS=true`. |
| `metadata` | Typed, bounded, centrally redacted object. No arbitrary content. |

Unknown/metadata fields are bounded: max depth 6, 50 keys per object, 25 array
items, 1,000 characters per string.

---

## 4. Operational logs vs audit events

| | Operational logs | Audit events |
|---|---|---|
| Purpose | debugging, errors, performance, health | accountability, security investigation, business reconstruction |
| Store | stdout/stderr + optional JSONL files | PostgreSQL `AuditEvent` (append-only) |
| Volume | high | low |
| Mutability | retention-pruned | append-only; DB triggers block UPDATE/DELETE/TRUNCATE |
| Identity | correlation ids, optional user | actor snapshot + workspace snapshot + target + outcome |
| Access | operator/infrastructure only; no application endpoint in v1 | OWNER-only workspace route `/api/w/[workspaceId]/audit`; viewing is itself audited |
| Retention | 14 days operational, 90 days security stream | indefinite by default (documented 24-month policy; no purge job) |
| Failure | never blocks a business operation; sink degrades to stdout | transactional writes fail the transaction; non-transactional writes spool + throw |

Audit events are **not** a subset of operational logs and operational logs are
**not** an audit trail. The Activity Feed (`Activity`) remains a mutable,
member-visible product feed and is not an audit record.

### Audit event catalog

`AuditAction` remains the primary indexed action. `AuditEvent.event` carries the
stable catalog identifier (defaults to the action name). `outcome` records
`SUCCESS`/`FAILURE`/`DENIED` at insert time.

Implemented audit coverage includes workspace lifecycle, membership/role changes,
invitations, ownership transfer, Library metadata/scope/lifecycle/reference
operations, content publication/sharing, and a new `PAPER_INGESTED` event for
both local upload and URL ingestion. Reserved catalog values for topics, research
tasks and deliverables are added so later instrumentation does not require
another schema change.

### Delivery guarantee

1. **Transactional audit** (`recordAuditInTransaction` / existing service
   writers): the audit insert shares the business transaction. If it fails, the
   business mutation rolls back. No committed change without its audit row.
2. **Non-transactional audit** (`recordAudit`): up to three attempts, then the
   complete payload is fsynced to `AUDIT_SPOOL_DIR`. The caller receives
   `AuditDeliveryError` with `spooled: true`.
3. **Best-effort business wrapper** (`recordAuditSafe`): used after an operation
   that is already durable. The audit failure is logged, the event is spooled,
   and the business response is not failed.
4. **Replay**: `pnpm audit:spool:drain` inserts spooled events and removes only
   the successful ones. Delivery is **at-least-once**; an ambiguous commit can
   replay one row. This is documented and preferred over silent loss.

---

## 5. Persistence architecture

### Operational path

```
logger -> redact -> canonical record -> stdout/stderr
                                      -> $LOG_DIR/researchflow-<service>-YYYY-MM-DD-<pid>.jsonl
                                      -> $LOG_DIR/security-<service>-YYYY-MM-DD-<pid>.jsonl
```

- Per-process filenames avoid interleaved lines when app and worker share a
  volume.
- Rotation renames the current file when `LOG_MAX_FILE_BYTES` would be exceeded.
- `LOG_MAX_FILES` and retention days bound disk use per stream.
- A failed file write sets a degraded sink flag and writes a minimal fallback to
  stderr; it never throws into a request.
- `/api/health` reports `checks.logSink` and `checks.auditSpoolPending` without
  exposing paths.

### Audit path

`AuditEvent` is append-only at the database level (existing triggers). The v1
migration adds nullable correlation fields, an `outcome` enum with default
`SUCCESS`, indexes for outcome/event/trace/request filters, and new action
values. No existing row is rewritten.

### Scaling

- Multiple app/worker processes can write to the same mounted `LOG_DIR`; filenames
  are per-process.
- For horizontal scale beyond a shared volume, collect stdout with Loki/Fluent
  Bit/OpenTelemetry and keep the JSON contract. No application change is needed.
- Audit remains in PostgreSQL and scales with the canonical database; the spool
  is per-process but replay is idempotent at the row level (at-least-once).

---

## 6. Deployment configuration

See `.env.example` and `docker-compose.prod.yml`.

| Variable | Default | Meaning |
|---|---|---|
| `LOG_LEVEL` | `INFO` production, `DEBUG` dev, `ERROR` tests | minimum severity |
| `LOG_DIR` | unset (stdout only) | durable JSONL directory; Compose uses `/app/logs` |
| `LOG_PERSISTENCE` | auto | `stdout` disables file sink; `file` uses `LOG_DIR` or `./logs` |
| `LOG_SERVICE_NAME` | `researchflow-web` | service field; Compose sets api/worker names |
| `LOG_RETENTION_DAYS` | `14` | operational stream retention |
| `LOG_SECURITY_RETENTION_DAYS` | `90` | `AUTHORIZATION_SECURITY` stream retention |
| `LOG_MAX_FILE_BYTES` | `52428800` (50 MB) | size rotation threshold |
| `LOG_MAX_FILES` | `200` | per-stream file cap |
| `LOG_INCLUDE_STACKS` | true outside production, false in production | redacted stack diagnostics |
| `AUDIT_SPOOL_DIR` | `$LOG_DIR/audit-spool` or temp | fsynced audit fallback |
| `DB_SLOW_QUERY_MS` | `0` (disabled) | Prisma slow-query threshold; Compose sets 1000 |
| `SLOW_REQUEST_MS` | `2000` | slow HTTP request threshold |

The production Compose stack mounts the named volume `app_logs` at `/app/logs`
for both `app` and `worker`. Nothing is baked into the image.

### Operations

- `pnpm audit:spool:drain` — replay the audit spool; exits non-zero if any entry
  remains.
- `GET /api/health` — liveness/readiness plus log sink and audit backlog status.
- Log files are ordinary JSONL: `jq`, `rg`, Loki, Promtail or Fluent Bit can read
  them directly.

---

## 7. Correlation and tracing model

- `middleware.ts` accepts a safe inbound `x-request-id`, parses W3C
  `traceparent`, and injects `x-request-id`, `x-trace-id`, `x-span-id` and a new
  `traceparent` for every non-static request. It returns the same identifiers.
- `withRequestLogging()` creates the AsyncLocalStorage scope, emits start/end/
  failure records, adds correlation response headers, and passes route context.
- Service code calls `bindLogContext({ userId, workspaceId, resourceType,
  resourceId, operation })` after authorization resolves the tenant.
- The worker promotes `taskId` to `jobId`/`resourceId`; job creation logs
  `JOB_CREATED` in the API.
- Outbound `safeFetchUrl` records the provider host and status (never the full
  URL/query string).
- Full W3C/OpenTelemetry span export is not implemented; identifiers and
  propagation are compatible with a later collector.

### Example: PDF ingestion trace

```
HTTP_REQUEST_STARTED            requestId=req_X traceId=trace_Y
INGESTION_STARTED               workspaceId=w1 resourceId=p1
INGESTION_PDF_VALIDATED         byteLength=...
STORAGE_UPLOAD_STARTED          subsystem=PDF_STORAGE backend=s3
PRIVATE_PDF_STORAGE_FAILED      error.code=STORAGE_BACKEND_UNAVAILABLE
INGESTION_FAILED                outcome=FAILURE
HTTP_REQUEST_COMPLETED          status=503
```

All records share `requestId`/`traceId`, so the RCA failure is traceable across
HTTP, ingestion and storage without parsing arbitrary text.

---

## 8. Security and redaction policy

Implemented centrally in `apps/web/lib/logging/redact.ts` and
`apps/web/lib/logging/errors.ts`. Call sites do not need to remember key names.

**Never persisted by the logger:**

- passwords, passphrases, API keys, access/refresh tokens, session cookies;
- `Authorization`/`Cookie`/`Set-Cookie` headers;
- database/storage credentials and private keys;
- signed/presigned URL query strings;
- private document text, prompts, completions, quotes, request/response bodies;
- email addresses, phone numbers and addresses in operational metadata;
- raw stack traces unless explicitly enabled (and still redacted).

Free-text values also have credential patterns removed: Bearer tokens, `sk-`/
`ghp_`/`xox` tokens, JWTs, AWS access keys, URL userinfo, and signed-URL query
parameters.

Audit metadata uses a stricter flat sanitizer (`sanitizeAuditMetadata`): only
scalars, max 20 keys, content/credential keys dropped, 4 KB cap.

### Access control

| Data | Who may read | Current surface |
|---|---|---|
| Global operational logs | platform operator / infrastructure only | stdout/log volume; no application endpoint |
| Security stream | platform operator | security JSONL stream; no application endpoint |
| Workspace audit trail | Workspace OWNER only | `GET /api/w/[workspaceId]/audit` |
| Activity feed | Workspace members | existing `/api/activities` (not audit) |

Ordinary Workspace members cannot read global logs or another Workspace's audit
trail. A future admin dashboard needs an explicit platform-admin role; the
current `WorkspaceRole` model has no global administrator. That is a product
decision, not something this change invents. Every audit-trail read emits
`AUDIT_LOG_VIEWED` and an `AUDIT_VIEWED` audit row.

---

## 9. Retention strategy

| Stream | Default | Enforcement |
|---|---|---|
| Operational logs (`researchflow-*`) | 14 days / 200 files | hourly best-effort prune by mtime and count |
| Security stream (`security-*`) | 90 days / 200 files | same prune, independent retention |
| Audit events | indefinite by default; documented 24-month policy | append-only triggers; **no automatic purge** |
| Activity feed | 12 months (existing policy) | operational, not part of this change |

Deleting operational logs never deletes audit rows. Audit archival/purge, if
ever approved, must be an explicit operator procedure that preserves the
append-only guarantee (e.g. export then controlled archival), not an ordinary
application delete. The current implementation intentionally ships no audit
purge job.

---

## 10. Future admin dashboard requirements

The data contract and query functions already support these sections. The full
dashboard is intentionally out of scope; `/api/health` is the only new internal
surface.

| Section | Primary category/events |
|---|---|
| System Overview | `APPLICATION`, `PERFORMANCE_AND_HEALTH`, health |
| Application Logs | all categories, bounded time range |
| Error Center | `ERROR`/`CRITICAL`, `error.code`, outcome |
| API Activity | `HTTP_API` |
| Authentication & Security | `AUTHENTICATION`, `AUTHORIZATION_SECURITY` |
| User Activity | audit actions + Activity feed |
| Audit Trail | PostgreSQL `AuditEvent` |
| Database Health | `DATABASE`, `DB_SLOW_QUERY` |
| File Storage | `FILE_STORAGE` |
| Document Ingestion | `DOCUMENT_INGESTION` |
| Extraction Pipeline | `DOCUMENT_EXTRACTION` |
| AI & LLM Operations | `AI_AND_LLM` |
| Background Jobs | `TASKS_AND_BACKGROUND_JOBS`, `jobId` |
| External Integrations | `EXTERNAL_INTEGRATIONS` |
| Performance & Latency | durations, `PERFORMANCE_SLOW_OPERATION` |
| Configuration & Health | startup/config events, health |

### Query API

`queryOperationalLogs(query, { directory? })` in
`apps/web/lib/logging/query.ts` supports:

- time range (default 24 h, hard max 31 days);
- level / minimum level, category, subsystem, event;
- user, workspace, resource type/id;
- request ID, trace ID, job ID;
- outcome, success/failure, error code;
- free-text search over message/event/metadata;
- `limit` (max 500) and `offset` (max 10,000).

It enumerates only date-overlapping files, caps files at 500, scans at most
250,000 lines per request, and reports `truncated`. This is intentionally a
bounded query API, not a full historical scan. Audit queries use indexed
PostgreSQL columns and bounded `limit`/`offset`; filters include time, action,
outcome, event, target, actor, request ID and trace ID.

For higher volume, ship the same JSON records to Loki/OpenSearch and keep the
existing field names; the dashboard contract does not change.

---

## 11. Instrumented subsystems

| Subsystem | Implementation |
|---|---|
| HTTP API | `withRequestLogging` on papers (upload/URL), machine ingest, analyze, chat, tasks create/cancel, conference sync, workspace create, auth login/logout, invitation revoke. Middleware adds ids to all requests. |
| Authentication | login success/failure (no email/password), logout, session creation, invalid token signature/envelope/payload. |
| Authorization/security | `resolveApiWorkspace` denials; audit route owner checks; conference sync role check; audit viewing. |
| Database | Prisma `error` events; opt-in slow-query events (`DB_SLOW_QUERY_MS`); no parameters. |
| File storage | configuration missing, upload start/complete/fail, download, delete, verification failure, RCA-specific `PRIVATE_PDF_STORAGE_FAILED`. |
| PDF ingestion | upload and URL paths, validation, download, storage persistence, duplicate/reuse, completion/failure, audit `PAPER_INGESTED`. |
| Document extraction | T3-2 runtime lifecycle boundary (`apps/web/lib/documents/extraction-runtime.ts`): run created/started/completed/failed, activation, document-version activation. T3-3 chunk lifecycle boundary (`apps/web/lib/documents/chunking-runtime.ts`): chunk-set created/ready/failed/activated with chunk counts. Identifiers/states/counts only; document/chunk text and raw errors are never logged. T3-4 adds the actual worker. |
| AI/LLM | provider/model selection, request lifecycle, status, retry, timeout, token usage, output JSON validation; no prompts/keys/content. |
| Background jobs | create, worker start/complete/fail/retry/skip, cancel, stale recovery/poll failures; `jobId` correlation. |
| External integrations | `safeFetchUrl` host/status/timeout/blocked, Resend email, Feishu retries, conference catalog sync. |
| Application lifecycle | Next Node instrumentation startup (`instrumentation.node.ts`), config validation, uncaught exception monitor, unhandled rejection, exit. |
| Health | `/api/health` exposes database/env plus sink/audit-spool status. |
| Audit | transactional and non-transactional writers, outcome/event/correlation, spool, drain, read auditing. |

---

## 12. Uninstrumented subsystems / known gaps

- Most of the ~150 route handlers are not wrapped with `withRequestLogging`.
  They receive correlation headers from middleware but do not emit structured
  start/completion records yet. The highest-value paths are instrumented.
- No request admission/rate limiter exists, so `HTTP_RATE_LIMITED` and
  `AUTHZ_REPEATED_DENIAL` are cataloged but not emitted.
- Session expiry/revocation is not server-side; only invalid token presentation
  is logged.
- Prisma transaction failures are logged only where a route/service explicitly
  handles them; there is no global Prisma transaction middleware.
- Migration execution is not instrumented (separate Prisma process).
- Topic, research-task assignment/transition and deliverable audit actions have
  reserved catalog values but are not yet emitted; those surfaces still use the
  Activity feed. This is the largest audit-coverage gap.
- No exponential-backoff denial detector; repeated unauthorized attempts are
  visible as individual `AUTHZ_ACCESS_DENIED` records but are not aggregated.
- No OpenTelemetry SDK span export; W3C IDs are propagated but not exported to a
  tracing backend.
- No admin dashboard, no platform-admin role, no application endpoint for
  global operational logs.
- Audit purge/archival is intentionally not implemented.

---

## 13. Verification evidence

Commands run from `/home/mehd/Researcher_Lab/paper-viewer`:

| Check | Result |
|---|---|
| `pnpm --filter @paper-viewer/db prisma:generate` | PASS (client includes new enum/columns) |
| `pnpm --filter @paper-viewer/db lint` | PASS |
| `pnpm --filter @paper-viewer/web lint` | PASS |
| `pnpm --filter @paper-viewer/web test` | PASS — 130 files, 1093 tests (204 skipped) after the v1 changes |
| `pnpm --filter @paper-viewer/core test` | PASS — 14 files, 116 tests |
| `pnpm --filter @paper-viewer/web exec vitest run lib/logging lib/audit.test.ts` | PASS — 7 files, 30 tests |
| Targeted storage/ingestion suite (existing) | PASS — mock storage failure returns non-2xx and does not create a Paper |

New tests cover:

- redaction of credentials, prompts, document text, signed URLs, circular data;
- canonical schema, levels, correlation, error classification, stack policy;
- AsyncLocalStorage isolation and W3C traceparent parsing;
- HTTP wrapper start/completion/failure/redirect behavior and response headers;
- JSONL durability, per-stream retention, size rotation, bounded query filters;
- audit spool fsync/backlog/drain/retry and at-least-once failure behavior;
- audit correlation/outcome/metadata sanitization and spool-on-failure.

### Runtime verification status

- Real PostgreSQL migration application: **not run** in this environment (no
  database migration was authorized/available). The migration is additive and
  the Prisma client was regenerated.
- Real S3/MinIO or Blob write: **blocked** (no credentials/backend available).
  This is unchanged from the PDF storage reliability work.
- Real dashboard query: not applicable; the query library is unit-tested against
  real temporary JSONL files.
- Production build: not re-run as part of the final verification after the
  logging changes; TypeScript checks pass. The prior PDF reliability report
  documented an unrelated `/reports` page-data failure while a dev server shared
  `.next`.

---

## 14. Files changed (observability v1)

Core:

- `apps/web/lib/logging/{types,config,redact,errors,context,ids,logger,sink,query,http,index}.ts`
- `apps/web/lib/logging/{redact,logger,context,http,sink-query,audit-spool}.test.ts`
- `apps/web/instrumentation.ts` (runtime-neutral Next entry)
- `apps/web/instrumentation.node.ts` (Node-only startup wiring and filesystem logging)
- `apps/web/middleware.ts`
- `apps/web/lib/audit.ts`
- `apps/web/lib/logging/audit-spool.ts`
- `apps/web/scripts/drain-audit-spool.ts`
- `packages/db/src/observability.ts`
- `packages/db/src/client.ts`
- `packages/db/prisma/schema.prisma`
- `packages/db/prisma/migrations/20261203120000_observability_audit_fields/migration.sql`

Instrumentation:

- Runtime boundary: `apps/web/instrumentation.ts` is compiled for both Node.js
  and Edge. It loads `apps/web/instrumentation.node.ts` only inside the
  compile-time `process.env.NEXT_RUNTIME === "nodejs"` branch. Filesystem
  logging (`node:fs`, `node:fs/promises`, `node:path`) therefore stays out of
  the Edge instrumentation and client bundles. `middleware.ts` imports only the
  Web-Crypto-based `logging/ids` module.
- `apps/web/app/api/papers/route.ts`, `.../ingest/route.ts`, `.../discover/route.ts`
- `apps/web/app/api/papers/[paperId]/{analyze,chat}/route.ts`
- `apps/web/app/api/auth/{login,logout}/route.ts`
- `apps/web/app/api/tasks/route.ts`, `.../tasks/[taskId]/cancel/route.ts`
- `apps/web/app/api/conferences/sync/route.ts`
- `apps/web/app/api/workspaces/route.ts`
- `apps/web/app/api/w/[workspaceId]/audit/route.ts`
- `apps/web/app/api/w/[workspaceId]/invitations/[id]/route.ts`
- `apps/web/app/api/w/[workspaceId]/papers/[paperId]/annotations/[annotationId]/share/route.ts`
- `apps/web/app/api/health/route.ts`
- `apps/web/lib/{private-storage,pdf-extract,paper-text,llm,llm-config,safe-fetch-url,email,feishu,daily-digest,api-workspace,session,auth}.ts`
- `apps/web/lib/background/worker.ts`
- Existing audit writers in `workspace-management`, `library-resource-management`,
  `library-references`, `invitations`, `research-outputs`.

Configuration:

- `.env.example`, `.gitignore`, `docker-compose.prod.yml`, `package.json`

Documentation:

- this file
- `DATA_MODEL.md` / `SECURITY_DESIGN.md` observability amendments

Existing user changes for PDF storage reliability and their tests were
preserved.

---

## 15. Future implementation phases

1. **Finish HTTP coverage** — wrap remaining route handlers with
   `withRequestLogging` in priority order (library, projects, research tasks,
   discussions, settings).
2. **Audit catalog completion** — emit `TOPIC_*`, `RESEARCH_TASK_*` and
   `DELIVERABLE_*` inside the existing transactions, then add a coverage test
   that every audit action has a catalog entry and at least one emitter.
3. **Admin access model** — decide the platform-admin role, then add a
   global operational-log query endpoint with its own audit trail.
4. **Collector upgrade** — ship stdout JSON to Loki or OpenSearch and add
   retention/dashboards there; keep JSONL as the self-host fallback.
5. **OpenTelemetry spans** — add the SDK/exporter, keeping the current
   `traceparent` propagation and canonical record fields.
6. **Anomaly detection** — aggregate repeated denials, storage failures and LLM
   failures into alerts/health degradation.
7. **Audit archival** — operator-approved export/archival procedure that never
   weakens append-only semantics.
8. **Retention verification** — add a scheduled job/health check that reports
   prune failures explicitly instead of only best-effort cleanup.
