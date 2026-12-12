# M9-D — Approval-Gated Research Actions & Agentic Workflows — Final Report

**Verdict:** `PASS WITH DOCUMENTED LIMITATIONS`
**Date:** 2026-12-13
**Repository:** `github.com/mehdiFeghhi/ResearchFlow`
**Feature branch:** `feat/m9d-agentic-actions`
**Implementation commit:** `8bf8df2423aa2279d38238a92bdb2cd6f6dd6370`
**Baseline remote main:** `ecb837269f96421eec7495e8ab2bd99b3f345d3a` (M9-C)
**Hermes:** v1.0.0, image `researchflow/hermes-agent:1.0.0-rf.3`,
digest `sha256:23c30af4feb3fe75277dbf0f9ee0f2a7e7d148fbf6fea0699c1dc9b072d8f882`
(unchanged; runtime not rebuilt or modified)

---

## 1. Executive summary

M9-D makes the Hermes Research Agent operationally useful without giving it
independent authority. The Agent can now create and update research notes,
draft findings and reports, attach canonical citations, add task progress notes,
maintain supported task fields, create tasks, and record its actual execution
time. Publication, task assignment, and task completion are staged as
exact-payload approvals and can only be executed by the authenticated user.

The implementation extends the existing M9-A/M9-B/M9-C runtime:
`AgentRun`, `AgentStep`, `AgentToolCall`, `AgentRunEvent`, `AgentEvidence`,
`AgentApproval`, `AgentArtifact`, the Tool Gateway, the canonical domain
services, and the existing Activity journal. It does not add a second agent
runtime, approval engine, workflow engine, task system, time tracker, or
canonical research model.

| Acceptance criterion | Result |
|---|---|
| Useful authorized Agent mutations | **PASS** — 11 low-risk canonical actions |
| All operations use canonical domain services | **PASS** — see the action matrix |
| No duplicate domain or approval engine | **PASS** — zero new canonical domain tables beyond fields/citation snapshots |
| Sensitive operations require explicit approval | **PASS** — 4 sensitive actions stage `AgentApproval` |
| Approval bound to the exact payload | **PASS** — payload hash + strict re-parse + tamper test |
| Authorization revalidated at execution | **PASS** — run, conversation, Workspace, membership, resource and policy |
| Idempotency prevents duplicates | **PASS** — `AgentArtifact`/`AgentApproval` unique keys and domain no-ops |
| Prioritized workflows operate end-to-end | **PASS** — real PostgreSQL artifact/citation/approval tests; live Hermes host run deferred |
| Artifacts persist in canonical PostgreSQL models | **PASS** — ReadingReport, ResearchFinding, ResearchTask, Discussion, ActivitySession |
| Evidence and citations remain verifiable | **PASS** — validated handles + snapshots; inaccessible citations filtered on read |
| Time tracking uses existing infrastructure | **PASS** — `ActivitySession` with `actorType=AGENT`, `PENDING_REVIEW` |
| Agent activity observable | **PASS** — steps, tool calls, events, artifacts, approvals |
| Cancellation and recovery | **PASS** — run cancellation cancels approvals; expired approvals recoverable |
| Cross-user/cross-workspace isolation | **PASS** — integration security tests |
| UI exposes approvals, actions and results | **PASS** — approval panel, artifact panel, timeline, E2E |
| Existing Agent functionality operational | **PASS** — M9-A/M9-B suites 47/47 passed |
| Documentation and Git delivery complete | **PASS** — this report and §12 |

The verdict is not a plain `PASS` because the existing M9-B.6 host-level gaps
still apply (AppArmor root load, cgroup CPU delegation, Compose execution, HTTPS
browser run), and because a live Hermes → approval → domain round trip was not
executed on the host in this milestone. The approval path itself was exercised
end-to-end through the real Tool Gateway, real PostgreSQL, and a real browser
E2E test. Details are in §10.

## 2. Baseline difference

The mission reported M9-C remote main
`ecb837269f96421eec7495e8ab2bd99b3f345d3a`. The actual remote main matched that
SHA. The main checkout was clean at that SHA in
`/home/mehd/Researcher_Lab/paper-viewer-m4`.

The original worktree `/home/mehd/Researcher_Lab/paper-viewer` still had its
unrelated local changes and untracked `docs/product/`; it was not modified.
M9-D was implemented in an isolated worktree
`/home/mehd/Researcher_Lab/paper-viewer-m9d` on branch
`feat/m9d-agentic-actions`. No `reset --hard`, `clean`, force-push, broad
`git add -A`, or history rewrite was used.

