# WF-2.1 — Implementation and Acceptance Report

**Document type:** Implementation, verification, and self-audit report
**Date:** 2026-12-07
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/t3-3-chunk-persistence` / `5b4416bc46972828f3e1cbf204572734ed4a7b39`
**Readiness report:** `docs/architecture/WF-2.1-SCOPE-AND-READINESS-REPORT.md`
**Commit / push:** None

---

## 1. Final scope

WF-2.1 was implemented as the **constrained Journey read-hardening and
selection-continuity scope** established by the readiness report:

1. Bounded per-path Journey node windows.
2. Cursor pagination for a path, with a “load more” client flow.
3. Chunked canonical target loading to eliminate the PostgreSQL parser-stack
   failure reproduced by the WF-1.1 audit.
4. Visibility-aware pagination: hidden nodes are omitted from nodes, counts,
   participants, and focus results.
5. Stable, deep-linkable selection URLs for path and shared canonical entity.
6. A focus query that resolves an entity beyond the first bounded page.
7. Playwright acceptance coverage for shared-node deep links, load-more,
   owner-only controls, private-content absence, and 390 px responsiveness.

The following were **not** implemented because they require unresolved product
decisions:

- `JourneyStep` / branch / merge model (`UQ-08`, `UQ-18`; `AR-03` proposed).
- Create task/question/report/finding from a Journey node (`UQ-15`, `UQ-20`;
  concrete actions proposed).
- `ResearchQuestion`, stored `JourneyNode`, full Tree/Graph/Timeline family.
- Task Manager / Project Manager and any role/task-project change.

No new product decision was made.

---

## 2. Readiness reference

The readiness report recorded:

- **Verdict:** `READY WITH CONSTRAINTS`.
- **Accepted scope:** bounded reads, chunked targets, stable URL, load-more,
  Playwright/regression coverage.
- **Rejected/blocked scope:** `JourneyStep`, create-from-node,
  `ResearchQuestion`, stored `JourneyNode`, full WF-2 views, Task/Project
  Manager, new roles/schema.

Implementation followed that boundary exactly.

---

## 3. Implementation plan (executed)

| Increment | Work | Result |
|---|---|---|
| 1 | Shared page-size contract and encrypted keyset cursor | Done |
| 2 | Chunked target loading and page/participant helpers | Done |
| 3 | Bounded snapshot DTO/semantics | Done |
| 4 | Per-path pagination/focus service | Done |
| 5 | `GET /journey/paths/[pathId]/nodes` route | Done |
| 6 | Client URL state, focus, load-more, truncation UI | Done |
| 7 | Service/DB/API tests | Done |
| 8 | Playwright Journey suite | Done |
| 9 | Regression, lint, Prisma, build, performance | Done |
| 10 | This implementation report | Done |

---

## 4. Architectural decisions

| ID | Decision | Rationale |
|---|---|---|
| `WF21-01` | Page size contract lives in `packages/core/src/journey.ts` (`JOURNEY_NODE_PAGE_DEFAULT = 200`, `JOURNEY_NODE_PAGE_MAX = 500`). | One contract for server and client; no drift. |
| `WF21-02` | The snapshot returns a bounded first page **per path**, not the whole path. | Fixes the 9k–10k unbounded target-load failure and makes the response predictable. |
| `WF21-03` | Pagination is keyset-based on `(position, createdAt, id)` and the cursor is AES-256-GCM authenticated-encrypted. | Stable ordering without exposing hidden row ids/positions/timestamps in a decodable token. |
| `WF21-04` | Target loads and participant lookups are chunked (500 and 200 respectively). | Keeps individual SQL queries bounded; the original failure was a single 9k+ parameter relational query. |
| `WF21-05` | Hidden rows are filtered after target re-authorization; cursors advance from the stored page row, not the last visible row. | Prevents hidden rows from stalling pagination and prevents identity disclosure. |
| `WF21-06` | `nodeCount` is the visible loaded count; `hasMoreNodes` and `nextNodeCursor` expose truncation. | Avoids leaking a hidden total while giving the client explicit pagination state. |
| `WF21-07` | The focus query starts a page at the authorized entity’s stored row. | A shared entity beyond the first page remains deep-linkable. |
| `WF21-08` | URL state carries `path`, `entityType`, `entityId`, `view`, `includeArchived`. | Stable shared links without a second schema. |
| `WF21-09` | The client uses `history.replaceState` for selection persistence and a `popstate` listener for external history navigation. | No server navigation on every click; deep links remain stable. |
| `WF21-10` | No schema or migration change. | The accepted WF-1 persistence layer already supports ordering and membership. |

---

## 5. Product decisions relied upon

| Decision | Use |
|---|---|
| `PD-02` Shared Journey; members see paths | Path pages remain Workspace-shared; no visibility change. |
| `PD-03` Color-coded researcher paths | Existing path colors and participants preserved. |
| `PD-04` Multiple researchers on one canonical resource | Derived shared-node behavior preserved. |
| `PD-09` Journey is interactive | Bounded reading and stable selection support the approved environment; no new action set. |
| `PD-10` Actual trajectory, not task dependencies | No trajectory semantics changed; no overlay added. |
| `PD-11` Canonical reuse | Page nodes still reference canonical entities; no duplicate model. |
| `PD-12` Journey ≠ Knowledge Graph | No semantic edge or graph model introduced. |
| Critical authorization rule | Every page/focus re-authorizes the canonical target. |
| D-02 | Personal content remains author-only. |
| Workspace tenancy | Every query is Workspace-scoped; foreign ids are not found. |
| Archived Workspace / archived path | Read-only and owner-only archived visibility preserved. |

No proposed or deferred decision was promoted to approved scope.

---

## 6. Files changed

### 6.1 Implementation

| Path | Change |
|---|---|
| `apps/web/lib/journey.ts` | Bounded per-path pages, encrypted keyset cursor, chunked target loading, participant lookup, focus page, new DTO fields |
| `apps/web/app/api/w/[workspaceId]/journey/route.ts` | Optional validated `nodeLimit` |
| `apps/web/app/api/w/[workspaceId]/journey/paths/[pathId]/nodes/route.ts` | New `GET` page/focus endpoint |
| `apps/web/components/journey-workstation.tsx` | URL state, focus, load-more, truncation UI, team-lens note, test ids |
| `packages/core/src/journey.ts` | Shared page-size contract |
| `apps/web/messages/en.json` | Load-more/truncation/focus strings |
| `apps/web/messages/zh.json` | Chinese equivalents |

### 6.2 Tests

| Path | Change |
|---|---|
| `apps/web/lib/journey.db.test.ts` | Bounded page/cursor/focus/hidden-row tests |
| `apps/web/app/api/w/[workspaceId]/journey/route.test.ts` | Node-limit validation and path-page route tests |
| `apps/web/tests/journey.spec.ts` | New Playwright Journey acceptance suite |

### 6.3 Documentation

| Path | Change |
|---|---|
| `docs/architecture/WF-2.1-SCOPE-AND-READINESS-REPORT.md` | Created |
| `docs/architecture/WF-2.1-IMPLEMENTATION-REPORT.md` | Created |

No Docker, infrastructure, schema, migration, or unrelated source file was
modified.

---

## 7. Schema and migration changes

**None.**

Evidence:

```text
prisma validate: The schema at prisma/schema.prisma is valid
prisma migrate status (wf21_audit_test): 60 migrations found; up to date
prisma migrate diff (wf21_audit_test -> schema): -- This is an empty migration.
Journey migration SHA-256: 463a1bec0c3b3e5e578b2d5037ccff369819a1890afdd4362ff1a15ba44a91d4
All migration checksums: 0 mismatches
```

The existing `JourneyPathNode(workspaceId, pathId, position)` index and unique
membership constraint remain sufficient.

---

## 8. API changes

### 8.1 Snapshot response (additive)

`GET /api/w/[workspaceId]/journey` now returns, per path:

```ts
hasMoreNodes: boolean;
nextNodeCursor: string | null;
```

`nodeCount` is the visible loaded count for this bounded page. Existing small
paths return all nodes and `hasMoreNodes: false`.

The endpoint also accepts an optional validated `nodeLimit` (1..500); the default
is 200.

### 8.2 New endpoint

`GET /api/w/[workspaceId]/journey/paths/[pathId]/nodes`

```text
cursor?: string
limit?: 1..500
entityType?: PAPER|TASK|TOPIC|REPORT|FINDING
entityId?: string
```

Response: `{ path: JourneyPathDto, focusFound: boolean }`.

Behavior:

- Requires active Workspace membership and Journey view permission.
- Path must be visible: active, or archived and owned by the viewer.
- `cursor` and `entityType/entityId` focus are mutually exclusive.
- Focus on a hidden entity returns the same `404 NODE_NOT_FOUND` as a missing
  entity.
- Cursor is path-bound, authenticated-encrypted, and validated.
- Every target is re-authorized; hidden targets are omitted.

### 8.3 Unchanged

Path create/update/archive/restore, node add/status/move/remove, candidates, and
Activity routes keep their existing contracts and authorization.

---

## 9. Frontend changes

- Path/node selection is deep-linkable:
  `?path=<pathId>&entityType=<type>&entityId=<id>&view=team&includeArchived=1`.
- Selecting a node updates the URL without a server navigation.
- A shared entity beyond the first page is resolved by the focus endpoint.
- The selected path shows a **Load more nodes** control while
  `hasMoreNodes` is true; the control appends the next page and disappears when
  the path is complete.
- Path counts display a `+` when the loaded window is truncated.
- The team lens explicitly states that it shows the loaded window.
- Existing inspector, status, move, remove, archive, candidate, and owner-only
  behavior is preserved.
- Added stable `data-testid` hooks for browser acceptance.
- English and Chinese copy added for load-more, loading, team-lens truncation,
  and unavailable shared selection.

---

## 10. Authorization review

| Check | Result |
|---|---|
| Workspace membership on snapshot/page/focus | Enforced by `resolveApiWorkspace` on every route |
| Journey view permission | `canViewJourney` |
| Path visibility | Active paths visible; archived paths owner-only |
| Cross-Workspace path id | `404 PATH_NOT_FOUND` |
| Paper visibility | `libraryResourceReadScopeWhere` |
| Report/Finding visibility | `buildResearchOutputVisibilityWhere` (D-02 + anchored Paper) |
| Task/Topic visibility | Workspace-scoped canonical lookup |
| Hidden node in page | Omitted after target authorization |
| Hidden node in count | Excluded; count is visible loaded nodes |
| Hidden node in participants | Excluded; participants come from authorized page entities and visible paths |
| Hidden focus entity | Same `404 NODE_NOT_FOUND` as missing |
| Cursor metadata | Encrypted; cannot be decoded by the client |
| Cursor forgery/cross-path use | AES-GCM authentication/path binding fails closed with `400` |
| Archived Workspace | Reads allowed; page DTO `canEdit=false`; mutations still rejected by the writable resolver |
| Activity | No visibility widening; chunked target loading preserves the WF-1 filters |
| Existence oracle | Hidden paths/entities use not-found semantics; bounded truncation is documented as a low-risk existence side-channel |

No canonical authorization was weakened.

---

## 11. Concurrency review

- WF-2.1 changes are read-only for Journey data. Existing mutation locks and
  transaction boundaries are untouched.
- The accepted per-path advisory lock still serializes add/status/move/remove/
  archive/restore.
- Pagination reads use `(position, createdAt, id)` keyset ordering, so a page
  boundary is deterministic for a stable dataset.
- Concurrent inserts/removals can shift later keyset pages; the client dedupes
  appended nodes by id. This is a read-view trade-off, not a mutation risk.
- Cursors are path-bound and encrypted; a cursor from another path or a forged
  cursor is rejected.
- No new mutation path or lock order was introduced.

---

## 12. Performance measurements

### 12.1 Original failure eliminated — 10,000 nodes

Ten thousand TASK nodes were created on one path in an isolated database.

```json
{"phase":"snapshot","nodes":200,"hasMoreNodes":true,"hasCursor":true,
 "elapsedMs":118,"payloadBytes":129723,"queryCount":5,
 "heapDeltaBytes":2221208}
{"phase":"traversal","pages":50,"collected":10000,"unique":10000,
 "first":true,"last":true,"traversalMs":2854}
