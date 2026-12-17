# ResearchFlow — Repository Artifact and Size Audit

**Date:** 2026-12-18
**Audited tree (before):** `origin/main` at `54e0cbe08cfc26352665494c924f7a71ad397528`
**Integration branch:** `feat/repository-consolidation-release-readiness`
**Method:** tracked-file inventory via `git ls-tree -r -l`, Blob-SHA duplicate grouping, markdown/reference searches via `git grep`, ignored-file inspection, and report/manifest cross-checks. No Git history was rewritten and no force-push was used.

---

## 1. Before / after summary

| Metric | Before (origin/main 54e0cbe) | After (this branch) | Delta |
|---|---:|---:|---:|
| Tracked files | 2,210 | 2,185 | **−25** |
| Tracked bytes | 188,671,784 B (179.93 MiB) | 175,457,737 B (167.33 MiB) | **−13,214,047 B (−12.60 MiB, −7.0%)** |
| Tracked image/video/PDF assets | 390 files / 158.42 MiB | 365 files / 145.81 MiB | **−25 files / −12.60 MiB** |
| Tracked PNG files | 387 | 362 | −25 |
| Git loose objects (`count-objects`) | 1,646 / 109.72 MiB | unchanged by deletion; history preserved | see §5 |
| Git pack objects | 7,067 / 66.57 MiB (2 packs) | unchanged by deletion; history preserved | see §5 |
| `.git` directory | 185 MB | unchanged (new reports add a small number of objects) | — |
| Tracked `node_modules` / `.next` / logs / test artifacts | 0 | 0 | — |

The size reduction is in the working tree and current tree snapshot only. Because history was **not** rewritten, historical binary objects remain in Git history until a future, separately authorized history/gc policy is considered. No force-push or history rewrite was performed.

---

## 2. Artifact classification

Classification categories:

1. **PRODUCT_ASSET** — required at runtime or for published user documentation.
2. **ESSENTIAL_QA_EVIDENCE** — persistent baseline, machine-readable results, or final acceptance evidence.
3. **HISTORICAL_EVIDENCE** — representative evidence of completed earlier milestones; retained by policy.
4. **REDUNDANT_GENERATED_ARTIFACT** — duplicate or intermediate generated capture with no unique milestone value.
5. **UNKNOWN_REQUIRES_REVIEW** — retained untouched.

