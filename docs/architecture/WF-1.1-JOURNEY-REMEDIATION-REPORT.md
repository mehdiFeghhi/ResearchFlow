# WF-1.1 — Research Journey Foundation Remediation Report

**Document type:** Implementation and self-audit report
**Date:** 2026-12-07
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**HEAD at start and end:** `5b4416bc46972828f3e1cbf204572734ed4a7b39`
**Mission:** remediate the blocking Journey Foundation findings from
`docs/architecture/WF-1-JOURNEY-INDEPENDENT-ACCEPTANCE-AUDIT.md`
**Commit / push:** none

---

## 1. Initial Git State

| Item | Observed value |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `5b4416bc46972828f3e1cbf204572734ed4a7b39` |
| Main relationship | `main...HEAD` = `0 1`; HEAD one commit ahead, main has no unique commits |
| Tracked modifications | Journey implementation files plus `app-shell`, `workspace-switcher`, messages, `core/package.json`, Prisma schema |
| Staged changes | None |
| Pre-existing untracked documents | `docs/product/`, WF-0 register, T3-4a report, implementation plan, acceptance audit |
| Database state | Existing dev database was read only; all mutation tests used disposable databases |

No reset, clean, stash, branch switch, rebase, commit, or push was performed.
No unrelated T3-3 implementation was modified.

---

## 2. Findings Addressed

| Finding | Status | Summary |
|---|---|---|
| `JAA-SEC-001` | **FIXED** | Journey reports/findings now use the same anchored-Paper visibility rule as canonical ResearchOutput APIs. |
| `JAA-SEC-002` | **FIXED** | Journey Activity rows are filtered through canonical resource and path visibility before leaving the Activity API. |
| `JAA-CONC-001` | **FIXED** | Archive/restore and all path/node mutations now share one per-path advisory lock, with active-state checks after lock acquisition. |
| `JAA-CONC-002` | **FIXED** | `removeJourneyNode` now takes the same path lock as reorder/add/status. |
| `JAA-CONC-003` | **PARTIALLY FIXED** | Canonical authorization now occurs after the path lock in add-node; cross-domain permission changes after authorization remain a documented TOCTOU limitation. |
| `JAA-AUDIT-001` | **FIXED** | Journey Activity types are in the application union and `/api/activities` allowlist; Journey rows use the shared Activity recording path. |
| `JAA-DATA-001` | **DEFERRED** | Orphan polymorphic rows after canonical hard deletion remain possible; a lifecycle/reconciliation design is proposed, not invented here. |
| `JAA-LIFECYCLE-001` | **DEFERRED** | Owner can remove a hidden membership by opaque node id through the service/API; no UI discovery surface was added. |
| `JAA-PERF-001` | **DEFERRED** | Journey snapshot remains unbounded; no compatible pagination design was introduced in this remediation. |
| `JAA-API-003` | **FIXED** | `includeArchived=1` is now accepted alongside `true`. |
| `JAA-API-002` | **PARTIALLY FIXED** | Route tests now cover PATCH path, PATCH node status, DELETE, and move; archived-Workspace E2E remains unverified. |
| `JAA-DB-001` | **DEFERRED** | Position uniqueness remains service-enforced/deterministic; no schema redesign. |
| `JAA-DB-002` | **DEFERRED** | No new Journey enum-parity test; no schema change was needed for this remediation. |

---

## 3. Root Causes and Implementation Decisions

### 3.1 JAA-SEC-001 — Canonical anchored-Paper visibility

**Root cause**

`apps/web/lib/journey.ts` used the core D-02 predicate
`visibleResearchOutputWhere(viewerId)` directly for reports and findings. That
predicate answers only “is the report’s own visibility scope readable?” It does
not apply the existing canonical ResearchOutput rule that also requires the
anchored `WorkspacePaper` to have a Library resource readable by the viewer.

The same omission existed in:

- `loadReportTargets`
- `loadFindingTargets`
- `listJourneyCandidates` REPORT/FINDING
- `authorizeEntity` REPORT/FINDING
- the selected `paperTitle` in target metadata

The canonical service already had the correct conjunction in
`apps/web/lib/research-outputs.ts`:

```ts
AND: [
  visibleResearchOutputWhere(viewerId),
  {
    OR: [
      { paperId: null },
      { paper: { libraryResource: { is: libraryResourceReadScopeWhere(viewerId) } } }
    ]
  }
]
```

