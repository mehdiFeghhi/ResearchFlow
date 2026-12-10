# P1-T06 — External Embedding API Integration

This document describes how ResearchFlow obtains text embeddings **from an external, OpenAI-compatible provider**. It deliberately does not add a local embedding model **inside the application process**, a GPU requirement for the app, or a vector database. M5 adds an optional, independently running embedding service (a Python process) that ResearchFlow reaches only through `EMBEDDING_SERVICE_URL`; the application itself still contains no model runtime.

> **2026-12-08 update — T3-5/T3-5a delivered.** This document remains the historical P1-T06 adapter record (`embedding.generate` validates external vectors and still does not itself persist them). The later T3-5/T3-5a work adds a **separate** canonical pipeline: `EmbeddingGeneration`/`Embedding` metadata in PostgreSQL, a durable outbox, the `embedding.index` worker, and a derived Qdrant index. PostgreSQL remains canonical; Qdrant is rebuildable. The concrete production embedding model is still a user decision and is not invented by this document. See `architecture/D-38-T3-5-T3-5A-END-TO-END-DELIVERY-REPORT.md` and `architecture/EMBEDDING-QDRANT-OPERATIONS-RUNBOOK.md`.
>
> **2026-12-11 update — M5 delivered.** ResearchFlow can now use an independent, URL-configured embedding service. `EMBEDDING_SERVICE_URL` is a deployment-level endpoint override; the service exposes OpenAI-compatible `POST /v1/embeddings` plus `GET /health` and `GET /v1/models`. The model still runs outside the application process. A private/loopback service is permitted only when `EMBEDDING_SERVICE_ALLOW_PRIVATE_NETWORK=true` and the exact host is listed in `EMBEDDING_SERVICE_TRUSTED_HOSTS`; the SSRF policy is not weakened for arbitrary destinations. See `architecture/M5-EMBEDDING-SERVICE-CONTRACT.md`.

## 1. Architecture assessment

The existing codebase already contained every security primitive this feature needs, so P1-T06 is an adapter rather than a new subsystem:

| Concern | Reused from | Why |
|---|---|---|
| Outbound HTTP | `apps/web/lib/safe-fetch-url.ts` (P1-T03) | DNS validation, IP pinning, HTTPS-only, redirect rejection while a Bearer key is attached. No direct `fetch()`. |
| Credential encryption | `apps/web/lib/encryption.ts` (P1-T01) | Versioned AES-256-GCM envelopes, KEK rotation, historical key lookup. |
| Destination binding | `apps/web/lib/llm-key-store.ts` (P1-T02) | `normalizeLlmDestination` + `assertLlmDestination`; a key is only usable for the destination it was saved with. |
| Masking | `@paper-viewer/core/llm-config` `maskApiKey` | Settings responses never contain plaintext keys. |
| Durable work | `apps/web/lib/background/*` (P1-T05) | PostgreSQL task queue, retries, progress, cancellation, sanitized payload/result. |
| Paper text | `apps/web/lib/paper-text.ts` | The same cached PDF extraction used by paper chat. |
| Activity feed | `apps/web/lib/background/activities.ts` | `USER_SETTINGS_CHANGED` / `TASK_*` events without secrets. |

No new environment variable is introduced. Embedding configuration is **workspace data** stored in PostgreSQL, exactly like `LlmConfig`, and it uses the same deployment KEK (`LLM_KEY_ENCRYPTION_SECRET` and its historical versions).

## 2. Provider design

Only one wire format is implemented: **`openai-compatible`**.

```
POST {baseUrl}/embeddings
Authorization: Bearer <decrypted key>
Content-Type: application/json

{ "model": "<configured model>", "input": ["<text>", "..."] }
```

The provider is intentionally not a plugin system. Supporting a second vendor means adding a new adapter that produces the same validated `number[][]`, not weakening this one. `provider` is validated against a closed list (`EMBEDDING_PROVIDERS`) both at save time and at resolve time.

## 3. Configuration model

Migration `20261122090505_embedding_provider_config` adds one table:

```prisma
model EmbeddingConfig {
  id               String   @id @default(cuid())
  workspaceId      String   @unique
  provider         String   @default("openai-compatible")
  baseUrl          String
  model            String
  dimensions       Int
  apiKeyEnvelope   String
  apiKeyDestination String
  batchSize        Int      @default(32)
  timeoutMs        Int      @default(30000)
  createdAt        DateTime @default(now())
  updatedAt        DateTime @updatedAt
  workspace        Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
}
```

- **One row per workspace**, enforced by a unique index.
- `apiKeyEnvelope` is the only place a key exists at rest; there is no plaintext column. This model postdates P1-T02, so no legacy/backfill path is needed.
- `apiKeyDestination` records the normalized base URL approved when the key was saved.
- `dimensions` is required: the client rejects any vector whose length differs, which catches model/base-URL mismatches early instead of silently storing incomparable vectors.
- `batchSize` (1–256) and `timeoutMs` (1 s–120 s) are bounded by API validation and clamped again in the client.

Configuration is **API-only** (`/api/settings/embedding`). No embedding settings screen was added: the P1-T06 scope explicitly excluded UI redesign, and the LLM settings page remains unchanged.

## 4. API

All routes require a signed session and `canManageWorkspaceSettings` (owner/admin).

| Method | Path | Behaviour |
|---|---|---|
| `GET` | `/api/settings/embedding` | Returns `configured`, `provider`, `baseUrl`, `model`, `dimensions`, `batchSize`, `timeoutMs`, `apiKeyMasked`. Never returns the key, envelope or destination. |
| `PUT` | `/api/settings/embedding` | Validates and upserts. `baseUrl` must be `https://` and must not contain a query string or fragment; a key is encrypted **before** persistence. A blank key — or an exact echo of the `apiKeyMasked` value returned by `GET` — preserves the stored envelope; a different mask-shaped value is rejected with `400`. Changing `baseUrl` without re-entering the key is rejected with `400`. |
| `POST` | `/api/settings/embedding` | Connectivity probe. Uses a submitted key or the stored key (only for its bound destination), sends one short input, and reports the provider's model and the vector length it actually returned (capped at 8,192 dimensions). |

`PUT`/`POST` bodies:

```jsonc
// PUT
{ "baseUrl": "https://api.example.com/v1", "model": "text-embedding-3-small",
  "dimensions": 1536, "apiKey": "sk-…", "batchSize": 32, "timeoutMs": 30000 }

// POST (all fields optional when a stored config exists)
{ "baseUrl": "…", "model": "…", "apiKey": "…", "timeoutMs": 15000 }
```

Errors are generic and bounded: `{ "error": "…" }` for validation/permission problems, and `{ "ok": false, "code", "status"?, "message" }` for provider failures. Provider bodies are reduced to ≤200 characters and passed through the P1-T05 `sanitizeError` redactor.

## 5. Security

1. **Transport.** Every outbound request goes through `safeFetchUrl` with `redirect: "error"`. A 3xx can never forward the `Authorization` header to another origin. Private, loopback, link-local and metadata addresses are blocked before a socket is opened, so an operator cannot point the embedding key at an internal service.
2. **At rest.** Keys are AES-256-GCM envelopes bound to a KEK version. Decryption happens only server-side: to derive the masked value in `GET`, for a destination-bound connectivity test in `POST`, and immediately before a provider request in the worker. The plaintext is never returned, persisted in plaintext, or written to a task/log. A missing/short KEK, unknown key version or tampered envelope fails closed — there is no plaintext fallback.
3. **Destination binding.** `resolveEmbeddingConfig` asserts the stored destination **before** decrypting. A row whose `baseUrl` was edited outside the API (or an unbound row) is unusable. The settings API also refuses to move a stored key to a new base URL without re-entry.
4. **No secret egress.** GET/PUT/POST responses expose only `apiKeyMasked` (`sk-***mnop`). Activity metadata contains provider/model/dimensions and `keyChanged`, never the base URL, key or envelope. Task payloads are sanitized by P1-T05 (`apiKey`, `token`, `secret`, `password`, `authorization`, … are dropped); task results contain only model, dimensions, chunk count and a checksum.
5. **Resource limits.** Inputs are capped at 32,000 characters, batches at 256, responses at 32 MB, timeouts at 120 s, and chunks at 100 per paper. A malicious or broken provider cannot exhaust worker memory with an unbounded vector payload.
6. **Response validation.** The returned vector count must equal the input count; indices must be unique and in range; every component must be a finite number; every vector must have exactly `dimensions` components. Anything else fails the task with `invalid-response` / `dimension-mismatch`.

