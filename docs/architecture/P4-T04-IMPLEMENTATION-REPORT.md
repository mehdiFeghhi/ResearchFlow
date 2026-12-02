# P4-T04 — Deliverable Submission: Implementation Report

**Status:** `IMPLEMENTED — verified, not committed`.
**Date:** 2026-11-29
> **Later status (P4-T05):** task activity/notification emission is now implemented in `P4-T05-IMPLEMENTATION-REPORT.md`; deliverable semantics are unchanged.
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / verified HEAD:** `feat/llm-api-key-encryption` / `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`
**Scope:** P4-T04 only: typed deliverable submission, soft withdrawal, API, UI, tests and docs. No P4-T05, P4-T06, review/reviewer workflow, Finding/Note anchors, file uploads, Knowledge Graph or Phase 5.

Related: `P4-ARCHITECTURE-ASSESSMENT.md`, `P4-IMPLEMENTATION-PLAN.md`, `P4-T01-IMPLEMENTATION-REPORT.md`, `P4-T02-IMPLEMENTATION-REPORT.md`, `P4-T03-IMPLEMENTATION-REPORT.md`.

---

## 1. Implemented functionality

Members with the approved role now can:

1. submit a deliverable against a human task as **paper**, **annotation**, **topic**, or **text**;
2. see a bounded deliverable list with resolved anchor titles/links and submitter attribution;
3. withdraw an active deliverable as its submitter, the task creator, or OWNER/ADMIN;
4. keep withdrawn rows and snapshots as history;
5. see clear validation/authorization/anchor errors;
6. continue using assignment, transitions, dependencies and archive unchanged.

No review, reviewer, deliverable approval, file upload or Finding/Note capability was added.

---

## 2. Typed-anchor design

The model uses **explicit typed columns** — never `entityType/entityId`, JSON anchors or a second Paper/Topic entity:

| Kind | Required anchor | Forbidden anchors |
|---|---|---|
| `PAPER` | `paperId` | `annotationId`, `topicId`, `text` |
| `ANNOTATION` | `paperId` + `annotationId` | `topicId`, `text` |
| `TOPIC` | `topicId` | `paperId`, `annotationId`, `text` |
| `TEXT` | non-blank `text` | `paperId`, `annotationId`, `topicId` |

Why this preserves integrity:

- `(workspaceId,paperId) → WorkspacePaper(workspaceId,paperId)` proves the paper is in the route Workspace's library.
- `(workspaceId,paperId,annotationId) → Annotation(workspaceId,paperId,id)` proves the annotation belongs to the same WorkspacePaper. The migration adds an additive unique target on `Annotation(workspaceId,paperId,id)`.
- `(workspaceId,topicId) → Topic(workspaceId,id)` proves the topic belongs to the Workspace.
- `TaskDeliverable_anchor_shape` CHECK proves exactly one kind-specific anchor shape.
- Annotation anchors are validated against `visibleAnnotationWhere(actorId)`, so a member cannot publish another member's `PERSONAL` annotation through a deliverable.
- Anchor FKs use `NO ACTION`, so an anchor cannot be hard-deleted while referenced. This is deliberate integrity protection; see limitations.

---

## 3. Database and migration

### Model

`packages/db/prisma/schema.prisma:965-997`:

- `id`, `workspaceId`, `taskId`, `kind`, `status`;
- nullable `paperId`, `annotationId`, `topicId`, `text`;
- nullable `submittedById` (`SetNull`) + immutable `submittedByNameSnapshot`;
- nullable `withdrawnById` (`SetNull`) + `withdrawnByNameSnapshot`, `withdrawnAt`;
- timestamps;
- composite task/anchor FKs and indexes.

Enums: `TaskDeliverableKind` (`schema.prisma:129-134`) and `TaskDeliverableStatus` (`:136-139`).

### Migration

`packages/db/prisma/migrations/20261129150000_p4t04_task_deliverables/migration.sql`:

| Lines | Change |
|---|---|
| `25-44` | Create `TaskDeliverable`. |
| `46-74` | Exact typed-anchor CHECK. |
| `76-92` | Submitter/withdrawal consistency CHECKs. |
| `94-98` | Additive `Annotation(workspaceId,paperId,id)` unique target. |
| `100-137` | Task/status/anchor/user indexes. |
| `139-159` | Workspace/task cascades; paper/annotation/topic `NO ACTION`; user `SetNull` FKs. |

No `BackgroundTask` table, worker, claim, retry or state transition was changed.

### Submission and replacement semantics

- Multiple active deliverables per task are allowed. The specification did not authorize a uniqueness constraint, so one was not invented.
- Replacement is explicit: withdraw the old deliverable, then submit a new one.
- Withdrawal is soft (`ACTIVE → WITHDRAWN`) and idempotent.
- No application hard-delete path for deliverables.

