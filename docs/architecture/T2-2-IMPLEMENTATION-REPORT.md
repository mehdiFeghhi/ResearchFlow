# T2-2 — Project Model, WorkspacePaper Filing, and Project Authorization

**Verdict:** **PASS (T2-2)** — implementation and targeted verification passed.
**Phase 2 closure:** **PASS (2026-11-30).** The functional Phase 2 matrix was covered by T2-2; the remaining `ResearchArea`/`PaperResearchArea` naming reconciliation (OPEN-7) and the fresh E2E/closure pass are now complete. See the post-closure update below and `PHASE-2-CLOSURE-AUDIT.md`.
**Date:** 2026-11-30
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`
**Scope:** P2/T2-2 plus the smallest T4-1 project-scope integration. No Phase 3 document entity, embedding persistence, vector infrastructure, citation/conversation model, or P3/P4/P5 redesign was added.

> **Post-closure update (2026-11-30):** the two gates named above are now closed. OPEN-7 is RESOLVED by R-05 and the closure-audit documentation correction. OPEN-6 is RESOLVED by explicit Product Owner approval of Option A (`PHASE-2-CLOSURE-AUDIT.md` §5.5; P0 `D-20`): archived Projects stay readable and authorized-retrievable, hide from active pickers, reject new filings, preserve records/links, and remain membership/visibility-authorized. The implementation described in this report already matches; no runtime change was required. Phase 2 is now **PASS** (`PHASE-2-CLOSURE-AUDIT.md`). The historical “closure not declared” statements below are preserved as history.

---

## 1. Verdict and summary

T2-2 is implemented end-to-end:

- a workspace-scoped, flat `Project` model;
- nullable `WorkspacePaper.projectId` with a composite tenant FK;
- project CRUD and paper filing/unfiling APIs;
- centralized project authorization (`canViewProjects`, `canManageProjects`, `canFilePaperToProject`);
- project management UI, paper-page project picker, and library project filter;
- real `scope=project` retrieval over workspace-owned filings.

Existing WorkspacePaper rows remain valid at `projectId = NULL`; the migration is additive. Cross-workspace project/paper access returns 404. Project retrieval never falls back to workspace-wide results.

**Not claimed:** full T4-1 hybrid retrieval, page-aware chunks, persisted embeddings, Phase 3, Phase 4 citation work, or Phase 5 closure.

---

## 2. Implemented scope mapped to T2-2 acceptance criteria

Authoritative source: `PHASE-2-3-DEPENDENCY-RECOVERY-AUDIT.md` §5/M1 plus `DEVELOPMENT_ROADMAP.md` Phase 2 and `DATA_MODEL.md` §3.2/§3.4.

| Acceptance criterion | Implementation | Verification |
|---|---|---|
| `Project` is workspace-scoped, flat, with name, optional description, archive state and ordering | `Project` model: required `workspaceId`, `name`, `description?`, `archived`, `sortOrder`, `createdById?`, timestamps; no `parentId` | Schema/migration review; migration applied |
| A WorkspacePaper may have nullable `projectId`; null = library root | `WorkspacePaper.projectId String?`; no backfill | Legacy-row migration rehearsal; DB tests |
| Composite tenant FK prevents cross-workspace filing | `(workspaceId, projectId) → Project(workspaceId, id)`, `ON DELETE RESTRICT` | Raw-SQL FK rejection test |
| A paper cannot be filed into a project from another workspace | Service checks project and paper by authoritative workspace; DB FK is the final boundary | DB + route tests |
| Any active member can view projects; owner/admin create, rename, archive, restore, reorder, delete | `canViewProjects` = any member; `canManageProjects` = owner/admin; enforced in every route | Core unit + route tests |
| A project picker and “file this paper” flow exist | Paper-page `ProjectPicker`; `PATCH /api/w/[workspaceId]/papers/[paperId]/project` | Typecheck/build; API route tests |
| Existing papers remain valid with `projectId = null` | Additive nullable migration, zero backfill | Pre-migration DB rehearsal: legacy row survived at NULL |
| Cross-workspace or non-member project IDs return 404 | Workspace-qualified lookups; route resolver rejects non-members; no existence oracle | Service, route, retrieval tests |
| No `ProjectMember` is created (ADR-005) | No member model, roles or invitations; project access = workspace membership | Schema review |
| Project scope resolves through workspace-owned records, applies before results, keeps Paper ACL, rejects cross-workspace ids, no fallback | `scope=project` resolver + visible `WorkspacePaper` query; 404 for missing/foreign; deterministic empty project | Retrieval DB/route tests |

---

## 3. Schema and migration

### 3.1 Schema

`packages/db/prisma/schema.prisma`:

```prisma
model Project {
  id          String   @id @default(cuid())
  workspaceId String
  name        String
  description String?
  archived    Boolean  @default(false)
  sortOrder   Int      @default(0)
  createdById String?
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  workspace       Workspace       @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  createdBy       User?           @relation("ProjectCreatedBy", fields: [createdById], references: [id], onDelete: SetNull)
  workspacePapers WorkspacePaper[]

  @@unique([workspaceId, id])
  @@index([workspaceId, archived, sortOrder])
}
```

`WorkspacePaper` adds:

```prisma
projectId String?
project   Project? @relation(fields: [workspaceId, projectId], references: [workspaceId, id], onDelete: Restrict)
@@index([workspaceId, projectId])
```

The documented `order` field is implemented as `sortOrder`, matching the existing `Topic` convention. No uniqueness constraint was invented for project names.

### 3.2 Migration

`packages/db/prisma/migrations/20261130120000_t2_2_projects/migration.sql`:

- creates `Project`;
- adds `Project_workspaceId_id_key` (composite-FK target);
- adds `Project_workspaceId_archived_sortOrder_idx`;
- adds `Project.workspaceId → Workspace` cascade and `Project.createdById → User` set-null;
- adds nullable `WorkspacePaper.projectId` and `WorkspacePaper_workspaceId_projectId_idx`;
- adds `WorkspacePaper (workspaceId, projectId) → Project (workspaceId, id)` with `ON DELETE RESTRICT`.

**Additive/safe:** no column dropped or rewritten, no applied migration edited, no backfill.

**Legacy-data rehearsal (executed):**

1. Created `paper_viewer_t22_migration`.
2. Applied all migrations **before** T2-2 (`prisma migrate deploy`).
3. Inserted `legacy-ws`, `legacy-paper`, `legacy-wp` (`WorkspacePaper` without the new column).
4. Applied the T2-2 migration.
5. Queried the row: it remained present with `projectId = NULL`.

**Retention/deletion behavior:** archive is soft and retains filings. Hard delete is allowed only for an empty project; a non-empty project returns `409 PROJECT_NOT_EMPTY`, and the RESTRICT FK prevents a concurrent filing from being silently unfiled.

---

## 4. Authorization and tenant-isolation analysis

### 4.1 Central predicates

`packages/core/src/permissions.ts`:

- `canViewProjects(role)` → `role !== null`;
- `canManageProjects(role)` → `owner | admin`;
- `canFilePaperToProject(role)` → `role !== null`.

No `ProjectMember` or project-specific role system was introduced (ADR-005).

### 4.2 Route-level enforcement

All project routes call `resolveApiWorkspace` (which requires an ACTIVE membership and a non-deleted workspace) and then the central predicate:

- `GET /api/w/[workspaceId]/projects` → read;
- `POST /api/w/[workspaceId]/projects` → owner/admin + writable;
- `GET /api/w/[workspaceId]/projects/[projectId]` → read;
- `PATCH/DELETE /api/w/[workspaceId]/projects/[projectId]` → owner/admin + writable;
- `GET/PATCH /api/w/[workspaceId]/papers/[paperId]/project` → read / file.

Former/disabled members are rejected by the existing workspace resolver before any project service call. Archived workspaces reject writes with the existing 403 behavior.

### 4.3 Tenant isolation

- Every project lookup is `where: { id, workspaceId }`; a foreign id is reported as `PROJECT_NOT_FOUND` (404), not as an empty project.
- The composite FK `(workspaceId, projectId)` makes a cross-workspace filing impossible even if application code regresses. A raw SQL attempt was tested and rejected.
- Filing requires a visible `WorkspacePaper` in the authoritative workspace; a foreign/missing paper is `PAPER_NOT_FOUND` (404).
- A project is never an authorization shortcut: project retrieval reads only `state = "visible"` `WorkspacePaper` rows in the same workspace. It does not add digest/shared-catalog papers that were never filed.
- No project response contains another workspace’s name, count or paper rows.

### 4.4 Deliberate product choices / ambiguities

- **Filing role:** the documents define project *management* as owner/admin but do not separately define filing. Filing/unfiling follows the existing paper-topic curation rule (`canAssociatePaperTopic`, any active member). This is documented rather than silently treated as management.
- **Archived projects:** archive hides a project from default pickers but retains data. Direct project reads and project-scoped retrieval by an active member remain allowed. **RESOLVED 2026-11-30:** Product Owner approved this behavior as Option A (OPEN-6); see `PHASE-2-CLOSURE-AUDIT.md` §5.5 and P0 `D-20`.
- **Project names:** no authoritative uniqueness rule, so duplicates are allowed; ordering is deterministic (`sortOrder`, name, id).

---

## 5. API and UI changes

### 5.1 APIs

| Route | Behavior |
|---|---|
| `GET/POST /api/w/[workspaceId]/projects` | list active projects / create (owner/admin) |
| `GET/PATCH/DELETE /api/w/[workspaceId]/projects/[projectId]` | read / update-archive-reorder / delete empty project |
| `GET/PATCH /api/w/[workspaceId]/papers/[paperId]/project` | read filing / file or unfile |

All bodies are strict Zod schemas; unknown fields (including a client `workspaceId`) are rejected with 400. Service errors map to stable `{ error, code }` responses.

### 5.2 UI

- `/projects` — create, rename/describe, archive/restore, delete-empty, paper counts; OWNER/ADMIN actions only.
- Paper page — `ProjectPicker` next to labels; selecting “Library root” unfiles; archived current project is still shown and unfiling remains possible.
- Library — `?project=` filter, project count, archived-project suffix, row project badge, empty/invalid-project messaging.
- Navigation — “Projects” entry.
- Localization — English and Chinese keys added; messages test passed.

No Topic or Knowledge Graph behavior was changed.

---

## 6. Retrieval integration

`apps/web/lib/retrieval.ts`:

- `scope=project` now requires `scopeId` (400 if missing).
- The resolver calls `getProjectPaperRefs`, which:
  - looks up the project by `(id, workspaceId)`; missing/foreign → `404 PROJECT_NOT_FOUND`;
  - queries only visible `WorkspacePaper` rows with that `projectId` in the authoritative workspace;
  - applies the existing 25-paper bound.
- An empty project returns a deterministic empty result (`paperCount: 0`, `chunkCount: 0`, `items: []`), not a workspace fallback.
- The existing Paper ACL path, workspace scope, lexical ranking, optional dense rerank, fallback behavior and limits are unchanged.
- Archived projects remain directly retrievable by an active member because archive retains data; this is explicit, not a fallback.

The API route now validates `scopeId` for project scope. The previous `501 PROJECT_SCOPE_UNAVAILABLE` branch is gone.

**Not claimed:** this does not complete hybrid dense retrieval, page-aware chunks, persisted vectors or Phase 3.

---

## 7. Tests executed and exact results

### 7.1 Unit/type/lint

| Command | Result |
|---|---|
| `pnpm -r lint` | PASS — core, storage, db, web TypeScript checks all clean |
| `pnpm --filter @paper-viewer/core test` | PASS — 14 files, 106 tests |
| `pnpm -r test` | PASS — core 106; storage 2; db 37 passed/87 skipped (DB gates unset); web 963 passed/124 skipped |
| `pnpm --filter @paper-viewer/web test` | PASS — 107 files passed, 14 skipped; 963 tests passed, 124 skipped |

The skipped tests are the existing environment-gated PostgreSQL suites; they were run separately below.

### 7.2 PostgreSQL integration

Fresh databases were created and migrated with `prisma migrate deploy` (47 migrations).

**T2-2 + T4-1 targeted suites:**

```text
T2_2_TEST_DATABASE_URL=… T4_1_TEST_DATABASE_URL=…
pnpm exec vitest run --no-file-parallelism lib/projects.db.test.ts lib/retrieval.db.test.ts
```

Result: **2 files passed, 22 tests passed** (9 project tests + 13 retrieval tests).

**Full web suite with all existing DB gates pointed at a disposable DB:**

```text
T2_2_TEST_DATABASE_URL, T4_1_TEST_DATABASE_URL, P2_T03_TEST_DATABASE_URL,
P4_T08_TEST_DATABASE_URL, P5_T01/T03/T04_TEST_DATABASE_URL=…
pnpm exec vitest run --no-file-parallelism
```

Result: **113 files passed, 8 skipped; 1016 tests passed, 71 skipped.**

**Full `packages/db` suite with all existing DB gates:**

```text
P2_T01/T02/T03/T05, P3_T01/T02/T04, P4_T01–T08, P5_T01/T03/T04_TEST_DATABASE_URL=…
pnpm --filter @paper-viewer/db exec vitest run --no-file-parallelism
```

Result: **15 files passed, 1 skipped; 123 tests passed, 1 skipped.**

> A first attempt ran these DB suites in parallel against one database and failed because several existing suites intentionally `TRUNCATE` shared tables in `beforeEach`. That was a test-isolation artifact, not a code failure. The serialized rerun on a fresh database passed as reported. The repository’s DB suites must not share one database concurrently.

### 7.3 Migration checks

| Command | Result |
|---|---|
| `prisma migrate deploy` on fresh DB | PASS — 47 migrations applied |
| Pre-T2-2 DB + legacy `WorkspacePaper` insert + T2-2 migrate | PASS — row survived with `projectId = NULL` |
| `prisma migrate status` | PASS — “Database schema is up to date!” |
| `prisma migrate diff --from-url … --to-schema-datamodel … --exit-code` | PASS — “No difference detected.” (exit 0) |

### 7.4 Build and whitespace

| Command | Result |
|---|---|
| `pnpm --filter @paper-viewer/web build` with build-only env | PASS — exit 0; `/projects`, `/api/w/[workspaceId]/projects`, `/api/w/[workspaceId]/papers/[paperId]/project` emitted |
| `git diff --check` | PASS — no whitespace errors |

### 7.5 Not executed

- Playwright/browser E2E (including project create/file/filter and multi-workspace switching E2E) was **not run**. No browser E2E environment was started.
- No manual UI screenshot/accessibility audit was performed.

---

## 8. Known limitations and unresolved decisions

1. **E2E/visual verification is pending.** Unit, route, DB and build checks pass, but the project picker/filter/manage page were not exercised in a browser during this task.
2. **Archived-project retrieval (OPEN-6): RESOLVED (2026-11-30).** The Product Owner approved Option A: direct project-scoped reads/retrieval remain allowed for active members; archived projects hide from active pickers and reject new filings. See `PHASE-2-CLOSURE-AUDIT.md` §5.5 and P0 `D-20`.
3. **Filing role:** filing is open to any active member, following the existing paper-topic rule. The documents do not state a separate filing restriction.
4. **Project name uniqueness:** duplicates are allowed because no authoritative constraint exists.
5. **No project audit/activity events:** T2-2 did not require them; the existing AuditAction/Activity vocabularies were not expanded.
6. **No project links to reports/findings/tasks:** those historical sketches remain future work; no schema was invented.
7. **T4-1 remains PARTIAL:** project scope is real, but page-aware `DocumentChunk`/`Embedding`, independent dense retrieval and full hybrid RRF remain Phase 3/4 work. Project retrieval uses the existing 25-paper/20-chunk/400-candidate/24-dense bounds.
8. **Naming reconciliation (OPEN-7):** `ResearchArea`/`PaperResearchArea` remain implemented as `Topic`/`WorkspacePaperTopic`; the roadmap wording still needs product/architecture ratification.
9. **Out-of-scope decisions remain untouched:** global vs workspace chunks, D-10b activation, chunk identity/version retention, and offset/page-coordinate semantics.

---

## 9. Updated Phase 2 completion matrix

Legend: **PASS** = implemented and verified in this task or prior evidence; **PASS (existing)** = prior implementation, not re-exercised end-to-end here; **OPEN** = documentation/product gate.

| Phase 2 criterion | State | Evidence / note |
|---|---|---|
| Session-carried workspace + switcher | PASS (existing) | P1 sessions/switcher; not re-run as browser E2E |
| Membership administration | PASS (existing) | P1 roles/removal/last-owner protection |
| `Project` entity, flat, workspace-scoped | **PASS** | T2-2 schema/migration/service/routes |
| `WorkspacePaper.projectId` nullable, zero backfill | **PASS** | Migration; legacy-row rehearsal |
| Project CRUD APIs | **PASS** | Project routes + route tests |
| Paper-to-project filing/unfiling | **PASS** | Service/API/UI + DB/route tests |
| Project authorization / 404 isolation | **PASS** | Core predicates + route/service/DB tests |
| Project picker + library project filter | **PASS** | Implemented; build/typecheck; E2E pending |
| ResearchArea hierarchy | PASS via `Topic` | R-05; naming reconciliation OPEN-7 |
| PaperResearchArea M2M | PASS via `WorkspacePaperTopic` | P2-T03/T05; naming reconciliation OPEN-7 |
| Library area/topic filter | PASS (existing) | P2-T05 |
| Existing libraries unaffected | **PASS** | Nullable column, no backfill; migration rehearsal |
| Cross-workspace access → 404 | **PASS** | Route, service, DB and retrieval tests |
| Project-scoped retrieval (T4-1/M2) | **PASS for project scope** | Real project scope + 404/empty/no-fallback tests; T4-1 overall still PARTIAL |
| Full Phase 2 E2E/closure pass | **PASS (2026-11-30)** | Playwright not run in T2-2 itself; later closure audit ran the Phase 2-relevant serial E2E (35/35) and recorded the verdict in `PHASE-2-CLOSURE-AUDIT.md` §7.7 |

**Overall Phase 2 verdict:** **PASS (2026-11-30).** T2-2 was the last functional slice; OPEN-6 approval and OPEN-7 reconciliation closed the remaining gates. The historical T2-2-only verdict was “functional matrix covered; closure not declared” — T2-2 passing alone is still not treated as Phase 2 closure; the closure audit is authoritative.

---

## 10. Git state and change preservation

**Before implementation:** branch `feat/llm-api-key-encryption`, HEAD `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`; staged state empty; a large pre-existing P3/P4/P5 working tree was present.

**After implementation:** same branch and HEAD; **staged state still empty**; no `git add`, commit, push, reset, clean, stash, rebase or destructive checkout was performed. Pre-existing modified/untracked files were preserved.

**T2-2 files added/modified:**

- `packages/db/prisma/schema.prisma`
- `packages/db/prisma/migrations/20261130120000_t2_2_projects/migration.sql`
- `packages/core/src/permissions.ts`
- `packages/core/tests/permissions.test.ts`
- `apps/web/lib/projects.ts`
- `apps/web/lib/project-api.ts`
- `apps/web/lib/retrieval.ts`
- `apps/web/lib/projects.db.test.ts`
- `apps/web/app/api/w/[workspaceId]/projects/route.ts` (+ test)
- `apps/web/app/api/w/[workspaceId]/projects/[projectId]/route.ts` (+ test)
- `apps/web/app/api/w/[workspaceId]/papers/[paperId]/project/route.ts` (+ test)
- `apps/web/app/api/w/[workspaceId]/retrieval/route.ts` (+ test)
- `apps/web/app/(dashboard)/projects/page.tsx`
- `apps/web/app/(dashboard)/library/page.tsx`
- `apps/web/app/(dashboard)/papers/[paperId]/page.tsx`
- `apps/web/components/project-manager.tsx`
- `apps/web/components/project-picker.tsx`
- `apps/web/components/paper-workspace.tsx`
- `apps/web/components/app-shell.tsx`
- `apps/web/messages/en.json`, `apps/web/messages/zh.json`
- `docs/architecture/DATA_MODEL.md`, `IMPLEMENTATION_PLAN.md`, `DEVELOPMENT_ROADMAP.md`, `ARCHITECTURAL_DECISIONS.md`, `P4-T4-1-IMPLEMENTATION-REPORT.md`
- this report

**Working-tree status:** the T2-2 files are mixed with the pre-existing P3/P4/P5 changes listed by `git status`; none of those unrelated changes were staged, discarded or rewritten.

**Final checks:** `git diff --check` → clean. `git status --short` shows only modified/untracked files, no staged entries.
