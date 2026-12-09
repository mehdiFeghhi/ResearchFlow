# WF-1 — Research Journey Foundation: Independent Acceptance Audit

**Document type:** Independent security, database, API, and UI acceptance audit
**Audit date:** 2026-12-07
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Audited branch:** `feat/t3-3-chunk-persistence`
**Audited HEAD:** `5b4416bc46972828f3e1cbf204572734ed4a7b39`
**Audit mode:** audit-only; no implementation or test source was modified
**Report path:** `docs/architecture/WF-1-JOURNEY-INDEPENDENT-ACCEPTANCE-AUDIT.md`

> This audit treats the implementation report as a set of claims, not evidence.
> Every finding below is based on direct source inspection and, where marked,
> executable behavior against an isolated PostgreSQL database or a browser
> session. No source file, test, schema, migration, or existing documentation
> file was modified by this audit.

---

## 1. Executive Verdict

### FAIL

The Journey foundation has substantial working functionality, correct Workspace
tenancy, owner-only path mutation, a valid additive migration, and a functioning
Workstation page. However, the implementation cannot be accepted because it
contains a confirmed **P0 canonical-resource authorization defect** and a
confirmed **cross-endpoint metadata leak**, plus a confirmed **archive-vs-add
concurrency defect**.

The most serious defect is `JAA-SEC-001`: a reading report or research finding
that is anchored to a Library resource the viewer cannot read is shown in the
Journey and in the Journey candidate list, even though the canonical
`/api/w/[workspaceId]/reports` and `/findings` endpoints correctly hide it. This
violates the approved rule that Journey visibility must not grant access to
canonical resources, and it leaks the report/finding title, status, author, and
even the title of the inaccessible paper.

The second blocking defect is `JAA-SEC-002`: Journey node Activity rows expose
the opaque `entityId` of an inaccessible private Paper through the general
Activity API, which the viewer otherwise cannot access.

The third blocking defect is `JAA-CONC-001`: an add-node transaction can commit
after the same path is archived, leaving a node added to an archived path. The
archive and node-mutation paths do not share the same per-path lock.

The implementation is therefore **not PASS** and **not PASS WITH NON-BLOCKING
ISSUES**. It requires remediation and re-audit.

---

## 2. Repository State at Audit Start

| Item | Observed value |
|---|---|
| Working directory | `/home/mehd/Researcher_Lab/paper-viewer` |
| Current branch | `feat/t3-3-chunk-persistence` |
| HEAD | `5b4416bc46972828f3e1cbf204572734ed4a7b39` |
| Main relationship | `main...HEAD` = `0 1`; HEAD is one commit ahead, main has no unique commits |
| Staged changes | None |
| Tracked modifications | `apps/web/components/app-shell.tsx`, `apps/web/components/workspace-switcher.tsx`, `apps/web/messages/en.json`, `apps/web/messages/zh.json`, `packages/core/package.json`, `packages/db/prisma/schema.prisma` |
| Untracked implementation | Journey API routes, `/w/[workspaceId]` pages, Journey service, Journey UI, Journey core module/tests, Journey DB test, Journey migration |
| Pre-existing untracked documents | `docs/product/`, `docs/architecture/WF-0-PRODUCT-DECISION-REGISTER.md`, `docs/architecture/T3-4A-SCOPE-AND-READINESS-REPORT.md`, `docs/architecture/WORKSTATION-AUTONOMOUS-IMPLEMENTATION-PLAN.md` |
| Repository mutation by this audit | Only this audit report was created |
| Commit / push | None |
| Database mutation | Only isolated disposable databases `wf1_audit_test` and `wf1_audit_history`; both were created for this audit and dropped afterward |

`git diff --check` reported no whitespace errors. The tracked and untracked
implementation files were present before the audit and were not edited.

---

## 3. Scope and Methodology

### 3.1 Static inspection

The audit inspected:

- `docs/architecture/WF-0-PRODUCT-DECISION-REGISTER.md`
- `docs/architecture/WORKSTATION-AUTONOMOUS-IMPLEMENTATION-PLAN.md`
- `docs/product/RESEARCHFLOW-PRODUCT-VISION.md`
- `docs/product/RESEARCHFLOW-UX-ARCHITECTURE.md`
- `docs/product/RESEARCHFLOW-EXISTING-SYSTEM-INTEGRATION.md`
- `docs/product/RESEARCHFLOW-UX-IMPLEMENTATION-ROADMAP.md`
- `packages/db/prisma/schema.prisma`
- `packages/db/prisma/migrations/20261206150000_wf1_journey_foundation/migration.sql`
- `packages/core/src/journey.ts`
- `apps/web/lib/journey.ts`
- all Journey API route handlers
- `apps/web/lib/journey.db.test.ts`
- `apps/web/app/api/w/[workspaceId]/journey/route.test.ts`
- Journey page, loading, error, layout, and client component
- app shell and Workspace switcher
- `workspace-context.ts`, `api-workspace.ts`
- Library access resolver and D-02 visibility helpers
- existing ResearchOutput read services
- Activity and AuditEvent implementations

### 3.2 Executable verification

Fresh disposable database:

- `wf1_audit_test` — created empty, all 60 migrations applied, used for
  scenario and concurrency tests, then dropped.

Existing-history database:

- `wf1_audit_history` — created as a non-destructive copy of the existing
  local `paper_viewer_l1a09_e2e` database, which had 54 completed migrations.
  The six pending migrations (including the Journey migration) were applied
  successfully, then the copy was dropped.

Temporary audit harnesses were created only under `/tmp/opencode/`. They were
not added to the repository and are not part of the product test suite.

### 3.3 Browser verification

A Next.js development server was started on `127.0.0.1:3100` against
`wf1_audit_test`. A headless Chromium session used the real login flow and the
real API. No session cookie was fabricated for browser tests. A separate signed
cookie was used only for direct API probes after the browser checks.

### 3.4 Claim discipline

- A code-inspection finding is labelled as such.
- A confirmed runtime defect includes the executed scenario.
- A missing test or unavailable browser check is labelled `NOT VERIFIED`, not
  `PASS`.
- No product decision was reinterpreted to make a finding disappear.

---

## 4. Source-of-Truth Reconciliation

