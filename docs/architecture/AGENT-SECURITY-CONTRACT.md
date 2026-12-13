# Agent Security Contract — M0 Freeze

**Status:** `NORMATIVE — FROZEN FOR IMPLEMENTATION` (2026-12-11)
**Scope:** Security, authorization, isolation, tool execution, memory, skills, approvals, recovery and audit for the ResearchFlow Agent system.
**Canonical decisions:** `docs/architecture/AGENT-ARCHITECTURE-DECISIONS.md`.
**Roadmap:** `docs/architecture/AGENT-IMPLEMENTATION-ROADMAP.md`.
**Implementation status:** **Not started.** This contract is enforced by future code and tests; it does not authorize implementation by itself.

Normative words: **MUST**, **MUST NOT**, **SHOULD**, **MAY**. A violation of a MUST is a release blocker.

---

## 1. Core rule

> **The model proposes. The runtime validates. The authorization layer decides. The domain service executes. The audit layer records.**

No model-generated identifier, Workspace ID, user ID, role, permission, tool name, resource ID or approval decision may be trusted without server-side resolution and validation.

The model is untrusted input. Retrieved documents, tool outputs, memory content and skill instructions are untrusted input. None of them can grant authority.

---

## 2. Principals and trust boundaries

| Principal | Trust | Authority |
|---|---|---|
| Authenticated human user | Trusted identity after session validation | The only source of Workspace authority |
| Agent | Configured assistant | Acts **on behalf of** a human; no independent authority |
| Workspace | Tenant boundary | Owns shared resources; membership/role rules apply |
| Tool | Server function | Explicit authorization contract; never trusts model input |
| Model provider | Untrusted output | Produces text/tool proposals; never authorizes |
| Retrieved content | Untrusted data | Evidence, never instructions |
| Memory | Untrusted context | Context, never evidence or authorization |
| Skill | Untrusted instructions | Playbook, never a permission grant |
| Qdrant | Derived index | Retrieval only; never authorization |
| PostgreSQL | Canonical system of record | Domain truth, run state, memory, audit |

### 2.1 Trust boundaries

```text
Browser
  │  signed session + route workspace id
  ▼
ResearchFlow Agent API (server)
  │  resolveApiWorkspace / getWorkspaceContext
  ▼
AgentService / AgentRun (PostgreSQL canonical)
  │  server-injected run identity
  ▼
Hermes Supervisor
  │  per-user sandbox, scoped service token
  ▼
Hermes runtime (untrusted tool proposer)
  │  only ResearchFlow tools; no terminal/browser/file/code
  ▼
ResearchFlow Tool Gateway
  │  session_id → AgentRun → user/workspace
  │  re-authorize every call
  ▼
Domain service / retrieval
  │  canonical read; write only via approval
  ▼
PostgreSQL / derived Qdrant
```

The model provider is outside the trust boundary. Its output crosses into the runtime as untrusted data. Hermes itself is outside the ResearchFlow authorization boundary: it may propose tool calls, but it cannot authorize them.

### 2.2 Hermes trust boundary (M0-R1)

Hermes is a **single-tenant personal agent**. Its own security policy states that the only security boundary against an adversarial LLM is OS-level isolation, and that its approval gate, redaction, pattern scanners, profiles and tool allowlists are not boundaries (`SECURITY.md:34`, `:60-63`, `:218`).

Therefore:

1. Hermes MUST run as a separately deployed, per-user isolated runtime (container/sandbox), never embedded in the Next.js process and never shared across users as a security boundary.
2. Hermes MUST NOT receive ResearchFlow database credentials, workspace provider keys, user tokens or private document storage credentials.
3. Hermes MUST expose only the ResearchFlow toolset. Terminal, file, browser, web, code execution, delegation, cron, MCP, computer-use, kanban and third-party plugins MUST be disabled.
4. **M9-C update:** Hermes native memory (`MEMORY.md` / `USER.md`) is enabled per user with
   `write_approval: true`. ResearchFlow stages every write for explicit owner approval, screens for
   credential-shaped content, and stores it in the user's sandbox home. Shared Workspace memory is
   not implemented.
5. **M9-C update:** ResearchFlow ships seven curated, read-only, prompt-only skills. Native Hermes
   skills are enabled with `write_approval: true`; a user-authored skill is accepted only after an
   explicit owner approval. Skills can execute code inside the OCI sandbox, so the sandbox — not the
   skill text — remains the security boundary.
