# Hermes Integration Architecture — M0-R1

**Status:** `FROZEN FOR IMPLEMENTATION` (2026-12-11)
**Supersedes:** the M0 D10 decision that deferred Hermes and proposed a ResearchFlow-owned runtime.
**Canonical decisions:** `docs/architecture/AGENT-ARCHITECTURE-DECISIONS.md` (D1–D11, as amended by M0-R1).
**Security contract:** `docs/architecture/AGENT-SECURITY-CONTRACT.md`.
**Assessment:** `docs/architecture/audits/M0-R1-HERMES-ASSESSMENT.md`.
**Customization strategy:** `docs/architecture/HERMES-CUSTOMIZATION-STRATEGY.md`.
**Implementation status:** **Not started.** No runtime, schema, migration, API, UI, dependency or environment change is authorized by this document.

---

## 1. Decision

ResearchFlow adopts **Hermes Agent v1.0.0** (Nous Research, MIT, commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`) as the Agent foundation.

ResearchFlow does **not** build a parallel Agent runtime. Hermes owns the agent loop, provider transport, tool orchestration, conversation/session runtime, streaming, cancellation, retries and recovery. ResearchFlow owns identity, Workspace authorization, domain tools, canonical persistence, approvals, audit and product experience.

The selected deployment model is:

> **Option C — an isolated Hermes runtime per ResearchFlow user, plus a ResearchFlow-owned integration layer (Tool Gateway, LLM Proxy, event bridge, approvals, UI).**

This is a hybrid of “separate service” and “ResearchFlow-owned integration components.” Hermes is never embedded in Next.js, never exposed to browsers, and never shared across users as a security boundary.

### 1.1 What changed from M0

| M0 decision | M0-R1 correction |
|---|---|
| D10: build a ResearchFlow-owned bounded runtime; defer Hermes | **Superseded.** Adopt Hermes as the runtime; do not build another loop. |
| D8: introduce a thin `ModelProvider` port over `llm.ts` | **Amended.** Hermes’ provider abstraction is used; ResearchFlow exposes an OpenAI-compatible LLM proxy so Hermes never holds workspace keys. |
| D7: user-owned custom prompt skills in M9-C | **Amended.** Hermes skills can execute Python at import time. V1 ships curated prompt-only ResearchFlow skills; user-authored skills are deferred. |
| D9: conversation bound to one Agent + one Workspace | **Preserved.** Implemented as one Hermes session per conversation, bound to one Workspace, with server-side revalidation. |
| D3/D6: AgentRun canonical; approval-gated canonical writes | **Preserved.** Hermes execution is mirrored into `AgentRun`; domain writes remain ResearchFlow two-phase approvals. |

---

## 2. Architecture overview

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ Browser (Next.js 15 / React 19)                                              │
│  /w/[workspaceId]/agent  ·  citation cards  ·  run timeline  ·  approvals    │
└───────────────────────────────┬──────────────────────────────────────────────┘
                                │ authenticated session + route workspace
                                ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│ ResearchFlow Agent API (Next.js server)                                      │
│  resolveApiWorkspace · membership/role · AgentService · AgentRun (Postgres)  │
│  SSE to browser · citations · approvals · audit · activity                   │
└───────────────┬───────────────────────────────┬──────────────────────────────┘
                │ start/stop/stream             │ internal mTLS/service token
                ▼                               ▼
┌───────────────────────────────┐   ┌──────────────────────────────────────────┐
│ Hermes Supervisor             │   │ ResearchFlow Tool Gateway                │
│  per-user sandbox lifecycle   │   │  session_id → AgentRun → user/workspace  │
│  /v1/runs, /events, /stop     │   │  authorize · execute · bound result      │
└───────────────┬───────────────┘   └───────────────┬──────────────────────────┘
                │                                   │
                ▼                                   ▼
┌──────────────────────────────────────────────┐   ┌──────────────────────────┐
│ Hermes runtime sandbox (per user)            │   │ Retrieval v2 · PostgreSQL │
│  pinned v1.0.0 · Python 3.11–3.14            │   │ domain services · audit   │
│  AIAgent loop · provider transport           │   └──────────────────────────┘
│  ResearchFlow plugin (tools + memory)        │
│  SQLite runtime session store                │
│  no terminal/browser/file/code/MCP/cron      │
└───────────────┬──────────────────────────────┘
                │ OpenAI-compatible /v1
                ▼
┌──────────────────────────────────────────────┐
│ ResearchFlow LLM Proxy                        │
│  workspace LlmConfig · encrypted keys         │
│  provider call · streaming · usage/budget     │
└──────────────────────────────────────────────┘
```

### 2.1 Component responsibilities

| Component | Owns | Must not own |
|---|---|---|
| **Hermes runtime** | Agent loop, model calls, tool orchestration, session transcript, streaming, cancellation, retries, context compression, prompt caching | Identity, Workspace authorization, domain data, provider keys, canonical audit, approvals for domain writes |
| **ResearchFlow Agent API** | Authentication, tenancy, Agent/Conversation/Run records, product SSE, citations, approvals, audit, activity | Model loop, tool-call planning, provider transport |
| **ResearchFlow Tool Gateway** | Per-call authorization, context validation, domain tool execution, bounded results, citation handles, idempotency | Model reasoning, prompt construction |
| **ResearchFlow LLM Proxy** | Workspace provider resolution, key decryption, provider call, usage/budget, fallback policy | Agent loop, tool orchestration |
| **ResearchFlow event bridge** | Mirror Hermes run events into `AgentRunEvent`/`AgentStep`/`AgentToolCall` | Replace Hermes runtime state |
| **ResearchFlow UI** | Conversation, citations, run timeline, approvals, errors, cancellation | Direct Hermes access |

### 2.2 Why this is not a parallel runtime

- There is exactly one agent loop: Hermes `AIAgent` / `run_conversation`.
- There is exactly one tool dispatcher: Hermes `tools/calls.py` / `tools/registry.py`.
- There is exactly one provider transport: Hermes provider resolution, pointed at the ResearchFlow proxy.
- ResearchFlow adds **authorization, domain tools, persistence mirroring, approvals and UI**, not a second loop.

---

## 3. Deployment topology

### 3.1 Runtime unit: per user

A Personal Agent belongs to a user (D1). Hermes is single-tenant and profiles are not tenants, so the runtime unit is **one Hermes sandbox per ResearchFlow user**, not per Workspace and not shared across users.

- The sandbox has its own `HERMES_HOME` volume containing only that user’s Hermes config, sessions, curated skills and memory-provider state.
- The sandbox can serve runs in any Workspace where the user has active membership. Each run is bound to exactly one Workspace by the ResearchFlow Tool Gateway.
- A user’s sandbox never receives another user’s session, memory, skills or tokens.
- A single-tenant self-hosted deployment may use one sandbox for the single trusted operator; the architecture is unchanged.

### 3.2 Sandbox specification (normative)

| Control | Requirement |
|---|---|
| Image | ResearchFlow-built Hermes image pinned to v1.0.0 commit; no runtime `pip install`; SBOM/NOTICE included |
| Process | Non-root user; read-only root filesystem; writable only the per-user `HERMES_HOME` volume and `/tmp` |
| Network ingress | No public ingress. API server bound to loopback or a private Unix socket; reachable only by the ResearchFlow supervisor over mTLS or a private network policy |
| Network egress | Allowlist only: ResearchFlow LLM Proxy and ResearchFlow Tool Gateway. No general internet, no arbitrary hosts, no metadata endpoints |
| Filesystem | No host mounts, no Docker socket, no workspace document mounts; documents are read through the Tool Gateway, never mounted |
| Capabilities | Drop Linux capabilities; seccomp/AppArmor profile; no privileged mode; no device access |
| Resources | CPU/memory/PID limits; max concurrent runs per user (default 2); run wall-clock cap; idle shutdown |
| Secrets | No ResearchFlow DB credentials, no workspace provider keys, no user tokens. Only a scoped service token for the Tool Gateway and LLM Proxy |
| Tools | Only the `researchflow` toolset. `terminal`, `file`, `browser`, `web`, `code_execution`, `delegation`, `cronjob`, `memory`, `skills`, `kanban`, `computer_use`, `vision`, `image_generate`, `tts`, connectors and MCP are disabled |
| Plugins | Only the signed `researchflow_hermes` plugin. No third-party plugins. `plugins.isolation: host` enabled as defense-in-depth |
| Skills | Only curated, reviewed, prompt-only ResearchFlow skills. No user-authored skills, no hub/optional skills, no scripts |
| Approvals | Hermes dangerous-command approval disabled because dangerous tools are disabled; domain approvals are ResearchFlow-owned |
| Logging | No prompts, document text, secrets or chain-of-thought in logs; structured ids only |

### 3.3 Single-tenant exception

For an on-premises single-operator deployment, one Hermes sandbox may serve the operator’s Workspaces. The same tool allowlist, LLM proxy, Tool Gateway and audit rules apply. Multi-user production must use per-user sandboxes.

### 3.4 Why not one sandbox per Workspace

A Workspace can contain multiple users. A Workspace-level sandbox would place multiple users’ Personal Agent sessions, memory and skills in one Hermes trust envelope. That violates D1/D2 and Hermes’ own single-tenant boundary. Workspace Agents (a later owner type) could justify a Workspace-owned sandbox, but that is deferred.

---

## 4. Identity and authorization flow

### 4.1 Run creation

1. The browser calls the ResearchFlow Agent API with the authenticated session and route `workspaceId`.
2. `resolveApiWorkspace` resolves the Workspace and active membership. The route Workspace is authoritative; body/query `workspaceId` is ignored or rejected.
3. ResearchFlow validates optional context ids (`projectId`, `taskId`, `paperId`, `topicId`) in the same Workspace.
4. ResearchFlow creates an `AgentRun` in PostgreSQL with `userId` (runAs), `workspaceId`, `conversationId`, status `QUEUED`, budget and context.
5. The supervisor ensures the user’s Hermes sandbox is running and calls `POST /v1/runs` with:
   - `session_id` = the ResearchFlow conversation id (opaque UUID);
   - `Idempotency-Key` = the `AgentRun.id`;
   - `instructions` = the ResearchFlow system prompt for this run (persona, citation rules, tool policy, refusal rules);
   - `input` = the user message plus a bounded context card;
   - `conversation_history` = canonical history when ResearchFlow, not Hermes, is the source of truth for the turn.
6. Hermes returns its `run_id`; ResearchFlow stores it as `AgentRun.hermesRunId` and subscribes to `/v1/runs/{run_id}/events`.

### 4.2 Identity invariants

- `runAsUserId` comes from the authenticated session, never from the model, request body, Hermes output or memory.
- `workspaceId` comes from the route/tenancy resolver, never from the model.
- Hermes never receives the user id or workspace id as model-visible tool arguments. The only identity handle Hermes tools receive is `session_id`, which is a routing handle, not an authorization grant.
- The Tool Gateway resolves `session_id` → `AgentConversation` → active `AgentRun` → `runAsUserId` + `workspaceId`, then revalidates membership and role on every call.
- A model-supplied `userId`, `workspaceId`, `role`, `membershipId`, `agentId` or `runId` in tool arguments is rejected; the tool schema does not include them.

### 4.3 Tool call flow

```text
Hermes model proposes tool call
  → Hermes registry dispatches researchflow.* handler
  → handler receives args + session_id (injected by Hermes)
  → handler POSTs {session_id, args} to ResearchFlow Tool Gateway
      Authorization: service token (mTLS)
  → Tool Gateway:
      1. authenticate service
      2. resolve session_id → conversation/run (must be active)
      3. revalidate runAs membership/role and resource ids
      4. validate strict args; reject unknown keys
      5. execute read via existing service/retrieval
      6. bound result; attach citation handles
      7. record AgentToolCall + AuditEvent
  → handler returns bounded JSON to Hermes
  → Hermes continues the loop
```

### 4.4 Why the model cannot forge identity

- `session_id` is injected by Hermes’ dispatcher from the run context (`tools/calls.py:316`), not from model arguments.
- The Tool Gateway does not accept a `userId` or `workspaceId` from the request; it derives them from the session mapping.
- The service token authenticates the Hermes sandbox, not the user. A compromised sandbox can only call the Tool Gateway for sessions it owns; it cannot name another user’s session because it does not know it and the gateway enforces sandbox→user binding.
- The gateway additionally checks that the sandbox’s service identity is bound to the same `runAsUserId` as the session.

---

## 5. ResearchFlow Tool Gateway

### 5.1 Purpose

The Tool Gateway is the **only** path from Hermes to ResearchFlow data. It is a ResearchFlow-owned internal service (initially a Next.js internal route or a small dedicated service) with mTLS/service-token authentication and no public exposure.

### 5.2 Request contract

```http
POST /internal/agent/tools/{toolName}
Authorization: Bearer <sandbox-service-token>
Content-Type: application/json

{
  "session_id": "<hermes session id>",
  "args": { ...strict tool args... }
}
```

Response:

```json
{
  "ok": true,
  "data": { ...bounded result... },
  "citations": [ { "handle": "...", "paperId": "...", "page": 4 } ],
  "truncated": false,
  "usage": { "resultBytes": 1234 }
}
```

Error:

```json
{
  "ok": false,
  "error": {
    "code": "NOT_FOUND | FORBIDDEN | INVALID_ARGUMENT | BUDGET_EXCEEDED | UNAVAILABLE",
    "message": "safe message"
  }
}
```

### 5.3 Gateway invariants

1. Authenticate the sandbox service token; reject unknown/rotated tokens.
2. Resolve `session_id` to an active `AgentRun`; reject unknown, terminal or foreign sessions. At most one run per conversation may be `RUNNING`; if no run is active, the gateway rejects the call rather than guessing.
3. Revalidate `runAsUserId` active membership and role in the run Workspace.
4. Validate the tool name against the run’s allowlist; unknown tools are rejected.
5. Validate args with a strict schema; unknown keys are rejected.
6. Never accept `userId`, `workspaceId`, `role`, `membershipId`, `agentId` or `runId` from args.
7. Revalidate every resource id in the same Workspace; foreign ids return `NOT_FOUND`.
8. Enforce per-run tool-call, token, byte and wall-clock budgets.
9. Bound output (default 64 KB per call); truncate with an explicit flag.
10. Attach canonical citation handles; never return Qdrant-only coordinates.
11. Record `AgentToolCall` and an `AuditEvent` with ids, tool, outcome, latency and error code.
12. Fail closed on any dependency error; never return partial cross-tenant data.

### 5.4 Read-only tool catalog (M9-B)

> **Naming:** this document uses logical dotted names (e.g., `research.search_workspace`) for readability. Hermes registers identifier-safe names with underscores (e.g., `research_search_workspace`); the plugin maps them one-to-one to the Tool Gateway. Both refer to the same tool.

| Tool | Inputs | Source | Notes |
|---|---|---|---|
| `research.search_workspace` | `query`, `limit?`, `filters?` | `retrieveCanonicalV2` | Hybrid retrieval; canonical revalidation; citations |
| `research.read_chunk` | `chunkId` | `DocumentChunk` + version/run filters | Bounded text; citation handle |
| `research.read_paper_section` | `paperId`, `page?`, `sectionPath?`, `maxChars?` | Canonical pages/blocks/chunks | Bounded; no whole-paper dump |
| `research.list_topics` | `query?`, `limit?` | Topic service | Workspace-scoped |
| `research.list_project_papers` | `projectId`, `limit?` | Project/library services | Authorized papers only |
| `research.get_task` | `taskId` | Research task service | Task visibility/role |
| `research.list_my_tasks` | `status?`, `limit?` | Research task service | RunAs user’s tasks |
| `research.get_project_summary` | `projectId` | Project + M8 read-only reports | No writes |
| `research.get_activity_summary` | `projectId?`, `from?`, `to?` | M8 reports/dashboard | Human time is read-only context |
| `research.list_recent_outputs` | `projectId?`, `taskId?`, `limit?` | Research outputs | Authorized outputs only |
| `research.resolve_citation` | `handle` | Retrieval/citation service | Canonical paper/page/section |

Every tool has a manifest: name, version, description, strict input schema, output schema, side-effect class (`READ`), timeout, max result size, idempotency, authorization function. No raw SQL, URLs, paths, shell, database clients or Qdrant clients are accepted.

### 5.5 Write tools (M9-D, deferred)

Write tools are **not** registered in M9-A/M9-B. M9-D adds two-phase tools:

1. `research.propose_<write>` validates and creates an `AgentArtifact` + `AgentApproval` (`PENDING`), returns a proposal id. No canonical write.
2. Human approves in ResearchFlow; approval binds `runId + toolCallId + payloadHash + expiry`.
3. `research.execute_approved_write` validates the approval, reauthorizes, calls the existing domain service transactionally, records `canonicalType`/`canonicalId`, and audits.

The model cannot self-approve, change the payload after approval, or execute an expired approval.

---

## 6. LLM Proxy

### 6.1 Purpose

Keep workspace provider keys and provider policy in ResearchFlow. Hermes never holds a workspace API key.

### 6.2 Contract

- Hermes provider profile: custom OpenAI-compatible provider with `base_url = https://<researchflow-internal>/llm/v1`, `api_key = <sandbox LLM token>`, `api_mode = chat_completions`.
- The proxy authenticates the sandbox, resolves the run’s Workspace `LlmConfig`, decrypts the provider key with the existing key store, and forwards the request to the provider.
- The proxy streams the provider response back to Hermes in OpenAI chat-completions format, including tool-call deltas.
- The proxy records usage and enforces per-run/workspace budgets.
- The proxy enforces the existing SSRF/destination rules; Hermes cannot choose an arbitrary base URL.
- Fallback policy is owned by the proxy; Hermes fallback providers are disabled to avoid bypass.

### 6.3 What Hermes sees

Hermes sees a normal OpenAI-compatible endpoint and a scoped token. It does not see the workspace provider key, the provider host, or another workspace’s configuration. A compromised Hermes sandbox can spend against its own scoped token only; the proxy enforces the run/workspace budget and can revoke the token.

### 6.4 Model selection

V1 uses the Workspace `LlmConfig` model. Per-user or per-Agent model selection remains deferred (D-46). The proxy may map a logical model name to the workspace’s configured model; Hermes’ `/v1/models` advertises the logical name.

---

## 7. Session, run and event integration

### 7.1 Identifier mapping

| ResearchFlow | Hermes | Rule |
|---|---|---|
| `Agent.id` | Hermes profile/sandbox | One user sandbox; Agent id stored in run metadata |
| `AgentConversation.id` | `session_id` | ResearchFlow UUID is the Hermes session id for API-created sessions |
| `AgentRun.id` | `Idempotency-Key` | Prevents duplicate runs on retry |
| `AgentRun.hermesRunId` | `run_id` | Stored after `POST /v1/runs` |
| `AgentMessage.id` | message id (optional) | Mirror only; Hermes message ids are runtime-local |
| `AgentToolCall.id` | `tool_call_id` | Store Hermes id when available |
| `AgentRunEvent.seq` | SSE event order | Monotonic per run |

### 7.2 Run lifecycle

```text
QUEUED → RUNNING → SUCCEEDED
                 ↘ FAILED
                 ↘ CANCELLED
                 ↘ WAITING_APPROVAL (M9-D)
                 ↘ PAUSED / UNKNOWN (recovery)
```

Mapping from Hermes:

| Hermes status/event | ResearchFlow status |
|---|---|
| `started` / `running` | `RUNNING` |
| `tool.started` | `AgentToolCall` `RUNNING`; `AgentStep` `RUNNING` |
| `tool.completed` | `AgentToolCall` `SUCCEEDED`/`FAILED`; `AgentStep` completed |
| `run.completed` | `SUCCEEDED`; persist assistant message, usage, citations |
| `run.failed` | `FAILED`; safe error code |
| `run.cancelled` | `CANCELLED` |
| `interrupted` | `PAUSED` or `FAILED` with `runtime_interrupted` |
| `unknown` | `PAUSED` with `runtime_unknown`; require resolution |
| `approval.request` | `WAITING_APPROVAL` (M9-D only) |

### 7.3 Event bridge

- The bridge consumes `GET /v1/runs/{hermesRunId}/events` over the internal channel.
- It writes append-only `AgentRunEvent` rows with `(runId, seq)` unique, `source = HERMES`, event type, sanitized payload and timestamp.
- **Ownership:** the ResearchFlow Tool Gateway creates the authoritative `AgentToolCall` (authorization, input hash, result, idempotency, citations). The bridge updates its runtime status/preview from `tool.started`/`tool.completed`; it does not create a second tool-call record.
- **Steps:** Hermes does not expose a first-class step id. ResearchFlow derives `AgentStep` boundaries from run/tool lifecycle events for display and audit; the step is a product abstraction, not a Hermes record.
- It stores only sanitized previews (tool name, duration, error flag, truncated result), never raw prompts, document text, secrets or chain-of-thought.
- It is idempotent: replaying the same event does not duplicate rows.
- If the bridge disconnects, it reconnects and replays from the last `seq`; Hermes retains terminal status for polling.
- If Hermes is unavailable, ResearchFlow still displays the last mirrored trace and marks the run `PAUSED`/`FAILED`; it never reads Hermes SQLite directly.

### 7.4 Conversation history

- ResearchFlow is canonical for product-visible messages.
- Hermes SQLite is the runtime transcript used for prompt continuity and prompt caching.
- On each turn, ResearchFlow sends the canonical history when it is authoritative (`conversation_history`) or relies on the Hermes session when the session is continuous.
- After a terminal run, ResearchFlow persists the assistant message and citations. If the two diverge, ResearchFlow’s canonical history wins; the supervisor can rebuild the Hermes session from canonical messages.
- A conversation is bound to one Workspace. Switching Workspace creates a new conversation and a new Hermes session.

### 7.5 Cancellation

1. User cancels in ResearchFlow.
2. ResearchFlow sets `AgentRun.status = CANCELLING` and calls `POST /v1/runs/{hermesRunId}/stop`.
3. Hermes stops at the next safe interruption point and emits `run.cancelled`.
4. The bridge sets `CANCELLED`; any in-flight tool result is recorded but cannot trigger further steps.
5. The supervisor releases the run slot.

### 7.6 Recovery

- Hermes persists sessions and run state in SQLite; a gateway restart marks active runs `interrupted` (or `unknown` for a canonical claimed turn).
- ResearchFlow maps `interrupted` to a terminal `FAILED` with `runtime_interrupted`, or `PAUSED` if resumable.
- For `unknown`, ResearchFlow requires `POST /v1/runs/{id}/resolve-unknown` or a user retry; it never blindly replays a write.
- A retry creates a new `AgentRun` with `retryOfRunId`; it does not mutate the failed run.
- If the user’s membership was revoked, the run is not resumed; the Tool Gateway denies further calls and the supervisor stops the run.

### 7.7 Idempotency

- `POST /v1/runs` uses `Idempotency-Key = AgentRun.id`; a retry returns the original run id.
- Tool Gateway calls carry a per-run/per-tool logical idempotency key; read tools may retry, write tools may not.
- A write tool that was `RUNNING` when the worker died is marked `UNKNOWN`; reconciliation is required before retry.
- Domain writes use a unique constraint/idempotency key where the domain supports it.

---

## 8. Persistence model

### 8.1 Canonical (PostgreSQL)

ResearchFlow remains canonical for:

- `Agent`
- `AgentConversation`
- `AgentMessage`
- `AgentRun`
- `AgentStep`
- `AgentToolCall`
- `AgentRunEvent`
- `AgentApproval`
- `AgentArtifact`
- `AgentMemory` (M9-C)
- `AgentSkill` / `AgentSkillVersion` (curated registry, M9-C)

### 8.2 Runtime-local (Hermes SQLite)

Hermes owns:

- its session transcript (`sessions`, `messages`),
- FTS5 indexes,
- session leases and compression locks,
- run admissions/idempotency ledger,
- runtime model usage.

This store is **not** the product source of truth. It is per-user, encrypted at rest by the volume/platform, and retained according to the user sandbox policy. It may be rebuilt from PostgreSQL if lost.

### 8.3 New/changed fields (conceptual; schema in M9-A)

| Entity | Field | Purpose |
|---|---|---|
| `AgentConversation` | `hermesSessionId` unique | Map to Hermes session |
| `AgentRun` | `hermesRunId` unique, `runtimeVersion`, `runtimeStatus`, `retryOfRunId` | Runtime correlation/recovery |
| `AgentStep` | `hermesStepId?`, `seq` | Ordered mirror |
| `AgentToolCall` | `hermesToolCallId?`, `gatewayRequestId?`, `idempotencyKey` | Trace/idempotency |
| `AgentRunEvent` | `source` (`HERMES`/`RESEARCHFLOW`), `hermesEventSeq?`, `eventType` | Append-only mirror |
| `AgentApproval` | `payloadHash`, `expiresAt`, `approverUserId` | Write binding |
| `AgentArtifact` | `canonicalType`, `canonicalId`, `status` | Draft → canonical link |

Unique constraints/indexes: `(conversationId, hermesSessionId)`, `(runId, hermesRunId)`, `(runId, seq)`, `(runId, hermesToolCallId)`, `(runId, toolName, idempotencyKey)`, `(approvalId)` unique.

### 8.4 Retention

- Conversations/messages: user-controlled deletion; soft-delete then purge.
- Runs/steps/tool calls/events: retained for audit/ops; sanitized.
- Hermes SQLite: per-user volume; idle cleanup; deleted with the user sandbox or after the retention period.
- Audit metadata may outlive the conversation in sanitized form.

---

## 9. Memory integration

### 9.1 Disable built-in memory

Hermes built-in `MEMORY.md`/`USER.md` is per profile, file-based and injected globally into the session. It cannot enforce `USER_WORKSPACE` isolation. Set:

```yaml
memory:
  memory_enabled: false
  user_profile_enabled: false
```

This removes the built-in `memory` tool and guidance. The ResearchFlow external provider remains active.

### 9.2 ResearchFlow MemoryProvider

Ship a `researchflow_memory` provider implementing `MemoryProvider`:

| Hook | Behavior |
|---|---|
| `initialize(session_id)` | Resolve session → AgentRun → user/workspace via Tool Gateway; bind instance state |
| `is_available()` | True when the Tool Gateway is reachable and the run is active |
| `system_prompt_block()` | Bounded block of pinned `USER` + `USER_WORKSPACE` items, labeled by scope/source/age; no secrets |
| `prefetch(query)` | ResearchFlow memory retrieval: pinned + full-text + recency + kind; scope filters before ranking; 20 items/2,000 tokens max |
| `sync_turn(...)` | Propose candidate memories to ResearchFlow as `PENDING_REVIEW`; never auto-activate |
| `get_tool_schemas()` | `memory_search` / `memory_propose` (optional); no raw SQL |
| `handle_tool_call(...)` | Proxy to the Tool Gateway; scope enforced server-side |
| `shutdown()` | Flush pending proposals |

### 9.3 Scopes

- `USER`: owner-only; may be used in any of the user’s Workspaces; must not contain unpromoted Workspace-confidential content.
- `USER_WORKSPACE`: owner-only; requires `userId + workspaceId`; inaccessible to other members and OWNER/ADMIN.
- `WORKSPACE`: shared; deferred (M9-C2); not implemented in v1.
- No automatic promotion; `USER_WORKSPACE → USER` requires an explicit `AgentMemoryPromotion` record.
- Memory is context, not evidence; it is never cited as a source.

### 9.4 Why an adapter, not Hermes memory

Hermes memory is per profile and file-based. It cannot represent `USER_WORKSPACE` isolation, PostgreSQL provenance, approval state, or cross-Workspace rules. The `MemoryProvider` ABC is the intended extension seam; using it avoids a duplicate memory engine while keeping ResearchFlow canonical.

---

## 10. Skills integration

### 10.1 What Hermes provides

- Filesystem skills under `~/.hermes/skills/` with `SKILL.md` frontmatter.
- Bundled, optional, hub and project skills.
- Progressive disclosure, curator, bundles, write approval.
- Skills may include `scripts/`, `references/`, `templates/`.
- **Skills execute arbitrary Python at import time** (`SECURITY.md:153`).

### 10.2 V1 policy

- **No user-authored Hermes skills.** Treat user-authored skills as code execution; defer them.
- **No hub/optional/third-party skills.** Only curated ResearchFlow skills shipped in the image.
- **Prompt-only ResearchFlow skills.** `SKILL.md` content only; no scripts, no executable helpers, no imports.
- **Versioned with ResearchFlow.** A curated skill has a ResearchFlow version and is included in the Hermes image; the run records the skill id/version.
- **No skill can grant tools.** The tool allowlist is enforced by Hermes config and the Tool Gateway.
- **Workspace skills deferred** (M9-C2).

### 10.3 Curated skill set (examples)

- Paper analysis.
- Literature review.
- Research question formulation.
- Research synthesis.
- Methodology analysis.
- Experiment planning.
- Evidence extraction.
- Task-oriented research assistance.
- Grounded citation discipline.

These are prompt/playbook content, not code. They shape the model’s approach without expanding capabilities.

### 10.4 If user-authored skills are required later

Implement them as ResearchFlow prompt templates stored in PostgreSQL and injected into the run’s `instructions`, not as Hermes skill directories. That path requires a separate security review (M9-C) and must never execute code.

---

## 11. Approvals (M9-D)

### 11.1 Separation from Hermes approval

Hermes’ approval gate detects dangerous shell commands and prompts the operator. ResearchFlow disables shell/terminal, so that gate is not the domain approval mechanism. Domain writes use ResearchFlow’s own `AgentApproval`.

### 11.2 Two-phase write flow

```text
Agent proposes write
  → research.propose_<write> (Tool Gateway)
      validate args; create AgentArtifact(PROPOSED) + AgentApproval(PENDING)
      return proposal id; no canonical write
  → Hermes ends the turn with "awaiting approval"
  → Human reviews preview/diff in ResearchFlow
      approve: AgentApproval(APPROVED), payloadHash bound, expiry set
      reject: AgentApproval(REJECTED); no canonical write
  → New run (or continuation) calls research.execute_approved_write(proposalId)
      Tool Gateway validates approval + payloadHash + expiry + membership/role
      calls existing domain service transactionally
      records canonicalType/canonicalId + AuditEvent
  → AgentArtifact(EXECUTED)
```

### 11.3 Invariants

- Approval binds `runId + toolCallId + payloadHash`; changing the payload invalidates it.
- Approval expires; expired approvals do not execute.
- The Agent cannot approve its own action; the approver must be an authorized human.
- The domain service revalidates membership/role at execution; approval does not freeze authorization.
- Rejection/expiry creates no canonical row.
- A failed write leaves no partial canonical row (transaction rollback).
- Uncertain writes are reconciled by idempotency key; never blindly retried.
- No impersonation: the canonical record preserves Agent origin and the human approver.

---

## 12. Security controls and threat mapping

| Threat | Control | Verification |
|---|---|---|
| Cross-user leakage | Per-user sandbox; no shared Hermes process; per-user volume | Isolation test: sandbox A cannot see B’s sessions/memory |
| Cross-Workspace leakage | Tool Gateway resolves session → run → one Workspace; filters before retrieval | Cross-workspace tool test returns 404 |
| Prompt injection → unauthorized tool | Only ResearchFlow tools; Tool Gateway authorization; no terminal/browser/file/code | Malicious document corpus cannot call a non-allowlisted tool |
| Prompt injection → data exfiltration | No internet egress; no secrets; bounded tool results | Egress test; secret scan |
| Tool argument forgery | Strict schemas; identity args rejected; session_id injected | Malformed/forged args rejected |
| Provider key theft | LLM proxy; Hermes holds only scoped token | Sandbox filesystem/env scan |
| Plugin/skill supply chain | One signed plugin; curated prompt-only skills; no third-party installs | Image/SBOM review |
| Container escape | Non-root, read-only root, dropped caps, seccomp, no host mounts | Runtime security test |
| Membership revocation | Tool Gateway rechecks each call; supervisor stops run | Revocation test |
| Duplicate execution | Idempotency-Key; tool idempotency; write reconciliation | Replay/retry test |
| Crash/restart | Hermes interrupted/unknown; ResearchFlow mirror; resolve-unknown | Kill/restart test |
| Audit gaps | `AgentRunEvent` mirror; `AuditEvent` for tool/approval/write | Trace completeness test |
| Human time pollution | No `ActivitySession` writes; Agent events labeled | Report test |
| Secret leakage in logs | Structured ids only; sanitized previews | Log scan |

### 12.1 Non-negotiable boundary

Hermes’ own documentation says in-process controls are not security boundaries. ResearchFlow therefore treats the **sandbox + network policy + Tool Gateway** as the boundary, not Hermes prompts, profiles, approval gate, Skills Guard or tool allowlist.

---

## 13. Configuration baseline

Illustrative Hermes configuration for the ResearchFlow sandbox (exact keys verified in M9-A):

```yaml
agent:
  max_turns: 12                 # ResearchFlow budget, not Hermes default 500
  disabled_toolsets:
    - terminal
    - file
    - browser
    - web
    - code_execution
    - delegation
    - cronjob
    - memory
    - skills
    - kanban
    - computer_use
    - vision
    - image_generate
    - tts
    - connectors
    - mcp

memory:
  memory_enabled: false
  user_profile_enabled: false
  provider: researchflow_memory

plugins:
  isolation: host
  entries:
    researchflow_hermes:
      enabled: true

approvals:
  mode: off                     # dangerous tools are disabled; no shell approval path
  unattended_mode: deny
  cron_mode: deny
  single_query_mode: deny

gateway:
  api_server:
    enabled: true
    host: 127.0.0.1             # or private socket
    key: <per-sandbox secret>
    max_concurrent_runs: 2
```

The `researchflow` toolset is enabled through the plugin. All other toolsets are disabled. The model sees only the ResearchFlow tool schemas.

---

## 14. APIs and services (conceptual)

### 14.1 ResearchFlow public API

- `POST /api/w/[workspaceId]/agent/conversations`
- `GET /api/w/[workspaceId]/agent/conversations`
- `GET /api/w/[workspaceId]/agent/conversations/[conversationId]`
- `POST /api/w/[workspaceId]/agent/conversations/[conversationId]/messages`
- `GET /api/w/[workspaceId]/agent/runs/[runId]`
- `GET /api/w/[workspaceId]/agent/runs/[runId]/events` (SSE/replay)
- `POST /api/w/[workspaceId]/agent/runs/[runId]/cancel`
- `POST /api/w/[workspaceId]/agent/runs/[runId]/approvals/[approvalId]/approve|reject` (M9-D)

### 14.2 ResearchFlow internal API

- `POST /internal/agent/tools/{toolName}` — Tool Gateway.
- `POST /internal/agent/memory/{search|propose|promote}` — memory adapter.
- `POST /internal/agent/llm/v1/chat/completions` — LLM proxy.
- `POST /internal/agent/runs/{runId}/events` — event bridge ingest (if the bridge is a separate process).

All internal endpoints require mTLS or a scoped service token; none are browser-accessible.

### 14.3 Hermes API used

- `POST /v1/runs`
- `GET /v1/runs/{run_id}`
- `GET /v1/runs/{run_id}/events`
- `POST /v1/runs/{run_id}/stop`
- `POST /v1/runs/{run_id}/resolve-unknown`
- `GET /v1/models`, `GET /v1/capabilities`
- `POST /api/sessions` only if ResearchFlow needs to pre-create a session; otherwise `session_id` on `/v1/runs` is sufficient.

Hermes `/v1/runs/{run_id}/approval` is not used for domain writes; it is only for Hermes’ own dangerous-command approvals, which are disabled.

---

## 15. Failure modes

| Failure | Behavior |
|---|---|
| Hermes sandbox unavailable | New runs fail closed with a safe error; existing runs marked `PAUSED`/`FAILED`; UI shows last trace |
| LLM proxy unavailable | Hermes provider call fails; bounded retry; run fails safely; no partial canonical write |
| Tool Gateway unavailable | Tool call returns `UNAVAILABLE`; Hermes may retry bounded reads; writes never retry |
| Event bridge disconnected | Reconnect and replay from last `seq`; terminal status polled; no duplicate rows |
| ResearchFlow DB unavailable | Tool Gateway fails closed; Hermes cannot read/write domain data; run fails safely |
| Sandbox crash | Hermes marks run interrupted/unknown; ResearchFlow pauses; user retries; no blind write replay |
| Membership revoked | Tool Gateway denies; supervisor stops run; conversation becomes inaccessible |
| Provider 429/5xx | Proxy retries bounded; Hermes retries bounded; safe degradation |
| Budget exhausted | Tool Gateway/LLM proxy returns `BUDGET_EXCEEDED`; Hermes wraps up; run `FAILED`/partial |
| Approval expired | `execute_approved_write` rejects; no canonical row |
| Duplicate run request | Idempotency key returns original run |

---

## 16. Milestone mapping

| Milestone | Hermes integration scope |
|---|---|
| **M9-A** | Pin v1.0.0; build sandbox image; configure toolsets; install ResearchFlow plugin; API server; supervisor; session/run mapping; LLM proxy; Tool Gateway skeleton; event bridge; cancellation/recovery; security tests |
| **M9-B** | Read-only tool catalog; retrieval/citations; context; UI; run timeline; browser E2E |
| **M9-C** | MemoryProvider (`USER`/`USER_WORKSPACE`); curated skills; user skills deferred |
| **M9-D** | Two-phase write tools; approvals; canonical domain writes; attribution; audit |
| **M10** | Context-aware invocation; run/artifact history; Journey integration; activity visibility |

Full scope/exclusions/acceptance: `AGENT-IMPLEMENTATION-ROADMAP.md`.

---

## 17. Open items (non-blocking)

1. Validate the exact Hermes config keys for disabling every dangerous toolset in v1.0.0.
2. Validate `session_id` propagation to plugin handlers in the selected toolset/transport path (source indicates it is forwarded; confirm with a spike).
3. Decide whether the Tool Gateway is a Next.js internal route or a small dedicated service.
4. Decide the sandbox orchestrator (Docker/Kubernetes/OpenShell) and idle-shutdown policy.
5. Finalize the curated skill list and versioning format.
6. Finalize the memory-provider retrieval/ranking parameters.
7. Confirm the LLM proxy’s streaming/tool-call compatibility with the selected Hermes provider profile.
8. Confirm the per-user runtime cost model.

None blocks M9-A; items 1–3 must be resolved in the M9-A spike before M9-B.

---

*End of integration architecture.*
