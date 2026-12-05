# PDF Readability Root-Cause Investigation

**Status:** Investigation complete — documentation only  
**Date:** 2026-12-03  
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`  
**Branch:** `feat/llm-api-key-encryption`  
**Initial HEAD:** `c04eccd01e73af0bb7373f029dc62e6912795c57`  
**Initial working tree:** clean  
**Scope:** Explain why a locally downloaded PDF fails to become readable in ResearchFlow while an Internet/URL-sourced PDF succeeds, using code inspection, existing runtime state, and isolated read-only checks.

**Final verdict:** **ROOT CAUSE CONFIRMED**

---

## 1. Executive Summary

The two ingestion paths do **not** actually differ in PDF parsing, OCR, MIME detection, binary conversion, or corruption handling. They converge on the same code (`storePdfBytes` → `storePrivatePdf`, then `getPaperText` → `unpdf`). In the running environment they fail the **same** way at the same boundary: **no private PDF storage backend is configured**, so no PDF bytes are persisted for either path.

The paths diverge **after** that shared failure:

- **Local upload (multipart):** the bytes exist only inside the request. The paper row is committed, `storePrivatePdf()` throws `No private storage backend configured`, the route catches and logs the error, then returns HTTP 200. The resulting `Paper` has no `PaperFile`, no `WorkspacePaper.blobUrl`, no `arxivId`, and no `pdfUrl`. Later every byte-based readability check returns false; the viewer has no fallback and text extraction returns `null`.
- **Internet source (JSON URL / arXiv-backed source):** the same storage call fails identically, but the `Paper` retains `arxivId` (and usually `pdfUrl`). The viewer can therefore re-fetch the PDF through `/api/papers/:id/arxiv-pdf` or `/api/papers/:id/proxy-pdf`, and `getPaperText()` can re-download the arXiv PDF and extract its text on demand. The paper therefore *appears* readable even though the persistence layer also failed.

In short:

> **The local PDF is not unreadable because it is malformed. It is unreadable because its bytes were never stored, and unlike a URL/arXiv import it has no source identifier from which the bytes can be fetched again.**

This is supported by:

1. The exact local test PDFs are valid, text-extractable PDFs.
2. They are byte-identical to their arXiv sources (verified SHA-256), so the same bytes succeed through the Internet path.
3. The database has **0** `PaperFile` rows, **0** `PaperFileExtract` rows, and **0** `WorkspacePaper.blobUrl` values across **3,189** papers.
4. The running process has **no** `S3_*` variables and **no** `BLOB_READ_WRITE_TOKEN`.
5. `storePrivatePdf()` is written to throw when neither backend is present, and the upload route deliberately catches that error and still returns success.

The failure is therefore **reproducible in the current environment** and **a fix can be specified confidently**. The primary remediation is operational (configure private storage). A small code correction is also required to stop the ingestion contract from silently accepting documents whose bytes were never persisted.

---

## 2. Observed Behavior

Reported behavior:

- A PDF downloaded to the local machine and then supplied to ResearchFlow is reported as unreadable or cannot be processed.
- A PDF obtained directly from an Internet source (URL/source-based ingestion) is processed and considered readable.
- The difference was found through practical testing.

Two different meanings of “readable” exist in this codebase and must not be conflated:

| Question | Implemented check | Consequence when false |
|---|---|---|
| Can the reader display a PDF? | `hasStoredPdf()` → `PaperFile` row or `WorkspacePaper.blobUrl`; otherwise `livePdfPath()` → arXiv or publisher proxy | No viewer; “No PDF available.” |
| Can ResearchFlow extract text / generate an intro? | `getPaperText()` → cached extract, then stored bytes, then arXiv fallback; `unpdf` text extraction | `null`; analysis route returns `generated: false`; UI shows `analysisNoSource` (“no readable PDF”) |

For the observed local uploads, **both** checks fail. For the Internet/arXiv paper, the first may be satisfied by the live proxy and the second by the arXiv text fallback. The wording “no readable PDF” in the UI comes from `apps/web/messages/en.json:281` (`analysisNoSource`), reached via `apps/web/components/analysis-panel.tsx:186-188` when the analyze endpoint returns `generated: false`.

---

## 3. Architecture and Ingestion Flow — Path A (Local Upload)

### 3.1 Entry point and transport

1. **User selects a file** in `app-shell` / library header through `PaperUploadForm`.
   - File: `apps/web/components/paper-upload-form.tsx`
   - Handler: `handleFile()` at lines 49-70.
   - The hidden input has `accept="application/pdf"` (line 100), but there is no client-side size or content-type validation.
2. **Transport:** `FormData` with field name `pdf`, `POST /api/papers` (lines 54-58).
3. **No separate upload endpoint** exists; multipart and JSON URL imports share `POST /api/papers`.

### 3.2 Server request parsing and validation

- Route: `apps/web/app/api/papers/route.ts`, `POST()` at lines 192-426.
- Branch selection: `contentType.includes("application/json")` at line 203; multipart is the `else` branch at lines 227-248.
- Request body: `await request.formData()` (line 228), field `pdf` (line 229).
- Type guard: `file instanceof File` (line 231).
- Byte conversion: `bytes = new Uint8Array(await file.arrayBuffer())` (line 235). This preserves binary data; there is no base64 or UTF-8 conversion.
- Filename: `fileName = file.name` (line 236).
- Validation: `validatePdfUpload()` at lines 238-247, implemented in `packages/core/src/upload-validation.ts:15-25`.
  - Requires `fileName.toLowerCase().endsWith(".pdf")`.
  - Requires **exact** `contentType === "application/pdf"`.
  - Enforces the configured byte limit.
  - Does **not** inspect PDF magic bytes, page count, encryption, or text extractability.

> In this environment the two local test rows were created, so multipart validation did pass. MIME/extension rejection is therefore **not** the cause of the observed failure.

### 3.3 Metadata and provenance

- `arxivId` remains `null` for multipart uploads; no filename or content inspection derives it (lines 200, 227-248).
- `pdfUrl` remains `null` for multipart uploads.
- Metadata resolution (lines 265-296):
  - If an LLM is configured, `extractMetadataViaLlm()` runs `extractPdfText(bytes)` and asks the model for title/authors/abstract/summary.
  - If no LLM is configured, or extraction/LLM fails, metadata falls back to `title = fileName.replace(/\.pdf$/i, "")`, empty authors/abstract/summary/keywords (lines 287-295).
- In the running environment there is no LLM config at all (`LlmConfig` count = 0; no `LLM_*` process variables), so the filename fallback is what produced the observed titles.

### 3.4 Hashing, deduplication, and database creation

- SHA-256: `createHash("sha256").update(bytes).digest("hex")` (line 298).
- Duplicate check: `findLibraryDuplicate()` (lines 305-308), shared with other entry paths.
- Paper creation transaction (lines 367-403):
  - `Paper` row with `source: "manual"` (no `arxivId`, no `pdfUrl`).
  - `WorkspacePaper` row for the current workspace.
  - `LibraryResource` synchronization via `ensureLibraryResourceForWorkspacePaper`.
  - Topic synchronization.
- The database Paper row is committed **before** PDF storage is attempted.

### 3.5 Storage attempt

- `storePdfBytes()` at lines 160-190 calls `storePrivatePdf()`.
- Storage implementation: `apps/web/lib/private-storage.ts:213-254`.
  - S3 branch: `getS3Config()` must return a config; otherwise it falls through.
  - Blob branch requires `BLOB_READ_WRITE_TOKEN`.
  - If neither exists: `throw new Error("No private storage backend configured")` at lines 238-241.
- The route wraps the call in `try/catch` (lines 417-423):

```ts
try {
  await storePdfBytes(...);
} catch (error) {
  console.error("[upload] storing pdf failed", paper.id, error);
}
return Response.json({ ok: true, paperId: paper.id });
```

- **The request succeeds even though no bytes were stored.** No `PaperFile` row, no `WorkspacePaper.blobUrl`, no failure status is recorded.

### 3.6 Later read/processing

- Paper page: `apps/web/app/(dashboard)/papers/[paperId]/page.tsx`
  - `hasPdf = hasStoredPdf(paper)` at line 240.
  - `canGenerateIntro = Boolean(paper.abstract?.trim()) || hasPdf` at lines 332-334.
- `hasStoredPdf()` (`apps/web/lib/paper-pdf.ts:11-13`) is only `files.length > 0 || Boolean(blobUrl)`.
- Viewer URL selection (`paper-workspace.tsx:399`):
  - stored bytes → `/api/papers/:id/file`;
  - otherwise `livePdfPath()` (`paper-pdf.ts:32-37`) → arXiv only if `arxivId`, publisher only if `pdfUrl`;
  - otherwise `null`.
- For the local upload: `hasPdf=false`, `arxivId=null`, `pdfUrl=null` → no viewer, no live fallback.
- Text extraction (`apps/web/lib/paper-text.ts:56-108`):
  1. `PaperFileExtract` cache lookup;
  2. `readWorkspacePdf()` (`private-storage.ts:309-338`) → no `PaperFile`, no `blobUrl` → `null`;
  3. `paper.arxivId` is null → no download fallback;
  4. returns `null`.
- Analysis (`apps/web/lib/daily-digest.ts:481-492`) has no abstract and no full text → logs `"no abstract and no readable PDF"` and returns `false`.
- Analyze route returns `{ ok: true, generated: false }` (`apps/web/app/api/papers/[paperId]/analyze/route.ts:79-83`); UI shows `analysisNoSource`.

**Path A final state:** a valid, accessible Paper/Library row with no document bytes and no recovery source.

---

## 4. Architecture and Ingestion Flow — Path B (Internet / URL Source)

### 4.1 Entry point and transport

- Same component, `handleUrl()` at `apps/web/components/paper-upload-form.tsx:72-94`.
- Sends JSON `{ url: trimmed }` to `POST /api/papers` with `Content-Type: application/json`.
- No multipart body and no local file.

### 4.2 URL validation and download

- Route: `apps/web/app/api/papers/route.ts:203-226`.
- Blocked publisher hosts: `dl.acm.org`, `ieeexplore.ieee.org` (lines 37-46, 210-212).
- `fetchPdfFromUrl()` at lines 48-81:
  - Parses arXiv IDs from `arxiv.org/abs/...` or `arxiv.org/pdf/...` (lines 26-29).
  - Rewrites an arXiv page URL to `https://arxiv.org/pdf/{id}.pdf` (lines 52-54).
  - Downloads via `safeFetchUrl()` with redirect following and a response-size cap equal to `MAX_PDF_UPLOAD_MB` (lines 61-70).
  - Rejects non-2xx (`!res.ok`, lines 71-75).
  - Converts to bytes: `new Uint8Array(await res.arrayBuffer())` (line 77). No base64/UTF-8 transformation.
  - Derives filename from the arXiv ID or URL path (line 78).
  - Returns `{ bytes, fileName, arxivId, sourceUrl }`.
