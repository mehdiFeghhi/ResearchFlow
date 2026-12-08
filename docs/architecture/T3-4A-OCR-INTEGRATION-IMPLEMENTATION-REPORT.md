# T3-4a OCR Integration — Implementation Report

> **SUPERSEDED IN PART (2026-12-08):** The direct-page OCR adapter described
> here was retired when Docling became the structured parser. OCR is now
> consumed through Docling's VLM pipeline (`STRUCTURED_WITH_OCR`); the parser,
> page acquisition and OCR model provenance are separate. This report remains
> as historical evidence for the original pipeline behavior and tests. See
> `T3-4A-OCR-DOCLING-INTEGRATION-IMPLEMENTATION-REPORT.md` and ADR-043.

**Status:** **IMPLEMENTED AND LOCALLY VERIFIED (mocked OCR providers).** Live OCR provider deployment and live object-storage reads were not verified.
**Date:** 2026-12-08
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**HEAD:** `822ccbfcbf9c8cc93a88032cae9bff05de67e13c`
**Decision:** ADR-042 (`ARCHITECTURAL_DECISIONS.md`)
**Contract:** `OCR-INTEGRATION.md`

---

## 1. Executive summary

T3-4a now supports optional external OCR while preserving one canonical document pipeline. Direct `unpdf` extraction remains primary. Pages with no usable direct text (empty or whitespace-only) are routed to OCR only when a server-side provider is configured. Direct and OCR pages merge into the same `ExtractionRun` / `ExtractedPage` / `ExtractionBlock` / `ChunkSet` / `DocumentChunk` / `activateGeneration` flow.

No OCR-specific queue, worker, chunker, persistence model, activation path or tenant model was added. OCR is an adapter plus configuration, not a second architecture.

The previously open OD-04/AC-19 policy is resolved:

- no usable text anywhere and no retryable OCR failure → `NO_EXTRACTABLE_TEXT`, no chunk set, no lingering `PROCESSING`;
- zero-block and whitespace-only pages follow the same policy;
- mixed documents with usable text continue through normal chunking; page-level `DIRECT_TEXT` / `OCR` / `NO_TEXT` / `OCR_FAILED` sources make coverage explicit;
- OCR confidence, provider/version and geometry are stored only when supplied; none is fabricated.

Additive migration `20261208130000_t3_4a_ocr_provenance` adds page provenance and the `NO_EXTRACTABLE_TEXT` enum value. No existing row is rewritten.

**Verdict: PASS** for implementation and deterministic mocked-provider verification. Live OCR deployment, live MinIO/S3 reads and a production worker process remain unverified and are explicitly outside this verification claim.

---

## 2. Git baseline

| Item | Value |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `822ccbfcbf9c8cc93a88032cae9bff05de67e13c` |
| Upstream | `origin/feat/t3-3-chunk-persistence` |
| Divergence | `0 0` at start |
| Working tree | Existing uncommitted T3-4a work plus this OCR extension |
| Pre-existing untracked | `docs/product/` preserved |
| Git delivery | No stage, commit, push, reset, clean, stash, merge or branch switch |

---

## 3. Documentation and decisions inspected

- `T3-4A-SCOPE-AND-READINESS-REPORT.md` (OD-04, AC-19)
- `T3-4A-DOCUMENT-INTELLIGENCE-IMPLEMENTATION-REPORT.md`
- `T3-4A-DOCUMENT-INTELLIGENCE-INDEPENDENT-ACCEPTANCE-AUDIT.md` (P2 findings)
- `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §5/§10
- `ARCHITECTURAL_DECISIONS.md` (ADR-002/003/015/022/025/027/037/042)
- `DOCUMENT_INTELLIGENCE.md`
- `DATA_MODEL.md`
- `DEVELOPMENT_ROADMAP.md`, `IMPLEMENTATION_PLAN.md`
- Existing extraction/chunk/storage/worker/generation code and tests

No unrelated future-phase capability was implemented.

---

## 4. Architecture

```
Pinned PDF bytes
  -> direct unpdf page extraction
  -> usable text? (NUL-stripped, non-whitespace)
       yes -> DIRECT_TEXT page
       no  -> OCR configured?
                yes -> external provider (selected pages only)
                         -> OCR page text/confidence/provider  -> OCR
                         -> empty -> NO_TEXT
                         -> failure -> OCR_FAILED
                no  -> NO_TEXT
  -> canonical ExtractedPage/ExtractionBlock
  -> existing ChunkSet/DocumentChunk
  -> existing activateGeneration
