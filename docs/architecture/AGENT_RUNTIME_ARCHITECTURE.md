# Agent Runtime Architecture — Hermes Boundary, Identity, Skills and Memory

**Status:** Architecture direction approved (2026-11-30); **M0 decision freeze applied (2026-12-11)**; implementation not authorized.
**Scope:** ResearchFlow Agent Runtime, Hermes Agent Core boundary, per-user Agent identity, private Skills, hybrid memory, server-side deployment, tool authorization and tenant isolation.
**Companion docs:** `P0-product-decisions.md` §0E (`D-33`–`D-47`), `ARCHITECTURAL_DECISIONS.md` ADR-033–ADR-038 and ADR-047–ADR-051, `SECURITY_DESIGN.md` §11, `DATA_MODEL.md` §12, `DEVELOPMENT_ROADMAP.md` Phase 10, `QDRANT_ALIGNMENT.md`, `DOCUMENT_INTELLIGENCE.md`, `AI_RAG_ARCHITECTURE.md`.

> **Status discipline.** This document distinguishes **APPROVED PRODUCT REQUIREMENT**, **APPROVED ARCHITECTURAL DIRECTION**, **PROPOSED TECHNICAL DESIGN**, **DECISION REQUIRED** and **DEFERRED**. It does not implement or authorize runtime code, schema, migrations, APIs, UI, workers, Hermes code extraction/vendoring, agent execution, memory persistence, Skill execution or Qdrant integration.

> **M0 freeze (2026-12-11).** The implementation baseline is now frozen in `AGENT-ARCHITECTURE-DECISIONS.md`, `AGENT-IMPLEMENTATION-ROADMAP.md` and `AGENT-SECURITY-CONTRACT.md`. Where this conceptual document differs, the M0 decisions govern. Key clarifications: (1) the first release is user-owned Personal Agents only; Workspace Agents are deferred; (2) memory has three scopes — `USER`, `USER_WORKSPACE` (user-private, workspace-contextual) and `WORKSPACE` (shared, deferred); the old “User + Workspace research memory” wording means `USER_WORKSPACE`, not shared memory; (3) Agent execution is recorded in `AgentRun`/`AgentStep`/`AgentToolCall`, never in human `ActivitySession`; (4) **[superseded by M0-R1 — see below]** the original M0 baseline was a ResearchFlow-owned bounded runtime; (5) the first usable release (M9-A + M9-B) is read-only; writes are M9-D and approval-gated. No code is authorized by this note.
>
> **M0-R1 correction (2026-12-11).** Point (4) above is superseded. ResearchFlow **adopts Hermes Agent v1.0.0** as the Agent runtime and does not build a parallel runtime. Hermes runs as a separately deployed, per-user isolated service; ResearchFlow owns identity, Workspace authorization, domain tools, canonical persistence, approvals, audit and UI. The integration architecture is `HERMES-INTEGRATION-ARCHITECTURE.md`; customization/upgrade is `HERMES-CUSTOMIZATION-STRATEGY.md`; the source assessment is `audits/M0-R1-HERMES-ASSESSMENT.md`. Points (1), (2), (3) and (5) remain in force. No code is authorized by this note.

---

## 1. Purpose and non-goals

### 1.1 Purpose

ResearchFlow needs a personal research Agent that can:

- Understand a user's working style and research context.
- Reason over authorized Workspace papers using hierarchical document intelligence and evidence retrieval.
- Use ResearchFlow tools for papers, document structure, tables/figures/equations, citations, Workspace knowledge, research tasks, reports and findings.
- Maintain conversations and memory across sessions without violating Workspace isolation.
- Load and use curated ResearchFlow Skills (user-authored skills deferred in v1).

The approved product direction is to use **Hermes Agent** as the runtime, deployed as a separately managed, per-user isolated service behind a ResearchFlow-owned integration layer (`D-39`, ADR-033, amended by M0-R1/ADR-052).

### 1.2 Non-goals (current scope)