| Product/architectural decision | Implementation evidence | Audit result |
|---|---|---|
| `PD-01` Collaborative Research Workstation | Journey page and navigation entry exist; Today remains first, so default-destination decision is not silently changed | Consistent with approved direction |
| `PD-02` Shared Journey; members see one another's paths | One Workspace-scoped path list; all active members see non-archived paths; owner-only mutation verified | Pass, subject to `JAA-SEC-001` resource rule |
| `PD-03` Stable, color-coded path identity | `JourneyColorKey` enum, deterministic palette assignment, path color in UI | Pass |
| `PD-04` Multiple researchers on one canonical resource | Shared Paper appears once as canonical data; derived shared node; two paths both present | Pass |
| `PD-05`/`PD-08` Task/Project management interfaces | Not implemented in this slice; no duplicate Task/Project model introduced | Not in scope; no violation |
| `PD-06`/`PD-07` manager/relevance scope | No new manager role or relevance access restriction introduced | Not in scope; no violation |
| `PD-09` Interactive research environment | Add canonical node, change status, reorder, remove, archive/restore, inspect | Partial but usable; create-work-from-node deferred |
| `PD-10` Actual trajectory, not TaskDependency | Ordered `JourneyPathNode` records; no TaskDependency-derived graph; no branching step model | Partial; branching deferred and documented |
| `PD-11` Reuse canonical entities | No `JourneyTask`, `JourneyProject`, `ProjectPaper`, or duplicate Paper model | Pass structurally; report/finding access composition fails `JAA-SEC-001` |
| `PD-12` Journey and Knowledge Graph distinct | No KnowledgeRelation or semantic edge introduced | Pass |
| Critical authorization rule | Intended: every path node re-authorized | **Violated by `JAA-SEC-001` and `JAA-SEC-002`** |
| D-02 personal content | PERSONAL report/finding filtering present; private Paper filtering present | Pass for direct visibility; anchored-paper filter incomplete |
| Five authorization layers | Workspace and owner checks present; canonical layer incomplete for research outputs; management authority owner-only | Partial; blocking gap |

---

## 5. Security and Authorization Findings

### 5.1 Required scenario matrix

| Scenario | Expected behavior | Actual behavior | Evidence | Result |
|---|---|---|---|---|
| A1. Two researchers add the same Paper | Both paths visible; one canonical Paper; accurate participants; no duplicate Paper | Both paths visible; shared Paper appears once; participants contain both paths; no duplicate Paper | DB harness and browser shared-node inspector | PASS |
| A2. Revoked canonical Paper access | Paper node absent; title/id/metadata/content not exposed; counts/participants exclude it; path remains visible | Private Paper node omitted from Journey and candidate list; node count excludes it; path remains visible | DB harness after ownership transfer; HTTP Journey probe | PASS for Paper; FAIL for report/finding anchored-paper case (`JAA-SEC-001`) |
| A3. Unauthorized path mutation | OWNER/ADMIN/non-owner cannot rename/recolor/archive/restore/reorder/add/remove; API enforces | Workspace owner received `403`; Workspace admin received `403`; only owner controls rendered | DB harness; browser owner-only controls | PASS |
| A4. Cross-Workspace isolation | Foreign path/entity read/mutation fails safely without existence leak | Foreign path mutation `404`; foreign canonical entity `404`; foreign path not in local snapshot | DB harness; Workspace context code | PASS |
| A5. Candidate endpoint authorization | Every candidate type uses the same canonical visibility as its normal surface | Paper/Task/Topic matched; Report/Finding candidates exposed a report/finding anchored to an inaccessible private Paper | HTTP candidate probe vs canonical endpoints | **FAIL** (`JAA-SEC-001`) |
| A6. Inspector and aggregation | Every resource-specific response authorized independently; counts and participants filtered | Private Paper absent; but report/finding nodes and private Paper title appeared in inspector; Activity API exposed private Paper entity id | DB harness; HTTP probes | **FAIL** (`JAA-SEC-001`, `JAA-SEC-002`) |
| A7. Archived Workspace | Reads allowed; writes rejected through existing writable resolver; no Journey bypass | All Journey mutations call `resolveApiWorkspace(..., { writable: true })`; existing context tests cover archived write rejection | Route inspection; existing `workspace-context.test.ts` | PASS by code/existing test; no Journey-specific E2E |

### 5.2 JAA-SEC-001 — P0 — Journey bypasses ResearchOutput anchored-Paper visibility

**Severity:** P0
**Status:** Confirmed defect
**Blocks acceptance:** Yes

**Relevant files / functions**

- `apps/web/lib/journey.ts:391-420` — `loadReportTargets`
- `apps/web/lib/journey.ts:433-465` — `loadFindingTargets`
- `apps/web/lib/journey.ts:713-749` — `listJourneyCandidates` REPORT/FINDING cases
- `apps/web/lib/journey.ts:961-988` — `authorizeEntity` REPORT/FINDING cases
- Existing canonical rule: `apps/web/lib/research-outputs.ts:328-350` — `visibleWhere`

**Reproduction scenario**

1. User A owns a Paper whose `LibraryResource.accessScope` is `PRIVATE`.
2. User A creates a `WORKSPACE`-visible `ReadingReport` anchored to that private
   Paper.
3. User A creates a `WORKSPACE`-visible `ResearchFinding` anchored to the same
   private Paper.
4. User A adds the report and finding to their Journey path.
5. User B is an active member of the same Workspace and cannot read the private
   Paper.
6. B requests:
   - `GET /api/w/[workspaceId]/reports`
   - `GET /api/w/[workspaceId]/findings`
   - `GET /api/w/[workspaceId]/journey`
   - `GET /api/w/[workspaceId]/journey/candidates?type=REPORT`
   - `GET /api/w/[workspaceId]/journey/candidates?type=FINDING`

**Expected behavior**

The report/finding is not readable by B, because the canonical ResearchOutput
read predicate requires:

```ts
OR: [
  { paperId: null },
  { paper: { libraryResource: { is: libraryResourceReadScopeWhere(viewerId) } } }
]
```

The Journey must apply the same rule. B must not see the report/finding node,
its title, author, status, paper title, count, or candidate entry. The A path
itself may remain visible, but its inaccessible node must be absent.

**Actual behavior — confirmed**

The canonical endpoints returned empty lists. The Journey and candidate
endpoints returned the report/finding with their titles and the private Paper
title:

```text
canonicalVisibleToBob:      []
journeyVisibleToBob:        [ "cmxca5cod000ji02m94n8ou6u" ]
candidateVisibleToBob:      [ "cmxca5cod000ji02m94n8ou6u" ]
```

HTTP probe against the real authenticated API:

```text
journey report/finding nodes:
[ { type: "REPORT",  title: "Leaked report on private paper",  paperTitle: "Private activity paper" },
  { type: "FINDING", title: "Leaked finding on private paper", paperTitle: "Private activity paper" } ]

candidate reports:  [ "Leaked report on private paper" ]
candidate findings: [ "Leaked finding on private paper" ]

canonical reports:  {"items":[],"nextCursor":null,"limit":20}
canonical findings: {"items":[],"nextCursor":null,"limit":20}
```

**Security/product impact**

- Unauthorized disclosure of report/finding existence, title, status, author,
  and anchored-paper title.