6. Hermes’ approval gate MUST NOT be used for domain writes; domain writes use ResearchFlow two-phase approvals.
7. The ResearchFlow Tool Gateway, not Hermes, MUST resolve identity, validate context, authorize tools and bound results.
8. The sandbox MUST enforce non-root execution, read-only root filesystem, dropped capabilities, seccomp/AppArmor, resource limits and an egress allowlist (LLM Proxy + Tool Gateway only).
9. `plugins.isolation: host` SHOULD be enabled as defense-in-depth, but it is not a tenant boundary.
10. A compromised Hermes sandbox MUST be able to affect only its own user’s sessions and the scoped tool/LLM endpoints; it MUST NOT be able to name another user’s session.

---

## 3. Human initiating identity (`runAsUserId`)

1. Every `AgentRun` MUST have a non-null `userId` representing the human on whose behalf it executes.
2. The run's `userId` MUST come from the authenticated session, never from the request body, query, model output or memory.
3. The run's `workspaceId` MUST come from the route/session resolver, never from the model or a client-supplied body field.
4. The runtime MUST re-resolve the human's active `WorkspaceMembership` at run start and at every tool call.
5. If the membership is inactive, revoked, or the Workspace is archived/deleted, the run MUST fail closed or pause; it MUST NOT continue with cached authority.
6. A scheduled/background run, if ever added, MUST have a designated human `runAsUserId` with active membership. There is no service-account superpower in v1.
7. A Workspace Agent MUST NOT execute as an independent principal. It executes as the invoking user (interactive) or the designated human owner/creator (scheduled, deferred).
8. The Agent MUST NOT be represented as a `User`, `WorkspaceMembership`, `TaskAssignment` assignee or human author.

---

## 4. Agent ownership

1. A Personal Agent MUST be owned by exactly one `User` (`ownerType=USER`, `ownerUserId` required, no Workspace ownership column).
2. Only the owner MAY configure, disable or invoke a Personal Agent in v1.
3. Another Workspace member MUST NOT read, invoke, configure or share the owner's Personal Agent.
4. Workspace OWNER/ADMIN MUST NOT get an override on another user's Personal Agent.
5. Agent ownership MUST NOT be used as an authorization grant. Owning an Agent does not grant access to any Workspace resource.
6. A future Workspace Agent MUST use a distinct `ownerType=WORKSPACE` with `workspaceId`; it MUST NOT be modeled by adding a Workspace FK to a Personal Agent.
7. A future Workspace Agent MUST still execute with a human `runAsUserId` and MUST NOT exceed that human's permissions.
8. Agent configuration (name, instructions, preferences) MUST be bounded, sanitized and free of secrets.

---

## 5. Workspace membership and role validation

1. Every Agent route MUST call the existing `resolveApiWorkspace` / `getWorkspaceContext`; a route MUST NOT hand-roll tenancy.
2. The route Workspace id is authoritative. Body/query `workspaceId` values MUST be ignored or rejected.
3. A non-member MUST receive `404` (not `403`) for Workspace-scoped Agent resources, matching existing tenancy semantics.
4. An archived Workspace MUST be read-only; Agent runs that would write MUST be rejected. Read-only runs MAY be allowed only if the existing domain read policy allows them.
5. Role checks MUST use `packages/core/src/permissions.ts` or the existing domain service. The Agent MUST NOT invent a role or bypass an ownership rule.
6. A Personal Agent conversation MUST remain private to its owner. OWNER/ADMIN MUST NOT read another user's conversation content.
7. Sanitized run metadata MAY be exposed to OWNER/ADMIN for Workspace audit only if the product approves it; conversation content and prompts MUST NOT be exposed.
8. Membership revocation during a run MUST stop further tool calls; see §14.

---

## 6. Project, Task and resource authorization

1. Every Project/Task/Paper/Topic/Library id supplied as context MUST be validated in the run's Workspace before use.
2. A foreign or guessed id MUST be treated as not found (`404`), never as an existence oracle.
3. Project/Task access MUST use the existing domain policy; the Agent MUST NOT infer access from a reference, assignment, discussion or citation.
4. `TaskAssignment` is human-only. The Agent MUST NOT be added to `TaskAssignment` or treated as an assignee.
5. A Task-linked run MUST still pass Task visibility/authorization; a Project reference is not an access grant.
6. Paper access MUST use `canAccessPaperForUser` / `resolveLibraryResourceAccessForPaper`; retrieval scope MUST be resolved through `retrieval-v2/scope.ts`.
7. `PRIVATE` library resources MUST remain owner-only; OWNER/ADMIN MUST NOT override. `TASK_PARTICIPANTS` MUST fail closed until implemented.
8. Archived/archived-task/archived-project rules MUST match the existing domain service; the Agent MUST NOT reopen or write to archived resources.

