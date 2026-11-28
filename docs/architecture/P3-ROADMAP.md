# P3 — Proposed Roadmap and Task Breakdown

**Status:** Plan updated 2026-11-28: four D-15 sub-decisions approved; P3-T06 `COMPLETE WITH DOCUMENTED LIMITATIONS` (§2/§4 and `P3-T06-IMPLEMENTATION-REPORT.md` §14); P3-T07 `COMPLETE WITH DOCUMENTED LIMITATIONS` after verified implementation (`P3-T07-IMPLEMENTATION-REPORT.md` §13). T08–T11 and G01–G03 remain blocked/deferred.
**Date:** 2026-11-26 (T06 decision gate resolved 2026-11-28)
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`
**Phase:** P3 — Collaboration & Research Contributions (official name per R-01, 2026-11-26).

> **Authorization status.** R-01, R-05, D-15 (hybrid), D-15.1, D-02d (keep deferred), and the D-11 retain-and-archive product policy are `APPROVED`. D-15.2, D-15.3, D-15.4, and D-15.6 were approved on 2026-11-28 (`P3-PRODUCT-DECISIONS.md` §2.7). P3-T01–P3-T05 are complete; **P3-T06 is `COMPLETE WITH DOCUMENTED LIMITATIONS`** (§2 T06; `P3-T06-IMPLEMENTATION-REPORT.md` §14). **P3-T07 is `COMPLETE WITH DOCUMENTED LIMITATIONS`** after verified implementation (`P3-T07-IMPLEMENTATION-REPORT.md` §13). The Product Owner clarified that R-06, D-11 technical/legal details, D-15.5 and G01–G03 do not independently block T07 (`P3-PRODUCT-DECISIONS.md` §8, Decisions A–D); those deferred decisions are not approved by that clarification. P3-T08–P3-T11 remain `BLOCKED` on R-06 / D-11 details / closure; G01–G03 remain `NEEDS PRODUCT OWNER APPROVAL`. G04 must not be implemented. Recommendations are not approvals.

Related: `P3-ARCHITECTURE-RECONCILIATION.md`, `P3-PRODUCT-DECISIONS.md`, `P3-DOMAIN-MODEL.md`.

---

## 1. Planning rules

1. One task = one independently implementable and testable unit. No task bundles unrelated features.
2. Every task is additive and preserves existing behavior unless explicitly stated.
3. Every route resolves workspace context server-side and returns `404` for non-members.
4. Every new list endpoint has cursor pagination and an explicit `limit` cap.
5. Every mutation emits `Activity`/`AuditEvent` where the task says so, with sanitized metadata.
6. Tests ship with the task; the full suite must stay green.
7. No task edits an applied migration.
8. No task introduces `KnowledgeNode`, `Project`, `ResearchArea`, `Discussion`, `KnowledgeRelation`, or a `Contribution` table. `Topic` (P2) remains the authoritative hierarchy and classification substrate.
9. Tasks must not depend on unapproved future work except where explicitly marked.

### 1.1 Dependency graph

```
P3-T01 (visibility schema)
   ├── P3-T02 (read enforcement) ── P3-T03 (moderation narrowing)
   ├── P3-T04 (activity emission)
   │        └── P3-T05 (share)
   │                 └── P3-T06 (contribution read model) ── P3-T07 (UI)
   └── P3-T08 (attribution snapshot)
            └── P3-T09 (departure workflow)         [D-11 policy approved; R-06/details gate]

