# T3-4a Final Independent Acceptance Audit

**Audit type:** Independent, adversarial acceptance audit (audit-only mission).
**Date:** 2026-12-08
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Audited implementation verdict (claimed):** `PASS WITH DOCUMENTED LIMITATIONS` (per `T3-4A-OCR-DOCLING-INTEGRATION-IMPLEMENTATION-REPORT.md`).
**Independent verdict (this report):** **CONDITIONAL PASS** (see §20).

> This report is the only repository artifact created by this audit. No source, test, schema, migration, or existing documentation was modified. No files were staged, committed, or pushed.

---

## 1. Executive summary

The T3-4a Document Intelligence implementation was inspected at source level, executed against fresh disposable PostgreSQL databases, and probed directly at the SQL layer. The canonical architecture is real and consistent: `unpdf` FAST_TEXT, a bounded Docling STRUCTURED sidecar, and a **hybrid** `STRUCTURED_WITH_OCR` path that runs Docling's standard pipeline (OCR disabled) over every page and sends **only** pages with no usable direct text to a self-hosted VLM via Docling's `ApiVlmEngineOptions`. All strategies converge on one `ExtractionRun → ExtractedPage → ExtractionBlock → ChunkSet → DocumentChunk → activateGeneration` pipeline.

Independently reproduced evidence matches the implementation report almost exactly:

- Core 19 files / **185** tests; Storage 2 / **2**; Web 180 files / **1507**; DB 30 files / **289**; handler DB **18**; targeted Docling/OCR/config/schema/security **109**.
- Fresh disposable databases: **64/64** migrations, 0 failed (three databases). Upgrade rehearsal **63 → 64**, 0 failed.
- `prisma validate` valid; `prisma migrate diff` "No difference detected"; `pnpm -r lint` clean; production build "Done"; `git diff --check` clean; no Persian text in changed files.
- Independent raw-SQL probe confirms the write-once engine-version trigger: `NULL → value` while `RUNNING` succeeds; a second change, an engine-label change, a reset to `NULL`, and any change after a terminal state are all rejected with `ExtractionRun identity and provenance are immutable`.
- The earlier independent audit's two material findings (OD-04 unresolved policy; whitespace-only-block inconsistency) are **resolved** by the current code/tests.

Two P2 issues prevent an unconditional acceptance:

1. **Hybrid parser-disagreement is not reconciled (P2).** If `unpdf` classifies a page as textless but Docling's *standard* pass extracts text from it, the Node normalizer labels the Docling-parsed text `OCR` (confirmed by direct probe), and the sidecar merge can replace that page's direct blocks with an empty VLM result, silently turning an already-extracted page into `NO_TEXT`. This violates the explicit "OCR does not overwrite directly extracted pages" condition and truthful acquisition provenance under a plausible (if uncommon) disagreement.
2. **The most novel logic is unverified (P2 verification gap).** The sidecar hybrid merge, page-range mapping, per-range failure isolation and block re-ordering have no automated test, and cannot be executed here because Docling is not installed. Live Docling conversion and live vLLM inference were **not** performed.

Additionally, live MinIO/S3 reads and the standalone production worker process were not exercised. These are environmental/operational limitations, distinct from code defects.

No P0 or P1 defect was found. Tenant isolation, activation atomicity/idempotency, credential handling, and the SSRF policy for the Docling hop are sound. Because real P2 defects and material verification gaps remain, the honest verdict is **CONDITIONAL PASS**, not the implementation report's `PASS WITH DOCUMENTED LIMITATIONS`.

---

## 2. Repository baseline

| Item | Observed value |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `822ccbfcbf9c8cc93a88032cae9bff05de67e13c` |
| Upstream | `origin/feat/t3-3-chunk-persistence` |
| Ahead/behind | `0 0` |
| Staged files | none |
| Modified tracked files | 24 (`.env.example`, `.github/workflows/ci.yml`, `task-types.ts`, `env.ts`, `logging/types.ts`, `private-storage.ts`, `safe-fetch-url.ts` + test, `apps/web/package.json`, `scripts/task-worker.ts`, 8 architecture docs, root `package.json`, 4 package.json/schema/extraction files) |
| Untracked T3-4a files | Docling client/config/normalize/provider/tests, handler + DB test, endpoint policy, strategy + test, generation runtime/observer, OCR config/test/types, page-extraction + test, benchmark script, 4 reports, 3 migrations, `generation.ts` + test, `ocr-provenance` test, `services/docling/` |
| New migrations | `20261208130000_t3_4a_ocr_provenance`, `20261208140000_t3_4a_docling_structure`, `20261208150000_t3_4a_run_engine_discovery` |
| Pre-existing untracked | `docs/product/` (4 files) — untouched |

No divergence from the expected baseline was found. `docs/product/` content was not read into or altered.

---

## 3. Scope and methodology

Scope: the entire T3-4a implementation set (unpdf FAST_TEXT, Docling sidecar, hybrid OCR/VLM routing, provenance, persistence/chunking/activation, migrations, security, tenancy, regressions).

