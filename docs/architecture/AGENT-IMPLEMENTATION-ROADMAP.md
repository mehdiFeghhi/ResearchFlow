# Agent Implementation Roadmap — M0 Freeze

**Status:** `FROZEN FOR IMPLEMENTATION` (2026-12-11)
**Scope:** Milestone sequence, dependencies, scope, exclusions and acceptance criteria for the ResearchFlow Agent system.
**Canonical decisions:** `docs/architecture/AGENT-ARCHITECTURE-DECISIONS.md`.
**Security contract:** `docs/architecture/AGENT-SECURITY-CONTRACT.md`.
**Implementation status:** **Not started.** M0 authorizes documentation only.

---

## 1. Roadmap principles

1. The first usable release is a cited, Workspace-grounded, **read-only** research copilot.
2. The Agent runtime, run state and audit records are PostgreSQL-canonical.
3. Every tool call is server-authorized and reuses existing domain services.
4. Long or resumable runs use the existing `BackgroundTask` lease/retry/recovery mechanism.
5. Writes are a separate, approval-gated milestone; no autonomous writes.
6. Memory and skills come after the read-only copilot proves tenancy, citations and run recovery.
7. Multi-Agent, autonomy and external runtimes are deferred until stated conditions are met.
8. Each milestone must be independently shippable, testable and reversible behind a feature flag.

---

## 2. Dependency graph

```text
M0 (decisions + docs)  [complete]
   │
   ▼
M9-A  Agent Core & Execution Runtime
   │
   ├──────────────► M9-B  Read-Only Research Copilot  [first usable release]
   │                    │
   │                    ├──────────────► M9-C1  Personal Memory
   │                    │                    │
   │                    │                    ▼
   │                    │                 M9-C2  Shared Workspace Memory + Workspace Skills (deferred)
   │                    │
   │                    └──────────────► M9-D  Approval-Gated Writes
   │                                         │
   │                                         ▼
   └────────────────────────────────────► M10  Research Journey Integration
```

- **M9-B depends on M9-A only.**
- **M9-C1 and M9-D both depend on M9-B** and may run in parallel if staffing allows.
- **M9-C2 depends on M9-C1** and is deferred behind a product/security gate.
- **M10 depends on M9-B and M9-D**; M9-C is optional for M10.
- There are no circular dependencies. M10 does not block M9-C or M9-D.

### 2.1 Critical path to the first usable release

```text
M0 → M9-A → M9-B
```

M9-A and M9-B are the only prerequisites for the first usable Agent release. M9-C/M9-D/M10 are later.

### 2.2 Critical path to a write-capable research collaborator

```text
M0 → M9-A → M9-B → M9-D
```

M9-C is not a prerequisite for writes, but personal memory improves the experience. Do not merge M9-C and M9-D into one release; they have different security reviews.

---

## 3. M9-A — Agent Core and Execution Runtime

### 3.1 Objective

Establish the irreversible foundations: Agent identity, conversations, run/step/tool-call state, provider port, tool registry, bounded runtime, worker execution, streaming/replay, cancellation, recovery, retries and failure handling.

### 3.2 Scope

**Data models (conceptual; schema in M9-A implementation):**

- `Agent` — user-owned Personal Agent (`ownerType=USER`; `WORKSPACE`/`SYSTEM` reserved).
- `AgentConversation` — one Agent + one user + one Workspace; optional Project/Task/Paper/Topic references.
- `AgentMessage` — visible user/assistant messages; citations JSON; optional runId.
- `AgentRun` — one execution; runAs user; Workspace; status; model/provider; budget; usage; timestamps.
- `AgentStep` — ordered execution steps; kind/status; bounded input/output; latency/tokens.
- `AgentToolCall` — tool name/version; input hash; bounded input/output; authorization; idempotency key; status.
- `AgentApproval` — approval placeholder (used in M9-D); bound to run/tool call/payload hash/expiry.
- `AgentArtifact` — proposed output link (used in M9-D); kind/status/payload/canonical link.
- `AgentRunEvent` — append-only event log for streaming/replay.

**Backend:**

> The `apps/web/lib/agent/` paths below are **proposed** and do not exist yet. They are the planned module layout for M9-A, not current files.

