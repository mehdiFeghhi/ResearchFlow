# ResearchFlow — Persian Carpet Spatial Evolution & Node Art Direction Report

Date: 2026-12-15
Worktree: `/home/mehd/Researcher_Lab/worktrees/active/feat-cinematic-universe`
Branch: `feat/cinematic-research-universe`
Starting HEAD: `living-persian-carpet-v1` → `cb228d02212759bc18fa9f614418c96940dfef48`
Implementation commit: `d04d38715de8fe32e91f549987e111d3ab8bbdfc`
Status: implemented, visually verified, built, unit-tested, and Journey E2E-tested on the isolated branch. Not merged or pushed. Hardware-accelerated FPS remains unverified.

> The request referenced the earlier Persian Cosmic Carpet commits
> `f088e7c` / `7900100`. The branch had already advanced to the Living Persian
> Carpet delivery (`1616e08` / `cb228d0`, tag `living-persian-carpet-v1`). This
> phase evolves that current implementation and preserves all of its canonical
> data, authorization, Inspector, 2D views and Workstation behavior.

## 0. Status summary

### Implemented and verified

- Deeper spatial woven surface: plain-weave shader ridges/grooves, 48 radial
  warp threads, 9 weft rings and ~558 instanced band knots above the painted field.
- Additional raised ornament: four thin interlocking medallion star bands
  (12/8/16/8-fold), four raised Lachak palmette anchors, twelve two-tone Boteh
  motifs with inlay and jewels, pointed crown petals, smaller glass crown and
  crystal finials, calmer outer-field garden plots/cypresses.
- Node craft refinement: family-specific micro detail (topic star beads, report
  crown finials, finding pistils), shared port sockets, connected-neighbour
  rings, archived-target visual state, path-focus node emphasis.
- Threads: three-strand raised-crest/tapered silk ribbons, dark underlay,
  reduced brightness, stitch patterns, active-only flow, path hover emphasis.
- Path interaction: hover and click directly in the 3D scene, Path rail focus
  controls, hover preview / focused scope pill, Active/Inactive path indicators.
- Journey selector: path/collaborator/resource search, collaborator names,
  Active/Inactive state, archived paths, permission-gated route to canonical
  path management.
- Smooth adaptive LOD fades for environment micro, node micro and low-quality
  glass; no binary visibility popping.
- Narrow-viewport home camera steepening; mobile 390 layout, Persian RTL,
  Inspector, camera presets and Workstation Today verified visually.
- TypeScript, production build, unit tests, Journey E2E (5/5), zero console
  errors and Playwright visual validation completed on the final code.

### Implemented but not fully verified

- Hardware-accelerated FPS and the 60 FPS target: no GPU available; only
  SwiftShader software measurements exist.
- Smooth LOD fading and scene path hover/click: verified interactively in the
  running app / pointer probe, but there is no dedicated automated Playwright
  spec asserting those behaviors.
- Non-English locales other than Persian RTL: all six catalogs updated and unit
  suite passes, but Arabic, Chinese, French and German visuals were not
  screenshot-reviewed in this phase.
- Mobile touch orbit/pinch gestures: 390 px layout verified, touch gestures not
  separately tested.
- Previous `profile-and-nav.spec.ts` and `library-filters.spec.ts` regressions
  were not re-run in this phase.

### Not implemented / blocked by existing architecture or environment

- **Independent multi-Journey container switching** is blocked by the canonical
  schema: a workspace-scoped Journey is represented by `JourneyPath` rows; there
  is no separate `Journey` container table. The selector intentionally operates
  over the shared workspace Journey and its researcher paths and does not
  invent a parallel model or permission.
- **Experiments and Implementations node family** cannot be added as canonical
  data because the Journey entity enum has TOPIC, PAPER, FINDING, REPORT, TASK
  only. All five actual families are represented.
- **Dedicated disabled node state** is not implemented because every canonical
  resource remains inspectable; archived targets receive a subdued Archived
  state, and filtered/hidden resources leave the scene through existing filters.
