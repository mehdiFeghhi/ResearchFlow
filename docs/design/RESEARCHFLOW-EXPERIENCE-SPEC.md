# ResearchFlow — Product Experience Specification

Status: implemented foundation for the experience transformation
Audience: product, design, frontend, and platform engineering
Scope: the Workstation and the Research Journey over the existing canonical domain

## 1. Product identity

ResearchFlow is a **Collaborative Research Workstation** with a **Research
Journey** layer. It is not a generic project dashboard, a document manager, an
AI chat shell, or a decorative 3D scene. The Workstation is where evidence is
read, tasks are moved, approvals are decided, and time is recorded. The Journey
is a spatial, path-based projection of the same canonical research data.

The visual language is called **Midnight Atlas**. It treats darkness as the
first spatial layer, warm ivory as the working type colour, Persian turquoise as
illumination, and lapis as spatial identity. A very low-contrast geometric field
evokes patterned light through an architectural screen without reproducing
ornament or cultural stereotypes.

## 2. Non-negotiable invariants

1. **One canonical data model.** Papers, tasks, topics, reports, findings,
   projects, time sessions, and agent runs remain the existing canonical rows.
   The Journey is a projection over `JourneyPath` membership and canonical
   entities; it adds no parallel graph or entity store.
2. **A shared resource appears once.** The Journey deduplicates by
   `(entityType, entityId)`. Multiple researcher paths add coloured membership
   to the same node rather than duplicating it.
3. **Colour identifies a path owner, not an entity type.** Resource type is
   encoded by spatial region and shape, never by permanent entity colours.
4. **Authorization stays server-side.** Every inspector, command, and Journey
   read resolves the route Workspace and applies the canonical membership,
   visibility, and Library-access rules.
5. **No fake controls.** Provider connection tests call the real settings
   endpoints; navigation uses canonical routes; unavailable capabilities are
   labelled as unavailable.
6. **UI languages are complete.** English, Simplified Chinese, Persian, Arabic,
   French, and German are supported; Persian and Arabic render RTL.

## 3. Information architecture

The desktop shell has four navigation groups plus a dedicated Journey entry:

| Group | Destinations |
|---|---|
| Research | Today, Library, Projects, Topics, Search |
| Execution | Tasks, Agent, Reports, Activity |
| Network | Conferences, Researchers, Contributions |
| Workspace | Settings |

Research Journey is the first-class entry above the groups. Workspace context is
always visible in the rail and the top bar. Workspace-authoritative routes
(`/w/:workspaceId/...`) are preferred; legacy session-default routes remain only
where the canonical route does not yet carry the Workspace segment.

The global command surface (`⌘K` / `Ctrl K`) searches canonical papers,
projects, tasks, reports, findings, and topics through a single
authorization-scoped endpoint. It also exposes the same navigation destinations
as the rail.

## 4. Layout system

- **Desktop (≥ 1280 px):** fixed 272 px structural rail; sticky 64 px context
  bar; fluid work surface; optional 420 px contextual inspector drawer; Journey
  adds a 252 px path rail and a 320 px local detail rail.
- **Laptop (1024–1279 px):** rail retained; Journey hides the local detail rail
  and shows selection as an overlay sheet.
- **Tablet / narrow (≤ 1023 px):** rail becomes a slide-over; the context bar
  keeps search, timer, inspector, and account; Journey remains usable with its
  Atlas and 2D alternatives.
- **Widths below 820 px:** the Journey stage prioritises the Atlas/2D canvas;
  secondary filters are progressively hidden rather than shrinking the canvas.

All horizontal spacing uses logical properties (`ms`, `me`, `ps`, `pe`,
`start`, `end`) so RTL is a direction flip, not a second layout.

## 5. Design tokens

| Role | Token | Value | Use |
|---|---|---|---|
| Page ground | `canvas` | `#070c15` | deepest environment |
| Inset surface | `surface` | `#0c1524` | chips, table heads, form ground |
| Raised surface | `raised` | `#101b2e` | cards, panels, dialogs |
| Hover lift | `raised-hover` | `#16243b` | hovered rows and menus |
| Structural border | `border` | `#24324a` | dividers and card outlines |
| Control border | `control` | `#617795` | form controls (≥ 3:1) |
| Primary type | `ink` | `#eef4fb` | headings and body |
| Secondary type | `muted` | `#9aabc4` | metadata and hints |
| Luminous accent | `accent` | `#5eead4` | focus, active, Journey light |
| Accent strong | `accent-strong` | `#2dd4bf` | checked controls, progress |
| Spatial identity | `lapis` | `#60a5fa` | selected spatial surfaces |
| Warm ivory | `ivory` | `#f6f0e2` | shared-resource ring, editorial contrast |
| Danger | `danger` / `danger-surface` | `#fda4af` / `#3a1220` | destructive and error |
| Success | `success` / `success-surface` | `#86efac` / `#0b2b1d` | confirmed, ready |
| Warning | `warning` / `warning-surface` | `#fcd34d` / `#33240a` | attention, archived |

Type is a single humanist sans stack with explicit CJK and Arabic/Persian
fallbacks. Numerals in tables and metrics use tabular figures. The display scale
is 28/24 px page title, 18–20 px section title, 14–15 px body, 11–12 px metadata,
with an uppercase 0.16–0.22em eyebrow used sparingly for spatial labels.

Radius is restrained: 6 px controls, 8 px work surfaces, 12 px overlays, 16 px
Journey sheets. Elevation is a broad, faint ink-tinted shadow on a raised navy,
not a grey outline.

## 6. Component architecture

Shared components live under `components/shell` and `components/journey`:

- `ShellFrame` — rail, context bar, responsive slide-over, command trigger.
- `CommandPalette` — real canonical search, keyboard navigation, inspector jump.
- `InspectorProvider`, `InspectorPanel`, `InspectButton`, `InspectorToggle` —
  one contextual inspector for every entity.
- `JourneyAtlas` — Three.js instanced rendering and camera interaction.
- `JourneyGraphView`, `JourneyTreeView`, `JourneyTimelineView`,
  `JourneyOutlineView` — 2D projections of the same model.
- `JourneyExperience` — view switch, path visibility, filters, selection.
- `EmbeddingSettingsForm` — independent embedding provider configuration.

Pages compose these components; they do not fork inspector or Journey state.

## 7. Contextual inspector

The inspector is a right-side dialog/drawer, opened by selecting a Journey node,
an explicit `Inspect` action in Library/Tasks/Projects/Reports/Findings/Agent
runs, or `Alt+Enter` in command search. It reads one normalized record from
`/api/w/:workspaceId/inspect`:

- eyebrow, title, subtitle, description, canonical link;
- typed fields with localization formats;
- bounded relation groups that can be navigated without losing the work surface;
- canonical updated timestamp.

Supported entities: `PAPER`, `TASK`, `PROJECT`, `REPORT`, `FINDING`, `AGENT_RUN`.
Personal reports/findings use the D-02 visibility predicate; personal agent runs
are readable only by the run owner.

## 8. Research Journey

The model is built once from the canonical snapshot:

1. Sort each path's nodes by the researcher's stored position.
2. Deduplicate resources by `(entityType, entityId)`.
3. Merge participant membership and aggregate state with attention winning
   (`BLOCKED` over `ACTIVE` over `COMPLETED`).
4. Assign deterministic positions: TOPIC at the centre, then PAPER, FINDING,
   REPORT, TASK in expanding regions; elevation encodes aggregated state.
5. Connect consecutive nodes per path; intersections are shared resources.

Views:

