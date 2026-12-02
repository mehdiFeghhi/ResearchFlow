# P5-T03 — Discussion + Publish

**Status:** `IMPLEMENTED — verified, not committed`.
**Date:** 2026-11-29
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / verified HEAD:** `feat/llm-api-key-encryption` / `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`
**Scope:** T5-3 only — threaded `Discussion` anchored to a ReadingReport, ResearchFinding or ResearchTask; D-02-inherited authorization; tombstone deletion; bounded pagination; localized report/finding discussion UI; and additive Activity/AuditEvent coverage for the existing explicit publication transition. No Citation, AI-answer publishing, graph API/UI, generic KnowledgeNode, reactions, pinning, resolution, notifications or speculative collaboration features.

Related: `IMPLEMENTATION_PLAN.md` Phase 5, `DEVELOPMENT_ROADMAP.md` Phase 5, `DATA_MODEL.md` §5.4/§11.5–11.6, ADR-009, ADR-014, `P5-T01-IMPLEMENTATION-REPORT.md`, `P5-T02-IMPLEMENTATION-REPORT.md`, `P4-CLOSURE-REPORT.md`.

---

## 1. Authoritative scope and acceptance criteria

The authoritative plan is explicit:

1. T5-1 schema — implemented as P5-T01.
2. T5-2 Markdown editor — implemented as P5-T02.
3. **T5-3 Discussion + publish — this task.**
4. T5-4 permissions/audit — later.

`DATA_MODEL.md` §5.4 and ADR-009 approve a threaded `Discussion` anchored to exactly one of finding, report or task, with the same threading/permission shape as `Comment`. `DATA_MODEL.md` also names `finding.published` as an audit action example, and `AI_RAG_ARCHITECTURE.md` requires an audit entry for explicit publication. The AI-answer → finding/discussion publish path is **not** implementable here: this repository has no Phase 4 `Citation`, chunk, Conversation or embedding substrate. It is deferred rather than guessed.

| Acceptance criterion | Result |
|---|---|
| Additive Discussion schema with one explicit anchor | **PASS** |
| Same-Workspace parent-child relationships enforced in the database | **PASS** — composite FKs + anchor trigger |
| Active member can read/create permitted discussions | **PASS** |
| Unauthorized user cannot read or create a discussion | **PASS** |
| PERSONAL report/finding remains author-only, including OWNER/ADMIN | **PASS** |
| Former members cannot regain access through historical references | **PASS** |
| Cross-Workspace anchors and replies rejected | **PASS** |
| Invalid/oversized messages rejected | **PASS** |
| Deterministic, bounded pagination | **PASS** |
| Historical author attribution survives author deletion | **PASS** — SetNull + snapshot |
| Author edit/delete + WORKSPACE-only moderation | **PASS** — approved §5.4 rule |
| Tombstone deletion preserves replies and history | **PASS** |
| Publication stays an explicit `DRAFT → PUBLISHED` transition | **PASS** |
| Publication never changes D-02 visibility | **PASS** |
| Repeat publication is idempotent and does not duplicate events | **PASS** |
| Unauthorized/failed publication writes no event | **PASS** |
| WORKSPACE publication emits Activity + AuditEvent | **PASS** |
| PERSONAL publication does not appear in the shared Activity feed | **PASS** — AuditEvent only |
| P5-T01 report/finding CRUD/share behavior remains intact | **PASS** |
| P5-T02 editor behavior remains intact | **PASS** — regression suite green |
| Localization in en/zh with loading/empty/error/retry states | **PASS** |
| No Citation/RAG/KnowledgeNode/graph scope expansion | **PASS** |

---

## 2. Architectural decisions

1. **One `Discussion` row per message, self-threaded by `parentId`.** This follows `DATA_MODEL.md` §5.4 and ADR-009. No unstructured JSON thread blob, no second generic comment system, no consolidation of the existing `Comment` table.
2. **Anchor visibility is the only visibility.** Discussion has no `visibility` column. Every read/mutation resolves the anchored report/finding/task first, so PERSONAL content cannot leak through a discussion row.
3. **Database tenancy, not just service checks.** All three anchor FKs are composite `(workspaceId, id)` FKs. The self FK is `(workspaceId, parentId)`. A trigger rejects a reply whose anchor differs from its parent.
4. **Deletion is a tombstone.** The body is cleared and `deletedAt` is set; replies and attribution remain. The application never hard-deletes a discussion. This preserves D-11 history without a speculative cascade policy.
5. **Publishing is not sharing.** Existing P5-T01 publication remains a one-way status transition. It does not alter `visibility`; the separate author-only share action remains the only `PERSONAL → WORKSPACE` transition.
6. **Publication auditability is additive.** A real transition writes `AuditEvent(CONTENT_PUBLISHED)`. Workspace-visible content additionally writes `Activity(CONTENT_PUBLISHED)`. Personal publication stays out of the shared feed.
7. **No AI-answer publishing.** The Phase 4 citation/conversation substrate is absent. The Discussion table is ready to be the landing surface later, but no fake publication path or Citation row was invented.