Method:
- Source inspection of every new/changed implementation file.
- Differential review of supporting changes (worker, task policy, private storage, env, CI, package scripts).
- Execution of all test suites against **fresh disposable** PostgreSQL databases created for this audit (`audit_t34a_app_*`, `audit_t34a_suite_test_*`, `audit_t34a_p3t01_upgrade_*`, plus an upgrade-rehearsal DB). The developer database was never used or modified.
- Independent raw-SQL catalog and trigger probes (in rolled-back transactions).
- Direct invocation of the real Node normalizer to surface provenance behavior.
- Live-infrastructure capability checks without large downloads (Docling import attempt; vLLM/torch/registry/model-config inspection).

Findings were validated against actual code behavior and reproducible evidence; implementation claims were not accepted on their own authority.

---

## 4. Architecture verification

| Component | Observed implementation | Verdict |
|---|---|---|
| FAST_TEXT | `apps/web/lib/documents/page-extraction.ts` `extractPageAwarePdf` (unpdf 1.6.2); default strategy | Correct, preserved |
| STRUCTURED | Docling sidecar standard `PdfPipelineOptions` with `do_ocr=False`, `do_table_structure=True`; normalized into `PageAwareExtraction` | Correct at code level; live not run |
| STRUCTURED_WITH_OCR | Hybrid: sidecar runs standard pass over all pages, then `VlmPipeline` over `ocrPageNumbers` only, using `ApiVlmEngineOptions` (`VlmEngineType.API`) to an OpenAI-compatible endpoint | Correct design; merge logic untested (A-01, A-02) |
| Canonical pipeline | Same `ExtractionRun/ExtractedPage/ExtractionBlock/ChunkSet/DocumentChunk/activateGeneration` | Correct |
| Separation from PDF Reader | No reader/selection/annotation/pdfjs file changed | Correct |

Strategy resolution (`apps/web/lib/documents/extraction-strategy.ts`): `FAST_TEXT` never touches Docling/OCR; a `STRUCTURED*` request without a usable Docling endpoint throws a configuration error (fail-closed, no silent parser switch); `STRUCTURED_WITH_OCR` without a usable OCR backend degrades to `STRUCTURED` and records `ocrDowngraded=true`. Verified by 5 passing strategy tests.

The hybrid routing uses a whole-document `unpdf` pre-scan solely to compute `ocrPageNumbers` (classification), not output text; Docling is the sole output parser and no unpdf text is persisted or concatenated. This satisfies "do not blindly concatenate". See A-01 for the disagreement consequence.

---

## 5. Provenance audit

Layering is implemented correctly in schema and persistence:

- Parser identity: `ExtractionRun.engine` + `engineVersion` (`unpdf@1.6.2`, `docling@<version>`). `engineVersion` is written once from `NULL` while `RUNNING` (`setExtractionRunEngine` + trigger exception); engine label and terminal rows stay immutable.
- Page acquisition: `ExtractedPage.textSource ∈ {DIRECT_TEXT, OCR, NO_TEXT, OCR_FAILED}` (blocks inherit the page source).
- OCR identity: `ocrProvider`, `ocrProviderVersion`, `ocrModel`, `ocrModelVersion`, optional `ocrConfidence` (NULL — never fabricated), sanitized `ocrError`.

Independent raw-SQL trigger probe (rolled back; disposable DB):

| Probe | Expected | Observed |
|---|---|---|
| Set `engineVersion` NULL→`2.157.0` while RUNNING | accept | `UPDATE 1` |
| Change `engineVersion` again while RUNNING | reject | `ExtractionRun identity and provenance are immutable` |
| Change `engine` label while RUNNING | reject | same error |
| Reset `engineVersion` to NULL while RUNNING | reject | same error |
| Change `engineVersion` after terminal FAILED | reject | same error |

The **critical P0/P1 concern — a VLM-produced page labeled `DIRECT_TEXT` — is correctly prevented.** In `normalize.ts`, `textSource` is `OCR` only when the page is in `ocrPageNumbers` and usable; otherwise a usable page is `DIRECT_TEXT`. A VLM page is therefore never reported as direct.

However, the audit surfaced the **inverse** mislabel and a related overwrite risk, recorded as finding **A-01 (P2)** in §18. Direct probe with the real normalizer:

```
response page 2 text came from Docling standard pass, but page 2 ∈ ocrPageNumbers
=> normalizeDoclingResponse -> page2.textSource = OCR, text = "page two DIRECT text from Docling standard pass"
```

So `textSource = OCR` currently asserts "unpdf classified this page textless", not "the stored text was produced by the model". Under normal operation these coincide; under parser disagreement they do not.

---

## 6. Hybrid page-routing audit

- Standard pass: `services/docling/app/main.py::_convert_document` first calls the `STANDARD` converter (`do_ocr=False`) over the whole PDF; every page receives direct text + structure.
- Requested set: `ConvertRequest.ocrPageNumbers` (1-based), filtered to `1..page_count`; contiguous ranges are computed and passed to Docling's `convert(..., page_range=(start,end))`.
- VLM pass: only those ranges are converted with the `VLM` converter.
- Merge: for each direct page, the corresponding VLM page (if any) replaces the blocks; non-requested pages keep the standard result; `ord` is renumbered globally afterwards.
- Failure isolation: a per-range VLM exception appends `OCR_INFERENCE_FAILED` for the requested pages in that range and `continue`s, leaving direct pages intact.

