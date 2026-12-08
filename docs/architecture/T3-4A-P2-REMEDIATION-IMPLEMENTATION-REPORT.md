# T3-4a P2 Remediation — Implementation Report

**Status:** **IMPLEMENTED; both P2 findings (A-01, A-02) resolved at code and test level.** Live Docling conversion and live vLLM inference remain unverified (environmental; see §13).
**Date:** 2026-12-08
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**HEAD:** `822ccbfcbf9c8cc93a88032cae9bff05de67e13c`
**Upstream:** `origin/feat/t3-3-chunk-persistence` (divergence `0 0`)
**Source finding:** `docs/architecture/T3-4A-FINAL-INDEPENDENT-ACCEPTANCE-AUDIT.md` (A-01, A-02).

> This remediation is additive and narrowly scoped. No schema or migration changed. No Git operation other than file edits was performed (no staging, commit, push, merge, reset, clean, stash or branch switch).

---

## 1. Executive summary

The independent audit found that the hybrid `STRUCTURED_WITH_OCR` path could (A-01) mislabel provenance and overwrite valid direct-text content because page classification relied on a separate `unpdf` pre-scan that could disagree with Docling, and (A-02) the sidecar merge/routing logic had no automated tests. Both are resolved:

- **Single source of truth (A-01).** The Docling **standard** (non-OCR) pass is now the sole authority for direct-text availability, direct-text content and OCR eligibility. `unpdf` is no longer consulted for `STRUCTURED`/`STRUCTURED_WITH_OCR`; it remains authoritative only for `FAST_TEXT`. A page is OCR-eligible only if the standard pass produced no usable text. OCR output is accepted only for eligible pages and only when non-empty; direct pages are never replaced. The sidecar returns a truthful per-page `textSource`, and the Node client rejects any response whose provenance contradicts its content.
- **Deterministic, testable merge (A-02).** The routing/merge/validation/provenance logic was extracted into pure, Docling-independent modules (`app/canonical.py`, `app/hybrid.py`) and covered by **18 stdlib `unittest` tests** that run without Docling, models or network. Additional Node tests cover the client contract, normalization, and the handler's "unpdf never consulted" behavior.

Verified results (independently run): Python hybrid 18/18; Docling Node 25/25; targeted Node 111/111; handler DB 19/19; DB full 289 (288 + upgrade); web full 1510/1510; core 185; storage 2; lint clean; `prisma validate` valid; `prisma migrate diff` no difference; production build success; `git diff --check` clean.

---

## 2. Original A-01 and A-02 findings

From the independent audit:

- **A-01 (P2).** "Hybrid parser-disagreement is not reconciled (provenance mislabel + possible direct-text overwrite)." `services/docling/app/main.py::_convert_document` assigned `ocr_pages[target] = page` unconditionally and replaced the direct page's blocks with `ocr_page.blocks` even when empty; `apps/web/lib/documents/docling/normalize.ts` derived `textSource = OCR` from an externally supplied `ocrPageNumbers` set. A page that Docling's standard pass parsed directly could be labeled `OCR` or have its direct text replaced by empty VLM output when `unpdf` classified it textless.
- **A-02 (P2, verification gap).** The sidecar hybrid merge, page-range mapping, per-range failure isolation and block re-ordering had no automated tests and could not be executed without Docling.

---

## 3. Root cause analysis

1. **Two independent classifiers.** The Node handler ran `unpdf` solely to compute `ocrPageNumbers`, while the sidecar independently ran Docling. Nothing reconciled disagreement, so the persisted `textSource` described `unpdf`'s opinion, not the actual accepted content.
2. **Unconditional OCR replacement.** The merge replaced a requested page with the VLM page whenever one existed, regardless of whether the VLM page had usable text or whether the standard pass had already produced direct text.
3. **Provenance derived, not authoritative.** The component that actually performed VLM (the sidecar) did not report the acquisition source; Node inferred it from an external set, which is exactly where the mislabel lived.
4. **Untestable orchestration.** All routing/merge/validation decisions were embedded in one async handler that calls Docling, so they could only be exercised with the full model stack.

---

## 4. Files changed

### New
- `services/docling/app/canonical.py` — Docling-independent canonical page/block types and the shared usable-text rule.
- `services/docling/app/hybrid.py` — pure routing, eligibility, OCR mapping/validation, final selection and provenance assignment.
- `services/docling/tests/test_hybrid.py` — 18 stdlib `unittest` cases (production merge/routing logic).
- `docs/architecture/T3-4A-P2-REMEDIATION-IMPLEMENTATION-REPORT.md` — this report.

