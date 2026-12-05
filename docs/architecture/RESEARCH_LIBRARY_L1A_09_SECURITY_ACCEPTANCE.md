# Research Library — L1a-09 Security Acceptance

**Task:** L1a-09 only — independent security audit, adversarial testing and release decision.
**Final status:** **WORKSPACE-only release candidate PASS; PRIVATE BLOCKED; TASK_PARTICIPANTS BLOCKED.**
**Date:** 2026-12-01 (verification completed 2026-12-02)
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD before and after:** `feat/llm-api-key-encryption` / `36815e151c3a442004412acfcfb5eb64dfa54458` (unchanged)

---

## 1. Executive summary

The audit did **not** rely on previous PASS reports. It traced the actual resolver, catalog, management, reference, archive/restore, file and background paths, then executed adversarial PostgreSQL and Chromium tests.

Three high-severity defects were found and remediated:

1. **Deferred PDF/analysis callbacks did not re-check the requesting member or current Library scope**, and the visible-paper snapshot callback had no execution-time guard at all.
2. **The embedding worker validator did not re-check the current Library scope/state**, so a later narrowing or archived catalog row could still execute.
3. **Archived resources were mutable through alternate content routes** (annotations, comments, labels, reading state, chat, analysis, PDF download, file upload/delete, topic/project curation, annotation sharing). They only required read access.

Two medium findings were also remediated:

4. Embedding enqueue allowed archived resources.
5. The Task/Project reference overview service did not independently verify Workspace membership.

After remediation, the WORKSPACE-only release candidate passes the security suites and L1a-05–L1a-08 regressions. PRIVATE remains blocked (not activated, and background checks currently hard-gate WORKSPACE). TASK_PARTICIPANTS remains unavailable.

---

## 2. Scope and threat model

### In scope

- WORKSPACE-only Research Library release candidate.
- Resume ownership, metadata, scope, archive/restore and Task/Project references.
- Synchronous pages/APIs, file/proxy paths, references, audit and background execution.
- Database tenant constraints and direct-write resistance.

### Actors

Unauthenticated attacker; authenticated non-member; member of another Workspace; ordinary member; resource owner; Workspace OWNER/ADMIN; Task creator; Task assignee; Project-authorized user; revoked member with a stale URL/session; background worker processing previously authorized work.

### Assets

Library/Paper metadata; PDF bytes; Document/extraction data; annotations/comments; search/facets/counts; embeddings/retrieval payloads; Task/Project metadata; reference history; audit events; membership/ownership data.

### Attack surfaces tested

Direct APIs; dynamic IDs; query filters; catalog search/counts/facets; detail/management pages; Task/Project overviews; reference create/remove; save/remove/archive/restore; PDF download/proxy; annotations/comments/labels/reading state; chat/analysis; file upload/delete; topic/project curation; background worker; deferred callbacks; database direct writes.

---

## 3. Security invariant matrix

