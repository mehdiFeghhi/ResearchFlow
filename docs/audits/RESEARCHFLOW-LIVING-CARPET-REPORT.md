# ResearchFlow — The Living Three-Dimensional Persian Carpet Report

Date: 2026-12-15
Worktree: `/home/mehd/Researcher_Lab/worktrees/active/feat-cinematic-universe`
Branch: `feat/cinematic-research-universe`
Base delivery tag: `persian-cosmic-carpet-v1` → `7900100b7ad05e3c86290d7ef72eddc08014bc83`
Implementation commit: `1616e081651d52752c792b749ac51b3e0480bfa2`
Status: implemented, visually verified, built, unit-tested, and Journey E2E-tested. Not merged to `main`. Hardware GPU performance is not verified.

## 1. Initial assessment

The previous Persian Cosmic Carpet delivery had already solved the domain and
lifecycle basics well, and those parts were preserved:

- one canonical Journey snapshot, one node per canonical resource, shared
  deduplication, researcher-owned path colours, workspace authorization;
- direct Three.js with no second renderer, complete GPU disposal, visibility and
  intersection pausing, reduced-motion handling, quality modes, WebGL fallback;
- Inspector handoff, shareable deep links, path rail, and all other Journey and
  Workstation views.

The actual running Journey and Carpet Studio showed that the visual concept had
not yet reached the requested level:

- the carpet was a finite 156 × 117 rectangular box with trim, fringe, a visible
  contact-shadow plane, and a hard rectangular border;
- most ornament lived in one flat colour canvas; 3D relief was limited to a few
  rings, a stitch ring and border stars;
- the canvas left the carpet small relative to the dark viewport, and the scene
  was predominantly near-black navy;
- every node used the same octahedron gem on a cylindrical pedestal; papers,
  topics, findings, reports and tasks were not visually distinct families;
- paths were single luminous ribbons and shared resources did not expose
  deliberate per-researcher attachment ports;
- camera framing auto-fit existed, but there were no top-down/angled presets and
  no explicit journey/path focus selector;
- close zoom revealed the same overview geometry scaled up, not additional
  craftsmanship.

Baseline evidence: `docs/audits/screenshots/carpet-living/before-living-carpet.png`.

## 2. Main visual weaknesses identified

1. **Finite-object reading** — the rectangle, platform shadow and fringe
   contradicted an immense woven universe.
2. **Ornament hierarchy** — the carpet was either too dark or, when brightened,
   its texture competed with the research data.
3. **Flat carpet identity** — Persian identity read mainly as a surface image
   rather than spatial weaving, relief and layered craft.
4. **Generic node language** — all canonical entity families looked the same, so
   the carpet did not express research semantics beyond colour and radius.
5. **Collaboration legibility** — thread ownership was present but path focus,
   stitch patterns for larger teams, and shared-resource ports were missing.
6. **Shallow exploration** — no progressive detail at close range and no
   explicit camera viewpoints.
7. **Selector gap** — path visibility controls existed, but there was no
   explicit control for focusing the shared Journey or one researcher's path.

## 3. Design decisions and rationale

- **The carpet itself becomes spatial, not a decorated environment.** The world
  is an infinite radial weave: a central Toranj, arabesque field, garden
  divisions and an outer geometric belt. There are no buildings, floating
  islands or fantasy scenery.
- **Regional Persian grammar, not random mixing.** The central medallion carries
  Tabriz/Kashan court density, the field carries Isfahan/Qom eslimi and Khataei
  motifs plus Bakhtiari garden cypresses, and the Qashqai-inspired geometric
  belt continues the composition toward the horizon.
- **Protect the research overlay.** The medallion and field were darkened and
  restrained while nodes received dark woven settings, larger forms and stronger
  participant-coloured gems; paths received a dark underlay and three-strand
  braided geometry.
- **Lightweight by construction.** One procedural canvas per layer, instanced
  repeated ornament, one `Points` draw for aura/atmosphere, no fringe or contact-shadow
  plane, no real-time shadows, no bloom/post-processing,
  no auto-rotating camera and no particle simulation.
- **No canonical domain changes.** Everything remains a projection of the
  existing Journey snapshot. The Journey selector focuses the shared Journey or
  a canonical researcher path; it does not invent a new Journey entity.

## 4. Implemented changes

### Environment (`journey-universe.ts`)

