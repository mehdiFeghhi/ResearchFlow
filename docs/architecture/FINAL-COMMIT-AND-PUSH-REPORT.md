# Final Commit and Push Report

**Document type:** Final Git review, commit, push, and verification report
**Date:** 2026-12-07
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**Verified pre-publication local / upstream HEAD:** `2472e89e5a23b9e4218ed1067574a6ec7f98245f`
**Commit status:** Implementation and acceptance documentation committed and pushed; this report is published in a separate documentation-only follow-up.
**Acceptance baseline:** WF-1 and WF-1.1 `CONDITIONAL PASS`; WF-2.1 `CONDITIONAL PASS`

> This report records the verified state after commits `6198d1e` and `2472e89`
> reached `origin/feat/t3-3-chunk-persistence`. It is included in a subsequent
> documentation-only commit. This document does not claim that follow-up
> commit's SHA or the resulting remote state; those are reported after the push.

---

## A. Initial state

The actual repository state was inspected before staging and matched the
previously reported baseline.

| Item | Observed value |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| Initial HEAD | `5b4416bc46972828f3e1cbf204572734ed4a7b39` |
| `main` HEAD | `ac24188764fbfebff756b571da1d9b8b14d8aab1` |
| `main...HEAD` | `0 1` |
| Feature upstream | `origin/feat/t3-3-chunk-persistence` |
| Upstream HEAD before push | `5b4416bc46972828f3e1cbf204572734ed4a7b39` |
| `origin` remote | `https://github.com/mehdiFeghhi/ResearchFlow.git` |
| `upstream` remote | `https://github.com/tshi92/paper-viewer.git` |
| Staged changes | None |
| Modified tracked files | 10 |
| Untracked entries | 32 files (including expanded directories) |
| Stash | None |
| Tracked diff | 358 insertions, 12 deletions |
| Development database | 54 applied migrations; no `JourneyPath` table |
| Existing verification databases | None |

The ten tracked modifications and 32 untracked entries matched the expected
WF-1/WF-1.1/WF-2.1 working state. No unexpected branch, HEAD, staged change, or
concurrent modification was found.

---

## B. Change classification

Every modified and untracked path was inspected. Categories are exactly those
required by the mission.

