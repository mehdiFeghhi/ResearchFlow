# ResearchFlow — M2 Visual Design Contract

**Status:** `M2-0 COMPLETE — AUTHORITATIVE DESIGN AND ACCEPTANCE CONTRACT`
**Date:** 2026-12-17
**Baseline:** `ca744d6cd94f05485209dfc251ceb0e99aca2f03` (M1 baseline `8eba83571cc8d1f8638f15b381ab33190095e048`; validated application code `f94316aaa232cdd917182b211509acb603f787a1`)
**Applies to:** M2-1 Galaxy redesign, M2-2 Journey elevated presentation, M2-3 product-wide visual consistency, M2-4 walkthrough replacement and final acceptance.
**Scope of this document:** design contract and acceptance criteria only. It authorizes no application-code, schema, dependency, or navigation change by itself. Each implementation milestone is delivered separately through a reviewed PR.

> This contract supersedes earlier visual proposals where they conflict with the current M1 architecture or this brief, including the stale `PROPOSED` product/UX documents preserved in `wip-m2`. It does not rewrite historical M1 evidence or existing media/walkthrough provenance.

## 1. Product visual thesis

ResearchFlow is a **Collaborative Research Workstation**, not a collection of dashboards and not a generic graph viewer. Its visual language must make three things immediately legible:

1. **Research is shared and canonical.** One paper, document, task, report, finding, topic, website, and Journey resource exists once. Exploration changes the view, not the underlying object.
2. **Research is spatial and human.** Galaxy is an interstellar field of classical scholarly documents; Research Journey is a living Persian carpet of individual researcher paths over shared resources. They are distinct experiences inside one coherent workstation.
3. **Visual craft serves research judgment.** Depth, ornament, light, and motion must improve orientation, relationship reading, and focused inspection. They must never obscure evidence, metadata, path ownership, or controls.

The product's visual identity is **"Illuminated Scholarly Atlas"**: a deep, calm midnight ground; warm ivory and antique gold scholarly materials; turquoise and lapis illumination; and a Persianate craft vocabulary rooted in Tabriz/Isfahan/Kashan carpets, illumination, tilework, muqarnas, and arabesque. It is not a generic sci-fi HUD, not a neon cyberpunk dashboard, and not a Western fantasy landscape.

## 2. Mandatory architectural invariants

These invariants are non-negotiable for every M2 milestone and every visual change.

| ID | Invariant | Implementation authority |
| --- | --- | --- |
| **INV-01** | **One canonical `Paper` model.** Galaxy nodes, Library resources, Journey paper nodes, reports, findings, and tasks reference the same canonical `Paper` record and its relationship/provenance data. | `packages/db/prisma/schema.prisma` (`Paper`, `PaperRelationship`, `PaperExternalIdentity`, `LibraryResource`); `apps/web/lib/galaxy/dto.ts`; `apps/web/lib/journey.ts` |
| **INV-02** | **Workspace-authoritative routing.** Workspace-scoped routes resolve the route `workspaceId`; no client-supplied query/body workspace id may override tenancy, and no arbitrary return URL is followed. | `/w/[workspaceId]/galaxy`, `/w/[workspaceId]/journey`; `getWorkspaceContext({ allowSessionDefault: false })`; `apps/web/lib/galaxy/navigation.ts` |
| **INV-03** | **One unified Galaxy implementation across entry points.** Library paper portals, Journey paper-node portals, direct entry, and the full Explorer all lead to the same canonical Galaxy neighborhood/Explorer implementation and visual grammar. The portal is an entry preview of that same data, not a second graph model. | `apps/web/components/galaxy/galaxy-portal.tsx`, `galaxy-explorer.tsx`, `galaxy-canvas.tsx`, `galaxy-fallback.tsx`; `/api/w/[workspaceId]/galaxy` |
| **INV-04** | **Multiple independent Journeys per Workspace.** A Workspace can contain multiple `Journey` containers, each with its own paths, layout scope, and archived state. Visual work must preserve switching, creation, editing, and archiving. | `Journey`, `JourneyPath.journeyId`, `JourneyNodeLayout`; `JourneyScopeSelector`; `listJourneySnapshot` |
| **INV-05** | **Shared canonical research resources.** A resource appears once as a node keyed by `(entityType, entityId)`; multiple paths reference it through participant membership. Shared nodes expose one attachment/port per participating path. | `buildJourneyModel` in `apps/web/components/journey/journey-model.ts`; `sharedPortAngle`, `nodePortPosition` in `journey-atlas.tsx` |
| **INV-06** | **No duplicate domain models.** Do not add parallel Paper, Task, Document, Report, Finding, Journey, or relationship models, nor a second navigation architecture, for visual convenience. | Schema and service boundaries above |
| **INV-07** | **Six supported UI locales with complete catalogs:** `en` (English), `zh` (Simplified Chinese), `fa` (Persian), `ar` (Arabic), `fr` (French), `de` (German). New or changed strings must be added to all six catalogs with key/placeholder parity. | `apps/web/i18n/config.ts`; `apps/web/messages/*.json`; `apps/web/messages.test.ts` |
| **INV-08** | **RTL/LTR correctness.** Persian (`fa`) and Arabic (`ar`) render `dir="rtl"`; English, Chinese, French, and German render `dir="ltr"`. Layout uses logical properties and mirrored directional glyphs only, never mirrored whole controls or inverted spatial meaning. | `apps/web/app/layout.tsx`; `isRtlLocale`; `globals.css` `[dir="rtl"] .rf-directional` |
| **INV-09** | **No unintended release actions.** M2 does not create a `v0.1.0` tag, software release, or public deployment. Historical M1 reports and the `docs-walkthrough-2026-12` asset remain historical until explicitly replaced and verified in M2-4. | Repository release process; `docs/media/README.md` |