---

## 3. Discussion domain model

New additive table `Discussion`:

| Field | Type | Notes |
|---|---|---|
| `id` | String @id | |
| `workspaceId` | String → Workspace | cascade |
| `anchorReportId` | String? | composite FK to `ReadingReport(workspaceId,id)`, cascade |
| `anchorFindingId` | String? | composite FK to `ResearchFinding(workspaceId,id)`, cascade |
| `anchorTaskId` | String? | composite FK to `ResearchTask(workspaceId,id)`, cascade |
| `authorId` | String? → User | `SetNull`; immutable snapshot below |
| `authorNameSnapshot` | String | D-11 attribution |
| `parentId` | String? | self thread; composite FK `(workspaceId,parentId)`, `NO ACTION` |
| `body` | String | Markdown; non-blank while live |
| `pageNumber` / `quotedText` | Int? / String? | optional quote reference |
| `deletedAt` | DateTime? | tombstone |
| `createdAt` / `updatedAt` | DateTime | |

Constraints and indexes:

- `CHECK` exactly one anchor is non-null.
- `CHECK` no self-parent.
- `CHECK` a live body is non-blank and author snapshot is non-blank.
- `CHECK` page number, when present, is positive.
- Trigger `Discussion_enforce_thread_anchor_trigger` rejects a reply that does not carry its parent's exact anchor (and rejects a missing parent within the Workspace).
- `@@unique([workspaceId,id])` for composite self/child references.
- Indexes: `(workspaceId, anchorReportId, createdAt, id)`, `(workspaceId, anchorFindingId, createdAt, id)`, `(workspaceId, anchorTaskId, createdAt, id)`, `(workspaceId, parentId)`, `(authorId)`.

Domain rules live in `packages/core/src/discussions.ts` (Prisma-free):

- `canReadDiscussion` / `canCreateDiscussion`: active member + readable anchor. PERSONAL is author-only.
- `canModifyDiscussion`: author, or OWNER/ADMIN only for WORKSPACE anchors.
- Body cap 20,000; quoted-text cap 4,000; default page 30; hard cap 100.

---

## 4. Publishing semantics

The P5-T01 contract is preserved:

- Only a user who may edit the output may publish it (`canPublishResearchOutput`).
- Publication is conditional `DRAFT → PUBLISHED`; `publishedAt` is set once.
- Repeat publication is an idempotent success and keeps the original `publishedAt`.
- Archived rows are rejected.
- Publication never changes `visibility` and never exposes PERSONAL content.
- Sharing remains a separate author-only D-02 action.

T5-3 additions:

- A real transition writes `AuditEvent(CONTENT_PUBLISHED)` with only `{reportId}` or `{findingId}`.
- WORKSPACE-visible publication also writes `Activity(CONTENT_PUBLISHED)` with the same id-only metadata.
- PERSONAL publication writes the audit row but **not** the shared Activity row.
- No event is written on idempotent repeat, authorization failure, archived content, or a lost conditional update.
- The update and event writes share one transaction; event failure rolls back the transition.

---

## 5. Migration details

New additive migration:

`packages/db/prisma/migrations/20261129190000_p5t03_discussions/migration.sql`

Contents:

- `ALTER TYPE "ActivityType"` adds `DISCUSSION_CREATED`, `DISCUSSION_UPDATED`, `DISCUSSION_DELETED`, `CONTENT_PUBLISHED`.
- `ALTER TYPE "AuditAction"` adds `CONTENT_PUBLISHED`.
- Creates `Discussion`, its indexes, composite FKs, checks and trigger.

No applied migration was edited. No existing table/column was altered. Existing P3 annotation/comment retention and P4 deliverable/dependency/assignment policies are untouched.

---

## 6. API changes

New Workspace-scoped routes:

```text
GET    /api/w/[workspaceId]/discussions?anchorType=REPORT|FINDING|TASK&anchorId=...&limit=...&cursor=...
POST   /api/w/[workspaceId]/discussions
GET    /api/w/[workspaceId]/discussions/[discussionId]
PATCH  /api/w/[workspaceId]/discussions/[discussionId]
DELETE /api/w/[workspaceId]/discussions/[discussionId]
```

