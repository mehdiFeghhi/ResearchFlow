# Research Library — L1a-04 Access Composition Implementation Report

**Task:** L1a-04 only — compose the authoritative `LibraryResource` resolver into saved-paper surfaces.
**Status:** **IMPLEMENTATION COMPLETE for inventoried user-facing synchronous surfaces; overall release gate is CONDITIONAL.** WORKSPACE-only release is recommended. PRIVATE is not release-approved because background/queued scope-change re-authorization remains unresolved. TASK_PARTICIPANTS remains unavailable.

> **L1a-09 remediation note (2026-12-01):** The two background gaps recorded below were subsequently remediated and independently tested under L1a-09: the worker validator now re-checks the current Library scope/state, and deferred snapshot/analysis callbacks re-check the requesting member, workspace, paper link and current scope. See `RESEARCH_LIBRARY_L1A_09_SECURITY_ACCEPTANCE.md`. PRIVATE is still not activated or release-approved in this phase.
**Date:** 2026-12-01
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Resolver:** `apps/web/lib/library-access.ts`
**L1a-05 status:** **NOT STARTED.**

---

## 1. Architecture

The authoritative resolver is the intersection boundary:

```text
effective access =
  existing domain authorization
  ∩ LibraryResource read/management policy
```

Implemented composition helpers:

- `canAccessPaperForUser(userId, workspaceId, paperId, db?)` — saved papers require the L1a-03 resolver; unsaved digest/catalog preview keeps its existing path.
- `canUsePaperForEmbedding(userId, workspaceId, paperId, db?)` — saved row + resolver read.
- `resolveLibraryResourceAccessForPaper({ userId, workspaceId, paperId, action? })` — paper-id composition entry point.
- `libraryResourceReadScopeWhere(userId)` — Prisma read predicate for list/count surfaces.
- `listReadableLibraryPaperIds(userId, workspaceId, db?)` — bounded paper-id set for contribution/activity filtering.
- `serializeTaskForViewer(task, readablePaperIds)` — redacts a background task’s `paperId` when the viewer cannot read it.

The old unscoped `canAccessPaper(workspaceId, paperId)` was removed. Every production caller now supplies a viewer id.

| Scope | Read | Management |
|---|---|---|
| WORKSPACE | Any ACTIVE member of the owning Workspace | Existing L1a-03 matrix; unchanged |
| PRIVATE | Owner only; no OWNER/ADMIN override; null owner fails closed | Owner only |
| TASK_PARTICIPANTS | Always fail closed in L1a | Always fail closed |

Archived resources remain readable per scope; management remains restore-only. Archived Workspaces remain read-only. No access scope is changed by any read or archive path.

---

## 2. Complete route/data-surface inventory

### 2.1 Direct Paper and content routes

| Surface | Identifier | Existing authorization | Library composition | Result |
|---|---|---|---|---|
| `POST /api/papers` upload/import | file/URL | session + workspace | `canAccessPaperForUser` for duplicate/existing paths; `findLibraryDuplicate` filtered | PASS |
| `POST /api/papers/ingest` | API key + configured workspace | machine key | creation-only; no cross-user content read | PASS |
| `POST /api/papers/[paperId]/save` | paperId | session + workspace | check before saved shortcut; duplicate search filtered | PASS |
| `POST /api/papers/[paperId]/remove` | paperId | role + workspace | `canAccessPaperForUser` before archive | PASS |
| `GET /api/papers/[paperId]/file` | paperId | session + workspace | `canAccessPaperForUser` | PASS |
| `GET /api/papers/[paperId]/proxy-pdf` | paperId | session + workspace | `canAccessPaperForUser` | PASS |
| `GET /api/papers/[paperId]/arxiv-pdf` | paperId | session + workspace | `canAccessPaperForUser` | PASS |
| `POST /api/papers/[paperId]/download` | paperId | session + workspace | `canAccessPaperForUser` | PASS |
| `POST /api/papers/[paperId]/analyze` | paperId | session + workspace | `canAccessPaperForUser` before workspacePaper | PASS |
| `POST /api/papers/[paperId]/chat` | paperId | session + workspace | libraryResource relation filter on WorkspacePaper | PASS |
| `GET/POST /api/papers/[paperId]/annotations` | paperId | visibility + membership | `workspacePaperExists` now requires libraryRead relation | PASS |
| `PATCH/DELETE /api/papers/[paperId]/annotations/[annotationId]` | paperId + annotationId | author/visibility | annotation lookup requires readable resource | PASS |
| `GET /api/papers/[paperId]/annotations/[annotationId]/area-image` | paperId + annotationId | visibility | annotation lookup requires readable resource | PASS |
| `GET/POST /api/papers/[paperId]/comments` | paperId | visibility + membership | `workspacePaperExists` requires libraryRead | PASS |
| `PATCH/DELETE /api/papers/[paperId]/comments/[commentId]` | paperId + commentId | author/visibility | lookup requires readable resource | PASS |
| `POST /api/papers/[paperId]/labels` | paperId | membership | WorkspacePaper requires libraryRead | PASS |
| `POST /api/papers/[paperId]/reading-state` | paperId | membership | WorkspacePaper requires libraryRead | PASS |

