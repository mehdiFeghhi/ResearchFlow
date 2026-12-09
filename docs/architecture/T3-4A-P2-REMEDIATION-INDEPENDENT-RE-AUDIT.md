# T3-4a P2 Remediation — Independent Re-Audit

**Audit type:** Independent, evidence-driven re-audit of the A-01/A-02 remediation (audit-only; no fixes implemented).
**Date:** 2026-12-08
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Remediation report under review:** `docs/architecture/T3-4A-P2-REMEDIATION-IMPLEMENTATION-REPORT.md`
**Original audit:** `docs/architecture/T3-4A-FINAL-INDEPENDENT-ACCEPTANCE-AUDIT.md`
**Independent verdict:** **PASS WITH DOCUMENTED LIMITATIONS** (both P2 findings resolved at code/test level; no P0/P1/P2; remaining limitations are environmental/P3).

> This report is the only artifact created by this audit. No source, test, schema, migration, or existing documentation was modified. No file was staged, committed, or pushed.

---

## 1. Executive summary

The remediation's two claims were independently verified against the actual code, executed test suites, and additional adversarial probes:

- **A-01 (hybrid provenance / direct-text overwrite) — RESOLVED.** The production call graph confirms Docling's standard pass is the sole authority for direct text and OCR eligibility in `STRUCTURED`/`STRUCTURED_WITH_OCR`. `deps.extract` (unpdf) is reachable only inside the `FAST_TEXT` branch. The sidecar derives OCR eligibility itself (`ocr_eligible_pages`) and no caller-supplied page set exists in the request schema. The merge never replaces a page with usable direct text, rejects empty/missing/malformed/duplicate OCR output as `OCR_FAILED`, and returns a truthful per-page `textSource`. The Node client rejects contradictory responses (verified across six adversarial responses).
- **A-02 (test coverage) — RESOLVED.** The routing/merge/validation/provenance logic lives in pure `app/canonical.py`/`app/hybrid.py` and is covered by **18 stdlib `unittest`** tests that call the real functions. Node client (11), normalization (8) and handler (19) tests assert final content and provenance, not only counts or status.

Independently reproduced results: Python hybrid **18/18**; Python adversarial scenarios A–G plus Unicode/NUL **16/16**; Node adversarial contradictory-response checks **6/6**; Node targeted **111/111**; handler DB **19/19**; DB full **289/289**; web full **1510/1510**; core **185**; storage **2**; lint clean; `prisma validate` valid; `prisma generate` succeeded; `migrate diff` no difference; production build success; `git diff --check` clean.

Live Docling conversion and live vLLM inference remain **not verified** (Docling not installed; Granite-Docling model not present). Those are environmental limitations, not code defects. No regression to FAST_TEXT, chunking, activation, tenancy, or the PDF Reader was found.

---

## 2. Repository baseline

| Item | Observed |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `822ccbfcbf9c8cc93a88032cae9bff05de67e13c` |
| Upstream | `origin/feat/t3-3-chunk-persistence` |
| Divergence | `0 0` |
| Staged | none |
| Modified tracked | 24 (all pre-existing T3-4a work) |
| Working-tree entries | 54 (53 baseline + remediation report) |
| `docs/product/` | 4 files, untouched |

Remediation artifacts verified present: `services/docling/app/canonical.py`, `services/docling/app/hybrid.py`, `services/docling/tests/test_hybrid.py`, `docs/architecture/T3-4A-P2-REMEDIATION-IMPLEMENTATION-REPORT.md`. `__pycache__` artifacts remain untracked (prior P3, unchanged).

---

## 3. Scope and methodology

- Source inspection of the full production path: sidecar request/convert/merge, Node client validation, normalization, and handler strategy routing.
- Execution of all suites on freshly created disposable PostgreSQL databases (three at 64/64 migrations).
- Adversarial probes beyond the committed tests: a Python script exercising scenarios A–G plus Unicode/NUL/whitespace; a Node `tsx` script driving the real `HttpDoclingProvider` with contradictory/malformed responses.
- Live-capability checks without large downloads (Docling import; vLLM/torch/registry/model-cache).
- Prior P3 findings re-checked against current code.

Contradictions between the remediation report and code were resolved by reading the code and reproducing behavior.

---

## 4. Original A-01 / A-02 findings

