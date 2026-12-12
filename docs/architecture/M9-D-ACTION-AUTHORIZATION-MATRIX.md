# M9-D — Action Authorization Matrix

**Status:** implemented (M9-D)
**Source of truth:** `apps/web/lib/agent/actions/policy.ts`
**Enforced by:** Tool Gateway (`apps/web/lib/agent/tool-gateway.ts`), approval
service (`apps/web/lib/agent/actions/approvals.ts`), and the canonical domain
services named below.

This matrix reflects the shipped code, not a proposal. Any tool without an entry
in the server policy table is rejected before execution. The policy table is
compiled into the server bundle and is not editable by the model, a user, or a
Workspace setting.

## Categories

| Category | Meaning | Execution |
|---|---|---|
| `READ` | Authorized read of canonical data. | Automatic when the authenticated member can read the resource. |
| `LOW_RISK` | Reversible, auditable, Workspace-scoped mutation with no external side effect. | Automatic under this policy after the gateway checks identity, scope, and permissions. |
| `SENSITIVE` | Shared-record, ownership, lifecycle, or otherwise consequential mutation. | Never executed by the gateway. A pending exact-payload approval is staged; only an explicit user decision can execute it. |

## Read-only actions

All read actions are scoped to the run's server-resolved Workspace and the
authenticated `runAsUserId`. They never accept model-supplied identity,
Workspace, Project, role, or ownership values.

| Action | Canonical service | Permission | Scope | Risk | Approval | Reversibility | Audit | Idempotency |
|---|---|---|---|---|---|---|---|---|
| `research.get_run_context` | Agent run context | Active member | Run | READ | Never | Read-only | `AGENT_TOOL_CALLED` | Not applicable |
| `research.list_allowed_tools` | Agent tool catalog | Active member | Run | READ | Never | Read-only | `AGENT_TOOL_CALLED` | Not applicable |
| `research.search_papers` | Library/Paper read service | Active member with readable Library resource | Workspace | READ | Never | Read-only | `AGENT_TOOL_CALLED` | Not applicable |
| `research.get_paper` | `canAccessPaperForUser` | Active member with readable paper | Paper | READ | Never | Read-only | `AGENT_TOOL_CALLED` | Not applicable |
| `research.search_evidence` | Canonical hybrid retrieval + evidence ledger | Active member with readable paper | Workspace/Project/Paper | READ | Never | Read-only | `AGENT_TOOL_CALLED` | Evidence rows unique on `(runId, chunkId)` |
| `research.read_evidence` | Canonical evidence ledger + chunk revalidation | Active member with readable paper | Paper | READ | Never | Read-only | `AGENT_TOOL_CALLED` | Not applicable |
| `research.list_topics` | `listTopics` | Active member | Topic | READ | Never | Read-only | `AGENT_TOOL_CALLED` | Not applicable |
| `research.get_topic` | `getTopic` / `getTopicHierarchy` | Active member | Topic | READ | Never | Read-only | `AGENT_TOOL_CALLED` | Not applicable |
| `research.list_projects` | `listProjects` | Active member | Project | READ | Never | Read-only | `AGENT_TOOL_CALLED` | Not applicable |
| `research.get_project_context` | `getProjectOverview` / `listResearchTasks` | Active member | Project | READ | Never | Read-only | `AGENT_TOOL_CALLED` | Not applicable |
| `research.list_research_tasks` | `listResearchTasks` | Active member | Task | READ | Never | Read-only | `AGENT_TOOL_CALLED` | Not applicable |
| `research.get_task_context` | `getResearchTask` | Active member | Task | READ | Never | Read-only | `AGENT_TOOL_CALLED` | Not applicable |
| `research.list_library` | Library read service | Active member with readable resource scope | Workspace | READ | Never | Read-only | `AGENT_TOOL_CALLED` | Not applicable |

## Low-risk automatic mutations

Every row below requires all of: an active Workspace membership, the stated
canonical-service permission, a resource in the run's Workspace, a reversible
change, no external side effect, an audit artifact, and an `AgentArtifact`
idempotency claim created before the domain mutation.

