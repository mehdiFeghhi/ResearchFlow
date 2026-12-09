# T3-6 Readiness and Architecture Audit

**Verdict:** `CONDITIONALLY READY`
**Date:** 2026-12-09
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**Audited HEAD:** `229d901cae3c5d67bb360a5e0992b35d38637a11`
**Audit type:** read-only readiness audit. No implementation, schema, migration, configuration, test, or architecture-decision change was made.

---

## Finalized decisions (addendum, 2026-12-09)

> **Status update — this audit's §11 recommendations are now decided.** The ten
> T3-6 decisions were approved/accepted on **2026-12-09** and are recorded in the
> canonical decision record
> `T3-6-PRODUCT-AND-ARCHITECTURE-DECISION-PROPOSAL.md` (now an approved record)
> with publication evidence in
> `T3-6-FINAL-DECISION-AND-PUBLICATION-REPORT.md`. The readiness analysis below is
> preserved unchanged as historical evidence; its "recommended" column is now the
> approved decision, with two clarifications:
>
> - **Storage (D-T36-04):** Option A approved — **S3/MinIO is required for T3-6**;
>   Vercel Blob document processing is deferred to a separate storage mission.
>   No schema change is required under Option A.
> - **D-31 (D-T36-03):** the legacy `PaperFileExtract` retrieval bridge is
>   **deferred to T3-7** and is not part of T3-6.
>
> Approved product/architecture decisions: `D-T36-01`, `-02`, `-03`, `-04`,
> `-06`, `-07`, `-08`. Accepted engineering designs: `D-T36-05`, `-09`, `-10`.
> No decision remains blocked. Runtime implementation has **not** started; the
> implementation sequence in §14 remains the recommended order beginning with the
> read-only status model (M1).

---

## 1. Executive summary

The authoritative T3-6 scope is **upload/reprocess/status integration plus lazy
backfill**, including `DocumentVersion` creation and `Document.currentVersionId`
selection. Retrieval is **T3-7**, the citation schema/resolver is **T3-8**, and
conversation migration is **T4-4**; they are downstream, not T3-6.

T3-1 through T3-5, and the T3-4a/T3-5 integration, are published and exercised.
Their schema, tenancy, activation, extraction, chunking, embedding-outbox and
reconciliation foundations are reusable. There is **no P0 defect**.

T3-6 is nevertheless **not ready to start without decisions**. Six P1 conditions
must be resolved first:

1. **Version creation and current-version ownership** are explicitly deferred to
   T3-6 (OD-03/OD-09 in `T3-4A-SCOPE-AND-READINESS-REPORT.md`), but no production
   code creates `Document`/`DocumentVersion` rows and `activateDocumentVersion`
   has no production caller.
2. **Storage backend incompatibility.** `DocumentVersion.paperFileId` is required,
   T3-4a reads pinned bytes through an **S3-only** function, and the documented
   Vercel production path stores PDFs in **Vercel Blob without creating a
   `PaperFile` row**. The Blob replacement path also deletes `PaperFile` rows,
   which will collide with the `DocumentVersion -> PaperFile` `onDelete: Restrict`
   foreign key once versions exist.
3. **Reprocess semantics** are undefined: same-bytes re-extraction versus a new
   byte revision, engine/config changes, and `NO_EXTRACTABLE_TEXT`.
4. **Lazy backfill semantics** are undefined, and the related legacy bridge
   **D-31 is only `PROPOSED`**, not approved.
5. **Reprocess authorization** for private Library resources is unresolved;
   `canMutatePaperForUser` currently requires a `WORKSPACE`-scoped resource.
6. The T3-6 acceptance phrase **“old citations resolve”** references a citation
   substrate that does not exist until T3-8.

The recommended first milestone is a read-only T3-6 status read model plus the
decisions above; it can proceed after the P1 decisions and without schema change.
The complete ingestion/reprocess/backfill milestone must wait for those decisions.

## 2. Authoritative scope and source references

### 2.1 Sources inspected

