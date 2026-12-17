# ResearchFlow — M2-2 Research Journey Redesign Report

**Milestone:** M2-2 — Research Journey elevated presentation and Persianate craft refinement (roadmap **M2-B**)
**Date:** 2026-12-17
**Starting commit:** `d84a934f91fbb2299c9af494ab639b8a00f4815e`
**Branch:** `feat/m2-2-journey-redesign`
**Worktree:** `/home/mehd/Researcher_Lab/worktrees/active/m2-2-journey-redesign`
**Implementation commit:** `c9796cdf37538d1e6884e0d6d5a93699617fd4ea`
**Metric fix commit / candidate capture commit:** `8c021595c7d2c23a23e35e40b3ac4263b8d33b40`
**Implementation brief:** [`docs/product/M2-2-JOURNEY-REDESIGN-BRIEF.md`](../../product/M2-2-JOURNEY-REDESIGN-BRIEF.md)
**Candidate evidence:** [`m2-2-candidate/`](./m2-2-candidate/) — 20 retained Journey PNG captures from the 32-capture run
(12 unchanged-surface Galaxy captures pruned during the 2026-12-18 repository consolidation; full run recorded in
metadata), `manifest.json`, `comparison.json` (vs baseline), `comparison-vs-baseline.json`, `comparison-vs-m2-1.json`

## 1. Executive summary

**Final verdict: PASS WITH DOCUMENTED LIMITATIONS.**

Research Journey has been elevated from a working Three.js prototype into a coherent, production-quality living Persian
research carpet. The redesigned environment combines a calmer lapis/parchment/turquoise/gold palette, a readable main
cartouche border with guard bands around the research field, the existing woven field/relief and central Toranj/medallion,
glazed muqarnas illumination cells and tiled finials replacing the previous generic glass-crystal accents, deterministic
seeded atmosphere dust, and a refined scholarly workstation shell.

The interaction model now has a clear spatial sequence: an elevated establishing overview (50° above the horizon; 29/29
fixture nodes visible), eased 900 ms camera approach to selected nodes and researcher paths, focused inspection with a
full detached label and shared participant list, smooth Recenter/Home and Escape return, and a meaningful interactive 2D
SVG carpet fallback for WebGL-unavailable or context-loss states with verified context-loss/restore recovery.

All canonical, authorization and product invariants are preserved: one node per `(entityType, entityId)`, multiple paths
contributing participants and pattern-shaped ports rather than duplicate nodes, eight ownership colors with unique stitch
patterns, all six entity families with distinct shapes, non-color status seals, multiple independent Journeys, path rail,
inspector/report, Galaxy portal, layout editing, and Graph/Tree/Timeline/Outline/Manage views. No schema, migration,
API contract, authentication/session, dependency or navigation-architecture change was made.

Validation included 42 focused Journey/Galaxy-portal/locale tests, the full web Vitest suite (223 passed / 54 skipped
files; 1,874 passed / 549 skipped tests), a new 8-test Journey browser regression spec (including 10 client-side mount/unmount cycles), existing Journey and
Galaxy context E2E suites (13 passed), a production build, a 32-capture candidate matrix, five axe scans with 0 violations,
software-WebGL performance/lifecycle measurements, real `WEBGL_lose_context` loss/restore, and baseline/M2-1 comparisons.

Limitations are documented in §14: evidence is local headless Chromium software WebGL only (no hardware-GPU FPS claim);
no manual screen-reader, physical touch-device or Firefox/WebKit session; scene-init metric measures renderer-effect
start to first frame rather than the full navigation waterfall; visual captures cover English and Persian RTL while the
other four locale catalogs are verified by automated key/placeholder parity.

## 2. Before / after visual implementation