## 3. Shared visual system

### 3.1 Visual principles across every surface

1. **One workstation, one grammar.** The shell, Galaxy, Journey, Library, Document Intelligence, Agent, tasks, resources, reports, and deliverables consume one semantic token set and share typography, spacing, panel radii, focus treatment, and state language.
2. **Calm density over decoration.** Backgrounds stay quiet; information hierarchy comes from spacing, type scale, borders, elevation, and restrained illumination. Accent light is an event, not a fill.
3. **Two spatial metaphors, one product.** Galaxy uses classical scholarly documents in deep interstellar space. Journey uses an elevated living Persian carpet with researcher paths. Neither may collapse into the other or into a generic graph/dashboard.
4. **Color is never the only signal.** Status, relationship type, shared-resource membership, and path ownership each have a distinct semantic channel plus a non-color cue (label, icon/glyph, dash, stitch pattern, shape, or text).
5. **Motion is orientation, not spectacle.** Motion clarifies camera travel, state changes, and spatial continuity. There is no auto-rotating scene, no continuous camera drift, no flashing, and no motion required to understand data.
6. **Every immersive state has a semantic exit.** Loading, empty, error, WebGL failure, reduced-motion, keyboard, screen-reader, and 2D views must remain usable.

### 3.2 Target token roles

Existing "Midnight Atlas" tokens remain the baseline. M2 extends them; it does not fork a second UI token system.

| Role | Target value / source | Usage rule |
| --- | --- | --- |
| Page ground | `canvas #070c15`; deepest space `#040812` | Structural background only; not used for body text. |
| Inset / raised surface | `surface #0c1524`, `raised #101b2e`, `raised-hover #16243b` | Panels, cards, form controls, overlays. |
| Primary / secondary ink | `ink #eef4fb`, `ivory #f6f0e2`, `muted #9aabc4` | Normal text must meet 4.5:1 against its actual surface; large display text 3:1 minimum. |
| UI illumination | `accent #5eead4`, `accent-strong #2dd4bf`, `lapis #60a5fa` | Focus, active controls, spatial highlights; never a full-page wash. |
| Scholarly material | Parchment `#e7dcc0`, aged leaf `#d8c8a4`, ink-brown `#2a2520`, book cloth `#24344a`, antique gold `#b8955a` | Galaxy paper bodies, Journey carpet/ornament, editorial accents; gold is craft/illumination, not a status color. |
| Status | Existing `success #86efac`, `warning #fcd34d`, `danger #fda4af`, plus `lapis`/`accent` | Always paired with text/icon/pattern; never the sole status indicator. |
| Relationship semantics (Galaxy) | Existing `RELATIONSHIP_STYLE` color + dash + glyph + legend label for all eight types | Preserve type semantics and evidence explanation; do not apply these hues as Journey path-ownership keys. |
| Path ownership (Journey) | Existing `PATH_COLORS` keys: `indigo #8ea8ff`, `teal #42d6c8`, `rose #f29bb0`, `amber #e9bf7e`, `violet #c3a6f5`, `cyan #80d7f0`, `olive #9fd3a8`, `slate #a9b6c9` | Color encodes researcher/path ownership only, never resource type. Render as coordinated translucent glass/silk with stitch pattern, swatch, owner name, and shared-resource ports. |
| Focus | 2 px accent outline with 2 px offset, or equivalent high-contrast ring | Visible on keyboard focus in every theme/surface; never suppressed. |

