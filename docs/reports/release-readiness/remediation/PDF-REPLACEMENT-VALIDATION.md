# AUD-02 — Replacement PDF Content Validation Remediation

**Status:** PASS (scoped to replacement/upload content validation; F-06 metadata-only path removed; pre-existing other PDF ingestion paths tracked separately as F-05)
**Finding:** Replacement PDF upload at `/api/w/[workspaceId]/files` called `validatePdfUpload` without supplying actual file bytes, so HTML or arbitrary content renamed `.pdf` with `application/pdf` metadata could pass metadata-only validation.
**Base commit:** `1eaa89b118c5b918446b7a8c80dec7d4f8ae57c9`
**Branch:** `fix/p0-release-blockers`

---

## 1. Root cause

`packages/core/src/upload-validation.ts` only verifies the `%PDF-` signature when the caller supplies `bytes`. The original multipart upload route (`/api/papers`) supplied `bytes`, but the replacement route (`/api/w/[workspaceId]/files`) called `validatePdfUpload` with only `fileName`, `contentType`, `byteLength` and `maxBytes`. As a result:

- filename extension and claimed MIME type were trusted;
- HTML or arbitrary binary content named `*.pdf` with `application/pdf` metadata passed;
- the content-addressed replacement flow could store and publish non-PDF bytes.

The shared signature helper also accepted a bare `%PDF-` or malformed `%PDF-x.y` header because it only searched for the five-byte prefix.

## 2. Implementation

### 2.1 Replacement route

`apps/web/app/api/w/[workspaceId]/files/route.ts` now:

1. Reads the multipart body through `readFormDataBody` with the upload body limit (`MAX_PDF_UPLOAD_MB` + 1 MiB overhead).
2. Rejects a file larger than `MAX_PDF_UPLOAD_MB` before calling `arrayBuffer()`.
3. Calls `validatePdfUpload({ fileName, contentType, maxBytes, bytes })` with the actual uploaded bytes **before** any storage write or database mutation.
4. Returns HTTP 400 with the safe validation reason on rejection:
   - `The uploaded file is not a valid PDF.`
   - `Only PDF files are supported.`
   - `PDF exceeds the configured size limit.`
   - `The uploaded file is empty.`
5. Preserves SHA-256 calculation, byte-length metadata, content-addressed key behavior, privacy/integrity verification (`storePrivatePdf`), and document-processing enqueue behavior for valid replacements.

### 2.2 Shared validator

`packages/core/src/upload-validation.ts` now requires:

- `bytes: Uint8Array` as a mandatory input to `validatePdfUpload`; the previous metadata-only acceptance path was removed and a runtime guard rejects missing/non-byte content with `PDF content is required.`;
- non-empty bytes;
- byte length within `maxBytes`;
- a PDF header within the first 1,024 bytes (existing tolerance preserved) consisting of `%PDF-` followed by a version of the form `digit.digit` (for example `%PDF-1.7` or `%PDF-2.0`).

It remains a signature gate, not a full PDF parser. Extension and MIME metadata checks remain for both upload and replacement flows; neither alone is sufficient. Header-only files (`%PDF-1.7`) and files with an embedded header within the first 1 KiB are accepted by design; tests document this limitation explicitly.

### 2.3 Persistence/failure behavior

- Invalid content, wrong MIME, missing signature, truncated header and oversized files return 400 before `storePrivatePdf`, `persistS3PaperFileReplacement` or any Prisma mutation.
- A storage write failure propagates without database mutation.
- A database transaction failure on the Blob path rolls back the transaction; the route does not issue partial updates.
- Consistent with the existing content-addressed storage design, an object already written before a later metadata failure is intentionally retained rather than deleted (deleting a content-addressed key could race a concurrent writer using the same key). Rejected uploads never reach storage; orphan reconciliation remains an existing operational task.

## 3. Regression tests