```

Direct pages are never replaced by OCR. Page order and numbering are preserved. Blocks inherit page-level provenance; there is no separate OCR block model.

### 4.1 No-text policy

- No usable text and no retryable OCR failure → `DocumentVersion.status = NO_EXTRACTABLE_TEXT`.
- The succeeded extraction run may be activated page-only; no empty/fake `ChunkSet` is created and `activeChunkSetId` stays `NULL`.
- `PROCESSING` is not left behind.
- A previous `READY` generation is never downgraded; the outcome reports previous-generation retention.
- Zero-block and whitespace-only pages converge on the same path.

### 4.2 Mixed / partial extraction

- If at least one page has usable text (direct or OCR), normal chunking and activation run.
- `READY` retains its existing meaning “an active chunk set exists”; it does not claim every physical page has text.
- `NO_TEXT` and `OCR_FAILED` page rows make partial coverage explicit.
- No partial `DocumentVersionStatus` was added; the existing `READY` state plus page provenance is the smallest representation.

### 4.3 OCR failure semantics

| Failure | Adapter behavior | Handler behavior |
|---|---|---|
| Connection | retry up to `OCR_MAX_RETRIES` | No text anywhere → run/version FAILED (retryable). Direct text exists → direct pages continue; failed pages `OCR_FAILED`. |
| Timeout | retry, then `RETRY_EXHAUSTED` | Same as connection. |
| 401/403 | `AUTH_FAILED`, no adapter retry | Same page-level policy; the BackgroundTask policy may still retry the task. |
| Invalid/malformed JSON/schema | `INVALID_RESPONSE`, no adapter retry | Same page-level policy. |
| 5xx/429/408/425 | retry, then `RETRY_EXHAUSTED` | Same page-level policy. |
| SSRF/endpoint rejection | `ENDPOINT_REJECTED`, no retry | Same page-level policy. |

A successful direct-text page is never marked corrupted because an additional OCR page failed. When no usable text exists and OCR failed, the existing `BackgroundTask` retry creates a new `ExtractionRun`.

---

## 5. Configuration and security

Server-side environment only; no member/Workspace configuration endpoint.

| Variable | Behavior |
|---|---|
| `OCR_ENABLED` | Must be exactly `true`. Default `false`. |
| `OCR_SERVICE_URL` | Public HTTPS URL. Missing/invalid/non-HTTPS/credential-bearing values disable OCR without failing direct extraction. |
| `OCR_API_KEY` | Optional bearer token; never exposed to clients or logs. |
| `OCR_TIMEOUT_MS` | Per-attempt timeout, default 30,000 ms (1,000–120,000). |
| `OCR_MAX_RETRIES` | Additional retries, default 2 (0–5). |

- Endpoint transport uses the existing `safeFetchUrl` SSRF layer: DNS/IP classification, pinned connection, HTTPS-only, redirects refused, 8 MiB response cap.
- Private/loopback/link-local/metadata destinations are rejected. A private self-hosted OCR service requires a future explicit security decision.
- No API key, URL or provider response body/text is logged.
- No settings subsystem or browser-visible OCR configuration was added.

---

## 6. Provider contract

Provider-independent `OcrProvider` interface. Default HTTPS adapter:

```
POST <OCR_SERVICE_URL>
Content-Type: application/pdf
Accept: application/json
X-OCR-Protocol-Version: 1
X-OCR-Page-Numbers: 3,7
X-OCR-Page-Count: 10
Authorization: Bearer <optional key>
Body: pinned PDF bytes
```

Response:

```json
{
  "provider": "name",
  "version": "optional",
  "pages": [{
    "pageNumber": 3,
    "text": "...",
    "confidence": 0.91,
    "bbox": { "x": 72, "y": 100, "w": 468, "h": 24 }
  }]
}
```

- Only requested page numbers are accepted; duplicate/unexpected pages invalidate the response.
- Missing requested pages become `MISSING_PAGE`.
- `confidence` must be finite in `[0,1]`; `bbox` is optional top-left page-relative PDF points.
- The full PDF is transmitted with the page selection because the generic contract does not assume a page-rendering provider. Providers must process only the listed pages. This is documented in `OCR-INTEGRATION.md`; a page-image adapter can replace the transport behind the same interface.

---

## 7. Schema and migration

**Additive migration:** `packages/db/prisma/migrations/20261208130000_t3_4a_ocr_provenance/migration.sql`

- New enum `PageTextSource`: `DIRECT_TEXT`, `OCR`, `NO_TEXT`, `OCR_FAILED`.
- `DocumentVersionStatus` gains `NO_EXTRACTABLE_TEXT`.
- `ExtractedPage` gains:
  - `textSource` (`NOT NULL DEFAULT 'DIRECT_TEXT'`)
  - `ocrConfidence` (`DOUBLE PRECISION`, CHECK 0..1)
  - `ocrProvider` / `ocrProviderVersion` (`TEXT NULL`)
  - `ocrError` (`TEXT NULL`)
- Index `(workspaceId, extractionRunId, textSource)`.

No destructive operation, data rewrite, new table, vector column or Qdrant change. Historical pages default to `DIRECT_TEXT`.

**Migration evidence:**

- Fresh DB: all **62** migrations applied, 0 failed.
- Upgrade rehearsal: an existing 61-migration disposable DB applied the new migration as the 62nd, 0 failed.
- `prisma migrate diff`: **No difference detected**.
- `prisma validate`: valid.

---

## 8. Files changed / added

### New implementation

- `apps/web/lib/documents/ocr/types.ts`
- `apps/web/lib/documents/ocr/config.ts`
- `apps/web/lib/documents/ocr/client.ts`
- `apps/web/lib/documents/ocr/merge.ts`
- `apps/web/lib/documents/ocr/provider.ts`
- `packages/db/prisma/migrations/20261208130000_t3_4a_ocr_provenance/migration.sql`

### New tests

- `apps/web/lib/documents/ocr/config.test.ts`
- `apps/web/lib/documents/ocr/client.test.ts`
- `apps/web/lib/documents/ocr/merge.test.ts`
- `packages/db/tests/ocr-provenance.db.test.ts`

### Modified implementation

- `packages/db/prisma/schema.prisma`
- `packages/db/src/extraction.ts`
- `packages/db/package.json`
- `packages/core/src/page-extraction.ts`
- `packages/core/tests/page-extraction.test.ts`
- `apps/web/lib/documents/page-extraction.ts`
- `apps/web/lib/documents/page-extraction.test.ts`
- `apps/web/lib/documents/document-task-handlers.ts`
- `apps/web/lib/documents/document-task-handlers.db.test.ts`
- `apps/web/lib/env.ts`
- `apps/web/lib/logging/types.ts`
- `.env.example`

### Documentation

- `docs/architecture/ARCHITECTURAL_DECISIONS.md` (ADR-042 + delivery register)
- `docs/architecture/DATA_MODEL.md`
- `docs/architecture/DOCUMENT_INTELLIGENCE.md`
- `docs/architecture/PHASE-3-ARCHITECTURE-DECISION-REPORT.md`
- `docs/architecture/DEVELOPMENT_ROADMAP.md`
- `docs/architecture/IMPLEMENTATION_PLAN.md`
- `docs/architecture/T3-4A-SCOPE-AND-READINESS-REPORT.md` (OD-04 resolution)
- `docs/architecture/T3-4A-DOCUMENT-INTELLIGENCE-IMPLEMENTATION-REPORT.md` (addendum)
- `docs/architecture/OCR-INTEGRATION.md`
- `docs/architecture/T3-4A-OCR-INTEGRATION-IMPLEMENTATION-REPORT.md` (this report)

No unrelated product area was modified.

---

## 9. Tests and verification

All commands executed on 2026-12-08 against disposable PostgreSQL 16 databases. No development database was reset.

| Command | Result |
|---|---|
| `pnpm --filter @paper-viewer/core test` | **19 files / 185 tests passed** |
| `pnpm --filter @paper-viewer/storage test` | **2 files / 2 tests passed** |
| `pnpm --filter @paper-viewer/db exec vitest run --maxWorkers=1 --no-file-parallelism` (all `*_TEST_DATABASE_URL`) | **30 files / 287 tests passed, 0 failed** |
| `pnpm --filter @paper-viewer/web exec vitest run --maxWorkers=1 --no-file-parallelism` (DB-gated env split) | **178 files / 1486 tests passed, 0 failed** |
| Targeted OCR/config/page suite | **4 files / 28 tests passed** |
| Targeted document handler DB suite | **16 tests passed** |
| `pnpm -r lint` | passed |
| `prisma validate` | valid |
| `prisma migrate diff` | no difference |
| `pnpm build` | success |
| `git diff --check` | clean |

New tests cover:

1. Direct-text PDF with OCR disabled.
2. Fully scanned PDF with OCR disabled → `NO_EXTRACTABLE_TEXT`.
3. Fully scanned PDF with OCR success → canonical chunks/activation.
4. Mixed direct + OCR pages → ordered merge and chunking.
5. Page ordering after merge.
6. Direct/OCR provenance.
7. OCR confidence/geometry persistence and invalid geometry nulling.
8. Zero-block no-text.
9. Whitespace-only no-text.
10. OCR connection failure.
11. OCR timeout.
12. OCR authentication failure.
13. Malformed/malformed-schema OCR response.
14. OCR retry exhaustion.
15. Duplicate extract/chunk execution and idempotency.
16. Existing workspace isolation tests plus foreign-workspace handler rejection.
17. Existing atomic activation/generation suites.
18. Direct pages preserved when OCR fails for another page.

All OCR provider tests use mocked `fetch` responses; no live OCR service is required or claimed.

---

## 10. Implemented and verified

- Optional server-side OCR configuration with safe disable behavior.
- Provider-independent OCR adapter and normalized response contract.
- Page-level routing based on usable direct text (empty and whitespace-only normalized).
- Ordered merge into the existing page-aware extraction contract.
- Page-level `DIRECT_TEXT` / `OCR` / `NO_TEXT` / `OCR_FAILED` provenance.
- Nullable confidence/provider/provider-version/error fields; no fabricated values.
- Direct pages untouched by OCR.
- `NO_EXTRACTABLE_TEXT` deterministic outcome with no empty chunk set and no lingering `PROCESSING`.
- Mixed partial extraction continues through normal chunking and activation.
- Bounded adapter retries and BackgroundTask-based retry for no-text OCR failure.
- No OCR-specific persistence, chunking, activation, queue or authorization path.
- Additive migration, fresh/upgrade application, zero schema drift.
- Full core/storage/DB/web regression suites, lint, build and diff hygiene.

## 11. Implemented but not verified against live infrastructure

- **Live OCR provider:** only mocked HTTP responses were tested. No live provider was selected, configured or deployed.
- **Live MinIO/S3:** pinned PDF reads are still injected/mocked in tests; no live bucket was exercised.
- **Standalone production worker process:** the existing worker engine is regression-tested; the production process was not run against a live OCR provider.
- **Private/self-hosted OCR endpoint:** deliberately blocked by the current SSRF/HTTPS policy until a separate security decision.

## 12. Deferred by design

- Docling/structured extraction (T3-4b).
- OCR provider selection/deployment and page-image rendering transport.
- Upload/reprocess/status endpoints and lazy backfill (T3-6).
- Embeddings (T3-5), Qdrant (T3-5a), hybrid retrieval (T3-7), citations (T3-8).
- Document UI, badges and OCR provider settings.

## 13. Remaining risks

1. **Full-PDF transmission with page selection.** The generic adapter sends the pinned PDF plus page numbers rather than page images. This is documented; providers must process only the requested pages. A future page-image adapter can remove this limitation behind the same interface.
2. **S3/MinIO-oriented pinned reads.** Pre-existing T3-1 `PaperFile` behavior; Blob-only deployments cannot supply a `DocumentVersion.paperFileId`.
3. **Mixed partial extraction uses `READY` plus page sources.** No `PARTIAL` version status was added; downstream consumers must inspect page `textSource` for coverage. This is documented in `DATA_MODEL.md` and ADR-042.
4. **Authentication failures may still be retried by the generic BackgroundTask policy.** The adapter itself does not retry 401/403.
5. **Live OCR quality/availability is unverified**; mocked tests prove pipeline behavior, not provider accuracy.
6. **No page-count cap in the worker.** Existing upload-size limits and future T3-6 bounds remain relevant.

---

## 14. Final verdict

**PASS** for the authorized implementation and mocked-provider verification scope.

Rationale: the unified pipeline requirement is satisfied; direct and OCR text converge on the same canonical persistence/chunking/activation path; no OCR-specific architecture was introduced; the OD-04/AC-19 no-text decision is implemented and documented; zero-block and whitespace-only behavior is consistent; additive migration, full tests, lint, build and migration drift checks pass.

This is not a claim that a live OCR provider or live object storage was verified.

**No commit or push has been performed. The implementation is awaiting review and independent acceptance.**