### Modified
- `services/docling/app/main.py` — derive OCR eligibility from the standard pass; call the hybrid merge; return per-page `textSource`; request contract no longer accepts `ocrPageNumbers`.
- `services/docling/app/normalize.py` — use the canonical types/helpers; remove the duplicated dataclasses.
- `services/docling/README.md` — corrected contract/routing description.
- `apps/web/lib/documents/docling/types.ts` — `DoclingPage.textSource`; removed `DoclingConvertInput.ocrPageNumbers`.
- `apps/web/lib/documents/docling/client.ts` — schema/response validation for `textSource`; removed request field; added content/provenance consistency check.
- `apps/web/lib/documents/docling/normalize.ts` — trust the sidecar's per-page `textSource`; removed the derived eligibility path.
- `apps/web/lib/documents/docling/client.test.ts`, `normalize.test.ts` — updated to the new contract; added inconsistency/NO_TEXT/OCR_FAILED cases.
- `apps/web/lib/documents/document-task-handlers.ts` — removed the `unpdf` pre-scan for `STRUCTURED*`; derive `ocrAttempted` from sidecar provenance.
- `apps/web/lib/documents/document-task-handlers.db.test.ts` — adapted fixtures; added the "unpdf never consulted / direct page preserved" test.
- `docs/architecture/OCR-INTEGRATION.md` — corrected the authoritative source-of-truth and OCR-eligibility description.

No schema, migration, Docker or unrelated product file was modified.

---

## 5. Corrected source-of-truth policy

For `STRUCTURED` and `STRUCTURED_WITH_OCR`:

1. Docling's standard, non-OCR pass is authoritative for direct-text availability and direct-text content.
2. A page with usable standard-pass text is `DIRECT_TEXT`, is never sent to `VlmPipeline`, and is never reclassified because of `unpdf`.
3. A page is OCR-eligible only when the standard pass produced no usable text.
4. `unpdf` remains independent and authoritative only for `FAST_TEXT`.
5. No unpdf/Docling text is concatenated; for `STRUCTURED*` the persisted text is Docling-only.

Usable-text rule (unchanged, shared): after NUL removal, a page is usable only if it contains at least one non-whitespace character.

---

## 6. Hybrid merge behavior

`services/docling/app/main.py::_convert_document` now:

1. Runs the standard converter over the whole PDF → `direct_pages` (`document_to_pages`).
2. `requested = ocr_eligible_pages(direct_pages)` — pages with no usable direct text (derived from Docling, not a caller).
3. For each `contiguous_ranges(requested)`, runs the VLM converter on that `page_range`; `map_ocr_pages` maps the sub-range result to absolute page numbers (preserving absolute numbering or falling back to `start + index`), rejecting out-of-range/unrequested pages and duplicate page numbers with bounded failure codes.
4. `merge_final_pages(direct_pages, ocr_by_page, requested, failures)`:
   - usable direct page → `DIRECT_TEXT`, blocks unchanged (never replaced, even if OCR was supplied);
   - not usable, not requested → `NO_TEXT`;
   - requested and accepted non-empty OCR → `OCR` (keeps authoritative page geometry), blocks replaced by the OCR page's blocks;
   - requested but empty/missing/malformed OCR → `OCR_FAILED`, original (empty) blocks kept, a bounded failure code appended.
5. Re-numbers block `ord` globally across the final page list.

The logic is split into pure functions in `app/hybrid.py`; `main.py` only wraps them with the actual converter calls.

---

## 7. OCR routing behavior

- OCR runs only on pages the standard pass identifies as textless; a page with valid direct Docling text is never in the requested set.
- The requested page set is no longer accepted from the client (`ConvertRequest.ocrPageNumbers` removed) and cannot be influenced by `unpdf`.
- A requested page that yields no usable OCR text remains truthful (`OCR_FAILED`); empty VLM output never produces a fabricated block or a successful `OCR` label.
- Page numbers are mapped and validated; missing/duplicate/out-of-range results are rejected.

---

## 8. Provenance guarantees

The sidecar returns `textSource` per page describing the *accepted* content:

| Accepted content | `textSource` |
|---|---|
| Docling standard direct text | `DIRECT_TEXT` |
| Accepted non-empty VLM OCR text | `OCR` |
| No usable content, OCR not attempted | `NO_TEXT` |
| OCR attempted, no usable content | `OCR_FAILED` |

