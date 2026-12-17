# ResearchFlow — M2-1 Galaxy Redesign Report

**Milestone:** M2-1 (M2-A Literature Discovery Galaxy redesign)
**Date:** 2026-12-17
**Starting commit:** `ddf76b4d71a7d4367d7f1134ad30829bb42ce5b0`
**Branch:** `feat/m2-1-galaxy-redesign`
**Design authority:** [`M2-VISUAL-DESIGN-CONTRACT.md`](../../product/M2-VISUAL-DESIGN-CONTRACT.md), [`M2-1-GALAXY-REDESIGN-BRIEF.md`](../../product/M2-1-GALAXY-REDESIGN-BRIEF.md)
**QA workflow:** [`M2-VISUAL-QA-WORKFLOW.md`](../../product/M2-VISUAL-QA-WORKFLOW.md)
**Candidate evidence:** [`m2-1-candidate/`](./m2-1-candidate/) (12 retained Galaxy PNGs from the 25-capture run, `manifest.json`, `comparison.json`; the 13 unchanged-surface Journey PNGs were pruned during the 2026-12-18 repository consolidation and remain recorded in the manifest/comparison metadata)

## Executive summary

**Final verdict: PASS WITH DOCUMENTED LIMITATIONS.**

The Galaxy experience has been redesigned from a sphere/nebula node graph into a classical celestial atlas of bound
scholarly folios. Papers are now multi-part documents (cloth board, spine with antique-gold bands, bookmark ribbon,
layered page block and hinged parchment title leaf with scholarly serif typography) arranged deterministically in a
deep atlas environment with an engraved sky plate, three parallax star/dust layers, warm/cool lighting and restrained
fog. Relationships are rendered as scholarly filaments with relationship-specific color, dash pattern, glyph marker and
CITATION arrowheads, with incident-edge emphasis and non-incident dimming. The Portal and 2D accessible fallback share
the same document glyph and relationship vocabulary. Explorer chrome, loading/empty/error states, inspector, list,
legend and filters now follow the classical scholarly atlas visual system while preserving all canonical behavior,
test IDs, context-return contracts and six-locale/RTL support.

No production Journey visuals, schema/migrations, dependencies/package manifests, authentication/tenancy, Agent/Hermes
defaults, navigation/domain models, CI policies, historical reports/media or release assets were changed.

Limitations are explicit below: validation used software WebGL (SwiftShader), no hardware-GPU FPS claim is made, manual
screen-reader/touch/cross-browser sessions were not performed, and a pre-existing mobile shell command button outside
Galaxy scope is reported by whole-document axe scans.

## Visual implementation

### Document archetype (`galaxy-canvas.tsx`, `galaxy-paper.ts`)

- Every canonical Paper is rendered as a multi-part classical folio: one vertex-colored body combining cloth cover
  board, deep-cloth spine, two antique-gold binding bands and a bookmark ribbon; a separate parchment page block; and a
  hinged parchment title leaf. No `SphereGeometry`, `IcosahedronGeometry`, planet-like proxy, glowing ball or flat
  dashboard card represents a paper.
- The title leaf uses a procedural parchment texture with deterministic fibre/age shading, double antique-gold
  illuminated border with corner lozenges, eight-point rosette, serif title wrapping, authors, venue/year imprint and
  bottom fleuron. Titles are complete on the leaf and in DOM/accessible surfaces.
- Focal and selected folios open around the spine hinge (smooth easing, instant under reduced motion); hovered folios
  partially open and lift; corner-bracket selection frames (gold for focal/selected, turquoise for hover) provide a
  non-color selection cue. Deterministic per-paper orientation seed adds physical variation without changing layout.
- Scale is derived deterministically from the existing `nodeRadius` semantics (`documentScale`); focal is 1.16, direct
  neighbours and deeper papers scale by citation/degree metadata with bounded min/max. At 1440×900 overview the focal
  folio renders at roughly 100 px tall and direct neighbours at roughly 37 px or more (contract thresholds ≥64 px and
  ≥32 px).

