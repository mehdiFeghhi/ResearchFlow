# ResearchFlow — M2-2 Research Journey Redesign Implementation Brief

**Milestone:** M2-2 — Research Journey elevated presentation and Persianate craft refinement (maps to roadmap **M2-B**)
**Date:** 2026-12-17
**Starting commit:** `d84a934f91fbb2299c9af494ab639b8a00f4815e`
**Authoritative design contract:** [`M2-VISUAL-DESIGN-CONTRACT.md`](./M2-VISUAL-DESIGN-CONTRACT.md)
**Visual QA workflow:** [`M2-VISUAL-QA-WORKFLOW.md`](./M2-VISUAL-QA-WORKFLOW.md)
**Prior visual reports:** [`M2-1 Galaxy`](../reports/m2-visual-qa/M2-1-GALAXY-REDESIGN-REPORT.md),
[`M2-AUTH`](../reports/auth-visual-qa/AUTH-EXPERIENCE-REDESIGN-REPORT.md)
**Scope:** Research Journey only. No Galaxy/auth restyle, no schema/migration/API/navigation change, no new dependency.

## 1. Purpose

Research Journey is ResearchFlow's living Persian research carpet: a spatial environment in which a
Workspace's canonical research resources are distributed across a woven world and traversed by
independently owned researcher paths. M2-2 raises that experience from a working visual prototype to a
coherent, production-quality spatial surface that satisfies **JRN-01–JRN-12**, **VIS-01–VIS-06**,
**A11Y-01–A11Y-07**, and **PERF-01–PERF-05** of the M2 design contract.

The target is not a decorative reskin and not a generic graph. The carpet is the spatial foundation; the
researcher paths are woven silk threads over it; canonical resources are legible, inspectable focal
objects; and collaboration is expressed through shared single nodes with one attachment port per
participating path.

## 2. Current architecture inventory

### 2.1 Route, data and authorization

| Layer | File(s) | Contract to preserve |
| --- | --- | --- |
| Route | `apps/web/app/w/[workspaceId]/journey/page.tsx` | Workspace-authoritative context via `getWorkspaceContext({ allowSessionDefault: false })`; `journeyId`, `path`, `layout=personal`, `entityType`/`entityId` query handling. |
| Loading / error | `apps/web/app/w/[workspaceId]/journey/loading.tsx`, `error.tsx` | Localized non-blank loading skeleton (`aria-busy="true"`) and route error boundary (`role="alert"`, retry). |
| Studio | `apps/web/app/w/[workspaceId]/journey/art-direction/page.tsx` | Art Direction Studio compares Tabriz / Isfahan / Kashan over the same canonical snapshot. |
| Canonical service | `apps/web/lib/journey.ts` | Bounded snapshot reads, path/node CRUD, layouts, visibility/permission rules, multi-Journey scoping. Do not change API or authorization semantics. |
| Domain DTOs | `@paper-viewer/core/journey`, `JourneySnapshotDto` in `apps/web/lib/journey.ts` | One node keyed by `(entityType, entityId)`; path participants carry per-path status; six entity families and five statuses. |

### 2.2 Projection and visual model

| File | Responsibility |
| --- | --- |
| `apps/web/components/journey/journey-model.ts` | Projection over the canonical snapshot (`buildJourneyModel`, `filterModel`). Aggregates shared resources exactly once, builds consecutive-path edges, deterministic polar layout, persisted layout overrides, collision/nudge helpers, `PATH_COLORS` and `PATH_THREAD_PATTERNS` / CSS swatches. |
| `apps/web/components/journey/journey-camera.ts` (new) | Pure deterministic camera math: establishing framing, elevation, guided approach, path framing, presets, easing and reduced-motion landing. |
| `apps/web/components/journey/journey-universe.ts` | Procedural Three.js living carpet: sky/atmosphere, infinite outer field, inner floral/geometric field, woven relief, medallion, field relief, illumination/crown, micro ornament, labels and lighting. |
| `apps/web/components/journey/journey-atlas.tsx` | Three.js renderer/scene lifecycle, camera controls, raycast selection, drag/nudge, path hover/focus, shared ports, selection treatment, LOD blending, visibility pausing, disposal, semantic node list, WebGL fallback. |
| `apps/web/components/journey/journey-experience.tsx` | Journey shell/state: snapshot refresh, Journey switching/creation/edit/archive, path rail visibility/focus, search/filter, quality, layout scope, drag/nudge/undo/reset, 2D view tabs, inspector/report sheet, Galaxy portal entry, URL/deep-link state. |
| `apps/web/components/journey/journey-views.tsx` | Graph / Tree / Timeline / Outline 2D projections over the same model. |
| `apps/web/components/journey/node-report-panel.tsx` | Per-node canonical report editing/publishing; keep intact. |
| `apps/web/components/journey-workstation.tsx` | Manage surface (canonical path editor); keep intact. |
| `apps/web/components/journey/journey-concept-studio.tsx` | Uses `JourneyAtlas` directly; changes to `JourneyAtlas` must remain compatible. |

