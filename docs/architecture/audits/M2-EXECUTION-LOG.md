# M2 — Multilingual Lexical Retrieval — Execution Log

**Status:** IN PROGRESS
**Date started:** 2026-12-10
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Mission:** Implement, verify, document, commit, push, and safely integrate M2 without including unrelated work.

> This log is updated incrementally after each major phase. It records commands, evidence, decisions, deviations, and limitations. It is not a substitute for the M2 final verification report.

---

## 1. Mission scope and acceptance criteria

### In scope

- Application-side multilingual normalization with an explicit version.
- Persian/Arabic character and diacritic handling.
- CJK bigram segmentation without a database extension or external service.
- Mixed-language normalization and query behavior.
- Persisted normalized lexical text plus a versioned lexical search representation.
- Integration into the existing Retrieval V2 lexical channel and RRF pipeline.
- Preservation of canonical PostgreSQL authorization and scope filtering.
- Unit, PostgreSQL, retrieval, authorization, and evaluation evidence.
- Focused Git delivery.

### Out of scope

- M3 dense payload/filter-aware retrieval.
- Dense embedding model selection or changes.
- Qdrant payload v2.
- Citation DTO redesign.
- Pagination.
- OCR.
- UI, agent, or unrelated infrastructure work.

### Acceptance gates

- Normalization contract implemented and versioned.
- English behavior not regressed.
- Persian/Arabic normalization tested.
- CJK handling implemented and tested.
- Mixed-language retrieval tested.
- Lexical retrieval integrates with RRF.
- Canonical authorization and scope filtering remain authoritative.
- Relevant integration and regression tests pass.
- TypeScript checks pass.
- `git diff --check` passes.
- Limitations documented.
- Execution log and final audit report complete.
- M2 commit isolated from unrelated work and pushed/merged safely.

---

## 2. Initial Git and repository state

Captured before changes:

```text
HEAD=0729a5a33ccb9c6894f760d00282d608d9ab78bc
BRANCH=feat/t3-3-chunk-persistence
UPSTREAM=origin/feat/t3-3-chunk-persistence
STAGED=0
STATUS_COLLAPSED=37
STATUS_ALL=76
```

Remotes:

```text
origin   https://github.com/mehdiFeghhi/ResearchFlow.git
upstream https://github.com/tshi92/paper-viewer.git
```

Remote branches observed:

```text
origin/feat/llm-api-key-encryption
origin/feat/t3-2-extraction-persistence
origin/feat/t3-3-chunk-persistence  (0729a5a)
origin/main                         (31bc474)
main                                31bc474
```

`origin/main` is a merge commit whose tree is identical to the current HEAD tree. The M1 work is uncommitted/untracked on the current branch.

### Initial classification

| Category | Examples | Handling |
|---|---|---|
| M1 retrieval foundation | `apps/web/lib/retrieval-v2/*`, V2 route/test, Qdrant search client, embedding zero-norm guard, retrieval logging events, M1 docs/audit | Commit as an isolated M1 foundation prerequisite |
| M2 implementation | New normalization module, migration, schema, chunk persistence fields, lexical query integration, M2 tests/docs | Commit as M2 |
| Unrelated pre-existing changes | Benchmark scripts, `package.json` benchmark entries, T3-4a/T3-7 proposal docs, `docs/product/`, `services/docling/` | Leave uncommitted; do not stage |
| Intentional M1 deletions | Legacy retrieval route, OCR config/types/tests | Include in M1 foundation commit |

### Safe isolation decision

The current branch contains a large amount of uncommitted M1 and unrelated work. M2 cannot be safely isolated in a single commit on top of a dirty shared branch.

Decision:

1. Create `feat/m2-multilingual-lexical`.
2. Commit only the already-verified M1 foundation as a prerequisite commit.
3. Implement M2 on top of that clean foundation.
4. Commit M2 separately.
5. Leave unrelated pre-existing changes uncommitted.
6. Push the M2 branch and merge only after verification.

No destructive Git operation is permitted.

---

## 3. Existing architecture audit

### 3.1 Retrieval V2 lexical path