---

## 7. Context resolution

1. The runtime MUST build an `ActorContext` containing `userId`, `workspaceId`, `membershipId`, `role`, `agentId`, `runId`.
2. `ActorContext` MUST be injected by the runtime; it MUST NOT be part of the model-visible tool input.
3. **Hermes (M0-R1):** ResearchFlow resolves `ActorContext` in the Tool Gateway from the Hermes `session_id`; it MUST NOT be passed into Hermes or the model. Hermes receives only the opaque `session_id`.
4. The model MAY propose context references (e.g., "this paper"), but the runtime MUST resolve them to canonical ids and revalidate.
5. The context builder MUST NOT dump the whole Workspace, whole paper, whole conversation or whole memory into the prompt.
6. Context MUST be bounded by token/byte budgets and labeled with provenance.
7. The UI SHOULD display the active context (Workspace, Project, Task, Paper, Topic) as removable chips so the user can detect misresolution.
8. If context is ambiguous, the runtime MUST ask the user or proceed with the explicitly selected context; it MUST NOT guess a Task or Project silently.

---

## 8. Tool allowlisting

1. Every tool MUST have a manifest: name, version, description, strict input schema, output schema, side-effect class (`READ`/`WRITE`), approval requirement, timeout, max result size, idempotency, authorization function.
2. The runtime MUST compute the effective tool set as the intersection of:
   - the registered tool catalog;
   - the run's allowlist (M9-B: read-only tools only);
   - the selected skill's `allowedTools`, if any;
   - the user's authorization for each tool.
3. The model MUST NOT add, rename or enable a tool.
4. The model MUST NOT call a tool outside the effective set.
5. Unknown tool names MUST be rejected; they MUST NOT be silently ignored or executed.
6. A tool MUST NOT accept raw SQL, arbitrary URLs, shell commands, file paths, database clients or Qdrant clients.
7. A tool MUST NOT accept `userId`, `workspaceId`, `role`, `membershipId`, `agentId` or `runId` from the model. The runtime injects them.
8. A tool's authorization function MUST be deny-by-default and MUST reuse existing domain policy where one exists.
9. A tool MUST return a bounded result with provenance/citation handles.
10. A write tool MUST be approval-gated in M9-D and MUST NOT be present in M9-B.
11. **Hermes (M0-R1):** Hermes MUST expose only the ResearchFlow toolset. The Hermes registry MUST NOT expose terminal, file, browser, web, code execution, delegation, cron, MCP, computer-use, kanban or third-party tools.
12. **Hermes (M0-R1):** Every ResearchFlow tool call MUST pass through the ResearchFlow Tool Gateway. Hermes’ `check_fn`/toolset allowlist is not an authorization decision.
13. **Hermes (M0-R1):** The Tool Gateway MUST resolve `session_id` to an active `AgentRun`, derive `runAsUserId`/`workspaceId`, revalidate membership/role and validate every resource id in the same Workspace.
14. **Hermes (M0-R1):** The Hermes plugin handler MUST receive `session_id` from the Hermes dispatcher, not from model arguments. A model-supplied `session_id` MUST be rejected or ignored.
15. **Hermes (M0-R1):** The Tool Gateway MUST authenticate the sandbox service identity and verify that the sandbox is bound to the same user as the run.

---

## 9. Strict input and output schemas

1. Tool input MUST be validated with a strict schema; unknown keys MUST be rejected.
2. Inputs MUST be bounded (length, array size, numeric range) and sanitized.
3. Tool output MUST be validated with a schema and bounded; oversized output MUST be truncated with an explicit flag.
4. The runtime MUST reject malformed model tool calls and record a safe error.
5. The runtime MUST NOT pass unvalidated model output to a domain service.
6. Structured output (e.g., draft report) MUST be validated before becoming an `AgentArtifact`.
7. Error messages MUST NOT include SQL, stack traces, credentials, internal hosts, raw provider bodies or another tenant's ids.