- Unauthorized disclosure of a relationship between a visible report/finding and
  an inaccessible private Paper.
- The Journey candidate picker allows adding a report/finding that the user
  cannot read through its normal surface.
- Counts and participant lists include the leaked node.
- Violates the WF-0 critical rule: Journey visibility is not resource access.
- Violates the ResearchOutput composition rule already implemented in
  `research-outputs.ts`.

**Recommended correction**

Create one shared ResearchOutput visibility predicate for Journey reads and
writes, mirroring `visibleWhere` in `research-outputs.ts`:

- `paperId === null` OR the anchored `WorkspacePaper.libraryResource` is readable
  through `libraryResourceReadScopeWhere(viewerId)`.

Apply it in:

1. `loadReportTargets`
2. `loadFindingTargets`
3. `listJourneyCandidates` REPORT and FINDING cases
4. `authorizeEntity` REPORT and FINDING cases

Add tests for:

- report on private Paper hidden from another member;
- finding on private Paper hidden from another member;
- candidate lists hide both;
- add-node request returns `404 ENTITY_NOT_FOUND`;
- path remains visible with filtered `nodeCount`;
- no `paperTitle` leaks.

**Classification:** Confirmed security defect; blocking.

### 5.3 JAA-SEC-002 — P1 — Journey Activity metadata exposes inaccessible resource identity

**Severity:** P1
**Status:** Confirmed defect
**Blocks acceptance:** Yes

**Relevant files / functions**

- `apps/web/lib/journey.ts:759-789` — `writeActivity`
- `apps/web/lib/journey.ts:1045-1051` — `JOURNEY_NODE_ADDED` metadata
- `apps/web/app/api/activities/route.ts:11-30` — Activity type allowlist
- `apps/web/app/api/activities/route.ts:68-88` — post-query paper filtering
- `apps/web/lib/background/activities.ts:16-39` — `ActivityType` union lacks Journey types

**Reproduction scenario**

1. A adds a PRIVATE Paper to their own Journey path.
2. B is an active Workspace member without Library access to that Paper.
3. B calls `GET /api/activities?limit=100`.

**Actual behavior — confirmed**

The response included:

```json
{
  "type": "JOURNEY_NODE_ADDED",
  "resourceType": "journey_path_node",
  "metadata": {
    "pathId": "...",
    "entityId": "cmxcayiuu0000i007phk6ae6y",
    "entityType": "PAPER"
  }
}
```

The same private Paper page returned `404` for B, and B's Journey and candidate
responses correctly did not contain the private Paper node. The Activity API
therefore disclosed the existence and identifier of a resource that the
canonical and Journey surfaces correctly hide.

The Activity route's filter only looks for `metadata.paperId` or a
`resourceType` matching `/paper/i`. Journey metadata uses `entityId`, so the row
passes unfiltered.

**Security/product impact**

- Existence/identifier disclosure of an inaccessible canonical Paper.
- The leak is cross-endpoint: Journey correctly hides the node, but the shared
  Activity feed reintroduces it.
- The new Journey ActivityType values are not in the `ActivityType` union or the
  route's `ACTIVITY_TYPES`, so operators cannot filter them with
  `?type=JOURNEY_NODE_ADDED`; the default feed still includes them.
- Future administrative reporting cannot reliably distinguish supported
  activity types from unreviewed new rows.

**Recommended correction**

- Add all Journey ActivityType values to `ActivityType` and
  `apps/web/app/api/activities/route.ts`’s `ACTIVITY_TYPES`.
- Route Journey activity through an explicit metadata allowlist.
- For PAPER nodes, store a filterable `paperId` and ensure the Activity API
  filters it through `listReadableLibraryPaperIds`, matching existing paper
  activity behavior; alternatively, do not store raw entity ids in
  Workspace-readable Activity metadata.
- For REPORT/FINDING nodes, apply the same canonical visibility rule as
  `JAA-SEC-001` before returning the Activity row.
- Add a test that a private-paper Journey event is absent for a non-reader.

**Classification:** Confirmed security/observability defect; blocking.

### 5.4 Confirmed PASS security behaviors

- Workspace membership is resolved from the route on every API call.
- A Workspace OWNER cannot rename another member's path; tested with a real
  workspace owner and a real non-owner path (`403 FORBIDDEN`).
- A Workspace ADMIN cannot rename another member's path (`403 FORBIDDEN`).
- A non-owner cannot add, remove, reorder, archive, restore, or change node
  status; service ownership is checked before mutation.
- A foreign Workspace path is not visible/mutable via a local Workspace id.
- A foreign canonical entity is rejected with the same `404` as a missing
  entity.
- Private Paper nodes are omitted from Journey and candidate results.
- Personal reports/findings authored by another member are omitted.
- Shared Paper is represented once; participants include both visible paths.
- Archived Workspace mutation routes use the existing writable resolver.

---

## 6. Hidden Node and Resource Lifecycle Findings

### 6.1 JAA-DATA-001 — P2 — Orphan JourneyPathNode rows survive canonical hard deletion

**Severity:** P2
**Status:** Confirmed data-integrity/lifecycle limitation
**Blocks acceptance:** No, given the P0 findings already block

**Evidence**

- `packages/db/prisma/schema.prisma:1950-1967` has no canonical entity FK for
  `JourneyPathNode`; `entityType` + `entityId` are service-validated only.
- Disposable-DB scenario: add a Topic node, hard-delete the Topic, then read the
  Journey. Result:

```json
{
  "snapshotNodeCount": 0,
  "orphanNodeStillInDb": true,
  "removedByOpaqueId": true
}
```

**Behavior**

- The row remains in PostgreSQL.
- The read omits it because no target is found.
- No error is caused by the stale row.
- The path owner can remove it through the service/API if they know the opaque
  node id; the UI has no hidden-node list.
- There is no reconciliation or cleanup job.

**Classification:** Data integrity/lifecycle limitation, not a confirmed
security disclosure. It is a deliberate consequence of polymorphic references.
A periodic cleanup job or service-level cascade is recommended, but it should
not bypass canonical authorization.

### 6.2 JAA-DATA-002 — P3 — Hidden membership cannot be removed through the UI

**Severity:** P3
**Status:** Confirmed UX/lifecycle limitation
**Blocks acceptance:** No

**Evidence**

- After revoking A's access to a Private Paper, A's snapshot omitted the Paper
  node and its count. The database row still existed.
- `removeJourneyNode` accepted the opaque node id and deleted the membership;
  it correctly did not require canonical read access.
- The client only renders `path.nodes`, which excludes hidden nodes, so the
  owner has no UI route to discover or remove that membership.

**Distinction**

This is **not** an authorization defect: opaque deletion does not reveal the
canonical identity. It is a UX/lifecycle limitation. A future owner-only
"hidden memberships" surface could list node ids or counts without titles, or
offer a guarded remove-by-id control.

