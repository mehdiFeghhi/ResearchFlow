# Phase 2 Final Closure Audit

**Overall Phase 2 verdict:** **PASS**
**Reason:** implementation and Phase 2-relevant verification pass, and the last mandatory product decision — **OPEN-6 (archived-project retrieval semantics)** — was explicitly approved by the Product Owner on 2026-11-30 (Option A). **OPEN-7 remains RESOLVED.** No mandatory Phase 2 decision or acceptance criterion remains open.
**Date:** 2026-11-30 (original audit) · 2026-11-30 OPEN-6 approval update
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`
**Audit type:** independent closure audit and verification. No runtime feature, schema, migration, API or UI behavior was changed. One Phase 2 browser test was added as closure evidence (`apps/web/tests/project-filing.spec.ts`); documentation corrections were limited to the `ResearchArea` → `Topic` wording already ratified by R-05.

> **2026-11-30 closure update — OPEN-6 APPROVED (Option A).** The Product Owner explicitly approved Option A for archived Projects. The approved semantics are: archived Projects remain readable; remain eligible for authorized retrieval; are hidden from active Project pickers; reject new WorkspacePaper filings; preserve existing records and historical links; and remain subject to normal Workspace membership and Paper visibility authorization. Archive means completion of active project work, not removal from the Workspace's searchable research knowledge. OPEN-6 is **RESOLVED**, the implementation already matches the decision (verified in §5.1 and §5.5), and the Phase 2 verdict is updated to **PASS**. OPEN-7 remains RESOLVED. This update records a product decision only; it does not change runtime behavior. See §5.5 and the decision register (P0 `D-20`).

> **Evidence convention.** “Verified” means checked or executed during this audit. “Reported” means a prior report claims it and this audit did not re-execute that exact claim. The working tree contains substantial pre-existing P3/P4/P5 work; this audit did not stage, commit, reset, clean, stash, rebase or discard anything.

---

## 1. Executive summary

Phase 2 is implemented against the roadmap’s functional acceptance criteria:

- session-carried workspace context and workspace switching (P1);
- membership administration (P1);
- the canonical Topic hierarchy and paper-topic classification (`Topic` / `WorkspacePaperTopic`, R-05);
- the flat workspace-scoped `Project`, nullable `WorkspacePaper.projectId`, project CRUD, filing/unfiling, project authorization, management UI, library filter and project-scoped retrieval (T2-2);
- nullable migration with zero backfill and existing-library preservation;
- cross-workspace project/paper access returning 404.

The remaining mandatory issue was **not an implementation defect**: the product meaning of an archived Project for retrieval was not explicitly approved. The implementation keeps archived Projects directly readable/retrievable, which is the Product Owner-approved behavior (Option A). OPEN-6 is therefore **RESOLVED** as of 2026-11-30; the decision record is §5.5 and P0 `D-20`.

A second issue, **OPEN-7**, is resolved: R-05 explicitly makes `Topic` the authoritative knowledge organization substrate and forbids a parallel hierarchy. The implementation uses `Topic`/`WorkspacePaperTopic` only. The obsolete `ResearchArea`/`PaperResearchArea` wording in the active roadmap/plan has been corrected; no database rename was performed.

With OPEN-6 resolved and OPEN-7 already resolved, no mandatory product decision blocks Phase 2. The Phase 2-relevant unit/API/DB and browser verification was re-run for this closure update (§7); the Phase 2 verdict is **PASS**. The full parallel browser suite remains environment-sensitive, but that is a documented test-environment limitation, not a Phase 2 acceptance failure.

---

## 2. Authoritative Phase 2 task list

### 2.1 Roadmap tasks (`IMPLEMENTATION_PLAN.md`)

1. **T2-1** — session-carried `workspaceId`, workspace switcher, full route migration.
2. **T2-2** — `Project` model/API, `WorkspacePaper.projectId`, filing, project authorization.
3. **T2-3** — ResearchArea tree + core cycle/depth rules; implemented as `Topic` under R-05.
4. **T2-4** — PaperResearchArea + UI; implemented as `WorkspacePaperTopic` under R-05.
5. **T2-5** — library filters.
6. **Phase 2 E2E** — switch workspace, nest area/topic, file a paper.

### 2.2 Execution P2 tasks (`P2-knowledge-hierarchy-plan.md`)

- **P2-T01** Topic schema/hierarchy.
- **P2-T02** legacy backfill.
- **P2-T03** Topic graph/relations/paper associations.
- **P2-T03.1** archive-batch and relation-direction follow-up.
- **P2-T04** hierarchy/graph UI.
- **P2-T05** paper-topic dual-write/filtering/classification.
- **P2-T06** validation/security/closure of the Topic slice.

### 2.3 Acceptance criteria (`DEVELOPMENT_ROADMAP.md` Phase 2)

- A user in two workspaces can switch.
- A paper lives in a nested area/project.
- Existing libraries are unaffected (nullable column, zero backfill).
- Cross-workspace access returns 404.

---

## 3. Task-by-task completion matrix

Legend: **PASS** = implemented and verified in this audit or by a directly relevant existing suite re-run here; **PASS (existing)** = prior implementation with targeted re-verification; **PARTIAL** = implementation exists but verification/closure is incomplete; **DECISION_REQUIRED** = product decision absent.

| Task / criterion | Verdict | Evidence |
|---|---|---|
| T2-1 session `workspaceId` + switcher | **PASS (existing)** | P1 implementation; `workspace-isolation.spec.ts` 12/12 passed, including switching and cross-workspace 404 |
| T2-2 Project schema/ownership | **PASS** | `Project.workspaceId` required; schema/migration inspection; DB tests |
| T2-2 `WorkspacePaper.projectId` | **PASS** | Nullable column; composite FK; legacy row survived at NULL |
| T2-2 composite tenant FK | **PASS** | `(workspaceId, projectId) → Project(workspaceId, id)`; raw-SQL cross-workspace update rejected |
| T2-2 migration safety / zero backfill | **PASS** | Pre-T2-2 DB + legacy `WorkspacePaper` + new migration: row survived `projectId = NULL`; status/diff clean |
| T2-2 Project CRUD APIs | **PASS** | Route/unit tests; E2E create/archive/restore |
| T2-2 Project authorization | **PASS** | Active membership required; member cannot manage; former member 404; cross-workspace 404 |
| T2-2 paper filing/unfiling | **PASS** | Service/API/UI tests; E2E file + library filter |
| T2-2 project management UI | **PASS** | `/projects`; E2E create/archive/restore |
| T2-2 library project filter | **PASS** | `?project=`; E2E filtered list; archived project filter |
| T2-2 project-scoped retrieval | **PASS** | Retrieval DB tests + E2E invalid/archived scope; no workspace fallback |
| T2-3 Topic tree + cycle/depth | **PASS (existing)** | `packages/db` DB suite 123 passed/1 skipped; P2-T01/T03 reports; E2E Topic flows |
| T2-4 WorkspacePaperTopic + UI | **PASS (existing)** | P2-T03/T04/T05 suites; `topics.spec.ts` passed serial |
| T2-5 library filters | **PASS (existing)** | `library-filters.spec.ts`, `library-topics.spec.ts` passed serial |
| Membership admin completion | **PASS (existing)** | `workspace-isolation.spec.ts` owner/member/audit/last-owner scenarios |
| Phase 2 E2E: switch workspace | **PASS** | `workspace-isolation.spec.ts` 12/12 |
| Phase 2 E2E: nest topic | **PASS** | `topics.spec.ts`, `topics-security.spec.ts` passed serial |
| Phase 2 E2E: file a paper in a project | **PASS** | New `project-filing.spec.ts` 6/6 passed serial |
| Existing libraries unaffected | **PASS** | Nullable migration; legacy-row rehearsal; unit/DB regression |
| Cross-workspace access → 404 | **PASS** | Workspace isolation, project E2E, project DB tests |
| P2-T01 Topic schema | **PASS (existing)** | Prior P2-T01 report; DB suite re-run |
| P2-T02 legacy backfill | **PASS (existing)** | Prior P2-T02 report; DB suite re-run |
| P2-T03/T03.1 graph/relations/archive | **PASS (existing)** | Prior reports; DB suite re-run |
| P2-T04 hierarchy/graph UI | **PASS (existing)** | Prior report; browser flows passed serial |
| P2-T05 dual-write/filtering | **PASS (existing)** | Prior report; library-topic E2E passed serial |
| P2-T06 Topic-slice closure | **PASS with documented limitations** | Prior closure report; full-suite environment limitations remain (see §7) |
| **OPEN-6 archived-project retrieval** | **PASS / RESOLVED** | Product Owner approved Option A (2026-11-30); implementation matches; see §5.5 | 
| **OPEN-7 ResearchArea → Topic** | **PASS / RESOLVED** | R-05 approved Topic as authoritative; active docs corrected; no schema rename |
| Full browser suite green | **PARTIAL (environmental)** | 106 passed, 27 failed, 12 did not run in the full parallel run; Phase 2-relevant specs pass serially. Failures are environment/parallelism-related, not Phase 2 acceptance failures (see §7) |
| **Overall Phase 2 closure** | **PASS** | Implementation complete; OPEN-6 approved and OPEN-7 resolved; mandatory acceptance criteria verified |

---

## 4. Independent T2-2 findings

### 4.1 Schema and workspace ownership — PASS

`Project` is workspace-scoped and flat:

- required `workspaceId`;
- `name`, optional `description`, `archived`, `sortOrder`, `createdById?`, timestamps;
- no `parentId`; Topic is the hierarchy;
- `@@unique([workspaceId, id])` provides the composite-FK target;
- `@@index([workspaceId, archived, sortOrder])`.

`WorkspacePaper` adds nullable `projectId` and the composite FK to `Project(workspaceId, id)` with `ON DELETE RESTRICT`; index `(workspaceId, projectId)`.

No global Project model and no `ProjectMember` exist (ADR-005).

### 4.2 Migration safety — PASS

Migration `20261130120000_t2_2_projects` is additive:

- creates `Project`;
- adds nullable `WorkspacePaper.projectId`;
- adds indexes and FKs;
- no backfill, no applied migration edited.

Independent rehearsal: a database migrated only through the pre-T2-2 history was seeded with a legacy `WorkspacePaper`, then the T2-2 migration was applied. The row remained present with `projectId = NULL`. A fresh database applied all 47 migrations; `prisma migrate status` reported up to date and `prisma migrate diff` reported no difference.

### 4.3 Project CRUD and authorization — PASS

Routes:

- `GET/POST /api/w/[workspaceId]/projects`
- `GET/PATCH/DELETE /api/w/[workspaceId]/projects/[projectId]`
- `GET/PATCH /api/w/[workspaceId]/papers/[paperId]/project`

Every route resolves the authoritative route workspace and requires ACTIVE membership. Read is available to any member; create/update/archive/restore/reorder/delete require owner/admin. A member receives 403 for management APIs; an outsider/former member receives the workspace resolver’s 404 before project logic runs.

Cross-workspace project IDs are workspace-qualified lookups: they produce `404 PROJECT_NOT_FOUND`, not an empty success or an existence oracle. The list endpoint never includes another workspace’s projects.

### 4.4 Filing/unfiling — PASS

- Only a visible `WorkspacePaper` in the authoritative workspace can be filed.
- The project must belong to the same workspace.
- Filing into an archived project returns `409 PROJECT_ARCHIVED`; unfiling is always allowed.
- A paper belongs to zero or one project; refiling replaces the previous project.
- Filing is open to any ACTIVE member, matching the existing paper-topic curation rule. The documents do not separately define a filing role; this is a documented interpretation, not a hidden role expansion.

### 4.5 Deletion/retention — PASS

- Archive is soft and retains every filing.
- Hard delete is allowed only for an empty project; a non-empty project returns `409 PROJECT_NOT_EMPTY`.
- The composite FK is `RESTRICT`, so a concurrent filing cannot be silently unfiled.
- Deleting a workspace still cascades its projects and papers through the workspace FK.

### 4.6 UI and library filtering — PASS

- `/projects` supports create, edit name/description, archive/restore, and delete-empty.
- The paper page has a project picker; “Library root” unfiles; a current archived project remains visible and can be unfiled.
- The library has a `?project=` filter, project row badge, counts, archived suffix and deterministic empty/invalid-project states.
- The picker offers active projects; an explicitly selected archived project remains viewable in the library.

### 4.7 Project-scoped retrieval — PASS

`scope=project` requires `scopeId`. The resolver:

1. verifies ACTIVE workspace membership;
2. resolves the project by `(id, workspaceId)`;
3. queries only visible `WorkspacePaper` rows with that `projectId` in the same workspace;
4. returns `404 PROJECT_NOT_FOUND` for missing/foreign project IDs;
5. returns a deterministic empty result for an empty project;
6. never falls back to workspace scope.

Project scope does not consult digest/shared-catalog papers that were never filed. It preserves the existing T4-1 bounds (25 project papers, 20 chunks/paper, 400 candidates, 24 dense candidates). It does not complete hybrid dense retrieval or Phase 3.

### 4.8 T2-2 observations / limitations

- **Archived project retrieval is now approved** (OPEN-6 = RESOLVED, Option A, 2026-11-30). Archived projects can still be renamed/described/reordered and restored; archive is not immutability. New filings are rejected. This is internally consistent and is now explicitly ratified. See §5.5.
- Project names are not unique; no authoritative constraint exists.
- Project CRUD emits no Activity/Audit event; T2-2 did not require it.
- Project links to reports/findings/tasks were not added; those historical sketches remain future work.
- The full parallel browser run produced an `ECONNRESET` in the new project spec; the same spec passed targeted and serial. This is test-environment instability, not a product failure.

---

## 5. OPEN-6 — archived-project retrieval policy

### 5.1 Current behavior (verified)

| Surface | Behavior |
|---|---|
| Representation | `Project.archived Boolean @default(false)` |
| Project list | `GET /projects` hides archived by default; `includeArchived=1` returns them |
| Management UI | `/projects` shows archived projects with a badge; owner/admin can edit/restore |
| Picker | Active projects only, plus the current archived project when a paper is already filed there |
| Library filter | An explicitly selected archived project remains resolvable and lists its filings |
| Filing | New filings into an archived project are rejected `409 PROJECT_ARCHIVED`; unfiling is allowed |
| Retrieval | Archived project IDs resolve and retrieve their visible filings for an ACTIVE member |
| Deletion | Archive retains data; hard delete is empty-only |

### 5.2 Authoritative evidence

`DATA_MODEL.md` says archived projects “hide from pickers, keep data.” It does not say whether direct project-scoped retrieval should remain available. `PHASE-2-3-DEPENDENCY-RECOVERY-AUDIT.md` OPEN-6 explicitly leaves “project scope semantics for archived/visible papers” to Product + engineering. No Product Owner decision was found **at the time of the original audit**; the decision was recorded on 2026-11-30 in §5.5.

### 5.3 Options

**Option A — archived Projects remain retrievable (current behavior).**

- Pros: archive is non-destructive and data remains usable; existing project-scoped links/bookmarks/answers do not break; retrieval is already protected by ACTIVE workspace membership and workspace-owned filings; “hide from pickers” is satisfied.
- Cons: an archived project can still contribute to AI retrieval; “archive” does not fully retire the project from active use; direct IDs remain usable.

**Option B — archived Projects are excluded from retrieval.**

- Pros: archive means inactive for both browsing and AI; prevents stale project scope from influencing answers.
- Cons: breaks existing project-scoped links/bookmarks and any future saved project conversation; needs an explicit deterministic response (404 vs empty) and library-filter behavior; restore becomes the only way back.

### 5.4 Recommendation

**Recommend Option A for explicit Product Owner approval**, because the current documented semantics are “hide from pickers, keep data,” not “revoke reads,” and because retrieval remains workspace-authorized. This preserves existing links and avoids silently breaking retained work.

**Status: OPEN-6 = RESOLVED — Product Owner approved Option A on 2026-11-30.** The implementation behavior matches the approved decision; no runtime change is required. Archived Projects remain readable and retrievable for authorized active members, remain hidden from active pickers, reject new filings, preserve records and historical links, and remain subject to normal Workspace membership and Paper visibility authorization. Archive means completion of active project work, not removal from the Workspace's searchable research knowledge. The authoritative decision record is §5.5 and P0 `D-20`.

### 5.5 Product Owner decision record (2026-11-30) — APPROVED: Option A

> **Status: explicit Product Owner approval.** This subsection is authoritative for OPEN-6. It records the decision; it does not change runtime behavior.

**Approved semantics for an archived Project:**

| Aspect | Approved behavior |
|---|---|
| Readability | Remains readable by authorized active Workspace members |
| Retrieval | Remains eligible for authorized retrieval (`scope=project` with a direct id) |
| Pickers | Hidden from active Project pickers; the current archived project remains visible where a paper is already filed |
| Filing | Rejects new `WorkspacePaper` filings (`409 PROJECT_ARCHIVED`); unfiling remains allowed |
| Records and links | Preserves existing filings and historical links |
| Authorization | Remains subject to normal Workspace membership and Paper visibility authorization |
| Meaning | Archive completes active project work; it does not remove the project from the Workspace's searchable research knowledge |

**Implementation consistency (verified 2026-11-30):** `apps/web/lib/projects.ts` hides archived projects from default list/picker queries, rejects filing into an archived project, and resolves project-scoped papers only through visible `WorkspacePaper` rows in the authoritative workspace; `apps/web/lib/retrieval.ts` resolves an archived project id and retrieves its visible filings for an active member; the library `?project=` filter keeps an explicitly selected archived project readable. `apps/web/lib/retrieval.db.test.ts` explicitly covers “keeps an archived project's filed papers retrievable for an active member”, and `apps/web/tests/project-filing.spec.ts` covers archived readability, filing rejection and library visibility. No inconsistency with the approved decision was found, so no runtime change was made.

**Decision register:** recorded as `D-20 — Archived Project lifecycle and retrieval semantics` in `P0-product-decisions.md` §2 and §0B.

---

## 6. OPEN-7 — ResearchArea → Topic reconciliation

### 6.1 Evidence

- `P3-PRODUCT-DECISIONS.md` §0 and approval checklist: **R-05 `APPROVED` (2026-11-26)** — `Topic` is the authoritative knowledge organization substrate; use existing `Topic`, `TopicRelation`, `WorkspacePaperTopic`; do not reintroduce `KnowledgeNode`; do not create a parallel hierarchy.
- `P3-ARCHITECTURE-RECONCILIATION.md` C-07/C-09: actual P2 is the source of truth; P3 must not assume `Project`, `ResearchArea`, or `WorkspacePaper.projectId` before T2-2; `Topic` is the only implemented hierarchy/classification substrate.
- Schema inspection: only `Topic`, `TopicRelation`, `WorkspacePaperTopic` exist. No `ResearchArea`/`PaperResearchArea` model, route, service or UI exists.
- Code search: no active `ResearchArea`/`researchArea` references in `apps` or `packages` except a historical schema comment.
- Historical design text remains in `DATA_MODEL.md` §3.5–3.6 and the older roadmap/plan wording; it is not implemented schema.

### 6.2 Conclusion

**OPEN-7 = RESOLVED.** R-05 is explicit product approval that `Topic` is authoritative and a parallel hierarchy is forbidden. `Topic`/`WorkspacePaperTopic` are the canonical replacements for the roadmap’s historical `ResearchArea`/`PaperResearchArea`.

Narrow documentation corrections applied:

- `DEVELOPMENT_ROADMAP.md` Phase 2 scope/migrations/API/UI/tests/acceptance wording now names `Topic`/`WorkspacePaperTopic` and records the R-05 basis.
- `IMPLEMENTATION_PLAN.md` Phase 2 task labels now use `Topic`/`WorkspacePaperTopic`.
- `DATA_MODEL.md` §3.7 records OPEN-7 as resolved by R-05.

No database entity was renamed or deleted. Historical design sections remain labelled historical.

---

## 7. Verification results

### 7.1 Unit/API/type/lint

| Command | Result |
|---|---|
| `pnpm -r lint` | **PASS** — core, storage, db, web TypeScript clean |
| `pnpm -r test` | **PASS** — core 106; storage 2; db 37 passed/87 skipped (DB gates unset); web 963 passed/124 skipped |

### 7.2 PostgreSQL integration

Fresh `paper_viewer_p2_closure_test` (name contains “test”):

```text
P2_T01/T02/T03/T05, P3_T01/T02/T04, P4_T01–T08, P5_T01/T03/T04_TEST_DATABASE_URL=…
pnpm --filter @paper-viewer/db exec vitest run --no-file-parallelism
```

**Result: 15 files passed, 1 skipped; 123 tests passed, 1 skipped.**

Fresh `paper_viewer_p2_closure_web_test`:

```text
T2_2, T4_1, P2_T03, P4_T08, P5_T01/T03/T04_TEST_DATABASE_URL=…
pnpm exec vitest run --no-file-parallelism
```

**Result: 113 files passed, 8 skipped; 1016 tests passed, 71 skipped.**

This includes the T2-2 project DB tests and T4-1 retrieval DB tests (22/22 in the focused run).

### 7.3 Migration verification

| Check | Result |
|---|---|
| Fresh apply | **PASS** — 47 migrations |
| Pre-T2-2 DB + legacy `WorkspacePaper` + T2-2 migration | **PASS** — legacy row survived with `projectId = NULL` |
| `prisma migrate status` | **PASS** — “Database schema is up to date!” |
| `prisma migrate diff --from-url … --to-schema-datamodel … --exit-code` | **PASS** — “No difference detected.” (exit 0) |

### 7.4 Browser E2E

Environment: real PostgreSQL, `next dev`, bundled Playwright Chromium, `zh-CN`.

**Phase 2-relevant serial run (authoritative for Phase 2):**

```text
playwright test tests/topics.spec.ts tests/topics-security.spec.ts \
  tests/library-topics.spec.ts tests/project-filing.spec.ts --workers=1