### 2.2 File, topic, project, retrieval, activity, task

| Surface | Identifier | Existing authorization | Library composition | Result |
|---|---|---|---|---|
| `POST /api/w/[workspaceId]/files` | paperId + bytes | OWNER/ADMIN + workspace | `canAccessPaperForUser` before replace | PASS |
| `DELETE /api/w/[workspaceId]/files/[fileId]` | fileId | OWNER/ADMIN + workspace | file → paperId → `canAccessPaperForUser` | PASS |
| `GET/PATCH /api/w/[workspaceId]/papers/[paperId]/project` | paperId | project view/file role | service takes `viewerId`; libraryRead filter | PASS |
| `GET/POST /api/w/[workspaceId]/papers/[paperId]/topics` | paperId | topic role | `canAccessPaperForUser` | PASS |
| `DELETE /api/w/[workspaceId]/papers/[paperId]/topics/[topicId]` | paperId + topicId | topic role | `canAccessPaperForUser` | PASS |
| `GET /api/w/[workspaceId]/topics/[topicId]/papers` | topicId | topic role | filtered by readable paper ids | PASS |
| `POST /api/w/[workspaceId]/retrieval` | scope + paper/project id | active membership | paper scope uses `canAccessPaperForUser`; workspace/project use libraryRead predicates | PASS |
| `GET /api/activities` | filters/cursor | membership | metadata `paperId` filtered against readable ids | PASS |
| `GET /api/w/[workspaceId]/contributions` | paper/topic/member filters | membership + visibility | effective paper ids intersect readable ids | PASS |
| `POST /api/w/[workspaceId]/research-tasks/[taskId]/deliverables` | paper/annotation | task role + visibility | anchor must be readable and `WORKSPACE`; private/TASK rejected | PASS |
| Task deliverable DTOs | paper title | task read | only `WORKSPACE` anchor titles serialized; private/TASK hidden | PASS |
| `GET/POST /api/tasks`, `GET /api/tasks/[taskId]` | background tasks | creator/admin | payload `paperId` redacted when unreadable | PASS |
| Background `embedding.generate` execution | task payload | worker | creation checked; execution-time re-check after a later scope change | **UNRESOLVED** |
| Cron PDF snapshot / deferred snapshot callbacks | paperId | workspace write guard | request-time checked; no resource re-check if scope changes before the callback | **UNRESOLVED (narrow)** |

### 2.3 Pages and list surfaces

| Surface | Data source | Library composition | Result |
|---|---|---|---|
| `/library` | WorkspacePaper + filters/counts | `libraryResource` read predicate on both listing and vocabulary scan | PASS |
| `/papers/[paperId]` | workspacePaper, comments, order, projects | read predicate; preview uses `canAccessPaperForUser` | PASS |
| `/topics` | topic paper list | readable-paper intersection | PASS |
| `/projects` | project paper counts | readable-only counts | PASS |
| `/reports` | paper anchor options; report/finding APIs | anchor filter; report/finding services filter by paper relation | PASS |
| `/researchers` | saved flag | readable-only saved rows | PASS |
| `/tasks` | paper/annotation anchors | readable-only anchors | PASS |
| `/today` | saved flags | readable-only saved rows | PASS |
| `/conferences` | saved badge | readable-only saved rows | PASS |
| `/contributions` | API | filtered by contributions service | PASS |

