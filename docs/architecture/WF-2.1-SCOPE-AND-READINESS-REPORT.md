# WF-2.1 — Scope and Readiness Report

**Document type:** Scope discovery, product-boundary analysis, and implementation readiness
**Date:** 2026-12-07
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/t3-3-chunk-persistence` / `5b4416bc46972828f3e1cbf204572734ed4a7b39`
**Deliverable:** `docs/architecture/WF-2.1-SCOPE-AND-READINESS-REPORT.md`
**Implementation status:** No implementation has been made before this report.

---

## 1. Executive summary

WF-2.1 is **not** defined as a complete, product-approved phase anywhere in the
repository. The only explicit WF-2.1 definition is a four-item “Journey
strengthening” recommendation in
`WORKSTATION-AUTONOMOUS-IMPLEMENTATION-PLAN.md` §15. Two of those four items
depend on unresolved product decisions and must not be implemented:

1. an explicit `JourneyStep` edge — blocked by the unresolved journey
   projection/branching decisions (`UQ-08`, `UQ-18`; `AR-03` is `PROPOSED`);
2. “create canonical task from node” — a concrete Journey action whose action
   set is `PROPOSED`, not approved (`UQ-15`, `UQ-20`; `PD-09` confirms the
   capability but not the action).

The remaining two items are approved by existing architectural/product
constraints and by the WF-1 acceptance follow-ups:

3. a bounded per-path Journey node window and a stable selection URL;
4. Playwright coverage for the Journey security/selection/lifecycle behavior.

**Readiness verdict: `READY WITH CONSTRAINTS`.**

The constrained WF-2.1 scope is **Journey read hardening and selection
continuity**. It has no new product decisions, no new schema, no new roles, no
JourneyStep, no ResearchQuestion, no Tree/Graph/Timeline redesign, and no
Task/Project Manager work. It directly addresses the accepted `JAA-PERF-001`
follow-up and the unverified selection-URL/browser gaps without expanding
WF-1’s product scope.

---

## 2. Exact WF-2.1 scope

### 2.1 In scope

| Area | Scope | Classification |
|---|---|---|
| Bounded Journey reads | Per-path node page with an explicit default/maximum, cursor pagination, and no unbounded target `IN` query | EXISTING ARCHITECTURAL DECISION + ROUTINE ENGINEERING DECISION |
| Safe target loading | Chunked target queries so a large page cannot exhaust PostgreSQL parser stack | ROUTINE ENGINEERING DECISION |
| Stable selection URL | Deep-linkable selected path, selected shared entity, view lens, and archived-path state | EXISTING UX REQUIREMENT / ROUTINE UX DECISION |
| Per-path “load more” | Client can append the next bounded page without reloading the whole Workspace | ROUTINE ENGINEERING DECISION |
| Visibility-aware pagination | Hidden nodes are omitted before counts/participants/serialization; cursors advance without leaking | EXISTING SECURITY INVARIANT |
| Regression coverage | Service/DB/API tests for bounds, visibility, cursor behavior, and target-load chunking | ROUTINE ENGINEERING DECISION |
| Playwright coverage | Journey deep link, shared-node selection, owner/non-owner controls, bounded loading, responsive behavior | ROUTINE ENGINEERING DECISION |

### 2.2 Explicitly excluded

| Excluded item | Reason |
|---|---|
| `JourneyStep` edge / branching / merging | `AR-03` is `PROPOSED`; `UQ-08` and `UQ-18` are unresolved. The implementation plan itself says “only after deciding branch/merge.” |
| Create canonical task/question/report/finding from a node | Concrete Journey actions are `PROPOSED` under `UQ-15`/`UQ-20`; only the general capability is approved by `PD-09`. |
| `ResearchQuestion` model | `AR-07` / `WV-05` are `PROPOSED`; no schema approval. |
| Stored `JourneyNode` projection | `AR-03`, `UQ-08` unresolved. WF-1’s derived projection remains authoritative. |
| Tree/Graph/Timeline view redesign | WF-2’s full view family is a roadmap proposal, not an approved WF-2.1 deliverable. |
| Task Manager / Project Manager | Separate phase (`PD-05`/`PD-08`), with `UQ-02`, `UQ-04`, `UQ-05`, `UQ-06` unresolved. |
| New roles / ProjectMember / co-editing / private paths | Deferred or blocked by `UQ-02`, `UQ-07`, `ADR-005`. |
| KnowledgeRelation / Knowledge Graph | Separate phase and `PROPOSED` model (`PD-12`, `AR-15`). |
| Time tracking / AI / RAG | Separate phases and unresolved decisions. |
| New schema or migration | Not required for bounded reads or URL state. Avoiding schema change preserves WF-1’s accepted migration. |

---

## 3. Source documents and evidence

### 3.1 Authoritative sources read

- `docs/architecture/WF-0-PRODUCT-DECISION-REGISTER.md` (complete)
- `docs/architecture/WORKSTATION-AUTONOMOUS-IMPLEMENTATION-PLAN.md` (complete)
- `docs/product/RESEARCHFLOW-UX-IMPLEMENTATION-ROADMAP.md` (WF-2/WF-3 sections and phase overview)
- `docs/product/RESEARCHFLOW-PRODUCT-VISION.md`
- `docs/product/RESEARCHFLOW-UX-ARCHITECTURE.md`
- `docs/product/RESEARCHFLOW-EXISTING-SYSTEM-INTEGRATION.md`
- `docs/architecture/WF-1-JOURNEY-INDEPENDENT-ACCEPTANCE-AUDIT.md`
- `docs/architecture/WF-1.1-JOURNEY-REMEDIATION-REPORT.md`
- `docs/architecture/WF-1.1-INDEPENDENT-ACCEPTANCE-AUDIT.md`
- `docs/architecture/T3-4A-SCOPE-AND-READINESS-REPORT.md` (roadmap and sequencing context)

### 3.2 Direct evidence for the WF-2.1 label

`WORKSTATION-AUTONOMOUS-IMPLEMENTATION-PLAN.md` §15 is the only place that names
WF-2.1:

```text
Build WF-2.1 — Journey strengthening before starting Task/Project Manager:
1. Add an explicit JourneyStep edge only after deciding branch/merge ...
2. Add "create canonical task from node" with an idempotency key ...
3. Add a bounded per-path node window and a stable shared-node selection URL.
4. Add Playwright coverage for create-path, add-node, shared-node visibility,
   and owner-only controls.