### 2.3 Existing behavior and interaction contracts

- **Multiple independent Journeys per Workspace:** selector shows/switches/creates/edits/archives; switching
  replaces paths, selection, focus, preview layout, history and URL state.
- **Path rail:** toggles visibility, focuses one researcher path, hover previews, archived toggle, bounded
  "load more", legend and snapshot timestamp.
- **Selection:** pointer selection on canvas, semantic hidden node buttons, deep links, inspector/details,
  report tab, Galaxy portal for papers, canonical link, inspect, nudge pad, reset position.
- **Layout:** shared/personal scope, drag node / selected drag handle, arrow-key nudge, undo/redo/reset,
  persisted via existing APIs; deterministic automatic layout.
- **Camera:** orbit/zoom/pan, recenter, top-down, angled, selected-node approach.
- **2D alternatives:** Graph, Tree, Timeline, Outline remain available at all times; Manage stays the
  canonical editor.
- **Authorization:** only workspace-authoritative data is rendered; no private titles leak; edit controls
  respect `workspaceWritable`, ownership and role. Do not weaken or reimplement these checks.
- **Navigation:** Journey → Galaxy portal saves return state and preserves view/selection/filters/focus.

### 2.4 Existing tests and evidence

- `apps/web/components/journey/journey-model.test.ts` — shared canonical aggregation, edges, filtering,
  deterministic layout, layout overrides, collision/nudge.
- `apps/web/lib/journey.db.test.ts` — DB/service contracts.
- `apps/web/tests/journey.spec.ts` — bounded reads, shared/private visibility, multi-view switching, 390 px.
- `apps/web/tests/journey-positioning-report.spec.ts` — multi-Journey, drag/nudge/persist/undo/reset,
  shared/personal layout, per-node report.
- `apps/web/tests/galaxy.spec.ts` / `product-milestone.spec.ts` — Journey → Galaxy return context.
- `apps/web/scripts/m2-visual-qa.ts` — 25-capture M2 baseline (13 Journey captures); comparison helper.
- Persistent baseline: `docs/reports/m2-visual-qa/baseline/` (unchanged); M2-1 candidate (unchanged).

## 3. Visual direction and spatial composition

### 3.1 One concept: the living Persian research carpet

The Journey is a woven world seen from an elevated top-down/isometric camera. It must read as a
contemporary Persian carpet composed of:

- **Central field and Toranj:** a layered court medallion and rosette at the origin, carrying the TOPIC
  region, surrounded by spiral eslimi vines, Khataei florets and Bakhtiari garden plots.
- **Regional grammar:** deterministic polar regions for canonical entity families (TOPIC centre; PAPER,
  FINDING, REPORT, TASK, WEBSITE rings) with subtle relief/elevation for journey state. Ornament organizes
  the world; it never replaces resource identity.
- **Main border and guard bands:** a clearly readable inner main border around the active research field
  (cartouches, rosettes, guard stripes) plus the continuing outer geometric belt and horizon field so the
  carpet reads as a border-structured carpet at overview, not a flat blue disc.
- **Craft hierarchy:** at overview three layers are visible — (1) woven field/relief and warp/weft texture,
  (2) medallion/border/regional bands, (3) illumination/atmosphere and silk-gold accents. Close approach
  reveals (4) micro ornament: tilework stitches, arabesque knots, node rings/beads and family detail.
- **Persianate vocabulary:** Tabriz / Isfahan / Kashan carpet structure, illumination/negargari, girih
  geometry, muqarnas vaulting, arabesque/eslimi/khataei, cypress and boteh motifs, glazed tilework.
- **Removed/replaced generic accents:** the existing glass-petal crown and octahedron "crystals" are
  replaced with a muqarnas-inspired glazed illumination crown / tilework finials. No generic fantasy
  crystals, sci-fi particles, neon HUD, floating island, platform, terrain or rectangular frame.

### 3.2 Palette and lighting