- `sourceUrl` becomes `paper.pdfUrl`; `arxivId` becomes `paper.arxivId` when present (lines 215-219, 373-376).
- The URL path does **not** validate PDF magic bytes or Content-Type. It trusts a 2xx response body. (`ensurePdfSnapshot` does check magic, but it runs later and is best-effort.)

### 4.3 Metadata, database creation, and storage

- Metadata (lines 269-296):
  - arXiv papers use `fetchArxivMetadata()` — authoritative title/authors/abstract, no LLM required.
  - Non-arXiv papers use the LLM, or filename fallback.
- Same SHA-256 computation, duplicate logic, Paper/WorkspacePaper transaction, and **the same** `storePdfBytes()` call (line 418).
- Therefore **storage fails identically** when no backend is configured. The crucial difference is what remains on the `Paper` row:
  - `arxivId` is set for arXiv imports;
  - `pdfUrl` is set to the fetched source URL for any URL import.

### 4.4 Why Path B remains usable after the same storage failure

1. **Viewer fallback:** `livePdfPath()` returns `/api/papers/:id/arxiv-pdf` when `arxivId` exists, otherwise `/api/papers/:id/proxy-pdf` when `pdfUrl` exists.
   - `apps/web/app/api/papers/[paperId]/arxiv-pdf/route.ts:20-35` re-downloads from arXiv.
   - `apps/web/app/api/papers/[paperId]/proxy-pdf/route.ts:22-40` re-downloads from `paper.pdfUrl`.
