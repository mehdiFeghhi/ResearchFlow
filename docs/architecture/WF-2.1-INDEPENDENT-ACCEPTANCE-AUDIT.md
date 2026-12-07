# WF-2.1 — Independent Acceptance Audit

**Document type:** Independent security, pagination, performance, and browser acceptance audit
**Date:** 2026-12-07
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Audited branch:** `feat/t3-3-chunk-persistence`
**Audited HEAD:** `5b4416bc46972828f3e1cbf204572734ed4a7b39`
**Audit mode:** Audit-only. No application, test, schema, migration, configuration, or existing documentation file was modified. The only repository addition is this report.
**Report path:** `docs/architecture/WF-2.1-INDEPENDENT-ACCEPTANCE-AUDIT.md`

> This audit treats `WF-2.1-IMPLEMENTATION-REPORT.md` as a set of claims, not as
> evidence. Every verdict below is based on direct source inspection and
> independently executed service, API, database, browser, and performance tests
> against an isolated disposable PostgreSQL database.

---

## 1. Executive verdict

### CONDITIONAL PASS

WF-2.1 is accepted for its **approved constrained scope**: bounded per-path
Journey reads, cursor pagination, stable selection deep links, and Playwright
coverage. No P0 or P1 defect was found. Cursor integrity and confidentiality,
per-page re-authorization, hidden-resource filtering, and the original
10,000-node failure are independently verified.

The conditional verdict is required because the audit confirmed one P2
performance/query-amplification issue and several P3 UX/test limitations:

| ID | Severity | Summary |
|---|---|---|
| `WF21-AUDIT-PERF-001` | **P2** | Snapshot query count grows linearly with visible path count. 50 paths × 200 nodes produced 141 queries, 2.63 s, and 6.21 MB. |
| `WF21-AUDIT-UX-001` | P3 | Switching Workspace from an entity deep link clears the URL/data but leaves a stale “shared resource not available on this path” error banner. |
| `WF21-AUDIT-UX-002` | P3 | Per-click browser back/forward does not restore previous node selections; selection changes use `replaceState`. |
| `WF21-AUDIT-UX-003` | P3 | Focus pages replace the path window and reduce/misstate the visible node count; earlier nodes are not backfilled. |
| `WF21-AUDIT-META-001` | P3 | `hasMoreNodes` plus empty pages reveal that additional stored rows exist, including hidden rows. No identity/content leak. |
| `WF21-AUDIT-API-001` | P3 | The service treats an empty cursor string as “no cursor” while the API rejects it. Public API behavior is safe; internal behavior is inconsistent. |
| `WF21-AUDIT-TEST-001` | P3 | Committed Playwright coverage omits workspace switching, back/forward, empty/error, team lens, archived-path UI, and invalid-deep-link cases. |

**Commit readiness:** `CONDITIONALLY READY — DOCUMENTED LIMITATIONS`.

The implementation is safe for a controlled commit within the accepted
small-team scope. It is not ready for a broad/large-workspace deployment claim
until the P2 path-count query amplification is bounded and the P3 UX/test issues
are either fixed or explicitly accepted.

---

## 2. Scope and decision alignment

### 2.1 Authorized scope

`WORKSTATION-AUTONOMOUS-IMPLEMENTATION-PLAN.md` §15 is the only source that
names WF-2.1. Its four recommendations are:

1. `JourneyStep` only after branch/merge is decided.
2. Create canonical task from a node.
3. Bounded per-path node window plus stable shared-node selection URL.
4. Playwright coverage.

The readiness report correctly classified items 1 and 2 as blocked by
unresolved product decisions (`UQ-08`, `UQ-18`, `UQ-15`, `UQ-20`) and accepted
only items 3 and 4 plus their safety requirements. This audit agrees with that
scope boundary.

### 2.2 Implementation alignment

The implementation added:

- bounded per-path pages (default 200, maximum 500);
- encrypted keyset cursors;
- chunked target and participant loading;
- a per-path page/focus endpoint;
- URL-backed path/entity selection and load-more;
- service, route, and Playwright coverage.

It did **not** add `JourneyStep`, branching/merging, create-from-node,
`ResearchQuestion`, a stored `JourneyNode`, Tree/Graph/Timeline views,
Task/Project Manager, new roles, private paths, time tracking, or schema.

