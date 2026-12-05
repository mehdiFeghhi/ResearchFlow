# Research Library — L1a-07 Archive and Restore Implementation Report

**Task:** L1a-07 only — reversible archive/restore lifecycle for `LibraryResource`.
**Status:** **IMPLEMENTED AND VERIFIED for the WORKSPACE-only surface.** PRIVATE and TASK_PARTICIPANTS remain unavailable. L1a-08 has not started.

> **L1a-09 note (2026-12-01):** The two L1a-04 background gaps referenced in this report were subsequently remediated and tested under L1a-09. See `RESEARCH_LIBRARY_L1A_09_SECURITY_ACCEPTANCE.md`; PRIVATE is still not activated.
**Date:** 2026-12-01
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD before and after:** `feat/llm-api-key-encryption` / `36815e151c3a442004412acfcfb5eb64dfa54458` (unchanged)
**Authoritative sources:** `RESEARCH_LIBRARY_L0_DECISION_GATE.md` §LIB-L0-02B/02C/02D/03A/04A/04B and §13–14; `RESEARCH_LIBRARY_ARCHITECTURE_ASSESSMENT.md`; L1a-04/05/06 reports.

---

## 1. Preflight

- Verified Git root, branch, HEAD and the complete working tree before modifying anything.
- Preflight `git status --short`: **218** entries (79 modified, 139 untracked). This included the L1a-01–06 work and concurrent README/Solidtime changes. None was reverted or overwritten.
- Read the approved archive/restore decisions (`LIB-L0-04A`, `LIB-L0-04B`), the authorization matrix (`LIB-L0-03A`, matrix in §14), owner/scope decisions (`LIB-L0-02B/02C/02D`) and the L1a-07 plan row.
- Inspected the actual `LibraryResource` schema, L1a-03 resolver, L1a-06 management service/API/UI, L1a-05 catalog/detail route, existing paper save/remove routes, paper page/preview and audit infrastructure.

---

## 2. L1a-06 architecture deviation (L0-02C) assessment

**Exact approved rule:** `LIB-L0-02C` says only the owner may change scope; for an **unowned `WORKSPACE`** resource, `OWNER`/`ADMIN` may change scope or assign an owner. The L1a-03 post-review resolver is stricter: it denies `changeAccessScope` to everyone on an unowned `WORKSPACE` resource. L1a-06 preserved that stricter resolver and provided governance through owner assignment.

**Does it affect L1a-07?** **No.**

- Archive/restore authorization is defined by `LIB-L0-02B`/`LIB-L0-03A` and the §14 matrix, not by L0-02C:
  - `WORKSPACE`: owner **or** `OWNER`/`ADMIN`;
  - `PRIVATE`: owner only (unavailable);
  - `TASK_PARTICIPANTS`: owner only (unavailable).
- The L1a-03 resolver already exposes `permissions.archive` and `permissions.restore` with exactly those rules; the L1a-07 service consumes those permissions.
- Therefore the L0-02C scope-change discrepancy does not block archive/restore. It remains recorded, unchanged. No approved decision was reinterpreted and no admin override was introduced.

---

## 3. Implemented lifecycle behavior

### Archive

- Requires an ACTIVE membership and a readable **WORKSPACE** resource.
- Requires the L1a-03 `archive` permission: owner, or Workspace `OWNER`/`ADMIN`; unowned `WORKSPACE` is governed by `OWNER`/`ADMIN`.
- Requires explicit confirmation.
- In one transaction:
  1. `WorkspacePaper.state` → `archived`;
  2. `LibraryResource.state` → `ARCHIVED`;
  3. `LibraryResource.archivedAt` → the live event timestamp;
  4. append `LIBRARY_RESOURCE_ARCHIVED` to `AuditEvent`.
- Uses the existing `updatedAt` compare-and-set guard. A stale/concurrent writer gets **409 `CONFLICT`** and the whole transaction (including the WorkspacePaper update) rolls back.
- Repeated archive on an already-archived resource is an idempotent success with no second audit row.
- No scope, owner, metadata, reference, annotation, comment, file, document or version is changed or deleted.

### Restore

- Requires `restore` permission: owner or Workspace `OWNER`/`ADMIN`; only for an archived resource in an ACTIVE Workspace.
- Requires explicit confirmation.
- In one transaction:
  1. `WorkspacePaper.state` → `visible`;
  2. `LibraryResource.state` → `ACTIVE`;
  3. `LibraryResource.archivedAt` → `NULL`;
  4. append `LIBRARY_RESOURCE_RESTORED` to `AuditEvent`.
- Same version guard and idempotent-repeat behavior as archive.
- Restore does not create a new resource, reference or document row.