- Calmer, less saturated deep lapis/midnight ground than the baseline; warm ivory/parchment and antique
  gold as the scholarly key light; turquoise/mineral green as the signature silk fill; restrained rose /
  terracotta accents. Avoid uniformly crushed black, electric-blue wash, neon bloom and blown highlights.
- Path ownership colors remain the eight contract keys: `indigo #8ea8ff`, `teal #42d6c8`,
  `rose #f29bb0`, `amber #e9bf7e`, `violet #c3a6f5`, `cyan #80d7f0`, `olive #9fd3a8`, `slate #a9b6c9`.
  They encode researcher/path ownership only, never entity type.
- Threads are translucent braided silk/glass ribbons: readable 0.72–0.94 at overview, active/focused path
  emphasized, non-focused dimmed but no lower than ~0.25 and still identifiable. Dark underlay keeps
  threads legible over ornament. Stitch patterns remain distinct non-color cues.
- Node objects sit on dark woven settings with warm ivory/gold bodies, restrained turquoise/lapis/coral
  accents and dark underlays; selection adds ring/outer ring/beam/halo and a detached readable label.

### 3.3 Spatial composition and camera

- **Establishing view:** camera elevation ≥45° above the horizon; frames the active carpet field and a
  substantial portion of actual canonical nodes/paths (QA target ≥65% of active path nodes and ≥6 distinct
  canonical nodes in the dense fixture). Computed from node bounds and canvas aspect so desktop, tablet and
  mobile remain composed; no immediate ground-level close-up or abrupt jump.
- **Guided approach:** selecting a node or focusing a path eases camera position and target over 700–1100 ms
  (900 ms default) with cubic ease-out. Latest command wins; user orbit input cancels travel; no teleport.
  Surrounding path context stays visible; focused node remains readable.
- **Focused inspection:** readable detached label (title, type, status, participant swatches), selection
  ring/beam, path ownership cues, details/report inspector, shared participant list, actions and Galaxy portal.
- **Coherent return:** Recenter/Home eases back to the establishing pose in one smooth move preserving path
  visibility/filters. Escape closes selector/paths/sheet/selection and returns to overview without losing
  filters; clearing path focus also eases back to the overview.
- **Presets:** Top-down (near plan view), Angled (lower oblique but still elevated), Recenter/Home.
- **Reduced motion:** camera commands land at final framing immediately (no travel); ambient animations,
  pulses, dust rotation and thread flow are disabled; selection/ornament remain complete and static.

## 4. Canonical resources, paths and collaboration

### 4.1 Canonical resources

- One rendered object per `(entityType, entityId)`, built by `buildJourneyModel`; multiple paths add
  `participants` and ports, never duplicate nodes.
- Six canonical families keep distinct shape/relief/region and accessible labels:
  - TOPIC — twelve-fold court medallion.
  - PAPER — open folded-page spread on octagonal frame (with Galaxy portal).
  - FINDING — Khataei rosette with raised petals/pistil.
  - REPORT — eight-point court star with crown/rosette detail.
  - TASK — compact hexagonal instrument frame with status glyph.
  - WEBSITE — distinct diamond/cartouche lattice frame with four corner studs (new explicit family shape).
- Status (ACTIVE, PLANNED, COMPLETED, BLOCKED, ABANDONED) is readable by shape/label/relief plus color:
  elevation relief, status-colored ring plus a small non-color status seal glyph on each node, and text in
  labels/inspector/legend. Archived targets are subdued but remain selectable/inspectable.

### 4.2 Researcher-owned paths

- Each path keeps its owner/name/status, color key, stitch pattern and thread geometry.
- Path focus emphasizes the selected path's threads/nodes and dims others while preserving context;
  the path rail, scope pill, owner labels and pattern swatches identify ownership without color.
- Hovering a path previews emphasis without rebuilding geometry.

### 4.3 Shared resources and intersections

- Shared nodes render once with double-ring shared treatment; each participating path receives one fixed
  radial attachment port with its ownership color plus a pattern-specific bead shape (non-color cue).
- Selecting a shared resource lists every participant path, owner and per-path status in the inspector.
- Paths may overlap on shared resources and diverge on exclusive nodes; edges are consecutive per path and
  never merge at the resource center.

## 5. Responsive, RTL and accessibility

- **Desktop 1440×900:** three-part shell (path rail, spatial stage, inspector) with compact header; stage
  must remain the dominant visual area.