- `docs/architecture/PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §10.1–§10.3 (task
  graph and task table) — primary authority.
- `docs/architecture/IMPLEMENTATION_PLAN.md` — target sequence.
- `docs/architecture/DEVELOPMENT_ROADMAP.md` — phase status.
- `docs/architecture/T3-4A-SCOPE-AND-READINESS-REPORT.md` — OD-01…OD-09 and
  T3-6 ownership boundaries.
- `docs/architecture/T3-4A-DOCUMENT-INTELLIGENCE-IMPLEMENTATION-REPORT.md`.
- `docs/architecture/T3-4A-FINAL-INDEPENDENT-ACCEPTANCE-AUDIT.md`.
- `docs/architecture/D-38-T3-5-T3-5A-END-TO-END-DELIVERY-REPORT.md`.
- `docs/architecture/T3-4A-T3-5-INTEGRATION-IMPLEMENTATION-REPORT.md`,
  `...-INDEPENDENT-ACCEPTANCE-AUDIT.md`, `...-PUBLICATION-REPORT.md`.
- `docs/architecture/P0-product-decisions.md`, `D-38` decision records,
  `docs/EMBEDDING_ARCHITECTURE.md`, `docs/architecture/QDRANT_ALIGNMENT.md`.
- `docs/architecture/PHASE-2-3-DEPENDENCY-RECOVERY-AUDIT.md` (historical).

### 2.2 Authoritative T3-6 definition

From `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §10.2, the `T3-6` row:

| Field | Authoritative content |
|---|---|
| Objective | Upload/reprocess/status integration + lazy backfill |
| Depends | T3-4a, T3-5 |
| Schema | **none** |
| Service/API | Enqueue on upload/save; `POST /api/papers/:id/reprocess`; status endpoint; backfill job |
| UI | processing/ready/failed badges; reprocess button |
| Auth | Owner/admin for reprocess; member read |
| Migration | Data backfill enqueues; no destructive rewrite |
| Acceptance | New upload → pages ready; reprocess → new version without downtime; old citations resolve |
| Non-goals | UI redesign |

The same report places `T3-7` (retrieval v2), `T3-8` (Citation schema + resolver),
`T4-4` (Conversation migration), `T4-2` (citation validation), and `T4-5`
(citation UI) outside T3-6. `IMPLEMENTATION_PLAN.md` states the same sequence:
`T3-6 upload/reprocess/status + lazy backfill → T3-7 retrieval v2 → T3-8 Citation
schema + resolver`.

### 2.3 Scope conflict found and resolved