- Integrating the whole Hermes product.
- Hermes CLI as the ResearchFlow UI.
- Telegram, Discord, Hermes gateway, Hermes desktop or the Hermes scheduler.
- Sharing one Hermes process across users as a security boundary (M0-R1 requires per-user isolation).
- Automatic Skill sharing/publishing.
- Automatic memory promotion or cross-Workspace memory synchronization.
- Cross-paper Knowledge Graph expansion or Research Lineage.
- Approving a final model-selection policy.
- Implementing any of the above in this documentation task.

These exclusions are current scope, not permanent product prohibitions; any change requires a new decision.

---

## 2. Conceptual architecture

```text
ResearchFlow UI
      |
      v
ResearchFlow Backend / Agent API
      |
      v
ResearchFlow Agent Runtime
      |
      +---- User Agent Identity
      |       +---- Personality / behavioural configuration
      |       +---- Global Personal Memory (User scoped)
      |       +---- Private Skills (User owned)
      |       +---- User Sessions / conversation history
      |       +---- Workspace-Scoped Research Memory
      |                 +---- Workspace A memory
      |                 +---- Workspace B memory
      |                 +---- Workspace C memory
      |
      +---- Hermes Core Adapter (ResearchFlow-owned boundary)
      |       +---- Agent loop
      |       +---- Tool registry / invocation
      |       +---- Context management
      |       +---- Provider abstraction
      |       +---- Skill integration
      |       +---- Memory integration
      |
      +---- Authorized ResearchFlow Tools
              +---- Paper Intelligence
              +---- Hierarchical Document Retrieval
              +---- Tables / Figures / Equations
              +---- Evidence and Citations
              +---- Qdrant Retrieval
              +---- Workspace Knowledge
              +---- Research Tasks
              +---- Reports and Findings
```

This is a **conceptual model**, not a mandate to build every component immediately. The ownership and security boundaries are normative; component decomposition is `PROPOSED` and was resolved for v1 by the M0-R1 Hermes assessment.

### 2.1 Layer responsibilities

| Layer | Responsibility | Must not |
|---|---|---|
| ResearchFlow UI | Agent chat/session surfaces, memory and private-Skill settings, workspace context | Own authorization decisions; call Hermes or Qdrant directly |
| Backend / Agent API | Authenticate user, resolve Workspace context, enforce membership/visibility, validate input, invoke runtime, stream results | Treat a client-supplied `workspaceId` or Agent id as authoritative |
| Agent Runtime | Agent identity/context assembly, loop orchestration, tool dispatch, memory/Skill integration | Bypass ResearchFlow tool authorization; store canonical domain data |
| Hermes Core Adapter | Adapt upstream Agent Core mechanics behind a stable interface | Leak Hermes internals into domain code; own domain rules |
| Authorized tools | Execute scoped reads/writes through ResearchFlow services | Trust prompts/profile names/directory separation for security |
| PostgreSQL | Canonical identity, sessions, memory records, Skills, document/domain data, audit | — |
| Qdrant | Derived, rebuildable vector index for retrieval | Become the source of truth or bypass filters |
| Model provider | Model inference via a provider abstraction | Receive cross-tenant context or unrestricted secrets |

---

## 3. Per-user Agent identity

### 3.1 Ownership

**APPROVED PRODUCT REQUIREMENT (`D-41`).** Each ResearchFlow user has an independent Agent identity. The identity belongs to the **User**, not to a Workspace.

Each Agent identity may carry:

- Personality / behavioural configuration.
- Personal preferences.
- Memory (see §5).
- Private Skills (see §4).
- Sessions and conversation history.
- Agent-specific configuration.

A shared Workspace does **not** imply a shared personal Agent. Users must not share Agent identities merely because they are members of the same Workspace.

### 3.2 Workspace access

The Agent is not a Workspace member and does not inherit access merely by existing. It accesses Workspace resources **only through authorized ResearchFlow tools**:

- Papers and their document intelligence.
- Hierarchical paper structures.
- Tables, figures, equations and evidence.
- Workspace topics and research knowledge.
- Research tasks and task deliverables.
- Reports and findings.
- Other authorized Workspace resources.