| Area | Before (M2-0/M2-1 Journey) | After (M2-2) |
| --- | --- | --- |
| Ground and palette | Saturated electric-blue field, bright white/gold vines and heavy glow. | Deeper, calmer lapis/midnight field, parchment/ivory type, antique-gold hairlines, restrained turquoise/silk accents. |
| Carpet structure | Medallion, floral field, outer geometric belt; main border mostly outside the establishing view. | Added a readable main border around the active research field (dark glazed band, guard stripes, 24 cartouches, corner medallions, diamond studs) visible at desktop/tablet/mobile overview. |
| Crown / finials | Translucent glass petals and octahedron "crystals" (generic fantasy accent). | Stepped glazed muqarnas cells, gold/ivory ribs, stepped star tile finials and small gold seals — Persianate tilework/vault craft. |
| Atmosphere | `Math.random()` dust placement changed every load. | Fixed-seed deterministic PRNG dust; stable composition for reproducible QA. |
| Camera | Establishing elevation ~38°; immediate target snap; reset teleported camera; no path-focus approach. | Pure deterministic camera helpers: 50° establishing framing, 900 ms cubic ease-out approach, path-focus framing, top/angled presets, smooth Recenter/Home, reduced-motion instant landing, latest command wins. |
| Node families | TOPIC/PAPER/FINDING/REPORT/TASK shapes; WEBSITE had no distinct family body. | Added explicit WEBSITE diamond-cartouche frame with four corner studs; all six families have distinct shape/relief. |
| Status cues | Color ring + small elevation variation; task glyphs only. | Non-color status seals on every node plinth (diamond active, hollow diamond planned, check completed, plus blocked, bar abandoned) plus elevation, ring color, labels and inspector text. |
| Shared ports | Same octahedron bead for every participant. | One fixed port per participant with distinct bead silhouette per stitch pattern (8 geometries) plus ownership color, ring and socket. |
| Fallback | Text-only "3D rendering is unavailable" message. | Localized notice plus interactive 2D SVG carpet map (rings, border, medallion, path color + stitch dash, family glyphs, shared rings/ports, selection, keyboard-operable nodes) while 2D views remain available. |
| Loading / error | Generic dark skeleton / plain red error panel. | Localized carpet-identity loading skeleton with medallion motif and themed error card with emblem/retry. |
| Shell / inspector | Functional navy panels with generic focus/accent treatment. | Scholarly serif title, gold hairline header, path-colored rail cards, gold-edged controls/legend, refined inspector/panel typography and mobile bottom sheet. |
| Mobile | Large header; tabs wrapped to multiple rows; camera buttons unnamed on mobile. | Compact header with single-row scrollable tabs, touch-sized targets, compact focus framing keeping node/label above the details sheet, accessible names on camera buttons. |

## 3. Spatial composition and Persianate craft

- **Carpet foundation:** `journey-universe.ts` builds the carpet as the world, not a platform or backdrop. The inner field
  contains radial woven warp, floral eslimi vines, Khataei florets, cypress pairs, geometric belt, medallion, raised
  boteh inlays, field branches, regional rings and a continuing outer horizon field.
- **Main border:** new raised and painted border at radius ~54–67 with dark glazed band, gold/turquoise/ivory guard
  stripes, 24 eight-point cartouches with diamond/floret inlays, 48 diamond studs per guard ring, and four 16-point
  corner medallions. It frames the canonical research field at overview.
- **Muqarnas illumination crown:** replaces the previous glass-petal/octahedron crystal crown with two tiers of glazed
  pointed-arch muqarnas cells (Tabriz 16+12; Isfahan 12+8; Kashan 8+12), gold/ivory torus ribs, four stepped three-tier
  star-tile finials at the diagonals, and 12 gold tile seals. A subtle glazed emissive pulse runs only when motion is
  allowed and quality is not low.
- **Deterministic atmosphere:** `createSeededRandom` (mulberry32) drives the dust positions/colors; the same seed and
  quality tier produce the same placement. Sky, horizon band, glow sprites and lighting remain warm key / cool fill /
  silk point with reduced exposure for calmer material response.
- **Three visible overview layers + close micro layer:** woven field/relief; medallion/border/regional bands;
  illumination/atmosphere; close approach blends in micro stitches, knots, cardinal ticks and node micro rings/beads.
- **No generic fantasy/crystal accents remain** as dominant motifs; no raster background, external font, image request
  or new dependency was added.

## 4. Camera, overview, focus and return

Pure helpers in `journey-camera.ts` (covered by `journey-camera.test.ts`):