`apps/web/lib/retrieval-v2/lexical.ts` currently:

- selects candidate `DocumentChunk` rows from active chunk sets;
- re-asserts current `Document`, `DocumentVersion`, `ChunkSet`, and `ExtractionRun` pointers in SQL;
- uses `websearch_to_tsquery('simple', input.query)`;
- ranks with `ts_rank_cd(searchVector, query)`;
- applies page/block filters in SQL;
- sets a PostgreSQL `statement_timeout`;
- returns only chunk ids and scores.

The query is exact-token, `simple` configuration, with no multilingual normalization.

### 3.2 Chunk storage and lexical index

`DocumentChunk` stores immutable `text` and a GIN-indexed `searchVector`. A T3-3 trigger currently computes:

```sql
to_tsvector('simple', COALESCE(NEW."text", ''))
```

Chunks are immutable once written. Re-chunking creates a new `ChunkSet`.

### 3.3 Database capabilities

Verified:

```text
PostgreSQL 16.14 (Homebrew)
Installed extensions: plpgsql
Available relevant extensions: unaccent, pg_trgm
```

M2 will not rely on `unaccent`, `pg_trgm`, `zhparser`, `pgroonga`, or ICU. Normalization and CJK segmentation will be application-side and portable.

### 3.4 Authorization and scope

The lexical SQL does not authorize by itself. Authorization comes from canonical PostgreSQL eligibility/revalidation and the active chunk-set ids passed by `scope.ts`/`service.ts`. M2 must preserve this: normalization only changes matching, not scope or authorization.

---

## 4. Design decisions and rationale

1. **Normalize at write time and query time.**
   Persist an application-normalized `searchText` on new chunks; normalize incoming queries with the same module. This keeps the GIN index usable and avoids SQL-side normalization extensions.

2. **Version the contract.**
   `LEXICAL_NORMALIZATION_VERSION = "m2-v1"`. New chunks persist both `searchText` and `searchNormalizationVersion`. The version is observable in storage and testable.

3. **Do not mutate existing chunks.**
   Chunks are immutable. Existing rows retain `searchText = NULL` and fall back to the legacy `text` vector. New chunks use M2 normalization. Re-chunking is the deliberate upgrade path. This avoids destructive backfills and avoids weakening the immutability trigger.

4. **Persian/Arabic normalization is search-only.**
   Canonical chunk text remains unchanged. Search normalization maps presentation variants, diacritics, tatweel, and common yeh/kaf forms without altering citations.

5. **CJK uses application-side bigrams.**
   CJK runs are split into overlapping bigrams; single-character runs emit the character. This avoids a tokenizer extension and works for Chinese/Japanese/Korean text without whitespace assumptions.

6. **Mixed-language text keeps script-specific tokens.**
   Latin sequences remain words; CJK sequences become bigrams; Arabic/Persian sequences remain normalized words. Mixed queries use the same function and therefore produce compatible tokens.

7. **No new service, dependency, or database extension.**
   The normalization module is pure TypeScript in `@paper-viewer/core`.

8. **No public API change.**
   Retrieval V2 request/response shapes stay unchanged. Only lexical matching behavior changes.

---

## 5. Implementation progress

- [x] Initial repository/Git audit.
- [x] Existing architecture audit.
- [x] Design decisions recorded.
- [x] Create M1 foundation commit on the M2 branch (`3993c39`).
- [x] Implement normalization module.
- [x] Add migration and Prisma fields.
- [x] Wire normalized text into chunk persistence.
- [x] Wire normalized query into lexical retrieval.
- [x] Add normalization tests.
- [x] Add database/retrieval/evaluation tests.
- [ ] Run full verification.
- [ ] Write final audit report.
- [ ] Commit, push, merge.

### Implementation notes

