# M6 Final Verification — End-to-End Retrieval Integration & Research Workflow

**Status:** `PASS WITH DOCUMENTED LIMITATIONS`
**Date:** 2026-12-11
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m6` (isolated worktree)
**Feature branch:** `feat/m6-e2e-workflow`
**Integration branch:** `main`
**Baseline:** `7836a3f` (M5 delivered)
**Canonical source of truth:** PostgreSQL
**Derived index:** Qdrant

> M6 is an integration and product-workflow milestone. It does not change the
> M1–M5 retrieval ranking, embedding model, payload or pagination contracts.

---

## 1. Final verdict

**`PASS WITH DOCUMENTED LIMITATIONS`**

The primary journey was demonstrated in a real browser against a real
PostgreSQL database:

```text
sign in → /search → query → canonical result → open source at cited page
        → save evidence note → note visible in the paper's Discussion
```

| Acceptance criterion | Result |
|---|---|
| Primary document ingestion journey functional | **PASS** (existing, verified) |
| Processing status accurately represented | **PASS** (extraction + search readiness) |
| Processed documents become searchable | **PASS** |
| Retrieval uses the existing M1–M5 architecture | **PASS** |
| Search results understandable and actionable | **PASS** |
| Citations resolve to canonical source information | **PASS** |
| Navigate from a result to its source document | **PASS** (page-level URL; see limitations) |
| At least one retrieval → research-activity workflow | **PASS** (evidence note in Discussion) |
| Failure and empty states understandable | **PASS** |
| Workspace isolation verified | **PASS** |
| Relevant end-to-end tests pass | **PASS** |
| M1–M5 regression contracts intact | **PASS** |
| Audit documentation complete | **PASS** |
| Feature push verified | **PASS** |
| Merge + remote SHA verified | **PASS** |

---

## 2. Initial gap analysis and resolution

| ID | Priority | Gap | Resolution |
|---|---|---|---|
| M6-01 | P0 | No retrieval UI consumed the canonical API | `/search` page + `RetrievalSearch` client |
| M6-02 | P0 | No result → source navigation | `?page=` on the paper page + reader scroll |
| M6-03 | P1 | Processing badge did not distinguish extraction from searchable | Explicit search-readiness line from the existing embedding summary |
| M6-04 | P1 | No retrieval → research-activity workflow | Evidence note in the existing Discussion activity |
| M6-05 | P2 | Search not discoverable | Search navigation entry |

---

## 3. Implemented workflow

### 3.1 Retrieval page

- Route: `/search` (session Workspace, same tenancy rule as Library/Topics/Reports).
- Scopes: Workspace (default), Project (active projects), Paper (bounded visible papers).
- Calls `POST /api/w/{workspaceId}/retrieval/v2`; no second pipeline.
- Renders excerpt, paper title, page range, section path, block kind and channel.
- Handles loading, empty, results, coverage, degradation, pagination and errors.
- “Load more” replays the exact request that produced the current results.

### 3.2 Citation → source

- Result link: `/papers/{paperId}?from=search&page={citation page}`.
- The paper page accepts only a positive integer page and an allow-listed tab.
- The existing reader scrolls once after the document loads.
- Missing/invalid geometry is never used to draw a highlight.

### 3.3 Processing status

- Extraction state is unchanged.
- Search readiness is shown separately: `Searchable`, `Indexing for search…`
  (with chunk progress), `Search indexing failed`, `Not indexed for search`,
  `Search index is for an older version`.
- No schema change and no new status column.

### 3.4 Research activity

- “Save evidence” creates a paper-level comment with the canonical page number
  and quoted excerpt via the existing comments API.
- The saved note opens in the paper’s Discussion tab (`?tab=comments`).
- No annotation is synthesized from chunk geometry.

---

## 4. Authorization verification

| Check | Result |
|---|---|
| Workspace isolation on retrieval | **PASS** — foreign workspace request returns 404 |
| Paper visibility / PRIVATE scope | **PASS** — existing predicates unchanged |
| Retrieval scope cannot be widened client-side | **PASS** — server re-resolves |
| A result grants no new paper access | **PASS** — source page re-checks |
| Citation reveals only canonical content | **PASS** — built from revalidated chunk |
| Evidence note mutation authorization | **PASS** — `canMutatePaperForUser`; foreign paper false |
| Archived/unsupported behavior | **PASS** — existing states preserved |

Direct API and browser tests were used, not only UI navigation.

---

## 5. E2E and regression results

### 5.1 Browser acceptance (Playwright)

```text
tests/search-workflow.spec.ts
3 passed
```

1. Search → result → open source at the cited page.
2. Save evidence → note visible in the paper’s Discussion.
3. Foreign workspace retrieval → 404.

### 5.2 M6 retrieval workflow (real PostgreSQL)

```text
lib/retrieval-v2/m6-workflow.db.test.ts
4 passed
```

- canonical evidence + typed citation;
- source-link target;
- missing geometry explicit, not fabricated;
- cursor pagination without duplicates;
- cross-workspace retrieval and mutation denial;
- tampered cursor rejected.

### 5.3 Unit/component

```text
retrieval-source-link.test.ts          6 passed
retrieval-search.test.tsx              8 passed
paper-processing-status.test.tsx      11 passed
```

### 5.4 Full web suite (disposable PostgreSQL + real BGE-M3 + real Qdrant)

```text
Test Files  174 passed | 34 skipped (208)
Tests       1483 passed | 357 skipped (1840)
```

Includes M1–M5 retrieval, dense payload, cursor, citation, authorization,
Qdrant, embedding-service and M6 suites.

### 5.5 Package suites and static checks

```text
core:        195 passed
db:          110 passed | 205 skipped
storage:       2 passed
pnpm -r lint: PASS
git diff --check: PASS
```

### 5.6 Playwright authorization regression

```text
workspace-isolation.spec.ts + auth.spec.ts: 12 passed, 2 failed
```

The two failures are private-PDF file-route assertions expecting `307` but
receiving `404` because this environment has no S3/MinIO. They are unrelated to
M6 and are recorded as an environment limitation.

---

## 6. Known limitations

1. **PDF page scroll not visually verified in the browser.** The E2E proves the
   canonical `?page=` URL and the paper page render. The local environment has
   no private PDF storage, so the reader cannot load real bytes and the scroll
   itself is exercised by code/tests rather than a rendered PDF. The navigation
   contract is complete; only the byte-backed rendering is environment-blocked.
2. **No automatic precise annotation from retrieval geometry.** The unpdf
   fallback emits page-wide blocks and the canonical bbox uses PDF points with a
   top-left origin, not the highlighter’s coordinate system. Auto-creating a
   highlight would fabricate geometry and violate the M4 citation contract.
   Evidence notes and page-level navigation preserve source context instead.
3. The search page is session-Workspace scoped, consistent with Library,
   Topics and Reports; it is not a cross-workspace global search.
4. Dense coverage depends on the M5 embedding service and Qdrant; without them
   the page degrades to lexical results and says so.
5. The Playwright private-storage assertions are environment-blocked (no S3).
6. No semantic-quality benchmark, model comparison or ranking change was made.

---

## 7. Audit document paths

- `docs/architecture/audits/M6-EXECUTION-LOG.md`
- `docs/architecture/audits/M6-FINAL-VERIFICATION.md` (this file)
- `docs/architecture/M6-RETRIEVAL-USER-WORKFLOW.md`

---

## 8. Git delivery record

- Feature branch: `feat/m6-e2e-workflow`
- Baseline `main`: `7836a3f6094fe39876e3097c352b58aa69bbeae5`
- Feature commit: `d1e51848eaa7aa0b9a7a867c1dffb6849cab1722`
- Feature push verification: `git ls-remote origin
  refs/heads/feat/m6-e2e-workflow` returned the same SHA.
- Merge strategy: `git merge --no-ff`
- Merge commit: `f68148a03d94e681b939719c6225fb373eac3a61`
- Post-merge tree equality: feature and `main` trees are both
  `267a4c0d3ec57348b3c147b9297eebc12456bdf1`
- Post-merge checks: `pnpm -r lint` PASS; full web suite with disposable
  PostgreSQL, real BGE-M3 service and real Qdrant PASS
  (1484 passed / 357 skipped); `git diff --check` PASS.
- Remote `main` after merge: `f68148a03d94e681b939719c6225fb373eac3a61`
- A delivery-record documentation commit follows on `main`; the final response
  records the resulting remote SHA.
- No force-push, reset, clean, stash or broad add was used.
- Original dirty worktree at `/home/mehd/Researcher_Lab/paper-viewer` remains on
  `feat/m2-multilingual-lexical` at `ff0436b` with unrelated work preserved.