**Decision**

Extract that existing predicate as
`buildResearchOutputVisibilityWhere(viewerId)` and use it everywhere Journey
touches a report or finding. No weaker copy was created.

Changes:

- `apps/web/lib/research-outputs.ts:328-368` — exported shared predicate and
  reused it inside the existing canonical `visibleWhere`.
- `apps/web/lib/journey.ts:392-450` — report/finding target loaders.
- `apps/web/lib/journey.ts:853-890` — report/finding candidate loaders.
- `apps/web/lib/journey.ts:1106-1133` — report/finding add authorization.

Because the target loaders no longer return an inaccessible report/finding,
the node is absent before counts, participant grouping, inspector metadata, and
`paperTitle` composition. Candidate lists use the same predicate.

### 3.2 JAA-SEC-002 — Activity metadata leak

**Root cause**

Journey Activity creation wrote directly through `db.activity.create` and
included raw metadata `{ pathId, entityType, entityId }`. The general Activity
API only filtered `metadata.paperId` or paper-like resource types, so a private
Paper’s `entityId` passed through unchanged. Journey types were also absent
from the application `ActivityType` union and the route allowlist.

**Decision**

Keep metadata for owner history and future administrative reporting, but apply
a read-time, canonical-visibility projection using the requesting user’s
context. Also normalize Journey event creation through the existing
`recordActivity` path so metadata goes through the established sanitizer.

Changes:

- `apps/web/lib/journey.ts:899-927` — `writeActivity` now calls `recordActivity`.
- `apps/web/lib/journey.ts:502-639` — `filterVisibleJourneyActivities` batches
  referenced paths/nodes, resolves canonical targets with the existing Journey
  loaders, and filters:
  - archived paths not owned by the viewer;
  - node events whose canonical entity is not readable;
  - removed-node events using their metadata only when the canonical target is
    readable.
- `apps/web/app/api/activities/route.ts:31-35, 95-100` — Journey types accepted;
  Journey filter applied after the existing paper filter.
- `apps/web/lib/background/activities.ts:40-44` — Journey values added to the
  application `ActivityType` union.

This preserves legitimate owner history while preventing a non-reader from
obtaining the private Paper id, report/finding id, title, or existence through
the Activity API.

### 3.3 JAA-CONC-001 / JAA-CONC-002 — Path lock consistency

**Root cause**

`updateJourneyPath` did not take the per-path advisory lock, while
`addJourneyNode` checked `archivedAt` before acquiring that lock. `remove` did
not take the lock at all. An add-node transaction could therefore read an active
path, block on the lock, and commit after another transaction archived the path.

**Decision**

Use one lock order for every path/node mutation:

1. acquire `pg_advisory_xact_lock(hashtext('journey-path:<pathId>'))`;
2. read the owned path;
3. check owner and `archivedAt`;
4. authorize canonical entity where relevant;
5. mutate children and write Activity;
6. commit.

`loadOwnedPath` now accepts `lock: true`; all path/node mutations pass it.
`updateJourneyPath` (rename/color/archive/restore), add, status, move, and remove
all use the same lock. `createJourneyPath` keeps its separate per-owner color
lock and does not need a path lock because the path does not yet exist.

Changes:

- `apps/web/lib/journey.ts:929-960` — `loadOwnedPath` lock support.
- `apps/web/lib/journey.ts:1006-1058` — path updates lock first.
- `apps/web/lib/journey.ts:1147-1199` — add locks before active-state check and
  canonical authorization.
- `apps/web/lib/journey.ts:1210+` — status, move, and remove all lock first.

This establishes the invariant: a mutation that requires an active path cannot
commit after that path has become archived.

### 3.4 Activity type consistency

- Added all eight Journey Activity values to the `ActivityType` union.
- Added all eight to the `/api/activities` allowlist.
- Valid Journey filters now return `200`; invalid types remain `400`.
- Existing non-Journey event types are untouched.

### 3.5 Non-blocking API consistency

`GET /journey` now accepts `includeArchived=1` as well as `true`, matching the
existing endpoint convention.

---

## 4. Files Changed

### Implementation