- **A-01 (P2).** Hybrid parser-disagreement could mislabel a Docling-direct page as `OCR` and could replace valid direct text with empty VLM output, because OCR routing used an `unpdf` pre-scan and the merge replaced requested pages unconditionally.
- **A-02 (P2).** The sidecar merge/routing/failure-isolation/page-mapping logic had no automated tests and could not run without Docling.

---

## 5. Source-of-truth verification

Traced the real call graph (not only tests):

- `apps/web/lib/documents/document-task-handlers.ts` (~L409): `deps.extract(...)` appears **only** inside `if (isFastText) { ... }`. The `else` branch calls `deps.convertWithDocling(...)` and `normalizeDoclingResponse(response)` with no unpdf call. Confirmed by `grep`: the only `deps.extract` invocation in the file is at line 409.
- `services/docling/app/main.py::_convert_document` (~L268): runs the `STANDARD` converter over the whole document → `direct_pages = document_to_pages(...)`; computes `requested = ocr_eligible_pages(direct_pages)`; no caller or unpdf influence.
- `services/docling/app/hybrid.py::ocr_eligible_pages`: `page_number for page in direct_pages if not page_has_usable_text(page)` — Docling-derived.
- `ConvertRequest` (`main.py` ~L76): fields are `protocolVersion`, `strategy`, `pdf`, `ocr` only. No `ocrPageNumbers` or alternative selection field.
- `DoclingConvertInput` (`types.ts` ~L91): `{ pdf, strategy, ocr }` only; no page set.
- FAST_TEXT: `deps.extract` default is `extractPageAwarePdf` (unpdf); used only in the FAST_TEXT branch.
- No hidden fallback inserts unpdf text into the structured path; no concatenation exists.

**Result: PASS.** The source-of-truth policy is implemented and documented consistently (code comments, `OCR-INTEGRATION.md`, `hybrid.py` docstring, sidecar README).

---

## 6. OCR eligibility verification

- Eligibility is computed inside the sidecar from its own standard pass (`ocr_eligible_pages`), using the shared usable-text rule.
- The request schema cannot carry a page selection; `grep` for `ocrPageNumbers`/`requested_pages` in `services/docling/app/*.py` shows only the internal `requested` derived from `ocr_eligible_pages`.
- The Node client builds the request body from `{ pdf, strategy, ocr }` only (`client.ts`).
- Page numbers remain the physical 1-based PDF indices from `document_to_pages`; the merge preserves the direct page's `page_number`, `width_pt`, `height_pt`, `rotation`.
- Adversarial: a direct-text page supplied with a bogus requested set is still `DIRECT_TEXT` and its text is unchanged (Scenario B, §13).

**Result: PASS.**

---

## 7. Provenance verification

- Production sidecar assigns `textSource` per page via `merge_final_pages` / `assign_direct_only_sources`:
  - usable standard page → `DIRECT_TEXT`
  - accepted non-empty OCR for an eligible page → `OCR`
  - non-usable, not attempted → `NO_TEXT`
  - attempted but unusable/missing → `OCR_FAILED`
- A standard-usable page is handled by the first branch and can never be labeled `OCR`, even if an OCR result is supplied for it.
- OCR pages are created with `text_source=OCR` only from the OCR branch; VLM content cannot be labeled `DIRECT_TEXT`.
- Node `normalize.ts`: `textSource` is taken directly from the sidecar (`const textSource = source.textSource`); OCR provider/model metadata is attached only for `OCR`/`OCR_FAILED` (`ocrAttempted`), never for direct/NO_TEXT pages; `ocrError` is set only for `OCR_FAILED`.
- Node `client.ts::validateResponse`: rejects `usable !== expectsUsable`, where `expectsUsable = textSource ∈ {DIRECT_TEXT, OCR}`. This checks **both** directions: a usable page labeled `DIRECT_TEXT`/`OCR` is consistent; a `NO_TEXT`/`OCR_FAILED` page carrying usable text is rejected; an `OCR` page with no usable block is rejected.
- Persistence: handler writes `textSource`, OCR metadata and blocks from the normalized drafts; blocks inherit the page's source (no separate block-level source), matching the schema.