### 6.3 Lifecycle question answers

| Question | Answer |
|---|---|
| Can a hidden node remain permanently? | Yes; there is no cleanup and no UI list. |
| Can the owner remove it without learning identity? | Yes through the service/API with the opaque node id; no UI path. |
| What happens on canonical deletion? | Orphan row remains; reads omit it. |
| Are orphan polymorphic references possible? | Yes; no canonical FK. |
| Is there cleanup/reconciliation? | No. |
| Do stale nodes cause read errors? | No; targets are absent and rows are filtered out. |
| Do hidden nodes affect visible ordering? | Stored positions may have gaps; visible order remains deterministic; no participant/count inclusion. |
| Duplicate memberships under concurrency? | Same-path concurrent add was tested: one row, `[created:false, created:true]`. Unique constraint plus advisory lock held. Different-path concurrency is structurally allowed and expected. |

---

## 7. Database and Migration Findings

### 7.1 Migration verification

| Check | Result |
|---|---|
| Fresh empty database, all migrations | Passed; 60 migrations applied |
| Existing-history copy, 54 completed migrations + pending six | Passed; six pending migrations applied without error |
| `prisma validate` | Passed |
| `prisma migrate diff` fresh DB → schema | `No difference detected` |
| `prisma migrate diff` existing-history copy → schema | `No difference detected` |
| Existing data altered unexpectedly | No evidence; migration is additive and adds enum values/tables/indexes/CHECKs |
| Composite Workspace FK | Present on `JourneyPathNode(workspaceId, pathId)` |
| Duplicate path membership | Prevented by unique `(workspaceId, pathId, entityType, entityId)` |
| Workspace scoping | Present on both Journey tables |
| Enum values vs core constants | Manually match for entity types, statuses, color keys |
| Canonical resource FK | Deliberately absent (polymorphic reference) |

### 7.2 JAA-DB-001 — P3 — No uniqueness constraint on `(pathId, position)`

**Severity:** P3
**Status:** Technical recommendation, not a confirmed defect
**Blocks acceptance:** No

`JourneyPathNode.position` has a non-negative CHECK and an index, but no unique
constraint. The service normally normalizes positions during reorder and uses a
per-path advisory lock for add/move, so duplicate positions are not produced by
the normal path. Direct writes or a future concurrent writer could create ties.
The read order is deterministic because it also orders by `createdAt` and `id`.

Recommendation: keep gaps allowed, but add either a unique `(pathId, position)`
constraint with service retry/renumber, or explicitly document the tie-break
policy and test it.

### 7.3 JAA-DB-002 — P3 — No Journey enum parity test

**Severity:** P3
**Status:** Test gap
**Blocks acceptance:** No

`packages/db/tests/enum-parity.test.ts` covers several existing enums but not
`JourneyEntityType`, `JourneyNodeStatus`, or `JourneyColorKey`. The values
currently match the core constants by inspection, but a future additive enum
change could drift without a failing test.

Recommendation: add a parity test against the core tuples.

---

## 8. Concurrency Findings

### 8.1 JAA-CONC-001 — P1 — Archived path can receive a node concurrently

**Severity:** P1
**Status:** Confirmed defect
**Blocks acceptance:** Yes

**Relevant files / functions**

- `apps/web/lib/journey.ts:859-914` — `updateJourneyPath` does not take
  `lockPath`.
- `apps/web/lib/journey.ts:1002-1044` — `addJourneyNode` loads the path and
  checks `archivedAt` before acquiring the per-path advisory lock; it does not
  re-check after the lock.
- `apps/web/lib/journey.ts:1102-1153` and `:1156-1193` — move/remove are also
  inconsistent about locking.

**Reproduction**

1. Create a path owned by A.
2. Hold the path's advisory lock in a separate transaction:
   `pg_advisory_xact_lock(hashtext('journey-path:' || pathId))`.
3. Start `addJourneyNode` from A. It loads the path as active, authorizes the
   canonical resource, then blocks on the advisory lock.
4. While it is blocked, call `updateJourneyPath({ archived: true })`.
5. Release the advisory lock.

**Actual behavior — confirmed**

```json
{
  "racingAddResult": "added-after-archive",
  "pathArchivedAt": "2026-12-06T20:14:27.893Z",
  "raceNodeStillExists": true
}
```

The path is archived, and a node was committed to it after archive.

**Expected behavior**

Archiving a path must serialize with path/node mutation. A node add that loses
the race must return `409 PATH_ARCHIVED`; it must not commit after archive.

**Recommended correction**

- Acquire the same per-path advisory lock in `updateJourneyPath` for
  archive/restore (and ideally all path mutations).
- After acquiring the lock in add/status/move/remove, re-read the path and
  re-check `archivedAt`.
- Alternatively use a row-level `SELECT ... FOR UPDATE` on the path row and make
  all child mutations lock that row first.
- Add a deterministic concurrency test using the same external-lock technique.

**Classification:** Confirmed concurrency/lifecycle defect; blocking.

### 8.2 JAA-CONC-002 — P2 — `removeJourneyNode` does not take the path lock

**Severity:** P2
**Status:** Potential defect; not reproduced
**Blocks acceptance:** No independently, but it should be fixed with `JAA-CONC-001`

`removeJourneyNode` checks ownership and deletes the node, but unlike
`moveJourneyNode` it never calls `lockPath`. Two concurrent removals, or a
remove racing a reorder, can therefore produce a `P2025` update/delete error or
a 404 depending on interleaving. The UI would surface a generic action error.
The exact failure was not reproduced deterministically; the code path is
evidenced by the missing lock.

Recommendation: make every path/node mutation acquire the same per-path lock
before reading child state and before writing.

### 8.3 JAA-CONC-003 — P2 — Canonical authorization happens before the path lock

**Severity:** P2
**Status:** Potential lifecycle race / design trade-off
**Blocks acceptance:** No

`addJourneyNode` calls `authorizeEntity` before `lockPath`. If the canonical
resource becomes inaccessible after authorization but before insert, the node is
inserted and later omitted from reads. This is not a disclosure (the read hides
it), but it creates a hidden membership and an Activity id for a resource the
actor no longer reads. The behavior is consistent with the hidden-node
limitation but should be considered during remediation.

Recommendation: re-authorize immediately before insert under the same lock, or
accept the race explicitly and provide hidden-membership management.

### 8.4 Concurrency checks that passed

- Two concurrent adds of the same Paper to one path: one row, result
  `[created:false, created:true]`.
- Per-path advisory lock is correctly scoped by path id; same path serializes.
- Different paths may reference the same canonical entity; the unique key is
  per path, as intended.
- Concurrent add to different paths was not separately load-tested; this is a
  documented remaining uncertainty.

---

