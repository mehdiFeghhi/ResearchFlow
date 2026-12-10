# M7 Final Verification — Private Document Storage & Source Rendering

**Status:** `PASS`
**Date:** 2026-12-11
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m7` (isolated worktree)
**Feature branch:** `feat/m7-private-pdf-storage`
**Integration branch:** `main`
**Baseline:** `1724894f65a00b4e926dbd5cac91013d2f92a671` (M6 delivered)
**Canonical source of truth:** PostgreSQL
**Binary store:** private S3-compatible object storage (native MinIO for verification)
**Derived index:** Qdrant (unchanged)

> M7 is a storage and source-rendering phase. It does not change ranking,
> chunking, extraction, the embedding model, the M4 citation DTO or the M6
> retrieval workflow.

---

## 1. Final verdict

**`PASS`**

The central acceptance criterion was demonstrated in a real browser against
real PostgreSQL, a real background worker and a real private MinIO bucket:

```text
sign in → upload real PDF → private object stored
        → worker extracts/chunks → document READY
        → browser renders the stored bytes (2 pages)
        → search result → /papers/{id}?from=search&page=2
        → viewer scrolls page 2 to the top
        → refresh keeps page 2
        → evidence note appears in Discussion with page 2 still selected
```

No PDF response was mocked or intercepted.

| Acceptance criterion | Result |
|---|---|
| Working private S3-compatible runtime | **PASS** — native MinIO `RELEASE.2025-09-07T16-13-09Z` |
| Valid PDFs upload successfully | **PASS** |
| Object bytes persist in private storage | **PASS** — `HeadObject` + SHA-256 |
| Canonical records reference stored objects | **PASS** — `PaperFile` + `DocumentVersion.paperFileId` |
| Private access authorized from canonical data | **PASS** |
| Cross-Workspace access rejected | **PASS** — full and ranged requests return `404` |
| HTTP range requests | **PASS** — `206`, `Content-Range`, `416`, `HEAD` |
| Existing viewer loads real bytes | **PASS** — 2 pages and text layer rendered |
| Citation opens the actual cited page | **PASS** — page 2 scrolled into view |
| Page navigation survives refresh | **PASS** |
| Evidence capture remains functional | **PASS** |
| Storage failure and recovery verified | **PASS** — `502` with no rows, then clean retry |
| M6 browser tests with real storage | **PASS** — 3/3 search workflow |
| M1–M6 contracts and security intact | **PASS** |
| Documentation complete | **PASS** |
| Feature push, merge and remote SHA verified | **PASS** (recorded in §9) |

---

## 2. Runtime and configuration

| Item | Value |
|---|---|
| Runtime | native MinIO binary |
| Version | `RELEASE.2025-09-07T16-13-09Z` (commit `07c3a429bfed`, go1.24.6) |
| API | `127.0.0.1:9000` (loopback only) |
| Console | `127.0.0.1:9001` (loopback only) |
| Data dir | `/tmp/opencode/m7-minio-data` (outside Git) |
| Bucket | `paper-pdfs`, private |
| Addressing | path-style |
| App variables | existing `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET`, `S3_FORCE_PATH_STYLE`, `MAX_PDF_UPLOAD_MB` |

No new configuration variable was introduced. The existing `.env.example`
already documents these names with placeholders.

The ACL probe returns MinIO's dummy `CanonicalUser/FULL_CONTROL` grant with no
public URI, so `verifyStoredPdfPrivacy` passes with the deployment credential.

---

## 3. Upload and object persistence

- `POST /api/papers` validated the fixture, preflighted storage, wrote the
  object, read it back, verified byte length and SHA-256, called `HeadObject`,
  checked the ACL, then published Paper/WorkspacePaper/PaperFile/
  LibraryResource and enqueued extraction.
- `PaperFile.sha256` and `byteLength` matched the uploaded fixture.
- `HeadObject` reported the same byte length.
- The worker reached `DocumentVersion.status = READY` with `pageCount = 2`.
- A page-2 `DocumentChunk` contained the expected extracted text.

Storage failure path:

```text
MinIO stopped → POST /api/papers → HTTP 502 storage_failed
Paper count unchanged; PaperFile count 0
```

No success response was returned when the object write failed.

Recovery:

```text
MinIO restarted → POST /api/papers → HTTP 200, PaperFile created
repeat same upload → HTTP 200, duplicate:true, versionCreated:false
Paper +1; PaperFile 1; no duplicate object
```

---

## 4. Authorized delivery

`GET` and `HEAD /api/papers/{paperId}/file` enforce, in order:

1. authenticated session;
2. `canAccessPaperForUser` (Workspace membership, Library resource, PRIVATE
   ownership, archived state, TASK_PARTICIPANTS);
3. `PaperFile.ownerWorkspaceId = resolved Workspace`;
4. workspace-prefixed object key;
5. range validation.

Verified:

| Check | Result |
|---|---|
| Workspace A member reads its PDF | `200` |
| Workspace B user reads A's Paper | `404` |
| Workspace B user sends a range request | `404` |
| Guessed Paper ID | `404` |
| Guessed/known object key via bucket URL | `403/404` |
| Full response SHA-256 | matches fixture |
| Response cache policy | `private, no-store` |
| Error body | no endpoint, key, SQL or credential |

No signed URL is issued or persisted; the browser never talks to the bucket.

---

## 5. HTTP range verification

| Request | Result |
|---|---|
| no `Range` | `200`, full `1323` bytes |
| `bytes=0-99` | `206`, `100` bytes, `Content-Range: bytes 0-99/1323` |
| suffix / open-ended | parsed and clamped to EOF |
| `bytes=1323-` | `416`, `Content-Range: bytes */1323` |
| malformed / reversed / multi-range | `416` |
| `HEAD` | `200`, full length headers, no body |
| range after authorization failure | `404`, no storage read |

The route authorizes before inspecting the `Range` header.

---

## 6. Browser PDF rendering and citation navigation

Real browser run (`tests/private-pdf-workflow.spec.ts`, Chromium, real dev
server, real worker, real MinIO):

```text
✓ uploads a real PDF, renders it, and navigates a citation to page 2
✓ another workspace cannot read the private PDF, even with a range request
2 passed
```

Observed in the browser:

- `.pdfViewer .page` count = 2;
- page-2 text layer contained the fixture's page-2 sentence;
- the viewer rendered canvases from the real bytes;
- a search result for `second page proves` returned page 2;
- clicking "Open source" navigated to
  `/papers/{id}?from=search&page=2`;
- the scroll container moved page 2 to the top
  (`page1Bottom` was above the reading area, not merely the URL);
- `page.reload()` kept page 2 selected;
- saving an evidence note and opening `?tab=comments` showed the note with page
  2 still selected.

This is stronger than a URL or `200` assertion: the test measured the scroll
container and the page elements.

---

## 7. Evidence workflow

The M6 evidence-note workflow remains intact:

- `POST /api/papers/{paperId}/comments` with canonical `pageNumber` and quoted
  excerpt;
- the note appears in the paper's Discussion tab;
- the saved note link includes `page=2&tab=comments`;
- opening it re-renders the real PDF and keeps page 2 selected.

No annotation is synthesized from chunk geometry. The M4 geometry contract and
the M6 decision are preserved.

---

## 8. Regression results

### 8.1 Full web suite

Command shape:

```bash
DATABASE_URL=.../m7_app_test \
T3_5_TEST_DATABASE_URL=.../m7_e2e_test \
T3_7_TEST_DATABASE_URL=.../m7_e2e_test \
AUTH_SECRET=... INGEST_API_KEY=... \
S3_ENDPOINT=http://127.0.0.1:9000 ... \
S3_TEST_ENDPOINT=http://127.0.0.1:9000 ... \
corepack pnpm --filter @paper-viewer/web test
```

```text
Test Files  174 passed | 36 skipped (210)
Tests       1499 passed | 366 skipped (1865)
```

Includes the new range parser, route, private-storage, real-MinIO and M6
retrieval suites.

### 8.2 Package suites

```text
@paper-viewer/core:    195 passed
@paper-viewer/db:      110 passed | 205 skipped
@paper-viewer/storage:   2 passed
```

### 8.3 Static checks

```text
pnpm -r lint:      PASS
git diff --check:  PASS
```

### 8.4 Browser suites

```text
tests/private-pdf-workflow.spec.ts                 2 passed
tests/search-workflow.spec.ts (M6)                 3 passed
tests/workspace-isolation.spec.ts + tests/auth.spec.ts  14 passed
```

The two previously documented `workspace-isolation` failures were traced to a
missing `LibraryResource` fixture. With the canonical row added, the test now
reaches the private-file path and passes. This corrects the M6 limitation note.

---

## 9. Known limitations

1. The local verification used an existing native MinIO binary
   (`+dirty` build from another project). Production uses the pinned
   `minio/minio` container image and a persistent private volume.
2. MinIO's dummy ACL probe requires credentials with the equivalent of
   `s3:GetBucketPolicy`; root credentials satisfy it. A restricted identity
   without that permission fails closed.
3. The legacy Vercel Blob fallback slices in memory; the S3 path streams and
   supports ranges.
4. An explicit citation jump suppresses the automatic fit-to-width re-fit until
   the reader clicks "Fit width". This is deliberate: the 500 ms re-fit reset
   the citation scroll to page 1.
5. `annotations.spec.ts`, `annotation-jump.spec.ts`, `area-select.spec.ts` and
   similar viewer specs use `http://127.0.0.1` PDF URLs. The pre-existing SSRF
   guard requires HTTPS and blocks loopback, so those specs cannot load their
   fixture in this environment. This is independent of M7; the M7 journey uses
   a real upload and passes.