The Node handler passes the exact `ocrPageNumbers` it computed and re-validates `classifiedPageCount === response.pageCount` (mismatch fails the run). Page acquisition classification uses the shared usable-text rule (§7).

Verdict: the routing *design* matches the mission diagram. The *merge implementation* is not covered by any automated test and has the disagreement edge in A-01; see A-02.

---

## 7. Usable-text and page-classification audit

Shared rule (`packages/core/src/page-extraction.ts`): after NUL removal (`sanitizePageText`), a page is usable iff it contains a non-whitespace character (`isUsablePageText`). The sidecar mirrors this with NUL removal + `.strip()`. Both the extract handler, the OCR routing, the normalizer and the final status decision use this same rule.

| Input | Expected | Observed |
|---|---|---|
| Empty page | non-usable | normalizer drops → `NO_TEXT`; whitespace test passes |
| Whitespace-only page | non-usable | test `treats a whitespace-only Docling page as NO_EXTRACTABLE_TEXT` passes |
| NUL-only | non-usable (NUL removed) | `sanitizePageText` removes NUL; consistent |
| Mixed whitespace+NUL | non-usable | consistent |
| Real text | usable | direct/OCR path |
| Malformed text | usable iff non-whitespace persists | verbatim storage |

The prior audit's whitespace-only inconsistency (block exists → chunker yields 0 → `ChunkSetIncompleteError` → `FAILED`) is **resolved**: the extract handler now branches on *usable pages* (`pagesWithText`), not block count, and the chunk handler's zero-block branch converges on `NO_EXTRACTABLE_TEXT`. Verified by the passing handler test.

---

## 8. OCR failure-isolation audit

Handler-level behavior (verified by 18 passing DB handler tests):

| Scenario | Expected | Observed test |
|---|---|---|
| All pages direct | no OCR; direct preserved | `does not invoke Docling when FAST_TEXT` / structured direct |
| One textless page, OCR succeeds | `OCR` page, activation | `STRUCTURED_WITH_OCR classifies OCR pages...` |
| One textless page, OCR fails, others direct | direct survives, failed page `OCR_FAILED` | `keeps direct pages when OCR fails for an additional scanned page` |
| Some textless succeed, some fail | partial outcome, usable pages activated | partial OCR path |
| All textless, OCR fails | run/version `FAILED`, retry | `fails retryably when no usable text exists and OCR failed` |
| Timeout / malformed / invalid page map | bounded errors, no corruption | client tests (timeout→retry, malformed→`INVALID_RESPONSE`, bad page→contract error) |

Cryptographic pinning: the handler verifies `PaperFile.sha256 == DocumentVersion.sha256` and re-hashes the bytes; mismatch fails closed. Direct pages are never replaced in the handler-level logic.

**Caveat:** at the *sidecar* merge level, a VLM result — including an empty one — replaces the requested page unconditionally. Under a parser-disagreement page this can overwrite direct text (A-01). This is why the matrix row "OCR failure: direct pages survive" is PARTIAL.

---

## 9. Structural-fidelity audit

Normalization (`services/docling/app/normalize.py` + `apps/web/lib/documents/docling/normalize.ts`):

| Docling element | ResearchFlow block | Verified |
|---|---|---|
| Title / SectionHeader | `HEADING` + `headingLevel` (Title→1, else `level` clamped 1–6) + `sectionPath` | Yes (unit tests) |
| Text/Caption/Footnote/formula | `PARAGRAPH` | Yes |
| ListItem | `LIST` (marker preserved when not already prefixed) | Yes |
| TableItem | `TABLE` + Markdown/TSV text + bounded `tableMeta` (rows/cols/cells/spans/header flags) | Yes |
| Picture with caption | `FIGURE` (caption text only; no fabricated description) | Yes |
| CodeItem | `CODE` | Yes |
| Reading order | global deterministic `ord` | Yes |
| Bbox | validated top-left rectangle or `NULL` (handles `TOPLEFT`/`BOTTOMLEFT` via `coord_origin`) | Yes (geometry checks) |

Structural fidelity is preserved to the `ExtractionBlock` level. Persisted `BlockKind` enum includes all six kinds (confirmed in schema and DB catalog), so `FIGURE/LIST/CODE` persist without error. Offsets are exact code-point slices of the assembled page text; geometry is validated-or-NULL, never fabricated.

Limitations (documented): `tableMeta` includes full cell text that is also present in the table block text (bounded duplication, P3 A-13); `DocumentChunk` persists `blockKind`, `sectionPath`, `bbox`, offsets and page numbers but **not** `headingLevel`/`tableMeta` (recoverable via the block join). Tables fit the token budget are kept atomic; oversized tables are split by row with header repetition (pre-existing T3-3 behavior).

---

## 10. Canonical pipeline audit

Only two handlers exist: `document.extract` and `document.chunk`, registered on the existing `BackgroundTask` worker (`scripts/task-worker.ts` merges `DOCUMENT_HANDLERS`). No Docling- or OCR-specific queue, worker, chunker, persistence model or activation path exists. `task-types.ts` registers both as `REQUIRED_USER` workspace-scoped.