- **Tablet 768×1024:** stage and inspector/sheet adapt without horizontal overflow; controls remain usable.
- **Mobile 390×844:** compact header, stage with ≥4 distinct nodes visible, path access via Filters sheet,
  camera/layout controls usable, inspector bottom sheet scrolls, no horizontal overflow.
- **RTL (fa/ar):** logical inline/block properties, mirrored panel/sidebar order, mirrored directional
  glyphs, no letter-spacing on Arabic/Persian script, canvas overlay controls positioned logically.
- **Keyboard:** logical order through header/tabs/rail/stage controls/fallback/list/inspector; visible
  2 px + 2 px focus rings; canvas selection always mirrored by semantic node buttons; no keyboard traps.
- **Screen readers:** one `<h1>`, labelled controls/groups, localized aria labels, semantic node list,
  shared participant labels, role=status/alerts for loading/empty/error/layout status, decorative SVG
  `aria-hidden`, meaningful fallback map labels.
- **Non-WebGL fallback:** localized notice plus a meaningful interactive 2D SVG carpet map (rings, border,
  edges with path colors/dashes, family-shaped nodes, shared rings, selection highlight, keyboard-operable
  node buttons) while Graph/Tree/Timeline/Outline/Manage remain available. Context loss shows the same
  fallback and restores the WebGL scene when the context returns.
- **Touch targets:** primary mobile controls ≥44 px, desktop ≥32 px; all controls ≥24 px.

## 6. Rendering, performance and lifecycle

- Extend the existing Three.js engine; no second Journey engine or domain model.
- **Instancing/shared resources:** node families, plinths, shared rings, ports, muqarnas crown, border
  cartouches, knots and stitches use instanced meshes/shared geometries/materials; threads use one batched
  ribbon mesh plus one underlay; glow uses one additive points draw. No post-processing chain.
- **Determinism:** replace `Math.random()` dust placement with a fixed-seed PRNG; layout/camera/ornament are
  deterministic functions of canonical data, aspect and quality. Repeated captures of the same fixture must
  not materially differ except documented timestamps/transition frames/software-WebGL rasterization.
- **LOD/quality tiers:** preserve `auto`/`high`/`low` with software-WebGL detection, DPR caps, distance-based
  micro/illumination blending, and visibility/tab pausing.
- **Lifecycle:** dispose geometries, materials, textures, controls, listeners, observers and renderer on
  unmount and scene rebuild; `forceContextLoss()` on cleanup; guard context loss/restore; no duplicate RAF
  loops. Expose non-sensitive render metrics as `data-journey-*` attributes for QA measurement only.
- **Budgets (validation host, software WebGL):** software/low tier interactive ≥12 FPS average over 5 s;
  balanced hardware target ≥30 FPS (not claimed without hardware GPU); first interactive state within 4 s
  after route load for fixture; 10 repeated mount/unmount cycles must not exhaust WebGL contexts or leak
  console errors. Report SwiftShader/llvmpipe results separately from any hardware claim.
- **No new dependencies, fonts, raster backgrounds or external asset requests.**

## 7. Testing and visual QA acceptance criteria

### 7.1 Unit/component tests

- Camera helper: establishing elevation ≥45°, aspect/mobile framing, guided approach duration 700–1100 ms,
  path framing, preset poses, eased interpolation endpoints, reduced-motion instant landing.
- Model: eight unique ownership colors and unique stitch patterns; shared resource appears once with all
  participants/colors/statuses; overlapping/diverging edges per path; entity families never use ownership
  color as type; archived target inspectable; deterministic layout.
- Rendering/fallback: seeded dust sequence deterministic; fallback map renders one element per canonical
  node with labels, shared/selection cues; path swatch/dash mapping.
- Existing model/component tests must continue passing without weakening.

### 7.2 Browser regression tests

- Journey overview, selection, deep link, shared participant list, path focus, camera presets/recenter,
  Escape/close return, reduced-motion immediate framing, mobile no-overflow + node visibility, RTL,
  keyboard/semantic node list, WebGL-disabled fallback map, context-loss fallback and restore, 2D views,
  Galaxy portal return, multiple Journeys, layout persistence/undo/reset, reports.
- Existing `journey.spec.ts`, `journey-positioning-report.spec.ts`, Galaxy context specs, full web Vitest
  suite, workspace typecheck, production build.

### 7.3 Visual QA evidence

