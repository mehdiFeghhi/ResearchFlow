# Research Library — L1a-11 Final Closure Audit and L1b Readiness

**Task:** L1a-11 only — final architectural, implementation, security, database, documentation and Git audit of L1a. No L1b implementation.
**Original L1a-11 status:** **CONDITIONAL PASS** — two non-critical governance items (§11).
**Status after L1a-11R:** **CONDITIONAL PASS** — L0-02C was confirmed as a genuine deviation; L1a-10 was classified POST-HOC VALIDATION (§12).
**Final status after L1a-11R.1 (2026-12-02):** **PASS — L1a is formally closed for the WORKSPACE-only release.** C-01 was resolved by Product Owner-authorized correction to exact L0-02C; C-02 was resolved by Product Owner acceptance of the POST-HOC VALIDATION. No Critical/High finding remains. PRIVATE and TASK_PARTICIPANTS remain unavailable; L1b has not started. See §13.
**Date:** 2026-12-02 (L1a-11R.1 final policy alignment added later the same day)
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `36815e151c3a442004412acfcfb5eb64dfa54458`
**Approved scope:** WORKSPACE approved; PRIVATE **BLOCKED**; TASK_PARTICIPANTS **BLOCKED / NOT IMPLEMENTED**.
**Supersedes nothing:** this report does not reopen the approved L0 decisions and does not start L1b.

---

## 1. Executive summary

The audit did not rely on prior PASS reports. It re-read the L0 decision gate, all L1a-01–L1a-09 implementation reports, the current Prisma schema and migrations, the resolver and composition services, the background authorization code, the API/UI surfaces, and the actual working tree. It then executed the full L1a database suite, the L1a security suite, 41 adversarial/browser tests, representative platform regressions, type checks, lint, a production build, migration-deploy checks, schema-drift checks and a new production-like backfill validation.

### What is verified

- L1a-01 through L1a-09 implementations exist and match their reports.
- **271 PostgreSQL tests passed** across L1a and representative regressions; **0 failed**.
- **41/41 Playwright Chromium tests passed** across L1a-05–L1a-09; **0 failed, 0 skipped**.
- Web unit/component suite: **1,031 passed, 192 skipped, 0 failed**.
- DB package: **61 passed, 119 skipped, 0 failed**; Core: **106 passed**; Storage: **2 passed**.
- Web and DB type checks, Core/Storage lint, and the production Next.js build passed.
- Fresh database: **all 54 migrations applied**; `prisma validate`, `migrate status` and `migrate diff` all clean (no schema drift).
- L1a-10 had **no prior report or evidence**. The audit independently ran the required production-like validation on a disposable 5,000-WorkspacePaper snapshot: dry run, apply, idempotent rerun, 0 missing/0 duplicates, all legacy content preserved, and a successful additive rollback rehearsal. See `RESEARCH_LIBRARY_L1A_10_BACKFILL_VALIDATION.md`.
- No Critical or High security finding remains. PRIVATE and TASK_PARTICIPANTS are not activated.

### What is not claimed

- PRIVATE is **not enabled** and is not release-approved.
- TASK_PARTICIPANTS is **not implemented** and remains fail-closed.
- Real S3/MinIO/Blob byte retrieval was **not** end-to-end exercised.
- Agent integration and Qdrant are outside L1a.
- L1a-10's evidence is a **synthetic production-like snapshot**, not a copy of production data.

### Why the status is conditional, not an unconditional PASS

Two non-critical items prevent an unconditional closure:

1. **L0-02C deviation.** The approved decision allows `OWNER`/`ADMIN` to change scope on an unowned `WORKSPACE` resource. The L1a-03 post-review resolver deliberately denies that action, and L1a-06/07 substitute owner-assignment governance. This is stricter, not a security weakening, but it is a documented deviation from an approved product decision and has not received explicit Product Owner acceptance.
2. **L1a-10 evidence provenance.** The stage had no report before this audit. The L1a-11 audit produced the missing validation and report; formal governance must accept that post-hoc evidence (or record the stage retroactively).

Neither condition is a Critical/High security defect, database integrity defect, or test failure. They are closure-governance conditions.

> **L1a-11R update (2026-12-02):** The exact approved L0-02C wording was re-read. It does contain an `OWNER`/`ADMIN` carve-out for unowned `WORKSPACE` resources, so the implementation is a genuine deviation (classification **B**), not a consistency success and not an accidental defect. The L1a-10 validation is confirmed as **POST-HOC VALIDATION** executed during the L1a-11 audit. Both conditions now have precise decision records in §12; neither is self-approved.

> **L1a-11R.1 resolution (2026-12-02):** The Product Owner authorized correction to exact L0-02C (C-01) and accepted the POST-HOC VALIDATION (C-02). The resolver was corrected, the authorization suite was expanded, and all verification passed. The conditions described above are historical; see §13 for the final PASS decision.

---

## 2. L1a traceability matrix

Status meanings: **PASS** = implementation, tests and evidence verified in the current tree; **PASS*** = verified with a documented non-critical condition.

| ID | Approved requirement | Implementation | Tests / verification | Evidence | Status |
|---|---|---|---|---|---|
| **L1a-01** | `LibraryResource`, Task/Project reference tables, enums, indexes, checks, composite tenant FKs, additive migration | `packages/db/prisma/schema.prisma`; `20261130150000_l1a01_library_resource_catalog` | `library-resource-migration.test.ts` (10 static); `library-resource.db.test.ts` (11 PostgreSQL) | Fresh and upgrade migration checks; schema-diff clean; L1a-01 report | **PASS** |
| **L1a-02** | Idempotent backfill; transactional resource creation on every save/upload; archive-state sync; owner snapshot rule | `packages/db/src/library-resources.ts`; `scripts/backfill-library-resources.ts`; paper upload/ingest/save/remove routes; `20261201120000_l1a02_library_resource_archive_consistency` | `library-resource-backfill.db.test.ts` (9); `library-resource-backfill-migration.test.ts` (2); route tests; L1a-11 5,000-row snapshot | L1a-02 report; L1a-10 report | **PASS** |
| **L1a-03** | Authoritative read/management resolver; WORKSPACE/PRIVATE; TASK fail-closed; 404 semantics; archived/Workspace rules | `apps/web/lib/library-access.ts` | `library-access.test.ts` (13 unit); `library-access.db.test.ts` (10 PostgreSQL) | L1a-03 report; L1a-11 rerun | **PASS** |
| **L1a-04** | Compose resolver across saved-paper Paper/Annotation/Topic/Project/Retrieval/Activity/Task/File surfaces; no client-only filtering | `paper-access.ts`, `library-dedup.ts`, `retrieval.ts`, `projects.ts`, `contributions.ts`, `research-outputs.ts`, `research-tasks.ts`, `discussions.ts`, `background/serialize.ts`, routes/pages | `library-access-composition.test.ts` (8); `library-access-composition.db.test.ts` (6); full web suite; representative DB regressions | L1a-04 report; L1a-09 remediation | **PASS** (background gaps remediated in L1a-09) |
| **L1a-05** | `/library` resource list with server-side filters/counts; `/library/[resourceId]` thin resolver; no second reader | `library-catalog.ts`; library page, detail, loading, error; messages | `library-catalog.test.ts` (6); `library-catalog.db.test.ts` (10); detail (2); page (6); error (1); messages (7); Playwright 21 | L1a-05 report; L1a-11 Playwright rerun | **PASS** |
| **L1a-06** | Ownership/metadata/scope management with audit and release gate | `library-resource-management.ts`; management API/UI; `20261201160000_l1a06_library_management_audit` | `library-resource-management.db.test.ts` (11); management API (7); management page (2); Playwright 6 | L1a-06 report; L1a-11R.1 correction and rerun | **PASS** (C-01 resolved; §13) |
| **L1a-07** | Reversible archive/restore; WorkspacePaper sync; read-only archived resource; no hard delete | `library-resource-management.ts`; remove/save routes; paper page/preview/button; `20261201170000_l1a07_library_lifecycle_audit` | `library-resource-lifecycle.db.test.ts` (9); management API (6); remove (2); save (3); Playwright 6 | L1a-07 report; L1a-11 rerun | **PASS** |
| **L1a-08** | Task/Project reference add/remove/list; append-only history; access-filtered views; no content copy; no private/TASK refs | `library-references.ts`; reference API/UI; task/project overviews; `20261201180000_l1a08_library_reference_audit` | `library-references.db.test.ts` (14); reference API (6); Playwright 5 | L1a-08 report; L1a-11 rerun | **PASS** |
| **L1a-09** | Security acceptance: adversarial tests, background authorization, archived mutation gate, no private/TASK exposure | Background guard; `paper-access.ts` mutation gate; route remediation; security tests | `library-security.db.test.ts` (8); `library-security.spec.ts` (3); 41-test combined Playwright run | L1a-09 report; L1a-11 independent rerun | **PASS** (WORKSPACE-only) |
| **L1a-10** | Production-like backfill, count reconciliation, rollback plan, release-gate plan | Existing backfill engine/migrations; no new product code | L1a-11 validation: 49 pre-L1a migrations, 5 L1a migrations, 5,000 WorkspacePapers, dry run, apply, idempotent rerun, rollback rehearsal | `RESEARCH_LIBRARY_L1A_10_BACKFILL_VALIDATION.md` (POST-HOC VALIDATION, accepted) | **PASS** (C-02 accepted; §13) |
| **L1a-11** | Final audit, traceability, architecture/security/DB/test/debt/Git/L1b assessment, closure report | This document; roadmap/assessment updates | Audit + suites above + L1a-11R.1 correction/verification | This document | **PASS** (L1a-11R.1, §13) |