- Every route uses `resolveApiWorkspace`; the route Workspace is authoritative.
- Bodies use strict Zod schemas (unknown fields rejected).
- Pagination is cursor-based and capped at 100.
- Errors are stable codes: `DISCUSSION_ANCHOR_NOT_FOUND`, `DISCUSSION_NOT_FOUND`, `DISCUSSION_PARENT_NOT_FOUND`, `DISCUSSION_PARENT_DELETED`, `DISCUSSION_PARENT_MISMATCH`, `DISCUSSION_CONFLICT`, `FORBIDDEN`, `INVALID_INPUT`.
- Existing report/finding publish routes are unchanged at the HTTP contract. Their service now writes the additive events described above.

---

## 7. UI changes

New reusable client component:

`apps/web/components/discussion-thread.tsx`

- Lazy-mounted from each report/finding card via a localized “Discussion” button.
- Loading, empty, error, retry and “load more” states.
- Create, reply, edit and delete flows; no optimistic mutation on failure.
- Tombstone rendering for deleted messages; replies remain visible.
- Markdown rendered through the existing safe `MarkdownBody`; no raw HTML.
- Bounded indentation derived from the loaded parent chain.
- Create/reply are hidden in archived workspaces.
- Worked into `research-outputs-panel.tsx` for Reading Reports and Research Findings.

Localization added under `discussion` in `en.json` and `zh.json`. Existing `researchOutputs.discussion` label added to both.

Task-anchored Discussion is fully supported by schema, service and API. The T5-3 UI surface is wired to reports/findings, matching the task’s stated scope; task-panel wiring is deferred.

---

## 8. Authorization and tenant isolation

- Reads and writes require an active Workspace membership; non-members get `404` from the resolver.
- Every Discussion operation resolves the anchor with the central visibility predicate before touching a row.
- `PERSONAL` reports/findings remain author-only. OWNER/ADMIN get no automatic access, including moderation.
- Former members cannot regain access: membership is resolved for the request, not inferred from a historical id.
- Cross-Workspace anchors are impossible at the database boundary via composite FKs; service validation also returns `404`.
- Replies must match the parent anchor; enforced by service and trigger.
- Historical author attribution survives author deletion via nullable `authorId` + immutable `authorNameSnapshot`; historical attribution never grants authorization.
- Archived anchors are not discussable (`404`), consistent with normal read behavior.

---

## 9. Activity and Audit integration

New stable types:

- Activity: `DISCUSSION_CREATED`, `DISCUSSION_UPDATED`, `DISCUSSION_DELETED`, `CONTENT_PUBLISHED`.
- Audit: `CONTENT_PUBLISHED`.

Rules:

- Discussion events are emitted only for WORKSPACE-visible anchors. PERSONAL-anchored discussion mutations emit nothing shared.
- Event metadata is id-only: `{discussionId, anchorType, anchorId, parentId?}`. No body, quote, title or content is stored.
- Publish metadata is `{reportId}` or `{findingId}` only.
- Creation/update/delete and their Activity row are transactional.
- Publish transition and its Audit/Activity rows are transactional.
- Failed or repeated operations do not create duplicate events.
- Existing `CONTENT_SHARED` Activity/Audit behavior is unchanged.

---

## 10. Test results

### P5-T03 targeted suites

| Suite | Result |
|---|---|
| `packages/core/tests/discussions.test.ts` | **4 passed** |
| `apps/web/lib/discussions.db.test.ts` (real PostgreSQL) | **7 passed** |
| `apps/web/lib/discussion-ui.test.ts` | **3 passed** |
| `apps/web/components/discussion-thread.test.tsx` | **2 passed** |
| `apps/web/app/api/w/[workspaceId]/discussions/route.test.ts` | **5 passed** |
| `apps/web/app/api/w/[workspaceId]/discussions/[discussionId]/route.test.ts` | **3 passed** |
| `apps/web/app/messages.test.ts` (parity, unchanged assertions) | **6 passed** |

P5-T03 database coverage includes: shared-anchor participation, task anchors, reply threading, anchor mismatch, cross-Workspace anchor rejection, PERSONAL author-only reads/writes, no shared Activity for personal anchors, author edit and WORKSPACE moderation, tombstone retention of replies, deleted-parent rejection, deterministic pagination, publication event idempotency, unauthorized publication with no event, personal publication audit-only, finding publication, trigger rejection of anchor mismatch/missing anchor, and author-deletion attribution.

### Full Vitest suite

