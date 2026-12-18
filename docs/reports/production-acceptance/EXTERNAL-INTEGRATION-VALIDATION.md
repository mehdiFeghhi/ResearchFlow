# ResearchFlow — External Integration Validation Report

**Date:** 2026-12-19
**Milestone:** Production Deployment & Operational Acceptance — Phase D
**Baseline:** `b3ba7cac9a739809fcf7f40bfed4816ccbd37a9b`; fixes PR [#53](https://github.com/mehdiFeghhi/ResearchFlow/pull/53) code commit `6969805`
**Scope:** Generic LLM provider configuration, embedding pipeline, SMTP/email, external search service, and scholarly providers (OpenAlex/Crossref/arXiv), using the existing provider-agnostic architecture without hardcoding vendor assumptions.
**Verdict:** **PASS WITH DOCUMENTED LIMITATIONS** — real local inference (Ollama), real local BGE-M3 embedding inference, real TLS SMTP submission, and live public scholarly provider calls were validated; paid/hosted provider credentials, hosted embedding APIs, external SMTP relay, SearXNG live runtime and a capable Agent conversational model were not available locally and remain unverified/conditional.

---

## 1. LLM provider validation (real reachable local provider)

**Provider path tested:** existing provider-connection system (`ProviderConnection` / `resolveAgentProviderCandidates` / `buildUpstreamHttpRequest` / `safeFetchUrl`) with provider `OLLAMA`, base URL `http://127.0.0.1:11434/v1` (local loopback, explicitly supported by the catalog's `localEndpoint` policy; no API key required). The provider is reachable; direct HTTP generation also confirmed the model responds.

| Test | Result | Evidence |
|---|---|---|
| Provider-neutral connection creation | **PASS** | `POST /api/w/:ws/providers` with `{provider:"OLLAMA", name:"Local Ollama acceptance", baseUrl:"http://127.0.0.1:11434/v1", defaultModel:"qwen2.5:7b-m1"}` → HTTP 201; connection `provider: OLLAMA`, `authMethod: none`, `executable: true`, no vendor-specific product requirement. |
| Model discovery / connection test | **PASS** | `POST /api/providers/:id/test` → HTTP 200, `ok: true`, `status: 200`, `total: 2`, `modelFound: true`, models `["qwen2.5:7b-m1","qwen2.5:7b-instruct"]`; connection status became `HEALTHY`. |
| Non-streaming inference | **PASS** | Through production provider request builder + hardened fetch: HTTP 200 in 2,958 ms; JSON chat completion content `PONG`, usage `prompt_tokens=35`, `completion_tokens=3`. |
| Streaming inference | **PASS** | `stream: true` request to the same provider via production adapter: HTTP 200 `text/event-stream`; 25 chunks / 26 SSE `data:` events / 5,826 bytes in 1,143 ms; stream ended with `data: [DONE]`. |
| Tool calling | **PASS** | Real request with `tools` + `tool_choice: auto` returned HTTP 200 `finish_reason: tool_calls`, tool `get_time`, arguments `{"timezone":"UTC"}`; no provider-specific hardcoding in the call path. |
| Provider/model failure handling | **PASS** | Nonexistent model returned real provider HTTP 404 with JSON error; app/provider path surfaced error status without crashing. (A consecutive test run with a missing model also produced a truthful Agent `empty_final_answer` failure — see §5.) |
| Timeout handling | **PASS** | 50 ms outbound timeout against real endpoint produced `SafeFetchError: Outbound request rejected (timeout)` and logged `INTEGRATION_TIMEOUT` without leaking credentials; request aborted cleanly. |
| Context-length handling | **OBSERVED LIMITATION** | A large prompt (60,000 repeated words) was accepted by Ollama HTTP 200 with `prompt_tokens=8194`, `finish_reason: length` for a 16-token cap; provider truncation/context handling was not rejected by ResearchFlow, and no app-side token-counting preflight is claimed. Operators must configure a model context compatible with Agent tool schemas. |
| Authentication failure / rate limiting | **NOT TESTED against real local provider** | Local Ollama requires no API key and exposes no rate limit, so wrong-key/429 behavior could not be induced by a real provider without credentials. Hosted-provider auth/rate-limit handling is covered by existing unit/contract tests and reproducible procedure below; no hosted credentials were present. |
| Agent conversational use | **FAILED — local model limitation** | With the workspace provider connection defaulting to `qwen2.5:7b-m1` (Ollama served context 16,384) and a derived `qwen2.5-7b-m1-32k:latest` (context 32,768), the live public Agent E2E (`m9b3-e2e.ts`) created a sandbox and called the LLM proxy, but Hermes logged `Empty response on a machinery turn (internal_notification)` / `notification_no_reply` and the run failed truthfully with `errorCode: empty_final_answer` (no assistant message; no tool call). The failed run did not falsely succeed. OCI smoke and isolation tests passed separately (§5); no hosted/larger tool-capable model was available to retry. |

**Reproducible hosted-provider procedure (when credentials exist):** create a provider connection through the Settings/AI providers UI or `POST /api/w/:ws/providers` with provider kind and HTTPS base URL + API key; run `POST /api/providers/:id/test` to verify `/models`; run a small chat completion and streaming/tool test through the configured provider; then submit an Agent question via `apps/web/scripts/m9b3-e2e.ts --base <app-url> --email … --password … --workspace <id> --question "…" --out <file>`. Also test a deliberately wrong API key (expect structured failure, no secret in logs) and a provider with tight rate limits (expect 429 handling without leaking keys). Do not paste keys into logs/reports.

## 2. Embeddings validation (real BGE-M3 service)

**Service:** repository `services/embedding-service` run directly (CPU forced) using an existing Python ML environment (`torch 2.9.0+cu128`, `sentence-transformers 5.1.1`) with model files at `/home/mehd/models/bge-m3`; no application code changes. Endpoint bound loopback port 18001 with API key required.

| Test | Result | Evidence |
|---|---|---|
| Startup / model identity | **PASS** | `/health` returned `ready: true`, model `BAAI/bge-m3`, revision `5617a9f61b028005a4858fdac845db406aefb181`, dimensions `1024`, `api_version: m5-v1`, auth required; startup ~10 s CPU. |
| Models metadata | **PASS** | `GET /v1/models` with bearer key returned model id/dimensions/pinned revision. |
| Real embedding generation | **PASS** | POST 3 texts via OpenAI-compatible `/v1/embeddings` returned 3 vectors each 1024 dimensions with indices `[0,1,2]`; cosine similarity of paraphrase pair `0.8053` vs unrelated pair `0.3048` (semantic separation). |
| Authentication / validation failures | **PASS** | No key → 401 `unauthorized`; wrong model → 422 `model_mismatch`; empty input → 400 `invalid_request`. |
| App worker integration / persistence | **PASS** | Worker processed uploaded PDF: `document.extract` COMPLETED, `document.chunk` COMPLETED, `embedding.index` COMPLETED; PostgreSQL `Embedding` rows = 2 for 2 chunks; Qdrant collection `rf_chunks_a0eb1a1b566434da` has 2 points / 1024-dim Cosine. |
| Retrieval compatibility | **PASS** | `m9b6-retrieval-check.ts`: `pass: true`, mode `hybrid`, dense candidates 2 / validated 2, coverage full 1/1, no degradation, 2/2 citations resolved to canonical PostgreSQL rows, pagination pass; after Qdrant restore, restored app again passed 10/10 checks. |
| Failure handling | **PASS WITH LIMITATION** | Service-level auth/model/input failures verified; Qdrant outage degraded retrieval to `lexical` with `dense-unavailable`, then recovered to hybrid after restart. A dedicated app-side embedding-service outage test was not run; service configuration/model mismatch is fail-closed in code/tests. |

**Hosted embedding API limitation:** no external embedding API credentials were available; only the configurable local OpenAI-compatible BGE-M3 service was exercised. The same generic `EmbeddingConfig` provider-neutral path is used for external endpoints (HTTPS required, destination-bound encrypted key); verify with configured endpoint and key before enabling production external embedding.

## 3. Email / SMTP validation

**Operational defect found and fixed:** `smtp-client.ts` re-derived TLS state from EHLO capabilities received after STARTTLS. Because a normal server no longer advertises STARTTLS inside the established TLS session, every real STARTTLS submission was rejected with `smtp_tls_required`. Fixed in PR #53 commit `6969805` by tracking negotiated TLS explicitly (`usingTls`).

**Local test SMTP server:** loopback port 12525, TLS certificate signed by a local CA trusted via `NODE_EXTRA_CA_CERTS`; advertised STARTTLS + AUTH PLAIN/LOGIN; required TLS before MAIL/RCPT; validated AUTH credentials; captured RFC 5322 multipart messages. Production application env used `EMAIL_PROVIDER=smtp`, `SMTP_HOST=127.0.0.1`, `SMTP_PORT=12525`, `SMTP_SECURE=false`, `SMTP_ALLOW_INSECURE=false`, `SMTP_USER/PASSWORD` configured.

| Test | Result | Evidence |
|---|---|---|
| STARTTLS negotiation (after fix) | **PASS** | SMTP session upgraded TLS, second EHLO accepted without requiring STARTTLS re-advertisement; submission succeeded. |
| SMTP AUTH + message delivery | **PASS** | Password-reset email captured: 3,925 bytes, `tls: true`, `authed: true`, subject `Reset your ResearchFlow password`, reset link present (token redacted); EmailDelivery row `PASSWORD_RESET`/`smtp`/`SENT`. Signup verification email captured: 4,151 bytes, `tls: true`, `authed: true`, subject `Verify your email for ResearchFlow`, verification link present; row `VERIFICATION`/`smtp`/`SENT`. |
| Signup verification flow | **PASS** | Extracted single-use token from captured mail POSTed to `/api/auth/verify-email` → `{"status":"verified","email":"smtp-accept2@example.test"}`; replay → `{"status":"already_verified",...}` (not re-verified). |
| Invalid SMTP authentication | **PASS** | Wrong password against local TLS server mapped to `SmtpError code=smtp_auth_failed`. |
| Connection failure | **PASS** | Closed port mapped to `SmtpError code=smtp_connect_failed`. |
| Production insecure-mode guard | **PASS (code + existing tests)** | Production startup validation rejects `SMTP_ALLOW_INSECURE=true`; local production env kept false; TLS cert verified via local CA. |
| External real SMTP relay | **NOT TESTED** | No external SMTP/resend credentials available. Reproducible procedure: configure `EMAIL_PROVIDER=smtp` (or resend), real host/port/user/password, `EMAIL_FROM`, no `SMTP_ALLOW_INSECURE`, verified TLS certificate; trigger forgot-password and signup for controlled addresses; confirm delivery, SPF/DKIM/DMARC where applicable, auth failure behavior and logs contain no tokens/bodies. |

## 4. External search / scholarly providers

### 4.1 Built-in scholarly providers (live public network calls)

| Test | Result | Evidence |
|---|---|---|
| Provider list/config | **PASS** | `/api/w/:ws/galaxy/providers` lists `internal`, `openalex`, `crossref`, `arxiv` enabled/available from environment config; Semantic Scholar disabled by default by licensing control. |
| Live health checks | **PASS** | `POST /api/w/:ws/galaxy/providers/health`: OpenAlex 200 `ok:true` latency 2,629 ms; Crossref 200 `ok:true` latency 3,222 ms; arXiv 200 `ok:true` latency 1,306 ms. |
| Live scholarly search/parsing | **PASS** | `POST /api/w/:ws/galaxy/search {"query":"transformer attention mechanism","scope":"scholarly","limit":6}` → HTTP 200, 12 normalized results (6 OpenAlex + 6 Crossref), `providerErrors: null`; titles/external IDs/DOIs parsed; no secrets logged. |
| Empty/invalid request handling | **PASS** | Empty query → HTTP 400 `INVALID_QUERY`; unknown provider slug → HTTP 400 `INVALID_PROVIDER`. |
| Provider timeouts/rate limits/failures | **PARTIAL** | Code/test contracts cover per-provider timeouts/rate-limit/error isolation; live public probes succeeded and did not hit a provider failure/rate limit. No API keys were available for keyed OpenAlex/Semantic Scholar rate/entitlement validation; Semantic Scholar remains off. |

### 4.2 Optional external-search service / SearXNG

- **Fixed defect:** Compose optional `external-search` service invoked `pnpm`, which is absent from the production runtime image. Changed in PR #53 commit `6969805` to direct Node `tsx` invocation (`node apps/web/node_modules/tsx/dist/cli.mjs --tsconfig apps/web/tsconfig.json apps/web/scripts/external-search-server.ts`).
- **Local Node-only command validation:** started service (loopback port 18090, production env, internal token configured, SearXNG URL loopback port 18080 with no SearXNG running):
  - `GET /healthz` → 200 `{"status":"ok","service":"external-search","version":"1.0.0","commit":"unknown"}`.
  - `GET /readyz` → 503 `{"status":"degraded","provider":"searxng","providerOk":false}` (fail-visibly, no false ready).
  - Unauthenticated `POST /v1/search` → 401 `unauthorized`.
  - Authenticated `POST /v1/search` with provider unavailable → 502 `provider_unavailable` (graceful error, retryable true).
  - SIGTERM → clean `external_search_shutdown` log and process exit.
- **Limitation:** live SearXNG runtime was not started locally (no container runtime; launching upstream Python app was outside verified path). Compose pins SearXNG tag+digest and CI image/Compose smoke validates core stack; the optional `external-search` profile itself was not run in CI Compose smoke. Reproducible procedure: start `--profile external-search` with `SEARXNG_SECRET` (≥32 chars), `EXTERNAL_SEARCH_INTERNAL_TOKEN` (≥32 chars), `EXTERNAL_SEARCH_ENABLED=true`, verify SearXNG `/healthz` and `/readyz` then authenticated search from app with workspace opt-in. Keep no public ports.

## 5. Agent provider/turn limitation detail

The OCI runtime layer is validated separately (`CONTAINER-AND-SERVICE-VALIDATION.md`): real OCI smoke (health true, 401/404 auth), adversarial isolation **51/51 PASS**, and disabled-by-default 404. The local full Agent turn failed truthfully at the model layer: `qwen2.5:7b-m1` (16,384 context) and derived 32,768-context model returned an empty response in Hermes' 44-tool-schema system context, producing `empty_final_answer` rather than a fabricated success. This is recorded as an operational/model limitation, not suppressed; a provider with verified Agent tool-calling (paid hosted provider or larger local model) is required before enabling Agent conversationally in production.

## 6. Evidence boundaries / conclusion

- **Executed against real services:** local Ollama inference (non-stream/tool/stream/timeout/model failure), real BGE-M3 embeddings, real TLS SMTP protocol/auth/delivery, live public OpenAlex/Crossref/arXiv health/search parsing, local external-search service auth/degradation/shutdown, provider-connection API model discovery.
- **Not executed live (credentials/runtime absent):** hosted paid LLM APIs, external embedding APIs, real external SMTP/Resend relay, SearXNG live runtime, Agent full conversation with a capable model. Each has a reproducible validation procedure above; none is claimed as production-validated. No API keys or tokens were written to reports, logs, screenshots or commits.
