# Research Library — L1a-05 Library UI Implementation Report

**Task:** L1a-05 only — the first usable Workspace Research Library UI.
**Status:** **VERIFIED for the WORKSPACE-only L1a-05 surface (browser acceptance executed 2026-12-01).** PRIVATE and TASK_PARTICIPANTS remain unavailable. L1a-06 has not started.
**Date:** 2026-12-01
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`

> **L1a-09 remediation note (2026-12-02):** The two L1a-04 background authorization gaps referenced in this report (queued embedding execution and deferred/cron PDF snapshots after a later scope narrowing) were subsequently remediated and independently tested under L1a-09. This report describes the state at L1a-05; PRIVATE is still not activated, and TASK_PARTICIPANTS remains unavailable. See `RESEARCH_LIBRARY_L1A_09_SECURITY_ACCEPTANCE.md`.

---

## 1. Executive summary

L1a-05 turns the existing paper-oriented `/library` page into a Workspace Library catalog driven by the canonical `LibraryResource` identity, and adds a thin `/library/[resourceId]` bridge to the existing paper workspace/PDF reader.

What changed:

- `/library` now lists `LibraryResource` rows instead of an unfiltered `WorkspacePaper` scan.
- Every list, count and facet query starts from the L1a-03 authoritative read predicate plus an active-membership gate.
- L1a-05 composes a WORKSPACE-only release gate on top of the resolver. PRIVATE rows are denied even for their owner; TASK_PARTICIPANTS remains fail-closed.
- Search supports title and author; filters include category, Library state, source, saved-by, labels, projects, topics, legacy tags, time and per-reader reading state.
- Listing is bounded and paginated (20 per page, clamped) with deterministic `createdAt desc, id desc` ordering.
- `/library/[resourceId]` authorizes the resource, verifies the required `WorkspacePaper` association and redirects to `/papers/[paperId]?from=library`. No second reader, document or file pipeline was added.
- English and Chinese catalogs, loading and error states, semantic headings, keyboard-accessible controls and responsive layouts were added/updated.

No schema, migration, API endpoint, ownership, scope-change, archive/restore control, Task Manager, TASK_PARTICIPANTS, Agent, Qdrant or embedding change was made.

---

## 2. Actual implementation scope

Implemented:

- Workspace-authenticated Library listing at `/library`.
- Workspace context display and existing navigation reuse.
- `LibraryResource`-canonical row projection: title, authors, publication year, category, Library state, source, PDF badge, saved-by, project, topics, legacy tags, labels and the viewer's reading state.
- Title/author search, category filter, Library-state filter, and the previously existing time/source/saved-by/label/project/topic/tag/reading-state filters.
- Bounded, deterministic pagination with an out-of-range clamp.
- Access-filtered category/state counts and facet vocabularies.
- `/library/[resourceId]` authorized redirect to the canonical paper workspace.
- User-facing detail link with an explicit "Open" action.
- Loading skeleton update and a Library-scoped error boundary.
- English and Chinese strings.
- Unit, component, and real-PostgreSQL integration tests.

Not implemented (explicitly out of scope):

- Ownership transfer, metadata editing, access-scope changes, PRIVATE/TASK_PARTICIPANTS enablement.
- Archive/restore controls or hard delete/purge.
- Task Manager, Task/Project reference management, non-paper resources.
- Cover generation, `LibraryResourceTopic`, Qdrant, Agent tools, embedding-pipeline changes.
- Any new retrieval infrastructure or second PDF/document pipeline.

---

## 3. Routes, components, APIs and services changed

### Routes / pages

| Path | Change |
|---|---|
| `apps/web/app/(dashboard)/library/page.tsx` | Rewritten to query `LibraryResource` through the new catalog service; workspace context, search, filters, facets, rows, pagination, empty state. |
| `apps/web/app/(dashboard)/library/[resourceId]/page.tsx` | New thin, authorized resolver/redirect to the existing paper workspace. |
| `apps/web/app/(dashboard)/library/loading.tsx` | Updated skeleton for the new header/workspace context and filter row. |
| `apps/web/app/(dashboard)/library/error.tsx` | New Library-scoped error boundary with retry. |

### Services

| Path | Change |
|---|---|
| `apps/web/lib/library-catalog.ts` | New server-side Library catalog query service: workspace gate, authoritative predicate composition, search, filters, facets, pagination, row projection, detail resolution. |
| `apps/web/lib/library-access.ts` | Exported the database type, shared 404 message/failure factory, and added `resolveLibraryWorkspaceAccess` so list surfaces share the resolver's membership/Workspace gate. Resolver behavior is unchanged. |
| `apps/web/components/more-topics.tsx` | Added optional preservation of the new catalog parameters (category, Library state, project, source, saved-by). |

### APIs

No new API route was added. The page reads through server-side services, which is the preferred pattern for authenticated server-rendered listing. The detail route validates and redirects server-side. No generic "return all resources" endpoint exists.

### Package / test configuration

- `apps/web/package.json`: added `test:library-catalog-db`.
- `apps/web/vitest.config.ts`: JSX automatic runtime so server components can be rendered in tests without a module-level React import.

No Prisma schema or migration file was changed.

---

## 4. Access-control integration details

### 4.1 Authoritative predicate remains the source of truth

`libraryCatalogReadWhere(userId)` composes:

```ts
{
  AND: [
    libraryResourceReadScopeWhere(userId), // L1a-03 authoritative read predicate
    { accessScope: { in: ["WORKSPACE"] } } // L1a-05 release gate
  ]
}
```

No UI component re-implements the scope rules. The resolver, predicate and release gate live in service code.

### 4.2 Membership gate before any catalog read

`listLibraryCatalog` first calls `resolveLibraryWorkspaceAccess(userId, workspaceId)`:

- ACTIVE membership is required;
- the Workspace must exist and not be deleted;
- ARCHIVED Workspaces remain readable, matching the resolver;
- missing/inactive membership returns `WORKSPACE_INACCESSIBLE` and the page takes the established not-found path.

The page obtains `workspaceId` from `getWorkspaceContext`; no client-provided Workspace id is trusted.

### 4.3 Detail composition

`resolveLibraryCatalogResource`:

1. calls `resolveLibraryResourceAccess` with action `read`;
2. rejects any resource whose `accessScope` is not `WORKSPACE` with the shared `404` failure (PRIVATE, TASK_PARTICIPANTS, invalid scope);
3. requires the canonical `WorkspacePaper` row and its Paper;
4. returns only `{ resourceId, paperId }`.

The redirect target `/papers/[paperId]` re-applies the existing paper/document authorization (L1a-04 composition), so a Library read never bypasses paper, document, file, annotation or Workspace membership checks.

### 4.4 Denial behaviour

Unknown, cross-Workspace, PRIVATE, TASK_PARTICIPANTS and missing-association resources all return the same message: `Library resource not found`. No title, category, owner, scope or count is exposed on a denial.

### 4.5 Archived policy

- Default list shelf is `ACTIVE`; archived resources are hidden from the default list/search.
- The Library-state filter can select `ARCHIVED` or `ALL`, matching the approved "archived hidden by default but readable" policy.
- Archived resources remain openable through the detail route.
- No archive/restore control is exposed.

---

## 5. Search and filtering implementation

### Search

- Title: Prisma `contains` with case-insensitive matching on `LibraryResource.title` (the canonicalized Paper title).
- Author: bounded parameterized raw-SQL lookup over `Paper.authors::text` producing paper ids. The main listing query still applies the authoritative read predicate, so an id from an unreadable row cannot surface.
- Search is applied before counts and pagination; inaccessible matches never enter the result set, counts or facets.

### Filters

| Parameter | Meaning | Enforcement |
|---|---|---|
| `q` | Title/author search | Scoped Prisma + bounded author lookup |
| `category` | Resource category | Validated against the enum; scoped |
| `resourceState` | Library shelf (`ACTIVE` default, `ARCHIVED`, `ALL`) | Scoped |
| `source` | arXiv / manual / conference edition / other | Nested Paper relation filter |
| `savedBy` | Original saver | `WorkspacePaper.importedById` |
| `label` | Paper label | `WorkspacePaperLabel` relation |
| `project` | Project filing | `WorkspacePaper.projectId`; invalid/foreign id yields no rows |
| `topic` | Topic plus active descendants | Existing `getTopicSubtreeIds`; invalid yields no rows |
| `tag` | Legacy tag | `WorkspacePaper.tags has` |
| `time` | Save window | `WorkspacePaper.createdAt` |
| `state` | Reader's reading state | Per-user `ReadingStateRecord` filter |

The pre-existing `state` query parameter keeps its reading-state meaning; Library state uses the separate `resourceState` parameter.

### Pagination

- Page size: 20 (`LIBRARY_PAGE_SIZE`), maximum 100.
- Offset pagination with exact `count` and deterministic ordering `createdAt desc, id desc`.
- Out-of-range pages clamp to the last page, matching the conference catalog convention.
- This is a bounded strategy, not an unbounded fetch.

### Facets and counts

- Category counts: scoped `groupBy(category)`.
- Library-state counts: scoped `groupBy(state)`.
- Source, label, project, saver, canonical-topic and legacy-tag facets: a bounded scoped scan (`LIBRARY_FACET_SCAN_LIMIT = 2000`).
- All counts and facets exclude PRIVATE, TASK_PARTICIPANTS and cross-Workspace rows.
- No suggestions, autocomplete or global counts exist.

---

## 6. Resource-to-paper navigation behaviour

- Each row links to `/library/[resourceId]`.
- The detail route authorizes before rendering anything and redirects to `/papers/[paperId]?from=library`.
- `?from=library` keeps the Library tab highlighted and gives the paper page's existing `BackButton` the correct fallback when there is no browser history.
- Browser refresh and direct navigation both work because authorization and redirect happen server-side.
- Opening a resource creates no `ResearchTask`, Project association, `TaskDeliverable`, document/file copy, scope change or ownership change.
- The existing `PaperWorkspace`/`PdfAnnotator` remains the only reader.

---

## 7. Localization and accessibility work

### Localization

Added to both `apps/web/messages/en.json` and `apps/web/messages/zh.json` in the same order:

- workspace context;
- category filter and all six category labels;
- Library-state filter and labels;
- archived badge, open action/label, resource count;
- category/archived empty states;
- pagination labels and page range;
- error title/body/retry.

`apps/web/app/messages.test.ts` now asserts that every category and shelf has both locales.

### Accessibility / UX

- Page title is `h1`; each resource title is `h2`.
- Search has an accessible label; filter dropdowns use the existing labelled listbox; pagination is a labelled `nav`.
- Visible focus styles come from the existing controls; native focus remains on links/buttons.
- Responsive rows stack on small screens and switch to a horizontal layout at `sm`.
- Empty, loading and error states are explicit.
- Touch targets reuse the existing button/link sizing; no app-shell redesign was introduced.

---

## 8. Security coverage matrix

### Resource list

| Requirement | Test | Result |
|---|---|---|
| Active member sees WORKSPACE resources | `library-catalog.db.test.ts` | PASS |
| Non-member cannot see resources | `library-catalog.db.test.ts` | PASS |
| Inactive member cannot see resources | `library-catalog.db.test.ts` | PASS |
| Cross-Workspace resources never appear | `library-catalog.db.test.ts` | PASS |
| PRIVATE resources do not appear | `library-catalog.db.test.ts` | PASS |
| TASK_PARTICIPANTS resources do not appear | `library-catalog.db.test.ts` | PASS |
| Search does not leak inaccessible titles/authors | `library-catalog.db.test.ts` | PASS |
| Counts/category/state/source/saver facets exclude inaccessible rows | `library-catalog.db.test.ts` | PASS |
| Archived resources follow the read policy | `library-catalog.db.test.ts` | PASS |
| Archived Workspace remains browsable | `library-catalog.db.test.ts` | PASS |

### Resource detail

| Requirement | Test | Result |
|---|---|---|
| Authorized member opens a WORKSPACE resource | `library-catalog.db.test.ts`, detail route test | PASS |
| Unknown resource returns not-found | `library-catalog.db.test.ts` | PASS |
| Cross-Workspace resource returns the same denial | `library-catalog.db.test.ts` | PASS |
| PRIVATE resource is denied | `library-catalog.db.test.ts`, structural guard | PASS |
| TASK_PARTICIPANTS resource is denied | `library-catalog.db.test.ts` | PASS |
| Missing WorkspacePaper association cannot be exposed | structural guard (`library-catalog-detail.test.ts`); DB composite FK makes it impossible | PASS (structural) |
| Existing paper/document authorization remains enforced | Detail redirects to `/papers/[paperId]`; paper route retains L1a-04 composition | PASS by composition (L1a-04 suite) |

The real tenant-isolation proof is PostgreSQL-backed. The two structural-guard tests cover branches that the database composite FK prevents from existing; they are not presented as substitutes for the DB security tests.

### UI

| Requirement | Test | Result |
|---|---|---|
| Library page renders | `app/(dashboard)/library/page.test.tsx` | PASS |
| Search/category/shelf filters are passed into the authorized query and links preserve search | page test | PASS |
| Empty state | page test | PASS |
| Loading state | page test | PASS |
| Error state | `library/error.test.tsx` | PASS |
| Detail navigation/redirect | `[resourceId]/page.test.tsx` | PASS |
| English and Chinese strings exist | `app/messages.test.ts` | PASS |
| Mobile layout | Chromium at 390/640/768/1024/1280px; see §8A | PASS (browser) |
| Refresh/back navigation | Chromium direct navigation, reload and paper back-navigation; see §8A | PASS (browser) |
| Loading state in a real navigation | Chromium client navigation with a delayed RSC response; see §8A | PASS (browser) |
| Error boundary in a real render | Chromium catalog failure rendered the Library error boundary; see §8A | PASS (browser) |

---

## 8A. Browser-level verification (2026-12-01)

**Verdict: PASS.** Chromium actually launched and executed 21 tests against the running Next.js application. No test was skipped or left unrun. The overall L1a-05 status is now **VERIFIED** for the WORKSPACE-only surface.

### Environment and configuration

| Item | Value |
|---|---|
| Repository / HEAD | `/home/mehd/Researcher_Lab/paper-viewer`, `feat/llm-api-key-encryption`, `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd` (unchanged) |
| App server | Next.js 15.5.19 dev server at `http://127.0.0.1:3000` |
| Browser | Playwright 1.61.0, Chromium 155.0.8059.79, `Desktop Chrome` device, headless, `zh-CN` locale |
| Database | Dedicated PostgreSQL database `paper_viewer_l1a05_e2e`, fresh `prisma migrate deploy` (51 migrations), disposable |
| Auth | Real session cookies through `/login`; one test also replaced the signed cookie with a stale foreign-workspace hint |
| Spec | `apps/web/tests/library-l1a05.spec.ts` — self-contained L1a-05 fixtures, no unrelated test infrastructure changed |
| Workers | 1 (the suite seeds and cleans one shared Workspace) |