6. No precise text highlight is synthesized from chunk geometry (M6 decision
   preserved).
7. Dense retrieval still depends on the M5 embedding service and Qdrant; M7 did
   not change that path.
8. The search page remains session-Workspace scoped, like Library/Topics/
   Reports.

---

## 10. Git delivery record

- Feature branch: `feat/m7-private-pdf-storage`
- Baseline `main`: `1724894f65a00b4e926dbd5cac91013d2f92a671`
- Feature commit: `b600e3643b36643a0a6efc6861050181dafd144f`
- Feature push verification: `git ls-remote origin
  refs/heads/feat/m7-private-pdf-storage` returned the same SHA.
- Merge strategy: `git merge --no-ff`
- Merge commit: `a3023aec6236cf5cdc6ccd7cfa7889070b572544`
- Post-merge tree equality: feature and `main` trees are both
  `57b79b1d3d1c5db44bcebd28ad95842c1cf4a5ff`
- Post-merge checks: `pnpm -r lint` PASS; full web suite with disposable
  PostgreSQL and real MinIO PASS (1499 passed / 366 skipped); `git diff
  --check` PASS.
- Remote `main` after merge: `a3023aec6236cf5cdc6ccd7cfa7889070b572544`
- A delivery-record documentation commit follows on `main`; the final response
  records the resulting remote SHA.
- No force-push, reset, clean, broad restore, stash or broad add was used.
- The original dirty worktree at `/home/mehd/Researcher_Lab/paper-viewer`
  remains on `feat/m2-multilingual-lexical` at `ff0436b` with its 14 unrelated
  changes preserved.

---

## 11. Audit document paths

- `docs/architecture/audits/M7-EXECUTION-LOG.md`
- `docs/architecture/audits/M7-FINAL-VERIFICATION.md` (this file)
- `docs/architecture/M7-PRIVATE-DOCUMENT-STORAGE.md`