```

**Result: 16/16 passed.**

Additional Phase 2-related suites:

- `workspace-isolation.spec.ts`: **12/12 passed**.
- `library-filters.spec.ts`, `paper-workspace.spec.ts`, `library-archived.spec.ts`: **12/12 passed** in a separate serial run.
- New `project-filing.spec.ts`: **6/6 passed** targeted and serial. Covers create project, file paper, library filter, member denial, cross-workspace 404/enumeration, invalid retrieval scope, archived project readability/filing rejection/library visibility, and disabled former-member revocation.

**Broader targeted run:** 45 tests, **40 passed, 5 failed**. All five failures were `area-select.spec.ts`; its fixture serves the PDF over local `http://127.0.0.1`, and the application’s HTTPS-only outbound policy rejects it with `SafeFetchError: disallowed-scheme`, so the PDF canvas never renders. This is an existing test-fixture/environment issue unrelated to Phase 2.

**Full parallel browser suite:** **106 passed, 27 failed, 12 did not run.** The failures include:

- `area-select` (5) — local HTTP PDF rejected by HTTPS-only outbound policy;
- annotation/pdf/preview/zoom suites — PDF/SSR/rendering environment issues (`window is not defined`, canvas not present);
- unrelated P4/P5 suites under parallel load;
- four Phase 2 specs (`topics`, `topics-security`, `library-topics`, `project-filing`) that **passed when rerun serially**; the project failure was an `ECONNRESET` from the overloaded dev server, not a product assertion failure.