### Classical celestial-atlas environment (`galaxy-environment.ts`)

- `scene.background` is a procedural atlas sky plate: deep indigo-black gradient, restrained lapis/turquoise washes,
  engraved astrolabe rings, tick marks, tilted ecliptic ellipses, faint coordinate graticule, deterministic far star
  specks and a vignette that keeps chrome legible.
- Three deterministic parallax `Points` layers (far ivory stars, mid lapis stars, near warm dust) use a shared soft
  circular sprite texture so points never render as square pixels; slow drift is disabled under reduced motion.
- Hemisphere warm/cool ambient, warm ivory directional key light, cool lapis fill and restrained turquoise rim light
  illuminate parchment/cloth materials. `FogExp2` provides atmospheric depth without washing out labels or lines.
- No post-processing/bloom chain and no decorative sphere/planet meshes were introduced.

### Relationship visualization

- All eight relationship types retain `RELATIONSHIP_STYLE` semantics: color + dash pattern (world-unit dashed `Line2`
  materials) + glyph marker sprite at incident edge midpoints + legend/filter labels. `CITES` relationships use an
  `InstancedMesh` cone arrowhead pointing along the curve direction.
- Filaments are curved and trimmed to folio attachment offsets, so they attach near document edges rather than through
  title leaves.
- Selection/hover/focal focus highlights incident relationships (opacity 0.94, wider stroke, visible glyph/arrow) and
  dims non-incident relationships to opacity 0.20; glyph/arrow visibility follows the same state. Relationship evidence
  and provenance remain in the inspector unchanged.

### Camera and exploration behavior (`galaxy-camera.ts`, `galaxy-canvas.tsx`)

- Establishing overview is aspect-aware: wide desktop uses distance 19.5 / height 7.2; narrow/mobile stages pull back
  smoothly (`fitFactorForAspect`, bounded 1.9).
- Focus uses a 720 ms cubic ease-out transition along the current viewing direction to a bounded contextual distance
  (8.0 × fit factor, adjusted for selected emphasis), keeping selected paper and neighbouring papers visible. Reset and
  restore use the same guided transition; zoom uses 320 ms. Latest command wins; reduced motion applies final framing
  immediately with no travel.
- Existing camera history/restore/zoom, URL `paperId` sync, Escape/close behavior and orbit controls bounds are
  preserved.
- Labels are priority-ranked (selected/hovered/focal → direct neighbours → deeper/camera distance), collision-suppressed
  via `placeLabelRects`, kept within the viewport and rendered at a readable screen size. Titles wrap to up to three
  lines (complete for fixture titles), with dark scholarly plates, gold rule and relationship-color bookmark.

### Inspector, Portal, 2D fallback and chrome

- **Inspector** (`galaxy-inspector.tsx`): all existing fields, actions, relationships, evidence, provenance, identities,
  topics and test IDs preserved; scholarly serif title, gold eyebrow/rules, consistent 11 px+ metadata typography.
- **Portal** (`galaxy-portal.tsx`): compact atlas plate with shared `DocumentGlyph` folio nodes (no circles/spheres as
  papers), curved relationship paths with dash/CITES markers/glyphs, focus-visible rings, preserved API, origin/return,
  hover/inspect/enter/expand behavior and test IDs.
- **2D fallback** (`galaxy-fallback.tsx`, `galaxy-motif.tsx`): celestial-atlas ground with engraved rings and deterministic
  stars; all nodes rendered with the shared layered-folio `DocumentGlyph` (no circles as paper proxies), open focal/selected
  folios, curved relationship paths with dash/CITES arrow markers/glyphs, incident emphasis/dimming, priority label
  plates with collision suppression, pan/zoom/keyboard/selection behavior and localized `graphAria` group label.
- **Explorer chrome** (`galaxy-explorer.tsx`, `globals.css`): classical atlas background, gold hairline panels/header,
  serif display titles, engraved stage corner frame, classical folio/astrolabe loading mark (reduced-motion aware),
  styled empty/error states (`role="alert"` on error), 44 px primary mobile controls/nav, logical RTL layout preserved.