All three strategies produce the same `PageAwareExtraction` and flow through the identical `createExtractedPage/createExtractionBlock` → chunk task → `buildChunkSetFromExtractionRun` → `activateGeneration`.

Chunk provenance: `buildChunkSetFromExtractionRun` copies `blockKind`, `sectionPath`, `bbox`, `charStart/charEnd`, `pageNumber`; chunk offsets/keys are deterministic; a chunk never crosses a page.

---

## 11. Generation-activation audit

`packages/db/src/generation.ts::activateGeneration`:

- One transaction; `SELECT ... FOR UPDATE` on `DocumentVersion`, `ExtractionRun`, `ChunkSet`.
- Requires run `SUCCEEDED`, chunk set `READY`, and `chunkSet.extractionRunId == run`.
- Rejects `pageCount == 0` and `chunkCount == 0` (`GenerationIncompleteError`) — no empty generation can be activated.
- Sets **both** `activeExtractionRunId` and `activeChunkSetId` in a single `DocumentVersion.update`, plus `status: READY`, `pageCount`, `extractor`.
- Captures previous pointers for observability; historical generations remain resolvable.

Idempotency: `buildChunkSet` uses an advisory lock and reuse; the handler test `reuses one succeeded run and one chunk generation on duplicate execution` passes. A re-run of the same task attempt with a `SUCCEEDED` run re-enqueues the chunk task without re-extracting.

No-text path: when `pagesWithText == 0` and no previous generation exists, the handler activates the extraction run (page-only) and sets `NO_EXTRACTABLE_TEXT`; no chunk set is created or activated. When a previous `READY` generation exists, it is retained. `PROCESSING` is never left behind.

Verdict: PASS.

---

## 12. Security audit

- Server-side only; no Workspace/member endpoint configuration exists; no browser-visible credentials.
- `safeFetchUrl` (Docling hop) is strong: scheme/credential checks, DNS classification against a conservative blocklist, **pinned** TCP/TLS to the validated IP, redirects refused for credentialed calls (`redirect: "error"`), per-hop re-resolution, response-size cap, timeouts.
- Trusted private endpoints require **both** `*_ALLOW_PRIVATE_NETWORK=true` and an exact hostname in `*_TRUSTED_HOSTS`. The Docling client passes the allowlist policy into `safeFetchUrl`. Cloud-metadata/link-local/documentation/multicast ranges remain in `ALWAYS_BLOCKED_*` and are blocked even for a trusted host (verified by tests and code).
- The allowlist cannot be set from request data, task payload or Workspace settings.
- Credentials, PDF bytes and extracted text are not logged by the Node client (identifiers/counts/durations only). The sidecar logs strategy/page/block/failure counts and exception *type names*, not content.
- Workspace authorization is re-verified at execution (`workspace-guard.ts`): workspace ACTIVE and not deleted; creator membership ACTIVE for USER tasks; referenced `WorkspacePaper` visible with an ACTIVE WORKSPACE-scoped library resource.

**Gap (A-06, P3):** for the **OCR/VLM hop**, the Node `safeFetchUrl` is *not* used. The URL is forwarded to the sidecar, which resolves DNS and rejects private addresses unless trusted, then lets Docling make the actual connection. There is no IP pinning for that hop, Docling's redirect behavior is not constrained by ResearchFlow, and a transient `getaddrinfo` failure in `_validate_ocr_endpoint` falls back without a private-address check. Because the endpoint is operator-configured, exploitability is limited (it requires control of the operator's DNS/host), so this is a defense-in-depth gap rather than an exposed SSRF. Recommended: pin/validate at connection time or proxy the OCR call through the sidecar's own controlled client.

---

## 13. Docling sidecar audit

`services/docling`:

- Bounded responsibility: `POST /convert` (base64 PDF + strategy + page set + optional OCR descriptor) and `GET /health`. No DB, queue, tenancy, chunking or activation.
- Input bounds: `MAX_REQUEST_BYTES` (default 100 MiB) enforced on `content-length` and decoded payload; `base64.b64decode(validate=True)`.
- Time bounds: `document_timeout` on converters and `CONVERT_TIMEOUT_S` acquire timeout; `ApiVlmEngineOptions.timeout` for OCR calls.
- Concurrency: `threading.Semaphore(MAX_CONCURRENCY)` (default 1).
- Failures: sanitized codes only (`CONVERSION_FAILED`, `OCR_BACKEND_REQUIRED`, `OCR_ENDPOINT_*`, `REQUEST_TOO_LARGE`); exception text not returned or logged.
- Filesystem: uses `io.BytesIO` only; no arbitrary paths.
- Converter cache bounded to 4 entries; keyed by strategy/URL/model/preset/API-key hash.
- Version: `importlib.metadata.version("docling")`; pinned `docling==2.157.0` (→ `docling-slim` + `docling-core>=2.109`).