**No unauthorized scope expansion was found.**

---

## 3. Repository state before and after the audit

### 3.1 Before

| Item | Observed value |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `5b4416bc46972828f3e1cbf204572734ed4a7b39` |
| `main` | `ac24188764fbfebff756b571da1d9b8b14d8aab1` |
| `main...HEAD` | `0 1` |
| Staged changes | None |
| Tracked modifications | 10 files |
| Untracked entries | 31 expanded files/directories |
| Stash | None |
| Development database | 54 applied migrations; no `JourneyPath` table |
| Audit database | None present |

`git diff --stat`:

```text
 apps/web/app/api/activities/route.test.ts  |  33 ++++++++-
 apps/web/app/api/activities/route.ts       |  15 +++-
 apps/web/components/app-shell.tsx          |   3 +
 apps/web/components/workspace-switcher.tsx |  16 +++-
 apps/web/lib/background/activities.ts      |   7 +-
 apps/web/lib/research-outputs.ts           |  29 +++++++--
 apps/web/messages/en.json                  |  76 +++++++++++++++++++
 apps/web/messages/zh.json                  |  76 +++++++++++++++++++
 packages/core/package.json                 |   1 +
 packages/db/prisma/schema.prisma           | 114 +++++++++++++++++++++++++++++
 10 files changed, 358 insertions(+), 12 deletions(-)
```

The schema diff and the Journey migration are pre-existing WF-1 work. The
WF-2.1 implementation added only four message keys per language to the tracked
diff. No schema or migration file was changed by WF-2.1.

### 3.2 After

- Branch, HEAD, main relationship, staged changes, tracked modifications, and
  untracked count are unchanged.
- The only new repository file is this report.
- The development database remains at 54 applied migrations with no
  `JourneyPath` table.
- The disposable `wf21_audit_acceptance_test` database was created for this audit
  and dropped after evidence collection.
- No formatter, migration, reset, clean, stash, rebase, commit, or push was run
  against the repository.

---

## 4. Files inspected

### 4.1 Reports and decisions

- `docs/architecture/WF-2.1-SCOPE-AND-READINESS-REPORT.md`
- `docs/architecture/WF-2.1-IMPLEMENTATION-REPORT.md`
- `docs/architecture/WORKSTATION-AUTONOMOUS-IMPLEMENTATION-PLAN.md` §15
- `docs/architecture/WF-0-PRODUCT-DECISION-REGISTER.md` (WF-2 scope, `UQ-08`, `UQ-15`, `UQ-18`, `UQ-20`)
- `docs/architecture/WF-1-JOURNEY-INDEPENDENT-ACCEPTANCE-AUDIT.md`
- `docs/architecture/WF-1.1-INDEPENDENT-ACCEPTANCE-AUDIT.md`

### 4.2 Implementation

- `apps/web/lib/journey.ts` (cursor, page loader, snapshot, focus, target/participant batching)
- `apps/web/app/api/w/[workspaceId]/journey/route.ts`
- `apps/web/app/api/w/[workspaceId]/journey/paths/[pathId]/nodes/route.ts`
- `apps/web/components/journey-workstation.tsx`
- `apps/web/components/workspace-switcher.tsx`
- `apps/web/app/w/[workspaceId]/journey/page.tsx`
- `apps/web/app/w/[workspaceId]/layout.tsx`
- `packages/core/src/journey.ts`
- `apps/web/messages/en.json`
- `apps/web/messages/zh.json`

### 4.3 Tests and schema

- `apps/web/tests/journey.spec.ts`
- `apps/web/lib/journey.db.test.ts`
- `apps/web/app/api/w/[workspaceId]/journey/route.test.ts`
- `apps/web/app/api/activities/route.test.ts`
- `packages/db/prisma/schema.prisma`
- `packages/db/prisma/migrations/20261206150000_wf1_journey_foundation/migration.sql`

Key line references are given in the findings below.

---

## 5. Test commands and results

All commands were run from `/home/mehd/Researcher_Lab/paper-viewer`.