## 9. Workspace Routing and Navigation Findings

### 9.1 JAA-ROUTE-001 — P3 — Workspace-authoritative routing is only partial

**Severity:** P3
**Status:** Known partial migration, not a regression in this slice
**Blocks acceptance:** No

- `apps/web/app/w/[workspaceId]/layout.tsx:21-29` resolves the route Workspace
  with `allowSessionDefault: false`.
- `apps/web/components/app-shell.tsx:23-36` adds a Journey link using the current
  Workspace id.
- Other existing destinations remain `/today`, `/library`, `/tasks`, etc., and
  still resolve the session-default Workspace.
- This is consistent with the register’s phased route migration
  (`UQ-17`/`AR-19`), not a silent redesign.

### 9.2 JAA-ROUTE-002 — P3 — Selection state is not URL-addressable

Selected path, selected node, inspector section, and Team lens are client state
only. Refresh preserves the route and data but loses selection; Back/Forward
does not restore a selected node. The product docs describe URL selection state
as a target, and the implementation plan acknowledges stable shared-node URLs as
future work.

**Impact:** UX/deep-link limitation; not a security or data-integrity defect.

### 9.3 JAA-ROUTE-003 — P3 — Canonical links fall back to generic surfaces

The inspector links:

- Paper → `/library/[resourceId]` or `/papers/[paperId]` (useful)
- Task → `/tasks` (no task detail route)
- Topic → `/topics`
- Report/Finding → `/reports`

This is consistent with the current absence of detail routes, but the inspector
cannot satisfy “open the canonical object in deep context” yet.

### 9.4 Routing behavior that passed

- Deep Journey URL survives browser refresh.
- Workspace switcher rewrites `/w/[old]/journey` to `/w/[new]/journey` and
  preserves the query string (`workspace-switcher.tsx:74-80`).
- Invalid/foreign Workspace pages redirect to `/no-access` through the layout.
- No existing route was overwritten; only a new route tree and a nav entry were
  added.
- Mobile 390 px page measured `scrollWidth = 390`, `bodyScrollWidth = 390`; no
  horizontal overflow in the checked viewport.

---

## 10. Activity and AuditEvent Findings

### 10.1 JAA-AUDIT-001 — P2 — Journey Activity types are not integrated into the Activity contract

**Severity:** P2
**Status:** Confirmed API/observability inconsistency
**Blocks acceptance:** No independently, but it contributes to `JAA-SEC-002`

**Evidence**

- Prisma migration adds eight `JOURNEY_*` values to `ActivityType`.
- `apps/web/lib/background/activities.ts:16-39` `ActivityType` union omits all
  Journey values.
- `apps/web/app/api/activities/route.ts:11-30` `ACTIVITY_TYPES` omits all
  Journey values, so `?type=JOURNEY_NODE_ADDED` is rejected as invalid.
- `listActivities` has no type filter by default; therefore
  `GET /api/activities` returns Journey rows even though the route cannot filter
  them explicitly.
- `writeActivity` writes directly through `db.activity.create` rather than
  `recordActivity`/`recordContributionActivity`, bypassing the shared metadata
  sanitizer/allowlist path.

**Impact**

- Public API type list is incomplete relative to the database enum.
- Operators cannot explicitly filter Journey events.
- New event metadata is not subject to the established Activity metadata
  governance.
- Combined with `JAA-SEC-002`, the default feed is the leak path.

**Recommendation:** Extend the `ActivityType` union and route allowlist; use the
existing sanitizer/allowlist architecture; decide whether Journey events belong
in the user feed or only in an administrative/audit view.

### 10.2 Activity semantics that passed

- Path creation, update/rename/color, archive, restore, node add, remove, move,
  and status change all emit an Activity row.
- Activity writes are inside the same Prisma transaction as the mutation.
- Actor identity is the server-resolved actor; `actorNameSnapshot` is written.
- Idempotent add with no new row does not emit a duplicate event.
- Moving at an edge does not emit an event.
- Journey mutations use Activity (user-visible feed) and not AuditEvent. This is
  consistent with the existing responsibility split: no security-sensitive
  credential/role action is involved. A future decision may add AuditEvent for
  administrative path actions, but that is not required by this slice.

---

## 11. API Contract and Input Validation Findings

### 11.1 JAA-API-001 — P2 — Journey snapshot is unbounded

`GET /api/w/[workspaceId]/journey` returns every node of every visible path
without pagination or a node cap. Measured behavior with 1,000 nodes in one
path:

```json
{
  "nodes": 1000,
  "queries": 5,
  "elapsedMs": 140,
  "payloadBytes": 701820,
  "paths": 1
}
```

At 10,000 nodes the payload is approximately 7 MB before compression, and the
client renders every node button in one list. This is a denial-of-service and
browser-performance risk for large Workspaces. Recommendation: bounded
per-path windows, cursor pagination, or a maximum node cap with explicit
truncation semantics.

### 11.2 JAA-API-002 — P2 — Journey route tests do not cover mutation authorization

The committed route test file (`apps/web/app/api/w/[workspaceId]/journey/route.test.ts`)
covers:

- GET snapshot resolver + includeArchived;
- POST path validation;
- POST node validation and 200/201.

It does not cover:

- PATCH path (rename/color/archive/restore);
- PATCH node status;
- DELETE node;
- POST move;
- owner-only enforcement through the route;
- archived Workspace rejection for Journey-specific mutations;
- cross-Workspace route behavior;
- report/finding anchored-Paper visibility.

The service DB test covers some ownership/cross-Workspace behavior, but the route
layer’s status mapping and writable-context behavior are largely untested. This
is a test-coverage gap, not itself a runtime defect.

### 11.3 JAA-API-003 — P3 — Inconsistent boolean query convention

`GET /journey` recognizes only `includeArchived=true`; other existing endpoints
also accept `1`. The UI sends `true`, so the product path works, but the API is
inconsistent and a caller using `1` silently gets the default. Low impact.

### 11.4 API behavior that passed

- Unauthenticated and foreign Workspace requests are denied by
  `resolveApiWorkspace`.
- Malformed JSON and unknown strict fields return `400`.
- Unknown entity types/statuses/colors are rejected by Zod or service checks.
- Empty/oversized path names are rejected (`1..120` after trim).
- Entity ids are trimmed and capped at 200 characters.
- Duplicate add on one path is idempotent (`200` with `created:false`).
- Non-owner mutation maps to `403 FORBIDDEN`; foreign path maps to `404`.
- Inaccessible canonical entity addition maps to `404 ENTITY_NOT_FOUND`, not a
  distinct existence oracle.
- Archived path node mutation maps to `409 PATH_ARCHIVED` when the sequential
  check is reached.

---

## 12. UI and Browser Acceptance Findings

### 12.1 Browser checks that passed