- **Hardware GPU performance validation** is blocked by the environment.
- **Fully modelled thread-by-thread carpet** is not implemented: the carpet is a
  hybrid of high-resolution painted composition plus real instanced relief,
  nodes, threads and micro geometry, chosen for maintainability and software
  cost.

## 1. Initial implementation assessment

The starting point (`living-persian-carpet-v1`) was inspected in the repository
and in the running browser before changes:

- Canonical behavior was already sound: one snapshot projection, shared-resource
  deduplication, owner-only path mutation, workspace authorization, deep links,
  Inspector, reduced motion, WebGL fallback and disposal.
- The infinite radial field, regional composition, node-family base forms,
  braided paths, shared ports, camera presets and selector were already present.
- Visual review of the running app found the carpet still read as a somewhat
  flat, bright graphic image at close range; raised elements were mostly rings
  and soft petal shapes; outer boteh/lachak relief was missing; threads were
  still brighter/thicker than delicate fibre; path interaction stopped at focus;
  LOD toggled groups abruptly; and the selector lacked search / active state /
  creation route.

Baseline evidence: `docs/audits/screenshots/carpet-living/` (previous delivery,
especially `living-01-journey-overview.png` and `living-05-studio-tabriz.png`).

## 2. Main visual limitations identified

1. **Shallow close-up craft** — weave existed as a subtle colour modulation and
   painted detail; the surface did not strongly communicate thread structure.
2. **Flat emblematic motifs** — outer field teardrop/boteh shapes and lachak
   anchors were painted only; medallion bands were mostly thick torus rings.
3. **Dominance/contrast imbalance** — saturated blue and yellow-gold detail
   competed with tiny nodes; paths read as bright neon lines on some views.
4. **No path-level hover/selection in the scene** — only path rail/selector focus.
5. **Abrupt LOD** — micro groups were toggled with binary `visible` checks.
6. **Node micro detail not family-specific** — all nodes shared the same ring/bead
   micro layer; shared ports lacked a socket base; connected state was not shown.
7. **Selector affordances** — no search for larger teams, no path Active/Inactive
   indicator, and no in-selector route to create/manage paths.
8. **Mobile framing** — narrow screen left a large empty horizon band above a
   small carpet; desktop composition was already acceptable.

## 3. Three-dimensional weaving improvements

- Rebuilt the weave shader as a plain-weave approximation: alternating
  warp/weft cells, raised thread ridge, crossing groove, warm warp / cool weft
  sheen, with `fwidth` detail fade; still skipped on low quality.
- Added real low-profile geometry above the field:
  - 48 instanced radial warp cylinders from radius 41 to 145;
  - 9 concentric weft torus rings at radii 45–134;
  - ~558 instanced octahedral band knots along canonical rings (12, 21, 30, 40)
    and outer rings (52, 64, 78), coloured in muted gold/ivory/turquoise.
- Expanded the close-range environment micro layer with stitched ticks across 11
  medallion/field rings, 48 gold knots and cardinal diamond ticks. Micro
  materials are dedicated transparent clones so the group can fade smoothly.
- Outer field texture refined with broad tonal garden plots, reduced motif/band
  alpha, cypress pairs in the outer plots and a softer horizon veil.

## 4. Medallion and ornamental improvements

- **Spatial medallion**:
  - four thin extruded interlocking star bands around the canonical rings —
    12-point gold, 8-point ivory, 16-point gold, 8-point turquoise;
  - existing five medallion rings and dark under-rings retained;
  - three petal rings changed to pointed crown-petal geometry and reduced scale;
  - restrained translucent glass crown petals (8–16) and four faceted crystal
    finials with dedicated gold sockets; glass/crystal sizes reduced.
- **Lachak corners**: four raised palmette anchors at the medallion diagonals
  (45°/135°/225°/315°), instanced with gold/turquoise colour variation.
- **Boteh motifs**: twelve raised motifs alternating between two outer-field
  radii and mirrored lean, each with a nested contrasting inlay and gold jewel —
  genuine relief plus two-tone inlay rather than flat painted shapes.