| Command | Exit | Result |
|---|---:|---|
| `pnpm --filter @paper-viewer/core test` | 0 | 156 passed, 17 files |
| `pnpm --filter @paper-viewer/db test` | 0 | 90 passed, 178 skipped |
| `pnpm --filter @paper-viewer/web test` | 0 | 1149 passed, 256 skipped |
| `JOURNEY_TEST_DATABASE_URL=… vitest run lib/journey.db.test.ts` | 0 | 24 passed |
| `vitest run 'app/api/w/[workspaceId]/journey/route.test.ts'` | 0 | 13 passed |
| `vitest run app/api/activities/route.test.ts` | 0 | 8 passed |
| `pnpm -r lint` | 0 | core, storage, db, web passed |
| `prisma validate` | 0 | Schema valid |
| `prisma migrate status` on audit DB | 0 | 60 migrations; up to date |
| `prisma migrate diff` audit DB → schema | 0 | Empty migration |
| `pnpm --filter @paper-viewer/web build` | 0 | Journey route compiled |
| `playwright test tests/journey.spec.ts` | 0 | 4 passed |
| Independent cursor-focused harness | 0 | 13/13 checks |
| Independent cursor/auth/pagination harness | 1 (harness corrections) | All authorization/pagination checks passed; three cursor harness checks were malformed and corrected |
| Independent concurrency harness | 0 | 7/7 checks |
| Independent isolated performance harness | 0 | 0/200/500/1000/1500/10000 scenarios |
| Independent query-amplification harness | 0 | 20/50 path measurements |
| Independent browser/API probe | 1 (two real P3 findings) | 40/44 checks; two harness timing/selector false negatives and two confirmed P3 UX findings |
| Migration SHA-256 | — | `463a1bec…` unchanged |

### 5.1 Harness corrections recorded honestly

Three initial cursor checks were harness mistakes, not implementation failures:

- A last-character base64url mutation can normalize to the same bytes. Correct
  ciphertext/tag/IV mutations were used in the focused harness and all failed
  closed with `400`.
- A “wrong-path” forged cursor was actually encrypted for the path being queried.
  The corrected cross-path test uses a cursor issued for Path A against Path B
  and fails with `400`.
- An empty service cursor was tested with the default page, not the intended
  explicit limit. The service treats `""` as absent; the API rejects `cursor=`
  with `400`.

Two initial browser checks were timing/selector false negatives:

- The “entity not on path” alert exists; `getByRole('alert').innerText()` threw
  because two alert elements were present. A focused probe confirmed the
  non-revealing error text.
- Archived-path visibility was read before the asynchronous `includeArchived`
  refresh completed. A focused probe confirmed the owner sees the archived path.

The report below reports only confirmed behavior.

---

## 6. Cursor security findings

### 6.1 Implementation

- Key derivation: `apps/web/lib/journey.ts:254-256`.
- AES-256-GCM encode/decode: `journey.ts:264-326`.
- Path-bound cursor validation: `journey.ts:306-325`.
- Keyset predicate: `journey.ts:328-343`.
- Cursor creation from the last stored page row: `journey.ts:346-357`.
- Page query: `journey.ts:715-758`.
- Route cursor validation: `apps/web/app/api/w/[workspaceId]/journey/paths/[pathId]/nodes/route.ts:24-58`.

### 6.2 Independently verified

| Check | Result | Evidence |
|---|---|---|
| Cursor integrity / authentication | PASS | Ciphertext, auth-tag, and IV tampering all returned `400 Invalid Journey cursor` |
| Cursor confidentiality | PASS | Base64-decoded payload contains binary data; no path id, `pathId`, `position`, or JSON keys |
| Truncated cursor | PASS | `400` |
| Random bytes | PASS | `400` |
| Malformed base64/JSON/SQL-like strings | PASS | `400` |
| Cross-path cursor | PASS | Cursor issued for P1 used on P2: `400` |
| Cross-workspace cursor | PASS | Cursor issued in WS1 used on a WS2 path: `400` |
| Path id absent in workspace | PASS | `404 PATH_NOT_FOUND` |
| Valid encryption with wrong path binding | PASS | `400` |
| Cross-user replay | PASS | B used A's cursor; B received only B-authorized page rows, no private entities |
| Replay | PASS | Same cursor produced the same ordered page |
| Cursor + focus combination | PASS | API/service `400` |
| SQL injection through cursor | PASS | String cursor rejected before any query; Prisma parameterization retained |
| Error disclosure | PASS | Generic `Invalid Journey cursor`; no path/entity details |