| Path / collection | Files (before) | Size (before) | Classification | Decision |
|---|---:|---:|---|---|
| `apps/web/public/pdf.worker.min.mjs` | 1 | 1.30 MiB | PRODUCT_ASSET | Keep (pdf.js runtime worker). |
| `apps/web/tests/fixtures/*.pdf` | 2 | 0.03 MiB | PRODUCT_ASSET / test fixture | Keep (real PDF fixtures used by PDF/E2E tests). |
| `assets/screenshots/` (10 PNGs) | 10 | 1.79 MiB | PRODUCT_ASSET (README/deployment media, referenced by `docs/README.zh-CN.md`, `docs/DEPLOYMENT*.md`, `UX_UI_AUDIT.md`) | Keep. |
| `docs/media/screenshots/` (22 PNGs + README) | 23 | 8.25 MiB | PRODUCT_ASSET / final walkthrough media (referenced from README and `docs/media/README.md`) | Keep all. |
| `docs/reports/galaxy-visual-qa/` (11 PNG + README) | 12 | 2.83 MiB | HISTORICAL_EVIDENCE (M1 Galaxy, referenced by README) | Keep. |
| `docs/reports/m2-visual-qa/baseline/` (25 PNG + manifest) | 26 | 10.19 MiB | ESSENTIAL_QA_EVIDENCE (M2-0 before-state baseline) | Keep all 25 PNGs + manifest. |
| `docs/reports/m2-visual-qa/m2-1-candidate/` — 12 Galaxy PNGs + manifest/comparison | 14 | ~5.3 MiB | ESSENTIAL_QA_EVIDENCE (Galaxy redesign acceptance) | Keep. |
| `docs/reports/m2-visual-qa/m2-1-candidate/journey-*.png` — 13 Journey PNGs | 13 | see §3 | **REDUNDANT_GENERATED_ARTIFACT** (Journey surface not changed by M2-1; later M2-2 Journey captures and M2-0 baseline supersede them as visual evidence) | **Removed** (13 files). |
| `docs/reports/m2-visual-qa/m2-2-candidate/` — 20 Journey PNGs + 4 JSON | 24 | ~10.4 MiB | ESSENTIAL_QA_EVIDENCE (Journey redesign acceptance) | Keep. |
| `docs/reports/m2-visual-qa/m2-2-candidate/galaxy-*.png` — 12 Galaxy PNGs | 12 | see §3 | **REDUNDANT_GENERATED_ARTIFACT** (Galaxy surface not changed by M2-2; M2-1 and M2-3 retain Galaxy evidence) | **Removed** (12 files). |
| `docs/reports/m2-visual-qa/m2-3-candidate/` (43 PNG + manifest + theme-comparison) | 45 | 21.55 MiB | ESSENTIAL_QA_EVIDENCE (final Light/Dark/System acceptance matrix) | Keep all. |
| `docs/reports/auth-visual-qa/` (18 PNG + report + manifest) | 20 | 12.80 MiB | HISTORICAL_EVIDENCE / ESSENTIAL_QA_EVIDENCE (authentication redesign, all 18 listed in report) | Keep all. |
| `docs/audits/screenshots/ux-transformation/` (49 PNG + JSON) | 49 | 19.83 MiB | HISTORICAL_EVIDENCE (indexed in `PRODUCT-WIDE-UX-AUDIT.md` §16) | Keep all; do not remove solely for size. |
| `docs/audits/screenshots/carpet*/` (3 Journey iterations) | 47 | 27.44 MiB | HISTORICAL_EVIDENCE (each iteration has a dedicated report and cited filenames; `carpet-spatial` is final of the sequence) | Keep; policy: preserve historical milestone evidence. |
| `docs/audits/screenshots/milestone-3/`, `milestone-4/`, `milestone-5/` | 87 | 16.06 MiB | HISTORICAL_EVIDENCE (referenced in milestone reports; includes 4 exact cross-milestone duplicate images) | Keep; not removed solely for size. |
| `docs/audits/screenshots/` root 22 PNGs + `console-errors.json` | 23 | 5.67 MiB | HISTORICAL_EVIDENCE (UX audit) | Keep. |
| `docs/audits/validation/**` JSON reports | 26 | small | ESSENTIAL_QA_EVIDENCE (machine-readable QA results) | Keep all. |
| `docs/reports/M9-*`, `M10-*`, `M10-C-*` validation JSON/reports | — | small | ESSENTIAL_QA_EVIDENCE | Keep all. |
| M2 candidate `manifest.json` / `comparison*.json` / `theme-comparison.json` | 8 | small | ESSENTIAL_QA_EVIDENCE (machine-readable QA results) | Keep unchanged; document pruning in README and milestone reports. |
| Ignored `.next/`, `node_modules/`, `test-results/`, `.env` | untracked/ignored | local-only | Not in Git | Left untouched in primary worktree. |

---

## 3. Removed files (25 PNGs, 12.60 MiB)

All 25 removed files were generated Playwright captures for surfaces **not redesigned by the milestone that produced the directory**:

- **M2-1 Galaxy redesign candidate — 13 Journey captures pruned** (M2-1 did not change Journey; Journey was redesigned later in M2-2 and the M2-0 baseline records the before state):

  `journey-camera-angled-overview-desktop-en.png`, `journey-camera-top-overview-desktop-en.png`, `journey-camera-transition-desktop-en.png`, `journey-empty-desktop-en.png`, `journey-error-desktop-en.png`, `journey-fallback-webgl-desktop-en.png`, `journey-focused-selected-desktop-en.png`, `journey-initial-overview-desktop-en.png`, `journey-loading-desktop-en.png`, `journey-mobile-focused-selected-en.png`, `journey-mobile-overview-en.png`, `journey-reduced-motion-overview-desktop-en.png`, `journey-rtl-overview-desktop-fa.png`.