### 2.4 Reports, findings, discussions

| Surface | Composition | Result |
|---|---|---|
| Report/finding list | `AND` visibility + paper-null-or-readable-resource | PASS |
| Report/finding detail | same filter | PASS |
| Report/finding create/update anchor | `assertPaperInWorkspace` now requires actor libraryRead | PASS |
| Discussion report/finding anchor resolution | same paper-null-or-readable-resource filter | PASS |

### 2.5 N/A and out-of-scope

| Surface | Reason |
|---|---|
| Direct Document / DocumentVersion endpoints | No application route exposes them directly. |
| Qdrant / Agent retrieval context | Not implemented and explicitly out of scope. |
| Non-paper resources | Not implemented until L2. |
| TASK_PARTICIPANTS eligibility | Unavailable in L1a. |

---

## 3. Before/after security behavior

| Surface | Before | After |
|---|---|---|
| Saved Paper direct read | Any Workspace member, including another member’s PRIVATE resource | Resolver read required; PRIVATE/TASK/foreign → 404 |
| Paper file/proxy/download | Workspace membership only | Resolver read required |
| Annotations/comments/area images | Paper membership + visibility only | Resolver read + existing visibility (intersection) |
| Labels/reading state/chat/analyze | WorkspacePaper existence | WorkspacePaper + readable resource |
| Topic paper discovery | All topic-linked WorkspacePapers | Readable resources only |
| Project counts/paper refs | All project filings | Readable resources only |
| Retrieval | All visible WorkspacePapers/project filings | Readable paper ids only; direct private paper scope → 404 |
| Contribution history | Visibility-filtered annotations/comments | Also restricted to readable paper ids |
| Activity feed | All workspace activity rows | Rows whose `paperId` is unreadable are removed |
| Reports/findings | Paper title included for any visible report | Report/finding hidden unless its paper is null or readable |
| Task deliverables | Any paper anchor title visible to task readers | Only `WORKSPACE` anchors serialize; private/TASK rejected/hidden |
| Background task payload | `paperId` included | Redacted when viewer cannot read |
| PRIVATE/OWNER/ADMIN | No resource-level override | No override; owner-only |
| TASK_PARTICIPANTS | No runtime | Always fail closed |

---

## 4. Cache and indirect-access analysis

- PDF responses remain `Cache-Control: private, no-store`; no public object URL was added.
- The resolver has no permission cache; membership/scope/state are re-read per call.
- Next.js pages are session-dependent server components; no page-level cache key includes Workspace/role.
- Retrieval candidates are filtered before text loading; unauthorized chunks/snippets never enter the candidate set.
- Contribution/activity list APIs return no unauthorized paper titles or counts.
- Project/topic/library counts are computed from readable rows.
- `after()` snapshot work is triggered only after a request-time access check, but a later scope change before the deferred callback is not re-checked. This is one unresolved background gap.
- Embedding tasks are authorized at enqueue, but the worker does not re-check the resource against the task creator after a later scope change. This is the second unresolved background gap.
- No Qdrant or Agent context exists to bypass the resolver.

---

## 5. Test results

### New L1a-04 tests

- `apps/web/lib/library-access-composition.test.ts` — **8/8 passed** (route/surface path guard).
- `apps/web/lib/library-access-composition.db.test.ts` — **6/6 passed** on `paper_viewer_l1a04_test`:
  - central paper predicate for WORKSPACE/PRIVATE/TASK
  - paper-id resolver 404 behavior
  - project counts/paper refs filtering
  - retrieval workspace/project/direct-paper filtering
  - contribution and report filtering
  - readable paper-id set

### Composition-related existing suites

