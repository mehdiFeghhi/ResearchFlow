# T3-6 Product and Architecture Decision Record (APPROVED)

**Status:** `APPROVED` — canonical T3-6 decision record
**Approval date:** 2026-12-09
**Approval authority:** Product Owner + engineering architecture (see §18)
**Date of record:** 2026-12-09
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**Baseline:** `75921c412e3744433b5ff62f46f9aabf30518cd3`
**Readiness input:** `docs/architecture/T3-6-READINESS-AUDIT.md`
**Publication evidence:** `docs/architecture/T3-6-FINAL-DECISION-AND-PUBLICATION-REPORT.md`

> **Canonical-source notice.** This file is the single canonical record for the ten
> T3-6 decisions (`D-T36-01`–`D-T36-10`). The historical filename is retained to
> preserve continuity with the proposal stage; the earlier "recommendation for
> review, not an approval record" status is superseded by this approved record.
> Other documents carry concise references only. No runtime, schema, migration,
> configuration, dependency, or test change is authorized or performed by this
> record.

---

## 1. Executive Summary

T3-6 is **Document Versioning, Reprocessing, Status Integration, and Lazy
Backfill** on top of the published T3-1–T3-5 foundation and the T3-4a/T3-5
integration. The foundation is sound; the ten decisions below are now **approved**
or **accepted as engineering design**.

Approved direction:

- **T3-6 owns one canonical lifecycle orchestration service** for `Document` and
  `DocumentVersion` creation, processing enqueue, current-version selection,
  reprocess and backfill.
- **S3/MinIO is required for T3-6**; Vercel Blob document processing is deferred
  to a separate storage architecture mission.
- **Same bytes** reprocess creates a new `ExtractionRun`/`ChunkSet` on the same
  immutable `DocumentVersion`; **new bytes** create a new `DocumentVersion`.
- A version becomes `Document.currentVersionId` **only after it is `READY`**, and
  only if it is newer than the current version. Embedding synchronization never
  gates this.
- Backfill is **bounded, scheduled, idempotent, WORKSPACE-only, and excludes
  PRIVATE/ARCHIVED resources** in the first release.
- `NO_EXTRACTABLE_TEXT` is retained but **never becomes current**; the previous
  usable version remains current.
- Historical versions, runs, chunk sets and chunk identities remain **retained
  and addressable**; citation resolution is **T3-8**.

**No schema change and no migration are required** under the approved S3/MinIO-only
scope. Runtime implementation has **not** started.

## 2. Repository Baseline and Evidence

### 2.1 Baseline verification

```
branch:      feat/t3-3-chunk-persistence
HEAD:        75921c412e3744433b5ff62f46f9aabf30518cd3
upstream:    origin/feat/t3-3-chunk-persistence @ 75921c412e... (0 behind / 0 ahead)
staged:      0
modified:    10 tracked files (pre-existing concurrent work, preserved)
untracked:   pre-existing work (docs/product/, services/, benchmarks) preserved
diff --check: clean
```

`75921c4` is an ancestor of `HEAD` and equals `HEAD`. Pre-existing concurrent work
in the working tree was preserved; it is not part of this record's commits.

### 2.2 Evidence sources

Primary code: `packages/db/prisma/schema.prisma`; `packages/db/src/{extraction,
chunking,generation,embeddings}.ts`; `apps/web/lib/documents/*`;
`apps/web/lib/{private-storage,paper-file-replacement,paper-access,library-access,
workspace-context,api-workspace,retrieval}.ts`;
`apps/web/lib/background/{store,worker,config,task-types,workspace-guard}.ts`;
`apps/web/app/api/papers/route.ts`;
`apps/web/app/api/papers/[paperId]/{save,file}/route.ts`;
`apps/web/app/api/w/[workspaceId]/files/route.ts`;
`apps/web/app/api/cron/embedding-reconcile/route.ts`;
`packages/core/src/{permissions,page-extraction}.ts`;
migrations `20261130130000_t3_1_document_tenancy`,
`20261205120000_t3_2_extraction_persistence`,
`20261205130000_t3_2_extraction_remediation`,
`20261206120000_t3_3_chunk_persistence`,
`20261208130000_t3_4a_ocr_provenance`,
`20261208160000_t3_5_embedding_metadata`.

