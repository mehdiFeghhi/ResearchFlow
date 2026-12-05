# Research Library — L1a-06 Ownership, Metadata and Scope Management Implementation Report

**Task:** L1a-06 only — ownership, catalog metadata and access-scope management for `LibraryResource`.
**Status:** **IMPLEMENTED AND VERIFIED for the WORKSPACE-only surface.** PRIVATE activation and TASK_PARTICIPANTS remain unavailable. L1a-07 has not started.
**Date:** 2026-12-01
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD at start and end:** `feat/llm-api-key-encryption` / `36815e151c3a442004412acfcfb5eb64dfa54458` (unchanged)
**Authoritative sources:** `RESEARCH_LIBRARY_L0_DECISION_GATE.md` §LIB-L0-02A/02B/02C/02D/03D and §13–14, `RESEARCH_LIBRARY_ARCHITECTURE_ASSESSMENT.md`, L1a-03/04/05 reports.

---

## 1. Preflight findings

- Verified the Git root, branch and HEAD before modifying anything. Branch and HEAD were unchanged at the end.
- Preflight `git status --short`: **211** entries (79 modified, 132 untracked). This included the L1a-01–05 working tree, the README rewrite commit already present, and concurrent untracked assessment files.
- The L1a-06 plan is not a separate file; it is the approved L0 gate §13.2 row **L1A-06** plus decisions `LIB-L0-02A`–`02D`, `LIB-L0-03D` and invariants §14.
- Inspected the actual `LibraryResource` schema, L1a-03 resolver, L1a-05 catalog/detail surfaces, audit infrastructure (`AuditEvent`, `sanitizeAuditMetadata`), workspace/membership context, API conventions and UI components.
- Confirmed that no prior code performed ownership, metadata or scope mutations. L1a-03 authorizes actions but intentionally does not mutate or audit them.
- No concurrent README, Solidtime, or unrelated Library change was reverted or overwritten.

---

## 2. Implemented functionality

### 2.1 Server service

New `apps/web/lib/library-resource-management.ts`:

- Authorized management read: owner, owner-name snapshot, active-owner status, scope, state, permissions, eligible owners, reference counts and impact summary.
- Description update with L1 validation.
- Ownership transfer with active same-Workspace membership validation and attribution snapshot update.
- Access-scope transition validation with a server-side release gate.
- Transactional mutation + audit row + compare-and-set guard.

Every mutation re-runs the authoritative L1a-03 resolver inside the transaction. The client cannot supply a role, owner, Workspace status or permission claim.

### 2.2 API

New `PATCH /api/w/[workspaceId]/library/[resourceId]` with one explicit action per request:

```json
{ "action": "updateDescription", "description": "…" }
{ "action": "transferOwner", "ownerId": "<user id>" }
{ "action": "changeAccessScope", "accessScope": "WORKSPACE|PRIVATE|TASK_PARTICIPANTS", "confirm": true }
```

`GET` on the same route returns the authorized management view. Mutations require a writable Workspace; archived Workspaces are rejected by the established workspace-context guard.

### 2.3 UI

New `/library/[resourceId]/manage` page and `LibraryResourceSettings` client component:

- Owner name/snapshot and inactive-owner warning.
- Editable catalog description when authorized.
- Owner transfer picker (ACTIVE same-Workspace members only) with confirmation.
- Current access scope plus disabled `PRIVATE` and `TASK_PARTICIPANTS` controls with the release limitation explained.
- Impact summary with active Task/Project reference counts and the copied-citation/report-text caveat.
- Read-only rendering for a member who can read the resource but cannot manage it.
- Library rows show a `管理` / `Manage` link only when the server says the viewer has a management action.

### 2.4 Localization / accessibility / responsiveness

- English and Chinese keys added in the same order; `messages.test.ts` passes.
- Native labelled controls (`label`/`fieldset`/`legend`), real disabled states, visible text explaining unavailable scopes.
- Layout stacks and stays within `main` at 390px; the Playwright management suite asserts no Library-content overflow at that width.

---