- Removed the finite box, border, trim, fringe, platform shadow and rectangular
  heathered field. Replaced them with:
  - a detailed inner field disk (world radius 148, 2048/1536/1024 px by quality)
    with edge alpha fade so there is no hard seam;
  - an outer field disk extending to world radius 1500 with concentric garden
    bands, radial garden spokes, stars, diamonds and cypress motifs fading into
    sky fog;
  - a crisp medallion overlay disk mapped to world radius 34.
- Added regional painted ornament: 16 spiral eslimi vines with Khataei florets,
  16 cypresses in the outer field, 64 geometric belt motifs plus stepping-star
  borders, ornamental bands aligned to canonical region radii, and a layered
  Tabriz/Kashan court medallion.
- Added an explicit atmosphere: gradient sky dome, three soft nebula sprites,
  300–560 soft glow dust points with very slow rotation, deep-blue fog, warm key
  light, blue fill, turquoise silk point light and hemisphere light.
- Replaced PBR floor materials with unlit painted colour layers, keeping all
  relief, nodes and paths as lit geometry. This preserves visual richness while
  lowering full-screen fragment cost.
- Added a world-space warp/weft silk weave shader (with derivative-based detail
  fade) for high/balanced quality; skipped on low quality.
- Added real relief: five raised medallion torus rings with dark under-rings and
  shadow rings, three instanced petal rings, 2×8–10 curved tube eslimi branches,
  two instanced rings of Khataei blossoms, Bakhtiari hedge lines, three raised
  outer belts, and eight marker knots per canonical region ring.
- Added spatial ornament: 8–16 translucent pointed glass crown petals, four
  faceted crystal finials with gold sockets, and floor selection/interface
  geometry owned by the Atlas.
- Added a close-range micro ornament group: stitched ticks on four medallion
  rings, 48 gold knots and eight cardinal ticks.
- Added dedicated materials for gold, ivory, turquoise, silk, glass, shadow and
  branch threads; all are disposed with the scene.

### Rendering and interaction (`journey-atlas.tsx`)

- New node-family geometry, materials and instancing (detailed in §5).
- New dark woven setting under every node, larger gems/aura, status rings and
  shared rings/ports.
- Rebuilt canonical edges as three braided strands with dark underlay, per-path
  stitch patterns, active-only flow, life-level dimming and focused-path dimming.
- Edge endpoints now attach to shared-resource ports rather than the node centre.
- Added distance LOD: environment micro layer at camera-target distance < 96,
  node micro layer < 104, glass hidden on low quality beyond distance 160.
- Added camera presets (top-down, angled, recenter) with aspect-fit home framing;
  orbit/zoom/pan bounds widened for close exploration (min distance 12, max 360).
- Fixed deep-link focus on slow software renderers: the camera now lands exactly
  on the requested composition if the easing window expires before convergence.
- Added software WebGL probe to skip MSAA and use 0.82 pixel ratio on software
  low/auto; high quality still requests antialiasing and up to 2× pixel ratio.
- Added reduced-motion-safe animation, visibility/intersection pausing, full
  geometry/material/texture disposal, keyboard node list and picking proxies.

### Workstation UI (`journey-experience.tsx`, `journey-model.ts`, studio)

- Added an explicit **Journey selector** in the Journey header.
- Added **Top-down / Angled / Recenter** camera controls over the Atlas.
- Added thread swatches (colour + stitch pattern) in the path rail, Journey
  selector and path-ownership details.
- Added focus-path dimming and visible-state hint; hiding a focused path clears
  focus rather than leaving a stale selector state.
- Updated legend for resource family, relief state, thread stitch identity and
  shared attachment beads.
- Updated Journey/Studio surfaces from near-black to deep blue that matches the
  carpet world.
- Updated Studio concept descriptions and craft notes and all six locale
  catalogs.
- Kept Inspector, deep links, filters, archived paths, Manage paths and all 2D
  views intact.

## 5. Node-family improvements

All nodes remain canonical resources keyed by `(entityType, entityId)`. Shape
encodes family, colour encodes researcher ownership, shared status remains
achromatic, and status uses a dedicated ring plus gem/glow/flow treatment.