**Cursor security is independently verified.** A cursor is a position token, not
an authorization grant. Possession by another user does not widen visibility
because every page re-authorizes targets.

### 6.3 Residual cursor risks

- **No expiration.** A cursor remains valid until the key changes. It is
  read-only and re-authorized; acceptable for short-lived pagination.
- **No viewer binding.** Cross-user replay is allowed but re-authorized. No data
  leak found.
- **No limit binding.** Reusing a cursor with a different `limit` changes page
  size, not authorization. Acceptable.
- **Hardcoded test fallback.** `journey.ts:254-256` uses
  `process.env.AUTH_SECRET ?? "wf21-journey-cursor-test-secret"`. In a
  misconfigured environment where `AUTH_SECRET` is absent, the cursor key would
  be a public constant. Production session handling already fails without
  `AUTH_SECRET`, and the cursor is not an auth token, so impact is limited; this
  is a P3 hardening risk. Recommend a dedicated required secret or fail-closed.

---

## 7. Authorization findings

### 7.1 Verified behavior

| Scenario | Result |
|---|---|
| B sees shared Paper/report/finding/topic/task | PASS |
| B does not see A's private Paper/report/finding | PASS |
| B does not see A's `PERSONAL` report | PASS |
| Hidden nodes absent from `nodes` | PASS |
| Hidden nodes absent from `nodeCount` | PASS (B mixed path 6 visible vs A 10) |
| Hidden focus returns not-found | PASS (`404 NODE_NOT_FOUND`) |
| Entity not on path returns not-found | PASS |
| Shared focus succeeds and starts at entity | PASS |
| Participants exclude archived non-owned path | PASS |
| Owner `includeArchived` includes own archived path participants | PASS |
| Non-owner cannot page an archived path | PASS (`404`) |
| Owner can page an archived path | PASS |
| `includeArchived=1` cannot bypass owner-only archived path | PASS |
| Cross-workspace path id | PASS (`404`) |
| Unauthenticated Journey | PASS (`401`) |
| Archived Workspace read/write | PASS (`200` read / `403` write) |
| Activity feed hides private titles | PASS |
| Permission revoked between page 1 and page 2 | PASS: page 2 hid the report; page 3 continued; restore made the same cursor show it again |
| Permission revoked after page 1 was already delivered | Server does not resend it; the client retains page-1 data until refresh. Inherent request-boundary limitation, not a server bypass. |

The permission-change reproduction:

1. B fetched page 1 of a 3-node path at `limit=1` (visible filler).
2. A changed the anchored Paper's LibraryResource to `PRIVATE`.
3. B fetched page 2 with the same cursor: 0 nodes, `hasMoreNodes=true`.
4. B fetched page 3: the trailing filler was visible.
5. A restored `WORKSPACE`; B re-fetched page 2 with the original cursor: the
   shared report was visible again.

This proves authorization is evaluated per page, not inherited from cursor
possession or page 1.

### 7.2 No authorization bypass found

No P0/P1 authorization defect was found. Path visibility still does not grant
canonical access; hidden nodes are omitted before counts and participants.

---

## 8. Pagination correctness findings

### 8.1 Bounds and API validation

| Check | Result |
|---|---|
| Server default is 200 | PASS (default snapshot for a 254-node path returned 200) |
| API maximum 500 cannot be bypassed | PASS (`nodeLimit=501`/`limit=501` → `400`) |
| `nodeLimit` 0, negative, fractional, non-numeric | PASS (`400`) |
| Page `limit` 0, negative, fractional, non-numeric | PASS (`400`) |
| Service clamps negative/zero to 1, fractional truncates, NaN defaults | PASS |
| `entityType` and `entityId` must be provided together | PASS (`400`) |
| Invalid entity type | PASS (`400`) |
| Entity id > 200 chars | PASS (`400`) |
| Cursor + focus mutually exclusive | PASS (`400`) |
| Cursor empty at API | PASS (`400`) |

### 8.2 Page correctness