**Translucency rules for path ownership:** thread/ribbon opacity stays in a readable range (roughly 0.72–0.94 at overview; active/focused path may rise, inactive paths dim to no lower than ~0.25 while remaining identifiable); swatches and node halos use translucent fills with dark underlays so color never relies on contrast against busy ornament alone. Adjacent paths must differ in hue plus stitch/pattern or label.

### 3.3 Typography

- **UI:** existing Inter/Vazirmatn/Tahoma/CJK fallback stack in `globals.css` and `tailwind.config.ts`; no external font dependency.
- **Classical document identity (Galaxy):** existing `serif` stack (`Georgia`, `Iowan Old Style`, `Times New Roman`) for paper title-page typography, bibliographic lines, and document-like labels. Titles may be truncated in the 3D field, but the focal/selected paper title and inspector title must be complete and readable.
- **Sizes:** essential metadata and controls in redesigned M2 surfaces should not fall below 11 px at desktop; mobile primary metadata should be at least 12 px. 3D label textures must render legibly at 1440×900 at 1× device scale (and remain readable at 390×844 mobile where shown). No raw translation keys, placeholder braces, or clipped essential titles.
- **Hierarchy:** one clear page/section title per surface; eyebrow labels uppercase/tracked; body copy uses comfortable line-height; numeric data uses tabular numerals.

### 3.4 Spacing, shape, elevation, motion

- Reuse existing radius scale (`md 6px`, `DEFAULT 8px`, `lg 12px`, `xl 16px`) and shadow roles (`card`, `raised`, `overlay`, `focus`). Floating chrome uses `.rf-glass` selectively; do not glass every panel.
- Layout uses 4/8 px rhythm, logical inline/block properties (`ms-*`, `me-*`, `start-*`, `end-*`), and responsive breakpoints already in use (`sm 640`, `md 768`, `lg 1024`, `xl 1280`).
- Motion durations: hover/press 120–220 ms; panel/overlay 200–320 ms; guided camera transitions 600–1100 ms with cubic ease-out; reduced-motion camera changes land immediately (or ≤150 ms without travel). No motion may block input; latest camera command wins.

## 4. Galaxy — Classical Scholarly Universe

### 4.1 Core concept

Galaxy is an immersive three-dimensional scientific exploration environment in which **scientific papers have recognizable physical and scholarly identities as classical documents existing within deep interstellar space**. It is not a conventional node graph with decorative space effects, and it is not a grid of dashboard cards.

### 4.2 Mandatory visual and interaction requirements

1. **Paper physicality — no spheres, planets, moons, glowing balls, generic nodes, or ordinary rectangular cards.**
   - Each canonical Paper is rendered as a multi-part classical scholarly document/folio artifact: visible page block thickness/layered leaf edges, cover board or folio binding, spine/ribbon detail, and a title/leaf surface with typographic content. A flat plane with a title label is insufficient.
   - Focal and selected papers must read as documents from overview distance through focused inspection. At focus, the paper opens/unfurls or turns toward the reader to present a legible title leaf (title, authors, year/venue) while retaining document depth and edge lighting.
   - No `SphereGeometry`/`IcosahedronGeometry`/planet-like proxy may represent a Paper in the Three.js scene, 2D fallback, or Galaxy Portal. Decorative celestial spheres that could be mistaken for papers are prohibited.
2. **Classical celestial environment.**
   - Deep interstellar space with meaningful depth bands: near dust/foreground particles, midground paper field, far star layers, and distant atmospheric/nebular gradients; faint engraved celestial-atlas/astrolabe geometry may anchor the classical-scholarly identity.
   - Warm key light, cool rim/fill, soft ambient illumination, restrained glows at paper edges; no neon HUD grids, generic sci-fi wireframes, or overexposed bloom.
   - Atmospheric perspective and fog separate foreground/midground/background without washing out labels or relationship lines.
3. **Spatial layout and depth.**
   - Preserve deterministic layout (`computeGalaxyLayout` contract): focal paper at the origin, direct neighbors in relation-aware sectors, deeper nodes on outer shells; positions depend on canonical graph data, never render order/randomness.
   - Depth must communicate structure (focal/direct/multi-hop and citation direction) rather than arbitrary scatter. Spatial reflows on focus/selection are intentional and smooth; no random camera jumps.
4. **Relationship legibility and provenance.**
   - Preserve all eight relationship types and their explainability/evidence/provenance in the inspector. Use color + dash + glyph/legend label + direction arrow for `CITES`.
   - Lines attach to paper edges/ports, not through title leaves. Selection/focus highlights incident relationships and dims non-incident ones; the default view must not become an unreadable hairball. Relationship labels/legend remain readable in RTL and all locales.