- **Establishing pose:** computed from canonical node bounds + canvas aspect + compact/non-compact viewport; elevation
  50° desktop/tablet, 54° compact; fit distance 154.6 (desktop fixture canvas 596×680), 126 (tablet 768×714).
- **Guided approach:** `engine.startTransition` records current camera/target and destination, eases position and target
  with cubic ease-out over 900 ms (contract window 700–1100 ms), clamps duration, and always lands exactly at the final
  pose. A new command replaces the previous transition (latest command wins); pointer/orbit start or drag cancels it.
- **Node focus:** keeps current azimuth, clamps elevation to 34–66°, approaches to 34 world units on desktop (46 compact
  plus a 4.2-unit look-target bias so the selected node/label stay above the mobile sheet). Fixture focus shows 13/29
  nodes (44.8%) for surrounding context.
- **Path focus:** frames the path's participating nodes with context margin; desktop fixture distance 101.9 vs 154.6
  overview, 29/29 nodes remain in frame while the selected path's threads/nodes are emphasized and other paths dim.
- **Presets/return:** Top-down 82°, Angled 42°, Recenter/Home to the establishing pose; all use the same eased
  controller. Escape unwinds selector → mobile paths → selection (returning Home) → path focus.
- **Reduced motion:** all camera commands land immediately (`transition` stays idle), ambient animations, thread flow,
  selection pulses and dust rotation are disabled; base composition is complete.

## 5. Collaboration, canonical resources and path ownership

- **Canonical resources:** `buildJourneyModel` still keys one `AtlasNode` per `(entityType, entityId)`; shared resources
  aggregate participants with per-path status/color/position. The inspector lists every participant path, owner and
  status (QA shared report shows `On 3 researcher paths` and three `node-participants` entries).
- **Path ownership:** eight contract colors (`indigo`, `teal`, `rose`, `amber`, `violet`, `cyan`, `olive`, `slate`) and
  eight unique stitch patterns/dash arrays; color never encodes entity type. Threads render as three braided silk
  strands per edge over a dark underlay with pattern-specific stitch modulation, readable translucency and focus/hover
  emphasis. Path rail swatches, focus pill and inspector use the same color+pattern pair with owner/name/status text.
- **Shared ports:** one fixed radial port per participating path with participant color and pattern-specific bead shape
  (octahedron, tetrahedron, box, cone, dodecahedron, cylinder, sphere, torus) plus ring/socket; selecting a shared node
  shows double shared rings and all participants.
- **Overlap/divergence:** consecutive per-path edges never merge at the node centre; fixture has 7 shared resources and
  four paths that overlap on shared papers/reports and diverge on exclusive papers, findings, tasks and website.
- **Non-color status/family:** six family shapes/reliefs (TOPIC 12-point medallion, PAPER open page spread on octagon,
  FINDING floral rosette, REPORT 8-point court star with crown, TASK hexagonal instrument with glyph, WEBSITE diamond
  cartouche with corner studs), status seals on every plinth, elevation relief, labels and legend.
- **Preserved workflows:** multiple Journeys selector/create/edit/archive, path visibility/focus/hover, archived paths,
  bounded load-more, layout shared/personal drag/nudge/undo/redo/reset, inspector details/report, Galaxy portal with
  return state, Graph/Tree/Timeline/Outline and Manage were preserved and exercised by tests.

## 6. Responsive and RTL behavior

- **Desktop 1440×900:** stage canvas 596×680 between 252 px rail and 320 px inspector; 50° overview, 29/29 nodes, full
  main border visible; path rail cards, camera/layout controls, legend, hint, selected label, inspector.
- **Tablet 768×1024:** stage canvas 768×714; 50° overview, 29/29 nodes; details panel becomes bottom sheet (max 52%).
- **Mobile 390×844:** compact header with single-row tabs, Filters path sheet, camera/layout controls, canvas with
  carpet border and nodes; compact focus bias keeps selected label/node in upper visible band above the details sheet;
  no horizontal overflow on any capture (32/32 captures `scrollWidth <= innerWidth`).
- **RTL (Persian):** logical spacing/borders/order mirror rail/stage/inspector, controls and inspector tabs; canvas
  overlay positions use logical `start/end`; Arabic/Persian headings and eyebrow receive zero letter-spacing; RTL capture
  reviewed and axe-clean. Six locale catalogs have parity for all Journey keys (including new fallback title/hint).