No L1a-01–L1a-09 implementation gap was found. The only stage with missing evidence was L1a-10, now independently executed and recorded.

---

## 3. Architecture assessment

### 3.1 Paper identity and Workspace ownership boundaries

- `Paper` remains the global bibliographic identity; it is not made private by a Workspace resource.
- `LibraryResource` is the Workspace-owned catalog/access wrapper and is reachable only through `(workspaceId, paperId) → WorkspacePaper`.
- A Workspace cannot wrap a Paper it does not own: the composite FK `(workspaceId, paperId)` to `WorkspacePaper` proves ownership at the database boundary.
- `PRIVATE` protects Workspace-owned resource metadata, private bytes, annotations/comments/reading state/chat and derived content; it does not retract a globally public Paper copy.
- Foreign Workspaces have no `WorkspacePaper`, `LibraryResource` or private `PaperFile` row, so scoped queries return nothing.

### 3.2 LibraryResource ownership and visibility

- Ownership is explicit (`ownerId` nullable + immutable `ownerNameSnapshot`).
- `WORKSPACE`: any ACTIVE member of the owning Workspace.
- `PRIVATE`: owner only; `OWNER`/`ADMIN` get no override; null owner fails closed.
- `TASK_PARTICIPANTS`: always fail-closed in L1a.
- Ownership transfer requires an ACTIVE same-Workspace target; departure preserves attribution and revokes access through the membership check.
- No read-time owner inference from email, Paper authors, Workspace creator or role.

### 3.3 Workspace membership authorization

- The resolver loads `(workspaceId, userId)` and requires `status = ACTIVE`.
- Missing/inactive membership and deleted Workspace return the same `404`.
- Archived Workspace is readable per scope but every management action is denied.
- The route workspace id is server-resolved; no client-supplied role, owner, scope or Workspace status is trusted.

### 3.4 Resource lifecycle and archival semantics

- Archive is reversible retirement, not deletion.
- Archive/restore synchronize `LibraryResource.state` and `WorkspacePaper.state` in one transaction, with a version guard and audit row.
- Archived resources remain readable per scope; content mutations require an ACTIVE WORKSPACE resource through `canMutatePaperForUser`.
- Save no longer revives an archived resource; restore is the only revival path (409 `ARCHIVED_RESOURCE` otherwise).
- No hard delete, purge or destructive cascade is exposed by an L1a route.

### 3.5 Task and Project references

- Typed many-to-many tables; append-only soft removal; partial unique index for one active pair; unlimited historical intervals.
- Composite Workspace FKs to resource, Task/Project and Workspace.
- Reference rows never copy content, create a `DocumentVersion`, change ownership or grant access.
- Task reference authority: resource readable + Task creator, active assignee, or `OWNER`/`ADMIN`.
- Project reference authority: resource readable + any ACTIVE member (existing project curation rule).
- Archived resource/Task/Project/Workspace mutations are rejected.
- Project references never grant library access; `WorkspacePaper.projectId` remains a distinct home filing.

### 3.6 Annotation and content relationships

- Annotations, comments, labels, reading state, chat and analysis are gated by the Library read predicate plus their existing author/visibility rules.
- Mutation routes use `canMutatePaperForUser`, which requires a visible `WorkspacePaper`, an ACTIVE `LibraryResource` and `WORKSPACE` scope.
- Archived resources remain readable but cannot be mutated through these routes.
- Annotation sharing is a mutation and is gated accordingly.

### 3.7 Background-job authorization

- The worker validator re-checks Workspace ACTIVE/not deleted, creator membership for USER tasks, a visible `WorkspacePaper`, and an ACTIVE `WORKSPACE` catalog row before invoking a handler.
- Deferred `after()` snapshot/analysis callbacks re-check the requester's membership, Workspace, paper link and current scope.
- Both L1a-04 background gaps were remediated in L1a-09 and independently re-tested here, including an actual worker run after membership revocation.
- System-owned cron paths (digest, snapshot pruning) retain system behavior; pruning deletes only snapshots of papers no Workspace has saved.

### 3.8 File and download authorization

- The single PDF read path uses `canAccessPaperForUser` and workspace-owned storage; it never returns a storage URL or legacy public URL.
- Proxy/arXiv routes use the same read predicate.
- Upload/delete routes require `canMutatePaperForUser`.
- File responses are `Cache-Control: private, no-store`.
- Real S3/Blob byte retrieval was not end-to-end exercised; the application boundary and tests passed.

### 3.9 Database-level tenant isolation

- `LibraryResource` has a composite FK to `WorkspacePaper(workspaceId, paperId)` and a unique `(workspaceId, paperId)`.
- Reference tables have composite FKs to `LibraryResource`, `ResearchTask`/`Project` and `Workspace`.
- Direct cross-Workspace inserts are rejected by PostgreSQL, independent of the API.
- Append-only update triggers protect reference identity, creation attribution and removal attribution.

### 3.10 API and service-layer authorization composition

- The resolver is the single policy source; list surfaces use its query predicate, single-resource surfaces call the resolver.
- No production module outside `library-access.ts`, `library-catalog.ts`, `library-resource-management.ts` and the reference/service modules queries `LibraryResource` directly, except explicit composition predicates.
- Denial is `404`/empty; management denial for an already-readable resource is `403`.
- No permission cache exists; membership/scope/state are re-read per request.

### 3.11 Duplicated logic and architectural debt

One medium architectural-debt item was confirmed:

- The WORKSPACE-only release gate is expressed in several places:
  - `LIBRARY_RELEASE_SCOPES` (catalog/detail);
  - `ENABLED_LIBRARY_SCOPES` plus `scopeTransitionEnabled = false` (management);
  - inline `accessScope === "WORKSPACE"` checks in `canMutatePaperForUser`, references, task deliverables and background guards;
  - `libraryResourceReadScopeWhere`, which correctly implements the read policy including PRIVATE owner.
- For L1a this is safe: every non-catalog surface can expose a PRIVATE row only to its owner, and no path creates PRIVATE. It becomes a real risk when enabling TASK_PARTICIPANTS, because a missed gate could widen access or leak counts. It is a **B-level prerequisite for L1b**, not a current security defect.

### 3.12 Product decisions respected

- Paper-backed only in L1; no non-paper resource or second document pipeline.
- `LibraryResourceTopic` not added; `WorkspacePaperTopic` reused.
- `WorkspacePaper.projectId` not migrated or unified.
- Hard delete/purge not implemented.
- PRIVATE not activated.
- TASK_PARTICIPANTS not implemented.
- Task Manager representation not added in L1a.
- One documented deviation remains: L0-02C unowned `WORKSPACE` scope change is denied to `OWNER`/`ADMIN` (§11).

---

## 4. Security closure assessment

The L1a-09 acceptance was re-evaluated against the current code, not just its report. The adversarial suites were rerun against a fresh disposable database and a fresh Playwright run.

### 4.1 Security invariants

| ID | Invariant | Result | Current evidence |
|---|---|---|---|
| SI-01 | ACTIVE membership required; no cross-Workspace read | **PASS** | Resolver DB tests; revocation test; cross-Workspace 404 tests |
| SI-02 | Server-side scope; no client override | **PASS** | Resolver ignores client role/scope; policy tests |
| SI-03 | PRIVATE owner-only, no admin override | **PASS** | Resolver/management/reference DB tests; admin 404 |
| SI-04 | TASK_PARTICIPANTS unavailable in L1a | **PASS** | Resolver always 404; management/reference 404; Playwright denial |
| SI-05 | L1b eligible set | **N/A — L1b not started** | Documented in L1b readiness |
| SI-06 | Request-time evaluation; no stale cache | **PASS** | No permission cache; revocation tests |
| SI-07 | Last reference does not change stored scope | **PASS (structural)** | Reference removal is soft; no auto scope transition; L1b must test TASK fallback |
| SI-08 | Every saved-paper surface composes the resolver | **PASS** | Composition tests; route inventory; representative regressions |
| SI-09 | Denial is 404/empty; no existence oracle | **PASS** | Cross-ID, non-member, PRIVATE/TASK and catalog/facet tests |
| SI-10 | References never copy content/create DocumentVersion or grant access | **PASS** | Reference DB tests; no Document writes |
| SI-11 | Archived Workspace/resource read-only; archive never deletes | **PASS** | Lifecycle DB tests; archived mutation browser matrix; content preservation |
| SI-12 | PRIVATE cannot receive new Task/Project references | **PASS** | Reference service rejects non-WORKSPACE; DB test |
| SI-13 | No Qdrant/Agent/cache bypass | **PASS (out of scope)** | No Qdrant/Agent in L1a; no permission cache |
| SI-14 | D-26 retention; no purge/hard delete | **PASS** | No hard-delete route; archive preserves content |
| SI-15 | Immutable attribution snapshots | **PASS** | Schema snapshots; D-11 owner/user deletion test; append-only triggers |

### 4.2 Access-composition acceptance (AC-01–AC-17)