### Commands

```bash
cd /home/mehd/Researcher_Lab/paper-viewer
createdb paper_viewer_l1a05_e2e   # disposable, empty database

cd packages/db
DATABASE_URL="postgresql://mehd@localhost:5432/paper_viewer_l1a05_e2e" \
DIRECT_URL="postgresql://mehd@localhost:5432/paper_viewer_l1a05_e2e" \
corepack pnpm exec prisma migrate deploy --schema prisma/schema.prisma
# All 51 migrations applied.

cd /home/mehd/Researcher_Lab/paper-viewer/apps/web
DATABASE_URL="postgresql://mehd@localhost:5432/paper_viewer_l1a05_e2e" \
DIRECT_URL="postgresql://mehd@localhost:5432/paper_viewer_l1a05_e2e" \
AUTH_SECRET="l1a05-browser-verification-local-secret-32bytes" \
INGEST_API_KEY="l1a05-browser-verification-ingest-key" \
APP_URL="http://127.0.0.1:3000" \
NEXT_PUBLIC_AUTO_GENERATE_INTRO="off" \
corepack pnpm exec playwright test tests/library-l1a05.spec.ts --reporter=line --workers=1
```

**Result:** `21 passed (45.4s)` — 21 PASS, 0 FAIL, 0 SKIPPED, 0 NOT RUN.