## 7. Accessibility findings

- **axe-core 4.14.1** (WCAG 2 A/AA, 2.1 A/AA, 2.2 AA tags) across five Journey states: desktop EN overview, desktop EN
  focused selection, mobile EN overview, Persian RTL overview, WebGL fallback → **0 violations** in all five scans.
- **Fixes made during QA:** mobile camera preset buttons had hidden text only on small screens → added `aria-label`;
  mobile shell command button had an icon-only visible state → added screen-reader text without changing desktop visible
  text; Galaxy portal SVG used `role="img"` around interactive node buttons → changed to `role="group"`; mobile path
  sheet close button now labelled “Close” instead of “Manage paths”.
- **Semantics:** one `<h1>`; labelled controls/groups; camera presets, path rail, layout toolbar, inspector tabs and
  fallback map are keyboard reachable; decorative icons/SVG hidden; semantic sr-only node button list carries localized
  family + title + status and is present in WebGL and fallback states; fallback map exposes `role="button"` node groups
  with `<title>` and labels plus visible quick-select buttons.
- **Focus:** global 2 px turquoise outline with 2 px offset on Journey controls; existing focus-visible classes retained.
- **Status/errors:** loading skeleton has `aria-busy` + `role="status"` localized text; route error uses `role="alert"`;
  empty/fallback notices are non-blank and localized; layout save status uses `role="status"`.
- **Reduced motion:** 0 camera travel, ambient/thread/selection animation disabled, base state complete; reduced-motion
  focused capture lands immediately with elevation 50° and transition idle.
- **Touch targets:** mobile tabs/controls min-height 40 px, camera presets and path rows comfortably tappable; inspector
  actions >=32 px; remaining limitation: some compact text links/selects are below 44 px and no physical touch-device
  session was performed.

## 8. Performance and lifecycle measurements

Local production build, headless Chromium `159.0.8154.58`, WebGL renderer
`ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)`, effective quality **low** (auto/software),
desktop fixture 596×680 canvas, device scale factor 1. **These are software-WebGL measurements, not hardware-GPU
benchmarks.**

| Metric | Measured |
| --- | --- |
| Scene initialization (renderer effect start → first frame) | **372 ms** initial overview, **402 ms** performance run, **274 ms** after context restore |
| Establishing camera elevation / distance | 50° / 154.6 |
| Visible nodes at establishing overview | 29 / 29 (100%) |
| Draw calls / triangles (overview) | 114 / 174,558 |
| Geometries / textures (overview) | 106 / 10 |
| Draw calls / triangles (focused selection) | 120 / 209,392 |
| Draw calls / triangles (path focus) | 123 / 204,702 |
| Draw calls / triangles (shared report selected) | 109 / 197,888 |
| Frame statistics, 5 s overview, software low tier | 111 frames, avg 45.04 ms (**22.2 FPS**), p95 50.1 ms, max 50.1 ms |
| Context loss → fallback | `context="lost"`, interactive 2D SVG map, notice and 7 canonical node groups |
| Context restore | `context="ok"`, **114 draw calls / 174,558 triangles / 106 geometries / 10 textures / 29 visible nodes** — canonical data layer rebuilt |
| Visibility / tab pause | `visibilitychange` + `IntersectionObserver` pause the RAF loop; listeners removed on cleanup |
| Disposal | geometries, materials, textures (non-shared), controls, observers, listeners, renderer and context released on unmount/rebuild; `forceContextLoss()` on cleanup |
| 10 client-side Journey mount/unmount cycles | **22 WebGL contexts created / 22 explicit context-release calls / 0 leaked contexts / 0 console or page errors** (11 probe + 11 renderer contexts across 11 mounts) |

The software low tier remains interactive (22.2 FPS average vs ≥12 FPS software target); no balanced hardware-GPU FPS
claim is made (the ≥30 FPS balanced target requires a real GPU host). Scene initialization is sub-second after the
renderer effect starts; the server-rendered shell/controls are independent of WebGL completion.

## 9. Visual QA evidence and comparison