- **Border/corner architecture**: because the infinite requirement explicitly
  removed the finite rectangular frame, the multi-band Tabriz border language is
  expressed as concentric woven bands, belts, region rings and diagonal Lachak
  anchors integrated into the field. No separate frame is placed on top.
- Kept regional grammar: central Tabriz/Kashan court medallion, Isfahan/Qom
  eslimi branches/florets and cypresses, Bakhtiari garden hedges, Qashqai
  geometric belt continuing outward.

## 5. Node-family redesign

All nodes remain canonical resources keyed by `(entityType, entityId)`. The five
canonical families retain distinct forms and gain close-range craft:

| Canonical family | Meso form | Micro detail added / preserved |
| --- | --- | --- |
| TOPIC / research question | Large twelve-fold star medallion with inner star and faceted gem | Twelve gold/ivory star beads around the medallion; engraved micro ring and 8 beads |
| PAPER / document | Folded open-page spread, fine ivory text-like linework, folded corner, octagonal gold frame, spine gem | Micro ring/beads; shared double ring and port beads/rings/sockets |
| FINDING / discovery | Eight-lobed Khataei rosette with raised petal ring and gem | Gold pistil ring at centre; family-tinted petals; micro ring/beads |
| REPORT / milestone | Layered eight-point court star with eight raised crown petals; completed gets warm gold frame | Eight crown finials; micro ring/beads; connected ring when neighbour of selection |
| TASK | Compact hexagonal instrument frame/platform with status glyph | Status glyph retained (active diamond, completed check, blocked bars, planned/abandoned diamond); micro ring/beads |

States and materials:

- **Default/active/completed/blocked/planned/abandoned** through status ring,
  frame tint, gem colour/glow, active-only flow; abandoned is desaturated/dimmed.
- **Hover** — ivory hover ring + projected title label.
- **Selected** — turquoise/ivory rings, beam, glyph, halo, label, Inspector handoff.
- **Connected** — canonical neighbours of the selected node receive a restrained
  ivory overlay ring (derived from canonical edges, not new relationships).
- **Shared** — one node remains; two achromatic rings; each participating path
  gets a coloured octahedral bead, coloured ring and ivory socket at its fixed
  angular port; edges terminate exactly at ports.
- **Focused path** — nodes whose participants do not include the focused path
  are dimmed/desaturated; on-path nodes keep full emphasis. Shared nodes stay
  bright if any participant is on the focused path.
- **Archived target** — `targetArchived` is projected from `target.archived`;
  archived resources remain inspectable and render subdued with an Archived
  badge in details.

## 6. Researcher path redesign

- Each canonical edge renders three braided strands with a **three-vertex
  cross-section** (left edge, raised crest, right edge) so shader crest lighting
  makes them read as fibres rather than flat luminous ribbons.
- Ends taper into their resource/port attachment points; a dark cloth underlay
  preserves legibility over ornate relief; underlay width was reduced.
- Reduced saturation/brightness and base alpha from the previous iteration while
  retaining visibility at overview.
- Eight canonical colour keys keep soft glass/silk tones; eight stitch patterns
  still supplement colour for teams larger than six; active-only glint, life
  dimming, reduced-motion freeze.
- Path shader supports hover emphasis via a path-index attribute and
  `uHoverPath`/`uHasHover` uniforms; hovered path brightens moderately, other
  paths are softly subdued, and focused-path dimming still applies.

## 7. Shared-resource rendering

- Shared resources remain exactly one canonical node; no node is duplicated for
  multiple researchers.
- Each participant path has one fixed angular port (`nodePortPosition` /
  `sharedPortAngle`) with bead + ring + socket and participant colour.
- Both incoming and outgoing edge strands on that path start/end at that port.
- Selecting a shared paper shows one node with double rings, coloured port
  attachments, both owning paths in the details panel with matching thread
  swatches, and canonical ownership/status information.

## 8. Journey Selector implementation and architecture

