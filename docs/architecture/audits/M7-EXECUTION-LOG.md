# M7 Execution Log — Private Document Storage & Source Rendering

**Status:** COMPLETE
**Date:** 2026-12-11
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m7` (isolated worktree)
**Feature branch:** `feat/m7-private-pdf-storage`
**Integration branch:** `main`
**Baseline:** `1724894f65a00b4e926dbd5cac91013d2f92a671` (M6 delivered)
**Canonical source of truth:** PostgreSQL
**Binary store:** private S3-compatible object storage
**Derived index:** Qdrant (unchanged)

> This log records the commands, findings, decisions, failures and evidence as
> M7 was executed. It is not a substitute for `M7-FINAL-VERIFICATION.md`.

---

## 1. Initial Git state

Commands:

```bash
git worktree list
git branch --show-current
git rev-parse HEAD
git status --porcelain=v1
git ls-remote origin refs/heads/main
```

Observed:

```text
/home/mehd/Researcher_Lab/paper-viewer     ff0436b [feat/m2-multilingual-lexical]  (dirty, unrelated)
/home/mehd/Researcher_Lab/paper-viewer-m4  1724894 [main]                          (clean)
/home/mehd/Researcher_Lab/paper-viewer-m5  1e143f9 [feat/m5-embedding-service]
/home/mehd/Researcher_Lab/paper-viewer-m6  d1e5184 [feat/m6-e2e-workflow]

origin/main = 1724894f65a00b4e926dbd5cac91013d2f92a671
```

M7 was implemented in a new isolated worktree:

```text
/home/mehd/Researcher_Lab/paper-viewer-m7
  branch feat/m7-private-pdf-storage
  HEAD 1724894
```

No reset, clean, broad restore, stash or broad add was used. The original dirty
worktree remains on `feat/m2-multilingual-lexical` at `ff0436b` with 14
unrelated changes preserved.

---

## 2. Storage environment audit

### 2.1 Host and prior findings

- Pop!_OS 22.04, GLIBC 2.35, x86_64.
- Docker/Podman absent (historical and current).
- PostgreSQL reachable at `127.0.0.1:5432`.
- Ports 9000/9001 were free.
- Prior documents `MINIO-DEPLOYMENT-AND-PDF-STORAGE-AUDIT.md` and
  `NATIVE-MINIO-DEVELOPMENT-ENVIRONMENT-AUDIT.md` already established:
  - the Compose definition is complete but Docker is unavailable;
  - the application S3 contract is complete;
  - a native MinIO binary exists at `/home/mehd/ai/DatabaseFlow/minio`;
  - MinIO's `GetObjectAcl` returns a dummy non-public grant, so the app's ACL
    probe passes with root credentials;
  - the previous M6 browser run had no S3 backend, so real PDF rendering was
    never demonstrated.

### 2.2 Runtime selected

**Native MinIO**, existing binary:

```text
RELEASE.2025-09-07T16-13-09Z (commit 07c3a429bfed, go1.24.6 linux/amd64)
```

Rationale:

- It exercises the same S3 API contract as production.
- It runs natively on this host without Docker.
- It is loopback-only and uses a data directory outside Git.
- It avoids replacing object storage with local-filesystem emulation.

The binary provenance (`+dirty` build from another project) is recorded as a
development-environment limitation; production continues to use the pinned
`minio/minio` image in `docker-compose.prod.yml`.

### 2.3 Runtime startup

```bash
mkdir -p /tmp/opencode/m7-minio-data /tmp/opencode/m7-minio-config

MINIO_ROOT_USER="<dev-access-key>" \
MINIO_ROOT_PASSWORD="<dev-secret-key>" \
MINIO_CONFIG_ENV_FILE=/tmp/opencode/m7-minio-config/env \
/home/mehd/ai/DatabaseFlow/minio server /tmp/opencode/m7-minio-data \
  --address 127.0.0.1:9000 \
  --console-address 127.0.0.1:9001