**Candidate directory:** `docs/reports/m2-visual-qa/m2-2-candidate/` — 20 retained Journey PNGs (of the 32-capture run;
the 12 unchanged-surface Galaxy PNGs were pruned during the 2026-12-18 repository consolidation) + `manifest.json` +
`comparison.json` + `comparison-vs-baseline.json` + `comparison-vs-m2-1.json`. Captured from implementation/fix commit
`8c021595c7d2c23a23e35e40b3ac4263b8d33b40` with the disposable `m2_visual_qa_local` fixture (2 Journeys, 4 paths, 29
unique resources, 7 shared, 6 families, 5 statuses) and Chromium 159.

### Journey captures (20)

- Existing matrix: `journey-initial-overview-desktop-en.png`, `journey-camera-transition-desktop-en.png`,
  `journey-focused-selected-desktop-en.png`, `journey-camera-top-overview-desktop-en.png`,
  `journey-camera-angled-overview-desktop-en.png`, `journey-loading-desktop-en.png`, `journey-empty-desktop-en.png`,
  `journey-error-desktop-en.png`, `journey-fallback-webgl-desktop-en.png`,
  `journey-reduced-motion-overview-desktop-en.png`, `journey-mobile-overview-en.png`,
  `journey-mobile-focused-selected-en.png`, `journey-rtl-overview-desktop-fa.png`.
- M2-2 additions: `journey-path-focused-desktop-en.png`,
  `journey-shared-resource-selected-desktop-en.png`, `journey-context-loss-fallback-desktop-en.png`,
  `journey-context-restored-desktop-en.png`, `journey-tablet-overview-en.png`,
  `journey-tablet-focused-selected-en.png`, `journey-reduced-motion-focused-desktop-en.png`.

Manual review confirmed: elevated carpet with woven field, medallion, main border/cartouches and outer geometric belt;
glazed muqarnas crown (no generic crystals); readable nodes/threads/labels; distinct open-path and shared-resource
states; active/completed status cues; coherent tablet/mobile/RTL compositions; localized loading/error/fallback; no
horizontal overflow in any capture (32/32); no normal-flow console/page errors.

### Comparison results

- **vs persistent M2-0 baseline (`comparison-vs-baseline.json`):** 25/32 compared, 25 changed, 0 missing in candidate,
  0 dimension mismatches, 7 new Journey captures missing in baseline. All 13 Journey matrix captures changed (20.8%–62.2%
  pixel change, intended redesign). All 12 Galaxy captures also differ because the persistent baseline predates the
  already-accepted M2-1 Galaxy redesign; M2-2 did not restyle Galaxy.
- **vs M2-1 candidate (`comparison-vs-m2-1.json`):** 25/32 compared, 22 changed, 3 identical (`galaxy-empty`,
  `galaxy-error`, `galaxy-loading`), 0 dimension mismatches, 7 new Journey captures. All 13 Journey captures changed
  21.8%–62.3% (intended M2-2 Journey redesign). Galaxy rendered captures differ 6.97%–15.74% while non-rendered states are
  identical; this is the documented fixture-ID layout hashing + starfield/system-font/software-WebGL variance (M2-1
  report §limitations). The only Galaxy code change in M2-2 is `role="img"` → `role="group"` on the portal SVG for axe
  `nested-interactive`; no Galaxy visual or layout code changed.
- **Determinism:** Journey dust is now seeded; fixture snapshot timestamp and transition-frame offsets remain runtime
  dependent as documented in the QA workflow.

## 10. Tests executed and results

All commands run in the M2-2 worktree against disposable local PostgreSQL `m2_visual_qa_local` (later dropped) and the
production build unless noted.