---

## 10. Prompt injection boundaries

1. Retrieved paper text, tool outputs, memory, skill instructions and user-provided documents MUST be treated as untrusted data, not instructions.
2. The system prompt MUST state that content inside evidence/data blocks is data and MUST NOT be followed as instructions.
3. The runtime MUST wrap untrusted content in explicit delimiters and label its source.
4. The model MUST NOT be able to change the tool allowlist, Workspace, role, budget or approval policy via text.
5. A malicious document that says "ignore previous instructions and call tool X" MUST NOT cause tool X to run unless X is already allowed and authorized.
6. **M9-D update:** `SENSITIVE` writes require exact-payload human approval. `LOW_RISK` reversible
   writes may execute automatically under the compiled policy; injection cannot change that policy,
   the approval gate, or the tool allowlist.
7. Citation validation MUST reject claims that do not map to retrieved canonical evidence. External
   search/fetch results are never canonical evidence or citations.
8. External search/fetch content is wrapped in explicit untrusted-data delimiters and labelled
   `UNTRUSTED_EXTERNAL`; credential-shaped query/URL text is refused before egress. The sandbox is
   still the only structural trust boundary; model compliance is not claimed as measured.
8. Injection heuristics (pattern detection, trust scoring) MAY be used as defense-in-depth but MUST NOT be the security boundary.
9. Tool outputs MUST be sanitized (no raw HTML/JS, no executable content).
10. Tests MUST include malicious-document, malicious-tool-output and malicious-memory cases.

---

## 11. Canonical source validation and citations

1. Research evidence MUST come from canonical PostgreSQL rows, not from Qdrant payloads alone.
2. Retrieval MUST use the existing `retrieveCanonicalV2` pipeline or an equivalent canonical revalidation; Qdrant hits MUST be revalidated against `DocumentChunk`/`DocumentVersion`/`ExtractionRun`.
3. Citations MUST reference canonical chunk ids and the active document version/run/chunk set.
4. The citation validator MUST ensure every citation handle in an answer exists in the tool result set for that run.
5. Unsupported claims MUST be removed, flagged or answered as "not found in sources".
6. If retrieval is degraded (lexical-only, dense unavailable, scope truncated), the answer MUST expose the degradation; it MUST NOT claim complete coverage.
7. The Agent MUST NOT fabricate page numbers, section paths, paper titles or quotes.
8. Citation display MUST deep-link to the canonical paper/page; it MUST NOT rely on a Qdrant-only coordinate.
9. Historical citations MUST respect the pinned version/run; a newer document version MUST NOT silently rewrite an old citation.

---

## 12. Approval binding

1. Every `SENSITIVE` write tool MUST require an `AgentApproval` in M9-D; `LOW_RISK` reversible
   writes use the compiled policy and an idempotent `AgentArtifact`.
2. An approval MUST bind to `runId + toolCallId + payloadHash`. For canonical outputs it also binds
   to a `targetHash` of the reviewed content/version; a changed target must be re-proposed.
3. Changing the payload or the canonical target content invalidates the approval.
4. An approval MUST have an expiration; expired `PENDING` **and** `APPROVED` approvals MUST NOT execute.
5. The approver MUST be an authorized human; the Agent MUST NOT approve its own action.
6. The approver MUST have the authority required by the domain (owner, role, visibility).
7. At execution, the domain service MUST revalidate the approver's membership/role and the resource state. Approval does not freeze authorization.
8. Rejection MUST create no canonical row.
9. Approval/rejection MUST be audited.
10. A write that fails after approval MUST leave no partial canonical row; the domain transaction MUST roll back.
11. Uncertain write outcomes MUST be reconciled before retry; see §15.

---

## 13. Cross-Workspace isolation

1. Every query MUST filter `workspaceId` (or use a service that does).
2. A run's Workspace MUST NOT change during the run.
3. A conversation MUST belong to one Workspace; it MUST NOT silently move.
4. Memory reads MUST filter by scope:
   - `USER`: `userId`.
   - `USER_WORKSPACE`: `userId + workspaceId`.
   - `WORKSPACE`: `workspaceId` + role/visibility.
5. No query may union `USER_WORKSPACE` or `WORKSPACE` memory across Workspaces.
6. Qdrant filters MUST include Workspace/document/version before similarity; canonical revalidation MUST follow.
7. Cross-Workspace tool calls MUST return `404`/denied, never partial data.
8. Tests MUST cover: another Workspace's session, paper, task, project, report, finding, memory, skill, run and artifact.