2. **Text fallback:** `getPaperText()` sees `paper.arxivId` and downloads `https://arxiv.org/pdf/{arxivId}` (`paper-text.ts:67-80`), then extracts with the same `unpdf` function.
3. **Analysis metadata fallback:** arXiv metadata supplies an abstract even when the PDF cannot be stored or parsed (`daily-digest.ts:481-492` uses abstract first).
4. The digest/discover path (`daily-digest.ts:270-297`) similarly creates arXiv-backed rows with abstract and `arxivId`, so those papers can be analysed from the abstract even if PDF storage fails.

**Path B final state:** a Paper/Library row with no stored bytes, but with a durable source identifier and an abstract. The document is “readable” because the source can be fetched again on demand.

---

## 5. Side-by-Side Pipeline Comparison

| Stage | Local Upload | Internet Source | Equivalent? | Evidence |
|---|---|---|---|---|
| User input | File picker, `File` object | URL text input | No | `paper-upload-form.tsx:49-94` |
| Transport | `multipart/form-data`, field `pdf` | JSON `{ url }` | No | `paper-upload-form.tsx:54-58, 78-82` |
| Route branch | `request.formData()` | `request.json()` + `fetchPdfFromUrl` | No | `papers/route.ts:203-248` |
| File validation | `.pdf` extension + exact `application/pdf` + size | HTTP 2xx + size cap only | No | `upload-validation.ts:15-25`; `papers/route.ts:61-77` |
| Magic-byte validation | None | None at ingestion | Yes (both absent) | `papers/route.ts:227-248, 48-81` |
| Byte conversion | `Uint8Array(await file.arrayBuffer())` | `Uint8Array(await res.arrayBuffer())` | Yes | `papers/route.ts:235, 77` |
| Filename | Browser-provided file name | arXiv ID or URL basename | No | `papers/route.ts:236, 78` |
| Provenance IDs | None (`arxivId=null`, `pdfUrl=null`) | `arxivId` and/or `pdfUrl` retained | **No — key divergence** | `papers/route.ts:200-201, 215-219, 373-376` |
| Metadata | LLM or filename fallback | arXiv API or LLM | No (difference in reliability) | `papers/route.ts:265-296` |
| SHA-256 | Same function | Same function | Yes | `papers/route.ts:298` |
| Deduplication | Same helper | Same helper | Yes | `papers/route.ts:305-347` |
| DB Paper creation | `source="manual"` | `source="arxiv"` or `"manual"` with `pdfUrl` | No | `papers/route.ts:367-385` |
| Storage call | `storePdfBytes` → `storePrivatePdf` | Same | Yes | `papers/route.ts:160-190, 418` |
| Storage backend | Not configured | Not configured | Yes (both fail) | runtime env evidence; `private-storage.ts:238-241` |
| Storage failure handling | Caught, logged, HTTP 200 | Caught, logged, HTTP 200 | Yes | `papers/route.ts:417-425` |
| Persisted file/object | None | None | Yes | DB: 0 `PaperFile`, 0 `blobUrl` |
| Viewer fallback | None | arXiv proxy or `pdfUrl` proxy | **No — key divergence** | `paper-pdf.ts:20-37`; `file/route.ts:39-49` |
| Text source fallback | None | arXiv re-download | **No — key divergence** | `paper-text.ts:75-80` |
| Readability state | Inferred from file existence; false | Inferred from file/proxy; abstract may suffice | No | `paper-pdf.ts:11-13`; `daily-digest.ts:481-492` |

### 5.1 Divergence diagram

```mermaid
flowchart TD
    A[Local PDF file] --> B[POST /api/papers multipart]
    C[Internet URL] --> D[POST /api/papers JSON]
    B --> E[bytes = Uint8Array from File]
    D --> F[safeFetchUrl -> bytes]
    E --> G[Paper + WorkspacePaper transaction]
    F --> G
    G --> H[storePdfBytes -> storePrivatePdf]
    H -->|Backend configured| I[PaperFile row or WorkspacePaper.blobUrl]
    I --> J[Viewer + getPaperText use stored bytes]
    H -->|No backend| K[throw: No private storage backend configured]
    K --> L[Route catches error and returns HTTP 200]
    L --> M{Paper has arxivId or pdfUrl?}
    M -->|No: local upload| N[No viewer; getPaperText returns null; analysis generated=false]
    M -->|Yes: URL source| O[live arXiv/publisher proxy + arXiv text fallback]
    N --> P[Reported as unreadable / cannot be processed]
    O --> Q[Appears readable]
```

The first true divergence is **provenance retention**, not PDF handling. The decisive runtime divergence is **whether a fallback source exists after the shared storage failure**.

---

## 6. Binary Integrity and Storage Findings

### 6.1 Exact local artifacts

The two local PDFs that correspond to the two `manual` rows were located under `/home/mehd/Documents/Articles/`. They were inspected read-only. No document text was printed; only counts and hashes.

| Artifact | Bytes | Magic | SHA-256 | Pages | Extracted chars |
|---|---:|---|---|---:|---:|
| `FlashAttention-2.pdf` | 1,660,578 | `%PDF-` | `4aa8935dfacaf6ae8c68f772ca92f730154a0dd0e1bceeb59c7bc56c512d5868` | 14 | 40,762 |
| `Efficient Memory Management for Large Language⏎Model Serving with PagedAttention.pdf` (filename contains a literal newline) | 1,459,631 | `%PDF-` | `55b3b324d779a67c59dac2519445e3b07c14e6ff5c656fadb47a3d7b5997469e` | 16 | 82,238 |

Both files are **structurally valid PDFs**, well below the 50 MB limit, and contain extractable text. The newline-bearing filename exactly matches the fallback title rule (`fileName` minus `.pdf`), which is how the DB row title was produced.

### 6.2 Same-bytes comparison with Internet sources

The local files are byte-identical to their arXiv counterparts:

| PDF | Local SHA-256 | arXiv source | arXiv SHA-256 | Match |
|---|---|---|---|---|
| FlashAttention-2 | `4aa8935d…d5868` | `https://arxiv.org/pdf/2307.08691` | `4aa8935d…d5868` | **Exact** |
| PagedAttention | `55b3b324…7469e` | `https://arxiv.org/pdf/2309.06180` | `55b3b324…7469e` | **Exact** |

This eliminates document-specific differences as an explanation. The same bytes that are unreadable when locally uploaded are successfully fetched and parsed when reached through arXiv.

### 6.3 Stored artifact inspection

| Check | Result |
|---|---|
| `PaperFile` rows | **0** |
| `PaperFileExtract` rows | **0** |
| `WorkspacePaper.blobUrl` non-null rows | **0** |
| `Document` rows | **0** |
| `DocumentVersion` rows | **0** |
| Manual paper stored byte length / SHA | **NULL / NULL** (no file row exists) |

Because no artifact was stored, there is no “stored object size” or “stored SHA-256” to compare with the originals. That absence is itself the primary evidence: the failure occurs before or at persistence, not during parsing later.

### 6.4 Ruled-out binary hypotheses

- **HTML/error response saved as `.pdf`:** no; the local files begin with `%PDF-`, parse successfully, and hash-match arXiv.
- **Truncation:** no; full byte counts match the arXiv files exactly.
- **Base64/UTF-8 corruption:** no; both paths use `Uint8Array`/`ArrayBuffer`, and persisted writes use `Buffer.from(bytes)` (Blob) or raw `Uint8Array` (S3).
- **Content-Encoding / transfer decoding:** not implicated; the local file is already decoded, and the arXiv comparison was successful.
- **MIME/extension mismatch:** not the cause in this run; the upload passed validation and created a Paper row. (The upload validation is nevertheless metadata-only; see §11.)
- **Temporary-file lifecycle:** no temporary file is involved; both paths buffer in memory.
- **One path filesystem vs one path memory:** both are in-memory byte buffers.

**Storage finding:** `storePrivatePdf()` cannot write because neither backend is configured. This is true for both ingestion paths.

---

## 7. PDF Parser and Extraction Findings

### 7.1 Parser

- Library: `unpdf` ^1.6.2 (`apps/web/package.json`).
- Wrapper: `apps/web/lib/pdf-extract.ts:1-7`:

```ts
import { extractText, getDocumentProxy } from "unpdf";

export async function extractPdfText(bytes: Uint8Array): Promise<string> {
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const { text } = await extractText(pdf, { mergePages: true });
  return text;
}
```

- Both the upload metadata path (`papers/route.ts:88`) and the full-text path (`paper-text.ts:86`) call this same function. There is no second parser.
- There is **no OCR** implementation or OCR dependency. Scanned/image-only PDFs would simply yield little or no text; that is not what happened here.
- Input type is consistently `Uint8Array`; the wrapper copies it because `getDocumentProxy` detaches the original `ArrayBuffer`.
- The same parser successfully extracted 40,762 and 82,238 characters from the exact local files.

### 7.2 Readability decision

`getPaperText()` (`apps/web/lib/paper-text.ts`) defines text readability:

1. Return cached `PaperFileExtract.textContent` if present.
2. Load `Paper.arxivId`.
3. `readWorkspacePdf({ workspaceId, paperId })`:
   - newest `PaperFile` for that workspace/paper → S3 object;
   - otherwise `WorkspacePaper.blobUrl` → private Blob;
   - otherwise `null`.
4. If no stored bytes, download arXiv only when `arxivId` exists.
5. `extractPdfText(bytes)`; NUL characters are stripped.
6. If extraction throws, return `null` (exception swallowed).
7. If `text.trim()` is empty, return `null`.
8. Cache the first 100,000 characters and return the full text.

Distinct conditions, kept separate:

| Condition | Code evidence | Current local upload |
|---|---|---|
| PDF structurally valid | `%PDF-`, parses with unpdf | **Yes** |
| PDF contains extractable text | 40,762 / 82,238 chars extracted | **Yes** |
| PDF requires OCR | No OCR implemented | No (not applicable) |
| Extraction completed successfully | `extractPdfText` resolves | Only in isolated test; never reached in app because bytes absent |
| ResearchFlow considers it readable | `hasStoredPdf` / `getPaperText` | **No**, because bytes were never stored |

### 7.3 Parser configuration differences

None. The URL path and local path use the same parser, same options (`mergePages: true`), same input type, and same fallback logic. The only difference is **whether bytes are available at all**.

---

## 8. Database and State-Transition Findings

### 8.1 Relevant models

- `Paper` (`packages/db/prisma/schema.prisma:424-451`): global bibliographic identity; `arxivId`, `pdfUrl`, legacy `blobUrl`.
- `WorkspacePaper` (lines 668-703): workspace membership and private Blob reference in `blobUrl`.
- `PaperFile` (lines 1012-1042): workspace-owned S3 object reference, `fileName`, `contentType`, `byteLength`, `sha256`, `pageCount`, `status`.
- `PaperFileExtract` (lines 589-599): cached text, keyed by `(ownerWorkspaceId, paperId)`.
- `Document` / `DocumentVersion` (lines 836-887): workspace document tenancy; not populated by the current upload/URL flow.

### 8.2 Runtime state (read-only queries)

| Metric | Value |
|---|---:|
| `Paper` rows | 3,189 |
| `WorkspacePaper` rows | 3 |
| `PaperFile` rows | **0** |
| `PaperFileExtract` rows | **0** |
| `PaperAnalysis` rows | **0** |
| `WorkspacePaper.blobUrl` non-null | **0** |
| `Document` rows | **0** |
| `DocumentVersion` rows | **0** |
| `LlmConfig` rows | **0** |

Papers by source:

| Source | Papers | With `arxivId` | With `pdfUrl` |
|---|---:|---:|---:|
| `conference` | 3,187 | 493 | 1,606 |
| `manual` | **2** | **0** | **0** |

The two `manual` rows:

| ID | Title | `arxivId` | `pdfUrl` | Abstract | Files | Extract | Blob |
|---|---|---|---|---:|---:|---:|---|
| `cmx6nn95g000vi0kc09mddy3y` | `FlashAttention-2` | null | null | no | 0 | 0 | null |
| `cmx6nibrc000ai0kcpvigs3si` | `Efficient Memory Management for Large Language⏎Model Serving with PagedAttention` | null | null | no | 0 | 0 | null |