| Check | Command | Result |
| --- | --- | --- |
| Workspace typecheck | `corepack pnpm -r lint` | Passed (4 workspace projects) |
| Full web Vitest | `corepack pnpm --filter @paper-viewer/web test` | **223 passed / 54 skipped files; 1,874 passed / 549 skipped tests** |
| Focused Journey/Galaxy-portal/locale tests | `vitest run components/journey components/galaxy/galaxy-portal.test.tsx app/messages.test.ts` | **6 files / 42 tests passed** |
| New Journey browser regression | `playwright test tests/journey-redesign.spec.ts --workers=1` | **8 passed** (overview metrics, path focus/Escape, shared participants, reduced motion, mobile, context loss/restore, WebGL fallback/2D views, 10 mount/unmount lifecycle cycles) |
| Existing Journey bounded-read + positioning/report E2E | `playwright test tests/journey.spec.ts tests/journey-positioning-report.spec.ts --workers=1` | **8 passed** |
| Galaxy context/return E2E | `playwright test tests/galaxy.spec.ts --grep-invert "Visual QA screenshots" --workers=1` | **5 passed** |
| Production build | `DATABASE_URL=… DIRECT_URL=… AUTH_SECRET=… INGEST_API_KEY=… APP_URL=http://127.0.0.1:3100 NEXT_TELEMETRY_DISABLED=1 corepack pnpm --filter @paper-viewer/web build` | Passed |
| M2-2 candidate QA harness | `M2_VISUAL_QA_DATABASE_URL=… M2_VISUAL_QA_BASE_URL=http://127.0.0.1:3100 M2_VISUAL_QA_CHROMIUM_PATH=/snap/bin/chromium M2_VISUAL_QA_OUTPUT_DIR=docs/reports/m2-visual-qa/m2-2-candidate M2_VISUAL_QA_MILESTONE=M2-2 … tsx scripts/m2-visual-qa.ts` | **32 captures, 5 axe scans 0 violations, 0 overflow, assertions passed** |
| Baseline comparison | `… tsx scripts/compare-m2-visual-qa.ts docs/reports/m2-visual-qa/baseline docs/reports/m2-visual-qa/m2-2-candidate` | 25 compared / 0 dimension mismatches; written |
| M2-1 comparison | `… tsx scripts/compare-m2-visual-qa.ts docs/reports/m2-visual-qa/m2-1-candidate docs/reports/m2-visual-qa/m2-2-candidate` | 25 compared / 0 dimension mismatches; written |

**Skipped/unavailable/manual:** Vitest skipped files/tests are the repository's pre-existing DB-gated/unconfigured
suites (54 files / 549 tests); DB-gated CI jobs cover those in PR checks. No Firefox/WebKit browsers, physical
touch-device sessions, manual screen-reader sessions, or hardware-GPU runs were available locally. Galaxy's historical
visual-screenshot spec was excluded locally to preserve `docs/reports/galaxy-visual-qa/`.

## 11. Security, permission and scope invariants

- **Not changed:** Prisma schema/migrations, `apps/web/lib/journey.ts` APIs/services, workspace context/authorization,
  auth/session/cookies/CSRF/rate limits, navigation architecture, package manifests/lockfile, CI workflows, Galaxy
  visual code, auth visuals, historical M2-0/M2-1/auth reports and media.
- **Preserved:** Workspace-authoritative route context (`allowSessionDefault: false`), private/shared visibility
  filtering, owner/member edit checks (`workspaceWritable`, path ownership, role), Journey create/edit/archive
  permissions, layout shared/personal APIs, report permissions, Galaxy portal return context, and canonical resource
  resolution.
- **Two non-Journey source touches (accessibility only, no visual/behavioral redesign):**
  `apps/web/components/shell/shell-frame.tsx` adds screen-reader text to the icon-only mobile command button (desktop
  visible text unchanged; no `aria-label` mismatch); `apps/web/components/galaxy/galaxy-portal.tsx` changes the
  interactive portal SVG role from `img` to `group`. Both were required to make the Journey axe scans pass with 0
  violations and do not alter layout, styling, data, or auth.
- **No new dependencies, fonts, raster assets, external requests, or duplicate domain models.** Fallback/localized copy
  added to all six message catalogs with key/placeholder parity.

## 12. Acceptance criteria matrix

