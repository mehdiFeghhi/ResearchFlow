# P3-T05 — Explicit One-Way Share (`PERSONAL → WORKSPACE`): Implementation Report

**Status:** `P3-T05 IMPLEMENTATION COMPLETE`
**Date:** 2026-11-27
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093` (both unchanged)
**Task:** P3-T05 only. P3-T06 and all subsequent tasks were **not started**.

---

## 1. Original requirements (authoritative sources)

Inspected before any edit:

- `docs/architecture/P3-ROADMAP.md` §2 P3-T05 (lines 122–136) — objective, functional scope, exclusions, dependencies, schema/API/UI expectations, authorization, testing requirements, acceptance criteria, completion definition; §1 dependency graph; §4 authorized scope (T01–T05 only).
- `docs/architecture/P0-product-decisions.md` §2 D-02c/D-02d, §3.2 C-03, §3.4 D-08 (two-log model, content-free metadata, "sharing is the auditable event").
- `docs/architecture/P3-PRODUCT-DECISIONS.md` §4.6–4.7 (`PERSONAL → WORKSPACE` only, no unshare, `sharedAt`, no `sharedById`); decision register D-02c approved / D-02d `APPROVED: KEEP DEFERRED`.
- `docs/architecture/P3-DOMAIN-MODEL.md` §3.5–3.7 and §6.1–6.3 (comment thread inheritance, event semantics).
- `docs/architecture/P3-ARCHITECTURE-RECONCILIATION.md` C-06 (one-way only).
- P3-T01/T02/T03/T04 implementation and audit reports, including T04's note that `CONTENT_SHARED` was declared but not emitted and T03's TOCTOU observation about write handlers.

Roadmap requirements implemented verbatim: new author-only workspace-scoped share endpoint; set `visibility = WORKSPACE` and `sharedAt = now()`; publish the annotation's comment thread; emit `AuditEvent(CONTENT_SHARED)` carrying the actor and `Activity(CONTENT_SHARED)`; idempotent repeated share; no unshare; no bulk share; no `Note`/`Finding`; no notification; no UI.

**No ambiguity was found**, so no product decision was inferred. `sharedAt` is left `NULL` for an artifact that is already `WORKSPACE` (legacy/default rows), because D-02b/T01 require that state; such a share is a successful no-op.

---

## 2. Implemented functionality

1. **`POST /api/w/[workspaceId]/papers/[paperId]/annotations/[annotationId]/share`** — the only new surface.
   - Uses `resolveApiWorkspace(workspaceId, { writable: true })`: 401 unauthenticated, 404 non-member/deleted workspace, **403 archived workspace**.
   - Loads the annotation with `prisma.annotation.findFirst` scoped by route `workspaceId`, `paperId`, `authorId = viewer`, and the central `visibleAnnotationWhere(user.id)` predicate. Non-authors — including OWNER and ADMIN — and guessed ids in other workspaces receive a uniform **404** before any write.
   - Validates the (empty) request body with `z.object({}).strict().safeParse(...)`; unexpected fields yield 400 before any database work.
2. **One-way transition and idempotency.** Inside an interactive transaction, a conditional `annotation.updateMany` requires `visibility: "PERSONAL"` and the same tenant/paper/author scopes, then writes `visibility: "WORKSPACE"` and `sharedAt: now()`. A repeated call — including a concurrent one that loses the row race (`count === 0`) — succeeds without emitting events. The conditional update also closes the write-handler TOCTOU gap noted in the T03 audit.
3. **Thread publication.** No comment row is changed: comments derive effective visibility from their annotation (`effectiveCommentVisibility` / `visibleCommentWhere`, D-02e), so the whole thread — including replies authored by other members — becomes workspace-visible with the annotation.
4. **Two-log emission.** In the same transaction: an append-only `AuditEvent(CONTENT_SHARED)` with `workspaceName`/`actorId`/`actorName` snapshots and sanitized, content-free metadata (`{ paperId, annotationId }`), and an `Activity(CONTENT_SHARED)` via the T04 allowlisting `recordContributionActivity` wrapper. A failure in either writer rolls back the visibility change and leaves no orphan event.
5. **No unshare.** No reverse transition, `CONTENT_UNSHARED`, dedup key, FK, bulk endpoint, or UI control was introduced.

---

## 3. Changed files

**Production (1 new):**

| File | Change |
|---|---|
| `apps/web/app/api/w/[workspaceId]/papers/[paperId]/annotations/[annotationId]/share/route.ts` | New `POST` handler: workspace resolver, author-only scoped lookup, `safeParse` body validation, conditional transactional transition, audit + activity emission, idempotent success response. |

**Tests (2 new):**

| File | Change |
|---|---|
| `apps/web/app/api/w/[workspaceId]/papers/[paperId]/annotations/[annotationId]/share/route.test.ts` | 9 route tests + 2 static guards (POST-only share route, no unshare path, create route untouched). |
| `apps/web/app/api/w/[workspaceId]/papers/[paperId]/annotations/[annotationId]/share/route.share.db.test.ts` | 10 gated real-database tests invoking the actual handler: visibility/thread flip, audit/activity content, idempotency and race, authorization matrix, archived workspace, and three rollback injections. |

**Documentation (1 new):** this report.

No existing source file was modified. In particular, the Prisma schema, all 37 migrations, P3-T01–T04 implementations, all existing tests/static guards, and all frontend components are untouched.

---

## 4. Database and migration changes

**None.** No schema file, migration, or constraint was added or edited. T01 already provided `Annotation.visibility`/`sharedAt`; T03/T04 already provided `AuditAction.CONTENT_SHARED` and `ActivityType.CONTENT_SHARED`. No new user FK (`sharedById` remains absent per R-06/D-02c). Verification on the disposable migrated database: `prisma validate` → valid; `migrate status` → 37 migrations, up to date; `migrate diff` → `No difference detected.`

---

## 5. API and UI changes

**API:** one new endpoint, `POST /api/w/[workspaceId]/papers/[paperId]/annotations/[annotationId]/share`.

| Case | Response |
|---|---|
| Author shares own PERSONAL annotation | `200 { ok: true, shared: true, visibility: "WORKSPACE", sharedAt }` |
| Already WORKSPACE / concurrent share lost the race | `200 { ok: true, shared: false, visibility: "WORKSPACE", sharedAt }` |
| Non-author member, OWNER, ADMIN, wrong paper, cross-workspace | `404` |
| Non-member / deleted workspace | `404` (resolver) |
| Archived workspace | `403` (resolver, `writable: true`) |
| Unauthenticated | `401` |
| Unexpected body fields | `400` |

**UI:** none by design. The share control, personal/workspace badges and contribution history belong to P3-T07, which was not started. The new route is present in the production build's app-paths manifest, confirming Next.js registers it.

---

## 6. Authorization, isolation and transaction evidence

| Scenario | Evidence |
|---|---|
| Author-only share enforced server-side | DB test: member and OWNER both get 404, row stays PERSONAL, zero events |
| Workspace isolation | Route id authoritative via `resolveApiWorkspace`; SQL `where` includes route `workspaceId` and `paperId`; DB test for mismatched paper and outsider |
| Archived workspace is read-only | DB test: 403, no visibility change |
| Thread inheritance | DB test: teammate sees 0 thread comments before share and 2 after (including their own reply) |
| Append-only audit with actor | DB test: exactly one `CONTENT_SHARED` row with `actorId`/`actorName`/`workspaceName` snapshots |
| Content-free metadata | DB test: seeded `SECRET QUOTED PASSAGE` absent from both metadata JSON blobs; allowlist + sanitizer in code |
| Idempotency | DB tests: repeat call and two concurrent calls each produce one audit + one activity row; `sharedAt` unchanged |
| Atomic rollback | DB tests inject failures in `annotation.updateMany`, `auditEvent.create`, and `activity.create`: row stays PERSONAL, zero orphan events |
| No unshare | Static guard: only `route.ts` under the share path, only `POST` exported, no `CONTENT_UNSHARED`, no `data: { visibility: "PERSONAL" }` write anywhere in the new route |

---

## 7. Tests and exact results

All checks below were **executed** on 2026-11-27 (not inferred from prior reports).

| Check | Result |
|---|---|
| Targeted unit: `vitest run …/share/route.test.ts` | **11/11 passed** |
| Targeted real-DB: `vitest run …/share/route.share.db.test.ts` with `P3_T05_TEST_DATABASE_URL` | **10/10 passed** |
| Combined targeted rerun after final audit edit | **2 files, 21/21 passed** |
| Full workspace `pnpm -r test` | core **80/80**, storage **2/2**, db **37 passed / 87 skipped**, web **766 passed / 17 skipped** → **885 passed, 104 skipped** |
| Static guards (`annotation-visibility`, `p2-closure-migrations`, `append-only-migrations`, `p3t04-activity-types`) | **4 files, 18 passed / 1 skipped** (gated enum insert; executed separately below) |
| P3-T01 `test:visibility-db` (disposable DB) | **6/6 passed** |
| P3-T02 `test:visibility-enforcement-db` (disposable DB) | **10/10 passed** |
| P3-T04 `test:activity-types-db` (disposable DB) | **3/3 passed** |
| P3-T04 `route.atomicity.db.test.ts` (disposable DB) | **7/7 passed** |
| `pnpm -r lint` (core, db, storage, web typechecks) | **all 4 passed** |
| `prisma validate` / `migrate status` / `migrate diff` | valid / 37 up to date / **No difference detected** |
| `git diff --check` | clean |
| Playwright E2E (`auth`, `annotation-moderation`, `comment-edit`) | **10/10 passed** |
| Production build `pnpm --filter @paper-viewer/web build` | **succeeded**; share route present in `app-paths-manifest.json` |

The 104 default-run skips are the repository's pre-existing environment-gated DB suites; the relevant gated suites above were all executed against the disposable database `paper_viewer_p3t05_share_test` with `DATABASE_URL` pointed at a different database, so the safety guard could not be bypassed. Other E2E specs (~27) were not run; no UI code changed in this task.

### Verification commands

```sh
# unit + route tests
pnpm --filter @paper-viewer/web exec vitest run 'app/api/w/[workspaceId]/papers/[paperId]/annotations/[annotationId]/share/route.test.ts'

