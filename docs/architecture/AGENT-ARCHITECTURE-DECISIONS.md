# Agent Architecture Decisions — M0 Freeze

**Status:** `FROZEN FOR IMPLEMENTATION` (2026-12-11); **amended by M0-R1 (2026-12-11)**.
**Scope:** Product and architecture decisions D1–D11 for the ResearchFlow Agent system.
**Authority:** This document is the canonical decision source for Agent ownership, memory, activity, task relationship, release boundary, generated outputs, skills, provider limits, conversation binding, external runtimes and deferred capabilities.
**M0-R1 amendment:** D10 is **superseded**. ResearchFlow adopts **Hermes Agent v1.0.0** as the Agent foundation and does not build a parallel runtime. D7, D8 and D9 are amended as recorded in §9, §10, §11 and §18.1. The integration architecture is `HERMES-INTEGRATION-ARCHITECTURE.md`; the customization strategy is `HERMES-CUSTOMIZATION-STRATEGY.md`; the source assessment is `audits/M0-R1-HERMES-ASSESSMENT.md`.
**Implementation status:** **Not started.** M0/M0-R1 authorize documentation only. No Agent runtime, schema, migration, API, UI, worker handler, dependency or environment change is authorized by this document.

**Companion documents:**

- `docs/architecture/AGENT-IMPLEMENTATION-ROADMAP.md` — milestone sequence, scope, dependencies and acceptance criteria.
- `docs/architecture/AGENT-SECURITY-CONTRACT.md` — normative security and isolation requirements.
- `docs/architecture/audits/AGENT-SYSTEM-ARCHITECTURE-AUDIT-2026-12-11.md` — repository-grounded discovery audit.
- `docs/architecture/AGENT_RUNTIME_ARCHITECTURE.md` — original conceptual architecture; M0 decisions govern where it differs.
- `docs/architecture/P0-product-decisions.md` §0E — approved requirements D-33–D-47.
- `docs/architecture/DATA_MODEL.md` §12 — proposed data-model implications; this document supersedes its Agent entity names and memory scopes.
- `docs/architecture/AI_RAG_ARCHITECTURE.md` — retrieval/context design; its status header is stale relative to implemented retrieval v2.
- `docs/architecture/SECURITY_DESIGN.md` §11 — mandatory Agent security invariants.

---

## 1. Decision process and status discipline

### 1.1 What M0 does

M0 resolves the product and architecture ambiguities that would otherwise force redesign during implementation. It:

- freezes D1–D11;
- reconciles conflicts between the discovery audit, `AGENT_RUNTIME_ARCHITECTURE.md`, `P0-product-decisions.md`, `DATA_MODEL.md`, `AI_RAG_ARCHITECTURE.md`, `SECURITY_DESIGN.md` and the implemented codebase;
- defines the conceptual data model and roadmap;
- defines the security contract;
- records explicitly deferred decisions.

### 1.2 What M0 does not do

M0 does **not**:

- implement the Agent runtime;
- create Prisma models or migrations;
- add API routes, UI, worker handlers or tools;
- install dependencies;
- change environment files or secrets;
- change application behavior;
- commit or push unless the delivery audit in `M0-EXECUTION-LOG.md` confirms a safe isolated documentation delivery.

### 1.3 Decision status vocabulary

| Status | Meaning |
|---|---|
| `FROZEN` | Decided for the implementation baseline; changing it requires a new decision record. |
| `DEFERRED` | Explicitly out of the current implementation baseline; may be revisited under stated conditions. |
| `BLOCKING` | Prevents the dependent milestone from starting. |
| `NON-BLOCKING` | Does not prevent the dependent milestone; may be refined during implementation. |
| `CONFLICT RESOLVED` | An existing approved decision was ambiguous or contradicted another; the resolution is recorded here and cross-referenced. |

### 1.4 Relationship to approved decisions

M0 does not silently rewrite approved decisions. Where it clarifies or narrows an approved decision, it records the conflict and the resolution in §12, and adds a cross-reference to the existing decision record. The approved requirement remains in force; the M0 decision is the implementation interpretation.

---

## 2. Decision summary

| ID | Decision | Final choice | Status | Blocks M9-A? |
|---|---|---|---|---|
| **D1** | Agent ownership and availability | User-owned Personal Agents only for the first release; Workspace Agents deferred | `FROZEN` | No |
| **D2** | Memory scope and isolation | Three scopes: `USER`, `USER_WORKSPACE`, `WORKSPACE`; v1 implements `USER` + `USER_WORKSPACE`; shared `WORKSPACE` memory deferred | `FROZEN` | No |
| **D3** | Agent activity and time tracking | `AgentRun`/`AgentStep`/`AgentToolCall`/`AgentApproval` are canonical; never human `ActivitySession`; linked `Activity`/`AuditEvent` | `FROZEN` | No |
| **D4** | Agent and Task relationship | No `TaskAssignment` for Agents; `AgentRun` references Task/Project; runAs user authority; contributions via canonical outputs | `FROZEN` | No |
| **D5** | Read-only first release | M9-B is read-only; drafts are not canonical; writes are M9-D approval-gated; autonomy out of scope | `FROZEN` | No |
| **D6** | Generated outputs and canonical integration | Agent draft → human approval → existing domain service → canonical record with provenance; no impersonation | `FROZEN` | No |
| **D7** | Skills architecture | Curated prompt-only ResearchFlow skills on Hermes; user-authored skills deferred because Hermes skills can execute Python; Workspace skills deferred | `FROZEN` (M0-R1 amended) | No |
| **D8** | Model provider and execution limits | Use Hermes' provider abstraction pointed at a ResearchFlow LLM proxy; bounded steps/tools/tokens/time; no model control of identity/auth | `FROZEN` (M0-R1 amended) | No |
| **D9** | Conversation and Workspace binding | One Personal Agent + one Workspace per conversation; one Hermes session per conversation; no silent movement; revalidate every run/tool; history ≠ memory | `FROZEN` (M0-R1 clarified) | No |
| **D10** | Hermes and external frameworks | **Adopt Hermes Agent v1.0.0 as the runtime foundation**; do not build a parallel ResearchFlow runtime; no other framework | `FROZEN` (M0-R1 supersedes M0 D10) | No |
| **D11** | Multi-Agent and autonomous execution | Defer multi-Agent, delegation, scheduled autonomy, unattended writes, browser/OS control, arbitrary HTTP and code execution | `DEFERRED` | No |

---

## 3. D1 — Agent ownership and availability

### 3.1 Final decision

The first release supports **user-owned Personal Agents only**.

- A Personal Agent belongs to a human `User`, not to a Workspace.
- The owner creates and configures it.
- Only the owner can invoke it in the first release.
- The owner may use it in any Workspace where the owner has an **active membership and sufficient permissions**.
- Every execution is bound to exactly one Workspace.
- The Agent cannot access another Workspace merely because its owner belongs to it.
- Another Workspace member cannot invoke, read, configure or share the owner's Personal Agent.
- Personal Agent configuration is private to the owner in the first release.
- Workspace-shared Agents are a later capability, modeled as a separate owner type, not as a Personal Agent with a Workspace foreign key.

### 3.2 Who creates and configures

- The owner creates the Personal Agent through Settings → Personal Agent, or the server creates a default identity lazily on first use.
- Configurable fields for v1: display name, short description, bounded instructions/persona, default response language, and whether the Agent may propose memory. Model selection is not a per-Agent field in v1 (see D8).
- Configuration is server-validated, bounded and sanitized. It never contains secrets.
- The Agent is not a Workspace member and has no `WorkspaceMembership` row.

### 3.3 Who can invoke