- **M2-2 Journey redesign candidate — 12 Galaxy captures pruned** (M2-2 did not restyle Galaxy; M2-1 and M2-3 retain Galaxy acceptance evidence):

  `galaxy-camera-transition-desktop-en.png`, `galaxy-empty-desktop-en.png`, `galaxy-error-desktop-en.png`, `galaxy-fallback-2d-desktop-en.png`, `galaxy-focused-selected-desktop-en.png`, `galaxy-initial-desktop-en.png`, `galaxy-loading-desktop-en.png`, `galaxy-mobile-initial-en.png`, `galaxy-mobile-panel-en.png`, `galaxy-overview-dense-desktop-en.png`, `galaxy-reduced-motion-overview-desktop-en.png`, `galaxy-rtl-overview-desktop-fa.png`.

Verification before removal:

- `manifest.json` and `comparison*.json` are retained **unchanged** as the machine-readable record of the complete 25-capture (M2-1) and 32-capture (M2-2) runs.
- No markdown report linked these pruned PNGs individually; references were to the candidate directories and to the retained full capture metadata.
- Documentation updated: `docs/reports/m2-visual-qa/README.md` (M2-1/M2-2 candidate sections), `docs/reports/m2-visual-qa/M2-1-GALAXY-REDESIGN-REPORT.md` (evidence header), `docs/reports/m2-visual-qa/M2-2-JOURNEY-REDESIGN-REPORT.md` (evidence header and candidate directory paragraph).
- Retained evidence still covers every required M2 surface/state: baseline (25), M2-1 Galaxy (12), M2-2 Journey (20), M2-3 Light/Dark/System (43), auth (18).

---

## 4. Duplicate analysis

Blob-SHA grouping of all 390 tracked images found **13 exact-duplicate groups** (extra copies totaling **3.02 MiB**). None were removed in this milestone:

- 2 are intentional System-mode vs Light/Dark captures in `m2-3-candidate/` (`workstation-system-os-light/dark` matching explicit light/dark) — separate evidence that System resolves to the same rendered surface.
- The rest are cross-milestone historical screenshots (`milestone-3/4/5`, `carpet`/`carpet-living`, `ux-transformation`) referenced by historical audit indexes. Removing them would alter documented counts and historical evidence; retained under the retention policy.
- The three M2 Galaxy captures (`galaxy-empty`, `galaxy-error`, `galaxy-loading`) duplicated between M2-1 and M2-2 were removed with the M2-2 Galaxy prune above.

---

## 5. Ignored / untracked / generated artifact check

- No tracked `node_modules/`, `.next/`, `coverage/`, `playwright-report/`, `test-results/`, `*.tsbuildinfo`, `*.log`, temporary browser recording, or build output exists.
- Ignored local caches exist in preserved worktrees (`node_modules`, `.next`, test-results). They are not in Git and were not modified; they account for the 2.3 GB working-directory `du` in the primary worktree.
- No untracked file was removed. The primary worktree's untracked `docs/audits/LOCAL-REPOSITORY-CONSOLIDATION-REPORT.md` remains untouched.

## 6. Git history / object note

Removing files from the current tree does **not** remove their historical blobs until a future GC/prune or history rewrite, neither of which was performed or authorized here. The repository's historical objects (`1,646` loose, `7,067` packed) remain intact; all tags and archived refs remain available.

## 7. Retained historical evidence summary

Retained intentionally:

- M2-0 baseline (25 PNG + manifest), M2-3 Day/Night/System matrix (43 PNG + JSON), authentication evidence (18 PNG + report/manifest), M2-1 Galaxy (12 PNG + JSON), M2-2 Journey (20 PNG + JSON).
- All `docs/audits/screenshots/**` historical sets (`ux-transformation`, `carpet`, `carpet-living`, `carpet-spatial`, `milestone-3/4/5`, root UX screenshots) and all `docs/audits/validation/**` JSON results.
- Final product/walkthrough media (`docs/media/screenshots/`, `assets/screenshots/`), final milestone reports (`M9-*`, `M10-*`, `M11-*`, M12, M1/M2 reports), docs/architecture reports, and all manifests/machine-readable QA results.