- Header **Journey selector** now:
  - displays current scope (`Whole Journey` or focused researcher path);
  - lists paths with thread swatch, name, owner/You, resource count, Active or
    Inactive state, archived badge and focused marker;
  - supports search across path name, owner/You and node titles;
  - shows collaborator count and collaborator names for the shared Journey;
  - shows permission-gated **Create or manage research paths** action
    (`workspaceWritable`), opening the existing canonical Manage paths editor;
  - explains that focus changes visual emphasis only and never ownership/access.
- **Architecture finding**: `packages/db/prisma/schema.prisma` defines
  `JourneyPath` and `JourneyPathNode` scoped to a workspace; there is no
  `Journey` container model or user-to-Journey membership beyond workspace
  membership and path ownership. No duplicate Journey model, permission or
  membership relationship was introduced. Independent multi-Journey selection
  requires an explicit canonical model change and is documented as blocked.
- **Path interaction**:
  - Path rail rows have an explicit focus button (checkbox still handles
    visibility), hover preview and Active/Inactive indicator;
  - hovering a rail row highlights its thread in the Atlas and shows a preview pill;
  - hovering a thread in the 3D scene picks it via the underlay raycast mesh and
    shows path/owner/Active preview; clicking focuses that path; clicking again
    or using the pill close control clears focus;
  - focused path pill shows swatch, name, owner, Active/Inactive and clear button.

## 9. Adaptive LOD implementation

- Macro: full composition; silhouettes and path topology remain readable.
- Meso: node family geometry, raised medallion relief, boteh/lachak/branches,
  shared ports, connected rings, braided threads.
- Micro: environment ring stitches/knots/ticks, node engraved rings/beads,
  family-specific beads/finials/pistils, paper linework/weave shader detail.
- **Smooth fades** replace binary toggles:
  - environment micro: opacity fades over camera-target distance 84–122;
  - node micro: fades over 90–130;
  - glass group: fades over 150–198 only on low quality (always visible above);
  - each fading group owns dedicated materials so opacity changes never leak to
    shared relief/node materials; updates only occur when blend changes.
- Weave shader detail also fades by world-space derivative at distance.

## 10. Rendering and performance findings

Environment: production build, headless Chromium `/snap/bin/chromium`,
SwiftShader software WebGL (`ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device
(Subzero)))`), 1440×1000 viewport, DPR 1. Frame samples over 4 s after warm-up.

| Route / mode | Render buffer | CSS canvas | FPS | Mean frame | p95 | DCL | Load |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `/journey` auto (software low, 0.82 ratio, no MSAA) | 488×639 | 596×780 | 9.4 | 109.7 ms | 133.4 ms | 305 ms | 347 ms |
| Studio Tabriz high | 850×692 | 850×692 | 3.7 | 282.0 ms | 316.7 ms | 271 ms | 292 ms |
| Studio Tabriz low (0.82 ratio, no MSAA) | 697×567 | 850×692 | 6.8 | 153.8 ms | 183.3 ms | 459 ms | 459 ms |
| Studio Isfahan high | 850×692 | 850×692 | 3.7 | 293.6 ms | 333.2 ms | 253 ms | 253 ms |
| Studio Kashan high | 850×692 | 850×692 | 3.7 | 291.0 ms | 316.6 ms | 400 ms | 400 ms |

- Software performance is modest and varies between runs; these are not
  hardware GPU results and do not establish a 60 FPS target.
- Optimisations retained/added: instancing for all repeated ornament, one aura
  `Points` draw, unlit painted floor layers, no shadow maps, no bloom/post
  processing, stable animations only for subtle glass/emissive breath and dust
  rotation, visibility/intersection pause, weave skipped on low, software-only
  resolution/MSAA fallback, dedicated fading materials, complete GPU disposal
  of geometry/materials/textures including overlay rings and edge pick mesh.
- Added geometry is light in vertex count but adds draw calls (star bands,
  botehs, weft rings, warps, micro families); this contributed to slightly lower
  software FPS than the previous delivery. Visual detail was not sacrificed
  solely to optimise SwiftShader.

## 11. Playwright visual evidence

Visual validation used Playwright MCP against the running application at
1440×1000 and 390×844, in English and Persian RTL, inspecting actual PNGs after
each change. Findings were acted on iteratively:

1. Caught and fixed invalid medallion star-band hole radii that initially filled
   the medallion instead of forming rings.
2. Reduced star-band width, petal size, glass crown size and path brightness
   after reviewing overview and close-up screenshots.
3. Connected boteh inlay/jewel details after outer-field motifs still looked
   too flat.
4. Confirmed no console errors while iterating.
5. Verified selector search filtering and manage action, selector-driven focus,
   shared selection, milestone selection, Inspector, studio tabs, zoom/LOD
   progression, camera preset, mobile layout and RTL.
6. Used a pointer-event probe on the live Atlas to hover a rendered thread and
   click it: preview pill changed to `Agent evidence / Dr. Noah Kim · Active`
   and the selector + focused state updated to `Agent evidence`.
7. Re-tested mobile after adding narrow-screen home-angle steepening; canvas
   now fills the available height with no horizontal overflow
   (`scrollWidth 380 <= 390`).

## 12. Screenshots

All final screenshots are in `docs/audits/screenshots/carpet-spatial/` and were
inspected:

| File | Observation |
| --- | --- |
| `01-journey-overview.png` | Infinite radial weave with no rectangle/platform; layered medallion relief, Boteh field motifs, warp/weft geometry, distinct node families, visible but delicate paths, camera presets, legend, Active path badges; selector focus available |
| `02-journey-selector-search.png` | Selector open with search `lina`, filtered path result, collaborator count/names, Active marker, focus explanation and Create/manage paths action |
| `03-path-focused.png` | Multilingual access focused from selector; other threads and off-path nodes subdued, path rail focused badge, bottom-end scope pill with clear control, header selector reflects scope |
| `04-shared-resource-selected.png` | One shared paper node with double rings and port attachments; violet and turquoise paths meet at distinct ports; details panel lists both paths with owner/status/swatches; connected rings on neighbouring nodes |
| `05-milestone-selected.png` | Completed report rendered as layered star/crown with gold frame, turquoise gem, selection rings/beam/halo/label; connected neighbour rings; details show Completed |
| `06-inspector.png` | Canonical Contextual Inspector opens report, summary, status/author/visibility/findings, source paper and findings while carpet remains behind |
| `07-studio-tabriz.png` | Production Tabriz: dense medallion, gold star bands, coral/turquoise Boteh, garden plots, outer geometric belt, node families and braided paths |
| `08-studio-isfahan.png` | Isfahan variation: lighter gold/ivory palette, smaller medallion scale, 16-petal crown, airier field |
| `09-studio-kashan.png` | Kashan variation: bolder contrast, stronger belt/crown arrangement |
| `10-medium-zoom.png` | Meso scale reveals raised star bands, rings, pointed petals, Boteh inlay, nodes and ports while carpet remains coherent |
| `11-closeup-carpet-craft.png` | Close range shows relief layering, lachak/rosette petals, star bands, branch/organic geometry, weave shader and field knots |
| `12-micro-craft.png` | Micro scale shows plain-weave crosshatch, fine stitched ticks along the turquoise ring, tiny knots, petals and relief edge detail; LOD fade reveals extra ornament without popping |
| `13-camera-top-down.png` | Top-down active preset (highlighted) centres the medallion; nodes, labels, paths and connected states remain readable |
| `14-mobile-390.png` | Mobile 390 px: compact header, stats, horizontally scrollable tabs, camera controls, steeper home angle fills canvas with carpet; no horizontal overflow (380 ≤ 390) |
| `15-rtl-fa.png` | Persian locale has `dir=rtl`, mirrored sidebar/header/legend/rail, translated controls and legend, no overflow (1430 ≤ 1440) |
| `16-workstation-today.png` | Workstation Today remains unchanged in the existing professional visual language |
| `console-errors.json` | `[]` — zero console/page errors across Journey and all three Studio concepts on final build |

Baseline comparison remains in `docs/audits/screenshots/carpet-living/`.

## 13. Tests and exact results

