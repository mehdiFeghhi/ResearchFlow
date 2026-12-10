# M7 — Private Document Storage and Source Rendering

**Status:** Implemented and verified
**Date:** 2026-12-11
**Baseline:** `1724894` (M6 delivered)
**Canonical source of truth:** PostgreSQL
**Binary store:** private S3-compatible object storage
**Derived index:** Qdrant (unchanged)

This document describes how ResearchFlow stores, authorizes, delivers and renders
original PDF bytes. It is the operational companion to
`M7-EXECUTION-LOG.md` and `M7-FINAL-VERIFICATION.md`.

The retrieval, chunking, embedding and citation contracts from M1–M6 are
unchanged. M7 adds reliable HTTP delivery and browser rendering for the bytes
those contracts already reference.

---

## 1. Storage architecture

```text
Browser
  │  GET /api/papers/{paperId}/file        (session cookie)
  │  Range: bytes=...
  ▼
Next.js route (authenticated proxy)
  │  1. getCurrentUser
  │  2. canAccessPaperForUser
  │  3. resolveWorkspacePdfSource  (PostgreSQL)
  │  4. validate Range against canonical byteLength
  ▼
Private S3-compatible store (MinIO / S3)
  │  GetObject (optional Range)
  ▼
Web ReadableStream → Response (200 / 206 / 416)
```

- PostgreSQL owns Paper, Document, DocumentVersion, PaperFile and chunk
  metadata.
- The object store owns only the original PDF bytes (and other explicitly
  designated binary artifacts).
- Qdrant is derived and never authorizes a read or supplies citation metadata.

The application never exposes a storage endpoint, bucket name, object key or
signed URL to the browser. Every byte passes through the authenticated route.

---

## 2. Object identity

Object keys are content-addressed and tenant-scoped:

```text
workspaces/{workspaceId}/papers/{paperId}/files/{sha256}.pdf
```

`PaperFile` is the canonical metadata row:

| Field | Meaning |
|---|---|
| `ownerWorkspaceId` | tenant that owns the bytes; every read filters on it |
| `paperId` | global Paper identity |
| `objectKey` | content-addressed storage key |
| `sha256` | digest of the stored bytes |
| `byteLength` | canonical length used for `Content-Length` and range validation |
| `contentType` | `application/pdf` |
| `fileName` | display/download name |

`DocumentVersion.paperFileId` pins the exact `PaperFile` used for extraction, so
a later replacement cannot silently change the provenance of an existing
version. The viewer serves the newest `PaperFile` for the Workspace/Paper; the
extraction pipeline always reads the version-pinned file
(`readPinnedPaperFileBytes`).

Identical bytes resolve to the same key. A replacement reuses the existing
`PaperFile` row rather than creating a duplicate; the row identity is stable.

---

## 3. Bucket configuration

| Setting | Value |
|---|---|
| Bucket | `paper-pdfs` (configurable with `S3_BUCKET`) |
| Policy | private; no anonymous read/list |
| Endpoint | `S3_ENDPOINT` |
| Region | `S3_REGION` (default `us-east-1`) |
| Addressing | path-style when `S3_FORCE_PATH_STYLE=true` (required by MinIO) |
| Credentials | `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` |
| Upload limit | `MAX_PDF_UPLOAD_MB` (default 50) |

After every write the application:

1. reads the object back and compares byte length and SHA-256;
2. calls `HeadObject` to confirm existence;
3. calls `GetObjectAcl` and rejects a public `AllUsers` / `AuthenticatedUsers`
   grant;
4. treats an unverifiable ACL as an indeterminate failure, never as private.

MinIO returns a dummy `CanonicalUser` ACL with no public URI. Root credentials
satisfy its internal authorization for the ACL probe. A restricted application
identity must be granted the equivalent of `s3:GetBucketPolicy` in addition to
object read/write/delete, or the ACL check will be indeterminate and uploads
will fail closed.

---

## 4. Private access model

The only delivery route is:

```text
GET  /api/papers/{paperId}/file
HEAD /api/papers/{paperId}/file
```

Every request enforces, in order:

1. authenticated session;
2. Workspace membership and the canonical `canAccessPaperForUser` policy
   (Library resource, PRIVATE ownership, archived state, TASK_PARTICIPANTS);
