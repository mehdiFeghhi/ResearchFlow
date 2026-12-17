# ResearchFlow — Branch Consolidation Report

**Date:** 2026-12-18
**Baseline:** `origin/main` = `54e0cbe08cfc26352665494c924f7a71ad397528` (verified by `git ls-remote`)
**Integration branch:** `feat/repository-consolidation-release-readiness` (created from `origin/main` in `/tmp/opencode/rf-consolidation`)

## 1. Outcome summary

| Metric | Before | After Phase 1 cleanup | Planned final after PR merge |
|---|---:|---:|---:|
| Local branches (`refs/heads`) | 36 | 26 | 25 |
| Origin branches (`refs/remotes/origin`, excluding HEAD) | 26 | 1 (`main`) | 1 (`main`) |
| Total branch refs (local + origin) | 62 | 27 | 26 |
| Branches deleted | — | **36** (11 local + 25 remote) | integration feature branch removed after merge |
| Tags | 16 | 16 (unchanged) | 16 (unchanged) |
| Registered worktrees | 25 (primary + 24 linked; 1 detached) | 25 preserved + 1 integration worktree = 26 | 26 (25 preserved worktrees + clean integration worktree on `main`) |
| Stashes | 1 | 1 (unchanged) | 1 (unchanged) |

- Local `main` was fast-forwarded from `0a851074e673ef417e9ddec9b6dcd8e323b263cc` (behind 43) to `origin/main` `54e0cbe08cfc26352665494c924f7a71ad397528`. This was a strict fast-forward (verified with `git merge-base --is-ancestor main origin/main`); no history was rewritten.
- **All 62 baseline branch refs had 0 unique commits** (every ref is an ancestor of `origin/main`). There was no unmerged branch requiring cherry-pick or conflict resolution, and no branch was classified `OBSOLETE` or `REVIEW_REQUIRED`; all non-protected refs were `MERGED`. Protected worktrees were not touched.
- 25 origin branches (all except `main`) were deleted with normal non-force `git push origin --delete` after verifying: (a) every branch tip is an ancestor of `origin/main`, (b) 0 unique commits, (c) 0 open pull requests reference any branch. New head count on GitHub: **1 branch (`main`)**.
- 11 local branches not checked out in any worktree were deleted with `git branch -d` (guaranteed merged check). Local branches checked out in preserved worktrees were kept because removing them would require modifying historical worktrees.
- `git fetch origin --prune` confirmed the deleted remote-tracking refs were removed; `origin/main` remained `54e0cbe08cfc26352665494c924f7a71ad397528`.

## 2. Local branch disposition

### 2.1 Deleted local branches (11) — all merged, no worktree, 0 unique commits