5. **Overview ↔ focused exploration as one continuous universe.**
   - Overview shows the focal paper and a substantial neighborhood (at least 10 papers in the dense QA fixture) across foreground/midground/background, with focal and nearby papers clearly readable.
   - Selecting/focusing a paper eases camera position and target coherently (600–900 ms), keeping contextual neighbors visible rather than isolating a single object in a void. Reset returns to the establishing overview; camera history/zoom/back behavior remains intact.
   - Reduced motion performs the same state change without animated travel.
6. **Focused inspection and contextual awareness.**
   - Preserve inspector data and actions (metadata, abstract, provenance/identities, explained relationships, center, explore from, expand, save/open reader, close) and the ability to return to the previous Library/Journey/Paper context.
   - The selected paper's title/leaf and inspector stay in sync; hover/selection state is visible without relying on color alone; closing inspection returns to the overview context.
7. **Unified Galaxy across entry points.**
   - Library paper page portal, Journey paper-node portal, direct `/galaxy` entry, and full Explorer share one canonical visual vocabulary: the same paper motif, relationship grammar, typography, loading/error/empty states, and accessible alternatives. The Portal is a compact preview, not a separate aesthetic.
   - The 2D SVG fallback uses the same classical-paper document glyphs and relationship styling, not glowing dots/spheres.
8. **Loading, empty, error, fallback.**
   - Loading, empty (direct entry without a focal paper), error/retry, and WebGL-unavailable states are localized, visibly styled within the Galaxy universe, announced (`role="status"`/`role="alert"`), and never blank.
9. **Responsive, localization, accessibility, performance.**
   - Desktop 1440×900 and mobile 390×844 both preserve stage, controls, panels, and context. Persian RTL mirrors layout correctly.
   - Keyboard `/`, `f`, `r`, `+/-`, Escape, list selection, search, filters, and inspector actions remain functional; canvas content has semantic list/2D alternatives.
   - Three.js resources are shared/instanced where possible and fully disposed on unmount; rendering pauses when hidden/offscreen; software-renderer/quality tiers reduce cost.

### 4.3 Galaxy observable acceptance criteria

| ID | Observable criterion |
| --- | --- |
| **GAL-01** | At 1440×900 overview and focused states, papers visibly read as layered classical documents with page block/cover/spine/title typography; no paper is rendered as a sphere, planet, glowing ball, generic graph node, or flat dashboard card. The focal paper silhouette is at least ~64 px tall at overview; direct neighbors are at least ~32 px tall. |
| **GAL-02** | At least three depth layers (foreground dust/near papers, midground papers/edges, far stars/nebula) are visually distinguishable; papers are distributed across depth; atmosphere/fog does not obscure selected/focal titles. |
| **GAL-03** | Layout is deterministic across reloads for the same graph; focal is at origin; direct neighbors are relation-sector grouped; deeper papers occupy outer shells. |
| **GAL-04** | All eight relationship types retain distinct color+dash+glyph/legend/label semantics; `CITES` direction is visible; selection highlights incident edges and dims non-incident edges; evidence and provenance remain visible in the inspector. |
| **GAL-05** | Overview→focus transition is continuous (600–900 ms), keeps at least two contextual neighbors visible at 1440×900, and reset/back/zoom work; reduced motion changes state without travel. |
| **GAL-06** | Focal/selected paper title leaf and inspector title stay complete and synchronized; closing inspector returns to overview; hover/selection is not color-only. |
| **GAL-07** | Portal and 2D SVG fallback use the same classical document motif and relationship vocabulary as the 3D scene; Library→Galaxy, Journey→Galaxy, direct entry, and return context behavior remain intact. |
| **GAL-08** | Loading, empty, error, and WebGL fallback states are localized, visible, accessible, and non-blank; 2D fallback exposes selectable papers and relationships. |
| **GAL-09** | Desktop, mobile, English LTR, and Persian RTL captures pass visual review with no horizontal overflow, clipped controls, or unreadable titles; all six locale catalogs retain key parity. |
| **GAL-10** | Keyboard, focus-visible, screen-reader node/list alternative, reduced-motion, and 2D fallback paths pass; WebGL failure does not remove essential Galaxy functionality. |
| **GAL-11** | Software-renderer baseline remains interactive and deterministic; balanced hardware GPU target is ≥30 FPS average over 5 s at 1440×900; repeated mount/unmount leaves no leaked WebGL contexts or undisposed scene resources. |

## 5. Research Journey — Living Persian Carpet

### 5.1 Core concept

Research Journey is a vast, living Persian research carpet: a woven spatial foundation carrying canonical research resources, multiple researchers' paths, shared resources, and collaborative activity. It combines research visualization, spatial exploration, and Persianate artistic identity. It is not a generic graph, fantasy map, city builder, or sci-fi terrain.