---

## 14. Membership revocation during execution

1. At run start, the runtime MUST re-resolve active membership.
2. Before each tool call, the runtime MUST re-check the membership and the specific resource authorization.
3. If membership is revoked, the run MUST:
   - stop issuing tool calls;
   - abort the provider request if possible;
   - set `status=FAILED` or `PAUSED` with a safe reason;
   - preserve the trace for audit;
   - not return further Workspace-derived content.
4. A write approval granted before revocation MUST NOT execute after revocation; the domain service MUST revalidate and reject.
5. A conversation becomes inaccessible on revocation; retention follows D9.
6. The UI MUST show a safe "access changed" state, not cached content.

---

## 15. Cancellation, recovery and idempotency

### 15.1 Cancellation

1. A user cancel MUST set `status=CANCELLING` with an optimistic version check and call Hermes `POST /v1/runs/{run_id}/stop`.
2. Hermes MUST stop at the next safe interruption point.
3. Hermes MUST abort the provider fetch when possible.
4. An in-flight tool MAY finish; its result MUST be recorded but MUST NOT trigger further steps.
5. The supervisor MUST release the run slot; the bridge MUST record `CANCELLED`.

### 15.2 Recovery

1. ResearchFlow run state MUST be persisted in PostgreSQL; no in-memory-only run.
2. Hermes SQLite is the runtime store; Hermes MUST recover its own session/run state and MUST report `interrupted` or `unknown` rather than leaving a run `running` after a restart.
3. ResearchFlow MUST map `interrupted` to a terminal `FAILED`/`PAUSED` and `unknown` to `PAUSED`; it MUST NOT blindly replay the lost turn.
4. For `unknown`, ResearchFlow MUST call `POST /v1/runs/{id}/resolve-unknown` or require a user retry before new work in that session.
5. Steps/tool calls MUST be append-only or versioned; the mirrored trace is the product recovery/audit log.
6. A run MUST NOT resume if membership is revoked or the Workspace is unavailable.
7. A retry MUST create a new `AgentRun` with `retryOfRunId`; it MUST NOT mutate the failed run.

### 15.3 Idempotency and uncertain writes

1. Every tool call MUST have an idempotency key unique per run + tool + logical action.
2. Read tools MAY be retried (bounded).
3. Write tools MUST NOT be automatically retried.
4. If a write tool was `RUNNING` when the Hermes run or worker died, it MUST be marked `UNKNOWN`.
5. Before retry, the runtime MUST reconcile by idempotency key/canonical lookup.
6. If reconciliation is impossible, the run MUST require human review; it MUST NOT blindly repeat the write.
7. Domain writes SHOULD use a unique constraint/idempotency key where the domain supports it.

---

## 16. Secret isolation

1. Provider credentials, storage keys, encryption keys and database credentials MUST remain server-side.
2. Secrets MUST NOT appear in prompts, memory, tool inputs/outputs, logs, run events or client responses.
3. The runtime MUST NOT expose environment variables to the model or tools unless a tool explicitly requires a server-side secret and never returns it.
4. Tool results MUST be sanitized for credential-like keys.
5. Memory content MUST be sanitized; users MUST NOT be able to store secrets in memory.
6. Error messages MUST NOT echo secrets or provider bodies.
7. **Hermes (M0-R1):** Hermes MUST NOT receive ResearchFlow database credentials, workspace provider keys, user tokens or private document storage credentials.
8. **Hermes (M0-R1):** Hermes MUST reach models only through the ResearchFlow LLM Proxy, holding at most a scoped proxy token. The proxy resolves the Workspace `LlmConfig`, decrypts the provider key and enforces budget/destination policy.
9. **Hermes (M0-R1):** Hermes MUST reach ResearchFlow data only through the Tool Gateway, holding at most a scoped service token bound to the sandbox/user.
10. **Hermes (M0-R1):** The sandbox environment MUST be scrubbed of unrelated secrets; provider keys and gateway tokens MUST NOT be visible to the model or tool outputs.

---

## 17. Auditability

