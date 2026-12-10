# M6 Execution Log — End-to-End Retrieval Integration & Research Workflow

**Status:** IN PROGRESS
**Date:** 2026-12-11
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m6` (isolated worktree)
**Feature branch:** `feat/m6-e2e-workflow`
**Integration branch:** `main`
**Baseline:** `7836a3f` (M5 delivered)
**Canonical source of truth:** PostgreSQL
**Derived index:** Qdrant

> This log records actual commands, decisions, evidence and failures as M6
> progresses. It is not a substitute for `M6-FINAL-VERIFICATION.md`.

---

## 1. Initial Git state (Phase 0)

Commands:

```bash
git worktree list
git branch --show-current
git rev-parse HEAD
git status --porcelain=v1
git ls-remote origin refs/heads/main
```

Observed:

```text
/home/mehd/Researcher_Lab/paper-viewer     ff0436b [feat/m2-multilingual-lexical]  (dirty, unrelated)
/home/mehd/Researcher_Lab/paper-viewer-m4  7836a3f [main]                         (clean)
/home/mehd/Researcher_Lab/paper-viewer-m5  1e143f9 [feat/m5-embedding-service]

origin/main = 7836a3f6094fe39876e3097c352b58aa69bbeae5
```

M6 is implemented in a new isolated worktree:

```text
/home/mehd/Researcher_Lab/paper-viewer-m6
  branch feat/m6-e2e-workflow
  HEAD 7836a3f
