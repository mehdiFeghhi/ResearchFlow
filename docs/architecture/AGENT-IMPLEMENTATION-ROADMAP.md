# Agent Implementation Roadmap — M0/M0-R1 Freeze

**Status:** `FROZEN FOR IMPLEMENTATION` (2026-12-11; M0-R1 amended)
**Scope:** Milestone sequence, dependencies, scope, exclusions and acceptance criteria for the ResearchFlow Agent system.
**Canonical decisions:** `docs/architecture/AGENT-ARCHITECTURE-DECISIONS.md`.
**Security contract:** `docs/architecture/AGENT-SECURITY-CONTRACT.md`.
**Hermes integration:** `docs/architecture/HERMES-INTEGRATION-ARCHITECTURE.md`.
**Customization/upgrade:** `docs/architecture/HERMES-CUSTOMIZATION-STRATEGY.md`.
**Implementation status:** **Not started.** M0/M0-R1 authorize documentation only.

---

## 1. Roadmap principles

1. The first usable release is a cited, Workspace-grounded, **read-only** research copilot.
2. **Hermes is the Agent runtime.** ResearchFlow does not build a parallel loop, tool dispatcher or provider transport.
3. Hermes runs as a separately deployed, **per-user isolated** runtime; PostgreSQL remains canonical for product-visible Agent state.
4. Every ResearchFlow tool call is authorized by the ResearchFlow Tool Gateway and reuses existing domain services.
5. Hermes receives no ResearchFlow DB credentials, workspace provider keys or user tokens; the LLM Proxy owns provider access.
6. Writes are a separate, approval-gated milestone; no autonomous writes.
7. Memory and skills come after the read-only copilot proves tenancy, citations and run recovery.
8. Multi-Agent, autonomy, browser/OS control, arbitrary HTTP and code execution remain deferred.
9. Each milestone must be independently shippable, testable and reversible behind a feature flag.

---

## 2. Dependency graph

```text
M0 (decisions + docs)  [complete]
   │
   ▼
M9-A  Hermes Adoption & Integration Foundation
   │
   ├──────────────► M9-B  Read-Only Research Copilot  [first usable release]
   │                    │
   │                    ├──────────────► M9-C  Memory + Curated Skills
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
- **M9-C and M9-D both depend on M9-B** and may run in parallel if staffing allows.
- **M9-C2 depends on M9-C** and is deferred behind a product/security gate.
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

## 3. M9-A — Hermes Adoption and ResearchFlow Integration Foundation

### 3.1 Objective

> **Implementation record (2026-12-11):** M9-A is implemented on the M9-A feature branch. The canonical data layer, supervisor, Tool Gateway, LLM Proxy, event bridge, worker, API, minimal UI and plugin are in place. Two Definition-of-Done items (container image build and a real Hermes runtime run) are deployment-pipeline gates because the authoring environment has no container runtime; see `audits/M9-A-FINAL-REPORT.md`.

Adopt Hermes Agent v1.0.0 as the runtime and establish the minimum, secure integration boundary: pinned sandbox image, ResearchFlow plugin, Tool Gateway, LLM Proxy, session/run mapping, event mirror, cancellation/recovery and security controls.

**This milestone does not build an Agent loop.** Hermes owns the loop. M9-A proves that ResearchFlow can start, observe, authorize, cancel and recover a Hermes run without leaking identity, data or secrets.

### 3.2 Scope

**Hermes runtime:**

- Pin **v1.0.0**, commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`.
- Build a ResearchFlow-owned Hermes image (Python 3.11–3.14; exact-pinned deps; SBOM/NOTICE).
- Per-user sandbox: non-root, read-only root, per-user `HERMES_HOME` volume, dropped caps, seccomp/AppArmor, resource limits, egress allowlist.
- Hermes API server on loopback/private socket with a per-sandbox bearer key.
- Disable all dangerous toolsets; enable only the `researchflow` toolset.
- Disable built-in memory, cron, delegation, MCP, browser, terminal, file, code execution, third-party plugins and user skills.
- `plugins.isolation: host` for the ResearchFlow plugin.
- `agent.max_turns` and run budgets set to ResearchFlow limits.

**ResearchFlow extension package (`researchflow_hermes`):**