| Actor | Personal Agent (v1) | Workspace Agent (future) |
|---|---|---|
| Owner | Yes, in any Workspace with active membership | Yes, if role permits |
| Other Workspace member | No | Yes, if role permits |
| Workspace OWNER/ADMIN | No (no override) | Yes, management + use |
| Another user's Agent | No | No |
| Scheduled/service principal | No in v1 | Only with a human `runAsUserId` and active membership |

### 3.4 Ownership vs authorization

Ownership answers **who may configure and invoke**. Workspace authorization answers **what a run may access**. They are independent:

- Owning a Personal Agent does not grant access to any Workspace.
- Being an OWNER/ADMIN of a Workspace does not grant access to another user's Personal Agent.
- A run always carries a human `runAsUserId`; the Agent's configuration never grants authority.
- The runtime resolves the Workspace from the route/session and revalidates membership, role and resource access for every tool call.

### 3.5 Future Workspace Agents

A Workspace Agent is a distinct owner type:

- `ownerType = WORKSPACE`, `workspaceId` required, no personal owner.
- Created, edited and disabled by OWNER/ADMIN.
- Invocable by active members under a role policy.
- Conversations remain private to the invoking user unless explicitly shared later.
- Every run still has a human `runAsUserId`; a Workspace Agent does not get a service-account superpower.
- Scheduled runs, if ever allowed, execute as a designated human owner/creator with active membership and fail closed if that membership is inactive.

### 3.6 Alternatives considered

| Alternative | Why rejected |
|---|---|
| Workspace-owned Agents only | Loses personal continuity, preferences and private memory; conflicts with D-41's user-owned identity. |
| One global Agent shared by all users | Cross-user leakage; impossible to isolate memory, skills and conversations. |
| Personal Agent with a `workspaceId` ownership column | Conflates ownership with authorization; a personal Agent would appear Workspace-owned and could leak across Workspaces. |
| Allow other members to invoke a Personal Agent | Violates D-41 privacy; creates an impersonation/authorization surface. |

### 3.7 Consequences

- **Data ownership:** `Agent.ownerType = USER`, `ownerUserId` required, no `workspaceId` ownership column. Runs/conversations carry `workspaceId` as execution context.
- **Authorization:** every run/tool revalidates the owner's membership in the run Workspace.
- **UX:** Agent entry points are personal; Workspace sharing is explicitly absent in v1.
- **Extensibility:** the discriminated owner type leaves room for `WORKSPACE` and `SYSTEM` without migrating personal Agents.

### 3.8 Remaining uncertainty

- The exact Workspace Agent role matrix is deferred.
- Whether a Personal Agent can be "published" as a template is deferred.
- Neither blocks M9-A/M9-B.

**Blocking:** No.

---

## 4. D2 — Memory scope and isolation

### 4.1 The ambiguity being resolved

The approved D-43 describes two memory scopes:

1. **General personal memory** — User-owned, usable across that user's Workspaces.
2. **Workspace research memory** — described as "User + Workspace" and "isolated per Workspace".

That second scope is ambiguous. A row keyed by `(userId, workspaceId)` is **user-private memory within a Workspace**, not memory shared with other Workspace members. Calling it "Workspace memory" invites a security bug: a future reader may assume all Workspace members can read it, or that it is Workspace-owned.

M0 resolves the ambiguity with three explicit scopes.

### 4.2 Final decision

| Scope | Owner | Key | Who can read | Who can write | Use |
|---|---|---|---|---|---|
| `USER` | User | `userId` | That user only | That user; Agent proposal confirmed by user | Personal preferences, stable interests, interaction style; may be used in any of the user's Workspaces |
| `USER_WORKSPACE` | User | `(userId, workspaceId)` | That user only, while an active member of that Workspace | That user; Agent proposal confirmed by user | Private research context for one Workspace: hypotheses, decisions, unresolved questions, interpretations |
| `WORKSPACE` | Workspace | `workspaceId` | Active Workspace members per role/visibility policy | Authorized members / OWNER-ADMIN per policy; Agent proposal approved by an authorized human | Shared Workspace research memory: agreed decisions, shared context, durable team knowledge |

**V1 implements `USER` and `USER_WORKSPACE`.** Shared `WORKSPACE` memory is `DEFERRED` to a later sub-milestone (M9-C2) because it requires a shared-memory permission model, author attribution, approval and retention policy. It is defined now so the schema and security model do not have to be redesigned later.

### 4.3 What this means for D-43

D-43 remains in force in substance:

- general personal memory is User-scoped;
- research memory is isolated per Workspace;
- Workspace knowledge remains shared domain data, not memory;
- no automatic promotion or cross-Workspace synchronization.

M0 clarifies the naming:

- D-43's "Workspace research memory" is implemented as **`USER_WORKSPACE`**, not shared Workspace memory.
- Shared Workspace memory is a **new, distinct `WORKSPACE` scope**, deferred.
- The phrase "Workspace memory" must never be used to mean both.

This is a decision-record amendment, cross-referenced in `P0-product-decisions.md` §0E.10 and `ARCHITECTURAL_DECISIONS.md` ADR-049.

### 4.4 Creation and approval

- **User-stated preference:** the Agent may propose a `USER` or `USER_WORKSPACE` memory item; the user confirms it. The UI may offer "Remember this" with a preview.
- **Agent-derived memory:** always starts `PENDING_REVIEW`. It never becomes active silently.
- **Workspace-derived content:** may only be written to `USER_WORKSPACE` or `WORKSPACE`, never to `USER`, unless an explicit promotion record exists.
- **Shared `WORKSPACE` memory:** requires an authorized human approval (OWNER/ADMIN or the policy-defined role) and records the author, source run and approval.
- **No automatic memory creation from conversations.** The Agent may propose; it may not persist an active memory without confirmation.

### 4.5 Promotion

| From | To | Allowed? | Rule |
|---|---|---|---|
| `USER_WORKSPACE` | `USER` | Yes, explicit | User reviews the item; `AgentMemoryPromotion` records source, target, actor, timestamp, consent and content hash. |
| `WORKSPACE` | `USER` | No in v1 | Shared Workspace content cannot become personal memory without a broader consent/policy decision. |
| `USER` | `USER_WORKSPACE` | No automatic | The user may copy a personal preference into a Workspace context explicitly; it is a new item, not a promotion. |
| `USER_WORKSPACE` | `WORKSPACE` | No in v1 | Publishing private memory to the team requires an explicit shared-memory workflow, deferred. |

No bulk promotion, no background synchronization, no cross-Workspace union.

### 4.6 Provenance

Every memory row records:

- `scope`, `userId?`, `workspaceId?`, `createdById`;
- `kind` (`PREFERENCE`, `INTEREST`, `HYPOTHESIS`, `DECISION`, `FINDING`, `CONTEXT`, `INSTRUCTION`);
- `content` (bounded, sanitized);
- `source` (`USER_STATED`, `AGENT_DERIVED`, `PROMOTED`);
- `status` (`PENDING_REVIEW`, `ACTIVE`, `ARCHIVED`);
- `confidence` (only for `AGENT_DERIVED`);
- `provenance` JSON: `runId`, `resourceType`, `resourceId`, citation handle/quote if applicable;
- `contentHash`, `expiresAt?`, `lastUsedAt?`;
- timestamps.

Memory is context, not evidence. A memory item is never cited as a source for a research claim.

### 4.7 Retention and deletion

- The user can edit, archive or delete their `USER` and `USER_WORKSPACE` memory.
- `USER_WORKSPACE` memory becomes inaccessible when the user's membership in that Workspace is revoked; it is retained for a default 30-day grace period for export/recovery, then purged unless a legal/audit hold applies. This default is configurable and non-blocking.
- `WORKSPACE` shared memory is Workspace-owned; it survives a member leaving, but that member loses access.
- Promotion records are retained with the memory lifecycle for audit.
- Deleting a Workspace makes its `USER_WORKSPACE` and `WORKSPACE` memory unreachable; purge follows the Workspace deletion policy.
- Memory deletion is an audited action.

