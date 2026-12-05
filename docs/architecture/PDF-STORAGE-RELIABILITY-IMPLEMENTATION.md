# PDF Storage Reliability & Fail-Closed Upload — Implementation Report

**Date:** 2026-12-03  
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`  
**Branch:** `feat/llm-api-key-encryption`  
**Baseline HEAD:** `c04eccd01e73af0bb7373f029dc62e6912795c57`  
**Status:** Code-level correction implemented and verified with mocked storage. Real private-storage verification is **BLOCKED** because no storage backend or credentials are available in this environment.

---

## 1. Original RCA and Confirmed Root Cause

The investigation in `docs/architecture/PDF-READABILITY-ROOT-CAUSE-INVESTIGATION.md` confirmed:

- The running deployment has no private storage backend (`S3_*` and `BLOB_READ_WRITE_TOKEN` absent).
- `storePrivatePdf()` throws `No private storage backend configured`.
- `POST /api/papers` caught that error, logged it, and returned HTTP 200.
- The new `Paper`/`WorkspacePaper` rows remained, but no `PaperFile` or `blobUrl` was written.
- Local uploads have no `arxivId`/`pdfUrl`, so no later fallback exists.
- URL/arXiv imports retain a source identifier and can re-fetch, which masked the same storage failure.

This implementation addresses the false-positive success and the missing byte-level contract. It does **not** add extraction states, OCR, queues, or schema changes.

---

## 2. Storage Backend Selected and Rationale

No new storage framework was introduced. The existing abstraction remains authoritative:

- `packages/storage/src/pdf-storage.ts` — S3-compatible adapter (`@aws-sdk/client-s3`).
- `apps/web/lib/private-storage.ts` — unified S3/Blob contract, integrity and privacy verification.
- S3/MinIO is the documented self-hosted default (`docs/DEPLOYMENT.md`, `docker-compose.prod.yml`).
- Vercel Blob remains the alternative when `BLOB_READ_WRITE_TOKEN` is present.

**Selected approach:** keep the existing abstraction; no adapter or schema changes. For this environment, S3/MinIO is the recommended backend, but it was not configured because:

- no `S3_*` or `BLOB_*` credentials are available;
- Docker is not installed (`docker: command not found`);
- no MinIO/S3 process is listening on `:9000`;
- no `.env` values may be invented.

Runtime storage verification is therefore **BLOCKED**, not passed.

---

## 3. Required Environment Configuration

Exactly one private backend must be configured. The application does **not** fall back to public/local filesystem storage.

### Option A — S3-compatible / MinIO (recommended for self-hosting)

| Variable | Required | Purpose |
|---|---|---|
| `S3_ENDPOINT` | Yes for S3 | S3/MinIO endpoint URL |
| `S3_ACCESS_KEY_ID` | Yes for S3 | Access key |
| `S3_SECRET_ACCESS_KEY` | Yes for S3 | Secret key |
| `S3_BUCKET` | No (default `paper-pdfs`) | Private bucket name |
| `S3_REGION` | No (default `us-east-1`) | Signing region |
| `S3_FORCE_PATH_STYLE` | No (default `true`) | Required by many MinIO deployments |

### Option B — Vercel Blob

| Variable | Required | Purpose |
|---|---|---|
| `BLOB_READ_WRITE_TOKEN` | Yes for Blob | Private Blob store token |

If neither is present, uploads now fail before creating a Paper row with HTTP 503 and code `storage_unavailable`.

No credentials or endpoint values were added to the repository.

---

## 4. Files Changed

### Application code

- `apps/web/app/api/papers/route.ts`
  - byte validation for both paths;
  - storage preflight;
  - fail-closed storage handling;
  - structured error responses with correlation IDs;
  - private object write before Paper publication;
  - one-transaction Paper + `PaperFile`/`blobUrl` persistence;
  - no Paper rollback and no immediate object deletion on metadata failure;
  - duplicate attachment now stores bytes when only remote provenance exists.
- `apps/web/lib/private-storage.ts`
  - `PrivateStorageNotConfiguredError`;
  - `isPrivateStorageConfigured()` / `assertPrivateStorageConfigured()`;
  - explicit preflight inside `storePrivatePdf()`;
  - immediate unreferenced-object cleanup removed; failed metadata writes retain the object.
- `packages/core/src/upload-validation.ts`
  - `hasPdfSignature()` and `validatePdfBytes()`;
  - `validatePdfUpload()` now verifies byte content when bytes are supplied.
- `apps/web/components/paper-upload-form.tsx`
  - maps `storage_unavailable` / `storage_failed` to localized actionable messages.
- `apps/web/messages/en.json`
- `apps/web/messages/zh.json`

### Tests

- `apps/web/app/api/papers/route.test.ts` (new)
- `apps/web/lib/private-storage.test.ts`
- `packages/core/tests/upload-validation.test.ts`

### Documentation

- `docs/architecture/PDF-STORAGE-RELIABILITY-IMPLEMENTATION.md` (this report)

**No schema, migration, parser, OCR, queue, viewer, or infrastructure files were changed.**

> Concurrent unrelated Observability work is present in the working tree (`schema.prisma`, the Observability migration, `apps/web/lib/logging/`, and other shared files). It is preserved separately and is not part of the PDF concurrency change set. `apps/web/app/api/papers/route.ts` and `apps/web/lib/private-storage.ts` contain both the PDF changes and preserved observability instrumentation.

---

## 5. Upload Behavior — Before and After

### Before

1. Parse multipart bytes.
2. Validate filename/MIME/size only.
3. Create `Paper` + `WorkspacePaper` transaction.
4. Call `storePdfBytes()`.
5. If storage failed: log and continue.
6. Return HTTP 200 with a Paper that has no bytes.

### After

1. Parse multipart bytes.
2. Validate filename/MIME/size **and `%PDF-` signature**.
3. Resolve metadata/duplicate state.
4. If a duplicate already has workspace-owned bytes, return the existing row without rewriting.
5. If storage is not configured, return **503 `storage_unavailable` before any Paper write**.
6. For a new Paper, generate the id locally and **write the private object before publishing any Paper row**.
7. Create `Paper`, `WorkspacePaper`, `LibraryResource`, topic links, and `PaperFile`/`blobUrl` in one database transaction.
8. If object storage fails: return **502 `storage_failed`**; no Paper was published.
9. If the database transaction fails after object storage: retain the object, return **500 `paper_persist_failed`**, and publish no Paper.
10. Return 200 only after durable storage and metadata persistence succeed.

**Why the ordering changed:** the previous design committed a visible Paper first, then stored the object, then rolled the Paper back on failure. Another request could discover and adopt that Paper during the storage window, so rollback could delete the adopter’s work. Storing first and publishing atomically removes the rollback window entirely.

### Error contract

```json
{
  "error": "storage_unavailable",
  "message": "Private PDF storage is not configured on this deployment. ...",
  "correlationId": "..."
}
```

- No storage endpoint, bucket, credential, provider message, or stack trace is returned.
- Logs contain only correlation ID, workspace/paper IDs, and stable error name/code.

---

## 6. URL/arXiv Behavior — Before and After

### Before

- Downloaded bytes were written to storage through the same helper.
- Storage failure was caught by the shared post-commit `try/catch` and HTTP 200 was returned.
- The paper remained readable through `arxivId`/`pdfUrl`, hiding the persistence failure.
- A separate early arXiv duplicate lookup could return success without storing bytes.

### After

- Downloaded bytes are validated with the same `%PDF-`/size contract as local uploads.
- The early duplicate shortcut was removed; duplicate handling now goes through the shared duplicate path.
- If the duplicate already has durable workspace-owned bytes, it returns the existing row.
- If the duplicate has only remote provenance (`arxivId`/`pdfUrl`), the uploaded/downloaded bytes are stored and `PaperFile`/`blobUrl` is written.
- Any storage failure returns 502/503; the remote fallback no longer turns it into a success.
- `arxivId`/`pdfUrl` are still persisted on new papers, so the viewer/text fallback remains available after successful ingestion.

---

## 7. Data Consistency Handling

PostgreSQL and S3-compatible storage cannot participate in one atomic transaction. The implementation removes the dangerous compensation entirely: it writes the object first, then publishes all database references in one transaction. There is no Paper rollback and no immediate object deletion.

| Scenario | Handling |
|---|---|
| No backend configured | Preflight 503 before Paper creation (local and URL paths) |
| Object write fails before Paper publication | Return 502 `storage_failed`; no Paper exists |
| Object write succeeds, database transaction fails | Retain the object, return 500 `paper_persist_failed`; no Paper exists |
| Duplicate attachment, storage fails | Existing Paper/metadata untouched; return 502 |
| Duplicate attachment, metadata transaction fails | Existing Paper/metadata transaction rolls back; object retained |
| Duplicate already has stored bytes | No rewrite; returns existing row |
| Duplicate has only `arxivId`/`pdfUrl` | Bytes are stored; remote provenance is not treated as durable storage |
| Two requests write the same content-addressed key | Both may write identical bytes; no request deletes the key |
| Retry after a failed storage write | No Paper/file reference was persisted; retry is safe (a new Paper id selects a new key) |
| Retry after metadata failure, **duplicate attachment** | Same `paperId` and `sha256` select the same key; the retry overwrites identical bytes and creates metadata |
| Retry after metadata failure, **new Paper upload** | A new random `paperId` selects a **different** key, so the retained object is not reused; it remains an orphan for reconciliation |
| Process crash after object write, before DB transaction | Orphan object; no Paper exists. Retained for future reconciliation |
| Process crash after DB commit | Paper/file reference is durable; retry finds the stored bytes or duplicate |
| Cleanup after metadata failure | None. The object is retained rather than risking deletion of a concurrent reference |

### 7.1 B-1 correction — publish only after storage

**Root cause:** the previous flow committed a discoverable `Paper`, then attempted storage, then deleted the Paper on failure. A concurrent request could adopt the Paper in that window, and the rollback would cascade-delete the adopter’s `WorkspacePaper`, `LibraryResource`, and `PaperFile`.

**Correction:**

- Generate `paperId` with `randomUUID()` before storage.
- Call `storePrivatePdf()` with that id before creating any Paper row.
- In one transaction, create `Paper`, `WorkspacePaper`, `LibraryResource`, topic links, and either the S3 `PaperFile` or the Blob `blobUrl`.
- Never run `Paper.delete()` as a storage-failure compensation.
- A database failure leaves only an unreferenced object; it cannot delete or invalidate another request’s Paper.

**Guarantee:** a Paper becomes visible to `findLibraryDuplicate()` only after its private object and all database references are durable. No competing request can adopt a Paper that the failing request is allowed to roll back.

### 7.2 B-2 correction — retain instead of check-then-delete

**Root cause:** `deletePrivatePdfIfUnreferenced()` counted references and then deleted the object. A concurrent writer could create a reference after the count and before the delete, producing a dangling `PaperFile`/`blobUrl`.

**Correction:**

- Removed the immediate `deletePrivatePdfIfUnreferenced()` cleanup path entirely.
- Metadata failures retain the content-addressed object.
- No zero-reference snapshot is treated as proof that no in-flight writer exists.
- No request deletes a private PDF object because its own database write failed.
- Verification failures in `storePrivatePdf()` also no longer delete the object: a concurrent writer may use the same content-addressed key. The request still throws, so no reference is persisted.

**Trade-off:** failed metadata writes can leave orphan objects. This is deliberate: retaining an object is recoverable; deleting another request’s object is data loss. A future reconciliation job can list `workspaces/{workspaceId}/papers/{paperId}/...` objects with no `PaperFile`/`blobUrl` reference and apply an explicit grace period before deletion.

### 7.3 Crash recovery

| Crash point | Result |
|---|---|
| During object write | No Paper; partial/absent object; existing data untouched |
| After object write, before DB transaction | Orphan object; no Paper |
| During DB transaction | Transaction rolls back; orphan object |
| After DB commit | Consistent Paper + `PaperFile`/`blobUrl`; request may need retry for response |
| During duplicate attachment transaction | Existing Paper untouched; orphan object possible |
| During metadata failure response | Object retained; only a duplicate-attachment retry can reuse its key |

No distributed transaction framework, queue, or schema table was introduced. **No schema change or migration was required** for these concurrency guarantees.

### 7.4 Object-key semantics and retry behavior (audit correction)

The object key is **paper-scoped, not global content addressing**:

- S3/MinIO: `createPdfObjectKey()` → `workspaces/{workspaceId}/papers/{paperId}/files/{sha256}.pdf`
  (`packages/storage/src/pdf-storage.ts`).
- Vercel Blob: `createPrivateBlobPath()` → `workspaces/{workspaceId}/papers/{paperId}/{sha256}.pdf`
  (`apps/web/lib/private-storage.ts`).

Consequences verified in code:

| Question | Verified behavior |
|---|---|
| Does the key depend on `paperId`? | Yes, in both backends. `workspaceId` and `sha256` are also included. |
| Do duplicate uploads use the same key? | For an existing Paper reached through the duplicate-attachment path, yes: the same `paperId` + `sha256` produce the same key. Two different Papers holding identical bytes produce different keys. |
| Can a new-Paper retry reuse the retained object? | **No.** `/api/papers` generates `randomUUID()` per request, so a retry after metadata failure selects a new key. The first object remains an orphan. |
| Can concurrent writers share a key? | Only when they target the same `workspaceId` + `paperId` + `sha256` (duplicate attachment). New-Paper uploads get distinct random ids and distinct keys. Writes are identical bytes, and no path deletes the key, so sharing is safe. |
| Are S3 and Blob retry semantics equivalent? | Yes. Both keys include `paperId`; both therefore fail to reuse a new-Paper retry and both can reuse a duplicate-attachment retry. |
| Can an object written for one Workspace be referenced by another? | No. The key starts with `workspaces/{workspaceId}/`, every read calls `assertReferenceInWorkspace`, and `PaperFile` is queried by `ownerWorkspaceId`. |

The previous claim that “retry can reuse a retained object” is therefore only true for the duplicate-attachment path. For a brand-new Paper it is false. Fixing that would require changing the key to exclude the random `paperId` (a storage redesign) or persisting the generated id across retries; neither is part of this change set.

---

## 8. PDF Validation Changes

`packages/core/src/upload-validation.ts` now exports:

- `hasPdfSignature(bytes)` — searches for `%PDF-` within the first 1024 bytes (readers tolerate small leading junk).
- `validatePdfBytes({ bytes, maxBytes })` — rejects empty content, oversized content, and non-PDF content.
- `validatePdfUpload({ ..., bytes? })` — preserves the existing filename/MIME/size rules and additionally verifies bytes when supplied.

Behavior:

- Local multipart uploads always pass actual bytes.
- URL downloads always pass actual bytes.
- HTML error pages or arbitrary binary content renamed `.pdf` are rejected with HTTP 400.
- A valid PDF with an incorrect client MIME type is still rejected by the existing MIME contract; byte validation cannot override the declared type.
- A valid PDF with no extractable text is **not** rejected; text extraction/OCR remain separate concerns.

---

## 9. Tests Added or Modified

### `packages/core/tests/upload-validation.test.ts`

13 tests covering:

- valid PDF accepted;
- arbitrary bytes renamed `.pdf` rejected;
- HTML renamed `.pdf` rejected;
- MIME claim cannot bypass byte validation;
- MIME mismatch rejected even with valid bytes;
- legacy metadata-only validation retained;
- size limit enforced on declared and actual bytes;
- signature found within the first KiB;
- empty content rejected;
- URL/byte validation helper behavior.

### `apps/web/app/api/papers/route.test.ts` (new)

15 tests covering:

- local upload success only after `storePrivatePdf` + `PaperFile` metadata;
- no Paper is published while storage is pending (another request cannot adopt it);
- storage failure publishes no Paper and performs no rollback/delete;
- missing backend returns 503 before Paper creation;
- HTML renamed `.pdf` returns 400 with no DB write;
- metadata failure after storage retains the object and publishes no Paper;
- URL/arXiv success stores bytes and keeps `arxivId`/`pdfUrl`;
- URL storage failure is propagated, not masked by remote fallback;
- remote HTML response rejected;
- duplicate with stored bytes does not rewrite;
- duplicate with only remote provenance attaches bytes;
- existing Paper is untouched when attachment storage fails;
- two concurrent attachments, one failing, leave the successful file intact;
- a metadata-failure retry succeeds. **Limitation:** this test proves only that a retry can complete; it does not prove same-key reuse for a new-Paper upload, which the implementation does not provide.

### `apps/web/lib/private-storage.test.ts`

25 tests (existing + new) covering:

- configuration detection for S3/Blob/none;
- `PrivateStorageNotConfiguredError`;
- existing integrity/privacy/fail-closed guarantees;
- absence of any immediate unreferenced-object deletion path.

---

## 10. Commands Executed and Results

All commands were run from `/home/mehd/Researcher_Lab/paper-viewer`.

| Command | Result |
|---|---|
| `pnpm --filter @paper-viewer/core exec vitest run tests/upload-validation.test.ts` | **PASS** — 13 tests |
| `pnpm --filter @paper-viewer/web exec vitest run app/api/papers/route.test.ts lib/private-storage.test.ts` | **PASS** — 40 tests (15 route + 25 storage) |
| `pnpm --filter @paper-viewer/web exec vitest run app/api/papers/route.test.ts app/api/papers/ssrf.test.ts 'app/api/papers/[paperId]/file/route.test.ts' lib/private-storage.test.ts lib/paper-text.test.ts lib/pdf-snapshot.test.ts lib/library-access-composition.test.ts lib/library-resource-creation-paths.test.ts` | **PASS** — 8 files, 69 tests |
| `pnpm --filter @paper-viewer/core test` | **PASS** — 14 files, 116 tests |
| `pnpm --filter @paper-viewer/core lint` | **PASS** (`tsc --noEmit`) |
| `pnpm --filter @paper-viewer/web lint` | **PARTIAL** — no errors in the PDF change files; concurrent observability files fail typecheck (`lib/audit.ts`, `lib/logging/*`, `instrumentation.ts`, and an unrelated `ssrf.test.ts` arity change). |
| `git diff --check` | **PASS** |
| Isolated `pnpm --filter @paper-viewer/web build` | **BLOCKED** — the build now fails in concurrently added `apps/web/lib/logging/sink.ts` because Webpack cannot handle its `node:fs` / `node:path` imports in the client bundle. This is outside the PDF storage change set. |

### Exact PDF code-level acceptance

The two RCA PDFs were available and were run through the new validation and the existing extractor in memory:

| PDF | Bytes | SHA-256 | Validation | Pages | Chars |
|---|---:|---|---|---:|---:|
| `FlashAttention-2.pdf` | 1,660,578 | `4aa8935d…d5868` | `{ ok: true }` | 14 | 40,762 |
| PagedAttention PDF | 1,459,631 | `55b3b324…7469e` | `{ ok: true }` | 16 | 82,238 |

This confirms the new byte contract accepts the real articles and the parser still extracts text. It does **not** confirm durable storage.

---

## 11. Real Storage Integration Test Results

**BLOCKED.**

- No `S3_*` or `BLOB_READ_WRITE_TOKEN` is configured.
- Docker is unavailable (`docker: command not found`), so a local MinIO container could not be started.
- No MinIO/S3 process is listening on `:9000`.
- No credentials or deployment access were available.

Therefore the following acceptance checks were **not** performed against a real backend:

1. durable private write;
2. read-back and SHA-256 equality;
3. delete/cleanup against a real object store;
4. `PaperFile` ownership verification in a live database;
5. viewer access through `/api/papers/:id/file`;
6. URL/arXiv ingestion producing an equivalent stored object.

The mocked tests verify the route contract and failure propagation, **not** real deployment configuration.

---

## 12. Remaining Limitations

1. **Real storage remains unverified** until S3/MinIO or Vercel Blob is configured.
2. **Orphan objects are retained** when the database transaction fails after object storage. No automatic reconciliation/grace-period collector was added; this is deliberate to avoid deleting a concurrent writer's object.
3. **No explicit extraction/readability state** was added; that remains a separate design task.
4. **Full Next production build is currently blocked by concurrent Observability work**: `apps/web/lib/logging/sink.ts` imports `node:fs`/`node:path` into a Webpack client bundle. The PDF change files have no TypeScript errors; isolation build of the PDF-only snapshot passed before those concurrent changes.
5. **Existing false-success rows** (the two manual papers from the RCA) are not repaired automatically. They must be re-uploaded after storage is configured.
6. **Duplicate `pdfUrl` provenance update** now shares the metadata transaction with file attachment; a failed transaction rolls the update back and the retained object can be retried.
7. **Explicit admin file deletion** (`DELETE /api/w/[workspaceId]/files/[fileId]`) now removes `PaperFile` metadata first and retains the physical object. A restrictive `DocumentVersion` reference aborts the transaction before any byte deletion. Immediate physical deletion remains deferred to reconciliation because PostgreSQL and object storage do not share a transaction.
8. **Duplicate detection is not serialized.** The pre-publication `findLibraryDuplicate()` check has no unique constraint behind it, so two concurrent first-time uploads of the same article can both publish. This is a duplication risk, not an object-safety regression.
9. **New-Paper metadata retry does not reuse the retained object** because the key includes the regenerated random `paperId` (see §7.4).

---

## 13. Deployment Steps

1. Choose one private backend:
   - S3/MinIO: set `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET`, `S3_REGION`, `S3_FORCE_PATH_STYLE`.
   - Vercel Blob: set `BLOB_READ_WRITE_TOKEN`.
2. Ensure the bucket/store is private and the application credentials can Put/Get/Head/Delete objects.
3. Restart the application.
4. Upload a known PDF and verify:
   - response is 200 only on success;
   - `PaperFile` exists with the correct `ownerWorkspaceId`, `sha256`, `byteLength`, `status="ready"`;
   - the stored object’s SHA-256 equals the uploaded bytes;
   - `/api/papers/:id/file` returns the PDF to an authorized workspace member.
5. Re-upload the two orphaned manual PDFs from the RCA.
6. Simulate storage failure (temporarily invalid credentials in an isolated environment) and confirm the UI shows `storageFailed`/`storageUnavailable`, not a successful navigation.

---

## 14. Rollback Considerations

- No schema migration was added, so rollback is a code revert of the files listed in §4.
- Failed metadata writes leave an unreferenced object by design. Reconciliation is deferred; no automatic collector currently removes `workspaces/...` orphans.
- No request deletes a private object because its own database write failed.
- Reverting this change restores the previous behavior, including the false-positive upload risk. Rollback should be paired with fixing storage configuration.

---

## 15. Verification Classification

| Item | Classification |
|---|---|
| Byte-level PDF validation for local uploads | **IMPLEMENTED AND VERIFIED** (unit/API tests, real PDFs) |
| Byte-level PDF validation for URL imports | **IMPLEMENTED AND VERIFIED** (API tests) |
| Missing storage backend returns 503 before DB writes | **IMPLEMENTED AND VERIFIED** (API tests) |
| Storage write failure returns non-2xx without publishing a Paper | **IMPLEMENTED AND VERIFIED** (API tests) |
| B-1: no Paper is published before object storage completes | **IMPLEMENTED AND VERIFIED** (deterministic deferred-storage test) |
| B-1: failed attachment leaves an existing Paper intact | **IMPLEMENTED AND VERIFIED** (API test) |
| B-2: metadata failure never deletes the stored object | **IMPLEMENTED AND VERIFIED** (API tests, no deletion path) |
| B-2: retry can reuse a retained object | **PARTIAL** — verified only for duplicate attachment to an existing Paper; not true for a new-Paper upload (random `paperId` changes the key) |
| B-2: concurrent attachment failure leaves the successful file intact | **IMPLEMENTED AND VERIFIED** (deterministic deferred-storage test) |
| URL/arXiv provenance preserved on success | **IMPLEMENTED AND VERIFIED** (API tests) |
| URL fallback no longer masks storage failure | **IMPLEMENTED AND VERIFIED** (API tests) |
| Duplicate with remote-only provenance attaches bytes | **IMPLEMENTED AND VERIFIED** (API tests) |
| Real S3/MinIO or Blob write/read/delete | **BLOCKED** (no backend/credentials/docker) |
| End-to-end live upload against real storage | **BLOCKED** |
| Production build | **BLOCKED** by concurrent observability `lib/logging/sink.ts` Webpack `node:` import failure, outside this change set |
| Extraction/readability state | **DEFERRED** (explicitly out of scope) |

---

## 16. Git State

- Branch: `feat/llm-api-key-encryption`
- HEAD: `c04eccd01e73af0bb7373f029dc62e6912795c57` at the time of this report
- No commit or push performed.
- No schema/migration changes.
- The working tree is **shared with unrelated Observability and MinIO-environment work**. It does not contain only the PDF implementation files:
  - `apps/web/app/api/papers/route.ts` and `apps/web/lib/private-storage.ts` also contain Observability logging instrumentation, so a PDF-only commit needs hunk-level selection.
  - The new `apps/web/app/api/papers/route.test.ts` and the PDF docs are untracked.
  - `apps/web/messages/en.json` / `zh.json` now also contain Library-removal strings.
  - See `PDF-STORAGE-AND-LIBRARY-DELETION-FINAL-AUDIT.md` for the authoritative file classification.