- `apps/web/lib/agent/types.ts` — DTOs and error codes.
- `apps/web/lib/agent/service.ts` — conversation/message/run/cancel/events.
- `apps/web/lib/agent/runtime.ts` — bounded loop, budget guard, state transitions.
- `apps/web/lib/agent/provider.ts` — `ModelProvider` port + OpenAI-compatible adapter over `llm.ts`.
- `apps/web/lib/agent/context.ts` — server-resolved context card; no whole-Workspace dump.
- `apps/web/lib/agent/tools/registry.ts` — manifests, strict validation, authorization injection.
- `apps/web/lib/agent/tools/search.ts` — `research.search_workspace` over `retrieveCanonicalV2`.
- `apps/web/lib/agent/tools/read.ts` — `research.read_chunk` / `research.read_paper_section`.
- `apps/web/lib/agent/tools/context.ts` — `research.get_task` / `research.list_my_tasks` / `research.list_topics`.
- `apps/web/lib/agent/citations.ts` — citation-handle validation.
- `apps/web/lib/agent/events.ts` — run event append/replay.
- `apps/web/lib/agent/worker.ts` — `agent.run` handler.
- `apps/web/lib/background/task-types.ts` — register `agent.run` with `USER` ownership.
- `apps/web/scripts/task-worker.ts` — register the handler.

**API:**

- `POST /api/w/[workspaceId]/agent/conversations`
- `GET /api/w/[workspaceId]/agent/conversations`
- `GET /api/w/[workspaceId]/agent/conversations/[conversationId]`
- `POST /api/w/[workspaceId]/agent/conversations/[conversationId]/messages`
- `GET /api/w/[workspaceId]/agent/runs/[runId]`
- `GET /api/w/[workspaceId]/agent/runs/[runId]/events` (SSE/replay)
- `POST /api/w/[workspaceId]/agent/runs/[runId]/cancel`

**UI:**

- None required. A feature-flagged internal run console is optional.

**Security:**

- `resolveApiWorkspace` on every route.
- Server-injected `ActorContext`; no client-supplied user/workspace/role.
- Strict tool schemas; no raw SQL/URLs/paths.
- Tool authorization reuses existing domain services.
- Cross-tenant and cross-user tests.
- Budget/loop guards.
- No secrets in prompts/logs.

**Dependencies:** M0 decisions; existing LLM client, retrieval v2, worker, audit/activity.

**Automated tests:**

- Unit: state machine, budget guard, tool registry, context builder, citation validator.
- DB: run/step/tool-call persistence, unique constraints, lease recovery, cancellation, event replay.
- Route: auth/tenancy, malformed input, unknown tool, denied tool.
- Security: cross-Workspace/cross-user denial; no client identity override.

**Browser E2E:** internal run console or API-driven test; no public UI acceptance.

**Operational acceptance:**

- A stale worker lease is recovered without duplicate steps.
- A cancelled run stops and does not resume.
- A failed provider call ends with a safe error and no partial canonical write.
- Run events can be replayed after a refresh.
- Feature flag can disable the Agent without affecting existing routes.

**Definition of Done:**

- All schema/API/service/worker pieces exist behind a default-off feature flag.
- A real read-only tool run persists a complete trace.
- Cross-tenant/cross-user tests pass.
- No human `ActivitySession` row is created.
- Lint/typecheck, focused tests, regression tests and `git diff --check` pass.
- Documentation and runbook updated.

### 3.3 Explicit exclusions

- No public chat UI.
- No write tools.
- No memory or skills.
- No Workspace Agents.
- No scheduled/autonomous runs.
- No Hermes.
- No multi-Agent.
- No code execution/browser/OS/arbitrary HTTP.

---

## 4. M9-B — Read-Only Research Copilot (first usable release)

### 4.1 Objective

Deliver a cited, Workspace-grounded research copilot that answers from authorized evidence and keeps a persistent execution trace.

### 4.2 Scope

**User-visible:**

- `/w/[workspaceId]/agent` conversation surface.
- Context chip: Workspace + optional Project/Task/Paper/Topic.
- Streaming answer with inline citations and source cards.
- Run timeline: steps/tool calls (sanitized), status, duration.
- Cancel/retry.
- Explicit "not found in sources" and degraded-retrieval states.
- Conversation history; no cross-Workspace history.

**Read-only tools:**