```

This is an implementation-plan recommendation, not an approved product
specification. It cannot promote `JourneyStep` or create-from-node into approved
scope.

### 3.3 Evidence that the blocked items remain blocked

| Blocked item | Evidence |
|---|---|
| `JourneyStep` | `WF-0` §5.10: `PD-10` confirms trajectory semantics, but “explicit `JourneyStep` model” is `PROPOSED`; `UQ-08` and `UQ-18` unresolved. §8 `AR-03` is `PROPOSED`. |
| Create task from node | `WF-0` §5.9: `PD-09` confirms the Journey is interactive, but “concrete journey actions” are `PROPOSED` under `UQ-15`/`UQ-20`. §13 lists both as unresolved. |
| `ResearchQuestion` | `WF-0` §5.11/§8: `AR-07` and `WV-05` are `PROPOSED`. |
| Full WF-2 views/schema | `RESEARCHFLOW-UX-IMPLEMENTATION-ROADMAP.md` §6 is a roadmap proposal; `WF-0` does not approve its schema or view family. |

### 3.4 Evidence that bounded reads and URL continuity are safe

- `WF-1.1-INDEPENDENT-ACCEPTANCE-AUDIT.md` records the 10,000-node failure and
  requires bounded reads before broader deployment.
- `WORKSTATION-AUTONOMOUS-IMPLEMENTATION-PLAN.md` §14–§15 lists the unbounded
  snapshot and stable shared-node URL as known limitations/next steps.
- `WF-1-JOURNEY-INDEPENDENT-ACCEPTANCE-AUDIT.md` §9.2 records selection state as
  not URL-addressable and recommends a fix.
- These are read/performance/navigation changes. They do not alter ownership,
  visibility, collaboration, tasks, projects, or journey semantics.

---

## 4. Approved decisions applicable to WF-2.1

| Decision | Application |
|---|---|
| `PD-01` Collaborative Research Workstation | Preserve the Workstation identity; no redesign. |
| `PD-02` Shared Journey; members see paths | Pagination must not hide path identity or change path visibility. |
| `PD-03` Color-coded researcher paths | Preserve path colors and shared participants. |
| `PD-04` Multiple researchers on one canonical resource | Preserve derived shared-node behavior. |
| `PD-09` Journey is interactive | Bounded reads and stable selection support the approved environment; no new action set is added. |
| `PD-10` Actual trajectory, not task dependencies | Do not touch trajectory semantics or add task-dependency edges. |
| `PD-11` Reuse canonical entities | No duplicate models; page nodes reference canonical entities. |
| `PD-12` Journey ≠ Knowledge Graph | No semantic edges introduced. |
| Critical authorization rule | Every page and every target load re-authorizes canonical access. |
| D-02 | Personal report/finding content remains author-only. |
| Workspace tenancy | Every query remains Workspace-scoped; cross-Workspace IDs are not found. |
| Archived Workspace read-only | Existing write rejection remains; reads remain allowed. |
| Archived path semantics | Owner-only archived visibility remains. |

---

## 5. Unresolved product questions (not answered by this report)

| ID | Question | Effect on WF-2.1 |
|---|---|---|
| `UQ-08` | Stored `JourneyNode`, read-time projection, or direct typed references? | WF-2.1 keeps the existing read-time derived projection; no change. |
| `UQ-15` | Which concrete actions may a researcher perform from the Journey? | Blocks create-task/question/report/finding from a node. |
| `UQ-18` | Is `TaskDependency` shown on the Journey as an overlay? | Blocks any overlay work. |
| `UQ-20` | What does “advance research” mean operationally? | Blocks new journey actions. |
| `UQ-01`, `UQ-07` | Journey membership/private paths | Not touched; shared Workspace paths remain. |
| `UQ-02`–`UQ-06` | Manager/task-project/IA/naming | Task/Project Manager excluded. |
| `UQ-13` | Graph library | No graph work. |
| `UQ-17` | Legacy route migration | Only the existing `/w/[workspaceId]/journey` route is touched. |

No unresolved question is silently resolved by this report.

---

## 6. Proposed technical architecture

### 6.1 Backend

1. **Per-path node window.**
   - Add explicit constants for default and maximum page size.
   - The snapshot returns a bounded first page per visible path plus a
     per-path `nextNodeCursor` and `hasMoreNodes`.
   - `nodeCount` becomes the number of visible nodes in the loaded page; the
     client renders a “+”/truncation indicator when more pages exist.
2. **Per-path pagination endpoint.**
   - `GET /api/w/[workspaceId]/journey/paths/[pathId]/nodes` with
     `cursor`, `limit`, and optional `entityType` + `entityId` focus.
   - The endpoint returns the path DTO for the page (nodes, participants,
     cursor, truncation flag) so the client can replace one path without
     reloading the whole snapshot.
3. **Target-load chunking.**
   - `loadVisibleTargets` splits ID lists into bounded chunks before querying
     Paper/Task/Topic/Report/Finding targets.
   - This prevents the PostgreSQL parser-stack failure even if the total page
     contains more IDs than the current single-query threshold.
4. **Visibility-aware pagination.**
   - Page rows are loaded by stored order, then targets are re-authorized; rows
     without an authorized target are omitted.
   - Cursors are computed from the last stored page row, so hidden rows do not
     stall pagination.
   - Counts and participants are computed only from authorized rows and visible
     paths.
5. **Stable selection URL.**
   - URL state carries `path`, `entityType`, `entityId`, `view`, and
     `includeArchived`.
   - The selected entity key is canonical (`PAPER:<paperId>`,
     `REPORT:<reportId>`, etc.), not a path-membership-only id.
   - If the entity is outside the first page, the focus query returns the page
     containing it.

### 6.2 Frontend

- Initialize selection from the URL on hydration.
- Update the URL with `history.replaceState` when selection/view/archive state
  changes.
- Support `popstate` re-application for back/forward.
- Add a “Load more” control on the selected path when `hasMoreNodes`.
- Add a bounded-team-lens note; the team lens uses the loaded page set and does
  not claim workspace-wide completeness.
- Preserve all existing owner/non-owner controls, status/move/remove/archive
  actions, and inspector behavior.

### 6.3 Data model

**No schema change and no migration.** Values, ordering, uniqueness, and tenant
constraints remain exactly as accepted in WF-1.

---

## 7. Existing components to reuse

| Component | Reuse |
|---|---|
| `apps/web/lib/journey.ts` | Snapshot, target loaders, path ownership, Activity, errors |
| `packages/core/src/journey.ts` | Entity/status/color/name rules |
| `libraryResourceReadScopeWhere` | Paper authorization |
| `buildResearchOutputVisibilityWhere` | Report/Finding authorization |
| `resolveApiWorkspace` / `canViewJourney` | Workspace/auth |
| `recordActivity` / `filterVisibleJourneyActivities` | Activity contracts |
| `JourneyWorkstation` | Client shell, inspector, timeline, actions |
| `apps/web/app/w/[workspaceId]/layout.tsx` | Workspace-authoritative page shell |
| Existing route/error/loading conventions | API/page errors |
| Playwright | Browser acceptance |

No second Journey service, task/report model, or graph store is introduced.

---

## 8. Data-model impact

| Item | Impact |
|---|---|
| Prisma schema | None |
| Migration | None |
| Existing tables | Read-only use of `JourneyPath`, `JourneyPathNode`, canonical targets |
| New columns | None |
| Indexes | Existing `(workspaceId, pathId, position)` supports page ordering |
| Cursor storage | Stateless encoded cursor; no persistence |
| Data integrity | Existing unique membership, composite path FK, and position invariants preserved |

If implementation discovers a hard need for a schema change, it must stop and
return to the product/architecture boundary rather than invent a migration.

---

## 9. API impact

### 9.1 Changed response shape (additive)

`GET /api/w/[workspaceId]/journey` adds per-path:

```ts
hasMoreNodes: boolean;
nextNodeCursor: string | null;
```

`nodeCount` remains the visible loaded count for the path.

### 9.2 New endpoint

`GET /api/w/[workspaceId]/journey/paths/[pathId]/nodes`

Query:

```text
cursor?: string
limit?: 1..500
entityType?: PAPER|TASK|TOPIC|REPORT|FINDING
entityId?: string
```

Response:

```ts
{
  path: JourneyPathDto; // page nodes + cursor + truncation flag
}
```

Authorization: route Workspace membership, Journey view permission, visible-path
check, canonical target re-authorization. Hidden paths and hidden entities use
non-revealing 404/empty semantics.

### 9.3 Unchanged endpoints

Path create/update/archive/restore, node add/status/move/remove, and candidates
remain unchanged except for DTO addition where required.

---

## 10. Frontend impact

- Journey page still renders path rail, timeline, inspector, actions, and team
  lens.
- New: URL-backed selection, “Load more” for a bounded path page, truncation
  indicator, bounded-team-lens note.
- New test ids/accessible names only where needed for stable Playwright selectors.
- No visual redesign, no new view family, no new action.

---

## 11. Authorization and tenancy considerations

1. Every snapshot page and pagination query filters by `workspaceId`.
2. Every path page verifies path visibility: active path, or archived and owned
   by the viewer.
3. Every node target is re-authorized with the same predicates as WF-1.
4. Hidden nodes count as absent; they do not appear in `nodes`, `nodeCount`,
   participants, or counts.
5. Cursors never encode authorization; a cursor only selects stored order.
   A forged cursor cannot widen visibility.
6. Participants include only visible paths and authorized entities.
7. Cross-Workspace path ids return the same not-found semantics as missing.
8. Archived Workspace reads remain allowed; mutations remain rejected by the
   existing writable resolver.
9. Activity is not changed except that bounded target loading must not widen its
   visibility.
10. No authorization result is cached across requests.

---

## 12. Testing strategy

| Layer | Coverage |
|---|---|
| Core unit | Cursor validation (if pure helpers are added), URL/selection parsing helpers, page limit clamping |
| DB/service | Page bounds; cursor continuity; no duplicate/missing nodes; hidden-node omission; hidden path rejection; focus entity; participants; 1,000-node pagination; chunked target load |
| API | New endpoint auth, validation, cursor errors, hidden path/entity, `limit` bounds, response shape |
| Existing regression | Core, DB, web, Journey DB, Journey route, Activity route, lint, Prisma, build |
| Browser | Deep link to shared entity; selected path/node; owner/non-owner controls; private-title absence; load-more; responsive 390 px |
| Security | Cross-Workspace, private Paper/report/finding, archived path/Workspace, no existence leak |
| Performance | 10,000-node path snapshot must not fail; measure page payload/time and full-page traversal |

Database tests use a disposable database whose name contains `test`. No
destructive test runs against the development database.

---

## 13. Acceptance criteria

1. A path with 10,000 nodes returns a bounded snapshot page and does not produce
   the PostgreSQL `54001` failure.
2. The default per-path page is explicit and the maximum is enforced at the API
   boundary.
3. A cursor returns the next page without duplicates or omissions for authorized
   rows; hidden rows do not stall pagination.
4. Hidden nodes are absent from `nodes`, `nodeCount`, participants, and pages.
5. A deep link selecting a path and shared canonical entity opens the matching
   inspector state; an entity outside the first page is resolved by focus.
6. Owner-only controls remain absent for non-owners.
7. Archived path/Workspace semantics remain unchanged.
8. Existing WF-1 service, route, Activity, and security tests pass.
9. Core, DB, web, lint, Prisma validation, migration parity, and production build
   pass.
10. Playwright covers the deep link, shared-node visibility, owner controls, and
    bounded loading.
11. No schema/migration change and no new product decision are introduced.

---

## 14. Dependencies and sequencing

1. Readiness report (this document).
2. Backend page/cursor and target chunking.
3. API endpoint.
4. Client URL state and load-more.
5. Service/API tests.
6. Playwright and full regression.
7. Implementation report.

Dependencies on other phases: none. The work uses only accepted WF-1 code and
canonical authorization services. It does not depend on `UQ-08`, `UQ-15`,
`UQ-18`, Task Manager, Project Manager, ResearchQuestion, or Knowledge Graph.

---

## 15. Explicit exclusions

- No `JourneyStep` or branch/merge model.
- No create-task/question/report/finding from a node.
- No `ResearchQuestion` schema.
- No stored `JourneyNode` projection.
- No Tree/Graph/Timeline redesign.
- No Task Manager or Project Manager.
- No new roles, ProjectMember, private paths, co-editing, or sharing model.
- No KnowledgeRelation or Knowledge Graph.
- No TimeEntry, AI, RAG, embeddings, or citations.
- No schema or migration change.
- No Docker/infrastructure change.
- No route migration outside `/w/[workspaceId]/journey`.

---

## 16. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Visibility-aware pagination returns sparse pages | Cursor advances past stored rows; client can request more; tests cover hidden interleaving |
| Participant list becomes partial | Participants are computed from authorized page entities and visible paths; the team lens is explicitly bounded |
| URL state creates history/noise loops | Use replaceState for initial/deep-link sync, pushState only for user selection if implemented; guard with a hydration ref |
| Focus on an entity outside the first page | Add a focus query that returns the page containing the authorized entity |
| Cursor forgery | Encode/decode with strict version, path id, order tuple, and validation; never trust authorization from cursor |
| Query explosion from many paths | Per-path page queries and chunked target loads; document small-team bound |
| Backward incompatibility | DTO additions are additive; small paths continue to return all nodes |
| Scope creep | The blocked items are listed explicitly; no product decision is invented |

---

## 17. Readiness verdict

### `READY WITH CONSTRAINTS`

**Accepted for implementation:** bounded per-path Journey reads, chunked target
loading, stable selection URL, per-path load-more, and Playwright/regression
coverage.

**Not accepted for implementation:** `JourneyStep`, create-from-node, stored
`JourneyNode`, `ResearchQuestion`, full WF-2 views, Task/Project Manager, and any
new role/schema decision.

These constraints do not require an unapproved product decision. They preserve
every binding architectural invariant and directly address the accepted WF-1
follow-ups. Implementation may proceed within this constrained scope.

---

*End of readiness report.*
