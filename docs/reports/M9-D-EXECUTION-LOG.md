# M9-D — Execution Log

Chronological record of the M9-D implementation and validation. Commands were
run in the isolated worktree `/home/mehd/Researcher_Lab/paper-viewer-m9d`.

## 1. Baseline and safety

- Verified `origin/main` at `ecb837269f96421eec7495e8ab2bd99b3f345d3a`
  (M9-C), matching the mission baseline.
- Confirmed the original worktree `/home/mehd/Researcher_Lab/paper-viewer` still
  contained unrelated changes and untracked `docs/product/`; it was not touched.
- Created worktree `/home/mehd/Researcher_Lab/paper-viewer-m9d` on branch
  `feat/m9d-agentic-actions` from `origin/main`.
- No `reset --hard`, `clean`, force-push, broad `git add`, or history rewrite.

## 2. Architecture audit

Inspected:

- M9-C final report and native memory/skills configuration.
- `Agent`, `AgentConversation`, `AgentRun`, `AgentStep`, `AgentToolCall`,
  `AgentRunEvent`, `AgentApproval`, `AgentArtifact`, `AgentEvidence`.
- `ResearchTask`, `TaskAssignment`, `ReadingReport`, `ResearchFinding`,
  `Discussion`, `ActivitySession`, `Project`, `Topic`, `Paper`, `Document`,
  `Workspace`, `WorkspaceMembership`, `AuditEvent`, `Activity`.
- Tool Gateway, tool registry, read tools, evidence ledger, answer grounding,
  Hermes client/worker/event bridge, sandbox config, plugin, skills.
- Canonical services: `research-outputs`, `research-tasks`, `projects`,
  `topic-service`, `discussions`, `activity`, `library-access`, `paper-access`.
- Existing authorization rules for tasks, outputs, discussions, projects and
  Library resources.

Findings: `AgentApproval` and `AgentArtifact` existed but were unused;
`ActivityActorType.AGENT` existed but no Agent writer; `ResearchFinding` had no
claim kind; reports/findings had no citation storage.

## 3. Implementation

- Added server policy and action classification.
- Added low-risk canonical action tools and four sensitive proposal tools.
- Added exact-payload approval staging/decision/expiry/cancel.
- Added `AgentArtifact` claim-based idempotency.
- Added evidence citation snapshots and `claimKind`.
- Added Agent work tracking through the canonical `ActivitySession`.
- Added approval/artifact APIs and UI panels.
- Added six Agent locales (English, Chinese, Persian, Arabic, French, German).
- Added workflow skills and updated existing research skills.
- Added migration `20261213010000_m9d_agentic_actions`.

## 4. Database validation

```
createdb m9d_dev
DATABASE_URL=… prisma migrate deploy       # all migrations applied
DATABASE_URL=… prisma migrate diff …       # no difference
DATABASE_URL=… prisma validate             # valid
```

A separate `m9d_test` database was created with the full migration history for
integration tests.

## 5. Test execution

```
# Web unit/component/integration (no DB URLs)
pnpm --filter @paper-viewer/web test
# 232 files: 185 passed, 47 skipped
# 2032 tests: 1531 passed, 501 skipped

# Core
pnpm --filter @paper-viewer/core test
# 22 files, 233 tests passed

# DB package
pnpm --filter @paper-viewer/db test
# 33 files: 17 passed, 16 skipped
# 315 tests: 110 passed, 205 skipped

# Agent DB suites
DATABASE_URL=… M9A_TEST_DATABASE_URL=… M9B_TEST_DATABASE_URL=… \
M9D_TEST_DATABASE_URL=… vitest run \
  lib/agent/agent-foundation.db.test.ts \
  lib/agent/worker.db.test.ts \
  lib/agent/llm-proxy.db.test.ts \
  lib/agent/agent-research.db.test.ts \
  lib/agent/actions/agent-actions.db.test.ts
# 5 files, 58 tests passed

# Hermes plugin
python3 -m unittest discover -s services/hermes-plugin/tests -v
# 8 tests: 7 passed, 1 skipped (pinned Hermes runtime absent)

# Typecheck
pnpm -r lint
# 4/4 workspace projects passed

# Production build
pnpm --filter @paper-viewer/web build
# passed

# Browser E2E
playwright test tests/research-outputs.spec.ts tests/agent-approvals-m9d.spec.ts
# 5 tests passed (4 existing report UI + 1 M9-D approval UI)
```

## 6. M9-D database scenarios exercised

`apps/web/lib/agent/actions/agent-actions.db.test.ts` (11 tests, real
PostgreSQL):

1. Create a canonical note, persist an artifact, replay without duplication.
2. Reject `EVIDENCE` findings without evidence; persist validated citations.
3. Reject invented handles and foreign-workspace papers.
4. Edit only Agent-created DRAFT notes, never a human draft.
5. Add a task progress note and record the real Agent interval once.
6. Stage publication, deny cross-user approval, reject a modified payload hash,
   approve the exact payload, replay without duplicate mutation.
7. Reject, expire, and cancel approvals without executing the action.
8. Invalidate a stored payload that was modified after proposal.
9. Gate task assignment and completion behind approval; execute as the
   requesting user.
10. Deny a non-admin member from staging task assignment.
11. Run a multi-tool literature-review workflow: create a cited DRAFT report,
    add a task progress note, record Agent work time, and publish only after
    exact approval.

## 7. Security checks

- Cross-user approval: `FORBIDDEN`.
- Modified payload hash: `CONFLICT`; report remained `DRAFT`.
- Tampered stored payload: `CONFLICT`; no execution.
- Cross-workspace paper/task: not found/forbidden.
- Sensitive tool through the gateway: returned `approval_required` without
  executing the canonical service.
- Cancellation: pending approvals became `CANCELLED`; report remained `DRAFT`.
- Expiration: approval became `EXPIRED`; report remained `DRAFT`.
- Agent work time: `actorType=AGENT`, `actorKey=agent:<agentId>`,
  `PENDING_REVIEW`, duration derived from the run interval.

## 8. Git delivery

- Implementation commit: `8bf8df2423aa2279d38238a92bdb2cd6f6dd6370`.
- Documentation commit: `fdc40114ef19bbb5e72e9a044b860040368ed9c3`.
- Multi-tool workflow validation commit:
  `87fd38e48f87e8330699413df3350c9513ed7f8c`.
- Fast-forward merged main: `87fd38e48f87e8330699413df3350c9513ed7f8c`.
- Final remote main: this docs-only SHA-metadata commit; exact SHA in the
  delivery response.
- Feature branch and main trees compared with `git diff` (empty).
- Remote main verified with `git rev-parse origin/main`.
- Worktree clean; original worktree and `docs/product/` untouched.

```sh
git worktree add -b feat/m9d-agentic-actions ../paper-viewer-m9d origin/main
git add <explicit M9-D files only>
git commit -m "feat(agent): implement M9-D approval-gated research actions"
git push -u origin feat/m9d-agentic-actions
cd ../paper-viewer-m4
git merge --ff-only feat/m9d-agentic-actions
git push origin main
git rev-parse origin/main
```