- `research.search_workspace` — hybrid retrieval via `retrieveCanonicalV2`.
- `research.read_chunk` — canonical `DocumentChunk` read with Workspace/version filters.
- `research.read_paper_section` — canonical page/block/chunk reads; bounded.
- `research.list_topics` — existing topic service.
- `research.list_project_papers` — authorized project papers.
- `research.get_task` / `research.list_my_tasks` — existing task services.
- `research.get_project_summary` — project queries + M8 activity report (read-only).
- `research.get_activity_summary` — M8 report/dashboard (read-only; human time is read-only context).
- `research.list_recent_outputs` — existing research outputs.

**Backend:**

- Context builder: retrieval-first, bounded evidence, no whole-paper/whole-Workspace dump.
- Citation validator: every research claim maps to a verified citation handle; unsupported claims flagged.
- Answer contract: `answer`, `citations`, `notFound`, `degraded`, `usage`.
- Conversation binding: one Workspace; optional Project/Task/Paper/Topic.
- Memory v0: none (or explicit user preferences only if M9-C1 is pulled forward; recommended not to pull forward).

**API:** M9-A endpoints plus context validation.

**UI:**

- Conversation list and message stream.
- Context selector/chips.
- Citation cards with paper/page/section and PDF deep link.
- Run timeline drawer.
- Cancel/retry, error/empty/loading states.
- i18n `agent` namespace in `en`/`zh` with parity.
- Navigation entry, feature-flagged.

**Security:**

- Retrieval scope server-resolved; paper/project/task ids validated.
- Cross-workspace 404.
- Prompt-injection test corpus.
- No write tools in the allowlist.
- Citation handles validated against canonical chunks.
- No secrets/document dumps in logs.

**Dependencies:** M9-A; retrieval v2; paper/library access; M8 read-only reports; i18n.

**Automated tests:**

- Unit: context builder, citation validator, answer contract, degradation.
- DB: retrieval integration with real chunks; canonical revalidation; workspace isolation.
- Security: malicious document cannot trigger an unauthorized tool; cross-workspace paper/task denied.
- Route: context id validation; 404 semantics.

**Browser E2E:**

1. Sign in, open `/w/[workspaceId]/agent`.
2. Ask a question about a Workspace paper; receive a cited answer.
3. Open a citation; land on the correct paper/page.
4. Switch context to a Project/Task; ask a scoped question.
5. Refresh; the conversation/run replays.
6. Cancel a running response; no further steps.
7. Another Workspace cannot read the conversation/run or retrieve its papers.
8. A paper containing an injection instruction does not cause a tool call outside the allowlist.

**Operational acceptance:**

- Retrieval degradation is visible, not silent.
- A provider timeout produces a safe partial/error state.
- Run event replay works after refresh.
- No canonical research data is modified.
- No Agent data appears in human activity reports.

**Definition of Done:**

- A user can get a cited answer grounded in the selected Workspace/Project/Paper.
- Citations resolve to canonical chunks/pages.
- Cross-workspace/cross-user denial is proven.
- Injection tests pass.
- Feature flag can disable the surface.
- Lint/typecheck, focused/regression tests, `git diff --check` pass.
- Documentation/runbook updated.

### 4.3 Explicit exclusions

- No writes, approvals, memory, skills, Workspace Agents, scheduled runs, Hermes, multi-Agent, code execution, browser/OS/arbitrary HTTP.
- No replacement of `PaperChatMessage` in this milestone (legacy chat remains).

### 4.4 First usable release

**M9-A + M9-B** is the first usable Agent release. It is useful, safe and establishes the foundations for later milestones.

---

## 5. M9-C1 — Personal Memory

### 5.1 Objective

Give the Agent durable, reviewable personal context without cross-Workspace leakage.

### 5.2 Scope

- `AgentMemory` with `scope=USER` and `scope=USER_WORKSPACE`.
- `AgentMemoryPromotion` for explicit `USER_WORKSPACE → USER`.
- Memory proposal/review UI: pending, active, archived, delete.
- "Remember this" action with preview.
- Memory retrieval: pinned + full-text + recency + kind, scoped before ranking.
- Built-in skills (code-defined) and user-owned custom prompt skills (`AgentSkill`, `AgentSkillVersion`).
- Skill library: create/edit/disable/version; validation; tool compatibility.
- Run records `skillId`/`skillVersionId`.

### 5.3 Explicit exclusions

- Shared `WORKSPACE` memory (M9-C2).
- Workspace-owned skills (M9-C2).
- Skill sharing/marketplace.
- Code/plugin skills.
- Automatic memory creation/promotion.
- Qdrant memory indexing.
- Cross-Workspace memory union.

