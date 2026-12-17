# ResearchFlow — Initial Repository Inventory

**Date:** 2026-12-18 (UTC)
**Milestone:** Repository Consolidation and Release Readiness
**Primary repository:** `/home/mehd/Researcher_Lab/ResearchFlow`
**Integration baseline (`origin/main`):** `54e0cbe08cfc26352665494c924f7a71ad397528`

This inventory was collected read-only before any branch, artifact, or working-tree modification. The only operation performed before collection was `git fetch origin --prune` and `git fetch upstream --prune` to refresh remote-tracking refs. No history was rewritten, no worktree was modified, and no untracked or ignored file was removed.

---

## 1. Repository identity and baseline

| Item | Value |
|---|---|
| Repository root | `/home/mehd/Researcher_Lab/ResearchFlow` |
| Common Git directory | `/home/mehd/Researcher_Lab/ResearchFlow/.git` |
| Active branch in primary worktree | `feat/literature-discovery-galaxy` |
| Primary worktree HEAD | `69106914c2f62c8a578ba0034c8379214ac741a2` |
| Primary worktree upstream | `origin/feat/literature-discovery-galaxy` (behind 3) |
| Local `main` before consolidation | `0a851074e673ef417e9ddec9b6dcd8e323b263cc` (strict ancestor of `origin/main`, behind 43) |
| `origin/main` (verified with `git ls-remote`) | `54e0cbe08cfc26352665494c924f7a71ad397528` |
| `origin` | `https://github.com/mehdiFeghhi/ResearchFlow.git` |
| `upstream` | `https://github.com/tshi92/paper-viewer.git` (`upstream/main` = `ea36ae0f87b3f2471270175e942ca74169b3d2d2`; distinct upstream history, not used as baseline) |
| Local branches | 36 (`refs/heads`) |
| Origin remote branches | 26 (`refs/remotes/origin`, excluding `origin/HEAD`) |
| Upstream remote branches | 2 refs (`upstream/main`, symbolic `upstream/HEAD`) |
| Tags | 16 (11 `archive/*`, 5 delivery tags) |
| Stashes | 1 (`stash@{0}` — preserved M2 WIP copy) |
| Registered worktrees | 25 (primary + 24 linked; 1 detached) |
| Open pull requests | 0 |
| Merged pull requests | 39 |
| Closed, unmerged pull requests | 8 (all Dependabot PRs #10–#17) |

---

## 2. Branch classification table

All local and `origin/*` branches were compared against `origin/main` (`54e0cbe`). Every branch ref is an ancestor of `origin/main` with **0 unique commits**. "Behind" counts commits reachable from `origin/main` but not from the branch.

Classification rule for this baseline:

- **ACTIVE** — authoritative baseline (`main`) or dedicated integration workstream.
- **MERGED** — all changes are reachable from `origin/main`; no unique commits remain.
- **PROTECTED** — must remain untouched because a preserved worktree has uncommitted/untracked work, or the primary worktree depends on it.
- **OBSOLETE** — superseded with no remaining value (none required at baseline; merged unreferenced branches are removed only after verification).
- **REVIEW_REQUIRED** — cannot be safely classified (none).

`Dirty` counts modified tracked and untracked files (excluding ignored files).

| Branch | Local/Remote | Worktree | Dirty | Main Ancestry | Unique Commits | Classification | Recommended Action |
|---|---|---|---|---|---|---|---|
| `docs/m1-baseline-audit-m2-initialization` | Local | ~/worktrees/active/m2-baseline-audit | Clean | Yes (behind; ancestor of origin/main) | 0 | MERGED | Preserve local branch (checked out in preserved clean worktree); delete remote tracking branch if present |
| `docs/product-milestone-readme-visual-docs` | Local | ~/worktrees/active/product-docs-milestone | Clean | Yes (behind; ancestor of origin/main) | 0 | MERGED | Preserve local branch (checked out in preserved clean worktree); delete remote tracking branch if present |
| `docs/v0.1.0-operator-docs` | Local | ~/worktrees/active/release-docs | Clean | Yes (behind; ancestor of origin/main) | 0 | MERGED | Preserve local branch (checked out in preserved clean worktree); delete remote tracking branch if present |
| `docs/v0.1.0-release-audit` | Local | — | No worktree | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete obsolete local branch (no worktree, no unique commits) |
| `feat/cinematic-research-universe` | Local | ~/worktrees/active/feat-cinematic-universe | Clean | Yes (behind; ancestor of origin/main) | 0 | MERGED | Preserve local branch (checked out in preserved clean worktree); delete remote tracking branch if present |
| `feat/literature-discovery-galaxy` | Local | ~/ResearchFlow | Dirty (0 modified, 1 untracked) | Yes (behind; ancestor of origin/main) | 0 | PROTECTED | Primary worktree has untracked consolidation report; preserve branch/worktree untouched |
| `feat/m10c1-hermes-live-validation` | Local | ~/worktrees/active/feat-m10c1 | Dirty (3 modified, 2 untracked) | Yes (behind; ancestor of origin/main) | 0 | PROTECTED | Preserve branch and dirty worktree untouched; do not delete |
| `feat/m2-1-galaxy-redesign` | Local | ~/worktrees/active/m2-1-galaxy-redesign | Clean | Yes (behind; ancestor of origin/main) | 0 | MERGED | Preserve local branch (checked out in preserved clean worktree); delete remote tracking branch if present |
| `feat/m2-2-journey-redesign` | Local | ~/worktrees/active/m2-2-journey-redesign | Clean | Yes (behind; ancestor of origin/main) | 0 | MERGED | Preserve local branch (checked out in preserved clean worktree); delete remote tracking branch if present |
| `feat/m2-3-unified-design-system` | Local | ~/worktrees/active/m2-3-design-system | Clean | Yes (behind; ancestor of origin/main) | 0 | MERGED | Preserve local branch (checked out in preserved clean worktree); delete remote tracking branch if present |
| `feat/m2-auth-experience` | Local | ~/worktrees/active/m2-auth-experience | Clean | Yes (behind; ancestor of origin/main) | 0 | MERGED | Preserve local branch (checked out in preserved clean worktree); delete remote tracking branch if present |
| `feat/m2-visual-redesign` | Local | ~/worktrees/active/m2-visual-redesign | Clean | Yes (behind; ancestor of origin/main) | 0 | MERGED | Preserve local branch (checked out in preserved clean worktree); delete remote tracking branch if present |
| `feat/platform-product-milestone` | Local | ~/worktrees/active/product-milestone | Clean | Yes (behind; ancestor of origin/main) | 0 | MERGED | Preserve local branch (checked out in preserved clean worktree); delete remote tracking branch if present |
| `feat/researchflow-experience-transformation` | Local | ~/worktrees/active/feat-experience-transformation | Clean | Yes (behind; ancestor of origin/main) | 0 | MERGED | Preserve local branch (checked out in preserved clean worktree); delete remote tracking branch if present |
| `feat/workstation-ux-audit` | Local | ~/worktrees/active/workstation-ux | Clean | Yes (behind; ancestor of origin/main) | 0 | MERGED | Preserve local branch (checked out in preserved clean worktree); delete remote tracking branch if present |
| `fix/ci-deploy-smoke-key-entropy` | Local | ~/worktrees/active/fix-deploy-smoke-key | Clean | Yes (behind; ancestor of origin/main) | 0 | MERGED | Preserve local branch (checked out in preserved clean worktree); delete remote tracking branch if present |
| `fix/m1-container-deps` | Local | — | No worktree | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete obsolete local branch (no worktree, no unique commits) |
| `fix/m1-db-test-psql-url` | Local | — | No worktree | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete obsolete local branch (no worktree, no unique commits) |
| `fix/m1-hermes-runtime` | Local | — | No worktree | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete obsolete local branch (no worktree, no unique commits) |
| `fix/m1-qdrant-musl` | Local | — | No worktree | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete obsolete local branch (no worktree, no unique commits) |
| `fix/m1-registry-mirror` | Local | — | No worktree | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete obsolete local branch (no worktree, no unique commits) |
| `fix/m1-worker-reliability` | Local | — | No worktree | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete obsolete local branch (no worktree, no unique commits) |
| `fix/v0.1.0-agent-finalization` | Local | ~/worktrees/active/release-agent | Clean | Yes (behind; ancestor of origin/main) | 0 | MERGED | Preserve local branch (checked out in preserved clean worktree); delete remote tracking branch if present |
| `fix/v0.1.0-authz-hardening` | Local | ~/worktrees/active/release-security | Clean | Yes (behind; ancestor of origin/main) | 0 | MERGED | Preserve local branch (checked out in preserved clean worktree); delete remote tracking branch if present |
| `fix/v0.1.0-ops-safety` | Local | ~/worktrees/active/release-ops | Clean | Yes (behind; ancestor of origin/main) | 0 | MERGED | Preserve local branch (checked out in preserved clean worktree); delete remote tracking branch if present |
| `fix/v0.1.0-release-config-docs` | Local | ~/worktrees/active/release-fixes | Clean | Yes (behind; ancestor of origin/main) | 0 | MERGED | Preserve local branch (checked out in preserved clean worktree); delete remote tracking branch if present |
| `integrate/literature-discovery-galaxy` | Local | ~/worktrees/active/integration-galaxy | Clean | Yes (behind; ancestor of origin/main) | 0 | MERGED | Preserve local branch (checked out in preserved clean worktree); delete remote tracking branch if present |
| `integrate/platform-product-milestone` | Local | ~/worktrees/active/integration-product | Clean | Yes (behind; ancestor of origin/main) | 0 | MERGED | Preserve local branch (checked out in preserved clean worktree); delete remote tracking branch if present |
| `main` | Local | — | No worktree | Yes (behind; ancestor of origin/main) | 0 | ACTIVE | Fast-forward local main to origin/main; authoritative baseline |
| `release/m1-final-evidence` | Local | ~/worktrees/active/m1-release-hardening | Clean | Yes (behind; ancestor of origin/main) | 0 | MERGED | Preserve local branch (checked out in preserved clean worktree); delete remote tracking branch if present |
| `release/m1-hardening` | Local | — | No worktree | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete obsolete local branch (no worktree, no unique commits) |
| `release/m1-release-engineering` | Local | — | No worktree | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete obsolete local branch (no worktree, no unique commits) |
| `release/v0.1.0-readiness` | Local | — | No worktree | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete obsolete local branch (no worktree, no unique commits) |
| `release/v0.1.0-rehearsal` | Local | ~/worktrees/active/release-v0.1.0 | Clean | Yes (behind; ancestor of origin/main) | 0 | MERGED | Preserve local branch (checked out in preserved clean worktree); delete remote tracking branch if present |
| `validation/m1-final-candidate` | Local | — | No worktree | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete obsolete local branch (no worktree, no unique commits) |
| `wip/m2-product-vision-docling` | Local | ~/worktrees/active/wip-m2 | Dirty (10 modified, 4 untracked) | Yes (behind; ancestor of origin/main) | 0 | PROTECTED | Preserve branch and dirty worktree untouched; do not delete |
| `origin/docs/m1-baseline-audit-m2-initialization` | Remote | — | N/A | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete remote branch after verifying no open PR depends on it; commits are already in main |
| `origin/docs/product-milestone-readme-visual-docs` | Remote | — | N/A | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete remote branch after verifying no open PR depends on it; commits are already in main |
| `origin/docs/v0.1.0-operator-docs` | Remote | — | N/A | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete remote branch after verifying no open PR depends on it; commits are already in main |
| `origin/docs/v0.1.0-release-audit` | Remote | — | N/A | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete remote branch after verifying no open PR depends on it; commits are already in main |
| `origin/feat/literature-discovery-galaxy` | Remote | — | N/A | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete remote branch after verifying no open PR depends on it; commits are already in main |
| `origin/feat/m2-1-galaxy-redesign` | Remote | — | N/A | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete remote branch after verifying no open PR depends on it; commits are already in main |
| `origin/feat/m2-2-journey-redesign` | Remote | — | N/A | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete remote branch after verifying no open PR depends on it; commits are already in main |
| `origin/feat/m2-3-unified-design-system` | Remote | — | N/A | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete remote branch after verifying no open PR depends on it; commits are already in main |
| `origin/feat/m2-auth-experience` | Remote | — | N/A | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete remote branch after verifying no open PR depends on it; commits are already in main |
| `origin/feat/m2-visual-redesign` | Remote | — | N/A | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete remote branch after verifying no open PR depends on it; commits are already in main |
| `origin/feat/platform-product-milestone` | Remote | — | N/A | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete remote branch after verifying no open PR depends on it; commits are already in main |
| `origin/fix/ci-deploy-smoke-key-entropy` | Remote | — | N/A | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete remote branch after verifying no open PR depends on it; commits are already in main |
| `origin/fix/m1-container-deps` | Remote | — | N/A | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete remote branch after verifying no open PR depends on it; commits are already in main |
| `origin/fix/m1-db-test-psql-url` | Remote | — | N/A | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete remote branch after verifying no open PR depends on it; commits are already in main |
| `origin/fix/m1-hermes-runtime` | Remote | — | N/A | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete remote branch after verifying no open PR depends on it; commits are already in main |
| `origin/fix/m1-qdrant-musl` | Remote | — | N/A | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete remote branch after verifying no open PR depends on it; commits are already in main |
| `origin/fix/m1-worker-reliability` | Remote | — | N/A | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete remote branch after verifying no open PR depends on it; commits are already in main |
| `origin/fix/v0.1.0-agent-finalization` | Remote | — | N/A | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete remote branch after verifying no open PR depends on it; commits are already in main |
| `origin/fix/v0.1.0-authz-hardening` | Remote | — | N/A | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete remote branch after verifying no open PR depends on it; commits are already in main |
| `origin/fix/v0.1.0-ops-safety` | Remote | — | N/A | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete remote branch after verifying no open PR depends on it; commits are already in main |
| `origin/fix/v0.1.0-release-config-docs` | Remote | — | N/A | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete remote branch after verifying no open PR depends on it; commits are already in main |
| `origin/integrate/platform-product-milestone` | Remote | — | N/A | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete remote branch after verifying no open PR depends on it; commits are already in main |
| `origin/main` | Remote | — | N/A | Baseline (0 behind) | 0 | ACTIVE | Authoritative remote baseline; do not delete |
| `origin/release/m1-final-evidence` | Remote | — | N/A | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete remote branch after verifying no open PR depends on it; commits are already in main |
| `origin/release/m1-hardening` | Remote | — | N/A | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete remote branch after verifying no open PR depends on it; commits are already in main |
| `origin/release/m1-release-engineering` | Remote | — | N/A | Yes (behind; ancestor of origin/main) | 0 | MERGED | Delete remote branch after verifying no open PR depends on it; commits are already in main |

_Total: 36 local branches + 26 origin branches = 62 refs; all 0 unique commits._

### Branch/PR relationship notes

- All 26 `origin/*` branches except `origin/main` correspond to merged change history; no open PR references any branch (GitHub PR list has 0 open PRs).
- Several local branches additionally carry local-only merged refs not present on origin (`docs/v0.1.0-release-audit`, `fix/m1-registry-mirror`, `release/m1-hardening`, `release/m1-release-engineering`, `release/v0.1.0-readiness`, `validation/m1-final-candidate`, and the legacy milestone branches). They are ancestors of `origin/main`.
- `main` was not checked out in any worktree and was fast-forwarded to `origin/main` during Phase 3 initialization. It had zero unique commits.
- The integration branch `feat/repository-consolidation-release-readiness` was created **after** this inventory from `origin/main` in a dedicated clean worktree; it is therefore not part of the baseline branch count above.

---

## 3. Git worktrees

| Path | Branch / HEAD | Status |
|---|---|---|
| `/home/mehd/Researcher_Lab/ResearchFlow` | `feat/literature-discovery-galaxy` (`6910691`) | 1 untracked file (`docs/audits/LOCAL-REPOSITORY-CONSOLIDATION-REPORT.md`) |
| `/home/mehd/Researcher_Lab/worktrees/active/agent-runtime-demo` | detached `46ab6ea` (also tag `docs-walkthrough-2026-12`) | Clean |
| `/home/mehd/Researcher_Lab/worktrees/active/feat-cinematic-universe` | `feat/cinematic-research-universe` (`5c8102b`) | Clean |
| `/home/mehd/Researcher_Lab/worktrees/active/feat-experience-transformation` | `feat/researchflow-experience-transformation` (`9ee1d9d`) | Clean |
| `/home/mehd/Researcher_Lab/worktrees/active/feat-m10c1` | `feat/m10c1-hermes-live-validation` (`b085c72`) | **Dirty** — 3 modified, 2 untracked (5 preserved files) |
| `/home/mehd/Researcher_Lab/worktrees/active/fix-deploy-smoke-key` | `fix/ci-deploy-smoke-key-entropy` (`61388ce`) | Clean |
| `/home/mehd/Researcher_Lab/worktrees/active/integration-galaxy` | `integrate/literature-discovery-galaxy` (`b7760f2`) | Clean |
| `/home/mehd/Researcher_Lab/worktrees/active/integration-product` | `integrate/platform-product-milestone` (`d94365b`) | Clean |
| `/home/mehd/Researcher_Lab/worktrees/active/m1-release-hardening` | `release/m1-final-evidence` (`d42fda6`) | Clean |
| `/home/mehd/Researcher_Lab/worktrees/active/m2-1-galaxy-redesign` | `feat/m2-1-galaxy-redesign` (`d241dd8`) | Clean |
| `/home/mehd/Researcher_Lab/worktrees/active/m2-2-journey-redesign` | `feat/m2-2-journey-redesign` (`d6e2254`) | Clean |
| `/home/mehd/Researcher_Lab/worktrees/active/m2-3-design-system` | `feat/m2-3-unified-design-system` (`0e8f7e7`) | Clean |
| `/home/mehd/Researcher_Lab/worktrees/active/m2-auth-experience` | `feat/m2-auth-experience` (`252fbfe`) | Clean |
| `/home/mehd/Researcher_Lab/worktrees/active/m2-baseline-audit` | `docs/m1-baseline-audit-m2-initialization` (`929934d`) | Clean |
| `/home/mehd/Researcher_Lab/worktrees/active/m2-visual-redesign` | `feat/m2-visual-redesign` (`1964d20`) | Clean |
| `/home/mehd/Researcher_Lab/worktrees/active/product-docs-milestone` | `docs/product-milestone-readme-visual-docs` (`1a49740`) | Clean |
| `/home/mehd/Researcher_Lab/worktrees/active/product-milestone` | `feat/platform-product-milestone` (`b07807b`) | Clean |
| `/home/mehd/Researcher_Lab/worktrees/active/release-agent` | `fix/v0.1.0-agent-finalization` (`d8cba00`) | Clean |
| `/home/mehd/Researcher_Lab/worktrees/active/release-docs` | `docs/v0.1.0-operator-docs` (`bf8d7d7`) | Clean |
| `/home/mehd/Researcher_Lab/worktrees/active/release-fixes` | `fix/v0.1.0-release-config-docs` (`982b5bd`) | Clean |
| `/home/mehd/Researcher_Lab/worktrees/active/release-ops` | `fix/v0.1.0-ops-safety` (`cb285d0`) | Clean |
| `/home/mehd/Researcher_Lab/worktrees/active/release-security` | `fix/v0.1.0-authz-hardening` (`5b8f358`) | Clean |
| `/home/mehd/Researcher_Lab/worktrees/active/release-v0.1.0` | `release/v0.1.0-rehearsal` (`f117d67`, upstream `origin/main` behind 52) | Clean |
| `/home/mehd/Researcher_Lab/worktrees/active/wip-m2` | `wip/m2-product-vision-docling` (`ff0436b`) | **Dirty** — 10 modified, 17 untracked (27 preserved files) |
| `/home/mehd/Researcher_Lab/worktrees/active/workstation-ux` | `feat/workstation-ux-audit` (`6984b30`) | Clean |

### Protected worktrees — re-evaluated dirty state

| Worktree | Branch | Modified tracked | Untracked | Preserved files | Evaluation |
|---|---|---|---:|---:|---:|---|
| `worktrees/active/wip-m2` | `wip/m2-product-vision-docling` | 10 | 17 | 27 | Still dirty by design; matches `stash@{0}` intent and prior preservation manifest. Must remain untouched. |
| `worktrees/active/feat-m10c1` | `feat/m10c1-hermes-live-validation` | 3 | 2 | 5 | Still dirty by design. Must remain untouched. |
| `ResearchFlow` (primary) | `feat/literature-discovery-galaxy` | 0 | 1 | 1 | Untracked `docs/audits/LOCAL-REPOSITORY-CONSOLIDATION-REPORT.md` remains intact. Primary worktree preserved untouched. |

SHA-256 baselines of protected files were captured in `/tmp/opencode/wip-m2-diff-hashes.txt` (27 entries), `/tmp/opencode/feat-m10c1-diff-hashes.txt` (5 entries), and for the primary untracked report `8fca43e77f8adc351f3658eae3d9fbb61acb7949118fbf544dad4f2cf5ade87a`.

### Untracked and ignored state

Primary worktree:

- Untracked: `docs/audits/LOCAL-REPOSITORY-CONSOLIDATION-REPORT.md` (25,151 bytes, ownership: prior 2026-12-14 consolidation audit; intentionally uncommitted).
- Ignored: `.env` (mode `0600`, 443 B), `node_modules/` (859 MB), `apps/web/.next/` (1.2 GB), `apps/web/node_modules/`, `apps/web/test-results/`, `apps/web/tsconfig.tsbuildinfo`, package-level `node_modules/`.
- Local-only environment files in `/home/mehd/Researcher_Lab/env/` (`primary.env`, `m7.env`, `m12.env`, mode `0600`, dir `0700`) were not modified and are never committed.

No untracked files were removed or staged during this milestone.

---

## 4. Pull request state

| Metric | Count |
|---|---:|
| Open | 0 |
| Merged | 39 |
| Closed without merge | 8 (Dependabot #10–#17) |
| Most recent merged PR | #47 `feat(design-system): M2-3 unified Day/Night/System design system` → merge commit `54e0cbe` on 2026-12-17 |

Notable merged PRs: #42 (M1 baseline audit), #43 (M2 visual contract), #44 (Galaxy redesign), #45 (Auth experience), #46 (Journey redesign), #47 (Design system). No PR branch remains open.

---

## 5. Recent commit history (origin/main)

```text
54e0cbe Merge pull request #47 from mehdiFeghhi/feat/m2-3-unified-design-system
0e8f7e7 docs(design-system): record M2-3 PR and required check evidence
6c572e0 docs(design-system): add M2-3 candidate evidence, report and roadmap
e445cf1 feat(design-system): add unified Day/Night/System theme architecture
e603c14 Merge pull request #46 from mehdiFeghhi/feat/m2-2-journey-redesign
d6e2254 docs(journey): record M2-2 PR and required check evidence
e87b6cb docs(journey): add M2-2 candidate evidence, report and roadmap
8c02159 fix(journey): record scene initialization time once
c9796cd feat(journey): elevate Research Journey into living Persian carpet
d84a934 Merge pull request #45 from mehdiFeghhi/feat/m2-auth-experience
252fbfe docs: record auth redesign PR and check evidence
0e637c9 docs: record M2 authentication experience report and roadmap
4b06718 feat(auth): redesign sign-in and sign-up as Persian turquoise threshold
bc2c24a Merge pull request #44 from mehdiFeghhi/feat/m2-1-galaxy-redesign
d241dd8 feat(galaxy): redesign Galaxy as classical scholarly celestial atlas
ddf76b4 Merge pull request #43 from mehdiFeghhi/feat/m2-visual-redesign
1964d20 docs(m2): add visual design contract, QA baseline and Galaxy brief
ca744d6 Merge pull request #42 from mehdiFeghhi/docs/m1-baseline-audit-m2-initialization
929934d docs(release): add M1 baseline audit and M2 initialization report
8eba835 Merge pull request #41 from mehdiFeghhi/release/m1-final-evidence
```

---

## 6. Repository size and Git object statistics

| Measurement | Value |
|---|---:|
| Working directory as seen from primary (`du -sh .`) | 2.3 GB (includes ignored `.next`, `node_modules`, worktree caches) |
| `.git` directory (`du -sh .git`) | 185 MB |
| Loose objects | 1,646 objects, 109.72 MiB |
| Packed objects | 7,067 objects in 2 packs, 66.57 MiB |
| Prune-packable / garbage | 0 / 0 |
| Tracked tree (`origin/main`) | 2,210 files, 179.93 MiB (188,671,784 bytes) |
| Tracked image/video/PDF assets | 390 files, 158.42 MiB (387 PNG = 158.39 MiB; 2 PDF = 0.03 MiB; 1 SVG) |
| Untracked/ignored in primary worktree | `.next` 1.2 GB; `node_modules` 859 MB; `test-results` 8 KB |

Tracked bytes by top-level path:

| Path | Bytes | Approx. |
|---|---:|---:|
| `docs/` | 173,415,983 | 165.4 MiB |
| `apps/` | 11,267,619 | 10.7 MiB |
| `assets/` | 1,877,131 | 1.8 MiB |
| `packages/` | 1,377,041 | 1.3 MiB |
| `services/` | 227,339 | 222 KiB |
| `pnpm-lock.yaml` | 171,021 | 167 KiB |
| `deploy/` | 132,857 | 130 KiB |
| `README.md` | 58,819 | 57 KiB |

---

## 7. Largest tracked files

| Size | Path |
|---:|---|
| 1,360,964 B | `apps/web/public/pdf.worker.min.mjs` (runtime product asset for pdf.js; keep) |
| 1,309,943 B | `docs/reports/auth-visual-qa/login-success-transition-desktop-en.png` |
| 988,940 B | `docs/reports/auth-visual-qa/signup-error-desktop-en.png` |
| 966,311 B | `docs/reports/m2-visual-qa/m2-3-candidate/auth-signup-desktop-en-light.png` |
| 965,759 B | `docs/reports/auth-visual-qa/login-reduced-motion-desktop-en.png` |
| 965,252 B | `docs/audits/screenshots/carpet-living/living-09-closeup-craft.png` |
| 955,835 B | `docs/reports/m2-visual-qa/m2-1-candidate/galaxy-overview-dense-desktop-en.png` |
| 953,090 B | `docs/audits/screenshots/carpet-living/living-05-studio-tabriz.png` |
| 946,806 B | `docs/reports/auth-visual-qa/signup-desktop-en.png` |
| 945,367 B | `docs/reports/m2-visual-qa/m2-3-candidate/auth-signup-desktop-en-dark.png` |

All remaining files above ~300 KB are PNG screenshots except `apps/web/public/pdf.worker.min.mjs` and large text/JSON artifacts (`docs/architecture/audits/M9-B2-EVALUATION.json` 395 KB, locale catalogs ~150–210 KB, Prisma schema 152 KB).

---

## 8. Large binary and generated artifacts inventory (pre-cleanup)

| Path | Files | Size | Nature |
|---|---:|---:|---|
| `docs/reports/m2-visual-qa/m2-3-candidate/` | 45 (43 PNG + 2 JSON) | 21.55 MB | M2-3 final Day/Night/System evidence + manifest/theme comparison |
| `docs/audits/screenshots/ux-transformation/` | 49 | 19.83 MB | Historical experience-transformation screenshots + manifests |
| `docs/reports/m2-visual-qa/m2-2-candidate/` | 36 (32 PNG + 4 JSON) | 19.41 MB | M2-2 Journey candidate evidence (includes 12 unchanged Galaxy captures) |
| `docs/reports/auth-visual-qa/` | 20 (18 PNG + report/manifest) | 12.80 MB | Auth redesign evidence |
| `docs/reports/m2-visual-qa/m2-1-candidate/` | 27 (25 PNG + 2 JSON) | 12.78 MB | M2-1 Galaxy candidate evidence (includes 13 unchanged Journey captures) |
| `docs/audits/screenshots/carpet-spatial/` | 17 | 11.20 MB | Journey carpet spatial evolution final evidence |
| `docs/audits/screenshots/carpet-living/` | 18 | 11.02 MB | Journey living-carpet evidence |
| `docs/reports/m2-visual-qa/baseline/` | 26 (25 PNG + manifest) | 10.19 MB | M2-0 before-state QA baseline (essential baseline) |
| `docs/media/screenshots/` | 22 | 8.25 MB | README walkthrough media (referenced) |
| `docs/audits/screenshots/milestone-5/` | 31 | 6.03 MB | Historical milestone verification evidence |
| `docs/audits/screenshots/` (root files) | 23 | 5.67 MB | Historical UX audit screenshots |
| `docs/audits/screenshots/milestone-3/` | 32 | 5.44 MB | Historical milestone verification evidence |
| `docs/audits/screenshots/carpet/` | 12 | 5.22 MB | Earliest Journey carpet prototype/before-after evidence |
| `docs/audits/screenshots/milestone-4/` | 24 | 4.59 MB | Historical milestone verification evidence |
| `docs/reports/galaxy-visual-qa/` | 12 | 2.83 MB | Galaxy M1 historical evidence + README |
| `assets/screenshots/` | 10 | 1.79 MB | README/zh/deployment product screenshots (referenced) |

Findings from pre-cleanup checks:

- No tracked `node_modules`, `.next`, `dist`, `coverage`, `playwright-report`, `test-results`, temporary recordings, or log files were found.
- 13 exact-duplicate image groups exist (extra copies totaling 3.02 MB), mostly cross-milestone historical copies and two System-mode captures intentionally duplicating Light/Dark frames.
- The M2 candidate directories contain captures of surfaces that the milestone did **not** redesign: `m2-1-candidate/` includes 13 Journey captures unchanged by M2-1, and `m2-2-candidate/` includes 12 Galaxy captures unchanged by M2-2. These are candidates for intermediate-evidence reduction while retaining representative final captures and all manifests/reports.
- Historical milestone evidence is referenced by reports and remains subject to the retention policy (do not remove solely for size).

Detailed classification and before/after measurements are recorded in `ARTIFACT-AUDIT.md`.

---

## 9. Release tags and release metadata

No semantic-version (`v*`) Git tags exist. Existing tags:

| Tag | Type | Target | Purpose |
|---|---|---|---|
| `archive/main-pre-ff-2026-12-14` | lightweight | `00d39c7` | Pre-fast-forward local main archive |
| `archive/main-post-ff-2026-12-14` | lightweight | `d4f2578` | Pre-consolidation main archive |
| `archive/feat-m2-multilingual-lexical-2026-12-14` | lightweight | `ff0436b` | Archived WIP branch |
| `archive/feat-m7-private-pdf-storage-2026-12-14` | lightweight | `b600e36` | Archived milestone branch |
| `archive/feat-m10c1-hermes-live-validation-2026-12-14` | lightweight | `b085c72` | Archived M10-C branch |
| `archive/feat-m11-docker-deployment-2026-12-14` | lightweight | `b04472e` | Archived M11 branch |
| `archive/feat-m12-private-beta-2026-12-14` | lightweight | `de0db82` | Archived M12 branch |
| `archive/audit-production-readiness-2026-12-14` | lightweight | `9cbbf26` | Archived audit branch |
| `archive/docs-readme-refresh-2026-12-14` | lightweight | `849ba08` | Archived docs branch |
| `archive/docs-m12.2-image-scan-addendum-2026-12-14` | lightweight | `0e057df` | Archived docs branch |
| `archive/docs-m12.2-final-governance-2026-12-14` | lightweight | `b76bcd0` | Archived docs branch |
| `docs-walkthrough-2026-12` | lightweight | `46ab6ea` | Walkthrough media tag |
| `carpet-spatial-evolution-v1` | annotated | `897f61d` | Journey spatial-evolution delivery |
| `persian-cosmic-carpet-v1` | annotated | `e085a25` | Early Journey delivery |
| `living-persian-carpet-v1` | annotated | `c422c99` | Living Journey delivery |
| `experience-transformation-v1` | annotated | `3d5257d` | Experience-transformation delivery |

Release metadata present in the tree: `CHANGELOG.md`, `docs/release/V0.1.0-RELEASE-NOTES.md`, `V0.1.0-RELEASE-REPORT.md`, `V0.1.0-RELEASE-AUDIT.md`, `M1-FINAL-REGRESSION-REPORT.md`, `docs/release/ROADMAP.md`, `SECURITY.md`, and `docs/security/V0.1.0-SECURITY-REVIEW.md`. No release was published from this milestone; no new tag was created.

---

## 10. Safety constraints acknowledged

- No `git reset --hard`, `git clean`, force-push, broad staging, history rewrite, or dirty-worktree modification will be used.
- Preserved branches/worktrees: primary worktree (`feat/literature-discovery-galaxy`), `feat/m10c1-hermes-live-validation` (`feat-m10c1`), `wip/m2-product-vision-docling` (`wip-m2`), and all other existing linked worktrees.
- `stash@{0}` and the local-only environment files will not be dropped/changed.