| Path | Change |
|---|---|
| `apps/web/lib/research-outputs.ts` | Exported shared ResearchOutput visibility predicate; canonical service reuses it. |
| `apps/web/lib/journey.ts` | Report/finding visibility; read-time Journey Activity filter; shared Activity recording; consistent path locks; lock-before-authorization. |
| `apps/web/app/api/activities/route.ts` | Journey Activity allowlist and Journey visibility filtering. |
| `apps/web/lib/background/activities.ts` | Journey values added to `ActivityType`. |
| `apps/web/app/api/w/[workspaceId]/journey/route.ts` | `includeArchived=1` support. |

### Tests

| Path | Change |
|---|---|
| `apps/web/lib/journey.db.test.ts` | Added anchored-Paper report/finding fixtures, canonical parity test, Activity visibility test, all-event coverage, orphan lifecycle test, and seven concurrency scenarios. |
| `apps/web/app/api/activities/route.test.ts` | Journey type filter and Journey visibility helper tests. |
| `apps/web/app/api/w/[workspaceId]/journey/route.test.ts` | PATCH path, PATCH node, DELETE, move, validation, and `includeArchived=1` tests. |

### Documentation

| Path | Change |
|---|---|
| `docs/architecture/WORKSTATION-AUTONOMOUS-IMPLEMENTATION-PLAN.md` | Corrected the hidden-membership limitation description. |
| `docs/architecture/WF-1.1-JOURNEY-REMEDIATION-REPORT.md` | This report. |

---

## 5. Database and Migration Changes

**None.** The remediation required no Prisma schema, migration, enum, index, or
constraint change. The existing Journey migration remains authoritative.

Verification was rerun to ensure the unchanged schema still matches both a
fresh database and the expected existing migration history.

---

## 6. Regression Tests Added

### JAA-SEC-001

- Private Paper + WORKSPACE report/finding added to a path.
- B’s canonical report/finding lists hide both.
- B’s Journey snapshot hides both and does not contain their titles.
- B’s candidate lists hide both.
- Shared-Paper report/finding remains visible to B.
- Alice still sees her own private-anchored outputs.

### JAA-SEC-002

- Journey Activity rows are filtered for B:
  - private Paper event absent;
  - private anchored report/finding events absent;
  - shared Paper event present;
  - Alice retains the private event in her own view.
- Activity type filter accepts `JOURNEY_NODE_ADDED`.
- Route test verifies the Journey visibility helper runs after paper filtering.

### JAA-CONC-001 / 002

Committed DB tests:

1. Add versus archive.
2. Reorder versus archive.
3. Status update versus archive.
4. Remove versus reorder.
5. Two concurrent removes.
6. Two concurrent same-entity additions.
7. Two concurrent moves.

The add/archive test asserts that if a node exists after the race, its
`createdAt` is not later than the path’s `archivedAt`.

### JAA-DATA-001 / lifecycle

- Create a node, hard-delete the canonical Topic, verify the node is omitted but
  still present, then remove it by opaque node id.
- This documents the deferred cleanup behavior without weakening canonical
  authorization.

### Activity coverage

- Path create, rename, color change, archive, restore.
- Node add, status change, move, remove.
- All expected Journey Activity types emitted with actor snapshot.

---

## 7. Concurrency Strategy

### Invariant

All mutations that depend on an existing path’s active state acquire the same
PostgreSQL transaction-level advisory lock before reading that state:

```sql
SELECT pg_advisory_xact_lock(hashtext('journey-path:' || pathId));
```

### Operations using the lock

- `updateJourneyPath` — rename, color, archive, restore.
- `addJourneyNode`.
- `updateJourneyNodeStatus`.
- `moveJourneyNode`.
- `removeJourneyNode`.

### Lock order

Only one path lock is held per transaction. There is no nested path lock and no
lock inversion between path mutations. `createJourneyPath` uses a separate
per-workspace/owner color lock; it does not touch path children.

### Active-state check

The path is read after lock acquisition, and `archivedAt` is checked from that
read. An operation cannot rely on a pre-lock read to decide whether it may mutate
an active path.

### Tested results

- Add/archive race: add either rejects `409 PATH_ARCHIVED` or commits before
  archive; no node commits after archive in the test.
- Reorder/archive: no deadlock; positions remain unique.
- Status/archive: status either commits before archive or rejects with a
  JourneyError.
- Remove/reorder, two removes, two adds, two moves: no database error or
  duplicate membership; positions remain unique where applicable.

---

## 8. Security Behavior After Correction

### JAA-SEC-001