### 4.8 Confidential information

- Memory content is bounded (recommended 2,000 characters) and sanitized.
- No credentials, API keys, storage keys, private keys, raw document dumps or another user's data.
- `USER` memory must not contain Workspace-derived confidential content unless explicitly promoted.
- `USER_WORKSPACE` memory is private to the user; it may contain Workspace-derived content but remains inaccessible to other members.
- `WORKSPACE` shared memory must follow the Workspace's visibility and retention policy.

### 4.9 Retrieval for V1

PostgreSQL only:

- pinned/instruction items first;
- full-text search over `content`;
- recency and kind filters;
- scope filters before any ranking;
- bounded token budget (recommended 20 items / 2,000 tokens);
- dedupe by `contentHash`;
- label each item with scope/source/age.

No Qdrant memory indexing in v1. If semantic memory is later justified, use a separate Qdrant collection with mandatory `userId`/`workspaceId` filters; never mix memory points with document points.

### 4.10 Alternatives considered

| Alternative | Why rejected |
|---|---|
| Two scopes only (D-43 literal) | Ambiguous; conflates private-within-Workspace and shared-Workspace memory; invites leakage. |
| Treat all `(userId, workspaceId)` memory as shared | Cross-user leak; violates D-47. |
| Put memory in Qdrant first | Memory must be editable/auditable/canonical; Qdrant is derived and cannot be the source of truth. |
| Automatic memory extraction from every conversation | Memory pollution, privacy risk, no consent. |
| Global personal memory for all research context | Cross-Workspace leakage. |

### 4.11 Consequences

- **Data ownership:** three explicit scopes with CHECK constraints; `WORKSPACE` memory has no personal owner.
- **Authorization:** reads filter `userId` and/or `workspaceId` before ranking; no union across Workspaces.
- **UX:** personal memory settings and a separate Workspace memory surface later; users can review/delete.
- **Extensibility:** shared memory can be added without reinterpreting existing rows.

### 4.12 Remaining uncertainty

- Exact retention period for revoked `USER_WORKSPACE` memory (default 30 days recommended).
- Shared `WORKSPACE` memory permission matrix (deferred).
- Encryption-at-rest policy beyond the database/provider baseline (deferred; not blocking).

**Blocking:** No.

---

## 5. D3 — Agent activity and time tracking

### 5.1 Final decision

Agent execution has its own canonical operational history:

- `AgentRun`
- `AgentStep`
- `AgentToolCall`
- `AgentApproval`
- `AgentArtifact` (proposed output/draft)

**Agent execution is never represented as a human `ActivitySession`.** M8's Activity Journal tracks human work time; Agent execution must not inflate human tracked, confirmed or reported time.

Agent activity remains visible through:

- the Agent run timeline (primary);
- linked `Activity` events for workspace-visible milestones, labeled as Agent events;
- linked `AuditEvent` rows for security-relevant actions and domain writes.

### 5.2 Why not reuse `ActivitySession`

`ActivitySession` is a timer/manual work record with human semantics:

- one active timer per human actor;
- tracked vs confirmed time;
- human review and correction;
- human reports and CSV export;
- `ActivityActorType.AGENT` is a forward-compatible discriminator, but the service writes `HUMAN` only.

Writing Agent runs into `ActivitySession` would:

- pollute human time reports;
- confuse tracked/confirmed time with execution duration;
- require Agent-specific timer semantics that do not exist;
- make "confirmed time" meaningless for an Agent.

### 5.3 What users can inspect

| Surface | Contents |
|---|---|
| Conversation | User/assistant messages, citations, current run status |
| Run timeline | Steps, tool calls, approvals, errors, duration, token usage |
| Tool call detail | Tool name, target resource ids, authorization outcome, latency, bounded output preview |
| Outputs | Final answer, citations, drafts/artifacts |
| Failures | Safe error code/message, retry/cancel actions, partial-result state |
| Approvals | Proposed action, preview/diff, approver, decision, timestamp |
| Usage | Step count, tool-call count, prompt/completion tokens, optional cost estimate |

Do **not** expose private chain-of-thought. Show observable plans, tool calls, evidence and results.

### 5.4 Execution duration vs human time

- `AgentRun` records its own `startedAt`/`finishedAt`, step durations and tool latency.
- This is operational telemetry, not human work time.
- If the product later wants "Agent time", add a separate Agent report or `AgentWorkSession`; never mix it with `ActivitySession.confirmedSeconds`.

### 5.5 Activity and audit linkage

Recommended new event types (implementation in M9-A/M9-D):

- `ActivityType`: `AGENT_RUN_STARTED`, `AGENT_RUN_COMPLETED`, `AGENT_RUN_FAILED`, `AGENT_ARTIFACT_PROPOSED`, `AGENT_ARTIFACT_APPROVED`.
- `AuditAction`: `AGENT_RUN_STARTED`, `AGENT_TOOL_INVOKED`, `AGENT_WRITE_APPROVED`, `AGENT_WRITE_EXECUTED`, `AGENT_RUN_CANCELLED`, `AGENT_RUN_FAILED`.

Metadata is ids/flags only; no prompts, document text or secrets. The member feed must label Agent events distinctly.

### 5.6 Alternatives considered

| Alternative | Why rejected |
|---|---|
| Reuse `ActivitySession` with `actorType=AGENT` | Mixes human time and Agent execution; breaks M8 semantics. |
| No activity visibility outside the run page | Hides Agent work from the Workspace; poor collaboration. |
| Store only logs, no canonical run records | No recovery, audit or replay. |
| Store full chain-of-thought | Privacy, noise, prompt-injection risk, no product value. |

### 5.7 Consequences

- **Data ownership:** Agent execution records are User/Workspace-scoped; `AgentRun.userId` is the runAs human; `workspaceId` is the execution context.
- **Authorization:** run visibility follows the conversation owner; workspace audit may expose sanitized run metadata to OWNER/ADMIN per policy.
- **UX:** a run timeline separate from the Activity Journal; Agent events labeled in the feed.
- **Extensibility:** Agent time can be added as a separate dimension later.

### 5.8 Remaining uncertainty

- Whether OWNER/ADMIN can inspect another member's Agent run metadata for Workspace audit (recommended: sanitized metadata only, no conversation content).
- Exact Activity/Audit event names.

**Blocking:** No.

---

## 6. D4 — Agent and Task relationship

### 6.1 Final decision

- Do **not** assign Agents through `TaskAssignment`.
- `TaskAssignment` remains a human membership assignment (`assigneeMembershipId` → `WorkspaceMembership`).
- A human user initiates an Agent run in a Task context.
- `AgentRun` may reference `workspaceId`, `projectId`, `taskId` and relevant research resources.
- The Agent acts under the initiating user's authority.
- Autonomous Task assignment and Agent participation are deferred.

### 6.2 Correct relationship

```text
ResearchTask (canonical)
  ├─ TaskAssignment (human members only)
  ├─ TaskDeliverable (canonical output)
  ├─ Discussion (canonical discussion)
  └─ AgentRun (execution about the task)
       ├─ AgentConversation (optional task-scoped conversation)
       ├─ AgentArtifact (proposed deliverable/discussion/report)
       └─ AgentApproval (human decision)
```

An `AgentRun` is **about** a Task; it is not the Task and not an assignee. A Task can have many runs from different users. A run can reference a Project without a Task.

### 6.3 Agent contributions

