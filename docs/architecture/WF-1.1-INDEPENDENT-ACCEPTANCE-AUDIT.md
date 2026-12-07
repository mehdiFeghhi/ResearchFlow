# WF-1.1 — Independent Acceptance Audit

**Document type:** Independent security, concurrency, database, API, and UI acceptance audit
**Audit date:** 2026-12-07
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Audited branch:** `feat/t3-3-chunk-persistence`
**Audited HEAD:** `5b4416bc46972828f3e1cbf204572734ed4a7b39`
**Audit mode:** audit-only; no implementation, test, schema, migration, or configuration source was modified
**Report path:** `docs/architecture/WF-1.1-INDEPENDENT-ACCEPTANCE-AUDIT.md`

> This audit treats the remediation report as a set of claims, not as evidence.
> Every verdict below is based on direct source inspection and, where marked,
> independent executable behavior against isolated disposable PostgreSQL
> databases, a real Next.js server, and a real Chromium session. The author's
> repository tests were rerun but were not used as the sole evidence.

---

## 1. Executive Verdict

### CONDITIONAL PASS

All four previously identified blocking findings are independently verified as
fixed:

| Finding | Independent verdict |
|---|---|
| `JAA-SEC-001` — canonical ResearchOutput authorization bypass | **FIXED** |
| `JAA-SEC-002` — Journey Activity metadata leakage | **FIXED** |
| `JAA-CONC-001` — archived-path mutation race | **FIXED** |
| `JAA-CONC-002` — remove/reorder lock inconsistency | **FIXED** |

No remaining P0 or P1 security or data-integrity defect was found. The
cross-domain authorization TOCTOU described by the remediation report is real as
a lifecycle race but is **ACCEPTABLE** for this slice: it does not produce a
canonical-resource disclosure, and every Journey read re-authorizes the target.
The affected artifact is a hidden membership on the actor's own path.

WF-1 is accepted for its intended small-team deployment (small Workspace, on the
order of 1,000 nodes per Workspace, which was measured successfully). It is **not**
accepted without qualification for broader or large-workspace deployment because
one non-critical limitation was independently confirmed to be worse than the
remediation report states:

- **`JAA-PERF-001` remains open (P2).** The unbounded snapshot works at 1,000
  nodes but **fails outright at 9,000–10,000 TASK nodes** with PostgreSQL
  `54001 stack depth limit exceeded` in `loadTaskTargets`
  (`apps/web/lib/journey.ts:323`). The remediation report's estimate that a
  10,000-node response is "approximately 7 MB" is not accurate for this
  environment: the request returns an error before producing a response. A hard
  cap or pagination is required before broader deployment.

No new P0/P1 issue was found. The remaining follow-ups are P2/P3 and are listed in
Section 16. Because those follow-ups are non-critical but explicitly required
before broader deployment, the verdict is **CONDITIONAL PASS**, not PASS.

---

## 2. Initial Git State

Recorded before any test or database operation:

| Item | Observed value |
|---|---|
| Working directory | `/home/mehd/Researcher_Lab/paper-viewer` |
| Current branch | `feat/t3-3-chunk-persistence` |
| HEAD | `5b4416bc46972828f3e1cbf204572734ed4a7b39` |
| Upstream | `origin/feat/t3-3-chunk-persistence` (up to date) |
| Main relationship | `main...HEAD` = `0 1`; HEAD is one commit ahead; main has no unique commits |
| Staged changes | None |
| Unstaged tracked changes | 10 files (listed below) |
| Untracked files/directories | Journey implementation, Journey tests, Journey migration, and pre-existing documents (listed below) |
| Stash | None |
| Commit / push performed by this audit | None |
| Repository additions by this audit | Only this report |

### 2.1 Tracked modifications present at audit start

```text
 M apps/web/app/api/activities/route.test.ts
 M apps/web/app/api/activities/route.ts
 M apps/web/components/app-shell.tsx
 M apps/web/components/workspace-switcher.tsx
 M apps/web/lib/background/activities.ts
 M apps/web/lib/research-outputs.ts
 M apps/web/messages/en.json
 M apps/web/messages/zh.json
 M packages/core/package.json
 M packages/db/prisma/schema.prisma
```

`git diff --stat` at audit start:

```text
 10 files changed, 350 insertions(+), 12 deletions(-)
```

### 2.2 Untracked files/directories present at audit start

```text
apps/web/app/api/w/[workspaceId]/journey/
apps/web/app/w/
apps/web/components/journey-workstation.tsx
apps/web/lib/journey.db.test.ts
apps/web/lib/journey.ts
docs/architecture/T3-4A-SCOPE-AND-READINESS-REPORT.md
docs/architecture/WF-0-PRODUCT-DECISION-REGISTER.md
docs/architecture/WF-1-JOURNEY-INDEPENDENT-ACCEPTANCE-AUDIT.md
docs/architecture/WF-1.1-JOURNEY-REMEDIATION-REPORT.md
docs/architecture/WORKSTATION-AUTONOMOUS-IMPLEMENTATION-PLAN.md
docs/product/
packages/core/src/journey.ts
packages/core/tests/journey.test.ts
packages/db/prisma/migrations/20261206150000_wf1_journey_foundation/
```

### 2.3 Attribution of the working tree

The remediation report identifies the following files as changed by WF-1.1.
Source inspection is consistent with that claim:

- `apps/web/lib/research-outputs.ts` — shared canonical ResearchOutput predicate.
- `apps/web/lib/journey.ts` — canonical visibility, Activity filtering, shared
  Activity recording, and per-path locks.
- `apps/web/app/api/activities/route.ts` — Journey type allowlist and filter.
- `apps/web/lib/background/activities.ts` — Journey ActivityType union.
- `apps/web/app/api/w/[workspaceId]/journey/route.ts` — `includeArchived=1`.
- `apps/web/lib/journey.db.test.ts` — added security/concurrency coverage.
- `apps/web/app/api/activities/route.test.ts` — added Journey route coverage.
- `apps/web/app/api/w/[workspaceId]/journey/route.test.ts` — added route
  coverage.
- Documentation files under `docs/architecture/`.

The remaining Journey files, UI files, schema additions, migration, messages, app
shell, Workspace switcher, and core Journey module are pre-existing WF-1 work and
were not introduced by this audit. The pre-existing untracked documents
(`WF-0` register, `T3-4A` report, implementation plan, `docs/product/`, and the
original independent audit) were preserved untouched.

---

## 3. Scope and Methodology

### 3.1 Static inspection

The audit inspected the canonical visibility helpers, all Journey service
functions, all Journey route handlers, Activity persistence and serialization, the
Prisma schema, the Journey migration, the Journey tests, the client Workstation,
and the Workspace/auth resolution code. The exact file list is in Section 17.

### 3.2 Isolated database verification

Two disposable databases were created and identified before use:

| Database | Purpose | Identity verification |
|---|---|---|
| `wf11_audit_test` | Fresh migration, service harness, Journey DB tests, HTTP/browser fixtures | Newly created empty database; name contains `test`; 0 migrations before deploy |
| `wf11_audit_history` | Existing-history migration copy | `pg_dump`/restore copy of `paper_viewer_l1a09_e2e`, which had 54 applied migrations and no `JourneyPath` table |

The development database `paper_viewer_l1a09_e2e` was only read (`pg_dump`,
migration-history queries, row counts). No destructive operation was run against
it. Its final state was rechecked: still 54 applied migrations and no
`JourneyPath` table. Both audit databases were dropped after evidence collection.

### 3.3 Executable verification layers

- **Service/DB harness** — direct calls to `apps/web/lib/journey.ts` against
  `wf11_audit_test`, including deterministic advisory-lock orchestration.
- **Repository test suites** — core, DB, web, Journey DB, Journey route, Activity route.
- **HTTP** — real Next.js development server on `127.0.0.1:3211` against
  `wf11_audit_test`, real form login, real session cookie, real API routes.
- **Browser** — headless Chromium via Playwright against the same server and
  database, with real login.
- **Static/migration** — lint, Prisma validation, migrate deploy, migrate status,
  migrate diff, migration checksum comparison, production build.

### 3.4 Evidence discipline

- A code-inspection conclusion is labelled as such.
- A runtime conclusion includes the executed scenario and observed output.
- A missing or unavailable check is labelled as a gap, not PASS.
- The author's tests were rerun independently; their existence was not accepted
  as proof.
- No product decision was reinterpreted to make a finding disappear.

---

## 4. Independent Verification of JAA-SEC-001

### 4.1 Original issue

A `WORKSPACE`-visible ReadingReport or ResearchFinding anchored to a `PRIVATE`
Paper could be exposed through Journey snapshot or candidate APIs even though the
canonical `/reports` and `/findings` APIs correctly hid it. The disclosure
included the report/finding title, status, author, and the inaccessible Paper's
title.

### 4.2 Relevant implementation

| Concern | Evidence |
|---|---|
| Shared canonical predicate | `apps/web/lib/research-outputs.ts:335-353` — `buildResearchOutputVisibilityWhere(viewerId)` applies `visibleResearchOutputWhere(viewerId)` **and** `paperId = null OR paper.libraryResource` readable by the viewer |
| Canonical list reuses it | `apps/web/lib/research-outputs.ts:355-368` — `visibleWhere` calls the shared builder |
| Canonical single-item reads | `apps/web/lib/research-outputs.ts:452-509` — `getReadingReport` / `getResearchFinding` use the same conjunction |
| Journey report target loader | `apps/web/lib/journey.ts:383-423` — uses `buildResearchOutputVisibilityWhere` |
| Journey finding target loader | `apps/web/lib/journey.ts:425-467` — uses `buildResearchOutputVisibilityWhere` |
| Journey candidates | `apps/web/lib/journey.ts:856-893` — REPORT and FINDING use the builder |
| Journey add authorization | `apps/web/lib/journey.ts:1109-1135` — REPORT and FINDING use the builder |
| Shared-node aggregation | `apps/web/lib/journey.ts:703-753` — groups only `visibleRows`; participants are derived from those rows |
| Counts | `apps/web/lib/journey.ts:770` — `nodeCount: nodes.length` where `nodes` contains only visible targets |
| Error behavior | `apps/web/lib/journey.ts:1084-1135` — inaccessible and missing canonical entities both return `404 ENTITY_NOT_FOUND` with the same message |

### 4.3 Reproduction procedure

Against `wf11_audit_test`:

1. Create Workspace `WS1`, users A (Workspace owner) and B (member), and a foreign
   user C in `WS2`.
2. Create a `PRIVATE` Paper owned by A, a `WORKSPACE` Paper owned by A, and a
   `PRIVATE` Paper owned by B.
3. Create and place on A's path:
   - a `WORKSPACE` report anchored to A's private Paper;
   - a `WORKSPACE` finding anchored to A's private Paper;
   - a `WORKSPACE` report and finding anchored to the shared Paper;
   - a `WORKSPACE` report and finding with no Paper anchor;
   - a `PERSONAL` report and finding with no Paper anchor.
4. Place B's private-anchored report/finding on B's own path.
5. For B, compare:
   - `listReadingReports` / `listResearchFindings`;
   - `listJourneySnapshot`;
   - `listJourneyCandidates` for `REPORT` and `FINDING`.
6. Repeat for A.
7. Attempt to add A's private-anchored report to B's path through
   `addJourneyNode`.
8. Repeat the same scenarios over HTTP with real login:
   - `/api/w/[workspaceId]/reports`
   - `/api/w/[workspaceId]/findings`
   - `/api/w/[workspaceId]/journey`
   - `/api/w/[workspaceId]/journey/candidates?type=REPORT`
   - `/api/w/[workspaceId]/journey/candidates?type=FINDING`
   - `/api/w/[workspaceId]/library/[resourceId]`

### 4.4 Observed result

Service harness (`/tmp/opencode/wf11-audit/service-audit-run1.log`):

```text
PASS SEC001 canonical-report-set equals expected-visible-set
PASS SEC001 canonical-finding-set equals expected-visible-set
PASS SEC001 journey-report-set equals canonical-report-set
PASS SEC001 journey-finding-set equals canonical-finding-set
PASS SEC001 B snapshot contains no forbidden id []
PASS SEC001 B snapshot contains no forbidden title/paperTitle []
PASS SEC001 B snapshot still contains shared + no-paper outputs
PASS SEC001 B cannot see A's private paper node or B's own private paper node in A's path
PASS SEC001 candidates hide private-A report but keep shared/no-paper/B-private
PASS SEC001 candidates hide private-A finding but keep shared/no-paper/B-private
PASS SEC001 Alice sees her own private anchored outputs
PASS SEC001 Workspace OWNER cannot read Bob's PRIVATE paper/output
PASS SEC001 B add-node of A private-anchored report rejected as ENTITY_NOT_FOUND
PASS SEC001 B add-node of shared report succeeds
```

The canonical set and the Journey set were exactly equal for both reports and
findings. The private Paper id, LibraryResource id, report id, finding id, and
all private titles were absent from B's Journey JSON. The shared-Paper outputs
and the no-Paper `WORKSPACE` outputs remained visible. A's own private outputs
remained visible to A. The Workspace owner could not see B's private Paper or
outputs.

HTTP harness (`/tmp/opencode/wf11-audit/http-audit-run1.log`):

```text
PASS HTTP-SEC001 B GET journey 200
PASS HTTP-SEC001 B journey hides private ids
PASS HTTP-SEC001 B journey hides private titles
PASS HTTP-SEC001 B journey keeps shared and no-paper outputs
PASS HTTP-SEC001 visible A path remains visible to B with filtered nodeCount=4
PASS HTTP-SEC001 canonical reports hide private anchored report
PASS HTTP-SEC001 canonical findings hide private anchored finding
PASS HTTP-SEC001 report candidates hide private and keep shared/no-paper
PASS HTTP-SEC001 finding candidates hide private and keep shared
PASS HTTP-SEC001 B cannot read the private Library resource
PASS HTTP-SEC001 B add private-anchored report rejected 404 ENTITY_NOT_FOUND
PASS HTTP-SEC001 B add shared report accepted
PASS HTTP-SEC001 A journey retains private ids/titles
```