```

- The snapshot no longer produces PostgreSQL `54001 stack depth limit exceeded`.
- Initial payload is **129,723 bytes** instead of an unbounded multi-megabyte
  response.
- Full traversal returns all **10,000 unique** nodes in 50 pages.
- Full traversal takes **2.85 s** locally.

### 12.2 Multi-path chunking

Three paths with 500 nodes each (1,500 target IDs):

```json
{"paths":3,"nodes":1500,"pagesComplete":true,"elapsedMs":281,
 "payloadBytes":978809,"queryCount":18}
```

This exercises chunked target loading and participant lookup across paths with
no stack failure.

### 12.3 Assessment

The accepted `JAA-PERF-001` failure mode is removed. The design is bounded per
path and per query. A many-path Workspace can still produce a larger aggregate
snapshot; that is documented as a small-team limitation, not an unbounded
single-query failure.

---

## 13. Tests executed

All commands were run from `/home/mehd/Researcher_Lab/paper-viewer`.

| Command | Exit | Result |
|---|---:|---|
| `pnpm --filter @paper-viewer/core test` | 0 | 156 passed, 17 files |
| `pnpm --filter @paper-viewer/db test` | 0 | 90 passed, 178 skipped |
| `pnpm --filter @paper-viewer/web test` | 0 | 1149 passed, 256 skipped |
| `JOURNEY_TEST_DATABASE_URL=… pnpm --filter @paper-viewer/web exec vitest run lib/journey.db.test.ts` | 0 | 24 passed |
| `pnpm --filter @paper-viewer/web exec vitest run 'app/api/w/[workspaceId]/journey/route.test.ts'` | 0 | 13 passed |
| `pnpm --filter @paper-viewer/web exec vitest run app/api/activities/route.test.ts` | 0 | 8 passed |
| `pnpm -r lint` | 0 | core, storage, db, web passed |
| `prisma validate` | 0 | Schema valid |
| `prisma migrate status` | 0 | 60 migrations; up to date |
| `prisma migrate diff` | 0 | Empty migration |
| `pnpm --filter @paper-viewer/web build` | 0 | Journey route compiled |
| `playwright test tests/journey.spec.ts` | 0 | 4 passed |
| 10,000-node performance harness | 0 | Bounded snapshot + 50-page full traversal |
| 1,500-node multi-path harness | 0 | 3 paths, 1,500 nodes, 18 queries |
| Migration checksum comparison | 0 | 60/60 match |

Database tests used disposable `wf21_audit_test`, whose name contains `test`.
The development database was not reset or mutated.

---

## 14. Test results

- All existing core, DB, web, Journey DB, Journey route, and Activity route suites
  pass.
- New service tests cover:
  - 250-node path pagination: 100 + 100 + 50 nodes, 3 pages, no duplicates;
  - entity focus at position 150;
  - hidden rows omitted across every page (7 visible of 11 stored for the
    non-owner);
  - hidden focus rejected as `404 NODE_NOT_FOUND`;
  - malformed cursor and cross-path cursor rejected as `400`.
- New route tests cover:
  - cursor page;
  - entity focus;
  - `limit` bounds and contradictory query rejection;
  - hidden path error mapping;
  - snapshot `nodeLimit` validation.
- Playwright covers:
  - shared entity deep link beyond the first page;
  - private title/id absence for a non-owner;
  - load-more and later-page node visibility;
  - URL update on shared-node selection;
  - owner controls and private nodes for the owner;
  - 390 px no horizontal overflow.

No test was reported as passed without execution.

---

## 15. Browser verification

Environment: real Next.js development server, real PostgreSQL
`wf21_audit_test`, real login, headless Chromium via Playwright.

```text
✓ deep-links a shared entity beyond the first bounded page without leaking private titles
✓ loads the next bounded page and keeps private nodes absent for a non-owner
✓ shows owner-only controls and private nodes to the path owner
✓ is responsive at 390 px and keeps the Journey usable