| Scenario | Result |
|---|---|
| Empty path | 0 nodes, no cursor, 2 queries, 516-byte payload |
| Exactly 200 nodes | 200 nodes, no cursor |
| 500 nodes | 200 + 200 + 100, 500 unique, no duplicates |
| 1,000 nodes, limit 500 | 500 + 500, 1,000 unique |
| 1,000 nodes, limit 200 | 5 pages, 1,000 unique, 112 ms |
| 10,000 nodes | 50 pages, 10,000 unique, first/last order correct |
| Hidden-first path (50 hidden reports then 100 tasks) | Page 1: 0 nodes + cursor; page 2: 50 tasks; page 3: 50 tasks |
| Mixed Paper/Task/Topic/Report/Finding path | All five target types present; owner 50 nodes, member 44; no personal content for member |
| Archived LibraryResource | Target appears with `archived=true`; still visible to authorized member |
| Multiple concurrent readers | 5 readers × 1,000 nodes, all 1,000 unique, 243 ms total |

Ordering is deterministic on `(position, createdAt, id)`. No duplicates or
omissions were observed on stable data.

---

## 9. Concurrency findings

The implementation provides **best-effort snapshot consistency**, not a
serializable multi-request view. Reads are not wrapped in a single transaction.

| Scenario | Observed behavior | Classification |
|---|---|---|
| Add at end between pages | Page 2 order/IDs unchanged; new node not injected before cursor | Safe/best-effort |
| Remove a page-1 node between pages | Page 2 unchanged | Safe |
| Remove a page-2 node before page 2 | Page 2 starts at the next row; one expected omission | Correct |
| Status change between pages | Page 2 order/IDs unchanged | Safe |
| Archive between pages, non-owner | Page 2 returns `404` | Safe |
| Archive between pages, owner | Page 2 continues on the archived path | Correct owner behavior |
| Restore between pages | Non-owner can continue | Safe |
| Move a page-1 node after the cursor | Node can reappear on page 2; client dedupes appended nodes by id | Best-effort, documented |
| Concurrent archive/restore | Serialized by WF-1 per-path lock; no new lock path | Preserved |
| Two concurrent readers | Both get complete, unique pages | Safe |

No unsafe mutation or lock-order regression was found. Duplicate/missing nodes
under concurrent reorder are an intentional read-view limitation; the client
dedupes duplicates, and a refresh reconciles omissions. This is not a P1
because no authorization or data-integrity boundary is crossed.

---

## 10. Performance and scale measurements

### 10.1 Isolated scenarios (matches the implementation report closely)

| Scenario | Nodes | Time | Payload | Queries |
|---|---:|---:|---:|---:|
| Empty path | 0 | 51 ms | 516 B | 2 |
| 200 nodes | 200 | 22 ms | 126,701 B | 5 |
| 500 nodes (default page) | 200 | 28 ms | 126,910 B | 5 |
| 1,000 nodes (default page) | 200 | 22 ms | 127,312 B | 5 |
| 1,000 traversal (5 pages) | 1,000 | 112 ms | — | — |
| 10,000 snapshot | 200 | 60 ms | 127,314 B | 5 |
| 10,000 full traversal | 10,000 | 2,948 ms | — | — |
| 1,500 across 3 paths, limit 500 | 1,500 | 199 ms | 957,561 B | 18 |
| Mixed 50 nodes | 50 | 23 ms | 33,501 B | 15 |
| 5 concurrent 1,000-node readers | 5,000 | 243 ms | — | — |

The original 10,000-node PostgreSQL `54001 stack depth limit exceeded` failure
did **not** reproduce. The snapshot stayed at 200 nodes and 5 queries; full
traversal returned all 10,000 unique nodes.

### 10.2 Query amplification — confirmed P2

The snapshot runs one page query per visible path
(`apps/web/lib/journey.ts:1007-1011`) plus participant chunks
(`journey.ts:776-791`).

| Scenario | Nodes | Time | Payload | Queries |
|---|---:|---:|---:|---:|
| 100 paths × 1 node | 100 | 64 ms | 97,245 B | 104 |
| 100 paths × 20 nodes | 2,000 | 279 ms | 1,292,165 B | 129 |
| 20 paths × 200 nodes | 4,000 | 665 ms | 2,482,457 B | 57 |
| 50 paths × 200 nodes | 10,000 | 2,626 ms | 6,207,897 B | 141 |

