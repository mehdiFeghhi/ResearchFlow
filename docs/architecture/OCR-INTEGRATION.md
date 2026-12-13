# Docling and Self-Hosted OCR Integration

> **Historical design note (M11, 2026-12-13).** The current runtime schema accepts only
> `DOCUMENT_EXTRACTION_STRATEGY=FAST_TEXT` or `STRUCTURED`. `STRUCTURED_WITH_OCR` and the OCR/VLM
> environment variables described below are **not** part of the supported V1 path; they remain here
> as the T3-4a design record and future-work proposal. Scanned PDFs without a text layer become
> `NO_EXTRACTABLE_TEXT` in the current release.

**Status:** Implemented in T3-4a (2026-12-08). Docling standard-pipeline execution and mocked provider tests are verified; live vLLM inference is verified only where `T3-4A-OCR-DOCLING-INTEGRATION-IMPLEMENTATION-REPORT.md` records live evidence.
**Decisions:** ADR-042 (initial OCR adapter, superseded in part) and ADR-043 (Docling + self-hosted OCR).
**Implementation report:** `T3-4A-OCR-DOCLING-INTEGRATION-IMPLEMENTATION-REPORT.md`.

## 1. Three components, one pipeline

| Component | Responsibility | Infrastructure |
|---|---|---|
| `unpdf` | FAST_TEXT direct PDF text extraction. Page-aware text, sanitation, dimensions, exact offsets, validated-or-NULL bbox. | None; runs in the Node worker. |
| Docling | STRUCTURED parsing: reading order, headings/sections, paragraphs, lists, tables, figures, page association, table grid, geometry. | Python sidecar (`services/docling`). Standard pipeline runs on CPU/GPU; models are cached. |
| Self-hosted OCR/VLM | STRUCTURED_WITH_OCR inference for scanned/pages with no usable text layer. | Operator-configured vLLM (or another OpenAI-compatible server) serving a Docling-compatible vision model. |

All three converge on the canonical `ExtractionRun → ExtractedPage → ExtractionBlock → ChunkSet → DocumentChunk → activateGeneration` contract. There is no Docling-specific or OCR-specific chunker, persistence model, activation path, queue, worker or tenant model.

The interactive Library PDF Reader is separate. It is not replaced by Docling, and its text selection does not depend on OCR.

## 2. Extraction strategies

Strategy is deployment-scoped (`DOCUMENT_EXTRACTION_STRATEGY`), never a Workspace/member setting.

| Strategy | Parser | OCR | External infrastructure |
|---|---|---|---|
| `FAST_TEXT` (default) | `unpdf` | Never | None |
| `STRUCTURED` | Docling standard pipeline | Disabled (`do_ocr=False`) | Docling sidecar |
| `STRUCTURED_WITH_OCR` | Docling standard pass + VLM fallback for textless pages | Self-hosted OpenAI-compatible endpoint | Docling sidecar + vLLM/model |

- A missing/invalid Docling endpoint fails a `STRUCTURED*` run with an explicit configuration error; it never silently changes parser.
- If `STRUCTURED_WITH_OCR` is requested but OCR is unusable, the run degrades to `STRUCTURED` and records `ocrDowngraded=true`.
- `FAST_TEXT` never invokes Docling or OCR, even if those services are configured.
- No strategy concatenates unpdf and Docling text. For `STRUCTURED_WITH_OCR`, the **Docling standard pass is authoritative** for direct-text availability, direct-text content and OCR eligibility; `unpdf` is never consulted. Only pages with no usable direct text are sent to the VLM, and the persisted text always comes from Docling.

## 3. Docling sidecar contract

`POST /convert` with JSON:

```json
{
  "protocolVersion": "1",
  "strategy": "STRUCTURED",
  "pdf": "<base64 pinned PDF>",
  "ocr": null
}
```

Response (bounded, versioned):

```json
{
  "protocolVersion": "1",
  "parser": { "name": "docling", "version": "2.157.0", "pipeline": "STANDARD" },
  "ocr": null,
  "pageCount": 3,
  "pages": [
    {
      "pageNumber": 1,
      "widthPt": 612,
      "heightPt": 792,
      "rotation": 0,
      "textSource": "DIRECT_TEXT",
      "blocks": [
        {
          "ord": 0,
          "kind": "HEADING",
          "text": "Introduction",
          "bbox": { "x": 72, "y": 90, "w": 468, "h": 18 },
          "headingLevel": 1,
          "sectionPath": "Introduction",
          "tableMeta": null
        }
      ]
    }
  ],
  "pageFailures": [],
  "warnings": [],
  "timings": { "convertMs": 1234 }
}
```