4 passed (final run 30.0s)
```

The browser run logs an unauthenticated `/today` render before the authenticated
navigation; it does not affect any assertion and all four tests pass.

---

## 16. Known limitations

1. **Per-path count is loaded count.** A truncated path shows `nodeCount+`, not
   the hidden total. This is deliberate to avoid leaking hidden counts.
2. **Team lens is bounded.** It shows the currently loaded node window and says
   so. It is not a whole-Workspace aggregate.
3. **Focus page starts at the entity.** Deep-linking an entity beyond the first
   page replaces the path view with the page starting at that entity; earlier
   nodes are not automatically backfilled.
4. **Back/forward selection restoration is partial.** Deep links and URL updates
   are stable; selection changes use `replaceState`, and a `popstate` listener
   handles external history navigation. Per-click back/forward history is not
   generated.
5. **Bounded truncation is an existence side-channel.** `hasMoreNodes`/`+` and
   position gaps can reveal that hidden or additional rows exist, but not their
   identity, title, type, or canonical metadata. This is P3 and consistent with
   the accepted WF-1 position-gap finding.
6. **Many-path snapshots remain aggregate-bounded, not globally capped.** The
   default is 200 nodes per path; a large number of paths can still produce a
   large aggregate response. This is acceptable for the accepted small-team
   scope.
7. **Cursor key rotation.** Cursors are encrypted with a key derived from
   `AUTH_SECRET`; rotating the secret invalidates in-flight cursors, which fail
   with `400` and require a refresh. This is acceptable for short-lived page
   tokens.
8. **No new Journey actions.** Create-task/question/report/finding from a node
   remains unimplemented by design.

---

## 17. Deferred follow-ups

### Blocked product decisions

- `JourneyStep`/branch/merge (`UQ-08`, `UQ-18`).
- Concrete Journey actions and create-from-node (`UQ-15`, `UQ-20`).
- `ResearchQuestion` (`WV-05`/`AR-07`).
- Stored `JourneyNode` vs read-time projection (`UQ-08`).
- Full Tree/Graph/Timeline view family.
- Task Manager / Project Manager (`UQ-02`, `UQ-04`, `UQ-05`, `UQ-06`).
- Private paths (`UQ-07`), project membership (`ADR-005`/`UQ-14`).

### Existing WF-1 follow-ups still tracked

- `JAA-DATA-001` orphan Journey nodes and reconciliation.
- `JAA-LIFECYCLE-001` hidden-membership discovery UI.
- Activity pagination existence side-channel.
- Position-gap side-channel.
- Full keyboard/screen-reader and cross-breakpoint Playwright coverage beyond
  the new 390 px check.

None of these was silently folded into WF-2.1.

---

## 18. Git state

Before this report, the repository state was:

- Branch: `feat/t3-3-chunk-persistence`.
- HEAD: `5b4416bc46972828f3e1cbf204572734ed4a7b39`.
- Upstream: `origin/feat/t3-3-chunk-persistence`.
- `main...HEAD` = `0 1`.
- No staged changes.
- No commit, push, reset, clean, stash, or branch switch.

Changed/created by this implementation:

- `apps/web/lib/journey.ts`
- `apps/web/lib/journey.db.test.ts`
- `apps/web/app/api/w/[workspaceId]/journey/route.ts`
- `apps/web/app/api/w/[workspaceId]/journey/route.test.ts`
- `apps/web/app/api/w/[workspaceId]/journey/paths/[pathId]/nodes/route.ts`
- `apps/web/components/journey-workstation.tsx`
- `apps/web/messages/en.json`
- `apps/web/messages/zh.json`
- `packages/core/src/journey.ts`
- `apps/web/tests/journey.spec.ts` (new)
- `docs/architecture/WF-2.1-SCOPE-AND-READINESS-REPORT.md` (new)
- `docs/architecture/WF-2.1-IMPLEMENTATION-REPORT.md` (new)

Pre-existing WF-1 tracked modifications in `app-shell.tsx`,
`workspace-switcher.tsx`, `activities/route.ts`, `activities/route.test.ts`,
`background/activities.ts`, `research-outputs.ts`, `core/package.json`, and
`schema.prisma` were preserved. The only tracked changes added by this work are
the four English/Chinese Journey message keys (eight lines total).

No schema or migration file was changed. The disposable `wf21_audit_test`
database was used for destructive verification; it was dropped after evidence
collection. The development database was not mutated.

---

## 19. Self-audit

### Scope discipline

- No `JourneyStep`, create-from-node, `ResearchQuestion`, stored `JourneyNode`,
  Task/Project Manager, role, or schema decision was implemented.
- The readiness report's blocked list matches the implementation report's
  deferred list.

### Security

- Every page/focus re-authorizes canonical targets.
- Hidden nodes are omitted before counts, participants, and serialization.
- Hidden focus uses the same not-found response as missing.
- Cursors are encrypted and path-bound; forged/cross-path cursors fail closed.
- Cross-Workspace paths are not found.
- Archived-path visibility and archived-Workspace read-only behavior are
  preserved.
- No canonical authorization predicate was weakened.

### Data integrity

- No schema/migration change.
- Existing unique membership and position constraints remain.
- Pagination is read-only; existing mutation locks are untouched.
- Migration checksums all match.

### Performance

- The 10,000-node failure is eliminated.
- Snapshot payload and query count are bounded per path.
- Full traversal returns all 10,000 unique nodes.
- Multi-path target/participant chunking works.

### Verification

- Core, DB, web, Journey DB, route, Activity, lint, Prisma, migration, build,
  performance, and Playwright checks were executed.
- No PASS claim is based only on the previous report or an unexecuted test.

---

## 20. Final verdict

### IMPLEMENTATION PASS — for the approved constrained WF-2.1 scope

The implemented scope is complete, tested, and consistent with the binding
product and architectural decisions. It fixes the accepted `JAA-PERF-001`
failure mode, adds stable bounded selection, and adds browser coverage without
weakening WF-1 security, tenancy, concurrency, or persistence invariants.

The broader WF-2 “Journey strengthening” items remain **blocked by product
decisions** (`JourneyStep`, branch/merge, create-from-node, `ResearchQuestion`,
full view family). They were not implemented and are not claimed as complete.

---

*End of implementation report.*