3. a `PaperFile` whose `ownerWorkspaceId` equals the resolved Workspace;
4. the workspace-prefixed object key (defence in depth);
5. range validation against the canonical length.

A guessed Paper ID, Document ID, DocumentVersion ID, object key or bucket URL
does not grant access. A cross-Workspace request is a uniform `404`, never a
`403`, so it does not reveal that another tenant's resource exists.

No signed URLs are issued or persisted. The browser never talks to object
storage directly.

---

## 5. Upload flow

```text
POST /api/papers (multipart or URL/arXiv import)
  │
  ├─ validate type / signature / size
  ├─ assert private storage configured       (503 before any row)
  ├─ PutObject                                (fail-closed)
  ├─ read back + SHA-256 + HeadObject + ACL   (fail-closed)
  ├─ publish Paper + WorkspacePaper + PaperFile + LibraryResource
  ├─ enqueue Document/version extraction
  └─ 200 { ok, paperId, documentProcessing }
```

- A storage write failure returns `502 storage_failed`; a missing backend
  returns `503 storage_unavailable`. Neither creates a Paper row.
- The object is written before the database transaction. If the transaction
  fails, the object is retained (never deleted), because another in-flight
  writer may reference the same content-addressed key. A Paper row is not
  published by that request.
- A duplicate upload of the same bytes reuses the existing `PaperFile` and
  returns `duplicate: true`; it does not create a second object or row.
- Extraction and embedding remain the existing M1–M6 lifecycle. Upload success
  does not imply "searchable"; the processing status reports extraction and
  search readiness separately.

---

## 6. Download flow

```text
GET /api/papers/{paperId}/file
  ├─ 401 unauthenticated
  ├─ 404 not visible in this Workspace
  ├─ 307 live proxy        (no pinned bytes; arXiv/publisher source)
  ├─ 200 full stream       (pinned private object)
  ├─ 206 partial stream    (satisfiable Range)
  └─ 416                   (malformed/unsatisfiable Range)
```

Response headers for a private object:

```text
Content-Type: application/pdf
Content-Disposition: inline; filename="..."
Accept-Ranges: bytes
Content-Length: <full or selected length>
Content-Range: bytes <start>-<end>/<total>   (206 only)
Cache-Control: private, no-store
X-Content-Type-Options: nosniff
```

The S3 body is converted to a web `ReadableStream`; the application does not
buffer a large full response. The legacy Vercel Blob fallback is read in memory
and sliced because that provider path has no range primitive here; Blob is a
compatibility path, not the primary store.

Errors never include storage endpoints, credentials, object keys or SQL.

---

## 7. Range request behavior

Only a single range is supported:

| Header | Result |
|---|---|
| absent / blank | `200`, full body |
| `bytes=0-99` | `206`, bytes 0–99 inclusive |
| `bytes=100-` | `206`, bytes 100–EOF |
| `bytes=-100` | `206`, last 100 bytes |
| end beyond EOF | clamped to EOF |
| start at/past EOF | `416` + `Content-Range: bytes */total` |
| reversed / malformed / multi-range | `416` |
| `HEAD` | `200`, full length headers, no body |

Authorization runs before the `Range` header is inspected, so a range request
cannot bypass access control. The range is validated against
`PaperFile.byteLength` before the provider is called.

---

## 8. PDF viewer integration

The existing pdf.js viewer (`PdfAnnotator` / `StablePdfHighlighter`) consumes
`/api/papers/{paperId}/file` directly. It issues normal range requests; no
second viewer or blob workaround was introduced.

- The viewer shows its existing loading/error states.
- Page count and text layer come from the real PDF document.
- A missing pinned object falls back to the existing authenticated live proxy
  for arXiv/publisher sources; a paper with no bytes shows the existing
  fallback notice.

---

## 9. Citation navigation

A retrieval result links to:

```text
/papers/{paperId}?from=search&page={citation.locator.pageNumber}
```

- `parsePositivePage` accepts only a positive integer; anything else is ignored.
- The paper page passes the page to `PaperWorkspace`.
- `scrollToPage` waits until pdf.js has created its viewer and page views, then
  calls `scrollPageIntoView({ pageNumber })`.
- The reader re-applies the jump when its document is swapped in (React dev
  StrictMode loads it twice) and after a refresh, because the effect depends on
  the document outline.