A's path remained visible to B but its `nodeCount` was 4, exactly the number of
readable targets. The inaccessible nodes were absent from positions, titles,
target metadata, counts, participants, and candidate lists.

### 4.5 Residual observation (not a JAA-SEC-001 failure)

B's snapshot for A's path contained visible positions `1, 4, 5, 6` while the
stored path occupied positions `0..6`. The missing positions correspond to the
three hidden nodes (private Paper, private report, private finding). This reveals
the **existence and relative ordering** of hidden memberships, but not their
identity, type, title, content, or canonical relationship. It is classified as a
P3 metadata side-channel in Section 16, not a failure of `JAA-SEC-001`.

### 4.6 Verdict

**JAA-SEC-001: FIXED.**

Evidence: exact canonical/Journey set equality, no private ids or titles in
service or HTTP responses, add-node parity, shared-Paper positive visibility, and
no-Paper positive visibility. Severity if unresolved would have been P0; the
resolved finding is accepted.

---

## 5. Independent Verification of JAA-SEC-002

### 5.1 Original issue

A Journey Activity row exposed the opaque `entityId` of an inaccessible private
Paper through the general `/api/activities` feed. The original route only filtered
`metadata.paperId` and paper-like resource types, while Journey metadata used
`entityType` + `entityId`.

### 5.2 Relevant implementation

| Concern | Evidence |
|---|---|
| Activity creation | `apps/web/lib/journey.ts:902-930` — `writeActivity` now calls `recordActivity`, not `db.activity.create` |
| Metadata sanitizer | `apps/web/lib/background/activities.ts:57-71` — `recordActivity` applies `sanitizeMetadata` |
| Activity type union | `apps/web/lib/background/activities.ts:40-44` — all eight Journey values |
| Route allowlist | `apps/web/app/api/activities/route.ts:31-36` — all eight Journey values |
| Paper pre-filter | `apps/web/app/api/activities/route.ts:71-94` — existing readable-paper filter |
| Journey visibility filter | `apps/web/app/api/activities/route.ts:95-100` — applied after the paper filter |
| Filter implementation | `apps/web/lib/journey.ts:540-642` — batches referenced nodes/paths, resolves canonical targets, and drops inaccessible rows |
| Archived-path rule | `apps/web/lib/journey.ts:603-607` — path visible when active, or archived and owned by viewer |
| Removed-node fallback | `apps/web/lib/journey.ts:586-592, 632-640` — uses event metadata only when the canonical target is readable |

### 5.3 Reproduction procedure

1. Create A's path and add:
   - a private Paper;
   - a `WORKSPACE` report anchored to that private Paper;
   - a `WORKSPACE` finding anchored to that private Paper;
   - a shared Paper.
2. Read the raw `Activity` rows.
3. Call `filterVisibleJourneyActivities` for B and for A.
4. Request `/api/activities?limit=100` and
   `/api/activities?type=JOURNEY_NODE_ADDED` as B and as A over real HTTP.
5. Check for private ids, titles, path ids, and metadata.

### 5.4 Observed result

Service harness:

```text
PASS SEC002 B activity contains no private-A entity id []
PASS SEC002 B activity contains no private-A title
PASS SEC002 A activity retains the private-A paper/report/finding events
PASS SEC002 B activity retains the shared paper event
```

HTTP harness:

```text
PASS HTTP-SEC002 B GET activities 200
PASS HTTP-SEC002 B activity hides private ids
PASS HTTP-SEC002 B activity hides private titles
PASS HTTP-SEC002 B activity retains shared paper event
PASS HTTP-SEC002 B Journey type filter accepted
PASS HTTP-SEC002 A activity retains private paper id
```

All eight Journey event types are in the database enum, the application union,
and the route allowlist:

```text
JOURNEY_PATH_CREATED,JOURNEY_PATH_UPDATED,JOURNEY_PATH_ARCHIVED,
JOURNEY_PATH_RESTORED,JOURNEY_NODE_ADDED,JOURNEY_NODE_REMOVED,
JOURNEY_NODE_STATUS_CHANGED,JOURNEY_NODE_MOVED
```

The private Paper id, private report id, private finding id, and private titles
were absent from B's Activity response. A retained the private events.

### 5.5 Residual observation (not a JAA-SEC-002 failure)

The Activity route filters **after** database pagination. This creates an
existence/count side-channel. With two newer private events in the feed, B
received:

```json
{"limit":1,"status":200,"returned":0,"nextCursor":"present","types":[]}
{"limit":2,"status":200,"returned":0,"nextCursor":"present","types":[]}
{"limit":5,"status":200,"returned":3,"nextCursor":"present","types":[...]}
{"limit":100,"status":200,"returned":17,"nextCursor":null,"types":[...]}
```

B can infer that some hidden activity exists and roughly when it occurred, but
not the resource identity, title, type, or metadata. This is classified as P3 in
Section 16, not a failure of the identity-disclosure finding.

### 5.6 Verdict

**JAA-SEC-002: FIXED.**

Evidence: no private identifier or title reached B through service or HTTP
Activity responses; owner visibility was preserved; all supported types are
integrated.

---

## 6. Independent Verification of JAA-CONC-001

### 6.1 Original issue

An add-node transaction could commit after the same path had been archived
because archive did not take the per-path advisory lock and add checked
`archivedAt` before acquiring the lock.

### 6.2 Relevant implementation

| Mutation | Lock and post-lock check |
|---|---|
| Path update / archive / restore | `apps/web/lib/journey.ts:1014-1021` — `loadOwnedPath(..., lock: true)` then archive check at `1022-1024` |
| Add node | `apps/web/lib/journey.ts:1150-1159` — lock before read, archive check after read |
| Status change | `apps/web/lib/journey.ts:1214-1223` — same order |
| Move | `apps/web/lib/journey.ts:1258-1267` — same order |
| Remove | `apps/web/lib/journey.ts:1311-1320` — same order |
| Lock primitive | `apps/web/lib/journey.ts:932-934` — `pg_advisory_xact_lock(hashtext('journey-path:<pathId>'))` |
| Ownership and lock | `apps/web/lib/journey.ts:936-967` — lock, then read, then ownership check |

Only one path lock is held per transaction. `createJourneyPath` uses a separate
per-owner color lock (`apps/web/lib/journey.ts:976-983`) and does not touch path
children. No transaction takes both locks, so there is no lock inversion between
the two lock classes.

### 6.3 Reproduction procedure

The audit used deterministic PostgreSQL advisory-lock orchestration rather than
arbitrary sleeps:

1. Open a transaction that holds `pg_advisory_xact_lock(hashtext('journey-path:<id>'))`.
2. Start the first mutation and wait until it is visibly queued on an advisory
   lock (`pg_locks WHERE locktype='advisory' AND NOT granted`).
3. Start the second mutation and wait until it is also queued.
4. Release the held lock.
5. Verify the committed state and the error code.

This was run in both orderings:

- **Archive first, add second** — the critical direction the author's repository
  test did not directly prove.
- **Add first, archive second** — the allowed ordering.

The same archive-first sequencing was run for reorder, status change, and remove.

### 6.4 Observed result

```text
PASS CONC001 archive committed before add, add rejected with 409 PATH_ARCHIVED
     {"archive":"fulfilled","add":{"code":"PATH_ARCHIVED","status":409},"node":null}

PASS CONC001 add-first ordering commits before archive and leaves createdAt <= archivedAt
     {"add":"fulfilled","archive":"fulfilled",
      "nodeCreatedAt":"2026-12-06T22:11:26.973Z",
      "archivedAt":"2026-12-06T22:11:26.978Z"}

PASS CONC001 archive-first reorder rejected, positions unchanged
PASS CONC001 archive-first status change rejected, status unchanged
PASS CONC001 archive-first remove rejected, node unchanged
```

Additional HTTP verification:

```text
PASS HTTP-LIFECYCLE archived path rejects add 409 PATH_ARCHIVED
PASS HTTP-LIFECYCLE B restores own path 200
```

The archived path was unchanged by every losing mutation. No node was committed
after archive in the archive-first ordering. The add-first ordering committed the
node before the archive, which is the only valid outcome for that ordering.

### 6.5 Lock scope and ordering

- The advisory lock key is scoped by path id, not global.
- Holding path A's lock did not block an add to path B (10 ms observed; the test
  would have timed out at 2.5 s).
- Two concurrent moves, two concurrent removes, and two concurrent same-entity
  adds all serialized on the same path lock.
- No nested path locks and no cross-class lock acquisition were found.

### 6.6 Verdict

**JAA-CONC-001: FIXED.**

Evidence: archive-first rejection for add/reorder/status/remove, add-first
ordering invariant, per-path scope, and HTTP `409 PATH_ARCHIVED`.

---

## 7. Independent Verification of JAA-CONC-002

### 7.1 Original issue

`removeJourneyNode` did not take the per-path lock used by add/reorder/status.
Two concurrent removals, or a remove racing a reorder, could produce a raw
Prisma `P2025` or an inconsistent result. The original audit inferred this from
the missing lock and did not reproduce it deterministically.

### 7.2 Relevant implementation

`apps/web/lib/journey.ts:1305-1343` — `removeJourneyNode` now:

1. acquires the path lock through `loadOwnedPath(..., lock: true)`;
2. re-reads the path and rejects archived paths;
3. looks up the node by `id + pathId + workspaceId`;
4. deletes and writes the removal Activity inside the same transaction.

### 7.3 Reproduction procedure

- Two concurrent removals of the same node.
- Remove versus reorder, queued deterministically on the same path lock.
- Two concurrent moves.
- Two concurrent same-entity additions.
- Cross-path lock scope.

### 7.4 Observed result

```text
PASS CONC002 remove-then-reorder settles without raw error; positions unique
     {"settled":["fulfilled","fulfilled"],"positions":[0]}

PASS CONC002 two concurrent removes: exactly one succeeds, loser is NODE_NOT_FOUND
     ["fulfilled","NODE_NOT_FOUND"]

PASS CONC002 two concurrent same-entity adds: one created, one idempotent, one row
     {"rows":1,"createdFlags":[false,true]}

PASS CONC002 two concurrent moves: no raw error, positions unique
     {"settled":["fulfilled","fulfilled"],"positions":[0,1]}

PASS CONC002 per-path lock does not block a different path
     {"elapsed":10,"result":"completed"}
```

No raw Prisma error was observed. Losing removals returned the domain error
`NODE_NOT_FOUND`; losing archive-dependent mutations returned `PATH_ARCHIVED`.

### 7.5 Verdict

**JAA-CONC-002: FIXED.**

Evidence: the remove now shares the path lock, and the reproduced races terminate
with consistent domain errors and valid ordering.

---

## 8. Cross-Domain TOCTOU Assessment

### 8.1 Question

Can a user whose canonical access is revoked still receive or mutate information
because Journey authorization was checked before the permission change?

### 8.2 Analysis

The relevant sequence is in `addJourneyNode`
(`apps/web/lib/journey.ts:1150-1202`):

1. acquire the per-path advisory lock;
2. read the owned path and reject archived paths;
3. call `authorizeEntity` for the canonical target;
4. insert the Journey membership;
5. write the Activity row;
6. commit.

The canonical permission change is not serialized by the Journey path lock.
Therefore the following race is real in principle:

- `authorizeEntity` reads the target as accessible;
- another transaction changes the target's access scope or ownership;
- the Journey transaction inserts the membership and commits.

This creates a hidden membership: the next Journey read re-authorizes and omits
it. It does **not**:

- disclose the canonical resource after revocation;
- mutate the canonical resource;
- grant the actor access to the canonical resource;
- make the hidden node visible to another member.

The reverse ordering (permission granted after authorization) simply fails to
add the node and has no security effect.

### 8.3 Read-side behavior

Every Journey read re-authorizes:

- Paper targets use `libraryResourceReadScopeWhere`
  (`apps/web/lib/journey.ts:281-287`);
- Report/Finding targets use
  `buildResearchOutputVisibilityWhere`
  (`apps/web/lib/journey.ts:392-397, 434-439`);
- Shared-node grouping is built only from the already-filtered visible rows
  (`apps/web/lib/journey.ts:703-753`);
- Activity filtering re-resolves nodes, paths, and targets at read time
  (`apps/web/lib/journey.ts:540-642`).

No persistent disclosure was found. An in-flight request can return data that was
authorized at the time of its own query; that is a normal request-boundary race,
not a stored authorization bypass.

### 8.4 Reproducibility

The audit did not find a way to reproduce an unauthorized **disclosure** or an
unauthorized **canonical mutation** without instrumenting the source. The hidden
membership race is code-evident and consistent with the remediation report's
acknowledgement. It is not a disclosure race.

### 8.5 Verdict

**ACCEPTABLE**, with a documented residual lifecycle race.

Severity: P2 lifecycle/data-hygiene, non-blocking. The affected artifact is an
invisible membership on the actor's own path. A cross-domain lock or periodic
reconciliation is recommended if strict consistency is required. No product or
architecture decision is required before accepting WF-1 for the small-team scope.

---

## 9. Orphan-Node Assessment

### 9.1 Scenario

A canonical Topic is hard-deleted while a `JourneyPathNode` still references it.

### 9.2 Observed behavior

```text
PASS ORPHAN hard-deleted canonical entity: omitted, row remains, owner removal works
     {"nodeCount":0,"rowStillExists":1,"removeOk":true,
      "dto":"{\"id\":\"...\",\"name\":\"Orphan lifecycle\",...
             \"nodeCount\":0,\"nodes\":[]...}"}
```