## 3. Ownership rules enforced

| Rule | Implementation |
|---|---|
| Resource ownership is explicit | `ownerId` + immutable `ownerNameSnapshot`; no owner is inferred at read time. |
| Only the owner may perform owner-restricted operations | Scope change is owner-only. Transfer is owner-only for an owned resource. |
| OWNER/ADMIN do not bypass PRIVATE ownership | The resolver denies PRIVATE non-owners; L1a-06 also refuses to expose PRIVATE management. |
| Ownership must be a same-Workspace ACTIVE member | Target membership is loaded by `(workspaceId, userId)` and must be `ACTIVE`. Cross-Workspace users are rejected as `INVALID_OWNER`. |
| Departed-member attribution is preserved | The snapshot is never re-derived. Membership removal/disablement is not silently rewritten. |
| No silent reassignment on departure | A departed owner keeps the stored owner FK/snapshot until an authorized transfer. The resolver denies the departed user because membership is not ACTIVE. |
| Governance for departed/unowned WORKSPACE | OWNER/ADMIN may assign a new steward for an unowned (or effectively unowned) WORKSPACE resource. PRIVATE gets no equivalent override. |
| Attribution survives user deletion | Existing `ON DELETE SET NULL` for `ownerId`; `ownerNameSnapshot` remains. |

A departed owner's WORKSPACE resource can be reassigned by an OWNER/ADMIN. This is a deliberately narrow governance extension in the management service (the L1a-03 resolver alone treats only `ownerId = NULL` as unowned); it does not grant any read or edit access to PRIVATE content.

---

## 4. Metadata mutation rules

| Metadata | L1a-06 behavior |
|---|---|
| Description | Editable by owner or OWNER/ADMIN on WORKSPACE resources; owner-only on PRIVATE/TASK (but those scopes are not exposed in L1a). Trimmed, max 5000 characters, empty becomes `NULL`. |
| Title | Not editable: paper-backed title is derived from `Paper.title`. |
| Category | Not editable: the L1 CHECK permits only `PAPER`. |
| Labels / Topics / Project filing | Existing paper/topic/project rules; not duplicated or changed here. |
| References / citations / history | Never copied, rewritten or deleted by a metadata update. |

A no-op description save returns the current view without creating an audit row. Every real change writes exactly one `LIBRARY_METADATA_UPDATED` audit row in the same transaction, containing only ids, field name, and before/after length — never the description text.

---

## 5. Access-scope transition behavior

### Enabled release scopes

```ts
ENABLED_LIBRARY_SCOPES = ["WORKSPACE"]
```

- `WORKSPACE` is the only product-visible and mutable scope.
- A target scope not in the enabled set is rejected server-side with **409 `SCOPE_UNAVAILABLE`**, regardless of what the UI offered.
- `PRIVATE` is rejected while the two L1a-04 background gaps remain unresolved.
- `TASK_PARTICIPANTS` is rejected in L1a.
- A request to set the current scope is rejected with **400 `NO_CHANGE`**.
- A non-owner gets **403 `FORBIDDEN`** before any release-gate explanation, so role/ownership is not bypassed.

Because the only enabled scope is the current scope, there is currently no legal transition. The guarded mutation code path still exists for a later verified enablement, but it cannot run while the gate is closed. No auto-transition, no implicit widening/narrowing and no PRIVATE ↔ WORKSPACE conversion exists.

### PRIVATE and TASK resources in existing data

The management view and all mutations return the shared **404** for a resource whose stored scope is not `WORKSPACE`. The bytes, title, owner and metadata are not exposed. L1a-06 never converts such a row.

### Admin/unowned scope nuance (recorded deviation)

The approved L0 decision allows OWNER/ADMIN to change scope on an unowned `WORKSPACE` resource. The L1a-03 resolver was explicitly corrected in its post-review matrix to deny **all** `changeAccessScope` on unowned `WORKSPACE` resources. L1a-06 preserves that stricter resolver behavior and provides the governance path through **owner assignment**: an OWNER/ADMIN can transfer an unowned resource to an active member, after which that owner can act. This is recorded as a deviation from L0-02C, not a security weakening.