| Action | Canonical service | Permission | Scope | Risk | Approval | Reversibility | Audit | Idempotency |
|---|---|---|---|---|---|---|---|---|
| `research.create_note` | `research-outputs.createReadingReport` | Active member | Workspace/Paper | LOW_RISK | Auto | Reversible (DRAFT) | `AGENT_ARTIFACT_CREATED` | `AgentArtifact` unique key over run + tool + canonical args hash; replays the stored result |
| `research.update_note` | `research-outputs.updateReadingReport` | Author of an Agent-created DRAFT | Paper | LOW_RISK | Auto | Reversible (DRAFT only) | `AGENT_ARTIFACT_CREATED` | Same claim key; rejects human-authored and published output |
| `research.create_finding` | `research-outputs.createResearchFinding` | Active member | Paper/Report | LOW_RISK | Auto | Reversible (DRAFT) | `AGENT_ARTIFACT_CREATED` | Same claim key; evidence handles validated and de-duplicated |
| `research.update_finding` | `research-outputs.updateResearchFinding` | Author of an Agent-created DRAFT | Paper/Report | LOW_RISK | Auto | Reversible (DRAFT only) | `AGENT_ARTIFACT_CREATED` | Same claim key; rejects human-authored and published output |
| `research.create_report_draft` | `research-outputs.createReadingReport` | Active member | Workspace/Paper | LOW_RISK | Auto | Reversible (DRAFT) | `AGENT_ARTIFACT_CREATED` | Same claim key; citations snapshotted after chunk revalidation |
| `research.update_report_draft` | `research-outputs.updateReadingReport` | Author of an Agent-created DRAFT | Workspace/Paper | LOW_RISK | Auto | Reversible (DRAFT only) | `AGENT_ARTIFACT_CREATED` | Same claim key; append is applied to the current canonical body |
| `research.add_task_progress_note` | `discussions.createDiscussion` (TASK anchor) | Active member who can read the task thread | Task | LOW_RISK | Auto | Reversible | `AGENT_ARTIFACT_CREATED` | Same claim key; one discussion message per claim |
| `research.update_task` | `research-tasks.updateResearchTask` | Task creator or OWNER/ADMIN | Task | LOW_RISK | Auto | Reversible | `AGENT_ARTIFACT_CREATED` | Same claim key; archived tasks rejected |
| `research.update_task_status` | `research-tasks.transitionResearchTask` | Assignee, creator, or OWNER/ADMIN | Task | LOW_RISK | Auto | Reversible (`TODO`/`IN_PROGRESS`/`BLOCKED`) | `AGENT_ARTIFACT_CREATED` | Same claim key; lifecycle transition precondition and conditional update |
| `research.create_task` | `research-tasks.createResearchTask` | Active member | Project/Workspace | LOW_RISK | Auto | Reversible | `AGENT_ARTIFACT_CREATED` | Same claim key; no assignment is made |
| `research.record_task_work` | `activity.recordAgentWork` | Current assignee | Task | LOW_RISK | Auto | Reversible while `PENDING_REVIEW` | `AGENT_ARTIFACT_CREATED` | Deterministic Agent session id over run + task; duration derived from the real run interval |

### Notes on low-risk boundaries

- The Agent can only update a note/report/finding if an `AgentArtifact` links
  that canonical row to a run owned by the same user. It cannot edit a human
  draft or a published record through these tools.
- `research.update_task_status` cannot reach `DONE` or `CANCELLED`. Those are
  approval-gated.
- `research.create_task` creates an unassigned task. It never assigns a person.
- `research.record_task_work` writes the existing canonical `ActivitySession`
  with `actorType=AGENT`, `actorKey=agent:<agentId>`, and
  `reviewStatus=PENDING_REVIEW`. It does not create a parallel time system and
  does not accept a model-provided duration.

## Sensitive, approval-required actions

The Tool Gateway never calls these manifests. It creates a pending
`AgentApproval` bound to the exact canonical arguments and returns an
`approval_required` tool result. `apps/web/lib/agent/actions/approvals.ts`
revalidates the run, Workspace, membership, payload hash, resource state, and
permission before executing the same manifest. Only the requesting user may
approve or reject.

| Action | Canonical service | Permission | Scope | Risk | Approval | Reversibility | Audit | Idempotency |
|---|---|---|---|---|---|---|---|---|
| `research.propose_report_publication` | `research-outputs.publishReadingReport` | Report author or OWNER/ADMIN for WORKSPACE content | Workspace | SENSITIVE | Required | Soft-irreversible (`DRAFT → PUBLISHED`) | `AGENT_APPROVAL_REQUESTED`, `AGENT_APPROVAL_DECIDED`, `AGENT_ARTIFACT_CREATED` | `AgentApproval` unique key over run + tool call + payload hash; publish is state-idempotent |
| `research.propose_finding_publication` | `research-outputs.publishResearchFinding` | Finding author or OWNER/ADMIN for WORKSPACE content | Paper/Workspace | SENSITIVE | Required | Soft-irreversible (`DRAFT → PUBLISHED`) | `AGENT_APPROVAL_REQUESTED`, `AGENT_APPROVAL_DECIDED`, `AGENT_ARTIFACT_CREATED` | Same approval key; publish is state-idempotent |
| `research.propose_task_assignment` | `research-tasks.assignResearchTask` | OWNER/ADMIN (`canAssignTasks`) | Task | SENSITIVE | Required | Reversible (history retained; previous assignment closed) | `AGENT_APPROVAL_REQUESTED`, `AGENT_APPROVAL_DECIDED`, `AGENT_ARTIFACT_CREATED` | Same approval key; no-op when the target is already the active assignee |
| `research.propose_task_completion` | `research-tasks.transitionResearchTask` | Assignee, creator, or OWNER/ADMIN | Task | SENSITIVE | Required | Soft-irreversible (`DONE` is terminal) | `AGENT_APPROVAL_REQUESTED`, `AGENT_APPROVAL_DECIDED`, `AGENT_ARTIFACT_CREATED` | Same approval key; conditional status transition, no-op when already `DONE` |

## Rejected by design

The following are not exposed as tools and cannot be reached from Hermes:
database access, shell/terminal, arbitrary HTTP or web browsing, provider or
storage credentials, direct Qdrant/MinIO access, approval mutation, membership
changes, Workspace configuration, report deletion, and task deletion. The
gateway rejects unknown tool names and any tool without a policy entry.

## Resource-context limits

The existing canonical models anchor notes, reports, and findings to a
**Paper** and/or a **Report**. They do not have a direct Topic or Project anchor
for a ReadingReport/ResearchFinding. M9-D does not invent a second note,
finding, or association model. Topic/Project context is still used to select
and scope the research, and the Agent records the scope in the content and the
run context card. Extending canonical output anchors to Topic/Project is
deferred to a future milestone with a real product decision.
