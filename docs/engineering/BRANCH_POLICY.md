# Branch Policy

**Status:** Active policy
**Owner:** Repository maintainers
**Last audited:** 2026-12-13
**Baseline:** `main` @ `b085c72df9a044977643726d9e5e498432d80ade`

This policy governs branch naming, protection, merge, retention, and deletion.
It follows the safety rules in
[`REPOSITORY_GOVERNANCE.md`](./REPOSITORY_GOVERNANCE.md): no branch is deleted
automatically, and no published history is rewritten.

---

## 1. Branch classes

| Class | Pattern | Purpose | Protected |
|---|---|---|---|
| Default | `main` | Always releasable integration branch | Yes (required) |
| Feature | `feat/<scope>` | Product or engineering work | No |
| Fix | `fix/<scope>` | Defect repair | No |
| Documentation | `docs/<scope>` | Documentation-only change | No |
| Chore | `chore/<scope>` | Tooling/maintenance without product behaviour | No |
| Release | `release/<x.y.z>` | Release stabilisation; version bump, changelog, final checks | Yes |
| Hotfix | `hotfix/<x.y.z>` | Urgent production repair from a release tag | Yes |

Rules:

- Names are lower-case, hyphen-separated, and describe one concern.
- Milestone branches may use `feat/m<N><letter>-<scope>` to match the delivery
  record, as existing branches do.
- A branch name is not evidence of ownership, activity, or safety. Merge state
  and unique commits decide deletion, never the name or age.
- One branch per concern. Do not reuse a merged branch for new work.

## 2. Protection rules

### `main`

Required configuration (currently **not applied**; see
[`SECURITY_POSTURE.md`](./SECURITY_POSTURE.md)):

- pull request required before merging;
- at least one approving review;
- dismiss stale approvals on new commits;
- require conversation resolution;
- require branches to be up to date before merging;
- require status checks: `Static checks and standard tests`,
  `PostgreSQL migrations and DB-gated tests`, `Production build`;
- block force pushes;
- block deletion;
- restrict who can push (maintainers only);
- require linear history only if the team adopts squash-only merging. The
  current history uses merge commits, so linear history is not recommended
  until that merge strategy is explicitly changed.

### `release/*` and `hotfix/*`

Same protections as `main`, plus: only the release manager merges, and the
branch is deleted only after the release tag is created and verified.

### Feature branches

No protection. They must not be force-pushed after review has started; if a
rebase is necessary, use `--force-with-lease` and request a fresh review.

## 3. Merge strategy

| Change type | Strategy | Reason |
|---|---|---|
| Milestone / multi-commit feature | Merge commit | Preserves the milestone boundary and provenance already used by the repository |
| Small fix, docs, chore | Squash merge | Keeps `main` readable |
| Release branch | Merge commit | Preserves the release cut point |
| Hotfix | Squash or merge commit, then cherry-pick to the release line | Minimises divergence |

Do not rebase a shared branch after review. Do not merge with failing required
checks. Do not merge a branch that contains another contributor's unrelated
work.

## 4. Lifecycle and retention

1. Create the branch from an up-to-date `main`.
2. Push and open a PR when the change is reviewable.
3. Keep the branch current by merge (not force-push) if `main` moves.
4. Merge only with required checks and review.
5. Delete the remote branch after merge, or archive it under §6.
6. Keep release/hotfix branches until the release is verified and the next
   release starts.

Retention guidance:

- **0–30 days after merge:** retain; useful for provenance and rework.
- **30–90 days:** archive candidates; no unique commits, no open PR, no
  workflow/deployment reference.
- **>90 days:** delete after the checklist in §5 passes, or keep with a written
  reason (for example, a branch that documents a security incident).

## 5. Deletion checklist

A branch may be deleted only when **all** of the following are true:

1. `git merge-base --is-ancestor <branch> origin/main` succeeds.
2. `git rev-list --count origin/main..<branch>` is `0`.
3. `gh pr list --state open --head <branch>` returns no PR, or GitHub is
   unavailable and the PR list was checked manually.
4. No workflow, deployment unit, script, or documentation references the
   branch name:
   `git grep -n "<branch>" -- .github deploy docs services apps packages`.