```

Health:

```text
GET http://127.0.0.1:9000/minio/health/ready → 200
```

The private bucket `paper-pdfs` was created with the AWS SDK (`CreateBucket`),
then a probe object was written and read back. `GetObjectAcl` returned:

```json
[{"Grantee":{"Type":"CanonicalUser"},"Permission":"FULL_CONTROL"}]
```

No `AllUsers` / `AuthenticatedUsers` URI, so the application privacy check
passes.

### 2.4 Disposable databases

```bash
createdb m7_e2e_test   # browser/integration DB
createdb m7_app_test   # unit-suite DATABASE_URL (kept distinct from T3_* URLs)
prisma migrate deploy  # both
```

---

## 3. Architecture audit

### 3.1 Existing storage path

| Piece | Finding |
|---|---|
| `packages/storage/src/pdf-storage.ts` | S3 client + Put/Get/Head/ACL/Delete/List. No range read. |
| `apps/web/lib/private-storage.ts` | Workspace-scoped store/read, integrity + privacy verification, fail-closed. |
| `POST /api/papers` | Validates, preflights storage, stores before publishing, retains objects on DB failure. |
| `GET /api/papers/[paperId]/file` | Authenticated proxy; loaded the whole object into memory and returned only `200`. |
| `PaperFile` | Canonical owner/paper/key/sha/byteLength metadata; content-addressed keys. |
| `DocumentVersion.paperFileId` | Pins extraction provenance to one file. |
| `PaperWorkspace` / `PdfAnnotator` | Existing pdf.js viewer, uses `/api/papers/{id}/file` when bytes are pinned. |
| M6 citation | `?page=` parsed and passed to the reader, but the viewer jump was not reliable. |

### 3.2 Gaps

| ID | Priority | Gap |
|---|---|---|
| M7-01 | P0 | No S3-compatible runtime was available for real browser verification. |
| M7-02 | P0 | The file route buffered the whole PDF and had no `Range`/`206`/`416`/`HEAD` semantics. |
| M7-03 | P1 | Citation navigation silently no-opped when the outline resolved before pdf.js created its viewer. |
| M7-04 | P1 | The 500 ms fit-to-width re-fit reset the citation scroll back to page 1. |
| M7-05 | P2 | The workspace-isolation private-PDF fixture lacked a `LibraryResource`, so it never reached the storage path. |

### 3.3 Non-goals preserved

- No change to ranking, RRF, chunking, extraction, embedding, Qdrant,
  PostgreSQL, Workspace roles or the M4 citation DTO.
- No OCR, graph database, second viewer, signed URL or public bucket.
- No new product entity.

---

## 4. Implementation sequence

### 4.1 Ranged storage primitive

`packages/storage/src/pdf-storage.ts`

- `getPdfObject` accepts an optional S3 `Range` string.

### 4.2 Pure HTTP range parser

`apps/web/lib/pdf-http.ts` (new)

- `parseRangeHeader(value, totalLength)` → `none | partial | unsatisfiable |
  invalid`.
- Single range only; open-ended and suffix ranges supported; end clamped to
  EOF; start at/past EOF is unsatisfiable; malformed/reversed/multi-range is
  invalid.
- `formatContentRange` / `formatUnsatisfiedRange`.

### 4.3 Private delivery

`apps/web/lib/private-storage.ts`

- `resolveWorkspacePdfSource` resolves the newest Workspace-owned `PaperFile`
  (or the legacy Blob fallback) without reading S3 bytes. It re-checks the
  workspace-prefixed key and accepts an optional Prisma client for tests.
- `openWorkspacePdf` performs a full or ranged S3 read and returns a web
  `ReadableStream`; the legacy Blob path slices its bytes.
- Existing `readWorkspacePdf` and `readPinnedPaperFileBytes` are unchanged for
  extraction/backfill callers.

### 4.4 File route

`apps/web/app/api/papers/[paperId]/file/route.ts`

- Shared `GET`/`HEAD` handler.
- Authorization before range parsing.
- `200` full stream, `206` partial stream, `416` with
  `Content-Range: bytes */total`.
- `Accept-Ranges`, `Content-Length`, `Content-Range`,
  `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`.
- `NoSuchKey` → `404`; storage failure → safe `503` with no internal detail.
- Existing live-proxy fallback (`307`) preserved when no pinned bytes exist.

### 4.5 Viewer citation navigation

`apps/web/components/pdf-annotator.tsx`

- `scrollToPage` retries briefly until `PdfHighlighter` has created its viewer
  and page views, then scrolls. It no longer assumes the viewer exists when the
  outline resolves.
- An explicit citation jump sets `scaleIsManual`, preventing the 500 ms
  fit-to-width observer from re-applying the scale and resetting the scroll.
  The existing "Fit width" control restores automatic fit.

`apps/web/components/paper-workspace.tsx`

- The initial-page effect re-runs when the document outline changes, so the
  final viewer (React dev StrictMode loads the document twice) receives the
  citation page. It does not run on the annotation poll.

### 4.6 Tests

| File | Coverage |
|---|---|
| `apps/web/lib/pdf-http.test.ts` | Range parser/formatter (8) |
| `apps/web/app/api/papers/[paperId]/file/route.test.ts` | 401/404, full 200, 206, 416, HEAD, 503, missing object, live fallback (11) |
| `apps/web/lib/private-storage.test.ts` | Source resolution, cross-workspace rejection, S3 range passthrough, Blob slicing (30 total) |
| `apps/web/lib/private-storage.minio.db.test.ts` | Real MinIO write/read/range/privacy/cross-workspace/missing object (4) |
| `apps/web/tests/private-pdf-workflow.spec.ts` | Real upload → worker → viewer → citation page 2 → refresh → evidence → isolation (2) |
| `apps/web/tests/workspace-isolation.spec.ts` | Added the missing `LibraryResource` fixtures so the private-PDF assertions reach storage |

---

## 5. Failures encountered and resolutions

| Failure | Root cause | Resolution |
|---|---|---|
| Citation navigation stayed on page 1 | `scrollToPage` ran before `PdfHighlighter.init()` assigned `this.viewer`; the one-shot call no-opped | Retry until the viewer and page views exist |
| Citation navigation scrolled then reset to page 1 | The outline panel resized the pane; the 500 ms fit-to-width debounce re-applied `page-width` and reset scroll | Suppress the automatic re-fit for an explicit citation jump; "Fit width" restores it |
| React dev StrictMode loaded the PDF twice and replaced the viewer after the jump | The initial-page effect had a one-shot guard | Re-apply when the outline/document changes |
| `workspace-isolation` expected 307 but got 404 | The fixture had no `LibraryResource`, so `canAccessPaperForUser` denied before storage | Added the canonical Library rows to the fixture |
| `private-storage.minio.db.test.ts` failed with `INGEST_API_KEY` required | `getEnv()` validates the whole environment | Pass `INGEST_API_KEY` in the test command |
| `annotations.spec.ts` / `annotation-jump.spec.ts` still fail | Their fixtures serve PDFs from `http://127.0.0.1`; the existing SSRF guard requires HTTPS and blocks loopback by default | Pre-existing test-environment incompatibility, unrelated to M7. The M7 upload journey bypasses that path and passes. |