| Area | Result | Evidence |
|---|---|---|
| AC-01/02 PRIVATE owner vs non-owner list/search/open | PASS | Catalog/gate tests; browser denial tests |
| AC-03 OWNER/ADMIN cannot read PRIVATE | PASS | Resolver/management DB tests |
| AC-04 cross-Workspace/non-member | PASS | 404 tests, direct DB substitution rejected |
| AC-05 PRIVATE through paper/file/annotation/comment/label/reading/chat/analyze | PASS | Composition and route tests; no metadata leak |
| AC-06 PRIVATE in Topics | PASS | Topic list filtered by readable paper ids |
| AC-07 PRIVATE in Projects/retrieval | PASS | Project counts/refs and retrieval filtered |
| AC-08 retrieval chunks/snippets | PASS | Retrieval candidate filtering tests |
| AC-09 activity/contribution/notification | PASS | Activity/contribution filters; no resource-linked notification feed |
| AC-10 save/remove/upload bypass | PASS | Route composition; archived save 409 |
| AC-11 WORKSPACE readable by active member | PASS | Catalog/resolver tests |
| AC-12 archived resource read-only | PASS | Lifecycle tests; archived mutation matrix |
| AC-13 archived Workspace read-only | PASS | Resolver/API tests |
| AC-14/15 scope transitions | **Not product-enabled** | No legal transition in L1a; API rejects PRIVATE/TASK and WORKSPACE no-change |
| AC-16 suggestions/autocomplete/counts | PASS | No suggestions; counts/facets scoped |
| AC-17 feature gate | PASS | WORKSPACE-only release boundary |

### 4.3 Adversarial findings

- No Critical or High finding remains.
- The three High findings from L1a-09 (deferred callback authorization, worker scope re-check, archived mutation routes) were verified remediated in the current tree and by rerun tests.
- The two Medium L1a-09 findings (embedding enqueue on archived resource; reference overview missing membership check) remain remediated.
- Residual items are documented in §7 and §8.

### 4.4 Blocked scopes

- **PRIVATE: BLOCKED.** No creation/transition path; catalog excludes it; non-owner denied everywhere; owner-only resolver path exists but no product surface activates it.
- **TASK_PARTICIPANTS: BLOCKED / NOT IMPLEMENTED.** Resolver fails closed; management/reference APIs reject; no Task Manager model; no participant resolution.

---

## 5. Database and migration assessment

### 5.1 L1a migrations

| Migration | Change | Destructive? |
|---|---|---|
| `20261130150000_l1a01_library_resource_catalog` | New enums, `LibraryResource`, `LibraryResourceTask`, `LibraryResourceProject`, indexes, checks, composite FKs, append-only triggers | Additive only |
| `20261201120000_l1a02_library_resource_archive_consistency` | Relaxes archive check to allow historical `ARCHIVED` with `archivedAt = NULL` | Constraint replacement only |
| `20261201160000_l1a06_library_management_audit` | Adds two audit enum values | Additive only |
| `20261201170000_l1a07_library_lifecycle_audit` | Adds two audit enum values | Additive only |
| `20261201180000_l1a08_library_reference_audit` | Adds two audit enum values | Additive only |

L1a-03, L1a-04, L1a-05 and L1a-09 correctly added no migration.

### 5.2 Schema consistency

- `prisma validate`: passed.
- Fresh database: all **54 migrations** applied successfully.
- `prisma migrate status`: schema up to date.
- `prisma migrate diff --from-url … --to-schema-datamodel … --exit-code`: **No difference detected**.
- No L1a migration touches `Document`, `DocumentVersion`, `PaperFile`, `PaperFileExtract`, extraction, Qdrant or Agent tables.
- No `LibraryDocument`, `LibraryFile` or `LibraryResourceTopic` table exists.

### 5.3 Constraints and integrity

- Unique `(workspaceId, paperId)` on `LibraryResource`.
- Composite FK to `WorkspacePaper(workspaceId, paperId)`.
- Composite FKs for Task/Project/Workspace references.
- Partial unique active-pair indexes with historical rows retained.
- Non-blank title/owner/actor snapshot checks.
- Archive-state check; `ACTIVE` cannot carry `archivedAt`.
- Append-only update triggers for reference identity/removal attribution.
- Direct cross-tenant inserts rejected by PostgreSQL (tested).

No schema change is required to close L1a. Optional hardening: a database-level cross-table state constraint between `LibraryResource.state` and `WorkspacePaper.state` does not exist; application transactions keep them synchronized. This is acceptable for L1a but should be reconsidered if more write paths are added.

### 5.4 Backfill and rollback

L1a-10 was missing; the audit executed it. Summary (full detail in `RESEARCH_LIBRARY_L1A_10_BACKFILL_VALIDATION.md`):

- 49 pre-L1a migrations + 5 L1a migrations applied to a synthetic 5,000-WorkspacePaper snapshot.
- Dry run: 5,000 missing, 0 created, 0 writes.
- Apply: 5,000 created, 0 missing after, 0 duplicates, 0 state mismatches, 0 conflicts.
- Rerun: 0 created, 5,000 already present.
- All legacy content counts unchanged (Papers, WorkspacePapers, files, documents, versions, annotations, comments, reading states).
- Rollback rehearsal dropped only the three L1a tables/functions/enums; legacy counts remained identical; 0 L1a tables/enums remained.
- Release gates remain WORKSPACE-only.

**Remaining schema changes for L1a:** none.
**Remaining schema changes for L1b:** a `TaskManager` representation and its indexes/constraints (see §9).

---

## 6. Test and quality results

All commands were run in this audit. DB suites were run sequentially against disposable PostgreSQL databases; Playwright ran against a disposable database and a locally started Next.js dev server.

### 6.1 Unit / component / package suites

| Suite | Result |
|---|---|
| `apps/web` Vitest | **120 files passed, 21 skipped; 1,031 tests passed, 192 skipped; 0 failed** |
| `packages/db` Vitest (no DB env) | **12 files passed, 10 skipped; 61 passed, 119 skipped; 0 failed** |
| `packages/core` Vitest | **14 files passed; 106 passed; 0 failed** |
| `packages/storage` Vitest | **2 files passed; 2 passed; 0 failed** |
| Web TypeScript lint (`tsc --noEmit`) | **PASS** |
| DB TypeScript build (`tsc --noEmit`) | **PASS** |
| Core / Storage TypeScript lint | **PASS** |
| Next.js production build | **PASS** |

### 6.2 L1a PostgreSQL suites

Run against `paper_viewer_l1a11_test` after a fresh 54-migration deploy:

| Suite | Tests |
|---|---|
| L1a-01 `library-resource.db.test.ts` | **11/11** |
| L1a-02 `library-resource-backfill.db.test.ts` | **9/9** |
| L1a-03 `library-access.db.test.ts` | **10/10** |
| L1a-04 `library-access-composition.db.test.ts` | **6/6** |
| L1a-05 `library-catalog.db.test.ts` | **10/10** |
| L1a-06 `library-resource-management.db.test.ts` | **11/11** |
| L1a-07 `library-resource-lifecycle.db.test.ts` | **9/9** |
| L1a-08 `library-references.db.test.ts` | **14/14** |
| L1a-09 `library-security.db.test.ts` | **8/8** |
| **L1a total** | **88/88** |

Static migration tests (`library-resource-migration` 10, `library-resource-backfill-migration` 2) passed in the DB package run.

### 6.3 Representative platform regressions (PostgreSQL)

| Suite | Tests |
|---|---|
| T3-1 `document-tenancy.db.test.ts` | 12/12 |
| Projects `projects.db.test.ts` | 9/9 |
| Retrieval `retrieval.db.test.ts` | 13/13 |
| Research outputs `research-outputs.db.test.ts` | 7/7 |
| Research outputs permissions | 10/10 |
| Discussions | 7/7 |
| Research tasks | 10/10 |
| Task activity | 7/7 |
| Task deliverables | 6/6 |
| Task departure | 4/4 |
| Task dependencies | 6/6 |
| Task progress | 7/7 |
| Annotation visibility | 6/6 |
| Visibility enforcement | 10/10 |
| Paper topics | 8/8 |
| Topic graph | 29/29 |
| Topic hierarchy | 17/17 |
| Topic backfill | 15/15 |
| **Regression total** | **183/183** |

**Combined PostgreSQL total: 271 passed, 0 failed.**

### 6.4 Browser / adversarial suites

| Spec | Tests |
|---|---|
| `library-l1a05.spec.ts` | 21/21 |
| `library-management.spec.ts` | 6/6 |
| `library-lifecycle.spec.ts` | 6/6 |
| `library-references.spec.ts` | 5/5 |
| `library-security.spec.ts` | 3/3 |
| **Combined** | **41/41 passed, 0 failed, 0 skipped, 0 not run** |

Browser: Playwright 1.61.0, Chromium 155, Desktop Chrome, headless, `zh-CN`; Next.js 15.5.19 dev; disposable PostgreSQL `paper_viewer_l1a11_e2e` with 54 migrations.

Legacy Library e2e specs outside the L1a acceptance set (for example `tests/library-filters.spec.ts`, which creates `WorkspacePaper` rows directly without `LibraryResource`) are known to be outdated; L1a-05 recorded 2 passed / 5 failed for that fixture reason. They were not rerun here and are tracked as test-fixture debt (TD-15), not as L1a acceptance failures. The five L1a specs above are self-contained.

### 6.5 Migration / quality checks

| Check | Result |
|---|---|
| Fresh `prisma migrate deploy` | 54/54 applied |
| `prisma validate` | PASS |
| `prisma migrate status` | Up to date |
| `prisma migrate diff` | No difference detected |
| `git diff --check` | PASS |
| Secret / generated-artifact scan of untracked files | No secrets or build artifacts found |

No test was skipped, suppressed or weakened to obtain a PASS. The 192 web and 119 DB skips are the repository's pre-existing DB-gated suites without an explicit disposable-database environment; the relevant L1a and regression DB suites were run separately and are counted above.