Executed against `127.0.0.1:3100` and the real database, using a real login:

- Journey page renders one visible `<h1>` containing “Journey”.
- Create a path through the UI.
- Add a canonical Paper through the candidate picker.
- Select the node and open the inspector.
- Verify shared participant path (“Bob shared path”) appears.
- Change node status to Completed.
- Switch to another member's path and verify Add-node/Archive controls are
  absent.
- Refresh a deep Journey URL and verify the path/data survive.
- Switch Workspace and verify `/w/[workspaceId]/journey` is rewritten to the new
  Workspace route.
- Chinese locale heading contains “研究旅程”.
- Archive path, verify hidden from default rail, reveal with Archived checkbox,
  select it, restore it, and verify editable state returns.
- 390 px viewport: `scrollWidth = 390`, `bodyScrollWidth = 390`; no horizontal
  overflow.

### 12.2 JAA-UI-001 — P3 — Browser verification is incomplete

Not executed:

- 640, 768, 1024, 1280, 1440 px explicit visual/overflow assertions (1440 was
  used for functional tests but not measured for overflow);
- keyboard-only traversal of path rail, timeline, inspector, forms, and menus;
- screen-reader semantics verification;
- archived-Workspace UI state (read-only notice, hidden controls);
- loading-state observation;
- error-boundary recovery;
- Back/Forward selection restoration;
- empty-state first-run flow in a Workspace with zero paths (code exists;
  browser assertion not run).

This is a verification gap, not a confirmed failure. It prevents a claim of full
UI acceptance even if the blocking backend defects are fixed.

### 12.3 JAA-UI-002 — P3 — Hidden memberships are not manageable in the UI

Cross-reference `JAA-DATA-002`. The UI renders only visible nodes; an owner who
loses access to a node cannot select it to remove it. A future owner-only hidden
membership surface is recommended.

---

## 13. Performance Findings

### 13.1 JAA-PERF-001 — P2 — No per-path pagination or node cap

Covered in `JAA-API-001`. The measured 1,000-node snapshot was 701,820 bytes and
took 140 ms in a local database; the query count was 5 events for this test
(the service batches paths, nodes, and target loads). The design avoids an
obvious N+1 for these 1,000 simple Paper nodes, but it does not bound the
response or client render.

### 13.2 JAA-PERF-002 — P3 — Reorder is O(N) writes

`moveJourneyNode` normalizes every node position with one update per node and
then performs two additional updates. A 1,000-node path requires roughly 1,002
writes per move. This is acceptable for small MVP paths but should become a
bulk/fractional-order or linked-order design before scale.

### 13.3 Index and candidate observations

- `JourneyPathNode(workspaceId, pathId, position)` supports path reads and max
  position.
- `JourneyPathNode(workspaceId, entityType, entityId)` supports shared-node
  grouping lookups.
- `JourneyPath(workspaceId, ownerId, archivedAt)` supports owner/archive paths.
- Candidate searches use `contains` with no trigram index; results are capped at
  100 and query text at 200 characters. At 10,000 papers this is a sequential
  scan risk, not a security defect.
- Shared-node participant construction can be O(sum of group-size²); with many
  paths on one entity it becomes more expensive, though bounded by members and
  node count in the current product.

### 13.4 Scale estimates

| Scale | Evidence-based expectation |
|---|---|
| 5 members | Comfortable; current UI and snapshot fit easily |
| 20 members | Shared-node participant lists remain small; unbounded snapshot is still the main risk |
| 100 members | Participant aggregation and payload grow; no pagination is a real risk |
| 1,000 nodes/path | Measured 701 KB and 140 ms locally; render cost not measured |
| 10,000 nodes/Workspace | Estimated multi-MB response and heavy client render; not load-tested |

These are estimates beyond the measured 1,000-node case; no destructive load
test was run.

---

## 14. Regression Test Results

All commands were run from `/home/mehd/Researcher_Lab/paper-viewer` unless
noted. The implementation source was not modified before these runs.

| Command | Execution | Result |
|---|---|---|
| `pnpm --filter @paper-viewer/core test` | Executed | **156 passed**, 17 files, exit 0 |
| `pnpm --filter @paper-viewer/db test` | Executed | **90 passed**, 178 DB-gated skipped, exit 0 |
| `pnpm --filter @paper-viewer/web test` | Executed | **1140 passed**, 242 skipped, exit 0 |
| `JOURNEY_TEST_DATABASE_URL=… pnpm --filter @paper-viewer/web exec vitest run lib/journey.db.test.ts` | Executed against isolated DB | **10 passed**, exit 0 |
| `pnpm --filter @paper-viewer/web exec vitest run 'app/api/w/[workspaceId]/journey/route.test.ts'` | Executed | **6 passed**, exit 0 |
| `pnpm -r lint` | Executed | All workspaces passed, exit 0 |
| `prisma validate` | Executed with `.env` | Valid |
| `prisma migrate deploy` on fresh `wf1_audit_test` | Executed | All 60 migrations applied |
| `prisma migrate deploy` on existing-history clone `wf1_audit_history` | Executed | Six pending migrations applied |
| `prisma migrate diff` fresh → schema | Executed | No difference detected |
| `prisma migrate diff` history clone → schema | Executed | No difference detected |
| `pnpm --filter @paper-viewer/web build` | Executed | Production build succeeded; `/w/[workspaceId]/journey` compiled |
| Browser functional script (`wf1-browser-audit2.cjs`) | Executed | 10/10 checks passed |
| Browser archive/restore script (`wf1-browser-archive.cjs`) | Executed | 5/5 checks passed |
| Browser 390 px overflow probe | Executed | No overflow |
| Report/finding private-Paper DB harness | Executed | Defect reproduced |
| Activity metadata HTTP probe | Executed | Defect reproduced |
| Archive-vs-add concurrency harness | Executed | Defect reproduced |
| Orphan-node harness | Executed | Limitation reproduced |
| 1,000-node performance probe | Executed | 701,820 bytes, 140 ms, 5 query events |

### 14.1 Tests not executed / not verified

- Full Playwright suite; only focused Journey scripts were run.
- Browser tests at 640/768/1024/1280/1440 with explicit overflow and screenshot
  assertions.
- Keyboard-only and screen-reader acceptance.
- Archived-Workspace Journey E2E.
- Report/finding anchored-private-Paper test inside the committed suite (the
  defect escaped because this test is missing).
- Concurrency tests for remove-vs-reorder, two removes, and archive-vs-status.
- 10,000-node load and client render measurement.
- Multi-Workspace switching from every existing destination.

---

## 15. Confirmed Defects

### Blocking defects