| Branch | Tip SHA | Merge evidence |
|---|---|---|
| `docs/v0.1.0-release-audit` | `ba7d8d4` | Ancestor of `origin/main`; PR #28 merged; 0 unique commits |
| `fix/m1-container-deps` | `dff26f9` | Ancestor of `origin/main`; PR #36 merged; 0 unique commits |
| `fix/m1-db-test-psql-url` | `4c8096f` | Ancestor of `origin/main`; PR #39 merged; 0 unique commits |
| `fix/m1-hermes-runtime` | `a28f57a` | Ancestor of `origin/main`; PR #37 merged; 0 unique commits |
| `fix/m1-qdrant-musl` | `a0543d2` | Ancestor of `origin/main`; PR #40 merged; 0 unique commits |
| `fix/m1-registry-mirror` | `9e42152` | Ancestor of `origin/main` (same commit as PR #36 merged tip); 0 unique commits |
| `fix/m1-worker-reliability` | `b47e95f` | Ancestor of `origin/main`; PR #35 merged; 0 unique commits |
| `release/m1-hardening` | `bd0238d` | Ancestor of `origin/main`; PR #34 merged; 0 unique commits |
| `release/m1-release-engineering` | `d666165` | Ancestor of `origin/main`; PR #38 merged; 0 unique commits |
| `release/v0.1.0-readiness` | `9a8eec8` | Ancestor of `origin/main`; 0 unique commits |
| `validation/m1-final-candidate` | `f94316a` | Ancestor of `origin/main`; 0 unique commits |

### 2.2 Preserved local branches (25 after merge; all checked out in preserved worktrees except `main`)

| Branch | Worktree | Classification | Reason preserved |
|---|---|---|---|
| `main` | `/tmp/opencode/rf-consolidation` (after PR merge) | ACTIVE | Authoritative integration baseline (`= origin/main`) |
| `wip/m2-product-vision-docling` (`ff0436b`) | `worktrees/active/wip-m2` | **PROTECTED** | 10 modified + 17 untracked files (27 preserved files); `stash@{0}` also preserved; must not be touched |
| `feat/m10c1-hermes-live-validation` (`b085c72`) | `worktrees/active/feat-m10c1` | **PROTECTED** | 3 modified + 2 untracked files (5 preserved files); must not be touched |
| `feat/literature-discovery-galaxy` (`6910691`) | Primary `/home/mehd/Researcher_Lab/ResearchFlow` | **PROTECTED** | Primary worktree has untracked `docs/audits/LOCAL-REPOSITORY-CONSOLIDATION-REPORT.md`; primary worktree preserved untouched |
| `docs/m1-baseline-audit-m2-initialization` (`929934d`) | `worktrees/active/m2-baseline-audit` | MERGED | Clean historical worktree preserved; branch is checked out there |
| `docs/product-milestone-readme-visual-docs` (`1a49740`) | `worktrees/active/product-docs-milestone` | MERGED | Clean historical worktree preserved |
| `docs/v0.1.0-operator-docs` (`bf8d7d7`) | `worktrees/active/release-docs` | MERGED | Clean historical worktree preserved |
| `feat/cinematic-research-universe` (`5c8102b`) | `worktrees/active/feat-cinematic-universe` | MERGED | Clean historical worktree preserved |
| `feat/m2-1-galaxy-redesign` (`d241dd8`) | `worktrees/active/m2-1-galaxy-redesign` | MERGED | Clean historical worktree preserved |
| `feat/m2-2-journey-redesign` (`d6e2254`) | `worktrees/active/m2-2-journey-redesign` | MERGED | Clean historical worktree preserved |
| `feat/m2-3-unified-design-system` (`0e8f7e7`) | `worktrees/active/m2-3-design-system` | MERGED | Clean historical worktree preserved |
| `feat/m2-auth-experience` (`252fbfe`) | `worktrees/active/m2-auth-experience` | MERGED | Clean historical worktree preserved |
| `feat/m2-visual-redesign` (`1964d20`) | `worktrees/active/m2-visual-redesign` | MERGED | Clean historical worktree preserved |
| `feat/platform-product-milestone` (`b07807b`) | `worktrees/active/product-milestone` | MERGED | Clean historical worktree preserved |
| `feat/researchflow-experience-transformation` (`9ee1d9d`) | `worktrees/active/feat-experience-transformation` | MERGED | Clean historical worktree preserved |
| `feat/workstation-ux-audit` (`6984b30`) | `worktrees/active/workstation-ux` | MERGED | Clean historical worktree preserved |
| `fix/ci-deploy-smoke-key-entropy` (`61388ce`) | `worktrees/active/fix-deploy-smoke-key` | MERGED | Clean historical worktree preserved |
| `fix/v0.1.0-agent-finalization` (`d8cba00`) | `worktrees/active/release-agent` | MERGED | Clean historical worktree preserved |
| `fix/v0.1.0-authz-hardening` (`5b8f358`) | `worktrees/active/release-security` | MERGED | Clean historical worktree preserved |
| `fix/v0.1.0-ops-safety` (`cb285d0`) | `worktrees/active/release-ops` | MERGED | Clean historical worktree preserved |
| `fix/v0.1.0-release-config-docs` (`982b5bd`) | `worktrees/active/release-fixes` | MERGED | Clean historical worktree preserved |
| `integrate/literature-discovery-galaxy` (`b7760f2`) | `worktrees/active/integration-galaxy` | MERGED | Clean historical worktree preserved |
| `integrate/platform-product-milestone` (`d94365b`) | `worktrees/active/integration-product` | MERGED | Clean historical worktree preserved |
| `release/m1-final-evidence` (`d42fda6`) | `worktrees/active/m1-release-hardening` | MERGED | Clean historical worktree preserved |
| `release/v0.1.0-rehearsal` (`f117d67`) | `worktrees/active/release-v0.1.0` | MERGED | Clean historical worktree preserved |

Detached worktree `worktrees/active/agent-runtime-demo` at `46ab6ea` (tag `docs-walkthrough-2026-12`) is clean and was preserved untouched. `stash@{0}` was preserved.

Temporary branch `feat/repository-consolidation-release-readiness` is the active integration workstream; after PR merge the integration worktree will be switched to `main` and this short-lived local branch deleted so the final local branch count is 25 (main + 24 preserved worktree branches). Its remote branch will be deleted after merge as well (or only `main` remains).

## 3. Remote origin branch disposition (25 deleted, 1 preserved)

All 25 remote branches below were verified as ancestors of `origin/main`, had 0 unique commits, had no worktree dependency on origin itself, and were referenced by no open PR. They were deleted with a single non-force `git push origin :refs/heads/...` batch and pruned locally.

| Remote branch | Tip SHA (before deletion) |
|---|---|
| `origin/docs/m1-baseline-audit-m2-initialization` | `929934d` |
| `origin/docs/product-milestone-readme-visual-docs` | `1a49740` |
| `origin/docs/v0.1.0-operator-docs` | `bf8d7d7` |
| `origin/docs/v0.1.0-release-audit` | `ba7d8d4` |
| `origin/feat/literature-discovery-galaxy` | `b7760f2` |
| `origin/feat/m2-1-galaxy-redesign` | `d241dd8` |
| `origin/feat/m2-2-journey-redesign` | `d6e2254` |
| `origin/feat/m2-3-unified-design-system` | `0e8f7e7` |
| `origin/feat/m2-auth-experience` | `252fbfe` |
| `origin/feat/m2-visual-redesign` | `1964d20` |
| `origin/feat/platform-product-milestone` | `b07807b` |
| `origin/fix/ci-deploy-smoke-key-entropy` | `61388ce` |
| `origin/fix/m1-container-deps` | `9e42152` |
| `origin/fix/m1-db-test-psql-url` | `4c8096f` |
| `origin/fix/m1-hermes-runtime` | `a28f57a` |
| `origin/fix/m1-qdrant-musl` | `a0543d2` |
| `origin/fix/m1-worker-reliability` | `92ec7e1` |
| `origin/fix/v0.1.0-agent-finalization` | `d8cba00` |
| `origin/fix/v0.1.0-authz-hardening` | `5b8f358` |
| `origin/fix/v0.1.0-ops-safety` | `cb285d0` |
| `origin/fix/v0.1.0-release-config-docs` | `982b5bd` |
| `origin/integrate/platform-product-milestone` | `d94365b` |
| `origin/release/m1-final-evidence` | `d42fda6` |
| `origin/release/m1-hardening` | `bd0238d` |
| `origin/release/m1-release-engineering` | `d666165` |

**Preserved:** `origin/main` = `54e0cbe08cfc26352665494c924f7a71ad397528`.

Note: several local branches were older local-only refs not present on origin (e.g. `fix/m1-container-deps` local `dff26f9` was behind origin's `9e42152` which became main's merged tip). All were strict ancestors of `main` with zero unique commits, so no local work was lost. `archive/*` tags and all 16 tags remain as historical recovery points; no tag was deleted.

## 4. Unique-work and preservation verification

- Unique commit scan (`git rev-list --count origin/main..<ref>`) returned **0** for every one of the 62 baseline branch refs (local and origin).
- No cherry-pick was performed because no unmerged commits existed. No merge/rebase/history rewrite was performed.
- Protected dirty worktrees were re-evaluated before cleanup:
  - `wip-m2`: 10 modified tracked + 17 untracked = 27 files preserved; SHA-256 recorded.
  - `feat-m10c1`: 3 modified tracked + 2 untracked = 5 files preserved; SHA-256 recorded.
  - Primary `ResearchFlow`: untracked `docs/audits/LOCAL-REPOSITORY-CONSOLIDATION-REPORT.md` preserved (SHA-256 `8fca43e7…ade87a`).
- No operation risked losing work; no stop condition was triggered.