Residual trust boundary (documented, not a defect): the client validates content↔source usability but cannot attest the *origin* of usable text (e.g., a malicious sidecar labeling VLM text `DIRECT_TEXT` while content is usable). Origin correctness relies on the trusted sidecar merge, which is unit-tested and cannot produce that mislabel in production because the first merge branch assigns `DIRECT_TEXT` only to standard-pass pages.

**Result: PASS.**

---

## 8. Page mapping verification

`services/docling/app/hybrid.py::map_ocr_pages`:

- Absolute in-range page numbers are used directly.
- Index fallback (`start + index`) is applied **only** when `len(ocr_pages) == end - start + 1` (renumbered sub-range), preventing a whole-document result from being shifted onto a sub-range.
- Out-of-range or unrequested pages are dropped; duplicates produce `OCR_DUPLICATE_PAGE` deterministically (first wins).
- Missing pages for a requested set produce `OCR_MISSING_RESULT` in `merge_final_pages`.

Independently exercised (Scenario F): reordered input `[p4, p3]` mapped to `{3: "c", 4: "d"}`; duplicate `[p3, p3]` → first accepted + `OCR_DUPLICATE_PAGE`; missing page 5 → `OCR_FAILED` + `OCR_MISSING_RESULT`. A whole-document response `[p1..p4]` for range `3–4` mapped only `{3,4}` with correct content (no shift). A 1-based renumbered `[1,2]` for range `3–4` mapped to `{3,4}`.

Committed tests cover the same (`test_whole_document_result_is_not_misassigned_to_a_subrange`, `test_renumbered_subrange_maps_to_absolute_page_numbers`, `test_invalid_or_duplicate_page_mapping_is_rejected`).

**Result: PASS.**

---

## 9. Direct-content preservation verification

Independently reproduced (Python, real functions):

- Scenario A: direct page not OCR-eligible, preserved as `DIRECT_TEXT`, text unchanged.
- Scenario B: a direct page with a malicious OCR result for the same page → OCR ignored, original text retained.
- Scenario C: textless page + empty OCR → `OCR_FAILED`, zero blocks (no fabrication).
- Scenario D: mixed `[direct, textless, textless, direct]` with one OCR success and one failure → `[DIRECT_TEXT, OCR, OCR_FAILED, DIRECT_TEXT]`, with each successful page's text intact.

No path allows empty/missing/malformed/duplicate OCR to overwrite a usable direct page: the merge's first branch handles any usable page before consulting OCR.

**Result: PASS.**

---

## 10. Failure-isolation verification

- Per-range VLM exception → `OCR_INFERENCE_FAILED` for that range's requested pages only; other ranges/pages continue.
- `merge_final_pages` leaves direct and successful-OCR pages untouched when another page is `OCR_FAILED`.
- Complete failure → all attempted pages `OCR_FAILED`; handler raises `DocumentTaskOcrError` when `pagesWithText === 0 && ocrAttempted > 0 && ocrFailedPages > 0`, marking run/version `FAILED` for retry.
- `ocrAttempted` is derived from sidecar provenance (`stats.ocrPages + stats.ocrFailedPages`); no unpdf classification path.

Covered by committed tests (isolation, partial, complete) and my Scenario D probe.

**Result: PASS.**

---

## 11. Python test-quality review

`services/docling/tests/test_hybrid.py` imports and calls the real `app.hybrid` and `app.canonical` functions (verified by execution; no reimplementation). Assertions check **both** exact page content (`[b.text for b in page.blocks]`) and provenance (`page.text_source`), not just counts. Negative assertions exist (e.g., `assertNotIn(OCR, ...)`, empty-block assertions). Helpers (`page`/`block`) build inputs only and do not bypass the merge. All claimed cases 1–15 are represented (see §13 table).

Reproduced: `Ran 18 tests ... OK`. `test_geometry.py` is unchanged and pytest-based (pytest not installed here); it still compiles, and its assertions were previously verified manually. No test was modified by this audit.

---

## 12. Node test-quality review