| Check | Command | Result |
| --- | --- | --- |
| TypeScript | `pnpm --filter @paper-viewer/web lint` | Passed (final code) |
| Unit tests | `pnpm --filter @paper-viewer/web test` | 200 files passed / 50 skipped; **1692 tests passed / 527 skipped** (final code; includes new archived-target model test) |
| Production build | `pnpm --filter @paper-viewer/web build` with demo env | Passed (final code) |
| Journey E2E | `tests/journey.spec.ts` against production server on `researchflow_carpet_e2e` | **5/5 passed** (25.6 s, final build) |
| Console/page probe | Journey + Tabriz/Isfahan/Kashan Studio, production build | **0 errors**, `console-errors.json` = `[]` |
| Visual / interaction validation | Playwright MCP 1440×1000 + 390×844, en + fa RTL, scene pointer probe | Performed on final code; all evidence inspected |
| Performance probe | SwiftShader software WebGL, production build | Completed; results in §10 |

Not run: full repository Playwright suite, prior `profile-and-nav.spec.ts` and
`library-filters.spec.ts` regressions, hardware GPU benchmark, mobile touch
gesture suite, automated spec dedicated to selector search/scene path picking.

## 14. Remaining limitations

- **Hardware performance unverified**; SwiftShader remains below real time,
  especially high detail mode (3.7–9.4 FPS depending on route/mode in this run).
- **Multi-Journey container switching** blocked by canonical schema (no Journey
  container; only workspace JourneyPath rows). Selector works over the shared
  workspace Journey and path trajectories; create/manage routes to existing path
  editor rather than inventing Journey records.
- **No Experiment/Implementation node family** because canonical entity enum
  lacks it; no disabled node state because all resources remain readable;
  archived targets are visually subdued.
- **Hybrid craft**: finest floral/geometric detail remains painted at high
  resolution; close zoom still shows canvas texture at extreme magnification,
  partially compensated by weave shader, real relief, micro stitches, knots and
  node micro geometry.
- **Studio concept distinction** remains subtle: shared living-carpet engine with
  palette/medallion scale/relief density/crown count/copy differences.
- **Localization**: all six message catalogs updated and unit tests pass; only
  English and Persian RTL were screenshot-verified in this phase.
- **Mobile**: 390 px layout verified; touch orbit/pinch not separately tested.
- **Automation gaps**: scene path hover/click and smooth LOD fade are verified
  manually/interactively but lack dedicated automated Playwright assertions.
- **Prior regression specs** noted above were not re-run.

## 15. Exact files changed

Implementation commit `d04d38715de8fe32e91f549987e111d3ab8bbdfc`:

- `apps/web/components/journey/journey-universe.ts`
- `apps/web/components/journey/journey-atlas.tsx`
- `apps/web/components/journey/journey-experience.tsx`
- `apps/web/components/journey/journey-concept-studio.tsx`
- `apps/web/components/journey/journey-model.ts`
- `apps/web/components/journey/journey-model.test.ts`
- `apps/web/messages/en.json`
- `apps/web/messages/zh.json`
- `apps/web/messages/fa.json`
- `apps/web/messages/ar.json`
- `apps/web/messages/fr.json`
- `apps/web/messages/de.json`

Documentation/evidence commit (this report and spec §17):

- `docs/design/RESEARCHFLOW-EXPERIENCE-SPEC.md`
- `docs/audits/RESEARCHFLOW-CARPET-SPATIAL-EVOLUTION-REPORT.md`
- `docs/audits/screenshots/carpet-spatial/` (16 PNGs + `console-errors.json`)

## 16. Git status and repository safety

- Branch: `feat/cinematic-research-universe`
- Implementation commit: `d04d38715de8fe32e91f549987e111d3ab8bbdfc`
- Documentation commit/tag: committed after this report; annotated tag
  `carpet-spatial-evolution-v1` points at the documentation commit.
- Worktree clean after the documentation commit; dev/production servers stopped;
  no background server left running.
- Work done only in the isolated worktree/feature branch. `main`, other worktrees
  and user data were not modified.
- No `git reset --hard`, `git clean`, force push, `git add .`/`git add -A`, merge
  to `main`, or push was used.