5. No release tag or GitHub Release points at the branch or its commits.
6. The branch is not `main`, `release/*`, or `hotfix/*` awaiting a release.
7. A second maintainer confirms the deletion, or the owner records the
   decision in the audit log.

Deletion commands are executed only after the checklist passes:

```bash
# Verify first
git fetch origin --prune
git merge-base --is-ancestor <branch> origin/main && echo merged
git rev-list --count origin/main..<branch>
gh pr list --state all --head <branch>

# Then delete (never force)
git push origin --delete <branch>
git branch -d <branch>
```

Never use `git branch -D`, `git push --force`, or a bulk deletion loop.

## 6. Archive instead of delete

For branches with historical value, create an annotated archive tag before
deletion:

```bash
git tag -a archive/<branch>-2026-12-13 <sha> \
  -m "Archive <branch> after merge into main"
git push origin archive/<branch>-2026-12-13
```

Archive tags are immutable and do not keep a movable branch alive. Creating
tags is a separate, explicit decision; this milestone did not create any.

## 7. Inventory at audit (2026-12-13)

All branches below are ancestors of `main` and contain **zero unique commits**.
There were **zero open pull requests**. The four closed PRs were all merged:
#1 and #2 (`feat/llm-api-key-encryption`), #3
(`feat/t3-2-extraction-persistence`), #4 (`feat/t3-3-chunk-persistence`).