P3-T02 + P3-T04 + P3-T06 ── P3-T10 (visibility propagation audit)
all tasks ── P3-T11 (closure)
```

Critical path: `T01 → T02 → T04 → T05 → T06 → T07 → T11`.

Parallelizable: `T03` after `T02`; `T08` after `T01`; `T10` after `T06`.

---

## 2. Core tasks

### P3-T01 — Visibility and sharing schema foundation

1. **Objective.** Add the physical `PERSONAL`/`WORKSPACE` model and share metadata without changing any runtime behavior.
2. **Functional scope.** New `Visibility` enum; `Annotation.visibility` (default `WORKSPACE`) and `sharedAt`; indexes for visibility-filtered reads; additive migration; backfill existing annotations as `WORKSPACE` with `sharedAt = NULL`. Define the comment-inheritance rule in code comments/documentation only. **No `sharedById` in T01:** the share actor is recorded by `AuditEvent`; any user-FK addition is a separate R-06 decision, not part of this task.
3. **Explicit exclusions.** No read filtering, no share endpoint, no unshare, no activity emission, no moderation change, no `Note`/`Finding`, no author-snapshot work, no UI, no cookie change.
4. **Dependencies.** None beyond the approved D-02 model. Does not require D-15 or D-11 detail.
5. **Expected schema changes.** Additive enum + `visibility` (default) + nullable `sharedAt`; indexes `(workspaceId, visibility, authorId)` and `(workspaceId, paperId, visibility)`. **No new user FK; no FK action changes; no author-snapshot columns.**
6. **Backend/API changes.** Prisma schema + migration only; regenerate client. No route behavior change.
7. **Frontend/UI changes.** None; generated types may be picked up by existing components without behavior change.
8. **Authorization requirements.** No new authorization yet. Explicitly document that the new columns are not consulted until P3-T02, so no endpoint may assume filtering exists.
9. **Testing requirements.** Migration applies to a fresh disposable DB and to a DB seeded with existing annotations/comments; default and backfill produce `WORKSPACE`; `prisma migrate diff` empty; existing suite green; a static test asserts no route reads `visibility` before T02.
10. **Acceptance criteria.** Every existing annotation is `WORKSPACE`; no API/UI behavior changes; no data loss; schema drift zero; migration is re-runnable/idempotent.
11. **Completion definition.** Migration merged into the working tree, applied to test DBs, tests green, and a short implementation note records the backfill and the unimplemented state of filtering.

**Status:** `READY — INITIAL SCOPE` (approved R-01/R-05/D-02; not started).

---

### P3-T02 — Server-side visibility read enforcement

1. **Objective.** Make `PERSONAL` content author-only for reads, enforced in SQL, and make comments inherit thread visibility.
2. **Functional scope.** Central read predicates/helpers; annotation list/detail queries filter `(visibility = WORKSPACE OR authorId = ctx.userId)`; comment queries derive effective visibility from the annotation, default `WORKSPACE` for paper-level threads, and hide personal threads from non-authors; counts/aggregates and paper-page server data use the same filters; the `paper_viewer_view` cookie becomes UI-only and cannot hide or reveal content.
3. **Explicit exclusions.** No share endpoint, no moderation changes, no activity, no `Note`/`Finding`, no unshare, no author snapshots, no UI redesign.
4. **Dependencies.** P3-T01; D-02a/D-02b/D-02e approved.
5. **Expected schema changes.** None.
6. **Backend/API changes.** Core predicate module; shared Prisma `where` builder; annotation GET routes; comment GET routes; paper page server queries; any endpoint returning annotations/comments (including counts).
7. **Frontend/UI changes.** Minimal: components must tolerate hidden threads; no badge/share control yet (P3-T07). Remove any assumption that the cookie is a security boundary.
8. **Authorization requirements.** Active member only; another member's `PERSONAL` annotation/comment/thread returns `404` (not `403`); OWNER/ADMIN get no override; archived workspace reads allowed; cross-workspace `404`.
9. **Testing requirements.** Visibility matrix (author, member, admin, owner, non-member); direct GET and list; comment thread inheritance; paper-level comment default; cookie-lens cannot reveal personal content; cross-workspace isolation; static/repository test that every contribution read uses the central helper.
10. **Acceptance criteria.** No read path returns another member's `PERSONAL` content; an author sees their own; WORKSPACE behavior is unchanged; no post-fetch-only filtering remains; tests prove SQL-level scoping.
11. **Completion definition.** Helpers and routes updated, matrix tests green, and a route inventory documents every contribution read path.

**Status:** `READY — INITIAL SCOPE` (approved D-02a/b/e; not started).

---

### P3-T03 — Moderation narrowing for PERSONAL content

1. **Objective.** Ensure OWNER/ADMIN can moderate only `WORKSPACE` content and cannot read, edit, or delete another member's `PERSONAL` content.
2. **Functional scope.** Narrow `canDeleteAnnotation`/`canModifyComment` (or successors) to accept visibility; route handlers load the artifact's visibility and effective thread visibility; author-only edit remains; delete of `PERSONAL` by anyone else is `404`; moderation of `WORKSPACE` is unchanged.
3. **Explicit exclusions.** No new moderation features, no admin override, no audit of moderation beyond existing behavior, no share, no activity, no UI redesign.
4. **Dependencies.** P3-T01, P3-T02.
5. **Expected schema changes.** None.
6. **Backend/API changes.** `packages/core` predicates; annotation PATCH/DELETE; comment PATCH/DELETE; any route using the old predicates.
7. **Frontend/UI changes.** Hide moderation controls for personal content not owned by the viewer (minimal gating; full UI in T07).
8. **Authorization requirements.** Author can edit/delete own personal; OWNER/ADMIN can moderate WORKSPACE; OWNER/ADMIN `404` on personal; no privilege escalation via direct id.
9. **Testing requirements.** Unit tests for predicates; route tests for owner/admin/member/author/non-member; personal vs workspace matrix; regression that existing workspace moderation still works.
10. **Acceptance criteria.** No role can read or moderate another's `PERSONAL` content; moderation of `WORKSPACE` is unchanged; no route bypasses the predicate.
11. **Completion definition.** Predicates and routes updated; matrix tests green; P0 §5 row 2 acceptance criterion explicitly covered.

**Status:** `READY — INITIAL SCOPE` (depends T02; not started).

---

### P3-T04 — Contribution activity emission

1. **Objective.** Emit `Activity` for every `WORKSPACE`-visible contribution mutation, never for `PERSONAL` content, with sanitized metadata.
2. **Functional scope.** Add `ActivityType` values `ANNOTATION_CREATED`, `ANNOTATION_UPDATED`, `ANNOTATION_DELETED`, `COMMENT_CREATED`, `COMMENT_UPDATED`, `COMMENT_DELETED`, `CONTENT_SHARED`; emit on successful mutations in the same transaction where possible; include resource ids and minimal labels only; no event for personal create/update/delete; emit on deletion of WORKSPACE artifacts.
3. **Explicit exclusions.** No backfill of historical fake events; no share endpoint (T05); no audit changes beyond T05; no `Note`/`Finding`; no notifications; no feed UI redesign.
4. **Dependencies.** P3-T01; D-08 approved.
5. **Expected schema changes.** Additive enum values only.
6. **Backend/API changes.** `recordActivity` call sites in annotation/comment POST/PATCH/DELETE routes; transaction handling; metadata builder.
7. **Frontend/UI changes.** None; the existing activity feed may display new types (copy may be added in T07).
8. **Authorization requirements.** Only after authorization and successful mutation; non-members/unauthorized attempts emit nothing; personal mutations emit nothing.
9. **Testing requirements.** Emission per mutation; no emission for personal; no emission on failed/rolled-back mutation; sanitized metadata (no body/quoted text/paths); resource ids correct; existing task/embedding activity unchanged.
10. **Acceptance criteria.** The feed reflects workspace contributions; personal content never appears; metadata passes the sanitizer/denylist; no duplicate events on retry.
11. **Completion definition.** Enum + call sites + tests; documented event catalog; no content leakage.

**Status:** `READY — INITIAL SCOPE` (D-08 approved; does not emit reading activity, so D-15.3 does not block it; not started).

---

### P3-T05 — Explicit one-way share (`PERSONAL → WORKSPACE`)

1. **Objective.** Let an author explicitly share a personal annotation (and its thread) with the workspace, audited and idempotent.
2. **Functional scope.** New share endpoint; author-only; sets `visibility = WORKSPACE` and `sharedAt = now()`; makes the annotation's comment thread workspace-visible; emits `AuditEvent(CONTENT_SHARED)` and `Activity(CONTENT_SHARED)` (the audit row carries the actor); repeated share is idempotent (no duplicate audit/activity); no unshare.
3. **Explicit exclusions.** No `WORKSPACE → PERSONAL`; no bulk share; no share of another member's content; no `Note`/`Finding` share (gated); no notification/email; no UI (T07).
4. **Dependencies.** P3-T01, P3-T02, P3-T03, P3-T04; D-02c/D-08 approved.
5. **Expected schema changes.** None (fields added in T01; enum in T04). No new user FK.
6. **Backend/API changes.** Workspace-scoped share route (e.g. `POST /api/w/[workspaceId]/papers/[paperId]/annotations/[annotationId]/share`); load-and-check ownership; transaction; audit + activity emission.
7. **Frontend/UI changes.** None in this task; T07 adds the control.
8. **Authorization requirements.** Author only; member of the workspace; non-author (including OWNER/ADMIN) `404`; already-shared returns success without duplicate events; archived workspace `403`.
9. **Testing requirements.** Author success; non-author/no-member denial; idempotency; audit row with `CONTENT_SHARED` and content-free metadata; activity row; thread visibility flips; no unshare path exists; transaction rollback leaves visibility unchanged.
10. **Acceptance criteria.** A personal annotation becomes workspace-visible only by author action; the event is auditable; comments become visible with it; repeated calls are safe.
11. **Completion definition.** Endpoint + tests + audit/activity evidence; D-02c acceptance criterion explicitly covered.

**Status:** `READY — INITIAL SCOPE` (D-02c approved; D-02d keep-deferred approved; one-way only; not started).

---

### P3-T06 — Contribution read model and API

1. **Objective.** Provide a read-only, visibility-filtered listing of member contributions across artifacts, with paper/topic/member/type filters and cursor pagination.
2. **Functional scope.** New `GET /api/w/[workspaceId]/contributions`; derives items from the artifact types **approved** under D-15.2 (workspace-visible annotations and workspace-visible top-level comments only) and `Note`/`Finding` only if separately approved under G01/G02 plus a D-15.2 amendment; returns author attribution, visibility, paper, topic ids, reply count, deep link; supports `paperId`, `topicId` (topic + active descendants), `memberId`, `type`, `cursor`, `limit` (cap 100); `PERSONAL` items only for the author; no stored table. Reply aggregation follows approved D-15.6; retention follows approved D-15.4. Reading interactions are excluded by approved D-15.3.
3. **Explicit exclusions.** No writes; no materialized `Contribution` table; no graph relations; no direct topic-anchored contributions (G03); no Activity-only reconstruction; no export; no reading-state or reading-activity data; no reply rows, Notes, Findings, Reading Reports, saved-paper interactions, or system/AI-derived artifacts as contributions.
4. **Dependencies.** P3-T02, P3-T04; D-15/D-15.1 **approved**; **D-15.2 / D-15.4 / D-15.6 / D-15.3 `APPROVED` 2026-11-28** (decision gate resolved; `P3-PRODUCT-DECISIONS.md` §2.7).
5. **Expected schema changes.** None.
6. **Backend/API changes.** Query module (UNION over artifact tables), visibility predicate reuse, topic-subtree resolution, cursor encoding, stable ordering, counts.
7. **Frontend/UI changes.** None; T07 consumes the API.
8. **Authorization requirements.** Active member; cross-workspace `404`; personal only for author; no existence leak; archived workspace read-only; topic filter respects archived topics.
9. **Testing requirements.** Visibility matrix; topic subtree; member filter; type filter; pagination/cursor stability; empty states; cross-workspace; personal author vs other member; no duplicate items; performance sanity at target data size.
10. **Acceptance criteria.** The listing matches visible artifacts and never leaks personal content; topic filtering uses the P2 subtree; pagination is stable; no contribution table exists.
11. **Completion definition.** API + query module + tests; documented response contract; D-15 acceptance evidence.

**Status:** `COMPLETE WITH DOCUMENTED LIMITATIONS` (2026-11-28). All 11 acceptance criteria remain satisfied; the combined `paperId + topicId` defect was fixed under T06 and covered by unit + real-PostgreSQL regression tests (`P3-T06-COMBINED-FILTER-FIX-REPORT.md`). Verification: 59 targeted tests, 944 passed / 104 skipped / 0 failed full regression, 10/10 static visibility guards, clean typecheck/lint/build. The seven limitations in `P3-T06-IMPLEMENTATION-REPORT.md` §10 are retained verbatim. This completion record is authorized by `P3-PRODUCT-DECISIONS.md` §8 Decision A.

---

### P3-T07 — Contribution and sharing UI

1. **Objective.** Surface personal/shared state, the share action, and contribution history in the product UI.
2. **Functional scope.** Personal/workspace badges on annotations and comments; share control for the author of a personal annotation; contribution panel/page with filters (paper/topic/member/type) and deep links; empty/loading/error states; en/zh copy; view-mode copy clarified as a lens, not a permission.
3. **Explicit exclusions.** No unshare; no note/finding editors (gated); no graph; no SSE/presence (roadmap Phase 8); no redesign of the PDF reader.
4. **Dependencies.** P3-T05, P3-T06.
5. **Expected schema changes.** None.
6. **Backend/API changes.** Consume existing endpoints only; no new mutation surface beyond share.
7. **Frontend/UI changes.** `annotation-sidebar`/`comment-panel` badges and author share control; contribution history route/panel; filter controls; i18n keys.
8. **Authorization requirements.** UI hides actions the server would deny; server remains authoritative; personal content never rendered to non-authors.
9. **Testing requirements.** Playwright: author creates personal → teammate cannot see → author shares → teammate sees; contribution filter by member/topic; moderation controls hidden for personal; keyboard/accessibility basics; i18n keys present.
10. **Acceptance criteria.** The share flow works end-to-end; personal content stays hidden until shared; contribution history is usable; no unauthorized control is exposed.
11. **Completion definition.** UI + Playwright flows + copy; no server contract changes.

**Status:** `COMPLETE WITH DOCUMENTED LIMITATIONS` (2026-11-28). Dependencies: P3-T05 (`COMPLETE`) and P3-T06 (`COMPLETE WITH DOCUMENTED LIMITATIONS`) were satisfied; explicit Product Owner authorization is recorded in `P3-PRODUCT-DECISIONS.md` §8 (Decisions A–D). All acceptance criteria were verified: 59 targeted T06 tests, 18 new T07 unit/component tests, 6/6 T07 Playwright tests, 10/10 static guards, 962 passed / 104 skipped / 0 failed full regression, clean typecheck/lint and build (`P3-T07-IMPLEMENTATION-REPORT.md` §13). Limitations in §11 are retained. R-06, D-11 technical/legal details, D-15.5 and G01–G03 remain future dependencies owned by later tasks; T07 invented no solutions and added no schema, migration, backend endpoint or unauthorized behavior.

---

### P3-T08 — Author attribution snapshots and non-cascading retention

1. **Objective.** Preserve authorship and attribution when a user is deleted, per approved D-08/D-11, without deleting contributions.
2. **Functional scope.** Add `authorNameSnapshot` to `Annotation`/`Comment` and `actorNameSnapshot` to `Activity`; backfill from `User.name` with the R-06 fallback policy (name-only; `"Former member"`; never email); make author/actor FKs nullable and `SetNull`; serializers/display fall back to the snapshot; routes handle null author ids (no author-only actions for a departed user).
3. **Explicit exclusions.** No membership departure workflow (T09); no anonymization policy; no deletion of content; no account-deletion feature changes beyond the FK behavior; no legal-erasure workflow.
4. **Dependencies.** P3-T01; D-11 principle approved; **R-06 identity-snapshot policy `NEEDS PRODUCT OWNER APPROVAL`** (`DECISION-GATED`).
5. **Expected schema changes.** Nullable columns + snapshots + FK action changes on `Annotation.author`, `Comment.author`, `Activity.actor`; backfill; no row deletion.
6. **Backend/API changes.** Serializers include `{ id, name, snapshot }`; null-safe authorization; display helpers; no new routes.
7. **Frontend/UI changes.** Display snapshot name when the user is gone; no "unknown author" blank states.
8. **Authorization requirements.** Departed author cannot act; content readable per visibility; OWNER/ADMIN moderation only for WORKSPACE; no impersonation; non-member `404`.
9. **Testing requirements.** Delete a user in a disposable DB → annotation/comment/activity survive with snapshot; null-author rendering; no cascade; authorization after deletion; existing suites green; migration rehearsal.
10. **Acceptance criteria.** No contribution is deleted when a user is removed; attribution is still displayed; no route crashes on null author; D-11 principle satisfied at the schema level.
11. **Completion definition.** Migration + backfill + serializers + tests; documented behavior for deleted users; audit/attribution note.

**Status:** `BLOCKED — R-06 policy approval pending` (`P3-DECISION-RATIFICATION-REPORT.md` §4). Do not start.

---

### P3-T09 — Membership departure and personal-content disposition

1. **Objective.** Define and implement what happens to a departing member's contributions, especially `PERSONAL` content, without losing history.
2. **Functional scope.** On leave/removal: retain `WORKSPACE` artifacts with attribution; **retain and archive** the member's `PERSONAL` artifacts; **do not transfer or reassign ownership**; revoke Workspace access immediately (including stale sessions and previously issued authorization); emit `AuditEvent(MEMBER_LEFT`/`MEMBER_REMOVED)`; never cascade-delete contributions. The product policy is approved; the archival representation/retrieval and administrator-visibility details are not.
3. **Explicit exclusions.** No account deletion policy change (D-01c); no legal-erasure workflow; no unshare; no transfer/reassignment of personal content; no transfer of `WORKSPACE` authorship; no bulk export; no speculative archival schema.
4. **Dependencies.** P3-T08; **D-11 product policy approved (2026-11-26)**; **blocked by R-06 (snapshot/FK) and the unresolved D-11 technical/legal details** (archival representation/retrieval, admin visibility, legal erasure) — `DECISION-GATED`.
5. **Expected schema changes.** **None approved in this document.** The exact archival representation is unresolved; an `archivedAt`-style field, a separate archive table, or another mechanism must be selected before T09. No destructive change.
6. **Backend/API changes.** Member removal/leave routes; transaction; personal-content archival; audit emission; access revocation checks.
7. **Frontend/UI changes.** Departure confirmation copy explaining retention/archival; member list state; no new admin console.
8. **Authorization requirements.** OWNER removes; member leaves; last active OWNER protected (D-01a); only the target membership is affected; no access to another workspace; archived personal content is not exposed by default (admin visibility unresolved).
9. **Testing requirements.** Leave/removal matrix; personal content archived, not deleted or reassigned; workspace content retained; audit rows; immediate access loss including stale sessions; last-owner protection regression; cross-workspace isolation.
10. **Acceptance criteria.** Departure never deletes or reassigns contributions; personal content is retained and archived; attribution is preserved; audit is complete; access is revoked immediately.
11. **Completion definition.** Policy implemented after the archival representation/admin-visibility details and R-06 are approved; tests green; runbook/copy documented.

**Status:** `BLOCKED — D-11 product policy approved; R-06 and archival/technical/legal details pending`. Do not start.

---

### P3-T10 — Visibility propagation and leak-regression audit

1. **Objective.** Prove that no background job, cache, aggregate, export, or secondary read path leaks `PERSONAL` content, and lock the guarantee with tests.
2. **Functional scope.** Audit digest, notifications, search, counts, chat context assembly, activity feed, contribution API, and any export; ensure every contribution read uses the central visibility helper; add a repository test/static guard that enumerates contribution routes and fails if the predicate is missing; document cache rules (`private, no-store`).
3. **Explicit exclusions.** No new feature; no schema change; no performance optimization; no graph/RAG work.
4. **Dependencies.** P3-T02, P3-T04, P3-T06.
5. **Expected schema changes.** None.
6. **Backend/API changes.** Refactor any remaining bespoke read path to the helper; add guards; no contract change.
7. **Frontend/UI changes.** None.
8. **Authorization requirements.** Same as T02; specifically no background/system path may bypass visibility.
9. **Testing requirements.** Leak matrix across jobs/search/counts/chat; static route inventory; cache-header assertions; cross-workspace; archived workspace.
10. **Acceptance criteria.** No identified path leaks personal content; the guard fails when a new unguarded contribution route is added; all tests green.
11. **Completion definition.** Audit report, guard test, and documented list of covered paths.

**Status:** `BLOCKED — depends on P3-T06`. T06's decision gate is resolved, but this task is out of scope and must not be started.

---

### P3-T11 — P3 closure

1. **Objective.** Close P3 with evidence, documentation, and a clean regression baseline.
2. **Functional scope.** Full unit/integration/E2E run; migration rehearsal on a disposable DB; drift check; update `DATA_MODEL.md` with a P3 implementation amendment; update P3 docs status; write `P3-CLOSURE-REPORT.md`; record operator limitations.
3. **Explicit exclusions.** No new feature; no destructive migration; no historical decision rewrite; no commit/push unless separately instructed.
4. **Dependencies.** P3-T01…T10 (and any approved gated tasks).
5. **Expected schema changes.** None beyond tasks; verify the migration chain.
6. **Backend/API changes.** None.
7. **Frontend/UI changes.** None.
8. **Authorization requirements.** Re-run the full authorization matrix; no weakening.
9. **Testing requirements.** Full suite, lint, typecheck, E2E (or documented environment failures), fresh-DB migration, idempotent re-apply, zero drift.
10. **Acceptance criteria.** All P3 acceptance criteria evidenced; no unresolved critical leak; known limitations documented; docs match behavior.
11. **Completion definition.** `P3-CLOSURE-REPORT.md` published, docs updated, regression evidence recorded.

**Status:** `BLOCKED — closure only after the approved scope is implemented`; full P3 requires R-02, R-06, and D-15.2–D-15.6. Do not start.

---

## 3. Decision-gated tasks (not authorized)

These are not part of core P3. Each is listed to prevent silent scope creep and to make the dependency explicit. They must not start until the named decision is approved.

### P3-G01 — `Note` entity (D-15.2 / G01)

1. **Objective.** Add human-authored research notes with visibility and attribution.
2. **Functional scope.** Workspace-scoped `Note` anchored to a paper and/or topic; `visibility`, `sharedAt`, author snapshot; CRUD; activity; contribution listing integration.
3. **Explicit exclusions.** No `Finding`; no graph; no rich-text beyond existing Markdown renderer; no direct topic-only note until G03.
4. **Dependencies.** P3-T01/T02/T04/T06/T07; Product Owner approval of G01 and D-15.2.
5. **Expected schema changes.** New `Note` table with composite FK to `WorkspacePaper`, optional `Topic` FK, visibility, snapshots.
6. **Backend/API changes.** `/api/w/[workspaceId]/notes` CRUD; visibility filters; activity.
7. **Frontend/UI changes.** Note editor/panel; badges; share action.
8. **Authorization requirements.** Read per visibility; edit author-only; delete author / WORKSPACE moderation.
9. **Testing requirements.** Visibility matrix; CRUD; share; attribution; topic filter.
10. **Acceptance criteria.** Notes behave like annotations for visibility/attribution and appear in contribution listings.
11. **Completion definition.** Implemented only after approval; otherwise no work.

**Status:** `NEEDS PRODUCT OWNER APPROVAL`.

### P3-G02 — `Finding` entity (D-15.2 / G02)

1. **Objective.** Add recorded research findings with attribution, visibility, and AI-assisted labeling.
2. **Functional scope.** Workspace-scoped `Finding` anchored to paper/topic; `statement`, `detail`, `visibility`, `provenance HUMAN|AI_ASSISTED`, status; CRUD; activity; contribution listing; no graph edges.
3. **Explicit exclusions.** No `FindingRelation`/`KnowledgeRelation`; no graph traversal; no AI extraction pipeline; no Workspace AI.
4. **Dependencies.** P3-T01/T02/T04/T06/T07; G02 approval.
5. **Expected schema changes.** New `Finding` table.
6. **Backend/API changes.** `/api/w/[workspaceId]/findings` CRUD; visibility; provenance label.
7. **Frontend/UI changes.** Finding card/editor; AI-assisted label; share.
8. **Authorization requirements.** Read per visibility; edit author-only; delete/moderation for WORKSPACE.
9. **Testing requirements.** Visibility, provenance display, CRUD, share, topic filter.
10. **Acceptance criteria.** Findings are attributable, shareable, and never presented as graph relations.
11. **Completion definition.** Implemented only after approval.

**Status:** `NEEDS PRODUCT OWNER APPROVAL`.

### P3-G03 — Direct topic-anchored contributions (D-15.5)

1. **Objective.** Allow notes/findings to attach directly to a `Topic` without a paper.
2. **Functional scope.** Topic FK anchor, visibility, topic-scoped listing.
3. **Explicit exclusions.** No contribution-topic table for paper-anchored artifacts; no graph edges.
4. **Dependencies.** G01/G02 + P3-T06; D-15.5 approval.
5. **Expected schema changes.** Optional `topicId` anchor + composite FK; anchor CHECK.
6. **Backend/API changes.** Topic-scoped contribution queries and CRUD anchors.
7. **Frontend/UI changes.** Topic note/finding entry points.
8. **Authorization requirements.** Same visibility rules; topic workspace scope.
9. **Testing requirements.** Anchor integrity; visibility; topic subtree.
10. **Acceptance criteria.** Direct topic contributions never duplicate paper-level classification.
11. **Completion definition.** Only after approval.

**Status:** `NEEDS PRODUCT OWNER APPROVAL`.

### P3-G04 — Unshare reversal (D-02d — do not implement)

1. **Objective.** Design/implement `WORKSPACE → PERSONAL` only after a future Product Owner decision explicitly reverses the 2026-11-26 keep-deferred decision.
2. **Functional scope.** Author-only unshare; dependent-reference analysis (comments/replies, tasks, future relations, notifications); audit event; contribution listing update.
3. **Explicit exclusions.** No unshare of others' content; no admin override; no history erasure.
4. **Dependencies.** A future approval reversing D-02d (R-04); P3-T05/T06; D-11 detail (departed authors).
5. **Expected schema changes.** Possibly `unsharedAt`/`unsharedById`; no destructive change.
6. **Backend/API changes.** Unshare endpoint + reference-invalidation policy.
7. **Frontend/UI changes.** Unshare control + confirmation copy explaining consequences.
8. **Authorization requirements.** Author only; still-active author; no impersonation of departed authors.
9. **Testing requirements.** Reference-invalidation matrix; comment-thread consequences; audit; idempotency; no leak.
10. **Acceptance criteria.** Unshare behavior matches the approved policy exactly; no orphaned or misleading references.
11. **Completion definition.** Only after a written policy approval that reverses the keep-deferred decision.

**Status:** `APPROVED: KEEP DEFERRED` (2026-11-26). **Do not implement.** No speculative `WORKSPACE → PERSONAL` behavior may be introduced in initial P3.

---

## 4. Implementation status and waves

**Authorized scope: P3-T01–P3-T07.** T01–T05 depend on the 2026-11-26 approvals; T06 was authorized by the D-15.2/D-15.3/D-15.4/D-15.6 approvals of 2026-11-28 and is now `COMPLETE WITH DOCUMENTED LIMITATIONS`. T07 is `COMPLETE WITH DOCUMENTED LIMITATIONS` (2026-11-28; authorized by `P3-PRODUCT-DECISIONS.md` §8) because T05 and T06 are satisfied and the R-06/D-11-details/D-15.5/G01–G03 items are future dependencies that do not independently block it. The D-11 product policy is approved but does not unblock T08/T09, which depend on R-06 and unresolved archival/technical details.

| Wave | Tasks | Status | Required decisions |
|---|---|---|---|
| Wave 1 | P3-T01 → T02 → T03 | `COMPLETE` | R-01, R-05, D-02a/b/e — **approved** |
| Wave 2 | P3-T04 → T05 | `COMPLETE` | D-08, D-02c, D-02d keep-deferred — **approved**; T04 does not emit reading activity, so D-15.3 does not block it |
| Wave 3 | P3-T06 | `COMPLETE WITH DOCUMENTED LIMITATIONS` | D-15.2, D-15.4, D-15.6, D-15.3 — **approved 2026-11-28**; combined-filter defect fixed under T06 |
| Wave 3b | P3-T07 | `COMPLETE WITH DOCUMENTED LIMITATIONS` | T05 + T06 complete; PO authorization `P3-PRODUCT-DECISIONS.md` §8; verification in `P3-T07-IMPLEMENTATION-REPORT.md` §13; R-06 / D-11 details / D-15.5 / G01–G03 remain future dependencies only |
| Wave 4 | P3-T08 | `BLOCKED` | R-06 — **pending** |
| Wave 5 | P3-T09 | `BLOCKED` | D-11 policy **approved**; R-06 + archival representation/admin visibility/legal details **pending** |
| Wave 6 | P3-T10 → T11 | `BLOCKED` | Wave 3–5 |

**Why T06 was previously blocked (resolved):** the 2026-11-26 hybrid approval left the artifact set, retention horizon, and reply representation open. The Product Owner approved D-15.2, D-15.4, D-15.6, and D-15.3 on 2026-11-28 (`P3-PRODUCT-DECISIONS.md` §2.7), resolving the gate without inference. T06 was implemented and verified; the later-discovered combined `paperId + topicId` defect was fixed under T06 (`P3-T06-COMBINED-FILTER-FIX-REPORT.md`). T06 is now `COMPLETE WITH DOCUMENTED LIMITATIONS`, and T07 is authorized to proceed (`P3-PRODUCT-DECISIONS.md` §8) — it is no longer blocked by T06 status.

**Why T08/T09 are blocked:** R-06 (identity snapshot/FK policy) is unresolved. T09 additionally depends on the unresolved D-11 technical/legal details (exact archival representation and retrieval, administrator visibility of archived personal content, legal erasure). The D-11 **product policy** is approved, but it does not settle those schema/authorization details.

> The initial scope was authorized by the 2026-11-26 decision record and extended to P3-T06 by the 2026-11-28 sub-decision approvals. P3-T06 completion is recorded here (§2 T06 and §4 Wave 3) on the authority of `P3-PRODUCT-DECISIONS.md` §8 Decision A; implementation/regression evidence is in `P3-T06-IMPLEMENTATION-REPORT.md` §13–§14 and `P3-T06-COMBINED-FILTER-FIX-REPORT.md`. P3-T07 completion is recorded here (§2 T07 and §4 Wave 3b) after its acceptance criteria were verified; evidence is in `P3-T07-IMPLEMENTATION-REPORT.md` §13.

---

## 5. Exit criteria for P3

P3 is complete only when:

1. `PERSONAL` content is author-only in every read path, proven by tests (D-02a).
2. New content defaults to `WORKSPACE`; existing content was backfilled without behavior change (D-02b).
3. Sharing is explicit, auditable, idempotent, and one-way (D-02c; D-02d still deferred).
4. OWNER/ADMIN cannot read or moderate another's `PERSONAL` content (P0 §5 row 2).
5. Workspace contributions emit `Activity`; personal content never does (D-08).
6. Contribution history is available via a visibility-filtered read model using the approved hybrid semantics (D-15/D-15.1); D-15.2/D-15.4/D-15.6 were approved 2026-11-28 and implemented by T06; D-15.3 keeps reading interactions out of the view.
7. Author attribution survives user deletion; contributions are not cascade-deleted (D-11 principle), with the R-06 snapshot/FK policy approved before T08.
8. Member departure follows the approved D-11 retain-and-archive policy: no deletion, no reassignment, access revoked, attribution preserved; the archival representation/admin-visibility details are approved before T09.
9. Topic-scoped contribution queries use the actual P2 `Topic`/`WorkspacePaperTopic` substrate.
10. No `KnowledgeNode`, `Project`, `ResearchArea`, `Discussion`, `Contribution` table, or graph relation was introduced.
11. Full regression, lint, typecheck, migration rehearsal, and drift checks pass.
12. `P3-CLOSURE-REPORT.md` records evidence and remaining operator limitations.

---

## 6. Traceability

| Task | Governing source |
|---|---|
| T01 | `P0` D-02/D-02b; `P3-DOMAIN-MODEL.md` §3.1/§3.4 |
| T02 | `P0` D-02a/D-02e; §9 visibility matrix |
| T03 | `P0` §5 row 2; §8 authorization matrix |
| T04 | `P0` D-08; §3.4 |
| T05 | `P0` D-02c; §3.4; `AuditAction.CONTENT_SHARED` |
| T06 | `P0` D-15/§0V.5; `P3-PRODUCT-DECISIONS.md` §2 |
| T07 | `P1-T08` §11.5 frontend scope |
| T08 | `P0` §0A D-11; §3.4 actor snapshot; `P3-D11-FINAL-DECISION-REPORT.md` §4 (R-06) |
| T09 | D-11 final policy (2026-11-26); `P0` §7 membership contract; `P3-D11-FINAL-DECISION-REPORT.md` |
| T10 | `P0` D-02/D-08; `SECURITY_DESIGN.md` §7 |
| T11 | P1/P2 closure-report convention |
| G01/G02 | `P0` §0V.5; `P1-T08` §18.2; D-15.2 |
| G03 | `P0` §0V.5; D-15.5 |
| G04 | `P0` §2 D-02d; §3.2 C-03 |