| Path | Initial status | Classification | Purpose / dependency | Staged |
|---|---|---|---|---|
| `apps/web/app/api/activities/route.test.ts` | Modified | WF-1.1 SECURITY/CONCURRENCY REMEDIATION | Verifies Journey activity filtering and type filters. | Yes, commit 1 |
| `apps/web/app/api/activities/route.ts` | Modified | WF-1.1 SECURITY/CONCURRENCY REMEDIATION | Adds Journey activity types and applies the Journey visibility filter. | Yes, commit 1 |
| `apps/web/components/app-shell.tsx` | Modified | WF-1 FOUNDATION | Adds the Workspace-authoritative Journey navigation entry. | Yes, commit 1 |
| `apps/web/components/workspace-switcher.tsx` | Modified | WF-2.1 PAGINATION/DEEP-LINK IMPLEMENTATION | Preserves Workspace route context while switching. | Yes, commit 1 |
| `apps/web/lib/background/activities.ts` | Modified | WF-1 FOUNDATION | Adds Journey activity type vocabulary. | Yes, commit 1 |
| `apps/web/lib/research-outputs.ts` | Modified | WF-1.1 SECURITY/CONCURRENCY REMEDIATION | Exposes the shared canonical ResearchOutput visibility predicate. | Yes, commit 1 |
| `apps/web/messages/en.json` | Modified | WF-1/WF-2.1 SHARED OR DEPENDENT CHANGE | Journey copy, including WF-2.1 load-more/selection strings. | Yes, commit 1 |
| `apps/web/messages/zh.json` | Modified | WF-1/WF-2.1 SHARED OR DEPENDENT CHANGE | Chinese Journey copy, including WF-2.1 strings. | Yes, commit 1 |
| `packages/core/package.json` | Modified | WF-1/WF-2.1 SHARED OR DEPENDENT CHANGE | Exposes the shared Journey domain module. | Yes, commit 1 |
| `packages/db/prisma/schema.prisma` | Modified | WF-1 FOUNDATION | Journey enums, path/node models, relations, indexes, activity types. | Yes, commit 1 |
| `apps/web/app/api/w/[workspaceId]/journey/candidates/route.ts` | Untracked | WF-1 FOUNDATION | Readable canonical candidate search. | Yes, commit 1 |
| `apps/web/app/api/w/[workspaceId]/journey/paths/[pathId]/nodes/[nodeId]/move/route.ts` | Untracked | WF-1 FOUNDATION | Owner-only node reorder endpoint. | Yes, commit 1 |
| `apps/web/app/api/w/[workspaceId]/journey/paths/[pathId]/nodes/[nodeId]/route.ts` | Untracked | WF-1 FOUNDATION | Owner-only node status/remove endpoint. | Yes, commit 1 |
| `apps/web/app/api/w/[workspaceId]/journey/paths/[pathId]/nodes/route.ts` | Untracked | WF-1/WF-2.1 SHARED OR DEPENDENT CHANGE | Node add plus bounded page/focus read endpoint. | Yes, commit 1 |
| `apps/web/app/api/w/[workspaceId]/journey/paths/[pathId]/route.ts` | Untracked | WF-1 FOUNDATION | Owner-only path metadata/archive/restore endpoint. | Yes, commit 1 |
| `apps/web/app/api/w/[workspaceId]/journey/paths/route.ts` | Untracked | WF-1 FOUNDATION | Path creation endpoint. | Yes, commit 1 |
| `apps/web/app/api/w/[workspaceId]/journey/route.test.ts` | Untracked | WF-1/WF-2.1 SHARED OR DEPENDENT CHANGE | Snapshot route tests, including bounded `nodeLimit`. | Yes, commit 1 |
| `apps/web/app/api/w/[workspaceId]/journey/route.ts` | Untracked | WF-1/WF-2.1 SHARED OR DEPENDENT CHANGE | Snapshot endpoint with default/max page limits. | Yes, commit 1 |
| `apps/web/app/w/[workspaceId]/journey/error.tsx` | Untracked | WF-1 FOUNDATION | Workspace-authoritative Journey error state. | Yes, commit 1 |
| `apps/web/app/w/[workspaceId]/journey/loading.tsx` | Untracked | WF-1 FOUNDATION | Journey loading shell. | Yes, commit 1 |
| `apps/web/app/w/[workspaceId]/journey/page.tsx` | Untracked | WF-1/WF-2.1 SHARED OR DEPENDENT CHANGE | Server-rendered Journey snapshot page. | Yes, commit 1 |
| `apps/web/app/w/[workspaceId]/layout.tsx` | Untracked | WF-1 FOUNDATION | Resolves the route Workspace without session fallback. | Yes, commit 1 |
| `apps/web/components/journey-workstation.tsx` | Untracked | WF-1/WF-2.1 SHARED OR DEPENDENT CHANGE | Path/team/inspector UI, focus, load-more, URL state, mutations. | Yes, commit 1 |
| `apps/web/lib/journey.db.test.ts` | Untracked | WF-1/WF-2.1 SHARED OR DEPENDENT CHANGE | Journey authorization, concurrency, cursor, pagination DB tests. | Yes, commit 1 |
| `apps/web/lib/journey.ts` | Untracked | WF-1/WF-2.1 SHARED OR DEPENDENT CHANGE | Final Journey service: canonical auth, locking, cursor paging, batching. | Yes, commit 1 |
| `apps/web/tests/journey.spec.ts` | Untracked | WF-2.1 PAGINATION/DEEP-LINK IMPLEMENTATION | Committed Playwright Journey suite. | Yes, commit 1 |
| `packages/core/src/journey.ts` | Untracked | WF-1/WF-2.1 SHARED OR DEPENDENT CHANGE | Journey domain rules plus bounded page constants. | Yes, commit 1 |
| `packages/core/tests/journey.test.ts` | Untracked | WF-1/WF-2.1 SHARED OR DEPENDENT CHANGE | Core Journey domain tests. | Yes, commit 1 |
| `packages/db/prisma/migrations/20261206150000_wf1_journey_foundation/migration.sql` | Untracked | WF-1 FOUNDATION | Additive Journey schema/activity migration. | Yes, commit 1 |
| `docs/architecture/WF-1-JOURNEY-INDEPENDENT-ACCEPTANCE-AUDIT.md` | Untracked | ACCEPTANCE/ARCHITECTURE DOCUMENTATION | Historical WF-1 audit that identified the blockers later fixed by WF-1.1. | Yes, commit 2 |
| `docs/architecture/WF-1.1-INDEPENDENT-ACCEPTANCE-AUDIT.md` | Untracked | ACCEPTANCE/ARCHITECTURE DOCUMENTATION | Independent verification of the four WF-1 blocker fixes. | Yes, commit 2 |
| `docs/architecture/WF-1.1-JOURNEY-REMEDIATION-REPORT.md` | Untracked | ACCEPTANCE/ARCHITECTURE DOCUMENTATION | WF-1.1 remediation evidence. | Yes, commit 2 |
| `docs/architecture/WF-2.1-SCOPE-AND-READINESS-REPORT.md` | Untracked | ACCEPTANCE/ARCHITECTURE DOCUMENTATION | Authorized WF-2.1 scope and blocked product decisions. | Yes, commit 2 |
| `docs/architecture/WF-2.1-IMPLEMENTATION-REPORT.md` | Untracked | ACCEPTANCE/ARCHITECTURE DOCUMENTATION | WF-2.1 implementation and self-audit claims. | Yes, commit 2 |
| `docs/architecture/WF-2.1-INDEPENDENT-ACCEPTANCE-AUDIT.md` | Untracked | ACCEPTANCE/ARCHITECTURE DOCUMENTATION | Independent WF-2.1 acceptance audit, P2/P3 findings, commit readiness. | Yes, commit 2 |
| `docs/architecture/T3-4A-SCOPE-AND-READINESS-REPORT.md` | Untracked | UNRELATED PRE-EXISTING WORK | Separate T3-4A planning report; not part of accepted Journey scope. | No |
| `docs/architecture/WF-0-PRODUCT-DECISION-REGISTER.md` | Untracked | UNRELATED PRE-EXISTING WORK | Pre-existing product decision register; not created by this implementation. | No |
| `docs/architecture/WORKSTATION-AUTONOMOUS-IMPLEMENTATION-PLAN.md` | Untracked | UNRELATED PRE-EXISTING WORK | Pre-existing Workstation plan and WF-2.1 scope source; preserved as found. | No |
| `docs/product/RESEARCHFLOW-EXISTING-SYSTEM-INTEGRATION.md` | Untracked | UNRELATED PRE-EXISTING WORK | Pre-existing product document. | No |
| `docs/product/RESEARCHFLOW-PRODUCT-VISION.md` | Untracked | UNRELATED PRE-EXISTING WORK | Pre-existing product document. | No |
| `docs/product/RESEARCHFLOW-UX-ARCHITECTURE.md` | Untracked | UNRELATED PRE-EXISTING WORK | Pre-existing product document. | No |
| `docs/product/RESEARCHFLOW-UX-IMPLEMENTATION-ROADMAP.md` | Untracked | UNRELATED PRE-EXISTING WORK | Pre-existing product document. | No |

