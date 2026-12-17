# Local Worktree Cleanup Report

**Date:** 2026-12-18  
**Scope:** `/home/mehd/Researcher_Lab` and registered temporary worktree `/tmp/opencode/rf-consolidation`  
**Canonical repository:** `/home/mehd/Researcher_Lab/ResearchFlow`  
**Cleanup baseline `origin/main` / local `main`:** `58b0d731706a63e52f327bfd166c95c45976de95` (PR #49 merge; product tree unchanged from verified `684353392a0d45ded2d93a105fc66131d2d999bd`)  
**Related inventory:** `docs/reports/repository-consolidation/LOCAL-WORKTREE-INVENTORY.md`  
**Verdict:** **PASS**

---

## 1. Initial worktree count

**26 registered Git worktrees** at inventory start:

- 1 canonical worktree: `/home/mehd/Researcher_Lab/ResearchFlow`
- 24 active worktrees under `/home/mehd/Researcher_Lab/worktrees/active/`
- 1 temporary worktree: `/tmp/opencode/rf-consolidation` (PR #49 branch)

No orphaned worktree directories were found (`git worktree prune --dry-run -v` returned no entries).

## 2. Final worktree count

**1 registered worktree:** `/home/mehd/Researcher_Lab/ResearchFlow` only.

- `git worktree list` → one entry, canonical on `main` at `58b0d731706a63e52f327bfd166c95c45976de95`.
- `/home/mehd/Researcher_Lab/worktrees/` was removed after its final empty child directories (`active`, `archive`) were removed with `rmdir`.
- `/tmp/opencode/rf-consolidation` was removed via `git worktree remove` after PR #49 merged.
- `ResearchFlow/.git/worktrees` no longer exists.

## 3. Initial repository-copy count

- **Independent repositories / independent Git object storage: 1** — `/home/mehd/Researcher_Lab/ResearchFlow/.git`. All 25 non-canonical worktrees shared this common Git directory through `.git` files.
- **Working-tree copies: 26 registered worktrees** (see §1) plus the canonical itself counted above.
- **Other independent ResearchFlow repository copies: 0.** `/home/mehd/Researcher_Lab/paper-viewer` and `/home/mehd/Researcher_Lab/paper-viewer-m10c1` did not exist. `/home/mehd/Researcher_Lab/archive` contained only evidence bundles/reports, not a working copy. No additional `.git` repositories were found under `/home/mehd/Researcher_Lab`.

## 4. Final repository-copy count

- **Independent repositories: 1** — canonical `/home/mehd/Researcher_Lab/ResearchFlow/.git`.
- **Working-tree copies: 1** — canonical only.
- **Orphaned directories: 0.**
- No other repository copies were created or left behind.

## 5. Initial disk usage

Measured before removal (`du -sk`, `df -B1`), 2026-12-17 UTC:

| Location | Initial usage |
|---|---:|
| `/home/mehd/Researcher_Lab/ResearchFlow` | 2,389,648 KiB (2.28 GiB) |
| `/home/mehd/Researcher_Lab/worktrees` | 13,985,780 KiB (13.34 GiB) when measured alone; 13,177,408 KiB when deduplicated against canonical in one `du` traversal |
| `/tmp/opencode/rf-consolidation` | 1,878,324 KiB (1.79 GiB) |
| `/home/mehd/Researcher_Lab/archive` | 26,372 KiB |
| `/home/mehd/Researcher_Lab/env` | 20 KiB |
| Filesystem `/home` (`/dev/nvme0n1p8`) | 113,948,655,616 B used; 1,711,751,168 B available (99% used) |
| Filesystem `/` (`/dev/nvme0n1p6`) | 59,788,238,848 B used; 19,855,720,448 B available (76% used) |

Canonical internal breakdown at baseline: `node_modules` 879,452 KiB; `apps/web/.next` 1,217,764 KiB; `.git` 189,136 KiB (objects 182,272 KiB; `.git/worktrees` 6,604 KiB); `docs` 82M; `apps/web/test-results` 8 KiB; `apps/web/tsconfig.tsbuildinfo` 784 KiB.

## 6. Final disk usage

Measured after all cleanup and after final validation build artifacts were removed again:

| Location | Final usage |
|---|---:|
| `/home/mehd/Researcher_Lab/ResearchFlow` | 1,245,576 KiB (1.19 GiB) |
| `/home/mehd/Researcher_Lab/worktrees` | Removed (0) |
| `/tmp/opencode/rf-consolidation` | Removed (0) |
| `/home/mehd/Researcher_Lab/archive` | 26,472 KiB (retained; +100 KiB preservation evidence) |
| `/home/mehd/Researcher_Lab/env` | 44 KiB (retained; +24 KiB preserved worktree env copies) |
| Filesystem `/home` (`/dev/nvme0n1p8`) | 99,996,262,400 B used; 15,664,144,384 B available (87% used) |
| Filesystem `/` (`/dev/nvme0n1p6`) | 57,866,498,048 B used; 21,777,461,248 B available (73% used) |

Final canonical ignored entries remaining: `.env`, `node_modules/`, `apps/web/node_modules/`, `packages/{core,db,storage}/node_modules/`. No `.next`, test results, or TypeScript build-info remain.

## 7. Total reclaimed disk space

### 7.1 Actual filesystem free-space recovery (`df -B1`, before → after)

| Filesystem | Before available | After available | Net free-space recovered | Percent used before → after |
|---|---:|---:|---:|---:|
| `/home` | 1,711,751,168 B | 15,664,144,384 B | **13,952,393,216 B** (12.99 GiB / 13.95 GB) | 99% → 87% |
| `/` | 19,855,720,448 B | 21,777,461,248 B | **1,921,740,800 B** (1.79 GiB / 1.92 GB) | 76% → 73% |
| **Total** | 21,567,471,616 B | 37,441,605,632 B | **15,874,134,016 B** (14.78 GiB / 15.87 GB) | — |

### 7.2 Before/after table (allocated blocks measured by `du`; `df` above is physical free-space confirmation)

| Path | Before | After | Space Reclaimed | Action |
|---|---:|---:|---:|---|
| `/home/mehd/Researcher_Lab/ResearchFlow` | 2,389,648 KiB | 1,245,576 KiB | 1,144,072 KiB | Kept; switched to `main`, cleaned `.next`/test output; refreshed locked deps and Prisma client |
| `/home/mehd/Researcher_Lab/worktrees` | 13,177,408 KiB* | 0 | 13,177,408 KiB* | Removed 24 active worktrees and empty parent dirs |
| `/tmp/opencode/rf-consolidation` | 1,878,324 KiB | 0 | 1,878,324 KiB | Removed temporary PR #49 worktree after merge |
| `/home/mehd/Researcher_Lab/archive` | 26,372 KiB | 26,472 KiB | −100 KiB (grew) | Retained; added preserved ignored validation evidence |
| `/home/mehd/Researcher_Lab/env` | 20 KiB | 44 KiB | −24 KiB (grew) | Retained; added four preserved worktree env files and manifest |
| **Net path-level total** | — | — | **16,199,680 KiB (15.45 GiB)** | Excludes shared hardlink blocks still referenced by pnpm store; actual free-space gain confirmed above as 14.78 GiB |

\* `worktrees` measured 13,985,780 KiB when traversed alone; 13,177,408 KiB is the deduplicated figure when traversed together with canonical in one `du` invocation. Individual worktree sizes in §8 include shared pnpm hardlink blocks and are not additive. The path-level drop is slightly larger than the `df` free-space delta because hardlinked pnpm store blocks remain referenced outside the removed paths, plus small dependency/metadata changes.

### 7.3 Generated-artifact subset (already included in the canonical total; not double-counted)

| Path | Before | After | Space Reclaimed | Action |
|---|---:|---:|---:|---|
| `ResearchFlow/apps/web/.next` | 1,217,764 KiB | 0 | 1,217,764 KiB | Removed obsolete build output; rebuilt successfully during validation, then removed regenerated output |
| `ResearchFlow/apps/web/tsconfig.tsbuildinfo` | 784 KiB | 0 | 784 KiB | Removed generated TypeScript build info |
| `ResearchFlow/apps/web/test-results` | 8 KiB | 0 | 8 KiB | Removed generated test-results directory |
| `ResearchFlow/.git/worktrees` | 6,604 KiB | 0 (absent) | 6,604 KiB | Worktree admin metadata removed with worktrees |

## 8. Removed directories and their reasons

All worktree removals used Git-aware `git worktree remove` against an explicit path; the two dirty WIP worktrees used `--force` only after archive/manifest/tarball/patch verification succeeded. No broad recursive deletion or `git clean` was used.

| Removed path | Branch / HEAD | Before (KiB) | Disposition and reason |
|---|---|---:|---|
| `/home/mehd/Researcher_Lab/worktrees/active/agent-runtime-demo` | detached / `46ab6ea65eed` | 1,173,760 | Clean; HEAD ancestor of `origin/main` with 0 unique commits; removed with `git worktree remove`; local `.env` copied and SHA-256 verified in `env/` first |
| `/home/mehd/Researcher_Lab/worktrees/active/feat-cinematic-universe` | `feat/cinematic-research-universe` / `5c8102bb11b1` | 1,764,820 | Clean; HEAD ancestor of `origin/main` with 0 unique commits; removed with `git worktree remove` |
| `/home/mehd/Researcher_Lab/worktrees/active/feat-experience-transformation` | `feat/researchflow-experience-transformation` / `9ee1d9d01db5` | 1,767,300 | Clean; HEAD ancestor of `origin/main` with 0 unique commits; removed with `git worktree remove`; ignored validation logs preserved in archive |
| `/home/mehd/Researcher_Lab/worktrees/active/feat-m10c1` | `feat/m10c1-hermes-live-validation` / `b085c72df9a0` | 955,948 | Dirty WIP preserved and checksum-verified in archive; branch tip tag and `stash@{0}` preserved; removed with `git worktree remove --force` |
| `/home/mehd/Researcher_Lab/worktrees/active/fix-deploy-smoke-key` | `fix/ci-deploy-smoke-key-entropy` / `61388ce13382` | 102,056 | Clean; HEAD ancestor of `origin/main` with 0 unique commits; removed with `git worktree remove` |
| `/home/mehd/Researcher_Lab/worktrees/active/integration-galaxy` | `integrate/literature-discovery-galaxy` / `b7760f26a4fd` | 1,678,196 | Clean; HEAD ancestor of `origin/main` with 0 unique commits; removed with `git worktree remove` |
| `/home/mehd/Researcher_Lab/worktrees/active/integration-product` | `integrate/platform-product-milestone` / `d94365b1565e` | 1,719,988 | Clean; HEAD ancestor of `origin/main` with 0 unique commits; removed with `git worktree remove` |
| `/home/mehd/Researcher_Lab/worktrees/active/m1-release-hardening` | `release/m1-final-evidence` / `d42fda673c7c` | 1,796,096 | Clean; HEAD ancestor of `origin/main` with 0 unique commits; removed with `git worktree remove` |
| `/home/mehd/Researcher_Lab/worktrees/active/m2-1-galaxy-redesign` | `feat/m2-1-galaxy-redesign` / `d241dd816875` | 1,015,812 | Clean; HEAD ancestor of `origin/main` with 0 unique commits; removed with `git worktree remove` |
| `/home/mehd/Researcher_Lab/worktrees/active/m2-2-journey-redesign` | `feat/m2-2-journey-redesign` / `d6e22547e41d` | 1,049,356 | Clean; HEAD ancestor of `origin/main` with 0 unique commits; removed with `git worktree remove` |
| `/home/mehd/Researcher_Lab/worktrees/active/m2-3-design-system` | `feat/m2-3-unified-design-system` / `0e8f7e718532` | 1,866,732 | Clean; HEAD ancestor of `origin/main` with 0 unique commits; removed with `git worktree remove` |
| `/home/mehd/Researcher_Lab/worktrees/active/m2-auth-experience` | `feat/m2-auth-experience` / `252fbfe764dd` | 1,029,056 | Clean; HEAD ancestor of `origin/main` with 0 unique commits; removed with `git worktree remove` |
| `/home/mehd/Researcher_Lab/worktrees/active/m2-baseline-audit` | `docs/m1-baseline-audit-m2-initialization` / `929934d4ed12` | 111,208 | Clean; HEAD ancestor of `origin/main` with 0 unique commits; removed with `git worktree remove` |
| `/home/mehd/Researcher_Lab/worktrees/active/m2-visual-redesign` | `feat/m2-visual-redesign` / `1964d20860e8` | 1,712,500 | Clean; HEAD ancestor of `origin/main` with 0 unique commits; removed with `git worktree remove` |
| `/home/mehd/Researcher_Lab/worktrees/active/product-docs-milestone` | `docs/product-milestone-readme-visual-docs` / `1a49740c73ee` | 1,689,004 | Clean; HEAD ancestor of `origin/main` with 0 unique commits; removed with `git worktree remove`; local `.env` copied and SHA-256 verified in `env/` first |
| `/home/mehd/Researcher_Lab/worktrees/active/product-milestone` | `feat/platform-product-milestone` / `b07807b7c05e` | 1,852,872 | Clean; HEAD ancestor of `origin/main` with 0 unique commits; removed with `git worktree remove`; local `.env` copied and SHA-256 verified in `env/` first |
| `/home/mehd/Researcher_Lab/worktrees/active/release-agent` | `fix/v0.1.0-agent-finalization` / `d8cba007b220` | 991,060 | Clean; HEAD ancestor of `origin/main` with 0 unique commits; removed with `git worktree remove` |
| `/home/mehd/Researcher_Lab/worktrees/active/release-docs` | `docs/v0.1.0-operator-docs` / `bf8d7d7bf027` | 110,856 | Clean; HEAD ancestor of `origin/main` with 0 unique commits; removed with `git worktree remove` |
| `/home/mehd/Researcher_Lab/worktrees/active/release-fixes` | `fix/v0.1.0-release-config-docs` / `982b5bd825db` | 990,956 | Clean; HEAD ancestor of `origin/main` with 0 unique commits; removed with `git worktree remove` |
| `/home/mehd/Researcher_Lab/worktrees/active/release-ops` | `fix/v0.1.0-ops-safety` / `cb285d028720` | 941,136 | Clean; HEAD ancestor of `origin/main` with 0 unique commits; removed with `git worktree remove` |
| `/home/mehd/Researcher_Lab/worktrees/active/release-security` | `fix/v0.1.0-authz-hardening` / `5b8f3581d684` | 990,968 | Clean; HEAD ancestor of `origin/main` with 0 unique commits; removed with `git worktree remove` |
| `/home/mehd/Researcher_Lab/worktrees/active/release-v0.1.0` | `release/v0.1.0-rehearsal` / `f117d67f1ac3` | 1,684,824 | Clean; HEAD ancestor of `origin/main` with 0 unique commits; removed with `git worktree remove` |
| `/home/mehd/Researcher_Lab/worktrees/active/wip-m2` | `wip/m2-product-vision-docling` / `ff0436b95911` | 17,960 | Dirty WIP preserved and checksum-verified in archive; branch tip tag and `stash@{0}` preserved; removed with `git worktree remove --force` |
| `/home/mehd/Researcher_Lab/worktrees/active/workstation-ux` | `feat/workstation-ux-audit` / `6984b30856d0` | 1,891,204 | Clean; HEAD ancestor of `origin/main` with 0 unique commits; removed with `git worktree remove`; local `.env` copied and SHA-256 verified in `env/` first |
| `/tmp/opencode/rf-consolidation` | `docs/final-consolidation-report` / `707310cb911c` | 1,878,324 | Docs branch merged in PR #49; worktree removed after merge and branch deleted |

Additional removed non-worktree items:

- Empty directories `/home/mehd/Researcher_Lab/worktrees/active`, `/home/mehd/Researcher_Lab/worktrees/archive`, and `/home/mehd/Researcher_Lab/worktrees` (removed with explicit `rmdir` after emptying by worktree removal).
- Canonical generated artifacts `apps/web/.next`, `apps/web/test-results`, `apps/web/tsconfig.tsbuildinfo` (verified ignored and rebuildable; removed explicitly).
- `.git/worktrees` metadata removed automatically by `git worktree remove`.
- Local branches: all 24 merged non-main branches deleted with `git branch -d`; PR #49 branch deleted locally with `git branch -d` and remotely via normal `git push origin --delete docs/final-consolidation-report` after merge.

## 9. Preserved uncommitted work and its location

### 9.1 WIP archive (existing Dec 14 preservation archive re-verified)

- **Archive directory:** `/home/mehd/Researcher_Lab/archive/verification/preservation-2026-12-14/`
- **Manifest:** `manifest-verified.json` / `manifest-verified.tsv` — **32/32 files MATCH** current source hashes (27 `wip-m2` + 5 `feat-m10c1`).
- **Tracked patches:** `paper-viewer-tracked.patch` (10 diffs for `wip-m2`) and `m10c1-tracked.patch` (3 diffs for `feat-m10c1`) matched fresh `git diff HEAD` byte-for-byte.
- **Untracked tarballs:** `paper-viewer-untracked.tar.gz` (17 files) and `m10c1-untracked.tar.gz` (2 files) extracted and compared byte-for-byte equal to current files.
- **Archive checksums:** `sha256sum -c archive/verification/preservation-2026-12-14/ARCHIVE-SHA256.txt` from `/home/mehd/Researcher_Lab` → **0 failures**.
- **Branch-tip tags:** `archive/feat-m2-multilingual-lexical-2026-12-14` = `ff0436b95911db46f3b6c2e5f255042c48f24dd4`; `archive/feat-m10c1-hermes-live-validation-2026-12-14` = `b085c72df9a044977643726d9e5e498432d80ade`.
- **Extra safety stash:** `stash@{0}` preserved at `56147d3799c3712b3f56a606e859bb7870da1a98` (`On m2-multilingual-lexical: pre-consolidation WIP also preserved in worktrees/active/wip-m2`).
- **Bundles:** `/home/mehd/Researcher_Lab/archive/reports/researchflow-all-refs-2026-12-14.bundle`, `researchflow-final-refs-2026-12-14.bundle`, `audit-production-readiness-2026-12-14.bundle` remain intact (final bundle checksum verified `OK`).

### 9.2 Unique-work classification and why it was archived, not integrated

- `wip-m2` branch commits are fully integrated (`0` unique commits vs `origin/main`), but its 27 uncommitted files are unique relative to `origin/main`: 17 new paths absent from main (`services/docling/*`, `docs/product/*.md`, benchmark script/report) and 10 modified paths differing from main (including `package.json`/`apps/web/package.json`, while main later changed `package.json` in `cae0b53`). Main contains a separate Node-side Docling client under `apps/web/lib/documents/docling`, so the old-branch WIP is not safe to auto-integrate. Archived only; no WIP commit created.
- `feat-m10c1` branch commits are fully integrated (`0` unique commits), but its 5 uncommitted files are unique relative to `origin/main`: 3 modified agent files differ from main (main changed `apps/web/lib/agent/worker.ts` in `fc68add`), and 2 new live-validation scripts (`apps/web/scripts/m10c1-run.ts`, `m10c1-seed.ts`) are absent from main. Archived only; no WIP commit created.
- **Recovery:** create a temporary worktree at the archive tag (or base commit), then apply the tracked patch and extract the untracked tarball; keep the stash until reviewed. Example for `wip-m2`:

```bash
git -C /home/mehd/Researcher_Lab/ResearchFlow worktree add \
  /tmp/opencode/wip-m2-recover archive/feat-m2-multilingual-lexical-2026-12-14
git -C /tmp/opencode/wip-m2-recover apply \
  /home/mehd/Researcher_Lab/archive/verification/preservation-2026-12-14/paper-viewer-tracked.patch
tar -xzf /home/mehd/Researcher_Lab/archive/verification/preservation-2026-12-14/paper-viewer-untracked.tar.gz \
  -C /tmp/opencode/wip-m2-recover
```

Use `archive/feat-m10c1-hermes-live-validation-2026-12-14`, `m10c1-tracked.patch`, and `m10c1-untracked.tar.gz` for `feat-m10c1`. Remove the recovery worktree when finished.

### 9.3 Other preserved content

- **Ignored validation evidence** from `feat-experience-transformation` (`access-control.json`, `performance.json`, three validation logs) was copied to `/home/mehd/Researcher_Lab/archive/verification/worktree-ignored-2026-12-18/feat-experience-transformation-validation/`; **5/5 SHA-256 MATCH**.
- **Historical untracked report** `ResearchFlow/docs/audits/LOCAL-REPOSITORY-CONSOLIDATION-REPORT.md` was moved (not deleted) to `/home/mehd/Researcher_Lab/archive/reports/local-consolidation-2026-12-14/LOCAL-REPOSITORY-CONSOLIDATION-REPORT.md`; before/after SHA-256 both `8fca43e77f8adc351f3658eae3d9fbb61acb7949118fbf544dad4f2cf5ade87a`.
- **Playwright/tool logs** `.playwright-mcp` (7.0M), generated `test-results`, `tsconfig.tsbuildinfo`, and Python `__pycache__` were disposable generated artifacts removed with their clean worktrees; no tracked product assets or tracked QA evidence were touched.

## 10. Preserved environment files and configuration

All local-only env files were preserved before worktree removal; values are never reproduced, committed, bundled, or tarred.

| Final path | Source removed worktree | Mode | Size | SHA-256 | Notes |
|---|---|---:|---:|---|---|
| `ResearchFlow/.env` | canonical (untouched) | 600 | 443 B | `b21c316938980126f21d8649f8ced110e87dc4d960f264a1c4520d67029b4040` | Independent copy; matches `env/primary.env` |
| `env/primary.env` | canonical backup (untouched) | 600 | 443 B | `b21c316938980126f21d8649f8ced110e87dc4d960f264a1c4520d67029b4040` | Unchanged |
| `env/m7.env` | M7 archive (untouched) | 600 | 448 B | `dc41098d0ceba10c508395ed9a544e885b04ad15c6b9a456ca3eb21076c676d3` | Unchanged |
| `env/m12.env` | M12 archive (untouched) | 600 | 1,394 B | `2a0054a1e530ca0c875d3d78590833176ce7a1e34ec4832392a3bfee97fd351c` | Unchanged |
| `env/worktrees-2026-12-18/agent-runtime-demo.env` | `worktrees/active/agent-runtime-demo/.env` | 600 | 1,822 B | `9519827a8dec437f314d97e1c5f4044ed03a9aabde79fb2e1ae3ec6a73de82f0` | Copy verified equal before removal |
| `env/worktrees-2026-12-18/product-docs-milestone.env` | `worktrees/active/product-docs-milestone/.env` | 600 | 1,106 B | `8c8d42a027aa67fe401426e09e74de9e9167c0b18277636472a37bbc766b5dcd` | Copy verified equal before removal |
| `env/worktrees-2026-12-18/product-milestone.env` | `worktrees/active/product-milestone/.env` | 600 | 455 B | `d7ab0100f90a196d4d5d4c6b674dd477310462b74616e85308cc757f299e69b0` | Copy verified equal before removal |
| `env/worktrees-2026-12-18/workstation-ux.env` | `worktrees/active/workstation-ux/.env` | 600 | 455 B | `d7ab0100f90a196d4d5d4c6b674dd477310462b74616e85308cc757f299e69b0` | Identical to product-milestone env; both copies preserved |
| `env/worktrees-2026-12-18/MANIFEST.tsv` | generated manifest | 600 | 921 B | — | Source/destination/SHA-256/mode records (no values) |

- `env/` and `env/worktrees-2026-12-18/` are mode `0700`, owned by `mehd:mehd`; all env files and manifest are mode `0600`. `env/README.md` was updated with the preservation table.
- Canonical `ResearchFlow/.env` was not overwritten, deleted, or converted into a hardlink. All preserved env files have link count `1`.
- No local database files (`.db`, `.sqlite`, `.sqlite3`, `.dump`, `.rdb`) were found under `/home/mehd/Researcher_Lab`; no symlinks were found outside `node_modules`/`.git`.
- Config/evidence folders retained: `ResearchFlow/.env.example`, `Dockerfile`, `docker-compose*.yml`, `deploy/`, `.github/`, local `.vscode/`, `archive/`, and tracked QA evidence.

## 11. Final local and remote branch status

- **Local branches:** only `main` at `58b0d731706a63e52f327bfd166c95c45976de95`, tracking `origin/main`. All 24 obsolete merged worktree branches and `docs/final-consolidation-report` were deleted with `git branch -d` after ancestry verification.
- **Remote branches:** only `main` at `58b0d731706a63e52f327bfd166c95c45976de95`; remote `docs/final-consolidation-report` was deleted after PR #49 merged.
- **PR #49:** merged at `2026-12-17T22:24:23Z` with merge commit `58b0d731706a63e52f327bfd166c95c45976de95`; required PR checks all passed, and post-merge `main` runs completed `success` for CI (`50172393774`), CodeQL (`50172393766`), and Deployment smoke (`50172393778`).
- **Tags:** 16 retained (all `archive/*` and milestone tags), unchanged.
- **Stash:** 1 retained (`stash@{0}` at `56147d3799c3712b3f56a606e859bb7870da1a98`), unchanged.
- **Git status:** `## main...origin/main` with no modified/untracked entries at cleanup completion; `git worktree list` shows only `/home/mehd/Researcher_Lab/ResearchFlow`.

## 12. Canonical repository path and SHA

- **Path:** `/home/mehd/Researcher_Lab/ResearchFlow`
- **Branch:** `main`
- **Cleanup baseline SHA:** `58b0d731706a63e52f327bfd166c95c45976de95` (equals `origin/main` at cleanup completion; merge commit of PR #49)
- **Remote:** `origin` = `https://github.com/mehdiFeghhi/ResearchFlow.git`; `upstream` retained as configured.
- **Dependencies:** locked workspace dependencies restored offline from `/home/mehd/.local/share/pnpm/store/v10`; Prisma client regenerated for current schema (`6.19.3`). `node_modules` retained for canonical development/validation workflows.
- **Final generated output state:** `.next`, `test-results`, and `tsconfig.tsbuildinfo` removed after validation build; rebuildable with `pnpm build`.

## 13. Validation results

| Check | Result |
|---|---|
| `git worktree list` | One entry only: canonical `/home/mehd/Researcher_Lab/ResearchFlow` on `main` |
| `git status` | Clean (`## main...origin/main`, no changes/untracked files) at cleanup completion |
| `git branch -vv` | Only `* main 58b0d73 [origin/main]` |
| Remote heads | Only `refs/heads/main` at `58b0d73...` |
| Tags / stash / protected refs | 16 / 1 / preserved; stash commit unchanged |
| Prisma/dependency repair | `CI=true pnpm install --frozen-lockfile --offline --store-dir /home/mehd/.local/share/pnpm/store/v10` → lockfile up to date, 0 downloads, reused packages; `pnpm --filter @paper-viewer/db prisma:generate` → Prisma Client 6.19.3 generated |
| Canonical lint | `pnpm -r lint` PASS: `packages/core`, `packages/storage`, `packages/db`, `apps/web` all `Done` (after stale Prisma client regeneration) |
| Canonical build smoke test | `pnpm build` PASS: all workspace builds and Next.js production build completed (`Done`); regenerated `.next` was removed again afterward |
| WIP archive integrity | 32/32 manifest hashes MATCH; tracked patches byte-identical to fresh `git diff HEAD`; tarball contents byte-identical; `ARCHIVE-SHA256.txt` 0 failures |
| Env preservation | 4/4 worktree env copies byte-identical to sources before removal; modes 600, dirs 700; canonical `.env` hash unchanged |
| Old report preservation | SHA-256 unchanged after move (`8fca43e7...de87a`) |
| Ignored validation evidence | 5/5 files SHA-256 MATCH in archive copy |
| PR #49 / merged `main` | PR required checks all `pass`; merged `main` CI, CodeQL, Deployment smoke all `success` |
| Node/pnpm used | Node `v24.13.0`, pnpm `10.30.3`; no runtime server claim is made from this cleanup build-only validation |
| Full test suites | Not rerun in this cleanup task; product code is unchanged from the prior verified product baseline, and this task verified dependency refresh, lint, production build, repository/ref state, and preservation integrity |

## 14. Remaining cleanup opportunities

These were intentionally left untouched to avoid unrelated or irreversible deletion; they are not ResearchFlow worktree/repository copies:

- **Global user caches:** `/home/mehd/.cache` (~11 GiB) and `/home/mehd/.npm` (~6.1 GiB) were inspected only; owner decision and cache-specific audit needed before removal.
- **Pnpm stores:** `/home/mehd/.local/share/pnpm/store/v10` (~1.3 GiB) is actively used for offline restore of the canonical environment and must not be removed without documenting re-download/restore cost; `/home/mehd/.local/share/pnpm/store/v11` (~2.1 GiB) remains from prior tooling and could be reviewed/pruned by its owner. No pnpm store prune was run because node_modules files are hardlinked to these stores.
- **Temporary workspace artifacts:** `/tmp/opencode` contains ~172 MiB of old validation logs/captures from earlier work; not part of ResearchFlow and not required by the canonical environment, but left in place as disposable session artifacts for owner confirmation.
- **Retained evidence:** `/home/mehd/Researcher_Lab/archive` (26M) and canonical `docs/` QA evidence (~82M) were retained intentionally; canonical `node_modules` (~859M) is retained for the working development environment. Removal costs/restoration requirements should be documented if ever reclaimed.
- **Minor top-level non-repo files:** `/home/mehd/Researcher_Lab/.playwright-mcp` (~512K), historical top-level report markdown files (~100K), and `.vscode` (~8K) are outside the repository and were left untouched.

No further cleanup is required for the one-canonical-repository steady state. Future parallel work should use a temporary worktree only for isolated PR work and remove it with `git worktree remove` after merge.