### Existing paper removal path

- `POST /api/papers/[paperId]/remove` is retained for compatibility but now delegates to the audited lifecycle service. It no longer performs a role-only archive or an unaudited state synchronization.
- The paper workspace button is now labelled **Archive** / **归档** and is shown only when the resolver grants `archive`. It is no longer shown to every member.
- The existing core `canRemovePaper` helper remains untouched for other callers/tests, but it is no longer the authorization source for this surface.

### Save vs. restore

The generic “Save to library” path previously revived an archived `WorkspacePaper` and rewrote its saver/date. That is now rejected with **409 `ARCHIVED_RESOURCE`**: restore is an explicit, audited lifecycle action. The archived preview hides the save button; direct API calls cannot bypass it.

---

## 4. Archived resource representation

- **Library listing:** `state = ARCHIVED` is hidden from the default `ACTIVE` shelf; the existing `ARCHIVED`/`ALL` shelf filters and archived badge show it.
- **Detail navigation:** `/library/[resourceId]` still authorizes and redirects to the existing reader.
- **Reader:** an archived WORKSPACE resource opens through the existing read-only `PaperPreview`/`PdfReader`. It shows an “Archived resource — read-only” notice, a management/restore link only when the viewer has a management permission, and no “save to library” action.
- **Management:** the management page remains available to an owner/`OWNER`/`ADMIN`; it shows the archived state and a Restore action. A plain member can read the WORKSPACE metadata but sees no lifecycle controls.
- **References:** existing Task/Project reference rows are untouched and continue to count in the impact summary. L1a-08 reference views are not implemented.

---

## 5. Authorization rules

| Viewer | Archive | Restore |
|---|---|---|
| WORKSPACE resource owner | Allowed | Allowed |
| Workspace `OWNER`/`ADMIN` (not owner) | Allowed | Allowed |
| Unowned WORKSPACE | Allowed to `OWNER`/`ADMIN` | Allowed to `OWNER`/`ADMIN` |
| Plain active member, non-owner | **403** | **403** |
| Non-member / cross-Workspace id | **404** | **404** |
| PRIVATE resource (owner or admin) | **404** in L1a | **404** in L1a |
| TASK_PARTICIPANTS resource | **404** in L1a | **404** in L1a |
| Archived Workspace | **403** (read-only Workspace) | **403** |
| Archived resource, non-manager | **403** | **403** |

No operation grants access outside the stored scope. No admin override of PRIVATE exists. No cross-Workspace lifecycle mutation is possible.

---

## 6. Audit behavior

- New audit actions (additive migration `20261201170000_l1a07_library_lifecycle_audit`):
  - `LIBRARY_RESOURCE_ARCHIVED`
  - `LIBRARY_RESOURCE_RESTORED`
- Audit row target: `LibraryResource`.
- Metadata: resource/paper ids, from/to state, synchronized `WorkspacePaper` state, `archivedAt` (or null) and the confirmed flag. No title, description, file path, URL or content.
- The audit row is written inside the same transaction as both state changes.
- Failed authorization, missing confirmation, invalid scope and stale/concurrent attempts write no audit row. This follows the established audit policy (successful security-relevant mutations only).
- Idempotent repeats do not write additional audit rows.

---

## 7. Data preservation guarantees

Archive/restore only changes `LibraryResource.state`, `LibraryResource.archivedAt`, `WorkspacePaper.state` and appends the audit row. The PostgreSQL test verifies the following are unchanged across archive → restore:

- `Paper` row and title/abstract;
- `WorkspacePaper` identity, owner and metadata (only `state` changes);
- `PaperFile`;
- `Document`;
- `ReadingStateRecord`;
- `LibraryResourceTask` reference;
- `LibraryResourceProject` reference;
- `LibraryResource.ownerId`, `ownerNameSnapshot`, `description` and `accessScope`.

No hard delete or cascade was added. Annotations/comments are not deleted by these transactions; the L1a-07 archive reader is read-only and does not mount the annotation/comment workspace.

---

## 8. Tests actually executed

