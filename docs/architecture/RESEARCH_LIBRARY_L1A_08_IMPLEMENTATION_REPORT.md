# Research Library — L1a-08 Task/Project References Implementation Report

**Task:** L1a-08 only — many-to-many Task and Project references to `LibraryResource`.
**Status:** **PASS for the WORKSPACE-only surface.** PRIVATE and TASK_PARTICIPANTS remain unavailable. L1a-09 has not started.

> **L1a-09 note (2026-12-01):** The L1a-04 background gaps referenced in this report were subsequently remediated and tested under L1a-09. See `RESEARCH_LIBRARY_L1A_09_SECURITY_ACCEPTANCE.md`; PRIVATE is still not activated.
**Date:** 2026-12-01
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD before and after:** `feat/llm-api-key-encryption` / `36815e151c3a442004412acfcfb5eb64dfa54458` (unchanged)
**Authoritative sources:** `RESEARCH_LIBRARY_L0_DECISION_GATE.md` `LIB-L0-05A/05B/05C`, `LIB-L0-03C/03D`, `LIB-L0-04B`, §13–14; L1a-05/06/07 reports; architecture assessment.

---

## 1. Scope and implementation summary

L1a-08 uses the typed reference tables introduced by L1a-01:

- `LibraryResourceTask` — many-to-many Task association.
- `LibraryResourceProject` — many-to-many Project association.

Both already have:

- composite Workspace foreign keys to resource, Task/Project and Workspace;
- append-only soft removal (`removedAt`, `removedById`, `removedByNameSnapshot`);
- immutable creator snapshots;
- partial unique indexes for one active pair and unlimited historical intervals.

No new reference table, polymorphic `targetType/targetId` design, content copy, document row or PDF pipeline was added. The only schema migration is additive audit-action values.

Implemented:

- Central `apps/web/lib/library-references.ts` service.
- List/create/remove Task references.
- List/create/remove Project references.
- Access-filtered resource, Task and Project views.
- Resource management UI for authorized add/remove.
- Read-only access-filtered Library reference lists on `/tasks` and `/projects`.
- Audit events for creation/removal.
- PostgreSQL, API, UI and Playwright coverage.

---

## 2. Data model and migration

### Existing typed tables (L1a-01)

`LibraryResourceTask(workspaceId, resourceId, taskId, …)` and `LibraryResourceProject(workspaceId, resourceId, projectId, …)`.

Verified migration SQL:

- composite FKs:
  - `LibraryResource(workspaceId, id)`;
  - `ResearchTask(workspaceId, id)`;
  - `Project(workspaceId, id)`;
  - `Workspace(id)`;
- partial unique active-pair indexes:
  - `LibraryResourceTask(workspaceId, resourceId, taskId) WHERE removedAt IS NULL`;
  - `LibraryResourceProject(workspaceId, resourceId, projectId) WHERE removedAt IS NULL`;
- removal-attribution CHECKs require a non-blank remover snapshot when `removedAt` is set;
- history indexes on `(workspaceId, resourceId, removedAt)` and `(workspaceId, taskId/projectId, removedAt)`.

### New migration

`packages/db/prisma/migrations/20261201180000_l1a08_library_reference_audit/migration.sql`:

```sql
ALTER TYPE "AuditAction" ADD VALUE 'LIBRARY_REFERENCE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'LIBRARY_REFERENCE_REMOVED';
```

No table, column, foreign key, cascade or uniqueness change. A clean disposable database applied all 54 migrations successfully.

### Workspace isolation evidence

- Service loads Tasks/Projects by `(workspaceId, id)`; a foreign id is indistinguishable from missing.
- Direct cross-Workspace insert was exercised in PostgreSQL and rejected by the composite FK.
- No endpoint returns a Task/Project name, count or existence for a foreign Workspace.

---

## 3. Reference lifecycle semantics