| Canonical family | Visual craft | Status / state treatment |
| --- | --- | --- |
| **TOPIC** | Larger twelve-fold raised star medallion with inner star and large faceted gem | Status ring, participant-coloured gem/aura, active flow and selection beam |
| **PAPER** | Open folded-page spread (custom two-leaf geometry) with fine ivory text-like linework, folded-corner marking and gold octagonal frame; central spine gem | Same status ring; shared double ring and ports; selected label, beam and Inspector |
| **FINDING** | Eight-lobed Khataei rosette body with an eight-petal raised ring and gem | Status ring; finding ring and petal colours blend participant colour with ivory/gold |
| **REPORT / milestone** | Layered eight-point court star with eight raised crown petals | Completed reports receive the warm gold frame; active reports glow/flow; selection adds rings, beam and halo |
| **TASK** | Compact hexagonal instrument frame with raised hex platform and status glyph | Planned/abandoned hollow diamond, active turquoise diamond, completed check, blocked crossed bars; status ring and glow scale |

Every node also has: ornamental eight-point plinth, dark soft setting, coloured
gem, aura point, status ring, hover ring, selected rings/beam/glyph/halo, and a
close-range outer engraved ring with eight beads. Shared nodes add two achromatic
rings and one bead + ring port per participating path. Abandoned nodes are
desaturated and dimmed; filtered/hidden nodes are removed by the existing filters
rather than a separate disabled visual state. The canonical model has no
Experiment/Implementation entity, so that requested visual family is not
represented; the five actual canonical families are fully distinguished.

## 6. Three-dimensional carpet implementation details

- **Layers A–E** are implemented as described in spec §16.2. The base is still a
  painted radial composition with selective real relief rather than a fully
  modelled thread-by-thread carpet.
- **Instancing**: border/region markers, petal rings, flower petals, glass petals,
  crystals, sockets, paper nodes, node bodies, gems, rings, ports, micro rings,
  micro beads and hedges each use `InstancedMesh`; repeated ornament is not one
  mesh per element.
- **Cloth and weave reading**: raised region rings, hedges, belts, stitched
  medallion rings, braided path threads and the derivative-faded weave shader
  provide the woven structure; the canvas supplies fine floral/geometric detail
  that would be too expensive as geometry.
- **Micro craftsmanship**: close zoom reveals environment stitches/knots and
  per-node engraved rings/beads, paper page linework/fold, task glyph geometry,
  report crown petals, glass crown and crystal finials.
- **No visible boundary**: the inner field fades into the outer field and the
  outer field dissolves into fog/sky; there is no rectangle, trim, fringe or
  platform. Concentric bands and garden divisions are non-repeating polar
  compositions rather than tiled textures.

## 7. Collaborative path and shared-resource improvements

- Softened the eight canonical researcher colours to a glass/silk palette and
  assigned each colour key a distinct stitch pattern (`PATH_THREAD_PATTERNS`),
  so teams larger than six do not rely on colour alone.
- Every canonical edge renders as three braided strands over a dark cloth
  underlay. Active edges carry a restrained travelling glint; completed/planned
  edges are quieter; abandoned edges are subdued. Reduced motion freezes flow.
- Focus mode (Journey selector or path rail state) keeps the focused researcher's
  threads bright and dims other threads to 34% without removing them.
- Shared resources remain one canonical node. Each participating path receives a
  fixed angular port on the shared ring; edges terminate at that port, and port
  beads/rings are coloured by researcher. The details panel lists every owning
  path with a matching thread swatch and status.
- Edge, node and shared logic are derived from the same canonical snapshot; no
  duplicate resource or parallel graph exists.

## 8. Journey selector status

**Implemented for the canonical model, with one explicit limitation.**

- The header selector shows the current scope (`Whole Journey` or a researcher
  path), opens a menu listing the whole Journey plus each canonical path with
  owner identity, resource count and archived state, and provides a focused
  state with keyboard/menu semantics.
- Focusing a path makes it visible if it was hidden; hiding a focused path clears
  focus. Focusing never changes authorization, ownership or canonical resources.
- The canonical Prisma schema has a workspace-level Journey represented by
  `JourneyPath` rows, not a separate multi-Journey container table. Therefore a
  selector between arbitrary separate Journey records was not implemented; doing
  so would require a new domain model outside this visual redesign. The delivered
  selector works over the existing shared Journey and its researcher paths.

## 9. Rendering and performance considerations

Environment: production build, headless Chromium `/snap/bin/chromium`, SwiftShader
software WebGL (`ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))`),
1440×1000 viewport, device scale factor 1. Frame intervals sampled over 4 seconds
after warm-up.