Query count and payload grow linearly with path count. The implementation report
limitation #6 mentions a larger aggregate response, but does not quantify the
41–141 query amplification. For the intended small-team scope (≈20 paths) the
snapshot is still usable (665 ms / 2.5 MB), but a workspace with 50 paths reaches
2.6 s / 6.2 MB. There is no path-count cap. This is a P2 scalability/reliability
issue and the most important remaining risk.

---

## 11. Deep-link findings

| Scenario | Result |
|---|---|
| Deep link to shared entity beyond first page | PASS; focus returned the entity and inspector |
| Refresh preserves path/entity | PASS |
| Load-more preserves selected entity | PASS (no divergence observed) |
| Invalid path id | Safe fallback to the default path; no private data |
| Invalid entity type (API) | `400` |
| Inaccessible entity focus | `404`; no title/id disclosure |
| Entity not on selected path | Non-revealing “not available on this path” alert |
| `includeArchived=1` for owner | Archived path visible |
| `includeArchived=1` for non-owner | Archived path absent |
| Workspace switch from normal Journey | PASS: WS2 Gamma data shown, WS1 Alpha data absent |
| Workspace switch from entity deep link | Data/URL cleared to WS2, but stale error banner remains (P3) |
| Browser back after selecting Nav one then Nav two | FAIL as per-click restoration: goes to prior history entry, not Nav one (P3) |

The stable URL format works for direct links and refresh. It does not generate
history entries per selection, so per-click Back/Forward does not restore
selection. This is documented in the implementation report and is P3.

---

## 12. Playwright findings

### 12.1 Committed suite

`apps/web/tests/journey.spec.ts` passed **4/4**:

- shared-entity deep link beyond the first page, private titles absent;
- load-more, later-page node visible, private titles absent, URL updates;
- owner controls and private nodes for the owner;
- 390 px no horizontal overflow.

The tests assert meaningful behavior (text, load-more disappearance, URL,
owner controls), not merely element existence.

### 12.2 Independent browser checks

Additional checks passed:

- workspace switch shows Gamma data and not Alpha data;
- deep-link refresh preserves the selected entity;
- empty path renders the empty state;
- truncation indicator shows `200 个节点+`;
- team lens hides private titles, shows the bounded-window note, and sets
  `view=team` after the UI settles;
- `includeArchived` owner/non-owner behavior;
- invalid path fallback and entity-not-on-path safe error.

### 12.3 Confirmed P3 UX findings

- **Stale error after workspace switch** (`WF21-AUDIT-UX-001`).
- **No per-click back/forward selection history** (`WF21-AUDIT-UX-002`).

### 12.4 Coverage gaps (`WF21-AUDIT-TEST-001`)

The committed spec does not test:

- workspace switching;
- back/forward;
- empty and error states;
- team lens;
- archived-path UI;
- invalid path/entity deep links;
- participant filtering across archived paths.

These were covered manually in this audit, but the committed regression suite
does not protect them.

---

## 13. Regression findings

| Area | Result |
|---|---|
| Path ownership | Preserved; owner-only mutation tests pass |
| Node add/remove/move/status | Preserved; service tests pass |
| Archive/restore | Preserved; service and browser checks pass |
| Advisory lock | Untouched; WF-1 concurrency tests pass |
| Canonical Paper visibility | Preserved; hidden private Paper absent |
| Report/Finding visibility | Preserved; anchored-Paper predicate still applied |
| Activity filtering | Preserved; route tests and API probe pass |
| Workspace isolation | Preserved; foreign workspace 404 |
| Archived Workspace | Read 200 / write 403 |
| API contracts | Additive DTO fields; existing tests pass |
| Schema/migration | No WF-2.1 change; migration hash unchanged; `migrate diff` empty |
| Core/DB/web/Journey/Activity/lint/build | All pass |

No WF-1 regression was found.

---

## 14. Confirmed defects by severity

### P0

None.

### P1

None.

### P2

#### `WF21-AUDIT-PERF-001` — Path-count query amplification