Issues:
- **A-07 (P3):** `_semaphore.acquire(...)` is a **blocking** call inside the `async def convert`, on the event loop. With `MAX_CONCURRENCY=1`, a concurrent second request blocks the loop (and `/health`) for up to `CONVERT_TIMEOUT_S`. Low impact at current scale; use an async semaphore or run the acquire in a threadpool.
- **A-08 (P3):** no explicit input page-count / `max_num_pages` bound; a huge PDF can consume CPU/time until `document_timeout` (110 s). Node caps *response* pages at 2000, not input pages.
- **Dependency pinning:** `pyproject.toml` pins `docling==2.157.0`, `requires-python >=3.12`; FastAPI/uvicorn/pydantic ranges. Relationship to `docling-core`/`docling-ibm-models` is transitive (documented via the `standard` extra). Reasonable, but the `docling` metapackage resolves to `docling-slim[standard]`; operators should pin the resolved set for reproducibility.

---

## 14. Database-migration audit

All three migrations are additive and non-destructive:

1. `20261208130000_t3_4a_ocr_provenance` — creates `PageTextSource`; adds `NO_EXTRACTABLE_TEXT` to `DocumentVersionStatus`; adds nullable `ocrConfidence/ocrProvider/ocrProviderVersion/ocrError` and `textSource NOT NULL DEFAULT 'DIRECT_TEXT'`; `ocrConfidence` CHECK `[0,1]`; coverage index. Existing pages default to `DIRECT_TEXT`.
2. `20261208140000_t3_4a_docling_structure` — adds nullable `ocrModel`, `ocrModelVersion`, `headingLevel`; `headingLevel` CHECK `1..6`.
3. `20261208150000_t3_4a_run_engine_discovery` — `CREATE OR REPLACE FUNCTION` for the existing run-transition trigger; permits exactly one `NULL → value` `engineVersion` write while `RUNNING`, keeps engine and terminal rows immutable.

Independent DB catalog probe (disposable DB):

```
PageTextSource = DIRECT_TEXT,OCR,NO_TEXT,OCR_FAILED
DocumentVersionStatus has NO_EXTRACTABLE_TEXT = t
textSource: NOT NULL default 'DIRECT_TEXT'
ocrConfidence/ocrProvider/ocrProviderVersion/ocrError/ocrModel/ocrModelVersion: nullable
headingLevel: nullable integer
CHECK ExtractedPage_ocrConfidence_range [0,1]; CHECK ExtractionBlock_headingLevel_range [1,6]
trigger t3_2_enforce_extraction_run_transition contains the engineVersion/RUNNING write-once logic
trigger ExtractionRun_transition_guard attached to ExtractionRun
```

Migration evidence (independently reproduced):

- Fresh disposable DBs (3): **64/64 applied, 0 failed** each.
- Upgrade rehearsal: **63 → 64, 0 failed**.
- `prisma migrate diff`: "No difference detected".
- `prisma validate`: valid.
- Write-once trigger behavior: verified by direct SQL (§5) and by `ocr-provenance.db.test.ts`.

Concurrency: `claimTask` is an atomic conditional update, so the same `BackgroundTask` cannot execute concurrently; a stale requeue increments `attempts`, producing a *new* idempotency key/run rather than mutating the old run's engine version. The write-once update is therefore safe under the worker's claim model.

---

## 15. Workspace-isolation audit

- `verifyDocumentChain` scopes `Document`, `DocumentVersion` and `PaperFile` by `workspaceId` + `paperId`; missing/foreign ids throw the same not-found error (no cross-tenant disclosure); hash mismatch fails closed.
- `readPinnedPaperFileBytes` filters `PaperFile` by `id` + `ownerWorkspaceId` + `paperId`, asserts the object-key workspace prefix, and reads via the workspace-scoped storage helper. It deliberately does not follow "latest PaperFile".
- The worker's generic `verifyTaskWorkspace` runs before the handler and re-checks workspace/membership/resource visibility.
- Composite tenant foreign keys in the schema remain the primary proof.

Verified by handler DB tests (`rejects a version from another Workspace`, `fails closed when PaperFile and DocumentVersion hashes disagree`) and by code inspection. No user-controlled OCR endpoint injection path exists; no tenant identity is taken from a payload field alone.

---

## 16. Regression audit

- `unpdf` FAST_TEXT unchanged and default; core page-extraction tests and web page-extraction tests pass; no reader/selection/pdfjs file changed.
- T3-2/T3-3 persistence, startedAt immutability, chunk persistence and generation suites pass (part of 289 DB tests).
- BackgroundTask claim/retry/recovery semantics unchanged except the additive handler registration.
- `private-storage.ts` change is purely additive (`readPinnedPaperFileBytes`).
- CI change only adds `T3_4A_TEST_DATABASE_URL` to the suite-variable loop.
- `package.json` changes add test/benchmark scripts and the `./generation`/`./page-extraction` exports.
- Observability: additive log events only (`DOCLING_*`, `DOCUMENT_EXTRACTION_STRATEGY_SELECTED`). One inaccuracy: A-03.

No unintended scope expansion (no embeddings/Qdrant/retrieval/RRF/citations/KG/OCR UI) was found.

---

## 17. Test execution evidence

All commands were run by the auditor, sequentially, against disposable databases in this environment.