---

## 7. Remaining technical debt

Categories: **A** = must fix before L1a closure; **B** = must fix before L1b implementation; **C** = acceptable limitation; **D** = deferred product capability.

| ID | Category | Severity | Item | Impact | Resolution phase |
|---|---|---|---|---|---|
| TD-01 | Resolved | Medium | L0-02C deviation confirmed by L1a-11R against the exact approved wording: unowned `WORKSPACE` scope change was denied to `OWNER`/`ADMIN` | **RESOLVED in L1a-11R.1:** Product Owner authorized correction; resolver now matches exact L0-02C. Owned resources remain owner-only; no PRIVATE/TASK activation | Closed — §13 |
| TD-02 | Resolved | Low | L1a-10 had no prior report; evidence produced by L1a-11 and classified POST-HOC VALIDATION | **RESOLVED in L1a-11R.1:** Product Owner accepted the post-hoc validation; actual dates and synthetic limitation preserved | Closed — §13 |
| TD-03 | B | Medium | WORKSPACE-only scope gate duplicated across catalog, management, mutations, references, task deliverables and background guards | A missed gate can widen access or leak counts when another scope is enabled | L1b prerequisite: central shared enabled-scope policy |
| TD-04 | B | High (for L1b) | No `TaskManager` model, assignment/removal authorization, UI or membership-disable handling | `TASK_PARTICIPANTS` cannot be activated | L1b schema/migration + service + tests |
| TD-05 | B | High (for L1b) | Resolver always fails `TASK_PARTICIPANTS`; no creator ∪ assignee ∪ manager union, no request-time revocation | TASK scope unusable | L1b resolver + RT-01–RT-16 |
| TD-06 | B | High (for L1b) | Background worker/deferred guards hard-gate WORKSPACE | TASK-scoped background work cannot be safely authorized | L1b background authorization |
| TD-07 | B | High (for L1b) | Reference service rejects non-WORKSPACE; no TASK access-granting reference semantics or last-reference fallback | TASK grant/revoke path absent | L1b reference semantics |
| TD-08 | B | Medium | No runtime feature flag; release boundary is code-level | Safe for L1a; L1b needs an explicit activation gate | L1b |
| TD-09 | C | Low | Cross-table `LibraryResource.state` / `WorkspacePaper.state` consistency is application-enforced, not a DB constraint | Manual DB divergence could allow an inconsistent mutation path; normal routes are transactional | L1a acceptable; revisit L1b/DB hardening |
| TD-10 | C | Low | Real S3/MinIO/Blob byte retrieval not end-to-end tested | Storage integration is not claimed verified | Pre-production environment test |
| TD-11 | C | Low | Backfilled archived rows have `archivedAt = NULL` | Archive date unavailable for historical rows | Accepted L1a limitation |
| TD-12 | C | Low | Catalog facet/author scans capped at 2,000; offset pagination; reference lists capped at 200 | Counts may be lower bounds at scale; page drift on concurrent inserts | L1.5 / later |
| TD-13 | C | Low | Archived reader is a read-only preview; annotations/comments are retained but not mounted; download uses the mutation gate | UX/product nuance, not a security defect | Product decision |
| TD-14 | C | Low | Chromium-only Playwright; no Firefox/WebKit/real device | Browser coverage limitation | Later E2E expansion |
| TD-15 | C | Low | Streamed denial pages return a soft 404; NUL byte in search hits the error boundary; global header overflows at 640/768; legacy Library e2e fixtures create `WorkspacePaper` without `LibraryResource` | Robustness/UX/test-fixture follow-ups outside L1a security; the L1a acceptance specs are self-contained | Update/retire legacy specs before L1b |
| TD-16 | C | Low | The paper page's `hasStoredPdf` badge considers `Paper.files` globally, so another Workspace's `PaperFile` can make the badge true for the same global Paper; byte access remains `ownerWorkspaceId`-filtered | No private bytes exposed; minor cross-tenant metadata nuance and possible unnecessary/missing snapshot decision | Optional hardening: filter the page projection by `ownerWorkspaceId` |
| TD-17 | D | — | Non-paper resources/categories, LibraryResourceTopic, covers, full-text/hierarchy retrieval, citations, Qdrant/embeddings, Agent tools/memory, hard delete/purge, cross-Workspace sharing, multiple Task Managers (unless product decides) | Not part of L1a | L2+ / separate approvals |

No debt item is a current Critical/High security defect. TD-04–TD-07 are High **for L1b** only if L1b attempted activation without them; L1b is not started.

---

## 8. Accepted risks and explicit limitations

The following are preserved exactly as approved/recorded; this report does not silently expand L1a:

- **PRIVATE is not enabled.** It is excluded from the catalog, denied for non-owners, and has no creation/transition path. It is not release-approved.
- **TASK_PARTICIPANTS is not implemented.** The resolver fails closed; no Task Manager or participant resolution exists.
- **Real S3/Blob integration is not claimed as verified.** Application authorization and route composition were tested; real object-store byte retrieval was not.
- **Agent integration is outside L1a.** No Library tools, memory writes or Agent calls were added.
- **Qdrant integration is outside L1a.** No Qdrant payload, embedding, retrieval or collection work was added.
- **No non-paper resources, no second document/PDF pipeline, no cover pipeline.**
- **No hard delete, purge, legal erasure or Workspace deletion.**
- **No cross-Workspace sharing or public Library links.**
- **No automatic ownership transfer** on departure; attribution is preserved.
- **No permission cache**; authorization is re-read per request.
- **No runtime activation toggle** for scopes; the release boundary is code-level.
- **Browser coverage is Chromium-only.**
- **The paper page's PDF badge may consider another Workspace's `PaperFile` row for the same global Paper.** The byte routes remain workspace-owned; this is a minor metadata/presentation nuance, not a byte leak.
- **L1a-10 used a synthetic production-like snapshot,** not an actual production data copy.

---

## 9. L1b readiness assessment

L1b scope is taken from the approved L0 gate §13.4 and the assessment §13. This audit did not assume additional scope.

### 9.1 Prerequisite matrix

| Prerequisite | Current state | Classification | Dependency / note |
|---|---|---|---|
| L1a closure (WORKSPACE-only) | Technically complete; conditional governance items TD-01/TD-02 | **Ready after prerequisite work** | Formal acceptance of §11 conditions |
| L1a schema/migrations | 54 migrations, no drift, backfill validated | **Technically ready** | — |
| L1a resolver and composition | WORKSPACE/PRIVATE behavior implemented; TASK fail-closed | **Technically ready for L1a** | TASK branch intentionally absent |
| P4 ResearchTask / TaskAssignment / TaskActivity | Implemented in working tree, uncommitted | **Ready after prerequisite work** | Commit/review platform base |
| T2 Project / T3-1 document tenancy | Implemented in working tree, uncommitted | **Ready after prerequisite work** | Commit/review platform base |
| `TaskManager` representation | Absent | **Not ready** | New model/migration; one active manager partial unique index |
| Manager assignment/removal authorization + UI | Absent | **Not ready** | Service/API/UI + audit + membership-disable handling |
| TASK_PARTICIPANTS resolver branch | Always `404` | **Not ready** | Creator ∪ current active assignees ∪ Task Manager; union across tasks; request-time |
| Central enabled-scope policy | Duplicated WORKSPACE gates | **Not ready** | TD-03; must precede TASK activation |
| Catalog/list/count/facet/reference/retrieval/activity composition for TASK | WORKSPACE-only | **Not ready** | Every surface must compose the new scope |
| TASK access-granting reference add/remove | Rejected as non-WORKSPACE | **Not ready** | Owner/authorized editor + task edit authority; audit; at least one active Task ref to enter scope |
| Last-reference owner-only fallback with stored TASK scope | No runtime TASK scope | **Not ready** | Preserve stored scope; no auto PRIVATE transition |
| Background/deferred TASK authorization | Hard-gated to WORKSPACE | **Not ready** | Re-check creator/assignee/manager, task active/archive, reference, membership |
| Request-time revocation tests RT-01–RT-16 | Absent | **Not ready** | Mandatory L1b security suite |
| Audit actions for manager changes | Absent | **Ready after prerequisite work** | Add additive audit values |
| Scope transition UI/API for TASK | Disabled; no legal transition | **Ready after prerequisite work** | Enable TASK only; keep PRIVATE blocked |
| Multiple Task Managers | Single-manager default approved with Product Owner option | **Requires a product decision** | Do not assume multiple managers |
| Real S3/Blob verification | Not tested | **Not ready for production storage claims** | Independent of L1b |
| Agent/Qdrant | Out of scope | **Not ready / out of scope** | Separate phases |

### 9.2 Dependency analysis

L1b depends on:

1. Formal L1a closure (TD-01/TD-02).
2. The existing P4 Task model, T2 Project model and T3-1 tenancy (present but uncommitted).
3. A new `TaskManager` representation and membership lifecycle.
4. A shared enabled-scope policy replacing duplicated WORKSPACE gates.
5. Task-participant resolution in the resolver and every list/count/facet/reference/activity surface.
6. Execution-time background authorization for task-scoped resources.
7. Access-granting reference semantics and last-reference fallback.
8. RT-01–RT-16 and adversarial browser tests.
9. Audit coverage for manager changes and scope activation.

L1b does **not** depend on Qdrant, embeddings, Agent tools, non-paper resources or PRIVATE activation.

### 9.3 Architecture risks

