# M9-D — Agentic Research Workflows

**Status:** implemented (M9-D)
**Runtime:** Hermes v1.0.0 (`researchflow/hermes-agent:1.0.0-rf.3`)
**Execution records:** `AgentRun`, `AgentStep`, `AgentToolCall`, `AgentRunEvent`,
`AgentEvidence`, `AgentApproval`, `AgentArtifact`

M9-D does not add a workflow engine. A workflow is a documented sequence of
authorized tool calls executed by Hermes inside one `AgentRun`. ResearchFlow
persists every step, tool call, approval, artifact, and run event through the
existing M9-A/M9-B primitives.

## Shared execution guarantees

| Requirement | Implementation |
|---|---|
| Observable multi-step execution | `tool.started` / `tool.completed` projections create `AgentStep` and `AgentToolCall` rows; `AgentRunEvent` is append-only and replayed over SSE. |
| Persisted steps | `AgentStep` and `AgentToolCall` are canonical PostgreSQL rows. |
| Traceable tool calls | Gateway records `toolName`, `inputHash`, `inputPreview`, `outputPreview`, `latencyMs`, and authorization outcome. |
| Cancellation stops work | `run.status=CANCELLING` denies further tool calls; pending approvals are cancelled by `cancelRun`. |
| Failed steps survive | Failed tool calls and failed `AgentArtifact` rows keep `errorCode`/`errorMessage`; no silent deletion. |
| Retry cannot duplicate writes | `AgentArtifact.idempotencyKey` claims the action before the domain mutation; a retry replays the stored result. |
| Partial results recoverable | Drafts and progress notes are persisted as soon as created; a failed later step does not remove them. |
| User understanding | Activity timeline, artifact panel, approval panel, run history, and final answer distinguish executed work, pending approval, failure, and cancellation. |

## Workflow 1 — Literature Review

**Goal:** turn a research question into a cited DRAFT report over the
Workspace corpus.

1. `research.get_run_context` confirms the authorized Workspace, Project,
   Topic, or Task scope.
2. `research.list_library` / `research.search_papers` bound the candidate set.
3. `research.get_topic` / `research.get_project_context` add scope when present.
4. `research.search_evidence` retrieves canonical chunks; each result receives
   a stable handle (`E1`, `E2`, …) in `AgentEvidence`.
5. `research.read_evidence` reads the passages and surrounding context.
6. The model writes a structured synthesis that separates supported evidence
   from inference and names contradictions.
7. `research.create_report_draft` persists a DRAFT `ReadingReport` with the
   evidence handles in `evidenceIds`. The service revalidates every chunk and
   stores citation snapshots (paper, document, version, chunk, page, section,
   excerpt).
8. `research.update_report_draft` appends sections or adds more citations.
9. `research.propose_report_publication` stages an approval. The report remains
   `DRAFT` until the user approves the exact payload.
10. The approval UI shows the exact `reportId`, consequences, and expiry. On
    approval, `publishReadingReport` runs and `AgentArtifact` becomes
    `EXECUTED`.

**Failure/cancel:** retrieval failure leaves the draft untouched; a cancelled
run cancels any pending publication approval; a rejected approval leaves the
report `DRAFT` and the artifact `REJECTED`.

## Workflow 2 — Paper Analysis

**Goal:** analyze one paper and persist an evidence-backed DRAFT finding.

1. `research.get_run_context` and `research.get_paper`.
2. `research.search_evidence` with `scope: "paper"` and the canonical paper id.
3. `research.read_evidence` for objectives, method, evaluation, results, and
   limitations.
4. The model classifies each atomic conclusion:
   - `EVIDENCE` when the passage directly states it;
   - `INTERPRETATION` for synthesis or implication;
   - `HYPOTHESIS` for a proposed explanation;
   - `UNVERIFIED` when no canonical support exists.
5. `research.create_finding` persists a DRAFT `ResearchFinding` with
   `provenance=AI_ASSISTED`, `claimKind`, and validated citation snapshots.
6. If the claim is corrected later, `research.update_finding` edits only the
   Agent-created DRAFT and replaces citations with revalidated handles.

**Integrity rule:** an `EVIDENCE` finding is rejected unless at least one
evidence handle resolves to a current, readable chunk. If a `paperId` is
supplied with citations, that paper must be among the cited sources.

## Workflow 3 — Research Gap Analysis

**Goal:** identify evidence-backed gaps without presenting speculation as
established fact.

1. `research.get_run_context`, `research.get_project_context`, and
   `research.get_topic` establish the scope.
2. `research.search_papers` and `research.search_evidence` map the current
   approaches and limitations.
3. The model separates:
   - gaps explicitly stated by authors (citable evidence);
   - gaps inferred across papers (labelled interpretation);
   - speculative opportunities (labelled hypothesis or unverified).
4. `research.create_report_draft` stores the structured analysis with the
   supporting handles.
5. `research.create_finding` may store atomic gap claims with
   `claimKind=INTERPRETATION` or `HYPOTHESIS`.
6. Publication, if requested, follows the same approval path as Workflow 1.

**Honesty rule:** "no paper in my library" is described as a library-coverage
limitation, not a literature gap.

## Workflow 4 — Task Execution

**Goal:** perform the work requested by an assigned `ResearchTask`.

1. `research.get_run_context` and `research.get_task_context` resolve the task,
   status, assignee, dependencies, and deliverables.
2. `research.get_project_context` resolves Project scope when present.
3. The model identifies the required work and retrieves relevant papers,
   topics, and evidence.
4. Authorized artifacts:
   - `research.create_report_draft` for a report/note;
   - `research.create_finding` for atomic results;
   - `research.update_report_draft` for further sections;
   - `research.add_task_progress_note` for the task thread;
   - `research.update_task` for supported metadata.
5. `research.update_task_status` may move `TODO`/`IN_PROGRESS`/`BLOCKED`
   within the existing lifecycle if the actor is authorized.
6. `research.record_task_work` records the Agent's actual run interval against
   the assigned task as a canonical `ActivitySession`
   (`actorType=AGENT`, `reviewStatus=PENDING_REVIEW`, deterministic id).
7. `research.propose_task_completion` stages an approval. The task stays
   `IN_PROGRESS` until the user approves; only then does
   `transitionResearchTask` move it to `DONE`.

**Ownership rule:** the Agent never reassigns a task. Assignment is an
OWNER/ADMIN-only, approval-gated action.

## Bundled skills

The versioned read-only skill directory `deploy/hermes-skills/researchflow/`
now includes:

- `literature-review` — Workflow 1.
- `paper-analysis` — Workflow 2.
- `research-gap-analysis` — Workflow 3.
- `task-execution` — Workflow 4.
- `paper-comparison` — multi-paper comparison with DRAFT findings/reports.
- `evidence-synthesis` — cross-source claim synthesis.
- `citation-verification` — pre-publication citation audit.

Skills are instructions only. They cannot grant permissions; every tool call
still passes through the Tool Gateway policy, and every sensitive action still
requires a user approval.

## End-to-end test evidence

`apps/web/lib/agent/actions/agent-actions.db.test.ts` exercises real PostgreSQL
rows for note creation/replay, evidence-backed findings, citation rejection,
Agent-only draft updates, task progress notes, Agent time tracking, approval
staging, cross-user approval denial, payload tampering, publication, rejection,
expiration, run cancellation, assignment, and completion.