| ID | Severity | Summary |
|---|---|---|
| `JAA-SEC-001` | P0 | Journey and candidate endpoints expose reports/findings anchored to inaccessible private Papers; canonical surfaces hide them. |
| `JAA-SEC-002` | P1 | Activity API exposes the opaque `entityId` of an inaccessible private Paper through Journey node-addition events. |
| `JAA-CONC-001` | P1 | A node can be added after its path is concurrently archived because archive and add do not share the per-path lock/recheck. |

### Non-blocking confirmed issues

| ID | Severity | Summary |
|---|---|---|
| `JAA-DATA-001` | P2 | Orphan `JourneyPathNode` rows survive canonical hard deletion; no cleanup/reconciliation. |
| `JAA-API-001` | P2 | Journey snapshot is unbounded; 1,000 nodes produced 701 KB. |
| `JAA-API-002` | P2 | Route tests omit PATCH/DELETE/move, owner enforcement, archived Workspace, and the exact report/finding composition case. |
| `JAA-AUDIT-001` | P2 | Journey Activity types are absent from `ActivityType` and the Activity route allowlist; default feed still exposes them. |
| `JAA-CONC-002` | P2 | `removeJourneyNode` lacks the path lock used by reorder; potential concurrent error. |
| `JAA-CONC-003` | P2 | Canonical authorization occurs before the path lock; a revoke race can create a hidden membership. |
| `JAA-DATA-002` | P3 | Path owner has no UI way to remove a hidden membership without knowing its opaque id. |
| `JAA-DB-001` | P3 | No unique `(pathId, position)` constraint; ties are currently deterministic by createdAt/id. |
| `JAA-DB-002` | P3 | No Journey enum-parity test. |
| `JAA-ROUTE-001` | P3 | Workspace-authoritative routing remains partial; other destinations still use session default. |
| `JAA-ROUTE-002` | P3 | Path/node/inspector selection is not URL-addressable. |
| `JAA-ROUTE-003` | P3 | Task/Topic/Report/Finding inspector links go to generic list surfaces. |
| `JAA-API-003` | P3 | `includeArchived` accepts only `true`, unlike other endpoints accepting `1`. |
| `JAA-UI-001` | P3 | Browser acceptance is incomplete for breakpoints, keyboard, loading/error, and archived workspace. |

---

## 16. Accepted Limitations

The following are acknowledged, do not by themselves violate a security
invariant, and can remain after the blocking fixes:

- There is no `JourneyStep` branching/merge model yet; the path is an ordered
  trajectory. This is consistent with treating multi-branch trajectories as
  future work.
- A shared node is a read-time projection; there is no persisted shared-node id
  or stable shared-node URL.
- No `ResearchQuestion`, `KnowledgeRelation`, `TimeEntry`, task-project link,
  or Task/Project Manager is implemented in this slice.
- Task/Topic/Report/Finding inspector links point to existing list surfaces
  because detail routes do not exist.
- Hidden membership cleanup is not exposed in the UI; an owner can remove an
  orphan only through the API with the opaque node id.
- The existing page routes outside `/w/[workspaceId]` remain session-default
  routed; this is an explicit phased migration, not a regression in this slice.
- Activity is used for user-visible Journey mutations and AuditEvent is not;
  this matches the existing separation of activity from security audit.
- No generic graph store or duplicate canonical Task/Project/Paper model was
  introduced.

---

## 17. Required Fixes Before Acceptance

### Must fix — blocking

1. **Fix `JAA-SEC-001`.**
   - Apply the existing ResearchOutput anchored-Paper rule to Journey report and
     finding target loads.
   - Apply it to `listJourneyCandidates` REPORT/FINDING.
   - Apply it to `authorizeEntity` REPORT/FINDING so a user cannot add a
     canonical output they cannot read.
   - Remove `paperTitle` leakage when the anchored Paper is inaccessible.
   - Add regression tests for report and finding on a private paper.

2. **Fix `JAA-SEC-002` / `JAA-AUDIT-001`.**
   - Add Journey types to the application `ActivityType` union and
     `/api/activities` allowlist.
   - Sanitize Journey Activity metadata through the established allowlist.
   - Filter `entityId`/paper references through canonical access, or omit raw
     entity ids for inaccessible resources.
   - Add a test proving a private-paper Journey event is absent for a non-reader.

3. **Fix `JAA-CONC-001`.**
   - Lock the path in archive/restore.
   - Re-check `archivedAt` after the lock in add/status/move/remove.
   - Add a deterministic concurrency test that holds the advisory lock, starts
     add, archives, and proves the add is rejected.

### Should fix — high value, not separately blocking once the above are fixed

4. Add the path lock to `removeJourneyNode` and status changes (`JAA-CONC-002`).
5. Add route tests for PATCH, DELETE, move, owner enforcement, archived
   Workspace, and cross-Workspace route behavior (`JAA-API-002`).
6. Add a bounded snapshot/pagination strategy (`JAA-API-001`).
7. Add an orphan/hidden-membership cleanup or owner-only management surface
   (`JAA-DATA-001`, `JAA-DATA-002`).
8. Add Journey enum parity and position/order tests (`JAA-DB-001`, `JAA-DB-002`).

No fixes were implemented by this audit.

---

## 18. Recommended Follow-up Work

1. **WF-1 remediation** for the three blocking findings, followed by a fresh
   independent re-audit.
2. **Journey security regression pack**:
   - report/finding on private Paper;
   - activity feed with private Paper node;
   - archive/add concurrency;
   - remove/reorder concurrency;
   - archived Workspace mutation;
   - cross-Workspace read/mutation.
3. **Bounded Journey reads** with per-path pagination and a client fallback for
   large Workspaces.
4. **Owner-only hidden membership management** that exposes neither title nor
   metadata, or a safe cleanup job for canonical deletion.
5. **JourneyStep/branch model** only after branch/merge semantics are approved.
6. **URL-backed selection and stable shared-node URLs**.
7. **Task/Project management surfaces** after their unresolved product decisions
   (`UQ-04`, `UQ-02`, `UQ-05`, `UQ-06`) are closed.

---

## 19. Final Acceptance Decision

### FAIL

**Blocking findings**

- `JAA-SEC-001` — P0 canonical-resource authorization mismatch for reports and
  findings anchored to inaccessible Papers.
- `JAA-SEC-002` — P1 existence/identifier disclosure through Journey Activity
  metadata.
- `JAA-CONC-001` — P1 archived-path mutation race.

**Non-blocking findings**

- `JAA-DATA-001`, `JAA-API-001`, `JAA-API-002`, `JAA-AUDIT-001`,
  `JAA-CONC-002`, `JAA-CONC-003`, `JAA-DATA-002`, `JAA-DB-001`,
  `JAA-DB-002`, `JAA-ROUTE-001`, `JAA-ROUTE-002`, `JAA-ROUTE-003`,
  `JAA-API-003`, `JAA-UI-001`.