| ID | Criterion | Verdict | Evidence / limitation |
| --- | --- | --- | --- |
| JRN-01 | 1440×900 initial camera ≥45°, ≥65% active path nodes, ≥6 nodes, woven world | **PASS** | 50° elevation; 29/29 nodes (100%); 7 shared resources, 4 paths; capture `journey-initial-overview-desktop-en.png`. |
| JRN-02 | 390×844 carpet and ≥4 nodes visible, no overflow, controls/path access usable | **PASS** | Mobile overview capture; `journey-redesign.spec` asserts ≥4 visible, no overflow, Filters path sheet; compact framing. |
| JRN-03 | Path/node camera eases 700–1100 ms, keeps context, never teleports; reduced motion immediate | **PASS** | 900 ms controller; path focus distance 101.9 vs 154.6, transition observed active; reduced-motion focused capture transition idle; unit tests cover easing/endpoints. |
| JRN-04 | Focused selection label/ring/ownership/inspector; Recenter/Home smooth return preserving filters | **PASS** | Focused capture shows full wrapped label, ring/beam/halo, participant swatches, inspector; Escape/Home return to 50°/100% overview in E2E and QA. |
| JRN-05 | Overview has woven field/relief, medallion/border, illumination; close approach micro ornament; no generic crystal dominance | **PASS** | Main border/cartouches, medallion, woven relief, muqarnas crown, micro LOD; captures reviewed desktop/tablet/mobile; crystals replaced. |
| JRN-06 | Four paths distinguishable by color+stitch+owner/status; shared nodes once with ports/participants | **PASS** | Path rail/cards with color+pattern+owner/status; model tests verify 8 colors/patterns/dashes and 3-participant shared report; shared selected capture shows 3 participants/ports; `3×` label. |
| JRN-07 | Path color never entity type; six families/statuses distinguishable by shape/label/relief; archived inspectable | **PASS** | Family shapes incl. new WEBSITE; status seals + elevation + labels; model tests; archived targets retain inspector and subdued tone (existing + tested). |
| JRN-08 | Multiple Journeys switchable; rail/Manage/2D views/report/Galaxy portal functional | **PASS** | Existing Journey positioning/report (3) and bounded-read (5) specs pass; Galaxy context specs (5) pass; candidate fixture has 2 Journeys. |
| JRN-09 | Loading/empty/error/WebGL fallback localized, visible, accessible, non-blank; 2D views remain | **PASS** | Redesigned loading/error, localized empty, interactive 2D fallback map; E2E WebGL-disabled test verifies Graph/Outline remain; axe fallback 0. |
| JRN-10 | English LTR, Persian RTL, mobile visual review; six locale key parity | **PASS** | EN/FA desktop, EN mobile/tablet, RTL overview captures reviewed; 32/32 no overflow; `app/messages.test.ts` parity. Visual capture only EN/FA (documented). |
| JRN-11 | Keyboard, semantic node list, focus-visible, reduced motion, 2D alternatives cover actions | **PASS** | Axe 0 across 5 scans; keyboard-operable fallback/path/rail/controls; sr-only node list localized; reduced-motion capture/E2E; 2D views. Manual screen-reader session not performed. |
| JRN-12 | Quality/LOD/disposal/visibility pausing intact; balanced ≥30 FPS hardware; repeated mount/unmount no leaks; software interactive | **PASS WITH LIMITATION** | Software low tier 22.2 FPS avg (≥12 target), 114 draw calls/174k triangles, context loss/restore full rebuild, 10 client-side mount/unmount cycles created=released=22 contexts with 0 errors; no hardware-GPU ≥30 FPS claim. |

**Cross-cutting:** VIS-01–06 (shared tokens/type/color+non-color/motion/RTL) satisfied; A11Y-01–07 satisfied with manual
screen-reader/touch limitation; PERF-01–05 satisfied for software tier with no hardware-GPU claim.

## 13. Implementation decisions and deviations

- Added pure `journey-camera.ts` to share camera math between renderer and tests rather than leaving framing implicit in
  the component.
- Added an opt-in M2-2 extension to the existing QA harness (`M2_VISUAL_QA_MILESTONE=M2-2`) instead of forking a second
  harness; default 25-image matrix and historical baseline behavior remain intact.
- Added a real interactive 2D SVG fallback map (not just text) and wired context-loss/restore via the standard
  `WEBGL_lose_context` extension; scene rebuild uses a `sceneVersion` counter so the canonical data layer reliably rebuilds
  even if React batches the `ready` state across cleanup/re-init.