### 5.2 Required experience sequence

1. **Establishing view.** Initial landing presents a wide, elevated top-down/isometric view showing a substantial portion of the carpet, its woven structure, and multiple actual research nodes and paths. No immediate ground-level close-up and no abrupt camera jump.
2. **Guided approach.** Selecting an active path or node smoothly approaches the active path/focus while keeping surrounding path context visible. Camera position and target ease coherently; no teleport, whip, or motion that disorients.
3. **Focused inspection.** The selected canonical resource is readable in 3D with a detached label and clear selection treatment; the details/report panel exposes title, type, status, path ownership/participants, actions, and (for papers) the Galaxy portal.
4. **Coherent return.** Recenter/Home returns to the elevated establishing composition in one smooth move, preserving path visibility/filters and broader context. Escape/close clears selection without losing the carpet overview.
5. **Path following and collaboration.** Hovering/focusing a researcher path emphasizes its threads, nodes, and ownership; shared resources visibly expose one port per participating path; selecting a shared resource reveals every participating path and status.

### 5.3 Visual identity and craft requirements

- **Spatial foundation:** the Persian carpet itself is the world: woven warp/weft field, central Toranj/medallion, radial/regional fields, geometric borders, and continuing outer field fading to the horizon. Do not replace it with a platform, floating island, terrain, or rectangular frame.
- **Persianate vocabulary:** draw coherently from Tabriz, Isfahan, and Kashan carpet traditions; Persianate illumination/negargari; Islamic geometric compositions; architectural tilework; muqarnas; arabesque/eslimi/khataei; delicate ornamental borders; and ethereal, sophisticated lighting. The existing Tabriz/Isfahan/Kashan environment and Art Direction Studio remain the foundation to deepen, not a reason to restart from zero.
- **Craft hierarchy:** at least three layers must be visible at overview (woven field/weave relief, medallion/borders, illumination/atmospheric light); close approach reveals an additional micro-ornament/tilework/arabesque layer without popping. Existing generic glass-crystal crown/finial accents must be re-evaluated in M2-2 and restyled or replaced so they read as Persianate illumination/tilework/muqarnas craft rather than generic Western-fantasy crystals.
- **Lighting:** warm ivory/antique-gold key, cool lapis/turquoise fill and silk glow, soft atmospheric gradient; avoid harsh neon, crushed pure-black backgrounds, blown highlights, or generic CGI plastic. Research nodes/threads must remain readable above ornament via dark woven settings, restrained ornament contrast, and dark underlays.
- **Avoid:** generic sci-fi dashboards, generic Western fantasy aesthetics, harsh neon palettes, excessively dark environments, generic CGI appearance, and decorative detail that obscures research information.

### 5.4 Collaboration and semantic invariants

- **Multiple independent Journeys per Workspace:** the Journey selector must continue to show, switch, create, edit, and archive multiple Journey containers without mixing paths. Visual work must not assume a single Journey, single path, or single user.
- **Shared canonical resources:** one node per `(entityType, entityId)`; paths contribute participants and colored ports, never duplicate nodes. Shared nodes show participant colors/pattern cues and shared-ring treatment; selecting one lists all participating paths and their per-path statuses.
- **Path ownership color:** color represents the researcher/path owner, never resource type. Keep the eight coordinated translucent palette keys and their stitch patterns; always pair color with swatch/pattern/name/owner/status and port cues. More paths or similar hues must remain distinguishable without color.
- **Node families and status:** canonical entity families (TOPIC, PAPER, FINDING, REPORT, TASK, WEBSITE) keep distinct shapes/relief, and status (ACTIVE, PLANNED, COMPLETED, BLOCKED, ABANDONED) is readable by shape/label/relief plus color; archived targets remain inspectable and subdued.
- **Path rail, inspector, report, views, Manage:** preserve path visibility/focus, search/filter, layout scope (shared/personal), drag/nudge/undo/reset, node details/report, Galaxy portal, and Graph/Tree/Timeline/Outline/Manage views. Visual changes must not create parallel domain models or remove these workflows.

### 5.5 Journey observable acceptance criteria