| Suite / check | Command (abridged) | Result |
|---|---|---|
| Core | `pnpm --filter @paper-viewer/core test` | 19 files / **185** passed |
| Storage | `pnpm --filter @paper-viewer/storage test` | 2 files / **2** passed |
| Targeted Docling/OCR/schema/security | `vitest run lib/documents/{docling,ocr} extraction-strategy page-extraction safe-fetch-url` | 7 files / **109** passed |
| DB full (fresh DB) | `vitest run --no-file-parallelism` with all `*_TEST_DATABASE_URL` | 30 files / **289** passed |
| Handler DB | `vitest run lib/documents/document-task-handlers.db.test.ts` | **18** passed |
| Web full | `vitest run --no-file-parallelism` with all `*_TEST_DATABASE_URL` | 180 files / **1507** passed |
| Lint | `pnpm -r lint` | clean (4 projects) |
| Prisma validate | `prisma validate` | valid |
| Prisma generate | `prisma generate` | succeeded |
| Migration diff | `prisma migrate diff --from-url … --to-schema-datamodel …` | No difference detected |
| Fresh migrations | 3 disposable DBs | 64/64, 0 failed |
| Upgrade rehearsal | 63-migration DB → full | 63 → 64, 0 failed |
| Production build | `pnpm build` | "Done" |
| Whitespace | `git diff --check` | clean |
| Persian scan | regex over changed+untracked (excl. `docs/product/`) | none |
| Sidecar geometry | manual asserts (same cases as `test_geometry.py`) | all pass |
| Write-once trigger | raw SQL probe (rolled back) | as specified |

Skipped / not executable:
- Live Docling conversion and live Docling-dependent sidecar tests (Docling not installed; see §18/A-02).
- `services/docling/tests/test_geometry.py` via `pytest` (pytest not installed); geometry cases were executed via a manual equivalent.

Mocked vs live: all Docling/OCR adapter and normalization tests use deterministic mocked HTTP/JSON. No live provider result is claimed.

---

## 18. Live-infrastructure limitations (independently assessed)

### 18.1 Live Docling
- `python3 -c "import app.main"` in `services/docling` fails: `ModuleNotFoundError: No module named 'docling_core'`. `docling` is not installed in the system Python nor in the vLLM venv. The sidecar therefore **cannot start** here.
- The reported blocker (PyPI ~250 kbps, a 514 MB CUDA/torch download, Hugging Face ~70 KB/s, environment restart) is consistent with a purely *environmental* install failure, not a code defect. The adapter API usage was validated against the published `docling-slim` 2.157.0 and `docling-core` 2.110.0 wheels (VLM options, `generate_page_images=True` requirement, `PageItem`/`ProvenanceItem`/`BoundingBox.coord_origin`, `ListItem.marker`, `TableItem.data`), but wheel inspection is **not** a successful import or conversion.
- **Verdict: NOT VERIFIED (environmental blocker documented).**

### 18.2 Live vLLM
- vLLM **0.11.0** present; `Idefics3ForConditionalGeneration` is in the registry; torch `2.8.0+cu129` with CUDA available; the `granite-docling-258M` (`untied`) `config.json` reports `architectures: ["Idefics3ForConditionalGeneration"]`, `model_type: idefics3`.
- This establishes **architecture and registry compatibility** and **API-contract plausibility**, but not model loading, not live inference, and not end-to-end Docling VLM processing. The 746 MB model was not downloaded.
- **Verdict: NOT VERIFIED (architecture/registry compatible; live inference not performed).**

### 18.3 MinIO/S3 and production worker
- Pinned reads are exercised with injected bytes; live S3/MinIO was not exercised. `readPinnedPaperFileBytes` is workspace-scoped and hash-verified at code level.
- The standalone production worker process was not run against live infrastructure.
- **Verdict: NOT VERIFIED (code-level PASS).**

These are environmental/operational. They do not by themselves evidence a code defect, but they are material verification gaps and are treated as such in the verdict.

---

## 19. Findings by severity

### P0 — Critical
None.

### P1 — Major
None.

### P2 — Important defect / acceptance-requirement gap

**A-01 — Hybrid parser-disagreement is not reconciled (provenance mislabel + possible direct-text overwrite).**
- Location: `services/docling/app/main.py::_convert_document` (block assembly ~L294–341; `ocr_pages[target] = page` ~L312–320; merge replacing blocks ~L327–341); `apps/web/lib/documents/docling/normalize.ts` (`ocrEligible`/`textSource` ~L112–135); classification in `document-task-handlers.ts` ~L423–445.
- Evidence: (a) direct probe of the real normalizer labels Docling-*direct* text `OCR` when the page is in `ocrPageNumbers`; (b) code inspection shows `ocr_pages[target] = page` is unconditional even when `page.blocks` is empty, and the merge replaces the direct page's blocks with `ocr_page.blocks`.
- Reproduction: a page where `unpdf` yields no usable text but Docling's standard pass does, and the VLM returns empty/whitespace (or a page with no blocks but no reported failure).
- Impact: that page's already-extracted direct text becomes `NO_TEXT` (silent content loss capped to one page), or is mislabeled `OCR`. Violates "OCR does not overwrite directly extracted pages" and truthful acquisition provenance.
- Expected: direct pages are replaced only when the direct page has no usable text, and `OCR` is asserted only when the stored text actually came from the VLM.
- Remediation: derive `ocrPageNumbers` from the Docling standard pass (pages with no usable blocks) instead of / in addition to `unpdf`; in the merge, skip replacement when the direct page has usable text; label `textSource` from the true source (a page that ended usable from the standard pass stays `DIRECT_TEXT`). Add a regression test for the disagreement case.