- **Paper list / legend / filters / search / saved / providers**: Galaxy-scoped visual alignment, document glyphs in the
  paper list, relationship glyphs in legend/filters, minimum 11 px metadata typography; behavior and test IDs preserved.

### Responsive, RTL, reduced motion

- Desktop 1440×900, mobile 390×844, English LTR and Persian RTL captures pass with `scrollWidth <= innerWidth` for every
  capture. RTL mirrors chrome/logical layout and directional glyphs only; 3D Latin title text is never mirrored.
- `prefers-reduced-motion: reduce` disables star drift, folio open animation travel (state still applies), camera travel,
  loading/orbit animations and portal drift.

## Architecture

### Added files

| File | Purpose |
| --- | --- |
| `apps/web/components/galaxy/galaxy-camera.ts` | Pure deterministic overview/focus/zoom/restore camera math and bounds. |
| `apps/web/components/galaxy/galaxy-paper.ts` | Document geometry constants, scale/open/emphasis helpers, label priority/placement/wrapping, relationship dash mapping, procedural title/label/glyph textures and shared document resources (including consolidated vertex-colored body geometry). |
| `apps/web/components/galaxy/galaxy-environment.ts` | Deterministic atlas sky plate, three star/dust layers with soft star texture, lighting rig and sky/fog constants. |
| `apps/web/components/galaxy/galaxy-motif.tsx` | Shared SVG `DocumentGlyph`, `DocumentLabelPlate` and `RelationshipArrowMarker` used by Portal and 2D fallback. |
| `apps/web/components/galaxy/galaxy-visual.test.ts` | 13 unit tests for scale/open/emphasis, camera framing/zoom/restore, label prioritization/collision/wrapping, relationship dash mapping and orientation/attachment helpers. |

### Modified files

- `apps/web/components/galaxy/galaxy-canvas.tsx` — full scene redesign, label/camera/relationship/highlight behavior,
  quality tiers, visibility pausing and complete disposal.
- `apps/web/components/galaxy/galaxy-fallback.tsx` — classical atlas 2D fallback using shared document glyphs/labels.
- `apps/web/components/galaxy/galaxy-portal.tsx` — atlas-plate Portal using shared document glyphs and relationship
  vocabulary; preserved API/origin/selectors.
- `apps/web/components/galaxy/galaxy-explorer.tsx` — presentation/chrome/loading/empty/error/stage updates; releases
  WebGL capability-probe context; all state/API/context behavior preserved.
- `apps/web/components/galaxy/galaxy-inspector.tsx` — scholarly typography/hierarchy styling; fields/actions/test IDs
  preserved.
- `apps/web/components/galaxy/galaxy-paper-list.tsx` — document glyph rows, relationship accent, accessible-name fix
  (visible text is now the accessible name).
- `apps/web/components/galaxy/galaxy-legend.tsx` — glyph + dash + label legend styling.
- `apps/web/components/galaxy/galaxy-filters-panel.tsx`, `galaxy-search-panel.tsx`, `galaxy-saved-panel.tsx`,
  `galaxy-providers-panel.tsx` — Galaxy-scoped visual/typography alignment only.
- `apps/web/app/globals.css` — scholarly material CSS variables, atlas background/panel/plate/frame/loading classes,
  reduced-motion handling. Existing Journey classes unchanged.
- `apps/web/components/galaxy/galaxy-explorer.test.tsx`, `galaxy-portal.test.tsx` — added document-glyph/no-circle,
  localized fallback role/aria, loading/error role assertions; existing behavior tests preserved.
- `docs/release/ROADMAP.md`, `docs/reports/m2-visual-qa/README.md` — M2-A completion record and candidate index.

### Preserved contracts

- `apps/web/lib/galaxy/*`, Galaxy API routes, DTOs, canonical `Paper`/`PaperRelationship` models, provider integrations,
  search/filters/saved views, inspector data/actions, `context-memory.tsx`, `session-state.ts` — unchanged.