No path was classified `UNCERTAIN - DO NOT STAGE`.

The final execution report itself was created after the two commits. It was
untracked while the pre-publication state was verified and is included in the
subsequent documentation-only commit.

---

## C. Commit structure

Two implementation/acceptance commits were created before this report. The
preferred three-way WF-1 / WF-1.1 / WF-2.1 split was not safe because the
accepted layers share final-state files:

- `apps/web/lib/journey.ts` contains WF-1 domain/service behavior, WF-1.1
  canonical authorization and advisory-lock fixes, and WF-2.1 cursor/page/focus
  code in one untracked final-state file.
- `apps/web/components/journey-workstation.tsx`, the route tests, the Journey DB
  tests, `journey.ts` core rules, and the message catalogues similarly carry more
  than one accepted layer.
- There is no committed pre-WF-1.1 or pre-WF-2.1 version of those files from
  which truthful intermediate commits could be derived.

Splitting by file would therefore have produced misleading or broken intermediate
commits. The implementation was committed as one coherent stage, with the
acceptance documentation separated into a second, independently reviewable
commit.

### Commit 1

- **SHA:** `6198d1e`
- **Message:** `feat(journey): add collaborative journey with bounded secure pagination`
- **Files:** 29 implementation, test, schema, migration, localization, and
  integration files listed in section B.