- M9-B: read-only task/project context.
- M9-D: the Agent may propose a `TaskDeliverable`, `Discussion`, `ReadingReport` or `ResearchFinding`; a human approves; the existing domain service writes it.
- The canonical record preserves `createdByAgentRunId`/`authorType` where added, and the human approver.
- The Agent never appears as a human assignee or author without explicit attribution.

### 6.4 Why not a new task model

`ResearchTask`, `TaskAssignment`, `TaskDeliverable`, `Discussion` and `ActivitySession` already cover the human workflow. A parallel `AgentTask` would duplicate lifecycle, authorization and reporting. If a future product need requires Agent assignment, add a separate `AgentTaskParticipation` table with explicit semantics; do not overload the human model.

### 6.5 Alternatives considered

| Alternative | Why rejected |
|---|---|
| Add Agents to `TaskAssignment` | Corrupts human membership semantics; `assigneeMembershipId` is required for active assignment. |
| Create `AgentTask` now | Duplicates `ResearchTask`; no demonstrated need. |
| Let the Agent create tasks autonomously | Out of scope; requires approval and a product decision. |
| Treat a conversation as the Task | Loses canonical Task lifecycle and reporting. |

### 6.6 Consequences

- **Data ownership:** `AgentRun.taskId` is a nullable reference, validated in the same Workspace; no new task model.
- **Authorization:** Task/project access is checked at run start and every tool call; the run cannot broaden it.
- **UX:** "Ask Agent about this Task" starts a task-scoped conversation; outputs appear in Task history after approval.
- **Extensibility:** Agent assignment can be added later without changing the human model.

### 6.7 Remaining uncertainty

- Whether a Task page shows Agent runs to all members or only the initiator (recommended: initiator; sanitized aggregate for others later).
- Whether Agent contributions count toward Task progress (recommended: no, until approved canonical outputs exist).

**Blocking:** No.

---

## 7. D5 — Read-only first release vs write-capable Agent

### 7.1 Final decision

The first meaningful Agent release (**M9-B**) is a **cited, Workspace-grounded, read-only Research Copilot**.

It can:

- understand the user's research request;
- inspect authorized Workspace context;
- search papers and topics;
- retrieve relevant document passages;
- use existing hybrid retrieval and citations;
- inspect relevant Tasks and Projects within permission boundaries;
- produce cited answers and structured research summaries;
- maintain persistent execution traces.

It must not perform domain writes.

### 7.2 Capability boundary

| Layer | Allowed in M9-B | Definition |
|---|---|---|
| Read-only research tools | Yes | Retrieval, chunk/section reads, topic/project/task reads, activity summaries. No persistent domain mutation. |
| Draft generation | Yes, in Agent-owned space | The Agent can write an answer, summary, outline or proposed report text in its message/artifact. It is not canonical. |
| Approval-gated domain writes | No (M9-D) | Creating/updating deliverables, reports, findings, discussions, tasks, annotations, memory (except user-confirmed memory later). Requires approval. |
| Autonomous operations | No (deferred) | Scheduled/unattended writes, task execution, browser/OS control, arbitrary HTTP, code execution. |

### 7.3 Why this separation

- It proves retrieval, citations, tenancy and run recovery before write risk.
- It avoids prompt-injection-to-write escalation.
- It gives users a useful product immediately.
- It creates the approval primitive and canonical-output link in a later milestone without blocking the read-only value.

### 7.4 What "read-only" means precisely

- No `INSERT`/`UPDATE`/`DELETE` to canonical research tables.
- No changes to Tasks, Projects, Papers, Topics, Reports, Findings, Deliverables, Discussions, Annotations, ActivitySession.
- The only writes are Agent operational records: conversations, messages, runs, steps, tool calls, events, and (later) memory proposals.
- Tool calls are reads; the retrieval service may create no canonical rows.
- The Agent cannot publish, share, archive, delete, assign or change visibility.

### 7.5 Alternatives considered

| Alternative | Why rejected |
|---|---|
| Write-capable first release | Too much risk before the approval primitive and citation validation are proven. |
| Read-only forever | The product needs task collaboration; writes are planned for M9-D. |
| Let the Agent write drafts directly to canonical tables with a flag | Pollutes canonical data; no human approval; violates D-47. |
| Autonomous research agent first | No product need, high security/cost risk. |

### 7.6 Consequences

- **UX:** M9-B shows "Read-only" clearly; no approve/write buttons.
- **Security:** no write tools in the allowlist; injection cannot cause a canonical mutation.
- **Roadmap:** M9-D is a separate, security-reviewed milestone.
- **Extensibility:** the tool contract and approval schema are defined in M9-A so M9-D can add writes without redesign.

### 7.7 Remaining uncertainty

- Whether M9-B should include a "Save as note" action that creates a draft outside canonical tables (recommended: no canonical write; copy/download only).
- Whether M9-B can generate a structured summary as a downloadable file (recommended: yes, not canonical).

**Blocking:** No.

---

## 8. D6 — Generated outputs and canonical domain integration

### 8.1 Final decision

Agent-generated content enters canonical domains through a controlled pipeline:

```text
Agent generates output with provenance
  → AgentArtifact (PROPOSED, Agent-owned draft)
  → human reviews preview/diff
  → AgentApproval (APPROVED)
  → authorized domain service creates the canonical record
  → canonical record preserves Agent origin + human approval provenance
  → AuditEvent / Activity event
```

The Agent never impersonates a human author.

### 8.2 Canonical mapping

| Agent output | Canonical entity | Write milestone | Provenance |
|---|---|---|---|
| Answer / summary | `AgentMessage` + citations | M9-B | Run/step/citation handles |
| Task deliverable draft | `TaskDeliverable` (`TEXT`, `PAPER`, `ANNOTATION`, `TOPIC`) | M9-D | `createdByAgentRunId` + approver |
| Reading report draft | `ReadingReport` | M9-D | `createdByAgentRunId` + approver; add provenance if needed |
| Research finding draft | `ResearchFinding` | M9-D | `provenance = AI_ASSISTED` + `createdByAgentRunId` |
| Discussion post draft | `Discussion` | M9-D | `createdByAgentRunId` + explicit "Agent on behalf of X" attribution |
| Memory proposal | `AgentMemory` (`PENDING_REVIEW`) | M9-C | `sourceRunId` + user approval |
| Annotation / task / project creation | Existing domain service | Deferred | Approval + provenance |

### 8.3 Attribution rules

- Never set `authorId` to the Agent; there is no Agent user row.
- The canonical record's human author/creator is the approving `runAsUserId`, or the Agent is shown as the origin with the human approver.
- Add a nullable `createdByAgentRunId` to canonical tables that the Agent can create, plus an `authorType`/`origin` discriminator where the UI displays authorship.
- The UI must show "Agent (on behalf of X)" or "AI-assisted draft approved by X".
- The Agent cannot publish, share, archive, delete or change visibility without the human's existing authority and an approval.

### 8.4 Lifecycle

`AgentArtifact.status`:

```text
PROPOSED → APPROVED → EXECUTED
        ↘ REJECTED
        ↘ FAILED
        ↘ EXPIRED
```

- `PROPOSED`: preview available; no canonical row.
- `APPROVED`: approval bound to payload hash; execution pending.
- `EXECUTED`: canonical row created; `canonicalType`/`canonicalId` set.
- `REJECTED`: no canonical row; reason recorded.
- `FAILED`: domain service rejected; safe error recorded; no partial canonical row (transactional).
- `EXPIRED`: approval TTL elapsed.

### 8.5 Why not parallel Agent models