Findings:

- The orphan row remains in PostgreSQL. This is expected because
  `JourneyPathNode.entityType` + `entityId` is a polymorphic reference with no
  canonical foreign key (`packages/db/prisma/schema.prisma:1936-1967`).
- Reads omit it because the target loader returns no target.
- It does not appear in `nodes`, `nodeCount`, participants, or ordering.
- It does not cause a read error.
- The path owner can remove it by opaque node id through the service/API.
- The UI has no hidden-node list, so an owner who does not know the id cannot
  discover it.
- Activity rows referencing the deleted entity are also filtered at read time
  because the target is absent.

No deleted-resource identity is exposed through the snapshot. The owner-only
opaque removal does not reveal the canonical identity.

### 9.3 Verdict

Confirmed P2 data-hygiene/lifecycle limitation, unchanged from the original audit
and explicitly deferred by the remediation report. It is not a security
disclosure and not a blocker for the small-team scope. A reconciliation job or
owner-only hidden-membership surface remains follow-up work.

---

## 10. Hidden-Membership Lifecycle Assessment

### 10.1 Scenario

A owns a path containing a report anchored to a private Paper. The Paper's
LibraryResource ownership is transferred to B. A loses canonical read access.

### 10.2 Observed behavior

```text
PASS LIFECYCLE revoked canonical access hides node but owner can remove by opaque id
     without identity leak
     {"nodeCount":0,"rowStillExists":1,
      "removal":"removed-by-opaque-id","dtoHasTitle":false}
```

Findings:

- A's snapshot hides the node and excludes it from `nodeCount`.
- The database row remains.
- A, as path owner, can remove the node by opaque id even though A cannot read
  the canonical target.
- The removal response does not reveal the target title, type, or canonical
  metadata.
- The UI does not list hidden nodes, so A cannot discover the id if it was
  forgotten.

This is a usability limitation, not an authorization defect. Senior Workspace
roles do not gain access to the hidden canonical resource; the owner can only
remove their own membership.

### 10.3 Verdict

P3 usability/lifecycle limitation. No security issue found. An owner-safe hidden
membership surface or a safe reconciliation mechanism remains follow-up work.

---

## 11. Snapshot Performance Assessment

### 11.1 1,000-node measurement

A separate performance workspace was created with one path and 1,000 TASK nodes.
The snapshot was measured through the real service with Prisma query-event
counting:

```json
{"nodes":1000,"elapsedMs":94,"payloadBytes":644271,"queryCount":4,
 "heapDeltaBytes":6284776}
```

Observed behavior:

- All 1,000 nodes were returned.
- Response payload: **644,271 bytes**.
- Execution time: **94 ms** locally.
- Query events: **4**.
- Heap delta: approximately **6.3 MB**.

This is consistent with the prior audit's order of magnitude (701,820 bytes,
140 ms, 5 query events). The 1,000-node case is acceptable for the intended
small-team deployment.

### 11.2 10,000-node measurement — independent failure

The same workspace was expanded to 10,000 TASK nodes on one path. The snapshot
**did not complete**:

```text
PrismaClientUnknownRequestError:
Invalid `db.researchTask.findMany()` invocation in
apps/web/lib/journey.ts:323:38
...
PostgresError { code: "54001",
  message: "stack depth limit exceeded",
  hint: "Increase the configuration parameter \"max_stack_depth\"
         (currently 2048kB) ..." }
at async loadTaskTargets (apps/web/lib/journey.ts:323:16)
at async loadVisibleTargets (apps/web/lib/journey.ts:487:54)
at async listJourneySnapshot (apps/web/lib/journey.ts:703:19)
```

The failure is in the batched target loader, not in JSON serialization or the
client. The service builds one `id IN (...)` query per entity type. For TASK
targets, the query also includes the assignment relation
(`apps/web/lib/journey.ts:323-339`).

### 11.3 Threshold isolation

A focused reproduction using the exact `loadTaskTargets` select shape produced:

```text
{"size":2000,"ok":true,"elapsedMs":101,"queryLength":11287}
{"size":4000,"ok":true,"elapsedMs":145,"queryLength":23287}
{"size":6000,"ok":true,"elapsedMs":183,"queryLength":35287}
{"size":7000,"ok":true,"elapsedMs":197,"queryLength":41287}
{"size":8000,"ok":true,"elapsedMs":236,"queryLength":47287}
{"size":9000,"ok":false,"elapsedMs":166,"queryLength":53287}
{"size":10000,"ok":false,"elapsedMs":157,"queryLength":59290}
```

A plain `id IN (...)` query without the relational select succeeded at 10,000
(109 ms, 59,065-byte query). The failure therefore depends on the combination of
the large `IN` list and the relational select used by the target loaders, not on
the ID count alone.

### 11.4 Assessment

- The remediation report's statement that a 10,000-node response is
  "approximately 7 MB before compression" is not accurate in this environment.
  The request fails with a database parser-stack error before a response exists.
- This is environment-dependent (`max_stack_depth`), but 2 MB is the PostgreSQL
  default and the design has no cap independent of configuration.
- Severity: **P2 availability**, not P0/P1. The endpoint is authenticated, the
  affected feature is Journey reads, and no data is exposed or corrupted.
- The 1,000-node case is acceptable for the intended small-team deployment.
- A per-path cap, bounded windows, cursor pagination, or query splitting is
  required before broader deployment.

### 11.5 Verdict

**JAA-PERF-001 / unbounded snapshot: NOT RESOLVED (P2).**

This is the principal non-critical limitation that makes the final verdict
CONDITIONAL PASS rather than PASS.

---

## 12. Migration and Data-Integrity Results

### 12.1 Fresh database

Command:

```bash
DATABASE_URL=postgresql://mehd@localhost:5432/wf11_audit_test \
DIRECT_URL=postgresql://mehd@localhost:5432/wf11_audit_test \
pnpm --filter @paper-viewer/db exec prisma migrate deploy \
  --schema prisma/schema.prisma
```

Result: exit 0; all **60** migrations applied; `JourneyPath` and
`JourneyPathNode` present.

### 12.2 Existing-history database

The source `paper_viewer_l1a09_e2e` had **54** applied migrations and no
`JourneyPath` table. It was copied with `pg_dump`/`psql` into
`wf11_audit_history`. `prisma migrate deploy` applied the six pending migrations:

```text
20261203120000_observability_audit_fields
20261205120000_t3_2_extraction_persistence
20261205130000_t3_2_extraction_remediation
20261205140000_t3_2_started_at_integrity
20261206120000_t3_3_chunk_persistence
20261206150000_wf1_journey_foundation
```

Result: exit 0; 54 → 60 applied migrations.

### 12.3 Drift and status