- `packages/core/tests/upload-validation.test.ts`: valid PDF bytes, HTML renamed `.pdf`, incorrect MIME type, missing signature, truncated `%PDF-`, malformed `%PDF-x.y`/`%PDF-1x7`/`%PDF1.7`, PDF 2.0 header, missing bytes rejected (`PDF content is required.`), header-only/embedded-header accepted by documented design, empty bytes, oversized bytes.
- `apps/web/app/api/w/[workspaceId]/files/route.test.ts`: valid replacement; HTML renamed `.pdf` rejected with no storage/DB mutation; wrong MIME rejected; truncated/malformed header rejected; oversized PDF rejected before storage; chunked oversized multipart 413; declared oversized 413; legitimate 1 MiB PDF within limit preserves SHA-256 and metadata; storage failure causes no DB mutation; Blob transaction failure causes no partial update; workspace authorization checks preserved.
- `apps/web/app/api/papers/route.test.ts`: original upload flow HTML rejection and storage/metadata behavior preserved; chunked/declared oversized multipart 413; legitimate large PDF within limit accepted.

## 4. Verification evidence

| Check | Command | Result |
|---|---|---|
| Core validator tests | `pnpm --filter @paper-viewer/core exec vitest run --reporter=dot` | **250 passed** (17 in `upload-validation.test.ts`) |
| Replacement/original route tests | `pnpm --filter @paper-viewer/web exec vitest run --reporter=dot` | **1,966 passed / 556 skipped** (includes route tests) |
| Real PostgreSQL replacement tests | `PAPER_FILE_REPLACEMENT_TEST_DATABASE_URL=… pnpm --filter @paper-viewer/web exec vitest run lib/paper-file-replacement.db.test.ts` (run with Admin concurrency/service suite) | **34 passed** across 3 files; real PostgreSQL constraint/reuse/concurrency paths passed |
| Live production server | `docs/reports/release-readiness/remediation/evidence/live-http-chunked-checks.txt` | 12 MiB valid PDF uploaded to `/api/papers` → 200, DB `PaperFile.byteLength=12582912`; replacement HTML renamed `.pdf` → 400 `The uploaded file is not a valid PDF.`; truncated `%PDF-` → 400; wrong MIME → 400; valid 1 MiB replacement → 200, DB `sha256=4723114ae7b0bdd20a9a740e0d2a410ff49fd47a2114f8ebe2cc8620e31200e7`, `byteLength=1048576`; authenticated download read-back returned exactly 1,048,576 bytes with matching SHA-256; unauthenticated download → 401. |

Evidence files: `evidence/web-vitest.txt`, `evidence/core-storage-vitest.txt`, `evidence/targeted-db-vitest.txt`, `evidence/live-http-chunked-checks.txt`.

## 5. Residual limitations

- The validator is a signature/version gate and does not parse the full PDF document. A file that embeds a valid `%PDF-x.y` header within the first 1 KiB inside otherwise non-PDF content could pass this gate; header-only files and embedded headers are explicitly covered by tests as accepted limitations. Full parsing is outside the product requirement and existing upload behavior. Downstream extraction/processing still validates/uses the document.
- **F-05 (Medium, pre-existing, separate tracked finding — RESOLVED in v0.1.0 release-readiness follow-up):** all three previously unvalidated PDF ingestion paths now call the canonical `validatePdfBytes` signature/version and size gate before `storePrivatePdf`: arXiv download (`apps/web/app/api/papers/[paperId]/download/route.ts`), PDF snapshot fetch (`apps/web/lib/pdf-snapshot.ts`), and legacy migration (`apps/web/lib/legacy-migration.ts`). Invalid content is rejected without persistence; legacy sources are preserved; tests cover misleading content types, HTML, malformed/truncated headers, oversized content and valid PDFs. The gate remains a signature check, not a full PDF parser or malware scan; see `docs/reports/release-readiness/V0.1.0-FINAL-PUBLIC-RELEASE-REPORT.md`.
- Existing content-addressed retention policy: objects written before a later metadata failure are retained by design; rejected uploads never write objects.
- No live Vercel Blob provider validation was performed (Blob remains optional legacy compatibility; route unit tests cover the Blob transaction path with mocks).