- **Access widening by reference:** adding a Task reference to a `TASK_PARTICIPANTS` resource widens access. It must require the resource owner/authorized editor **and** task edit authority, and must be audited.
- **Stale manager/assignee grants:** membership disable/removal, reassignment, manager change, task archive, and reference removal must revoke at request time. The existing membership-disable trigger closes task assignments but has no TaskManager equivalent.
- **Last-reference fallback:** removing the last reference must leave stored `TASK_PARTICIPANTS` unchanged and fall back to owner-only; no automatic PRIVATE transition.
- **Missed surface:** enabling TASK while any catalog/list/count/retrieval/activity/reference surface still hard-gates WORKSPACE will either hide valid resources or, worse, leak them if a gate is removed inconsistently.
- **Background work:** worker/deferred guards currently require WORKSPACE; TASK needs a participant-aware execution-time check or it must keep failing closed.
- **Cross-Workspace substitution:** composite FKs and workspace-qualified lookups must be preserved for TaskManager and references.
- **Manager cardinality:** a single active manager per Task should be enforced by a partial unique index unless the Product Owner explicitly approves multiple managers.
- **UI-only hiding:** all new Task Manager/scope controls must be backed by server authorization.

### 9.4 Required schema changes

Minimum L1b schema work:

- `TaskManager` (or equivalent) with:
  - `workspaceId`, `taskId`;
  - manager identity and name snapshot;
  - assigned/removed actor identity and name snapshots;
  - `assignedAt`, `removedAt`;
  - composite FKs to `Workspace`, `ResearchTask(workspaceId, id)`, `User`/`WorkspaceMembership`;
  - partial unique index on `(workspaceId, taskId) WHERE removedAt IS NULL` for one active manager;
  - indexes for task/manager history.
- Additive audit actions for manager assignment/removal (and any new TASK scope activation event).
- No change to `LibraryResource`/reference tables is strictly required, but an index supporting TASK participant resolution by task/manager may be added after query review.
- No PRIVATE schema change; PRIVATE remains blocked.

### 9.5 Security prerequisites

- Implement and test RT-01–RT-16 exactly as approved:
  - creator, current assignee, manager allowed;
  - reviewer/approver, project member, role-only OWNER/ADMIN denied;
  - reassignment/manager change revokes old principal at commit;
  - membership removal/disable revokes immediately;
  - task archive/restore and reference removal/restore behave correctly;
  - last reference falls back to owner-only with stored scope preserved;
  - multiple qualifying tasks union access;
  - cross-Workspace ids return 404;
  - no stale cache/derived-index grant.
- Apply TASK scope to every list/count/facet/search/reference/retrieval/activity/file/content surface.
- Add TASK-aware background/deferred authorization.
- Keep PRIVATE blocked until a separate PRIVATE security run is approved.
- Add an explicit activation gate/feature flag for TASK.

### 9.6 Integration risks

- Task Manager changes must interact with the existing membership-disable trigger and task-assignment lifecycle.
- Reference add/remove must remain append-only and audited.
- Task archive/restore must not silently grant/revoke beyond the approved rules.
- Project references must remain non-granting.
- The Library catalog's WORKSPACE-only release gate must be replaced by the shared policy, not bypassed.
- P4/P5/T2/T3 work is currently uncommitted; L1b should not build on an unreviewed or uncommitted baseline.
- Real storage integration remains unverified; do not expand L1b testing claims to object storage.

### 9.7 Recommended implementation order

1. Obtain formal L1a closure acceptance (§11) and commit/review the platform baseline.
2. Introduce one shared enabled-scope policy; preserve WORKSPACE-only behavior and add tests.
3. Add `TaskManager` schema/migration, audit actions, membership-disable handling and unit/DB tests.
4. Extend the pure resolver with TASK participant rules; keep the feature gate off and test denied paths first.
5. Implement TASK access-granting reference add/remove and last-reference fallback.
6. Compose TASK into catalog/list/count/facet/reference/retrieval/activity/file surfaces.
7. Add TASK-aware background/deferred authorization.
8. Run RT-01–RT-16 plus adversarial Playwright with TASK enabled only in a disposable/staging environment.
9. Obtain security/product sign-off; enable TASK behind an explicit release gate.
10. Keep PRIVATE blocked unless a separate PRIVATE activation decision and security run are approved.

### 9.8 Explicitly out of scope for L1b

- PRIVATE activation or release approval.
- Non-paper resources and non-PAPER categories.
- `LibraryResourceTopic` / Topic migration.
- First-page covers.
- Full-text/hierarchy-aware retrieval and citations.
- Qdrant, embeddings and Agent tools/memory.
- Hard delete, purge, legal erasure, Workspace deletion.
- Cross-Workspace sharing or public links.
- Real S3/Blob verification (separate environment task).
- Multiple Task Managers unless the Product Owner explicitly decides so.

### 9.9 Readiness classification

| Area | Classification |
|---|---|
| L1a WORKSPACE-only capability | **Technically ready** (conditional governance closure) |
| L1b Task Manager schema/service/UI | **Not ready** |
| L1b TASK resolver/composition | **Not ready** |
| L1b background authorization | **Not ready** |
| L1b reference grant/revoke semantics | **Not ready** |
| L1b security test suite | **Not ready** |
| L1b platform dependencies (P4/T2/T3-1) | **Ready after prerequisite work** (commit/review) |
| Multiple Task Managers | **Requires a product decision** |
| PRIVATE activation | **Not ready / blocked** (separate decision) |
| Real S3/Blob | **Not ready for a verification claim** |
| Agent/Qdrant | **Out of scope / not ready** |

**Overall L1b:** **NOT READY.** It becomes “ready after prerequisite work” only after L1a formal closure, the shared scope policy, TaskManager schema/service, resolver/composition, background authorization, reference semantics and RT-01–RT-16 are implemented and verified.

---

## 10. Git delivery assessment

### 10.1 Branch and HEAD

- Branch: `feat/llm-api-key-encryption`
- HEAD: `36815e151c3a442004412acfcfb5eb64dfa54458` (`docs: rewrite README for ResearchFlow platform`)
- Upstream: `origin/feat/llm-api-key-encryption`
- No staged changes (`git diff --cached` empty).

### 10.2 Working-tree state

At audit time (before adding this report):

- **88 modified tracked files**
- **153 untracked files/directories** (241 status entries)
- **0 deleted files**
- `git diff --check`: **PASS**

This matches the L1a-09 “after” count of 241, confirming no L1a-10/11 implementation had been added to the tree. After adding the two new closure reports, the count is 243 (88 modified, 155 untracked); there are still no staged changes and `git diff --check` remains clean.

### 10.3 Change categorization

**L1a-owned/new (examples):**

- `packages/db/prisma/migrations/20261130150000_l1a01_*`, `20261201120000_l1a02_*`, `20261201160000_l1a06_*`, `20261201170000_l1a07_*`, `20261201180000_l1a08_*`
- `packages/db/src/library-resources.ts`, `scripts/backfill-library-resources.ts`, `tests/library-resource*`
- `apps/web/lib/library-access.ts`, `library-catalog.ts`, `library-resource-management.ts`, `library-references.ts`, their tests, `library-security.db.test.ts`
- `apps/web/app/(dashboard)/library/*`, `apps/web/app/api/w/[workspaceId]/library/*`
- `apps/web/components/library-resource-settings.tsx`, `library-reference-manager.tsx`, `library-reference-overview.tsx`
- `apps/web/tests/library-*.spec.ts`
- L1a docs (`RESEARCH_LIBRARY_L1A_01..11`, L0 gate, architecture assessment)

**L1a-related modifications to tracked files (some mixed):**

- Paper/content routes and pages: upload, ingest, save, remove, file, proxy/arXiv, download, analyze, chat, annotations, comments, labels, reading state, share; library, paper, topics, today, conferences, researchers, projects, reports, tasks pages.
- `apps/web/lib/paper-access.ts`, `library-dedup.ts`, `background/workspace-guard.ts`, `background/serialize.ts`, `projects.ts`, `research-tasks.ts`, `research-outputs.ts`, `discussions.ts`, `retrieval.ts`, `contributions.ts`.
- `apps/web/messages/en.json`, `zh.json`; `apps/web/package.json`; `vitest.config.ts`; `packages/db/package.json`; `packages/db/prisma/schema.prisma`.

**Unrelated concurrent work (must be preserved):**

- P4/P5 task, output, discussion and permission migrations/reports.
- T2-2 Projects and T3-1 document tenancy migrations/reports.
- Solidtime reuse/integration assessment.
- General architecture audits, phase closure reports and other documentation.
- Other application changes already present before L1a.

**Mixed files that cannot be committed as whole-file L1a changes:**

- `packages/db/prisma/schema.prisma` contains P4/P5/T2/T3 and L1a models; L1a FKs reference `ResearchTask` and `Project`.
- `packages/db/package.json`, `apps/web/package.json`, `apps/web/messages/en.json`, `apps/web/messages/zh.json` contain scripts/keys for multiple features.
- `apps/web/app/(dashboard)/papers/[paperId]/page.tsx`, paper/content routes, library pages and docs contain both L1a and other-feature changes.

### 10.4 Generated files, secrets and artifacts

- `.env` is gitignored and **not tracked**; only `.env.example` is tracked.
- No `.next`, coverage, `test-results`, `playwright-report`, logs, database dumps, keys, screenshots or recordings were found among untracked files.
- No real secret was found in untracked source/docs.
- Migration `.sql` files are expected source, not accidental artifacts.

### 10.5 Migration and documentation review

