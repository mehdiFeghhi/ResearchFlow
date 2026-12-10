# M2 Final Verification — Multilingual Lexical Retrieval

**Status:** `PASS WITH DOCUMENTED LIMITATIONS`
**Date:** 2026-12-10
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Feature branch:** `feat/m2-multilingual-lexical`
**Integration branch:** `main`
**Baseline HEAD:** `0729a5a33ccb9c6894f760d00282d608d9ab78bc`
**M1 prerequisite commit:** `3993c39`

> Implementation correctness and verification completeness are reported
> separately. The implementation is correct for the tested contract; the
> limitations are about corpus scale, production relevance thresholds and
> pre-M2 chunk coverage.

---

## 1. Verdict

### Implementation correctness: PASS

- `m2-v1` multilingual normalization is implemented and versioned.
- Persian/Arabic variants, diacritics and tatweel are normalized consistently.
- CJK bigram segmentation is implemented without an extension or external service.
- Mixed-language input is handled with the same query/document contract.
- New chunks persist normalized text and the normalization version.
- Lexical retrieval uses the normalized representation and preserves RRF/canonical authorization.
- No dense/Qdrant/OCR/API-contract change was introduced.

### Verification completeness: PASS WITH DOCUMENTED LIMITATIONS

- Unit, migration, PostgreSQL, retrieval, authorization and regression suites pass.
- The multilingual evaluation fixture reaches Recall@3 = 1.00 and MRR = 1.00 for five representative queries.
- The fixture is small and hand-built; it is not a production quality guarantee.
- Pre-M2 chunks are not backfilled; they use the legacy text fallback until re-chunked.
- No numeric production relevance threshold is claimed.

**Final verdict: `PASS WITH DOCUMENTED LIMITATIONS`.**

---

## 2. What M2 changed

### 2.1 Normalization contract

`packages/core/src/lexical-normalization.ts`:

- `LEXICAL_NORMALIZATION_VERSION = "m2-v1"`.
- Unicode NFKC, lowercasing, zero-width removal.
- Latin accent folding via NFD + combining-mark removal.
- Persian/Arabic:
  - Arabic/Persian yeh and kaf variants;
  - alef/teh-marbuta/waw/yeh-hamza search equivalences;
  - Arabic/Persian diacritics;
  - tatweel;
  - presentation forms through NFKC.
- Punctuation and whitespace collapse.
- CJK overlapping bigrams for Han/Hiragana/Katakana/Hangul runs.
- Mixed-script splitting at script boundaries.
- Empty/malformed input returns an empty token string deterministically.

### 2.2 Persistence

`DocumentChunk` now has:

- `searchText String?` — application-normalized lexical representation;
- `searchNormalizationVersion String?` — explicit `m2-v1` marker.

A paired CHECK requires both fields to be present or both null. Existing chunks
remain null and keep the legacy text vector; new chunks receive normalized text
at insertion. Canonical `text` is never mutated.

### 2.3 Indexing

The T3-3 trigger is replaced with:

```sql
to_tsvector('simple', COALESCE(NEW."searchText", NEW."text", ''))
```

and fires on `text` or `searchText`. The GIN index is unchanged.

### 2.4 Query path

`apps/web/lib/retrieval-v2/lexical.ts` normalizes every query with the same
`m2-v1` function. Empty normalized queries return no candidates. Currentness,
Workspace scope, active chunk-set ids, page/block filters and statement bounds
remain unchanged.

### 2.5 RRF and authorization

No fusion change. Lexical candidate ids still feed the existing RRF. Canonical
PostgreSQL eligibility and final revalidation remain authoritative. Qdrant was
not touched.

---

## 3. Files changed

| File | Change |
|---|---|
| `packages/core/src/lexical-normalization.ts` | New versioned normalization and CJK bigram module. |
| `packages/core/tests/lexical-normalization.test.ts` | Normalization contract tests. |
| `packages/core/package.json` | Export the normalization module. |
| `packages/db/prisma/schema.prisma` | Add `searchText` and `searchNormalizationVersion`. |
| `packages/db/prisma/migrations/20261210170000_m2_multilingual_lexical/migration.sql` | Additive columns, paired CHECK, normalized-text trigger, legacy fallback. |
| `packages/db/src/chunking.ts` | Persist normalized text/version on both chunk insertion paths. |
| `packages/db/tests/m2-multilingual-lexical-migration.test.ts` | Static migration/schema guards. |
| `packages/db/tests/chunk-persistence.db.test.ts` | Assert persisted normalized text/version. |
| `apps/web/lib/retrieval-v2/lexical.ts` | Normalize queries; empty-query short-circuit. |
| `apps/web/lib/retrieval-v2/retrieval-v2.db.test.ts` | Multilingual fixtures, retrieval cases, fixture Recall@3/MRR. |
| `docs/architecture/T3-7-PRODUCT-CONTRACT-FINAL.md` | Record M2 lexical contract. |
| `docs/architecture/audits/M2-EXECUTION-LOG.md` | Persistent execution log. |
| `docs/architecture/audits/M2-FINAL-VERIFICATION.md` | This report. |

No dependency, extension, schema-destructive, dense, Qdrant, OCR, UI or API
contract change was made.

---

## 4. Test and evaluation evidence

### 4.1 Normalization unit tests

```text
✓ tests/lexical-normalization.test.ts (10 tests)
Test Files  1 passed (1)
Tests       10 passed (10)
```

Coverage includes English case/whitespace/punctuation, Unicode/NFKC and accents,
Persian/Arabic yeh/kaf, diacritics/tatweel, Persian + English technical terms,
CJK bigrams, mixed Latin/CJK, zero-width/punctuation edge cases, empty/malformed
runtime input, determinism and version.