| ID | Observable criterion |
| --- | --- |
| **JRN-01** | At 1440×900 initial load, the camera is elevated at least 45° above the horizon, shows ≥65% of active path nodes and ≥6 distinct canonical nodes (dense QA fixture), and shows the carpet as a woven spatial world rather than a flat backdrop or ground-level view. |
| **JRN-02** | At 390×844 mobile initial load, the carpet and ≥4 distinct nodes remain visible with no horizontal overflow; controls and path access remain usable. |
| **JRN-03** | Selecting a path/node eases camera position and target over 700–1100 ms, keeps surrounding path context visible, and never teleports; reduced motion applies the final framing without travel. |
| **JRN-04** | Focused selection shows a readable detached node label, selection ring/beam, path ownership cues, and details panel; Recenter/Home returns smoothly to the elevated establishing composition while preserving path visibility/filters. |
| **JRN-05** | Overview visibly includes woven field/relief, medallion/border structure, and illumination/atmosphere; close approach reveals additional micro-ornament/tilework/arabesque detail; generic glass-crystal/fantasy accents do not dominate the identity. |
| **JRN-06** | Four distinct researcher paths in the QA fixture are distinguishable by coordinated translucent color + stitch pattern + owner/name/status; shared canonical resources appear once and expose participating paths/ports; selecting a shared resource lists all participants. |
| **JRN-07** | Path color never encodes entity type; all six node families and node statuses remain distinguishable by shape/label/relief and non-color cues; archived targets remain inspectable. |
| **JRN-08** | Multiple Journey containers are visible/switchable without mixing paths; path rail, Manage, Graph/Tree/Timeline/Outline, report panel, and Galaxy portal continue to function with canonical data. |
| **JRN-09** | Loading skeleton, empty state, route error boundary, and WebGL-unavailable fallback are localized, visible, accessible, and non-blank; 2D views remain available when spatial rendering fails. |
| **JRN-10** | English LTR, Persian RTL, and mobile captures pass visual review with correct directionality, no overflow, and readable typography; all six locale catalogs retain key parity. |
| **JRN-11** | Keyboard, screen-reader node list, focus-visible, reduced-motion, and 2D alternatives cover all essential Journey actions; camera/selection is never canvas-only. |
| **JRN-12** | Quality tiers/LOD/disposal/visibility pausing remain intact; balanced hardware target is ≥30 FPS average over 5 s at 1440×900; repeated mount/unmount leaves no leaked WebGL contexts; software baseline remains interactive. |

## 6. Product-wide visual consistency

M2-3 must evaluate and align the shared visual system across the existing Workspace-authoritative surfaces without changing navigation architecture or duplicating domain models.

| Surface | Existing implementation anchors | Required M2 consistency |
| --- | --- | --- |
| Workstation shell / navigation | `app-shell.tsx`, `shell-frame.tsx`, `shell/inspector.tsx`, `shell/command-palette.tsx`, `workspace-switcher.tsx` | One rail/header/command/inspector system; same focus ring, panel/elevation tokens, type scale, state colors, RTL logical layout; Journey/Galaxy immersive mode remains part of the same workstation. |
| Library | `/library`, `library/page.tsx`, `library-search.tsx`, filters, resource pages | Scholarly typography hierarchy, paper metadata treatment, portal/entry styling consistent with Galaxy; filters/search/focus/empty states follow shared tokens; no duplicate Galaxy entry grammar. |
| Document Intelligence / evidence search | `/search`, `retrieval-search.tsx`, `/papers/[paperId]` reader, annotations | Evidence/provenance language and metadata hierarchy echo scholarly materials; readable dense data, consistent status/loading/error/empty states; no new retrieval/navigation model. |
| Agent | `/w/[workspaceId]/agent`, `components/agent/*` | Calm workstation chrome, clear disabled/enabled/approval/run states, readable evidence/activity hierarchy; disabled-by-default production posture unchanged. |
| Research resources / websites | `/w/[workspaceId]/websites*`, website components, Library resource pages | Shared card/panel/typography/focus/state system; source/provenance badges consistent with Library/Galaxy. |
| Tasks / assignments / activity | `/w/[workspaceId]/work/tasks`, `/tasks`, `research-task-panel.tsx`, `activity/*` | Shared status semantics (text/icon/color), density, panel controls, mobile behavior, RTL; no task/domain model changes. |
| Reports / deliverables | `/reports`, `research-outputs-panel.tsx`, `node-report-panel.tsx`, `activity/reports` | Scholarly document/report presentation aligned with paper typography; consistent status/visibility/provenance badges and reading width. |
| Galaxy / Journey | `/w/[workspaceId]/galaxy`, `/w/[workspaceId]/journey`, `/journey/art-direction` | Distinct spatial metaphors inside one token/type/focus/accessibility system; Galaxy classical-paper and Journey Persian-carpet identities never drift into separate apps. |

### 6.1 Product-wide acceptance criteria