**Tests not executed**

- Full Playwright suite and explicit 640/768/1024/1280/1440 overflow checks.
- Keyboard-only and screen-reader acceptance.
- Archived-Workspace Journey E2E.
- Remove-vs-reorder and two-remove concurrency tests.
- 10,000-node load test.

**Remaining uncertainty**

- The exact failure mode of concurrent remove-vs-reorder is inferred from the
  missing lock, not reproduced deterministically.
- The `JAA-SEC-002` leak was reproduced with a real signed Activity API request;
  the browser UI does not currently render Journey Activity rows, but the API
  exposure is sufficient for a security finding.
- Large-Workspace performance beyond 1,000 nodes is estimated, not measured.

**Exact next action required**

Implement the three required fixes in `Section 17`, add the regression tests
listed there, rerun the full relevant test/lint/build matrix, and submit the
Journey foundation for an independent re-audit.

---

## 20. Evidence Appendix

### 20.1 Key source references

| Evidence | Path / lines |
|---|---|
| Report target loader lacks anchored-Paper visibility | `apps/web/lib/journey.ts:391-420` |
| Finding target loader lacks anchored-Paper visibility | `apps/web/lib/journey.ts:433-465` |
| Candidate REPORT/FINDING loaders | `apps/web/lib/journey.ts:713-749` |
| Entity authorization for REPORT/FINDING | `apps/web/lib/journey.ts:961-988` |
| Canonical ResearchOutput composition rule | `apps/web/lib/research-outputs.ts:328-350` |
| Journey Activity metadata with raw entity id | `apps/web/lib/journey.ts:1045-1051` |
| Direct Activity create bypassing shared sanitizer | `apps/web/lib/journey.ts:759-789` |
| Activity type allowlist omits Journey | `apps/web/app/api/activities/route.ts:11-30` |
| Activity filter only checks `paperId`/paper resource type | `apps/web/app/api/activities/route.ts:68-88` |
| Application `ActivityType` union omits Journey | `apps/web/lib/background/activities.ts:16-39` |
| Path archive does not take path lock | `apps/web/lib/journey.ts:859-914` |
| Add loads path before lock and does not recheck | `apps/web/lib/journey.ts:1002-1044` |
| Move takes path lock; remove does not | `apps/web/lib/journey.ts:1102-1193` |
| Schema has no canonical FK for Journey nodes | `packages/db/prisma/schema.prisma:1950-1967` |
| Migration creates tables/indexes/CHECKs | `packages/db/prisma/migrations/20261206150000_wf1_journey_foundation/migration.sql` |
| Workspace-authoritative page layout | `apps/web/app/w/[workspaceId]/layout.tsx:21-29` |
| Workspace switcher route rewrite | `apps/web/components/workspace-switcher.tsx:74-80` |
| App shell Journey nav entry | `apps/web/components/app-shell.tsx:23-36` |
| Route test coverage limit | `apps/web/app/api/w/[workspaceId]/journey/route.test.ts:19-150` |
| Journey DB tests omit anchored-Paper case | `apps/web/lib/journey.db.test.ts:336-402` |

### 20.2 Executed evidence outputs

**JAA-SEC-001 / JAA-SEC-002 / JAA-CONC-001 harness output (abridged)**

```json
{
  "report": {
    "canonicalVisibleToBob": [],
    "journeyVisibleToBob": ["cmxca5cod000ji02m94n8ou6u"],
    "candidateVisibleToBob": ["cmxca5cod000ji02m94n8ou6u"]
  },
  "finding": {
    "canonicalVisibleToBob": [],
    "journeyVisibleToBob": ["cmxca5cog000li02m7etu6utk"],
    "candidateVisibleToBob": ["cmxca5cog000li02m7etu6utk"]
  },
  "concurrency": {
    "concurrentAddCreated": [false, true],
    "concurrentCount": 1,
    "racingAddResult": "added-after-archive",
    "pathArchivedAt": "2026-12-06T20:14:27.893Z",
    "raceNodeStillExists": true
  }
}
```

**Actual HTTP proof of report/finding leak**

```text
journey report/finding nodes:
[ { type: "REPORT",  title: "Leaked report on private paper",  paperTitle: "Private activity paper" },
  { type: "FINDING", title: "Leaked finding on private paper", paperTitle: "Private activity paper" } ]

candidate reports:  [ "Leaked report on private paper" ]
candidate findings: [ "Leaked finding on private paper" ]
canonical reports:  {"items":[],"nextCursor":null,"limit":20}
canonical findings: {"items":[],"nextCursor":null,"limit":20}
```

**Actual HTTP proof of Activity metadata leak**

```json
{
  "type": "JOURNEY_NODE_ADDED",
  "resourceType": "journey_path_node",
  "metadata": {
    "pathId": "cmxcaqfmx0001i0zwy9sbi5jl",
    "entityId": "cmxcayiuu0000i007phk6ae6y",
    "entityType": "PAPER"
  }
}
```

The corresponding private Paper page returned `404` for Bob, while the Journey
and candidate endpoints correctly omitted the Paper. The Activity feed still
returned its id.

**Orphan lifecycle output**

```json
{
  "snapshotNodeCount": 0,
  "orphanNodeStillInDb": true,
  "removedByOpaqueId": true
}
```

**Performance output**

```json
{
  "nodes": 1000,
  "queries": 5,
  "elapsedMs": 140,
  "payloadBytes": 701820,
  "paths": 1
}
```

**Browser functional output**

```text
PASS: Journey page renders h1
PASS: path creation via UI
PASS: add canonical paper node via UI
PASS: shared participant path appears in inspector
PASS: node status change via UI
PASS: non-owner sees no add-node control
PASS: non-owner sees no archive control
PASS: deep Journey URL survives refresh
PASS: workspace switch rewrites /w/[workspaceId] route
PASS: Chinese Journey heading
```

**Browser archive/restore output**

```text
PASS: new path visible before archive
PASS: archived path hidden from default rail
PASS: owner can show archived path
PASS: restore control visible on archived path
PASS: path restored to editable state
```

**390 px responsive probe**

```json
{"innerWidth":390,"scrollWidth":390,"bodyScrollWidth":390}
```

### 20.3 Migration evidence

```text
Fresh database: All migrations have been successfully applied.
Existing-history clone: six pending migrations applied, including
20261206150000_wf1_journey_foundation.
prisma validate: The schema at prisma/schema.prisma is valid.
prisma migrate diff (fresh): No difference detected.
prisma migrate diff (history): No difference detected.
```

### 20.4 Repository preservation confirmation

- No implementation file was modified by this audit.
- No test was modified.
- No schema or migration was modified.
- No stage/commit/push occurred.
- Both disposable audit databases were dropped after use.
- The only repository addition from this audit is this report.

---

*End of audit.*