### 5.4 Dependencies

M9-B. M9-D is independent; M9-C1 and M9-D may run in parallel.

### 5.5 Data models

- `AgentMemory` — scope `USER | USER_WORKSPACE`; `userId` required; `workspaceId` required only for `USER_WORKSPACE`; kind/content/source/status/provenance/confidence/hash/expiry.
- `AgentMemoryPromotion` — source/target memory, actor, consent, timestamp, content hash.
- `AgentSkill` — ownerType `USER | SYSTEM`; `ownerUserId?`; slug/name/description/status/activeVersionId/isBuiltIn.
- `AgentSkillVersion` — immutable instructions, allowedTools, contextPolicy, input/output schema.

### 5.6 APIs/services

- `GET/POST /api/w/[workspaceId]/agent/memory`
- `PATCH/DELETE /api/w/[workspaceId]/agent/memory/[memoryId]`
- `POST /api/w/[workspaceId]/agent/memory/[memoryId]/promote`
- `GET/POST /api/w/[workspaceId]/agent/skills`
- `GET/PATCH/DELETE /api/w/[workspaceId]/agent/skills/[skillId]`
- `POST /api/w/[workspaceId]/agent/skills/[skillId]/versions`
- `POST /api/w/[workspaceId]/agent/skills/[skillId]/activate`
- Memory/skill services with server-side ownership checks.

### 5.7 UI

- Personal Agent settings → Memory.
- Memory review list with scope/source/provenance; edit/archive/delete; promotion.
- Skill library: built-in + custom; create/edit/version/activate/disable.
- Run badge showing skill used.
- Empty/error/loading states; i18n.

### 5.8 Security

- `USER` memory reads filter `userId`.
- `USER_WORKSPACE` reads filter `userId + workspaceId`.
- No cross-Workspace union.
- No automatic promotion.
- Skill ownership checks; tool allowlist intersection; no code execution.
- Memory content bounded/sanitized; no secrets.
- Cross-user/cross-workspace tests.

### 5.9 Tests

- Unit: scope constraints, retrieval ranking, promotion, skill validation, tool intersection.
- DB: CHECK constraints, isolation, promotion record, version immutability.
- Security: user A cannot read user B's memory/skill; workspace A memory not visible in B; skill cannot call a forbidden tool.
- Browser E2E: remember a preference, use it later, delete it; create a skill, run it, verify tool set.

### 5.10 Operational acceptance

- Memory deletion is immediate for the user and audited.
- Promotion is explicit and recorded.
- Skill version activation is atomic.
- No background memory synchronization exists.

### 5.11 Definition of Done

- `USER` and `USER_WORKSPACE` memory work with strict isolation.
- Promotion works and is audited.
- Built-in and user-owned prompt skills work; no code execution.
- Cross-user/cross-workspace tests pass.
- Documentation updated.

---

## 6. M9-C2 — Shared Workspace Memory and Workspace Skills (deferred)

### 6.1 Objective

Add genuinely shared Workspace memory and Workspace-owned skills with explicit role permissions.

### 6.2 Scope

- `AgentMemory.scope=WORKSPACE` with `workspaceId`, `createdById`, no personal owner.
- Read: active members per role/visibility; write: authorized role; approval.
- Shared memory review/approval UI; provenance and author.
- `AgentSkill.ownerType=WORKSPACE`; OWNER/ADMIN manage; members use.
- Retention/deletion policy for shared memory.
- Optional shared memory promotion rules (deferred).

### 6.3 Explicit exclusions

- Cross-Workspace sharing.
- Skill marketplace.
- Code/plugin skills.
- Automatic shared memory creation.
- Multi-Agent.

### 6.4 Dependencies

M9-C1; product/security approval of the shared-memory permission matrix.

### 6.5 Acceptance

- Only authorized members can read/write shared memory.
- Author, source and approval are visible.
- A member leaving loses access; memory remains Workspace-owned.
- Workspace skills cannot grant permissions.
- Cross-Workspace isolation tests pass.

**Status:** `DEFERRED`; not required for the first usable release or M9-D.

---

## 7. M9-D — Approval-Gated Write Capabilities

### 7.1 Objective

Let the Agent propose canonical research outputs and let humans approve them through existing domain services.

### 7.2 Scope

**Write tools:**