An older document, `PHASE-2-3-DEPENDENCY-RECOVERY-AUDIT.md`
(lines 881, 928, 1166), labels **T3-6 as “embed job persists vectors”** and uses a
different task numbering. That document predates the 2026-11-30 Phase 3 decision
gate and is superseded for numbering. The actually delivered embedding work was
implemented as **T3-5/T3-5a**, matching `PHASE-3-ARCHITECTURE-DECISION-REPORT.md`.
This is a **documentation-hygiene risk (P3)**, not a current scope ambiguity; the
faithful rule is to use `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §10 and the
published T3-5 implementation.

No T3-6-specific scope/readiness document exists. The authoritative row above is
the only definition.

### 2.4 Explicitly out of T3-6

- Retrieval, dense/lexical/RRF and Qdrant query (T3-7).
- Citation schema, resolver and attach/validation (T3-8, T4-2/T4-3/T4-5).
- Conversation/message migration (T4-4).
- Embedding/Qdrant internals (already T3-5/T3-5a).
- New extraction engines, OCR/Docling features (T3-4a, delivered).
- UI redesign.

## 3. Git baseline and working-tree preservation

Captured before any work:

```
branch:     feat/t3-3-chunk-persistence
HEAD:       229d901cae3c5d67bb360a5e0992b35d38637a11
upstream:   origin/feat/t3-3-chunk-persistence @ 229d901cae3c5d67bb360a5e0992b35d38637a11
divergence: 0 ahead / 0 behind
staged:     0
modified:   10 tracked files
untracked:  25 entries (including docs/product/, services/, benchmarks)
git diff --check: clean
```

Published history relevant to this audit:
`62c3de1`, `0db39b9`, `cd06b0c`, `d130a17` (T3-4a runtime), `f5a6a83`,
`5341814`, `229d901` (T3-4a/T3-5 integration and evidence).

The only artifact added by this audit is
`docs/architecture/T3-6-READINESS-AUDIT.md`. All pre-existing modified and
untracked files are preserved.

## 4. T3-1 through T3-5 foundation assessment

### 4.1 T3-1 — document/storage tenancy

**Verified facts.**

- `Document` is Workspace-owned with `@@unique([workspaceId, paperId])`;
  `DocumentVersion` carries composite FKs to `Document(workspaceId, id, paperId)`
  and `PaperFile(ownerWorkspaceId, paperId, id)` (`schema.prisma:1015–1095`).
- `PaperFile.objectKey` is globally unique; `ownerWorkspaceId` is nullable but
  NULL rows cannot be referenced by a version. `DocumentVersion.paperFileId` is
  **required** (`schema.prisma:1058–1102`, `1583–1610`).
- Private storage reads are Workspace-filtered and content-addressed
  (`apps/web/lib/private-storage.ts`).
- The T3-1 implementation report records `PASS` with a corrected Paper-identity
  gap (`T3-1-IMPLEMENTATION-REPORT.md`).

**Gaps relevant to T3-6.**

- No production writer creates `Document` or `DocumentVersion` rows. The only
  creators found are test fixtures and migration scripts. `git grep` for
  `prisma.document.create` / `documentVersion.create` outside tests returns
  nothing.
- `PaperFile` is required for a version, but the Blob storage path does not
  create a `PaperFile` row (section 9.2).

### 4.2 T3-2 — extraction persistence and active pointers

**Verified facts.**

- `ExtractionRun`, `ExtractedPage`, `ExtractionBlock`, and the explicit pointers
  `Document.currentVersionId`, `DocumentVersion.activeExtractionRunId`,
  `DocumentVersion.activeChunkSetId` exist (`schema.prisma:1015–1250`).
- `activateDocumentVersion` locks the Document and version, requires a `READY`
  version, and updates `currentVersionId` atomically
  (`packages/db/src/extraction.ts:777–838`).
- Retry is a **new** `ExtractionRun` on the same version; failed runs are never
  mutated (`packages/db/src/extraction.ts:254–330`).
- The T3-2 report records `PASS` after remediation
  (`T3-2-IMPLEMENTATION-REPORT.md`).

**Gaps relevant to T3-6.**

- `activateDocumentVersion` exists in
  `apps/web/lib/documents/extraction-runtime.ts:55` but has **no production
  caller**. T3-4a activates the run and chunk set, not the Document current
  version. T3-6 must wire this (owner undecided; see D-T36-01).
- The T3-4a report explicitly defers version creation/`currentVersionId` to T3-6
  (OD-03/OD-09).

### 4.3 T3-3 — chunk persistence

**Verified facts.**

- `ChunkSet` and `DocumentChunk` are immutable once `READY`; activation is only
  through `DocumentVersion.activeChunkSetId`
  (`schema.prisma:1248–1358`, `packages/db/src/chunking.ts`).
- `DocumentChunk` carries page, offsets, bbox, kind, `chunkKey`, and a
  `searchVector` tsvector populated by a trigger. `searchVector` is **never
  queried** by application code.
- Stable identity: `DocumentChunk.id` is the canonical citation identity; the
  T3-3 final audit is `PASS WITH NON-BLOCKING FINDINGS`.

### 4.4 T3-4a — document intelligence runtime

**Verified facts.**

- Three strategies exist behind `resolveExtractionPipeline`:
  `FAST_TEXT` (unpdf), `STRUCTURED` (Docling), `STRUCTURED_WITH_OCR`
  (`apps/web/lib/documents/extraction-strategy.ts`,
  `document-task-handlers.ts`).
- `document.extract` and `document.chunk` are registered in the existing
  `BackgroundTask` worker (`apps/web/scripts/task-worker.ts`,
  `apps/web/lib/background/task-types.ts`).
- The extract handler creates an `ExtractionRun`, marks the version
  `PROCESSING`, persists pages/blocks, activates the run, and enqueues
  `document.chunk`. The chunk handler builds the ChunkSet and calls the
  transactional `activateGeneration`, which now also plans embeddings.
- Page/OCR provenance is persisted (`PageTextSource`, OCR model columns,
  `headingLevel`); no-text pages follow a single usable-text policy.
- Independent verdict: `CONDITIONAL PASS` with no P0/P1
  (`T3-4A-FINAL-INDEPENDENT-ACCEPTANCE-AUDIT.md`).

**Gaps relevant to T3-6.**

- The handlers are not reachable from end-user upload: no production path
  enqueues `document.extract` and no production path creates a version.
- **Pinned byte reading is S3-only.** `readPinnedPaperFileBytes`
  (`apps/web/lib/private-storage.ts:392–423`) loads a required `PaperFile` and
  calls `readS3Pdf`; it does not support a Blob reference.
- No page-count cap in the worker; extraction materializes page text in memory.
  Upload size is capped at `MAX_PDF_UPLOAD_MB` (default 50).
- Status badges/UI were deferred to T3-6 (OD-02).

### 4.5 T3-5 / T3-5a — embedding foundation

**Verified facts.**

- `EmbeddingConfig`, `EmbeddingGeneration`, and the `Embedding` outbox exist; no
  vector is stored in PostgreSQL (`schema.prisma:1343–1465`).
- Planning is idempotent per `(workspaceId, chunkSetId, configFingerprint)`;
  `embedding.index` is delivered by the existing worker; `READY` requires every
  row `UPSERTED`; supersession retains the prior generation.
- Qdrant client and sink support collection creation, upsert, delete, scroll and
  count with mandatory Workspace filters. **There is no vector search/query
  method** in `apps/web/lib/qdrant/client.ts` or the sink.
- Reconciliation repairs missing points/orphans and protects superseded points;
  it is scheduled by `/api/cron/embedding-reconcile`.
- Delivery verdict: `CONDITIONAL PASS — IMPLEMENTATION ACCEPTED WITH EXPLICIT
  INFRASTRUCTURE LIMITATIONS`.

**Gaps relevant to T3-6.**

- The production embedding model/revision/dimensions/metric/normalization remain a
  pending user decision; real Qdrant is unverified.
- Retrieval cannot yet consume the index (no search method; T3-7).

### 4.6 Published T3-4a/T3-5 integration

**Verified facts.**

- Activation and embedding planning commit in one PostgreSQL transaction via
  `ActivateGenerationOptions.afterActivation`
  (`packages/db/src/generation.ts`), `planEmbeddingGenerationInTransaction`
  (`packages/db/src/embeddings.ts`), and the handler hook
  (`apps/web/lib/documents/document-task-handlers.ts`).
- Missing configuration does not block activation; invalid configuration is
  separated from missing.
- A transaction-scoped advisory lock prevents duplicate concurrent planning.
- Missing outbox rows are backfilled by reconciliation
  (`apps/web/lib/embedding/reconcile.ts`).
- Independent verdict: `CONDITIONAL PASS — ACCEPTED WITH DOCUMENTED P3
  LIMITATIONS`; no P0/P1/P2 open.

## 5. Retrieval readiness

**Status: not implemented for T3-7; a legacy recovery substrate exists.**

- `apps/web/lib/retrieval.ts` implements the **T4-1 recovery**:
  - text from the legacy `PaperFileExtract` cache / `getPaperText` chain;
  - deterministic 4,000-char chunks with 200-char overlap;
  - lexical scoring (`scoreRetrievalChunk`) and optional query-time external
    embeddings with `reciprocalRankFusion`;
  - scopes `paper`, `workspace`, `project` with ACL checks;
  - bounds: limit ≤ 50, ≤ 25 papers, ≤ 20 chunks/paper, ≤ 400 candidates,
    ≤ 24 dense candidates.
- It does **not** read canonical `DocumentChunk`, `searchVector`,
  `EmbeddingGeneration`, `Embedding` outbox rows, or Qdrant collections.
- `apps/web/app/api/w/[workspaceId]/retrieval/route.ts` exposes a bounded POST
  with workspace resolution and Zod validation.
- Qdrant client has no similarity-search method (only upsert/scroll/delete/count).
  `searchVector` is populated but never queried.

**Reusable for T3-7:** scope resolution and authorization, request validation,
result bounds, RRF helper, and the existing recovery API/fallback behavior.

**Missing for T3-7:** canonical-chunk lexical query, Qdrant filtered vector
search, active-generation selection, compatibility-fingerprint selection,
deterministic merge, provenance metadata in results, and tests against canonical
chunks. None of this is T3-6 work.

## 6. Citation readiness

**Status: not implemented (T3-8). No `Citation` model exists.**

The approved standard **D-23** (technical, 2026-11-30) requires: immutable
`DocumentChunk` identity, a pinned `ExtractionRun` snapshot, 1-based physical
page, Unicode code-point offsets, top-left PDF-point bbox plus rotation, and no
silent re-resolution. **D-32** (approved) adds pinned/stale UX with explicit
user-confirmed re-anchoring; **D-25** (approved) keeps historical citations
resolvable while normal retrieval uses the current active version; **D-26**
(approved) is dependency-based retention.

The schema already provides the immutable provenance D-23 needs:
`DocumentChunk` (immutable), `ExtractionRun` (snapshot/status), `ExtractedPage`
(`textSha256`), `ExtractionBlock` (offsets/bbox), `ChunkSet` (immutable), and
Workspace-composite FKs. `DocumentVersion.activeChunkSetId` plus retained
versions allow old sources to remain resolvable.

**Missing:** the `Citation` table, constraints/indexes, resolver, validation API,
stale detection, and attach API (T3-8/T4-2).

**T3-6 relevance.** T3-6 must preserve old versions/chunk sets and must not
re-resolve them; that is compatible with D-23/D-25. However, the T3-6 acceptance
criterion “old citations resolve” cannot be executed until T3-8 exists. It should
be read as “old versions/chunk sets remain immutably resolvable” or explicitly
deferred to T3-8 (D-T36-08).

Distinctions preserved: a **source citation** (durable provenance), a **retrieved
chunk reference** (T3-7 result), a **model-generated citation claim** (must be
validated), and a **user-authored reference** are different objects.

## 7. Conversation readiness

**Status: legacy per-paper chat only; no canonical conversation model.**

- `PaperChatMessage` stores per-paper, per-user `user`/`assistant` messages with a
  nullable `workspaceId` and a composite tenant FK to `WorkspacePaper`
  (`schema.prisma:731–750`). The chat route persists and lists messages with
  session/workspace checks (`apps/web/app/api/papers/[paperId]/chat/route.ts`).
- There is **no** `Conversation`/`ConversationMessage` model, no conversation
  identity/ownership, no edit/delete/archival lifecycle, no pagination contract,
  and no conversation-level retention. Those are explicitly **T4-4**
  (“Conversation migration; migrate `PaperChatMessage`”).
- T3-6 does **not** require conversations. T3-6 must not create a second
  conversation model; if status/reprocess UI later embeds chat, it must consume
  the canonical T4-4 model.

## 8. Security and multi-tenancy assessment

Four independent layers were checked; passing one does not prove the others.

1. **Database tenant integrity.** Composite FKs cover `Document`,
   `DocumentVersion`, `PaperFile`, `ExtractionRun`, `ChunkSet`, `DocumentChunk`,
   `EmbeddingGeneration`, and `Embedding`. Cross-Workspace rows are structurally
   rejected. Verified in `schema.prisma` and exercised by
   `document-tenancy.db.test.ts`, T3-4a handler tests, and integration tests.
2. **Application authorization.** `workspace-context.ts` resolves the route
   Workspace, re-reads an ACTIVE membership on every request, and exposes
   `role` (`owner|admin|member`) and `writable`.
   `canManageWorkspaceSettings` is owner/admin only.
   `canMutatePaperForUser` requires a visible `WORKSPACE`-scoped Library resource,
   not a private one (`apps/web/lib/paper-access.ts:85–105`).
3. **Worker authorization.** `createTaskWorkspaceVerifier` re-validates the
   Workspace, creator membership for USER-owned tasks, and referenced
   `WorkspacePaper`/Library state at execution time
   (`apps/web/lib/background/workspace-guard.ts`).
4. **Vector/retrieval filtering.** Qdrant client and sink require explicit
   Workspace filters on every operation; there is no unfiltered scroll/search.
   Retrieval resolves scope and paper access before reading text.

**T3-6 security requirements.**

- Reprocess must be owner/admin (per the T3-6 row); status may be member-readable.
- Private Library resources need an explicit rule: `canMutatePaperForUser`
  currently excludes `PRIVATE` scope, so reprocessing a private paper would be
  denied by that helper. Decide owner-only versus owner/admin (D-T36-06).
- Backfill must enumerate only Workspace-owned, visible resources and must not
  enqueue another member's private resource without an owner decision.
- Indirect-object-reference checks must use composite Workspace/Document/Version
  lookups; a foreign or missing id must be a 404 without leakage.
- No general HTTP rate limiter exists; only LLM 429 handling is present. Reprocess
  and backfill need bounded concurrency/idempotency (P2).
- Prompt injection is not introduced by T3-6 ingestion; it becomes relevant to
  T3-7/T4 once retrieved text is placed in a model prompt.

## 9. Operational and infrastructure readiness

### 9.1 Readiness matrix

| Component | Code readiness | Local verification | Production verification |
|---|---|---|---|
| PostgreSQL | Ready (65 migrations, composite FKs) | Executed, disposable PG 16 | Not verified in production |
| Private object storage (S3/MinIO) | Ready for extraction (`readPinnedPaperFileBytes`) | Tests use injected storage | Not verified live |
| Private object storage (Vercel Blob) | **Incompatible with T3-4a extraction** (no `PaperFile`, S3-only read) | Not applicable | Documented as the Vercel production path |
| BackgroundTask worker | Ready; registered handlers; retries/leases | Executed via handler/integration tests | Not verified with a live worker |
| Docling | Adapter code ready; optional | Mocked transport only | Not verified; sidecar not published |
| OCR / vLLM | Adapter code ready; optional | Mocked transport only | Not verified |
| Embedding provider | Adapter/planner ready | Deterministic test provider | Production model pending user decision |
| Qdrant | Upsert/scroll/delete/count ready; **no search** | In-memory sink only | Not verified |
| Retrieval | T4-1 legacy recovery only | Unit + DB tests | Not applicable to T3-6 |

### 9.2 Storage divergence (critical for T3-6)

- `DocumentVersion.paperFileId` is required and references `PaperFile`.
- `readPinnedPaperFileBytes` requires a `PaperFile` row and calls `readS3Pdf`
  (`private-storage.ts:392–423`). There is no Blob branch.
- `docs/DEPLOYMENT.md:80` states `S3_*` is “Local development only; production
  uses Vercel Blob”; the same document’s self-hosted path instructs MinIO/S3
  (`docs/DEPLOYMENT.md:265–297`).
- `/api/papers` and `/api/w/[workspaceId]/files` persist Blob references on the
  Blob backend and create `PaperFile` only on the S3 backend
  (`apps/web/app/api/papers/route.ts:485–520`,
  `apps/web/app/api/w/[workspaceId]/files/route.ts:45–100`).
- The Blob replacement branch deletes `tx.paperFile` rows
  (`apps/web/app/api/w/[workspaceId]/files/route.ts`, Blob branch). Once
  `DocumentVersion` references those rows, the `onDelete: Restrict` FK will reject
  the deletion.

Therefore T3-6 cannot create an extractable version on the documented Vercel Blob
path, and adding versions will make the Blob file-replacement path fail. A
decision is required (D-T36-04): require S3/MinIO for document processing, or
extend T3-4a/storage (and possibly schema) for Blob. The latter exceeds T3-6.

### 9.3 Other operational facts

- Env: `DATABASE_URL`, `AUTH_SECRET`, `APP_URL`, S3 or `BLOB_READ_WRITE_TOKEN`,
  `CRON_SECRET`, `MAX_PDF_UPLOAD_MB`, optional LLM/Docling/OCR. Qdrant is read
  directly from `QDRANT_URL`, `QDRANT_API_KEY`, etc.
- Health (`/api/health`) checks env and database only; it does not report worker,
  Qdrant, Docling, or OCR health.
- Worker defaults: concurrency 2, max attempts 3, stale 120 s, heartbeat 15 s
  (`apps/web/lib/background/config.ts`).
- Reconciliation cron: `/api/cron/embedding-reconcile` once daily; embedding
  status can lag.
- No general rate limiting; upload validated by `validatePdfUpload` and
  `MAX_PDF_UPLOAD_MB`.
- Backups: PostgreSQL and MinIO documented; Vercel Blob snapshots are not a
  substitute for object backup.

## 10. Test and migration evidence

### 10.1 Migration state (executed)

- Published chain: **65 migration directories**; no schema/migration change in
  the working tree for T3-6.
- `prisma validate`: valid.
- `prisma migrate deploy` + `migrate status` on disposable PostgreSQL:
  `65 migrations found`, `Database schema is up to date!`, 65 rows in
  `_prisma_migrations`.

### 10.2 Executed suites (this audit)

| Suite | Result |
|---|---|
| Integration DB (`t3-4a-t3-5-integration.db.test.ts`) | 9 passed |
| Independent audit DB (`...audit.db.test.ts`) | 9 passed |
| T3-4a handler DB | 19 passed |
| T3-5 worker e2e (`index-task-handler.db.test.ts`) | 9 passed |
| DB generation | 11 passed |
| Embedding metadata | 9 passed |
| Embedding identity | 13 passed |
| OCR provenance DB | 6 passed |
| Core full | 185 passed |
| Full web (DB URLs absent) | 1241 passed / 311 skipped / 0 failed |
| Full DB (DB URL absent) | 106 passed / 205 skipped / 0 failed |
| `pnpm -r lint` (core, storage, db, web) | passed |

Disposable databases: `rf_t36_web_test`, `rf_t36_db_test`,
`rf_t36_scratch_test`. No non-disposable database was migrated.

### 10.3 Coverage gaps and skipped evidence

- There is **no upload/save → Document/Version → `document.extract` integration
  test**. Existing document tests seed versions directly.
- Real Docling, real vLLM/OCR, real Qdrant, and a real embedding model were not
  exercised; tests use mocks/in-memory sinks. No production indexing is claimed.
- The Blob storage path cannot be exercised end-to-end for extraction because
  T3-4a reads only S3.
- Citation and conversation suites do not exist because those models do not
  exist.

## 11. Unresolved decisions (prioritized register)

| ID | Question | Why it matters | Options | Recommended | Approval | Can proceed without? |
|---|---|---|---|---|---|---|
| D-T36-01 | Who creates `Document`/`DocumentVersion` and when is `currentVersionId` set? (OD-03/OD-09) | No production writer exists; T3-4a expects a supplied version | (a) T3-6 owns creation+selection; (b) T3-4a owns; (c) lazy on status | (a) T3-6 owns; activate on READY | Architecture | Status read-only only |
| D-T36-02 | Reprocess semantics: same bytes vs new bytes; engine/config change; no-text | Determines new run vs new version and current-version behavior | (a) same bytes → new `ExtractionRun` on same version; new bytes → new version; (b) always new version | (a) | Product+architecture | No |
| D-T36-03 | Lazy backfill scope/cadence/bounds; relationship to D-31 legacy bridge | D-31 is `PROPOSED`; backfill can be unbounded or leak private/archived papers | batch cron; lazy on access; both; no bridge | bounded cron + on-demand, visible WORKSPACE resources only; keep legacy read fallback marked | Product+ops | No |
| D-T36-04 | Storage backend for document processing | Vercel Blob cannot produce a `PaperFile`/S3-readable version; Blob replacement will violate FK Restrict | (a) require S3/MinIO; (b) extend T3-4a/storage/schema for Blob; (c) dual | (a) require S3/MinIO for T3-6; document the constraint | Architecture+ops | No for ingestion |
| D-T36-05 | Status endpoint contract | UI and operators need one deterministic read model | aggregate `Document`+version+run+chunk+embedding; poll vs SSE | read-only aggregate `GET`; polling first | Engineering | Yes (read-only milestone) |
| D-T36-06 | Reprocess authorization for private Library resources | `canMutatePaperForUser` requires WORKSPACE scope; private papers would be denied | owner-only; owner/admin; workspace-only | owner-only for PRIVATE; owner/admin for WORKSPACE | Product+security | No |
| D-T36-07 | UI scope for badges/reprocess | T3-4a deferred badges; T3-6 row lists minimal UI | minimal badge+button; none (API only) | minimal badge+button, no redesign | Product | Yes (API milestone) |
| D-T36-08 | Meaning of “old citations resolve” | Citation table is T3-8; criterion cannot execute now | reword to old version/chunk resolvable; or make T3-8 a dependency | reword; keep T3-6 independent of T3-8 | Architecture | Yes for implementation, not acceptance |
| D-T36-09 | Backfill/reprocess rate limits and idempotency | Worker concurrency 2; no HTTP limiter; double-submit risk | per-workspace caps; idempotency keys; queue-only | idempotency keys + bounded per-workspace batch | Engineering+ops | Partially |
| D-T36-10 | `NO_EXTRACTABLE_TEXT` current-version behavior | `activateDocumentVersion` requires READY; no-text version cannot be current | keep previous current; expose status only; fail document | keep previous current, surface no-text status | Product | Partially |

## 12. Dependency graph and critical path

```
Published and reusable
  T3-1 Document/Version/PaperFile + composite tenancy
  T3-2 ExtractionRun/Page/Block + pointers + activateDocumentVersion
  T3-3 ChunkSet/DocumentChunk + activation
  T3-4a document.extract / document.chunk + strategies + activation
  T3-5 / T3-5a embedding planning, outbox, worker, Qdrant sink, reconciliation
  T3-4a↔T3-5 transactional integration