The titles exactly match the local filenames with `.pdf` removed, including the embedded newline in the second title. Combined with the creation timestamps (2026-12-02 21:41 and 21:45), this is strong evidence that these rows came from the local-file path, not the URL path.

### 8.3 State transitions that are missing

- `PaperFile.status` exists (`uploaded | processing | ready | failed`) but upload never writes a failed/processing row; it writes `ready` only after storage succeeds.
- `DocumentVersion.status` exists but no upload/URL path creates `Document`/`DocumentVersion`.
- There is no persisted “extraction pending / failed / readable” state. Readability is recomputed lazily from bytes and extraction each time.
- Therefore a storage failure leaves no trace in the database: the Paper looks valid, but there is no file row, no failure status, and no user-visible error.

**Schema is not the root cause.** The existing models are sufficient to represent the correct outcome; the write path simply never reaches them.

---

## 9. Reproduction Results

### 9.1 What was verified

1. **Exact local PDFs are valid and text-extractable.**
   - `FlashAttention-2.pdf`: 14 pages, 40,762 extracted characters.
   - PagedAttention PDF: 16 pages, 82,238 extracted characters.
2. **The same bytes succeed through the Internet path.**
   - Both local SHA-256 values exactly match the arXiv downloads.
3. **No bytes were persisted for either path.**
   - 0 `PaperFile`, 0 extracts, 0 blob references.