Every tool invocation must enforce ResearchFlow's **server-side** authorization and tenant-isolation rules (`D-47`). The Agent must never access a Workspace in which the user lacks the required active membership and permissions.

### 3.3 Identity vs session

- **Agent identity** is durable and User-owned.
- **Sessions** are conversation/interaction records belonging to that user's Agent.
- A session may contain turns performed in different Workspaces, but Workspace-derived content must remain Workspace-tagged and may only be retrieved under current membership. Session retrieval must respect the same boundaries as the data used in the session.
- The exact session schema and cross-Workspace display/retrieval policy is **DECISION REQUIRED** (`D-44`/`D-47`).

---

## 4. Private Skills

> **M0-R1 amendment (2026-12-11):** V1 does **not** support user-authored Hermes skills. Hermes skills can execute arbitrary Python at import time; v1 ships only curated, reviewed, prompt-only ResearchFlow skills. The D-42 privacy requirement remains the long-term model; a future user-authored feature must be a ResearchFlow prompt-template record, not a Hermes skill directory. See `AGENT-ARCHITECTURE-DECISIONS.md` D7.

**APPROVED PRODUCT REQUIREMENT (`D-42`).** Skills created or customized by a user are private to that user.

- They are **not** automatically shared with other users, Workspace members or other Agents.
- Skill ownership must be explicit and enforced server-side.
- A Skill must not become Workspace-shared merely because it was created while the user was working inside a Workspace.
- Skill sharing, publishing and collaborative Skill management are **outside the currently approved scope**.
- Do not invent automatic Skill publishing or sharing.

### 4.1 PROPOSED data-model direction (not approved)

A user-owned `AgentSkill` record (name, description, instructions/prompt, tool requirements, version, status, owner `userId`) with server-side ownership checks. Workspace association is optional **context**, never ownership. Execution must resolve the acting user and re-authorize any tool the Skill requests. No Skill execution engine is authorized by this document.

Exact schema, versioning, portability, import/export and deletion semantics are **PROPOSED / DECISION REQUIRED**; see `DATA_MODEL.md` §12.

### 4.2 Skill safety

- A Skill cannot grant permissions the user does not have.
- A Skill cannot read another user's private Skill or memory.
- Skill-supplied instructions are untrusted input, not authorization.
- Skill execution is subject to the same tool authorization, audit and rate/cost policy as direct Agent actions.

---

## 5. Hybrid personal and Workspace memory (Option C)

> **M0-R1 clarification (2026-12-11):** The implementation uses three explicit scopes: `USER`, `USER_WORKSPACE` (the “Workspace-scoped research memory” below, user-private) and `WORKSPACE` (shared, deferred). Hermes built-in memory is disabled; ResearchFlow provides memory through a `MemoryProvider`. See `AGENT-ARCHITECTURE-DECISIONS.md` D2.

**APPROVED PRODUCT REQUIREMENT (`D-43`) — mandatory.** Each user Agent has two distinct memory scopes.

| Memory type | Owner | Scope |
|---|---|---|
| General personal memory | User | Shared across that user's Workspaces |
| Research memory | User + Workspace | **Isolated per Workspace** |
| Workspace knowledge | Workspace | Shared according to Workspace authorization |
| Private Skills | User | Private to that user |
| Agent sessions | User Agent | Must follow the applicable session and Workspace access boundaries |

### 5.1 Global personal memory

Examples: general response preferences; preferred language and explanation style; general academic/technical interests; general working preferences; user-level interaction preferences.

- Belongs to the User.
- Belongs to no Workspace.
- May be used by the same user's Agent in any Workspace.

### 5.2 Workspace-scoped research memory

Examples: research hypotheses; project-specific decisions; research findings; Workspace-specific experiences; project context and unresolved questions; Workspace-specific interpretations and research history.

- Owned by `(userId, workspaceId)`.
- Strictly isolated per Workspace.
- A user working in Workspace A must not automatically expose Workspace A research memory to the Agent operating in Workspace B, even if both Workspaces belong to the same user.