`ReadingReport`, `ResearchFinding`, `TaskDeliverable`, `Discussion` and `Activity` already model the product. Creating `AgentReport`, `AgentFinding` or `AgentDeliverable` would duplicate visibility, lifecycle, search, reporting and authorization. Use the existing models plus an `AgentArtifact` link and a nullable origin column.

### 8.6 Alternatives considered

| Alternative | Why rejected |
|---|---|
| Agent writes directly with `AI_ASSISTED` flag | No human review; violates D-47; bypasses approval. |
| Parallel Agent-only tables | Duplicates canonical models; fragments search/reporting. |
| Agent posts as the human author | Impersonation; untraceable. |
| Agent creates drafts only in its own UI | Not integrated with research workflow; no canonical value. |

### 8.7 Consequences

- **Data ownership:** canonical rows remain domain-owned; `AgentArtifact` is the link.
- **Authorization:** domain service re-checks the human's permissions at execution; approval does not freeze authorization.
- **UX:** approval panel with preview/diff; Task/Project history shows approved Agent contributions.
- **Extensibility:** new output types add an `AgentArtifact.kind` and a domain-service mapping; no new parallel model.

### 8.8 Remaining uncertainty

- Exact `authorType`/`origin` column shape per domain table.
- Whether `ReadingReport` needs a native provenance enum (recommended: add in M9-D if used).
- Whether a rejected draft is retained for audit (recommended: yes, `AgentArtifact` retained).

**Blocking:** No.

---

## 9. D7 — Skills architecture

### 9.1 Final decision

A **Tool** is a typed, server-executed capability. A **Skill** is a reusable playbook: instructions, context requirements, allowed tool references, output schema and execution constraints.

- Built-in skills are versioned in code.
- User-owned custom skills are **deferred in v1**; the long-term model uses versioned database prompt records (no code execution).
- Workspace-owned custom skills are deferred to M9-C2.
- Skills cannot grant permissions or expand the runtime tool allowlist.
- Skills cannot execute arbitrary code.
- No skill marketplace or cross-Workspace sharing in the first release.

> **M0-R1 amendment (2026-12-11).** Hermes skills are filesystem playbooks that may include `scripts/` and, per Hermes’ security policy, “execute arbitrary Python at import time” (`SECURITY.md:153`). V1 therefore does **not** accept user-authored Hermes skills. It ships only **curated, reviewed, prompt-only ResearchFlow skills** in the pinned Hermes image. A later user-authored skill feature must be a ResearchFlow prompt-template record injected into the run’s instructions, not a Hermes skill directory, and requires a separate security review. Workspace skills remain deferred. The rest of this section describes the long-term model; the v1 restriction is authoritative.

### 9.2 Ownership and visibility

| Owner type | Who can create/edit | Who can use | Visibility |
|---|---|---|---|
| `SYSTEM` (curated ResearchFlow) | Engineering | All users if tools are authorized | Read-only catalog |
| `USER` (deferred in v1) | The owner | The owner only | Private |
| `WORKSPACE` (deferred) | OWNER/ADMIN | Active members per role | Workspace |

### 9.3 Versioning and activation

- `AgentSkill` is the identity; `AgentSkillVersion` is immutable content.
- A skill has one `activeVersionId`; activating a version is explicit.
- Editing creates a new version; it does not mutate a version used by a past run.
- Runs record `skillId` and `skillVersionId` for traceability.
- Archiving a skill hides it from discovery but preserves history.

### 9.4 Validation

A skill version is valid only if:

- `instructions` are bounded and sanitized;
- `allowedTools` is a subset of the runtime's registered tools;
- every allowed tool is permitted for the skill's owner/Workspace at execution time;
- `contextPolicy` references only supported context types;
- `inputSchema`/`outputSchema` are valid JSON schemas;
- no secrets, credentials or executable code are present.

Invalid skills cannot be activated.

### 9.5 Tool compatibility and conflict resolution

- The runtime computes the intersection of the skill's `allowedTools`, the run's tool allowlist and the user's authorization. The intersection is the effective set.
- A skill cannot add a tool. If the intersection is empty, the skill cannot run.
- If two skills are selected, their instructions are composed only if the user explicitly selects both; otherwise the runtime uses one active skill. No silent merge.
- Conflicting output schemas are rejected; the user chooses one skill.
- Built-in skills take precedence only when explicitly selected or when the Agent chooses from the catalog; there is no hidden override.

### 9.6 Can users create/edit custom skills in the first release?

**M0-R1:** No. V1 ships curated, prompt-only ResearchFlow skills in the Hermes image. Users cannot create, edit or install Hermes skills. Hermes skills may execute Python at import time; user-authored skills are code execution and are deferred. If user-authored skills are later required, implement them as ResearchFlow prompt templates injected into the run, not as Hermes skill directories, and require a security review. Workspace skills remain M9-C2 and deferred.

### 9.7 Alternatives considered

| Alternative | Why rejected |
|---|---|
| Skills as executable plugins/code | Sandboxing, supply chain and security risk; no need in v1. |
| Skills as files only | Harder to version, authorize and audit in a multi-tenant DB. |
| Skills as tools | Conflates instructions with capabilities; breaks the allowlist model. |
| Workspace-shared skills now | Conflicts with D-42 privacy; needs a sharing policy. |
| Skill marketplace | Out of scope; no product need. |

### 9.8 Consequences

- **Data ownership:** user-owned skill rows; built-ins in code; workspace skills later.
- **Authorization:** skill ownership checked on read/write/execute; tool calls re-authorize.
- **UX:** skill library, enable/disable, version history, run badge.
- **Extensibility:** workspace skills and a future sandbox can be added without changing the tool contract.

### 9.9 Remaining uncertainty

- Whether users can import/export skills in v1 (recommended: no).
- Whether a skill can require a specific context type (recommended: yes, as a validation constraint).
- Exact conflict UI.

**Blocking:** No.

---

## 10. D8 — Model provider and execution limits

### 10.1 Final decision

- Reuse the existing provider infrastructure (`LlmConfig`, `llm.ts`, `llm-key-store.ts`, `safe-fetch-url.ts`).
- Use Hermes' provider abstraction behind the ResearchFlow LLM Proxy; do not fork the transport or duplicate provider configuration.
- Keep the runtime independent of a model vendor.
- Do not select a new language or embedding model in M0.
- The model cannot control identity, Workspace, role, authorization, tool allowlist or approval.
- Enforce bounded iterations, tool-call limits, timeouts, output limits, cancellation and retry policies server-side.

> **M0-R1 amendment (2026-12-11).** Hermes owns provider transport. ResearchFlow exposes an **OpenAI-compatible LLM proxy** that resolves the Workspace `LlmConfig`, decrypts the provider key, forwards the request, streams the response and records usage/budget. Hermes is configured with a custom `ProviderProfile` pointing at the proxy and holds only a scoped proxy token. Hermes never holds a workspace provider key. Hermes fallback providers are disabled; the proxy owns fallback policy. The limits in §10.2 remain ResearchFlow budgets and must be enforced by the proxy/Tool Gateway and by Hermes configuration where applicable.

### 10.2 Minimum execution limits (v1 defaults)

| Limit | Default | Notes |
|---|---|---|
| `maxSteps` | 12 | Includes planning, tool calls and final answer steps |
| `maxToolCalls` | 8 | Per run |
| `maxPromptTokens` | 32,000 | Context + history + tool results |
| `maxOutputTokens` | 8,000 | Final answer / structured output |
| `maxToolResultBytes` | 64 KB | Per tool call; truncate with explicit flag |
| `maxInputBytes` | 256 KB | User message + context references |
| `maxRunWallMs` | 120,000 interactive / 600,000 worker | Hard timeout |
| `maxConcurrentRunsPerUser` | 2 | Queue/deny beyond |
| `maxConcurrentRunsPerWorkspace` | 8 | Operational fairness |
| Provider retries | Existing 3-attempt policy | 429/5xx only; not network timeouts |
| Tool retries | 2 for idempotent reads | No automatic write retry |
| Cost cap | Track usage; hard USD cap configurable | No invented provider pricing in v1 |

