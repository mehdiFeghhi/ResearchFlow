# M9-D — Approval Integration

**Status:** implemented (M9-D)
**Canonical models:** `AgentApproval`, `AgentArtifact`, `AgentToolCall`,
`AgentRunEvent`, `AgentRun`
**Services:** `apps/web/lib/agent/actions/approvals.ts`,
`apps/web/lib/agent/tool-gateway.ts`, `apps/web/lib/agent/actions/execution.ts`
**API:** `GET /api/w/[workspaceId]/agent/approvals`,
`POST /api/w/[workspaceId]/agent/approvals/[approvalId]/decision`

M9-D reuses the approval foundation created in M9-A. It does not add a second
approval engine and does not reuse Hermes' runtime approval queue for domain
decisions.

## Two distinct approvals

| Layer | Question | Owner | M9-D behavior |
|---|---|---|---|
| Runtime approval | May this Hermes tool call execute? | Hermes / Tool Gateway | Hermes runtime approval remains off; the ResearchFlow Tool Gateway authorizes every call. |
| Domain approval | Does the authenticated user authorize this consequential ResearchFlow change? | ResearchFlow | New exact-payload `AgentApproval` flow for sensitive canonical actions. |

Runtime sandbox execution and domain approval are related but not identical.
A runtime-approved tool call still cannot execute a sensitive action; the
gateway stages an approval instead.

## Lifecycle

```
Agent proposes a sensitive tool call
        |
        v
Tool Gateway validates schema + identity + Workspace + membership + policy
        |
        v
stageApproval():
  - describes the access-checked target
  - stores exact args + consequences + expiry
  - computes payloadHash = sha256({tool, toolVersion, args})
  - creates AgentApproval (PENDING) with a unique idempotencyKey
  - creates AgentArtifact (PROPOSED)
  - appends approval.requested to AgentRunEvent
  - records AGENT_APPROVAL_REQUESTED
  - updates a live run to WAITING_APPROVAL
        |
        v
User sees the exact payload, target, consequences and expiry
        |
        +---- reject ----> AgentApproval REJECTED, AgentArtifact REJECTED
        |                   approval.rejected event + audit
        |
        +---- approve ---> decideApproval():
                             1. load approval scoped to the route Workspace
                             2. require requestedBy == runAsUser == current user
                             3. recompute and compare payloadHash
                             4. reload run, conversation, Workspace, membership
                             5. reload the policy and manifest
                             6. re-parse the stored args with the strict schema
                             7. re-check the coarse policy permission
                             8. execute the same manifest, which calls the
                                canonical domain service
                             9. update AgentArtifact EXECUTED + canonical ids
                            10. append approval.executed + audit
```

Expiration and cancellation run before list/decision and on run cancellation:

- `PENDING` past `expiresAt` becomes `EXPIRED`; its artifact becomes
  `REJECTED` with `APPROVAL_EXPIRED`.
- `cancelRun` turns pending approvals into `CANCELLED` and their artifacts into
  `REJECTED` with `RUN_CANCELLED`.
- A terminal/cancelled/paused run cannot execute a pending approval.

## Exact-payload binding

`payloadHash` is computed over the canonical tool name, tool version, and the
strictly parsed argument object. The decision endpoint:

1. compares an optional client-supplied `payloadHash` with the stored hash;
2. recomputes the hash from the stored `payload.args`;
3. rejects the decision if either differs;
4. re-parses the stored args with the current Zod schema before execution.

If the payload is edited in the database (or the model could somehow change it)
the recomputed hash no longer matches and execution is refused. The user
decision is bound to the payload they saw, not to a later payload.

## Authorization invariants

- Identity is the authenticated route session; no model-supplied user,
  Workspace, Project, role, or ownership value is trusted.
- The approval row is loaded with `run.workspaceId = route workspace`.
- `requestedByUserId` and `run.runAsUserId` must both equal the deciding user.
- The deciding user must still have an ACTIVE Workspace membership.
- The target resource is reloaded through the canonical read service at staging
  and through the canonical domain service at execution.
- The coarse policy gate is re-evaluated at execution (for example,
  task assignment still requires OWNER/ADMIN).
- The Agent has no tool that can approve, reject, expire, or mutate an approval
  row.

## Idempotency

| Operation | Mechanism |
|---|---|
| Staging the same tool call twice | `AgentApproval.idempotencyKey` is unique: run + tool call + payload hash. A retry returns the existing approval/artifact. |
| Approving twice | The atomic `PENDING → APPROVED` update succeeds once. A later decision sees `APPROVED`; if the artifact is already `EXECUTED`, the canonical result is replayed. |
| Rejecting twice | A rejected/expired/cancelled approval returns the same decision state. |
| Publication retry | `publishReadingReport` / `publishResearchFinding` return the existing published row. |
| Assignment retry | The handler returns `changed=false` when the target is already the active assignee. |
| Completion retry | The handler returns the existing `DONE` task instead of transitioning twice. |
| Automatic low-risk retry | `AgentArtifact.idempotencyKey` claims the action before the domain mutation and stores the result for replay. |

A concurrent second approval decision cannot both execute: only one
`PENDING → APPROVED` update wins. A crash after `APPROVED` but before execution
leaves an `APPROVED` approval with a `PROPOSED` artifact; a later approval
attempt re-runs the same idempotent operation.

## Data model additions

M9-D adds only fields and indexes required by the existing models:

- `AgentApproval.idempotencyKey` (unique).
- `AgentArtifact.idempotencyKey` (unique), `errorCode`, `errorMessage`.
- `ResearchFinding.claimKind` and `citations`.
- `ReadingReport.citations`.
- Audit actions `AGENT_APPROVAL_REQUESTED` and `AGENT_ARTIFACT_CREATED`.

No second approval, artifact, task, report, note, or time-tracking table was
created.

## UI

`AgentApprovalPanel` shows:

- requested operation and target resource;
- exact proposed arguments;
- consequences;
- expiry;
- Approve / Reject controls;
- recent decisions and artifact errors.

The UI is not a security boundary. Both controls call the backend decision
endpoint; the server validates the user, payload hash, membership, run state,
and resource state. The UI never receives a sandbox token, provider key, or
database credential.

`AgentArtifactsPanel` lists canonical artifacts with links and error badges.
`AgentActivityTimeline` shows the tool/step status. The run event stream replays
`approval.requested`, `approval.executed`, `approval.rejected`,
`approval.expired`, `approval.cancelled`, and `approval.failed`.

## Known limitations

- A pending approval is a durable row; if the worker dies after `APPROVED` but
  before execution, the artifact can remain `PROPOSED` until a retry or manual
  operational reconciliation. The canonical action remains idempotent.
- Approval failure is recorded on the artifact and audit trail; the approval
  itself stays `APPROVED` to preserve the decision record. A new proposal is
  required to retry a failed action.
- `AgentApproval` bounds are enforced by the tool schemas, not by a separate
  payload-size cap; sensitive action payloads are identifiers and short
  metadata only.