**A-02 — Sidecar hybrid merge lacks automated coverage; live Docling not executed (material verification gap).**
- Location: `services/docling/app/main.py::_convert_document`, `_contiguous_ranges`, page-range mapping, `document_to_pages`; `services/docling/tests/` contains only geometry tests.
- Evidence: only geometry has tests (manual run here); the merge, failure isolation, renumbering and block re-ordering are unexercised; Docling is not installed so the sidecar cannot be started.
- Impact: the most novel and highest-risk logic is unverified by automation and by live execution.
- Remediation: introduce a pure, Docling-independent unit test for the merge/routing (inject fake `CanonicalPage` lists and a stub VLM call), and run at least one live Docling conversion and one live vLLM smoke test in a capable environment.

### P3 — Non-blocking limitation / maintainability

- **A-03 — Misleading start-of-run log.** `document-task-handlers.ts` (~L372) logs `engine: "unpdf", engineVersion: "1.6.2"` for every run, including Docling strategies. The completion log correctly uses `extraction.engine`. Fix: log the resolved engine.
- **A-04 — Contradictory OCR provenance on success+failure.** `normalize.ts`: a page in `ocrPageNumbers` with usable text and a `pageFailures` entry gets `textSource=OCR` but a non-null `ocrError`. A requested page that yields no text with no reported failure becomes `NO_TEXT`, not `OCR_FAILED`. Minor truthfulness gaps.
- **A-05 — Unpdf classification failure degrades scanned docs to terminal no-text.** If the classification `unpdf` scan throws, `ocrPageNumbers` stays empty and `ocrAttempted=0`, so a fully-scanned document with OCR configured ends `NO_EXTRACTABLE_TEXT` instead of attempting OCR or failing retryably. Logged, no fake data.
- **A-06 — OCR-hop SSRF controls weaker than the Docling hop.** No IP pinning for the OCR endpoint, Docling's redirect behavior uncontrolled, and a `getaddrinfo` failure fallback without a private-address check in `_validate_ocr_endpoint`. Operator-scoped ⇒ defense-in-depth gap.
- **A-07 — Blocking semaphore in async endpoint.** `_semaphore.acquire` on the event loop can starve `/health` under concurrency.
- **A-08 — No input page-count bound in the sidecar.** Only time-bounded; add a `max_num_pages`/page cap.
- **A-09 — `pipeline: "HYBRID"` reported even when zero pages went to VLM.** Cosmetic.
- **A-10 — Untracked `__pycache__`.** Five `.pyc` files under `services/` and no ignore rule; must be ignored before any commit.
- **A-11 — Root `package.json` script indentation/key order.** `benchmark:extraction` inserted with inconsistent indentation (valid JSON).
- **A-12 — ADR-043 status overstates verification.** Line 416 says "Docling standard-pipeline execution … verified" while the report says live Docling conversion was not executed. Reword to "mocked integration and source-wheel API verification only".
- **A-13 — Table metadata duplication / chunk metadata gap.** `tableMeta.cells[].text` duplicates table block text (bounded); `DocumentChunk` omits `headingLevel`/`tableMeta` (recoverable via block join). Documented limitation.
- **A-14 — Strict bbox validation.** `validatePageBbox` has no tolerance; a clamped Docling bbox could be dropped on float-epsilon overshoot (bbox NULL, text retained; harmless).
- **A-15 — Strategy comment drift.** `extraction-strategy.ts` header does not describe the standard-first hybrid behavior (implementation and docs do).

### Prior independent-audit findings — reconciliation
- **F2-1 (OD-04/AC-19 unresolved):** resolved by the ADR-042/043 addendum and the readiness-report decision; implementation uses deterministic `NO_EXTRACTABLE_TEXT` (no chunk set, no lingering `PROCESSING`) plus page-only activation of the extraction run. Compliant with "do not activate an empty chunk generation".
- **F2-2 (whitespace-only inconsistency):** resolved; usable-text policy unified; test passes.
- **F3-15 (`PROCESSING` indefinitely):** resolved; terminal `NO_EXTRACTABLE_TEXT` is set.

---

## 20. Acceptance matrix