- No schema/migration, package manifest/dependency, authentication/tenancy, Agent runtime, navigation/domain, CI policy,
  Journey visual, historical report/media or release/tag changes.
- Implementation follows the brief's suggested helper boundaries with one intentional engineering refinement: each
  folio's cover/spine/gilt/ribbon parts are consolidated into one vertex-colored body geometry to stay within the
  contract's draw-call target while preserving distinct materials visually.

## Testing evidence

All commands were run in `/home/mehd/Researcher_Lab/worktrees/active/m2-1-galaxy-redesign` against a disposable local
PostgreSQL database (`m2_visual_qa_m21`, 82 migrations) and production Next.js build, with Galaxy external providers
disabled.

| Check | Command | Result |
| --- | --- | --- |
| Workspace typecheck | `corepack pnpm -r lint` | Passed (4 workspace projects) |
| Focused Vitest | `corepack pnpm --filter @paper-viewer/web exec vitest run components/galaxy components/journey/journey-model.test.ts lib/galaxy/relationships.test.ts lib/galaxy/providers.test.ts lib/galaxy/semantic.test.ts lib/galaxy/cache-config.test.ts app/messages.test.ts` | **9 files / 96 tests passed** (includes 13 new visual-model tests, 9 Explorer component tests, 3 Portal tests, Journey model, Galaxy relationship/provider/semantic/cache tests, 13 locale parity tests) |
| Production build | `DATABASE_URL=… DIRECT_URL=… AUTH_SECRET=… INGEST_API_KEY=… APP_URL=http://127.0.0.1:3100 NEXT_TELEMETRY_DISABLED=1 corepack pnpm --filter @paper-viewer/web build` | Passed |
| Galaxy + Journey E2E | `DATABASE_URL=… E2E_BASE_URL=http://127.0.0.1:3100 E2E_CHROMIUM_PATH=/snap/bin/chromium corepack pnpm exec playwright test tests/galaxy.spec.ts tests/journey.spec.ts --grep-invert "Visual QA screenshots" --reporter=line --workers=1` | **10 passed** (Galaxy Scenarios A–E, Journey bounded-selection/context scenarios) |
| Journey positioning/report E2E | `… playwright test tests/journey-positioning-report.spec.ts --reporter=line --workers=1` | **3 passed** |
| M2 visual QA capture | `M2_VISUAL_QA_DATABASE_URL=… M2_VISUAL_QA_BASE_URL=http://127.0.0.1:3100 M2_VISUAL_QA_CHROMIUM_PATH=/snap/bin/chromium M2_VISUAL_QA_OUTPUT_DIR=docs/reports/m2-visual-qa/m2-1-candidate corepack pnpm --filter @paper-viewer/web exec tsx scripts/m2-visual-qa.ts` | **25 captures across all 13 required dimensions**, manifest written, fixture cleaned, **0 horizontal-overflow captures**, 4 expected injected-failure console entries |
| M2 visual comparison | `M2_VISUAL_QA_CHROMIUM_PATH=/snap/bin/chromium corepack pnpm --filter @paper-viewer/web exec tsx scripts/compare-m2-visual-qa.ts docs/reports/m2-visual-qa/baseline docs/reports/m2-visual-qa/m2-1-candidate` | **25/25 compared**, 0 missing, 0 dimension mismatches, `comparison.json` written; all 12 Galaxy captures changed as intended; Journey captures show only known nondeterminism (dust `Math.random()`, runtime timestamps, transition timing) |

### Visual QA review

All Galaxy candidate captures were inspected: initial, camera transition, focused/selected, dense overview, loading,
empty, error, 2D fallback, reduced motion, mobile initial, mobile panel, and Persian RTL. The candidate directory also
retains the 13 Journey captures as a regression reference (Journey code was not modified). Galaxy screenshots confirm:

- Papers read as layered classical folios with cloth boards, spines, gilt bands, ribbons, page blocks and parchment
  title leaves; no spheres/planets/glowing balls/cards.