| Command / suite | Result |
|---|---|
| `L1A07_TEST_DATABASE_URL=…/paper_viewer_l1a07_test corepack pnpm vitest run lib/library-resource-lifecycle.db.test.ts` | **PASS — 9/9** |
| `cd apps/web && corepack pnpm vitest run "app/api/w/[workspaceId]/library/[resourceId]/route.test.ts"` | **PASS — 6/6** |
| `cd apps/web && corepack pnpm vitest run "app/api/papers/[paperId]/remove/route.test.ts"` | **PASS — 2/2** |
| `cd apps/web && corepack pnpm vitest run "app/api/papers/[paperId]/save/route.test.ts"` | **PASS — 3/3** |
| `cd apps/web && corepack pnpm vitest run "app/(dashboard)/library/[resourceId]/manage/page.test.tsx"` | **PASS — 2/2** |
| `cd apps/web && corepack pnpm vitest run app/messages.test.ts` | **PASS — 7/7** |
| `cd apps/web && corepack pnpm lint` | **PASS** |
| `cd apps/web && corepack pnpm vitest run` | **PASS — 119 files passed, 19 skipped; 1020 tests passed, 170 skipped** |
| `cd packages/db && corepack pnpm test` | **PASS — 12 files passed, 10 skipped; 61 passed, 119 skipped** |
| `cd packages/db && corepack pnpm build` | **PASS** |
| `L1A01_TEST_DATABASE_URL=…/paper_viewer_l1a07_test … test:library-resource-db` | **PASS — 11/11** |
| `L1A02_TEST_DATABASE_URL=… test:library-resource-backfill-db` | **PASS — 9/9** |
| `L1A03_TEST_DATABASE_URL=… … lib/library-access.db.test.ts` | **PASS — 10/10** |
| `L1A04_TEST_DATABASE_URL=… … lib/library-access-composition.db.test.ts` | **PASS — 6/6** |
| `L1A05_TEST_DATABASE_URL=… … lib/library-catalog.db.test.ts` | **PASS — 10/10** |
| `L1A06_TEST_DATABASE_URL=… … lib/library-resource-management.db.test.ts` | **PASS — 11/11** |

### PostgreSQL lifecycle coverage (9 tests)

- Archive transaction, WorkspacePaper synchronization, archived timestamp and dependent-record preservation.
- Restore transaction and reverse synchronization.
- Idempotent repeated archive/restore with exactly one audit row per real transition.
- Owner archive/restore, non-owner denial, `OWNER`/`ADMIN` archive/restore of a member-owned resource.
- Unowned WORKSPACE governance archive/restore.
- Missing confirmation → 400, no state/updatedAt change, no audit.
- Non-member, cross-Workspace and archived-Workspace denial.
- PRIVATE/TASK lifecycle denial without scope change.
- Pre-existing archived resource restore.

### Static guard updates

Two existing path guards were updated to the new architecture, not weakened:
- `library-access-composition.test.ts` now asserts the remove path delegates to the lifecycle service (which re-resolves access).
- `library-resource-creation-paths.test.ts` now asserts save refuses archived revival and remove delegates to the audited lifecycle service.

---

## 9. Browser verification

**Executed in Chromium — not inferred.**

| Item | Value |
|---|---|
| Command | `cd apps/web && … corepack pnpm exec playwright test tests/library-lifecycle.spec.ts tests/library-l1a05.spec.ts tests/library-management.spec.ts --reporter=line --workers=1` |
| Browser | Playwright 1.61.0, Chromium 155.0.8059.79, Desktop Chrome, headless, `zh-CN` |
| Server | Next.js 15.5.19 dev at `http://127.0.0.1:3000` |
| Database | `paper_viewer_l1a07_e2e`, fresh 53-migration deploy |
| L1a-07 spec | **PASS — 6/6** |
| L1a-05 regression | **PASS — 21/21** |
| L1a-06 regression | **PASS — 6/6** |
| Combined | **PASS — 33/33, 0 failed, 0 skipped, 0 not run** |

L1a-07 browser scenarios:

1. Owner archives through the confirmation dialog; toast, archived state, `WorkspacePaper` synchronization, one audit row; default shelf hides it, archived shelf shows the badge; restore through confirmation restores both states and the default shelf.
2. Plain non-owner sees the read-only management view and no archive control; direct API archive returns 403 and writes no audit.
3. Workspace `OWNER`/`ADMIN` archives and restores a member-owned resource through the API.
4. Archived resource opens the existing reader with the archived read-only notice, management/restore link, one PDF reader and no save button; direct save returns 409 and does not revive it.
5. Cross-Workspace lifecycle API returns 404 without metadata.
6. Lifecycle management controls remain usable at 390px with no Library-content overflow.

---

## 10. Changed files

### New

- `apps/web/lib/library-resource-lifecycle.db.test.ts`
- `apps/web/tests/library-lifecycle.spec.ts`
- `packages/db/prisma/migrations/20261201170000_l1a07_library_lifecycle_audit/migration.sql`
- `docs/architecture/RESEARCH_LIBRARY_L1A_07_IMPLEMENTATION_REPORT.md`

### Modified

