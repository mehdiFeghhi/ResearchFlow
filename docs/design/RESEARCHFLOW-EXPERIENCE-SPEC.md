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