- All five L1a migrations are additive or constraint-replacement only.
- No destructive migration or data rewrite.
- L1a docs were reviewed for contradictions; the L1a-04/07/08 reports already carry L1a-09 remediation notes. This audit added the missing L1a-05 note and the L1a-10/11 closure records.
- The architecture assessment and L0 gate received status updates, not retroactive changes to approved decisions.

### 10.6 Revised commit plan — L1a-11R (no commit performed)

**No commit, push, reset, clean, stash, rebase, checkout, discard or staging was performed.** The working tree is preserved exactly. Current state: **243 entries — 88 modified, 155 untracked, 0 staged, 0 deleted**; `git diff --check` is clean.

#### Facts verified

- **README:** not modified in the working tree. The README rewrite is already committed at HEAD.
- **Solidtime:** present only as untracked `docs/architecture/SOLIDTIME_REUSE_AND_INTEGRATION_ASSESSMENT.md`; unrelated to L1a.
- **P4/P5:** task, output, discussion and permission code/migrations/reports are uncommitted.
- **T2/T3:** Projects and document-tenancy code/migrations/reports are uncommitted.
- **Unrelated documentation:** numerous P3/P4/P5/phase-closure/Qdrant/Agent/Solidtime docs are untracked or modified.
- **L1a:** 63 L1a-specific untracked paths are identifiable (five migrations, backfill engine/script, DB tests, resolver/catalog/management/reference services, UI, API routes, Playwright specs, L1a reports/L0/assessment). L1a also modifies tracked paper/content surfaces for access composition.
- **No accidental inclusion:** the L1a-specific untracked set contains no README, Solidtime, P4/P5 report, T2/T3 report, Qdrant/Agent document or unrelated architecture audit. Those remain separate entries and must be excluded from L1a staging. The only cross-feature paths are the inseparable files listed below.
- **No generated artifacts or secrets** were found in the L1a untracked set.

#### Inseparable changes (cannot be cleanly assigned to L1a alone)

1. `packages/db/prisma/schema.prisma` — contains P4/P5/T2/T3 models and L1a models; L1a has composite FKs to `ResearchTask` and `Project`. L1a cannot compile/migrate without the platform models.
2. `packages/db/package.json` and `apps/web/package.json` — shared exports/scripts for topics, tasks, projects and Library.
3. `apps/web/messages/en.json`, `apps/web/messages/zh.json`, `apps/web/app/messages.test.ts` — shared translation keys for P4/P5 and L1a.
4. `apps/web/app/(dashboard)/papers/[paperId]/page.tsx` — L1a archive/preview/authorization changes are intertwined with existing paper-workspace changes.
5. Paper/content routes (annotations, comments, files, topics, project, analyze, chat, labels, reading-state, download, proxy/arXiv) — L1a composition calls are applied on top of existing handlers.
6. Platform service files created by P4/P5/T2 and then modified by L1a composition (`projects.ts`, `research-tasks.ts`, `research-outputs.ts`, `discussions.ts`, `retrieval.ts`, `contributions.ts`, `background/activities.ts`) — the L1a filtering hunks depend on the platform base versions.

Because of these inseparable files, an L1a-only whole-file commit is **not** safe today. Hunk-level staging is required, or the platform+L1a work must be committed as one accurately labelled integrated change.

#### Revised sequence

1. **Freeze and review all 243 entries.** Do not stage anything yet.
2. **Commit the platform baseline first (not L1a):** P4/P5/T2/T3 code, migrations, tests and their reports, plus the platform-only hunks of `schema.prisma`, package files and messages. Exclude L1a files, L1a schema hunks, L1a message keys and L1a docs. Verify the platform baseline builds/tests.
3. **L1a-01/02 commit:** L1a schema hunks, the five L1a migrations, `packages/db/src/library-resources.ts`, backfill script, L1a DB/migration tests, and the transactional creation/state-sync hunks in upload/ingest/save/remove.
4. **L1a-03/04 commit:** `library-access.ts`, `paper-access.ts`, `library-dedup.ts`, composition services/routes/pages, background serialization/guard hunks, and composition tests.
5. **L1a-05/06/07/08 commit:** catalog service/UI, management service/API/UI, lifecycle, references, L1a Playwright specs, and the L1a-only message/package hunks.
6. **L1a-09/10/11 commit:** security remediation/tests, L1a-10 validation report, L1a-11 closure report, L0 gate and architecture-assessment status notes.
7. **Explicit exclusions:** README (not modified), Solidtime doc, P3/P4/P5/T2/T3 closure/audit reports, Qdrant/Agent docs, unrelated architecture docs, and any hunk that belongs only to another feature.
8. **Validate before committing:** run the L1a DB/security/Playwright suites, type checks, lint, build, migration status/diff, and `git diff --check` on the staged slice.
9. **Obtain explicit approval for the exact scope before committing or pushing.**

If hunk-level splitting is judged too risky, use **one integrated ResearchFlow platform+L1a commit** and label it accurately. Do not call it an L1a-only commit and do not use `git add -A`.

---

## 11. Final closure decision (L1a-11 original)

> **L1a-11R note:** This section is the original L1a-11 decision and is preserved as history. L1a-11R §12 refined the L0-02C classification to “genuine deviation” and the L1a-10 provenance to “POST-HOC VALIDATION”; the status at that point was CONDITIONAL PASS. It was superseded by L1a-11R.1 §13, where both conditions were resolved and the status became PASS.

### Status: **CONDITIONAL PASS**

L1a is **technically complete, secure and database-consistent for the WORKSPACE-only release**. No Critical or High finding remains. The required test suites pass, the schema has no drift, the backfill reconciles, and PRIVATE/TASK are not activated.

Formal, unconditional closure is withheld for two non-critical governance items:

1. **TD-01 — L0-02C deviation acceptance.** The resolver denies `changeAccessScope` on unowned `WORKSPACE` resources to `OWNER`/`ADMIN`, while L0-02C allows it. L1a-06/07 provide owner-assignment governance and record the deviation. This is stricter than the approved rule and does not weaken security, but it must be explicitly accepted by the Product Owner/architecture authority (or fixed in a targeted follow-up) before L1a is called unconditionally closed.
2. **TD-02 — L1a-10 evidence acceptance.** No standalone L1a-10 report existed before this audit. The L1a-11 audit executed the required validation and created `RESEARCH_LIBRARY_L1A_10_BACKFILL_VALIDATION.md`. Governance must accept that post-hoc evidence or record the stage retroactively.

Neither condition requires code changes to the WORKSPACE-only release. Neither condition is a security defect. They are closure-record conditions.

### What is explicitly not closed

- PRIVATE is **not** enabled or release-approved.
- TASK_PARTICIPANTS is **not** implemented.
- Real S3/Blob integration is **not** verified.
- Agent and Qdrant are **out of scope**.
- L1b is **not started**.

### Recommended next actions

1. Product Owner/architecture sign-off on TD-01 and TD-02, or a targeted follow-up decision.
2. Commit/review the platform baseline and L1a slices per §10.6 after explicit approval.
3. Keep PRIVATE and TASK_PARTICIPANTS disabled.
4. Start L1b only after L1a formal closure and the §9 prerequisites are planned.

**Stop point:** L1a-11 ended here. L1a-11R continues below without erasing the L1a-11 findings.

---

## 12. L1a-11R — Governance resolution (2026-12-02)

L1a-11R re-read the original approved decisions and the evidence provenance. It does **not** erase the L1a-11 findings; it records their classification and resolution history. No code, schema, migration, test, database or Git state was changed to produce this section.

### 12.1 L0-02C reconciliation

#### Exact approved wording

`LIB-L0-02C` (approved 2026-11-30) says:

> **Option A.** Only the owner may change scope. **For an unowned `WORKSPACE` resource, `OWNER`/`ADMIN` may change scope or assign an owner.** `OWNER`/`ADMIN` cannot change the scope of a resource owned by someone else, and cannot read `PRIVATE`/`TASK_PARTICIPANTS` content to decide. Scope changes require an explicit confirmation and an impact summary, and emit an audit event with from/to scope.

The consolidated approved matrix in §6 also records:

> Change access scope — `WORKSPACE`: **Owner; unowned `WORKSPACE` by `OWNER`/`ADMIN`**.

The Phase 1 summary in the L1a-11R request (“access-scope changes: owner-only; no ADMIN override”) is therefore **narrower than the exact approved record**. The approved record contains an explicit unowned-`WORKSPACE` governance carve-out. The implementation was compared against the exact record, not the summary and not against itself.

#### Current implementation

- `apps/web/lib/library-access.ts`:
  - `changeAccessScope: canWrite && (workspaceScope ? isOwner : privateOwner)`.
  - For an unowned `WORKSPACE` resource, `ownerId = null`, so `isOwner = false`; `OWNER`/`ADMIN` receive `changeAccessScope = false`.
  - `transferOwner` separately allows `OWNER`/`ADMIN` for an unowned `WORKSPACE` resource.
- `apps/web/lib/library-resource-management.ts`:
  - `ENABLED_LIBRARY_SCOPES = ["WORKSPACE"]`.
  - `scopeTransitionEnabled = false`.
  - Therefore no legal scope transition is currently reachable; the conflict is **latent** in the L1a release.
- L1a-03 post-review explicitly changed unowned `WORKSPACE` `changeAccessScope` from “OWNER/ADMIN allowed” to “denied for everyone”.
- L1a-06 records the stricter behavior as a deviation and substitutes owner-assignment governance.
- L1a-07 confirms the deviation does not affect archive/restore.
- L1a-11 classified it as a condition; L1a-11R now confirms the exact policy conflict.

#### Determination