- Focal and selected titles are complete in the 3D label plates, title leaf and inspector; list/portal/fallback show the
  same folio motif.
- Relationships use color + dash + glyph + CITES arrow, with incident emphasis and dimmed non-incident edges.
- Loading/empty/error/fallback states are styled, localized and non-blank; mobile/RTL layouts have no overflow or clipped
  labels.

### Accessibility

- **axe-core** (existing dependency; scoped to `[data-testid="galaxy-explorer"]`, tags `wcag2a`, `wcag2aa`, `wcag21a`,
  `wcag21aa`, `wcag22aa`): **0 violations** for desktop EN, 2D fallback EN, mobile EN and desktop Persian RTL.
- Whole-document mobile scan reports **1 pre-existing critical `button-name` violation** on the Workstation shell command
  button (`.border-border/80` in `shell-frame.tsx`), whose visible label is hidden at mobile widths without an
  `aria-label`. This is outside M2-1's Galaxy-only scope and is recorded as a known limitation for M2-3 product-wide
  consistency.
- Keyboard walkthrough and component tests cover `/`, `F`, `R`, `+/-`, Escape, list selection, search scopes, filters,
  camera history and context return; global `:focus-visible` 2 px accent outline + 2 px offset remains intact.
- Reduced-motion capture and browser context verified no ambient/camera travel; state changes still apply.
- Manual screen-reader and physical touch-device sessions were not performed.

### Performance and resource lifecycle

Measured in headless Chromium `159.0.8154.58` on the validation host with software WebGL renderer
`ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)`; no hardware-GPU claim is
made.

| Metric | Measured | Contract target |
| --- | --- | --- |
| Local production ready-to-Galaxy (fixture) | 3.61–3.67 s | <4 s (PERF-02) |
| Average FPS over 5 s | **26.4–28.1 FPS** (runs; final run 28.1) | ≥12 software / ≥30 balanced hardware |
| Average frame time | 35.6 ms | — |
| p95 frame time | 50 ms | ≤50 ms balanced hardware (not measured on hardware) |
| Max draw calls per frame | **243** (software/low tier; balanced label cap +4 ⇒ ≤247 estimated) | ≤250 balanced |
| Max triangles per frame | **12,434** | ≤150k |
| Canvas/DPR (desktop stage with panels) | 792×839 CSS px, DPR 1 (software cap) | DPR capped low 1 / balanced 1.75 |

Lifecycle: 10 repeated **client-side** mount/unmount cycles (Library Galaxy link → full Galaxy → return) produced
`created: 30, lost: 30` WebGL contexts, zero WebGL/context console errors, and returned successfully to the Library
entry each cycle. Scene cleanup cancels RAF, disconnects ResizeObserver/IntersectionObserver, removes listeners,
disposes node/edge resources, shared geometries/materials, per-node title/label textures, glyph textures/materials,
star layers and sky texture, disposes controls, calls `renderer.dispose()` and `renderer.forceContextLoss()`.
Rendering pauses via `visibilitychange` and `IntersectionObserver`.

## Acceptance matrix

