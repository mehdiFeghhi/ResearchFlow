# ResearchFlow — Final Repository Consolidation Report

**Date:** 2026-12-18
**Consolidated PR:** [#48](https://github.com/mehdiFeghhi/ResearchFlow/pull/48) — `chore: consolidate repository and prepare release readiness`
**Merge commit:** `684353392a0d45ded2d93a105fc66131d2d999bd`
**Final verified remote `main`:** `684353392a0d45ded2d93a105fc66131d2d999bd`
**Final verdict:** **PASS WITH DOCUMENTED LIMITATIONS**

Repository consolidation, artifact reduction, preserved-work verification, and release-readiness audits are complete. `main` is now the single authoritative remote integration branch, and the consolidated work passed its required checks. Publication of `v0.1.0` is **not** declared and no release/tag was created; remaining limitations and release blockers are listed explicitly in §8 and §10.

---

## 1. Branch counts and remaining branches

| Metric | Initial | After consolidation | Final (after integration branch retirement) |
|---|---:|---:|---:|
| Local branches (`refs/heads`) | 36 | 26 | **25** |
| Origin branches (excl. `origin/HEAD`) | 26 | 1 (`main`) | **1 (`main`)** |
| Total branch refs (local + origin) | 62 | 27 | **26** |
| Tags | 16 | 16 | **16** |
| Registered worktrees | 25 (primary + 24 linked; 1 detached) | 26 (25 preserved + integration) | **26** (25 preserved + clean integration worktree on `main`) |
| Stashes | 1 | 1 | **1** |

### Remaining branches (final)

- `main` — authoritative integration/development baseline, checked out in the clean `/tmp/opencode/rf-consolidation` worktree, equal to `origin/main` at `684353392a0d45ded2d93a105fc66131d2d999bd`.
- 24 local historical branches checked out in preserved worktrees (all are ancestors of `main` with 0 unique commits; preserved because modifying historical worktrees is prohibited in this milestone): `docs/m1-baseline-audit-m2-initialization`, `docs/product-milestone-readme-visual-docs`, `docs/v0.1.0-operator-docs`, `feat/cinematic-research-universe`, `feat/literature-discovery-galaxy` (primary worktree, PROTECTED), `feat/m10c1-hermes-live-validation` (PROTECTED), `feat/m2-1-galaxy-redesign`, `feat/m2-2-journey-redesign`, `feat/m2-3-unified-design-system`, `feat/m2-auth-experience`, `feat/m2-visual-redesign`, `feat/platform-product-milestone`, `feat/researchflow-experience-transformation`, `feat/workstation-ux-audit`, `fix/ci-deploy-smoke-key-entropy`, `fix/v0.1.0-agent-finalization`, `fix/v0.1.0-authz-hardening`, `fix/v0.1.0-ops-safety`, `fix/v0.1.0-release-config-docs`, `integrate/literature-discovery-galaxy`, `integrate/platform-product-milestone`, `release/m1-final-evidence`, `release/v0.1.0-rehearsal`, `wip/m2-product-vision-docling` (PROTECTED).
- Detached worktree `worktrees/active/agent-runtime-demo` at `46ab6ea` (tag `docs-walkthrough-2026-12`) preserved.
- Integration feature branch `feat/repository-consolidation-release-readiness` was retired locally and remotely after PR #48 merged; its dedicated worktree was switched to `main` and verified clean.
- No unnecessary long-lived integration branches remain; `main` is the only remote branch.

## 2. Preserved protected branches and worktrees

| Worktree | Branch / HEAD | Preserved uncommitted work | Verification |
|---|---|---|---|
| `worktrees/active/wip-m2` | `wip/m2-product-vision-docling` (`ff0436b`) | 10 modified tracked + 17 untracked = **27 files** | SHA-256 manifest of all 27 files verified unchanged after all operations. `stash@{0}` untouched. |
| `worktrees/active/feat-m10c1` | `feat/m10c1-hermes-live-validation` (`b085c72`) | 3 modified tracked + 2 untracked = **5 files** | SHA-256 manifest of all 5 files verified unchanged after all operations. |
| Primary `ResearchFlow` | `feat/literature-discovery-galaxy` (`6910691`) | untracked `docs/audits/LOCAL-REPOSITORY-CONSOLIDATION-REPORT.md` | SHA-256 `8fca43e77f8adc351f3658eae3d9fbb61acb7949118fbf544dad4f2cf5ade87a` verified unchanged; primary worktree untouched. |
| All other active worktrees | clean historical branches / detached | none | All paths, branches, and HEADs unchanged; no `git reset --hard`, `git clean`, force-push, or history rewrite was used. |

Local-only environment files under `/home/mehd/Researcher_Lab/env/` (`primary.env`, `m7.env`, `m12.env`, mode `0600`) were not modified and were never committed.

## 3. Removed branches and evidence

All removed refs were verified before deletion as ancestors of `origin/main` with **0 unique commits**, no active PR dependency, and no dependency by a protected/dirty worktree. Remote deletions used normal non-force `git push origin :refs/heads/...`; local deletions used `git branch -d`.

- **Local branches removed (11):** `docs/v0.1.0-release-audit` (`ba7d8d4`), `fix/m1-container-deps` (`dff26f9`), `fix/m1-db-test-psql-url` (`4c8096f`), `fix/m1-hermes-runtime` (`a28f57a`), `fix/m1-qdrant-musl` (`a0543d2`), `fix/m1-registry-mirror` (`9e42152`), `fix/m1-worker-reliability` (`b47e95f`), `release/m1-hardening` (`bd0238d`), `release/m1-release-engineering` (`d666165`), `release/v0.1.0-readiness` (`9a8eec8`), `validation/m1-final-candidate` (`f94316a`).
- **Origin branches removed (25):** `docs/m1-baseline-audit-m2-initialization`, `docs/product-milestone-readme-visual-docs`, `docs/v0.1.0-operator-docs`, `docs/v0.1.0-release-audit`, `feat/literature-discovery-galaxy`, `feat/m2-1-galaxy-redesign`, `feat/m2-2-journey-redesign`, `feat/m2-3-unified-design-system`, `feat/m2-auth-experience`, `feat/m2-visual-redesign`, `feat/platform-product-milestone`, `fix/ci-deploy-smoke-key-entropy`, `fix/m1-container-deps`, `fix/m1-db-test-psql-url`, `fix/m1-hermes-runtime`, `fix/m1-qdrant-musl`, `fix/m1-worker-reliability`, `fix/v0.1.0-agent-finalization`, `fix/v0.1.0-authz-hardening`, `fix/v0.1.0-ops-safety`, `fix/v0.1.0-release-config-docs`, `integrate/platform-product-milestone`, `release/m1-final-evidence`, `release/m1-hardening`, `release/m1-release-engineering`.
- Full per-ref table with Local/Remote, worktree, dirty state, ancestry, unique commits, classification and action is in `docs/reports/repository-consolidation/INITIAL-INVENTORY.md`; deletion evidence is in `docs/reports/repository-consolidation/BRANCH-CONSOLIDATION-REPORT.md`.
- No tags were removed; all 16 tags including 11 `archive/*` refs and `stash@{0}` remain.

## 4. Repository size and artifact changes

| Metric | Before | Final | Change |
|---|---:|---:|---:|
| Tracked files | 2,210 | **2,185** | −25 |
| Tracked bytes | 188,671,784 B (179.93 MiB) | **175,457,737 B (167.33 MiB)** | **−13,214,047 B (−12.60 MiB, −7.0%)** |
| Tracked image/PDF/SVG assets | 390 files / 158.42 MiB | **365 files / 145.81 MiB** | −25 files / −12.60 MiB |
| `.git` directory / objects | 185 MB; 1,646 loose (109.72 MiB) + 7,067 packed (66.57 MiB) | History preserved; no rewrite/gc | Historical binary blobs remain (no force-push/history rewrite) |

### Files removed (25 PNGs, 12.60 MiB)

- 13 intermediate Journey captures from `docs/reports/m2-visual-qa/m2-1-candidate/` (Journey not changed by M2-1).
- 12 intermediate Galaxy captures from `docs/reports/m2-visual-qa/m2-2-candidate/` (Galaxy not changed by M2-2).

Their M2 manifests/comparison JSON were retained unchanged; `docs/reports/m2-visual-qa/README.md` and M2-1/M2-2 reports were updated to document the retention. Full artifact audit is in `docs/reports/repository-consolidation/ARTIFACT-AUDIT.md`.

### Retained files and evidence

- Essential QA evidence: M2-0 baseline (25 PNG + manifest), M2-1 Galaxy retained (12 PNG + JSON), M2-2 Journey retained (20 PNG + JSON), M2-3 Light/Dark/System matrix (43 PNG + JSON), auth evidence (18 PNG + report/manifest), all manifests and machine-readable QA JSON.
- Historical evidence: `docs/audits/screenshots/**` (`ux-transformation`, `carpet*`, `milestone-3/4/5`, root UX screenshots), all `docs/audits/validation/**`, `docs/media/screenshots/`, `assets/screenshots/`, milestone/audit reports, architecture docs, and final release/security/operations docs.
- Product assets: `apps/web/public/pdf.worker.min.mjs`, PDF test fixtures, README/deployment media.
- No tracked `node_modules`, `.next`, logs, or test artifacts existed. Ignored local caches were untouched.

## 5. Git history status

**No history rewrite, no force-push, no `git reset --hard`, no `git clean`, no broad staging (`git add -A`), no stash drop.** Only one normal merge commit for PR #48 was created on `main`; all historical commits/tags/worktrees remain recoverable.

## 6. Consolidated PR, merge and CI verification

- **PR:** [#48](https://github.com/mehdiFeghhi/ResearchFlow/pull/48) — `chore: consolidate repository and prepare release readiness` (base `main`, head `feat/repository-consolidation-release-readiness`).
- **PR head checks before merge:** all required checks passed before merge — Static checks and standard tests; Production build; PostgreSQL migrations and DB-gated tests; Python service contract tests; Build, SBOM and scan the application image; Start the Compose stack and exercise first use; Analyze (javascript-typescript); Analyze (python); CodeQL; GitGuardian Security Checks.
- **Merge commit:** `684353392a0d45ded2d93a105fc66131d2d999bd`
- **Final remote `main`:** `684353392a0d45ded2d93a105fc66131d2d999bd` (verified with `git ls-remote origin refs/heads/main` and local `git rev-parse origin/main`).
- **Merged-commit checks:** all required checks on `684353392a0d45ded2d93a105fc66131d2d999bd` completed **success** — CI (`Static checks and standard tests`, `PostgreSQL migrations and DB-gated tests`, `Production build`, `Python service contract tests`), CodeQL (`javascript-typescript`, `python`), and Deployment smoke (`Build, SBOM and scan the application image`, `Start the Compose stack and exercise first use`). All 8 check runs on the merge commit report `success`.
- **Verify integration worktree:** clean on `main` at `684353392a0d45ded2d93a105fc66131d2d999bd`; local branch `feat/repository-consolidation-release-readiness` and its remote branch retired after merge.
- **Verify preserved work:** protected 27+5 files SHA-256 verified unchanged; primary untracked report SHA-256 unchanged; all preserved worktrees present/unchanged; all 16 tags and stash intact; no unintended branch/file removed.

### Consolidated test and audit results

```text
Workspace lint/typecheck (pnpm -r lint): PASS
Standard unit/component (pnpm -r test): 272 files / 2,253 tests passed; 754 skipped (DB-gated/opt-in)
DB-gated packages/db: 33 files / 315 tests passed (83 migrations fresh; upgrade rehearsal passed)
DB-gated apps/web: 274 files / 2,412 tests passed; 8 files / 32 skipped
Python Hermes: 11 tests OK (1 skipped); Embedding: 25 tests OK (4 skipped); Policy: 6 tests OK
Production build: PASS
Prisma validate/status/diff: PASS (83 migrations applied, 0 failed, no drift)
pnpm audit --prod --audit-level high: PASS — no known vulnerabilities
Dependabot/code-scanning open alerts: 0 / 0
M2-3 visual QA harness: 43 captures, 12 axe scans 0 violations, 0 overflow,
  theme switch 50/51 ms no reload, OS-change Journey/Galaxy state preserved,
  8 expected injected-error console entries (SwiftShader software renderer only)
Playwright E2E: M2 core 32/32 passed; PDF + workspace isolation 19/19 passed;
  task-manager 6/6 passed after task-panel fix; research-task-board passed;
  broad activity/time/members/projects/researchers/topics batch: 33 passed with legacy/flaky findings below
```

## 7. Product changes and regression findings

- **Fixed — task panel URL sync navigation race (`apps/web/components/research-task-panel.tsx`):** moved list-URL synchronization out of a passive effect into view/filter handlers so a pending `history.replaceState` cannot clobber a task-selection navigation; preserves existing `task` deep-link parameter and avoids unnecessary initial URL rewrite. Verified by `task-manager.spec.ts` (6/6) and `research-task-board.spec.ts`.
- **Testability/hydration hardening:** `ThemeProvider` sets `data-rf-hydrated="true"` after client hydration; `tests/stable-test.ts` waits for that marker before follow-up client-router actions (replaces a fixed timeout guess; no visual change).
- **Artifact/docs cleanup:** 25 redundant intermediate M2 PNGs pruned; M2 QA README/M2-1/M2-2 reports updated.
- **No product redesign/feature work**; canonical domain models, APIs, authorization, and workspace isolation untouched.

## 8. Remaining prioritized issues (post-merge main audit)

- **P0 (security/data integrity/critical runtime):** None open in the tested scope. `pnpm audit --prod` clean; 0 open code-scanning/Dependabot alerts; authorization/isolation suites passed.
- **P1 (release-blocking functional/runtime):**
  1. **Node.js 24 local production-server RSC/navigation instability** — on Node `v24.13.0`, `task-draft-safety.spec.ts` (`A -> B -> A`) was intermittent (2/5 passes in repeat; 8/8 passed in one run; 1 failure in batch) with target RSC fetch but no route commit and server log `TypeError: controller[kState].transformAlgorithm is not a function`. CI and the production Docker image use Node 22. Owner needed for Node 22/24 compatibility verification or an explicit Node 22-only supported-runtime policy/documentation change before advertising Node 24 native production support.
  2. **Accepted inherited release risks need explicit release-owner sign-off** — 10 Debian HIGH container findings accepted with owner `release-manager` and review-by `2027-03-31`; bootstrap claim-before-exposure operator duty; optional website Chromium `--no-sandbox` off by default; single-node in-process rate limits; Agent production excluded for v0.1.0.
- **P2 (usability/accessibility/visual):** No open automated accessibility violations in 12 axe scans (Light/Dark) or token contrast tests. Manual screen-reader, physical touch/tablet, forced-colors OS, Firefox and WebKit validation not performed; representative (not exhaustive) per-page visual capture (43 matrix images); locale visual screenshots cover en/fa while ar/de/fr/zh rely on catalog parity tests.
- **P3 (polish/tech debt):** Two pre-existing stale legacy E2E selectors in `tests/researchers.spec.ts` (expects `header nav` “研究者” link and a “返回” button label that current shell/paper preview do not render); full M1 canonical 47-test suite (including MinIO/website rendering) not rerun as one local command; local absence of Docker/MinIO prevented local S3-backed private PDF and Compose checks (covered by CI/M1 evidence). Track these as follow-ups with owners.

## 9. Explicit release blockers and limitations

- **No P0 issue remained open at this audit.** P1 Node 24 runtime issue and accepted-risk sign-off above are the explicit items to resolve/accept before claiming Node 24 production support or publishing a `v0.1.0` release.
- Container image scan (inherited M1 evidence + this PR's required Deployment smoke): 0 CRITICAL / 10 accepted HIGH Debian findings (owner `release-manager`, review `2027-03-31`); Qdrant v1.20.3 pinned static musl release asset with SHA-256 verification.
- No hardware-GPU performance claim (SwiftShader only; theme-switch 50/51 ms includes Playwright overhead); no manual screen-reader/WebKit/Firefox/physical-device certification; administrative/settings subpages not individually screenshot-captured; live paid providers/live LLM/live email/real embedding inference not exercised in this milestone.
- No `v0.1.0` tag, GHCR publication, or public release was created.

## 10. Publication-readiness verdict

**PASS WITH DOCUMENTED LIMITATIONS** for the repository consolidation and release-readiness milestone on the supported CI/Docker Node 22 path.

Rationale: `main` is consolidated and authoritative (1 remote branch), obsolete merged branches/artifacts are reduced, all protected work is preserved and verified, the single integration PR merged with required checks green, and the merged commit/remote `main` were verified. ResearchFlow is **not** declared ready for unconditional public release: the Node 24 runtime finding, accepted inherited security/container risks, and manual/coverage limitations in §8–§9 must be reviewed and owned before publication; no release tag was created.