**B — genuine deviation requiring explicit Product Owner acceptance (or authorization to correct).**

- It is **not A (consistent)**: the exact approved L0-02C wording grants `OWNER`/`ADMIN` scope-change authority for an unowned `WORKSPACE` resource; the implementation denies it.
- It is **not classified as C (an accidental implementation defect)**: the denial was a deliberate, documented post-review choice, not an unnoticed bug. However, if the Product Owner requires exact L0-02C behavior, the remedy is a targeted code correction and test update.
- The deviation is **stricter**, not a security weakening. It does not expose content, grant admin access to PRIVATE/TASK, or change the current WORKSPACE-only behavior.
- It is **latent**: with only `WORKSPACE` enabled and `scopeTransitionEnabled = false`, no scope transition is legal in L1a. The conflict becomes material when PRIVATE or TASK scope changes are enabled.

#### Resolution options (not executed)

1. **Accept the stricter rule.** The Product Owner records that `OWNER`/`ADMIN` scope-change authority for unowned `WORKSPACE` resources is intentionally withheld in L1a, with owner assignment as the governance path. The L0-02C deviation is then formally accepted; no code change. L1b must carry the decision forward if it enables scope transitions.
2. **Correct to exact L0-02C.** The Product Owner authorizes the resolver change to allow `OWNER`/`ADMIN` `changeAccessScope` on unowned `WORKSPACE` resources, plus updated unit/DB tests and L1a-03/06 notes. This is not a product-scope activation; it changes authorization only, and WORKSPACE remains the only enabled scope.
3. **Defer the decision.** L1a remains CONDITIONAL PASS; do not enable PRIVATE/TASK until decided.

No option was selected or implemented by this audit.

### 12.2 L1a-10 evidence provenance

The L1a-10 validation is **POST-HOC VALIDATION**. It was executed during the L1a-11 audit because no L1a-10 report or validation artifact existed beforehand.

| Provenance item | Record |
|---|---|
| Validation execution | **2026-12-02, 01:58–01:59 local (+03:30)** = **2026-12-01T22:28:34Z–22:29:21Z** |
| L1a-10 report creation | **2026-12-02**, after execution (approximately 02:06 local) |
| L1a-11 audit/report | **2026-12-02** (closure report approximately 02:13 local; L1a-11R later the same day) |
| Original L1a-10 status | Not started; no report or artifact |
| Execution context | L1a-11 audit session, disposable local PostgreSQL |
| Snapshot database | `paper_viewer_l1a11_snapshot` — 54 migrations, 49 tables after L1a |
| Rollback database | `paper_viewer_l1a11_rollback` — clone; 46 tables after dropping L1a objects |
| Shared/production databases | **None touched** |
| Dataset | Synthetic production-like: 5 Workspaces, 45 Users, 35 Memberships, 5,000 Papers/WorkspacePapers, 1,000 PaperFiles, 500 Documents/Versions, 200 Annotations/Comments/ReadingStates |
| Dry run | 2026-12-01T22:28:34Z; 5,000 missing, 0 created, no writes |
| Apply | 2026-12-01T22:28:40Z–22:29:01Z; 5,000 created, 0 missing after, 0 duplicates, 0 state mismatches, 0 conflicts |
| Idempotent rerun | 2026-12-01T22:29:07Z–22:29:21Z; 0 created, 5,000 already present |
| Legacy preservation | 5,000 Papers/WorkspacePapers, 1,000 files, 500 documents, 500 versions, 200 annotations, 200 comments, 200 reading states unchanged |
| Rollback | Dropped only L1a tables/functions/enums; 45 Users, 5 Workspaces, 5,000 WorkspacePapers/Papers, 1,000 files, 500 documents/versions, 200 annotations/comments/reading states remained |
| Raw reports | `/tmp/l1a10/dry.json`, `apply1.json`, `apply2.json` (local audit workspace; not committed) |
| Fabricated historical date | **None** |

**Classification:** POST-HOC VALIDATION, technically PASS. The evidence is sufficient for the L1a-10 acceptance criteria. Formal acceptance of the post-hoc provenance is a Product Owner decision; this audit does not self-approve it.

**Limitations carried forward:** synthetic snapshot rather than actual production data; no real S3/Blob byte retrieval; historical `archivedAt = NULL`; offline validation only; no down-migration file (rollback is a reviewed manual operation). See `RESEARCH_LIBRARY_L1A_10_BACKFILL_VALIDATION.md` §0 and §8.

### 12.3 Final accepted risks

No Critical or High L1a security finding remains. The following are accepted for the WORKSPACE-only L1a release; the two governance conditions above were subsequently resolved in §13:

| Risk | Acceptance |
|---|---|
| PRIVATE is not enabled and has no creation/transition path | Accepted; explicitly blocked |
| TASK_PARTICIPANTS is not implemented and fails closed | Accepted; L1b prerequisite |
| Real S3/MinIO/Blob byte retrieval is not E2E verified | Accepted with explicit non-claim |
| L1a-10 evidence is synthetic and post-hoc | Accepted by Product Owner (C-02, §13); synthetic limitation preserved |
| Historical archived rows may have `archivedAt = NULL` | Accepted; no timestamp invented |
| Catalog facet/author scans and reference lists are bounded | Accepted; scale limitation |
| Legacy Library e2e fixtures are outdated | Accepted as test debt; L1a specs are self-contained |
| `hasStoredPdf` may consider a global `PaperFile` from another Workspace | Accepted as a metadata/presentation nuance; byte access remains workspace-filtered |
| No runtime scope-activation toggle; code-level release boundary | Accepted for L1a; L1b needs an explicit gate |
| Chromium-only browser coverage; soft 404; NUL search; header overflow | Accepted non-security limitations |
| Duplicated WORKSPACE-only scope gates | Accepted for L1a; B-level L1b prerequisite |
| Cross-table resource/WorkspacePaper state consistency is application-enforced | Accepted for L1a; revisit with new write paths |

### 12.4 Remaining limitations

- **L0-02C — resolved in §13.** The Product Owner authorized correction; implementation now matches exact L0-02C.
- **L1a-10 provenance — resolved in §13.** The Product Owner accepted the POST-HOC VALIDATION.
- **PRIVATE not enabled.**
- **TASK_PARTICIPANTS not implemented.**
- **Agent integration and Qdrant out of L1a.**
- **Real S3/Blob integration not verified.**
- **Non-paper resources, covers, `LibraryResourceTopic`, full-text/hierarchy retrieval, citations and hard delete are deferred.**
- **No runtime feature flag for scope activation.**
- **No standalone L1a-10 pre-closure stage execution.**
- **Legacy Library e2e fixtures remain outdated.**
- **No production data snapshot was available; the validation is synthetic.**

### 12.5 Updated closure status

**Status at L1a-11R: CONDITIONAL PASS.** This is preserved as the historical intermediate decision; it is superseded by L1a-11R.1 §13, where both conditions were resolved and the status became **PASS**.

L1a is technically complete, secure and database-consistent for the WORKSPACE-only release. No Critical/High finding remains. The two conditions are now precisely classified:

| Condition | Status after L1a-11R | Required resolution |
|---|---|---|
| **C-01 — L0-02C** | Confirmed genuine deviation; latent while no scope transition is enabled | Product Owner accepts the stricter rule or authorizes correction to exact L0-02C |
| **C-02 — L1a-10 provenance** | Confirmed POST-HOC VALIDATION; technically PASS | Product Owner accepts the post-hoc evidence as satisfying L1a-10 |

**Unconditional PASS requires both C-01 and C-02 to be explicitly accepted (or C-01 corrected) by the Product Owner.** This report does not self-approve either condition. L1a must not be presented as unconditionally closed until that happens.

**Resolution:** Both were resolved in L1a-11R.1 §13 — C-01 by Product Owner-authorized correction, C-02 by Product Owner acceptance of the POST-HOC VALIDATION. The status is now **PASS**.

### 12.6 Git review outcome

The L1a-11 proposed commit plan was re-inspected and revised in §10.6. No staging, commit, push, reset, clean, stash, rebase, checkout or discard was performed.

- README is not modified in the working tree; the rewrite is at HEAD.
- Solidtime exists only as an untracked unrelated document.
- P4/P5 and T2/T3 work is uncommitted and must be committed/reviewed as a platform prerequisite, not as part of L1a.
- `schema.prisma`, package files, messages, the paper page, paper/content routes and platform service files are **inseparable**; L1a cannot be committed as a standalone whole-file change.
- The revised plan uses platform-first commits followed by hunk-level L1a slices, explicitly excludes unrelated work, and requires approval before any commit.

**Stop point:** L1a-11R ended here. L1a-11R.1 continues below.

---

## 13. L1a-11R.1 — Final policy alignment and PASS

### 13.1 Product Owner decisions

| Decision | Outcome |
|---|---|
| **C-01 — L0-02C** | **AUTHORIZE CORRECTION.** The implementation must match the exact approved L0-02C rule. |
| **C-02 — L1a-10 provenance** | **ACCEPT POST-HOC VALIDATION.** The L1a-11 validation satisfies the L1a-10 technical acceptance criteria. |

### 13.2 C-01 implementation (smallest correction)

The resolver now implements the exact L0-02C rule:

```ts
changeAccessScope:
  canWrite &&
  (workspaceScope ? isOwner || (unownedWorkspace && isWorkspaceAdmin) : privateOwner)
```

Only `apps/web/lib/library-access.ts` changed. No schema, migration, API contract, UI, scope enablement or product feature changed.

Final authorization matrix for `changeAccessScope`:

| Resource / actor | Result |
|---|---|
| Owned `WORKSPACE` resource — resource owner | **Allowed** |
| Owned `WORKSPACE` resource — non-owner `OWNER` | **Denied** (403) |
| Owned `WORKSPACE` resource — non-owner `ADMIN` | **Denied** (403) |
| Unowned `WORKSPACE` resource — `OWNER` | **Allowed** |
| Unowned `WORKSPACE` resource — `ADMIN` | **Allowed** |
| Unowned `WORKSPACE` resource — ordinary member | **Denied** (403) |
| Cross-Workspace resource | **Denied** (404) |
| Archived resource | **Denied** (403 `RESOURCE_READ_ONLY`) |
| Archived Workspace | **Denied** (403 `WORKSPACE_READ_ONLY`) |
| `PRIVATE` resource | Owner only; no `OWNER`/`ADMIN` override |
| `TASK_PARTICIPANTS` resource | Fail-closed |

“Unowned” is interpreted as `ownerId IS NULL`, matching the existing L1a-03/L1a-06 resolver contract. A departed owner whose FK remains is handled by owner-assignment governance, not by this scope-change carve-out; the correction does not broaden that path.

Existing membership, Workspace-status, tenancy, 404/403, audit and archived-resource guarantees are unchanged. `ENABLED_LIBRARY_SCOPES` remains `["WORKSPACE"]`; `scopeTransitionEnabled` remains `false`. No PRIVATE or TASK activation occurred.

### 13.3 C-01 tests added/updated

| Test layer | Coverage | Result |
|---|---|---|
| `apps/web/lib/library-access.test.ts` | Owned owner allowed; owned non-owner OWNER/ADMIN denied; unowned OWNER/ADMIN allowed; unowned member denied; cross-Workspace admin denied; archived unowned resource denied; archived Workspace denied | **13/13 passed** |
| `apps/web/lib/library-access.db.test.ts` | PostgreSQL resolver matrix for all C-01 cases, including cross-Workspace and archived boundaries | **11/11 passed** |
| `apps/web/lib/library-resource-management.db.test.ts` | Unowned OWNER/ADMIN reach the scope release gate (`409 SCOPE_UNAVAILABLE`) instead of `403`; after ownership transfer, admin is `403`; owned-resource admin remains `403` | **11/11 passed** |
| `apps/web/app/api/w/[workspaceId]/library/[resourceId]/route.test.ts` | API dispatch maps scope authorization denial to `403` and scope-unavailable to `409` without trusting client role | **7/7 passed** |

### 13.4 C-02 provenance acceptance

The Product Owner accepted the L1a-10 **POST-HOC VALIDATION**. The following remain preserved in `RESEARCH_LIBRARY_L1A_10_BACKFILL_VALIDATION.md`:

- actual validation execution: **2026-12-02, 01:58–01:59 local (+03:30)**, raw reports `2026-12-01T22:28:34Z–22:29:21Z`;
- report creation: **2026-12-02**;
- L1a-11 audit: **2026-12-02**;
- disposable databases: `paper_viewer_l1a11_snapshot` and `paper_viewer_l1a11_rollback`;
- synthetic 5,000-WorkspacePaper dataset; not production data;
- no fabricated historical completion date;
- no claim of production-data validation.

### 13.5 Verification results

All commands were run after the correction.

| Check | Actual result |
|---|---|
| Targeted authorization unit/API tests | **20/20 passed** (13 resolver + 7 route) |
| L1a-01 DB | **11/11** |
| L1a-02 DB | **9/9** |
| L1a-03 DB | **11/11** |
| L1a-04 DB | **6/6** |
| L1a-05 DB | **10/10** |
| L1a-06 DB | **11/11** |
| L1a-07 DB | **9/9** |
| L1a-08 DB | **14/14** |
| L1a-09 security DB | **8/8** |
| **L1a PostgreSQL total** | **89/89 passed** |
| Full web Vitest | **1,032 passed, 193 skipped, 0 failed** |
| DB package Vitest | **61 passed, 119 skipped, 0 failed** |
| Playwright L1a-05–09 | **41/41 passed, 0 failed, 0 skipped** |
| Web TypeScript lint | **PASS** |
| DB TypeScript build | **PASS** |
| Next.js production build | **PASS** |
| `git diff --check` | **PASS** |

The L1a-09 security suite and all five L1a browser specs passed after the correction, confirming that no existing security guarantee regressed.

### 13.6 Documentation updates

- `RESEARCH_LIBRARY_L1A_03_IMPLEMENTATION_REPORT.md` — final L0-02C matrix and historical post-review note.
- `RESEARCH_LIBRARY_L1A_06_IMPLEMENTATION_REPORT.md` — deviation marked resolved.
- `RESEARCH_LIBRARY_L1A_10_BACKFILL_VALIDATION.md` — C-02 acceptance recorded; execution/report dates and synthetic limitation preserved.
- `RESEARCH_LIBRARY_L1A_11_CLOSURE_REPORT.md` — this section; historical §11/§12 preserved.
- `RESEARCH_LIBRARY_L0_DECISION_GATE.md` and `RESEARCH_LIBRARY_ARCHITECTURE_ASSESSMENT.md` — status notes updated to PASS and C-01/C-02 resolution.

No approved decision was rewritten; the L0-02C text was already correct and the implementation was brought into alignment with it.

### 13.7 Final acceptance criteria

| Criterion | Result |
|---|---|
| L1a-01 through L1a-10 verified | **PASS** (L1a-10 POST-HOC accepted) |
| No unresolved Critical/High finding | **PASS** |
| Security guarantees preserved | **PASS** (L1a-09 security suite + 41 browser tests) |
| Database integrity established | **PASS** (54 migrations, no drift, backfill/rollback validated) |
| Required regression tests pass | **PASS** (89 L1a PostgreSQL + 1,032 web + 61 DB package + 41 Playwright) |
| Known limitations documented | **PASS** |
| Architecture and roadmap consistent | **PASS** (notes updated) |
| L1b prerequisites assessed | **PASS** (§9 remains current; L1b not started) |

### 13.8 Final status

# PASS — L1a is formally closed for the WORKSPACE-only release.

- **C-01 is resolved** by correction to exact L0-02C and passing authorization tests.
- **C-02 is resolved** by Product Owner acceptance of the POST-HOC VALIDATION.
- PRIVATE remains **blocked/not enabled**.
- TASK_PARTICIPANTS remains **blocked/not implemented**.
- Real S3/Blob integration remains unverified and is not claimed.
- Agent and Qdrant remain outside L1a.
- L1b has not started.

### 13.9 Remaining accepted risks and limitations

The accepted risks in §12.3 and limitations in §12.4 remain, except that TD-01 and TD-02 are now resolved. No new risk was introduced by the one-line resolver correction:

- Unowned `WORKSPACE` scope changes are now authorized for `OWNER`/`ADMIN`, but no PRIVATE/TASK transition is enabled in L1a.
- Owned resources remain owner-only for scope changes.
- Archived resources/Workspaces remain denied.
- Cross-Workspace access remains 404.
- Synthetic L1a-10 snapshot, real storage non-verification, Chromium-only browser coverage, bounded catalog/reference scans, outdated legacy e2e fixtures, global `PaperFile` badge nuance, and the duplicate scope-gate debt remain as previously accepted.

### 13.10 Git status

- No staging, commit, push, reset, clean, stash or rebase was performed.
- Unrelated P4/P5/T2/T3/Solidtime work was not modified.
- The working tree remains uncommitted; the revised commit plan in §10.6 remains the proposal and still requires approval.
- L1a-11R.1 changes are limited to the resolver, its tests, and L1a documentation.

**Stop point:** L1a-11R.1 ends here. L1a is PASS for WORKSPACE-only. L1b has not started.

---

## 14. Post-C1 Git Delivery Status (2026-12-02)

> **Later status update — not part of the original L1a implementation period.** Sections 1–13 above are preserved as the historical L1a-11 / L1a-11R / L1a-11R.1 evidence. The HEAD, file counts and working-tree statements in §10 describe the pre-C1 audit snapshot and must not be read as the current repository state.

The L1a implementation and this closure report were subsequently delivered in Git:

| Item | Commit | Subject |
|---|---|---|
| C1 integrated Platform + Research Library L1a delivery | `2007ca2b51293177af4e1d2105e8ffecb4be5a8e` | `feat(research): deliver integrated platform and Research Library L1a` |
| `main` merge | `1dfce350c4eae884cf3bb899a74313f56d658657` | `Merge branch 'feat/llm-api-key-encryption' into main` |
| C4-R (P3-T07-2 workspace isolation) | `3fa412d228234354e943c19779159a99aafb1d99` | `fix(contributions): isolate filter state across workspaces` |

- C1 carries the integrated Platform + Research Library L1a implementation; the `main` merge commit has the same tree as C1.
- C4-R is committed locally on `feat/llm-api-key-encryption` but **has not been pushed**.
- The current documentation stabilization work is separate from C4-R.
- Before the C2 documentation commit, the working tree contained **12 modified tracked documentation files and 40 untracked documentation files** (0 staged, 0 deleted, no non-documentation changes).
- **C2 is the first documentation stabilization commit.** It records the L1a evidence and this addendum; it does not commit the other documentation workstreams.

This addendum does **not** claim that the working tree is clean, that all documentation workstreams are committed, that C4-R was pushed, or that branch reconciliation has occurred. L1a remains **PASS for the WORKSPACE-only release**; PRIVATE and TASK_PARTICIPANTS remain unavailable, and L1b has not started.
