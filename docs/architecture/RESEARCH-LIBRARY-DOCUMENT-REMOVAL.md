# Research Library Document Removal

**Date:** 2026-12-03  
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`  
**Branch:** `feat/llm-api-key-encryption`  
**Status:** Implemented and verified at the code and disposable-PostgreSQL levels. No real S3/MinIO/Blob deletion was tested because physical deletion is intentionally not part of this feature.

---

## 1. Scope and terminology

This document covers **removing a document from a Research Library**. It deliberately does **not** cover physical deletion of PDF bytes.

Two different operations are often conflated:

| Operation | Meaning in ResearchFlow |
|---|---|
| **Remove from Library** | Retire this Workspace's catalog entry so it leaves the default Library shelf. Reversible. The global `Paper`, the Workspace association, private bytes, annotations, comments, readings, Task references and Project references are retained. |
| **Delete underlying file** | Physically delete a PDF object from S3/MinIO or Vercel Blob. This is **not** performed by Library removal and has no user-facing route in this change. |

“Removal” uses the established L1a-07 lifecycle (`LibraryResource.state = ARCHIVED` + `WorkspacePaper.state = archived`). It is a soft, scoped retirement, not a hard delete.

---

## 2. Why soft removal is the correct existing pattern

The data model already has an approved soft-retirement mechanism:

- `LibraryResource.state` (`ACTIVE` / `ARCHIVED`) and `archivedAt`.
- `WorkspacePaper.state` (`visible` / `archived`).
- Append-only audit rows for `LIBRARY_RESOURCE_ARCHIVED` / `LIBRARY_RESOURCE_RESTORED`.
- A version guard (`updatedAt`) and a single transaction shared by both state changes.

No schema change or migration was required. Introducing a new `REMOVED` state, a hard-delete cascade, or a generic deletion framework would duplicate an existing, audited pattern and add risk. `Paper` remains a global bibliographic identity; a Library removal never deletes it.

---

## 3. Semantics

### 3.1 What changes

In one database transaction:

1. `WorkspacePaper.state` for `(workspaceId, paperId)` becomes `archived`.
2. `LibraryResource.state` becomes `ARCHIVED`; `archivedAt` is set.
3. An immutable `AuditEvent` with action `LIBRARY_RESOURCE_ARCHIVED` is written. Metadata records resource id, paper id, from/to state, the synchronized WorkspacePaper state and `confirmed: true`.

The write order is `WorkspacePaper` first, then `LibraryResource`, matching the existing save/remove convention to avoid opposite-order row-lock deadlocks. The `updatedAt` compare-and-set guard makes a stale writer fail with `409 CONFLICT` and rolls the whole transaction back.

### 3.2 What is retained

- Global `Paper` row and bibliographic metadata.
- `WorkspacePaper` row (archived, not deleted).
- `PaperFile` metadata and the private object key / `WorkspacePaper.blobUrl` reference.
- `Document` and document-version rows.
- `Annotation`, `Comment`, `ReadingStateRecord` rows.
- `LibraryResourceTask` and `LibraryResourceProject` reference history.
- `TaskDeliverable` and other task/output references.
- The audit trail.

### 3.3 What is not touched

- Other Workspaces' `WorkspacePaper` and `LibraryResource` rows, even for the same global `Paper`.
- Other users' `PRIVATE` Library entries.
- The underlying PDF object in S3/MinIO/Blob.
- Tasks, deliverables, annotations or findings in other contexts.

### 3.4 Idempotency

Removing an already-archived resource is a deterministic no-op: it returns the current management view and writes no second audit row. This matches the existing archive/restore contract.

### 3.5 Visibility after removal

The default Library list (`shelf = ACTIVE`) no longer shows the resource. It remains on the `ARCHIVED` shelf and is readable under the existing read-only scope policy. The owner or a Workspace `OWNER`/`ADMIN` can restore it through the existing lifecycle action.

---

## 4. Authorization

Removal reuses the authoritative L1a-03 resolver (`resolveLibraryResourceAccess`) and the L1a-06 management rules. It does not introduce a parallel authorization system.

| Actor / resource | Result |
|---|---|
| WORKSPACE resource, resource owner | Allowed |
| WORKSPACE resource, Workspace `OWNER`/`ADMIN` | Allowed |
| WORKSPACE resource, plain member who is not the owner | `403 FORBIDDEN` |
| Resource in another Workspace | `404 NOT_FOUND` (indistinguishable from missing) |
| Missing resource id | `404 NOT_FOUND` |
| Archived Workspace | `403 FORBIDDEN` (read-only) |
| PRIVATE resource, owner | `404 NOT_FOUND` in this release (PRIVATE remains behind the L1a release gate) |
| PRIVATE resource, another user | `404 NOT_FOUND`; the row is untouched |
| TASK_PARTICIPANTS resource | `404 NOT_FOUND` (L1b scope, fails closed) |
| `confirm` absent/false | `400 INVALID_INPUT` at the route, or `400 CONFIRMATION_REQUIRED` in the service |

Every check re-reads membership and the resource from PostgreSQL. Caller-supplied role, owner, scope or Workspace claims are never trusted. Cross-Workspace and private non-owner denials use the same 404 message so the API does not act as an existence oracle.

> **Product gate:** `PRIVATE` and `TASK_PARTICIPANTS` remain outside the enabled L1a surface for the same reason they are outside the existing archive/restore surface. Enabling private removal requires the separately approved background-authorization work; enabling task-participant removal belongs to L1b. This is a deliberate limitation, not an accidental denial.

---

## 5. API contract

### Request

```
PATCH /api/w/{workspaceId}/library/{resourceId}
Content-Type: application/json