### 5.3 Strict boundaries

1. Workspace-derived information must **not** silently become global personal memory.
2. Promotion into global personal memory requires an **explicit, controlled operation** with user authorization.
3. Automatic promotion and cross-Workspace synchronization are **prohibited**.
4. Boundaries must be enforced at the **data-access and service layers**, not only in prompts.
5. Memory reads/writes must be Workspace-filtered before context assembly.
6. Deleting/leaving a Workspace must not leave its research memory retrievable in another Workspace.
7. Global personal memory must not contain Workspace document text, findings, hypotheses or other Workspace-derived content unless explicitly promoted under the approved policy.

The promotion UX, consent record, retention/deletion, audit, encryption and review controls are **DECISION REQUIRED** (`D-44`). Until decided, the safe default is **no promotion and no cross-Workspace synchronization**.

### 5.4 Memory vs Workspace knowledge

- **Workspace knowledge** is shared Workspace-owned research content (papers, topics, findings, reports, discussions) governed by existing Workspace authorization and visibility.
- **Workspace research memory** is the user Agent's private research context for that Workspace; it is not automatically shared with other Workspace members.
- **Global personal memory** is User-owned and must not become a side channel for Workspace content.

---

## 6. Hermes Agent runtime boundary (M0-R1)

### 6.1 Adopted direction