| View | Purpose |
|---|---|
| Atlas | Immersive Three.js environment with orbit, zoom, selection, focus. |
| Graph | Conventional SVG relationship map with the same unique nodes. |
| Tree | Type → state hierarchy for structured scanning. |
| Timeline | Chronological placement on paths. |
| Outline | Compact table for keyboard and screen-reader navigation. |
| Manage paths | The existing canonical path editor, retained for real CRUD. |

Switching views never creates a domain entity. Selection is shareable through
`entityType`/`entityId` query parameters. `Manage paths` keeps the legacy
`path`/`node` deep links and bounded loading contract.

## 9. Three.js architecture

- Direct `three` (no second rendering architecture), client-only dynamic import.
- One `InstancedMesh` for all resource icosahedra, one instanced torus for
  shared rings, one additive `Points` cloud for glow, two `LineSegments` draws
  for all path edges, five region guide rings, five region label sprites.
- `OrbitControls` with damping, clamped distance and polar angle; selection
  eases the camera for 1.2 s, then yields control.
- Adaptive pixel ratio (auto 1.5, high 2.0, performance 1.15), `ResizeObserver`,
  document visibility and `IntersectionObserver` pausing.
- Every geometry, material, texture, control, observer, animation frame, and
  WebGL context is disposed on unmount.
- Fallback: if WebGL is unavailable, the same Graph/Tree/Timeline/Outline views
  remain fully usable and the Atlas states the limitation.
- An `sr-only` node list provides keyboard selection; the canvas is labelled
  and the inspector exposes the canonical record.

## 10. Motion language

Motion is state-driven, not ambient noise:

- 150–200 ms colour/opacity transitions for controls;
- 200–320 ms panel and overlay entry with a single cubic-bezier ease;
- camera and selection focus bounded to 1.2 s;
- no continuous particle system, no permanent parallax, no auto-rotating world;
- `prefers-reduced-motion` removes pulse/drift and shortens transitions;
  the Atlas renders a still, navigable scene.

## 11. Accessibility

- Semantic landmarks (`aside`, `nav`, `main`, `header`) and `aria-label`s.
- Skip link to `#rf-main`.
- Visible keyboard focus ring; all Journey views support Enter/Space selection.
- Dialog semantics and focus restore for command palette and inspector.
- Colour is never the only signal: shared resources also use a ring, state uses
  text, and paths are labelled.
- 3D is never the only route to a resource: Outline, Graph, Tree, Timeline, the
  inspector, and canonical links provide 2D/keyboard paths.
- Reduced motion, dark colour scheme, and form-control contrast are explicit.

## 12. Responsive behaviour

Desktop is the primary research workstation. Narrow layouts remove decorative
density first, then secondary rails, then non-essential filters. The Atlas
camera auto-fits the initial node extent; on narrow screens it keeps the whole
scene visible rather than cropping the centre. The 2D views remain available at
every width.

## 13. Provider configuration

LLM and Embedding providers are independent. The embedding settings surface
(`/settings/embedding`) supports provider, base URL, model, revision, dimensions,
distance metric, normalization, batch size, timeout, masked key, connection test,
and save. The API key is encrypted at rest, bound to the destination, never
returned to the browser, and only shown masked. A failed probe is never rendered
as a successful save.

## 14. Validation strategy

- TypeScript (`tsc --noEmit`) and production `next build`.
- Unit tests for the Journey projection and existing message catalogs.
- Playwright visual/performance capture against a seeded demonstration
  Workspace, including Atlas, Graph, Timeline, Outline, inspector, command search,
  all six locales, RTL, and a narrow viewport.
- Regression Playwright suite for bounded Journey reads, deep links, owner-only
  controls, and responsive usability, extended with the new representation
  switch.

## 15. Persian Cosmic Carpet — Journey art direction (current)

This section supersedes the physical architectural language described for the
Journey Atlas in §8. The Workstation shell, typography, tokens, Inspector,
command palette, navigation, authorization, and all 2D Journey views remain as
specified above.

### 15.1 Concept

The Research Journey is a single Persian carpet suspended in a dark cosmic
field. The canonical Journey layout is read as concentric carpet ornament: the
topic core sits inside the central medallion, papers and findings occupy the
inner field, reports and tasks sit in the outer field, and researcher paths are
luminous silk threads woven across the pile. The carpet is an art direction, not
a new domain model: no resource, path, or relationship is invented, duplicated,
or renamed.

### 15.2 Palette

- Deep Persian blue and midnight navy ground (`#040e27`, `#091b45`).
- Lapis field and border bands.
- Warm ivory and restrained antique gold for ornament.
- Persian turquoise `#2dd4bf` reserved for active threads, region guides, and
  selected-state illumination.
- Researcher path colours remain the canonical owner colours from the Journey
  model; ornament never reassigns researcher identity.

### 15.3 Composition system

The production direction (`tabriz`) uses one coherent Tabriz-led language:

- layered sixteen-point central medallion with a scalloped outer ring and a
  dark-ground rosette;
- five-band border with repeated eight-point stars, corner knots, and gold
  selvedge trim;
- four mirrored corner lachak fans;
- four field boteh motifs with turquoise/gold florets;
- mirrored eslimi vines and small khataei florets in the field;
- raised 3D medallion rings, central star, stitched silk ring, four corner
  stars, instanced border stars, and a textured fringe;
- a subtle eight-fold girih lattice under the field.

Isfahan (airy floral scrollwork, smaller lotus medallion, lighter border) and
Kashan (bold eight-point star, strong corner lachak, geometric lattice) remain
available as comparison prototypes in the Carpet Studio. They are not mixed into
the production Tabriz direction.

### 15.4 Three.js implementation

- Direct Three.js retained; no second rendering architecture or new dependency.
- One procedural 2048 px carpet colour canvas + a 1024 px luminance-derived bump
  texture. The carpet is not a photograph or an image plane alone: rings, stars,
  stitches, border ornaments, trim, and fringe are real geometry above the pile.
- `InstancedMesh` for border stars and for the medallion stitch ring; one
  `Points` draw for the starfield; one `LineSegments` draw for fringe.
- One hemispherical light, one warm key directional light, one lapis fill, and
  one turquoise silk point light. No real-time shadow maps are enabled for the
  carpet.
- Cosmic setting: round glow-textured starfield, four additive nebula sprites,
  a dark soft contact plane, and a faint turquoise under-carpet aura.
- No continuous particle system and no auto-rotating camera. The only ambient
  animation is a slow, low-amplitude medallion/silk shimmer; reduced motion
  freezes it. Path threads carry the directional flow pulse.
- Disposal covers textures (colour, bump, glow), geometries, materials, control
  listeners, observers, animation frames, and the WebGL context.

### 15.5 Research semantics overlay

- Nodes are canonical resources: faceted gems coloured by researcher path,
  standing on a small ivory plinth with a turquoise rune ring; shared resources
  keep the achromatic double ring and appear exactly once.
- Edges are canonical path segments rendered as luminous ribbons with a dark
  underlay so threads stay legible over dense ornament. Flow pulses are
  decorative motion only; they do not imply progression or state.
- Region guides are thin rings at the canonical layout radii (12, 21, 30, 40),
  matched to the carpet's concentric design. Elevation still encodes aggregated
  journey state as a compressed relief above the pile.
- Selecting a node focuses the camera, lights a halo, beam, rings, and floor
  glow, and opens the existing canonical details / Inspector flow. Deep links
  focus the camera once the renderer is ready.
- The camera auto-fits the initial carpet framing for narrow viewports, with
  orbit, zoom, and pan bounded so the carpet never flips or leaves the viewer
  lost. `Reset view` returns to the authored composition.