Documentation: `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §10,
`T3-4A-SCOPE-AND-READINESS-REPORT.md`,
`T3-4A-DOCUMENT-INTELLIGENCE-IMPLEMENTATION-REPORT.md`,
`T3-4A-FINAL-INDEPENDENT-ACCEPTANCE-AUDIT.md`,
`D-38-T3-5-T3-5A-END-TO-END-DELIVERY-REPORT.md`,
`T3-4A-T3-5-INTEGRATION-*-REPORT.md`, `P0-product-decisions.md`,
`T3-6-READINESS-AUDIT.md`, `DEPLOYMENT.md`.

### 2.3 Corrections and clarifications to the readiness audit

The readiness audit's material claims were re-verified against code and remain
accurate. One clarification is recorded:

- The audit grouped "lazy backfill" and the **D-31 legacy `PaperFileExtract`
  retrieval bridge** closely. They are distinct: T3-6 backfill is a *processing
  enqueue* job; D-31 is a *retrieval read fallback*. This record treats D-31
  separately (D-T36-03) and **defers it to T3-7**.

No other correction is required.

## 3. Current Architecture Facts

### 3.1 Models and enums (verified)

- `Document`: `@@unique([workspaceId, paperId])`, nullable `currentVersionId`.
- `DocumentVersion`: required `paperFileId`, `sha256`, `version Int`;
  `@@unique([documentId, version])`, `@@unique([workspaceId, documentId, id])`.
- `DocumentVersionStatus`: `PENDING | PROCESSING | READY | FAILED |
  NO_EXTRACTABLE_TEXT`.
- `ExtractionRunStatus`: `QUEUED | RUNNING | SUCCEEDED | FAILED`.
- `ChunkSetStatus`: `BUILDING | READY | FAILED`.
- `EmbeddingGenerationStatus`: `PENDING | EMBEDDING | SYNC_PENDING | SYNCING |
  READY | FAILED | SUPERSEDED`.
- `PaperFileStatus`: `uploaded | processing | ready | failed`.
- `LibraryResource`: `ownerId`, `accessScope` (`WORKSPACE | PRIVATE`), `state`
  (`ACTIVE | ARCHIVED`), `@@unique([workspaceId, paperId])`.
- `BackgroundTask`: `@@unique([workspaceId, idempotencyKey])`, `attempts`,
  `maxAttempts`, `runAfter`, `lockedAt`, `lockedBy`, `startedAt`, `finishedAt`.

### 3.2 Referential and state invariants (verified)

- `Document.currentVersionId` FK: `(workspaceId, id, currentVersionId)` →
  `DocumentVersion(workspaceId, documentId, id)`, `onDelete: NoAction`.
- Database trigger: a non-NULL `currentVersionId` must reference a **READY**
  version of the same Workspace/Document
  (`20261205120000_t3_2_extraction_persistence`, reinforced by
  `20261205130000_t3_2_extraction_remediation`).
- Database trigger: the **current** `DocumentVersion` cannot leave `READY`
  (`DocumentVersion_current_status_guard`).
- `DocumentVersion.paperFileId` FK → `PaperFile`, `onDelete: Restrict`
  (`schema.prisma:1078`).
- `DocumentVersion.activeExtractionRunId` / `activeChunkSetId` FKs are
  `onDelete: NoAction`, same Workspace/Version.
- `PaperFile.objectKey` is globally unique; referenced rows cannot be deleted.

### 3.3 Services (verified)

- `activateGeneration` (`packages/db/src/generation.ts`): locks version/run/chunk
  set, requires run `SUCCEEDED` and chunk set `READY`, requires pages>0 and
  chunks>0, sets `DocumentVersion.status = READY` and both active pointers in one
  transaction. **It never touches `Document.currentVersionId`.**
- `activateDocumentVersion` (`packages/db/src/extraction.ts:777`): locks the
  Document and version `FOR UPDATE`, requires the version `READY`, and sets
  `currentVersionId` atomically. **It has no production caller** (only the runtime
  wrapper `apps/web/lib/documents/extraction-runtime.ts` exposes it).
- `createExtractionRun`: idempotent on `(workspaceId, idempotencyKey)`.
- `createRetryExtractionRun`: creates a **new** run on the same version from a
  `FAILED` run; never mutates the failed run.
- `markDocumentVersionProcessing`: allows `PENDING | FAILED |
  NO_EXTRACTABLE_TEXT → PROCESSING`; leaves `READY`/`PROCESSING` unchanged.
- `markDocumentVersionFailed`: never downgrades `READY`.
- `markDocumentVersionNoExtractableText`: terminal no-text outcome; never
  downgrades `READY`.
- The extraction handler creates a run, persists pages/blocks, activates the run,
  and enqueues `document.chunk`; the chunk handler activates the generation and
  plans embeddings in the same transaction.
- **No production `Document`/`DocumentVersion` creation exists**, no version-number
  computation, and no reprocess/status/backfill endpoint exists.

### 3.4 Storage facts (verified)

- `readPinnedPaperFileBytes` (`private-storage.ts:392`) requires a `PaperFile`
  row and calls `readS3Pdf`; **there is no Blob branch**.
- `readWorkspacePdf` supports both backends (prefers `PaperFile`/S3).
- `/api/papers` and `/api/w/[workspaceId]/files` create a `PaperFile` only on the
  S3 backend; on Blob they store `WorkspacePaper.blobUrl`.
- The Blob replacement branch of `/api/w/[workspaceId]/files` executes
  `tx.paperFile.deleteMany(...)`; once versions reference those rows, the
  `onDelete: Restrict` FK rejects the delete.

### 3.5 Authorization facts (verified)

- `workspace-context.ts` re-reads ACTIVE membership on every request; roles are
  `owner | admin | member`; archived workspaces are read-only.
- `PRIVATE` Library resources are **owner-only with no OWNER/ADMIN override**
  (`library-access.ts:201–256`, comment "PRIVATE: owner only, with no OWNER/ADMIN
  override").
- `canMutatePaperForUser` requires a visible, `ACTIVE`, `WORKSPACE`-scoped
  resource; it does **not** authorize PRIVATE resources.
- `canAccessPaperForUser` delegates saved papers to the L1a resolver.

### 3.6 Worker facts (verified)

- `BackgroundTask` is the only queue; claim is a conditional update with lease
  (`lockedAt/lockedBy`), stale reclaim, `retryTask` backoff, and `maxAttempts`.
- Worker defaults: concurrency 2, stale 120 s, heartbeat 15 s, max attempts 3
  (`apps/web/lib/background/config.ts`); configurable.
- **No general HTTP rate limiter exists**; only LLM 429 handling.

### 3.7 Citation and conversation facts (verified)

- No `Citation` model, resolver, or API exists (T3-8). `DocumentChunk.id` is the
  canonical future citation identity; D-23 defines page/offset/bbox and pinned
  snapshot; D-25/D-26/D-32 are approved.
- No `Conversation`/`ConversationMessage`; only legacy `PaperChatMessage`.
  Conversation migration is **T4-4**.

## 4. Decision Matrix

| ID | Decision | Final status | Authority |
|---|---|---|---|
| D-T36-01 | Document/Version lifecycle ownership and current-version rule | `APPROVED` | Product + architecture |
| D-T36-02 | Reprocessing semantics | `APPROVED` | Product + architecture |
| D-T36-03 | Lazy backfill scope/strategy and D-31 disposition | `APPROVED` | Product + ops |
| D-T36-04 | Storage backend compatibility (Option A: S3/MinIO) | `APPROVED` | Architecture + ops |
| D-T36-05 | Processing status contract | `ENGINEERING DESIGN — ACCEPTED` | Engineering |
| D-T36-06 | PRIVATE resource reprocessing authorization | `APPROVED` | Product + security |
| D-T36-07 | UI scope | `APPROVED` | Product |
| D-T36-08 | Historical version/citation acceptance wording | `APPROVED` | Architecture |
| D-T36-09 | Reprocess/backfill safety limits | `ENGINEERING DESIGN — ACCEPTED` | Engineering |
| D-T36-10 | `NO_EXTRACTABLE_TEXT` and current-version behavior | `ENGINEERING DESIGN — ACCEPTED` | Engineering |

Vercel Blob document-processing support is `DEFERRED — OUTSIDE T3-6` under
D-T36-04 Option A. The D-31 legacy retrieval bridge is `DEFERRED — OUTSIDE T3-6`
(to T3-7) under D-T36-03. No decision is blocked.

## 5. Approved Decisions (normative)

Each decision below states the approved normative rule, rationale, scope boundary,
implementation implications, and acceptance criteria.

### 5.1 D-T36-01 — Document and DocumentVersion lifecycle ownership

**Status:** `APPROVED` (2026-12-09).

**Normative rule.** T3-6 owns one canonical lifecycle orchestration service that
creates `Document` and immutable `DocumentVersion` rows, enqueues processing,
and selects the current version. Every ingestion entry point must converge on
this service. `activateGeneration` and `activateDocumentVersion` remain separate
operations and are never conflated.

**Version allocation and concurrency.** `ensureDocument(workspaceId, paperId)` is
an idempotent upsert by `(workspaceId, paperId)`. `createDocumentVersion(...)`
computes `version = max(version) + 1` for the Document under a
transaction-scoped `pg_advisory_xact_lock` keyed on `documentId`, with the
database `@@unique([documentId, version])` constraint as a hard backstop. A
concurrent upload never reuses or mutates an existing version number.

**READY eligibility (exact).** A version may become `Document.currentVersionId`
only when **all** hold:

1. `DocumentVersion.status = READY`;
2. `DocumentVersion.activeExtractionRunId` is non-null and references a
   `SUCCEEDED` run of the same Workspace/version;
3. `DocumentVersion.activeChunkSetId` is non-null and references a `READY`
   `ChunkSet` of the same Workspace/version;
4. the version is **newer** (`version` integer greater) than the current version,
   or no version is current yet.

The database READY guard and READY-current guard remain the final enforcement.
Uploading or queuing alone never makes a version current.

**Monotonicity and ordering.** Current-version selection is **monotonic by
version number**: an older processing attempt finishing late never displaces a
newer eligible current version. The previous usable version remains current while
a replacement is processing or failing. The first successfully processed version
becomes current when none is selected.

**Embedding independence.** Embedding readiness (`EmbeddingGeneration`) is **not**
a condition for current-version selection. Embedding planning commits with
activation, but embedding synchronization is asynchronous and may lag or fail
without invalidating the document's usable status.

**Scope boundary.** Does not define retrieval (T3-7) or citation resolution
(T3-8). Does not add status enums.

**Implementation implications.** New service functions for ensure/create/enqueue/
settle; advisory lock reuse; call `activateDocumentVersion` only after `READY`
and only when newer; keep handlers idempotent.

**Acceptance criteria.** No version is current unless `READY` with both active
pointers; an older late version cannot replace a newer current; a failed new
version leaves the previous current intact; embedding `PENDING`/`FAILED` does not
clear `usable`.

### 5.2 D-T36-02 — Reprocessing semantics

**Status:** `APPROVED` (2026-12-09).

**Normative rule.**

| Scenario | Approved behavior |
|---|---|
| Same bytes, same engine/config, existing `SUCCEEDED` run | Idempotent no-op (return existing task/run) unless explicitly forced |
| Same bytes, explicitly forced | New `ExtractionRun` on the **same** `DocumentVersion`; new `ChunkSet`; activate only on success; retain the prior generation |
| Same bytes, changed engine/config | New `ExtractionRun` carrying the new `configHash` on the **same** version; activate only on success |
| New uploaded bytes | New S3 `PaperFile` and a new immutable `DocumentVersion` (`version + 1`); current switch only after `READY` |
| Previous processing failed | New retry run via `createRetryExtractionRun` on the same version; the failed run is retained |
| Previous `NO_EXTRACTABLE_TEXT` | Reprocess permitted; `PROCESSING` then a new run; if text is found → `READY`; otherwise returns to `NO_EXTRACTABLE_TEXT` |

**Idempotency.** Extraction engine/configuration identity participates in the
idempotency key:
`t3-6:extract:<workspaceId>:<documentVersionId>:<sha256>:<configHash>`. A forced
request appends an explicit `:force:<nonce>` so it is distinguishable from an
accidental duplicate. An identical non-forced request while a matching task is
`PENDING`/`RUNNING` returns the existing task id and creates no new run.

**Preservation rules.** Reprocessing never destroys the previously active
`ExtractionRun`/`ChunkSet`; activation flips pointers only after success. A
`READY` version is never downgraded. Historical runs and chunk sets are retained.

**Scope boundary.** No new status values; reuses `BackgroundTask` and
`ExtractionRun`. Does not implement T3-7 retrieval.

**Acceptance criteria.** Forced vs accidental duplicate are distinguishable; a
failed reprocess leaves the active generation intact; changed config produces a
new attributed run; new bytes produce a new version.

### 5.3 D-T36-03 — Lazy backfill scope and strategy (D-31 deferral)

**Status:** `APPROVED` (2026-09) — approved 2026-12-09.

**Eligible resources.** An item qualifies only when **all** hold:

- `WorkspacePaper.state = visible`;
- `LibraryResource.state = ACTIVE`;
- `LibraryResource.accessScope = WORKSPACE`;
- a valid S3-compatible `PaperFile` source object exists;
- it is not already represented by a canonical `DocumentVersion` with the same
  `sha256` in `READY` state.

**Excluded.** PRIVATE resources (owner-only; never enqueued by a Workspace
batch), ARCHIVED resources (no automatic writes), resources without a retrievable
source object, and legacy extraction cache records as canonical source data.

**Strategy.** Bounded **scheduled** backfill plus an optional authorized on-demand
trigger. Batches are idempotent, resumable, per-item failure-isolated, and
per-Workspace bounded (default ≤25 enqueues per Workspace per run). Idempotency
key: `t3-6:backfill:<workspaceId>:<paperId>:<sha256>`. Backfill uses the same
lifecycle and activation rule and never replaces a valid current version with
incomplete or failed output.

**D-31 disposition.** The legacy `PaperFileExtract` **retrieval bridge is
DEFERRED to T3-7** and is not part of T3-6. `PaperFileExtract` is a read cache, not
canonical provenance; T3-6 does not synthesize chunks from it.

**Scope boundary.** No destructive rewrite; no PRIVATE/ARCHIVED auto-processing;
no T3-7 retrieval.

**Acceptance criteria.** Backfill never enqueues PRIVATE/ARCHIVED items; duplicate
discovery does not create duplicate jobs; one failure does not abort a batch;
backfill never flips `currentVersionId` outside the activation rule.

### 5.4 D-T36-04 — Storage backend compatibility (Option A: S3/MinIO)

**Status:** `APPROVED` (2026-12-09) — Option A.

**Normative rule.** Every T3-6 `DocumentVersion` references a canonical
`PaperFile` identity whose immutable, content-addressed bytes are retrievable
through the existing S3-compatible storage abstraction. A referenced `PaperFile`
must not be deleted while any retained `DocumentVersion` depends on it; the
`onDelete: Restrict` FK is the enforcement boundary. Blob-only ingestion paths
must **not** silently enter the Document Intelligence pipeline; they must return
a typed, user-safe unsupported state.

**Deployment contract.** Document Intelligence requires correctly configured
S3-compatible storage (MinIO or another supported S3 provider). Vercel Blob
document-processing compatibility is **DEFERRED to a separate storage
architecture mission**. No partial Blob adapter, no `storageBackend` schema field,
and no Blob-compatibility claim are authorized.

**Schema reconciliation.** The readiness audit's "schema: none" remains true
**only** under Option A. Option A requires **no schema change and no migration**.
If Option A could not be implemented safely without schema change, publication
would be blocked; code inspection confirms it can (required `paperFileId`, S3
read path, and `Restrict` already exist).

**Acceptance criteria.** A version cannot be created without an S3-backed
`PaperFile` with matching `sha256`; referenced rows cannot be deleted; Blob-only
uploads produce a clear unsupported state.

### 5.5 D-T36-05 — Document processing status contract

**Status:** `ENGINEERING DESIGN — ACCEPTED` (2026-12-09). No product approval
required.

**Endpoint.** Read-only, paper-scoped:
`GET /api/w/[workspaceId]/papers/[paperId]/processing`. It resolves the
`Document` by `(workspaceId, paperId)` and returns `404` for missing/foreign
papers without leaking existence. Route shape follows existing paper surfaces.

**Authorization.** `resolveApiWorkspace` (member read) plus the L1a resolver
through `canAccessPaperForUser`; PRIVATE is owner-only; archived resources remain
readable but not writable.

**Response fields (illustrative).**

- `documentId`, `paperId`, `usable` (current version is `READY`).
- `state`: derived `NONE | QUEUED | PROCESSING | READY | NO_EXTRACTABLE_TEXT |
  FAILED | REPROCESSING`.
- `currentVersion`: `{ id, version, status, sha256, pageCount, extractor,
  activeExtractionRunId, activeChunkSetId } | null`.
- `latestVersion`: highest `version` row, same summary.
- `latestExtractionRun`: `{ id, status, engine, engineVersion, configHash,
  startedAt, finishedAt, errorSanitized } | null`.
- `activeChunkSet`: `{ id, status, chunkerVersion, chunkCount } | null`.
- `latestTask`: `{ id, type, status, attempts, maxAttempts, progress,
  lastErrorSanitized } | null`.
- `embedding`: `{ activeGenerationId, status, configFingerprint, expectedChunks,
  syncedChunks, current } | null`.

**Precedence (extraction).** `FAILED` latest attempt > `PROCESSING` > `REPROCESSING`
(current `READY` but a newer/latest run active) > `NO_EXTRACTABLE_TEXT` (latest,
no current) > `READY` (current `READY`) > `QUEUED` > `NONE`.

**Separation and read-only.** Extraction readiness and embedding readiness remain
separate; a delayed/failed embedding sync never marks the document failed.
`usable` depends only on a `READY` current version. `Cache-Control: no-store`.
Polling every 2–5 s while in progress. The endpoint **never** enqueues, backfills,
or activates.

**Acceptance criteria.** No writes from status reads; foreign/missing → 404;
extraction and embedding states are independently represented; a stalled
embedding does not change `usable`.

### 5.6 D-T36-06 — PRIVATE resource reprocessing authorization

**Status:** `APPROVED` (2026-12-09).

**Normative rule.**

| Resource | Status read | Reprocess |
|---|---|---|
| WORKSPACE visible, ACTIVE | any ACTIVE member | OWNER/ADMIN |
| WORKSPACE archived | any ACTIVE member (read) | denied |
| PRIVATE, owner | owner | owner |
| PRIVATE, non-owner (incl. OWNER/ADMIN) | denied (404) | denied |
| Other Workspace / missing | 404 | 404 |

**Implementation.** A dedicated predicate
`canProcessPaperForUser(userId, workspaceId, paperId, action: "read" | "reprocess")`
reuses the L1a resolver and is authoritative; `canMutatePaperForUser` is not
sufficient because it excludes PRIVATE resources. Workspace OWNER/ADMIN has **no**
implicit override on PRIVATE resources. If PRIVATE processing cannot be
implemented safely, PRIVATE processing is deferred rather than weakening
authorization.

**Scope boundary.** Cross-Workspace access remains prohibited.

**Acceptance criteria.** Admin cannot read or reprocess another user's PRIVATE
resource; owner can; archived resources deny reprocess; foreign ids return 404.

### 5.7 D-T36-07 — UI scope

**Status:** `APPROVED` (2026-12-09).

**Normative scope.** On existing paper/document surfaces only:

- processing status badge (`Queued`, `Processing`, `Ready`, `No text`, `Failed`,
  `Reprocessing`);
- current-version indicator (e.g., `v3`);
- authorized reprocess action (per D-T36-06);
- sanitized error text and retry feedback;
- polling of the read-only status endpoint while processing.

**Out of scope.** No redesign of the Research Journey, Project Manager, Task
Manager, Library information architecture, Knowledge Graph, chat, or retrieval
UI. API-only delivery is acceptable if the product defers the UI slice; the
backend contract is unaffected.

**Acceptance criteria.** Badge reflects the status contract; reprocess action is
permission-aware; errors are sanitized; no other product area is redesigned.

### 5.8 D-T36-08 — Historical versions and citations

**Status:** `APPROVED` (2026-12-09).

**T3-6 guarantees.** Immutable `DocumentVersion` identity and byte pinning;
retention of historical `ExtractionRun`, `ChunkSet`, and `DocumentChunk` rows;
stable `DocumentChunk.id` identity; no mutation/deletion of historical rows by
T3-6; active pointers flip only on successful activation; previous current remains
until a replacement is `READY`.

**Approved acceptance statement.**

> "Historical document versions, extraction runs, chunk sets, and chunk identities
> remain retained and addressable after replacement or reprocessing, preserving
> the canonical substrate required by future citation resolution."

**Scope boundary.** T3-6 must not claim the T3-8 Citation resolver exists. Citation
schema/resolution and stale/re-anchor UX are **T3-8/T4-2**; conversation migration
is **T4-4**. Neither is implemented here.

**Acceptance criteria.** After reprocess/replacement, old versions/runs/chunk sets
remain queryable by canonical ID and are not deleted or mutated.

### 5.9 D-T36-09 — Reprocessing and backfill safety limits

**Status:** `ENGINEERING DESIGN — ACCEPTED` (2026-12-09). No product approval
required; numeric defaults are engineering defaults.

**Reuse.** Reuse `BackgroundTask` (conditional claim, lease, stale reclaim,
backoff, `maxAttempts`), `ExtractionRun` idempotency, Workspace isolation, and
PostgreSQL advisory-lock patterns. **No second queue or job system.**

**Limits.**

- One logical job per target; duplicate non-forced request returns the existing
  task (`202`) rather than creating equivalent work.
- Explicit duplicate reprocessing returns an existing operation or a deterministic
  conflict (`409`) rather than an unbounded queue.
- Version allocation and activation are serialized by an advisory lock on the
  Document, with unique constraints as backup.
- Backfill ≤25 enqueues per Workspace per run; `runAfter` stagger; per-item failure
  isolation; cursor resumability.
- Retries reuse `maxAttempts` (default 3); terminal failure is surfaced; manual
  reprocess is the recovery path; no infinite automatic retry.
- Per-Document and per-Workspace concurrency derive from the existing worker
  (default concurrency 2) and lease semantics; no new limiter is claimed.
- Missing general HTTP rate limiting is documented as a separate operational
  limitation.

**Acceptance criteria.** Duplicate requests never create unbounded equivalent
tasks; backfill batches are bounded and resumable; lease recovery works without a
second lock system.

### 5.10 D-T36-10 — `NO_EXTRACTABLE_TEXT` and current-version selection

**Status:** `ENGINEERING DESIGN — ACCEPTED` (2026-12-09), consistent with the
approved T3-4a no-text policy.

**Normative rule.** A `NO_EXTRACTABLE_TEXT` version is retained with immutable
bytes. It **never** becomes `Document.currentVersionId`; the previous usable
current version remains selected. If it is the first version, `currentVersionId`
stays `null` and `usable = false`. Reprocessing the same version is permitted; a
later OCR/config change that produces text moves it to `READY` and makes it
eligible for activation. No fabricated chunks and no fabricated `READY` state.
No new enum values. Direct-text vs OCR provenance (`DIRECT_TEXT`, `OCR`,
`NO_TEXT`, `OCR_FAILED`) is preserved and distinct from a retryable infrastructure
`FAILED` run or an invalid input.

**Scope boundary.** No new enum; no schema change. If the schema could not
represent this honestly, an additive schema decision would be required — it is not.

**Acceptance criteria.** No-text version never current; previous current retained;
no chunks fabricated; reprocess allowed; status surfaces the no-text outcome.

## 6. Canonical T3-6 Contract

One orchestration service (illustrative name `DocumentProcessingService`) is the
only ingestion entry point:

1. `resolveTarget(workspaceId, paperId, actor)` — authorize and return the
   visible Library resource and S3 `PaperFile`.
2. `ensureDocument(workspaceId, paperId)` — idempotent upsert.
3. `createVersion(documentId, paperFileId)` — advisory-locked next version.
4. `enqueueProcessing(versionId, config, force?)` — one `document.extract` task
   with a deterministic idempotency key.
5. `settleVersion(versionId)` — after `READY`, call `activateDocumentVersion` iff
   the version is newer than the current version.
6. `reprocess(...)` and `backfillBatch(...)` — call the same primitives.

All entry points (`/api/papers`, `/api/w/[workspaceId]/files`, save, reprocess,
backfill) converge on this service. No endpoint may create a version or a task
directly.

## 7. Document and Version State Lifecycle

```
PaperFile (immutable bytes, S3)
  -> Document (one per workspace+paper)
     -> DocumentVersion vN (PENDING)
        -> PROCESSING (document.extract)
           -> READY (activateGeneration: active run + active ChunkSet)
              -> eligible: if vN > current.version -> currentVersionId = vN
                 (embedding planning committed; embedding sync async)
           -> NO_EXTRACTABLE_TEXT (retained; never current)
           -> FAILED (retained; previous current unchanged)
     -> DocumentVersion vN+1 (new bytes) ... same lifecycle