- `packages/core/src/lexical-normalization.ts` implements `m2-v1`.
- `DocumentChunk.searchText` / `searchNormalizationVersion` are nullable and paired by a database CHECK.
- New chunks receive normalized text from `packages/db/src/chunking.ts`.
- The lexical trigger indexes `COALESCE(searchText, text, '')`.
- `apps/web/lib/retrieval-v2/lexical.ts` normalizes the query with the same contract and returns no candidates for empty normalized queries.
- Existing chunks remain searchable through the text fallback; they are upgraded by re-chunking, not by mutation.
- No extension, external service, dense/Qdrant, OCR, pagination or DTO change was introduced.

---

## 6. Files changed and why

### M1 foundation prerequisite commit

Commit `3993c39` contains only the already-verified M1 retrieval foundation and its audit artifacts. It excludes unrelated benchmark, product-doc, and Docling-service changes.

### M2 implementation

| File | Reason |
|---|---|
| `packages/core/src/lexical-normalization.ts` | Versioned multilingual normalization and CJK bigram segmentation. |
| `packages/core/package.json` | Export the new normalization module. |
| `packages/core/tests/lexical-normalization.test.ts` | English, Unicode, Persian/Arabic, CJK, mixed, empty and deterministic tests. |
| `packages/db/prisma/schema.prisma` | Add nullable `searchText` and `searchNormalizationVersion` to `DocumentChunk`. |
| `packages/db/prisma/migrations/20261210170000_m2_multilingual_lexical/migration.sql` | Add fields, paired CHECK, and normalized-text search-vector trigger with legacy fallback. |
| `packages/db/src/chunking.ts` | Persist normalized search text and version on new chunks. |
| `packages/db/tests/m2-multilingual-lexical-migration.test.ts` | Static migration/schema guards. |
| `packages/db/tests/chunk-persistence.db.test.ts` | Verify persisted normalized text/version. |
| `apps/web/lib/retrieval-v2/lexical.ts` | Normalize incoming query using the same contract; empty query returns no candidates. |
| `apps/web/lib/retrieval-v2/retrieval-v2.db.test.ts` | Add multilingual fixtures, retrieval assertions, authorization regression coverage, and fixture-level Recall@3/MRR. |
| `docs/architecture/audits/M2-EXECUTION-LOG.md` | Persistent execution log. |
| `docs/architecture/audits/M2-FINAL-VERIFICATION.md` | Final audit report (pending). |

Unrelated pre-existing changes remain unstaged.

---

## 7. Tests and exact results

### 7.1 Normalization unit tests

Command:

```bash
corepack pnpm --filter @paper-viewer/core exec vitest run tests/lexical-normalization.test.ts
```

Result:

```text
✓ tests/lexical-normalization.test.ts (10 tests) 5ms
Test Files  1 passed (1)
Tests       10 passed (10)
```

### 7.2 Migration/schema static tests

Command:

```bash
corepack pnpm --filter @paper-viewer/db exec vitest run \
  tests/m2-multilingual-lexical-migration.test.ts \
  tests/chunk-persistence-migration.test.ts
```

Result:

```text
✓ tests/m2-multilingual-lexical-migration.test.ts (4 tests)
✓ tests/chunk-persistence-migration.test.ts (10 tests)
Test Files  2 passed (2)
Tests       14 passed (14)
```

### 7.3 TypeScript

Command:

```bash
corepack pnpm --filter @paper-viewer/core exec tsc -p tsconfig.json --noEmit
corepack pnpm --filter @paper-viewer/db exec tsc -p tsconfig.json --noEmit
corepack pnpm --filter @paper-viewer/web exec tsc -p tsconfig.json --noEmit
```

Result: no output; exit status 0 for all three.

### 7.4 Isolated PostgreSQL retrieval suite

Database `t3_7_m2_test` created and migrated only for this test run. The shared development database was not used.

Command:

```bash
T3_7_TEST_DATABASE_URL="$TEST_URL" \
corepack pnpm --filter @paper-viewer/web exec vitest run \
  lib/retrieval-v2/retrieval-v2.db.test.ts
```

Result:

```text
M2 multilingual fixture: Recall@3=1.00 MRR=1.00
✓ lib/retrieval-v2/retrieval-v2.db.test.ts (26 tests) 3836ms
Test Files  1 passed (1)
Tests       26 passed (26)
```