### 15.6 Carpet Studio

`/w/[workspaceId]/journey/art-direction?concept=tabriz|isfahan|kashan&quality=…`
renders all three prototypes over the same canonical snapshot. It is linked
from the Journey header as "Carpet studio" and is localized in all six locales.
The studio is an exploration surface; production always opens `tabriz`.

### 15.7 Performance and limits

- Quality modes: high (2048 colour texture, pixel ratio up to 2), adaptive
  (1024-era balanced pixel ratio 1.5 on hardware), low/performance (1536 colour
  texture, pixel ratio 1.15). Auto falls back to low on software WebGL.
- No hardware-accelerated GPU was available in the validation environment. The
  software measurements in `docs/audits/RESEARCHFLOW-PERSIAN-COSMIC-CARPET-REPORT.md`
  are reported as measured and are not evidence of the 60 FPS hardware target.
- Fine ornament detail is canvas-rendered with selective geometry relief; this
  is a deliberate trade-off for a lightweight, maintainable Atlas rather than a
  fully modelled carpet.

## 16. Living Three-Dimensional Persian Carpet (current)

This section supersedes the finite rectangular carpet composition in §15. The
canonical snapshot, authorization, Inspector, 2D Journey views, and Workstation
shell are unchanged.

### 16.1 Infinite woven world

- Remove the finite box, rectangular border, fringe, floating platform, and
  contact shadow. The carpet is now a layered radial world: a detailed inner
  field (radius 148 world units) over an outer field extending to radius 1500
  and dissolving into sky fog, with no rectangular edge.
- Regional composition is intentional, not tiled: a central Toranj / court
  medallion (Tabriz/Kashan), Isfahan/Qom eslimi vines, Khataei florets and
  cypresses in the field, Bakhtiari garden spokes and hedge lines across the
  researcher rings, and a Qashqai-inspired geometric belt continuing outward.
- Palette: lapis/royal blue field (not black), warm ivory, restrained antique
  gold, Persian turquoise for active silk/selection, soft amethyst/emerald
  accents. The sky is a deep-blue-to-horizon gradient with sparse soft dust and
  three faint nebula sprites; there is no dense starfield or sci-fi scenery.

### 16.2 Three-dimensional layers

- **A — Foundation**: unlit painted colour layers for the field, outer world and
  crisp central medallion overlay. Unlit floor colour keeps the large surface
  calm and avoids a PBR cost on every background pixel.
- **B — Woven threads**: world-space warp/weft silk weave injected into the
  field material for balanced/high quality (skipped on low); raised Bakhtiari
  hedge lines; canonical researcher paths rendered as three braided silk strands
  per edge with a dark cloth underlay.
- **C — Ornamental relief**: five raised medallion torus rings with dark
  under-rings, three instanced petal rings, 2×10 curved tube eslimi branches,
  two rings of instanced Khataei blossoms, Bakhtiari hedge lines, three raised
  outer belts, and eight marker knots per canonical region ring.
- **D — Spatial ornamentation**: a restrained translucent glass crown
  (8–16 pointed petals) around the medallion, four faceted crystal finials in
  gold sockets, and selection beam/rings/halo/glyph. No bloom or shadow maps.
- **E — Micro craftsmanship**: a distance-gated environment micro layer
  (stitched silk ticks on medallion rings, 48 gold knots, cardinal ticks) and a
  per-node close-up layer (engraved outer thread ring and eight beads per node).
  Paper pages carry fine text-like linework and folded-corner detail; task
  glyphs, report crowns and finding petals are real geometry.

### 16.3 Adaptive depth and camera

- Level of detail is distance-gated: environment micro ornament appears inside
  camera-to-target distance 96; node micro rings/beads appear inside 104; glass
  is hidden on low quality at far distance; weave shader detail fades with
  screen-space derivatives. This reveals new ornament rather than only scaling
  overview geometry.
- Orbit, zoom and pan remain user-controlled (min distance 12, max 360,
  polar clamp), with top-down / angled / recenter presets. No auto-rotating
  camera. Reduced motion freezes ambient animation and thread flow; selection
  and path focus still work.
- Deep links focus the selected resource once the renderer is ready; if a slow
  software renderer completes fewer frames inside the easing window, the camera
  lands exactly on the requested composition instead of stopping halfway.

### 16.4 Node families

Every canonical resource remains one node. Shape encodes family; colour encodes
researcher ownership; status has a dedicated ring/material/flow treatment.

- **TOPIC** — larger twelve-fold star medallion with raised inner star, large
  faceted gem.
- **PAPER** — open folded-page spread with fine ivory text lines and folded
  corner on an octagonal gold frame; central spine gem.
- **FINDING** — eight-lobed Khataei rosette with an eight-petal raised ring and
  gem. The Journey model has no separate *Experiment/Implementation* entity, so
  that visual family is not represented; all five canonical families are.
- **REPORT / milestone** — layered eight-point court star with eight raised
  crown petals; completed reports receive the warm gold treatment.
- **TASK** — compact hexagonal instrument frame with status glyph: hollow
  diamond (planned/abandoned), glowing turquoise diamond (active), check
  (completed), crossed bars (blocked).
- Every node stands on an eight-point ornamental plinth with a soft dark woven
  setting so it separates from the ornate field, plus a status ring and
  participant-coloured gem/glow. Shared resources add achromatic double rings
  and one coloured bead/ring port per participating researcher path.

### 16.5 Researcher threads and shared resources

- Soft glass/silk palette for the eight canonical colour keys, paired with
  eight stitch patterns so more than six collaborators never rely on colour
  alone.
- Each canonical edge is three braided strands with a dark underlay. Flow only
  travels along active paths; finished/planned/abandoned life levels are dimmer.
- A shared resource keeps one canonical node; each participant path gets a
  fixed attachment port and edges start/end at that port. Selecting a shared
  node shows all paths and their thread swatches in the details panel.
- Journey selector focuses the whole shared carpet or one canonical researcher
  path, dimming other threads to 34% visibility without hiding or duplicating
  them. Focus also makes a hidden path visible; hiding the focused path clears
  focus.

### 16.6 Journey selector and workstation

- Explicit Journey selector in the Journey header lists the whole Journey and
  each canonical researcher path with owner identity and resource count. The
  canonical schema contains one workspace-level Journey with `JourneyPath`
  rows; there is no separate multi-Journey container to switch between, and the
  selector does not invent one.
- Legend documents status, colour + stitch identity, and shared attachment
  beads. Thread swatches replace plain dots in the path rail, selector, and
  path-ownership list. Inspector, deep links, filters, archive handling, Manage
  paths, and Graph/Tree/Timeline/Outline remain unchanged.

### 16.7 Performance modes

- High: 2048 field texture, crisp medallion, weave shader, antialias, up to 2×
  device pixel ratio.
- Auto/balanced: 1536 field texture, weave shader; on software WebGL auto falls
  to low.
- Low/performance: 1024 field texture, no weave shader; on software WebGL uses
  0.82 pixel ratio and skips MSAA. Measured software numbers and limitations
  are in `docs/audits/RESEARCHFLOW-LIVING-CARPET-REPORT.md`; hardware FPS is not
  verified in this environment.

## 17. Spatial Evolution & Node Art Direction (current refinement)

This section refines §16. Where they differ, §17 is current. Canonical data,
authorization, Inspector, 2D views, and Workstation shell remain unchanged.

### 17.1 Spatial weaving layers

- **Weave shader** (§16.2 Layer B) now computes plain-weave ridges and crossing
  grooves in world space with warm-warp/cool-weft sheen and derivative fade;
  omitted in low quality.
