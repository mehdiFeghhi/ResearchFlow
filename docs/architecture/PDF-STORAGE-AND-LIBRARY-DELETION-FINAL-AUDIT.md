# PDF Storage and Library Deletion — Final Independent Audit

**Date:** 2026-12-03  
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`  
**Branch:** `feat/llm-api-key-encryption`  
**HEAD observed:** `c04eccd01e73af0bb7373f029dc62e6912795c57`  
**Mode:** Read-only Git inspection for the audit; additive code/docs for Library removal. No commit, push, stage, revert, reset, clean, stash, Docker start/stop, or environment/Compose edit was performed.

> The working tree is shared with concurrent Observability and MinIO-environment work. This report snapshots the state at audit time; later concurrent edits may add files.

---

## PART 1 — Verdicts

### PDF Storage Concurrency

# `PASS WITH LIMITATIONS`

The B-1 ordering fix and the B-2 retention fix are correctly implemented in `apps/web/app/api/papers/route.ts` and `apps/web/lib/private-storage.ts`:

- A new Paper is not published until the private object is durable.
- Paper, WorkspacePaper, LibraryResource, topic links and PaperFile/`blobUrl` are written in one transaction.
- Storage failure publishes no Paper and performs no Paper deletion.
- Database failure after storage retains the object and publishes no Paper.
- Duplicate-attachment failure leaves the existing Paper and relationships intact.
- No failure-compensation path calls `deletePrivatePdf()` or `paper.delete()`.

Limitations that prevent a clean `PASS`:

1. **The retry claim is inaccurate for new-Paper uploads.** The object key includes a freshly generated `randomUUID()`, so a retry selects a new key and cannot reuse the retained object. The claim is true only for duplicate attachment to an existing Paper.
2. **Real S3/MinIO/Blob integration is unverified.** There is no configured backend/credentials and Docker is unavailable.
3. **Two adjacent file-management routes contain unsafe deletion ordering** (pre-existing, not introduced by this change set; see B-2 analysis).
4. **Duplicate detection is not serialized.** `findLibraryDuplicate()` runs before the transaction and there is no database uniqueness constraint on `(workspaceId, normalized title/arxivId)`. Two concurrent first-time uploads of the same article can both publish separate `Paper` rows. This is not a storage-safety regression and does not delete data, but it is a residual duplication risk.
5. **The PDF and Observability changes are intermingled** in `apps/web/app/api/papers/route.ts` and `apps/web/lib/private-storage.ts`, so a clean standalone commit requires hunk-level selection.
6. **The production build is blocked by unrelated Observability code**, not by PDF code.

### Research Library Document Removal

# `IMPLEMENTED WITH LIMITATIONS`

Removal is implemented as the established L1a-07 reversible soft retirement, not a hard delete:

- API: `PATCH /api/w/{workspaceId}/library/{resourceId}` with `{ action: "remove", confirm: true }`.
- Service: `removeLibraryResource()` delegates to the existing transactional lifecycle transition.
- Authorization: the authoritative L1a-03 resolver; WORKSPACE owner or OWNER/ADMIN only.
- UI: active, manageable Library rows show a localized “Remove from Library” action with an explicit confirmation dialog; success refreshes the list.
- Data integrity: the global Paper, PaperFile/private object reference, Document, annotations, comments, readings, Task/Project references and deliverables are all retained; no storage object is deleted.
- Tests: route, component, page, and 11 real-PostgreSQL acceptance tests pass.

Limitations:

1. **PRIVATE and TASK_PARTICIPANTS removal is gated.** The existing release model keeps both scopes outside the L1a surface; enabling them is a separate approved task.
2. **No physical byte deletion**, by design and by the current conservative object-retention policy.
3. **The full production build is blocked by Observability**, not by this feature.

---

## PART 2 — PDF Storage Audit Detail

### 2.1 B-1 — Paper publication ordering

Verified in the full handler (`apps/web/app/api/papers/route.ts`), not only changed lines:

| Requirement | Result | Evidence |
|---|---|---|
| Private object stored before a new Paper is visible | **Pass** | `randomUUID()` → `storePrivatePdf()` → one `prisma.$transaction` creating `Paper` (line ~587–666). |
| Paper, WorkspacePaper, LibraryResource, topic links, PaperFile/blob persisted atomically | **Pass** | Same transaction calls `tx.paper.create` (nested `workspacePapers.create`), `tx.paperFile.create` or `workspacePaper.blobUrl`, `ensureLibraryResourceForWorkspacePaper`, `syncPaperTopicsInTransaction`. |
| Storage failure cannot publish an incomplete Paper | **Pass** | Storage `catch` returns 502 before any Paper write; preflight returns 503. |
| DB transaction failure cannot delete an existing Paper | **Pass** | No `paper.delete` / compensation exists in the route. Test asserts `paper.delete` is never called. |
| Concurrent requests cannot adopt a Paper before storage is durable | **Pass** | The id is generated locally; no row exists during storage, so `findLibraryDuplicate()` cannot see it. Deterministic deferred test proves `paper.create` is not called while storage is pending. |
| Duplicate attachment failure leaves existing Paper and relationships intact | **Pass** | Duplicate path stores bytes, then a transaction updates `PaperFile`/`blobUrl`/`pdfUrl`; on failure it returns 500 and never deletes. |
| No hidden/alternative rollback deletes another request's Paper | **Pass** | Searched `apps/web` and `packages`; no `deletePrivatePdf` or `paper.delete` call in `/api/papers`. `deletePrivatePdf` now has no caller in the ingestion path. |

One non-storage nuance: `paperAnalysis.create` runs after the publication transaction. If it fails, the request can surface an error while the Paper already exists; a retry is deduplicated. This is not a B-1 storage violation but should be noted.

### 2.2 B-2 — Object deletion safety

Every deletion operation found:

| Location | Operation | Classification | Assessment |
|---|---|---|---|
| `apps/web/app/api/w/[workspaceId]/files/[fileId]/route.ts` `DELETE` | `deletePrivatePdf()` then metadata delete | User-authorized deletion | Deletes bytes **before** metadata. If the metadata transaction fails, a `PaperFile` row can dangle. Not failure compensation, but ordering should be redesigned. |
| `apps/web/app/api/w/[workspaceId]/files/route.ts` `POST` | Deletes the “previous” object after replacement | User-authorized replacement cleanup | **Unsafe check-then-delete.** `previous` is read before the transaction and deleted unconditionally after commit. Re-uploading identical bytes makes the new key equal the old key, so it deletes the object the new metadata references. Concurrent replacements can delete another writer's new object. |
| `apps/web/lib/pdf-snapshot.ts` `pruneSnapshots()` | `del(urls)` for expired `papers/` snapshots | Orphan/snapshot cleanup | Guarded by a saved-paper query and `Paper.blobUrl` nulling, but still a list-then-check-then-delete window. Legacy path only; cutover-guarded. |
| `apps/web/lib/legacy-migration.ts` | `deletePdfObject()` / `del()` for legacy sources | Administrative migration | Deletes only after all destination copies verify; preserved otherwise. |
| `apps/web/app/api/.../annotations`, comments, labels, tasks, projects | Metadata deletes | User-authorized metadata deletion | Do not touch PDF objects. |
| `apps/web/lib/private-storage.ts` `deletePrivatePdf()` | Low-level delete helper | Other (called only by file routes) | Not called by failure compensation. |

**No failure-compensation path performs check-then-delete.** The deliberate orphan-retention policy is intact: the ingestion path never deletes an object because its own metadata write failed.

The two `files/` routes are outside the PDF concurrency change set and were not modified by it. They remain a separate risk and need their own fix (metadata-first, or object-retention on failure, or reference re-check before delete).

### 2.3 Object-key semantics and retry behavior (mandatory audit item)

Verified against code, not documentation:

- S3 key: `workspaces/{workspaceId}/papers/{paperId}/files/{sha256}.pdf` (`packages/storage/src/pdf-storage.ts`).
- Blob key: `workspaces/{workspaceId}/papers/{paperId}/{sha256}.pdf` (`apps/web/lib/private-storage.ts`).

| Question | Verified answer |
|---|---|
| Key inputs | `workspaceId`, `paperId`, `sha256` in both backends. |
| Duplicate uploads same key? | Same `paperId` + `sha256` → same key (duplicate attachment). Different Papers with identical bytes → different keys. |
| New-Paper retry reuses retained object? | **No.** Each request calls `randomUUID()`; the retry writes a new key. The old object becomes an orphan. |
| Concurrent writers share a key safely? | Only duplicate attachments to the same Paper. Bytes are identical and no path deletes the key. |
| S3 and Blob equivalent? | Yes: both depend on `paperId`, so both fail new-Paper retry reuse and both permit duplicate-attachment reuse. |
| Cross-Workspace reference possible? | **No.** Workspace prefix, `assertReferenceInWorkspace`, and `ownerWorkspaceId` filters. |

The existing claim in `PDF-STORAGE-RELIABILITY-IMPLEMENTATION.md` has been corrected in place. Fixing new-Paper retry reuse would require a key redesign (e.g., workspace+content hash) or persisting the generated id across retries; that is a separate storage change and was not performed.

### 2.4 Test quality (A5)

- `apps/web/app/api/papers/route.test.ts` uses deterministic `deferred()` barriers, not sleeps.
- Covered: pending storage before publication; storage failure before publication; missing backend; metadata failure after storage; existing-Paper preservation; concurrent duplicate attachments; one failed request not damaging a success; Blob metadata persistence; URL/arXiv ingestion; S3 behavior.
- `apps/web/lib/private-storage.test.ts` covers integrity, privacy, config detection and “no delete on verification failure.”
- Weak spots:
  - The “retry after metadata failure” test proves only that a retry can succeed; it does **not** prove same-key reuse and does not exercise the real `createPdfObjectKey`.
  - Several concurrency assertions are mock call-count checks. They do prove the key invariant (no `paper.delete`, no `deletePrivatePdf`), but they do not exercise a real database or object store.
- Real storage is not tested. The report must not claim otherwise.

### 2.5 PDF-related files (change-set candidate)

**Core PDF implementation**
- `apps/web/app/api/papers/route.ts` *(also contains Observability logging)*
- `apps/web/lib/private-storage.ts` *(also contains Observability logging)*
- `packages/core/src/upload-validation.ts`
- `apps/web/components/paper-upload-form.tsx`
- `apps/web/messages/en.json` *(shared with Library removal)*
- `apps/web/messages/zh.json` *(shared with Library removal)*

**PDF tests**
- `apps/web/app/api/papers/route.test.ts` (untracked)
- `apps/web/lib/private-storage.test.ts`
- `packages/core/tests/upload-validation.test.ts`

**PDF/MinIO documentation**
- `docs/architecture/PDF-READABILITY-ROOT-CAUSE-INVESTIGATION.md` (untracked)
- `docs/architecture/PDF-STORAGE-RELIABILITY-IMPLEMENTATION.md` (untracked; corrected by this audit)
- `docs/architecture/MINIO-DEPLOYMENT-AND-PDF-STORAGE-AUDIT.md` (untracked; MinIO audit)

> `apps/web/lib/pdf-extract.ts`, `paper-text.ts`, `safe-fetch-url.ts`, and `legacy-migration.ts` were classified as **Observability**, because their diffs add structured logging only.

---

## PART 3 — Research Library Document Removal Detail

### 3.1 Design

Removal maps to the established `LibraryResource.state = ARCHIVED` + `WorkspacePaper.state = archived` transition. No schema or migration was added.

- Service: `removeLibraryResource()` in `apps/web/lib/library-resource-management.ts`, delegating to the same `transitionLibraryResourceLifecycle(..., "ARCHIVED")` used by archive.
- API: new `remove` action on the existing `PATCH` route.
- UI: `LibraryRemoveButton` client component, rendered by the Library list only for `canManage && state === "ACTIVE"`.
- Audit: existing `LIBRARY_RESOURCE_ARCHIVED` event in the same transaction.
- Idempotent: repeated removal returns the current view and writes no second audit row.
- No storage deletion, no Paper deletion, no cascade into unrelated associations.

### 3.2 API contract

```
PATCH /api/w/{workspaceId}/library/{resourceId}
{ "action": "remove", "confirm": true }
```

Success: `200` with the management view (`state: "ARCHIVED"`, `archivedAt` set, `canRestore: true`).

Errors use `{ error, code }`: `400 INVALID_INPUT`, `400 CONFIRMATION_REQUIRED`, `403 FORBIDDEN`, `403 WORKSPACE_READ_ONLY`, `404 NOT_FOUND`, `409 CONFLICT`, `409 RESOURCE_READ_ONLY`.

### 3.3 Authorization verified

- WORKSPACE owner → allowed.
- Workspace OWNER/ADMIN → allowed.
- Plain member non-owner → 403, resource unchanged.
- Cross-Workspace id → 404, resource unchanged.
- Missing id → 404.
- Archived Workspace → 403, resource unchanged.
- PRIVATE owner/other → 404 and untouched (L1a release gate).
- TASK_PARTICIPANTS → 404 and untouched (L1b).
- No `confirm` → 400 before mutation.

### 3.4 Data integrity verified (real PostgreSQL)

For the primary fixture, before/after counts were identical for: global `Paper`, `WorkspacePaper`, `PaperFile`, `Document`, `ReadingStateRecord`, `Annotation`, `LibraryResourceTask`, `LibraryResourceProject`, `TaskDeliverable`.

Also verified:

- The resource disappears from the default ACTIVE shelf and appears on the ARCHIVED shelf.
- Removing a shared global Paper from Workspace A leaves Workspace B's `WorkspacePaper`/`LibraryResource` ACTIVE.
- Another user's PRIVATE entry remains ACTIVE and owned by that user.
- No object-deletion helper is invoked by removal (the service imports no storage module).

### 3.5 UI verified

- Action visible only for active, manageable rows (page test).
- Confirmation required; no request before confirm.
- Exact PATCH body; success toast; `router.refresh()`; error toast without refresh.
- Cancellation sends nothing.
- English and Chinese strings both tested.

### 3.6 Library removal files

**Implementation**
- `apps/web/lib/library-resource-management.ts` *(also contains an Observability audit refactor)*
- `apps/web/app/api/w/[workspaceId]/library/[resourceId]/route.ts`
- `apps/web/app/(dashboard)/library/page.tsx`
- `apps/web/components/library-remove-button.tsx` (new)
- `apps/web/messages/en.json` *(shared with PDF)*
- `apps/web/messages/zh.json` *(shared with PDF)*

**Tests**
- `apps/web/app/api/w/[workspaceId]/library/[resourceId]/route.test.ts`
- `apps/web/app/(dashboard)/library/page.test.tsx` *(also received a concurrent mock change)*
- `apps/web/components/library-remove-button.test.tsx` (new)
- `apps/web/lib/library-resource-removal.db.test.ts` (new)

**Documentation**
- `docs/architecture/RESEARCH-LIBRARY-DOCUMENT-REMOVAL.md` (new)
- `docs/architecture/PDF-STORAGE-AND-LIBRARY-DELETION-FINAL-AUDIT.md` (this file)

---

## PART 4 — Explicit change-set separation

### PDF Storage concurrency / reliability

Listed in §2.5. Note the two mixed files:
- `apps/web/app/api/papers/route.ts`
- `apps/web/lib/private-storage.ts`

Both also contain Observability imports and log calls. A PDF-only commit must select hunks; a whole-file commit would drag Observability work in.

### Research Library document removal

Listed in §3.6. Note:
- `apps/web/lib/library-resource-management.ts` also contains an Observability `buildAuditEventData` refactor.
- `apps/web/messages/en.json` / `zh.json` contain both PDF and Library strings.
- `apps/web/app/(dashboard)/library/page.test.tsx` contains a concurrent mock addition plus this audit’s visibility assertion.

### Observability (must remain untouched)

- `packages/db/prisma/schema.prisma`
- `packages/db/prisma/migrations/20261203120000_observability_audit_fields/`
- `packages/db/src/observability.ts`
- `packages/db/src/client.ts`
- `packages/db/package.json`
- `apps/web/lib/logging/**`
- `apps/web/lib/audit.ts`
- `apps/web/lib/audit.test.ts`
- `apps/web/instrumentation.ts`
- `apps/web/middleware.ts`
- `apps/web/scripts/drain-audit-spool.ts`
- `docs/architecture/CENTRALIZED-LOGGING-AND-OBSERVABILITY.md`
- `docs/architecture/DATA_MODEL.md`
- `docs/architecture/SECURITY_DESIGN.md`
- Logging-only modifications: `api/auth/*`, `api/conferences/sync`, `api/health/*`, `api/papers/[paperId]/{analyze,chat,save}`, `api/papers/{discover,ingest}`, `api/tasks/*`, `api/w/[workspaceId]/{audit,invitations,...}`, `api/workspaces`, `lib/{api-workspace,background/worker,daily-digest,email,feishu,feishu.test,invitations,library-references,llm-config,llm,paper-text,pdf-extract,research-outputs,researcher-digest,researcher-run,safe-fetch-url,session,workspace-management,legacy-migration}.ts`

### Concurrent MinIO/environment work (untouched)

- `.env.example`
- `.gitignore`
- `docker-compose.prod.yml`
- `package.json`
- `docs/architecture/NATIVE-MINIO-DEVELOPMENT-ENVIRONMENT-AUDIT.md`

These appeared during the audit window and were not modified, reverted, staged, or committed by this work. **No environment or Compose file was edited.**

---

## PART 5 — Tests and results (exact)

All commands run from `/home/mehd/Researcher_Lab/paper-viewer`.

| Command | Result |
|---|---|
| `pnpm --filter @paper-viewer/web exec vitest run app/api/papers/route.test.ts lib/private-storage.test.ts` | **PASS** — 40 tests |
| `pnpm --filter @paper-viewer/core exec vitest run tests/upload-validation.test.ts` | **PASS** — 13 tests |
| `pnpm --filter @paper-viewer/core test` | **PASS** — 14 files, 116 tests |
| `pnpm --filter @paper-viewer/web exec vitest run <15 PDF/Library files>` | **PASS** — 15 files, 114 tests |
| `pnpm --filter @paper-viewer/web exec vitest run lib/library-resource-removal.db.test.ts` (disposable DB) | **PASS** — 11 tests |
| `L1A03..L1A09 + LIBRARY_REMOVAL_TEST_DATABASE_URL` on existing Library DB suites | **PASS** — access 11, composition 6, catalog 10, management 11, lifecycle 9, references 14, security 8 |

Disposable database used: local `paper_viewer_library_removal_test`, created for this audit, schema applied with `prisma migrate deploy`. No shared or production database was migrated.

`git diff --check` → **PASS** (exit 0).

### Typecheck

| Command | Result |
|---|---|
| `pnpm --filter @paper-viewer/web lint` | **PASS** |
| `pnpm --filter @paper-viewer/db lint` | **PASS** |
| `pnpm --filter @paper-viewer/core lint` | **PASS** |
| `pnpm --filter @paper-viewer/storage lint` | **PASS** |

### Full build

To avoid touching the active dev server’s `.next`, the build was run in an isolated copy at `/tmp/opencode/pdf-build-audit` (source copied, `node_modules` symlinked, no `.env` copied).

Command: `cd /tmp/opencode/pdf-build-audit/apps/web && NEXT_TELEMETRY_DISABLED=1 ./node_modules/.bin/next build`

Result: **BLOCKED by unrelated Observability code**:

```
UnhandledSchemeError: Reading from "node:fs/promises" is not handled by plugins
UnhandledSchemeError: Reading from "node:fs" is not handled by plugins
UnhandledSchemeError: Reading from "node:path" is not handled by plugins
Import trace: ./lib/logging/sink.ts
```

Classification: **Observability regression/blocker**, not PDF and not Library. It was not modified.

---

## PART 6 — Schema / migration

- PDF concurrency: **none**.
- Library removal: **none**; it reuses the existing `ARCHIVED` state/audit.
- Observability: one additive migration `20261203120000_observability_audit_fields` exists in the tree; it is concurrent work and was **not touched**.
- No migration was applied to a shared/production database. The disposable local test database was migrated only for acceptance tests.

---

## PART 7 — Remaining limitations and separate tasks

1. **Real storage verification (deployment task).** Configure S3/MinIO or Vercel Blob and run live write/read/digest/delete checks. Not claimed as passed.
2. **Retry/key redesign (optional storage task).** If retained-object reuse is required for new-Paper retries, replace the paper-scoped key or persist the generated id across retries. Current behavior is documented.
3. **Adjacent file-route deletion safety (separate fix).** `POST /api/w/[workspaceId]/files` deletes the previous object based on a pre-transaction read; re-uploading identical bytes can delete the newly referenced object. `DELETE .../files/[fileId]` deletes bytes before metadata. Both need a reference-safe redesign.
4. **PRIVATE / TASK_PARTICIPANTS removal (separate approved feature).** Keep behind the existing release gate until background authorization (PRIVATE) and L1b (TASK_PARTICIPANTS) are approved and verified.
5. **Permanent storage deletion (separate feature).** Requires an explicit reference model, tombstones/grace period, atomic claims, audit and real backend tests. See `RESEARCH-LIBRARY-DOCUMENT-REMOVAL.md` §8.
6. **Observability build blocker (separate fix).** `apps/web/lib/logging/sink.ts` must not be bundled into a client graph, or must use a server-only boundary. Until fixed, the full production build cannot pass.
7. **Hunk-level commit split.** `papers/route.ts`, `private-storage.ts`, `library-resource-management.ts`, and the message catalogs mix PDF, Library and Observability changes.
8. **Existing false-success rows.** Papers created before the fail-closed fix may still have no bytes; re-upload them after storage is configured.

---

## PART 8 — Git state and no-commit confirmation

- Branch: `feat/llm-api-key-encryption`
- HEAD: `c04eccd01e73af0bb7373f029dc62e6912795c57`
- No commit was created.
- No push was performed.
- Nothing was staged (`git diff --cached` empty).
- No reset, revert, clean, stash, or unrelated overwrite was performed.
- Observability files were not modified or reverted.
- Docker Compose/environment files were not modified.
- No Docker or MinIO process was started or stopped.
- No existing PDF object was deleted.
- A disposable local PostgreSQL test database was created and migrated for tests only.

Final status is the shared working tree listed in Part 4; it includes concurrent Observability and MinIO work that is explicitly out of scope.