### Acceptance results exercised in the browser

| Acceptance criterion | Browser assertion | Result |
|---|---|---|
| Authenticated user opens `/library` | Direct navigation, `h1` 文库, 25 readable rows | PASS |
| Workspace context is correct | Header shows the active Workspace, not the foreign Workspace | PASS |
| Direct navigation | `/library` and `/library/[resourceId]` opened directly | PASS |
| Browser refresh | Reload keeps context and rows | PASS |
| Navigation back from a paper | Row → paper → `返回` returns to `/library?q=…` with search intact | PASS |
| Invalid/unauthorized Workspace context | Non-ACTIVE membership redirects to `/onboarding`; a stale foreign hint falls back to the readable Workspace and never selects the foreign one | PASS |
| WORKSPACE resources displayed | 25 ACTIVE rows, 20 per page, deterministic order | PASS |
| Search | Title match and author match both return exactly the expected resource; denied titles return the empty state | PASS |
| Category filter | `category=PAPER` option with the scoped count is applied | PASS |
| State filters | ACTIVE (25), ARCHIVED (1), ALL (26) with archived badge | PASS |
| Pagination | Page 2 shows 5 rows; `page=999` clamps to page 2 | PASS |
| Empty state | No-match search shows 没有匹配的论文 and the reset link returns to `/library` | PASS |
| Loading state | Client navigation with a delayed RSC response shows the 加载中 skeleton before the page | PASS |
| Error state | A failed catalog query renders 无法加载文库, the body copy and 重试 inside the app shell | PASS |
| Detail reaches the existing paper workspace | `/library/[id]` → `/papers/[paperId]?from=library`; paper `h1` visible | PASS |
| Return path to Library | Back button preserves the Library search | PASS |
| No second PDF reader | Exactly one existing annotator zoom control (`放大`) rendered | PASS |
| No Task/Project association created | `ResearchTask`, `LibraryResourceTask`, `LibraryResourceProject` counts unchanged after opening | PASS |
| Active member opens WORKSPACE resource | Owner and plain member both resolve the resource | PASS |
| Non-member cannot open | Other-Workspace user gets the not-found page with no title | PASS |
| Cross-Workspace id does not expose metadata | Denied; title never rendered | PASS |
| PRIVATE is not exposed | Owner and non-owner both get not-found; title absent from list, search, facets and HTML | PASS |
| TASK_PARTICIPANTS is not exposed | Not-found; title absent from list, search and HTML | PASS |
| Denials do not leak through counts/facets/search/navigation | Counts exclude denied rows; private label absent from facets; no denied resource ids in page HTML | PASS |
| Responsive 390 / 640 / 768 / 1024 / 1280 | Library content fits; filters, rows, buttons and long-title wrapping checked at each width | PASS (see limitation below) |
| No horizontal overflow | No overflow inside `main` at any width; page-level overflow at 640/768 is solely the pre-existing global tab row | PASS for Library; app-shell issue recorded |