| ID | Verdict | Evidence | Limitation |
| --- | --- | --- | --- |
| **GAL-01** | PASS | Classical multi-part folios in 3D/fallback/portal; no sphere/planet/ball/card proxies; focal ~100 px, direct neighbours ≥~37 px at 1440×900; component tests assert document glyph and no circles in paper nodes. | Visual sizes depend on viewport/aspect; measured on 1440×900 software renderer. |
| **GAL-02** | PASS | Engraved sky plate, three parallax star/dust layers, atmospheric fog, papers distributed across depth; candidate screenshots. | Software WebGL rendering only; visual review in Chromium. |
| **GAL-03** | PASS | `computeGalaxyLayout` unchanged and deterministic; `galaxy-visual.test.ts` covers deterministic scale/orientation/labels; focal at origin/direct sectors/outer shells preserved. | Layout coordinates hash canonical IDs, so different fixture runs with different generated IDs differ; same graph is stable. |
| **GAL-04** | PASS | Eight relationship styles keep color+dash+glyph+label in legend/filters/edges; CITES arrow instancing; incident highlight/non-incident dim 0.20; inspector provenance/evidence preserved; tests. | No separate manual color-blind simulation performed; non-color cues (dash/glyph/label/arrow) present. |
| **GAL-05** | PASS | 720 ms focus/reset, 320 ms zoom, 620 ms restore; contextual neighbours visible in focused capture; reset/back/zoom and latest-command-wins preserved; reduced motion immediate; camera unit tests. | Transition capture is fixed-offset transient; software frame timing varies. |
| **GAL-06** | PASS | Complete title leaf + wrapped full label plates + full DOM focal plate + full inspector title; selection sync; Escape/close; frame/open/lift cues not color-only. | 3D title leaf text is small at far overview by design; full titles remain in label/DOM/inspector. |
| **GAL-07** | PASS | Shared `DocumentGlyph`/label/arrow motif in Portal and 2D fallback; Galaxy Scenarios A–C + Journey context E2E pass; Portal/Explorer component tests. | Portal/fallback label truncation may occur for very long non-focal titles; full title stays in ARIA/`<title>`/inspector. |
| **GAL-08** | PASS | Localized loading/empty/error/WebGL-fallback states with `role="status"`/`role="alert"`; 2D fallback selectable via keyboard/pointer; tests + axe. | — |
| **GAL-09** | PASS | Desktop/mobile/EN/FA-RTL captures with no overflow; all six locale catalogs retain parity (13 tests). | Visual review captured EN and FA; other locales validated by catalog parity/automated tests, not screenshots. |
| **GAL-10** | PASS | Keyboard shortcuts/list/search/filters/inspector/camera history; focus-visible rings; semantic list/fallback/portal; reduced motion; 2D fallback; scoped axe 0 violations. | Manual screen-reader session not performed; pre-existing shell mobile command button axe finding outside Galaxy scope. |
| **GAL-11** | PASS WITH LIMITATION | Software WebGL: 28.1 FPS avg, 243 draw calls, 12.4k triangles, 10 cycles created=lost=30, no WebGL errors. | No hardware GPU available; ≥30 FPS hardware target not measured. |
| **VIS-01** | PASS | Galaxy consumes Midnight Atlas tokens + scholarly CSS variables in `globals.css`; one token/typography/focus language; no product-wide surface changes. | Full product-wide alignment is M2-3 (M2-C0). |
| **VIS-02** | PASS | Restrained atlas ground/ornament; panels, labels and dark underlays keep research content primary. | — |
| **VIS-03** | PASS | Galaxy retains classical-document/interstellar identity; Journey code/aesthetic untouched. | — |
| **VIS-04** | PASS | Relationship color+dash+glyph+arrow; path/status text+shape cues; selection frames/open/lift not color-only. | — |
| **VIS-05** | PASS | Motion limited to guided camera, folio open/hover, subtle star drift, loading/portal ornament; reduced-motion disables travel/ambient. | — |
| **VIS-06** | PASS | Loading/empty/error/fallback/list/search/filters/inspector/2D exits all remain usable and localized. | — |
| **A11Y-01** | PASS | Keyboard-reachable controls, logical order, visible 2 px/2 px focus outline; focus trapped only in existing modal flows; tests. | No modal focus-trap change; manual audit not performed. |
| **A11Y-02** | PASS | Semantic paper list, search/filters, inspector, Portal buttons and 2D SVG fallback; canvas `aria-hidden`; component tests. | — |
| **A11Y-03** | PASS | Reduced-motion context capture + code paths snap camera/open state and disable star drift/loading/portal animations. | — |
| **A11Y-04** | PASS | WebGL probe failure and `webglcontextlost` trigger localized 2D fallback; error boundary/retry preserved; tests. | Context-loss handling tested by probe/fallback path; no forced hardware context-loss browser test. |
| **A11Y-05** | PASS WITH LIMITATION | 11 px+ Galaxy metadata; focus rings; primary immersive mobile controls/nav 44 px; text contrast checked by axe. | Some secondary panel buttons are 36 px (≥24 px WCAG 2.2 minimum, below 44 px touch target); no manual contrast/touch audit. |
| **A11Y-06** | PASS | Loading/status `role="status"`, error `role="alert"`, inspector close with accessible label, Escape handling; tests + axe. | — |
| **A11Y-07** | PASS WITH LIMITATION | Localized `graphAria`, list visible-text names, Portal/fallback node labels, relationship glyphs/legend; scoped axe 0. | Pre-existing mobile shell command button lacks accessible name in whole-document scan (outside Galaxy scope); manual screen-reader session not performed. |
| **PERF-01** | PASS WITH LIMITATION | Software renderer detection selects low tier with DPR 1/particle/label caps; balanced tier DPR cap 1.75; shared/instanced resources. | Balanced hardware ≥30 FPS/p95 target not measured on hardware. |
| **PERF-02** | PASS | Software 28.1 FPS avg ≥12; ready-to-Galaxy 3.61–3.67 s <4 s; mobile 390×844 usable with DPR cap. | Measured on SwiftShader software WebGL host only. |
| **PERF-03** | PASS | Shared geometries, consolidated vertex-colored folio body, instanced CITES arrows, shared glyph textures, no post-processing; 243 draw calls measured (balanced ≤~247 estimated), 12.4k triangles. | Balanced-tier draw calls estimated from label-cap delta, not separately measured on hardware. |
| **PERF-04** | PASS | `visibilitychange` + `IntersectionObserver` pause; full disposal + `forceContextLoss`; 10 client-side cycles created=lost=30, no errors. | — |
| **PERF-05** | PASS | Renderer string recorded as SwiftShader; report explicitly distinguishes software from hardware. | No hardware-GPU FPS claim. |