- Retrieval DB: **13/13 passed**
- Projects DB: **9/9 passed**
- Research outputs DB: **7/7 passed**
- Research task deliverables DB: **6/6 passed**
- Research task activity DB: **7/7 passed**
- Research task departure DB: **4/4 passed**
- Discussions DB: **7/7 passed**
- Activities route tests: **6/6 passed**
- L1a-03 resolver DB: **10/10 passed**
- L1a-01 Library catalog DB: **11/11 passed**
- L1a-02 backfill DB: **9/9 passed**
- T3-1 document tenancy DB: **12/12 passed**

### Full verification

- Full web Vitest suite: **991 passed, 140 skipped** (112 files passed, 16 skipped).
- Full DB package suite without DB env: **61 passed, 119 skipped**.
- `apps/web` TypeScript lint: passed.
- `packages/db` TypeScript build: passed.
- `apps/web` Next production build: passed.
- Fresh database migration deploy: 51 migrations applied.

DB suites were run sequentially on the shared disposable DB; parallel execution causes expected truncation/deadlock failures.

---

## 6. Release recommendation

### WORKSPACE — recommended release scope

All inventoried user-facing synchronous surfaces compose the resolver. WORKSPACE access remains “active member of the owning Workspace” and existing domain authorization remains in force. **WORKSPACE-only release is recommended.**

### PRIVATE — not release-approved yet

- Synchronous user-facing Paper/Annotation/Topic/Project/Retrieval/Activity/Task/File surfaces are composed and tested.
- However, two background paths are unresolved:
  1. `embedding.generate` does not re-check the resource against the Task creator at execution time.
  2. Deferred/cron PDF snapshot work does not re-check the resource after a later scope change.
- There is also no L1a-04 product control that creates/changes PRIVATE scope; that is later UI/API work.
- Therefore **PRIVATE must not be claimed safe for production** and must remain unavailable as a functional scope. The overall access-composition gate is **CONDITIONAL**, not a full PASS for PRIVATE.

### TASK_PARTICIPANTS — unavailable

No Task/Project/role fallback was added. `TASK_PARTICIPANTS` remains always fail-closed.

---

## 7. Changed files

### New files

- `apps/web/lib/library-access-composition.test.ts`
- `apps/web/lib/library-access-composition.db.test.ts`
- `docs/architecture/RESEARCH_LIBRARY_L1A_04_IMPLEMENTATION_REPORT.md`

### Modified implementation files

- `apps/web/lib/library-access.ts` — paper composition helpers/read predicate.
- `apps/web/lib/paper-access.ts` — removed unscoped saved-paper allowance; viewer-aware predicate; embedding check.
- `apps/web/lib/library-dedup.ts` — duplicate search restricted to readable resources.
- `apps/web/lib/retrieval.ts` — viewer-aware scope and readable predicates.
- `apps/web/lib/projects.ts` — viewer-aware project counts/refs/filing.
- `apps/web/lib/contributions.ts` — readable paper-id intersection.
- `apps/web/lib/research-outputs.ts` — report/finding paper access filter and anchor check.
- `apps/web/lib/research-tasks.ts` — deliverable anchor and DTO paper visibility.
- `apps/web/lib/discussions.ts` — report/finding anchor access filter.
- `apps/web/lib/background/serialize.ts` — task payload paper-id redaction.
- Paper API routes: upload, ingest, save, remove, file, proxy-pdf, arxiv-pdf, download, analyze, chat, annotations, comments, labels, reading-state.
- File/project/topic/activity/task API routes as listed in §2.
- Pages: library, paper, topics, reports, researchers, tasks, today, conferences.
- Tests and fixtures updated for viewer-aware signatures/resource availability.

### Pre-existing work

The repository already contained extensive user changes, including the L1a-01/L1a-02/L1a-03 work. No unrelated change was reverted or removed.

---

## 8. Git state

- **Before L1a-04:** 159 `git status --short` entries.
- **After L1a-04:** 197 entries.
- Delta: **+38**.
- No staged changes. No commit, push, reset, clean, stash, rebase, or discard.
- Pre-existing modifications remain preserved.

---

## 9. Stop point

**L1a-04 implementation is complete for the inventoried synchronous surfaces.** L1a-05 has **not** started. WORKSPACE-only release is recommended. PRIVATE remains gated; TASK_PARTICIPANTS remains unavailable.