- **Severity:** P2
- **Component:** Journey snapshot and path-page service
- **Files/lines:** `apps/web/lib/journey.ts:1007-1011` (one page query per path), `journey.ts:776-791` (participant chunk queries), `journey.ts:669-697` (all visible paths loaded).
- **Reproduction:** Create 50 paths with 200 TASK nodes each; call `listJourneySnapshot` as the owner.
- **Expected:** Bounded query count or an explicit path/node cap.
- **Actual:** 141 queries, 2.63 s, 6,207,897-byte payload. 20 paths × 200 nodes: 57 queries, 665 ms, 2,482,457 bytes.
- **Impact:** Large or maliciously populated workspaces can cause slow snapshots, connection pressure, and multi-MB responses. No authorization or data-integrity issue.
- **Evidence:** `/tmp/opencode/wf21-audit/amplification.log`.
- **Remediation:** Single windowed query per snapshot or per-path lazy loading; add a total path/node cap; batch participant lookups without one query per path; measure again.

### P3

#### `WF21-AUDIT-UX-001` — Stale selection error after workspace switch

- **Severity:** P3
- **Component:** Journey client workspace switch + focus error
- **Files/lines:** `apps/web/components/journey-workstation.tsx:288-325` (focus sets error), `:404-423` (URL cleared without clearing error), `apps/web/components/workspace-switcher.tsx:74-80` (query preserved).
- **Reproduction:** Open `?path=Alpha&entityType=REPORT&entityId=sharedReport`, switch to Gamma Workspace.
- **Expected:** Gamma data with no stale error.
- **Actual:** URL/data switch to Gamma successfully, but the “该共享资源不在此路径中。” banner remains.
- **Impact:** Confusing UX; no data leak.
- **Remediation:** Clear the error on workspace/path change; skip focus when the selected path is not in the new snapshot.

#### `WF21-AUDIT-UX-002` — Back/forward selection not restored

- **Severity:** P3
- **Component:** Journey client URL state
- **Files/lines:** `journey-workstation.tsx:404-423`.
- **Reproduction:** Open Navigation path, select Nav one, select Nav two, press browser Back.
- **Expected:** Return to Nav one selection.
- **Actual:** Goes to the prior history entry/page; selections use `replaceState`.
- **Impact:** Deep links and refresh work; per-click history does not. Documented limitation.
- **Remediation:** Use `pushState` for user selection changes and `popstate` to reapply.

#### `WF21-AUDIT-UX-003` — Focus window replaces path context/count

- **Severity:** P3
- **Component:** Journey client focus page merge
- **Files/lines:** `journey-workstation.tsx:270-286` (replace path nodes), `:315` (focus applies replacement).
- **Reproduction:** Deep-link an entity beyond the first page; observe the path rail count drop to the focused page size and earlier nodes unavailable.
- **Expected:** Clear indication of a focused window or a way back to the full page.
- **Actual:** The path appears to contain only the focused window.
- **Impact:** UX confusion; no security issue.
- **Remediation:** Label the focused window, add “back to path start,” or merge context.

#### `WF21-AUDIT-META-001` — Bounded truncation existence side-channel

- **Severity:** P3
- **Component:** Snapshot/page DTO and UI
- **Files/lines:** `journey.ts:1059-1061` (`nodeCount`, `hasMoreNodes`), `journey.ts:1183-1185`, `journey-workstation.tsx:687/739/827/850`.
- **Reproduction:** Permission revoked between pages → page 2 returns 0 nodes + `hasMoreNodes=true`; hidden-first path → page 1 0 nodes + `hasMoreNodes=true`; UI shows “No nodes” plus Load more.
- **Expected/actual:** Reveals that additional stored rows exist, including hidden rows, but not identity/title/content.
- **Impact:** Minor existence/ordering leak; consistent with the accepted WF-1 position-gap P3.
- **Remediation:** Avoid exposing “more” when zero visible nodes, or explicitly accept/document the side-channel.

#### `WF21-AUDIT-API-001` — Empty cursor service/API inconsistency

- **Severity:** P3
- **Component:** Cursor service vs route
- **Files/lines:** `journey.ts:1138-1140` uses truthiness; `nodes/route.ts:26` requires `min(1)`.
- **Reproduction:** Direct service `cursor=""` returns the default page; API `cursor=` returns `400`.
- **Impact:** Public API is safe; internal callers see different behavior.
- **Remediation:** Treat `undefined` as absent and reject empty strings in the service too.

#### `WF21-AUDIT-TEST-001` — Playwright coverage gaps