| Route / mode | Render buffer | CSS canvas | FPS | Mean frame | p95 frame | DCL | Load |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `/journey` auto (software low, 0.82 ratio, no MSAA) | 488×639 | 596×780 | 9.9 | 103.9 ms | 133.3 ms | 342 ms | 387 ms |
| Studio Tabriz high | 850×692 | 850×692 | 4.2 | 248.9 ms | 283.3 ms | 231 ms | 243 ms |
| Studio Tabriz low (0.82 ratio, no MSAA) | 697×567 | 850×692 | 11.6 | 87.4 ms | 100.1 ms | 409 ms | 410 ms |
| Studio Isfahan high | 850×692 | 850×692 | 5.6 | 187.3 ms | 216.7 ms | 200 ms | 218 ms |
| Studio Kashan high | 850×692 | 850×692 | 6.0 | 175.7 ms | 200.0 ms | 282 ms | 287 ms |

- **Hardware FPS is untested.** No hardware-accelerated GPU was available. The
  numbers above are software measurements only and are not evidence of a 60 FPS
  hardware target.
- Production Journey and low-quality Studio use the software fallback; high
  quality deliberately spends more on antialiasing, resolution, weave shader and
  crisper textures.
- Optimisations present: instancing, one aura `Points` draw, reused materials and
  glow texture, unlit floor colour layers, no shadow maps, no post-processing, no
  continuous particle simulation, weave skipped on low, visibility/intersection
  pause, complete disposal and software-only resolution/AA fallback.
- Lowest measured software mode is still below real-time; this is reported as a
  limitation rather than hidden.

## 10. Tests executed and results

| Check | Command / context | Result |
| --- | --- | --- |
| TypeScript | `pnpm --filter @paper-viewer/web lint` | Passed (final code) |
| Web unit tests | `pnpm --filter @paper-viewer/web test` | 200 files passed / 50 skipped; 1691 tests passed / 527 skipped (final code) |
| Production build | `next build` with demo env | Passed (final code) |
| Journey E2E | `tests/journey.spec.ts` against production server on `researchflow_carpet_e2e` | 5/5 passed (final build) |
| Console/page probe | Journey + 3 Studio concepts, production build | 0 errors (`console-errors.json` = `[]`) |
| Visual validation | Playwright MCP at 1440×1000 and 390×844, en + fa RTL | Performed on final build |
| Selector/camera/path-focus | Visual + DOM inspection via Playwright MCP | Working; no dedicated automated spec added |

Not run: full repository Playwright suite, previously documented
`profile-and-nav.spec.ts` and `library-filters.spec.ts` regressions, hardware GPU
benchmark, mobile touch gesture suite.

## 11. Playwright screenshots and visual observations

All images below were captured through Playwright MCP from the final production
build and inspected:

| Screenshot | Observation |
| --- | --- |
| `before-living-carpet.png` | Previous finite rectangular carpet on near-black canvas; tiny generic gems; flat ornament dominates less than the dark empty space |
| `living-01-journey-overview.png` | Infinite radial weave fills the canvas with no boundary/platform; medallion centre, outer geometric belt, distinct node families, coloured paths, camera presets and selector visible |
| `living-02-journey-selector.png` | Selector lists Whole Journey, collaborator count/names, all researcher paths with thread swatches and owner/count |
| `living-03-path-focused.png` | Agent evidence focused: its violet thread stays prominent, other threads remain visible but subdued; header and path rail show focused state |
| `living-04-shared-selected.png` | Shared paper remains one node; two researcher threads meet at its ports; details list both paths with matching swatches; camera focuses the node |
| `living-05-studio-tabriz.png` | Dense medallion, gold relief, glass crown, infinite geometric belt and all five node families |
| `living-06-studio-isfahan.png` | Lighter, airier variation with smaller medallion and 16-petal crown |
| `living-07-studio-kashan.png` | Bolder variation with stronger belt, 8-petal crown and deeper contrast |
| `living-08-medium-zoom.png` | Meso scale reveals raised rings/petals, branches, node frames and ports; threads remain traceable |
| `living-09-closeup-craft.png` | Close zoom reveals medallion stitches/knots, glass crown, paper page surfaces, finding petals, report crowns, task glyphs and braided strands |
| `living-10-milestone-selected.png` | Selected completed report: eight-point star/crown, gold frame, turquoise gem, selection rings/beam/label and Completed state |
| `living-11-inspector.png` | Contextual Inspector opens the canonical report record with findings and source paper; underlying carpet remains visible |
| `living-12-mobile-390.png` | 390×844 layout fits without horizontal overflow (`scrollWidth` 380 ≤ 390); header, controls, canvas, note and bottom details remain usable |
| `living-13-rtl-fa.png` | Persian locale is `dir=rtl`; UI mirrors correctly, selector/legend/path rail fit, no horizontal overflow (1430 ≤ 1440) |
| `living-14-camera-top.png` | Top-down preset centres the medallion and keeps nodes/paths readable; top-down button is indicated active |
| `living-15-workstation-today.png` | Workstation Today remains unchanged in its existing professional visual language |
| `console-errors.json` | `[]` — zero console/page errors across Journey and all three Studio concepts |