### 4.2 Migration/schema tests

```text
✓ tests/m2-multilingual-lexical-migration.test.ts (4 tests)
✓ tests/chunk-persistence-migration.test.ts (10 tests)
Test Files  2 passed (2)
Tests       14 passed (14)
```

### 4.3 PostgreSQL retrieval suite

Database: isolated `t3_7_m2_test`, migrated only for this run.

```text
✓ lib/retrieval-v2/retrieval-v2.db.test.ts (26 tests)
Test Files  1 passed (1)
Tests       26 passed (26)
```

Includes the existing Workspace, project, PRIVATE, TASK_PARTICIPANTS,
archived-resource, archived-Workspace, pending-version, foreign-workspace,
filter, pagination and deterministic-ordering assertions.

### 4.4 PostgreSQL chunk persistence suite

```text
✓ tests/chunk-persistence.db.test.ts (15 tests)
Test Files  1 passed (1)
Tests       15 passed (15)
```

Includes the new persisted `searchText = "alpha beta gamma"` and
`searchNormalizationVersion = "m2-v1"` assertion.

### 4.5 Full core suite

```text
Test Files  20 passed (20)
Tests       195 passed (195)
```

### 4.6 Full web unit/route suite

```text
Test Files  161 passed | 36 skipped (197)
Tests       1322 passed | 392 skipped (1714)
```

Skipped files are database suites requiring separate disposable-database
environment variables. The M2 retrieval and chunk-persistence DB suites were run
separately.

### 4.7 Full db unit/migration suite

```text
Test Files  17 passed | 16 skipped (33)
Tests       110 passed | 205 skipped (315)
```

### 4.8 Type/lint checks

```bash
corepack pnpm -r lint
```

All four workspace projects completed `tsc --noEmit` with no errors.

### 4.9 Multilingual evaluation fixture

Five chunks in one Workspace paper:

- English;
- Persian;
- Arabic;
- CJK;
- mixed Persian/English technical text.

Queries:

| Query | Expected chunk | Observed |
|---|---|---|
| `machine learning retrieval` | English | top 3 |
| `یادگیری ماشین` | Persian | top 3 |
| `تعلم الآلة` | Arabic | top 3 |
| `机器学习` | CJK | top 3 |
| `Transformer یادگیری` | mixed | top 3 |

Observed:

```text
M2 multilingual fixture: Recall@3=1.00 MRR=1.00
```

This is fixture-level evidence. It is not a production benchmark, not a
statistical quality guarantee, and not a substitute for a larger multilingual
corpus.

---

## 5. Security and authorization verification

- Normalization affects matching only.
- Workspace, project, PRIVATE, TASK_PARTICIPANTS, archived-resource and
  current-version rules remain in canonical PostgreSQL/application code.
- The lexical SQL still re-asserts Workspace, active chunk-set ids, current
  document version, READY version/chunk set, active pointers and SUCCEEDED run.
- Existing cross-tenant, PRIVATE, archived and project-scope tests pass.
- No Qdrant payload or dense authorization path was modified.
- Query/chunk text is not logged; only normalized local text is used for search.

---

## 6. Known limitations

1. **Pre-M2 chunks are not backfilled.** They retain `searchText = NULL` and the
   legacy text-derived vector. Re-chunking is the deliberate upgrade path.
2. **CJK bigrams are an approximation.** They are not linguistic word
   segmentation and may over/under-match short or ambiguous CJK strings.
3. **No stemming or lemmatization.** The contract is normalization + CJK bigrams,
   not morphological analysis.
4. **Arabic/Persian folding is search-only.** Canonical text and citations are
   unchanged; some variant distinctions are intentionally conflated for search.
5. **Small evaluation fixture.** Recall@3/MRR are fixture-level, not production
   quality claims.
6. **No production relevance thresholds.** A larger labeled corpus and Level 2
   conditions are required before numeric acceptance thresholds.
7. **No dense/Qdrant change.** M3 remains out of scope.

---

## 7. Git delivery

- M1 prerequisite commit: `3993c39` (`feat(retrieval): complete canonical hybrid retrieval foundation`).
- M2 commit SHA: `ff0436b95911db46f3b6c2e5f255042c48f24dd4` (`feat(retrieval): implement multilingual lexical retrieval`).
- Feature branch: `feat/m2-multilingual-lexical`.
- Feature branch remote: `origin/feat/m2-multilingual-lexical` at `ff0436b95911db46f3b6c2e5f255042c48f24dd4` (push verified with `git ls-remote`).
- Integration branch: `main`.
- Merge commit SHA: `75932e5e30cb6e1788d42f7eb656515e73bd22cb` (`Merge branch 'feat/m2-multilingual-lexical' into main`).
- Merge tree: identical to the tested feature tree (`git diff --stat feat/m2-multilingual-lexical HEAD` produced no output).
- Post-merge `git diff --check`: PASS.
- Main push: verified with `git ls-remote --heads origin main` at `7ad14761b2f6992dc2d27c99e3e92066d2aef1e1` (`31bc474..7ad1476 main -> main`). The final delivery verification follow-up records this state.
- No force-push, reset, clean, stash or unrelated staging.

Unrelated pre-existing benchmark, product-doc, and Docling-service changes remain
uncommitted and are not part of M2.

---

## 8. Final statement

M2 implements the multilingual lexical contract on the existing canonical hybrid
retrieval path without changing dense retrieval, Qdrant, OCR, API shape or
authorization.

**Final verdict: `PASS WITH DOCUMENTED LIMITATIONS`.**