- Plugin manifest and `register(ctx)`.
- Tool registration skeleton with strict schemas, `execution_timeout`, `max_result_size_chars`.
- One end-to-end proof tool (for example `research.get_run_context`) that calls the Tool Gateway with the injected `session_id`.
- `MemoryProvider` stub (returns empty; full implementation in M9-C).
- `ProviderProfile` pointing at the ResearchFlow LLM Proxy.
- Contract tests for plugin discovery, tool registration, session_id injection and allowlist.

**ResearchFlow backend:**

- `Agent` (user-owned Personal Agent).
- `AgentConversation` (one Agent + one user + one Workspace; `hermesSessionId`).
- `AgentMessage`.
- `AgentRun` (runAs user, Workspace, `hermesRunId`, runtime status/version, budget/usage).
- `AgentStep`.
- `AgentToolCall`.
- `AgentRunEvent` (append-only mirror, `source`, `hermesEventSeq`).
- `AgentApproval` (schema/placeholder; used in M9-D).
- `AgentArtifact` (schema/placeholder; used in M9-D).

**Backend modules (proposed; paths do not exist yet):**

- `apps/web/lib/agent/types.ts` — DTOs and error codes.
- `apps/web/lib/agent/service.ts` — conversation/message/run/cancel/events.
- `apps/web/lib/agent/supervisor.ts` — per-user Hermes sandbox lifecycle and `/v1/runs` calls.
- `apps/web/lib/agent/hermes-client.ts` — internal Hermes API client (runs, events, stop, resolve-unknown).
- `apps/web/lib/agent/event-bridge.ts` — SSE → `AgentRunEvent`/`AgentStep`/`AgentToolCall` mirror.
- `apps/web/lib/agent/context.ts` — server-resolved context card; no whole-Workspace dump.
- `apps/web/lib/agent/citations.ts` — citation-handle validation.
- `apps/web/lib/agent/tool-gateway/` — internal Tool Gateway routes/services.
- `apps/web/lib/agent/llm-proxy/` — OpenAI-compatible proxy over `llm.ts`.
- `apps/web/lib/agent/memory/` — memory adapter stub (full in M9-C).
- `apps/web/lib/background/task-types.ts` — optional `agent.supervise` task if long-running supervision is needed.

**API:**

- `POST /api/w/[workspaceId]/agent/conversations`
- `GET /api/w/[workspaceId]/agent/conversations`
- `GET /api/w/[workspaceId]/agent/conversations/[conversationId]`
- `POST /api/w/[workspaceId]/agent/conversations/[conversationId]/messages`
- `GET /api/w/[workspaceId]/agent/runs/[runId]`
- `GET /api/w/[workspaceId]/agent/runs/[runId]/events` (SSE/replay)
- `POST /api/w/[workspaceId]/agent/runs/[runId]/cancel`
- Internal: `POST /internal/agent/tools/{toolName}`, `POST /internal/agent/llm/v1/chat/completions`, `POST /internal/agent/runs/{runId}/events`.

**UI:**

- None required. A feature-flagged internal run console is optional for verification.

**Security:**

- `resolveApiWorkspace` on every public route.
- Server-injected run identity; no client-supplied user/workspace/role.
- Tool Gateway authenticates the sandbox, resolves `session_id` → run, revalidates membership/role on every call.
- Only ResearchFlow tools; no terminal/browser/file/web/code/delegation/cron/MCP/computer-use.
- No provider keys, DB credentials or user tokens in the sandbox.
- Egress allowlist; no general internet.
- Event/tool previews sanitized; no prompts, document text or chain-of-thought.
- Cross-user and cross-Workspace tests.

**Dependencies:** M0/M0-R1 decisions; Hermes v1.0.0 source; existing `llm.ts`/key store; audit; worker (optional supervisor); retrieval v2 (available for M9-B).

**Automated tests:**

- Hermes contract: plugin loads; only `researchflow` tools exposed; handler receives `session_id`; dangerous tools are not callable.
- Sandbox: non-root, read-only root, no host mounts, egress blocked, no secrets in env/logs.
- Tool Gateway: service auth; session→run resolution; membership revalidation; unknown tool/arg rejection; cross-user denial.
- LLM Proxy: workspace config resolution; key isolation; streaming/tool-call compatibility; budget enforcement.
- Persistence: run/step/tool-call/event persistence; unique constraints; mirror idempotency.
- Lifecycle: start run; stream events; cancel; provider failure; Hermes restart → interrupted/unknown; resolve-unknown; retry creates a new run.
- Security: prompt injection cannot call a non-allowlisted tool; forged identity args rejected.
- No human `ActivitySession` row is created.