- **Real woven relief**: 48 radial warp cylinders (radius 41–145), nine
  concentric weft rings, and ~558 instanced band knots along canonical and outer
  rings. These sit above the painted field as low-profile geometry.
- **Relief additions**: four thin extruded interlocking star bands (12/8/16/8
  fold) around the medallion rings; four raised Lachak palmette anchors at the
  medallion diagonals; twelve two-tone raised Boteh motifs with enamel inlay and
  gold jewel in the outer field; pointed crown-petal medallion rings; smaller,
  more restrained glass crown and crystal finials.
- **Infinite border grammar**: the finite rectangular frame stays removed per
  §16.1. The multi-band Tabriz border language is expressed as concentric woven
  bands, belts, region rings, and diagonal Lachak anchors integrated into the
  field rather than a frame placed on top.
- **Outer field**: broad tonal garden plots, calmer motif/band contrast, cypress
  pairs in outer plots, and sparse horizon veil; no repeated tiles.

### 17.2 Node craft, states, and micro detail

- Existing five canonical families keep their forms (§16.4), with family-specific
  close-range detail in the node micro LOD: 12 star beads per TOPIC, 8 crown
  finials per REPORT/milestone, and a gold pistil ring per FINDING.
- Shared ports now include a coloured bead, coloured ring, and ivory socket;
  threads still terminate at each path's fixed port.
- **Connected** state: canonical neighbours of the selected node receive a
  restrained ivory overlay ring.
- **Archived target** (`targetArchived`) is exposed by the Journey model and
  rendered subdued/desaturated with an Archived badge in the details panel; the
  node remains inspectable. No separate disabled state exists because every
  canonical resource stays readable.
- Path focus dims nodes not belonging to the focused path and preserves nodes on
  that path; node hover/selected/shared/completed/inactive treatments remain.

### 17.3 Threads and path interaction

- Canonical edges remain three braided strands, now with a three-vertex raised
  cross-section (left edge, crest, right edge), tapered ends that tie into
  ports, a dark underlay, stitch patterns, active-only flow, and reduced base
  brightness/opacity so they read as silk threads rather than neon tubes.
- Paths support **hover** and **click in the 3D scene**: the underlay geometry is
  the raycast target; face indices map to canonical path IDs. Hover emphasizes
  that path in the shader and shows an owner/Active preview pill; clicking
  focuses it through the same selector state (click again to clear).
- Path rail rows expose an explicit focus button, hover preview, owner/resource
  meta, and Active/Inactive indicator derived from canonical path node statuses.
  Checkbox still controls visibility. A bottom-end scope pill shows hover/focus
  context and a focus clear control.

### 17.4 Journey containers, selector, and collaboration semantics

The canonical hierarchy is now:

```
Workspace → Journey[] → JourneyPath[] → JourneyPathNode[] → canonical resource
```

- `Journey` is a first-class Workspace-scoped container with a name, description,
  creator snapshot, archive state, and timestamps. `JourneyPath.journeyId` is
  required and composite-FKs to `Journey(workspaceId, id)`. A Workspace may hold
  many independent Journeys; each Journey has its own paths and its own spatial
  layout over the same canonical resources.
- Participation remains active Workspace membership. Path ownership is the
  researcher's independent trajectory inside one Journey; there is no parallel
  Journey membership table. A researcher can own one path in each of several
  Journeys with different collaborators, or multiple paths in a Journey.
- The selector lists Journeys first, with the current Journey, creator, archived
  state, search, and a permission-gated New Journey form. It then lists the
  current Journey's researcher paths, including collaborator names, resource
  counts, focus, and Active/Inactive state. Switching Journey changes the path
  rail, canvas, layouts, and deep links without duplicating canonical resources.
- `GET /api/w/:workspaceId/journeys` and `POST /api/w/:workspaceId/journeys`
  list/create; `PATCH /api/w/:workspaceId/journeys/:journeyId` renames,
  describes, archives, or restores. Only the creator or a Workspace OWNER/ADMIN
  may manage a Journey.
- The legacy single-Journey fetch contract remains compatible: a request without
  `journeyId` selects the oldest active Journey; `?path=` still resolves that
  path's actual Journey server-side.

### 17.5 Smooth adaptive LOD

- Replaced binary visibility toggles with smooth opacity fades using dedicated
  group materials: environment micro fades over camera-target distance 84–122,
  node micro over 90–130, and glass over 150–198 on low quality (always visible
  on higher quality).
- Macro: full composition and silhouettes. Meso: family bodies, raised relief,
  braided threads, ports, connected rings. Micro: field/medallion stitches,
  knots, node engraving rings/beads, family-specific finials/pistils, paper
  linework, weave shader detail.
- Selection focus offset, deep-link landing, and narrow-screen home framing
  remain; narrow viewports (<640 px) use a steeper home camera so the carpet
  fills the short canvas instead of a large empty horizon band.

### 17.6 Performance notes

Software SwiftShader numbers for this refinement are recorded in
`docs/audits/RESEARCHFLOW-CARPET-SPATIAL-EVOLUTION-REPORT.md`. Low/auto still
skip the weave shader, use 0.82 software pixel ratio and no MSAA on software
WebGL; hardware GPU performance remains unverified.


## 18. Persistent node positioning

Positions are a first-class Journey capability, not a browser-only preference.

### 18.1 Canonical model

- `JourneyNodeLayout` stores `workspaceId`, `journeyId`, `ownerKey`, `ownerId`,
  `entityType`, `entityId`, `x`, `z`, `version`, and updater id/name snapshots.
  `(journeyId, ownerKey, entityType, entityId)` is unique; `Y` remains derived
  from status elevation so the carpet's relief language stays canonical.
- `ownerKey = "shared"` is the collaborative arrangement visible to every
  participant of that Journey. `ownerKey = "user:<id>"` is a researcher's private
  arrangement. Both scopes coexist; switching scope never rewrites the other.
- Rows are created only by deliberate placement. Removing rows restores the
  deterministic automatic layout. `x/z` are bounded to the carpet field and
  rounded to three decimals.
- Every save increments `version`; the client sends the version it last saw and
  a mismatch returns `409 LAYOUT_CONFLICT` rather than overwriting another
  collaborator's arrangement. The client surfaces the conflict and can refresh.
- Layout edits are recorded in the Workspace activity feed (`JOURNEY_NODE_LAYOUT_UPDATED`
  / `JOURNEY_CREATED` / `JOURNEY_UPDATED` / `JOURNEY_ARCHIVED`) with ids and scope
  only; they never copy report content.

### 18.2 Interaction and rendering

- Automatic layout is deterministic: canonical family regions, golden-angle
  distribution, status elevation, key-hash variation, and a bounded separation
  relaxation pass. The same Journey always starts from the same composition.
- A selected node shows a visible drag handle; canvas drag and handle drag both
  map pointer movement to the horizontal plane at the node's elevation, preserve
  the grab offset, disable orbit while dragging, and never trigger navigation or
  path focus. Touch uses the same Pointer Events path.
- Drop positions resolve overlaps deterministically against every visible node
  before saving. Neighbours, ports, and woven threads are rebuilt from the moved
  position, so connections update immediately.
- The layout toolbar exposes Shared/My layout, Undo, Redo, and Reset. Undo/redo
  operate on full layout snapshots, including returning a node to automatic
  placement. Reset clears the selected scope only.
- The node detail panel offers a directional nudge pad and per-node reset. The
  drag handle supports Arrow keys (Shift = larger step).