### Browser-verification limitations and recordings

1. **Pre-existing global header overflow at 640/768.** The ten flat tabs in `apps/web/components/app-shell.tsx` exceed the viewport at these widths. The Library content itself does not overflow; the responsive test asserts every page-level overflow offender is inside `header`. This is an app-shell issue outside L1a-05 and was recorded, not fixed.
2. **Soft 404 for denied detail routes.** Next.js streams the dashboard shell before the page-level `notFound()` resolves, so the HTTP status is 200 while the body is the standard “404 — This page could not be found.” response. No resource title, count, scope or association is exposed. This is a framework streaming behaviour, not a Library authorization gap.
3. **NUL byte in `q`.** `?q=%00` reaches PostgreSQL's UTF-8 encoder and makes the bounded author lookup fail; the Library error boundary catches it safely. The query is not normalized. This is a minor robustness follow-up, not an acceptance blocker.
4. **Older Library e2e fixtures remain outdated.** `tests/library-filters.spec.ts` still creates `WorkspacePaper` rows without `LibraryResource`; on this run it was **2 passed / 5 failed** for that fixture reason. It predates the L1a-04 catalog requirement and was not modified. The new `library-l1a05.spec.ts` is self-contained and does not depend on those fixtures.
5. Only Chromium/Desktop Chrome was executed; Firefox, WebKit, touch emulation and real-device testing were not.
6. The application ran under `next dev`, not a production build. The production build had already passed in the implementation run.