- **Scope:** The complete accepted Journey stack:
  - WF-1 Workspace-authoritative paths, nodes, activities, UI, schema, and
    migration.
  - WF-1.1 canonical-resource authorization, activity visibility, and
    path-lock concurrency remediation.
  - WF-2.1 bounded per-path reads, AES-GCM cursors, chunked target/participant
    loading, focus beyond page 1, load-more, and stable URL selection.
- **Grouping reason:** Every intermediate commit must build and tell the truth.
  The shared final-state files cannot be decomposed without fabricating earlier
  versions or modifying implementation code during the commit operation.

### Commit 2

- **SHA:** `2472e89`
- **Message:** `docs(journey): record remediation and acceptance evidence`
- **Files:** The six WF-1/WF-1.1/WF-2.1 remediation, readiness, implementation,
  and acceptance reports listed in section B.
- **Scope:** Documentation only.
- **Grouping reason:** Keeps reviewable acceptance evidence separate from the
  implementation while preserving the historical WF-1 failure audit and the
  later WF-1.1 fix verification.

### Publication commit

A third documentation-only commit contains this corrected report. Its SHA is not
claimed here; the SHA and final remote synchronization are reported after the
push. That commit contains only
`docs/architecture/FINAL-COMMIT-AND-PUSH-REPORT.md`.

---

## D. Verification

All commands were run from `/home/mehd/Researcher_Lab/paper-viewer`, except where
noted. Verification used isolated disposable databases
`wf_final_commit_verify` and `wf_final_commit_verify_test`. The development
database was never migrated.

| Check | Exact command | Result |
|---|---|---|
| Core tests | `pnpm --filter @paper-viewer/core test` | Exit 0; 17 files, 156 tests passed |
| DB tests | `pnpm --filter @paper-viewer/db test` | Exit 0; 14 passed / 13 skipped files; 90 passed / 178 skipped tests |
| Web tests | `pnpm --filter @paper-viewer/web test` | Exit 0; 138 passed / 30 skipped files; 1149 passed / 256 skipped tests |
| Journey DB tests | `JOURNEY_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/wf_final_commit_verify_test pnpm --filter @paper-viewer/web exec vitest run lib/journey.db.test.ts` | Exit 0; 24/24 passed |
| Journey route tests | `pnpm --filter @paper-viewer/web exec vitest run 'app/api/w/[workspaceId]/journey/route.test.ts'` | Exit 0; 13/13 passed |
| Activities route tests | `pnpm --filter @paper-viewer/web exec vitest run app/api/activities/route.test.ts` | Exit 0; 8/8 passed |
| Lint / typecheck | `pnpm -r lint` | Exit 0; core, storage, db, web passed |
| Prisma validation | `DATABASE_URL=… DIRECT_URL=… pnpm --filter @paper-viewer/db exec prisma validate --schema prisma/schema.prisma` | Exit 0; schema valid |
| Migration status | `DATABASE_URL=… DIRECT_URL=… pnpm --filter @paper-viewer/db exec prisma migrate status --schema prisma/schema.prisma` | Exit 0; 60 migrations found, up to date |
| Migration diff | `prisma migrate diff --from-url … --to-schema-datamodel prisma/schema.prisma --script` | Exit 0; empty migration |
| Production build | `DATABASE_URL=… DIRECT_URL=… AUTH_SECRET=… INGEST_API_KEY=… APP_URL=… NEXT_PUBLIC_AUTO_GENERATE_INTRO=off pnpm --filter @paper-viewer/web build` | Exit 0; `/w/[workspaceId]/journey` compiled |
| Playwright | `DATABASE_URL=… DIRECT_URL=… AUTH_SECRET=… INGEST_API_KEY=… APP_URL=… NEXT_PUBLIC_AUTO_GENERATE_INTRO=off pnpm --filter @paper-viewer/web exec playwright test tests/journey.spec.ts` | Exit 0; 4/4 passed |
| Staged diff whitespace | `git diff --cached --check` | Exit 0 |
| Working diff whitespace | `git diff --check` | Exit 0 |
| Migration checksum | `sha256sum packages/db/prisma/migrations/20261206150000_wf1_journey_foundation/migration.sql` | `463a1bec0c3b3e5e578b2d5037ccff369819a1890afdd4362ff1a15ba44a91d4` |