- `client.test.ts` (11): includes `rejects a page whose provenance contradicts its content`, request-body has no `ocrPageNumbers`, SSRF/retry/auth cases. Uses the real `HttpDoclingProvider` with a fake `fetch`.
- `normalize.test.ts` (8): `trusts sidecar provenance`, `NO_TEXT even with OCR configured`, `OCR_FAILED with reported or default code`, structural/offset/geometry preservation. Asserts `textSource`, provider/model, and text.
- `document-task-handlers.db.test.ts` (19): includes the new `STRUCTURED_WITH_OCR trusts Docling direct pages and never consults unpdf`, asserting `unpdfCalls === 0`, exact persisted text, and `["DIRECT_TEXT","OCR"]`; plus direct-page-on-OCR-failure, no-text, and duplicate-execution reuse. The handler path is the real production handler with real persistence; strategy selection itself is unit-tested in `extraction-strategy.test.ts` and injected via the same `resolvePipeline` seam used in production.

No test was changed to weaken assertions; the updates reflect the genuine contract change (per-page `textSource`, removed `ocrPageNumbers`).

---

## 13. Adversarial test evidence

Python probe against production `app.hybrid` (16 checks, all PASS):

| Scenario | Result |
|---|---|
| A: direct page, not OCR-eligible, preserved | PASS |
| B: direct page + malicious OCR → ignored, text unchanged | PASS |
| C: textless + empty OCR → `OCR_FAILED`, no block | PASS |
| D: mixed direct/OCR success/OCR failure → `[DIRECT, OCR, OCR_FAILED, DIRECT]` | PASS |
| F: reordered OCR pages mapped correctly | PASS |
| F: duplicate page → `OCR_DUPLICATE_PAGE`, first kept | PASS |
| F: missing page → `OCR_FAILED` + `OCR_MISSING_RESULT` | PASS |
| G: repeated merge deterministic | PASS |
| Unicode: Persian, Arabic, CJK, combining marks, NUL-embedded → `DIRECT_TEXT` | PASS |
| NUL-only / whitespace-only → not usable (`NO_TEXT` path) | PASS |

Node probe against the real `HttpDoclingProvider` (6 checks, all PASS):

| Scenario E | Result |
|---|---|
| Valid `DIRECT_TEXT` with usable text → accepted | PASS |
| `OCR` declared with empty blocks → `INVALID_RESPONSE` | PASS |
| `NO_TEXT` declared with usable text → `INVALID_RESPONSE` | PASS |
| `OCR_FAILED` declared with usable text → `INVALID_RESPONSE` | PASS |
| Page number out of range → `INVALID_RESPONSE` | PASS |
| Duplicate page number → `INVALID_RESPONSE` | PASS |

Note on Scenario E "DIRECT_TEXT with OCR-derived content": a client cannot infer textual origin from text alone. That specific lie is not detectable at the contract boundary; it is prevented in production because the trusted sidecar assigns `DIRECT_TEXT` only to standard-pass pages (verified by code and unit tests). This is a documented trust boundary, not a defect.

No-partial-persistence: `createExtractedPage`/`createExtractionBlock` are invoked only after `convertWithDocling` + `normalize` succeed; a thrown/`INVALID_RESPONSE` conversion reaches the catch that marks run/version `FAILED` and writes no pages. Confirmed by code path and the existing "adapter throws" handler test.

---

## 14. Canonical pipeline and regression audit

- Canonical pipeline unchanged: `ExtractionRun → ExtractedPage → ExtractionBlock → ChunkSet → DocumentChunk → activateGeneration`. No new persistence/queue/activation path.
- Generation activation (`activateGeneration`) and chunking were not modified by the remediation; DB suite (289) and web suite (1510) pass, including generation/chunk/atomic-activation tests.
- Status semantics unchanged: no-text → `NO_EXTRACTABLE_TEXT`; partial OCR → `EXTRACTED_PARTIAL_OCR`; full OCR failure → `FAILED` for retry. `TEST` evidence includes these.
- Tenant isolation and pinned `PaperFile` verification unchanged; tests pass.
- **FAST_TEXT regression:** `deps.extract` is used only in the FAST_TEXT branch; `page-extraction.test.ts` (3) and the FAST_TEXT handler tests pass. No Docling dependency is introduced into FAST_TEXT execution (the Docling provider is constructed only in the structured branch).
- **PDF Reader:** no reader/text-selection/pdf.js file changed (`git status` shows none); reader does not depend on Docling.

**Result: PASS.**

---

## 15. Independent test execution

All commands executed by the auditor; disposable DBs at 64/64 migrations.