---

## 9. Test commands and exact results

All DB suites were run sequentially against disposable PostgreSQL databases.

| Command | Result |
|---|---|
| `cd apps/web && corepack pnpm lint` | **PASS** (tsc no errors) |
| `cd apps/web && corepack pnpm vitest run` | **PASS** — 117 files passed, 17 skipped; 1010 tests passed, 150 skipped |
| `L1A05_TEST_DATABASE_URL=…/paper_viewer_l1a05_test corepack pnpm vitest run lib/library-catalog.db.test.ts` | **PASS** — 10/10 |
| `cd apps/web && corepack pnpm vitest run lib/library-catalog.test.ts` | **PASS** — 6/6 |
| `cd apps/web && corepack pnpm vitest run lib/library-catalog-detail.test.ts` | **PASS** — 2/2 |
| `cd apps/web && corepack pnpm vitest run "app/(dashboard)/library/page.test.tsx"` | **PASS** — 6/6 |
| `cd apps/web && corepack pnpm vitest run "app/(dashboard)/library/error.test.tsx"` | **PASS** — 1/1 |
| `cd apps/web && corepack pnpm vitest run "app/(dashboard)/library/[resourceId]/page.test.tsx"` | **PASS** — 3/3 |
| `cd apps/web && corepack pnpm vitest run app/messages.test.ts` | **PASS** — 7/7 |
| `L1A01_TEST_DATABASE_URL=… corepack pnpm vitest run tests/library-resource.db.test.ts` | **PASS** — 11/11 |
| `L1A02_TEST_DATABASE_URL=… corepack pnpm vitest run tests/library-resource-backfill.db.test.ts` | **PASS** — 9/9 |
| `L1A03_TEST_DATABASE_URL=… corepack pnpm vitest run lib/library-access.db.test.ts` | **PASS** — 10/10 |
| `L1A04_TEST_DATABASE_URL=… corepack pnpm vitest run lib/library-access-composition.db.test.ts` | **PASS** — 6/6 |
| `cd apps/web && corepack pnpm vitest run lib/paper-source.test.ts lib/pdf-viewer.test.ts lib/view-mode.test.ts lib/library-dedup.test.ts lib/library-resource-creation-paths.test.ts` | **PASS** — 31/31 |
| `cd packages/db && corepack pnpm build` | **PASS** (tsc no errors) |
| `corepack pnpm --filter @paper-viewer/web build` | **PASS** — production build; `/library` and `/library/[resourceId]` emitted |
| Fresh `prisma migrate deploy` on `paper_viewer_l1a05_test` | **PASS** — all 51 migrations applied |
| Fresh `prisma migrate deploy` on `paper_viewer_l1a05_e2e` | **PASS** — all 51 migrations applied (2026-12-01 browser run) |
| `cd apps/web && DATABASE_URL=… paper_viewer_l1a05_e2e … corepack pnpm exec playwright test tests/library-l1a05.spec.ts --reporter=line --workers=1` | **PASS** — 21/21 tests, 0 failed, 0 skipped, 0 not run |
| `cd apps/web && … playwright test tests/library-filters.spec.ts` (legacy Library e2e) | **2 passed / 5 failed** — outdated fixtures create `WorkspacePaper` without `LibraryResource`; not an L1a-05 product regression (see §8A limitation 4) |
| Post-verification `cd apps/web && corepack pnpm lint` | **PASS** (tsc no errors) |
| Post-verification `cd apps/web && corepack pnpm vitest run` | **PASS** — 117 files passed, 17 skipped; 1010 tests passed, 150 skipped |
| Post-verification L1a-03 / L1a-04 DB regression | **PASS** — `library-access.db.test.ts` 10/10; `library-access-composition.db.test.ts` 6/6 |
| Post-verification L1a-05 DB catalog | **PASS** — `library-catalog.db.test.ts` 10/10 |
| Full repository test suite | **NOT RUN** — only the targeted suites above plus the full `apps/web` Vitest suite were run |