### Environmental test note

The first Journey DB test attempt used the database name
`wf_final_commit_verify`. The suite correctly refused to run destructive tests
because its name did not contain `test` or `journey`. This was a test-harness
guard, not an implementation failure. The database was recreated as
`wf_final_commit_verify_test`, all 60 migrations were applied, and the suite then
passed 24/24.

### Database preservation

| Item | Before | After |
|---|---|---|
| Development database | `paper_viewer_l1a09_e2e`: 54 migrations, no `JourneyPath` | Unchanged: 54 migrations, no `JourneyPath` |
| Disposable verification DBs | None | Created, migrated, used, and dropped |
| Verification DBs remaining | None | None |

No migration was applied to the development database. No formatter, reset,
clean, stash, rebase, or history rewrite was executed.

---

## E. Push result

The remote feature branch was fetched before pushing. It remained at the initial
baseline commit, and the remote was an ancestor of local HEAD, so no forced or
non-fast-forward update was needed.

| Item | Value |
|---|---|
| Remote | `origin` (`https://github.com/mehdiFeghhi/ResearchFlow.git`) |
| Branch | `feat/t3-3-chunk-persistence` |
| Push command | `git push origin feat/t3-3-chunk-persistence` |
| Push type | Normal fast-forward: `5b4416b..2472e89` |
| Force push | No |
| Pushed implementation commit | `6198d1e` |
| Pushed acceptance-documentation commit | `2472e89` |
| Pre-publication remote branch SHA | `2472e89e5a23b9e4218ed1067574a6ec7f98245f` |
| Pre-publication local HEAD | `2472e89e5a23b9e4218ed1067574a6ec7f98245f` |
| Pre-publication upstream HEAD | `2472e89e5a23b9e4218ed1067574a6ec7f98245f` |
| Pre-publication local vs upstream | `0 0` (equal) |

No implementation or acceptance-documentation commit remained unpushed at that
point. The follow-up report commit is pushed separately; its SHA and final
synchronization are reported after that push. `main` was not modified or merged.

---

## F. Preserved work

The following pre-existing untracked work was intentionally excluded and remains
untouched in the working tree:

- `docs/architecture/T3-4A-SCOPE-AND-READINESS-REPORT.md`
- `docs/architecture/WF-0-PRODUCT-DECISION-REGISTER.md`
- `docs/architecture/WORKSTATION-AUTONOMOUS-IMPLEMENTATION-PLAN.md`
- `docs/product/RESEARCHFLOW-EXISTING-SYSTEM-INTEGRATION.md`
- `docs/product/RESEARCHFLOW-PRODUCT-VISION.md`
- `docs/product/RESEARCHFLOW-UX-ARCHITECTURE.md`
- `docs/product/RESEARCHFLOW-UX-IMPLEMENTATION-ROADMAP.md`

This report was untracked at the verified pre-publication state and is included
in the subsequent documentation-only commit.

The working tree is not clean because the preserved pre-existing work above
remains untracked. No pre-existing user work was committed, deleted, overwritten,
staged, reset, or cleaned.

---

## G. Known limitations

The accepted statuses remain **CONDITIONAL PASS**. Conditional acceptance means
the blockers were fixed and the remaining limitations are documented; it does
not mean every limitation was fixed.

### WF-1 / WF-1.1 follow-up dispositions

WF-1 initially failed on four blockers. WF-1.1 independently verified all four
fixed (`JAA-SEC-001`, `JAA-SEC-002`, `JAA-CONC-001`, `JAA-CONC-002`) and ended in
`CONDITIONAL PASS`. The table below accounts for every remaining WF-1.1 finding.
"Open" means the WF-2.1 implementation and acceptance audit contain no evidence
of a fix; absence of a regression is not treated as resolution.

