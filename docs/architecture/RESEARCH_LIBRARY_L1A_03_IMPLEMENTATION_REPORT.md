# Research Library — L1a-03 Authoritative Access Resolver Implementation Report

**Task:** L1a-03 only — authoritative server-side access resolver for `LibraryResource`.
**Status:** **COMPLETE — resolver, pure policy, corrected authorization matrix, unit tests, real-PostgreSQL integration tests. L1a-04 has not started.**
**Date:** 2026-12-01
**Revision:** **2 — post-review authorization correction.**

> **L1a-11R.1 final policy alignment (2026-12-02).** The Product Owner authorized correction to the exact approved L0-02C rule. The resolver now permits `OWNER`/`ADMIN` to change scope on an **unowned `WORKSPACE`** resource, while an owned resource remains owner-only. The post-review table below is preserved as history; it records the earlier, stricter intermediate rule, not the final implementation. See `RESEARCH_LIBRARY_L1A_11_CLOSURE_REPORT.md` §13.
>
> Final `changeAccessScope` matrix: owned `WORKSPACE` = resource owner only; unowned `WORKSPACE` = resource owner or `OWNER`/`ADMIN`; non-admin member = denied; `PRIVATE` = owner only; `TASK_PARTICIPANTS` = fail-closed; archived resource/Workspace = denied. The L1a-11R.1 PostgreSQL resolver suite now covers 11 cases (including the L0-02C boundaries).
>
> **Historical post-review correction (2026-12-01).** The first implementation allowed ordinary `WORKSPACE` members to edit Topics and allowed `OWNER`/`ADMIN` to change scope on an unowned `WORKSPACE` resource. Both were corrected in the resolver and tests at that time.
>
> | Action | Before (incorrect) | After (authoritative for this resolver) |
> |---|---|---|
> | `editTopics` — `WORKSPACE` | Owner, OWNER, ADMIN, and every ordinary active member | Owner, OWNER, ADMIN only; ordinary active member denied |
> | `changeAccessScope` — owned `WORKSPACE` | Resource owner allowed; non-owner OWNER/ADMIN denied | Resource owner allowed; non-owner OWNER/ADMIN denied |
> | `changeAccessScope` — unowned `WORKSPACE` | OWNER/ADMIN allowed | Denied for everyone |
>
> `PRIVATE` remains owner-only. `TASK_PARTICIPANTS` remains fail-closed. The approved L0 documents were not edited to match code; this report records the requested resolver correction.
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`
**Authoritative decisions:** `docs/architecture/RESEARCH_LIBRARY_L0_DECISION_GATE.md`, the assessment, and the L1a-01/L1a-02 reports.

---

## 1. Preflight findings

- Repository root verified: `/home/mehd/Researcher_Lab/paper-viewer`.
- Git state at start: **154** `git status --short` entries. Pre-existing work included the L1a-01/L1a-02 changes and many unrelated user modifications.
- No reset, clean, stash, rebase, stage, commit, or push was performed.
- Read the L0 decision gate, architecture assessment, L1a-01 report, and L1a-02 report.
- Confirmed approved rules:
  - `WORKSPACE`: active members of the resource’s Workspace; no cross-Workspace access.
  - `PRIVATE`: owner only; no `OWNER`/`ADMIN` override; null owner fails closed.
  - `TASK_PARTICIPANTS`: approved for L1b only; unavailable in L1a.
  - Management: owner/`OWNER`/`ADMIN` rules for `WORKSPACE`; owner-only for `PRIVATE`; `editTopics` restricted to owner/`OWNER`/`ADMIN`; `changeAccessScope` owner-only with unowned `WORKSPACE` denied for everyone; no title/category editing in L1.
- Inspected the Prisma `LibraryResource`, `WorkspaceMembership`, `Workspace`, `WorkspacePaper`, and existing workspace-context / paper-access / permission conventions.
- No prerequisite defect required a schema change. No L1a-01/L1a-02 data-model change was made.

---

## 2. Resolver API and design

New server-side module:

`apps/web/lib/library-access.ts`

### 2.1 Entry points

```ts
resolveLibraryResourceAccess(input, db = prisma)
requireLibraryResourceAccess(input, db = prisma)
```

Input:

```ts
{
  userId: string;        // server-resolved identity
  workspaceId: string;   // server-resolved route/workspace context
  resourceId: string;
  action?: LibraryResourceAction;
}
```

The resolver re-reads membership, role, Workspace status and the resource from PostgreSQL. It does **not** accept a caller-supplied role, owner, access scope, or trust the Workspace claim without a live membership join.

### 2.2 Result shape

- Success: `{ ok: true, resource, membership, workspace, permissions }`.
- Failure: `{ ok: false, status: 404 | 403, reason, message }`.
- `requireLibraryResourceAccess` throws `LibraryAccessError` with the same status/reason.
- `libraryAccessErrorResponse` converts it to `Response.json({ error }, { status })`.

Read/existence denials are `404` with the same message. Management denials for a resource the viewer can already read are `403`.

### 2.3 Resolution order

1. Validate the action.
2. Load ACTIVE membership for `(workspaceId, userId)`; missing/inactive/deleted-Workspace membership → `404` before any resource read.
3. Load the resource with `id + workspaceId`; a cross-Workspace id is indistinguishable from missing.
4. Evaluate the pure policy matrix.
5. Check the requested action; denial is `403` only when the viewer already has read access.

The resolver uses database-backed authorization on every call. There is no cache.

---

## 3. Exact access semantics

### WORKSPACE

- Read: any ACTIVE member of the resource’s Workspace.
- No access from another Workspace, a non-member, or an inactive membership.
- Knowing a resource id is insufficient.
- Archived Workspace: reads allowed according to scope; all management denied.
- Archived resource: reads allowed; only restore is authorized.

### PRIVATE

- Read: only `resource.ownerId === viewer.userId`, with an ACTIVE membership.
- `OWNER`/`ADMIN` get no read, metadata, count, or management override.
- Null owner fails closed (`404`).
- Another Workspace’s member/non-owner gets `404`.
- Unknown/foreign resource ids do not reveal existence.

### TASK_PARTICIPANTS

- Always `404` in L1a.
- No task creator, active assignee, Task Manager, reviewer, approver, Project member, or Workspace-role branch is implemented or approximated.
- L1b remains blocked on the Task Manager representation.

### Invalid input

- Unknown/invalid access scope → `404`.
- Unknown/invalid resource state → `404`.
- Unknown/invalid membership role → `404`.
- Membership from a different Workspace or deleted Workspace → `404`.
- Unknown action → `403` `INVALID_ACTION` (programming/input error; no resource metadata returned).

---

## 4. Management authorization semantics

Exported action union:

`read | editDescription | editTopics | changeAccessScope | archive | restore | transferOwner`

| Action | `WORKSPACE` | `PRIVATE` |
|---|---|---|
| `editDescription` | Owner or `OWNER`/`ADMIN` | Owner only |
| `editTopics` | Owner or `OWNER`/`ADMIN`; ordinary active member denied | Owner only |
| `changeAccessScope` | Resource owner only; non-owner `OWNER`/`ADMIN` denied; unowned `WORKSPACE` denied for everyone | Owner only |
| `archive` | Owner or `OWNER`/`ADMIN` | Owner only |
| `restore` | Owner or `OWNER`/`ADMIN`, resource archived, Workspace active | Owner only |
| `transferOwner` | Owner; unowned `WORKSPACE` by `OWNER`/`ADMIN` | Owner only |

Additional gates:

- Archived Workspace → all management false, including restore.
- Archived resource → all management false except `restore`.
- Active resource → `restore` is denied.
- Private null-owner → all denied.
- `OWNER`/`ADMIN` do not gain `changeAccessScope` on any `WORKSPACE` resource they do not own; `changeAccessScope` is resource-owner-only and is denied for an unowned `WORKSPACE` resource for everyone.
- `OWNER`/`ADMIN` do not gain `transferOwner` on a `WORKSPACE` resource owned by someone else; an unowned `WORKSPACE` resource may be assigned/transferred by `OWNER`/`ADMIN` under the approved ownership policy.
- An ordinary active member cannot edit Topics; `editTopics` is owner/`OWNER`/`ADMIN` only for `WORKSPACE` resources.
- Title and category editing are not exposed; approved L1 does not offer them.

Task/Project reference APIs are out of L1a-03 scope, so reference-specific authorization is not implemented here. The resource-level management matrix is complete for the approved actions.

---

## 5. Workspace isolation guarantees

- Membership is loaded by `(workspaceId, userId)` and must be `ACTIVE`.
- The Workspace row must exist and not be deleted; archived is read-only.
- The resource query always includes `workspaceId`.
- A resource id from another Workspace returns the same `404` as a missing id.
- A resource row whose `workspaceId` does not match the membership is rejected by the pure policy.
- The caller cannot provide role, owner, scope, or Workspace status to override authorization.
- Denial does not return the resource object, title, owner, or permissions.

---

## 6. Test results

### Unit policy tests

`apps/web/lib/library-access.test.ts` — **13/13 passed**

Covers:

- Active `WORKSPACE` member read; Topic curation denied.
- Owner/`OWNER`/`ADMIN` `editTopics`; ordinary member denied.
- `changeAccessScope` resource-owner-only; non-owner `OWNER`/`ADMIN` denied; unowned `WORKSPACE` denied for everyone.
- Non-owner `OWNER`/`ADMIN` metadata/archive rights, no scope/transfer.
- `WORKSPACE` owner (member role) full management.
- Unowned `WORKSPACE` admin governance except scope change.
- `PRIVATE` owner; `OWNER`/`ADMIN`/member non-owner denial.
- Null-owner `PRIVATE` fail-closed.
- `TASK_PARTICIPANTS` fail-closed for every role.
- Inactive membership, mismatched Workspace, invalid scope/state/role.
- Archived resource restore-only; archived Workspace fully read-only.
- Unknown actions fail closed.

### Real-PostgreSQL integration tests

`apps/web/lib/library-access.db.test.ts` — **10/10 passed** on `paper_viewer_l1a03_test`.

Covers:

- Active Workspace member read.
- Foreign Workspace, wrong Workspace context, non-member, inactive membership → `404`.
- Cross-Workspace resource id hidden in both directions.
- `PRIVATE` owner allowed; Workspace `OWNER`/`ADMIN` denied.
- Null-owner `PRIVATE` denied.
- `TASK_PARTICIPANTS` denied for owner/admin/member.
- Management matrix including corrected `editTopics` (owner/`OWNER`/`ADMIN` only) and `changeAccessScope` (owner-only; unowned denied).
- `PRIVATE` owner scope change; admin private read denial.
- Archived resource read + restore-only.
- Archived Workspace read + management `WORKSPACE_READ_ONLY`.
- `requireLibraryResourceAccess` throws `LibraryAccessError`; response is `404` JSON.

### Regression and build

- L1a-01 `library-resource.db.test.ts`: **11/11 passed**.
- L1a-02 `library-resource-backfill.db.test.ts`: **9/9 passed**.
- T3-1 `document-tenancy.db.test.ts`: **12/12 passed**.
- Full DB package suite without DB env: **61 passed, 119 skipped**.
- `apps/web` TypeScript lint: passed.
- `packages/db` TypeScript build: passed.
- Fresh database had all 51 migrations applied; L1a-03 added no migration.

**Test operation note:** the DB suites truncate shared tables, so run them sequentially on the same disposable database. A parallel invocation caused expected deadlock/truncation failures; sequential reruns passed.

---

## 7. Known limitations

- The resolver is **not wired into any existing Paper/Annotation/Topic/Project/Retrieval/Activity/Task/File route**. That is L1a-04.
- No Library API or UI was added.
- `PRIVATE` is still not a functional product scope until L1a-04 access composition is complete.
- `TASK_PARTICIPANTS` remains unavailable; L1b Task Manager work has not started.
- Management actions authorize but do not perform mutations or emit audit events; those APIs are out of scope.
- Reference attach/remove authorization is not implemented because reference APIs are out of scope.
- Title/category editing is intentionally absent.
- No permission cache/bypass exists; every resolution reads PostgreSQL.
- The resolver returns `403` for a known readable resource when a management action is denied. Read/access/existence failures consistently return `404`.

---

## 8. Changed and new files

| Path | Change |
|---|---|
| `apps/web/lib/library-access.ts` | New authoritative resolver, pure policy, permissions matrix, error wrapper. |
| `apps/web/lib/library-access.test.ts` | New 13-test unit suite, including corrected `editTopics`/`changeAccessScope` cases. |
| `apps/web/lib/library-access.db.test.ts` | New 10-test real-PostgreSQL suite. |
| `apps/web/package.json` | Added `test:library-access-db` script. |
| `docs/architecture/RESEARCH_LIBRARY_L1A_03_IMPLEMENTATION_REPORT.md` | This report. |

No Prisma schema, migration, route, UI, extraction, Qdrant or Agent file was changed.

---

## 9. Git state

**Before L1a-03:** 154 `git status --short` entries.

**After L1a-03 (including this report):** 159 entries.

**Delta: +5**

- New modified tracked file (1): `apps/web/package.json`.
- New untracked files (4):
  - `apps/web/lib/library-access.ts`
  - `apps/web/lib/library-access.test.ts`
  - `apps/web/lib/library-access.db.test.ts`
  - `docs/architecture/RESEARCH_LIBRARY_L1A_03_IMPLEMENTATION_REPORT.md`

No unrelated path was deleted, renamed, reset, cleaned, stashed, rebased, staged, committed, pushed or discarded. Pre-existing work remains preserved.

---

## 10. Stop point

**L1a-03 is complete.** L1a-04 (access composition across existing saved-paper surfaces) has **not** started. No Library API/UI, `PRIVATE` functional exposure, `TASK_PARTICIPANTS`, Task Manager, Agent or Qdrant work was implemented.