---

## 6. Test evidence

### 6.1 Focused unit/component

```bash
corepack pnpm --filter @paper-viewer/web exec vitest run \
  lib/pdf-http.test.ts \
  "app/api/papers/[paperId]/file/route.test.ts" \
  lib/private-storage.test.ts
```

```text
Test Files  3 passed (3)
Tests       49 passed (49)
```

### 6.2 Real MinIO integration

```bash
T3_5_TEST_DATABASE_URL=postgresql://.../m7_e2e_test \
AUTH_SECRET=... INGEST_API_KEY=... \
S3_TEST_ENDPOINT=http://127.0.0.1:9000 \
S3_TEST_ACCESS_KEY_ID=... S3_TEST_SECRET_ACCESS_KEY=... \
S3_TEST_BUCKET=paper-pdfs \
corepack pnpm --filter @paper-viewer/web exec vitest run \
  lib/private-storage.minio.db.test.ts
```

```text
Test Files  1 passed (1)
Tests       4 passed (4)
```

Verified: real bytes persisted, canonical metadata linked, full read hash
matches, `bytes=0-99` returns 100 bytes, suffix range matches, anonymous bucket
URL is `403/404`, a second Workspace resolves no source, and a deleted object
raises `NoSuchKey`.

### 6.3 Browser E2E (real upload + real worker + real MinIO)