- Save state is visible (`Saving position…`, `Position saved`, or an error with
  retry/close). Positions survive refresh and a new session.

### 18.3 API

- `PUT /api/w/:workspaceId/journeys/:journeyId/layout` saves one or more
  `{entityType, entityId, x, z, expectedVersion}` positions in a scope.
- `DELETE /api/w/:workspaceId/journeys/:journeyId/layout?scope=shared|personal`
  clears a scope; adding `entityType&entityId` clears one node.
- `GET /api/w/:workspaceId/journey?journeyId=…&layout=shared|personal` returns the
  snapshot with `journey`, `journeys`, and `layout.positions`.

## 19. Per-node research reports

### 19.1 Canonical data

`ReadingReport` remains the single report model. It gains:

- `subjectType` (`JourneyEntityType`) + `subjectId` for a validated canonical
  node anchor (TASK, TOPIC, PAPER, FINDING, REPORT);
- `sections` JSON for structured report content;
- the existing `paperId` remains the Library-paper anchor and is mirrored for
  PAPER subject reports. Legacy paper-linked reports without mirrored subject
  fields remain readable and are merged into the PAPER node's report list.
- REPORT nodes are edited as the canonical `ReadingReport` row itself rather than
  creating a second report about a report.

### 19.2 Templates and UX

- PAPER: Summary, Objectives, Methodology, Findings, Evidence, Limitations,
  Conclusions, Next steps.
- TASK: Summary, Objectives, Methodology, Findings, Limitations, Next steps.
- TOPIC: Summary, Objectives, Evidence, Limitations, Next steps.
- FINDING: Summary, Evidence, Findings, Limitations, Conclusions, Next steps.
- REPORT: Summary, Findings, Evidence, Limitations, Conclusions, Next steps, plus
  the legacy narrative body field.
- The right Journey rail has Details and Report tabs. A node keeps its selection
  while switching tabs; the report editor shows author, status, scope, last
  updated time, computed completion, section-level filled state, save state, and
  an explicit Publish action when allowed.
- `GET /api/w/:workspaceId/node-reports?entityType=…&entityId=…` returns the
  visible reports plus permission flags. Create/update use the canonical
  `/reports` endpoints with `subjectType`/`subjectId`/`sections`.

### 19.3 Permissions

Existing ResearchOutput rules remain authoritative: any active member may create
a report; authors edit their own reports; OWNER/ADMIN may moderate WORKSPACE-
visible reports; PERSONAL reports stay author-only (D-02). Path ownership does not
create a parallel ACL. The responsible researcher is the member author, and a
moderator may review shared findings without accessing personal drafts. REPORT
nodes expose only the canonical report's own D-02 permissions.

## 20. Time tracking UX

- A compact timer is present in the shell at every breakpoint. When idle it opens
  the Start activity dialog; when running it shows elapsed time, task/project or
  description, Pause/Resume, Stop, and a Journal link. It never offers a second
  Start control while a timer is running; the canonical API also rejects duplicate
  active timers.
- The Start dialog is rendered in a body portal (so it is viewport-relative),
  focuses the description, closes on Escape, pre-fills route context, and shows
  duplicate/invalid errors inline.
- Task detail gains a Track time section: start a timer for the task, see elapsed
  time, edit the session description, pause/resume/stop, see who is tracking, and
  open the filtered journal. The existing project/task summaries and recorded time
  remain canonical.
- The Journal shows Today, This week, Total tracked, Awaiting review, and
  Unassigned; an active-timer card; a This-week-by-project breakdown with
  meaningful bars; recent sessions with source/review status; manual entry; and
  the filterable canonical journal. Manual vs automatic entries are explicit.
- Reports expose Today/This week/Total overview plus Today/This week/This
  month/All time presets, totals, by project/task/member/category, manual vs
  automatic sources, and a day chart. `all_time` is a canonical report preset.
- Automatic tracking semantics are unchanged: manual entries start CONFIRMED,
  timer/context-assisted sessions start PENDING_REVIEW, and only explicit user
  actions confirm or reopen a record.

## 21. Validation summary

Production build, repository-wide TypeScript, unit tests, the existing Journey /
Journal E2E suites, and new positioning/report/time-tracking E2E suites pass in
this environment. The responsive matrix (9 viewports × 9 routes) passes with no
document-level horizontal overflow. All six locales render without raw message
keys; Persian and Arabic render RTL. Browser console/page errors were zero in the
captured workflows. Hardware GPU FPS remains unverified; SwiftShader software
measurements are recorded in `docs/audits/validation/ux-transformation/performance.json`.


## 22. User identity, registration and account experience

- Canonical account fields on `User`: `emailVerifiedAt`, `platformRole`, `preferredLocale`, `bio`, `avatarUrl`, `inferencePolicy`; existing profile `name`, `timezone`, `weekStartsOn` are editable. Platform role is separate from `WorkspaceRole`.
- `POST /api/auth/signup` creates an unverified account (`emailVerifiedAt = null`, explicit) after per-IP rate limiting, bcrypt cost 12, generic duplicate-address response, and a localized verification email. It creates an unverified session limited to `/verify-email`.
- `EmailVerificationToken` stores only a SHA-256 hash, expiry (24h), locale and used timestamp. Verification is conditional single-use, idempotent for an already-verified account, and marks other outstanding tokens spent.
- Transactional mail uses a provider adapter boundary (`lib/email.ts`): Resend (`RESEND_API_KEY`) for real delivery, and a development `file` capture adapter (`EMAIL_PROVIDER=file`, `EMAIL_OUTBOX_DIR`, mode-0600 JSON files, refused in production for automatic inference). With no adapter, delivery is recorded as `NOT_CONFIGURED`; `SENT` means provider accepted / capture wrote; `DELIVERED` is never inferred from a database row. Delivery records contain metadata, not bodies or tokens. Templates support all six languages with RTL-safe Persian/Arabic HTML.
- `/signup`, `/verify-email`, `/api/auth/signup`, `/api/auth/verify-email`, `/api/auth/resend-verification` form the flow. Resend requires an authenticated unverified session, has a per-IP limiter and a 60-second database-backed cooldown.
- Unverified users are denied workspace context (`EMAIL_UNVERIFIED`) and cannot create workspaces (`403`). Login remains possible so they can reach the verification screen. Password reset also proves mailbox control and marks the address verified.
- `/profile` and `GET/PATCH /api/profile` provide overview, editing, avatar URL (HTTPS), bio, language, timezone, week start, memberships, pending invitations and recent account audit metadata. Language changes update the persisted cookie and account preference; login and signup set the locale cookie.

## 23. Open registration, workspace creation and invitations

- Open signup does not require platform-admin approval. After verification, the zero-workspace `/onboarding` flow and the in-shell `/workspaces/new` flow create a personal Workspace with the creator as `owner` and an ACTIVE membership in one transaction (audited + activity).
- Workspace creation enforces verified email, a 20/hour per-IP limiter, an ownership cap (25 non-deleted owned workspaces) and validates name/slug. Workspace membership elsewhere still requires an invitation accepted by the matching email or explicit member management. Invitation acceptance for a new account creates a verified account because the link was delivered to that mailbox; expired/revoked invitations are rejected consistently.
- `/workspaces/new` explains the distinction between Workspace (collaborative environment), Journey (research trajectory over shared resources), and Project. The Workspace switcher's Create action targets this page; onboarding remains the focused zero-workspace entry.
- Active-only workspace listing avoids the archived-workspace onboarding redirect loop.

## 24. Platform administration console and observability