# real-DB integration (fresh disposable DB, 37 migrations applied)
createdb paper_viewer_p3t05_share_test
DATABASE_URL=… DIRECT_URL=… pnpm --filter @paper-viewer/db exec prisma migrate deploy --schema prisma/schema.prisma
P3_T05_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p3t05_share_test \
  pnpm --filter @paper-viewer/web exec vitest run 'app/api/w/[workspaceId]/papers/[paperId]/annotations/[annotationId]/share/route.share.db.test.ts'

pnpm -r test && pnpm -r lint && git diff --check
DATABASE_URL=… DIRECT_URL=… pnpm --filter @paper-viewer/db exec prisma validate --schema prisma/schema.prisma
DATABASE_URL=… DIRECT_URL=… pnpm --filter @paper-viewer/db exec prisma migrate status --schema prisma/schema.prisma
DATABASE_URL=… DIRECT_URL=… pnpm --filter @paper-viewer/db exec prisma migrate diff \
  --from-url … --to-schema-datamodel prisma/schema.prisma --exit-code

# E2E and build (disposable DB, required secrets exported)
pnpm --filter @paper-viewer/web exec playwright test tests/auth.spec.ts \
  tests/annotation-moderation.spec.ts tests/comment-edit.spec.ts --reporter=line
pnpm --filter @paper-viewer/web build
```

---

## 8. Known limitations

1. **No share UI.** Per roadmap T05's explicit exclusion, there is no badge or share control; T07 will consume the endpoint. No dedicated share E2E spec exists for that reason; three relevant existing specs were run as regression.
2. **PERSONAL artifacts are seeded in tests.** No production create path sets `visibility: "PERSONAL"` today (new annotations default to WORKSPACE, D-02b). Authorized behavior is proven against real seeded rows.
3. **Concurrent deletion race.** If another transaction deletes the annotation between the scoped lookup and the conditional update, the share returns a successful no-op (`shared: false`) rather than 404. There is no security exposure; no existence or visibility leak occurs.
4. **Idempotency is artifact-level, not a dedup key.** No unique constraint was added (T04/roadmap require additive changes only and no new schema in T05). Two sequential shares of an already-WORKSPACE row emit nothing; the conditional update serializes true concurrent shares.
5. **Audit rows are append-only by DB trigger.** Gated integration runs leave uniquely identified rows in the test database (which was dropped after verification); no updater/deleter was added or bypassed.
6. **Feed copy for `CONTENT_SHARED`** is unchanged (T07). The feed API already accepts the type and returns the raw row.
7. **Other E2E specs and unrelated gated DB suites were not executed** in this task window; they were outside T05's scope.

## 9. Deferred work

P3-T06 (contribution read model) remains `BLOCKED` on D-15.2/D-15.4/D-15.6; P3-T07 (UI) depends on T06; T08/T09 remain blocked on R-06 and D-11 details; G04 (unshare) is `APPROVED: KEEP DEFERRED` and was not implemented. None of these was started.

---

## 10. Git preservation verification

| Item | At task start | At completion |
|---|---|---|
| Branch | `feat/llm-api-key-encryption` | unchanged |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` | unchanged |
| Staged entries | 0 | 0 |
| Modified tracked files | 79 | 79 |
| Deleted tracked files | 3 | 3 |
| Untracked expanded entries (`-uall`) | 287 | 291 (+ route, 2 tests, this report) |
| `git diff --check` | clean | clean |
| Commit / push / branch switch / reset / clean / stash | — | none |

The full `git status --porcelain=v1 -uall` snapshots were compared line-by-line; the only differences are the four new files listed above. No pre-existing change was overwritten, reordered, or discarded.

**Explicit confirmation: P3-T06 was NOT started.**