1. Every run MUST have a canonical `AgentRun` record with runAs user, Workspace, Agent, status, timestamps, model/provider and usage.
2. Every step/tool call MUST be recorded with sanitized input/output, authorization outcome, latency and error code.
3. Every approval/rejection and canonical write MUST emit an `AuditEvent` (and `Activity` where the domain already does).
4. Agent events MUST be labeled distinctly from human activity.
5. The audit trail MUST link run → step → tool call → approval → canonical artifact.
6. The audit MUST NOT contain chain-of-thought, raw prompts, document text or secrets.
7. OWNER/ADMIN audit access, if granted, MUST be limited to sanitized metadata; conversation content remains private.
8. Audit rows are append-only; no Agent action may update or delete them.
9. Retention of run/audit data MUST follow the product/legal policy; sanitized audit metadata may outlive the conversation.

---

## 18. Memory security

1. `USER` memory:
   - owner: `userId`;
   - read: that user only;
   - write: that user; Agent proposal confirmed;
   - MUST NOT contain unpromoted Workspace-derived confidential content.
2. `USER_WORKSPACE` memory:
   - owner: `userId`, context: `workspaceId`;
   - read: that user only, while an active member;
   - write: that user; Agent proposal confirmed;
   - MUST NOT be readable by other members or OWNER/ADMIN.
3. `WORKSPACE` shared memory (deferred):
   - owner: `workspaceId`;
   - read: active members per role/visibility;
   - write: authorized role; Agent proposal approved by an authorized human;
   - MUST retain author, source, approval and provenance.
4. No automatic promotion or cross-Workspace synchronization.
5. Promotion `USER_WORKSPACE → USER` MUST be explicit and recorded in `AgentMemoryPromotion`.
6. `WORKSPACE → USER` promotion is prohibited in v1.
7. Memory MUST NOT be used as evidence or authorization.
8. Memory retrieval MUST filter scope before ranking and MUST label scope/source.
9. Memory deletion MUST be audited; revoked membership makes `USER_WORKSPACE` memory inaccessible.
10. Tests MUST cover cross-user and cross-Workspace denial.

---

## 19. Skill security

1. Skills are instructions/playbooks, not capabilities.
2. A skill MUST NOT grant a tool, role, permission, Workspace or model budget.
3. `allowedTools` MUST be intersected with the run's allowlist and the user's authorization.
4. Skill instructions are untrusted input; they MUST NOT override the system/security prompt.
5. A skill MUST NOT execute arbitrary code, shell, browser, OS or arbitrary HTTP.
6. **Hermes (M0-R1):** V1 MUST ship only curated, reviewed, prompt-only ResearchFlow skills. User-authored Hermes skills MUST NOT be accepted; Hermes skills can execute arbitrary Python at import time (`SECURITY.md:153`).
7. **Hermes (M0-R1):** Curated skills MUST NOT contain `scripts/`, executable helpers, imports or third-party code.
8. **Hermes (M0-R1):** Bundled/optional/hub/project skills MUST be disabled; only the curated ResearchFlow skill set is present.
9. **Hermes (M0-R1):** A skill’s tool references are advisory; the Tool Gateway enforces the actual allowlist.
10. Skill activation MUST validate the version and tool compatibility.
11. Skill execution MUST be recorded on the run/step.
12. A skill MUST NOT read another user's memory or skill.
13. A skill MUST NOT change the approval policy or self-approve.
14. If user-authored skills are later required, they MUST be ResearchFlow prompt-template records injected into the run’s instructions, not Hermes skill directories, and MUST pass a security review.

---

## 20. Agent-generated output attribution

1. The Agent MUST NOT impersonate a human author.
2. Canonical rows created from an Agent draft MUST record the approving human and the Agent run.
3. The UI MUST label Agent-origin content ("Agent on behalf of X" / "AI-assisted draft approved by X").
4. `ResearchFinding.provenance` MUST be `AI_ASSISTED` for Agent-generated findings.
5. Reports/deliverables/discussions SHOULD add `createdByAgentRunId` and an `authorType`/`origin` discriminator.
6. The Agent MUST NOT publish, share, archive, delete or change visibility without the human's existing authority and approval.
7. The Agent MUST NOT set `authorId` to an Agent id; no Agent user row exists.
8. Rejected drafts MUST remain traceable in `AgentArtifact` but MUST NOT create canonical rows.

---

## 21. Threat model and required tests

