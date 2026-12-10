# M0 Agent Decision Phase — Final Report

**Status:** `PASS WITH DOCUMENTED LIMITATIONS`
**Date:** 2026-12-11
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m4`
**Phase:** M0 — Agent Product Decisions & Architecture Freeze
**Implementation status:** **Not started.** Documentation only.
**Historical note (M0-R1, 2026-12-11):** This report records the original M0 freeze. The M0 D10 decision (ResearchFlow-owned runtime; Hermes deferred) is **superseded** by M0-R1: ResearchFlow adopts Hermes Agent v1.0.0 as the runtime. See `audits/M0-R1-HERMES-ASSESSMENT.md`, `HERMES-INTEGRATION-ARCHITECTURE.md`, `HERMES-CUSTOMIZATION-STRATEGY.md` and `audits/M0-R1-FINAL-REPORT.md`. D1–D9 and D11 remain in force; D7/D8/D9 are amended as recorded in the M0-R1 decision record.

**Canonical package:**

- `docs/architecture/AGENT-ARCHITECTURE-DECISIONS.md`
- `docs/architecture/AGENT-IMPLEMENTATION-ROADMAP.md`
- `docs/architecture/AGENT-SECURITY-CONTRACT.md`
- `docs/architecture/audits/AGENT-SYSTEM-ARCHITECTURE-AUDIT-2026-12-11.md`
- `docs/architecture/audits/M0-EXECUTION-LOG.md`

---

## 1. Initial Git state

| Item | Value |
|---|---|
| Worktree | `/home/mehd/Researcher_Lab/paper-viewer-m4` |
| Branch | `main` |
| HEAD | `d12f1611b2f9b8685ff43aa9aba31efec48791e4` |
| Upstream | `origin/main` = same SHA; 0/0 divergence |
| Staged | none |
| Unstaged tracked | none |
| Untracked | discovery audit report only |
| Other worktrees | `paper-viewer` dirty at `ff0436b` with 14 unrelated changes; M5/M6/M7/M8 worktrees clean at their feature SHAs |

No reset, clean, broad restore, unsafe stash, branch switch of another worktree, force push or application-code change was performed.

---

## 2. Existing architecture documents inspected

- `AGENT_RUNTIME_ARCHITECTURE.md`
- `P0-product-decisions.md` §0E (D-33–D-47)
- `ARCHITECTURAL_DECISIONS.md` ADR-033–ADR-039
- `DATA_MODEL.md` §12
- `AI_RAG_ARCHITECTURE.md`
- `SECURITY_DESIGN.md` §11
- `DEVELOPMENT_ROADMAP.md` Phase 10
- `IMPLEMENTATION_PLAN.md` Phase 10 references
- `SYSTEM_ARCHITECTURE.md` Agent Runtime plane
- `UX_UI_AUDIT.md` Agent/chat findings
- `audits/AGENT-SYSTEM-ARCHITECTURE-AUDIT-2026-12-11.md`

Code was verified for names and capabilities: tenancy, permissions, library/paper access, retrieval v2, background worker, LLM client, M8 activity, canonical research outputs, tasks, discussions and schema.

---

## 3. Decisions D1–D11 — final outcomes

| ID | Final outcome |
|---|---|
| **D1** | User-owned Personal Agents only for the first release; owner-only configuration/invocation; every run bound to one Workspace; Workspace Agents deferred as a distinct later owner type. |
| **D2** | Three memory scopes: `USER`, `USER_WORKSPACE`, `WORKSPACE`. V1 implements `USER` + `USER_WORKSPACE`; shared `WORKSPACE` memory deferred. D-43's “Workspace research memory” is clarified as `USER_WORKSPACE`. |
| **D3** | `AgentRun`/`AgentStep`/`AgentToolCall`/`AgentApproval` are canonical; Agent execution never becomes a human `ActivitySession`; linked `Activity`/`AuditEvent` are labeled. |
| **D4** | No Agent in `TaskAssignment`; `AgentRun` references Task/Project; runAs human authority; contributions via approved canonical outputs; no new task model. |
| **D5** | M9-B is read-only; drafts are Agent-owned but non-canonical; writes are M9-D approval-gated; autonomy deferred. |
| **D6** | Agent draft → human approval → existing domain service → canonical record with Agent origin + approver; no impersonation; no parallel Agent research models. |
| **D7** | Built-in code skills + user-owned versioned prompt skills; no code execution; Workspace skills/marketplace deferred; skills cannot grant permissions. |
| **D8** | Reuse existing provider infrastructure behind an Agent provider port; bounded steps/tools/tokens/time; no model control of identity/authorization; no new model selection. |
| **D9** | One Personal Agent + one Workspace per conversation; no silent movement; revalidate every run/tool; history ≠ memory; revocation stops access. |
| **D10** | **Superseded by M0-R1:** ResearchFlow-owned bounded runtime was the original M0 baseline; Hermes Agent v1.0.0 is now the runtime. |
| **D11** | Multi-Agent, delegation, autonomy, unattended writes, browser/OS control, arbitrary HTTP and code execution deferred. |

Full rationale, alternatives, consequences and uncertainty: `AGENT-ARCHITECTURE-DECISIONS.md`.

---

## 4. Resolved contradictions

| Conflict | Resolution |
|---|---|
| D-41 user-owned Agent vs future Workspace Agents | Personal-only v1; Workspace Agents are a distinct later owner type; no personal `workspaceId` ownership column. |
| D-43 “Workspace research memory” ambiguity | Renamed to `USER_WORKSPACE`; added shared `WORKSPACE` scope (deferred). |
| D-39/ADR-033 Hermes vs audit internal-runtime recommendation | **Superseded by M0-R1:** Hermes v1.0.0 is the runtime; D-39 direction adopted; ADR-047 superseded by ADR-052. |
| ADR-014/D-44 cross-Workspace sessions vs D-47 isolation | V1 conversations Workspace-bound; cross-Workspace display deferred. |
| `DATA_MODEL.md` `AgentSession`/`AgentTurn` vs implementation needs | Final names: `AgentConversation`, `AgentMessage`, `AgentRun`, `AgentStep`, `AgentToolCall`, `AgentApproval`, `AgentArtifact`, `AgentRunEvent`. |
| `AI_RAG_ARCHITECTURE.md` stale “no retrieval implementation” header | Status corrected; actual retrieval v2/M6 code governs. |
| `ActivityActorType.AGENT` vs human time semantics | Agent execution uses `AgentRun`; `ActivitySession` remains human. |
| `PaperChatMessage` vs Agent conversations | `PaperChatMessage` remains legacy; new Agent conversation model. |
| D-33 hierarchy vs current flat blocks/chunks | M9-B uses canonical chunks/blocks/section paths; full hierarchy is later; no false claim. |
| Phase 9 Workspace AI vs Agent Runtime | Phase 9 is the product surface; Agent Runtime is the platform; M10 integrates. |
| D-44–D-47 open policies | V1 policies frozen in `AGENT-SECURITY-CONTRACT.md`; cost/local-model details deferred non-blocking. |
| D-42 private skills vs Workspace skills | User-private skills v1; Workspace skills deferred. |
| D-40 licensing/security | **Superseded by M0-R1:** Hermes v1.0.0 adopted; D-40 resolved for v1 (MIT, per-user sandbox, Tool Gateway, no fork). |
| M8 human time vs Agent execution | Separate records; no Agent time in human reports. |

---

## 5. Remaining open questions (non-blocking)

1. Exact retention periods for conversations, runs, memory and audit metadata (30-day default recommended for revoked `USER_WORKSPACE` memory).
2. Workspace Agent role matrix (deferred).
3. Hard USD cost cap once provider pricing is configured.
4. Conversation/skill export in v1.
5. Whether a Task page shows Agent runs to all members or only the initiator.
6. Whether read-only M9-B may create a non-canonical downloadable summary.
7. Whether `ReadingReport` needs a native provenance enum.
8. Whether shared Workspace memory is needed in the first year.

None blocks M9-A/M9-B.

---

## 6. Canonical documentation files created or updated

**Created:**

- `docs/architecture/AGENT-ARCHITECTURE-DECISIONS.md`
- `docs/architecture/AGENT-IMPLEMENTATION-ROADMAP.md`
- `docs/architecture/AGENT-SECURITY-CONTRACT.md`
- `docs/architecture/audits/M0-EXECUTION-LOG.md`
- `docs/architecture/audits/M0-FINAL-REPORT.md` (this file)

**Updated:**

- `docs/architecture/audits/AGENT-SYSTEM-ARCHITECTURE-AUDIT-2026-12-11.md`
- `docs/architecture/AGENT_RUNTIME_ARCHITECTURE.md`
- `docs/architecture/P0-product-decisions.md` (§0E.10)
- `docs/architecture/DATA_MODEL.md` (§12 note)
- `docs/architecture/AI_RAG_ARCHITECTURE.md` (status + §9 note)
- `docs/architecture/SECURITY_DESIGN.md` (§11 note)
- `docs/architecture/DEVELOPMENT_ROADMAP.md` (Phase 10 note)
- `docs/architecture/ARCHITECTURAL_DECISIONS.md` (ADR-047–ADR-051)

---

## 7. Final conceptual data model

Mandatory first-release entities (M9-A/M9-B):

| Entity | Ownership / Workspace | Key relationships | Lifecycle | Authorization boundary | Important constraints |
|---|---|---|---|---|---|
| `Agent` | User (`ownerType=USER`); no Workspace ownership column | Owner user; conversations | ACTIVE/DISABLED/ARCHIVED | Owner only | `ownerUserId` required; `workspaceId` null for USER; bounded config |
| `AgentConversation` | User + Agent + Workspace | Agent, user, optional Project/Task/Paper/Topic | ACTIVE/ARCHIVED/DELETED | Owner only, active membership | One Workspace; no silent move; private |
| `AgentMessage` | Conversation | Conversation, optional run | Persisted | Conversation owner | Role user/assistant; bounded content; citations JSON |
| `AgentRun` | User (runAs) + Workspace | Conversation, Agent, optional Project/Task | QUEUED/RUNNING/WAITING_APPROVAL/PAUSED/SUCCEEDED/FAILED/CANCELLED/EXPIRED | Conversation owner; membership revalidated | `userId` required; `workspaceId` required; budget/usage; version |
| `AgentStep` | Run | Run | PENDING/RUNNING/SUCCEEDED/FAILED/SKIPPED | Run visibility | `(runId, seq)` unique; bounded input/output |
| `AgentToolCall` | Run/Step | Run, step | PENDING/AUTHORIZED/DENIED/RUNNING/SUCCEEDED/FAILED/UNKNOWN | Run visibility | `(runId, toolName, idempotencyKey)` unique; input hash; bounded |
| `AgentRunEvent` | Run | Run | Append-only | Run visibility | `(runId, seq)` unique; replay/SSE |
| `AgentApproval` | Run/ToolCall | Run, tool call, approver | PENDING/APPROVED/REJECTED/EXPIRED | Authorized human approver | Binds run+tool+payload hash; expiry |
| `AgentArtifact` | Run | Run; optional canonical row | PROPOSED/APPROVED/REJECTED/EXECUTED/FAILED/EXPIRED | Run owner; canonical visibility after write | `canonicalType`/`canonicalId`; approval link |

Later-phase entities:

| Entity | Phase | Notes |
|---|---|---|
| `AgentMemory` | M9-C1 (`USER`, `USER_WORKSPACE`); M9-C2 (`WORKSPACE`) | Scope CHECK constraints; provenance; pending review; no auto-promotion |
| `AgentMemoryPromotion` | M9-C1 | Explicit `USER_WORKSPACE → USER`; consent/audit |
| `AgentSkill` | M9-C1 (`USER`/`SYSTEM`); M9-C2 (`WORKSPACE`) | Owner type; active version; no code execution |
| `AgentSkillVersion` | M9-C1 | Immutable instructions/tool refs/context policy/schemas |
| `AgentWorkSession` (optional) | Future | Only if Agent-time reporting is approved; never replaces `ActivitySession` |

Existing canonical entities reused: `User`, `Workspace`, `WorkspaceMembership`, `Project`, `ResearchTask`, `TaskAssignment`, `TaskDeliverable`, `ReadingReport`, `ResearchFinding`, `Discussion`, `Paper`, `WorkspacePaper`, `LibraryResource`, `Document`, `DocumentVersion`, `ExtractionRun`, `ExtractedPage`, `ExtractionBlock`, `ChunkSet`, `DocumentChunk`, `Embedding`, `Topic`, `WorkspacePaperTopic`, `TopicRelation`, `ActivitySession`, `Activity`, `AuditEvent`, `BackgroundTask`.

No parallel Project/Task/User/Workspace model is introduced.

---

## 8. Final implementation roadmap

| Milestone | Objective | Status | First usable? |
|---|---|---|---|
| **M0** | Decisions + docs | Complete | No |
| **M9-A** | Agent core: identity, conversation, run/step/tool-call, provider port, tool registry, bounded runtime, worker, streaming/replay, cancellation/recovery | Ready to start after approval | Foundation |
| **M9-B** | Read-only cited research copilot: context, retrieval, paper/topic/project/task reads, citations, run timeline, browser E2E | Planned | **Yes** |
| **M9-C1** | Personal memory (`USER`, `USER_WORKSPACE`) + built-in/user prompt skills | Planned | No |
| **M9-C2** | Shared `WORKSPACE` memory + Workspace skills | Deferred | No |
| **M9-D** | Approval-gated writes: drafts, approvals, canonical outputs, attribution, audit | Planned | No |
| **M10** | Research Journey integration: contextual invocation, run history, activity visibility, Journey links | Planned | No |

**First usable release:** M9-A + M9-B.
**Write-capable release:** M9-D (M9-C optional, parallelizable).
**No circular dependencies:** M9-B depends on M9-A; M9-C1 and M9-D depend on M9-B and may run in parallel; M9-C2 depends on M9-C1; M10 depends on M9-B + M9-D.

Full scope, exclusions, APIs, UI, tests and DoD: `AGENT-IMPLEMENTATION-ROADMAP.md`.

---

## 9. Security contract summary

The normative contract is `AGENT-SECURITY-CONTRACT.md`. Core rules:

- Every run has a human `runAsUserId`; every run is bound to one Workspace.
- The Agent is not a Workspace member and never has independent authority.
- Server injects `ActorContext`; the model cannot supply user/workspace/role.
- Tools are typed, allowlisted, schema-validated and re-authorized per call.
- Qdrant is derived; canonical PostgreSQL evidence and citations are required.
- Prompt injection is contained by data/instruction separation, tool allowlists, approval and citation validation.
- Writes are approval-gated and bound to `runId + toolCallId + payloadHash` with expiry and revalidation.
- Cross-Workspace and cross-user isolation is tested at every layer.
- Membership revocation stops further tool calls and invalidates pending approvals.
- Runs are recoverable; writes are idempotent and uncertain outcomes are reconciled, never blindly retried.
- Secrets never enter prompts, memory, logs or tool outputs.
- Agent execution is separate from human `ActivitySession`; audit/activity events are labeled.
- Memory scopes are enforced before ranking; no cross-Workspace union; no automatic promotion.
- Skills cannot grant permissions or execute code.
- Agent-generated outputs are drafts until human approval and canonical domain write; no impersonation.

---

## 10. Validation commands and results

| Check | Result |
|---|---|
| Documentation files exist | PASS — all 6 new/updated audit/decision files exist |
| Existing code/doc paths | PASS — all existing paths referenced by the new docs exist; future proposed `apps/web/lib/agent/**` and `packages/core/src/agent/**` paths are explicitly marked planned/absent |
| Code symbol names | PASS — `resolveApiWorkspace`, `getWorkspaceContext`, `retrieveCanonicalV2`, `requestChatCompletions`, `resolveLlmConfig`, `claimTask`, `TASK_WORKSPACE_POLICY`, `canAccessPaperForUser`, `resolveLibraryResourceAccessForPaper`, `ActivitySession`, `PaperChatMessage`, `ResearchFindingProvenance`, `TaskAssignment`, `TaskDeliverable`, `ReadingReport`, `ResearchFinding`, `Discussion`, `BackgroundTask` all verified in code |
| ADR numbering | PASS — new Agent ADRs are ADR-047–ADR-051; existing Library ADR-040/041 and OCR ADR-042/043 references are not overwritten |
| Cross-document consistency | PASS — D1–D11, roadmap, security contract and audit reconciliation agree |
| Roadmap cycles | PASS — no circular dependency; M9-A → M9-B → {M9-C1, M9-D}; M9-C1 → M9-C2; {M9-B, M9-D} → M10 |
| `git diff --check` | PASS |
| Full documentation diff inspected | PASS |
| Application code/schema/migration/dependency/env/runtime change | NONE — `git diff --name-only` contains only `docs/`; no Agent model, route or dependency exists |

Commands used:

```bash
git status --porcelain=v1
git diff --name-only
git diff --check
grep -R "model Agent" packages/db/prisma/schema.prisma
find apps/web/app -path '*agent*'
grep -riE "langchain|llamaindex|openai|anthropic|ai-sdk|langgraph|mcp" package.json apps/web/package.json packages/*/package.json
```

## 11. Changed files

**Created in M0 (5):**

- `docs/architecture/AGENT-ARCHITECTURE-DECISIONS.md`
- `docs/architecture/AGENT-IMPLEMENTATION-ROADMAP.md`
- `docs/architecture/AGENT-SECURITY-CONTRACT.md`
- `docs/architecture/audits/M0-EXECUTION-LOG.md`
- `docs/architecture/audits/M0-FINAL-REPORT.md`

**Included/updated (1):**

- `docs/architecture/audits/AGENT-SYSTEM-ARCHITECTURE-AUDIT-2026-12-11.md` (pre-existing untracked discovery audit; updated with M0 status and reconciliation)

**Updated (7):**

- `docs/architecture/AGENT_RUNTIME_ARCHITECTURE.md`
- `docs/architecture/P0-product-decisions.md`
- `docs/architecture/DATA_MODEL.md`
- `docs/architecture/AI_RAG_ARCHITECTURE.md`
- `docs/architecture/SECURITY_DESIGN.md`
- `docs/architecture/DEVELOPMENT_ROADMAP.md`
- `docs/architecture/ARCHITECTURAL_DECISIONS.md`

No application source, Prisma schema, migration, dependency, environment file or runtime behavior was changed.

## 12. Git commit, push, merge and remote verification

| Item | Value |
|---|---|
| Feature branch | `feat/m0-agent-decisions` |
| Feature commit | `9ca0b672ff209cf6156e4fa135444b8611512bf9` |
| Feature remote | `9ca0b672ff209cf6156e4fa135444b8611512bf9` (`origin/feat/m0-agent-decisions`) |
| Merge strategy | `git merge --no-ff` |
| Merge commit | `f7fc5a05c57a49b8ebeafa36ee66c2d7b834b3b9` |
| Post-merge tree equality | `668f1cdcd986a8bcbc87ae32596f4ad85ed328c7` (feature and `main`) |
| Remote `main` after merge | `f7fc5a05c57a49b8ebeafa36ee66c2d7b834b3b9` |
| Delivery-record commit | `152df9f385c5aae11ffbf1585d8ad65a07a6620b` |
| Final remote `main` at delivery-record commit | `152df9f385c5aae11ffbf1585d8ad65a07a6620b` (verified with `git ls-remote`; the final metadata-only record commit is reported in the final response) |

Post-merge checks: `git diff --check` PASS; working tree contains only documentation; no application code, schema, migration, dependency, environment file or runtime behavior was changed.

No force push, reset, clean, broad restore, unsafe stash or `git add .`/`-A` was used. The original dirty worktree at `paper-viewer` (`ff0436b`, 14 unrelated changes) was preserved.

## 13. Explicit confirmation

**No Agent implementation was started.** No application code, Prisma schema, migration, dependency, environment file, worker handler, API route or UI was added or modified. M0 is a documentation and decision phase only.

---

## Verdict

`PASS WITH DOCUMENTED LIMITATIONS`

The D1–D11 decisions are frozen and the implementation baseline is coherent. The documented limitations are non-blocking: shared Workspace memory/Workspace skills (M9-C2), Hermes/external runtime adoption (D-40), multi-Agent/autonomy, hard USD cost caps, local-model transport policy, and exact retention/attribution details. M9-A can start with a stable specification after the delivery record is verified.