> **Resolution (L1a-11R.1, 2026-12-02):** The Product Owner authorized correction to the exact L0-02C rule. The resolver now permits `OWNER`/`ADMIN` `changeAccessScope` on an unowned `WORKSPACE` resource. Owned resources remain owner-only; owner-assignment governance remains available. The deviation paragraph above is preserved as history.

---

## 6. Audit behavior

- New audit actions (additive migration `20261201160000_l1a06_library_management_audit`):
  - `LIBRARY_METADATA_UPDATED`
  - `LIBRARY_SCOPE_CHANGED`
- Ownership transfer reuses the existing `OWNERSHIP_TRANSFERRED` action.
- Each successful mutation writes its `AuditEvent` inside the same database transaction as the data change.
- Audit metadata contains ids, field name, from/to scope, from/to owner ids and snapshots, and length deltas. It contains no description text, title, abstract, file path, URL or token.
- Failed authorization, validation, unsupported-scope and stale-write attempts write **no** audit row. This matches the established policy that `AuditEvent` records successful security-relevant mutations, not every denied request. The API returns a stable error code instead.
- The existing owner-only `/api/w/[workspaceId]/audit` endpoint exposes the rows without new UI.

---

## 7. Security invariants applied

| Invariant | L1a-06 evidence |
|---|---|
| Server-side authorization | Every mutation re-resolves membership, Workspace, resource and policy inside its transaction. |
| No client-supplied scope/role/owner trust | API accepts a target value only; identity and permissions come from the session/route context and resolver. |
| No cross-Workspace access or mutation | Resource lookup always includes the authoritative `workspaceId`; target owners must be ACTIVE members of that Workspace. |
| No implicit Task/Project grants | No reference is read or created for authorization; reference counts are informational only. |
| No hard delete | No delete path was added. |
| Historical attribution | Owner snapshot and audit actor snapshots are immutable at write time. |
| Stale/concurrent safety | Mutations use `updatedAt` compare-and-set; a lost race returns **409 `CONFLICT`** and writes no audit row. |
| No admin PRIVATE override | PRIVATE management is not exposed; resolver denies non-owner reads; no admin path is added. |
| No auto PRIVATE transition | Scope value changes only through an explicit, enabled, owner-confirmed transition; none is currently enabled. |

---

## 8. Tests actually executed

All commands were run in this task. DB tests were run sequentially against disposable databases.

| Command / suite | Result |
|---|---|
| `L1A06_TEST_DATABASE_URL=…/paper_viewer_l1a06_test corepack pnpm vitest run lib/library-resource-management.db.test.ts` | **PASS — 11/11** |
| `cd apps/web && corepack pnpm vitest run "app/api/w/[workspaceId]/library/[resourceId]/route.test.ts"` | **PASS — 5/5** |
| `cd apps/web && corepack pnpm vitest run "app/(dashboard)/library/[resourceId]/manage/page.test.tsx"` | **PASS — 2/2** |
| `cd apps/web && corepack pnpm lint` (`tsc --noEmit`) | **PASS** |
| `cd apps/web && corepack pnpm vitest run` | **PASS — 119 files passed, 18 skipped; 1017 tests passed, 161 skipped** |
| `L1A05_TEST_DATABASE_URL=…/paper_viewer_l1a05_test corepack pnpm vitest run lib/library-catalog.db.test.ts` | **PASS — 10/10** |
| `L1A03_TEST_DATABASE_URL=…/paper_viewer_l1a03_test corepack pnpm vitest run lib/library-access.db.test.ts` | **PASS — 10/10** |
| `L1A04_TEST_DATABASE_URL=…/paper_viewer_l1a04_test corepack pnpm vitest run lib/library-access-composition.db.test.ts` | **PASS — 6/6** |
| `L1A02_TEST_DATABASE_URL=…/paper_viewer_l1a02_test corepack pnpm --filter @paper-viewer/db test:library-resource-backfill-db` | **PASS — 9/9** |
| `L1A01_TEST_DATABASE_URL=…/paper_viewer_l1a06_test corepack pnpm --filter @paper-viewer/db test:library-resource-db` | **PASS — 11/11** |
| `cd packages/db && corepack pnpm test` (without DB env) | **PASS — 12 files passed, 10 skipped; 61 passed, 119 skipped** |
| Fresh `prisma migrate deploy` on `paper_viewer_l1a06_test` and `paper_viewer_l1a06_e2e` | **PASS — 52 migrations** |