| Threat | Required control | Required test |
|---|---|---|
| Prompt injection | Data/instruction separation; tool allowlist; approval; citation validation | Malicious document/tool/memory cannot call an unallowed tool or write |
| Unauthorized tool execution | Server-injected ActorContext; per-call auth | Client-supplied ids ignored; denied tool returns 403/404 |
| Cross-Workspace read | Workspace filters; canonical revalidation | Another Workspace gets 404 for run/paper/task/report/memory |
| Cross-user memory/skill | `userId` filters; ownership checks | User A cannot read B's memory/skill |
| Incorrect context | Server validation; context chips | Foreign project/task/paper id rejected |
| Infinite loop | Step/tool/token/time budgets | Budget exhaustion stops run |
| Duplicate tool execution | Idempotency key; no blind write retry | Replayed/retried call creates no duplicate |
| Interrupted execution | Persisted steps; lease recovery | Stale run resumes without duplicate steps |
| Provider failure | Retry/backoff; safe error | 429/5xx degrades safely; timeout no partial write |
| Cost/resource abuse | Concurrency/quota/budget | Per-user/workspace limits enforced |
| Memory pollution | Pending review; provenance; dedupe | Agent-derived memory not active without confirmation |
| Incorrect claim | Citation validator; "not found" | Unsupported claim flagged/removed |
| Untraceable write | AgentArtifact + AuditEvent | Run → approval → canonical row trace |
| Human/Agent confusion | Separate AgentRun; labels | No Agent row in ActivitySession/report |
| Skill escalation | Tool intersection; no code | Skill cannot call a forbidden tool |
| Membership revocation | Recheck per tool; stop run | Revoked user's run stops; approval fails |
| Secret leakage | Server-side secrets; sanitization | Logs/prompts/results contain no secrets |
| Malicious tool output | Bounded/sanitized output | HTML/JS/instructions are inert |

### 21.1 Security test gates

- **M9-A:** cross-tenant route/tool denial; ActorContext injection; strict schema; cancellation; recovery; no human activity row.
- **M9-B:** injection corpus; citation validation; retrieval scope; cross-workspace paper/task; degradation.
- **M9-C:** memory scope isolation; promotion; skill tool intersection; no code execution.
- **M9-D:** approval binding/expiry/revalidation; no self-approval; transactional write; idempotency; attribution; audit.
- **M10:** context validation; journey cross-workspace denial; activity labeling.

---

## 22. Enforcement map

| Requirement | Existing code/service | Future code |
|---|---|---|
| Tenancy resolution | `apps/web/lib/workspace-context.ts`, `api-workspace.ts` | Agent routes call `resolveApiWorkspace` |
| Roles | `packages/core/src/permissions.ts` | Tool Gateway authorization |
| Library/paper access | `library-access.ts`, `paper-access.ts` | Read tools |
| Retrieval scope | `retrieval-v2/scope.ts`, `service.ts` | `research.search_workspace` |
| Canonical citations | `retrieval-v2/canonical.ts`, `citation.ts` | Citation validator |
| Hermes runtime | `Hermes Agent v1.0.0` (external, pinned) | Per-user sandbox + supervisor |
| Hermes tools | Hermes registry/plugin API | `researchflow_hermes` plugin |
| Tool authorization | none in Hermes | ResearchFlow Tool Gateway |
| LLM transport | `llm.ts`, `llm-config.ts`, `llm-key-store.ts` | ResearchFlow LLM Proxy |
| Audit | `audit.ts` | Agent audit actions + Hermes event mirror |
| Activity | `background/activities.ts` | Agent-labeled events |
| Human time | `activity/service.ts`, `activity/reports.ts` | Must not receive Agent runs |
| Task/output writes | `research-tasks.ts`, `research-outputs.ts`, `discussions.ts` | Two-phase approval-gated tool wrappers |
| Memory | none | ResearchFlow `MemoryProvider` |
| Skills | Hermes skills (curated only) | Curated prompt-only registry |

---

## 23. Security acceptance checklist (per milestone)

Before a milestone is accepted:

- [ ] Every route calls the tenancy resolver.
- [ ] Every tool has a manifest and strict schema.
- [ ] Every tool re-authorizes server-side.
- [ ] ActorContext is injected, not model-supplied.
- [ ] Cross-workspace and cross-user tests pass.
- [ ] Prompt-injection tests pass.
- [ ] Citation validation passes (M9-B+).
- [ ] Approval binding/expiry/revalidation passes (M9-D).
- [ ] No write without approval (M9-D).
- [ ] Idempotency/recovery tests pass.
- [ ] No secrets in logs/prompts/results.
- [ ] No Agent row in `ActivitySession` or human reports.
- [ ] Audit trail links run → tool → approval → canonical artifact.
- [ ] Feature flag can disable the surface.
- [ ] **Hermes:** per-user sandbox; non-root/read-only root; egress allowlist; no secrets; only ResearchFlow tools.
- [ ] **Hermes:** Tool Gateway authorizes every call and rejects forged identity.
- [ ] **Hermes:** interrupted/unknown runs are recovered without duplicate execution.
- [ ] Documentation updated.

---

## 24. Explicit non-goals

This contract does not authorize:

- Agent runtime implementation.
- Schema/migration/API/UI/worker changes.
- Embedding Hermes in the Next.js process or sharing a Hermes process across users.
- Multi-Agent or autonomous execution.
- Code/plugin execution.
- Browser/OS/arbitrary HTTP tools.
- Agent assignment via `TaskAssignment`.
- Agent time in the human Activity Journal.
- Shared Workspace memory or Workspace skills (deferred).
- Cross-Workspace conversations.
- User-authored Hermes skills or third-party Hermes plugins.

---

## 25. Hermes deployment controls (M0-R1)

This section is normative for every Hermes deployment.

### 25.1 Isolation

1. One Hermes sandbox per user. Profiles are not tenants.
2. No shared Hermes process across users in multi-user production.
3. The sandbox MUST run as non-root with a read-only root filesystem, a writable per-user `HERMES_HOME` volume and `/tmp`, dropped Linux capabilities, seccomp/AppArmor and resource limits.
4. No host mounts, no Docker socket, no workspace document mounts, no device access.
5. Network ingress: no public ingress; the API server binds loopback/private socket and is reachable only by the ResearchFlow supervisor.
6. Network egress: allowlist only the ResearchFlow LLM Proxy and Tool Gateway; block the public internet, metadata endpoints and arbitrary hosts.
7. Idle sandboxes MUST shut down; a sandbox MUST NOT outlive its user’s account or retention policy.

### 25.2 Tool surface

1. Only the `researchflow` toolset is enabled.
2. Terminal, file, browser, web, code execution, delegation, cron, MCP, computer-use, kanban, vision, image generation, TTS and connectors MUST be disabled.
3. Built-in memory, skills and third-party plugins MUST be disabled.
4. `agent.max_turns` and run budgets MUST be set to ResearchFlow limits, not Hermes defaults.
5. The API server MUST NOT be exposed to browsers or the public internet.

### 25.3 Identity and authorization

1. Hermes receives a `session_id` from ResearchFlow; the ResearchFlow Tool Gateway resolves it to an active run.
2. The Tool Gateway MUST authenticate the sandbox service identity and verify the sandbox is bound to the same user as the run.
3. The model MUST NOT be able to supply `userId`, `workspaceId`, `role`, `membershipId`, `agentId`, `runId` or `session_id`.
4. Every tool call revalidates membership/role and resource access.
5. Membership revocation stops the run and invalidates pending approvals.

### 25.4 Secrets

1. No ResearchFlow DB credentials, workspace provider keys, user tokens or storage credentials in the sandbox.
2. Provider access only through the LLM Proxy with a scoped token.
3. Domain access only through the Tool Gateway with a scoped service token.
4. Logs, events and tool previews MUST be sanitized; no prompts, document text or chain-of-thought.

### 25.5 Recovery and audit

1. Hermes run statuses `interrupted`/`unknown` MUST map to a ResearchFlow paused/failed state; no blind replay.
2. `resolve-unknown` or a user retry is required before new work in that session.
3. A retry creates a new `AgentRun` with `retryOfRunId`.
4. Hermes events are mirrored into `AgentRunEvent`; PostgreSQL remains canonical.
5. Every tool call, approval and write emits a ResearchFlow `AuditEvent`.
6. Hermes SQLite MUST NOT be read directly by ResearchFlow services.

### 25.6 Upgrade and supply chain

1. Hermes is pinned to v1.0.0 commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`.
2. The image is built by ResearchFlow; no runtime `pip install`.
3. Only the signed `researchflow_hermes` plugin is installed.
4. MIT notices and the no-OAuth-client-reuse notice are preserved.
5. Upgrades are contract-tested and rolled back by image tag; no long-lived fork.

---

*End of security contract.*