- `research.create_task_deliverable` → `createTaskDeliverable`.
- `research.create_reading_report` → `createReadingReport`.
- `research.create_research_finding` → `createResearchFinding` (`AI_ASSISTED`).
- `research.post_task_discussion` → `discussions.ts` with explicit Agent attribution.
- `research.propose_memory` → M9-C1 memory (if not already available).

**Approval lifecycle:**

- `AgentArtifact` `PROPOSED`.
- `AgentApproval` bound to `runId + toolCallId + payloadHash`, with expiry.
- Human preview/diff; approve/reject.
- Domain service revalidates permissions at execution.
- Canonical row created transactionally; `canonicalType`/`canonicalId` set.
- `AuditEvent`/`Activity` emitted.
- Rejection/expiry creates no canonical row.

**Attribution:**

- `createdByAgentRunId` nullable FK on canonical tables that the Agent can create.
- `authorType`/`origin` discriminator where authorship is displayed.
- "Agent (on behalf of X)" / "AI-assisted draft approved by X".
- No impersonation; no Agent user row.

### 7.3 Explicit exclusions

- Autonomous writes.
- Publish/share/delete/archive/assign without existing human authority.
- Agent task assignment via `TaskAssignment`.
- Browser/OS/arbitrary HTTP/code execution.
- Multi-Agent.

### 7.4 Dependencies

M9-B. M9-C1 optional (memory proposals can be added later).

### 7.5 Data models

- `AgentApproval` (from M9-A) fully used.
- `AgentArtifact` (from M9-A) fully used.
- Nullable `createdByAgentRunId`/`authorType` on relevant canonical tables.
- `ResearchFindingProvenance.AI_ASSISTED` used for findings.

### 7.6 APIs/services

- `POST /api/w/[workspaceId]/agent/runs/[runId]/approvals/[approvalId]/approve`
- `POST /api/w/[workspaceId]/agent/runs/[runId]/approvals/[approvalId]/reject`
- `GET /api/w/[workspaceId]/agent/artifacts/[artifactId]`
- Domain-service write wrappers with approval validation.

### 7.7 UI

- Approval panel with preview/diff, citations, target resource, expiry.
- Approve/reject; error states.
- Task/Project/Report/Finding history shows approved Agent contributions with attribution.
- Draft preview; no auto-publish.

### 7.8 Security

- All writes approval-gated.
- Approval payload hash binding; expiry; revalidation.
- No self-approval by the Agent.
- Role/ownership checks at execution.
- Cross-workspace write denial.
- Prompt injection cannot bypass approval.
- Idempotency for write tool calls; `UNKNOWN` reconciliation.
- Audit every approval/execution.

### 7.9 Tests

- Unit: approval binding/expiry, payload hash, artifact lifecycle.
- DB: canonical write, transactional failure, idempotency, attribution.
- Security: unauthorized approver; revoked membership; cross-workspace write; injection.
- Browser E2E: propose deliverable → approve → Task history; reject → no row; expired approval → no row.

### 7.10 Operational acceptance

- A failed write leaves no partial canonical row.
- An uncertain write can be reconciled without duplication.
- Approval expiry is enforced.
- Audit trail links run → approval → canonical row.

### 7.11 Definition of Done

- Agent can propose deliverable/report/finding/discussion in a Task/Project context.
- Human approval creates the canonical row through the existing domain service.
- Rejection/expiry creates nothing.
- Attribution and audit are visible.
- Cross-workspace/security tests pass.
- Documentation updated.

---

## 8. M10 — Research Journey Integration

### 8.1 Objective

Make the Agent a contextual capability across the research workflow, not an isolated chat page.

### 8.2 Scope

- Context-aware invocation from Paper, Topic, Project and Task pages.
- "Ask Agent" action with server-validated context.
- Run history/artifacts attached to the relevant research context.
- Agent activity visibility in the Workspace feed (labeled, sanitized).
- Journey integration: link an approved Agent artifact/run to a Journey node or path; "Add to journey" action.
- Optional Agent panel in the paper reader; citations and evidence.
- Workspace-level Agent entry point.

### 8.3 Explicit exclusions

- Autonomous journey changes.
- Agent-created Journey nodes without approval.
- Cross-Workspace journey links.
- Multi-Agent.
- Browser/OS control.

### 8.4 Dependencies

M9-B; M9-D for canonical artifacts. M9-C optional.

### 8.5 Data/API/UI