These are configuration defaults, not product promises. They may be tuned per environment without a new architecture decision.

### 10.3 Configuration boundaries

- `LlmConfig` remains the Workspace-level provider configuration.
- The Agent may have a `defaultModel` field later, but v1 uses the Workspace config; no per-user model policy is invented.
- Local/self-hosted model transport remains a separate policy (`D-46`); do not weaken the existing embedding SSRF rules.
- Provider credentials stay server-side; never in prompts, memory, logs or client responses.

### 10.4 Cancellation and retry

- Cancellation sets `AgentRun.status = CANCELLED`; the runtime checks between steps and aborts the provider fetch.
- Provider retries are bounded and only for transient statuses.
- A run-level retry creates a new run (`retryOfRunId`), not a mutation of the failed run.
- Write tools are never automatically retried; uncertain writes require reconciliation/approval.

### 10.5 Alternatives considered

| Alternative | Why rejected |
|---|---|
| New provider SDK/framework | Duplicates the existing client; supply-chain/version risk. |
| Per-user model selection now | D-46 policy is unresolved; no product need. |
| No hard limits | Runaway cost/loops; unsafe. |
| Model-controlled tool budgets | The model cannot be trusted with resource limits. |

### 10.6 Consequences

- **Data ownership:** usage is recorded on `AgentRun`/`AgentStep`; no provider secrets.
- **Authorization:** model output is untrusted; limits are server-enforced.
- **UX:** clear budget/limit errors; retry/cancel.
- **Extensibility:** provider adapters can be added behind the port; model policy can change without domain changes.

### 10.7 Remaining uncertainty

- Exact token budgets per model/provider.
- Hard USD cost caps once pricing configuration exists.
- Local model transport policy (D-46).

**Blocking:** No.

---

## 11. D9 — Conversation and Workspace binding

### 11.1 Final decision

- Every Agent conversation belongs to one Personal Agent and one Workspace.
- A conversation cannot silently move between Workspaces.
- Starting a conversation in another Workspace creates a separate conversation context.
- Workspace authorization is revalidated for every run and tool execution.
- Conversation history is not automatically memory.

> **M0-R1 clarification (2026-12-11).** The conversation maps to exactly one Hermes session (`AgentConversation.hermesSessionId`). The ResearchFlow conversation id is used as the Hermes `session_id` for API-created sessions. Each run maps to a Hermes run id (`AgentRun.hermesRunId`). Switching Workspace creates a new conversation and a new Hermes session; it never rebinds the existing session. The ResearchFlow Tool Gateway resolves the Hermes session id to the run and enforces the Workspace boundary on every call.

### 11.2 Ownership and visibility

- `AgentConversation.agentId` + `userId` + `workspaceId`.
- The conversation is private to the owner in v1.
- Optional `projectId`, `taskId`, `paperId`, `topicId` are context references, validated in the same Workspace.
- Other Workspace members cannot read the conversation in v1.
- OWNER/ADMIN do not get an override on a personal conversation.

### 11.3 Retention and membership revocation

- Conversation and messages are retained per the user's retention setting; the user can delete their conversation.
- When the user loses Workspace membership:
  - the conversation becomes inaccessible;
  - queued/running runs cannot resume;
  - the data is retained for a default 30-day grace period, then purged unless a legal/audit hold applies;
  - Workspace-derived content retention follows the Workspace deletion policy.
- Deleting a conversation soft-deletes it; hard deletion follows the retention job.
- Audit-linked run metadata may be retained longer in sanitized form.

### 11.4 Why workspace-bound

- Simplest way to satisfy D-47 session isolation.
- Avoids cross-Workspace context mixing in one history.
- Makes context chips and citations unambiguous.
- Cross-Workspace conversation display is deferred until D-44 defines a policy.

### 11.5 Alternatives considered

| Alternative | Why rejected |
|---|---|
| One conversation across Workspaces | Cross-Workspace leakage; ambiguous context; D-44 unresolved. |
| Conversation owned by Workspace | Conflicts with personal Agent ownership; sharing/visibility complexity. |
| No persistence | No refresh/recovery, no run history. |
| Conversation history = memory | Violates memory review/promotion rules. |

### 11.6 Consequences

- **Data ownership:** conversation is user-owned, Workspace-tagged.
- **Authorization:** every run/tool checks active membership; revocation stops execution.
- **UX:** switching Workspace starts/returns to a separate conversation list.
- **Extensibility:** cross-Workspace display can be added later with explicit policy.

### 11.7 Remaining uncertainty

- Exact retention period after revocation.
- Whether a user can export a conversation before deletion.
- Whether shared Workspace conversations are ever allowed.

**Blocking:** No.

---

## 12. D10 — Hermes and external Agent frameworks

> **M0-R1 supersedes the original D10.** The original M0 decision (build a ResearchFlow-owned bounded runtime; defer Hermes) is superseded by the decision below. The implementation baseline is now Hermes.

### 12.1 Final decision (M0-R1)