Mapping:

| Docling item | ResearchFlow block |
|---|---|
| Title / section header | `HEADING` + `headingLevel` + `sectionPath` |
| Paragraph / caption / footnote / reference | `PARAGRAPH` |
| List item | `LIST` |
| Table | `TABLE` + bounded `tableMeta` (rows/cols/cells/spans/headers) and Markdown/TSV text |
| Picture with caption | `FIGURE` + caption text (no fabricated description) |
| Code / formula | `CODE` / `PARAGRAPH` |
| Reading order | deterministic global `ord` |
| Provenance bbox | validated top-left page-relative rectangle or `NULL` |

The sidecar never returns page images. The Node worker re-validates page count, page numbers, `ord` uniqueness, heading levels, geometry and text bounds.

## 4. Self-hosted OCR/VLM

`STRUCTURED_WITH_OCR` is a **hybrid Docling pipeline**:

1. The standard PDF pipeline parses every page with OCR disabled (`do_ocr=False`), producing direct text, reading order, headings, tables and geometry.
2. The standard pass is the **sole authority** for OCR eligibility: a page is eligible only when it has no usable direct text (empty or whitespace-only after NUL removal). Eligibility is derived inside the sidecar; the worker does not supply it and `unpdf` is not consulted.
3. Only eligible pages are sent to Docling's `VlmPipeline` with `ApiVlmEngineOptions` (`VlmEngineType.API`) pointed at an OpenAI-compatible `/v1/chat/completions` endpoint.
4. VLM output is accepted only for eligible pages and only when non-empty. A direct-text page is never replaced, and an empty/missing/malformed/duplicate OCR result becomes `OCR_FAILED` (never a fabricated success).
5. The sidecar reports a truthful per-page `textSource` (`DIRECT_TEXT`, `OCR`, `NO_TEXT`, `OCR_FAILED`) describing the accepted content; failures are isolated to the affected pages and successful direct pages remain.

This is the supported Docling mechanism for vLLM/Ollama/LM Studio. The model runs in the inference server; the sidecar does not load it, and no page with usable direct text is re-OCR'd.

Request field:

```json
{
  "serviceUrl": "http://vllm:8000/v1/chat/completions",
  "apiKey": null,
  "model": "ibm-granite/granite-docling-258M",
  "modelRevision": "untied",
  "preset": "granite_docling",
  "provider": "vllm",
  "timeoutMs": 120000,
  "maxRetries": 1,
  "allowPrivateNetwork": true,
  "trustedHosts": ["vllm"]
}
```

- The preset selects the prompt/response format (DocTags, DocLang, Markdown, HTML). Models whose output is not Docling-compatible (or not supported by the deployed vLLM build) must not be used.
- The sidecar records the provider name, vLLM version (best-effort `/version`), model and model revision. Per-page confidence is `NULL` because Docling's VLM response does not expose a reliable page confidence; it is never fabricated.
- OCR retries are bounded by `OCR_MAX_RETRIES` inside the sidecar; the Node Docling client separately applies `DOCLING_MAX_RETRIES` to transient transport failures. The two limits are documented because they can multiply attempts.
- If OCR is not configured, `STRUCTURED_WITH_OCR` behaves as `STRUCTURED`; scanned pages produce `NO_EXTRACTABLE_TEXT`, never a fake chunk.

## 5. Security and configuration

All configuration is server-side. There is no Workspace/member OCR or Docling endpoint configuration.