---

## 4. API and authorization

### Endpoints

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/w/[workspaceId]/research-tasks/[taskId]/deliverables` | Bounded `{ items }` list, including withdrawn history. |
| `POST` | `/api/w/[workspaceId]/research-tasks/[taskId]/deliverables` | Submit a typed deliverable (201). |
| `POST` | `/api/w/[workspaceId]/research-tasks/[taskId]/deliverables/[deliverableId]/withdraw` | Soft-withdraw. |

Route files:

- `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/deliverables/route.ts:58,80`
- `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/deliverables/[deliverableId]/withdraw/route.ts:21`

### Authorization

| Action | Allowed |
|---|---|
| Read deliverables | Any ACTIVE Workspace member; archived-task history readable. |
| Submit | Current assignee, task creator, OWNER/ADMIN. |
| Withdraw | Submitter, task creator, OWNER/ADMIN. |
| Plain unrelated member | 403 on mutations. |
| Non-member | 404 via Workspace resolver. |
| Unauthenticated | 401. |
| Archived task | Submit/withdraw 409; reads allowed. |
| Cross-Workspace/hidden anchor | 404 `DELIVERABLE_ANCHOR_NOT_FOUND`. |

Bodies use strict Zod schemas and reject unsupported anchor combinations. Errors use `{ error, code }`.

Stable codes:

- `TASK_NOT_FOUND` (404)
- `TASK_ARCHIVED` (409)
- `DELIVERABLE_NOT_FOUND` (404)
- `DELIVERABLE_ANCHOR_NOT_FOUND` (404)
- `DELIVERABLE_INVALID_ANCHOR` (400)
- `DELIVERABLE_CONFLICT` (409)

---

## 5. UI changes

- `/tasks` server page loads bounded, server-authorized anchor options:
  - visible workspace papers (200);
  - active topics (200);
  - visibility-filtered annotations (200).
- `apps/web/components/research-task-deliverable-form.tsx`:
  - kind selector;
  - paper/annotation/topic pickers or textarea;
  - submit/success/error states;
  - strict client mirror of the server anchor shape.
- `apps/web/components/research-task-panel.tsx`:
  - deliverable list per task with kind, anchor link, text, submitter and withdrawal state;
  - withdraw control for authorized actors;
  - empty state;
  - deliverable-specific error alert;
  - existing assignment/dependency/transition/archive controls preserved.
- Localization added symmetrically in `en.json` and `zh.json`, including `deliverableKind` and the form/list/error keys.

No review UI, file upload, board or notification functionality was added.

---

## 6. Tests and exact results

### Added/updated tests

| Layer | File | Coverage |
|---|---|---|
| Core | `packages/core/tests/research-tasks.test.ts` | Typed kind vocabulary, submit/withdraw authority, summary bound. |
| API submit/list | `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/deliverables/route.test.ts` (6) | Member read, creator/assignee submit, unrelated denial, strict anchors, archived/missing, service errors. |
| API withdraw | `apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/deliverables/[deliverableId]/withdraw/route.test.ts` (4) | Submitter/creator/admin, unrelated/non-member, archived, strict body, service errors. |
| DB integration | `apps/web/lib/research-task-deliverables.db.test.ts` (6) | All four typed anchors, invalid shapes, hidden annotation, cross-Workspace paper/topic/annotation, multiple/withdrawal/idempotency, concurrent withdrawal, archive history, submitter deletion retention, workspace cleanup. |
| UI helper | `apps/web/lib/research-task-ui.test.ts` | Deliverable DTO fixture compatibility. |
| Localization | `apps/web/app/messages.test.ts` | `deliverableKind` parity for all four kinds. |
| E2E | `apps/web/tests/research-tasks.spec.ts` (3) | Dependency flow, text deliverable submit/withdraw, assignment/member transition flow. |

### Exact final results

```bash
DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p1_validation \
DIRECT_URL=postgresql://mehd@localhost:5432/paper_viewer_p1_validation \
P3_T06_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t04_test \
P4_T01_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t04_test \
P4_T02_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t04_test \
P4_T03_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t04_test \
P4_T04_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t04_test \
pnpm -r test
```

| Check | Result |
|---|---|
| `packages/core` | **12 files, 89 passed** |
| `packages/storage` | **2 files, 2 passed** |
| `packages/db` | **9 files, 37 passed; 7 files / 87 tests skipped** |
| `apps/web` | **94 files, 928 passed; 2 files / 17 tests skipped** |
| **Full suite** | **1056 passed, 104 skipped, 0 failed** |
| `pnpm -r lint` | **4 packages, 0 errors** |
| Production build | **compiled successfully** |
| `prisma migrate status` | **41 migrations, database up to date** |
| `prisma migrate diff` | **empty migration** |
| `git diff --check` | **clean** |
| P4-T04 Playwright specs | **3 passed, 0 failed, 0 skipped** |

Skipped tests were **not** counted as passed. The 87 skipped `packages/db` tests and 17 skipped `apps/web` tests are gated by separate database/environment variables. The full Playwright suite was not run; only `tests/research-tasks.spec.ts` ran.

---

## 7. Security and tenant-isolation assessment

| Check | Result |
|---|---|
| Route Workspace authority | PASS — `resolveApiWorkspace`; no client Workspace id trusted. |
| Cross-Workspace paper/topic/annotation | PASS — service 404 and DB composite FKs. |
| Cross-Workspace task | PASS — composite task FK and Workspace-scoped queries. |
| Annotation visibility | PASS — `visibleAnnotationWhere` prevents publishing another member's PERSONAL annotation. |
| Submit authority | PASS — assignee/creator/OWNER/ADMIN only. |
| Withdraw authority | PASS — submitter/creator/OWNER/ADMIN only. |
| Archived tasks | PASS — mutations 409, reads/history allowed. |
| Anchor shape | PASS — Zod + DB CHECK. |
| Attribution | PASS — submitter/withdrawer snapshots survive user deletion; DB test. |
| BackgroundTask isolation | PASS — no worker/queue/state change. |
| Regression | PASS — full suite green; assignment/dependencies/transitions unchanged. |

---

## 8. Known limitations

1. **Multiple deliverables are allowed** and there is no uniqueness/replacement endpoint. Replacement is withdraw-then-submit. This follows the absence of a specified uniqueness rule.
2. **Referenced anchors cannot be hard-deleted** while a deliverable references them (`NO ACTION`). In particular, deleting an annotation referenced by a deliverable will fail. This preserves referential integrity but is a behavior to be aware of; withdrawal does not remove the reference.
3. **Anchor options are bounded to 200 each and server-loaded.** There is no search/pagination or dedicated options endpoint.
4. **Deliverable lists are bounded to 20 per task DTO/GET.** No pagination or full history view.
5. **No Activity/AuditEvent emission.** P4-T05 owns Activity integration.
6. **No review/approval, reviewer, file upload or Finding/Note anchor.**
7. **Full Playwright suite not run.** Only the three research-task specs ran; known P3 T07-4 fixture failures remain out of scope.
8. **P3 T06-1/T07-3/T07-4 remain open** and documented.
9. **Annotation deletion interaction** is a consequence of anchor integrity, not a newly introduced permission rule.

---

## 9. Changed files (P4-T04 delta)

```text
packages/db/prisma/schema.prisma
packages/db/prisma/migrations/20261129150000_p4t04_task_deliverables/
packages/core/src/research-tasks.ts
packages/core/tests/research-tasks.test.ts
apps/web/lib/research-tasks.ts
apps/web/lib/research-task-ui.ts
apps/web/lib/research-task-ui.test.ts
apps/web/lib/research-task-deliverables.db.test.ts
apps/web/components/research-task-panel.tsx
apps/web/components/research-task-deliverable-form.tsx
apps/web/app/(dashboard)/tasks/page.tsx
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/deliverables/route.ts
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/deliverables/route.test.ts
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/deliverables/[deliverableId]/withdraw/route.ts
apps/web/app/api/w/[workspaceId]/research-tasks/[taskId]/deliverables/[deliverableId]/withdraw/route.test.ts
apps/web/tests/research-tasks.spec.ts
apps/web/app/messages.test.ts
apps/web/messages/en.json
apps/web/messages/zh.json
docs/architecture/DATA_MODEL.md
docs/architecture/P4-ARCHITECTURE-ASSESSMENT.md
docs/architecture/P4-IMPLEMENTATION-PLAN.md
docs/architecture/P4-T03-IMPLEMENTATION-REPORT.md
docs/architecture/P4-T04-IMPLEMENTATION-REPORT.md
```

All prior P3-T07-2, P4-T01, P4-T02 and P4-T03 work remains present and uncommitted.

---

## 10. Remaining Phase 4 tasks

- **P4-T05** — Activity Feed integration and assignment notifications.
- **P4-T06** — task review (decision-gated by D-05b).
- **P4-T07** — departure/attribution hardening for task children.
- **P4-T08** — board/progress rollups.
- **P4-T09** — P4 closure.

**Recommended next task:** P4-T05. It is the next independent increment and can now cover task creation/assignment/status/dependency/deliverable events without changing the human-domain lifecycle.
