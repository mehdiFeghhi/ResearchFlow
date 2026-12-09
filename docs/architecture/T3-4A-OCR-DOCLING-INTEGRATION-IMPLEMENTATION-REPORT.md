# T3-4a OCR and Docling Integration — Implementation Report

**Status:** **IMPLEMENTED; automated, mocked-provider, database, migration, lint and build verification passed. Live Docling model inference and live vLLM inference were not executed and are documented limitations.**
**Date:** 2026-12-08
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**HEAD:** `822ccbfcbf9c8cc93a88032cae9bff05de67e13c`
**Upstream:** `origin/feat/t3-3-chunk-persistence`
**Decisions:** ADR-042 (initial OCR adapter), ADR-043 (Docling + self-hosted OCR).
**Contracts:** `OCR-INTEGRATION.md`, `DATA_MODEL.md`, `DOCUMENT_INTELLIGENCE.md`.

---

## 1. Executive summary

T3-4a now has three explicit, non-overlapping extraction strategies:

| Strategy | Parser | OCR | Infrastructure |
|---|---|---|---|
| `FAST_TEXT` (default) | `unpdf` 1.6.2 | Never | None |
| `STRUCTURED` | Docling 2.157.0 (standard PDF pipeline) | Disabled | Docling sidecar |
| `STRUCTURED_WITH_OCR` | Docling standard pipeline + VLM fallback | Self-hosted OpenAI-compatible/vLLM endpoint | Docling sidecar + vLLM/model |

All successful strategies converge on the existing canonical pipeline:

```text
ExtractionRun -> ExtractedPage -> ExtractionBlock -> ChunkSet -> DocumentChunk -> activateGeneration
```

No Docling-specific or OCR-specific queue, worker, chunker, persistence model, activation path, authorization rule or tenant model was added. The interactive PDF Reader is unchanged.

`unpdf` is preserved as the default and independently usable path. Docling adds reading order, headings, paragraphs, lists, tables, figures, section breadcrumbs, heading depth and validated geometry. `STRUCTURED_WITH_OCR` is a hybrid Docling pipeline: the standard pipeline parses every page with OCR disabled, and only pages whose direct text layer is unusable are sent to Docling's `VlmPipeline` + `ApiVlmEngineOptions` against a self-hosted vLLM/OpenAI-compatible endpoint. The model runs outside the Node worker. The prior direct-page OCR adapter from ADR-042 is retired.

**Verdict: PASS WITH DOCUMENTED LIMITATIONS.** Implementation, mocked-provider integration, database behavior, migration evidence, lint, build and the full automated suites pass. Live Docling model inference and live vLLM OCR inference were not executed in this environment; the exact blockers and reproducible deployment commands are documented in §7 and §14.

---

## 2. Initial repository baseline

| Item | Value |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `822ccbfcbf9c8cc93a88032cae9bff05de67e13c` |
| Upstream | `origin/feat/t3-3-chunk-persistence`, synchronized `0 0` |
| Working tree | Existing uncommitted T3-4a OCR work plus this Docling extension |
| Pre-existing untracked | `docs/product/` preserved, plus prior implementation/audit reports |
| Git delivery | No stage, commit, push, reset, clean, stash, merge or branch switch |

Pre-existing uncommitted files inspected and preserved:

- `apps/web/lib/documents/{page-extraction,document-task-handlers,generation-runtime,generation-observer}.ts`
- `apps/web/lib/documents/ocr/*` (config retained and adapted; old direct-page client/merge/provider retired)
- `packages/core/src/page-extraction.ts`, `packages/db/src/{extraction,generation}.ts`
- the T3-4a implementation report, independent acceptance audit and OCR integration report
- `docs/product/` (untracked, untouched)

---

## 3. Final architecture

```text
Pinned PDF (PaperFile bytes + sha256 verification)
        |
        v
Extraction strategy (deployment-scoped, explicit)
        |
        +-- FAST_TEXT ------> unpdf page-aware extraction
        |
        +-- STRUCTURED -----> Docling sidecar (standard pipeline, do_ocr=false)
        |
        +-- STRUCTURED_WITH_OCR
                             Docling standard pipeline (all pages, no OCR)
                                  + VLM pipeline only for pages without usable text
                                  -> OpenAI-compatible/vLLM
                                  -> Docling-compatible vision model
        |
        v
Canonical PageAwareExtraction (pages, blocks, offsets, bbox, provenance)
        |
        v
Existing ExtractionRun/ExtractedPage/ExtractionBlock persistence
        |
        v
Existing ChunkSet/DocumentChunk build + atomic activateGeneration
```

