# ResearchFlow — M2-4 Final Product Walkthrough and Visual QA Report

**Date:** 2026-12-18
**Milestone:** M2 — Galaxy & Journey Visual Redesign and Walkthrough Production (M2-C + M2-D)
**Implementation:** M2-4
**Final code baseline captured:** `a38f9e2384e73b93a42ecbebe7770728754416b0` (merged stabilization code PR [#51](https://github.com/mehdiFeghhi/ResearchFlow/pull/51); evidence was captured before the docs-only evidence commit that adds this report/media, so the manifest records the merged code commit)
**Final verdict:** **PASS WITH DOCUMENTED LIMITATIONS** (software-WebGL local Chromium evidence; no manual screen-reader/touch/Firefox/WebKit session; no local MinIO/Docker or live Agent OCI run; document and Agent steps explicitly marked covered-with-limitation).

---

## 1. Scope and outcome

M2-4 closes M2-C (full walkthrough re-record and GitHub publication) and M2-D (regression and final integration acceptance) on top of the accepted M2-A Galaxy redesign (M2-1), M2-B Journey redesign (M2-2), M2-C0 design system (M2-3) and M2-AUTH authentication experience.

Delivered:

1. Final disposable-demo M2-4 product capture matrix: **134 PNG screenshots** across 21 surfaces / 52 surface-state combinations at desktop 1440×900, tablet 768×1024 and mobile 390×844, Light/Dark/System themes, six locales and RTL, under `docs/reports/m2-visual-qa/m2-4-candidate/`.
2. Machine-readable evidence: `manifest.json`, `coverage-matrix.json`, `responsive-results.json`, `accessibility-results.json`, `theme-comparison.json`.
3. Final product walkthrough video recorded from the real production build in one continuous Chromium session, burned-in English captions, converted to **H.264 High / yuv420p 1440×900 @ 30 fps + silent AAC stereo 48 kHz**, and uploaded in place to the existing documentation release asset [`researchflow-walkthrough.mp4`](https://github.com/mehdiFeghhi/ResearchFlow/releases/download/docs-walkthrough-2026-12/researchflow-walkthrough.mp4) on [`docs-walkthrough-2026-12`](https://github.com/mehdiFeghhi/ResearchFlow/releases/tag/docs-walkthrough-2026-12) (no new tag or software release created).
4. Refreshed 20 product screenshots in `docs/media/screenshots/` (including all old Galaxy and Journey visuals and the README hero) from the final M2-4 candidate captures; retained 2 historical captures explicitly marked where subjects were not part of the local M2-4 fixture (`09-document-intelligence.png`, `15-agent-conversation.png`); updated `docs/media/README.md` provenance/storyboard/screenshot index.
5. Final M2 acceptance evidence and status updates in `docs/release/ROADMAP.md`, `README.md`, `docs/release/V0.1.0-RELEASE-NOTES.md`, `CHANGELOG.md`, `docs/reports/m2-visual-qa/README.md` and this report.

## 2. Final M2-4 candidate evidence

Harness: `apps/web/scripts/m2-4-visual-qa.ts` against the production Next.js 16.5.3 build (Node 24.24.0, React 19.2.7, `NEXT_PUBLIC_AUTO_GENERATE_INTRO=off`, external providers/Agent disabled) and a fresh disposable PostgreSQL 16 demo database (`m2_visual_qa_m2_4_experience_demo`, all 83 migrations, synthetic "Aurora Research Collective" fixture). Capture commit recorded in the manifest: `a38f9e2384e73b93a42ecbebe7770728754416b0`; captured at `2026-12-18T03:50:23.412Z` UTC.

| Evidence | Result |
|---|---|
| Screenshots | **134 captures** (71 Light, 60 Dark, 3 System) across desktop/tablet/mobile; evidence directory ~52 MiB including five JSON files |
| Coverage matrix | 15 walkthrough steps; **13 covered**, **2 explicitly `covered_with_limitation`** (step 9 stored PDF surface — no local MinIO/S3, covered by canonical PDF specs/CI; step 10 live Agent — production-disabled, M1 OCI evidence inherited) |
| Axe-core scans | **27 scans**, **0 violation types** (light/dark, mobile, Persian/Arabic RTL, journey fallback) |
| Responsive overflow | **0 overflowing captures** across 1440×900, 768×1024 and 390×844 |
| Console errors | **0 unexpected**; 6 expected from deliberately injected error/disabled-WebGL scenarios |
| Theme pairs | `theme-comparison.json`: **61/61 paired captures compared**, 0 dimension mismatches, all pairs visually changed, Day Mode lighter for every pair (mean luminance) |
| Theme persistence & OS changes | Settings Light/Dark switch 90 ms Light→Dark / 67 ms Dark→Light, `reloaded=false`, single navigation entry; cookie + account persistence after reload verified; System OS change updated Journey and Galaxy in place preserving context/camera distance (Journey 34.0 → 34.0) and selection |
| Locales / RTL | Six locales (en, zh, fa, ar, fr, de) checks passed: expected `lang`/`dir`, localized labels and no overflow; Persian/Arabic RTL Library/Journey/Galaxy captured |
| Context preservation | Journey → Galaxy → return preserved `journeyId`, shared layout, entity selection (`preservedJourneyId/Layout/Entity = true`) |
| Keyboard / reduced motion / forced colors | Workspace switcher, command dialog focus/Escape restoration and auth tab-order evidence; Journey reduced-motion state ready with transition idle (21/21 nodes visible); forced-colors Today evidence no overflow |
| Local timing (software/local, not SLO) | DOMContentLoaded avg 78.8 ms / max 139 ms; load avg 103.1 ms / max 184 ms; heap avg 27.6 MB / max 74.8 MB |
| Software WebGL frame sample | Galaxy 165 frames / 3,006 ms ≈ 55.6 FPS, p95 33.3 ms; Journey 70 frames / 3,008 ms ≈ 23.2 FPS, p95 50.1 ms (`SwiftShader` software renderer; **no hardware-GPU claim**) |

Coverage limitations recorded by the harness (not hidden): no local MinIO/Docker; live Hermes OCI execution not part of local capture; loaded PDF source pages not re-themed; no manual screen-reader/physical-touch/Firefox/WebKit sessions; locale visual captures cover all six on Today with RTL Persian/Arabic also on Library/Journey/Galaxy; software WebGL only.

## 3. Final walkthrough video and publication asset

- Script: `apps/web/scripts/m2-4-walkthrough-video.ts` (Playwright Chromium `--use-gl=swiftshader`; 1440×900; dark start with in-product Day Mode switch; caption/title overlay injected into the page and recorded; 19 marked scenes, 86,953 ms recording).
- Final MP4: **1440×900, 30 fps, duration 86.038 s, H.264 High / yuv420p, AAC LC stereo 48 kHz silent track, fast-start**, size **6,432,162 bytes**, SHA-256 `f77a1e9aab77c2a3e46f82de1ca97e0db306e835d43a11572d0c746bf566ace6`.
- Asset replacement: uploaded with clobber to existing pre-release `docs-walkthrough-2026-12` (asset `researchflow-walkthrough.mp4`); verified by downloading from the release and matching SHA-256/duration/resolution/streams. The previous 2:19.6 video is no longer current in that asset; no new tag/release/deploy was created.
- Scene continuity: Auth (Persianate threshold) → Today → Library → canonical paper page/Galaxy Portal → Galaxy establishing → smooth zoom/approach using in-product zoom control → inspector/relationship provenance → Journey elevated carpet → focused shared paper details/Galaxy Portal → 2D Graph tab → Reports → Tasks → Task detail → Activity journal → Websites → website snapshot detail → Settings → in-place Light/Day Mode change → closing card.
- The final recording was visually inspected (scene contact sheet and sampled frames): no error toast/banner overlays, captions visible, dark settings→light theme transition present, and all scenes render the final M2 product chrome.

## 4. Regression and integration checks for final acceptance

- Required stabilization PR #51 checks (merged code `a38f9e2`) all passed: Static checks and standard tests; PostgreSQL migrations and DB-gated tests; Python service contract tests; Production build; **Browser E2E (25 release-critical specs, 115 tests)**; Build, SBOM and scan the application image; Start the Compose stack and exercise first use; CodeQL JS/TS and Python. Local full release-critical E2E on the final production build also passed 115/115 in 7.1 min.
- Next.js 16.5.3 runtime fixed the task-detail refresh/list navigation stale-UI race; task-manager repeated 3× 6/6; M2-4 harness completed 134 captures with 0 unexpected console errors and 0 axe violations.
- Canonical domain/auth/Hermes architecture, workspace-authoritative navigation, canonical Paper identity, shared resources, Galaxy/Journey persistence, six-locale catalogs and RTL behavior were preserved (no duplicate implementation introduced).
- Media/docs update is validated by the docs/evidence PR required checks; historical reports, tags, stashes, preservation archives and `.env` remained untouched.

## 5. Limitations and acceptance conditions

1. **Software WebGL only:** Galaxy/Journey frame statistics and screenshots are SwiftShader local headless Chromium; hardware-GPU ≥30 FPS/p95 targets are not claimed.
2. **Manual/assistive/cross-browser QA not performed:** no NVDA/VoiceOver session, physical touch device, forced-colors OS, Firefox or WebKit certification. Automated axe/keyboard/reduced-motion/forced-colors emulation and Chromium captures are recorded.
3. **Local environment gaps:** no local Docker/MinIO/S3 in the M2-4 capture host; stored PDF rendering and Compose first-use are validated by canonical browser specs/required CI; Agent runtime is disabled by default in this production build and M1 host-native OCI evidence remains the runtime source of truth.
4. **Representative capture scope:** all six locales are visually checked on Today, with Persian/Arabic RTL additionally captured on Library/Journey/Galaxy; other locales on every immersive surface rely on catalog parity/layout tests, not per-page screenshots. `09-document-intelligence.png` and `15-agent-conversation.png` in `docs/media/screenshots/` are retained historical captures (subjects not produced by the local M2-4 fixture) and are explicitly marked in `docs/media/README.md`.
5. **No public release action:** M2-4 updates only the existing documentation pre-release asset and docs; no `v0.1.0` tag, GitHub software release or public deployment is created. Publication readiness remains `READY WITH DOCUMENTED LIMITATIONS` per the release-readiness reports.

## 6. Acceptance conclusion

M2-C and M2-D are complete with the limitations above. Canonical Galaxy, Journey, design-system, authentication and product-wide surfaces are visually coherent in Light/Dark/System, responsive and RTL captures; the full walkthrough was re-recorded from the final integrated production build, externally published as the current documentation asset and verified; all required regression/security/infrastructure checks are green. **Verdict: PASS WITH DOCUMENTED LIMITATIONS.**