| Finding | Original severity and description | Disposition | WF-2.1 evidence | Remaining limitation / follow-up |
|---|---|---|---|---|
| `JAA-PERF-001` | **P2** - Unbounded single-path snapshot; 9,000-10,000 TASK nodes failed with PostgreSQL `54001 stack depth limit exceeded`. | **Fixed for the original failure; superseded by a new P2.** | WF-2.1 audit section 10.1 measured a 10,000-node path at 200 snapshot nodes / 5 queries / 60 ms / 127,314 bytes, and 50 pages / 10,000 unique nodes / 2,948 ms for full traversal; the `54001` failure did not reproduce. Implementation report section 12.1 records the same bounded result. | The original single-path failure is removed, but many-path aggregate amplification remains as `WF21-AUDIT-PERF-001` below; there is no global path-count cap. |
| `JAA-DATA-001` | **P2** - Orphan `JourneyPathNode` rows survive canonical hard deletion; reads omit them but there is no cleanup job. | **Open / deferred.** | WF-2.1 implementation report section 17 lists orphan Journey nodes and reconciliation as still-tracked WF-1 follow-ups; the independent audit section 16 repeats this. WF-2.1 is read-only and added no deletion/reconciliation path. | Reconciliation or owner-safe cleanup remains; owners can remove an orphan only by opaque node id. |
| `JAA-LIFECYCLE-001` | **P3** - Hidden membership is not discoverable in the UI; the owner needs an opaque node id. | **Open / deferred.** | WF-2.1 implementation report section 17 and audit section 16 list hidden-membership discovery as still tracked. No hidden-membership UI or reconciliation surface was added. | Owner-only hidden-membership surface or safe reconciliation remains. |
| `JAA-CONC-003` | **P2/P3 accepted** - A canonical permission change after add authorization can create a hidden membership; no disclosure or canonical mutation. | **Unchanged / accepted.** | WF-2.1 implementation report section 11 states its changes are read-only, existing locks are untouched, and no new mutation path or lock order was added. The independent audit section 13 found no canonical authorization regression. | Cross-domain lock or periodic reconciliation remains necessary only if strict consistency is required. |
| `JAA-ACTIVITY-SIDE-001` | **P3** - Activity filtering after pagination exposes hidden-event existence/timing through empty pages and non-null cursors; no identity/content leak. | **Open.** | `apps/web/app/api/activities/route.ts:64-100` still paginates with `listActivities` before applying paper and Journey visibility filters. WF-2.1 implementation report section 17 still lists the Activity pagination side-channel as a tracked WF-1 follow-up. | Filter before pagination or backfill filtered pages. |
| `JAA-POSITION-SIDE-001` | **P3** - Snapshot position gaps reveal the existence and relative ordering of hidden nodes; no identity/content leak. | **Open; related to `WF21-AUDIT-META-001`.** | The snapshot builds visible DTOs from stored `position` values (`apps/web/lib/journey.ts:1039-1045`) without normalizing gaps. WF-2.1 implementation report section 16.5 accepts position gaps as part of the bounded-truncation side-channel; the independent audit documents the related `WF21-AUDIT-META-001`. | Normalize visible positions or explicitly accept the gap side-channel; WF-2.1 did not fix it. |
| `JAA-DB-001` | **P3** - No unique `(pathId, position)` constraint; the service lock keeps positions unique. | **Open / deferred.** | The Journey migration creates only a non-unique `JourneyPathNode(workspaceId, pathId, position)` index; WF-2.1 implementation report section 7 records no schema or migration change and explicitly leaves the existing index/constraint unchanged. | Add a constraint/renumber strategy or document the tie-break; service locking remains the only protection. |
| `JAA-DB-002` | **P3** - No Journey enum-parity test; values matched by inspection and SQL. | **Open / deferred.** | `packages/db/tests/enum-parity.test.ts` still covers only ReadingState, WorkspaceRole, LabelScope, and AnnotationType. No Journey enum parity test appears in the WF-2.1 test changes (implementation report section 6.2). | Add Journey enum-parity coverage. |
| `JAA-MAINT-001` | **P3** - `getReadingReport` / `getResearchFinding` duplicate the canonical predicate instead of calling the shared builder; future drift risk. | **Open.** | `apps/web/lib/research-outputs.ts:452-510` still inlines the anchored-Paper predicate, while `buildResearchOutputVisibilityWhere` exists at line 335. WF-2.1 did not change these read functions. | Reuse the shared builder. |
| `JAA-ROUTE/UI` | **P3** - URL selection, generic inspector links, session-default routing outside `/w`, and repeated multi-Workspace browser coverage remained. | **Partially addressed; remaining coverage tracked by `WF21-AUDIT-UX-002` and `WF21-AUDIT-TEST-001`.** | WF-2.1 added stable path/entity URL state and focus/load-more; the committed Playwright suite passed 4/4 covering deep-link selection, load-more, owner controls, and 390 px responsiveness (WF-2.1 audit section 12.1). The audit also verified deep-link refresh and Workspace switching manually (section 12.2). | Per-click back/forward restoration is still absent; the stale Workspace-switch error remains; session-default routing outside `/w` and repeated multi-Workspace coverage were not independently re-audited. |
| Verification gaps | **P3** - Full Playwright, keyboard/screen-reader, 10k client render, and full archived-Workspace UI E2E were not run. | **Partially addressed.** | The four committed Playwright tests pass (WF-2.1 audit section 12.1), and the audit performed additional browser checks (section 12.2). | `WF21-AUDIT-TEST-001` remains: workspace switching, back/forward, empty/error, team lens, archived-path UI, invalid deep links, and participant filtering are not in the committed suite. Keyboard/screen-reader and 10k client-render coverage remain unverified. |