**Environment note:** the older `paper_viewer_l1a01_test` database still had the pre-L1a-02 archive constraint, so the L1a-01 suite was run against `paper_viewer_l1a06_test` (full 52-migration history). This is a disposable-database setup issue, not a product failure.

### L1a-06 DB coverage (11 tests)

- Owner description update + one content-free audit row; repeated save is a no-op.
- Non-owner plain member denied; admin can edit metadata but cannot change scope or transfer an owned resource.
- Owner transfers ownership to an ACTIVE member; old owner loses transfer authority; audit from/to ids and snapshots.
- Invalid target owner (non-member, other-Workspace) rejected; no audit.
- Unowned WORKSPACE admin assigns a steward; cannot bypass scope ownership.
- Departed owner attribution preserved; departed owner denied; admin governance transfer allowed.
- PRIVATE/TASK management surfaces return 404 and never convert scope.
- PRIVATE/TASK activation rejected with 409; WORKSPACE re-set rejected 400; no value/`updatedAt` change; no audit.
- Stale write rejected through the version guard; newer value preserved.
- Cross-Workspace read/mutation denied; own-Workspace management works.

---

## 9. Browser verification

**Executed in Chromium — not inferred.**

| Item | Value |
|---|---|
| Command | `cd apps/web && … corepack pnpm exec playwright test tests/library-management.spec.ts --reporter=line --workers=1` |
| Browser | Playwright 1.61.0, Chromium 155.0.8059.79, Desktop Chrome, headless, `zh-CN` |
| Server | Next.js 15.5.19 dev at `http://127.0.0.1:3000` |
| Database | `paper_viewer_l1a06_e2e`, fresh 52-migration deploy |
| Result | **PASS — 6/6, 0 failed, 0 skipped, 0 not run** |
| L1a-05 regression in the same browser setup | **PASS — 21/21** |

Browser scenarios:

1. Owner edits description, sees disabled PRIVATE/TASK controls and disabled scope save, transfers ownership through the confirmation dialog; DB row shows new owner and snapshot.
2. Plain non-owner sees no manage link; manage page is read-only; direct `PATCH updateDescription` returns 403 and does not change data.
3. Admin edits metadata, cannot transfer an owned resource or change its scope, but can assign a steward for an unowned WORKSPACE resource.
4. Owner requests PRIVATE and TASK_PARTICIPANTS via API while the gate is closed: 409 `SCOPE_UNAVAILABLE`; WORKSPACE re-set: 400; scope and `updatedAt` unchanged.
5. Non-member API requests return 404 without resource metadata; the same user can manage their own Workspace resource; a foreign resource id inside the caller’s Workspace returns the shared “Library resource not found”.
6. Management page remains usable at 390px with no Library-content horizontal overflow.

---

## 10. Changed files

### New

- `apps/web/lib/library-resource-management.ts`
- `apps/web/lib/library-resource-management.db.test.ts`
- `apps/web/app/api/w/[workspaceId]/library/[resourceId]/route.ts`
- `apps/web/app/api/w/[workspaceId]/library/[resourceId]/route.test.ts`
- `apps/web/app/(dashboard)/library/[resourceId]/manage/page.tsx`
- `apps/web/app/(dashboard)/library/[resourceId]/manage/page.test.tsx`
- `apps/web/components/library-resource-settings.tsx`
- `apps/web/tests/library-management.spec.ts`
- `packages/db/prisma/migrations/20261201160000_l1a06_library_management_audit/migration.sql`
- `docs/architecture/RESEARCH_LIBRARY_L1A_06_IMPLEMENTATION_REPORT.md`