- Authorization: `User.platformRole = PLATFORM_ADMIN`; `lib/platform-admin.ts` resolves only active, verified platform admins. Workspace OWNER/ADMIN grants no platform access. Bootstrap's first owner is also bootstrapped as platform admin (self-hosted installation founder); first-party seed demo does the same for the demo owner; `pnpm platform:admin list|grant|revoke <email>` is the recovery CLI and writes an audit event.
- Admin routes under `/admin` have an independent operational shell with dense tables and a link back to the Workstation: Overview, Users, User detail, Invitations, Workspaces, Live Monitor, Logs, Audit, Health and AI operations. All `/api/admin/*` APIs enforce `requirePlatformAdminApi()`.
- User management supports server-side search/filter/pagination, account detail with memberships/invitations/email delivery outcomes/audit history/last session activity (no private research content), suspension (immediate session revocation, last-platform-admin and self-suspension guards) and reactivation. Every action writes append-only `AuditEvent` rows with platform attribution.
- Invitation management creates invitations into a chosen active Workspace, records real mail delivery status, lists derived states (pending/accepted/expired/revoked) and revokes unaccepted invitations. It never grants membership before acceptance.
- Overview shows real database counts for users, verified/unverified/suspended accounts, Workspaces, pending invitations, active/failed Agent runs, background tasks, provider connection status and email delivery outcomes. No metric is fabricated; empty categories show an empty state.
- Live Monitor (`/admin/monitor`, `GET /api/admin/monitor/stream`) streams genuine structured operational log records via SSE. It combines the bounded in-process log ring with a bounded file tail when `LOG_DIR` is configured, supports cursor recovery (`?after=` timestamp + client dedup), explicit connecting/connected/reconnecting/disconnected/stale-heartbeat states, pause/resume visual buffering, severity/category/search filters, event detail inspection and safe JSON copy. It does not simulate events.
- Logs page (`/admin/logs`) queries the existing bounded operational-log reader with filters and pagination; records are sanitized/redacted server-side before display. No arbitrary filesystem path or file read is exposed.
- Operational health (`/admin/health`) reports only measured sources: API handler, startup env validation, `SELECT 1` latency, private storage configuration (never synthetic connectivity), Agent config validation and DB run/sandbox counts, background task counts, log sink/audit spool state, and provider last-test statuses. Sources are printed in the UI.
- Audit events remain the canonical append-only security/administration log; activity remains the user-facing Workspace feed; operational logs remain diagnostic records; provider usage is a separate accounting record. Platform-level audit rows use `workspaceId = null` and `workspaceName = "ResearchFlow Platform"`.

## 25. AI provider ecosystem and personal connections

- Canonical `ProviderConnection` rows support personal (`ownerType=USER`, `userId`) and Workspace-shared (`ownerType=WORKSPACE`, `workspaceId`) ownership. Multiple connections per scope are allowed; one active default per scope is maintained transactionally. Credentials use the existing AES-256-GCM envelope helper (`encryptApiKey`), are destination-bound, cleared on revoke, and only a masked hint is ever returned.
- `/settings/providers` and `/api/providers`, `/api/providers/[id]`, `/api/providers/[id]/test`, `/api/providers/test`, `/api/providers/policy`, `/api/w/[workspaceId]/providers` implement listing, add, edit, default selection, genuine `/models` connectivity/model-access test, model discovery, revoke and user inference policy. Personal credentials are owner-only; shared credentials require Workspace OWNER/ADMIN and a writable Workspace; member read-only view is explicit.
- Executable adapters today: OpenCode Zen/Console and OpenCode Go (Console API key; `x-opencode-session`; identifying User-Agent; Go subscription restrictions documented), OpenRouter (API key; `x-session-id`/`session_id` sticky routing; optional top-level `cache_control` for Claude/Gemini-family models), OpenAI, DeepSeek, OpenAI-compatible endpoints, vLLM and Ollama. Anthropic Direct (Messages API) and Google Gemini native protocols are cataloged with capabilities/restrictions but marked `cataloged-unavailable`; they are rejected by create/test rather than simulated. Official OpenCode docs were inspected for Go/Console endpoints, session headers, model endpoint and plan limits; OpenRouter caching/routing docs were inspected from its public docs repository.
- Provider compatibility, pricing and restrictions are declared in `packages/core/src/providers.ts` (`PROVIDER_MATRIX_VERSION = 2026-12-15`). No subscription OAuth/cookie copying or undocumented endpoints are implemented. Subscription OAuth is explicitly out of scope for this server-hosted gateway.
- Inference policy on `User.inferencePolicy`: `SHARED_ONLY` (default), `PERSONAL_ONLY`, `LOCAL_ONLY`, `EXPLICIT_FALLBACK`. The Agent LLM proxy resolves candidates according to this policy: `SHARED_ONLY` uses default shared ProviderConnection or the existing Workspace LLM/env configuration; `PERSONAL_ONLY`/`LOCAL_ONLY` never fall back; `EXPLICIT_FALLBACK` may try personal then shared and logs the fallback. Failure with no fallback allowed returns a visible provider failure; no silent paid fallback.
- Existing Workspace `/settings/llm` (`LlmConfig`) and env fallback remain the shared default/fallback for non-Agent LLM features and for the Agent until a shared ProviderConnection is marked default; provider connections are the canonical multi-provider/personal layer. This migration boundary is explicit in the provider report.

## 26. Provider-native prompt caching, usage and cost accounting

- The Agent LLM proxy keeps the conversation message array intact (no history removal; prefix semantics unchanged) and adds only provider-appropriate cache/routing hints: OpenRouter `session_id` + `x-session-id` (+ top-level ephemeral cache_control for Claude/Gemini-family model ids), OpenCode `x-opencode-session` + identifying User-Agent, OpenAI `prompt_cache_key`, and `stream_options.include_usage` for streaming on providers that support it. Session keys are opaque hashes of conversation/run seed, not user identifiers.
- Both streaming and non-streaming responses capture actual provider usage. Streaming SSE is tee'd and the final usage frame is parsed on flush; tokens are never inferred from prompt length. Cache sentinel absence leaves cached/creation counts NULL and `cacheAvailable=false`.
- `LlmUsageRecord` stores workspace/user/agent/run/conversation/connection ids, provider, model, provider request id, streaming flag, input/normal/cached/cache-creation/output/reasoning/total tokens, duration, provider-reported or estimated cost fields, cost source (`PROVIDER`/`ESTIMATE`/`UNAVAILABLE`), pricing version, cache availability and bounded raw usage. `AgentRun.usage` is also updated when available.
- `packages/core/src/llm-pricing.ts` (`PRICING_VERSION = 2026-12-15.1`) contains explicit USD per-million pricing entries for tested/known models, including cache-read and cache-write rates where published. Provider-reported numeric cost wins; otherwise the table yields an ESTIMATE; unknown models yield UNAVAILABLE/null cost rather than a guess. Baseline cost without caching and savings/cost delta can be negative when cache writes cost more than baseline input; local inference is zero-cost without fabricated savings.
- `/settings/usage` and `/api/usage`, `/api/w/[workspaceId]/usage` show Today/7d/30d/90d/All ranges, input/normal/cached/cache-write/output tokens, cache hit ratio, actual/baseline cost, savings, cost source counts, breakdowns by model/provider/agent/conversation/user (Workspace view OWNER/ADMIN only) and recent requests. Personal usage is scoped to the viewer; workspace-wide detail is role-gated.
- Admin AI operations (`/admin/providers`) shows provider matrix support status, connection metadata only (never credentials or conversation content) and aggregate 30-day usage/cache/cost.

## 27. Website research nodes and integrated research browser