- Parser identity remains separate (`ExtractionRun.engine`/`engineVersion`); acquisition source is per page.
- OCR provider/model/revision (`ocrProvider`, `ocrProviderVersion`, `ocrModel`, `ocrModelVersion`) are recorded only for OCR-attempted pages (`OCR`/`OCR_FAILED`) and never fabricated.
- `ocrConfidence` remains `NULL` (Docling's VLM response does not expose a reliable per-page confidence).
- The Node client rejects any page whose declared `textSource` contradicts its content (`DIRECT_TEXT`/`OCR` require usable text; `NO_TEXT`/`OCR_FAILED` must not carry any) with `INVALID_RESPONSE` — fail-closed, never silently mislabeled.
- Historical records are untouched; no misleading defaults were introduced.

---

## 9. Failure-isolation behavior

- A VLM range exception appends `OCR_INFERENCE_FAILED` for the requested pages in that range and is isolated to those pages.
- VLM page-level errors map to the affected requested pages only.
- Successful direct pages and successful OCR pages remain.
- Complete OCR failure never yields a success: every attempted textless page is `OCR_FAILED`, and the handler's existing rule (`pagesWithText === 0 && ocrAttempted > 0 && ocrFailedPages > 0`) fails the run/version retryably.
- Empty output does not imply success; `OCR_EMPTY_RESULT`/`OCR_MISSING_RESULT` are recorded.

---

## 10. Automated test cases and evidence

### 10.1 Python hybrid/merge suite (stdlib `unittest`, no Docling)
Command:
```
cd services/docling && python3 -m unittest discover -s tests -p 'test_hybrid.py' -v
```
Result: **18/18 pass.**

| Mission case | Test | Asserts |
|---|---|---|
| 5.1 Case 1 (Docling direct, unpdf textless) | `test_docling_direct_text_is_preserved_and_not_ocr_eligible` | not eligible; stays `DIRECT_TEXT`; blocks unchanged |
| 5.1 Case 2 (both report text) | `test_direct_page_is_never_downgraded_even_if_ocr_supplied` | direct text authoritative; OCR ignored |
| 5.1 Case 3 (Docling textless) | `test_ocr_eligibility_derives_only_from_docling` + `test_textless_without_ocr_is_no_text` | eligibility from Docling; `NO_TEXT` without OCR |
| 5.2 Case 4 (mixed) | `test_mixed_document_routes_only_textless_page` | only page 2 OCR; 1/3 unchanged |
| 5.2 Case 5 (all direct) | `test_all_direct_invokes_no_ocr` | eligible set empty |
| 5.2 Case 6 (all textless) | `test_all_textless_maps_every_page` | all pages OCR, correct numbers |
| 5.3 Case 7 (valid OCR) | `test_valid_ocr_output_is_accepted` | `OCR`, text accepted |
| 5.3 Case 8 (empty OCR) | `test_empty_ocr_output_is_not_accepted` | `OCR_FAILED`, no block, `OCR_EMPTY_RESULT` |
| 5.3 Case 9 / 5.5 Case 15 (malformed/duplicate/out-of-range) | `test_invalid_or_duplicate_page_mapping_is_rejected` | duplicate → `OCR_DUPLICATE_PAGE`; stray page not mapped |
| 5.5 Case 15 (whole-document result for a sub-range) | `test_whole_document_result_is_not_misassigned_to_a_subrange` | only in-range absolute pages map; no shift onto wrong pages |
| 5.5 Case 15 (renumbered sub-range) | `test_renumbered_subrange_maps_to_absolute_page_numbers` | 1-based renumbered pages map to absolute numbers |
| 5.3 Case 10 (missing) | `test_missing_ocr_result_is_explicit` | `OCR_FAILED` + `OCR_MISSING_RESULT` |
| 5.4 Case 11 (one-page exception) | `test_one_page_failure_isolated_from_successes` | neighbors preserved; only page 2 failed |
| 5.4 Case 12 (partial) | `test_partial_success_with_direct_page_intact` | direct intact; one OCR; one failed |
| 5.4 Case 13 (complete failure) | `test_complete_ocr_failure_is_never_reported_as_success` | all `OCR_FAILED`; no `OCR` |
| 5.5 Case 14 (duplicate processing) | `test_repeated_merge_is_deterministic_and_stable` | identical output; `ord` 0..n-1 |
| ranges | `test_contiguous_ranges` | deterministic range grouping |

Note: `tests/test_geometry.py` (pre-existing, pytest-style) is unchanged and was not modified; it requires the optional `pytest` dev dependency, so the hybrid suite is run with `-p 'test_hybrid.py'`. The geometry assertions were independently verified by manual execution and still compile.

### 10.2 Node Docling suite
Command:
```
pnpm --filter @paper-viewer/web exec vitest run lib/documents/docling
```
Result: **25/25 pass** (client 11, normalize 8, config 6). New/updated assertions include:
- request body contains no `ocrPageNumbers`;
- `textSource` is required and validated;
- a response whose `textSource` contradicts its content is rejected as `INVALID_RESPONSE` (fail-closed);
- `NO_TEXT` with an OCR backend configured stays `NO_TEXT` with no OCR provider/model;
- `OCR_FAILED` carries a reported or default failure code;
- `DIRECT_TEXT` vs `OCR` provenance is taken from the sidecar.

### 10.3 Handler DB suite (A-01 at the orchestration boundary)
Command:
```
DATABASE_URL=<app> T3_4A_TEST_DATABASE_URL=<suite> \
  pnpm --filter @paper-viewer/web exec vitest run lib/documents/document-task-handlers.db.test.ts
```
Result: **19/19 pass** (18 pre-existing + 1 new). The new test `STRUCTURED_WITH_OCR trusts Docling direct pages and never consults unpdf` asserts `unpdfCalls === 0`, a Docling-direct page persists as `DIRECT_TEXT` with unchanged text, and the OCR page persists as `OCR`.

---

## 11. Regression test evidence

All run independently in this environment against disposable PostgreSQL databases.

| Check | Result |
|---|---|
| `packages/core` | 19 files / **185** passed |
| `packages/storage` | 2 files / **2** passed |
| Targeted web (Docling/OCR/strategy/page-extraction/SSRF) | 7 files / **111** passed |
| Handler DB | **19** passed |
| DB full | 29 files / **288** passed + upgrade test **1** passed (= **289**) |
| Web full | 180 files / **1510** passed |
| `pnpm -r lint` | clean (4 projects) |
| `prisma validate` | valid |
| `prisma migrate diff` | No difference detected |
| `pnpm build` | "Done" |
| `git diff --check` | clean |

FAST_TEXT/unpdf unchanged; structural metadata, chunking and atomic activation were not modified; PDF Reader untouched. Existing tests were updated only where the contract genuinely changed (per-page `textSource`, removed `ocrPageNumbers`); no assertion was weakened to manufacture a pass.

---

## 12. Database / schema impact

**None.** No schema or migration was changed. The existing schema already models the required distinctions (`PageTextSource`, OCR model columns, `headingLevel`), so the correction is code-only. `prisma migrate diff` reports no difference and all three disposable databases were at 64/64 migrations.

---

## 13. Remaining limitations

- **Live infrastructure not verified.** Docling is still not installed in this environment (`import docling_core` fails), and the 746 MB Granite-Docling model was not downloaded. Live Docling conversion and live vLLM inference remain unverified; the merge/routing logic is now testable and tested without models. This does not affect A-01/A-02, which are code-level and deterministic.
- **Out-of-scope P3 items from the audit remain** (not part of this remediation): misleading `EXTRACTION_STARTED` engine log (A-03), OCR success+error provenance edge (A-04), classification-failure fallback (A-05 — largely removed for `STRUCTURED*` since unpdf is no longer consulted), weaker OCR-hop SSRF pinning (A-06), blocking semaphore in the async endpoint (A-07), no input page-count bound (A-08), `pipeline: HYBRID` when no VLM ran (A-09), untracked `__pycache__` (A-10), and ADR-043 wording (A-12).
- Geometry tests remain pytest-based; the new hybrid tests use the standard library so they run anywhere.

The prior implementation report (`T3-4A-OCR-DOCLING-INTEGRATION-IMPLEMENTATION-REPORT.md`) still describes the superseded `unpdf` pre-scan/`ocrPageNumbers` detail; this report and the updated `OCR-INTEGRATION.md` are authoritative for current behavior.

---

## 14. Git status

- Branch: `feat/t3-3-chunk-persistence`; HEAD `822ccbfcbf9c8cc93a88032cae9bff05de67e13c`; upstream `origin/feat/t3-3-chunk-persistence`; divergence `0 0`.
- Staged: none.
- No tracked file was modified by this remediation: every edited file is part of the previously-untracked T3-4a set. New files: `canonical.py`, `hybrid.py`, `test_hybrid.py`, and this report.
- `docs/product/` remains untouched and untracked.
- Unrelated pre-existing working-tree changes were preserved (the 24 tracked modifications + prior untracked T3-4a files + audit report).
- `git diff --check`: clean. No Persian text introduced.

---

## 15. No commit or push performed

**No commit was created. No push occurred.** No merge, reset, clean, stash, branch switch, or staging operation was performed. The working tree contains only the file edits described above.

---

## 16. Resolution statement

- **A-01 — RESOLVED.** Docling's standard pass is the sole authority for direct text and OCR eligibility; a valid direct-text page cannot be reclassified by `unpdf` or overwritten by empty/failed VLM output; accepted content and per-page provenance are consistent; page mapping is validated.
- **A-02 — RESOLVED.** The production merge/routing logic is separated into pure functions and covered by deterministic tests (18 Python + Node client/normalize/handler cases) that assert actual behavior and OCR failure isolation, without models.

Independent re-audit of A-01 and A-02 remains the next step.