### 7.5 Isolated PostgreSQL chunk persistence suite

Command:

```bash
T3_3_TEST_DATABASE_URL="$TEST_URL" \
corepack pnpm --filter @paper-viewer/db exec vitest run \
  tests/chunk-persistence.db.test.ts
```

Result:

```text
✓ tests/chunk-persistence.db.test.ts (15 tests) 2267ms
Test Files  1 passed (1)
Tests       15 passed (15)
```

### 7.6 Full core suite

Command:

```bash
corepack pnpm --filter @paper-viewer/core test
```

Result:

```text
Test Files  20 passed (20)
Tests       195 passed (195)
```

### 7.7 Full web unit/route suite

Command:

```bash
corepack pnpm --filter @paper-viewer/web exec vitest run
```

Result:

```text
Test Files  161 passed | 36 skipped (197)
Tests       1322 passed | 392 skipped (1714)
```

The skipped files are the database suites that require separate disposable-database environment variables; the M2 retrieval and chunk-persistence suites were run separately in §7.4/§7.5.

### 7.8 Full db unit/migration suite

Command:

```bash
corepack pnpm --filter @paper-viewer/db test
```

Result:

```text
Test Files  17 passed | 16 skipped (33)
Tests       110 passed | 205 skipped (315)
```

### 7.9 Workspace lint/type checks

Command:

```bash
corepack pnpm -r lint
```

Result: all four workspace projects (`core`, `storage`, `db`, `web`) completed `tsc --noEmit` with no errors.

---

## 8. Multilingual evaluation results

Fixture: five chunks in one Workspace paper — English, Persian, Arabic, CJK and mixed Persian/English.

Queries and expected chunks:

| Query | Expected |
|---|---|
| `machine learning retrieval` | English |
| `یادگیری ماشین` | Persian |
| `تعلم الآلة` | Arabic |
| `机器学习` | CJK |
| `Transformer یادگیری` | Mixed |

Observed from the isolated PostgreSQL run:

```text
M2 multilingual fixture: Recall@3=1.00 MRR=1.00
```

This is fixture-level retrieval evidence, not a production quality guarantee. No numeric production threshold is claimed.

---

## 9. Security and authorization verification

- Normalization changes only lexical token matching.
- Workspace, project, PRIVATE, archived and current-version predicates remain in the canonical eligibility and lexical SQL path.
- The multilingual DB suite also runs the existing cross-tenant, PRIVATE, TASK_PARTICIPANTS, archived-resource, archived-Workspace and project-scope assertions.
- No Qdrant or dense path was changed.
- Query text is normalized locally; only ids and rank scores leave PostgreSQL.

---

## 10. Known limitations and deferred work

- Existing chunks are not backfilled; re-chunking is the upgrade path.
- CJK bigrams are a practical segmentation strategy, not a language model or word-boundary tokenizer.
- No stemming or lemmatization.
- No learned reranker or external search service.
- Production relevance thresholds remain unset until a real multilingual corpus baseline exists.

---

## 11. Final Git delivery record

- M1 prerequisite commit: `3993c39`.
- M2 commit: `ff0436b95911db46f3b6c2e5f255042c48f24dd4`.
- Feature branch: `feat/m2-multilingual-lexical`.
- Remote feature branch: `origin/feat/m2-multilingual-lexical` at `ff0436b95911db46f3b6c2e5f255042c48f24dd4`.
- Integration branch: `main`.
- Merge commit: `75932e5e30cb6e1788d42f7eb656515e73bd22cb`.
- Merge tree equality: `git diff --stat feat/m2-multilingual-lexical HEAD` produced no output.
- Post-merge `git diff --check`: PASS.
- Post-merge lint/test in the separate worktree could not run because the worktree had no `node_modules`; the merge tree is byte-identical to the fully tested feature tree.
- Main push: verified with `git ls-remote --heads origin main` at `7ad14761b2f6992dc2d27c99e3e92066d2aef1e1` (`31bc474..7ad1476 main -> main`).
- No destructive Git operation, force-push, reset, clean, stash or unrelated staging occurred.