```

Rules: `activateGeneration` (generation) and `activateDocumentVersion` (current)
are distinct; the current pointer only moves forward by `version`; failed/no-text
versions never displace a valid current; a `READY` version can be reprocessed
without leaving `READY`; embedding `PENDING`/`FAILED` never blocks or reverses
readiness.

## 8. Storage and Source Identity Contract

- A `DocumentVersion` always references exactly one `PaperFile` with an immutable,
  content-addressed S3 object and matching `sha256`.
- `PaperFile.objectKey` is unique; referenced rows are never deleted
  (`onDelete: Restrict`).
- New bytes create a new `PaperFile` and a new `DocumentVersion`; identical bytes
  may reuse the `PaperFile` row.
- Tenant isolation is enforced by composite FKs and Workspace-filtered reads.
- Vercel Blob is **not** a valid source for T3-6 under Option A; Blob-only
  ingestion returns a typed unsupported state.

## 9. Reprocessing and Backfill Contract

| Trigger | Version | Run | Activation | Idempotency |
|---|---|---|---|---|
| New upload bytes | new | new | after `READY`, if newer | `sha256+config` |
| Same bytes, same config, success | same | none (no-op) | unchanged | `sha256+config` |
| Same bytes, forced | same | new | after success (same version) | `sha256+config+force` |
| Same bytes, changed config | same | new | after success (same version) | `sha256+newConfig` |
| Failed prior | same or new | new retry run | after success | unique retry key |
| No-text prior | same | new | if text found and newer | `sha256+config` |
| Backfill | new | new | after `READY`, if newer | `backfill:workspace:paper:sha` |

Backfill is bounded, scheduled, resumable, per-item isolated, and never uses
`PaperFileExtract` as canonical chunk input.

## 10. Authorization Matrix

| Action | WORKSPACE ACTIVE | WORKSPACE archived | PRIVATE owner | PRIVATE non-owner | Foreign |
|---|---|---|---|---|---|
| Read status | member | member | owner | 404 | 404 |
| Reprocess | owner/admin | denied | owner | denied | 404 |
| Backfill | system, visible only | excluded | excluded | excluded | excluded |

Implementation uses `resolveApiWorkspace` plus the L1a resolver through
`canProcessPaperForUser`. `canMutatePaperForUser` alone is insufficient because it
excludes PRIVATE resources.

## 11. Status API

See §5.5. One read-only paper-scoped `GET` returning current/latest version,
extraction run, active chunk set, latest task, and embedding generation, with
extraction and embedding readiness separate. No writes, `no-store`, member read
with PRIVATE-owner restriction, `404` for foreign/missing, polling while
processing.

## 12. UI Scope

See §5.7. Minimal badge + current-version indicator + authorized reprocess action
+ sanitized error/retry feedback on existing surfaces; polling while processing;
no redesign of any other product area.

## 13. Historical Data and Citation Compatibility

T3-6 guarantees immutable versions, retained runs/sets/chunks, stable chunk IDs,
success-only pointer flips, and no deletion of referenced `PaperFile` objects.
Citation records, resolution, stale detection and re-anchor are T3-8/T4-2. The
approved acceptance wording is in §5.8.

## 14. Operational Safety Limits

See §5.9. Reuse `BackgroundTask` (claim/lease/backoff/maxAttempts) and
`ExtractionRun` idempotency; add an advisory lock only for version allocation and
activation; cap backfill at 25 per Workspace per run; return existing tasks on
duplicate requests; surface terminal failures; no new queue.

## 15. Schema and Migration Impact

- **Approved Option A: no schema change and no migration.**
  `Document`, `DocumentVersion`, `PaperFile`, pointers, statuses, `BackgroundTask`,
  and `AuditEvent` already support the contract.
- **Option B (Blob):** deferred to a separate storage mission. It may remain
  schema-free using an `objectKey` convention or add a `storageBackend` column
  (additive migration), and requires T3-4a read-path and Blob-replacement
  retention changes. **Not T3-6.**
- No new status enum values are needed; `NO_EXTRACTABLE_TEXT` exists.

## 16. Cross-Decision Consistency Review

| Invariant | Guaranteed by | Status |
|---|---|---|
| Failed new version does not displace current | `activateDocumentVersion` requires `READY`; monotonic version rule | PASS |
| Failed reprocess does not destroy active generation | Activation flips pointers only on success; old run/set retained | PASS |
| Embedding failure does not invalidate document | Separate embedding state; `usable` depends on `READY` only | PASS |
| Version references immutable retrievable source | Required `PaperFile` + S3 object + `Restrict` | PASS (Option A) |
| Referenced `PaperFile` cannot be deleted early | `onDelete: Restrict` | PASS |
| Cross-Workspace access impossible | Composite FKs + Workspace filters | PASS |
| Admin cannot bypass PRIVATE ownership | L1a owner-only rule + dedicated predicate | PASS |
| Backfill bounded/resumable/idempotent | Batch caps + idempotency keys + cursor | PASS |
| Historical versions/chunks retained | Append-only rows; no destructive migration | PASS |
| One ingestion orchestration service | §6 contract | Requires implementation discipline |
| Status reads never enqueue | §5.5 read-only contract | PASS |
| OCR failure/no-text represented honestly | `NO_EXTRACTABLE_TEXT` + provenance | PASS |
| No T3-7/T3-8/T4-4 scope leakage | §1, §5.3, §5.8 | PASS |
| Vercel Blob deployment processes documents | — | **NO** under Option A (explicit limitation) |

The only invariant not guaranteed is Blob-based document processing; it is an
explicit, documented limitation of Option A.

## 17. Risks and Deferred Work

- **P1 risk:** Vercel Blob deployments cannot process documents until a storage
  mission implements Option B. Must be documented operationally.
- **P2 risk:** backfill burst load and worker concurrency; mitigated by 25-item
  batches and existing lease/retry.
- **P2 risk:** no general HTTP rate limiter; duplicate protection relies on
  idempotency and conflict handling.
- **P2 risk:** worker is optional in deployment; status may stall if no worker
  runs; health does not report worker/Qdrant health.
- **P2 risk:** embedding status can lag the daily reconciliation schedule.
- **Deferred:** D-31 legacy retrieval bridge (T3-7); Vercel Blob support; T3-7
  retrieval; T3-8 citation model/resolver; T4-4 conversation migration; real
  Qdrant/embedding/Docling/OCR/worker verification.

## 18. Approval Record

**Approved on 2026-12-09** by the Product Owner + engineering architecture, on the
explicit mission instruction that these ten decisions are the intended approval
baseline. Approval was granted after verifying that the proposal supports each
decision, actual repository evidence does not contradict it, cross-decision
invariants remain satisfiable, and no unapproved schema or security compromise is
required.

| ID | Decision | Status |
|---|---|---|
| D-T36-01 | T3-6 owns Document/Version lifecycle; current version monotonic, success-only, embedding-independent | `APPROVED` |
| D-T36-02 | Same bytes reprocess on same version; new bytes new version; idempotent unless forced | `APPROVED` |
| D-T36-03 | Bounded scheduled backfill, WORKSPACE-visible only, excludes PRIVATE/ARCHIVED; D-31 deferred to T3-7 | `APPROVED` |
| D-T36-04 | S3/MinIO required; Vercel Blob deferred (Option A); no schema change | `APPROVED` |
| D-T36-05 | Read-only paper-scoped status contract; extraction/embedding separate | `ENGINEERING DESIGN — ACCEPTED` |
| D-T36-06 | WORKSPACE member read, OWNER/ADMIN reprocess; PRIVATE owner-only; no admin override | `APPROVED` |
| D-T36-07 | Minimal badge + current-version + authorized reprocess + error/retry; no redesign | `APPROVED` |
| D-T36-08 | Acceptance = historical versions/runs/chunk sets/chunk ids retained and addressable; Citation is T3-8 | `APPROVED` |
| D-T36-09 | Reuse BackgroundTask; advisory lock; bounded backfill; duplicate → existing/409; no new queue | `ENGINEERING DESIGN — ACCEPTED` |
| D-T36-10 | `NO_EXTRACTABLE_TEXT` retained but never current; previous usable stays; reprocess allowed; no new enums | `ENGINEERING DESIGN — ACCEPTED` |

**Product approval was required for:** D-T36-01, -02, -03, -04, -06, -07, -08.
**Engineering design (no product approval required):** D-T36-05, -09, -10.

## 19. Recommended T3-6 Implementation Milestones

- **M0 — Decisions (complete 2026-12-09).**
- **M1 — Read-only status model.** Aggregation service and `GET` endpoint; no
  schema change, no writes.
- **M2 — S3 ingestion and version lifecycle.** `ensureDocument`,
  `createDocumentVersion`, enqueue `document.extract`, monotonic
  `activateDocumentVersion` on `READY`.
- **M3 — Reprocess endpoint.** Owner/admin; same-bytes vs new-bytes semantics;
  idempotency and duplicate handling.
- **M4 — Bounded backfill.** Scheduled + optional on-demand; resumable batches;
  per-item isolation.
- **M5 — Minimal UI.** Badge, current-version indicator, reprocess action,
  polling, error/retry feedback.
- **M6 — Hardening and tests.** Upload→processing→status integration, reprocess
  without downtime, backfill idempotency, tenancy/PRIVATE authorization, failure
  and retry, migration/status evidence.

**Non-goals:** T3-7 retrieval, T3-8 Citation, T4-4 Conversation, new extraction
engines, Qdrant search, production model selection, schema changes under Option A,
general UI redesign.

---

## Appendix A — Verified call-path map

```
POST /api/papers                     -> PaperFile(S3) or WorkspacePaper.blobUrl
POST /api/w/[workspaceId]/files      -> PaperFile(S3) or blobUrl + paperFile.deleteMany
POST /api/papers/[id]/save           -> WorkspacePaper/LibraryResource
  (no Document/Version creation; no document.extract enqueue)

document.extract handler
  -> verify Document/Version/PaperFile chain
  -> markDocumentVersionProcessing (READY is left unchanged)
  -> createExtractionRun (idempotent key)
  -> readPinnedPaperFileBytes (S3 only)
  -> persist pages/blocks -> succeed run -> activateExtractionRun
  -> enqueue document.chunk

document.chunk handler
  -> buildChunkSet -> activateGeneration
     -> DocumentVersion.status = READY + activeExtractionRunId + activeChunkSetId
     -> planEmbeddingGenerationInTransaction (same tx)
  (no Document.currentVersionId change)
```

## Appendix B — Evidence limitations

Real Qdrant, a real embedding provider/model, Docling, OCR/vLLM, a live worker,
and Vercel Blob extraction were not exercised in this decision mission. Statements
about those remain unverified. All other claims are backed by the files, schema,
migrations, and triggers listed in §2.
