# P3-T04 — Contribution Activity Emission: Implementation Report

**Status:** `P3-T04 IMPLEMENTATION COMPLETE — AWAITING INDEPENDENT AUDIT`
**Date:** 2026-11-27
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`
**Task:** P3-T04 only. P3-T05 and later tasks were not started.

---

## 1. Task Scope and Specification References

Authoritative sources inspected before implementation:

- `docs/architecture/P3-ROADMAP.md` §2 P3-T04 (lines 104–118) — objective, functional scope, exclusions, expected schema changes, backend/API changes, authorization requirements, testing requirements, acceptance criteria, completion definition.
- `docs/architecture/P0-product-decisions.md` §3.4 D-08 — two-log model, Activity metadata sanitizer limits, "do not emit Activity for PERSONAL content", Activity is not an audit log.
- `docs/architecture/P3-PRODUCT-DECISIONS.md` D-02a/D-02e/D-08/D-15, `docs/architecture/P3-DOMAIN-MODEL.md` §5.
- P3-T01/T02/T03 implementation and independent audit reports, including the documented residual LOW/INFO limitations.
- Existing Activity infrastructure: `apps/web/lib/background/activities.ts`, `sanitize.ts`, `apps/web/app/api/activities/route.ts`, existing emitters (tasks, worker, embedding, workspace management, invitations), Prisma schema/migrations, and annotation/comment mutation routes and tests.

**Scope decision on a potential ambiguity.** The roadmap requires both "additive enum values only" (line 110) and "no duplicate events on retry" (line 115). Read together with line 107 ("emit on successful mutations in the same transaction where possible") and line 114 ("no emission on failed/rolled-back mutation"), the spec is resolved as: a failed or rolled-back mutation emits nothing, and a successful mutation emits exactly one event. No dedup key or unique index is added; annotations/comments have no idempotency keys, so an HTTP retry that creates a second artifact correctly produces a second event. `CONTENT_SHARED` is only declared as an enum value here; T05 owns the share endpoint and both activity/audit emission. No product-owner decision was needed.

---

## 2. Implementation Summary

1. **Seven additive `ActivityType` values** added to the Prisma schema and an additive migration: `ANNOTATION_CREATED`, `ANNOTATION_UPDATED`, `ANNOTATION_DELETED`, `COMMENT_CREATED`, `COMMENT_UPDATED`, `COMMENT_DELETED`, `CONTENT_SHARED`.
2. **Application-level type and feed filter** extended with the same values so `recordActivity` and `GET /api/activities?type=…` accept them. No feed UI/copy change (T07).
3. **Allowlisted metadata builder** `buildContributionMetadata` plus `recordContributionActivity` wrapper in `activities.ts`. Only `paperId`, `annotationId`, `parentId`, `annotationType`, `labelCount` can be stored; body, quoted text, paths, URLs, credentials and nested objects are rejected. Existing `sanitizeMetadata` still applies as a second layer inside `recordActivity`.
4. **Six mutation routes emit exactly one event, inside the same transaction as the mutation**, and only when the affected artifact's effective visibility is `WORKSPACE`: annotation POST/PATCH/DELETE and comment POST/PATCH/DELETE. Cascaded comment deletions under a deleted annotation are not separately emitted — the user's mutation is the one artifact.
5. **Visibility failures emit nothing**: unauthorized, hidden, missing and cross-workspace requests return before any write or activity call.
6. **Tests** for emission, suppression, metadata allowlisting, enum schema/migration, and real database acceptance of all new enum values.

---

## 3. Architectural Decisions

| Decision | Rationale |
|---|---|
| Central predicates remain authoritative | Visibility for comments is computed with `effectiveCommentVisibility` from the core visibility module using the annotation relation loaded by the existing scoped lookup; no local reimplementation. |
| Emit only for WORKSPACE | D-02a/P0 §3.4: PERSONAL content must never appear in the activity feed. Annotation POST/PATCH/DELETE use the row's `visibility`; comment routes use the thread's effective visibility. |
| Transactional emission | Satisfies "same transaction where possible" and "no emission on failed/rolled-back mutation"; a rollback removes both the mutation and the event. |
| Allowlist, not denylist, for metadata | `sanitizeMetadata` only drops credential-style keys; it would keep `body`/`quotedText`. The allowlist guarantees no protected content reaches the feed. |
| Reuse `recordActivity` | Existing sanitizer, resource-id truncation, and `ActivityDb` abstraction are reused; the new wrapper only narrows metadata. |
| No schema dedup key | "Additive enum values only" forbids new columns/constraints; duplicate prevention is defined as transactional atomicity, not a unique index. |
| No audit events | D-08 two-log model: contribution mutations belong in `Activity`, not the append-only `AuditEvent` log. `CONTENT_SHARED` audit emission is T05. |
| No UI changes | Feed route filter accepts the new types; copy/controls are T07. |

---

## 4. Files Changed

**Production:**

| File | Change |
|---|---|
| `packages/db/prisma/schema.prisma` | 7 new `ActivityType` values (schema already pre-modified from earlier tasks; hunk is additive only) |
| `packages/db/prisma/migrations/20261127000000_p3t04_contribution_activity_types/migration.sql` | **New** — 7 `ALTER TYPE … ADD VALUE` statements |
| `packages/db/package.json` | Added `test:activity-types-db` script |
| `apps/web/lib/background/activities.ts` | Extended `ActivityType`; added `buildContributionMetadata` and `recordContributionActivity` |
| `apps/web/app/api/activities/route.ts` | Added the 7 types to the query filter enum |
| `apps/web/app/api/papers/[paperId]/annotations/route.ts` | Interactive transaction; `ANNOTATION_CREATED` for WORKSPACE only |
| `apps/web/app/api/papers/[paperId]/annotations/[annotationId]/route.ts` | Interactive transactions; `ANNOTATION_UPDATED` / `ANNOTATION_DELETED` for WORKSPACE only |
| `apps/web/app/api/papers/[paperId]/comments/route.ts` | Loads authoritative thread visibility; interactive transaction; `COMMENT_CREATED` for WORKSPACE only |
| `apps/web/app/api/papers/[paperId]/comments/[commentId]/route.ts` | Interactive transactions; `COMMENT_UPDATED` / `COMMENT_DELETED` for WORKSPACE only |

**Tests:**

| File | Change |
|---|---|
| `apps/web/app/api/papers/[paperId]/annotations/route.test.ts` | Transaction/activity mocks; WORKSPACE emission and metadata assertions; PERSONAL suppression |
| `apps/web/app/api/papers/[paperId]/annotations/[annotationId]/route.test.ts` | Callback transaction mock; update/delete emission, PERSONAL and denial suppression |
| `apps/web/app/api/papers/[paperId]/comments/route.test.ts` | Transaction/activity mocks; paper-level and WORKSPACE-thread emission, PERSONAL and validation suppression |
| `apps/web/app/api/papers/[paperId]/comments/[commentId]/route.test.ts` | Callback transaction mock; update/delete emission, PERSONAL and denial suppression |
| `apps/web/lib/background/activities.test.ts` | **New** — metadata allowlist unit tests |
| `packages/db/tests/p3t04-activity-types.test.ts` | **New** — static enum/migration assertions and a gated DB test inserting all 7 values |

---

## 5. Database and Migration Changes

One additive migration, `20261127000000_p3t04_contribution_activity_types`, extending only the PostgreSQL enum. No table, column, index, constraint, or row is changed; no historical events are backfilled. The generated Prisma client was regenerated after the schema edit (generated output is git-ignored). Validation: `prisma validate` valid; `migrate status` → 37 migrations, up to date; `migrate diff` from the migrated disposable DB to the schema → empty.

---

## 6. Authorization and Visibility Behavior

| Scenario | Result |
|---|---|
| Author creates/edits/deletes own WORKSPACE annotation | Event emitted (`ANNOTATION_*`), metadata ids only |
| OWNER/ADMIN deletes another member's WORKSPACE annotation | `ANNOTATION_DELETED` emitted after successful deletion |
| Author creates/edits/deletes PERSONAL annotation | No event |
| Create/edit/delete on another member's PERSONAL annotation | 404/403 before mutation; no event |
| Paper-level comment create/update/delete | `COMMENT_*` emitted; thread visibility WORKSPACE |
| Reply in WORKSPACE annotation thread | `COMMENT_CREATED` with `annotationId` and `parentId` metadata |
| Comment in PERSONAL annotation thread (author's own) | No event |
| Unauthorized / cross-workspace / missing resource | No mutation and no event |
| Failed validation or rolled-back transaction | No event |
| Metadata content | Only allowlisted ids/scalars; no `body`, `quotedText`, path, URL, credential or nested value |

---

## 7. Tests Added or Modified

- 4 route test files updated for interactive transactions and activity mocks; 12 new emission/suppression tests.
- `activities.test.ts` (4 tests): allowlist, content/path/credential rejection, null handling, and `recordContributionActivity` passing only allowlisted metadata.
- `p3t04-activity-types.test.ts` (2 static + 1 gated DB test): schema enum completeness, migration additivity, and real insertion of all seven enum values.
- Existing P3-T01/T02/T03 visibility and moderation tests were preserved unchanged apart from required mock plumbing.

---

## 8. Test and Verification Results

| Check | Result |
|---|---|
| `pnpm --filter @paper-viewer/core test` | 11 files, **80 passed** |
| `pnpm --filter @paper-viewer/web test` | 74 files, **755 passed** (was 73/737; +1 file, +18 tests) |
| `pnpm --filter @paper-viewer/db test` | 9 passed / 7 skipped files; **37 passed, 87 skipped** (was 35/85) |
| `pnpm --filter @paper-viewer/storage test` | 2 files, **2 passed** |
| Full workspace `pnpm -r test` | **874 passed, 87 skipped** |
| `test:activity-types-db` (fresh disposable DB) | **3/3 passed** |
| `test:visibility-enforcement-db` | **10/10 passed** |
| P3-T01 `test:visibility-db` | **6/6 passed** |
| P2 `topic-db` / `topic-backfill-db` / `topic-graph-db` / `paper-topics-db` | **17 / 15 / 29 / 8 passed**, sequential |
| Static guard `annotation-visibility.test.ts` | **10/10 passed** |
| `pnpm -r lint` (core, db, storage, web typechecks) | all four passed |
| `prisma validate` / `migrate status` / `migrate diff` | valid / 37 migrations up to date / empty |
| `git diff --check` | clean |

Skipped tests: the 87 skipped DB tests are gated by environment variables (`P3_T02_TEST_DATABASE_URL`, `P3_T01_TEST_DATABASE_URL`, `P2_*`, `P3_T04_TEST_DATABASE_URL`) and are intentionally outside the default CI run; all were executed here against a fresh disposable database with `P3_T04_TEST_DATABASE_URL` set. Playwright E2E specs and a full Next.js production build were not run (no live app stack); they were typechecked and are reported as not executed.

---

## 9. Regression Analysis

- P3-T01 schema/migration assertions: 10/10 static tests plus 6/6 DB tests pass; the new enum migration is additive and leaves the visibility columns/indexes untouched.
- P3-T02 visibility matrix: 10/10 SQL-level tests pass; scoped lookups and filtered counts are unchanged. Route tests still assert hidden/cross-workspace 404 behavior after the transaction conversion.
- P3-T03 moderation: all author/member/admin/owner/PERSONAL/WORKSPACE route tests still pass; narrowing predicates are unchanged.
- P2 topic/embedding/task activity emitters: suites pass; no existing emitter was modified.
- The feed API test still passes; the new filter values were added without changing response shape.

---

## 10. Known Limitations and Deferred Work

1. **No E2E or production build.** Runtime UI behavior is unverified; all unit/integration tests and typechecks pass.
2. **Stale prebuilt `.next` artifacts** from earlier tasks remain; a deployment must rebuild. Not part of this task's source.
3. **No production path creates PERSONAL annotations** today; PERSONAL suppression is verified with seeded/mocked PERSONAL fixtures.
4. **Cascaded comment deletions** on WORKSPACE annotation deletion produce one `ANNOTATION_DELETED` event, not one event per cascaded comment. The specification does not require per-cascade events.
5. **Feed copy/UI is untouched** (T07); `GET /api/activities` returns raw rows for the new types.
6. **`CONTENT_SHARED` is declared but not emitted** here; T05 owns the share endpoint, audit row and activity emission.
7. **Activity has no dedup key** (explicitly excluded by "additive enum values only"); idempotency for a logical retry is defined here as transaction atomicity.

Deferred: P3-T05 (share), T06 contribution read model, T07 UI, T08+ snapshots/attribution/departure.

---

## 11. Git Preservation Verification

| Item | At task start | At completion |
|---|---|---|
| Branch | `feat/llm-api-key-encryption` | unchanged |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` | unchanged |
| Staged | 0 | 0 |
| Modified tracked | 76 | 76 |
| Deleted tracked | 3 | 3 |
| Untracked entries | 98 | 100 (+ migration directory and `p3t04-activity-types.test.ts`; `activities.test.ts` is inside the already-untracked `apps/web/lib/background/` entry, and this report is inside the already-untracked `docs/` entry) |
| Untracked expanded files | 202 | 206 (+ migration.sql, `activities.test.ts`, `p3t04-activity-types.test.ts`, this report) |
| `git diff --check` | clean | clean |
| Commit / push / branch switch / reset / clean / stash | — | none |

The initial `git status --short` snapshot was saved at the start of the task but was lost when the tool server restarted; the recorded counts above were captured before any edit, and final state was verified by status counts and a file-mtime sweep. No pre-existing change was overwritten, and no unrelated file was modified. `apps/web/tsconfig.tsbuildinfo` is a git-ignored typecheck cache. The disposable database `paper_viewer_p3t04_impl_test` was dropped after verification.

---

## 12. Final Implementation Status

P3-T04 implementation is complete: enum and migration, sanitized emission on all six WORKSPACE contribution mutations, suppression for PERSONAL/unauthorized/failed operations, tests and verification, and this report. The task stops here for an independent audit. P3-T05 was not started.
