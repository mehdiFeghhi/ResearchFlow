# ResearchFlow — Persian Cosmic Carpet Transformation Report

Date: 2026-12-14
Worktree: `/home/mehd/Researcher_Lab/worktrees/active/feat-cinematic-universe`
Branch: `feat/cinematic-research-universe`
Base delivery: `experience-transformation-v1` → `9ee1d9d01db538116d86fb6f68c86b416312228c`
Implementation commit: `f088e7cb59928d918d6c309378e6c321af147d4b`
Status: implemented, visually explored, built, unit-tested, and Journey E2E-tested. Not merged to `main`.

## 1. Strategic direction

The request changed the Journey direction from a monumental 3D architectural
world to a lightweight **Persian Cosmic Carpet**. The earlier uncommitted
architectural exploration was stopped and replaced before any delivery commit;
it is not part of this branch history. The existing canonical data model,
routing, authorization, role checks, Inspector, Workstation shell, navigation,
localization, and 2D Journey views were preserved.

The delivered Journey is a single carpet suspended in a dark cosmic field. Every
ornament, thread, and illuminated point is a visual projection of the existing
Journey snapshot; no duplicate resource, path, or relationship was created.

## 2. Visual exploration — three carpet prototypes

All three prototypes were built on the same canonical snapshot and rendered
through the Carpet Studio route
(`/w/[workspaceId]/journey/art-direction?concept=…`). Each prototype used the
same node, shared-resource, and edge layer; only the woven composition changed.

### Concept A — Tabriz (dense court medallion)

- File: `docs/audits/screenshots/carpet/prototype-a-tabriz.png`
- Composition: layered sixteen-point medallion, scalloped outer ring, dark-ground
  rosette, five-band border, four mirror-symmetrical corner lachak, four field
  boteh, mirrored eslimi vines, small khataei florets, raised medallion relief,
  instanced border stars, gold trim, and fringe.
- Palette: deep Persian blue, lapis, ivory, restrained antique gold, turquoise
  reserved for active silk threads and illuminated nodes.
- Dominant impression: a richly woven court carpet that carries the research
  core inside one medallion.

### Concept B — Isfahan (floral scrollwork)

- File: `docs/audits/screenshots/carpet/prototype-b-isfahan.png`
- Composition: open lapis field, smaller twelve-petal lotus medallion, delicate
  gold/ivory rings, flowing arabesque scrolls, lighter floral border, and large
  open negative space.
- Dominant impression: the most elegant and airy option; the least dense and
  the quietest research canvas.

### Concept C — Kashan (bold central medallion)

- File: `docs/audits/screenshots/carpet/prototype-c-kashan.png`
- Composition: bold eight-point star medallion, four crimson pendants,
  high-contrast corner lachak, geometric girih lattice, and three confident
  border bands.
- Dominant impression: strong hierarchy and readability at a distance, with a
  bolder and less intricate ornamental language.

### Comparison

Scores are design judgments on a 1–5 scale, not measurements.

| Criterion | Tabriz | Isfahan | Kashan |
| --- | --- | --- | --- |
| Persian identity | 5 | 4 | 4 |
| Intricate ornamental quality | 5 | 4 | 3 |
| Subtle spatial depth | 4 | 4 | 4 |
| Research-path readability | 4 | 5 | 5 |
| Visual elegance | 5 | 5 | 4 |
| Rendering simplicity | 4 | 5 | 5 |
| **Total** | **27** | **26** | **25** |

Selection: **Tabriz**.

Rationale: Tabriz gives the strongest combination of Persian carpet identity and
intricate craftsmanship, and it maps the research core most naturally onto a
single medallion. Isfahan was the most elegant and open, and Kashan had the
clearest silhouette at a distance, but both were less distinctive and less
intricate than Tabriz. Tabriz's initial readability was weaker because the dense
medallion competed with nodes and threads; that was addressed in the refinement
pass below instead of changing direction.

The three prototypes keep separate coherent languages; production does not mix
Isfahan or Kashan motifs into the Tabriz direction.

## 3. Production refinement

Refinements were driven by screenshot inspection through Playwright MCP:

1. **Research overlay hierarchy** — reduced medallion opacity slightly, enlarged
   node gems and halos, added a soft dark underlay to every canonical path thread
   so coloured silk stays legible over dense gold ornament.
2. **White ornament artifacts** — replaced ivory-filled medallion pendants and
   oversized stitch petals with dark-ground/gold pendants and a fine
   gold/turquoise stitched ring, removing bright blobs that competed with nodes.
3. **Relief without real-time shadows** — added dark under-rings beneath the
   raised medallion rings and stars, and kept the gold trim as real geometry.