Strategy selection is explicit (`DOCUMENT_EXTRACTION_STRATEGY`). A missing Docling endpoint fails a `STRUCTURED*` run with a configuration error; it never silently changes parser. If `STRUCTURED_WITH_OCR` is requested without a usable OCR backend, the run degrades to `STRUCTURED` and records the downgrade. `FAST_TEXT` never calls Docling or OCR.

The worker is the existing standalone `BackgroundTask` worker (`apps/web/scripts/task-worker.ts`). The Docling sidecar is `services/docling`. The Next.js request path never calls Docling/OCR.

---

## 4. unpdf preservation evidence

`extractPageAwarePdf` and `packages/core/page-extraction.ts` remain the FAST_TEXT implementation with their existing behavior:

- per-page text via `extractText(..., { mergePages: false })`;
- page dimensions/rotation from pdf.js;
- NUL-only sanitization; whitespace-only text is not usable;
- at most one conservative page block; exact code-point offsets;
- validated-or-NULL bbox;
- `DIRECT_TEXT`/`NO_TEXT` sources.

Regression evidence: `packages/core` 19 files / 185 tests pass; `apps/web/lib/documents/page-extraction.test.ts` passes against the existing 2-page and 6-page fixtures. `FAST_TEXT` remains the default, so no deployment becomes dependent on Docling/OCR.

---

## 5. Docling integration

### 5.1 Sidecar

`services/docling` is a bounded FastAPI service:

- `POST /convert` — base64 pinned PDF + strategy + optional OCR descriptor;
- `GET /health` — service/Docling version/protocol/concurrency, no secrets;
- optional bearer key (`DOCLING_API_KEY`);
- bounded request/response size, document timeout, concurrency and retries;
- no database, queue, tenant, chunking or activation logic;
- never logs PDF bytes, extracted text, OCR keys or provider response bodies.

The sidecar maps Docling output to a versioned JSON contract; the Node worker re-validates and normalizes it into the same `PageAwareExtraction` used by unpdf.

### 5.2 Docling output mapping

| Docling | ResearchFlow |
|---|---|
| Title / section header | `HEADING` + `headingLevel` + `sectionPath` |
| Paragraph / caption / footnote / reference | `PARAGRAPH` |
| List item | `LIST` (marker preserved when supplied) |
| Table | `TABLE` + bounded `tableMeta` (rows/cols/cells/spans/headers) + Markdown/TSV text |
| Picture with caption | `FIGURE` + caption (no fabricated description) |
| Code / formula | `CODE` / `PARAGRAPH` |
| Reading order | deterministic global `ord` |
| Docling bbox | top-left page-relative `{x,y,w,h}` or `NULL` |

Page text is assembled deterministically from ordered block texts joined by `\n\n`; offsets are exact code-point slices. Invalid/zero-area/out-of-page geometry becomes `NULL`; no geometry or confidence is fabricated.

### 5.3 Parser provenance

`ExtractionRun.engine`/`engineVersion` record `unpdf@1.6.2` or `docling@<reported version>`. The sidecar reports the exact Docling version only after conversion, so the run is created as `docling` and the version is filled once while the run is `RUNNING`; the engine label and all terminal rows remain immutable. This required the narrow migration described in §12.

### 5.4 API/version verification

- Declared/pinned Docling version: `docling==2.157.0` (resolves to `docling-slim==2.157.0` + `docling-core>=2.109`).
- Verified against the published source wheels (no model download):
  - `docling_slim-2.157.0`: `VlmConvertOptions.from_preset(preset_id, engine_options=...)`; `ApiVlmEngineOptions(engine_type, url, headers, params, timeout)`; `VlmPipelineOptions` requires `generate_page_images=True` for VLM; `PdfPipelineOptions.do_ocr`, `do_table_structure`, `images_scale`, `document_timeout`.
  - `docling_core-2.110.0`: `DoclingDocument.pages` (`dict[int, PageItem]`), `iterate_items()`, `PageItem.size`, `ProvenanceItem.page_no/bbox`, `BoundingBox.coord_origin` (`TOPLEFT`/`BOTTOMLEFT`), `TextItem`, `TitleItem`, `SectionHeaderItem.level`, `ListItem.marker`, `TableItem.data.table_cells`, `PictureItem.captions`.