Prerequisites:

```bash
# dev server (uses gitignored .env)
corepack pnpm dev

# worker (path aliases need the web tsconfig)
cd apps/web
TSX_TSCONFIG_PATH=tsconfig.json ../../node_modules/.bin/dotenv -e ../../.env -- \
  ../../node_modules/.pnpm/tsx@4.22.4/node_modules/tsx/dist/cli.mjs \
  scripts/task-worker.ts
```

Run:

```bash
cd apps/web
DATABASE_URL=postgresql://.../m7_e2e_test \
AUTH_SECRET=... INGEST_API_KEY=... \
S3_ENDPOINT=http://127.0.0.1:9000 \
S3_ACCESS_KEY_ID=... S3_SECRET_ACCESS_KEY=... S3_BUCKET=paper-pdfs \
corepack pnpm exec playwright test tests/private-pdf-workflow.spec.ts \
  --workers=1
```

```text
2 passed (16.2s)
```

The first test proves:

1. `POST /api/papers` uploads the real fixture.
2. `PaperFile.sha256` and `byteLength` match; `HeadObject` sees the object.
3. The worker reaches `READY`; `DocumentVersion.pageCount = 2`; a page-2 chunk
   contains the expected text.
4. Full delivery hashes to the fixture; `Range: bytes=0-99` returns `206` and
   exactly 100 matching bytes.
5. The browser renders both pages and the page-2 text layer.
6. A search result opens `/papers/{id}?from=search&page=2`; the viewer scrolls
   page 2 to the top (page 1 is out of view), not merely the URL.
7. A refresh preserves the selected page.
8. An evidence note is saved and opens in the Discussion tab with page 2 still
   selected.

The second test proves a second Workspace gets `404` for full and ranged
requests, a guessed Paper ID is `404`, and the object key is not anonymously
readable.

### 6.4 M6 browser journey re-run with real storage

```bash
corepack pnpm exec playwright test tests/search-workflow.spec.ts --workers=1
```

```text
3 passed (13.2s)
```

### 6.5 Authorization regression

```bash
corepack pnpm exec playwright test \
  tests/workspace-isolation.spec.ts tests/auth.spec.ts --workers=1
```

```text
14 passed (17.4s)
```

The previously documented two failures (private-PDF route expected 307, got 404)
were traced to a missing `LibraryResource` fixture, not to storage. With the
canonical fixture row added, both pass and the test now exercises the private
file path.

### 6.6 Full web suite (disposable PostgreSQL + real MinIO)

```bash
DATABASE_URL=postgresql://.../m7_app_test \
T3_5_TEST_DATABASE_URL=postgresql://.../m7_e2e_test \
T3_7_TEST_DATABASE_URL=postgresql://.../m7_e2e_test \
AUTH_SECRET=... INGEST_API_KEY=... \
S3_ENDPOINT=http://127.0.0.1:9000 \
S3_ACCESS_KEY_ID=... S3_SECRET_ACCESS_KEY=... S3_BUCKET=paper-pdfs \
S3_TEST_ENDPOINT=http://127.0.0.1:9000 \
S3_TEST_ACCESS_KEY_ID=... S3_TEST_SECRET_ACCESS_KEY=... \
S3_TEST_BUCKET=paper-pdfs \
corepack pnpm --filter @paper-viewer/web test
```

```text
Test Files  174 passed | 36 skipped (210)
Tests       1499 passed | 366 skipped (1865)
```

### 6.7 Package suites and static checks

```text
@paper-viewer/core:    195 passed
@paper-viewer/db:      110 passed | 205 skipped
@paper-viewer/storage:   2 passed
pnpm -r lint:          PASS
git diff --check:      PASS
```

---

## 7. Storage failure and recovery (live)

With the real MinIO process stopped:

```bash
curl -b <session-cookie> -F "pdf=@apps/web/tests/fixtures/sample-paper.pdf" \
  http://127.0.0.1:3000/api/papers
```