4. **Carpet framing** — fitted the camera to the available canvas aspect, moved
   the production camera target so the carpet is centred, and added a studio
   `Reset view` control.
5. **Cosmic depth** — round glow-textured stars on a far shell, four additive
   nebula sprites, a soft contact shadow and turquoise under-carpet aura, and a
   lighter UI vignette.
6. **Selection and deep links** — selection focus now runs once the renderer is
   ready, so deep-linked resources focus correctly; selection labels are lifted
   above the node; the shared double ring and two-path detail panel remain clear.
7. **Studio clarity** — concept descriptions and craft notes moved into the
   right-hand panel, leaving the carpet unobstructed on desktop.
8. **Data model** — node elevation was compressed into a subtle relief above the
   pile (`journey-model.ts`), preserving the deterministic polar layout and
   status encoding without changing the canonical snapshot or tests.

## 4. Implementation summary

### Journey / renderer

- `apps/web/components/journey/journey-universe.ts` — new procedural carpet
  environment for Tabriz, Isfahan, and Kashan: canvas ornament drawing, bump
  texture derivation, raised medallion geometry, instanced border stars,
  stitched ring, corner stars, trim, fringe, starfield, nebula, and lighting.
- `apps/web/components/journey/journey-atlas.tsx` — keeps the direct Three.js
  lifecycle, canonical node/edge data layer, luminous path ribbons with dark
  underlay, selection halo/beam/rings, inspector-compatible selection, reduced
  motion, adaptive resolution, visibility/intersection pausing, and complete GPU
  disposal. Added aspect-based home-camera fit and ready-aware deep-link focus.
- `apps/web/components/journey/journey-model.ts` — deterministic layout
  unchanged; elevation compressed into carpet relief. Shared deduplication,
  ownership colours, and edge derivation remain unchanged.

### Studio

- `apps/web/app/w/[workspaceId]/journey/art-direction/page.tsx` — isolated
  exploration route over the same canonical Journey snapshot and auth rules.
- `apps/web/components/journey/journey-concept-studio.tsx` — Tabriz / Isfahan /
  Kashan tabs, detail quality selector, reset view, selected-resource panel,
  canonical record link and Inspector handoff.

### Product shell and localization

- `apps/web/components/journey/journey-experience.tsx` — production Journey now
  uses the Tabriz direction and links to the Carpet studio; Atlas layout is
  unchanged for Graph, Tree, Timeline, Outline and Manage paths.
- All six locale catalogs (`en`, `zh`, `fa`, `ar`, `fr`, `de`) gained the
  Carpet Studio namespace and updated Journey labels. Persian RTL was visually
  verified; production remains LTR for English.
- `apps/web/app/(dashboard)/library/page.test.tsx` — added a mock for the global
  `InspectButton` in the page-level test so the pre-existing unit failure caused
  by the missing test provider is resolved without changing product code.

### Preserved architecture

- One canonical Journey snapshot and one canonical entity per resource.
- Shared resources still appear once with the achromatic double ring.
- Researcher path colours still identify path ownership, never entity type.
- Auth, workspace isolation, permissions, routes, Inspector, command palette,
  uploads, retrieval, agents, tasks, reports, findings, and 2D Journey views are
  untouched.
- No new runtime dependencies were added; direct Three.js is retained.

## 5. Visual evidence

All images were returned as actual screenshot content through Playwright MCP and
inspected before further edits.

| Screenshot | Purpose |
| --- | --- |
| `carpet/before-journey-atlas.png` | Baseline Atlas before this iteration (generic dark node cloud). |
| `carpet/prototype-a-tabriz.png` | Prototype A — Tabriz. |
| `carpet/prototype-b-isfahan.png` | Prototype B — Isfahan. |
| `carpet/prototype-c-kashan.png` | Prototype C — Kashan. |
| `carpet/tabriz-closeup-ornament.png` | Close-up of the selected Tabriz ornament, nodes and threads. |
| `carpet/after-journey-carpet.png` | Production Journey after the Carpet transformation. |
| `carpet/after-journey-shared-selected.png` | Shared canonical paper with two researcher paths selected. |
| `carpet/after-journey-milestone.png` | Completed canonical report milestone selected (deep link). |
| `carpet/after-journey-inspector.png` | Contextual Inspector opened from the selected report. |
| `carpet/after-journey-rtl-fa.png` | Persian locale / RTL production Journey. |
| `carpet/after-workstation-today.png` | Workstation Today unchanged in professional intensity. |
| `carpet/console-errors.json` | `[]` — zero console/page errors across Journey and all three studio routes. |