| Situation | Behavior |
|---|---|
| New active reference | `201`, creates one row + audit row |
| Existing active pair | deterministic idempotent `200`, no duplicate row/audit |
| Removed pair | a new create creates a new row (new interval) |
| Successful removal | `200 { removed: true }`, sets `removedAt`/actor snapshot, audit |
| Repeated removal | `200 { removed: false }`, no duplicate audit |
| Concurrent create | partial unique index + retry reads the winner; exactly one active row and one creation audit |
| Concurrent remove | conditional update; exactly one removal audit |
| Archived resource | create/remove `409 RESOURCE_ARCHIVED`; listing remains available |
| Archived Task/Project | create/remove `409 TASK_ARCHIVED` / `PROJECT_ARCHIVED` |
| Archived Workspace | mutation `403 WORKSPACE_READ_ONLY` (and route writable guard) |
| Removal | never deletes the resource, Task, Project, document, file or other endpoint |

References to archived resources remain in place; the L1a-07 archive transaction does not touch reference rows. Reference removal is soft only; application code has no hard-delete path.

---

## 4. Authorization composition

Every operation:

1. resolves active Workspace membership via `resolveApiWorkspace`;
2. resolves the resource through the L1a-03 resolver;
3. rejects non-WORKSPACE resources with the shared 404;
4. resolves the Task/Project by the same `workspaceId`;
5. applies the endpoint's own authority;
6. requires active resource + active endpoint + active Workspace for mutations;
7. writes the reference change and audit event in one transaction.

| Operation | Authority |
|---|---|
| Task reference add/remove | Resource readable (`WORKSPACE`) **and** Task creator, current active assignee, or Workspace `OWNER`/`ADMIN` |
| Project reference add/remove | Resource readable (`WORKSPACE`) and any ACTIVE Workspace member (existing Project curation rule) |
| Non-member / cross-Workspace | `404`, no endpoint metadata |
| PRIVATE resource | `404`; no reference may be created |
| TASK_PARTICIPANTS resource | `404`; no reference may be created |
| Archived resource/Task/Project | `409`, no mutation |
| Archived Workspace | `403` on mutation |
| Workspace `OWNER`/`ADMIN` | No override of PRIVATE ownership/scopes; may edit Task references as task editors and may curate Project references as members |

Reference creation never changes `accessScope`, ownership, metadata or content. Project references never grant access. The existing `WorkspacePaper.projectId` home filing remains distinct and untouched.

---

## 5. Audit behavior

- Actions: `LIBRARY_REFERENCE_CREATED`, `LIBRARY_REFERENCE_REMOVED`.
- Target type: `LibraryResourceTask` / `LibraryResourceProject`; target id is the reference row id.
- Metadata: `referenceId`, `resourceId`, `targetId`, `kind` (`task`/`project`). No title, description, content or file path.
- Audit insertion is in the same transaction as the reference create/removal.
- Failed authorization, validation, archived/unsupported state and no-op repeats write no successful mutation audit row.
- Idempotent duplicate creation and repeated removal do not add extra audit events.

---

## 6. API and UI integration

### API

- `GET /api/w/[workspaceId]/library/[resourceId]/references`
  - access-filtered active references plus Task/Project options;
  - options are already restricted to Tasks the viewer can edit and active Projects.
- `POST /api/w/[workspaceId]/library/[resourceId]/references/tasks`
- `DELETE /api/w/[workspaceId]/library/[resourceId]/references/tasks/[taskId]`
- `POST /api/w/[workspaceId]/library/[resourceId]/references/projects`
- `DELETE /api/w/[workspaceId]/library/[resourceId]/references/projects/[projectId]`

All mutations use a writable Workspace context and the same service. Lists are bounded to 200 active references/options.

### UI

- Library management page:
  - “Referenced by tasks” / “Referenced by projects” sections;
  - authorized add selectors and add buttons;
  - per-reference remove controls only when the viewer can manage that endpoint;
  - archived-resource hint and read-only references;
  - links to the existing Task/Project pages.
- `/tasks`: access-filtered “Referenced Library resources” grouped by Task.
- `/projects`: access-filtered “Referenced Library resources” grouped by Project.
- Archived resources keep an archived badge; links reuse `/library/[resourceId]` (no second reader).
- English/Chinese strings, labelled controls, empty states, toast feedback and 390px layout.

The Project Manager and Task Panel were not redesigned; the reference overview is a separate server-rendered section using the existing pages.

---

## 7. Tests executed