**Browser E2E:** internal run console or API-driven test; no public UI acceptance.

**Operational acceptance:**

- A user’s sandbox starts, runs and stops cleanly; idle shutdown works.
- A cancelled run stops at a safe point and does not resume.
- A Hermes restart produces a recoverable/terminal state; no duplicate tool execution.
- Event replay after refresh works; no duplicate `AgentRunEvent` rows.
- Feature flag can disable the Agent without affecting existing routes.
- Hermes image and plugin versions are recorded on the run.

**Definition of Done:**

- Hermes v1.0.0 image builds reproducibly with the ResearchFlow plugin and no dangerous toolsets.
- A real Hermes run executes the proof ResearchFlow tool through the Tool Gateway and persists a complete trace.
- Cross-user/cross-Workspace denial is proven.
- No secrets in the sandbox; egress allowlist verified.
- Cancellation/recovery tests pass.
- Lint/typecheck, focused tests, regression tests and `git diff --check` pass.
- Documentation/runbook updated.

### 3.3 Explicit exclusions

- No public chat UI.
- No full read-only tool catalog (M9-B).
- No write tools.
- No memory or curated skills (M9-C).
- No user-authored skills.
- No Workspace Agents.
- No scheduled/autonomous runs.
- No multi-Agent, delegation, browser/OS control, arbitrary HTTP or code execution.
- No third-party Hermes plugins or skills.
- No fork or Hermes core modification.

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
- Tool Gateway read tools and the matching Hermes plugin tool registrations.
- Memory v0: none (M9-C).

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
- Hermes exposes only the ResearchFlow read-only toolset; every call is authorized by the Tool Gateway.
- Citation handles validated against canonical chunks.
- No secrets/document dumps in logs.

**Dependencies:** M9-A; retrieval v2; paper/library access; M8 read-only reports; i18n.

**Automated tests:**

- Unit: context builder, citation validator, answer contract, degradation.
- DB: retrieval integration with real chunks; canonical revalidation; workspace isolation.
- Security: malicious document cannot trigger an unauthorized tool; cross-workspace paper/task denied; Hermes cannot call a non-allowlisted tool.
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

- No writes, approvals, memory, skills, Workspace Agents, scheduled runs, multi-Agent, code execution, browser/OS/arbitrary HTTP.
- No user-authored skills or third-party plugins.
- No replacement of `PaperChatMessage` in this milestone (legacy chat remains).

### 4.4 First usable release

**M9-A + M9-B** is the first usable Agent release. It is useful, safe and establishes the foundations for later milestones.

---

## 5. M9-C — Memory and Curated Skills

### 5.1 Objective

Give the Agent durable, reviewable personal context without cross-Workspace leakage, and ship a curated research skill set through Hermes without allowing user code execution.

### 5.2 Scope

- `AgentMemory` with `scope=USER` and `scope=USER_WORKSPACE`.
- `AgentMemoryPromotion` for explicit `USER_WORKSPACE → USER`.
- ResearchFlow `MemoryProvider` adapter for Hermes (built-in memory disabled).
- Memory proposal/review UI: pending, active, archived, delete.
- "Remember this" action with preview.
- Memory retrieval: pinned + full-text + recency + kind, scoped before ranking.
- Curated, prompt-only ResearchFlow skills shipped in the Hermes image.
- `AgentSkill`/`AgentSkillVersion` as a **ResearchFlow curated-skill registry** (not user-authored Hermes skills).
- Run records `skillId`/`skillVersionId`.
- Skill selection at run start; no skill can grant tools.

### 5.3 Explicit exclusions

- Shared `WORKSPACE` memory (M9-C2).
- User-authored Hermes skills (deferred; Hermes skills can execute Python).
- Workspace-owned skills (M9-C2).
- Skill sharing/marketplace.
- Code/plugin skills.
- Automatic memory creation/promotion.
- Qdrant memory indexing.
- Cross-Workspace memory union.
- Third-party Hermes plugins.

### 5.4 Dependencies

M9-B. M9-D is independent; M9-C and M9-D may run in parallel.

### 5.5 Data models