{ "action": "remove", "confirm": true }
```

- `workspaceId` is the server-authorized Workspace context (session membership is re-checked).
- `resourceId` is the `LibraryResource.id`, not the global `Paper.id`.
- The route resolves the Workspace with `{ writable: true }`, so an archived Workspace is rejected before the service runs.

### Success

`200 OK` with the authorized management view (`LibraryResourceManagementView`), whose `state` is `ARCHIVED`, `archivedAt` is set and `canRestore` is `true`.

### Errors

The established shape is `{ "error": "<message>", "code": "<CODE>" }`:

| Status | Code | Condition |
|---|---|---|
| 400 | `INVALID_INPUT` | Malformed body, missing `confirm`, unknown action |
| 400 | `CONFIRMATION_REQUIRED` | Service-level confirmation check |
| 403 | `FORBIDDEN` | Insufficient permission |
| 403 | `WORKSPACE_READ_ONLY` | Archived Workspace |
| 404 | `NOT_FOUND` | Missing, cross-Workspace, gated private or task-participant resource |
| 409 | `CONFLICT` | Concurrent change won the version guard |
| 409 | `RESOURCE_READ_ONLY` | Archived resource lifecycle conflict |

The older `POST /api/papers/{paperId}/remove` route is unchanged and still maps a paper to the same archive service. This change does not add a second paper-deletion path.

---

## 6. UI behavior

- The Library list renders a **Remove from Library** button only when the server-authorized row says `canManage && state === "ACTIVE"`.
- Clicking it opens the shared `ConfirmDialog`; no request is sent until the user confirms.
- The confirmation text is explicit:
  - The document is removed from **this** Library and hidden from the default list.
  - It can be restored from the **Archived** shelf.
  - The paper record, PDF file, annotations, comments, tasks and project references are kept.
  - The document is **not** deleted from ResearchFlow or from storage.
- Success fires a toast and calls `router.refresh()`, so the row disappears from the active shelf without a full page reload.
- Failure fires an error toast and leaves the row in place.
- English and Chinese strings are provided under the `library` namespace:
  `removeFromLibrary`, `removeFromLibraryLabel`, `removeConfirm`, `removed`, `removeFailed`.

The UI never infers permission from the current user's role; it renders controls from the server view and the API re-authorizes every request.

---

## 7. Why removal does not delete the PDF object

Physical bytes and database metadata cannot participate in one atomic transaction. Deleting an object when its Library entry is retired would create several hazards:

1. **Shared content-addressed keys.** A key is `workspaces/{workspaceId}/papers/{paperId}/files/{sha256}.pdf`. A concurrent upload or duplicate attachment can legitimately reference the same key.
2. **Unsafe check-then-delete.** A zero-reference count is a snapshot; another request can create a reference immediately after the count.
3. **Other contexts.** Archived resources remain readable, and annotations, readings, task deliverables and reports may anchor to the bytes.
4. **Recoverability.** Retaining an object is recoverable; deleting a referenced object is data loss.

The approved policy is therefore:

> **Retain potentially orphaned objects rather than risk deleting an object that another operation references.**

Library removal performs **no** object deletion. It also does not delete global `Paper` metadata, another Workspace's association, another user's private entry, or any task/deliverable reference.

---

## 8. Future requirements for safe permanent storage deletion

A future “permanent delete” feature must be a separate, explicitly authorized increment. It needs at least:

1. **Reference model.** A durable, queryable set of every reference to an object (at minimum `PaperFile`, `WorkspacePaper.blobUrl`, `DocumentVersion`, migration state), not an ad-hoc count.
2. **Tombstones and grace period.** Mark an object as deletion-eligible, wait a grace window longer than any in-flight upload/retry, then re-check references before deleting.
3. **Atomic claim.** A lease/claim row (or conditional update) so two collectors cannot race.
4. **Workspace boundary.** Keys are workspace-prefixed; deletion must prove the caller owns the prefix and must never enumerate another Workspace's objects.
5. **Explicit user intent.** A separate confirmation that says the bytes will be destroyed and cannot be restored, distinct from “remove from Library”.
6. **Audit.** A `STORAGE_OBJECT_DELETED` (or equivalent) immutable event with actor, key scope and reason.
7. **Migration/cutover coordination.** Never run while a legacy migration or snapshot cutover is active.
8. **Testing.** Real S3/MinIO and Blob integration tests for the claim, grace and re-check, which do not exist in this environment.

Until then, orphan objects are retained and can be reconciled by an operator-controlled job with an explicit grace period. An automated orphan collector is out of scope.

---

## 9. Tests

### API route (mocked services)

`apps/web/app/api/w/[workspaceId]/library/[resourceId]/route.test.ts`

- `remove` dispatches to `removeLibraryResource` with the server identity and `confirm: true`.
- Missing `confirm` is rejected before the service is called.
- A `NOT_FOUND` denial is mapped to the established `{ error, code }` shape.
- Writable Workspace context is requested for removal.

### Real PostgreSQL (`LIBRARY_REMOVAL_TEST_DATABASE_URL`)

`apps/web/lib/library-resource-removal.db.test.ts` (11 tests, run against a disposable local database):

- authorized owner removal leaves the default ACTIVE shelf and appears on the ARCHIVED shelf;
- one audit row; all dependent counts unchanged (Paper, WorkspacePaper, PaperFile, Document, reading, annotation, Task/Project references, deliverable);
- repeated removal is idempotent with no second audit row;
- plain non-owner denied and the resource remains ACTIVE;
- Workspace `OWNER`/`ADMIN` may remove another member's WORKSPACE resource;
- explicit confirmation is required and refused requests write no audit row;
- cross-Workspace and missing ids return the same 404;
- removing a global Paper from Workspace A leaves Workspace B's association ACTIVE;
- PRIVATE (owner or other) and TASK_PARTICIPANTS rows are denied and untouched under the L1a gate;
- an archived Workspace rejects removal;
- the archived row remains readable under the existing read-only scope policy.

### Frontend

`apps/web/components/library-remove-button.test.tsx` (jsdom):

- localized action and accessible label;
- confirmation is required before any request;
- confirmed request has the exact `{ action: "remove", confirm: true }` body and refreshes the Library;
- API failure shows an error and does not refresh;
- cancel sends nothing;
- Chinese confirmation copy and action label.

`apps/web/app/(dashboard)/library/page.test.tsx`:

- the removal control appears only for an active, manageable row, and not for archived or read-only rows.

---

## 10. Limitations

1. **PRIVATE and TASK_PARTICIPANTS removal is gated.** The resolver policy exists, but the L1a product surface only enables WORKSPACE. Enabling the other scopes is a separate approved task with its own authorization verification.
2. **No physical byte deletion.** This is intentional; see §7 and §8.
3. **No new schema.** Soft removal uses the existing `ARCHIVED` state. A future permanent-delete feature needs an additive tombstone/claim model.
4. **DB acceptance tests require a disposable database.** They skip when `LIBRARY_REMOVAL_TEST_DATABASE_URL` is absent. They were run here against a local disposable database, not production.
5. **Real storage integration was not exercised** for removal because removal does not touch storage.
6. **The shared tree contains unrelated Observability and MinIO work.** This feature’s files are listed in `PDF-STORAGE-AND-LIBRARY-DELETION-FINAL-AUDIT.md`.