## 6. Persistence decision

> **Phase 3 decision status (2026-11-30):** this P1 implementation remains historically accurate — vectors are still not persisted in the current code, and `D-10a` deferred persistence at the time. T4-1 demonstrated the concrete retrieval requirement, and the Product Owner has now **APPROVED `D-10b` (Option C)**: persisted per-Workspace chunk/representation embeddings, query embeddings on demand, independent lexical + dense candidate retrieval, RRF fusion, model/dimension/configuration-fingerprint compatibility filters, and lexical-only fallback. This approves the product/retrieval architecture; it does **not** implement it. **The intended vector store is Qdrant (`D-37`); the earlier pgvector proposal (`D-27`/ADR-010) is superseded in direction and is not approved.** Qdrant collection topology, sync/re-index, rebuild and the formal retirement of `D-27` remain **DECISION REQUIRED** (`D-38`). Hierarchical/structure-aware representations (`D-33`–`D-36`) extend what may be embedded; not every representation necessarily gets a vector. `D-21`/`D-30` remain deferred. See `architecture/PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §0.1/§7, P0 §0D.3, P0 §0E.1–§0E.2, `QDRANT_ALIGNMENT.md` and `DOCUMENT_INTELLIGENCE.md` §3C.

**ResearchFlow does not implement embedding generation itself.** Model execution remains behind the external embedding API boundary; this document adds no local embedding model, inference server, GPU requirement or vector database. The delivered P1 adapter validates external vectors and discards them; `D-10b`/`D-37` approve persistence and a derived Qdrant index but are not implemented here.

**Vectors are not persisted in P1-T06, and no vector store was added.** The task validates embeddings and returns a SHA-256 checksum of them, then discards the vectors.

Reasons:

- No requirement in this task needs retrieval yet; adding a vector store without a demonstrated query would introduce an unvalidated dependency and an operational burden. *(Historical rationale: the current approved direction now selects Qdrant `D-37` after `D-10b` demonstrated the retrieval need; Qdrant remains self-hostable, and its topology/ops are `D-38`. This bullet records the original P1 scope, not a rejection of the approved direction.)*
- The existing PostgreSQL deployment is enough to queue and run the work; a vector index can be added later without changing the provider adapter, encryption model or task contract.
- Persisting vectors would also require an embedding-version/rotation story (re-embed on model change), which is explicitly out of scope.

**Follow-up when retrieval is actually needed (historical wording, updated direction):** persist canonical embedding metadata in PostgreSQL (Workspace, document/version/run/set, representation/element id, model, dimensions, configuration fingerprint) and store vectors in **Qdrant** as a derived, rebuildable index (`D-37`). Do not key vectors by bare `paperId` in a way that could cross Workspaces; every vector belongs to a Workspace-owned representation. Re-index on model/config change without mixing spaces. The current handler is idempotent and deterministic, so it can be extended without changing the API or credential design. Exact schema, collection topology and sync/re-index responsibilities are `PROPOSED`/`DECISION REQUIRED` (`D-36`/`D-38`), not authorized here.

## 7. Task integration

The feature registers one handler with the P1-T05 worker:

| Task type | Who may enqueue | Payload | Result |
|---|---|---|---|
| `embedding.generate` | owner/admin only | `{ paperId }` (injected by the API from the validated field) | `{ model, dimensions, chunks, vectorsChecksum }` |

Flow:

1. `POST /api/tasks` accepts `embedding.generate` only for admins, requires `paperId`, checks `canAccessPaper`, sanitizes any extra payload and injects `paperId`.
2. The worker resolves the handler from `EMBEDDING_HANDLERS` (registered in `scripts/task-worker.ts`).
3. The handler re-checks `WorkspacePaper(workspaceId, paperId)` — defence in depth against a paper being removed or the task being replayed in another workspace.
4. It resolves and decrypts the workspace configuration, loads cached full PDF text when available (falling back to title + abstract), chunks deterministically (4,000 characters, 200 overlap, ≤100 chunks) and embeds in configured batches.
5. Progress is reported per batch; the final result contains no document text, vectors or credentials.

Because execution is at-least-once, the handler persists nothing partial and produces the same chunking/checksum for the same input, so a retry is safe.

## 8. Tests

| File | Coverage |
|---|---|
| `lib/embedding/client.test.ts` | Request shape/Bearer header, batching and ordering, progress, malformed/wrong-count/dimension/non-finite responses, index reordering, redaction of provider errors, retry of 429/500/502/503, no retry of 400, timeout mapping, redirect rejection, SSRF block before transport, empty input, metadata without the key, probe. |
| `lib/embedding/config.test.ts` | Destination canonicalization, credential-bearing URL rejection, unbound/mismatched rows fail closed, decrypt ordering, missing row, unsupported provider. |
| `lib/embedding/chunk.test.ts` | Empty text, normalization, determinism, size caps, chunk cap, invalid options, surrogate pairs, checksum stability. |
| `lib/embedding/task-handler.test.ts` | Workspace isolation, full-text preference, title/abstract fallback, payload validation, no text, deterministic retry, metadata-only result, handler registration. |
| `app/api/settings/embedding/route.test.ts` | 401/403, masked-only GET, encrypt-before-write, destination binding, HTTPS/limit validation, key retention, base-URL change refusal, probe with submitted vs stored key, safe error mapping, activity without secrets. |
| `app/api/tasks/route.test.ts` | Admin-only embedding enqueue, required paper, paperId injection, payload sanitization, member rejection. |

The embedding client tests stub `safeFetchUrl` through the existing P1-T03 test kit and separately exercise the real DNS classifier to prove a private address is blocked before any transport call.

## 9. Operations and limitations

- **Configuration:** `PUT /api/settings/embedding` once per workspace, then `POST` to verify. Dimensions must match the provider model; the probe reports the value it observed, so an operator can confirm it before saving.
- **Key rotation:** `pnpm llm:keys:rotate` re-encrypts both `LlmConfig` and `EmbeddingConfig` envelopes whose `kid` differs from the active KEK version, using conditional updates that preserve destination bindings. It prints a rotation-readiness summary; a non-zero `total` means a historical KEK is still required and the command exits non-zero. See the runbook in `DEPLOYMENT.md`.
- **Provider outage:** 429/500/502/503 are retried with capped backoff; timeouts and network errors fail the task and follow the P1-T05 retry policy. Inspect `GET /api/tasks?status=FAILED`.
- **No UI:** configuration is API-only by scope. The existing Settings → LLM page is untouched.
- **No vector search/RAG:** see §6. This is the historical P1 scope; `D-10b` approves persisted hybrid retrieval and `D-37` selects Qdrant as the intended store, but neither is implemented by this document.
- **No local model inside the application process:** by design for this adapter. M5 supports an independent self-hosted embedding service only through the explicit `EMBEDDING_SERVICE_URL` + trusted-host policy; arbitrary private/localhost destinations remain blocked. **This does not govern the Agent Runtime:** `D-46` separately requires provider abstraction and support for local/self-hosted **Agent** model execution, with its own secure transport/allow-list policy (`DECISION REQUIRED`). Do not weaken the embedding SSRF control to satisfy the Agent requirement.
- **Container verification:** the worker runs in the same image as the web app and needs no new service. Docker/Podman was unavailable in the development environment, so the Compose worker path was not re-executed for this task (same limitation recorded for P1-T04); the worker is covered by unit tests and by the unchanged P1-T05 process configuration.