- `AgentMemory` — scope `USER | USER_WORKSPACE`; `userId` required; `workspaceId` required only for `USER_WORKSPACE`; kind/content/source/status/provenance/confidence/hash/expiry.
- `AgentMemoryPromotion` — source/target memory, actor, consent, timestamp, content hash.
- `AgentSkill` — curated skill identity; ownerType `SYSTEM`; slug/name/description/status/activeVersionId/isBuiltIn.
- `AgentSkillVersion` — immutable prompt/playbook content, allowed tool references (advisory only), context policy, input/output schema.
- No user-owned Hermes skill directory is created.

### 5.6 APIs/services

- `GET/POST /api/w/[workspaceId]/agent/memory`
- `PATCH/DELETE /api/w/[workspaceId]/agent/memory/[memoryId]`
- `POST /api/w/[workspaceId]/agent/memory/[memoryId]/promote`
- `GET /api/w/[workspaceId]/agent/skills` (curated catalog)
- `POST /api/w/[workspaceId]/agent/skills/[skillId]/activate` (select for a run)
- Internal memory endpoints for the Hermes `MemoryProvider`.
- Memory/skill services with server-side ownership checks.

### 5.7 UI

- Personal Agent settings → Memory.
- Memory review list with scope/source/provenance; edit/archive/delete; promotion.
- Curated skill catalog: view/select; no create/edit.
- Run badge showing skill used.
- Empty/error/loading states; i18n.

### 5.8 Security

- `USER` memory reads filter `userId`.
- `USER_WORKSPACE` reads filter `userId + workspaceId`.
- No cross-Workspace union.
- No automatic promotion.
- Built-in Hermes memory disabled; only the ResearchFlow provider is active.
- Curated skills are prompt-only; no scripts, no code execution.
- Skill tool references are advisory; the Tool Gateway enforces the actual allowlist.
- Memory content bounded/sanitized; no secrets.
- Cross-user/cross-workspace tests.

### 5.9 Tests

- Unit: scope constraints, retrieval ranking, promotion, skill selection.
- DB: CHECK constraints, isolation, promotion record, version immutability.
- Security: user A cannot read user B's memory; workspace A memory not visible in B; a skill cannot call a forbidden tool; a malicious skill file cannot execute code.
- Browser E2E: remember a preference, use it later, delete it; select a curated skill, run it, verify tool set.

### 5.10 Operational acceptance

- Memory deletion is immediate for the user and audited.
- Promotion is explicit and recorded.
- Curated skill activation is atomic.
- No background memory synchronization exists.
- No user-authored skill can be installed.

### 5.11 Definition of Done

- `USER` and `USER_WORKSPACE` memory work with strict isolation through the Hermes `MemoryProvider`.
- Promotion works and is audited.
- Curated prompt-only skills work; no code execution.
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

M9-C; product/security approval of the shared-memory permission matrix.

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

**Write tools (two-phase):**

- `research.propose_task_deliverable` → approve → `research.execute_approved_write` → `createTaskDeliverable`.
- `research.propose_reading_report` → approve → `research.execute_approved_write` → `createReadingReport`.
- `research.propose_research_finding` → approve → `research.execute_approved_write` → `createResearchFinding` (`AI_ASSISTED`).
- `research.propose_task_discussion` → approve → `research.execute_approved_write` → `discussions.ts` with explicit Agent attribution.
- `research.propose_memory` → M9-C memory proposal (if not already available).

**Approval lifecycle:**

- `AgentArtifact` `PROPOSED`.
- `AgentApproval` bound to `runId + toolCallId + payloadHash`, with expiry.
- Human preview/diff; approve/reject.
- A new run (or continuation) calls `research.execute_approved_write(proposalId)`; the Tool Gateway validates the approval.
- Domain service revalidates permissions at execution.
- Canonical row created transactionally; `canonicalType`/`canonicalId` set.
- `AuditEvent`/`Activity` emitted.
- Rejection/expiry creates no canonical row.
- Hermes’ own `/v1/runs/{id}/approval` is not used for domain writes.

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

M9-B. M9-C optional (memory proposals can be added later).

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

- Structured logs with `runId`, `hermesRunId`, `agentId`, `workspaceId`, `userId`, `sandboxId`, `toolName`, `outcome`, `latencyMs`, `errorCode`.
- Metrics: runs, success/failure, steps/run, tool calls/run, denials, approvals, tokens, cost, p95 latency, sandbox starts/stops.
- No chain-of-thought, raw prompts, document text or secrets.

### 9.3 Data retention