The full `apps/web` Vitest run reports 17 skipped files because the database suites require explicit disposable-database environment variables; those suites were run separately above.

---

## 10. Build and lint results

| Check | Result |
|---|---|
| `apps/web` TypeScript lint | **PASS** |
| `packages/db` TypeScript build | **PASS** |
| `apps/web` Next production build | **PASS** |
| Prisma migration deploy (fresh L1a-05 test DB) | **PASS** |

No new schema or migration was added.

---

## 11. Git before/after state and changed-file summary

### Before L1a-05

- Repository verified at `/home/mehd/Researcher_Lab/paper-viewer`.
- Branch `feat/llm-api-key-encryption`; HEAD `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`.
- `git status --short`: **197** entries (76 modified, 121 untracked).

### After L1a-05 (including this report)

- `git status --short`: **210** entries (79 modified, 131 untracked), including this report.
- Delta: **+13**.
- L1a-05 accounts for **+12**. The remaining **+1** is an unrelated concurrent untracked file that appeared during this session (`docs/architecture/SOLIDTIME_REUSE_AND_INTEGRATION_ASSESSMENT.md`, timestamp 11:37). It was not created, read for implementation, modified or removed by this task; it is preserved untouched for the other workstream.

### L1a-05 files

New:

- `apps/web/lib/library-catalog.ts`
- `apps/web/lib/library-catalog.test.ts`
- `apps/web/lib/library-catalog.db.test.ts`
- `apps/web/lib/library-catalog-detail.test.ts`
- `apps/web/app/(dashboard)/library/[resourceId]/page.tsx`
- `apps/web/app/(dashboard)/library/[resourceId]/page.test.tsx`
- `apps/web/app/(dashboard)/library/error.tsx`
- `apps/web/app/(dashboard)/library/error.test.tsx`
- `apps/web/app/(dashboard)/library/page.test.tsx`
- `apps/web/tests/library-l1a05.spec.ts` (browser acceptance, added 2026-12-01)
- `docs/architecture/RESEARCH_LIBRARY_L1A_05_IMPLEMENTATION_REPORT.md`