| Branch | Latest SHA | Last commit | Unique commits | Merged | Open PR | Classification | Recommended action |
|---|---|---|---|---|---|---|---|
| `main` | `b085c72` | 2026-12-13 | — | — | — | Default | Protect; keep |
| `feat/llm-api-key-encryption` | `cbaca42` | 2026-12-05 | 0 | yes | no | Merged / superseded | Archive or delete after checklist |
| `feat/m0-agent-decisions` | `9ca0b67` | 2026-12-11 | 0 | yes | no | Merged | Retain 30 days, then archive |
| `feat/m0-r1-hermes-integration` | `67847fd` | 2026-12-11 | 0 | yes | no | Merged | Retain 30 days, then archive |
| `feat/m2-multilingual-lexical` | `ff0436b` | 2026-12-10 | 0 | yes | no | Merged; primary worktree branch | Do not delete while the worktree is in use |
| `feat/m3-dense-payload-v2` | `e25c6f1` | 2026-12-10 | 0 | yes | no | Merged | Archive or delete after checklist |
| `feat/m4-scale-safe-retrieval` | `570f21e` | 2026-12-10 | 0 | yes | no | Merged | Archive or delete after checklist |
| `feat/m5-embedding-service` | `1e143f9` | 2026-12-11 | 0 | yes | no | Merged | Archive or delete after checklist |
| `feat/m6-e2e-workflow` | `d1e5184` | 2026-12-11 | 0 | yes | no | Merged | Archive or delete after checklist |
| `feat/m7-private-pdf-storage` | `b600e36` | 2026-12-11 | 0 | yes | no | Merged | Archive or delete after checklist |
| `feat/m8-time-tracking` | `c134b37` | 2026-12-11 | 0 | yes | no | Merged | Archive or delete after checklist |
| `feat/m9a-hermes-foundation` | `439b82c` | 2026-12-11 | 0 | yes | no | Merged | Retain 30 days, then archive |
| `feat/m9a1-runtime-validation` | `64903a4` | 2026-12-11 | 0 | yes | no | Merged | Retain 30 days, then archive |
| `feat/m9b-research-copilot` | `6abaecd` | 2026-12-12 | 0 | yes | no | Merged | Retain 30 days, then archive |
| `feat/m9b1-copilot-completion` | `6105f0c` | 2026-12-12 | 0 | yes | no | Merged | Retain 30 days, then archive |
| `feat/m9b2-runtime-recovery` | `c06b312` | 2026-12-12 | 0 | yes | no | Merged | Retain 30 days, then archive |
| `feat/m9b3-runtime-closure` | `e62a2f3` | 2026-12-12 | 0 | yes | no | Merged | Retain 30 days, then archive |
| `feat/m9b4-oci-security` | `fb25565` | 2026-12-12 | 0 | yes | no | Merged | Retain 30 days, then archive |
| `feat/m9b5-host-security` | `1aaa629` | 2026-12-12 | 0 | yes | no | Merged | Retain 30 days, then archive |
| `feat/m9b6-deployment-readiness` | `9a3e22e` | 2026-12-12 | 0 | yes | no | Merged; deployment evidence | Retain 90 days |
| `feat/m9c-memory-skills` | `4e2c534` | 2026-12-13 | 0 | yes | no | Merged | Retain 30 days, then archive |
| `feat/m9d-agentic-actions` | `fe2e3f6` | 2026-12-13 | 0 | yes | no | Merged | Retain 30 days, then archive |
| `feat/m10a-perplexica-assessment` | `d478845` | 2026-12-13 | 0 | yes | no | Merged; current milestone | Preserve through M10 closure |
| `feat/m10b-external-search-foundation` | `54c6628` | 2026-12-13 | 0 | yes | no | Merged; current milestone | Preserve through M10 closure |
| `feat/m10c-hermes-external-search` | `b085c72` | 2026-12-13 | 0 | yes | no | Merged; current milestone | Preserve through M10 closure |
| `feat/t3-2-extraction-persistence` | `9c56dbd` | 2026-12-06 | 0 | yes | no (PR #3 merged) | Merged | Archive or delete after checklist |
| `feat/t3-3-chunk-persistence` | `0729a5a` | 2026-12-10 | 0 | yes | no (PR #4 merged) | Merged | Archive or delete after checklist |

Local-only branch not present on `origin`:

| Branch | SHA | Date | Unique commits | State | Recommended action |
|---|---|---|---|---|---|
| `feat/m10c1-hermes-live-validation` | `b085c72` | 2026-12-13 | 0 | Equal to `main`; no remote | Delete local branch after its worktree is removed |

**No deletion was performed in the M10-C.2 audit.** The inventory established
that deletion was safe in terms of merge state, but the safety checklist also
required confirmation of deployment/workflow references and owner
authorisation. Both were outside that milestone's scope.

### 7.1 M10-C.3 consolidation result

M10-C.3 verified every branch again, integrated PR #6 and the governance PR,
and deleted the merged remote branches. Final state:

- **Remote:** `main` only. No feature, fix, release, or milestone branch
  remains.
- **Local `main`:** one canonical branch, checked out in the canonical
  worktree.
- **Local branches intentionally preserved with uncommitted user work:**
  - `feat/m2-multilingual-lexical` in the primary worktree (14 unrelated
    porcelain entries);
  - `feat/m10c1-hermes-live-validation` (uncommitted M10-C.1 live-validation
    changes and scripts);
  - `feat/m7-private-pdf-storage` (worktree holds an ignored local `.env`).
- The README modernization branch was completed and merged through PR #7; its
  worktree became clean, so the branch was deleted after integration.
- These three branches contain no commits that are absent from `main`; they are
  retained only because deleting the branch would require removing or
  repurposing a worktree that holds user work.
- No remote branch is required by a workflow, deployment unit, open PR, or
  release tag.

Deletion evidence and the per-branch ledger are in the M10-C.3 final report.

## 8. Stale and duplicate branches

After M10-C.3, there are no stale remote branches. Historical branches were
fully merged, had zero unique commits, were not referenced by any open PR or
deployment, and were deleted.

- **Stale:** none remote. Any future branch older than 30 days is reviewed with
  §5; age alone is not a reason to delete.
- **Duplicates:** none detected.
- **Abandoned feature work:** no remote branch. Local deferred work is listed in
  §7.1 and is preserved, not abandoned.
- **Unknown ownership/purpose:** none.
- **Release-related:** none. There are no `release/*` branches and no tags.

## 9. Branches that must be preserved

- `main`.
- Any branch with a worktree holding uncommitted user work:
  `feat/m2-multilingual-lexical`, `feat/m10c1-hermes-live-validation`, and
  `feat/m7-private-pdf-storage`.
- M10 branches until the M10 milestone is formally closed.
- Any branch referenced by an open PR, a release record, or a deployment
  runbook.

## 10. Verification

```bash
git for-each-ref --format='%(refname:short) %(objectname:short) %(committerdate:short)' refs/remotes/origin
git merge-base --is-ancestor <branch> origin/main
git rev-list --count origin/main..<branch>
gh pr list --state open --head <branch>
git worktree list
```