| Command / suite | Result |
|---|---|
| `L1A08_TEST_DATABASE_URL=…/paper_viewer_l1a08_test corepack pnpm vitest run lib/library-references.db.test.ts` | **PASS — 14/14** |
| `cd apps/web && corepack pnpm vitest run "app/api/w/[workspaceId]/library/[resourceId]/references/route.test.ts"` | **PASS — 6/6** |
| `cd apps/web && corepack pnpm vitest run "app/(dashboard)/library/[resourceId]/manage/page.test.tsx"` | **PASS — 2/2** |
| `cd apps/web && corepack pnpm vitest run app/messages.test.ts` | **PASS — 7/7** |
| `cd apps/web && corepack pnpm lint` | **PASS** |
| `cd apps/web && corepack pnpm vitest run` | **PASS — 120 files passed, 20 skipped; 1026 tests passed, 184 skipped** |
| `cd packages/db && corepack pnpm test` | **PASS — 12 files passed, 10 skipped; 61 passed, 119 skipped** |
| `cd packages/db && corepack pnpm build` | **PASS** |
| `L1A01_TEST_DATABASE_URL=…/paper_viewer_l1a08_test … test:library-resource-db` | **PASS — 11/11** |
| `L1A02_TEST_DATABASE_URL=… test:library-resource-backfill-db` | **PASS — 9/9** |
| `L1A03_TEST_DATABASE_URL=… … lib/library-access.db.test.ts` | **PASS — 10/10** |
| `L1A04_TEST_DATABASE_URL=… … lib/library-access-composition.db.test.ts` | **PASS — 6/6** |
| `L1A05_TEST_DATABASE_URL=… … lib/library-catalog.db.test.ts` | **PASS — 10/10** |
| `L1A06_TEST_DATABASE_URL=… … lib/library-resource-management.db.test.ts` | **PASS — 11/11** |
| `L1A07_TEST_DATABASE_URL=… … lib/library-resource-lifecycle.db.test.ts` | **PASS — 9/9** |
| `git diff --check` | **PASS** |
| Clean `prisma migrate deploy` on `paper_viewer_l1a08_test` and `paper_viewer_l1a08_e2e` | **PASS — 54 migrations** |

### PostgreSQL coverage (14 tests)

- Valid same-Workspace Task and Project references.
- Multiple Tasks/Projects per resource and multiple resources per Task/Project.
- Duplicate active pair idempotency and concurrent creation.
- Soft removal, history retention, repeated removal, re-add as a new interval.
- Concurrent removal.
- Cross-Workspace target rejection plus direct composite-FK rejection.
- Task creator/assignee/OWNER-ADMIN authority; non-task-editor denial.
- Project curation by any active member; non-member denial.
- PRIVATE/TASK resource denial.
- Archived resource/Task/Project/Workspace denial and reference preservation.
- Reference removal does not delete either endpoint.
- Access-filtered Task/Project overview excludes a legacy PRIVATE reference.
- Workspace deletion cascades tenant-owned reference/resource/task rows while preserving the User.

---

## 8. Playwright browser evidence

**Executed in Chromium — not inferred.**

| Item | Value |
|---|---|
| Command | `cd apps/web && … corepack pnpm exec playwright test tests/library-references.spec.ts tests/library-l1a05.spec.ts tests/library-management.spec.ts tests/library-lifecycle.spec.ts --reporter=line --workers=1` |
| Browser | Playwright 1.61.0, Chromium 155.0.8059.79, Desktop Chrome, headless, `zh-CN` |
| Server | Next.js 15.5.19 dev at `http://127.0.0.1:3000` |
| Database | `paper_viewer_l1a08_e2e`, fresh 54-migration deploy |
| L1a-08 spec | **PASS — 5/5** |
| L1a-05 regression | **PASS — 21/21** |
| L1a-06 regression | **PASS — 6/6** |
| L1a-07 regression | **PASS — 6/6** |
| Combined | **PASS — 38/38, 0 failed, 0 skipped, 0 not run** |

L1a-08 browser scenarios:

1. Resource owner adds Task and Project references, sees them on the management page, Task page overview and Projects page overview; removes a Task reference and it disappears from the Task overview while the Project reference remains.
2. A plain non-task-editor can curate Project references but cannot add a Task reference through the UI or direct API (403).
3. Archived resource shows existing references read-only; create/remove APIs return 409.
4. Cross-Workspace and non-member reference list/create requests return 404 without resource title leakage.
5. Reference management remains usable at 390px without Library-content overflow.

---

## 9. Known limitations and deviations