- **Severity:** P3
- **Component:** `apps/web/tests/journey.spec.ts:203-273`
- **Reproduction:** Inspect the suite; no workspace switch, back/forward, empty/error, team lens, archived-path UI, invalid deep-link, or participant filtering tests.
- **Impact:** Regression risk in exactly the areas this audit found P3 issues.
- **Remediation:** Add the missing cases to the committed browser suite.

---

## 15. Residual risks

| Risk | Severity | Impact | Handling |
|---|---|---|---|
| Cursor key fallback constant | P3 | If `AUTH_SECRET` is absent, cursor confidentiality/authentication uses a known key. Cursor is not an auth token and production sessions fail without `AUTH_SECRET`. | Use a required dedicated cursor secret or fail closed. |
| No cursor expiration | P3/accepted | Old cursors remain usable until key rotation. Read-only and re-authorized. | Accept for short-lived pagination; document key rotation. |
| No viewer binding on cursor | P3/accepted | Another user can replay a cursor, but receives their own authorized page. | No change required; keep per-page re-authorization. |
| No limit binding on cursor | P3/accepted | Same cursor can be used with a different page size. | Accept; cursor is a position token. |
| Client retains already-delivered page on revocation | P3/inherent | A revoked user can keep reading data already sent until refresh. Next page is re-authorized. | Document as request-boundary behavior; consider revalidation on focus/refresh. |
| No path-count cap | P2 | Query amplification/DoS risk on large malicious workspaces. | Cap total visible paths/nodes or redesign snapshot query. |
| Focus-window count ambiguity | P3 | User may believe the path is shorter than it is. | Label focused windows or add reset. |

---

## 16. Deferred issues

These remain outside the accepted WF-2.1 scope and were not implemented:

- `JourneyStep`, branching/merging (`UQ-08`, `UQ-18`).
- Create task/question/report/finding from a node (`UQ-15`, `UQ-20`).
- `ResearchQuestion` (`WV-05`/`AR-07`).
- Stored `JourneyNode` projection (`UQ-08`).
- Full Tree/Graph/Timeline view family.
- Task Manager / Project Manager (`UQ-02`, `UQ-04`, `UQ-05`, `UQ-06`).
- New roles, private paths, project membership, Knowledge Graph, time tracking.

Existing WF-1 follow-ups remain tracked:

- orphan Journey nodes (`JAA-DATA-001`);
- hidden-membership discovery (`JAA-LIFECYCLE-001`);
- Activity pagination side-channel;
- position-gap side-channel;
- broader keyboard/screen-reader/breakpoint coverage.

No deferred item was silently implemented or promoted.

---

## 17. Commit readiness assessment

### Commit Readiness

**`CONDITIONALLY READY — DOCUMENTED LIMITATIONS`**

The implementation is safe for a controlled commit within the accepted
small-team scope because:

- no P0/P1 issue remains;
- cursor integrity/confidentiality and per-page authorization are verified;
- hidden resources are not disclosed;
- pagination and deep-link core behavior work;
- regression, lint, Prisma, build, and committed Playwright suites pass;
- no unauthorized scope expansion or repository violation occurred.

Conditions for the controlled commit:

1. Record `WF21-AUDIT-PERF-001` (path-count query amplification) as a tracked P2
   follow-up; do not claim broad/large-workspace readiness.
2. Decide whether to fix or explicitly accept the P3 UX items (stale workspace
   error, back/forward, focus-window context) before broader deployment.
3. Harden the cursor key fallback and document cursor key rotation/expiry.
4. Add the missing Playwright cases before treating the browser suite as
   regression-complete.

No commit or push was performed by this audit.

---

## 18. Final verdict

### CONDITIONAL PASS

All four original WF-1 blockers remain fixed. WF-2.1’s constrained scope is
functionally complete, cursor security is independently verified, authorization
is enforced per page, hidden resources are filtered, the 10,000-node failure is
resolved, and the required regression suites pass.

The implementation is **not** a clean PASS because:

- a new P2 path-count query amplification issue is confirmed and not quantified
  in the implementation report;
- several P3 UX and coverage limitations remain, including stale workspace-switch
  errors and missing per-click back/forward selection.

No P0/P1 blocker remains. Acceptance is **CONDITIONAL PASS**, and commit
readiness is **CONDITIONALLY READY — DOCUMENTED LIMITATIONS** for the intended
small-team scope.

---

*End of audit.*