## 3. Action authorization model

The server policy lives in `apps/web/lib/agent/actions/policy.ts`. Every tool
must have an entry; the gateway rejects unknown tools and policy/side-effect
mismatches.

| Category | Count | Behavior |
|---|---|---|
| Read-only | 13 | Automatic after normal read authorization |
| Reversible low-risk mutations | 11 | Automatic under the server policy, with an `AgentArtifact` claim |
| Sensitive | 4 | Never executed by the gateway; exact-payload approval required |

### Low-risk actions

`research.create_note`, `research.update_note`, `research.create_finding`,
`research.update_finding`, `research.create_report_draft`,
`research.update_report_draft`, `research.add_task_progress_note`,
`research.update_task`, `research.update_task_status`, `research.create_task`,
`research.record_task_work`.

### Sensitive actions

`research.propose_report_publication`,
`research.propose_finding_publication`,
`research.propose_task_assignment`,
`research.propose_task_completion`.

The complete permission, scope, reversibility, audit, and idempotency matrix is
in `docs/architecture/M9-D-ACTION-AUTHORIZATION-MATRIX.md`.

## 4. Canonical operations implemented

| Capability | Canonical service | Persisted model |
|---|---|---|
| Research note / report draft | `createReadingReport`, `updateReadingReport` | `ReadingReport` |
| Draft finding | `createResearchFinding`, `updateResearchFinding` | `ResearchFinding` |
| Evidence-backed claim kind | `ResearchClaimKind` field | `ResearchFinding.claimKind` |
| Canonical citation snapshots | validated `AgentEvidence` handles | `ReadingReport.citations`, `ResearchFinding.citations` |
| Task progress note | `createDiscussion` with TASK anchor | `Discussion` |
| Task create/edit/status | `createResearchTask`, `updateResearchTask`, `transitionResearchTask` | `ResearchTask` |
| Task assignment | `assignResearchTask` (approval) | `TaskAssignment` |
| Task completion | `transitionResearchTask` (approval) | `ResearchTask` |
| Report/finding publication | `publishReadingReport`, `publishResearchFinding` (approval) | `ReadingReport`, `ResearchFinding` |
| Agent work time | `recordAgentWork` | `ActivitySession` (`actorType=AGENT`) |

### Evidence and citation integrity

- A finding declares `EVIDENCE`, `INTERPRETATION`, `HYPOTHESIS`, or
  `UNVERIFIED`.
- An `EVIDENCE` finding without a validated evidence handle is rejected.
- Every handle resolves to an `AgentEvidence` row for the same run and to a
  current, readable chunk. The chunk set, document version, and extraction run
  must still agree.
- If a primary paper is supplied, it must be one of the cited sources.
- Citation snapshots store paper, document, version, chunk set, chunk, page,
  section, and a bounded excerpt.
- Reading a report/finding filters citations whose paper is no longer readable.
- A publication approval cannot invent a URL or citation; it executes the
  canonical publication service on the exact stored `reportId`/`findingId`.

## 5. Approval lifecycle

1. The Agent calls a sensitive tool.
2. The Tool Gateway validates schema, identity, Workspace, membership, and the
   coarse policy gate.
3. `stageApproval` loads the target through the canonical read service, stores
   the exact arguments, consequences, and expiry, and computes
   `sha256({tool, toolVersion, args})`.
4. An `AgentApproval` (`PENDING`) and `AgentArtifact` (`PROPOSED`) are created
   with unique idempotency keys.
5. The run is moved to `WAITING_APPROVAL` while live; `approval.requested` is
   appended to `AgentRunEvent`.
6. The UI shows the exact payload, target, consequences, and expiry.
7. The user approves or rejects through the backend decision endpoint.
8. Approval requires `requestedByUserId = runAsUserId = current user`, an
   active membership, a matching payload hash, a re-parsed schema, a valid run
   state, and the canonical domain service's own authorization.
9. On success the artifact becomes `EXECUTED` with canonical type/id; on
   failure it becomes `FAILED` with a bounded error code/message.
10. `approval.executed` / `approval.failed` are appended and audited.