| ID | Invariant | Result | Evidence / residual risk |
|---|---|---|---|
| S01 | Active Workspace membership required | **PASS** | L1a-09 DB revocation test; browser revocation test; resolver 404. |
| S02 | Resource belongs to requested Workspace | **PASS** | Composite lookup `(workspaceId, resourceId)`; cross-ID tests 404. |
| S03 | Every Library read enforces access scope | **PASS** | L1a-03 resolver, catalog release gate, management/reference services. |
| S04 | Every mutation enforces action-specific authorization | **PASS** | L1a-06/07/08 tests + new archived mutation gate. |
| S05 | Task access does not imply Library access | **PASS** | Task read is Workspace-wide; references cannot authorize PRIVATE; legacy PRIVATE refs filtered. |
| S06 | Project access does not imply Library access | **PASS** | Project references never grant access; private legacy refs filtered from overview. |
| S07 | Library access does not imply Task access | **PASS (structural)** | No per-Task ACL exists; Task mutation still requires creator/assignee/OWNER/ADMIN; library-only member gets 403. |
| S08 | Library access does not imply Project access | **PASS (structural)** | Project management remains OWNER/ADMIN; reference curation does not grant manage rights. |
| S09 | Cross-Workspace references impossible | **PASS** | Service 404 + composite FK direct-insert rejection in PostgreSQL. |
| S10 | PRIVATE has no admin override | **PASS** | Admin resolver/management/reference reads on PRIVATE return 404; owner-only resolver path. |
| S11 | TASK_PARTICIPANTS unavailable | **PASS** | Resolver 404; management/reference surfaces 404. |
| S12 | Archived resources cannot be mutated via alternate routes | **PASS after remediation** | New `canMutatePaperForUser` applied to annotations/comments/labels/reading-state/chat/analyze/download/files/topics/project/share; browser matrix returns 404. |
| S13 | Archived resources not silently reactivated by Save | **PASS** | Save returns 409 `ARCHIVED_RESOURCE`; archived preview hides Save; test. |
| S14 | No audit row for failed mutations | **PASS** | L1a-08 audit tests; L1a-09 pre/post audit count around denied reference creation. |
| S15 | Background jobs re-authorize at execution time | **PASS after remediation** | Worker validator checks Workspace, creator membership, paper link, Library scope/state; deferred guard checks requester membership, Workspace, paper and scope. Actual worker run after revocation did not call handler and failed the task. |
| S16 | Search/facets/counts do not leak | **PASS** | Catalog serialization excludes PRIVATE/TASK/foreign titles; counts/facets use scoped queries. |
| S17 | Files/previews/proxies/derived artifacts enforce the boundary | **PASS (application boundary)** | File/proxy/download use `canAccessPaperForUser`; mutation routes now use `canMutatePaperForUser`; responses `private, no-store`. S3/Blob integration itself was **not end-to-end exercised**. |
| S18 | Historical references/dependencies remain intact | **PASS** | Soft removal, re-add intervals, archive preserves refs, endpoint rows remain. |
| S19 | Database constraints enforce tenant integrity | **PASS** | Composite FKs, partial unique active indexes, direct-write tests. |
| S20 | Client UI cannot replace server authorization | **PASS** | Browser direct API denials + service tests; UI only hides controls. |
| S21 | Revocation is immediate for deferred/background work | **PASS after remediation** | L1a-09 DB deferred/worker tests; browser revocation. |
| S22 | Archived content routes are read-only | **PASS after remediation** | Browser 8-endpoint archived mutation matrix; DB `canMutatePaperForUser=false`. |

---

## 4. Authorization path inventory (summary)

| Entry point | Data | Gate | Result |
|---|---|---|---|
| `/library`, facets/search/counts | LibraryResource | `listLibraryCatalog` + resolver + WORKSPACE release gate | PASS |
| `/library/[resourceId]` | Resource → Paper | resolver + Workspace folklore + WorkspacePaper proof | PASS |
| `/library/[id]/manage`, PATCH library API | ownership/metadata/scope/lifecycle | resolver + permission matrix + version guard | PASS |
| Reference list/create/remove | LibraryResourceTask/Project | resolver + Task editor / Project membership + active-state checks | PASS |
| `/papers/[paperId]`, file/proxy/download | Paper/PDF bytes | `canAccessPaperForUser` / `canMutatePaperForUser` | PASS (application boundary) |
| Annotation/comment/label/reading-state/chat/analyze | Paper content | `canMutatePaperForUser` + existing author/visibility checks | PASS |
| Topic/project association | WorkspacePaper links | `canMutatePaperForUser` + existing role rules | PASS |
| Task/Project overview | references → resources | membership + resource read predicate + WORKSPACE gate | PASS |
| Worker / deferred callback | queued/deferred payload | execution-time validator/guard | PASS after remediation |
| Audit API | AuditEvent | OWNER-only route | PASS |

Direct `LibraryResource` queries are confined to `library-catalog.ts`, `library-access.ts` and `library-resource-management.ts`; no other production module queries it directly.

---

## 5. Adversarial test results

- Cross-Workspace resource/Task/Project IDs: **404**, no title/metadata, no audit.
- Non-member/revoked member: **404** on resolver, management, references; browser redirect to `/onboarding`; no metadata.
- PRIVATE with OWNER/ADMIN: **404**; owner resolver read only; catalog release gate excludes.
- TASK_PARTICIPANTS: **404** everywhere.
- Reference creation: does not change scope and does not grant outsider access; legacy PRIVATE ref filtered from overview.
- Archived resource: save 409; references 409; metadata 403; annotation/comment/label/reading-state/chat/analyze/download/topic/project/share mutations 404.
- Non-owner member: archive/metadata/task-reference denied (403); direct API tests.
- Duplicate active references and cross-tenant direct inserts: PostgreSQL rejects.
- Membership revocation then worker execution: handler not called; task FAILED.

---

## 6. Background authorization findings

### Remediated

`apps/web/lib/background/workspace-guard.ts` now exposes injectable factories:

- `createTaskWorkspaceVerifier(db)` — re-checks Workspace ACTIVE/not deleted, creator membership for USER tasks, WorkspacePaper visible, LibraryResource exists/ACTIVE/WORKSPACE.
- `createDeferredWorkspaceGuard(db)` — re-checks Workspace, requesting member (when supplied), WorkspacePaper visible and LibraryResource ACTIVE/WORKSPACE.