- **No reference pagination UI.** Lists are bounded to 200 rows; cursor pagination is not implemented. A resource with more than 200 active references will need pagination in a later pass.
- **Task overview excludes archived Tasks.** Historical references to archived Tasks remain in the database but the `/tasks` overview intentionally lists active Tasks only; the management page still shows an archived Task reference with a badge.
- **Task detail is still `/tasks`.** There is no separate Task detail page; reference links navigate to the existing Task surface, consistent with the existing product navigation.
- **Project home filing remains distinct.** `WorkspacePaper.projectId` is not converted, dual-written or unified with `LibraryResourceProject`.
- **References to endpoint hard deletion.** L1 has no Task/Project/Resource hard-delete API. Existing schema cascades on endpoint deletion are not exercised; D-26 retention is unchanged. A future hard-delete policy must revisit reference history explicitly.
- **No L1a-08 background remediation.** The two L1a-04 background authorization gaps remain unresolved.
- **PRIVATE/TASK_PARTICIPANTS remain unavailable.** No reference can be created for them.
- **Chromium-only browser coverage.**

No deviation from the approved L0 reference decisions was introduced.

---

## 10. Remaining release blockers

1. Queued embedding execution does not re-authorize after a later scope narrowing.
2. Deferred/cron PDF snapshot execution does not re-authorize after a later scope narrowing.

PRIVATE must not be activated until both are fixed and verified. TASK_PARTICIPANTS remains unavailable. WORKSPACE is the only release-candidate scope.

---

## 11. Files changed

### New

- `apps/web/lib/library-references.ts`
- `apps/web/lib/library-references.db.test.ts`
- `apps/web/components/library-reference-manager.tsx`
- `apps/web/components/library-reference-overview.tsx`
- `apps/web/tests/library-references.spec.ts`
- `apps/web/app/api/w/[workspaceId]/library/[resourceId]/references/route.ts`
- `apps/web/app/api/w/[workspaceId]/library/[resourceId]/references/route.test.ts`
- `apps/web/app/api/w/[workspaceId]/library/[resourceId]/references/tasks/route.ts`
- `apps/web/app/api/w/[workspaceId]/library/[resourceId]/references/tasks/[taskId]/route.ts`
- `apps/web/app/api/w/[workspaceId]/library/[resourceId]/references/projects/route.ts`
- `apps/web/app/api/w/[workspaceId]/library/[resourceId]/references/projects/[projectId]/route.ts`
- `packages/db/prisma/migrations/20261201180000_l1a08_library_reference_audit/migration.sql`
- `docs/architecture/RESEARCH_LIBRARY_L1A_08_IMPLEMENTATION_REPORT.md`

### Modified

- `packages/db/prisma/schema.prisma` — additive `AuditAction` values.
- `apps/web/app/(dashboard)/library/[resourceId]/manage/page.tsx` — reference manager.
- `apps/web/app/(dashboard)/library/[resourceId]/manage/page.test.tsx` — reference data mock.
- `apps/web/app/(dashboard)/tasks/page.tsx` — access-filtered reference overview.
- `apps/web/app/(dashboard)/projects/page.tsx` — access-filtered reference overview.
- `apps/web/messages/en.json`, `apps/web/messages/zh.json` — reference strings.
- `apps/web/package.json` — `test:library-references-db`.
- `docs/architecture/RESEARCH_LIBRARY_ARCHITECTURE_ASSESSMENT.md` — L1a-08 note.

---

## 12. Git state

- **Before L1a-08:** HEAD `36815e151c3a442004412acfcfb5eb64dfa54458`; **224** status entries (81 modified, 143 untracked).
- **After L1a-08:** HEAD unchanged; **231** status entries (81 modified, 150 untracked).
- Delta: **+7** top-level entries (six new implementation/test/migration paths plus this report; route files live inside an already-untracked directory).
- No staging, commit, push, reset, clean, stash, rebase, destructive checkout or discard was performed. Concurrent README/Solidtime work was preserved.

---

## 13. Stage boundary

- L1a-09 Security Acceptance, L1a-10 Production Backfill Validation and L1a-11 Closure have **not** started.
- No PRIVATE/TASK activation, background re-authorization remediation, hard deletion, Task/Project redesign, new reader, RAG/embedding work or unrelated UI redesign was added.
- This work stops at L1a-08.