- `AgentRun`/`AgentArtifact` context references (paper/topic/project/task/journey node).
- Context-aware route/query params; server validation.
- Agent panel/sidebar components; citation cards; run timeline.
- Activity feed filtering/labels.
- Journey link action with approval.

### 8.6 Security

- Context ids validated in the same Workspace.
- No cross-Workspace journey link.
- Agent activity labeled; no human-time inflation.
- Visibility follows the canonical artifact.

### 8.7 Tests

- Route: context validation, cross-workspace denial.
- Browser E2E: ask from a Paper/Task, get cited answer, add approved artifact to Journey.
- Activity feed: Agent events labeled and filtered.

### 8.8 Definition of Done

- Agent can be invoked from the four core research contexts.
- Run/artifact history is visible where the research happens.
- Journey integration works only for approved artifacts.
- No human time/report pollution.
- Documentation updated.

---

## 9. Cross-milestone requirements

### 9.1 Feature flags

- `AGENT_ENABLED` (global default off).
- Optional per-Workspace enablement in M9-B+.
- Disabling hides routes/UI and stops new runs; existing runs are cancelled or completed safely.

### 9.2 Observability

- Structured logs with `runId`, `agentId`, `workspaceId`, `userId`, `toolName`, `outcome`, `latencyMs`, `errorCode`.
- Metrics: runs, success/failure, steps/run, tool calls/run, denials, approvals, tokens, cost, p95 latency.
- No chain-of-thought, raw prompts, document text or secrets.

### 9.3 Data retention

- Conversations/messages: user-controlled deletion; soft-delete then purge.
- Runs/steps/tool calls: retained for audit/ops per policy; sanitized.
- Memory: user-controlled; workspace policy for shared memory.
- Skills: archive, not hard-delete if referenced.
- Agent: disable/archive, not hard-delete if runs exist.

### 9.4 Documentation

Each milestone updates:

- `AGENT-ARCHITECTURE-DECISIONS.md` (only if a frozen decision changes).
- `AGENT-SECURITY-CONTRACT.md` (if a new tool/scope is added).
- `AGENT-IMPLEMENTATION-ROADMAP.md` (status/acceptance).
- An execution log and final verification report under `docs/architecture/audits/`.

### 9.5 Delivery discipline

- Feature branch; stage only milestone files; no `git add .`.
- Lint/typecheck, focused tests, regression tests, `git diff --check`.
- Browser E2E for user-visible milestones.
- No force push, reset, clean, broad restore or unsafe stash.
- Preserve unrelated worktrees/changes.

---

## 10. Risk gates

| Gate | When | Requirement |
|---|---|---|
| G1 — Decisions | Before M9-A | D1–D11 frozen; security contract accepted |
| G2 — Tenancy | M9-A exit | Cross-workspace/cross-user denial proven for every route/tool |
| G3 — Citations | M9-B exit | Every research claim maps to a verified canonical citation |
| G4 — Injection | M9-B exit | Malicious document cannot cause an unauthorized tool call |
| G5 — Recovery | M9-A exit | Stale lease recovery without duplicate steps |
| G6 — Approval | M9-D exit | No write without bound approval; revalidation; audit |
| G7 — Memory isolation | M9-C exit | No cross-user/cross-workspace memory read |
| G8 — Shared memory | M9-C2 exit | Role/visibility/retention proven |
| G9 — Journey | M10 exit | No cross-workspace link; no human-time pollution |

---

## 11. What is required before starting M9-A

- M0 decision record accepted.
- Security contract accepted.
- Data model reviewed against existing Prisma models and tenancy rules.
- Feature flag/rollback plan.
- Tool allowlist for M9-A (read-only) reviewed.
- Test database/environment plan.
- No open blocking decision.

---

## 12. Milestone status summary

| Milestone | Status | First usable? | Writes? | Memory/Skills? | Multi-Agent? |
|---|---|---|---|---|---|
| M0 | `COMPLETE` (this package) | No | No | No | No |
| M9-A | `READY TO START` after approval | Foundation | No | No | No |
| M9-B | `PLANNED` | **Yes** | No | No | No |
| M9-C1 | `PLANNED` | No | No | Personal | No |
| M9-C2 | `DEFERRED` | No | No | Shared | No |
| M9-D | `PLANNED` | No | Approval-gated | Optional | No |
| M10 | `PLANNED` | No | Approved only | Optional | No |

---

*End of roadmap.*