```text
Fresh:   60 migrations found; Database schema is up to date!
History: 60 migrations found; Database schema is up to date!
Fresh   migrate diff --from-url ... --to-schema-datamodel: -- This is an empty migration.
History migrate diff --from-url ... --to-schema-datamodel: -- This is an empty migration.
Failed or rolled-back migrations: 0 in both databases.
```

### 12.4 Migration integrity

All 60 migration files were checksum-compared against the
`_prisma_migrations.checksum` values in the fresh database. No mismatch was found.
The Journey migration checksum was:

```text
DB:   463a1bec0c3b3e5e578b2d5037ccff369819a1890afdd4362ff1a15ba44a91d4
File: 463a1bec0c3b3e5e578b2d5037ccff369819a1890afdd4362ff1a15ba44a91d4
```

### 12.5 Data preservation

Row counts on the history copy were compared to the untouched source database
after migration:

```text
Workspace              source=1        history=1        OK
User                   source=1        history=1        OK
Paper                  source=3189     history=3189     OK
WorkspacePaper         source=3        history=3        OK
LibraryResource        source=3        history=3        OK
ReadingReport          source=0        history=0        OK
ResearchFinding        source=0        history=0        OK
Activity               source=0        history=0        OK
Annotation             source=0        history=0        OK
Comment                source=0        history=0        OK
ResearchTask           source=0        history=0        OK
Topic                  source=0        history=0        OK
WorkspaceMembership    source=1        history=1        OK
```

No data loss or unexpected data mutation was observed.

### 12.6 Schema change review

`git diff -- packages/db/prisma/schema.prisma` shows only:

- new Journey enums;
- eight new `ActivityType` values;
- new `JourneyPath` and `JourneyPathNode` models;
- relation fields on `User` and `Workspace`.

No existing column, enum value, model, or constraint was removed or altered.
The Journey migration is additive: enum values, two tables, indexes, foreign
keys, and CHECK constraints.

### 12.7 Enum and membership integrity

Database enum labels match the core constants:

```text
JourneyEntityType: PAPER,TASK,TOPIC,REPORT,FINDING
JourneyNodeStatus: PLANNED,ACTIVE,COMPLETED,BLOCKED,ABANDONED
JourneyColorKey:   indigo,teal,rose,amber,violet,cyan,olive,slate
ActivityType:      eight JOURNEY_* values present
```

The unique key
`JourneyPathNode(workspaceId, pathId, entityType, entityId)` prevents duplicate
memberships. The concurrency harness confirmed one row under two same-entity
adds. Positions remained unique under all reproduced concurrent moves.

### 12.8 Migration/integrity verdict

Migration, drift, checksum, enum, tenancy, and data-preservation checks pass. No
new schema or migration defect was found.

---

## 13. Complete Test Matrix

All commands were run from `/home/mehd/Researcher_Lab/paper-viewer`. Exit codes
are exact.

| # | Command | Exit | Passed | Failed | Skipped | Independently reproduced | Notes |
|---|---|---:|---:|---:|---:|---|---|
| 1 | `pnpm --filter @paper-viewer/core test` | 0 | 156 | 0 | 0 | Yes | 17 files |
| 2 | `pnpm --filter @paper-viewer/db test` | 0 | 90 | 0 | 178 | Yes | 14 passed files, 13 skipped |
| 3 | `pnpm --filter @paper-viewer/web test` | 0 | 1145 | 0 | 253 | Yes | 138 passed files, 30 skipped |
| 4 | `JOURNEY_TEST_DATABASE_URL=… pnpm --filter @paper-viewer/web exec vitest run lib/journey.db.test.ts` | 0 | 21 | 0 | 0 | Yes, three consecutive runs | 21/21 each run |
| 5 | `pnpm --filter @paper-viewer/web exec vitest run 'app/api/w/[workspaceId]/journey/route.test.ts'` | 0 | 9 | 0 | 0 | Yes | Route unit tests |
| 6 | `pnpm --filter @paper-viewer/web exec vitest run app/api/activities/route.test.ts` | 0 | 8 | 0 | 0 | Yes | Activity route unit tests |
| 7 | `pnpm -r lint` | 0 | 4 workspaces | 0 | — | Yes | core, storage, db, web |
| 8 | `prisma validate` | 0 | — | 0 | — | Yes | Schema valid |
| 9 | Fresh `prisma migrate deploy` | 0 | 60 migrations | 0 | — | Yes | `wf11_audit_test` |
| 10 | History `prisma migrate deploy` | 0 | 6 pending | 0 | — | Yes | 54 → 60 |
| 11 | `prisma migrate status` (fresh and history) | 0 | 60 found | 0 | — | Yes | Both up to date |
| 12 | `prisma migrate diff` (fresh and history) | 0 | — | 0 | — | Yes | Empty migration both |
| 13 | `pnpm --filter @paper-viewer/web build` | 0 | — | 0 | — | Yes | `/w/[workspaceId]/journey` compiled |
| 14 | Independent service harness | 1 | 33 | 0 | — | Yes | 33 checks passed; 10,000-node check crashed with PostgreSQL `54001` |
| 15 | Independent HTTP harness | 0 | 35 | 0 | — | Yes | Real login, real API |
| 16 | Independent browser harness | 0 | 21 | 0 | — | Yes | Real Chromium, real login |
| 17 | Stack-threshold reproduction | 0 | 8 sizes | 2 sizes | — | Yes | 8,000 OK; 9,000/10,000 fail |
| 18 | Activity side-channel probe | 0 | — | 0 | — | Yes | Empty page with non-null cursor |
| 19 | Archived-path HTTP probe | 0 | 5 checks | 0 | — | Yes | B hidden; A visible |
| 20 | Migration checksum comparison | 0 | 60/60 match | 0 | — | Yes | No silent migration change |
| 21 | Data-preservation comparison | 0 | 13/13 tables | 0 | — | Yes | Source = history |

The service harness exit code is 1 because the 10,000-node snapshot threw before
its final summary; 33 independent checks had passed and no check had failed.

### 13.1 Tests not executed / verification gaps

- Full Playwright suite (`pnpm --filter @paper-viewer/web test:e2e`) was not run.
  Focused Chromium acceptance was run instead (21 checks).
- 10,000-node client render and memory profiling were not run because the server
  response failed at 9,000–10,000 nodes.
- Keyboard-only and screen-reader acceptance were not run.
- Multi-Workspace switching from every existing destination was not re-exercised
  in the browser.
- Full archived-Workspace UI E2E was not run; the HTTP read/write behavior was
  verified.

These are verification gaps, not PASS claims.

---

## 14. Browser and API Verification

### 14.1 API verification

Environment: real Next.js development server on `127.0.0.1:3211`, real
PostgreSQL `wf11_audit_test`, real form login, real signed session cookie.

The independent HTTP harness passed **35/35** checks, including:

- B sees a Journey snapshot with no private ids or titles.
- B sees the shared and no-Paper outputs.
- B's canonical `/reports` and `/findings` agree with the Journey.
- B's candidate lists hide private anchored outputs.
- B cannot read the private Library resource (`404`).
- B's `/api/activities` hides private ids and titles.
- B's `?type=JOURNEY_NODE_ADDED` filter returns `200`.
- B cannot rename A's path (`403 FORBIDDEN`).
- B cannot add A's private-anchored report (`404 ENTITY_NOT_FOUND`).
- B can add a shared report.
- B can create a path, add nodes, change status, move, remove, archive, and
  restore on the owner's own path.
- Archiving a path rejects subsequent add with `409 PATH_ARCHIVED`.
- Archived Workspace Journey read returns `200`; path creation returns `403`.
- Foreign Workspace Journey returns `404`.
- Unauthenticated Journey returns `401`.
- A sees the private ids/titles and the private Activity event.
- A Workspace OWNER cannot rename B's path (`403`).

Archived-path probe:

```text
B default:        path absent
B includeArchived=1: path absent
B includeArchived=true: path absent
A includeArchived=true: path present
B Activity after archive: path id absent
```

### 14.2 Browser verification

Environment: headless Chromium via Playwright, real login, same server/database.

The independent browser harness passed **21/21** checks:

- Journey page renders.
- B cannot see the private report, finding, or Paper title on A's path.
- B sees the shared report and finding titles.
- B sees no archive or add control on A's path.
- B sees the archive control and add form on their own path.
- B's REPORT candidate picker hides the private anchored report and shows the
  shared report.
- B's Activity API hides private ids/titles and retains the shared Paper id.
- B's Journey activity type filter returns `200`.
- 390 px viewport: `scrollWidth = 390`, `bodyScrollWidth = 390`, no horizontal
  overflow.
- A sees the private report, finding, and Paper titles.
- A sees the archive control on A's own path.
- Workspace OWNER A sees no archive control and no add form on B's path.

### 14.3 Distinction

- **Service/DB tests** exercised the real Prisma service and PostgreSQL,
  including deterministic advisory locks.
- **API tests** exercised the real HTTP route handlers, auth, Workspace
  resolution, and status mapping.
- **Browser tests** exercised the real rendered UI, candidate picker, owner-only
  controls, and responsive overflow.

---

## 15. Remaining Risks and Severity

| ID | Severity | Status | Description | Handling |
|---|---|---|---|---|
| `JAA-PERF-001` | **P2** | Open | Unbounded snapshot: 1,000 nodes OK; 9,000–10,000 TASK nodes fail with PostgreSQL `54001` stack-depth error. Report's 10k "~7 MB" claim is inaccurate. | Hard cap / bounded windows / pagination / query splitting before broader deployment |
| `JAA-DATA-001` | P2 | Deferred | Orphan `JourneyPathNode` rows survive canonical hard deletion; no cleanup job. Reads omit them; owner can remove by opaque id. | Reconciliation or owner-safe cleanup |
| `JAA-LIFECYCLE-001` | P3 | Deferred | Hidden membership not discoverable in UI; owner needs opaque node id. | Owner-only hidden-membership surface |
| `JAA-CONC-003` | P2/P3 | Accepted | Cross-domain canonical permission change after add authorization can create a hidden membership. No disclosure; no canonical mutation. | Cross-domain lock or reconciliation if strict consistency is required |
| `JAA-ACTIVITY-SIDE-001` | P3 | New observation | Activity filtering after pagination exposes hidden-event existence/timing via empty pages and non-null cursors. No identity/content leak. | Filter before pagination or backfill pages |
| `JAA-POSITION-SIDE-001` | P3 | New observation | Snapshot position gaps can reveal the existence and relative ordering of hidden nodes. No identity/content leak. | Normalize visible positions or accept as low-risk |
| `JAA-DB-001` | P3 | Deferred | No unique `(pathId, position)` constraint; service lock keeps positions unique. | Add constraint/renumber strategy or document tie-break |
| `JAA-DB-002` | P3 | Deferred | No Journey enum-parity test. Values currently match by inspection and SQL. | Add parity test |
| `JAA-MAINT-001` | P3 | New observation | `getReadingReport` / `getResearchFinding` duplicate the canonical predicate instead of calling `buildResearchOutputVisibilityWhere`. Currently equivalent, but future drift risk. | Reuse the shared builder |
| `JAA-ROUTE/UI` | P3 | Deferred | URL selection, generic inspector links, session-default routing outside `/w`, and repeated multi-Workspace browser coverage remain. | Existing follow-up work |
| Verification gaps | P3 | Open | Full Playwright, keyboard/screen-reader, 10k client render, and full archived-Workspace UI E2E were not run. | Add to regression pack |

No P0 or P1 security or data-integrity issue remains.

---

## 16. Exact Files Inspected

### 16.1 Reports and product context

- `docs/architecture/WF-1.1-JOURNEY-REMEDIATION-REPORT.md`
- `docs/architecture/WF-1-JOURNEY-INDEPENDENT-ACCEPTANCE-AUDIT.md`

The WF-0 decision register and the Workstation implementation plan were referenced
by the remediation report but were not independently read in full for this audit.

### 16.2 Database and core

- `packages/db/prisma/schema.prisma`
- `packages/db/prisma/migrations/20261206150000_wf1_journey_foundation/migration.sql`
- `packages/core/src/journey.ts`
- `packages/core/src/visibility.ts`
- `packages/db/package.json`
- `packages/core/package.json`

`packages/core/tests/journey.test.ts` was executed as part of the core suite but
was not line-by-line inspected.

### 16.3 Web service and routes

- `apps/web/lib/journey.ts`
- `apps/web/lib/research-outputs.ts`
- `apps/web/lib/library-access.ts`
- `apps/web/lib/background/activities.ts`
- `apps/web/lib/background/sanitize.ts`
- `apps/web/lib/session.ts`
- `apps/web/lib/auth.ts`
- `apps/web/lib/workspace-context.ts` (Workspace resolution behavior)
- `apps/web/app/api/activities/route.ts`
- `apps/web/app/api/activities/route.test.ts`
- `apps/web/app/api/w/[workspaceId]/journey/route.ts`
- `apps/web/app/api/w/[workspaceId]/journey/paths/route.ts`
- `apps/web/app/api/w/[workspaceId]/journey/paths/[pathId]/route.ts`
- `apps/web/app/api/w/[workspaceId]/journey/paths/[pathId]/nodes/route.ts`
- `apps/web/app/api/w/[workspaceId]/journey/paths/[pathId]/nodes/[nodeId]/route.ts`
- `apps/web/app/api/w/[workspaceId]/journey/paths/[pathId]/nodes/[nodeId]/move/route.ts`
- `apps/web/app/api/w/[workspaceId]/journey/candidates/route.ts`
- `apps/web/app/api/w/[workspaceId]/journey/route.test.ts`
- `apps/web/lib/journey.db.test.ts`

`apps/web/lib/api-workspace.ts` was inspected only through its call sites in the
Journey routes; the file itself was not opened line-by-line.

### 16.4 Web UI and shell