```

The original dirty worktree was not modified. No reset, clean, restore, stash
or broad add was used.

---

## 2. Baseline test run (before changes)

```bash
corepack pnpm install --frozen-lockfile
corepack pnpm --filter @paper-viewer/db prisma:generate
corepack pnpm --filter @paper-viewer/web test
```

Result:

```text
Test Files  166 passed | 39 skipped (205)
Tests       1399 passed | 419 skipped (1818)
```

DB-backed suites were skipped in this run because no disposable database was
configured yet. They are run later with `T3_5_TEST_DATABASE_URL` /
`T3_7_TEST_DATABASE_URL`.

---

## 3. Product architecture map

### 3.1 Routes (pages)

| Route | Purpose |
|---|---|
| `/today` | Home / digest |
| `/library` | Library catalog + upload/URL import |
| `/papers/[paperId]` | Paper workspace + PDF reader |
| `/projects`, `/w/[workspaceId]/projects` | Projects |
| `/topics`, `/topics/graph` | Topics |
| `/tasks`, `/w/[workspaceId]/work/tasks` | Research tasks |
| `/contributions` | Contributions feed |
| `/reports` | Research outputs |
| `/w/[workspaceId]/journey` | Research Journey |
| `/settings/*` | Settings |

### 3.2 Retrieval APIs

| API | Status |
|---|---|
| `POST /api/w/[workspaceId]/retrieval/v2` | Implemented, M1–M4 contracts, **no frontend consumer** |
| `GET /api/w/[workspaceId]/papers/[paperId]/processing` | Implemented |
| `POST /api/papers/[paperId]/comments` | Implemented (supports `pageNumber`, `quotedText`) |
| `POST /api/papers/[paperId]/annotations` | Implemented (requires selection geometry) |
| `PATCH /api/w/[workspaceId]/papers/[paperId]/project` | Implemented |
| `POST /api/w/[workspaceId]/papers/[paperId]/topics` | Implemented |
| `POST /api/w/[workspaceId]/journey/paths/[pathId]/nodes` | Implemented (PAPER/TASK/TOPIC/REPORT/FINDING) |

### 3.3 Key modules

- `apps/web/lib/retrieval-v2/service.ts` — canonical hybrid retrieval.
- `apps/web/lib/retrieval-v2/citation.ts` — typed citation from revalidated chunk.
- `apps/web/lib/documents/document-processing-status.ts` — extraction + embedding summary.
- `apps/web/components/paper-processing-status.tsx` — processing badge.
- `apps/web/components/paper-workspace.tsx` + `pdf-annotator.tsx` — reader and page jump.
- `apps/web/components/paper-upload-form.tsx` — ingestion feedback.
- `apps/web/lib/embedding/*` — M5 URL-based embedding service.

---

## 4. Phase 1 — End-to-end gap analysis

### Stage A — Research Workspace

**PASS.** `AppShell`, workspace switcher, `getWorkspaceContext` and the
`/w/[workspaceId]` authoritative tree enforce membership. Roles unchanged.

### Stage B — Add Research Material

**PASS.** `PaperUploadForm` supports file upload and URL/arXiv import through
`POST /api/papers`; dedup merges into the existing library row; publisher-block,
storage and persistence failures are surfaced as actionable messages.

### Stage C — Document Intelligence

**PARTIAL (P1).**

- The backend lifecycle is complete (M1–M5).
- `getPaperProcessingStatus` already returns an `embedding` summary
  (`status`, `embeddedChunks`, `syncedChunks`, `current`), but
  `PaperProcessingStatus` ignores it. A document whose extraction is READY but
  whose embedding/indexing is still pending is labelled simply “Ready”, which
  implies searchable. This is the core Stage C gap.
- `NO_EXTRACTABLE_TEXT` is represented and shown; unsupported documents
  terminate deterministically (no indefinite PROCESSING).
- Correction: show extraction and embedding/indexing readiness as separate,
  explicit states without changing the canonical state machine.

### Stage D — Retrieval Experience

**FAIL / NOT IMPLEMENTED (P0).**

- `POST /api/w/[workspaceId]/retrieval/v2` exists and is covered by M1–M4 tests.
- No page, component or client calls it. There is no search input, scope
  selector, result list, pagination, loading, empty or error UI.
- Correction: add a Workspace-scoped search page and client that consumes the
  existing API. No second retrieval pipeline.

### Stage E — Citation Inspection

**PARTIAL (P0, coupled to D).**

- The M4 typed citation contract is canonical and already returned by the API.
- The paper reader already supports page jumps (`registerScrollToPage`) and an
  outline, but the paper page does not accept a target page, and no retrieval
  result links to it.
- Correction: accept `?page=` on the paper page, scroll the existing viewer to
  that page once loaded, and link each result to it. No fabricated highlight.

### Stage F — Use Retrieval Results in Research Activities

**FAIL / NOT IMPLEMENTED (P1).**

- No UI moves evidence into an existing activity.
- Existing primitives: comments (`pageNumber` + `quotedText`), annotations
  (require selection geometry), projects, topics, journey, tasks.
- Correction: from a result, (a) open the canonical source at the cited page,
  and (b) save an evidence note into the existing Discussion activity, anchored
  to the canonical page and quoted excerpt.
- Deliberate decision: do **not** auto-create a highlight from
  `DocumentChunk.bbox`. The unpdf fallback emits a page-wide conservative
  block, and the canonical bbox coordinate system (PDF points, top-left) is not
  the PDF.js coordinate system the highlighter consumes. Fabricating a highlight
  from it would violate the M4 citation/geometry contract. Page-level navigation
  plus an evidence note preserves source context without inventing geometry.

### Stage G — UX consistency

**PARTIAL (P2).** Navigation has no Search entry; add one. Reuse existing
visual language, states and terminology.

### Stage H — Authorization and data integrity

**PASS (backend), to re-verify with M6 UI.** Every new read uses the existing
authorized retrieval API; every new mutation reuses the existing comment API,
which enforces `canMutatePaperForUser`. No new authorization model is added.

### Priority summary

| ID | Priority | Issue |
|---|---|---|
| M6-01 | P0 | No retrieval UI |
| M6-02 | P0 | No result → source page navigation |
| M6-03 | P1 | Processing badge does not distinguish extraction from searchable |
| M6-04 | P1 | No retrieval → research activity workflow |
| M6-05 | P2 | Search not discoverable in navigation |

---

## 5. Implementation decisions

1. Add `/search` as a dashboard-level page (session Workspace), matching
   `/library`, `/topics`, `/reports`. The client calls the existing
   `/api/w/{workspaceId}/retrieval/v2`.
2. Scope selector: Workspace (default), Project (active projects), Paper
   (bounded visible papers). No new scope semantics.
3. Results render the canonical M4 fields only: excerpt, paper title, page
   range, section path, block kind, retrieval channel. No internal ids.
4. Pagination uses the M4 signed cursor; “Load more” appends without reordering.
5. Errors map the M1–M4 error codes to safe user messages; raw server errors and
   secrets are never rendered.
6. Paper page accepts `?page=` and scrolls the existing reader after load.
7. Evidence note reuses `POST /api/papers/{paperId}/comments` with the canonical
   page and quoted excerpt.
8. Processing badge adds an explicit searchable/embedding line derived from the
   existing `embedding` summary.

---

## 6. Implementation sequence

### 6.1 Retrieval page and client

- `apps/web/app/(dashboard)/search/page.tsx`
  - session-Workspace resolution (same rule as Library/Topics/Reports);
  - bounded active-project options via `listProjects`;
  - bounded (200) visible-paper options via the library read-scope predicate.
- `apps/web/components/retrieval-search.tsx`
  - query + scope form (Workspace / Project / Paper);
  - canonical `POST /api/w/{workspaceId}/retrieval/v2` call;
  - loading, results, empty, pagination, coverage, degradation and error states;
  - result cards with excerpt, paper title, page range, section, channel;
  - “Open source”, “Copy reference”, “Save evidence”;
  - pagination reuses the exact request that produced the current results, so a
    half-edited form cannot mismatch the signed cursor.
- `apps/web/components/app-shell.tsx` — Search navigation entry.
- `apps/web/messages/en.json`, `apps/web/messages/zh.json` — `search` namespace
  and `nav.search`; no untranslated fallback.

### 6.2 Citation-to-source navigation

- `apps/web/lib/retrieval-source-link.ts`
  - `parsePositivePage` (positive integer only);
  - `paperSourceHref` (`/papers/{id}?from=search&page=N`);
  - `parsePaperTab` (known sidebar tabs only).
- `apps/web/app/(dashboard)/papers/[paperId]/page.tsx` — reads `page` and `tab`.
- `apps/web/components/paper-workspace.tsx` — one-shot scroll to the canonical
  page after the PDF document loads; optional initial sidebar tab.

### 6.3 Processing status

- `apps/web/components/paper-processing-status.tsx` — adds a search-readiness
  line derived from the existing `embedding` summary (`Searchable`,
  `Indexing for search…` with progress, `Search indexing failed`,
  `Not indexed for search`, `Search index is for an older version`).
- The extraction state machine and database schema are unchanged.

### 6.4 Research activity integration

- The result “Save evidence” action creates a paper-level comment with the
  canonical page number and quoted excerpt through the existing comments API.
- The saved note opens in the paper reader’s Discussion tab via `?tab=comments`.
- No annotation is synthesized from chunk geometry (see §7).

---

## 7. Problems and resolutions

| Problem | Resolution |
|---|---|
| Retrieval API existed with no UI consumer | Added `/search` as a thin client over the existing endpoint; no second pipeline. |
| Paper page could not target a page | Added `?page=` parsing + one-shot reader scroll; no fabricated highlight. |
| `?tab=comments` needed for evidence | Added a bounded tab parser and initial tab state. |
| Processing badge implied searchable at extraction READY | Added an explicit search-readiness line from the existing embedding summary. |
| Pagination could mismatch an edited query | “Load more” replays the exact stored request, not the live form state. |
| Chunk bbox is page-wide for the unpdf fallback and uses a different coordinate system than the highlighter | Did not auto-create annotations; used page-level navigation + an evidence comment instead. |
| DB test initially used the global Prisma singleton | Passed the disposable client explicitly to the service and authorization helper. |
| Playwright workspace-isolation file tests expect private storage | Two file-route assertions fail without S3/MinIO; unrelated to M6 and documented. |

---

## 8. Test evidence

### 8.1 Unit and component

```bash
corepack pnpm --filter @paper-viewer/web exec vitest run \
  lib/retrieval-source-link.test.ts \
  components/retrieval-search.test.tsx \
  components/paper-processing-status.test.tsx
```

```text
Test Files  3 passed (3)
Tests       25 passed (25)
```

### 8.2 M6 retrieval workflow (real PostgreSQL)

```bash
T3_5_TEST_DATABASE_URL=postgresql://mehd@127.0.0.1:5432/m6_e2e_test \
AUTH_SECRET=... \
corepack pnpm --filter @paper-viewer/web exec vitest run \
  lib/retrieval-v2/m6-workflow.db.test.ts
```

```text
Test Files  1 passed (1)
Tests       4 passed (4)
```

Covers: canonical evidence + typed citation, source-link target, missing
geometry is explicit (not fabricated), cursor pagination without duplicates,
cross-workspace retrieval/mutation denial, tampered cursor rejection.

### 8.3 Browser acceptance (Playwright, real dev server + PostgreSQL)

```bash
cd apps/web
DATABASE_URL=postgresql://mehd@127.0.0.1:5432/m6_e2e_test \
AUTH_SECRET=... INGEST_API_KEY=... \
corepack pnpm exec playwright test tests/search-workflow.spec.ts --workers=1
```

```text
3 passed
```

Journeys:

1. Sign in → `/search` → search → result excerpt/page → open source at
   `/papers/{id}?from=search&page=1`.
2. Save evidence → note appears in the paper’s Discussion (`?tab=comments`).
3. A foreign Workspace retrieval request returns 404.

### 8.4 Full web suite (disposable PostgreSQL + real BGE-M3 + real Qdrant)

```bash
T3_5_TEST_DATABASE_URL=postgresql://mehd@127.0.0.1:5432/m6_e2e_test \
T3_7_TEST_DATABASE_URL=postgresql://mehd@127.0.0.1:5432/m6_e2e_test \
AUTH_SECRET=... \
EMBEDDING_SERVICE_TEST_URL=http://127.0.0.1:8001 \
EMBEDDING_SERVICE_TEST_API_KEY=... \
QDRANT_TEST_URL=http://127.0.0.1:16334 \
QDRANT_TEST_API_KEY=... \
corepack pnpm --filter @paper-viewer/web test
```

```text
Test Files  174 passed | 34 skipped (208)
Tests       1483 passed | 357 skipped (1840)
```

Includes the M5 real BGE-M3 + Qdrant integration (2), the M4 retrieval DB suite
(38), the real Qdrant client suite (6), the M6 retrieval workflow (4) and the
new UI tests.

### 8.5 Package suites and static checks

```text
@paper-viewer/core:    195 passed
@paper-viewer/db:      110 passed | 205 skipped
@paper-viewer/storage:   2 passed
pnpm -r lint:          PASS
git diff --check:      PASS
```

### 8.6 Playwright authorization regression

```bash
corepack pnpm exec playwright test tests/workspace-isolation.spec.ts tests/auth.spec.ts
```

```text
12 passed, 2 failed
```

The two failures are the private-PDF file-route assertions (`307` expected,
`404` received) because this environment has no S3/MinIO configured. They are
pre-existing environment limitations, not M6 changes.

---

## 9. Known limitations

1. Page navigation requires a readable PDF; without stored bytes the paper still
   opens but there is no page to scroll to.
2. M6 does not auto-create precise annotations from chunk geometry. The unpdf
   fallback emits page-wide blocks and the canonical bbox uses PDF points with a
   top-left origin, not the highlighter’s coordinate system. Fabricating a
   highlight would violate the M4 geometry contract.
3. The search page is session-Workspace scoped, like Library/Topics/Reports; it
   is not a cross-workspace global search.
4. Dense coverage depends on the M5 embedding service and Qdrant. Without them
   the page still works lexically and states the degradation.
5. The Playwright private-storage assertions are environment-blocked (no S3).
6. No semantic-quality benchmark, model comparison or ranking change was made.

---

## 10. Git delivery record

- Feature branch: `feat/m6-e2e-workflow`.
- Feature commit: `d1e51848eaa7aa0b9a7a867c1dffb6849cab1722`
  (`feat(retrieval): connect end-to-end research search workflow`).
- Feature push: `origin/feat/m6-e2e-workflow` verified at the same SHA.
- Integration branch before merge: `main` =
  `7836a3f6094fe39876e3097c352b58aa69bbeae5`.
- Merge strategy: `git merge --no-ff`.
- Merge commit: `f68148a03d94e681b939719c6225fb373eac3a61`.
- Post-merge tree equality: feature and `main` trees are both
  `267a4c0d3ec57348b3c147b9297eebc12456bdf1`.
- Post-merge checks: `pnpm -r lint` PASS; full web suite with disposable
  PostgreSQL, real BGE-M3 service and real Qdrant PASS
  (1484 passed / 357 skipped); `git diff --check` PASS.
- Remote `main` after merge: `f68148a03d94e681b939719c6225fb373eac3a61`.
- A delivery-record documentation commit follows on `main`; the final report
  records the resulting remote SHA.
- No force-push, reset, clean, stash or broad add was used.
- Original dirty worktree `/home/mehd/Researcher_Lab/paper-viewer` remains on
  `feat/m2-multilingual-lexical` at `ff0436b` with unrelated work preserved.