- The sidecar handles both bounding-box coordinate origins and never assumes one without checking `coord_origin`.
- A live Python import/conversion was not completed because the install and model downloads could not finish in this environment (see §7 and §14). The sidecar's Docling-independent geometry tests pass.

---

## 6. OCR and vLLM integration

`STRUCTURED_WITH_OCR` is hybrid: a standard Docling conversion runs first, then only the requested textless pages are converted by the VLM pipeline. The VLM options are:

```python
VlmPipelineOptions(
    vlm_options=VlmConvertOptions.from_preset(
        preset,
        engine_options=ApiVlmEngineOptions(
            engine_type=VlmEngineType.API,
            url=<OCR_SERVICE_URL>,
            headers=<optional bearer>,
            params={"model": <OCR_MODEL>, "temperature": 0.0, ...},
            timeout=<seconds>,
        ),
    ),
    enable_remote_services=True,
    generate_page_images=True,
    document_timeout=<bounded>,
)
```

with `DocumentConverter(format_options={InputFormat.PDF: PdfFormatOption(pipeline_cls=VlmPipeline, ...)})`.

- The standard pipeline runs first over every page with `do_ocr=False`.
- Only `ocrPageNumbers` are sent to the VLM, in contiguous `page_range=(start,end)` calls; direct pages are never re-OCR'd.
- VLM page numbers are mapped back to the requested range when Docling renumbers a sub-range; unrequested pages are ignored.
- VLM pages replace the corresponding direct page blocks; block `ord` is reassigned globally after the merge.
- The model is served by vLLM (or another OpenAI-compatible server); it is not loaded by the sidecar.
- The Docling preset selects the prompt/response format (DocTags/DocLang/Markdown/HTML).
- `OCR_PROVIDER`, `OCR_MODEL` and `OCR_MODEL_REVISION` are persisted per OCR page; the vLLM version is read best-effort from `/version`.
- Per-page confidence is `NULL` because Docling's VLM response does not expose a reliable page confidence.
- OCR retries: `OCR_MAX_RETRIES` inside the sidecar; `DOCLING_MAX_RETRIES` in the Node adapter. Both are bounded and documented.
- No OCR is attempted when the backend is absent/invalid; the run degrades to `STRUCTURED`.

### 6.1 Model compatibility evidence

- Target model evaluated: `ibm-granite/granite-docling-258M` (revision `untied`).
- Model `config.json` architecture: `Idefics3ForConditionalGeneration` (`model_type: idefics3`, `torch_dtype: bfloat16`).
- Installed vLLM 0.11.0 registry contains `Idefics3ForConditionalGeneration` (`vllm/model_executor/models/registry.py`).
- Docling 2.157 exposes the `granite_docling` preset and the generic API engine used by its documented vLLM example.
- The measured GPU is a 6 GiB RTX 4050 Laptop; the model is sub-1B in bf16, so capacity is plausible but live loading was not verified. The blocking constraint in this environment was network throughput, not architecture support (see §14).
- Chandra is supported by Docling via `ResponseFormat.CHANDRA_HTML` / `CHANDRA_OCR_LAYOUT_PROMPT` according to the Docling documentation, but it requires a newer vLLM build and a larger model; it is not the default and was not deployed here.

---

## 7. Implemented and verified vs not verified

### Implemented and verified (automated, mocked, disposable DB)

- FAST_TEXT regression and mixed direct/no-text pages.
- STRUCTURED strategy using a mocked Docling response: heading/paragraph/list/table/figure mapping, reading order, offsets, section path, heading level, table metadata, parser provenance.
- STRUCTURED_WITH_OCR hybrid behavior: standard pages remain `DIRECT_TEXT`, only classified textless pages become `OCR`, direct pages survive OCR failure, OCR provenance/model fields persist, and no-text OCR failure remains retryable.
- Docling client retries, timeout, auth failure, malformed/oversized/contract-violating responses, endpoint rejection.
- No-text/whitespace policy, no empty chunk set, no lingering `PROCESSING`.
- Idempotent duplicate extract/chunk execution.
- Workspace isolation, pinned-file hash checks, atomic activation.
- Docling 2.157 API surface verified against the published `docling-slim` 2.157.0 and `docling-core` 2.110.0 wheels (VLM/OCR option classes, document/page/item model, bbox origins); geometry mapping tests pass.
- Additive migrations, fresh DB, upgrade rehearsal, Prisma drift, lint, build.