| ID | Observable criterion |
| --- | --- |
| **UX-01** | New/redesigned UI consumes semantic tokens from `tailwind.config.ts`/`globals.css`; no unapproved raw color palette proliferation; focus, radius, elevation, and type scale match across shell and surfaces. |
| **UX-02** | Shell/navigation remains Workspace-authoritative; no duplicate nav or competing route architecture is introduced; active/current context is visible in LTR and RTL. |
| **UX-03** | Library, Document Intelligence, Agent, resources, tasks, and reports share readable scholarly hierarchy, consistent loading/empty/error/status patterns, and accessible controls; existing functional workflows do not regress. |
| **UX-04** | All six locales and RTL/LTR render without raw keys, clipped labels, or horizontal overflow on desktop and mobile; icon mirroring is limited to directional glyphs. |
| **UX-05** | Cross-surface continuity is demonstrable: Library→Galaxy→return, Journey→Galaxy→return, and contextual inspector behavior preserve context and visual language. |
| **UX-06** | Product-wide consistency review is evidence-backed (screenshots + automated tests), with no duplicate Paper/Task/Document/Report/Finding/Journey model introduced. |

## 7. Accessibility and performance acceptance criteria

### 7.1 Accessibility

| ID | Acceptance criterion |
| --- | --- |
| **A11Y-01** | All primary controls and spatial alternatives are keyboard reachable in a logical order; visible focus meets 2 px + 2 px offset or equivalent ≥3:1 contrast; focus is trapped only inside modal dialogs and restored on close. |
| **A11Y-02** | Canvas content is never the only access path: Galaxy exposes semantic paper list/search/filters/inspector and 2D SVG fallback; Journey exposes semantic node list, path rail, details/report, Manage, and Graph/Tree/Timeline/Outline views. |
| **A11Y-03** | `prefers-reduced-motion: reduce` disables ambient animation, pulsing, and camera travel; state changes land without animated motion; no essential information depends on motion. |
| **A11Y-04** | WebGL failure/context loss produces a visible localized fallback with retained controls and 2D alternatives; no uncaught page errors block the route. |
| **A11Y-05** | Text contrast ≥4.5:1 normal / ≥3:1 large; non-text UI/state boundaries ≥3:1; primary immersive controls ≥32×32 px desktop and ≥44×44 px touch/mobile (all controls ≥24×24 px WCAG 2.2 minimum); status/path/relationship meanings never rely on color alone. |
| **A11Y-06** | Loading, empty, error, saved, and status messages use localized `role="status"`/`role="alert"` semantics; dialog/inspector has accessible name, modal semantics where applicable, Escape close, and focus return. |
| **A11Y-07** | Screen-reader labels for 3D nodes/paths/relationships are meaningful and localized; no raw keys, unlabeled icon-only controls, or duplicate hidden interactive trees confuse assistive technology. |

### 7.2 Performance and rendering

| ID | Acceptance criterion |
| --- | --- |
| **PERF-01** | Quality tiers exist for low/balanced/high (Journey already has `auto`/`high`/`low`; Galaxy must detect software WebGL and cap DPR/particle counts). Balanced hardware target: ≥30 FPS average over 5 s at 1440×900, p95 frame ≤50 ms after scene ready. |
| **PERF-02** | Software/low tier remains interactive at ≥12 FPS average on the validation host; local production first interactive state within 4 s after route load for the fixture; mobile 390×844 remains usable with DPR cap. |
| **PERF-03** | Scenes use instancing/shared geometry/material/label atlases where possible; no per-node unbounded textures or post-processing chain without separate review. Galaxy initial 20-paper fixture target ≤150k triangles and ≤250 draw calls at balanced tier; Journey retains its instanced/LOD design. |
| **PERF-04** | Rendering pauses on hidden tabs and offscreen/non-visible Atlas (IntersectionObserver or equivalent); all geometries, materials, textures, controls, listeners, and WebGL contexts are disposed on unmount (`forceContextLoss` where appropriate). Ten repeated route mount/unmount cycles must not exhaust WebGL contexts or log resource errors. |
| **PERF-05** | Performance evidence distinguishes software WebGL (SwiftShader/llvmpipe) from hardware GPU. No hardware-GPU FPS claim is made without measurement on a real GPU. |

## 8. Acceptance and evidence matrix

Every acceptance row maps to the existing M2 roadmap sections in `docs/release/ROADMAP.md`. `M2-C0` is the new product-wide visual-consistency scope expansion required by the current M2 brief; M2-A/B/C/D commitments remain intact and are not silently redefined.