Expiration: pending approvals past `AGENT_APPROVAL_TTL_MS` (default 30 minutes)
become `EXPIRED` and their artifacts `REJECTED` with `APPROVAL_EXPIRED`.
Cancellation: `cancelRun` cancels pending approvals and their artifacts.
Replay: repeated decisions do not repeat the canonical mutation.

Details: `docs/architecture/M9-D-APPROVAL-INTEGRATION.md`.

## 6. Workflows

Implemented and documented in `docs/architecture/M9-D-AGENTIC-WORKFLOWS.md`:

1. **Literature Review** — scope, paper search, evidence retrieval, synthesis,
   DRAFT report with citations, optional publication approval.
2. **Paper Analysis** — paper metadata, scoped evidence, objectives/method/
   findings/limitations, DRAFT finding with claim kind and citations.
3. **Research Gap Analysis** — Topic/Project scope, coverage comparison,
   evidence-backed vs speculative gaps, DRAFT report/findings.
4. **Task Execution** — task/project context, research material, authorized
   artifacts, progress note, real Agent time, completion proposal.

Bundled skills updated/added: `literature-review`, `paper-analysis`,
`research-gap-analysis`, `task-execution`, `paper-comparison`,
`evidence-synthesis`, `citation-verification`.

Workflow state uses the existing `AgentRun`, `AgentStep`, `AgentToolCall`,
`AgentRunEvent`, and `AgentArtifact`. No parallel workflow engine exists.

## 7. Idempotency and reliability

- Every automatic mutation claims a unique `AgentArtifact` before executing the
  domain service. A retry replays the stored result; a concurrent retry gets a
  stable conflict instead of a duplicate row.
- Every sensitive action has a unique `AgentApproval` key over run + tool call
  + payload hash.
- Publication and completion are state-idempotent; assignment is a no-op when
  the target is already the active assignee.
- Agent work time uses a deterministic session id over run + task; it updates
  the same real-interval entry instead of duplicating it.
- Cancellation, expiration, replay, and duplicate approval are covered by real
  PostgreSQL tests.
- `AgentRunEvent` remains append-only and SSE replay is unchanged. Approval
  events are ordinary `source=RESEARCHFLOW` events.

## 8. Security results

| Attack / boundary | Result |
|---|---|
| Forged user/Workspace/Project/role fields | Rejected by `assertNoIdentityFields` and strict schemas |
| Cross-user approval reuse | `FORBIDDEN` — requester and `runAsUserId` must match the decider |
| Cross-workspace write | Rejected by canonical service tenancy |
| Unauthorized task modification | Rejected by creator/assignee/OWNER-ADMIN checks |
| Approval payload modification | `CONFLICT` — recomputed hash mismatch |
| Approval replay | Replays the canonical result, does not repeat the mutation |
| Duplicate execution | Artifact/approval claim and domain no-ops |
| Cancellation during approval | Pending approvals become `CANCELLED` |
| Expired approval | `EXPIRED`, artifact `REJECTED` |
| Sensitive action through the gateway | Stages approval; never calls the manifest |
| Prompt injection in a document | Treated as data; no tool or identity grant |
| Malicious tool arguments | Strict Zod schemas, bounded sizes, identity rejection |
| Invalid citation handle | Rejected before a finding/report is written |
| Resource access revoked before decision | Membership/resource revalidated; approval refused |
| Hidden reasoning exposure | Not persisted; only bounded previews/status are stored |

No Landlock, seccomp, namespace, cgroup, or OCI isolation setting was weakened.

## 9. UI and localization

- `AgentApprovalPanel`: exact operation, target, arguments, consequences,
  expiry, approve/reject, recent decisions, backend policy note.
- `AgentArtifactsPanel`: canonical artifact links, status, failure codes.
- Activity timeline: current steps, tool status, labels, latency.
- Run history: status, error codes, cancellation/terminal states.
- Activity journal: Agent entries carry an explicit “Agent” badge in addition
  to the source label.
- `/reports?workspaceId=…` is now workspace-authoritative for artifact links.

Locales: English, Simplified Chinese, Persian, Arabic, French, German.
Persian and Arabic are RTL. New Arabic/French/German catalogs cover the full
Agent namespace; unrelated application namespaces continue to fall back to the
complete English catalog. All repository artifacts remain English-only.

## 10. Validation

### Executed