| Variable | Meaning |
|---|---|
| `DOCUMENT_EXTRACTION_STRATEGY` | `FAST_TEXT` (default), `STRUCTURED`, `STRUCTURED_WITH_OCR`. |
| `DOCLING_SERVICE_URL` / `DOCLING_API_KEY` | Sidecar endpoint and optional bearer key. |
| `DOCLING_TIMEOUT_MS` / `DOCLING_MAX_RETRIES` | Adapter timeout/retry limits. |
| `DOCLING_ALLOW_PRIVATE_NETWORK` / `DOCLING_TRUSTED_HOSTS` | Exact-host private/loopback allowlist for self-hosted Docling. |
| `OCR_ENABLED` | Must be exactly `true`. |
| `OCR_SERVICE_URL` / `OCR_API_KEY` | OpenAI-compatible inference endpoint and optional key. |
| `OCR_PROVIDER` / `OCR_PRESET` / `OCR_MODEL` / `OCR_MODEL_REVISION` | Inference engine, Docling preset and model provenance. |
| `OCR_TIMEOUT_MS` / `OCR_MAX_RETRIES` | Sidecar OCR timeout/retry limits. |
| `OCR_ALLOW_PRIVATE_NETWORK` / `OCR_TRUSTED_HOSTS` | Exact-host private/loopback allowlist for the inference server. |

Endpoint policy:

- Public endpoints require HTTPS and are SSRF-validated on every request (DNS classification, pinned connection, redirects refused, size cap).
- Private/loopback endpoints are permitted only when private-network access is explicitly enabled **and** the exact hostname is allowlisted. The allowlist never comes from request data or a Workspace member.
- Link-local, cloud-metadata, multicast and translation prefixes remain blocked even for a trusted host.
- Credentials, PDF bytes and extracted text are never logged. Response size, request size, concurrency and document timeout are bounded.

## 6. Provenance and partial extraction

- `ExtractionRun.engine`/`engineVersion` = parser (`unpdf@1.6.2`, `docling@<version>`). The Docling version is written once while the run is `RUNNING`; terminal runs are immutable.
- `ExtractedPage.textSource` = `DIRECT_TEXT`, `OCR`, `NO_TEXT` or `OCR_FAILED`.
- `ocrProvider`/`ocrProviderVersion` = inference engine/version; `ocrModel`/`ocrModelVersion` = model/revision.
- `ExtractionBlock` = `ord`, `kind`, `sectionPath`, `headingLevel`, validated `bbox`, exact page offsets, bounded `tableMeta`.
- A page is usable only when its NUL-stripped text has a non-whitespace character. Empty and whitespace-only pages share one policy.
- A mixed document with at least one usable page continues through normal chunking. `READY` means an active chunk set exists for the usable text; it does not claim every physical page has text.
- No usable text and no retryable OCR failure → `NO_EXTRACTABLE_TEXT`, no chunk set, no lingering `PROCESSING`.
- No usable text and OCR failed after retries → run/version `FAILED`; the existing `BackgroundTask` retry creates a new run.
- A Docling `PARTIAL_SUCCESS` preserves returned pages and records `pageFailures` as `OCR_FAILED` where applicable. A whole-conversion failure leaves the previous active generation intact; it never corrupts successful content or activates an empty chunk set.

## 7. Operational deployment

1. Deploy `services/docling` (Docker image included) with a persistent `HF_HOME` model cache.
2. For structured-only parsing, no GPU or OCR server is required.
3. For OCR, deploy vLLM with a Docling-compatible model, for example:

   ```bash
   vllm serve ibm-granite/granite-docling-258M --revision untied \
     --host 0.0.0.0 --port 8000
   ```

4. Set `OCR_SERVICE_URL` to the chat-completions endpoint, `OCR_MODEL` to the served model id, and the exact trusted host/private-network switches if the endpoint is internal.
5. Keep Docling and vLLM on a private network reachable only by the worker/sidecar. Do not expose them to browsers or Workspace members.
6. The worker reads the exact pinned `PaperFile`; tenant authorization is re-verified before conversion.

## 8. Limitations and deferred work

- Live vLLM inference, GPU capacity and model quality depend on the operator deployment. Only evidence recorded in the implementation report may be cited as verified.
- A VLM/OCR failure affects only the requested textless pages; successful direct pages remain. If the standard Docling pipeline itself fails, the run fails and the previous active generation is retained.
- OCR confidence is not available from Docling's VLM response and is stored as `NULL`.
- Docling standard-pipeline models are downloaded on first use and require a persistent cache.
- Upload/reprocess integration (T3-6), embeddings (T3-5), Qdrant (T3-5a), retrieval (T3-7), citations (T3-8) and Docling UI remain deferred.
- The interactive PDF Reader is out of scope and unchanged.