Confirmed post-fix:

- Canonical `/reports` and `/findings` hide the private-anchored outputs.
- Journey snapshot hides them.
- Journey candidate lists hide them.
- The private Paper title does not appear in the Journey payload.
- Shared-Paper outputs remain visible.
- Owner retains access to their own private-anchored outputs.

Actual post-fix HTTP probe:

```text
journey nodes: []
candidate REPORT: []
candidate FINDING: []
canonical reports: {"items":[]}
canonical findings: {"items":[]}
```

### JAA-SEC-002

Actual post-fix HTTP probe for an active member B:

```text
activity types: ["JOURNEY_PATH_CREATED"]
activity leak: false
GET /api/activities?type=JOURNEY_NODE_ADDED → 200
```

The private Paper, private report, and private finding IDs and titles were absent
from B’s Activity response, while Alice retained ownership history.

### Preserved invariants

- Path visibility still does not grant canonical resource access.
- Canonical resource access still does not grant path ownership.
- Workspace isolation and archived-Workspace write rejection are unchanged.
- D-02 remains authoritative for personal content.
- No canonical entity was duplicated.
- No new graph store or global lock was introduced.

---

## 9. Test Execution Results

### Unit and suite tests

| Command | Result |
|---|---|
| `pnpm --filter @paper-viewer/core test` | **156 passed**, exit 0 |
| `pnpm --filter @paper-viewer/db test` | **90 passed**, 178 DB-gated skipped, exit 0 |
| `pnpm --filter @paper-viewer/web test` | **1145 passed**, 253 skipped, exit 0 |
| Journey DB test with `JOURNEY_TEST_DATABASE_URL` | **21 passed**, exit 0; repeated three times consecutively with 21/21 each run |
| `pnpm --filter @paper-viewer/web exec vitest run 'app/api/w/[workspaceId]/journey/route.test.ts'` | **9 passed**, exit 0 |
| `pnpm --filter @paper-viewer/web exec vitest run app/api/activities/route.test.ts` | **8 passed**, exit 0 |

### Static and build checks

| Command | Result |
|---|---|
| `pnpm -r lint` | All four workspaces passed, exit 0 |
| `prisma validate` | Schema valid |
| `prisma migrate deploy` on fresh database | All migrations applied |
| `prisma migrate deploy` on existing-history copy | Six pending migrations applied |
| `prisma migrate diff` fresh → schema | No difference detected |
| `prisma migrate diff` history copy → schema | No difference detected |
| `pnpm --filter @paper-viewer/web build` | Production build succeeded; `/w/[workspaceId]/journey` compiled |

### Post-fix validation harness

| Scenario | Result |
|---|---|
| Canonical report/finding visibility vs Journey | Aligned: only shared-Paper outputs visible |
| Candidate list | Aligned: private anchored outputs absent |
| Activity as non-reader | Private Paper/report/finding ids and titles absent |
| Activity as owner | Private events retained |
| Archive/add race | Add committed before archive; `createdAt <= archivedAt` |
| Concurrent same-entity adds | One membership |
| Two removes / remove-reorder / two moves | No unexpected database errors; positions unique |

### Focused browser/API checks

Executed against a real Next.js server and real database:

```text
PASS: non-owner cannot see private report title
PASS: non-owner cannot see private finding title
PASS: non-owner cannot see private paper title
PASS: non-owner sees no add-node control
PASS: non-owner sees no archive control
PASS: activity API returns 200
PASS: activity API does not expose private ids
PASS: activity API does not expose private titles
PASS: activity API accepts Journey type filter
PASS: owner sees private anchored report/finding
```

An earlier combined browser script’s 800 ms archive-rail assertion was
timing-sensitive and was not used as acceptance evidence. Archive/restore is
covered by the service DB tests and the API returned `200`; browser archive/
remove/reorder were not exhaustively re-run after remediation.

### Tests not executed

- Full Playwright suite.
- Browser visual checks at all named breakpoints.
- Archived-Workspace Journey E2E.
- 10,000-node load test.
- Cross-domain canonical-permission-change race under a controlled cross-domain
  lock.

These are documented as verification gaps, not PASS claims.

---

## 10. Remaining Limitations

### `JAA-DATA-001` — orphan nodes are deferred

Canonical hard deletion still leaves a `JourneyPathNode` row. Reads omit it and
do not error; the owner can remove it by opaque node id. A cleanup/reconciliation
design is still required.

