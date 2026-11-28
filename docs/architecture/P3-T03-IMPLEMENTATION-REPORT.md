# P3-T03 — Moderation Narrowing for PERSONAL Content: Implementation Report

**Status:** `P3-T03 IMPLEMENTATION COMPLETE — AWAITING INDEPENDENT AUDIT`
**Date:** 2026-11-27
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`
**Task:** P3-T03 only. P3-T04 and all subsequent tasks were not started.

---

## 1. Scope and completion evidence reviewed

Before editing, the following were inspected: current Git state (branch, HEAD, staged/modified/deleted/untracked and expanded file counts), `P3-ROADMAP.md` §§T01–T03 and dependency graph, `P0-product-decisions.md` §3.2 and §5 row 2, `P3-DOMAIN-MODEL.md` §3.5 and §5 authorization matrix, `P3-PRODUCT-DECISIONS.md` D-02a/D-02e, and all four P3-T01/T02 implementation and audit reports including the residual LOW-risk limitations of the final R1 audit.

The authoritative requirement is P0 §5 row 2: *"P3 must narrow these predicates: PERSONAL items are author-only for read and write; admin/owner moderation applies only to WORKSPACE items."* Roadmap T03 adds: author-only edit remains, WORKSPACE moderation unchanged, OWNER/ADMIN `404` on another member's PERSONAL, no privilege escalation via direct id, minimal UI gating, and no schema change.

P3-T02 already concealed another member's PERSONAL artifacts at the SQL lookup layer. P3-T03 makes the *write-authorization predicates themselves* visibility-aware so the rule is enforced even if a future read path is broader, and aligns the UI affordances with the same rule.

---

## 2. Implemented functionality

1. **Narrowed role predicates** — `canDeleteAnnotation` and `canModifyComment` now take a required third argument, the artifact's effective `VisibilityValue`. Authors may always act on their own artifact at either visibility; OWNER/ADMIN may moderate only `WORKSPACE` artifacts; plain members and non-members may not moderate another's artifact at all. No role-based exception was added.
2. **Central effective-visibility rule** — `effectiveCommentVisibility(comment)` in `packages/core/src/visibility.ts` derives a comment's visibility from its thread: paper-level (`annotationId === null`) → `WORKSPACE`; annotation thread → the annotation's `visibility`; a missing relation with a non-null `annotationId` fails closed as `PERSONAL` so a broken join can never widen moderation rights.
3. **Route enforcement** — the comment detail lookup now loads `annotation: { select: { visibility: true } }` alongside the visibility-scoped direct-id query; PATCH and DELETE pass `effectiveCommentVisibility(comment)` to `canModifyComment`. The annotation DELETE handler passes `annotation.visibility` to `canDeleteAnnotation`. The annotation PATCH handler remains strictly author-only (unchanged), which is stricter than any moderation rule.
4. **Minimal UI gating** — `AnnotationView` now carries a scalar `visibility`, serialized by `toAnnotationView`; `AnnotationSidebar` passes that value to both moderation predicates. `CommentPanel` (paper-level discussion only) passes `WORKSPACE`, the effective visibility under D-02e. No layout, copy, or control restructuring was performed; no share/unshare control was added.
5. **Tests** — unit coverage for the narrowed predicates and the effective-visibility helper, route regressions (including an ADMIN who owns a PERSONAL thread but not the comment, previously an admin override), and a DB-backed matrix over real rows.

---

## 3. Modified files

### Production (9)

| File | Change |
|---|---|
| `packages/core/src/permissions.ts` | Added required `visibility` parameter to `canDeleteAnnotation` / `canModifyComment`; author-first, WORKSPACE-only moderation; documentation of D-02a/P0 row 2 |
| `packages/core/src/visibility.ts` | Added `effectiveCommentVisibility` with fail-closed behavior (this file was already untracked from P3-T02) |
| `apps/web/app/api/papers/[paperId]/comments/[commentId]/route.ts` | Loads annotation visibility in the scoped lookup; both PATCH and DELETE use the narrowed predicate |
| `apps/web/app/api/papers/[paperId]/annotations/[annotationId]/route.ts` | DELETE passes the annotation's visibility to the narrowed predicate |
| `apps/web/lib/annotation-types.ts` | Added `visibility: VisibilityValue` to `AnnotationView` |
| `apps/web/lib/annotation-view.ts` | Serializes the scalar visibility |
| `apps/web/components/annotation-sidebar.tsx` | Delete menu and thread-comment controls use the narrowed predicates with the annotation's visibility |
| `apps/web/components/comment-panel.tsx` | Paper-level comment controls pass `WORKSPACE` effective visibility |
| `apps/web/components/comment-row.tsx` | Documentation clarified to "WORKSPACE thread" moderation |

### Tests (5)

| File | Change |
|---|---|
| `packages/core/tests/permissions.test.ts` | Replaced the old admin-override assertions with the visibility matrix: author at both visibilities, WORKSPACE moderation unchanged, PERSONAL moderation denied for member/admin/owner/non-member |
| `packages/core/tests/visibility.test.ts` | Added three `effectiveCommentVisibility` cases: paper-level, inherited PERSONAL/WORKSPACE, missing relation fails closed |
| `apps/web/app/api/papers/[paperId]/comments/[commentId]/route.test.ts` | Added a fixture with a PERSONAL comment authored by another member in the viewer's own thread; asserts ADMIN/owner-style override is refused; asserts the lookup loads annotation visibility |
| `apps/web/app/api/papers/[paperId]/annotations/[annotationId]/route.test.ts` | Added author deletion of own PERSONAL annotation |
| `packages/db/tests/visibility-enforcement.db.test.ts` | Added a real-row moderation matrix using the shipped predicates and `effectiveCommentVisibility` |

**Unchanged:** Prisma schema, all 36 migrations, other API routes, cookie/view-mode helpers, label routes, P3-T01/T02 reports, and all pre-existing user files outside the list above.

---

## 4. Architectural decisions

1. **Required visibility argument, not a default.** A default of `WORKSPACE` would let a forgotten legacy two-argument call silently restore the ADMIN/OWNER override. Making the parameter required lets TypeScript find every call site; all nine production/test call sites were updated and typechecks pass.
2. **One central derivation rule.** Effective comment visibility lives in `packages/core/src/visibility.ts` beside the read predicates. Routes and UI consume it rather than reimplementing the inheritance rule. The read predicate remains authoritative for SQL scoping; the moderation predicate is a separate write rule that uses the same visibility vocabulary.
3. **Fail closed on a missing thread relation.** A non-null `annotationId` with no loaded annotation is treated as `PERSONAL`, which denies non-author moderation. This cannot widen rights.
4. **Concealment remains a read concern.** Another member's PERSONAL artifact is still concealed as `404` by the P3-T02 visibility-scoped lookup before any permission check. A `403` is returned only for a resource the caller may already read (e.g. a non-author editing a visible WORKSPACE comment, or the annotation author of a PERSONAL thread attempting to moderate a legacy comment authored by someone else). No existence information is disclosed.
5. **Author-only annotation label edit retained.** There is no new `canEditAnnotation` predicate; the existing direct author check is stricter than WORKSPACE-only moderation and remains unchanged.
6. **UI gating without redesign.** The only client addition is a scalar `visibility` on an already-authorized annotation view. Paper-level comments are known WORKSPACE at the point they are rendered, so no per-comment visibility field is needed. The UI calls the same core predicates, so it cannot disagree with the API.
7. **No schema or migration change.** No activity/audit emission, share/unshare, snapshots, moderation features, or new routes.

### P0 §5 row 2 explicit coverage

| Case | Author | Member | ADMIN | OWNER | Non-member |
|---|---|---|---|---|---|
| Delete own PERSONAL annotation | allowed | allowed | allowed | allowed | denied |
| Delete own PERSONAL comment | allowed | allowed | allowed | allowed | denied |
| Moderate another's PERSONAL | denied | denied | denied | denied | denied |
| Moderate another's WORKSPACE | n/a | denied | allowed | allowed | denied |
| Edit own annotation labels | allowed | allowed | allowed | allowed | denied |

---

## 5. Database changes

None. `packages/db/prisma/schema.prisma` and all 36 migrations are unchanged (schema mtime still `2026-11-26 02:21`). `prisma validate`, `migrate status` (36 migrations, up to date), and `migrate diff` (empty) all pass. No migration was added or edited.

---

## 6. Tests and verification results

| Check | Result |
|---|---|
| `pnpm --filter @paper-viewer/core test` | 11 files, **80 passed** (was 74; +6) |
| `pnpm --filter @paper-viewer/web test` | 73 files, **737 passed** (was 735; +2) |
| `pnpm --filter @paper-viewer/db test` | 8 passed / 7 skipped files; **35 passed, 86 skipped** (+1 gated test) |
| `pnpm --filter @paper-viewer/storage test` | **2 passed** |
| Full workspace `pnpm -r test` | **854 passed, 86 skipped** |
| `test:visibility-enforcement-db` (disposable DB) | **10/10 passed** (was 9/9) |
| P3-T01 `test:visibility-db` | **6/6 passed** |
| P2 `test:topic-db` / `topic-backfill-db` / `topic-graph-db` / `paper-topics-db` | **17 / 15 / 29 / 8 passed**, sequential |
| `pnpm -r lint` (core, db, storage, web typechecks) | all four passed |
| `prisma validate` / `migrate status` / `migrate diff` | valid / up to date / empty |
| Migration directories | 36, unchanged |
| `git diff --check` | clean |

The gated suites used a freshly created disposable database `paper_viewer_p3t03_impl_test`, migrated with `prisma migrate deploy`, distinct from the placeholder `DATABASE_URL`, and dropped afterwards. No pre-existing database was touched. All E2E specs were typechecked (the web tsconfig includes `**/*.ts`) but not executed.

---

## 7. Known limitations

1. **Playwright/E2E and a full Next.js production build were not run.** No live app stack was started. The existing E2E specs still assert WORKSPACE moderation by OWNER/ADMIN (which is preserved) and were typechecked, but not executed.
2. **Stale prebuilt artifacts remain** from the R1 audit limitation R1-I-01: `apps/web/.next` contains pre-remediation route bundles. A production deploy must rebuild; this task did not run a build.
3. **No production path creates PERSONAL annotations.** The narrowing is exercised with seeded PERSONAL fixtures in unit, route and DB tests; the model itself remains fully supported and was not weakened.
4. **UI gating depends on the scalar it receives.** `AnnotationSidebar` uses `annotation.visibility`, which is only present on rows already returned by the SQL-scoped API. A future endpoint that bypasses P3-T02 scoping would need to supply this field; the API predicate, not the UI, remains the security boundary.
5. **403 on a visible resource in one edge case.** When an annotation author attempts to moderate a legacy comment by another member inside their own PERSONAL thread, the resource is visible to them, so the route returns `403` rather than `404`. This does not disclose an inaccessible artifact; another member's PERSONAL artifact remains `404` from the scoped lookup.
6. **Gated DB suites require environment variables** and are outside the default CI run, consistent with the P3-T01/P2 convention.
7. **R1-L-01 (static guard is syntax-bound) remains** as documented by the prior audit; it is not in P3-T03 scope and no production read uses an evasive pattern.

---

## 8. Remaining work (not started)

- **P3-T04** — contribution activity emission (no events for PERSONAL; emit on share).
- **P3-T05** — explicit one-way PERSONAL → WORKSPACE share with audit/activity.
- Later tasks (contribution listing, UI T07, attribution snapshots, departure workflow, propagation audit) remain gated by the roadmap.

No P3-T04 or later functionality was introduced.

---

## 9. Git preservation status

| Item | At task start | At completion |
|---|---|---|
| Branch | `feat/llm-api-key-encryption` | `feat/llm-api-key-encryption` |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` | unchanged |
| Staged | 0 | 0 |
| Modified tracked | 71 | 76 (+5 previously-clean files: annotation-sidebar, comment-panel, comment-row, annotation-types, annotation-view) |
| Deleted tracked | 3 | 3 |
| Untracked entries | 98 | 98 (`docs/` already collapsed; this report adds a file, not an entry) |
| Untracked expanded files | 200 | 201 (+ this report) |
| `git diff --check` | clean | clean |
| Commit / push / branch switch / reset / clean / stash | — | **none** |

A diff of the before/after `git status --porcelain=v1` snapshots shows only the five new modified-file lines listed above. The remaining edited files were already modified or untracked before this task; their pre-existing content was preserved and extended in place. No unrelated file was changed, and no pre-existing user work was discarded.

**P3-T03 implementation and report are complete. P3-T04 has not been started. An independent audit will follow.**