4. **No storage backend is configured.**
   - `.env` declares none of `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `BLOB_READ_WRITE_TOKEN`.
   - The running Next process has none of those variables either.
   - `getS3Config()` returns `null` when endpoint/credentials are absent (`apps/web/lib/env.ts:67-80`).
   - `storePrivatePdf()` then throws (`private-storage.ts:238-241`).
5. **Existing unit tests confirm the fail-closed storage behavior.**
   - `apps/web/lib/private-storage.test.ts` (22 tests) includes “refuses to write when no private backend is configured”.
   - `apps/web/lib/paper-text.test.ts` (4 tests) confirms cache → workspace bytes → arXiv fallback semantics.
   - Both suites pass without modification.

### 9.2 What was not re-executed

A fresh end-to-end upload was **not** performed in this task. Doing so would create persistent Paper/Library rows and would require an authenticated session; the task explicitly asks not to modify existing data. The current database state is the residue of the original practical test and is sufficient to establish the failure.

### 9.3 Deterministic reproduction recipe (for review/fix validation)

With the current environment:

1. Upload a valid local PDF via `POST /api/papers` multipart.
2. Observe HTTP 200 and a new `Paper` row with `source="manual"`, no `arxivId`, no `pdfUrl`.
3. Observe no `PaperFile` row and no `WorkspacePaper.blobUrl`.
4. Open the paper: no viewer; “No PDF available.”
5. Call `POST /api/papers/:id/analyze`: returns `{ ok: true, generated: false }`; UI shows `analysisNoSource`.
6. Ingest the same bytes through an arXiv URL: `Paper` retains `arxivId`; `/api/papers/:id/arxiv-pdf` and `getPaperText` can re-fetch and parse the PDF.

This isolates the divergence to provenance/fallback after a shared storage failure.

---

## 10. Confirmed Root Cause(s)

### RC-1 — CONFIRMED ROOT CAUSE: private PDF storage is not configured in the running deployment, so uploaded bytes are never persisted

**Exact locations**

- `apps/web/lib/private-storage.ts:213-254` — `storePrivatePdf()`
- `apps/web/lib/private-storage.ts:238-241` — throws `No private storage backend configured`
- `apps/web/lib/env.ts:17-23, 67-80` — S3/Blob configuration is optional at startup; `getS3Config()` returns `null` when absent
- Runtime `.env` and Next process environment — no `S3_*`, no `BLOB_READ_WRITE_TOKEN`

**Execution flow**

1. `POST /api/papers` receives multipart bytes.
2. It creates a `Paper` and `WorkspacePaper`.
3. It calls `storePdfBytes()` → `storePrivatePdf()`.
4. Both S3 and Blob branches are unavailable.
5. `storePrivatePdf()` throws.
6. No `PaperFile` / `blobUrl` is written.

**Concrete evidence**

- 0 `PaperFile`, 0 extracts, 0 `blobUrl` across 3,189 papers.
- The two local-upload rows are valid papers with no bytes.
- The exact local files parse and extract text outside the app.
- Existing test `private-storage.test.ts` asserts this throw when no backend exists.

**Why it affects local upload but not the Internet source**

It affects **both**, but only the local path has no recovery route. A local upload has no `arxivId`/`pdfUrl`; once bytes are absent, nothing can reconstruct them. A URL/arXiv import retains a source identifier and can re-download the same bytes.

### RC-2 — CONFIRMED ROOT CAUSE: the upload route suppresses the storage failure and reports success

**Exact locations**

- `apps/web/app/api/papers/route.ts:417-425` — `try/catch` around `storePdfBytes`, `console.error`, then `Response.json({ ok: true, ... })`
- `apps/web/app/api/papers/route.ts:367-403` — Paper/WorkspacePaper transaction commits before storage
- `apps/web/app/api/papers/route.ts:160-190` — storage is a separate post-commit step

**Execution flow**

1. Paper row is committed.
2. Storage throws.
3. Catch logs `[upload] storing pdf failed`.
4. HTTP 200 is returned.
5. UI navigates to the paper as if ingestion succeeded.

**Concrete evidence**

- Code path above is unconditional; there is no rethrow, rollback, or status update.
- The inline comment explicitly treats the missing file as acceptable: “The paper row is already useful without the file (metadata, analysis); the PDF can be re-attached by uploading again” (`papers/route.ts:420-421`). That assumption is false for a local-only paper: there is no metadata/abstract (no LLM) and no source to re-fetch, so the row is not usable.
- The database contains exactly the resulting state: Paper exists, no file/blob.
- There is no `PaperFile.status = failed` row and no user-facing error.

**Why it matters**

This is the code-level defect that turns a missing configuration into a silent unreadable document. Without RC-2, the same missing backend would produce an immediate upload error rather than a broken library entry.

### RC-3 — CONTRIBUTING FACTOR (not an independent root cause): Path B has a live re-fetch fallback; Path A does not

**Exact locations**

- `apps/web/lib/paper-pdf.ts:20-37` — `canRenderPdf()` / `livePdfPath()`
- `apps/web/app/api/papers/[paperId]/file/route.ts:39-49` — redirect to live proxy
- `apps/web/lib/paper-text.ts:75-80` — arXiv re-download fallback
- `apps/web/app/api/papers/[paperId]/arxiv-pdf/route.ts:20-35`
- `apps/web/app/api/papers/[paperId]/proxy-pdf/route.ts:22-40`

**Why it matters**

This is why the two paths look different even though both failed to persist bytes. It is the mechanism of the asymmetry, but the underlying cause is RC-1/RC-2.

---

### 10.1 Finding classification summary

| Finding | Classification | Evidence |
|---|---|---|
| No private storage backend configured; uploaded bytes never persisted | **CONFIRMED ROOT CAUSE** | `.env`/process env have no `S3_*`/`BLOB_*`; `private-storage.ts:238-241`; 0 `PaperFile`/0 `blobUrl` |
| Upload route swallows the storage failure and returns HTTP 200 | **CONFIRMED ROOT CAUSE** | `papers/route.ts:417-425`; Paper row exists with no file/blob |
| URL/arXiv path survives because it retains a re-fetchable source | **CONTRIBUTING FACTOR** | `paper-pdf.ts:20-37`; `paper-text.ts:75-80`; `arxiv-pdf/route.ts` |
| Local upload drops `arxivId`/`pdfUrl` provenance | **CONTRIBUTING FACTOR** | `papers/route.ts:227-248` |
| No explicit extraction/readability state | **CONTRIBUTING FACTOR** | `PaperFile.status`/`DocumentVersion.status` unused by ingestion |
| Upload validation is metadata-only (no magic bytes) | **CONTRIBUTING FACTOR** (contract gap, not the observed trigger) | `upload-validation.ts:15-25` |
| URL ingestion does not validate PDF magic | **CONTRIBUTING FACTOR** (latent, not observed) | `papers/route.ts:71-80` |
| `getPaperText` has no `pdfUrl` fallback | **CONTRIBUTING FACTOR** (narrows Path B success to arXiv) | `paper-text.ts:77` |
| UI shows “no readable PDF” / no viewer | **SYMPTOM** | `analysis-panel.tsx:186-188`; `messages/en.json:281`; `paper-workspace.tsx:530-542` |
| 0 `PaperFile` / 0 extracts / 0 blobs | **SYMPTOM** | Runtime DB queries |
| PDF parser (`unpdf`) or OCR | **NOT RELATED** | Same parser both paths; no OCR; exact local files extract 40,762/82,238 chars |
| PDF corruption / truncation / HTML-as-PDF | **NOT RELATED** | Local artifacts are `%PDF-`, parse, and hash-match arXiv |
| MIME type / extension / frontend upload handling | **NOT RELATED** (as the cause of this run) | Both manual rows were created, so validation and transport succeeded |
| Buffer/stream/base64/UTF-8 conversion | **NOT RELATED** | Both paths use `Uint8Array`/`ArrayBuffer`; no transformation |
| Prisma schema / migrations | **NOT RELATED** | Existing models can represent the correct state; write path never reaches them |
| Workspace ownership / authorization | **NOT RELATED** | The failed rows are visible in their workspace; no access error is involved |
| S3/MinIO ACL indeterminacy | **HYPOTHESIS — NOT VERIFIED** | MinIO/S3 not running; not the cause here |
| Exact original Internet test path (URL JSON vs discover) | **HYPOTHESIS — NOT VERIFIED** | No surviving `source="arxiv"` row or manual row with `pdfUrl` |
| `hasStoredPdf` may see another workspace’s `PaperFile` | **NOT RELATED** (latent edge case) | 0 `PaperFile` rows; separate from this failure |

## 11. Contributing Factors

1. **Local uploads discard provenance.** Multipart upload does not derive `arxivId` from the filename or PDF metadata (`papers/route.ts:227-248`). Even an arXiv PDF uploaded locally becomes a `manual` paper with no fallback.
2. **The URL path has two independent fallbacks; the local path has none.** Viewer proxy and arXiv text extraction keep source-backed papers usable (`paper-pdf.ts`, `paper-text.ts`).
3. **arXiv metadata supplies an abstract without an LLM.** `fetchArxivMetadata()` makes analysis possible even when PDF storage/extraction fails (`papers/route.ts:269-282`). Local uploads with no LLM fall back to a filename and empty abstract (`papers/route.ts:287-295`).
4. **No explicit extraction/readability state.** `PaperFile.status` and `DocumentVersion.status` are not used by ingestion; failure is invisible. Readability is inferred from row existence.
5. **Startup does not require a storage backend.** `getEnv()` treats S3/Blob as optional (`env.ts:17-23`); the app boots and accepts uploads that cannot be stored.
6. **Upload validation is metadata-only.** `validatePdfUpload()` checks name/MIME/size, not magic bytes or parseability (`upload-validation.ts:15-25`).
7. **URL ingestion does not validate PDF magic either.** `fetchPdfFromUrl()` trusts a 2xx body (`papers/route.ts:71-80`). This is a latent robustness/security gap, not the observed cause.
8. **`getPaperText()` has no `pdfUrl` fallback.** It falls back only to arXiv (`paper-text.ts:77`). A non-arXiv URL import would be viewable via the publisher proxy but not text-extractable when storage fails. This narrows the apparent success of Path B to arXiv-backed sources.
9. **Extraction exceptions are swallowed.** `catch { return null; }` in `getPaperText()` (`paper-text.ts:87-89`) hides the reason. The analysis layer then reports only “no readable PDF.”

---

## 12. Unverified Hypotheses (Not Used as Root Cause)

1. **S3/MinIO ACL verification may fail closed in some self-hosted deployments.**
   - `storePrivatePdf()` → `verifyStoredPdfPrivacy()` calls `GetObjectAcl`; a store that does not implement object ACLs returns an “indeterminate” result, which is treated as failure (`private-storage.ts:98-112, 264-283`).
   - This is plausible for MinIO, but MinIO was not running in this environment and S3 was not configured, so it is **not verified** and not the cause here.
2. **Blob private-access verification could fail in a misconfigured Vercel Blob store.**
   - `verifyStoredPdfPrivacy()` compares a credential-free GET and requires it to fail (`private-storage.ts:116-137`).
   - Not applicable here; no Blob token.
3. **The “Internet-sourced” test may have been the digest/discover path rather than the JSON URL form.**
   - The database contains no `source="arxiv"` row and no manual row with `pdfUrl`, so the exact original Internet test cannot be reconstructed.
   - The readable class is nevertheless structurally identical: arXiv-backed rows retain `arxivId` and an abstract.
4. **The browser may have supplied an unexpected MIME type for a local file.**
   - Not the cause here: the two manual rows exist, so validation passed.
   - It remains a separate usability risk because validation requires an exact `application/pdf`.
5. **A storage backend may have been configured earlier and removed.**
   - The database has 0 `PaperFile` rows ever, which suggests storage never succeeded, but historical configuration cannot be proven from the current state.
6. **`hasStoredPdf()` can observe another workspace’s `PaperFile`.**
   - The paper page includes `files: true` without an `ownerWorkspaceId` filter (`papers/[paperId]/page.tsx:52-56`), while `hasStoredPdf()` only checks length (`paper-pdf.ts:11-13`).
   - This is a latent cross-tenant UI edge case, but with 0 `PaperFile` rows it is **not related** to the observed failure.
7. **An HTML/error body could be accepted by URL ingestion.**
   - `fetchPdfFromUrl()` does not check magic bytes.
   - Not observed: the local/arXiv artifacts are genuine PDFs.

---

## 13. Recommended Fix Strategy (Design Only — Do Not Implement Yet)

### 13.1 Immediate operational remediation

Configure one private backend and restart:

- Self-hosted/S3: `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET`, `S3_FORCE_PATH_STYLE`.
- Vercel Blob: `BLOB_READ_WRITE_TOKEN`.

Then re-ingest the two affected local PDFs. This restores the expected behavior without a code change. It does **not** fix RC-2: future storage failures would still be silent.

### 13.2 Smallest architectural correction

Make **both** ingestion paths satisfy one contract:

> A successfully ingested PDF must have (a) validated bytes, (b) a stable workspace-owned storage reference, and (c) an explicit success state — or the request must fail.

Recommended shape:

1. **One shared ingestion function**, used by multipart and URL branches, e.g.:
   - input: `{ workspaceId, userId, bytes, fileName, provenance: { arxivId?, pdfUrl? } }`;
   - validate size, extension/MIME, and **PDF magic bytes**;
   - compute SHA-256 once;
   - require `storePrivatePdf()` to succeed;
   - persist `PaperFile` (S3) or `WorkspacePaper.blobUrl` (Blob);
   - create/attach the `Paper` record only after storage succeeds, or compensate by deleting the just-created Paper on failure;
   - return an explicit result (`stored`, `sha256`, `byteLength`).
2. **Fail closed for local uploads.** If storage is unavailable, return a non-2xx error (e.g. 503 “storage unavailable”) and do not leave a half-created library row. The user should never be navigated to a paper whose bytes were discarded.
3. **Keep source identifiers for source imports, but do not rely on them as a substitute for storage.** If a URL/arXiv import cannot be persisted, either fail the request or return an explicit degraded state; do not silently create a paper that only works while the upstream host is reachable.
4. **Use existing storage/status fields before adding schema.** `PaperFile.status` already has `uploaded | processing | ready | failed`; `DocumentVersion.status` exists for the document lifecycle. A minimal fix can use `PaperFile.status="failed"` and/or an explicit ingestion error response without a migration.
5. **Do not duplicate PDF logic.** Both branches must call the same validation, hashing, storage, and extraction entry point. Do not add a second parser or a second storage path.
6. **Optional recovery improvement:** make `getPaperText()` consider `paper.pdfUrl` through `safeFetchUrl()` when no stored bytes exist, mirroring the viewer's `proxy-pdf` route. This reduces the asymmetry for non-arXiv URL imports but is not required once storage is guaranteed.

No new queue, background-job framework, OCR system, or schema abstraction is justified by this evidence. The existing synchronous upload/storage path and the existing `PaperFile`/`WorkspacePaper` models are sufficient.

### 13.3 Data repair

The two existing orphan `manual` papers have no bytes and no source. After storage is configured, the smallest repair is to re-upload the same local PDFs; the upload route will create the corresponding `PaperFile`/`blobUrl`. No migration is required.

---

## 14. Regression Test Strategy

### 14.1 Unit-level

- Extend `validatePdfUpload` tests:
  - rejects a non-PDF body with a `.pdf` name;
  - rejects a PDF with a wrong/empty MIME type if that remains a requirement;
  - accepts a valid `%PDF-` file under the limit.
- Keep `private-storage.test.ts` coverage:
  - no backend → throws;
  - byte-length/SHA mismatch → throws and deletes;
  - privacy failure → throws and deletes.

### 14.2 Route-level (no real storage)

- Multipart upload with `storePrivatePdf` throwing:
  - expect non-2xx;
  - expect **no** `Paper` row (or an explicit failed state), not HTTP 200.
- JSON URL import with storage failure:
  - expect an explicit degraded/failed result; do not silently return a usable paper.
- Ensure `PaperFile.status` never reports `ready` unless bytes were verified.

### 14.3 Dual-path, same-bytes regression (the core test)

Use one fixture (or the verified FlashAttention-2 PDF; SHA-256 `4aa8935d…d5868`) and ingest it through both branches with a mock S3/Blob backend:

1. Multipart upload.
2. JSON URL import where `safeFetchUrl` returns the same bytes.
3. Assert:
   - both create a workspace-owned file/blob reference;
   - both store the same SHA-256 and byte length;
   - `GET /api/papers/:id/file` returns identical bytes/hash;
   - `getPaperText()` returns non-empty text from both;
   - both `Paper` rows have a truthful ingestion state.

This test directly prevents a future regression where one path stores bytes and the other silently does not.

### 14.4 Integration / DB tests

- With an ephemeral test database, assert:
  - `PaperFile.ownerWorkspaceId` matches the requesting workspace;
  - `WorkspacePaper.blobUrl` is workspace-prefixed and not an HTTP URL;
  - a cross-workspace file read is rejected;
  - a failed storage write leaves no `PaperFile`/`blobUrl` and no misleading `PaperFile.status="ready"`.

### 14.5 End-to-end

- Upload a local fixture, open the paper, assert the PDF viewer renders and the analyze endpoint can produce an intro.
- Import the same fixture through a mocked URL source, assert the same.
- Remove the storage backend in a test environment and assert the upload shows an actionable error instead of a paper that opens with “No PDF available.”

### 14.6 Negative cases

- HTML error page named `.pdf` → rejected by magic-byte validation.
- Oversized PDF → rejected before storage.
- Empty/image-only PDF → extraction returns empty; UI distinguishes “no extractable text” from “no stored bytes”.
- Storage backend unavailable → fail closed, no orphan Paper.

---

## 15. Files and Components Investigated

### Ingestion and UI

- `apps/web/components/paper-upload-form.tsx`
- `apps/web/app/api/papers/route.ts`
- `packages/core/src/upload-validation.ts`
- `packages/core/tests/upload-validation.test.ts`
- `apps/web/app/api/papers/ingest/route.ts` (machine ingest; not the UI path)
- `apps/web/app/api/papers/discover/route.ts`
- `apps/web/lib/daily-digest.ts`
- `apps/web/lib/arxiv.ts`

### Storage

- `apps/web/lib/private-storage.ts`
- `apps/web/lib/env.ts`
- `packages/storage/src/pdf-storage.ts`
- `packages/storage/src/object-storage.ts`
- `apps/web/lib/pdf-snapshot.ts`
- `apps/web/app/api/papers/[paperId]/file/route.ts`
- `apps/web/app/api/papers/[paperId]/download/route.ts`
- `apps/web/app/api/papers/[paperId]/arxiv-pdf/route.ts`
- `apps/web/app/api/papers/[paperId]/proxy-pdf/route.ts`
- `apps/web/lib/private-storage.test.ts`
- `apps/web/lib/pdf-snapshot.test.ts`

### Extraction and readability

- `apps/web/lib/pdf-extract.ts`
- `apps/web/lib/paper-text.ts`
- `apps/web/lib/paper-text.test.ts`
- `apps/web/lib/paper-pdf.ts`
- `apps/web/app/(dashboard)/papers/[paperId]/page.tsx`
- `apps/web/components/paper-workspace.tsx`
- `apps/web/components/paper-preview.tsx`
- `apps/web/components/analysis-panel.tsx`
- `apps/web/app/api/papers/[paperId]/analyze/route.ts`
- `apps/web/app/api/papers/[paperId]/chat/route.ts`
- `apps/web/lib/embedding/task-handler.ts`
- `apps/web/lib/retrieval.ts`
- `apps/web/messages/en.json`
- `apps/web/messages/zh.json`

### Database / schema

- `packages/db/prisma/schema.prisma` — `Paper`, `WorkspacePaper`, `PaperFile`, `PaperFileExtract`, `Document`, `DocumentVersion`

### Runtime/configuration

- `.env` (inspected key names only; values not printed)
- running Next process environment (`/proc/.../environ`, key names only)
- `.env.example`
- `docker-compose.yml`
- local PostgreSQL database (read-only queries)

### Local artifacts compared

- `/home/mehd/Documents/Articles/FlashAttention-2.pdf`
- `/home/mehd/Documents/Articles/Efficient Memory Management for Large Language⏎Model Serving with PagedAttention.pdf`
- arXiv `2307.08691`, `2309.06180` (downloaded to `/tmp/opencode/pdf-rca` for hash comparison only)

---

## 16. Repository Integrity Verification

### Initial baseline

| Check | Result |
|---|---|
| Branch | `feat/llm-api-key-encryption` |
| HEAD | `c04eccd01e73af0bb7373f029dc62e6912795c57` |
| `git status --porcelain=v2` | clean (no output) |
| Stashes | none |
| Submodules | none |
| Unstaged/staged/untracked/deleted files | none |

### Investigation actions

- All code and runtime inspection was read-only.
- No application code, schema, migration, test, documentation, or configuration file was modified.
- No dependency was installed or upgraded.
- No commit, push, stash, reset, checkout, or clean was performed.
- Tests executed read-only: `private-storage.test.ts`, `paper-text.test.ts`, `upload-validation.test.ts` (all passed).
- No persistent application data was written. No new Paper/PaperFile/PaperFileExtract rows were created.
- Local PDF bytes were hashed and parsed in memory; no document text was printed.

### Final state

- The only new file is this report:
  - `docs/architecture/PDF-READABILITY-ROOT-CAUSE-INVESTIGATION.md`
- `git status` must show only this untracked report relative to the initial baseline.
- `.env` remains untouched.

---

## 17. Final Verdict

**ROOT CAUSE CONFIRMED**

- **Primary root cause:** no private PDF storage backend is configured in the running deployment, so uploaded PDF bytes are never persisted (RC-1).
- **Code defect that makes it silent:** the upload route catches the storage exception and returns HTTP 200, leaving a paper row with no bytes and no failure state (RC-2).
- **Why the Internet path differs:** it suffers the same storage failure but retains `arxivId`/`pdfUrl`, enabling on-demand re-download and text extraction (RC-3, contributing factor).

**Reproducible:** Yes, deterministically, in the current environment. The same local PDF bytes are valid and extractable, and hash-match their arXiv sources; only persistence and fallback differ.

**Fix confidently specifiable:** Yes. The immediate fix is to configure S3/MinIO or Vercel Blob. The durable fix is a single ingestion contract that validates bytes, requires verified storage, fails closed when storage is unavailable, and records an explicit ingestion state. No new queue, OCR system, or schema redesign is required.

**No fixes were implemented in this task.** Implementation should wait for review and explicit approval of this RCA.