| Contract area | Roadmap section | Required evidence |
| --- | --- | --- |
| **M2-0** Visual design contract, QA harness, baseline | M2-0 (new preparation milestone) | This contract; `docs/product/M2-VISUAL-QA-WORKFLOW.md`; `docs/product/M2-1-GALAXY-REDESIGN-BRIEF.md`; `docs/reports/m2-visual-qa/baseline/` (25 captures + `manifest.json`); comparison tool validation. |
| **INV-01–INV-09** | M2-A, M2-B, M2-C0, M2-C, M2-D | Unit/DB/API tests, code review, E2E context-return tests, locale catalog parity tests, diff review confirming no schema/domain/navigation changes. |
| **VIS-01–VIS-06** shared tokens, typography, path/relationship channels, motion, RTL | M2-A, M2-B, M2-C0 | Token diff review, visual QA captures across desktop/mobile/fa RTL, focus/keyboard checks, screenshot review of all changed surfaces. |
| **GAL-01–GAL-11** | M2-A (implementation: M2-1) | `apps/web/tests/galaxy.spec.ts` (six scenarios + visual QA), `galaxy-explorer.test.tsx`, `galaxy-portal.test.tsx`, `lib/galaxy/*.test.ts`, M2 visual QA candidate captures compared to baseline, manual browser review, performance/disposal evidence. |
| **JRN-01–JRN-12** | M2-B (implementation: M2-2) | `apps/web/tests/journey.spec.ts`, `journey-positioning-report.spec.ts`, `journey-model.test.ts`, `lib/journey.db.test.ts`, M2 visual QA candidate captures, manual browser review, performance/disposal evidence. |
| **UX-01–UX-06** | M2-C0 (implementation: M2-3) | Product-wide screenshot/axe/responsive/locale evidence across shell, Library, Document Intelligence, Agent, resources, tasks, reports, deliverables; existing E2E/regression suites. |
| **A11Y-01–A11Y-07** | M2-A, M2-B, M2-C0, M2-D | axe-core scan, keyboard walkthrough, reduced-motion captures, fallback captures, semantic DOM tests, manual screen-reader limitation note. |
| **PERF-01–PERF-05** | M2-A, M2-B, M2-D | Harness FPS/DPR/canvas measurements, repeated mount/unmount context test, code disposal audit; hardware-GPU limitation recorded where unavailable. |
| **M2-C** full walkthrough re-record and publication | M2-C (implementation: M2-4) | New full video (1440×900 or higher, ≥30 FPS, H.264/AAC as applicable, English captions), updated screenshots/provenance, verified `docs-walkthrough-2026-12` asset replacement and old asset historical status. |
| **M2-D** regression and final acceptance | M2-D (implementation: M2-4) | Canonical automated suites, DB-gated/Playwright/build/security checks, manual browser visual acceptance, context-preservation/RTL/mobile/localization evidence, final M2 report with explicit verdict. |

## 9. Roadmap reconciliation and scope expansion

The current `docs/release/ROADMAP.md` lists M2-A (Galaxy), M2-B (Journey), M2-C (walkthrough re-record), and M2-D (regression/acceptance), with M2 planned/not started. The current M2 brief additionally requires:

- **M2-0 Visual Design Contract and QA Baseline** before implementation.
- **Product-wide visual consistency** across Workstation shell, Library, Document Intelligence, Agent, resources, tasks, reports, and deliverables.
- Explicit classical-paper 3D physicality, Persianate illumination/tilework/muqarnas/arabesque, ethereal lighting, coordinated translucent path-ownership colors, and six-locale/RTL/accessibility/performance evidence.

To avoid silently redefining M2-C/M2-D, the roadmap adds **M2-0** and **M2-C0 Product-wide visual consistency integration** while preserving the existing M2-A/B/C/D commitments:

| Implementation milestone | Roadmap scope |
| --- | --- |
| M2-0 | Visual design contract, reproducible QA baseline/harness, M2-1 handoff brief |
| M2-1 | M2-A Galaxy classical-paper 3D redesign |
| M2-2 | M2-B Journey elevated presentation and Persianate craft refinement |
| M2-3 | M2-C0 product-wide visual consistency integration (new scope expansion) |
| M2-4 | M2-C full walkthrough re-record/publication + M2-D final regression and acceptance |

M2-0 is recorded complete only after its deliverables and validation criteria pass; M2-1 through M2-4 remain planned until implemented and independently reviewed. No roadmap item may be marked complete based on build/test passes alone where browser visual acceptance is required.

## 10. Change control

- Any proposal to add a dependency (for example a React Three Fiber wrapper or motion/post-processing library), change Prisma schema/migrations, alter Workspace navigation/domain models, change Agent/Hermes runtime defaults, or change CI/security policy requires a separate reviewed proposal; it is not part of a visual milestone by default.
- Visual changes must preserve the canonical Playwright/unit/DB/Python/security gates. New tests should strengthen observable acceptance criteria, not weaken or skip existing essential coverage.
- Historical M1 reports and historical media/walkthrough assets are preserved; M2 updates their references/provenance only in the dedicated walkthrough/documentation milestone after visual acceptance.