### Modified

- `packages/db/prisma/schema.prisma` — two additive `AuditAction` values.
- `apps/web/lib/library-catalog.ts` — `canManage` row projection from the resolved viewer role/owner.
- `apps/web/app/(dashboard)/library/page.tsx` — server-gated manage link.
- `apps/web/app/(dashboard)/library/page.test.tsx` — manage-link assertion.
- `apps/web/package.json` — `test:library-resource-management-db`.
- `apps/web/messages/en.json`, `apps/web/messages/zh.json` — management UI strings.
- `docs/architecture/RESEARCH_LIBRARY_ARCHITECTURE_ASSESSMENT.md` — L1a-06 implementation note.

No other file was modified.

---

## 11. Git state

- **Before L1a-06:** HEAD `36815e151c3a442004412acfcfb5eb64dfa54458`; **211** status entries (79 modified, 132 untracked).
- **After L1a-06:** HEAD unchanged; **218** status entries (79 modified, 139 untracked).
- Delta: **+7** top-level status entries (the new API route directory, migration directory, service, DB test, component, Playwright spec and this report). Several new page/test files live inside already-untracked L1a-05 directories.
- No staging, commit, push, reset, clean, stash, rebase, checkout or discard was performed. No concurrent README/Solidtime work was overwritten.

---

## 12. Known limitations and explicit deviations

- **PRIVATE is not activated.** Its background re-authorization gaps remain unresolved and were not modified. No UI or API can set PRIVATE.
- **TASK_PARTICIPANTS remains unavailable.** No L1b Task Manager or participant resolution was added.
- **No legal scope transition currently exists.** WORKSPACE is both the current and only enabled scope; the API returns `NO_CHANGE` for WORKSPACE and `SCOPE_UNAVAILABLE` for PRIVATE/TASK.
- **Unowned WORKSPACE scope change is denied to OWNER/ADMIN** because the L1a-03 post-review resolver is stricter than L0-02C. Governance is available through owner assignment. Recorded deviation.
- **Departure automation** for auto-archiving an ownerless PRIVATE resource is not implemented because PRIVATE is not a functional scope. Attribution preservation and WORKSPACE governance transfer are implemented.
- **Title/category editing** are intentionally absent for paper-backed L1 resources.
- **Topic-link editing** was not added to this management page; existing Topic rules remain. This is outside L1a-06’s ownership/metadata/scope mutation scope.
- **Task/Project references** (L1a-08) were not implemented; reference counts are read-only impact information.
- **Archive/restore** (L1a-07) was not implemented.
- **No Activity-feed row** is emitted for Library management; `AuditEvent` is the security audit trail. This avoids exposing private metadata in the collaboration feed.
- **Failed authorization attempts are not audited**, consistent with the existing audit policy. They return stable 403/404/409 codes and write no row.
- **Browser coverage:** Chromium only (no Firefox/WebKit, no real device). Management page was checked at 390px; the wider responsive matrix was covered by the L1a-05 regression suite.

---

## 13. PRIVATE / TASK / background-gap confirmation

- **PRIVATE remains unavailable and not release-approved.** The two L1a-04 gaps are unchanged:
  1. Queued embedding execution does not re-authorize after a later scope narrowing.
  2. Deferred/cron PDF snapshot execution does not re-authorize after a later scope narrowing.
- L1a-06 does not claim these are fixed and adds no code that relies on synchronous checks for background work.
- **TASK_PARTICIPANTS remains unavailable.**
- **WORKSPACE remains the only release-candidate scope.**

---

## 14. Stage boundary

- L1a-07 Archive/Restore, L1a-08 Task/Project references, L1a-09 Security Acceptance, L1a-10 Production Backfill Validation and L1a-11 Closure have **not** started.
- No Task Manager, Knowledge Graph, Hermes Agent, time tracking, non-paper resource, Qdrant, Agent integration, second reader or second document pipeline was added.
- This work stops at L1a-06.