**ADOPTED (M0-R1; supersedes the M0 D10 deferral).** ResearchFlow uses **Hermes Agent v1.0.0** (Nous Research, MIT, commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`) as the Agent runtime.

Hermes runs as a **separately deployed, per-user isolated service**. ResearchFlow does not build a parallel loop, tool dispatcher or provider transport. ResearchFlow owns identity, Workspace authorization, domain tools, canonical persistence, approvals, audit and UI.

The full architecture is in `HERMES-INTEGRATION-ARCHITECTURE.md`; the customization/upgrade strategy is in `HERMES-CUSTOMIZATION-STRATEGY.md`; the source assessment is in `audits/M0-R1-HERMES-ASSESSMENT.md`.

### 6.2 Integration boundary

```text
ResearchFlow Agent API / AgentRun (PostgreSQL canonical)
        |
        +-- Hermes Supervisor (per-user sandbox lifecycle)
        +-- ResearchFlow Tool Gateway (authorization + domain tools)
        +-- ResearchFlow LLM Proxy (workspace provider config)
        +-- Event Bridge (Hermes SSE → AgentRunEvent mirror)
        |
        v
Hermes runtime sandbox (pinned v1.0.0)
        |
        +-- AIAgent loop / provider transport
        +-- ResearchFlow plugin (tools + memory provider)
        +-- SQLite runtime session store
        |
        v
ResearchFlow domain services / retrieval / audit
```

Rules:

- ResearchFlow code depends on the ResearchFlow Tool Gateway/LLM Proxy/event contract, not Hermes internals.
- Hermes exposes only the ResearchFlow toolset; dangerous toolsets are disabled.
- Hermes receives no ResearchFlow DB credentials, workspace provider keys or user tokens.
- Upstream upgrades are isolated by the pinned image and contract tests.
- Upstream license notices and attribution are preserved; no long-lived fork.
- No Hermes product surface (CLI/Telegram/Discord/gateway/desktop/scheduler) is adopted.

### 6.3 Component decisions

| Component | Decision |
|---|---|
| Agent loop | Reuse Hermes. |
| Provider abstraction | Reuse Hermes, pointed at the ResearchFlow LLM Proxy. |
| Tool registry/dispatch | Reuse Hermes, restricted to the ResearchFlow plugin toolset. |
| Tool authorization | ResearchFlow Tool Gateway. |
| Session persistence | Hermes SQLite runtime-local; PostgreSQL canonical mirror. |
| Skills | Curated prompt-only only; user-authored skills deferred. |
| Memory | ResearchFlow `MemoryProvider`; built-in memory disabled. |
| Streaming/cancellation/recovery | Reuse Hermes Runs API and statuses. |
| Approvals | ResearchFlow two-phase approvals; not Hermes shell approval. |
| Cron/delegation/browser/terminal/code/MCP | Disabled. |

### 6.4 Licensing/attribution

MIT; preserve the copyright/permission notice and the no-OAuth-client-reuse notice. Do not reuse Nous Research’s Google OAuth client. Track third-party dependency licenses in the image SBOM/NOTICE. D-40 is resolved for v1 by `audits/M0-R1-HERMES-ASSESSMENT.md`.

---

## 7. Server-side runtime and isolation

**APPROVED ARCHITECTURAL DIRECTION (`D-45`, ADR-035).**

- The Agent runs on the ResearchFlow server, not the end user's device.
- A shared runtime service may host multiple isolated user Agent instances/contexts.
- A dedicated OS process/container per user is **not assumed** and is not required.
- Logical and data isolation between users is **mandatory**.

### 7.1 Isolation requirements

- Every runtime invocation is bound to an authenticated `userId`.
- Every Workspace-scoped operation is bound to a server-resolved active membership/Workspace context.
- Per-user context, memory, Skills and sessions are separated at the data-access layer.
- Tool calls re-authorize; runtime state cannot grant permissions.
- Secrets/credentials are resolved server-side and never placed in prompts/memory/logs.
- Resource quotas, timeouts, concurrency and cost limits prevent noisy-neighbor abuse.
- Cancellation/cleanup removes transient context.
- Isolation is proven by tests that attempt cross-user memory/Skill/session/Workspace access.

The concrete isolation mechanism (worker pool, per-context sandbox, queue partitioning, quotas, secret scoping) is **DECISION REQUIRED** (`D-45`). **Hermes profile isolation alone is not sufficient proof of multi-tenant security** (`D-47`).

---

## 8. Model execution and provider abstraction

**APPROVED ARCHITECTURAL DIRECTION (`D-46`, ADR-036).**

- Do not hard-code the Agent Runtime to one model provider.
- Support local/self-hosted model execution through an appropriate provider abstraction.
- Preserve the ability to evaluate/add providers without coupling domain code to provider APIs.
- Model-selection policy is **not approved**; do not invent a final per-user or per-Workspace policy.

Open items (`D-46`): model selection/defaults, local/self-hosted transport and endpoint allow-listing, SSRF/network policy, credentials, fallback behaviour, cost attribution and rate limits. Existing embedding SSRF rules must not be weakened; Agent local-model transport needs its own explicit secure policy.

---

## 9. Authorized ResearchFlow tools

### 9.1 Tool categories

| Tool family | Read/write | Authorization and isolation |
|---|---|---|
| Paper intelligence / document hierarchy | Read | Active membership + `canAccessPaper` + Workspace/version filters; element provenance returned |
| Hierarchical retrieval / expansion | Read | Workspace + active document version/run/chunk-set; hierarchy filters before retrieval |
| Tables / figures / equations / evidence | Read | Same as document retrieval; source element visibility |
| Citations | Read (write only through approved domain actions) | Pinned citation resolution; no cross-Workspace citation access |
| Qdrant retrieval | Read | Workspace/document-version/representation/model filters before similarity; lexical fallback |
| Workspace knowledge (topics, notes, findings, reports, discussions) | Read/write per domain | Existing Workspace membership/visibility/role rules; no prompt-based override |
| Research tasks and deliverables | Read/write per domain | Existing `ResearchTask` authorization; `BackgroundTask` remains machine work |
| Reports and findings | Read/write per domain | Existing domain permissions, visibility, audit and provenance rules |

### 9.2 Tool invocation contract (PROPOSED)

Every invocation must:

1. Authenticate the user and resolve active Workspace context server-side.
2. Authorize the specific resource and operation (membership + role/visibility + ownership).
3. Apply Workspace and document-version filters before data leaves the data layer.
4. Bound inputs/outputs, timeouts and result size.
5. Sanitize errors/logs; never expose credentials or another tenant's identifiers.
6. Emit audit/activity where the domain requires it.
7. Return provenance/citation handles suitable for source-grounded answers.
8. Deny by default when authorization or policy is ambiguous.

Agent-generated writes to persistent research data must follow ResearchFlow's domain authorization and audit policies (`D-47`). A tool call is not a privileged bypass.

---

## 10. Security invariants

The twelve mandatory invariants are normative in `P0-product-decisions.md` §0E.6 and `SECURITY_DESIGN.md` §11. In summary:

1. No cross-user personal memory.
2. No cross-user private Skills.
3. Global personal memory only across the same User's Workspaces.
4. Workspace research memory isolated by Workspace.
5. No Workspace document-representation leakage.
6. Qdrant filters Workspace/document version before exposing similarity results.
7. Server-side membership/authorization on every tool call.
8. Prompts are not security boundaries.
9. Hermes profile isolation alone is not sufficient.
10. No Workspace context in global memory without explicit authorization.
11. Session retrieval respects ownership/Workspace boundaries.
12. Agent-generated persistent changes follow domain authorization and audit.

Where a policy is undefined, record **DECISION REQUIRED**; do not invent one.

---

## 11. Data model implications (PROPOSED)

`DATA_MODEL.md` §12 records proposed entities:

- `AgentIdentity` / `AgentProfile` (User-owned).
- `AgentSession` and turns/messages.
- `AgentMemory` with scope `USER` or `WORKSPACE` and nullable `workspaceId` (enforced by constraint).
- `AgentSkill` (User-owned, private).
- Optional `AgentMemoryPromotion` / audit records for explicit promotion.
- Tool-invocation/audit records with sanitized metadata.
- Links from agent-generated domain records to authorization/audit/provenance.

These are **PROPOSED TECHNICAL DESIGNS**, not approved schema. No migration is authorized. Ownership and invariant constraints are the approved part; field names/relations are proposals.

---

## 12. Roadmap dependencies

| Capability | Depends on | Why |
|---|---|---|
| Hermes feasibility/component boundaries | Security/tenancy baseline (Phase 1), source-level assessment | Cannot choose components before licensing/security/coupling assessment |
| Agent Runtime core | D-40 + D-45/D-46 | Needs boundary, isolation and provider abstraction |
| Per-user identity/sessions | D-41/D-44/D-47 | Ownership/session boundaries |
| Workspace tool integration | Phase 2 auth/topics, Phase 3H document hierarchy, Phase 4 retrieval/citations | Tools need real authorized resources |
| Private Skills | D-42 schema + tool authorization | Execution must not bypass permissions |
| Hybrid memory | D-43 + D-44 + Phase 10C | Persistence and promotion policy |
| End-to-end paper-aware Agent | Phase 3H + Phase 4 + Phase 10 core/tools/memory | Requires hierarchical evidence, citations, runtime and scoped memory |

Phase 10 in `DEVELOPMENT_ROADMAP.md` is the proposed delivery track. It does not renumber existing phases and does not replace the Phase 9 Workspace AI surface.

---

## 13. Open decisions

| ID | Open question | Status |
|---|---|---|
| D-38 | Qdrant topology/sync/rebuild + ADR-010/D-27 retirement | `DECISION REQUIRED` |
| D-40 | Hermes component reuse/licensing/maintenance boundaries | `RESOLVED FOR v1` (M0-R1; see `audits/M0-R1-HERMES-ASSESSMENT.md`; ongoing upgrade strategy) |
| D-44 | Memory promotion/consent/retention/deletion/audit/session boundary | `DECISION REQUIRED` |
| D-45 | Shared-runtime isolation mechanism/quotas/secrets | `DECISION REQUIRED` |
| D-46 | Model-selection and local-model transport policy | `DECISION REQUIRED` |
| D-47 | Tool authorization matrix, agent-write/audit/rate policy | `DECISION REQUIRED` |
| D-36 | Which representations receive independent embeddings | `PROPOSED TECHNICAL DESIGN` |
| D-42 | Skill schema/versioning/portability/deletion | `PROPOSED` |

**No runtime implementation was performed by this document.**