- Canonical workspace-scoped resources: `WebsiteResource` (one row per normalized URL in a Workspace), immutable `WebsiteSnapshot` versions, user-owned `WebsiteAnnotation` (PERSONAL default or WORKSPACE visibility) and per-user `WebsiteReadingState`. `WEBSITE` is a first-class `JourneyEntityType`, included in Journey candidates, target loading/authorization, layout/UI maps, Inspector, and per-node ReadingReport templates (Reports reuse the canonical ReadingReport model).
- URL normalization (`packages/core/src/websites.ts`) upgrades public HTTP to HTTPS, removes fragments/tracking parameters, sorts query parameters, strips trailing path slashes, classifies resource type and rejects unsafe schemes/credentials. Loopback HTTP is retained only for local development.
- Fetching uses the existing `safeFetchUrl` SSRF boundary (DNS/IP blocklists, pinning, per-hop redirect validation), HTTPS, redirects limited, 1.5MB body cap, 160k extracted text cap, uncompressed bodies only, a 25s deadline, and an explicit content-type allowlist (HTML/XHTML/text). Response headers detect `X-Frame-Options` / CSP `frame-ancestors` and record `EMBED_BLOCKED`. 401/402/403 record ACCESS_RESTRICTED; other failures record HTTP/extraction error codes.
- Extraction is non-executing HTML-to-text plus metadata/link extraction (title, description, author, published date, language, site name, hashed content, links). No JavaScript execution, no login/paywall bypass, no cookie/session reuse, no arbitrary browser automation. The UI always renders an extracted reading snapshot rather than an empty iframe and explains embedding/auth/PDF/content-type failure truthfully with retry and source link.
- `/w/[workspaceId]/websites` supports adding/searching canonical resources; `/w/[workspaceId]/websites/[websiteId]` is the integrated browser shell with address bar, tab strip of Workspace websites, Back/Forward, Reload snapshot, canonical URL reuse, reading progress persistence, text-selection/manual quote annotations with ownership/visibility and delete-for-owner, source metadata, snapshot version and extracted-link navigation. Archived workspaces are read-only.
- Website pages are not added to PDF Document Intelligence/Qdrant or Agent browser toolsets in this milestone; the existing M10 external research tools remain separate and consent-gated.

## 28. Platform data model and migration

- Additive migration `20261215112030_product_milestone_platform_providers_websites`: new enums (`PlatformRole`, `InferencePolicy`, `ProviderKind`, `ProviderConnectionOwnerType`, `ProviderConnectionStatus`, `EmailDeliveryKind`, `EmailDeliveryStatus`, `WebsiteResourceType`, `WebsiteExtractionStatus`, `WebsiteAccessStatus`), new enum values (`JourneyEntityType.WEBSITE`, platform/provider/website audit actions), new `User` fields, and models `EmailVerificationToken`, `EmailDelivery`, `ProviderConnection`, `LlmUsageRecord`, `WebsiteResource`, `WebsiteSnapshot`, `WebsiteAnnotation`, `WebsiteReadingState`.
- `User.emailVerifiedAt` defaults to current timestamp for existing/direct-fixture accounts; open signup explicitly sets NULL. This additive default prevents existing self-hosted installations and test fixtures from being locked out.
- Audit append-only triggers are unchanged; new audit rows remain append-only.

## 29. Document Reader parity and PDF.js boundary

- The original Paper Review project source was not present in the repository, worktrees, history, tags or bundles. The feature-parity audit therefore compares the current reader surfaces against each other and documents this historical limitation rather than inventing a recovered matrix.
- Read-only preview reader (`PdfReader` behind a client-only dynamic boundary `PdfReaderClient`) now evaluates PDF.js only in the browser, removing the server bundle eval warning, and restores preview study affordances: embedded outline navigation, page-number jump, document search with match counter, toolbar zoom/fit controls and keyboard zoom/fit shortcuts.
- Annotating Library reader retains text-highlight and area annotations, label/comment capture, area screenshots, outline jump, page jumps, zoom/fit persistence, annotation polling/deep links, comments/chat tabs and existing Document Intelligence separation. It does not yet have thumbnails, note/stamp/ink/shape tools, annotation geometry editing or in-viewer full-text search.
- Document Intelligence remains the backend extraction/chunk/embedding pipeline; the Reader only renders and studies documents.

## 30. Create Workstation, localization, responsive and cross-platform validation

- Create Workspace UX is covered by `/onboarding` (zero-workspace) and `/workspaces/new` (in-shell) with verified-account gating, owner/membership initial state, anti-abuse limits, post-creation navigation to the new Workspace's Journey, and conceptual copy distinguishing Workspace/Journey/Project.
- New namespaces `auth` additions, `profile`, `providers`, `usage`, `websites`, `admin` and new keys in `onboarding`, `pdf`, `workspace`, `settingsNav`, `nav`, `journeyEntityType`, inspector fields/eyebrows are translated in all six languages (en, zh, fa, ar, fr, de). New pages were rendered in all six locales with zero raw message keys and no document overflow; fa/ar render RTL. Legacy partial namespaces in fa/ar/fr/de continue to use the documented English fallback.
- Responsive validation covers 9 routes × 9 required viewports (1920×1080, 1600×900, 1440×900, 1366×768, 1280×800, 1024×768, 768×1024, 390×844, 360×800): 117/117 pass, no document-level horizontal overflow. Cards/forms/grids use min-w-0 with wrapping controls on phone.
- Evidence: `docs/audits/screenshots/milestone-3/` (new surfaces, six locales, desktop/tablet/mobile, PDF reader) and `docs/audits/validation/milestone-3/` (responsive, localization, accessibility smoke, console errors).
- Browser/platform validation in this environment is Chromium on Linux with SwiftShader; Firefox and WebKit, macOS/Windows browsers and physical mobile/tablet devices remain unverified and are documented as limitations.

## 31. Completion milestone — email, providers, websites and Agent tools

### Email delivery and verification hardening
- Adapter boundary extended with `EMAIL_PROVIDER=smtp` (`SMTP_HOST/PORT/SECURE/USER/PASSWORD`, STARTTLS or implicit TLS, AUTH PLAIN/LOGIN, loopback-only `SMTP_ALLOW_INSECURE` rejected outside test loopback). Bounded 2-attempt retry for transient failures in `sendTrackedEmail`; a single `EmailDelivery` row records the final honest outcome.
- `POST /api/webhooks/resend` verifies Svix HMAC-SHA256 signature + timestamp (±5 min, timing-safe), updates `EmailDelivery` by provider message id (+ optional recipient) for delivered/bounced/complained/failed, ignores delayed/unknown events, never logs bodies/tokens. `DELIVERED`/`BOUNCED` are only set by verified webhooks; `SENT` still means provider accepted/local capture wrote.
- Configuration/deliverability, SPF/DKIM/DMARC and external delivery validation limitations are documented in `docs/audits/RESEARCHFLOW-EMAIL-PRODUCTION-READINESS.md`.

### Provider adapters and caching semantics
- Native `ANTHROPIC` Messages adapter and `GEMINI` generateContent adapter in `lib/providers/adapters.ts`: official API-key auth, model discovery parsing, request conversion (system/tools/tool calls/results/structured content), non-stream response conversion to OpenAI shape, SSE translation to OpenAI chunks, raw usage capture. Catalog marks both executable; subscription OAuth/cookie reuse remains unsupported.
- LLM proxy preserves full tool conversation fields (`tool_calls`, `tool_call_id`, `name`, structured content) in `parseChatBody`; provider-specific request shaping adds only additive caching/routing hints (Anthropic explicit cache_control breakpoints; Gemini implicit; OpenAI prompt_cache_key; OpenRouter session/cache; OpenCode session/UA; streaming usage opt-in).
- Usage normalization handles Gemini `usageMetadata` fields and Anthropic separate cache tokens; cost accounting remains provider-reported > estimate > unavailable; local cost zero. Real paid cache validation remains a credential-dependent follow-up.