## Git and delivery

- **Starting commit:** `ddf76b4d71a7d4367d7f1134ad30829bb42ce5b0`
- **Branch:** `feat/m2-1-galaxy-redesign`
- **Worktree:** `/home/mehd/Researcher_Lab/worktrees/active/m2-1-galaxy-redesign`
- **PR:** opened against `main`; required CI/security checks recorded in the PR.
- **Final remote `main`:** recorded after merge and required checks pass.

## Known limitations

1. **Software WebGL only:** all performance numbers are from SwiftShader; hardware balanced-GPU ≥30 FPS/p95 target is
   not verified. Balanced draw calls are estimated from the software-low measurement plus the label-cap delta.
2. **Manual accessibility sessions:** no human screen-reader, high-contrast/forced-colors, or physical touch-device
   session was performed; automated axe scans were scoped to Galaxy and passed, but whole-document mobile scan reports a
   pre-existing shell command button `button-name` issue outside M2-1 scope.
3. **Touch target sizing:** primary immersive controls and mobile nav are 44 px; some secondary panel buttons remain
   36 px (above WCAG 2.2's 24 px minimum but below the 44 px touch target guideline).
4. **Cross-browser:** validated in Chromium `159.0.8154.58`; Firefox/WebKit were not run.
5. **Journey comparison noise:** Journey candidate captures differ slightly from baseline due to pre-existing
   `Math.random()` dust placement, runtime snapshot timestamps and transition-frame timing; no Journey code changed.
6. **Fixture layout variance:** canonical fixture IDs are generated per run; deterministic layout hashes those IDs, so
   pixel layout differs between runs while remaining stable for the same graph.
7. **Fallback/Portal long titles:** very long non-focal titles may truncate in compact 2D label plates; full titles
   remain available in ARIA labels, `<title>`, inspector and canonical paper data.
8. **Historical M1 Galaxy screenshot spec:** the tracked visual-screenshot test in `apps/web/tests/galaxy.spec.ts` was
   intentionally not run locally so historical `docs/reports/galaxy-visual-qa/` screenshots were not rewritten; M2
   candidate captures under `docs/reports/m2-visual-qa/m2-1-candidate/` are the M2-1 visual evidence.