**Conclusion:** Phase 2-relevant browser flows pass. The full suite is not green in this environment; the failures are environmental/parallelism-related and are not hidden or reclassified as Phase 2 passes. This matches the documented limitations in `P2-T06-REPORT.md`.

### 7.5 Build and Git checks

| Command | Result |
|---|---|
| `pnpm --filter @paper-viewer/web build` | **PASS** — exit 0; `/projects` and project APIs emitted |
| `git diff --check` | **PASS** — no whitespace errors |

### 7.6 Not executed / limitations

- No real external LLM or embedding provider was called; tests use configured mocks/none.
- The full parallel browser suite is not green for the environment reasons above; serial Phase 2 flows are green.
- No Phase 3 document ingestion, embedding persistence or vector retrieval was tested because none exists.

### 7.7 Closure-update verification (2026-11-30, after OPEN-6 approval)

Re-run for the OPEN-6 approval update, on the existing working tree and disposable PostgreSQL databases. No runtime code was changed.

| Check | Result |
|---|---|
| `pnpm -r lint` | **PASS** — core, storage, db, web TypeScript clean |
| `pnpm -r test` | **PASS** — core 106; storage 2; db 37 passed / 87 skipped (DB gates unset); web 963 passed / 124 skipped |
| Fresh DB integration (`paper_viewer_p2_closure_v2_test`, all 47 migrations) | **PASS** — db package `vitest run --no-file-parallelism`: 15 files passed / 1 skipped; 123 tests passed / 1 skipped |
| Fresh web integration (`paper_viewer_p2_closure_v2_web_test`, all 47 migrations) | **PASS** — `vitest run --no-file-parallelism`: 113 files passed / 8 skipped; 1016 tests passed / 71 skipped |
| Fresh migration apply (3 disposable DBs) | **PASS** — all 47 migrations applied successfully |
| Phase 2 serial browser run (`topics`, `topics-security`, `library-topics`, `project-filing`, `workspace-isolation`, `library-filters`) | **PASS** — **35/35 passed**, 1 worker, real PostgreSQL + `next dev` |
| Archived-project retrieval evidence | **PASS** — `retrieval.db.test.ts` “keeps an archived project's filed papers retrievable for an active member”; `project-filing.spec.ts` archived readability / filing rejection / library visibility |
| `pnpm --filter @paper-viewer/web build` | **PASS** — exit 0; `/projects` and project APIs emitted |
| `git diff --check` | **PASS** — no whitespace errors |