- Adopt **Hermes Agent v1.0.0** (Nous Research, MIT, commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`) as the Agent foundation.
- Do **not** build a parallel Agent runtime. Hermes owns the loop, provider transport, tool orchestration, session runtime, streaming, cancellation, retries and recovery.
- Run Hermes as a **separately deployed, per-user isolated runtime** (Option C in `HERMES-INTEGRATION-ARCHITECTURE.md`). Do not embed it in Next.js and do not share it across users as a security boundary.
- ResearchFlow owns identity, Workspace authorization, domain tools, canonical persistence, approvals, audit and UI.
- Use only the published Hermes plugin/provider/memory/API seams; do **not** fork or modify Hermes source.
- No other Agent framework (LangGraph, LlamaIndex, OpenAI Agents SDK, Vercel AI SDK, etc.) is introduced.

### 12.2 Relationship to D-39/ADR-033/D-40

D-39/ADR-033 approved using Hermes as the basis and excluding its product surfaces. M0-R1 changes the implementation method from “extract/adapt Agent Core components” to “adopt the Hermes runtime as a separately deployed service behind a ResearchFlow integration layer.”

- D-39’s product-surface exclusions remain in force.
- D-40 is **resolved for v1** by `audits/M0-R1-HERMES-ASSESSMENT.md`: MIT license, source-level component decisions, security implications, licensing/attribution and upgrade strategy.
- The Hermes adapter boundary is retained: ResearchFlow code depends on the ResearchFlow Tool Gateway/LLM Proxy/event contract, not on Hermes internals.
- If Hermes later proves unsuitable, the integration layer can be re-pointed to another runtime without changing the domain model, tools, memory or security contract.

### 12.3 Non-negotiable conditions

1. Hermes is pinned to the exact commit and built into a ResearchFlow image.
2. One Hermes sandbox per user; profiles are not treated as tenants.
3. Only ResearchFlow tools are enabled; terminal, file, browser, web, code execution, delegation, cron, MCP, computer-use, kanban and third-party plugins are disabled.
4. Hermes receives no ResearchFlow DB credentials, workspace provider keys or user tokens.
5. Built-in memory is disabled; ResearchFlow provides memory through a `MemoryProvider`.
6. User-authored Hermes skills are not supported in v1; only curated prompt-only skills.
7. Domain writes are approval-gated by ResearchFlow, not by Hermes’ shell approval.
8. PostgreSQL remains canonical; Hermes SQLite is runtime-local and mirrored.
9. MIT notices and the no-OAuth-client-reuse notice are preserved.
10. Upgrades are pinned, contract-tested and rolled back by image tag; no long-lived fork.

### 12.4 Alternatives considered

| Alternative | Why rejected |
|---|---|
| Build a ResearchFlow-owned runtime (original M0 D10) | Duplicates a mature loop/tool/session stack; the hard parts are ResearchFlow-owned anyway; M0-R1 corrects this. |
| Embed Hermes in Next.js | Python/Node mismatch; couples releases; weak sandbox boundary. |
| One shared Hermes service for all users | Hermes is single-tenant; profiles are not tenants; cross-user leakage risk. |
| Long-lived Hermes fork | Maintenance/security/upgrade burden; licensing complexity; unnecessary. |
| Another Agent framework | Duplicates Hermes; new supply chain; no demonstrated advantage. |
| No runtime | No Agent product. |

### 12.5 Consequences

- **Data ownership:** PostgreSQL canonical; Hermes SQLite runtime-local; event/message mirror.
- **Authorization:** ResearchFlow Tool Gateway authorizes every call; Hermes never grants domain permissions.
- **UX:** ResearchFlow UI is the only user surface; Hermes product surfaces remain excluded.
- **Operations:** per-user sandbox lifecycle, image pinning, upgrade contract tests.
- **Extensibility:** Hermes can be upgraded behind the integration contract; another runtime can replace it later.

### 12.6 Remaining uncertainty

- Exact sandbox orchestrator and cost model.
- Exact Hermes v1.0.0 config keys for every disabled toolset (validate in M9-A).
- Whether user-authored skills can ever be supported safely (deferred; likely a ResearchFlow prompt-template mechanism, not Hermes skills).
- Upstream plugin-API stability across releases.

**Blocking:** No. The architecture is implementation-ready; the remaining items are M9-A spike/operational details.

---

## 13. D11 — Multi-Agent and autonomous execution

### 13.1 Final decision

Defer:

- multi-Agent orchestration;
- Agent-to-Agent delegation/handoff;
- autonomous scheduled research;
- autonomous Task execution;
- unattended domain writes;
- browser and operating-system control;
- arbitrary HTTP tools;
- arbitrary code execution.

The first implementation is a reliable single-Agent research collaborator with human-initiated runs.

### 13.2 Conditions to revisit

Revisit only when:

1. The single-Agent runtime meets reliability, security and cost targets.
2. A concrete product use case requires multi-Agent collaboration.
3. A handoff/context-isolation design exists and is security-reviewed.
4. A human-visible budget/approval model exists for autonomous work.
5. The audit/trace model can represent parent/child runs without ambiguity.
6. The product owner approves the scope.

### 13.3 Alternatives considered

| Alternative | Why deferred |
|---|---|
| Multi-Agent now | Complexity, cost, security, no demonstrated need. |
| Autonomous scheduled research now | No approval model; high risk of incorrect/unattended writes. |
| Browser/OS control | Out of product scope; security/privacy risk. |
| Arbitrary HTTP/code tools | SSRF/sandbox/supply-chain risk; not needed for research copilot. |

### 13.4 Consequences

- **UX:** one Agent, one conversation, human-initiated.
- **Security:** smaller attack surface.
- **Extensibility:** `AgentRun.parentRunId`/handoff fields can be added later.

### 13.5 Remaining uncertainty

- Whether multi-Agent is a first-year product requirement.
- Whether scheduled read-only research summaries are acceptable before write autonomy.

**Blocking:** No.

---

## 14. Conflict resolution register

| # | Conflict | Resolution | Status |
|---|---|---|---|
| C1 | D-41 says user-owned Agent; product may want Workspace Agents | Personal Agents first; Workspace Agents are a distinct later owner type; no personal `workspaceId` ownership column | `CONFLICT RESOLVED`; D-41 preserved |
| C2 | D-43 calls `(userId, workspaceId)` memory "Workspace research memory" | Rename to `USER_WORKSPACE`; add separate shared `WORKSPACE` scope (deferred); D-43 substance preserved | `CONFLICT RESOLVED`; P0 §0E.10 amendment |
| C3 | D-39/ADR-033 approve Hermes direction; M0 D10 deferred it; M0-R1 adopts it | Hermes Agent v1.0.0 is the runtime foundation, deployed as an isolated per-user service behind the ResearchFlow Tool Gateway/LLM Proxy; no parallel runtime | `CONFLICT RESOLVED`; ADR-047 superseded by ADR-052 |
| C4 | ADR-014/D-44 allow cross-Workspace sessions; D-47 requires boundaries | V1 conversations are Workspace-bound; cross-Workspace display deferred | `CONFLICT RESOLVED`; D-44 narrowed for v1 |
| C5 | `DATA_MODEL.md` §12 uses `AgentSession`; implementation needs conversation + run + step | Final names: `AgentConversation`, `AgentMessage`, `AgentRun`, `AgentStep`, `AgentToolCall`, `AgentApproval`, `AgentArtifact`, `AgentRunEvent` | `CONFLICT RESOLVED`; DATA_MODEL §12 note |
| C6 | `AI_RAG_ARCHITECTURE.md` header says no Phase 3 retrieval implementation; code has retrieval v2/M6 | Actual code governs; the doc header is stale; M0 references `retrieval-v2` as implemented | `CONFLICT RESOLVED`; AI_RAG §9 note |
| C7 | `ActivityActorType.AGENT` exists; service writes HUMAN; Agent execution needs history | Agent execution uses `AgentRun`; `ActivitySession` remains human; no Agent timer in v1 | `CONFLICT RESOLVED`; ADR-050 |
| C8 | `PaperChatMessage` exists; Agent needs conversations | `PaperChatMessage` remains legacy paper chat; new `AgentConversation`/`AgentMessage`; no replacement in M0 | `CONFLICT RESOLVED`; AI_RAG §9 note |
| C9 | D-33 hierarchy approved; code has blocks/chunks, no `DocumentElement` tree | M9-B uses canonical chunks/blocks/sectionPath/citations; full hierarchy is a later enhancement; no false claim of hierarchy | `CONFLICT RESOLVED`; audit finding |
| C10 | Phase 9 Workspace AI vs Agent Runtime | Phase 9 remains the Workspace AI product surface; Agent Runtime is the platform; M10 integrates; no duplicate implementation | `CONFLICT RESOLVED`; roadmap |
| C11 | D-44/D-45/D-46/D-47 open policies | M0 resolves the v1 policies in `AGENT-SECURITY-CONTRACT.md`; cost/local-model details remain non-blocking | `CONFLICT RESOLVED` for v1; some `DEFERRED` |
| C12 | D-42 private Skills vs Workspace skills | Curated prompt-only skills in v1; user-authored and Workspace skills deferred; no sharing | `CONFLICT RESOLVED`; D-42 amended |
| C13 | D-40 Hermes licensing/security unresolved | M0-R1 resolves D-40 for v1: MIT, pinned v1.0.0, per-user sandbox, no secrets, no dangerous tools, no fork | `RESOLVED` for v1; upgrade strategy ongoing |
| C14 | M8 human time vs Agent execution | Separate records; no Agent time in human reports; optional Agent report later | `CONFLICT RESOLVED`; ADR-050 |
| C15 | Hermes is single-tenant; ResearchFlow is multi-tenant | One Hermes sandbox per user; profiles are not treated as tenants; no shared Hermes process across users | `CONFLICT RESOLVED`; ADR-053 |
| C16 | Hermes skills execute arbitrary Python; D7 wanted user-authored prompt skills | V1 ships curated prompt-only skills; user-authored skills deferred; later user skills must be ResearchFlow prompt templates, not Hermes skills | `CONFLICT RESOLVED`; D7 amended |
| C17 | Hermes SQLite vs PostgreSQL canonical | Hermes SQLite is runtime-local; PostgreSQL remains canonical; event/message mirror with recovery | `CONFLICT RESOLVED`; ADR-054 |
| C18 | Hermes API server exposes terminal/browser/file/code tools | Disable all dangerous toolsets; enable only the ResearchFlow toolset; internal-only API server | `CONFLICT RESOLVED`; ADR-053 |
| C19 | Hermes approval gate is for dangerous shell, not domain writes | ResearchFlow two-phase approvals bind run/tool/payload hash/expiry; Hermes approval not used for writes | `CONFLICT RESOLVED`; ADR-055 |
| C20 | Hermes memory files are per profile and unscoped | Disable built-in memory; implement ResearchFlow `MemoryProvider` with `USER`/`USER_WORKSPACE` scopes | `CONFLICT RESOLVED`; ADR-056 |
| C21 | Hermes profiles are not tenants | Per-user OS/container isolation, not profile isolation, is the security boundary | `CONFLICT RESOLVED`; ADR-053 |

---

## 15. Explicitly deferred decisions

These are out of the M0 implementation baseline. They do not block M9-A/M9-B.

| Deferred decision | Default / recommendation | Revisit trigger |
|---|---|---|
| Workspace-shared Agents | Later owner type `WORKSPACE`; OWNER/ADMIN manage; members use | Product needs team Agent |
| Shared `WORKSPACE` memory | Deferred to M9-C2; requires role/permission/approval policy | Team wants shared memory |
| Cross-Workspace conversations | Not allowed in v1; separate conversations per Workspace | D-44 policy approved |
| Multi-Agent/handoff | Deferred | Concrete use case + security review |
| Autonomous/scheduled runs | Deferred; if added, human `runAsUserId` required | Product approves autonomy |
| Unattended writes | Deferred; all writes approval-gated | M9-D proves approval model |
| Browser/OS control | Out of scope | Product/security decision |
| Arbitrary HTTP tools | Out of scope | SSRF/allowlist design approved |
| Arbitrary code execution | Out of scope | Sandbox/review process exists |
| User-authored Hermes skills | Not supported in v1; later ResearchFlow prompt templates only, not Hermes skills | Security review + product need |
| Code/plugin skills | Out of scope | Sandbox/review process exists |
| Skill marketplace/sharing | Out of scope | Sharing policy approved |
| Third-party Hermes plugins | Not allowed; only the signed ResearchFlow plugin | Security review + product need |
| Per-user sandbox orchestrator | Docker/Kubernetes/OpenShell; validate in M9-A | Operational decision |
| Hermes upstream upgrades | Pinned v1.0.0; deliberate contract-tested upgrades | New release/security advisory |
| Agent time in Activity Journal | Not allowed; separate Agent report later | Product requires Agent time |
| Agent assignment via `TaskAssignment` | Not allowed; contributions only | Product approves Agent assignment |
| Hard USD cost caps | Track usage; configurable cap later | Pricing config exists |
| Local/self-hosted model transport | Deferred to D-46 | Product/ops requires local model |
| Exact retention periods | 30-day default for revoked `USER_WORKSPACE`; configurable | Legal/product policy |
| Agent attribution UI | "Agent (on behalf of X)" / "AI-assisted draft approved by X" | Design review |
| OWNER/ADMIN access to another user's run metadata | Sanitized metadata only, recommended | Audit/security review |

---

## 16. Remaining open questions (non-blocking)

1. Exact retention periods for conversations, runs, memory and audit metadata.
2. Exact Workspace Agent role matrix (deferred).
3. Exact hard cost cap once provider pricing is configured.
4. Whether users can export conversations/skills in v1.
5. Whether a Task page shows Agent runs to all members or only the initiator.
6. Whether a read-only Agent can create a non-canonical downloadable summary file.
7. Whether `ReadingReport` needs a native provenance enum.
8. Whether a shared Workspace memory surface is needed in the first year.
9. Exact sandbox orchestrator and idle-shutdown policy for per-user Hermes runtimes.
10. Exact Hermes v1.0.0 config keys for every disabled toolset (M9-A spike).
11. Whether the Tool Gateway is a Next.js internal route or a dedicated service.
12. Exact curated skill list and versioning format.

None of these blocks M9-A/M9-B. They can be resolved during implementation without reopening D1–D11.

---

## 17. Canonical source map

| Topic | Canonical document |
|---|---|
| D1–D11 decisions | This document |
| Milestones, scope, dependencies, acceptance | `AGENT-IMPLEMENTATION-ROADMAP.md` |
| Security/isolation/approval/audit rules | `AGENT-SECURITY-CONTRACT.md` |
| Hermes integration architecture | `HERMES-INTEGRATION-ARCHITECTURE.md` |
| Hermes customization/upgrade strategy | `HERMES-CUSTOMIZATION-STRATEGY.md` |
| Hermes source assessment / D-40 | `audits/M0-R1-HERMES-ASSESSMENT.md` |
| Repository evidence and discovery | `audits/AGENT-SYSTEM-ARCHITECTURE-AUDIT-2026-12-11.md` |
| Original conceptual architecture | `AGENT_RUNTIME_ARCHITECTURE.md` (M0/M0-R1 decisions govern) |
| Approved product requirements D-33–D-47 | `P0-product-decisions.md` §0E (+ §0E.10 M0 and §0E.11 M0-R1 amendments) |
| Proposed data-model implications | `DATA_MODEL.md` §12 (M0/M0-R1 note; still not approved schema) |
| Retrieval/context design | `AI_RAG_ARCHITECTURE.md` (actual implementation governs) |
| Security invariants | `SECURITY_DESIGN.md` §11 + this document's security contract |
| ADR record | `ARCHITECTURAL_DECISIONS.md` ADR-047–ADR-056 |
| Execution/delivery record | `audits/M0-EXECUTION-LOG.md`, `audits/M0-FINAL-REPORT.md`, `audits/M0-R1-EXECUTION-LOG.md`, `audits/M0-R1-FINAL-REPORT.md` |

---

## 18. Approval and freeze record

- **Decision phase:** M0, amended by M0-R1.
- **Decision status:** `FROZEN FOR IMPLEMENTATION`.
- **Implementation authorization:** none. M9-A requires a separate implementation task.
- **Product-owner sign-off:** the M0 acceptance of this document is the sign-off for D1–D11; the M0-R1 acceptance is the sign-off for the Hermes adoption and amendments.
- **Change rule:** changing a frozen decision requires a new decision record that states the conflict, rationale, affected milestones and migration impact.
- **No application code, schema, migration, dependency, environment file or runtime behavior was changed by M0 or M0-R1.**

### 18.1 M0-R1 amendment record

- **Date:** 2026-12-11.
- **Trigger:** product-owner direction to adopt Hermes as the Agent foundation and correct D10.
- **Superseded:** original D10 (ResearchFlow-owned runtime; Hermes deferred).
- **Amended:** D7 (curated prompt-only skills; user-authored skills deferred), D8 (Hermes provider abstraction + ResearchFlow LLM proxy), D9 (one Hermes session per conversation).
- **Preserved:** D1–D6, D11; PostgreSQL canonical; Qdrant derived; no Agent in `TaskAssignment`; Agent execution separate from human time; approval-gated writes.
- **Evidence:** `audits/M0-R1-HERMES-ASSESSMENT.md`; Hermes v1.0.0 commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`.
- **Integration architecture:** `HERMES-INTEGRATION-ARCHITECTURE.md`.
- **Customization/upgrade:** `HERMES-CUSTOMIZATION-STRATEGY.md`.

---

*End of decision record.*