- Dedicated candidate directory: `docs/reports/m2-visual-qa/m2-2-candidate/`.
- Keep M2-0 baseline, M2-1 Galaxy candidate, and auth evidence unchanged.
- Required candidate captures (in addition to the existing 25-image matrix):
  1. Full Journey overview (initial).
  2. Focused individual researcher path.
  3. Multiple overlapping paths / diverging paths (overview + angled).
  4. Shared canonical resource selected with multiple path connections/participants.
  5. Selected resource and inspector.
  6. Active and completed research states.
  7. Desktop 1440×900.
  8. Tablet 768×1024.
  9. Mobile 390×844 (overview + selected).
  10. Persian RTL desktop.
  11. Non-WebGL fallback (interactive 2D map).
  12. Reduced-motion overview (and focused landing).
  13. Camera transition / context-loss-restore evidence.
- Manifest records camera elevation, visible node ratio/distinct count, effective quality, renderer,
  draw calls/triangles/geometries/textures where available, scene init time, frame-time statistics in the
  validation environment, fixture counts, overflow, locale/dir, console/page errors and expected injected
  errors.
- Compare candidate to `baseline/` with `compare-m2-visual-qa.ts`; explain material differences (intended
  Journey redesign vs unchanged Galaxy/auth).
- Accessibility: axe scans for representative Journey states (desktop EN, RTL, mobile, fallback) plus
  keyboard/focus/reduced-motion checks.
- Manual browser review of all candidate captures; limitations documented honestly.

## 8. File plan

| File | Change |
| --- | --- |
| `docs/product/M2-2-JOURNEY-REDESIGN-BRIEF.md` | This brief. |
| `apps/web/components/journey/journey-camera.ts` (+ test) | Deterministic camera framing/transition helpers. |
| `apps/web/components/journey/journey-universe.ts` | Calmer palette, main border, muqarnas illumination crown replacing crystals, seeded dust, refined lighting/relief. |
| `apps/web/components/journey/journey-atlas.tsx` | Camera transitions, context loss/restore, interactive 2D fallback map, website family, status seals, pattern-shaped shared ports, metrics attributes, label cues, event cleanup. |
| `apps/web/components/journey/journey-model.ts` (+ test) | Optional dash/pattern helpers and ownership/shared/divergence tests; no domain model change. |
| `apps/web/components/journey/journey-experience.tsx` | Elevated shell chrome, Escape/close return, path-focus camera wiring, non-color cues, responsive/RTL refinements, classes. |
| `apps/web/components/journey/journey-concept-studio.tsx` | Compatible props/reduced-motion handling if needed. |
| `apps/web/app/w/[workspaceId]/journey/loading.tsx`, `error.tsx` | Localized carpet-identity loading/error states. |
| `apps/web/app/globals.css` | Journey visual system and responsive/accessibility styles (appended; no token fork). |
| `apps/web/messages/*.json` | Add minimal localized fallback labels in all six locales with key parity. |
| `apps/web/scripts/m2-visual-qa.ts` | Optional M2-2 extended Journey captures/metrics/axe; baseline behavior preserved. |
| `apps/web/tests/journey-redesign.spec.ts` (or focused additions) | Browser regression coverage for new interactions/fallback/context loss/reduced motion. |
| `docs/reports/m2-visual-qa/m2-2-candidate/` | Candidate PNGs, manifest, comparison. |
| `docs/reports/m2-visual-qa/M2-2-JOURNEY-REDESIGN-REPORT.md` | Final evidence/acceptance report. |
| `docs/release/ROADMAP.md`, `docs/product/M2-VISUAL-QA-WORKFLOW.md`, `docs/reports/m2-visual-qa/README.md` | Status and QA documentation updates. |

## 9. Risks and mitigations

- **WebGL/SwiftShader variability:** deterministic geometry/dust and settled-state captures; transition
  frames treated as qualitative; no hardware FPS claim.
- **Ornament obscuring data:** dark underlays for labels/threads/nodes, restrained ornament contrast,
  LOD fade, calm palette, QA review at overview/focus/mobile/RTL.
- **Camera disorientation:** single eased transition controller, latest command wins, orbit input cancels,
  reduced-motion immediate landing, explicit Home/Recenter.
- **Context loss leaks:** explicit lost/restored listeners, guarded frame loop, full cleanup + epoch rebuild,
  forceContextLoss on disposal, repeated mount/unmount test.
- **Regression to existing contracts:** no API/schema/auth/navigation changes; run existing Journey/Galaxy
  E2E, DB tests, full web Vitest, typecheck, production build, and preserve all selectors/testids/text.
- **RTL/localization:** logical CSS properties, script-aware tracking, six-locale key parity test, RTL
  captures and axe scans.