### `JAA-LIFECYCLE-001` — hidden membership discovery is deferred

The server supports opaque deletion of a hidden node for the owner. The UI does
not expose hidden memberships, so an owner who has lost access and forgotten the
node id cannot remove it from the UI.

### `JAA-PERF-001` — unbounded snapshots are deferred

The snapshot still returns all nodes for visible paths. No breaking pagination
change was introduced in this remediation. The prior measurement was 1,000
nodes, 701,820 bytes, 140 ms, 5 query events. A compatible bounded-window design
remains follow-up work.

### `JAA-CONC-003` — cross-domain TOCTOU

Add-node canonical authorization now happens under the path lock, but canonical
permission changes are not locked by the same transaction. A permission change
between authorization and insert can still create a hidden membership. This is
not a disclosure because reads re-authorize, but a cross-domain lock or
reconciliation is still required for strict consistency.

### Route/UI gaps

- Existing routes outside `/w/[workspaceId]` remain session-default routed.
- Selection is not URL-addressable.
- Inspectors link to generic task/topic/report/finding lists.
- Journey snapshot remains unpaginated.

---

## 11. Unresolved Risks

| Risk | Classification | Handling |
|---|---|---|
| Cross-domain canonical permission change after add authorization | Lifecycle/TOCTOU, non-blocking | Documented; hidden node reads fail closed |
| Orphan rows after canonical hard delete | Data hygiene, non-blocking | Omitted from reads; opaque removal supported |
| Hidden membership not discoverable in UI | UX, non-blocking | Deferred owner-safe surface |
| Unbounded snapshot payload | Performance, non-blocking | Follow-up pagination |
| Browser archive/remove/reorder not re-run post-fix | Verification gap, non-blocking | Service/API tests cover behavior |

No new P0 or P1 security/data-integrity defect was identified by the self-audit.

---

## 12. Self-Audit

### JAA-SEC-001

- Reconstructed the original private-Paper report/finding scenario.
- Verified canonical endpoints, Journey snapshot, candidates, and add
  authorization all use the same predicate.
- Verified no `paperTitle` leak.
- Verified positive shared-Paper visibility.
- Inspected participant/count composition: hidden nodes are absent before
  grouping.
- Alternative paths inspected: `loadReportTargets`, `loadFindingTargets`,
  candidate switch, `authorizeEntity`. All four are fixed.

### JAA-SEC-002

- Reconstructed the original private-Paper Activity leak with a real signed
  cookie and HTTP request.
- Verified Event type allowlist and valid filter behavior.
- Verified owner retains the event; non-reader does not.
- Inspected path events and node remove/status/move events: they are filtered by
  path visibility and canonical node target.
- Verified existing non-Journey Activity behavior is untouched.

### JAA-CONC-001

- Reconstructed the archive/add race with an external advisory lock.
- Verified add and archive both use the same lock.
- Verified node timestamp is not after archive timestamp when add succeeds.
- Verified status/reorder races, two removes, two adds, two moves.
- Inspected lock order: one path lock per transaction, no nested path locks.
- Remaining cross-domain canonical TOCTOU documented, not hidden.

### Regression review

- Full core/db/web suites, lint, build, schema validation, and migrate diff pass.
- No canonical entity copy or new graph store was added.
- No existing product decision was reopened.
- No unrelated T3-3 code was changed.

### Self-audit verdict

**REMEDIATION PASS**

All three original blocking findings are fixed and verified. Remaining issues are
non-blocking limitations or explicit follow-up work.

---

## 13. Recommended Next Step

1. Run a fresh independent acceptance re-audit of `JAA-SEC-001`,
   `JAA-SEC-002`, and `JAA-CONC-001`.
2. Add a compatible bounded Journey-read design for `JAA-PERF-001`.
3. Design owner-safe hidden-membership discovery and orphan reconciliation
   (`JAA-DATA-001`, `JAA-LIFECYCLE-001`).
4. Add archived-Workspace and full browser/Playwright coverage.
5. Only then proceed to Journey strengthening or Task/Project management.

---

## 14. Final Verdict

### REMEDIATION PASS

All three original blocking findings are fixed and verified by service,
database, route, HTTP, and focused browser checks. Remaining issues are
non-blocking limitations with explicit follow-up work.

---

*End of remediation report.*