> The prior direct-page OCR adapter (`ocr/client`, `ocr/merge`, `ocr/provider`) and its tests were removed because ADR-043 supersedes that architecture. Its behavior is replaced by the Docling hybrid path and new tests; the removal was not made to obtain a passing result, and the historical report remains in the repository.

### Implemented but not verified against live infrastructure

- **Live Docling conversion.** Docling 2.157.0 installation was attempted in an isolated environment but did not complete: PyPI throughput was ~250 kbps, the 184 MB CPU torch wheel alone exceeded 20 minutes, and the environment restarted mid-install. A real conversion additionally requires Docling's layout/table models from Hugging Face, measured at ~70 KB/s with no local cache. The adapter and normalization are exercised with mocked Docling responses, and the sidecar's pure geometry tests pass. The exact reproducible benchmark commands are in `T3-4A-OCR-DOCLING-INTEGRATION-BENCHMARK.md`.
- **Live vLLM OCR inference.** The Granite-Docling model is 746 MB. At the measured download rate (~70 KB/s) the download alone exceeds three hours. The model was not downloaded/served in this environment. Architecture compatibility (Idefics3 + vLLM 0.11 registry), the model config and the Docling API path are verified; live inference is not.
- **Live MinIO/S3 pinned reads.** Pre-existing T3-1 behavior; tests inject pinned bytes.
- **Standalone production worker process against live Docling/vLLM.** Not run.

These are explicitly **not** claims of live provider verification.

---

## 8. Canonical output representation

`PageAwareExtraction` is the single contract:

- page number, width/height, rotation;
- verbatim page text and SHA-256;
- `textSource` (`DIRECT_TEXT`/`OCR`/`NO_TEXT`/`OCR_FAILED`);
- OCR confidence/provider/version/model/revision (nullable);
- ordered blocks: `ord`, `kind`, text, bbox, exact code-point offsets, `sectionPath`, `headingLevel`, bounded `tableMeta`;
- parser name/version on the run.

No downstream chunker/persistence/activation change was required. T3-3 chunking already supports `HEADING`, `TABLE`, `FIGURE`, `LIST`, `CODE`, section paths and table atomicity.

---

## 9. Provenance and partial extraction

- Parser and acquisition are separate: `ExtractionRun.engine` vs `ExtractedPage.textSource`.
- OCR engine/model are separate from the parser: `ocrProvider`/`ocrProviderVersion`/`ocrModel`/`ocrModelVersion`.
- A page is usable only when NUL-stripped text has a non-whitespace character.
- Mixed documents: usable pages activate the normal chunk set; `NO_TEXT`/`OCR_FAILED` pages remain explicit. `READY` means an active chunk set exists for usable text, not full page coverage.
- No usable text and no retryable OCR failure → `NO_EXTRACTABLE_TEXT`, no chunk set, no `PROCESSING`.
- No usable text and OCR failed → run/version `FAILED`; `BackgroundTask` retry creates a new run.
- Docling `PARTIAL_SUCCESS` preserves returned pages and records page failures; a whole-conversion failure leaves the prior active generation intact.

---

## 10. Security model

- Server-side configuration only; no Workspace/member endpoint settings and no browser-visible credentials.
- Public endpoints require HTTPS and pass the centralized `safeFetchUrl` SSRF layer (DNS classification, pinned connection, redirect refusal, response-size cap).
- Private/loopback endpoints require **both** `*_ALLOW_PRIVATE_NETWORK=true` and an exact hostname in `*_TRUSTED_HOSTS`. Cloud metadata/link-local/multicast/translation prefixes remain blocked even then.
- The sidecar re-validates the OCR endpoint and refuses non-trusted private destinations.
- Request/response size, document timeout, concurrency, retries and log content are bounded. PDF bytes, extracted text, credentials and provider bodies are never logged.
- Workspace authorization and pinned-`PaperFile` verification remain in the worker.

---

## 11. Database and schema changes

Additive migrations only:

1. `20261208130000_t3_4a_ocr_provenance`
   - `PageTextSource` enum (`DIRECT_TEXT`, `OCR`, `NO_TEXT`, `OCR_FAILED`);
   - `DocumentVersionStatus.NO_EXTRACTABLE_TEXT`;
   - `ExtractedPage.textSource`, `ocrConfidence`, `ocrProvider`, `ocrProviderVersion`, `ocrError`;
   - confidence CHECK and coverage index.