Modified:

- `apps/web/app/(dashboard)/library/page.tsx`
- `apps/web/app/(dashboard)/library/loading.tsx`
- `apps/web/components/more-topics.tsx`
- `apps/web/lib/library-access.ts` (new file in this working tree; L1a-03/L1a-04 changes preserved)
- `apps/web/messages/en.json`
- `apps/web/messages/zh.json`
- `apps/web/app/messages.test.ts`
- `apps/web/package.json`
- `apps/web/vitest.config.ts`
- `docs/architecture/RESEARCH_LIBRARY_ARCHITECTURE_ASSESSMENT.md`

### Browser-verification update (2026-12-01)

- Repository root, branch and HEAD verified again before this verification: `/home/mehd/Researcher_Lab/paper-viewer`, `feat/llm-api-key-encryption`, `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`.
- `git status --short`: **212** entries (80 modified, 132 untracked).
- Delta since the implementation report: **+2**.
  - `+1` is `apps/web/tests/library-l1a05.spec.ts`, added by this verification.
  - `+1` is the concurrent modification of `README.md` (timestamp 11:59). It is not part of L1a-05 and was neither created, edited nor reverted by this task.
- The new spec is self-contained and does not change `playwright.config.ts`, existing fixtures or unrelated tests.
- No staged files. No commit, push, reset, clean, stash, rebase, checkout or discard was performed. Pre-existing work was preserved.



---

## 12. Known limitations