### WF-2.1 P2

`WF21-AUDIT-PERF-001` - path-count query amplification remains open:

- 20 paths x 200 nodes: 57 queries, 665 ms, approximately 2.48 MB.
- 50 paths x 200 nodes: 141 queries, 2.63 s, approximately 6.21 MB.
- The snapshot performs one page query per visible path plus participant
  batches, and there is no total path-count cap.
- This is a documented scalability/reliability follow-up for the accepted
  small-team scope, not a P0/P1 blocker. No fix was attempted during this commit
  operation.

### WF-2.1 P3

The following documented P3 findings remain open:

- `WF21-AUDIT-UX-001` - Stale selection error after Workspace switching from an
  entity deep link.
- `WF21-AUDIT-UX-002` - No per-click browser back/forward restoration of node
  selections.
- `WF21-AUDIT-UX-003` - Focus-window context/count ambiguity when deep-linking
  beyond the first page.
- `WF21-AUDIT-META-001` - `hasMoreNodes` / empty-page existence side channel for
  hidden rows.
- `WF21-AUDIT-API-001` - Empty cursor service/API inconsistency (`""` treated as
  absent by the service, rejected by the API).
- `WF21-AUDIT-TEST-001` - Playwright coverage gaps for workspace switching,
  back/forward, empty/error states, team lens, archived-path UI, invalid deep
  links, and participant filtering.
- Test cursor-secret fallback risk when `AUTH_SECRET` is absent; the cursor is not
  an authorization token, but a dedicated required secret remains a hardening
  recommendation.

### Accepted cursor risks

The WF-2.1 audit also documented, and this commit does not change:

- No cursor expiration.
- No viewer binding; replay is re-authorized per page.
- No limit binding; the cursor is a position token.
- A client may retain already-delivered page data after authorization is
  revoked until refresh; subsequent pages are re-authorized.

No finding above was silently removed, downgraded, or represented as fixed.

---

## H. Final status

**COMMITTED AND PUSHED SUCCESSFULLY**

- Implementation commit `6198d1e` and acceptance-documentation commit `2472e89`
  are on `origin/feat/t3-3-chunk-persistence`.
- The verified pre-publication state ended with local HEAD equal to upstream HEAD
  at `2472e89e5a23b9e4218ed1067574a6ec7f98245f`.
- This report is included in the subsequent documentation-only commit; that
  commit's SHA and final remote synchronization are reported after its push, not
  claimed here.
- The working tree retains the intentionally preserved pre-existing untracked
  work; this report is included in the follow-up commit rather than left
  untracked.
- No merge into `main` and no force push or history rewrite occurred.

*End of report.*