| Area | Acceptance requirement | Result | Evidence |
|---|---|---|---|
| unpdf | Existing direct extraction preserved | **PASS** | 185 core + page-extraction tests; FAST_TEXT default |
| Docling | Structured processing works at code level | **PARTIAL** | Adapter/normalize unit tests pass; sidecar runtime untested; live not run |
| Hybrid pipeline | OCR only on textless pages | **PARTIAL** | Routing verified; sidecar merge untested; disagreement edge A-01 |
| Provenance | VLM output never labeled `DIRECT_TEXT` | **PASS** | normalize logic enforces OCR-only-when-eligible; probe confirms |
| Provenance | Direct Docling text never mislabeled / overwritten | **FAIL** | A-01 (inverse mislabel + overwrite edge) |
| OCR failure | Direct pages survive OCR failure | **PARTIAL** | Handler tests pass; sidecar-level overwrite edge A-01 |
| Structural mapping | Headings/tables/lists/order preserved | **PASS** | normalize tests + enum catalog |
| Canonical pipeline | All strategies converge | **PASS** | single handler/persistence/activation path |
| Chunking | Provenance/offsets correct | **PASS** | chunker copies kind/section/bbox/offsets; advisory-lock reuse |
| Activation | Atomic and idempotent | **PASS** | FOR UPDATE + single update; duplicate test |
| No-text | `NO_EXTRACTABLE_TEXT` semantics correct | **PASS** | tests; prior inconsistency resolved |
| Security | Trusted endpoints remain constrained | **PARTIAL** | Docling hop strong; OCR hop weaker (A-06) |
| Sidecar | Resource/access boundaries valid | **PARTIAL** | bounded request/timeout/concurrency; no page cap (A-08); blocking semaphore (A-07) |
| Migrations | Safe and backward-compatible | **PASS** | fresh 64/64, upgrade 63→64, catalog + trigger probe |
| Tenant isolation | Workspace boundaries enforced | **PASS** | workspace-scoped queries, pinned bytes, guard; tests |
| PDF Reader | Existing functionality preserved | **PASS** | no reader/selection/pdfjs files changed |
| Regression | Existing tests remain valid | **PASS** | 1507 web + 289 DB + 185 core + 2 storage |
| Live Docling | Operational verification | **NOT VERIFIED** | docling not installed; sidecar cannot start |
| Live vLLM | Operational verification | **NOT VERIFIED** | model not downloaded; arch/registry only |
| MinIO/S3 | Operational verification | **NOT VERIFIED** | injected bytes; no live storage |
| Worker | Production process verification | **NOT VERIFIED** | standalone worker not run against live infra |

---

## 21. Final verdict

**CONDITIONAL PASS.**

- No P0 and no P1 defect was found. Tenant isolation, activation atomicity/idempotency, credential handling, the Docling-hop SSRF policy, and migration safety are sound and independently verified.
- One **P2** correctness/provenance defect remains (**A-01**: hybrid parser-disagreement can mislabel direct text as `OCR` and, in an empty-VLM case, silently convert an already-extracted direct page to `NO_TEXT`).
- One **P2** material verification gap remains (**A-02**: the sidecar hybrid merge/routing is untested and live Docling/vLLM were not executed).
- Several P3 limitations and unverified live-infrastructure rows remain.

Distinctions:
- **Implementation acceptance (code level):** substantially accepted — the architecture, persistence, tenancy, activation and security contract are implemented and pass the full automated suite.
- **Live infrastructure verification:** **not established** for Docling, vLLM, MinIO/S3 and the standalone worker. Mocked tests and source-wheel inspection do **not** prove live inference.
- **Production readiness:** **not established**; A-01/A-02 and the unverified live paths must be closed first.

A code-level result must not be presented as proof that live Docling and vLLM inference work. The implementation report's `PASS WITH DOCUMENTED LIMITATIONS` is therefore not adopted as-is; the correct status is CONDITIONAL PASS pending remediation of A-01 and closure/acceptance of A-02.

---

## 22. Recommended remediation priorities

1. **(P2, A-01)** Reconcile parser disagreement: derive OCR routing from the Docling standard pass and/or refuse to replace a direct page that has usable text; set `textSource` from the true text origin. Add a regression test (unpdf-textless + Docling-direct + empty VLM).
2. **(P2, A-02)** Add a Docling-independent unit test for `_convert_document` merge/routing/failure isolation; then run one live Docling conversion and one live vLLM smoke test in a capable environment.
3. **(P3, A-06)** Harden the OCR hop: pin the resolved IP at connection time and constrain redirects (or proxy the OCR call through a controlled client); remove the unchecked `getaddrinfo` fallback.
4. **(P3, A-03/A-04/A-05)** Correct log engine metadata, resolve OCR success+failure provenance contradictions, and make classification failure either retryable or OCR-attempting.
5. **(P3, A-07/A-08)** Use an async semaphore and add an input page-count bound in the sidecar.
6. **(P3, A-10/A-11/A-12/A-15)** Add a `services/docling` `.gitignore` for `__pycache__`, normalize `package.json`, tighten ADR-043 wording, and correct the strategy comment.
7. Obtain independent acceptance of the corrected implementation; do not commit/push under the earlier `PASS` claim.

---

## 23. Final Git status

- Branch: `feat/t3-3-chunk-persistence`; HEAD: `822ccbfcbf9c8cc93a88032cae9bff05de67e13c`; upstream: `origin/feat/t3-3-chunk-persistence`; divergence `0 0`.
- No source, test, schema, migration or existing documentation file was modified by this audit (verified: 52 pre-report working-tree entries unchanged; the audit report is the single new artifact, bringing the count to 53).
- No files were staged; no commit, push, merge, reset, clean, stash or branch switch occurred.
- `docs/product/` remains untouched and untracked (4 files).
- `git diff --check`: clean. No Persian text in changed/untracked files (excluding `docs/product/`).
- Untracked build artifacts under `services/docling/**/__pycache__` exist (5 `.pyc`) and should be ignored before any future commit (A-10).

**This audit implements no fixes.** Defects are listed in priority order in §22 and await a separate remediation authorization.