The full parallel browser suite was not re-run for this update; its previously documented environmental failures (§7.4) are unrelated to Phase 2 and are not reclassified as passes. The targeted serial Phase 2 run is the authoritative browser evidence.

---

## 8. Remaining blockers

1. **OPEN-6 — RESOLVED (2026-11-30).** The Product Owner approved Option A; no mandatory Phase 2 decision remains. See §5.5.
2. Full parallel browser suite is not green due to unrelated PDF/rendering/environment failures; Phase 2-relevant serial E2E is green. This is an environment limitation, not a Phase 2 acceptance failure.
3. The `area-select` E2E fixture needs an HTTPS-capable local PDF source or an approved test-only fetch exception; not a Phase 2 product defect.
4. Legacy arrays (`ResearchPreferences.topics/keywords`, `WorkspacePaper.tags`) remain compatibility projections by P2-T06 decision; not a Phase 2 blocker.

No cross-workspace, former-member, hidden-enumeration or paper-visibility bypass was found.

---

## 9. Phase 3 prerequisites

Phase 2 closure must be completed first. Phase 3 remains a separate decision/implementation gate:

- **OPEN-1 / D-10b** — activate persisted embeddings and define D-10a’s Phase 3 scope.
- **OPEN-2** — global vs workspace-owned Document/DocumentVersion/DocumentChunk tenancy; the current global-chunk blueprint conflicts with D-06 private bytes.
- **OPEN-3** — chunk identity and version retention across reprocessing/citations.
- **OPEN-4** — character-offset and page-coordinate semantics.
- **OPEN-8** — reuse the P1 `BackgroundTask` worker or add `ExtractionJob`.
- **OPEN-9** — embedding uniqueness/key hardening.
- Phase 3 implementation prerequisites: `apps/worker`/Docling sidecar, `Document`/`DocumentVersion`/`ExtractionJob`/`DocumentChunk`, vector-store/embedding persistence (**Qdrant intended, `D-37`; infrastructure `D-38`**), page-aware extraction, reprocessing/version cutover.

