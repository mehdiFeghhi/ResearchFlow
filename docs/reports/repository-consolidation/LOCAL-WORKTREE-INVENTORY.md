# Local Worktree Inventory

**Date:** 2026-12-18  
**Scope:** `/home/mehd/Researcher_Lab` plus registered worktree `/tmp/opencode/rf-consolidation`  
**Canonical repository:** `/home/mehd/Researcher_Lab/ResearchFlow`  
**Baseline `origin/main` during inventory:** `684353392a0d45ded2d93a105fc66131d2d999bd`  
**Status:** Read-only Phase 1/2 inventory captured before any worktree removal or branch deletion.

---

## 1. Executive summary

| Measure | Count / value |
|---|---:|
| Registered Git worktrees | **26** (1 canonical + 24 under `worktrees/active/` + 1 temporary `/tmp/opencode/rf-consolidation`) |
| Independent repositories / copies with separate Git object storage | **1** (canonical `ResearchFlow/.git` only) |
| Orphaned worktree directories | **0** |
| Worktrees with uncommitted tracked changes | **2** (`wip-m2`, `feat-m10c1`) |
| Worktrees with non-ignored untracked files | **2** (`wip-m2` 17, `feat-m10c1` 2) |
| Worktrees with unique commits | **1** (`rf-consolidation` 1 commit; all others 0) |
| Local branches | **26** (`main`, 24 other worktree/merged branches, 1 PR branch) |
| Remote branches | **2** (`main`, `docs/final-consolidation-report` from open PR #49) |
| Tags | **16** (all `archive/*` plus milestone tags) |
| Stashes | **1** (`stash@{0}` at `56147d3799c3712b3f56a606e859bb7870da1a98`) |
| Registered worktrees / metadata | 25 entries in `ResearchFlow/.git/worktrees`; `git worktree prune --dry-run -v` found no stale entries |

There was no other ResearchFlow repository copy under `/home/mehd/Researcher_Lab`: `paper-viewer`, `paper-viewer-m10c1`, and other old top-level checkouts were already absent. `/home/mehd/Researcher_Lab/archive` contains bundles, reports, and preservation evidence, not a working repository copy. `/home/mehd/Researcher_Lab/worktrees/archive` was an empty directory.

All 25 worktree entries use the shared common Git directory `/home/mehd/Researcher_Lab/ResearchFlow/.git`. The `feat-m10c1` worktree's admin directory retains the legacy name `paper-viewer-m10c1`, but it was correctly registered and listed by Git.

---

## 2. Registered worktree inventory

Sizes are `du -sk` values captured for each directory individually. Worktree `node_modules` directories contain pnpm hardlinks shared with the pnpm store and/or other worktrees, so individual sizes are **not additive**; see §5.

| Path | Repo identity / registration | Branch / HEAD | Dirty (M/U) | Unique commits | Size (KiB) | Largest subdirectories | Recommended disposition |
|---|---|---|---|---:|---:|---|---|
| `/home/mehd/Researcher_Lab/ResearchFlow` | Canonical repo common Git dir; registered | `feat/literature-discovery-galaxy` / `69106914c2f6` | 0/0 | 0 | 2,389,648 | `apps/web/.next` 1.2G; `node_modules` 859M; `.git` 185M | Keep canonical; switch to `main`, clean obsolete build output |
| `/home/mehd/Researcher_Lab/worktrees/active/agent-runtime-demo` | Shared `/home/mehd/Researcher_Lab/ResearchFlow/.git`; registered | detached / `46ab6ea65eed` | 0/0 | 0 | 1,173,760 | `node_modules` 859M; `apps/web/.next` 188M; `docs` 82M; local `.env` | Remove: clean, all commits already in `origin/main` |
| `/home/mehd/Researcher_Lab/worktrees/active/feat-cinematic-universe` | Shared `/home/mehd/Researcher_Lab/ResearchFlow/.git`; registered | `feat/cinematic-research-universe` / `5c8102bb11b1` | 0/0 | 0 | 1,764,820 | `node_modules` 854M; `apps/web/.next` 806M; `docs` 42M; `.playwright-mcp` 7.0M | Remove: clean, all commits already in `origin/main` |
| `/home/mehd/Researcher_Lab/worktrees/active/feat-experience-transformation` | Shared `/home/mehd/Researcher_Lab/ResearchFlow/.git`; registered | `feat/researchflow-experience-transformation` / `9ee1d9d01db5` | 0/0 | 0 | 1,767,300 | `node_modules` 854M; `apps/web/.next` 843M; `docs` 14M | Remove: clean, all commits already in `origin/main` |
| `/home/mehd/Researcher_Lab/worktrees/active/feat-m10c1` | Shared `/home/mehd/Researcher_Lab/ResearchFlow/.git`; registered | `feat/m10c1-hermes-live-validation` / `b085c72df9a0` | 3/2 | 0 | 955,948 | `node_modules` 805M; `apps/web/.next` 107M; `apps` 117M; `docs` 7.7M | Archive verified WIP, then remove; preserve tag/stash |
| `/home/mehd/Researcher_Lab/worktrees/active/fix-deploy-smoke-key` | Shared `/home/mehd/Researcher_Lab/ResearchFlow/.git`; registered | `fix/ci-deploy-smoke-key-entropy` / `61388ce13382` | 0/0 | 0 | 102,056 | `docs` 82M; `apps` 14M (no node_modules) | Remove: clean, all commits already in `origin/main` |
| `/home/mehd/Researcher_Lab/worktrees/active/integration-galaxy` | Shared `/home/mehd/Researcher_Lab/ResearchFlow/.git`; registered | `integrate/literature-discovery-galaxy` / `b7760f26a4fd` | 0/0 | 0 | 1,678,196 | `node_modules` 859M; `apps/web/.next` 680M; `docs` 82M | Remove: clean, all commits already in `origin/main` |
| `/home/mehd/Researcher_Lab/worktrees/active/integration-product` | Shared `/home/mehd/Researcher_Lab/ResearchFlow/.git`; registered | `integrate/platform-product-milestone` / `d94365b1565e` | 0/0 | 0 | 1,719,988 | `node_modules` 859M; `apps/web/.next` 725M; `docs` 79M | Remove: clean, all commits already in `origin/main` |
| `/home/mehd/Researcher_Lab/worktrees/active/m1-release-hardening` | Shared `/home/mehd/Researcher_Lab/ResearchFlow/.git`; registered | `release/m1-final-evidence` / `d42fda673c7c` | 0/0 | 0 | 1,796,096 | `node_modules` 864M; `apps/web/.next` 781M; `docs` 90M | Remove: clean, all commits already in `origin/main` |
| `/home/mehd/Researcher_Lab/worktrees/active/m2-1-galaxy-redesign` | Shared `/home/mehd/Researcher_Lab/ResearchFlow/.git`; registered | `feat/m2-1-galaxy-redesign` / `d241dd816875` | 0/0 | 0 | 1,015,812 | `node_modules` 859M; `docs` 113M; `apps` 15M | Remove: clean, all commits already in `origin/main` |
| `/home/mehd/Researcher_Lab/worktrees/active/m2-2-journey-redesign` | Shared `/home/mehd/Researcher_Lab/ResearchFlow/.git`; registered | `feat/m2-2-journey-redesign` / `d6e22547e41d` | 0/0 | 0 | 1,049,356 | `node_modules` 859M; `docs` 146M; `apps` 16M | Remove: clean, all commits already in `origin/main` |
| `/home/mehd/Researcher_Lab/worktrees/active/m2-3-design-system` | Shared `/home/mehd/Researcher_Lab/ResearchFlow/.git`; registered | `feat/m2-3-unified-design-system` / `0e8f7e718532` | 0/0 | 0 | 1,866,732 | `node_modules` 859M; `apps/web/.next` 777M; `docs` 168M | Remove: clean, all commits already in `origin/main` |
| `/home/mehd/Researcher_Lab/worktrees/active/m2-auth-experience` | Shared `/home/mehd/Researcher_Lab/ResearchFlow/.git`; registered | `feat/m2-auth-experience` / `252fbfe764dd` | 0/0 | 0 | 1,029,056 | `node_modules` 859M; `docs` 126M; `apps` 15M | Remove: clean, all commits already in `origin/main` |
| `/home/mehd/Researcher_Lab/worktrees/active/m2-baseline-audit` | Shared `/home/mehd/Researcher_Lab/ResearchFlow/.git`; registered | `docs/m1-baseline-audit-m2-initialization` / `929934d4ed12` | 0/0 | 0 | 111,208 | `docs` 90M; `apps` 14M (no node_modules) | Remove: clean, all commits already in `origin/main` |
| `/home/mehd/Researcher_Lab/worktrees/active/m2-visual-redesign` | Shared `/home/mehd/Researcher_Lab/ResearchFlow/.git`; registered | `feat/m2-visual-redesign` / `1964d20860e8` | 0/0 | 0 | 1,712,500 | `node_modules` 877M; `apps/web/.next` 676M; `docs` 101M | Remove: clean, all commits already in `origin/main` |
| `/home/mehd/Researcher_Lab/worktrees/active/product-docs-milestone` | Shared `/home/mehd/Researcher_Lab/ResearchFlow/.git`; registered | `docs/product-milestone-readme-visual-docs` / `1a49740c73ee` | 0/0 | 0 | 1,689,004 | `node_modules` 859M; `apps/web/.next` 682M; `docs` 90M; local `.env` | Remove: clean, all commits already in `origin/main` |
| `/home/mehd/Researcher_Lab/worktrees/active/product-milestone` | Shared `/home/mehd/Researcher_Lab/ResearchFlow/.git`; registered | `feat/platform-product-milestone` / `b07807b7c05e` | 0/0 | 0 | 1,852,872 | `node_modules` 859M; `apps/web/.next` 855M; `docs` 79M; local `.env` | Remove: clean, all commits already in `origin/main` |
| `/home/mehd/Researcher_Lab/worktrees/active/release-agent` | Shared `/home/mehd/Researcher_Lab/ResearchFlow/.git`; registered | `fix/v0.1.0-agent-finalization` / `d8cba007b220` | 0/0 | 0 | 991,060 | `node_modules` 859M; `docs` 90M; `apps` 15M | Remove: clean, all commits already in `origin/main` |
| `/home/mehd/Researcher_Lab/worktrees/active/release-docs` | Shared `/home/mehd/Researcher_Lab/ResearchFlow/.git`; registered | `docs/v0.1.0-operator-docs` / `bf8d7d7bf027` | 0/0 | 0 | 110,856 | `docs` 90M; `apps` 14M (no node_modules) | Remove: clean, all commits already in `origin/main` |
| `/home/mehd/Researcher_Lab/worktrees/active/release-fixes` | Shared `/home/mehd/Researcher_Lab/ResearchFlow/.git`; registered | `fix/v0.1.0-release-config-docs` / `982b5bd825db` | 0/0 | 0 | 990,956 | `node_modules` 859M; `docs` 90M; `apps` 15M | Remove: clean, all commits already in `origin/main` |
| `/home/mehd/Researcher_Lab/worktrees/active/release-ops` | Shared `/home/mehd/Researcher_Lab/ResearchFlow/.git`; registered | `fix/v0.1.0-ops-safety` / `cb285d028720` | 0/0 | 0 | 941,136 | `node_modules` 811M; `docs` 90M; `apps` 14M | Remove: clean, all commits already in `origin/main` |
| `/home/mehd/Researcher_Lab/worktrees/active/release-security` | Shared `/home/mehd/Researcher_Lab/ResearchFlow/.git`; registered | `fix/v0.1.0-authz-hardening` / `5b8f3581d684` | 0/0 | 0 | 990,968 | `node_modules` 859M; `docs` 90M; `apps` 15M | Remove: clean, all commits already in `origin/main` |
| `/home/mehd/Researcher_Lab/worktrees/active/release-v0.1.0` | Shared `/home/mehd/Researcher_Lab/ResearchFlow/.git`; registered | `release/v0.1.0-rehearsal` / `f117d67f1ac3` | 0/0 | 0 | 1,684,824 | `node_modules` 859M; `apps/web/.next` 678M; `docs` 90M | Remove: clean, all commits already in `origin/main` |
| `/home/mehd/Researcher_Lab/worktrees/active/wip-m2` | Shared `/home/mehd/Researcher_Lab/ResearchFlow/.git`; registered | `wip/m2-product-vision-docling` / `ff0436b95911` | 10/17 | 0 | 17,960 | `docs` 5.7M; `apps` 7.9M; `packages` 1.9M; `assets` 1.9M (no node_modules) | Archive verified WIP, then remove; preserve tags/stash |
| `/home/mehd/Researcher_Lab/worktrees/active/workstation-ux` | Shared `/home/mehd/Researcher_Lab/ResearchFlow/.git`; registered | `feat/workstation-ux-audit` / `6984b30856d0` | 0/0 | 0 | 1,891,204 | `node_modules` 854M; `apps/web/.next` 916M; `docs` 62M; local `.env` | Remove: clean, all commits already in `origin/main` |
| `/tmp/opencode/rf-consolidation` | Shared `/home/mehd/Researcher_Lab/ResearchFlow/.git`; registered | `docs/final-consolidation-report` / `707310cb911c` | 0/0 | 1 | 1,878,324 | `node_modules` 914M; `apps` 761M; `docs` 155M | Remove after PR #49 merge |

### Unique-commit verification

- Every `worktrees/active/*` HEAD was verified with `git merge-base --is-ancestor <HEAD> origin/main` = **yes** and `git rev-list --count origin/main..HEAD` = **0**.
- Only `/tmp/opencode/rf-consolidation` had a unique commit: `707310c docs: record final consolidation report and runtime support limits` (open PR #49 at inventory time). It was merged and removed after integration.
- The canonical worktree was on the already-merged `feat/literature-discovery-galaxy` branch at `6910691` (ancestor of `origin/main`, 0 unique commits; 69 commits behind). Its only untracked file was `docs/audits/LOCAL-REPOSITORY-CONSOLIDATION-REPORT.md` (SHA-256 `8fca43e77f8adc351f3658eae3d9fbb61acb7949118fbf544dad4f2cf5ade87a`).

### Dirty WIP detail

| Worktree | Modified tracked files | Untracked files (non-ignored) | Unique vs `origin/main` |
|---|---:|---:|---|
| `wip-m2` | 10 (`package.json`, `apps/web/package.json`, 8 `docs/architecture/*.md`) | 17 (`services/docling/*` 11 files, `apps/web/scripts/benchmark-extraction.ts`, `docs/architecture/T3-4A-OCR-DOCLING-INTEGRATION-BENCHMARK.md`, 4 `docs/product/*.md`) | All 27 files differ from or are absent in `origin/main`; branch commits themselves are fully integrated (0 unique commits) |
| `feat-m10c1` | 3 (`apps/web/lib/agent/context.test.ts`, `context.ts`, `worker.ts`) | 2 (`apps/web/scripts/m10c1-run.ts`, `apps/web/scripts/m10c1-seed.ts`) | All 5 files differ from or are absent in `origin/main`; branch commits themselves are fully integrated (0 unique commits) |

Neither worktree contained a real `.env` file. Both were already preserved in `/home/mehd/Researcher_Lab/archive/verification/preservation-2026-12-14/` (patch + untracked tarball + 32-file manifest), with `stash@{0}` and archive tags as additional recovery paths. No WIP content was committed during this inventory.

---

## 3. Repository copies and orphaned directories

| Location | Type | Finding |
|---|---|---|
| `/home/mehd/Researcher_Lab/ResearchFlow` | Canonical Git repository | Intended ResearchFlow repository; remote `origin` = `https://github.com/mehdiFeghhi/ResearchFlow.git`; common Git dir shared by all worktrees |
| `/home/mehd/Researcher_Lab/worktrees/active/*` | Registered worktrees (24) | Removed later; no independent object databases |
| `/home/mehd/Researcher_Lab/worktrees/archive` | Empty directory | Removed empty |
| `/tmp/opencode/rf-consolidation` | Registered temporary worktree (1) | PR #49 worktree; removed after merge |
| `/home/mehd/Researcher_Lab/paper-viewer` | Old repository copy | **Absent** |
| `/home/mehd/Researcher_Lab/paper-viewer-m10c1` | Old repository copy | **Absent** |
| `/home/mehd/Researcher_Lab/archive` | Evidence bundles/reports/preservation archive | Not a repository working copy; retained |
| Other directories under `/home/mehd/Researcher_Lab` | Top-level reports, env, `.playwright-mcp`, `.vscode` | No additional `.git` repositories found |

`git worktree prune --dry-run -v` produced no output, confirming no orphaned worktree registrations.

---

## 4. Local branches, upstreams, tags, and stash (inventory time)

Local branches: 26. `main` was at `6843533` equal to `origin/main` at that moment; `docs/final-consolidation-report` tracked `origin/docs/final-consolidation-report` (PR #49, 1 unique commit); 24 worktree branches were either 0 unique commits behind `origin/main` or detached; upstreams marked `[gone]` were clean merged branches. All `archive/*` tags (16 total) and `stash@{0}` (`56147d3799c3712b3f56a606e859bb7870da1a98`) were present.

Remote branches at inventory time: only `main` (`684353392a0d45ded2d93a105fc66131d2d999bd`) and `docs/final-consolidation-report` (`707310cb911c5052f1225859845b0175517561ad`).

---

## 5. Disk usage inventory

### 5.1 Top-level usage before cleanup

| Path | `du -sk` | Human | Notes |
|---|---:|---|---|
| `/home/mehd/Researcher_Lab/ResearchFlow` | 2,389,648 KiB | 2.28 GiB (`du -sh` 2.3G) | `node_modules` 879,452 KiB; `apps/web/.next` 1,217,764 KiB; `.git` 189,136 KiB (`objects` 182,272 KiB; `worktrees` 6,604 KiB); `docs` 82M; `apps/web/test-results` 8 KiB; `tsconfig.tsbuildinfo` 784 KiB |
| `/home/mehd/Researcher_Lab/worktrees` | 13,985,780 KiB | 13.34 GiB (`du -sh` 13G) | 24 registered worktrees; combined single-traversal deduplication with canonical reduced measured blocks to 13,177,408 KiB |
| `/tmp/opencode/rf-consolidation` | 1,878,324 KiB | 1.79 GiB | `node_modules` 914M; `apps` 761M; `docs` 155M |
| `/home/mehd/Researcher_Lab/archive` | 26,372 KiB | 25.8 MiB | Evidence/reports/bundles; retained |
| `/home/mehd/Researcher_Lab/env` | 20 KiB | 20 KiB | Mode `0700`; local env files; retained |

### 5.2 Largest generated / worktree-specific content

| Class | Inventory finding |
|---|---|
| `node_modules` | Present in canonical (859M) and 21 active worktrees (typically 805–877M each; 3 worktrees had no `node_modules`). Files are hardlinked to pnpm content-addressable stores; sample canonical files had link counts 21–23. |
| `.next` build output | Canonical `apps/web/.next` 1,217,764 KiB; 13 active worktrees had `.next` between 107M and 916M (e.g. `workstation-ux` 916M, `product-milestone` 855M, `feat-experience-transformation` 843M); remaining worktrees had no `.next` or a tiny `.next`. |
| Other generated dirs | `apps/web/test-results` small (0–20K each); `tsconfig.tsbuildinfo` per worktree ~0.7–0.8M; Python `__pycache__` in a few worktrees; `.playwright-mcp` 7.0M in `feat-cinematic-universe`; ignored validation logs 64K in `feat-experience-transformation`. |
| Shared Git objects | One object database in canonical `.git/objects` (178M); `.git/worktrees` metadata 6.5M (25 admin entries). No per-worktree object databases. |
| Pnpm stores | `/home/mehd/.local/share/pnpm/store`: `v10` 1.3G, `v11` 2.1G. Not inside a worktree; retained pending final cleanup decision/report. |
| Local databases | No `.db`, `.sqlite`, `.sqlite3`, `.dump`, `.rdb` files found under `/home/mehd/Researcher_Lab` (excluding `node_modules`/`.git`). |
| Symlinks | No symlinks found under `/home/mehd/Researcher_Lab` excluding `node_modules`/`.git`. |

### 5.3 Environment / configuration / hardlink inventory

| File | Size | Mode | Links | SHA-256 | Finding |
|---|---:|---:|---:|---|---|
| `ResearchFlow/.env` | 443 B | 600 | 1 | `b21c3169...b4040` | Canonical env; independent copy matching `env/primary.env`; preserved |
| `env/primary.env` | 443 B | 600 | 1 | `b21c3169...b4040` | Canonical backup; unchanged |
| `env/m7.env` | 448 B | 600 | 1 | `dc41098d...76d3` | M7 archive env; unchanged |
| `env/m12.env` | 1,394 B | 600 | 1 | `2a0054a1...351c` | M12 archive env; unchanged |
| `worktrees/active/agent-runtime-demo/.env` | 1,822 B | 600 | 1 | `9519827a...82f0` | Ignored local env; unique; must preserve before worktree removal |
| `worktrees/active/product-docs-milestone/.env` | 1,106 B | 600 | 1 | `8c8d42a0...5dcd` | Ignored local env; unique; must preserve before worktree removal |
| `worktrees/active/product-milestone/.env` | 455 B | 600 | 1 | `d7ab0100...69b0` | Ignored local env; unique; must preserve before worktree removal |
| `worktrees/active/workstation-ux/.env` | 455 B | 600 | 1 | `d7ab0100...69b0` | Ignored local env; identical to `product-milestone/.env`; preserve both source copies |

`env/` directory mode was `0700`; `README.md` documented local-only handling. No env values are reproduced in this report.

---

## 6. Recommended dispositions

1. **Canonical repository:** keep `/home/mehd/Researcher_Lab/ResearchFlow`; switch from the already-merged `feat/literature-discovery-galaxy` branch to `main`, fast-forward to the latest verified `origin/main`, and remove obsolete generated `.next`/test output.
2. **Clean active worktrees (22):** remove with `git worktree remove` after confirming clean status, 0 unique commits, and preserving/dispositioning ignored files; preserve the four ignored `.env` files first.
3. **Dirty WIP worktrees (2):** verify existing archive hashes/patches/tarballs (and keep `stash@{0}` + archive tags), then remove with `git worktree remove --force` only after verification; do not commit unfinished work automatically.
4. **Temporary PR #49 worktree:** merge only after required checks are green, verify merged `main`, then remove the worktree and branch.
5. **Branches:** delete the 24 merged local branches with `git branch -d` after confirming ancestry; keep `main`, tags, and stash.
6. **Archive/env:** retain archive evidence, preserved env copies, and local-only env directory; remove empty external worktree parent directories.
7. **Documentation:** update `/home/mehd/Researcher_Lab/WORKTREES.md` and `env/README.md`, and record before/after measurements in `LOCAL-WORKTREE-CLEANUP-REPORT.md`.