Result:

```json
{"error":"storage_failed","message":"The PDF could not be stored privately. Please try again; if the problem persists, contact an administrator.","correlationId":"..."}
HTTP 502
```

Database before/after: `Paper` count stayed `18`; `PaperFile` count was `0`.
No partial Paper, file or object was created.

After restarting MinIO and waiting for `/minio/health/ready`:

```text
HTTP 200 {"ok":true,"paperId":"...","documentProcessing":{"state":"QUEUED",...}}
```

A second identical upload returned:

```json
{"ok":true,"paperId":"<same>","duplicate":true,
 "documentProcessing":{"state":"EXISTING","versionCreated":false,"deduplicated":true}}
```

Counts: `Paper` 19 (+1), `PaperFile` for the Workspace 1. No duplicate object or
row.

Delivery after recovery:

```text
GET /api/papers/<id>/file               → 200, 1323 bytes, SHA-256 matches fixture
GET /api/papers/<id>/file Range: 0-99   → 206, 100 bytes,
                                          Content-Range: bytes 0-99/1323
```

The test Workspace, Paper, user and object were then deleted.

---

## 8. Known limitations

1. The native MinIO binary is an existing `+dirty` build from another project.
   It is suitable for local/integration verification; production uses the
   pinned container image.
2. MinIO's dummy ACL probe requires credentials with the equivalent of
   `s3:GetBucketPolicy`; root credentials satisfy it. A restricted identity
   without that permission fails closed as indeterminate.
3. The legacy Vercel Blob fallback slices in memory; the primary S3 path
   streams and supports ranges.
4. An explicit citation jump suppresses the automatic fit-to-width re-fit until
   the reader clicks "Fit width". This is deliberate: the re-fit reset the
   scroll to page 1.
5. `annotations.spec.ts`, `annotation-jump.spec.ts`, `area-select.spec.ts` and
   similar viewer specs use `http://127.0.0.1` PDF URLs. The pre-existing SSRF
   guard requires HTTPS and blocks loopback, so those specs cannot load their
   fixture in this environment. This is independent of M7; the M7 journey uses a
   real upload and passes.
6. No precise text highlight is synthesized from chunk geometry (M6 decision
   preserved).
7. The search page remains session-Workspace scoped, like Library/Topics/
   Reports.
8. Dense retrieval still depends on the M5 embedding service and Qdrant; M7
   did not change that path.

---

## 9. Git delivery record

- Feature branch: `feat/m7-private-pdf-storage`.
- Feature commit: `b600e3643b36643a0a6efc6861050181dafd144f`
  (`feat(storage): deliver private PDFs with range support and cited-page
  rendering`).
- Feature push: `origin/feat/m7-private-pdf-storage` verified at the same SHA.
- Integration branch before merge: `main` =
  `1724894f65a00b4e926dbd5cac91013d2f92a671`.
- Merge strategy: `git merge --no-ff`.
- Merge commit: `a3023aec6236cf5cdc6ccd7cfa7889070b572544`.
- Post-merge tree equality: feature and `main` trees are both
  `57b79b1d3d1c5db44bcebd28ad95842c1cf4a5ff`.
- Post-merge checks: `pnpm -r lint` PASS; full web suite with disposable
  PostgreSQL and real MinIO PASS (1499 passed / 366 skipped); `git diff
  --check` PASS.
- Remote `main` after merge: `a3023aec6236cf5cdc6ccd7cfa7889070b572544`.
- A delivery-record documentation commit follows on `main`; the final report
  records the resulting remote SHA.
- No force-push, reset, clean, broad restore, stash or broad add was used.
- The original dirty worktree `/home/mehd/Researcher_Lab/paper-viewer` remains
  on `feat/m2-multilingual-lexical` at `ff0436b` with its 14 unrelated changes
  preserved.

---

## 10. Cleanup

- MinIO and the dev server were stopped after verification.
- The disposable `m7_e2e_test` / `m7_app_test` databases and the MinIO data
  directory are local-only and were not committed.
- No credentials, private PDFs, object data or machine-specific paths were
  added to Git.