### Website synchronization and sessions
- `WebsiteChangeStatus` classifies INITIAL/UNCHANGED/METADATA_ONLY/CONTENT_CHANGED/UNAVAILABLE/ACCESS_RESTRICTED/EXTRACTION_FAILED. Refresh uses conditional ETag/Last-Modified headers but content-first comparison; 304 becomes an UNCHANGED immutable snapshot; failures append failed history without replacing readable current content.
- DB lease (`refreshLeaseUntil`) prevents concurrent refresh (409 REFRESH_IN_PROGRESS). Refresh always appends immutable snapshot versions with `changeStatus`, `comparedToVersion`, `etag`, `lastModified`, `accessStatus`; failure attempts do not advance `currentVersion`.
- `ReadingReport.subjectSnapshotId` binds WEBSITE reports to immutable snapshots (auto-bound to current readable snapshot at creation when omitted, validated if supplied); existing reports/annotations keep their snapshot references across refreshes. Detail supports historical snapshot selection and lists reports with snapshot version; compare API/UI provides bounded paragraph LCS diff, metadata diff and honest unavailable text comparison.
- Browser **Reload view** only re-fetches displayed snapshot detail; **Refresh snapshot** captures a new version. UI shows last-checked/change status, historical banner + return to current, snapshot history, compare panel, annotation snapshot target/labels, report snapshot bindings.
- `WebsiteAccessSession` stores an explicitly user-supplied Cookie or Authorization header per `(workspace,user,website host)`, AES-256-GCM encrypted + origin-bound, masked hint only, status UNTESTED/WORKING/REJECTED, save/revoke endpoints/UI; header sent only to exact host and stripped cross-origin by safeFetchUrl; never returned after save.
- Optional JS capture (`WEBSITE_BROWSER_RENDERING=off|auto|require`, `WEBSITE_BROWSER_EXECUTABLE_PATH`) uses isolated ephemeral headless Chromium via `playwright-core`; every page request is intercepted and fetched through `safeFetchUrl`, non-GET/non-http blocked, downloads/service workers/WebSockets blocked, private/loopback only when canonical URL itself is loopback, extractor label `researchflow-website-browser`. The top-level document still sends previous-snapshot `If-None-Match`/`If-Modified-Since`, maps 304 to the unchanged-snapshot path, and preserves response ETag/Last-Modified, Content-Language and X-Frame-Options/CSP `frame-ancestors` embed-blocked detection, so synchronization/embed semantics are identical in static and browser-rendered capture.

### Agent website tools
- New tools registered in canonical catalog/policy: `research.list_websites`, `research.read_website`, `research.search_website`, `research.compare_website_versions` (READ), `research.refresh_website_snapshot`, `research.annotate_website` (LOW_RISK AUTO), plus `research.create_report_draft` optional websiteId/websiteSnapshotVersion binding.
- Website content/metadata wrapped in untrusted-data delimiters with marker redaction and explicit prompt-injection notice; secret-shaped search queries rejected; outputs bounded; exact snapshot provenance returned; personal annotations only; workspace isolation verified by DB-backed handler test.

## 32. Completion milestone — PDF Reader, localization and QA

- Annotating PDF reader gained page jump/labels, in-document search panel (Ctrl/Cmd+F, count, next/prev, result jump), lazy page thumbnails with jump, fit-whole-page (`0`), fit-width (`F`), zoom (`+`/`-`), last-page localStorage restoration (URL citation page precedence), Download PDF link, accessible labels/aria-current; preview reader added fit-page (`0`) alongside existing outline/search/page jump. Existing annotation, area capture, highlight, comment, chat, tasks/reports integration and Document Intelligence separation retained.
- PDF proxy catches `SafeFetchError` → generic 502 without source URL; production SSRF/HTTPS policy unchanged. Reader UI specs use explicit test-only Playwright same-origin fixture interception; E2E asserts insecure local PDF destination remains rejected 502. `preview-pdf`, `pdf-zoom`, `pdf-reader-completion` pass.
- All six locale catalogs (`en`, `zh`, `fa`, `ar`, `fr`, `de`) are complete at 2,553 keys each; ICU parser validation over 15,318 values has zero errors; `messages.test.ts` enforces full parity/placeholders; rendered six-locale smoke over 10 routes (60 checks) shows correct lang/dir, no raw keys, no overflow, translated H1; fa/ar RTL.
- axe-core WCAG 2.0/2.1/2.2 A/AA audit over 23 routes (including 4 Persian RTL) found/fixed 5 issues (Avatar solid pastel contrast, Journey muted text, label-in-name on library remove + journey path buttons) and re-ran with 0 violations. Responsive matrix 34 routes × 9 viewports = 306/306 pass after fixing legacy settings pages (`min-w-0`, wrapping/full-width controls, members layout moved to xl); zoom emulation 10 routes × 4 levels = 40/40 pass. Firefox 9-route smoke passed; WebKit launch blocked by host missing `libavif13`; hardware GPU browser performance unverified (software SwiftShader only).
- Documentation and evidence live under `docs/audits/` and `docs/audits/{screenshots,validation}/milestone-4/`. Integration is documented in `RESEARCHFLOW-INTEGRATION-READINESS.md`: all committed feature branches are linear ancestors of `feat/platform-product-milestone`; next milestone can merge that branch into a consolidation branch and run the full post-merge verification sequence; do not merge into `main` in this milestone.


## 33. Final product completion and release integration

- Workspace management is exposed at `/w/[workspaceId]/settings` for all active members (owner-only rename, archive/restore, typed-confirmation soft delete; archived notice; read-only for non-owners). Workspace switcher/profile link to this canonical surface.
- Members settings renders one localized SSR-hydrated list: owner-only role/removal controls, admin/owner invitation revocation, explicit self-name/email deduplication; invitation creation remains the existing audited flow.
- Research Journey supports create/switch, creator/owner-admin rename/describe/archive/restore, path rename/color edit/archive/restore, personal/shared layout undo/redo/reset and node report lifecycle without leaving the Persian carpet experience.
- Website research supports snapshot-bound human report creation (`subjectType=WEBSITE`, immutable `subjectSnapshotId`) and report Markdown copy/download; Reports lists link website-bound reports to their canonical source. Agent `research.create_report_draft` and `research.create_note` bind websites/snapshots through the gateway, and the Hermes plugin (v1.4.0, 36 tools) registers all six website tools.
- Admin Console has single page-level H1s, invitation resend (fresh token/revocation of old link), account session revocation without suspension (audited `USER_SESSIONS_REVOKED`), workspace detail with memberships/counts/audit and email health check; all admin actions remain server-authorized.
- Shared metadata title/description, root error/not-found, no-access and activity/project error boundaries, usage tables and Agent website tool labels are localized in en/zh/fa/ar/fr/de; six catalogs remain key/placeholder-identical.
- Library filter dropdown supports Enter/Space selection; deliverable drafts reset synchronously on task switch; root document metadata uses ResearchFlow branding localized to the active locale.
- Validation evidence for this completion milestone lives in `docs/audits/validation/milestone-5/`, `docs/audits/validation/agent-hermes-*.json`, `docs/audits/screenshots/milestone-5/`, and the final reports under `docs/audits/`.