| Suite | Result |
|---|---|
| Python hybrid (`python3 -m unittest discover -s tests -p 'test_hybrid.py'`) | **18/18** |
| Python adversarial (`/tmp/opencode/adv.py`) | **16/16** |
| Node adversarial (`/tmp/opencode/probe-e.ts`) | **6/6** |
| Node targeted (docling/ocr/strategy/page-extraction/ssrf) | **111/111** (7 files) |
| Handler DB | **19/19** |
| DB full | **289/289** (30 files) |
| Web full | **1510/1510** (180 files) |
| Core | **185** |
| Storage | **2** |
| `pnpm -r lint` | clean |
| `prisma validate` | valid |
| `prisma generate` | succeeded |
| `prisma migrate diff` | no difference |
| `pnpm build` | success |
| `git diff --check` | clean |

Skipped/not executable: `services/docling/tests/test_geometry.py` via pytest (pytest not installed; file unchanged, compiles, assertions previously verified manually); live Docling/vLLM (§16). No test was modified.

---

## 16. Live infrastructure limitations

| Level | Status |
|---|---|
| Pure hybrid logic | **VERIFIED** (18 unit + 16 adversarial) |
| Node↔sidecar contract | **VERIFIED** (11 client + 6 adversarial, mocked fetch) |
| Docling package import/startup | **NOT VERIFIED** — `import app.main` fails: `ModuleNotFoundError: No module named 'docling_core'`; `docling` not installed |
| Live Docling conversion | **NOT VERIFIED** (models not present) |
| vLLM model loading | **NOT VERIFIED** (no Granite-Docling cache) |
| Live VLM inference | **NOT VERIFIED** |
| End-to-end structured OCR | **NOT VERIFIED** |
| Live MinIO/S3 | **NOT VERIFIED** (tests inject bytes) |
| Standalone production worker | **NOT VERIFIED** |

Environment facts: vLLM `0.11.0` present; `Idefics3ForConditionalGeneration` in the registry; CUDA available. This is architecture/registry compatibility only, not model operation. The blockers are environmental (Docling not installed, model not downloaded).

---

## 17. Remaining P3 findings (not blockers)

- **A-03** `EXTRACTION_STARTED` still logs `engine: "unpdf"` for structured runs (`document-task-handlers.ts` ~L372) — unchanged.
- **A-04** OCR success/error contradiction is **mitigated**: `normalize.ts` sets `ocrError` only when `textSource === "OCR_FAILED"`, so an accepted `OCR` page no longer carries a stale failure code.
- **A-05** The `unpdf` classification-failure fallback is **removed** for `STRUCTURED*` (unpdf no longer consulted); FAST_TEXT has no OCR. Largely moot.
- **A-06** OCR-hop SSRF controls remain weaker than the Docling hop (no IP pinning/redirect control for the OCR endpoint) — unchanged; operator-scoped.
- **A-07** Blocking `threading.Semaphore.acquire` inside the async endpoint — unchanged.
- **A-08** No input page-count/`max_num_pages` cap in the sidecar — unchanged.
- **A-10** `__pycache__` still untracked (8 `.pyc`) — unchanged.
- **A-12** ADR-043 status wording still overstates live verification — unchanged.
- **New (P3, informational):** the deterministic merge/routing is tested, but the thin `_convert_document` orchestration glue is exercised only with live Docling (not available). Origin-mislabel detection is a documented trust boundary (§7).

None of these is a security, data-integrity, or acceptance blocker for A-01/A-02.

---

## 18. Findings by severity

- **P0:** none.
- **P1:** none.
- **P2:** none remaining. A-01 and A-02 are resolved.
- **P3:** the enumerated remaining items in §17 (unchanged prior findings plus two informational notes).

No speculative issue was elevated to a defect; no real defect was downgraded.

---

## 19. Acceptance matrix