- An explicit citation jump disables the automatic 500 ms fit-to-width re-fit
  for that view. Without this, the sidebar/layout resize re-applied
  `page-width` and silently scrolled back to page 1. The reader can restore
  automatic fit with the existing "Fit width" control.

No highlight or geometry is fabricated. The canonical M4 bbox (PDF points,
top-left origin) is not the highlighter's coordinate system, and the unpdf
fallback emits page-wide blocks. Page-level navigation plus the existing
evidence-note workflow preserve source context without inventing a selection.

---

## 10. Local development setup

The host may already have a native MinIO binary. Do not install Docker solely
for this phase, and do not commit a binary or data directory.

### Start a loopback-only MinIO

```bash
mkdir -p /tmp/opencode/m7-minio-data /tmp/opencode/m7-minio-config

MINIO_ROOT_USER="<dev-access-key>" \
MINIO_ROOT_PASSWORD="<dev-secret-key>" \
MINIO_CONFIG_ENV_FILE=/tmp/opencode/m7-minio-config/env \
/path/to/minio server /tmp/opencode/m7-minio-data \
  --address 127.0.0.1:9000 \
  --console-address 127.0.0.1:9001
```

- Bind to loopback only.
- Keep the data directory outside the repository.
- Health check: `curl -f http://127.0.0.1:9000/minio/health/ready`.

### Create the private bucket

With `mc`:

```bash
mc alias set local http://127.0.0.1:9000 "<dev-access-key>" "<dev-secret-key>"
mc mb --ignore-existing local/paper-pdfs
mc anonymous set none local/paper-pdfs
```

Without `mc`, use any S3 SDK with `CreateBucket` / `HeadBucket`; the default
bucket policy is private. Verify an anonymous GET of a known object returns
`403` or `404`.

### Configure the application

Create a gitignored `.env` (never commit it):

```dotenv
S3_ENDPOINT="http://127.0.0.1:9000"
S3_REGION="us-east-1"
S3_ACCESS_KEY_ID="<dev-access-key>"
S3_SECRET_ACCESS_KEY="<dev-secret-key>"
S3_BUCKET="paper-pdfs"
S3_FORCE_PATH_STYLE="true"
MAX_PDF_UPLOAD_MB="50"
```

The existing `.env.example` already lists these names with placeholders.

### Stop

```bash
# Ctrl-C the MinIO process, or:
kill <minio-pid>
```

The disposable data directory can then be removed. Never remove a production
volume.

---

## 11. Operational deployment requirements

- Use the pinned private MinIO/S3 deployment (`docker-compose.prod.yml` already
  defines `minio`, a persistent volume, internal-only ports and a one-shot
  bucket initializer).
- Do not publish the object-store API or console to the public internet.
- Keep the bucket private; no anonymous read/list policy.
- Provide credentials through the deployment secret store, never in Git.
- Terminate TLS at the ingress or configure the S3 endpoint with TLS.
- Ensure the application identity can `GetObject`, `PutObject`, `HeadObject`,
  `GetObjectAcl`, `DeleteObject` and list its own prefix. For MinIO's dummy ACL
  probe, grant the equivalent of `s3:GetBucketPolicy` or use a dedicated
  deployment credential with that permission.
- Monitor storage failures (`PRIVATE_PDF_STORAGE_FAILED`,
  `STORAGE_DOWNLOAD_FAILED`) and bucket capacity.
- Uploads and reads are bounded by `MAX_PDF_UPLOAD_MB` and the existing
  timeouts; the delivery route streams and does not buffer full objects.
- Retention: superseded content-addressed objects are retained. A future
  reconciliation job must compare workspace objects with current `PaperFile`
  rows and apply an age grace period before deleting zero-reference objects.
  Never delete an object immediately after a replacement.

---

## 12. Environment example (placeholders only)

```dotenv
S3_ENDPOINT="https://s3.example.internal"
S3_REGION="us-east-1"
S3_ACCESS_KEY_ID="<access-key-id>"
S3_SECRET_ACCESS_KEY="<secret-access-key>"
S3_BUCKET="paper-pdfs"
S3_FORCE_PATH_STYLE="true"
MAX_PDF_UPLOAD_MB="50"
```

No real credential, object key, private PDF or local object-store directory is
committed to Git.