Visual verdict: the final carpet is recognizably Persian, clearly spatial, and
infinite in impression; node families are distinguishable; researcher threads
and shared ports are legible; the interface remains usable. The main residual
visual trade-offs are noted below.

## 12. Remaining limitations

- **Software performance is modest.** Auto Journey measured ~9.9 FPS, low Studio
  ~11.6 FPS and high Studio 4.2–6.0 FPS under SwiftShader. Hardware GPU FPS is
  untested and 60 FPS is not claimed.
- **Journey selector scope.** The canonical schema has one workspace Journey
  with `JourneyPath` rows; the selector switches between the shared Journey and
  researcher paths. Selecting among multiple independent Journey containers is
  not implemented because no such canonical model exists.
- **Canonical node families only.** There is no Experiment/Implementation entity
  in the Journey model, so that requested family is not represented. The five
  actual canonical entity types all have dedicated forms.
- **No separate disabled node state.** Hidden/filtered nodes leave the scene via
  existing controls; there is no additional disabled visual treatment.
- **Ornament remains hybrid.** Most fine floral/geometric detail is painted at
  high resolution; relief, stitches, petals, crowns, branches and nodes are real
  geometry. Extreme close zoom exposes texture magnification compared with a
  fully modelled weave, partially compensated by real micro geometry and the
  weave shader in high/balanced modes.
- **Studio concept distinction is subtler.** Tabriz, Isfahan and Kashan now share
  the infinite living engine and differ by palette, medallion scale, relief
  density, crown count and copy; they are less distinct from each other than the
  earlier standalone prototypes.
- **Localization verification.** Six locale catalogs were updated; only English
  and Persian RTL were visually screenshot-verified in this iteration.
- **Mobile.** 390 px Journey layout and existing responsive E2E pass; touch
  orbit/pinch behaviour and Studio mobile layout were not separately reviewed.
- **Prior E2E regressions.** `profile-and-nav.spec.ts` and
  `library-filters.spec.ts` were not re-run in this iteration.

## 13. Exact files changed

Implementation commit `1616e081651d52752c792b749ac51b3e0480bfa2`:

- `apps/web/components/journey/journey-universe.ts`
- `apps/web/components/journey/journey-atlas.tsx`
- `apps/web/components/journey/journey-experience.tsx`
- `apps/web/components/journey/journey-concept-studio.tsx`
- `apps/web/components/journey/journey-model.ts`
- `apps/web/messages/en.json`
- `apps/web/messages/zh.json`
- `apps/web/messages/fa.json`
- `apps/web/messages/ar.json`
- `apps/web/messages/fr.json`
- `apps/web/messages/de.json`

Documentation/evidence commit (this report):

- `docs/design/RESEARCHFLOW-EXPERIENCE-SPEC.md` (added §16)
- `docs/audits/RESEARCHFLOW-LIVING-CARPET-REPORT.md`
- `docs/audits/screenshots/carpet-living/` (16 PNGs + `console-errors.json`)

## 14. Git status and repository safety

- Branch: `feat/cinematic-research-universe`
- Implementation commit: `1616e081651d52752c792b749ac51b3e0480bfa2`
- Documentation commit/tag: recorded after this report is committed; tag
  `living-persian-carpet-v1` points at the docs commit.
- Worktree clean after documentation commit; production/dev servers stopped; no
  background server left running.
- Work performed only in the isolated worktree/feature branch. `main`, existing
  WIP worktrees, and user data were not modified.
- No `git reset --hard`, `git clean`, force push, `git add .` or `git add -A`
  was used; nothing was merged to `main` or pushed.