2. `20261208140000_t3_4a_docling_structure`
   - `ExtractedPage.ocrModel`, `ocrModelVersion`;
   - `ExtractionBlock.headingLevel` (1-6 CHECK).
3. `20261208150000_t3_4a_run_engine_discovery`
   - redefines the existing run-transition trigger to allow **one** `NULL -> Docling version` update while the run remains `RUNNING`;
   - engine label and terminal rows remain immutable.

No table, column or row is dropped or rewritten. Historical pages default to `DIRECT_TEXT` with NULL OCR metadata.

---

## 12. Migration evidence

- Fresh disposable PostgreSQL database: **64/64 migrations applied**, 0 failed.
- Upgrade rehearsal: 63-migration database → **64** after applying the new migration, 0 failed.
- `prisma validate`: valid.
- `prisma migrate diff` against the migrated database: **No difference detected**.
- Database tests include schema/columns/enums, confidence CHECK, heading-level CHECK, write-once parser version and the full existing suite.

---

## 13. Benchmark methodology and results

Methodology: local Node measurement of `extractPageAwarePdf` (FAST_TEXT) and HTTP measurement of the Docling sidecar (`STRUCTURED`) on the repository fixtures, with a configurable run count. The benchmark script is `apps/web/scripts/benchmark-extraction.ts`; no database is used.

Fixture set available: `apps/web/tests/fixtures/sample-paper.pdf` (2 pages) and `multipage-paper.pdf` (6 pages); additional scanned/blank fixtures were generated in `/tmp` for OCR-path probing and are not repository artifacts.

Results: see `T3-4A-OCR-DOCLING-INTEGRATION-BENCHMARK.md` (generated from actual runs). A live Docling comparison could not be completed because Docling's model download did not finish in this environment; the mocked integration proves the pipeline, not parser quality. No claim is made that Docling is more accurate than unpdf.

---

## 14. Test results

All commands were run sequentially against disposable PostgreSQL databases. No developer database was reset.

| Suite | Result |
|---|---|
| `packages/core` | 19 files / **185 tests passed** |
| `packages/storage` | 2 files / **2 tests passed** |
| `apps/web` full suite (DB-gated env split) | 180 files / **1507 tests passed** |
| `packages/db` full suite | 30 files / **289 tests passed** (after P3-T01 upgrade DB provisioning) |
| Targeted Docling/OCR/config/normalize suite | **109 tests passed** |
| Document handler DB suite | **18 tests passed** |
| `pnpm -r lint` | passed |
| `prisma validate` | valid |
| `prisma migrate diff` | no difference |
| `pnpm build` | success |
| `git diff --check` | clean |

Skipped/not executable:

- Live Docling conversion (model download blocker, §7).
- Live vLLM OCR inference (model download blocker, §7).
- Live MinIO/S3 and production worker process.

Mocked vs live:

- Docling adapter/normalization/handler tests use deterministic mocked responses.
- OCR/vLLM tests use mocked HTTP and model metadata; no live model was served.

---

## 15. Operational deployment requirements

1. Deploy the Docling sidecar (`services/docling/Dockerfile`) with a persistent `HF_HOME` model cache.
2. For STRUCTURED, no GPU/OCR server is required.
3. For STRUCTURED_WITH_OCR, serve a Docling-compatible model with vLLM:
   `vllm serve ibm-granite/granite-docling-258M --revision untied --host 0.0.0.0 --port 8000`
4. Set `OCR_SERVICE_URL` to the chat-completions URL and `OCR_MODEL` to the served model id.
5. For private Docker/Kubernetes networking, set the private-network switch and exact trusted hosts; never expose Docling/vLLM publicly.
6. Mount model caches and size the worker/sidecar timeouts for document conversion.

---

## 16. Limitations and deferred work

1. Live Docling and vLLM verification is blocked by this environment's network throughput and model size; deployment commands and compatibility evidence are provided.
2. Docling's whole-document VLM pipeline can fail the whole conversion when the provider is unavailable. Partial success and prior-generation retention limit data impact, but page-by-page salvage is not guaranteed.
3. OCR confidence is unavailable from Docling's VLM response and is stored as `NULL`.
4. Docling's standard pipeline requires model downloads on first use.
5. The interactive PDF Reader remains separate and unchanged.
6. Upload/reprocess/status endpoints (T3-6), embeddings (T3-5), Qdrant (T3-5a), retrieval (T3-7), citations (T3-8) and UI remain deferred.
7. No page-count cap was added in this mission; existing upload-size limits and future T3-6 bounds remain relevant.