Callers:

- Save route snapshot and post-save analysis pass `user.id`.
- Paper preview snapshot passes `user.id`.
- **The visible-paper snapshot callback previously had no execution-time guard; it now has one.**
- Embedding worker uses the verifier before the handler.

Tests:

- L1a-09 DB directly tests revoked membership, scope narrowing to PRIVATE, archived resource, archived Workspace and cross-workspace payload substitution.
- An actual worker run against PostgreSQL after membership revocation did not invoke the handler and left the task FAILED.

### Remaining background scope

Daily digest and snapshot pruning are system-owned cron paths without a human requester; they retain system behavior. PRIVATE/TASK remain hard-gated to WORKSPACE by the new checks, so enabling them later requires an explicit, separately verified change.

---

## 7. File and derived-data findings

- Private PDF route, proxy, arXiv proxy and download route use the central paper predicate; file responses are `private, no-store`; no storage URL is returned.
- Archived resources remain readable through the file route (intended L1a-07 behavior) but are no longer mutable through download/analysis/annotation/comment/file/topic/project routes.
- Mutation routes now use `canMutatePaperForUser`, which requires visible WorkspacePaper, ACTIVE resource and WORKSPACE scope.
- **NOT TESTED:** actual S3/MinIO/Blob object retrieval with a real storage backend. The application authorization boundary and existing route/composition tests passed; storage integration remains an environment limitation, not a claimed security proof.

---

## 8. Database integrity findings

Verified in real PostgreSQL:

- Composite Workspace FKs for references are enforced independently of the API (direct cross-workspace insert rejected).
- Partial unique indexes permit one active pair while retaining historical rows.
- Soft removal preserves rows and actor snapshots.
- Duplicate active reference insert is rejected.
- Workspace deletion cascades tenant-owned references/resources/tasks while preserving the User.
- No application hard-delete path for Library resources/references.
- Remaining schema note: endpoint deletion (Task/Project/Resource) cascades reference rows; L1 has no such hard-delete API. Future hard-delete policy must revisit retention semantics.

---

## 9. Cache and concurrency

- No permission cache; resolver/membership is re-read per request.
- Dynamic session-bound pages; no shared page cache keyed only by Workspace/role.
- File/proxy responses explicitly `private, no-store`.
- Mutations use transactions and version/conditional-update guards; concurrent reference create/remove and lifecycle tests pass.
- Revocation is observed on the next request and in execution-time background checks; no long-lived authorization object exists.

---

## 10. Vulnerability register

| ID | Severity | Status | Finding | Affected scope |
|---|---|---|---|---|
| L1A09-01 | High | **REMEDIATED AND VERIFIED** | Deferred snapshot/analysis guard missed requester membership/current scope; visible-paper snapshot had no guard. | WORKSPACE/PRIVATE/TASK |
| L1A09-02 | High | **REMEDIATED AND VERIFIED** | Embedding worker validator missed current Library scope/state after narrowing. | WORKSPACE/PRIVATE/TASK |
| L1A09-03 | High | **REMEDIATED AND VERIFIED** | Archived resources were mutable through annotation/comment/label/reading-state/chat/analyze/download/file/topic/project/share routes. | WORKSPACE |
| L1A09-04 | Medium | **REMEDIATED AND VERIFIED** | Embedding enqueue allowed archived resources. | WORKSPACE |
| L1A09-05 | Medium | **REMEDIATED AND VERIFIED** | Task/Project reference overview service lacked independent membership check (defense in depth). | WORKSPACE |
| L1A09-06 | Low | **ACCEPTED RISK** | Reference lists bounded at 200 without cursor pagination. | WORKSPACE |
| L1A09-07 | Low | **ACCEPTED RISK** | No per-Task/Project ACL exists; access is Workspace-wide by product design. | WORKSPACE |
| L1A09-08 | Low | **ACCEPTED RISK** | Endpoint hard-delete cascade remains in schema; no L1 hard-delete API. | All |
| L1A09-09 | Informational | **NOT TESTED** | Real S3/Blob byte retrieval not exercised; application gate inspected/tests pass. | WORKSPACE |

No Critical finding remains. No High finding remains after remediation.

---

## 11. Remediations implemented