Missing for T3-6
  production Document/Version creation
  upload/save enqueue hook
  currentVersionId activation wiring
  POST reprocess endpoint
  status endpoint
  lazy/bounded backfill job
  Blob or S3-only storage decision
  UI badges/reprocess control

Decisions required
  D-T36-01, -02, -03, -04, -06, -08 (P1)
  D-T36-05, -07, -09, -10 (P2)

Downstream (not T3-6)
  T3-7 retrieval: canonical chunks + Qdrant search + RRF
  T3-8 citations: Citation table + resolver
  T4-2/T4-3/T4-5 citation attach/stream/UI
  T4-4 Conversation migration
```

Blocked by infrastructure: real Qdrant, real embedding model, Docling/OCR, worker
process, and Vercel Blob compatibility. Blocked by contracts: D-T36-01/02/04/06
and the T3-8 citation substrate for the acceptance phrase.

## 13. Prioritized blockers and risks

### P0 — none

### P1 — must be resolved before implementation

1. **D-T36-04 storage incompatibility** (Vercel Blob vs required `PaperFile` and
   S3-only pinned read; FK Restrict on replacement).
2. **D-T36-01 version/currentVersion ownership** (no production creator/caller).
3. **D-T36-02 reprocess semantics** (new run vs new version; no-text; engine).
4. **D-T36-03 backfill scope + D-31 unapproved**.
5. **D-T36-06 private-resource reprocess authorization**.
6. **D-T36-08 acceptance/citation dependency wording**.

### P2 — risks to manage

- Status endpoint contract and aggregation (D-T36-05).
- Dual ingestion paths (`/api/papers` vs `/api/w/[workspaceId]/files`) need one
  consistent hook and idempotency.
- Backfill/reprocess rate limits and worker concurrency (D-T36-09).
- Legacy `PaperFileExtract` cache invalidation must not be treated as canonical
  provenance.
- UI scope and accessibility (D-T36-07).
- Worker is optional; health does not report worker/Qdrant; embedding status can
  lag behind the daily reconciliation.
- 50 MB upload cap with no page cap; memory pressure on large PDFs.
- Audit events for reprocess/backfill are not defined.

### P3 — observations

- Historical numbering conflict in `PHASE-2-3-DEPENDENCY-RECOVERY-AUDIT.md`
  (T3-6 = embeddings) is stale; `PHASE-3` is authoritative.
- Some roadmap text still describes T3-4a as “awaiting audit”; T3-5/T3-5a and the
  integration reports are the current evidence.
- No T3-6-specific test scaffolding exists yet.
- Deployment documentation should state explicitly that document processing
  requires S3/MinIO unless Blob support is added.

## 14. Recommended implementation sequence

**Milestone 0 — decisions (blocking).** Resolve D-T36-01, -02, -03, -04, -06, -08.

**Milestone 1 — read-only status model (safe now).** Add a pure aggregation
service and `GET` endpoint over `Document`, `DocumentVersion`, active pointers,
`ExtractionRun`, `ChunkSet`/`DocumentChunk`, and `EmbeddingGeneration`. No schema
change, no writes. This can start once D-T36-05 is agreed.

**Milestone 2 — S3/MinIO ingestion (after D-T36-01/04).** Ensure `Document`
exists for a saved WorkspacePaper; create a `DocumentVersion` from an S3-backed
`PaperFile`; enqueue `document.extract` with an idempotency key; wire
`activateDocumentVersion` on `READY` per D-T36-01.

**Milestone 3 — reprocess endpoint (after D-T36-02/06).** Owner/admin endpoint;
same bytes → new `ExtractionRun` (retry), new bytes → new version; never
downgrade the current version; old version remains resolvable.

**Milestone 4 — bounded lazy backfill (after D-T36-03/09).** Cron/on-demand
enqueue for visible Workspace resources lacking a Document/version, with
per-workspace caps, idempotency keys, owner attribution, and no private/archived
leakage.

**Milestone 5 — minimal UI (after D-T36-07).** Badge and reprocess control only;
no redesign.

**Non-goals:** retrieval/RRF (T3-7), Citation model/resolver (T3-8), conversation
migration (T4-4), new extraction engines, Qdrant search, production model
selection, schema changes.

## 15. Final verdict

**`CONDITIONALLY READY`.**

The authoritative T3-6 scope is established and its T3-1–T3-5 dependencies are
satisfied and published. No P0 defect exists. Implementation must not begin until
the six P1 conditions above are resolved, most importantly the storage-backend
decision and the version/current-version contract. The read-only status model can
start earlier if the team accepts that it is independent of those decisions.

## 16. Exact inspected files and validation commands

**Key source inspected:** `packages/db/prisma/schema.prisma`;
`packages/db/src/{extraction,chunking,generation,embeddings}.ts`;
`apps/web/lib/documents/{document-task-handlers,extraction-runtime,chunking-runtime,generation-runtime,extraction-strategy,page-extraction}.ts`;
`apps/web/lib/{private-storage,paper-file-replacement,paper-access,retrieval,workspace-context,api-workspace}.ts`;
`apps/web/lib/background/{task-types,workspace-guard,config,store}.ts`;
`apps/web/lib/embedding/{config,sink,index-task-handler,reconcile}.ts`;
`apps/web/lib/qdrant/{client,config}.ts`;
`apps/web/app/api/papers/route.ts`,
`apps/web/app/api/papers/[paperId]/{save,file,route}.ts`,
`apps/web/app/api/w/[workspaceId]/files/route.ts`,
`apps/web/app/api/w/[workspaceId]/retrieval/route.ts`,
`apps/web/app/api/health/route.ts`,
`apps/web/app/api/cron/embedding-reconcile/route.ts`;
`packages/core/src/{permissions,page-extraction}.ts`.

**Documentation inspected:** the files listed in §2.1.

**Commands executed:** `git status/rev-parse/diff`; `prisma validate`;
`prisma migrate deploy/status` on disposable `rf_t36_*` databases; targeted
Vitest suites and full web/db/core suites; `pnpm -r lint`. No Docker, no
non-disposable database, no source modifications.