Do not begin Phase 3 implementation from this audit.

> **Post-audit update (2026-11-30):** the Phase 3 decision gate resolved the decision-level prerequisites. **D-22** (Workspace-owned document representations) and **D-10b** (Option C embedding persistence) are approved; **D-25** (active-version retrieval), **D-26** (dependency-based retention) and **D-32** (user-confirmed re-anchoring) are approved; **D-23** (citation coordinates) is an approved technical standard. **T3-0 is PASS and T3-1 is authorized independently of the vector backend.** The technical proposals D-24/D-28/D-29/D-31 remain open at engineering level. The vector-store direction is **Qdrant (`D-37`)**; the historical pgvector proposal `D-27` is **superseded in direction**, and Qdrant infrastructure remains **`D-38` (`DECISION REQUIRED`)** before T3-5/T3-5a. This audit remains the Phase 2 closure record; no implementation is claimed by the decision approval. See P0 §0D/§0E, `QDRANT_ALIGNMENT.md` and `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §0.1/§0.2.

---

## 10. Recommended next task

**Phase 2 is closed as PASS.** The next phase-level task is the **Phase 3 decision gate** (OPEN-1/OPEN-2/OPEN-3/OPEN-4/OPEN-8/OPEN-9), not Phase 3 implementation.

OPEN-6 required no runtime change because the implementation already matched the approved Option A. The future Derived Research Projects / Research Lineage capability is registered for a separate design and approval phase (`FUTURE-RESEARCH-LINEAGE.md`, P0 `D-21`, ADR-021) and is **not** part of Phase 2 or authorized for implementation.

---

## 11. Git state

**Before audit:** branch `feat/llm-api-key-encryption`, HEAD `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`; staged state empty; large pre-existing P3/P4/P5 working tree present.

**After audit:** same branch and HEAD; **staged state still empty**; no `git add`, commit, push, reset, clean, stash, rebase or destructive checkout was performed.

Audit additions/changes:

- `docs/architecture/PHASE-2-CLOSURE-AUDIT.md` (this report);
- `apps/web/tests/project-filing.spec.ts` (Phase 2 closure E2E evidence);
- factual documentation corrections in `DEVELOPMENT_ROADMAP.md`, `IMPLEMENTATION_PLAN.md`, and `DATA_MODEL.md` for OPEN-7.

No runtime feature, schema, migration, API or UI behavior was changed by this audit. Pre-existing modified/untracked files were preserved.

### 11.1 OPEN-6 approval update (2026-11-30)

**Final state after this update:** branch `feat/llm-api-key-encryption`; HEAD `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`; **staged state empty** (`git diff --cached` has 0 files); 27 modified tracked files and 90 untracked path entries in the pre-existing working tree; `git diff --check` clean. The two additions attributable to this update are the modified `docs/architecture/P0-product-decisions.md` and the new `docs/architecture/FUTURE-RESEARCH-LINEAGE.md`; the other documentation edits are in-place updates to already-modified/untracked files.

No `git add`, commit, push, reset, clean, stash, rebase or destructive checkout was performed. `.env` was created only for the disposable E2E run and removed afterwards; no application source, schema, migration, API, UI, dependency or runtime configuration was changed. All pre-existing user changes were preserved.

---

## Appendix — Primary evidence inspected

- `docs/architecture/DEVELOPMENT_ROADMAP.md` Phase 2/4
- `docs/architecture/IMPLEMENTATION_PLAN.md`
- `docs/architecture/DATA_MODEL.md` §3.2, §3.4, §3.7
- `docs/architecture/P0-product-decisions.md` §0B, §2 (`D-20`, `D-21`), §15
- `docs/architecture/ARCHITECTURAL_DECISIONS.md` ADR-021 (registered future direction)
- `docs/architecture/FUTURE-RESEARCH-LINEAGE.md` (registered future capability)
- `docs/architecture/ARCHITECTURAL_DECISIONS.md` ADR-004/005
- `docs/architecture/P0-product-decisions.md` D-02/D-06/D-07/D-10a/D-10b
- `docs/architecture/PHASE-2-3-DEPENDENCY-RECOVERY-AUDIT.md`
- `docs/architecture/T2-2-IMPLEMENTATION-REPORT.md`
- `docs/architecture/P2-knowledge-hierarchy-plan.md`
- `docs/architecture/P2-T01/T02/T03/T03.1/T04/T05/T06` reports
- `docs/architecture/P2-TOPIC-HIERARCHY.md`
- `docs/architecture/P3-PRODUCT-DECISIONS.md` R-05
- `docs/architecture/P3-ARCHITECTURE-RECONCILIATION.md` C-07/C-09
- `packages/db/prisma/schema.prisma` and `20261130120000_t2_2_projects/migration.sql`
- `packages/core/src/permissions.ts`
- `apps/web/lib/projects.ts`, `apps/web/lib/retrieval.ts`
- Project API routes, `/projects`, project picker and library page
- `apps/web/lib/projects.db.test.ts`, `apps/web/lib/retrieval.db.test.ts`
- `apps/web/tests/workspace-isolation.spec.ts`, `topics.spec.ts`, `topics-security.spec.ts`, `library-topics.spec.ts`, `library-filters.spec.ts`, `project-filing.spec.ts`