- Conversations/messages: user-controlled deletion; soft-delete then purge.
- Runs/steps/tool calls/events: retained for audit/ops per policy; sanitized.
- Hermes SQLite: per-user runtime store; retained per sandbox policy; deleted with the sandbox or after the retention period; never the canonical product store.
- Memory: user-controlled; workspace policy for shared memory.
- Skills: archive, not hard-delete if referenced.
- Agent: disable/archive, not hard-delete if runs exist.

### 9.4 Documentation

Each milestone updates:

- `AGENT-ARCHITECTURE-DECISIONS.md` (only if a frozen decision changes).
- `AGENT-SECURITY-CONTRACT.md` (if a new tool/scope is added).
- `AGENT-IMPLEMENTATION-ROADMAP.md` (status/acceptance).
- `HERMES-INTEGRATION-ARCHITECTURE.md` / `HERMES-CUSTOMIZATION-STRATEGY.md` (if the Hermes contract changes).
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
| G1 — Decisions | Before M9-A | D1–D11 frozen; Hermes assessment accepted; security contract accepted |
| G2 — Tenancy | M9-A exit | Cross-workspace/cross-user denial proven for every route/tool |
| G3 — Citations | M9-B exit | Every research claim maps to a verified canonical citation |
| G4 — Injection | M9-B exit | Malicious document cannot cause an unauthorized tool call |
| G5 — Recovery | M9-A exit | Hermes interrupted/unknown handled; no duplicate tool execution |
| G6 — Approval | M9-D exit | No write without bound approval; revalidation; audit |
| G7 — Memory isolation | M9-C exit | No cross-user/cross-workspace memory read |
| G8 — Shared memory | M9-C2 exit | Role/visibility/retention proven |
| G9 — Journey | M10 exit | No cross-workspace link; no human-time pollution |
| G10 — Hermes sandbox | M9-A exit | Non-root/read-only root/egress allowlist/no secrets/no dangerous tools proven |

---

## 11. What is required before starting M9-A

- M0/M0-R1 decision record accepted.
- Hermes source assessment and D-40 resolution accepted.
- Security contract accepted.
- Data model reviewed against existing Prisma models and tenancy rules.
- Hermes v1.0.0 config spike: verify every disabled toolset, plugin registration, `session_id` injection, memory provider, provider profile, API server routes.
- Sandbox orchestrator selected (Docker/Kubernetes/OpenShell) and egress policy defined.
- Feature flag/rollback plan.
- Tool allowlist for M9-A reviewed.
- Test database/environment plan and a Hermes test image.
- No open blocking decision.

---

## 12. Milestone status summary

| Milestone | Status | First usable? | Writes? | Memory/Skills? | Multi-Agent? |
|---|---|---|---|---|---|
| M0 | `COMPLETE` (historical) | No | No | No | No |
| M0-R1 | `COMPLETE` (Hermes adoption correction) | No | No | No | No |
| M9-A | `VALIDATED` by M9-A.1 (2026-12-11); OCI start + real-provider gates documented in `audits/M9-A1-FINAL-REPORT.md` | Foundation | No | No | No |
| M9-B | `PASS WITH DOCUMENTED LIMITATIONS` (2026-12-12); M9-B.1 adds Persian/RTL and dense/hybrid metrics, M9-B.2 fixes lexical and multi-source retrieval, M9-B.3 proves the functional Hermes → LLM Proxy → Qwen3 → Tool Gateway path, M9-B.4 builds and validates the OCI image with non-root/seccomp/read-only/default-deny egress, M9-B.5 enforces Landlock MAC and a CPU ceiling, completes OS-package vulnerability scanning with signed fixes, resolves the single-UID deployment model and documents operations, and M9-B.6 proves persistent deployment, dense-index rebuild, encrypted backup/isolated restore and production-like end-to-end operation. AppArmor-grade MAC, cgroup CPU quota, Compose execution and TLS browser validation remain host gates (`audits/M9-B5-FINAL-REPORT.md`, `audits/M9-B6-FINAL-REPORT.md`, `PRODUCTION-DEPLOYMENT.md`) | **Yes** | No | No | No |
| M9-C | `PLANNED` | No | No | Personal + curated | No |
| M9-C2 | `DEFERRED` | No | No | Shared | No |
| M9-D | `PLANNED` | No | Approval-gated | Optional | No |
| M10 | `PLANNED` | No | Approved only | Optional | No |

---

*End of roadmap.*