- `apps/web/app/w/[workspaceId]/layout.tsx`
- `apps/web/app/w/[workspaceId]/journey/page.tsx`
- `apps/web/components/journey-workstation.tsx`
- `apps/web/components/app-shell.tsx`
- `apps/web/components/workspace-switcher.tsx`

### 16.5 Configuration and environment

- `package.json`
- `apps/web/package.json`
- `.env` (read-only; used only to identify the existing development database)
- `.gitignore`

Temporary audit harnesses were created only under `/tmp/opencode/wf11-audit/`.
They were not added to the repository.

---

## 17. Final Git State

With respect to tracked and untracked source files, the final working tree is
equivalent to the initial state in Section 2 plus this report:

- Branch: `feat/t3-3-chunk-persistence`.
- HEAD: `5b4416bc46972828f3e1cbf204572734ed4a7b39`.
- Upstream: `origin/feat/t3-3-chunk-persistence`.
- Main relationship: `main...HEAD` = `0 1`.
- Staged changes: none (`git diff --cached --stat` is empty).
- Tracked modifications: the same 10 files, with the same
  `350 insertions(+), 12 deletions(-)` diff stat.
- Untracked entries (expanded by `git ls-files --others`): 28, of which 27 are
  the pre-existing Journey and document files listed in Section 2 and the 28th is
  this report.
- Nothing was committed, amended, rebased, stashed, reset, cleaned, or pushed.
- No implementation file, test, schema, or migration was modified by this audit.
- The development database remained at 54 applied migrations with no
  `JourneyPath` table.
- Both disposable audit databases were dropped.

The only permitted new artifact from this audit is:

```text
docs/architecture/WF-1.1-INDEPENDENT-ACCEPTANCE-AUDIT.md
```

The exact final `git status --porcelain` difference from Section 2 is therefore
one new untracked line:

```text
?? docs/architecture/WF-1.1-INDEPENDENT-ACCEPTANCE-AUDIT.md
```

No other file was added, removed, or modified. Ignored build artifacts under
`apps/web/.next/` and `apps/web/tsconfig.tsbuildinfo` were produced by the
required build/dev commands; they are gitignored and are not source changes.

---

## 18. Recommended Next Action

### 18.1 Accept WF-1 for the small-team scope

Conditionally accept the Journey foundation for the intended small-team
deployment because:

- all four original blockers are independently fixed;
- no P0/P1 security or data-integrity issue remains;
- migration, regression, build, HTTP, and browser checks pass;
- the cross-domain TOCTOU is a non-disclosing lifecycle race, acceptable for this
  slice.

### 18.2 Required follow-ups before broader deployment

1. **Bound Journey reads (P2, highest priority).**
   - Add a per-path node cap or cursor/bounded-window read.
   - Split target loads into bounded batches.
   - Decide explicit truncation semantics for the UI.
   - Add a test at the cap and immediately above it.
   - Correct the remediation report's 10,000-node claim.

2. **Reconcile orphan and hidden memberships (P2/P3).**
   - Add a safe cleanup/reconciliation job for hard-deleted canonical entities.
   - Add an owner-only hidden-membership surface that exposes no canonical title
     or metadata.
   - Consider a cross-domain reconciliation or re-check for the add-authorization
     TOCTOU.

3. **Close the low-severity side channels (P3).**
   - Filter Journey Activity before pagination, or backfill filtered pages so an
     empty page cannot reveal hidden-event existence.
   - Consider normalizing visible positions or accepting position gaps as a
     documented low-risk side-channel.

4. **Finish the regression pack (P3).**
   - Add Journey enum-parity coverage.
   - Reuse `buildResearchOutputVisibilityWhere` in the canonical single-item
     readers to prevent drift.
   - Add full Playwright, keyboard/screen-reader, 10k client-render, and
     archived-Workspace UI coverage.

### 18.3 Proceed to WF-2.1?

**Yes, conditionally.** Proceeding to WF-2.1 is justified because the blocking
security and concurrency findings are closed and the small-team Journey is
usable and safe. WF-2.1 must not depend on an unbounded Journey snapshot for
large Workspaces, and the P2 bounded-read/lifecycle follow-ups must remain
tracked as entry criteria for any broader deployment claim.

---

## 19. Evidence Appendix

### 19.1 Key raw outputs

**1,000-node snapshot**

```json
{"nodes":1000,"elapsedMs":94,"payloadBytes":644271,"queryCount":4,
 "heapDeltaBytes":6284776}
```

**10,000-node snapshot failure**

```text
PostgresError { code: "54001",
  message: "stack depth limit exceeded",
  detail: None,
  hint: "Increase the configuration parameter \"max_stack_depth\"
         (currently 2048kB) ..." }
at async loadTaskTargets (apps/web/lib/journey.ts:323:16)
at async loadVisibleTargets (apps/web/lib/journey.ts:487:54)
at async listJourneySnapshot (apps/web/lib/journey.ts:703:19)
```

**Concurrency (deterministic archive-first ordering)**

```text
PASS CONC001 archive committed before add, add rejected with 409 PATH_ARCHIVED
     {"archive":"fulfilled","add":{"code":"PATH_ARCHIVED","status":409},"node":null}

PASS CONC001 archive-first reorder rejected, positions unchanged
PASS CONC001 archive-first status change rejected, status unchanged
PASS CONC001 archive-first remove rejected, node unchanged
PASS CONC002 two concurrent removes: exactly one succeeds, loser is NODE_NOT_FOUND
PASS CONC002 two concurrent same-entity adds: one created, one idempotent, one row
PASS CONC002 two concurrent moves: no raw error, positions unique
```

**Activity side-channel**

```json
{"limit":1,"status":200,"returned":0,"nextCursor":"present","types":[]}
{"limit":2,"status":200,"returned":0,"nextCursor":"present","types":[]}
{"limit":5,"status":200,"returned":3,"nextCursor":"present","types":[...]}
{"limit":100,"status":200,"returned":17,"nextCursor":null,"types":[...]}
```

**Archived path**

```text
B default:                  path absent
B includeArchived=1:        path absent
B includeArchived=true:     path absent
A includeArchived=true:     path present
B activity after archive:   path id absent
```

### 19.2 Migration evidence

```text
Fresh database:           60 migrations applied; schema up to date
Existing-history copy:    54 → 60 migrations applied; schema up to date
prisma validate:          The schema at prisma/schema.prisma is valid
migrate diff (fresh):     -- This is an empty migration.
migrate diff (history):   -- This is an empty migration.
Migration checksums:      60/60 match between files and _prisma_migrations
Failed/rolled-back:       0 in both databases
Data-preservation:        13/13 compared tables match the source database
```

### 19.3 Repository preservation confirmation

- No implementation file was modified by this audit.
- No test was modified.
- No schema or migration was modified.
- No file was staged, committed, amended, rebased, stashed, reset, cleaned, or
  pushed.
- No pre-existing untracked file was deleted or overwritten.
- The only repository addition from this audit is this report.
- Both disposable audit databases were dropped.
- The existing development database was not mutated.

---

*End of audit.*