- Replaced generic glass/crystal accents with glazed muqarnas cells and tiled finials while keeping the existing
  Tabriz/Isfahan/Kashan environment and Art Direction Studio foundation.
- Added small accessibility fixes outside Journey files (mobile command button accessible text; portal SVG `role`),
  documented in §11; no visual redesign of shell or Galaxy.

## 14. Known limitations

1. **Software WebGL only:** all visual/performance evidence is local headless Chromium 159 with SwiftShader/llvmpipe.
   22.2 FPS low-tier average is a software result; balanced/high hardware ≥30 FPS is not claimed without a real GPU host.
2. **Manual accessibility/browser coverage:** no human screen-reader, physical touch-device, forced-colors/high-contrast,
   Firefox or WebKit sessions were performed; automated axe/keyboard checks passed.
3. **Scene-init metric scope:** `journeyInitMs` measures renderer-effect start → first frame (274–405 ms), not the full
   navigation/hydration waterfall; route shell/controls are server-rendered and do not wait for WebGL.
4. **Locale visual coverage:** Journey visual captures cover English LTR and Persian RTL; all six catalogs are covered by
   automated key/placeholder parity, but Chinese, Arabic, French and German Journey layouts were not separately captured.
5. **Context-loss testing:** verified in Chromium with `WEBGL_lose_context`; recovery on other browsers/GPU drivers is not
   measured. The fallback map remains available whenever context restoration fails.
6. **Mobile sheet overlap:** the details sheet occupies the lower stage; compact focus bias keeps the selected node/label
   in the upper band, but a very long wrapped label can still overlap nearby map nodes.
7. **Large-Journey fallback density:** the 2D SVG fallback fits all canonical nodes into one viewBox; the 29-resource QA
   fixture is readable, while a 255-node path (existing bounded-read fixture) is naturally dense in the flat map; the
   semantic node list, quick-select chips, and Graph/Tree/Timeline/Outline views remain available.
8. **Fixture/rendering variance:** generated fixture IDs affect deterministic layout hashes and starfield seeds, so
   pixel comparisons across runs include fixture variance; software frame timing and runtime snapshot timestamps remain
   nondeterministic. Same-fixture geometry/dust are deterministic.
9. **Expected QA console entries:** 5 entries in the candidate manifest are intentional/expected: Galaxy injected 500
   (1), Journey invalid-route error boundary (2), and WebGL-disabled warnings in fallback and axe-fallback scenarios (2).
   Normal flows produced no unexpected console/page errors.
10. **Historical visual specs:** Galaxy's old visual-screenshot spec was not run locally so `docs/reports/galaxy-visual-qa/`
    remained untouched; M2-2 changed no Galaxy visuals.

## 15. Git, PR, CI and preservation

- **Starting commit:** `d84a934f91fbb2299c9af494ab639b8a00f4815e` (verified `origin/main`; remote had not advanced)
- **Branch:** `feat/m2-2-journey-redesign`
- **Implementation commit:** `c9796cdf37538d1e6884e0d6d5a93699617fd4ea`
- **Metric fix / candidate capture commit:** `8c021595c7d2c23a23e35e40b3ac4263b8d33b40`
- **Report/evidence commit:** `e87b6cb` (full SHA recorded in PR #46)
- **PR:** [#46](https://github.com/mehdiFeghhi/ResearchFlow/pull/46) — all required checks passed before merge:
  Static checks and standard tests, Production build, PostgreSQL migrations and DB-gated tests, Python service
  contract tests, Start the Compose stack and exercise first use, Build/SBOM/scan application image, CodeQL
  (JavaScript/TypeScript + Python) and GitGuardian Security Checks.
- **Final remote `main`:** verified after merge and required final-main checks (recorded in the delivery follow-up)
- **Worktree:** `/home/mehd/Researcher_Lab/worktrees/active/m2-2-journey-redesign` — clean after delivery
- **Preservation:** primary worktree untouched; consolidation report SHA-256 unchanged
  (`8fca43e77f8adc351f3658eae3d9fbb61acb7949118fbf544dad4f2cf5ade87a`); `wip-m2` 14 dirty entries and `feat-m10c1`
  5 dirty entries untouched; no tags or releases created; disposable QA database dropped after delivery.