Before/after comparison:

- Before: isolated coloured nodes and thin lines over a generic dark grid; no
  distinctive cultural or material identity.
- After: a single Persian carpet composition with a clear medallion, border,
  corner lachak, boteh, arabesque field, raised ornament relief, cosmic depth,
  and the same canonical nodes and researcher paths legible as gems and silk
  threads above the pile.

## 6. Performance report

Environment: headless Chromium `/snap/bin/chromium` with SwiftShader software
WebGL (`ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))`), production
build, 1440×1000 viewport, device scale factor 1. Frame intervals were sampled
over 4 seconds after warm-up.

| Route / mode | Canvas | FPS | Mean frame | p95 frame | DCL | Load |
| --- | --- | --- | --- | --- | --- | --- |
| `/journey` (auto → software fallback low) | 596×780 | 14.2 | 71.8 ms | 83.4 ms | 338 ms | 375 ms |
| Studio Tabriz, high | 850×692 | 10.3 | 100.0 ms | 116.8 ms | 190 ms | 222 ms |
| Studio Tabriz, low | 850×692 | 9.8 | 104.8 ms | 133.3 ms | 279 ms | 279 ms |
| Studio Isfahan, high | 850×692 | 10.4 | 98.3 ms | 116.7 ms | 217 ms | 241 ms |
| Studio Kashan, high | 850×692 | 9.9 | 103.4 ms | 133.4 ms | 227 ms | 230 ms |

Hardware-accelerated measurement: **not available / not tested**. No discrete
GPU measurement could be taken in this environment. The software numbers above
must not be read as the 60 FPS hardware target; 60 FPS on capable GPUs remains
unverified.

Design choices that keep the scene lightweight:

- one procedural carpet surface material (colour + bump) and a small number of
  raised ornament meshes;
- `InstancedMesh` for repeated border stars and the stitch ring;
- one `Points` draw for stars and one `LineSegments` draw for fringe;
- no real-time shadow maps, no post-processing bloom, no particle simulation;
- auto quality selects low on software WebGL; disposal and visibility pausing
  remain in place.

## 7. Validation results

| Check | Result |
| --- | --- |
| TypeScript (`pnpm --filter @paper-viewer/web lint`) | Passed |
| Production build (`next build`) | Passed |
| Web unit tests | 200 passed files / 50 skipped files; 1691 passed tests / 527 skipped |
| Journey Playwright E2E (`tests/journey.spec.ts`) | 5/5 passed against production build |
| Production console/page errors (Journey + 3 studio concepts) | 0 errors |
| Visual inspection via Playwright MCP | Completed for all three prototypes, close-up, production, selection, Inspector, RTL, and Workstation |

The Journey E2E run used a fresh migrated database
`researchflow_carpet_e2e` and a production server (`next start`). The unit-test
run includes the fixed Library page test harness noted above.

## 8. Known limitations and untested items

- **Hardware performance is untested.** Software WebGL measured 9.8–14.2 FPS in
  headless Chromium; no GPU-backed browser was available.
- **Mobile/touch performance and visual polish** were not captured. The
  responsive Journey spec passes at 390 px, and camera framing is aspect-fitted,
  but touch orbit/zoom and mobile studio layout were not visually reviewed.
- **Ornament detail is primarily canvas-rendered.** Raised relief is selective
  (medallion rings/star, stitch ring, corner stars, instanced border stars, trim,
  fringe); most fine motifs live in the colour/bump canvas. This is intentional
  for lightness but is not a fully modelled carpet.
- **Locales**: translations were added for all six locales; English and Persian
  RTL were visually inspected in this iteration. Chinese, Arabic, French, and
  German catalog updates were not separately screenshot-verified here.
- **Prior documented E2E regressions** in `profile-and-nav.spec.ts` and
  `library-filters.spec.ts` from the earlier Experience Transformation report
  were not re-run or changed in this iteration.
- **Carpet Studio** is an internal comparison surface linked from the Journey
  header; it is covered by the production console probe and visual capture, not
  by a dedicated Playwright test file.
- The earlier 2D Journey views and Workstation remain available; the carpet is
  the Atlas representation only.

## 9. Repository safety

- Worked in an isolated worktree and feature branch based on
  `experience-transformation-v1`.
- Did not touch `main`, existing WIP worktrees, or user data.
- Demo data lives in the guarded `researchflow_experience_demo` database; the
  E2E run used a separate `researchflow_carpet_e2e` database.
- No `git reset --hard`, `git clean`, force push, `git add .`, or `git add -A`.
- Nothing was merged to `main` or pushed.