| Suite | Result |
|---|---|
| Web unit/component/integration (no DB env) | 232 files: 185 passed, 47 skipped; 2032 tests: 1531 passed, 501 skipped |
| Agent DB suites (M9-A, worker, LLM proxy, M9-B, M9-D) | 5 files, 58/58 passed |
| Core package | 22 files, 233/233 passed |
| DB package | 33 files: 17 passed, 16 skipped; 110 passed, 205 skipped |
| Hermes plugin | 8 tests: 7 passed, 1 skipped |
| Playwright — `research-outputs.spec.ts` | 4/4 passed |
| Playwright — `agent-approvals-m9d.spec.ts` | 1/1 passed |
| Workspace TypeScript lint | 4/4 projects passed |
| Next.js production build | Passed |
| Prisma schema validation | Valid |
| Prisma migration diff | No difference |
| Fresh migration deploy | Passed (`m9d_test`, `m9d_dev`) |
| `git diff --check` | Passed |

The M9-D DB suite adds 11 real-PostgreSQL tests: note creation/replay,
evidence-backed findings, invalid/foreign citations, Agent-only draft edits,
task progress notes, Agent time tracking, publication approval/cross-user
denial/payload tampering, rejection/expiration/cancellation, assignment and
completion, and a multi-tool literature-review workflow that creates a cited
DRAFT report, records task progress and Agent time, and publishes only after
approval.

### Skipped or deferred

- DB-backed web suites are skipped in the default `pnpm test` run because no
  `M9A/M9B/M9D_TEST_DATABASE_URL` is exported; they were run explicitly against
  a disposable database (57/57).
- 16 DB package suites require a database and were skipped in that package run;
  the relevant Agent DB suites were executed against PostgreSQL.
- Hermes plugin test `test_real_hermes_plugin_context_when_installed` was skipped
  because the pinned Hermes runtime is not installed in this host environment.
- A live Hermes → approval → publication browser run against the OCI sandbox
  was not executed in this milestone. The same approval path was exercised with
  the real Tool Gateway, PostgreSQL, and browser UI; the M9-B.6 host gaps
  remain the blocker for the live host run.
- External web research remains out of scope.

## 11. Known limitations

1. **Anchor scope:** existing `ReadingReport`/`ResearchFinding` models anchor to
   a Paper and/or Report, not directly to a Topic or Project. M9-D does not
   invent a second note/finding/association model. Topic/Project context is
   used for scoping and is stated in the content/run context.
2. **Citation durability:** citations are stored as validated snapshots on the
   output. They are filtered when the paper is no longer readable, but a future
   citation-verification milestone should add a first-class durable citation
   relation if the product needs long-term graph queries.
3. **Approval failure state:** a failed approved action leaves the approval
   `APPROVED` and the artifact `FAILED`; a new proposal is required to retry.
   A crash between `APPROVED` and execution leaves a `PROPOSED` artifact that a
   later decision can re-run because the implemented actions are idempotent.
4. **Partial locale catalogs:** Arabic/French/German cover the full Agent
   namespace; other pages fall back to English by design.
5. **Existing host gaps:** AppArmor root load, cgroup CPU delegation, Compose
   execution, and HTTPS browser verification remain as reported in M9-B.6.
6. **Approval UI polling:** approvals refresh on run events, page load, and
   decisions. A background tab that receives no SSE events relies on its next
   load or decision action to refresh.

## 12. Git delivery

- Feature branch: `feat/m9d-agentic-actions`
- Implementation commit: `8bf8df2423aa2279d38238a92bdb2cd6f6dd6370`
- Documentation commit: `fdc40114ef19bbb5e72e9a044b860040368ed9c3`
- Multi-tool workflow validation commit:
  `87fd38e48f87e8330699413df3350c9513ed7f8c`
- First merged main SHA: `fdc40114ef19bbb5e72e9a044b860040368ed9c3`
  (fast-forward; feature tree = main tree); later validation and metadata
  commits were also fast-forwarded.
- Final remote `main`: a docs-only SHA-metadata commit; its exact SHA is
  recorded in the delivery response and in
  `docs/reports/M9-D-EXECUTION-LOG.md`.
- Remote main was verified with `git rev-parse origin/main`.
- Merge tree equality was verified with `git diff` between the feature branch
  and `origin/main` (empty).
- The m9d worktree is clean at delivery.
- The original `/home/mehd/Researcher_Lab/paper-viewer` worktree and its
  untracked `docs/product/` directory were not modified.