Command used with all P4/P5 database gates pointed at `paper_viewer_p4t08_test`, including `P5_T03_TEST_DATABASE_URL`:

| Package | Result |
|---|---|
| `packages/core` | **14 files, 105 passed** |
| `packages/storage` | **2 files, 2 passed** |
| `packages/db` | **9 files, 37 passed; 7 files / 87 tests skipped** |
| `apps/web` | **110 files, 990 passed; 3 files / 38 tests skipped** |
| **Full suite** | **1134 passed, 125 skipped, 0 failed** |

### Playwright

| Spec | Result |
|---|---|
| `tests/research-outputs.spec.ts` (includes new Discussion create/reply/read) | **4 passed** |
| `tests/research-tasks.spec.ts` (P4 regression) | **4 passed** |
| `tests/research-task-board.spec.ts` (P4 regression) | **4 passed** |
| **Total** | **12 passed, 0 failed, 0 skipped** |

### Static / database checks

| Check | Result |
|---|---|
| `pnpm -r lint` | **4 packages, 0 errors** |
| `pnpm -r build` | **succeeded**, 50 static pages |
| `prisma migrate status` | **45 migrations, database up to date** |
| `prisma migrate diff` | **No difference detected** |
| `git diff --check` | **clean** |

---

## 11. Skipped tests and reasons

- **125 unit/integration tests skipped** because their pre-existing P1/P3 database/environment gates were not enabled. They are not counted as passing.
- **Full Playwright suite not run.** Only the research-output and P4 task specs above ran; unrelated PDF/annotation suites were excluded.
- All P4/P5 database suites used in this run were executed, not skipped.

---

## 12. Known limitations and deferred functionality

1. **No Citation model or citation attachment.** The Phase 4 RAG/chunk substrate is absent.
2. **No AI-answer → finding/discussion publishing.** It requires the missing Conversation/Citation substrate and is deferred to the later Phase 4/5 integration; no fake path was added.
3. **No task-panel Discussion UI.** Task anchors are fully supported by schema/service/API; UI wiring is deferred.
4. **No reactions, pinning, resolution, unread counts, notifications, presence, mentions or moderation queue.** None is in the approved T5-3 acceptance criteria.
5. **No hard delete or restore.** Discussion deletion is an irreversible tombstone; no restore route exists.
6. **No unshare.** D-02d remains deferred.
7. **No FindingRelation graph API/UI.** It remains schema-only, untouched by this task.
8. **Publication events are id-only.** They intentionally do not carry content or titles.

---

## 13. Files created and modified (P5-T03 delta)

Created:

```text
packages/db/prisma/migrations/20261129190000_p5t03_discussions/migration.sql
packages/core/src/discussions.ts
packages/core/tests/discussions.test.ts

apps/web/lib/discussions.ts
apps/web/lib/discussions.db.test.ts
apps/web/lib/discussion-ui.ts
apps/web/lib/discussion-ui.test.ts
apps/web/components/discussion-thread.tsx
apps/web/components/discussion-thread.test.tsx
apps/web/app/api/w/[workspaceId]/discussions/route.ts
apps/web/app/api/w/[workspaceId]/discussions/route.test.ts
apps/web/app/api/w/[workspaceId]/discussions/[discussionId]/route.ts
apps/web/app/api/w/[workspaceId]/discussions/[discussionId]/route.test.ts

docs/architecture/P5-T03-IMPLEMENTATION-REPORT.md
```

Modified:

```text
packages/db/prisma/schema.prisma
packages/core/package.json
apps/web/lib/research-outputs.ts
apps/web/lib/background/activities.ts
apps/web/app/api/activities/route.ts
apps/web/components/research-outputs-panel.tsx
apps/web/messages/en.json
apps/web/messages/zh.json
apps/web/tests/research-outputs.spec.ts
docs/architecture/IMPLEMENTATION_PLAN.md
docs/architecture/DEVELOPMENT_ROADMAP.md
docs/architecture/DATA_MODEL.md
```

No historical implementation report was modified.

---

## 14. Git state at completion

- Branch: `feat/llm-api-key-encryption`
- HEAD: `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd` (unchanged; no commit)
- Staged files: **none**
- All P3-T07-2, P4-T01–T08, P5-T01, P5-T02 and P5-T03 work remains in the working tree.
- No `git add`, commit, push, reset, clean, stash, rebase or destructive checkout was performed.

---

## 15. Recommended next task

**T5-4 — permissions/audit** is next in the authoritative order. It should extend the permission/audit review around the now-implemented discussion and publication events, not re-open T5-3 semantics. AI-answer publishing and citation attachment remain blocked on the Phase 4 substrate.