- `packages/db/prisma/schema.prisma` — two additive `AuditAction` values.
- `apps/web/lib/library-resource-management.ts` — lifecycle view fields + archive/restore service + paper-id entry point.
- `apps/web/app/api/w/[workspaceId]/library/[resourceId]/route.ts` — archive/restore actions.
- `apps/web/components/library-resource-settings.tsx` — archive/restore controls and confirmation.
- `apps/web/app/api/papers/[paperId]/remove/route.ts` — delegates to the audited lifecycle service.
- `apps/web/app/api/papers/[paperId]/save/route.ts` — refuses archived revival.
- `apps/web/app/(dashboard)/papers/[paperId]/page.tsx` — archive permission, archived preview, no snapshot for archived.
- `apps/web/components/paper-preview.tsx` — archived read-only notice / no save action.
- `apps/web/components/paper-workspace.tsx` — server-resolved `canArchive`.
- `apps/web/components/remove-paper-button.tsx` — archive wording/confirmation and archived shelf redirect.
- `apps/web/app/api/w/[workspaceId]/library/[resourceId]/route.test.ts` — lifecycle action coverage.
- `apps/web/app/api/papers/[paperId]/remove/route.test.ts` — lifecycle service delegation.
- `apps/web/app/api/papers/[paperId]/save/route.test.ts` — archived save refusal.
- `apps/web/app/(dashboard)/library/[resourceId]/manage/page.test.tsx` — lifecycle view fields.
- `apps/web/lib/library-access-composition.test.ts` — path guard for remove delegation.
- `apps/web/lib/library-resource-creation-paths.test.ts` — path guards for save/remove lifecycle.
- `apps/web/messages/en.json`, `apps/web/messages/zh.json` — lifecycle strings.
- `apps/web/package.json` — `test:library-resource-lifecycle-db`.
- `docs/architecture/RESEARCH_LIBRARY_ARCHITECTURE_ASSESSMENT.md` — L1a-07 note.

No unrelated file was modified.

---

## 11. Git state

- **Before L1a-07:** HEAD `36815e151c3a442004412acfcfb5eb64dfa54458`; **218** status entries (79 modified, 139 untracked).
- **After L1a-07:** HEAD unchanged; **224** status entries (81 modified, 143 untracked).
- Delta: **+6** top-level status entries: two previously-clean components became modified (`paper-preview.tsx`, `remove-paper-button.tsx`), and four new untracked paths (lifecycle DB test, Playwright spec, lifecycle migration directory and this report).
- No staging, commit, push, reset, clean, stash, rebase, checkout or discard was performed. Concurrent README/Solidtime work was preserved.

---

## 12. Known limitations / deviations

- **PRIVATE remains unavailable.** No lifecycle path enables it; PRIVATE/TASK resources return the shared 404 from the management/lifecycle surface.
- **TASK_PARTICIPANTS remains unavailable.**
- **Archived reader is read-only preview.** It shows metadata/PDF and an archived notice; annotations/comments are retained but not mounted in the read-only preview. A full read-only annotation workspace is not part of L1a-07.
- **No hard delete.** No purge/delete API or cascade exists.
- **No L1a-08 reference UI.** Reference rows are preserved and counted but no reference add/remove/list UI was added.
- **L0-02C deviation remains:** unowned WORKSPACE scope changes are still denied to `OWNER`/`ADMIN`; owner assignment remains the governance path. This does not affect archive/restore.
- **Save no longer revives archived resources.** This is intentional: restore is the only revival path and it is audited/authorized.
- **Archived resources remain visible in non-Library surfaces** (e.g. topics/projects/retrieval/activity) if those surfaces authorize the resource; L1a-07 only changes the default Library shelf and the lifecycle state. L1a-08 owns reference-view badge/placeholder behavior.
- **Browser coverage is Chromium only**, no Firefox/WebKit/real device. The L1a-05 suite still records the pre-existing global header overflow at 640/768.

---

## 13. Release blockers

The two L1a-04 background authorization gaps remain unresolved and were not modified:

1. Queued embedding execution does not re-authorize after a later scope narrowing.
2. Deferred/cron PDF snapshot execution does not re-authorize after a later scope narrowing.

PRIVATE must not be activated until both are remediated and verified. TASK_PARTICIPANTS remains unavailable. WORKSPACE is the only release-candidate scope.

---

## 14. Stage boundary

- L1a-08 Task/Project references, L1a-09 Security Acceptance, L1a-10 Production Backfill Validation and L1a-11 Closure have **not** started.
- No Knowledge Graph, Hermes Agent, time tracking, non-paper resource, Qdrant, Agent integration, second reader, second document pipeline or general UI redesign was added.
- This work stops at L1a-07.