- `apps/web/lib/background/workspace-guard.ts` — injectable execution-time verifier/guard; membership, Workspace, paper, scope and state checks.
- `apps/web/lib/background/workspace-guard.test.ts` — expanded unit coverage.
- `apps/web/lib/paper-access.ts` — added `canMutatePaperForUser`; embedding enqueue requires ACTIVE resource.
- `apps/web/app/(dashboard)/papers/[paperId]/page.tsx` — guarded both preview and visible-paper snapshot callbacks with requester id.
- `apps/web/app/api/papers/[paperId]/save/route.ts` — passes requester id to deferred guard.
- `apps/web/lib/library-references.ts` — membership check on Workspace reference overviews.
- Content mutation routes now use `canMutatePaperForUser`:
  annotations, annotation detail, comments, comment detail, labels, reading-state, chat POST, analyze, download, files upload/delete, topic add/remove, project filing, annotation share.
- Security tests:
  - `apps/web/lib/library-security.db.test.ts` (8 PostgreSQL tests, including an actual worker run after revocation).
  - `apps/web/tests/library-security.spec.ts` (3 Chromium adversarial tests).
- Route/test mocks updated to reflect the new gate; no assertions were weakened.

---

## 12. Tests executed — exact results

| Command / suite | Result |
|---|---|
| `L1A09_TEST_DATABASE_URL=…/paper_viewer_l1a09_test … lib/library-security.db.test.ts` | **PASS — 8/8** |
| `playwright test tests/library-security.spec.ts` | **PASS — 3/3** |
| Combined L1a-05/06/07/08/09 Playwright | **PASS — 41/41** |
| `cd apps/web && corepack pnpm vitest run` | **PASS — 120 files passed, 21 skipped; 1031 tests passed, 192 skipped** |
| `cd packages/db && corepack pnpm test` | **PASS — 12 files passed, 10 skipped; 61 passed, 119 skipped** |
| `cd packages/db && corepack pnpm build` | **PASS** |
| `cd apps/web && corepack pnpm lint` | **PASS** |
| L1a-01 DB (full migration DB) | **PASS — 11/11** |
| L1a-02 DB | **PASS — 9/9** |
| L1a-03 DB | **PASS — 10/10** |
| L1a-04 DB | **PASS — 6/6** |
| L1a-05 catalog DB | **PASS — 10/10** |
| L1a-06 management DB | **PASS — 11/11** |
| L1a-07 lifecycle DB | **PASS — 9/9** |
| L1a-08 references DB | **PASS — 14/14** |
| Clean `prisma migrate deploy` on `paper_viewer_l1a09_test` and `paper_viewer_l1a09_e2e` | **PASS — 54 migrations** |
| `git diff --check` | **PASS** |

Browser: Playwright 1.61.0, Chromium 155.0.8059.79, Desktop Chrome, headless, `zh-CN`; Next.js 15.5.19 dev; disposable PostgreSQL. All 41 tests actually executed.

---

## 13. Release decisions

### A. WORKSPACE-only release candidate — **PASS**

- Active-member and tenant-isolation invariants hold.
- Synchronous and user-triggered deferred/worker paths re-authorize current membership/scope/state.
- No Critical or High finding remains.
- Database tenant constraints are independently enforced.
- File/proxy/download boundaries are composed through the current paper predicate; real object-storage integration remains an explicit environment limitation.
- L1a-05–L1a-08 regressions and L1a-09 security suites pass.

### B. PRIVATE — **BLOCKED**

Not activated. The new worker/deferred checks intentionally hard-gate WORKSPACE; enabling PRIVATE would require a separate, explicitly verified change and a full PRIVATE security run. Do not activate.

### C. TASK_PARTICIPANTS — **BLOCKED / NOT IMPLEMENTED**

No L1b Task Manager representation or participant resolution exists.

### D. Overall maturity

The WORKSPACE-only L1a surface is a defensible release candidate after this remediation. PRIVATE and TASK_PARTICIPANTS remain unreleased. This is not a security PASS for all future scopes, non-paper resources, Agent/Qdrant, or L1b.

---

## 14. Documentation and files

**New:** `apps/web/lib/library-security.db.test.ts`, `apps/web/tests/library-security.spec.ts`, this report.

**Modified:** `workspace-guard.ts`/test, `paper-access.ts`, paper page, save route/test, `library-references.ts`, all content mutation routes listed in §11 and their affected tests, `library-access-composition.test.ts`, `topic-api.test.ts`, architecture assessment, L1a-04/07/08 report notes.

No unrelated README or Solidtime file was modified.

---

## 15. Git state

- **Before L1a-09:** HEAD `36815e151c3a442004412acfcfb5eb64dfa54458`; **231** status entries (81 modified, 150 untracked).
- **After L1a-09:** HEAD unchanged; **241** status entries (88 modified, 153 untracked).
- No staging, commit, push, reset, clean, stash, rebase, destructive checkout or discard was performed. Concurrent work was preserved.

---

## 16. Stop point

L1a-10 and L1a-11 have not started. This work stops at L1a-09.