| Area | Acceptance requirement | Result | Evidence |
|---|---|---|---|
| A-01 | Docling authoritative for structured direct text | **PASS** | `_convert_document`, `ocr_eligible_pages`; call-graph trace |
| A-01 | unpdf not consulted in structured strategies | **PASS** | `deps.extract` only in FAST_TEXT branch; handler test + code |
| A-01 | OCR eligibility sidecar-owned | **PASS** | `ConvertRequest` has no page field; `ocr_eligible_pages` |
| A-01 | Direct pages never enter VLM input | **PASS** | eligibility from standard pass; Scenario A |
| A-01 | Direct content cannot be overwritten | **PASS** | merge first branch; Scenario B; unit tests |
| A-01 | Empty OCR output not accepted as OCR | **PASS** | Scenario C; `OCR_EMPTY_RESULT` |
| A-01 | Provenance accurately describes accepted content | **PASS** | merge provenance + normalize mapping |
| A-01 | Node client rejects contradictory responses | **PASS** | 6/6 adversarial; `validateResponse` |
| A-01 | Page mapping correct | **PASS** | `map_ocr_pages`; Scenario F; mapping tests |
| A-02 | Python production logic has meaningful tests | **PASS** | 18 tests calling real functions, content+provenance asserts |
| A-02 | Node contract tests exercise production behavior | **PASS** | real `HttpDoclingProvider`; contradictory/contract cases |
| A-02 | Failure isolation tested | **PASS** | isolation/partial/complete tests + Scenario D |
| A-02 | Partial success tested | **PASS** | handler partial OCR test; Scenario D |
| A-02 | Retry/idempotency tested | **PASS** | duplicate-execution reuse test; deterministic merge |
| Regression | FAST_TEXT unchanged | **PASS** | extract only in FAST_TEXT branch; 185 + page-extraction tests |
| Regression | PDF Reader unaffected | **PASS** | no reader files changed |
| Regression | Canonical generation pipeline correct | **PASS** | 289 DB + 1510 web; activation unchanged |
| Regression | Workspace isolation intact | **PASS** | tenant tests in suites; no auth changes |
| Infrastructure | Live Docling verification | **NOT VERIFIED** | `docling_core` missing |
| Infrastructure | Live vLLM verification | **NOT VERIFIED** | model cache absent |
| Infrastructure | MinIO/S3 verification | **NOT VERIFIED** | injected bytes |
| Infrastructure | Production worker verification | **NOT VERIFIED** | not run |

---

## 20. Final verdict

**PASS WITH DOCUMENTED LIMITATIONS.**

- Both P2 findings are independently verified as resolved. No P0/P1/P2 remains.
- Remaining limitations are **environmental** (live Docling/vLLM/MinIO/S3/worker not available) and **P3** (prior non-blocking items). They do not invalidate the accepted code-level scope.

Distinctions:
- **T3-4a code-level implementation acceptance:** **accepted for A-01/A-02** — source-of-truth, provenance, overwrite-safety, page mapping and deterministic coverage are verified.
- **Live Docling/vLLM operational verification:** **not established**; passing pure/contract tests is not evidence of live model inference.
- **Production deployment readiness:** **not claimed**; live paths remain unverified.

---

## 21. Recommended next steps

1. Stand up Docling (with model cache) and vLLM (Granite-Docling) in a capable environment and run one live `STRUCTURED` conversion and one live `STRUCTURED_WITH_OCR` smoke test on a mixed direct/scanned PDF; assert per-page `textSource` in the persisted rows.
2. Address the remaining P3s in a separate authorization: correct the `EXTRACTION_STARTED` engine log (A-03), pin/redirect-shield the OCR hop (A-06), use an async semaphore (A-07), add an input page cap (A-08), ignore `__pycache__` (A-10), and tighten ADR-043 wording (A-12).
3. Add a one-time integration test that exercises `_convert_document` glue against a recorded Docling fixture if a real conversion is not feasible in CI.

---

## 22. Final Git status

- Branch `feat/t3-3-chunk-persistence`; HEAD `822ccbfcbf9c8cc93a88032cae9bff05de67e13c`; upstream `origin/feat/t3-3-chunk-persistence`; divergence `0 0`.
- Staged: none. No checkout/reset/clean/stash/branch switch; no merge; no commit; no push.
- This audit created exactly one file: `docs/architecture/T3-4A-P2-REMEDIATION-INDEPENDENT-RE-AUDIT.md`. No source, test, schema, migration, or existing documentation was modified.
- `docs/product/` remains untouched (4 files).
- Pre-existing working-tree changes (24 tracked modifications and the prior untracked T3-4a set + remediation report) are unchanged by this audit.
- `git diff --check`: clean. No Persian text introduced.

Stop after this report. No fixes implemented; remaining P3s await separate authorization.