- **Facet scan cap:** source/label/project/saver/topic/tag counts are derived from at most 2000 readable resources per Workspace. Beyond that, facet counts may be a lower bound; the list total and page data remain exact.
- **Author lookup cap:** author substring matching considers at most 2000 matching paper ids per query. Title matching is not capped.
- **Search scope:** metadata/title/author only; no document full-text or retrieval integration in L1a-05.
- **Pagination:** offset pagination, not a cursor. Concurrent insertions can shift page boundaries; ordering is deterministic.
- **Category filter:** the schema/CHECK permits only `PAPER` in L1, so only that category can appear even though the filter supports all approved enum values.
- **No cover/first-page thumbnail:** rows are text-first, as allowed by the task.
- **No archive/restore or scope controls:** intentionally absent.
- **Existing e2e fixtures:** many older Playwright specs create `WorkspacePaper` rows directly without `LibraryResource`; they predate L1a-04's catalog requirement and were not updated in this stage. `tests/library-filters.spec.ts` therefore reports 2 passed / 5 failed; the self-contained `tests/library-l1a05.spec.ts` is the L1a-05 acceptance suite.
- **Browser-level checks:** mobile layout, loading, error, refresh, back-navigation, authorization and detail navigation **were executed in Chromium on 2026-12-01**; see §8A. Only Chromium/Desktop Chrome was run (no Firefox, WebKit or real device).
- **Pre-existing global header overflow at 640/768:** the ten flat tabs in `app-shell.tsx` exceed the viewport. Library content itself fits and the responsive suite asserts the overflow is header-only. Recorded as an app-shell follow-up, not fixed under L1a-05.
- **Denied detail routes use a soft 404:** Next.js streams the dashboard shell before `notFound()`, so the status is 200 while the body is the standard not-found page. No resource metadata is exposed.
- **NUL byte in `q`:** `?q=%00` makes the bounded author lookup fail and surfaces the Library error boundary. The query is not normalized; recorded as a minor robustness follow-up, not an acceptance blocker.
- **L1a-04 background gaps (as of L1a-05):** embedding execution and deferred/cron PDF snapshots did not yet re-authorize after a later scope narrowing. L1a-05 did not redesign them; they were subsequently remediated in L1a-09.

---

## 13. PRIVATE and TASK_PARTICIPANTS confirmation

- **PRIVATE is unavailable in L1a-05.** It is excluded from the list predicate, denied by the detail release gate even for its owner, and no control creates or changes PRIVATE scope.
- **TASK_PARTICIPANTS is unavailable in L1a-05.** The L1a-03 resolver continues to fail it closed; the list and detail surfaces exclude it. No task-, project-, role- or creator-based fallback was added.
- A PRIVATE or TASK_PARTICIPANTS row encountered in data fails closed as `Library resource not found`; its scope is never converted or rendered as WORKSPACE.

---

## 14. Stage boundary confirmation

- **L1a-06 and all subsequent stages (L1a-06 through L1a-11) have not been started.**
- No ownership transfer, metadata/scope editing, archive/restore workflow, Task Manager, Task Participants, reference management, non-paper resource, cover generation, Qdrant, Agent, embedding-pipeline or background authorization redesign was implemented.
- This work stops at L1a-05.

---

## 15. Verification decision (2026-12-01)

**L1a-05 is VERIFIED for the WORKSPACE-only release surface.**

- The implementation report's previously unexecuted browser criteria (navigation, refresh, back-navigation, listing, filters, search, pagination, empty/loading/error states, detail hand-off, authorization isolation, responsive widths, single reader, no Task/Project association) were all executed in Chromium and passed: **21/21**.
- Unit/component, real-PostgreSQL catalog, L1a-03 and L1a-04 regression suites and the full `apps/web` Vitest suite pass.
- The recorded follow-ups (global header overflow at 640/768, soft-404 status, NUL search input, legacy e2e fixtures) are outside the L1a-05 product surface or non-blocking robustness notes. None exposes PRIVATE or TASK_PARTICIPANTS data.

**PRIVATE remains unavailable and is not release-approved.** The two L1a-04 background authorization gaps were subsequently remediated in L1a-09; this verification did not modify them. **TASK_PARTICIPANTS remains unavailable. WORKSPACE is the only release-candidate scope.** L1a-06 has not started.