---

## 17. Changed and added files

### New implementation

- `services/docling/{pyproject.toml,Dockerfile,README.md}`
- `services/docling/app/{__init__,geometry,normalize,main}.py`
- `services/docling/tests/test_geometry.py`
- `apps/web/lib/documents/docling/{types,config,client,normalize,provider}.ts`
- `apps/web/lib/documents/extraction-strategy.ts`
- `apps/web/lib/documents/endpoint-policy.ts`
- `apps/web/scripts/benchmark-extraction.ts`
- `packages/db/prisma/migrations/20261208140000_t3_4a_docling_structure/migration.sql`
- `packages/db/prisma/migrations/20261208150000_t3_4a_run_engine_discovery/migration.sql`

### New tests

- `apps/web/lib/documents/docling/{config,client,normalize}.test.ts`
- `apps/web/lib/documents/extraction-strategy.test.ts`
- `packages/db/tests/ocr-provenance.db.test.ts` (extended)
- updated `apps/web/lib/documents/document-task-handlers.db.test.ts`

### Modified implementation/configuration

- `packages/db/prisma/schema.prisma`
- `packages/db/src/extraction.ts`
- `packages/core/src/page-extraction.ts`
- `apps/web/lib/documents/page-extraction.ts`
- `apps/web/lib/documents/document-task-handlers.ts`
- `apps/web/lib/documents/ocr/{config,types}.ts` (adapted to the Docling OCR backend)
- `apps/web/lib/env.ts`
- `apps/web/lib/logging/types.ts`
- `apps/web/lib/safe-fetch-url.ts` (exact-host trusted internal endpoint policy)
- `.env.example`
- `package.json`

### Documentation

- `docs/architecture/ARCHITECTURAL_DECISIONS.md` (ADR-043)
- `docs/architecture/OCR-INTEGRATION.md` (rewritten)
- `docs/architecture/DATA_MODEL.md`
- `docs/architecture/DOCUMENT_INTELLIGENCE.md`
- `docs/architecture/SYSTEM_ARCHITECTURE.md`
- `docs/architecture/PHASE-3-ARCHITECTURE-DECISION-REPORT.md`
- `docs/architecture/DEVELOPMENT_ROADMAP.md`
- `docs/architecture/IMPLEMENTATION_PLAN.md`
- `docs/architecture/T3-4A-SCOPE-AND-READINESS-REPORT.md`
- `docs/architecture/T3-4A-DOCUMENT-INTELLIGENCE-IMPLEMENTATION-REPORT.md`
- `docs/architecture/T3-4A-OCR-INTEGRATION-IMPLEMENTATION-REPORT.md` (historical note)
- `docs/architecture/P0-product-decisions.md` (D-29 status note)
- `docs/architecture/T3-4A-OCR-DOCLING-INTEGRATION-IMPLEMENTATION-REPORT.md` (this report)
- `docs/architecture/T3-4A-OCR-DOCLING-INTEGRATION-BENCHMARK.md`

`docs/product/` remains untouched and untracked.

---

## 18. Final Git status

- Branch: `feat/t3-3-chunk-persistence`
- HEAD: `822ccbfcbf9c8cc93a88032cae9bff05de67e13c`
- Upstream: `origin/feat/t3-3-chunk-persistence`
- Divergence: `0 0`
- No stage, commit, push, merge, reset, clean, stash or branch switch.
- `git diff --check`: clean.
- `docs/product/`: preserved, untracked.

---

## 19. Recommended next engineering steps

1. Build/populate a Docling model cache and run the live benchmark (`pnpm benchmark:extraction`).
2. Deploy vLLM with Granite-Docling (or Chandra with a newer vLLM) and run a live STRUCTURED_WITH_OCR smoke test on a scanned fixture.
3. Measure Docling vs unpdf on the representative corpus and decide whether STRUCTURED should become the default for specific deployments.
4. Add a page-count/processing-time cap in the worker/sidecar.
5. Add T3-6 upload/reprocess integration and operator-visible extraction status.
6. Keep independent acceptance separate from this report's verdict.
