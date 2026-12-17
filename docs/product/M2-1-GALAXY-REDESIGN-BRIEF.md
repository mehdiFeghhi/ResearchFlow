# ResearchFlow — M2-1 Galaxy Redesign Implementation Brief

**Status:** `M2-0 HANDOFF — READY FOR M2-1 AFTER M2-0 ACCEPTANCE`
**Date:** 2026-12-17
**Baseline:** `ca744d6cd94f05485209dfc251ceb0e99aca2f03`
**Contract:** [`M2-VISUAL-DESIGN-CONTRACT.md`](./M2-VISUAL-DESIGN-CONTRACT.md)
**QA workflow/baseline:** [`M2-VISUAL-QA-WORKFLOW.md`](./M2-VISUAL-QA-WORKFLOW.md), [`docs/reports/m2-visual-qa/baseline/`](../reports/m2-visual-qa/baseline/)

This brief is derived from the actual M1 code on `main`, not from the stale `wip-m2` documents. M2-1 implements the **M2-A Galaxy redesign** only: it must not redesign Research Journey, change schema/dependencies/navigation architecture, or alter canonical data behavior.

## 1. Current architecture inventory

### 1.1 Galaxy component files

| File | Current role | M2-1 disposition |
| --- | --- | --- |
| `apps/web/components/galaxy/galaxy-canvas.tsx` | Direct Three.js scene: `PerspectiveCamera`, `OrbitControls`, starfield `Points`, two nebula sprites, per-paper `SphereGeometry` + additive glow sprite + canvas label sprite, curved relationship lines/arrows, raycast selection, focus/reset/restore/zoom camera commands, software renderer detection, disposal. | **Redesign.** Replace sphere/glow paper representation and starfield-only environment with classical-document 3D objects, classical celestial-atlas environment, new lighting/materials/labels/relationship rendering and smoother contextual camera choreography. Preserve picking/camera command contract and disposal rigor. |
| `apps/web/components/galaxy/galaxy-fallback.tsx` | 2D SVG fallback: star dots, projected nodes as circles, curved edges, pan/zoom/selection. | **Redesign visually.** Keep projection/pan/zoom/selection/keyboard behavior; use classical-paper document glyphs, relationship dash/arrow/legend semantics and classical-atlas atmosphere instead of circles/dots. |
| `apps/web/components/galaxy/galaxy-portal.tsx` | Compact circular SVG portal neighborhood preview; focal/neighbor hover/click inspection; enter/expand links; `PaperGalaxyPortal` derives origin/query context. | **Redesign visually while preserving behavior.** Keep same API fetch, origin/return context, selectors/test IDs and `aria` interactions; align motif/relationship grammar with full Galaxy; remove sphere/dot node representation. |
| `apps/web/components/galaxy/galaxy-explorer.tsx` | Full-screen Explorer shell/state: fetch/merge neighborhood, expand task polling, selection/focus, camera history/commands, keyboard shortcuts, filters/search/list, providers/saved drawers, mobile panel/inspector sheets, loading/empty/error/fallback notices, URL `paperId` sync. | **Preserve behavior/state contracts; redesign presentation.** Stage chrome, overlays, controls, panels, loading/empty/error treatments must match the new universe. Do not break test IDs, context return, search/filter/expand/save flows. |
| `apps/web/components/galaxy/galaxy-inspector.tsx` | Paper details: badges, title, authors, year/venue/citations/source, expand modes, center/explore/save/open reader, explained relationships/provenance, abstract, DOI/arXiv/identities/topics. | **Preserve all fields/actions; visual refinement allowed.** Ensure scholarly typography/hierarchy matches contract; do not drop provenance/relationship explanation or localization. |
| `apps/web/components/galaxy/galaxy-filters-panel.tsx` | Relationship-type checkboxes with color/dash sample, year range, author, venue, provider filters. | Preserve behavior; keep color+dash+label semantics aligned with new relationship rendering. |
| `apps/web/components/galaxy/galaxy-legend.tsx` | Compact legend of eight relationship styles (color + dash + label). | Preserve eight-type semantics; refine presentation as needed. |
| `apps/web/components/galaxy/galaxy-paper-list.tsx` | Accessible paper list with focal/selected/hover state and relationship color dot. | Preserve accessible list/selection; update visual language (document glyph/relationship cue rather than generic dot where appropriate) without breaking tests. |
| `apps/web/components/galaxy/galaxy-search-panel.tsx` | Graph/Library/scholarly search scopes, provider error display, resolve external result, focus/select callbacks. | Preserve behavior and accessibility; visual alignment only if needed. |
| `apps/web/components/galaxy/galaxy-saved-panel.tsx` | Saved exploration sessions list/create/delete. | Preserve behavior; visual alignment only if needed. |
| `apps/web/components/galaxy/galaxy-providers-panel.tsx` | Provider status/licensing/cache/credential settings and health check. | Preserve behavior/security; visual alignment only if needed. |
| `apps/web/components/galaxy/context-memory.tsx` | Library query/scroll session memory. | **Preserve unchanged.** |
| `apps/web/components/galaxy/session-state.ts` | Library query/scroll/portal-entry/Journey-return session storage helpers. | **Preserve unchanged.** |

### 1.2 Galaxy library, API and data contracts

**Client-safe model (`apps/web/lib/galaxy/model.ts`)**

- `GalaxyPosition`, `GalaxyCameraState`, `GalaxyCameraCommand` (`focus`/`reset`/`restore`/`zoom`), `GalaxyNodeFilters`.
- `ALL_RELATIONSHIP_TYPES` and `RELATIONSHIP_STYLE` (8 types: `CITES`, `RELATED`, `SEMANTIC_SIMILARITY`, `BIBLIOGRAPHIC_COUPLING`, `CO_CITATION`, `SHARED_AUTHOR`, `SHARED_TOPIC`, `SHARED_VENUE`; each has color, dash, labelKey, glyph).
- Deterministic `computeGalaxyLayout` (focal at origin; direct neighbors relation-aware sectors; outer shells by depth; deterministic hash-based angle/radius/elevation), `nodeRadius`, `mergeNeighborhood`, `defaultNodeFilters`, `nodeMatchesFilters`, `filterGalaxyGraph`, `explainRelationship`, `edgeTouchingPaper`, `formatSimilarityScore`.
- Keep layout deterministic and public behavior stable. New pure helpers for paper archetype/scale/label placement/camera framing are welcome; do not introduce a second layout model.

**DTOs (`apps/web/lib/galaxy/dto.ts`)**

- `GalaxyPaperDto`: canonical Paper identity/title/authors/year/venue/citationCount/source/identities/providers/topics/abstract/links/inLibrary. `GalaxyEdgeDto`: source/target/type/score/sourceProvider/derivationMethod/evidence/lastUpdatedAt. `GalaxyNeighborhoodDto`, search result/response DTOs, `GalaxyExplorationDto`, `GalaxyTaskSummaryDto`. **No DTO/schema change required for M2-1.**

**Navigation/context (`apps/web/lib/galaxy/navigation.ts`)**

- Allowlisted origins (`library`, `paper`, `journey`, `direct`), safe IDs, sanitized Library query keys, `buildGalaxyHref`, `parseGalaxyRouteState`, `resolveGalaxyReturnHref`, `buildPaperGalaxyOrigin`, `buildJourneyGalaxyOrigin`.
- Preserve origin/return behavior, URL `paperId` sync, Library scroll/query restoration and Journey return-state restoration.

**Server/services**

- `graph-service.ts`: authorized neighborhood reads (`getGalaxyNeighborhood`), local derived shared/semantic relationships, citation coupling/co-citation derivation, search/resolve/save, exploration sessions; bounded 48 neighbors/600 edges; workspace authorization via Library access scope.
- `relationships.ts`, `semantic.ts`, `identity.ts`, `providers.ts`/`registry.ts`, `config.ts`, `cache.ts`, `http.ts`, `internal-library.ts`, `normalize.ts`, `ui.ts`, `types.ts`, `errors.ts`, `workspace-registry.ts`, `expansion-task.ts`.
- API routes: `GET /api/w/[workspaceId]/galaxy`, `POST /api/w/[workspaceId]/galaxy/expand`, `POST /api/w/[workspaceId]/galaxy/search`, `POST /api/w/[workspaceId]/galaxy/resolve`, `POST /api/w/[workspaceId]/galaxy/save`, `GET/POST /api/w/[workspaceId]/galaxy/sessions`, `DELETE /api/w/[workspaceId]/galaxy/sessions/[sessionId]`, `GET/PUT /api/w/[workspaceId]/galaxy/providers`, `PUT /api/w/[workspaceId]/galaxy/providers/[provider]`, `POST /api/w/[workspaceId]/galaxy/providers/health`.

**Entry points**

- Library list Galaxy links and `PaperGalaxyPortal` on Library/paper pages (`apps/web/app/(dashboard)/library/page.tsx`, paper pages).
- Journey paper node details (`apps/web/components/journey/journey-experience.tsx` → `NodePanel` → `GalaxyPortal`, with `saveJourneyReturnState`/`takeJourneyReturnState`).
- Direct route `/w/[workspaceId]/galaxy` (`apps/web/app/w/[workspaceId]/galaxy/page.tsx`), shell rail link in `app-shell.tsx`.
- All entry points must continue to use one unified Galaxy implementation and visual grammar.

### 1.3 Existing reusable Three.js/rendering patterns

**From Galaxy (`galaxy-canvas.tsx`)**

- Dynamic `import("three")` + `OrbitControls` to keep Three.js out of SSR bundle.
- `makeGlowTexture`, `makeLabelTexture` (CanvasTexture, DPR-independent label sprite), `makeNebulaTexture`, `curvePoint` quadratic edge curves, `detectSoftwareRenderer`, `disposeObject`.
- `Engine` lifecycle with resize observer, animation loop, `document.hidden` guard, pointer picking/raycast, camera command animation with latest-command-wins, reduced-motion immediate camera application, disposal on unmount.
- Note for redesign: current loop still schedules `requestAnimationFrame` while hidden (returns early), cleanup does not call `renderer.forceContextLoss()`, and every graph update disposes/recreates all node geometries/materials/textures. New scene should share/instance geometry/materials/textures and use IntersectionObserver/visibility pausing.

**From Journey (`apps/web/components/journey/journey-universe.ts`, `journey-atlas.tsx`) — reuse patterns, not visual language**

- Procedural `CanvasTexture` ornament layers with weave shader (`applyWeaveShader`) and dedicated materials; instanced repeated geometry; distance LOD blends; `buildEnvironment` scene layering.
- `probeSoftwareWebGL`/`detectSoftwareRenderer`, `ACESFilmicToneMapping`, pixel-ratio caps, quality modes.
- `IntersectionObserver` + `visibilitychange` render pausing, `renderer.forceContextLoss()`, full `disposeGroup`/`disposeObject` cleanup.
- Label sprite patterns (`makeRegionLabel`) and explicit camera preset/easing pattern (`focusTarget`/`focusCamera`/`focusUntil`).
- Use these engineering patterns for Galaxy performance/disposal, but do **not** turn Galaxy into a carpet or copy Journey's Persian-carpet environment.

### 1.4 Existing navigation, selection and accessibility behavior to preserve

- Keyboard shortcuts in `galaxy-explorer.tsx`: `/` opens search; `f` focuses selected/focal; `r` resets view; `+`/`=` zooms in; `-` zooms out; `Escape` closes drawer/mobile panel or clears selection. Inputs/textarea/select/contentEditable are ignored.
- Pointer selection: raycast on paper mesh; hover updates `hoveredId`; click selects; canvas pointer-up threshold >6 px avoids accidental select during orbit.
- Camera commands: `focus` (paperId), `reset`, `restore` (camera state), `zoom` (factor); camera history (max 20) in Explorer; fallback interprets `GalaxyCameraState` as `[panX, panY, zoom]`.
- Inspector actions: center camera, explore from paper (focus neighborhood), expand modes/all, save to Library, open reader, relationship selection.
- Origin/return: `data-origin` attribute; return label/href rebuilt from validated origin; Library query/scroll restoration; Journey return state.
- Mobile: left panel toggled by bottom tabs, inspector sheet opens on selection, mobile tab test IDs; desktop `lg`/`xl` breakpoints.
- Accessibility: `aria-label`/`aria-pressed`/`role="button"` nodes in 2D fallback and Portal, `role="status"`/`alert` loading/error notices, keyboard accessible paper list/search/filter/inspector, `sr-only` semantics not present in Galaxy 3D canvas (canvas is `aria-hidden`; list is the accessible surface).
- Existing test IDs used by E2E: `galaxy-explorer`, `galaxy-stage`, `galaxy-canvas`, `galaxy-webgl-canvas`, `galaxy-fallback`, `galaxy-fallback-notice`, `galaxy-inspector`, `galaxy-inspector-title`, `galaxy-inspector-center`, `galaxy-inspector-explore`, `galaxy-inspector-save`, `galaxy-inspector-open-paper`, `galaxy-list-node-{id}`, `galaxy-tab-{list|search|filters}`, `galaxy-mobile-tab-{list|search|filters}`, `galaxy-left-panel`, `galaxy-inspector-panel`, `galaxy-zoom-in`, `galaxy-zoom-out`, `galaxy-focus-selected`, `galaxy-reset-view`, `galaxy-camera-back`, `galaxy-open-sources`, `galaxy-open-saved`, `galaxy-return`, `galaxy-focal-title`, `galaxy-notice`, `galaxy-drawer-*`, `galaxy-provider-*`, `galaxy-portal`, `portal-focal-node`, `portal-neighbor-node`, `portal-enter`, `portal-expand`. Keep them stable unless a test update is explicitly justified.

### 1.5 Existing tests and evidence

- `apps/web/tests/galaxy.spec.ts` — 6 serial scenarios (Library entry/portal/full Galaxy/expansion/return; Journey portal and context return; same canonical implementation from Library and Journey; providers disabled/internal exploration; multi-provider identity provenance; visual QA screenshots writing `docs/reports/galaxy-visual-qa/`).
- `apps/web/components/galaxy/galaxy-explorer.test.tsx` — 8 jsdom tests (fallback selection/relationships/context, paper navigation, search scopes, filters/hidden counts, keyboard shortcuts/camera history, reduced motion/RTL, error state, direct empty search).
- `apps/web/components/galaxy/galaxy-portal.test.tsx` — 3 tests (live miniature graph/hover/inspect/links, failure/retry, remembered Library query).
- `apps/web/lib/galaxy/relationships.test.ts`, `providers.test.ts`, `semantic.test.ts`, `cache-config.test.ts`, `galaxy.db.test.ts`, `apps/web/app/api/w/[workspaceId]/galaxy/route.test.ts`.
- `apps/web/tests/journey.spec.ts` covers Journey→Galaxy portal and return context; `journey-positioning-report.spec.ts` covers multi-Journey and node reports.
- M1 baseline screenshots: `docs/reports/galaxy-visual-qa/` (historical M1 visual QA) and new M2 baseline `docs/reports/m2-visual-qa/baseline/galaxy-*.png` (20-paper dense fixture, all states).

## 2. M2-1 implementation plan

### 2.1 Scene composition

1. Keep the bounded canonical graph centered around the focal paper, but replace the starfield+nebula+sphere composition with a **classical celestial atlas**:
   - Deep indigo-black sky gradient/fog (`#040812` → `#10294d` range), multi-layer starfield with parallax/depth (near dust, mid stars, far stars), restrained nebular/dust lanes, and optional faint engraved celestial/astrolabe arcs in the far background.
   - Three readable depth bands: foreground/near papers and dust, midground graph + relationship filaments, far celestial field. Use scale/opacity/fog/light falloff consistently, not random scatter.
   - Warm key light (ivory/gold), cool rim/fill (lapis/turquoise), soft ambient/hemisphere; restrained additive edge/leaf illumination. No bloom/post-processing chain in M2-1 unless separately reviewed; no neon HUD grids or decorative planets/spheres.
   - Quality tiers: detect software renderer; cap DPR (software ≤1, hardware ≤1.5–2 as appropriate); reduce star/dust counts, label updates and edge sampling on low/software tier; pause RAF when document hidden or canvas offscreen via IntersectionObserver; call `forceContextLoss` on cleanup.
2. Do not break the existing camera/controls bounds or fit behavior for mobile; compute framing from viewport aspect and graph extent. Keep focus/reset/restore/zoom commands.

### 2.2 Classical-paper visual representation

Implement a recognizable document archetype for every canonical Paper, not a generic node:

- **Geometry (shared/instanced where possible):** a bound classical folio/codex or scholarly paper artifact with:
  - cover boards (top/bottom) in book cloth/leather/archival board color with subtle bevel/edge;
  - layered page block with visible leaf edges/strata and slight irregularity;
  - spine/binding strip and optional ribbon/bookmark;
  - a title leaf/cover plate facing the viewer with a generated parchment texture containing title typography and secondary bibliographic line(s).
- **States:** default/overview papers are closed or slightly ajar, readable as documents with visible thickness and typographic face; focal/selected paper gently opens/unfurls or turns toward the camera (smooth ≤400 ms state transition, instant under reduced motion) to reveal a legible title leaf. Hover lifts/illuminates the document edge, not a glowing ball.
- **Scale:** derive from existing `nodeRadius`/degree/citation semantics or an extended deterministic `paperScale` helper; focal largest, direct neighbors mid, deeper nodes smaller. Do not change canonical layout ordering or graph data. Ensure papers at overview are large enough to read as documents (contract GAL-01: focal silhouette ≥~64 px, direct neighbors ≥~32 px at 1440×900).
- **Picking:** raycast against paper meshes/groups with `userData.paperId`; labels/glow decorations do not block picking. Keep click-vs-drag threshold and hover semantics.
- **Portal/2D fallback:** create a shared SVG/Canvas document glyph (paper folio silhouette with page layers and title line) so Portal and fallback use the same visual motif; no circles/spheres as paper proxies.

### 2.3 Paper material and typography direction

- **Materials:** parchment/vellum warm ivory (`#e7dcc0`/`#d8c8a4`), ink-brown typography (`#2a2520`), book cloth/leather boards (`#24344a`/muted lapis), antique gold hairline/gilt accents (`#b8955a`), turquoise/lapis edge illumination only as subtle rim/ambient response. Use `MeshStandardMaterial`/`MeshPhysicalMaterial` with controlled roughness/metalness; no emissive whole-sphere glow. Procedural canvas textures for parchment fiber/leaf edges/cover tooling are acceptable; cache/share textures by archetype where practical and dispose on cleanup.
- **Typography:** paper title leaf uses serif stack (`Georgia`/`Iowan Old Style`/`Times New Roman`) with hierarchical title/author/year/venue; 3D billboard label sprites for overview/hover/selection use high-DPI canvas text with dark translucent scholarly plate or ink-on-parchment treatment that remains readable against the scene. Keep inspector/UI panels on Inter/Vazirmatn token typography. Ensure full title available in inspector/accessible list; truncate 3D labels gracefully with ellipsis only where needed.
- **Localization/RTL:** paper labels are mostly canonical Latin-script bibliographic titles; UI overlays/controls/inspector must remain localized in all six locales. Use logical layout in overlays; 3D label textures should not mirror Latin text in RTL. Persian/Arabic UI labels use existing fallbacks and direction.

### 2.4 Spatial layout and depth

- Keep `computeGalaxyLayout` deterministic output as the source of truth for node positions, relation sectors and depth shells. If adding depth refinement, keep focal at origin, direct neighbors sector-grouped, outer shells by graph depth, and add deterministic tests. No random layout or render-order dependence.
- Translate graph depth into visual scale/elevation/atmosphere and paper orientation intentionally: focal paper faces camera; direct neighbors arranged around it with clear relation sectors; deeper papers recede into atmospheric depth. Avoid overlapping labels in dense fixture (20 papers/54 relationships): implement label priority/visibility rules (focal/selected/hovered always; nearest/important neighbors up to a cap; hide/de-emphasize overlapping far labels) and keep the paper list/inspector as complete semantic access.
- Ensure dense clusters remain navigable: selection/focus highlights incident relationships and brings selected paper into a comfortable framing with neighbors; filters/search/list remain effective.

### 2.5 Relationship visualization

- Preserve all eight relationship types and `RELATIONSHIP_STYLE` semantics (color + dash + glyph/label + legend). Replace or restyle lines as refined **scholarly filaments/light threads**: curved in 3D, dark underlay where needed for contrast, type-specific color/dash, `CITES` arrowhead direction, subtle flow/illumination only when motion is allowed.
- Attach edges to paper edges/spine/port positions rather than through the title leaf center. On selection/hover, highlight incident edges and dim non-incident edges (opacity roughly ≤0.35); avoid hairball at dense fixture by dimming nonincident and using depth/fog/edge width hierarchy.
- Keep relationship explanation/evidence/provenance in inspector unchanged; legend remains accessible and localized; filters continue to operate on visible edges/nodes. No invented relationships/scores.

### 2.6 Camera and exploration transitions

- **Overview:** establishing camera frames focal paper + neighborhood with foreground/midground/background depth; aspect-aware framing for desktop/mobile; no auto-rotation.
- **Focus:** smooth camera position + target easing (~600–900 ms) toward selected paper; keep selected paper and at least two contextual neighbors visible at desktop; respect latest-command-wins and camera history/restore/zoom.
- **State transitions:** focal/selected paper document opens/turns smoothly; label/hover emphasis transitions without rebuilding the whole scene on selection/hover (only graph/focal data changes rebuild objects).
- **Reduced motion:** camera changes land immediately; no pulsing/ambient animation; state changes still visible.
- **Return/reset:** reset returns to establishing overview; Escape clears selection/returns contextual awareness; URL `paperId` updates and origin/return remain intact.

### 2.7 Focused inspection

- Keep right inspector panel (desktop `xl`) / bottom sheet (mobile) with all existing fields/actions and localization. Refine visual hierarchy toward scholarly typography: title, authors, metadata, expand actions, relationships with explanation/provenance, abstract, provenance/identities/topics. Ensure selected paper's title leaf and inspector title sync; closing restores overview context; `galaxy-inspector-center` still dispatches focus.
- Keep relationship click-through selecting the other paper and focusing it. Preserve save/expand/explore/open reader behavior and loading/disabled states.
- Do not move domain logic into presentation helpers; continue using existing callbacks/DTOs.

### 2.8 Loading, empty, error and fallback

- **Loading:** keep visible localized loading status (`Charting the galaxy…` etc.) with classical-atlas styling (subtle animated orbital/folio mark, respects reduced motion); no blank black screen.
- **Empty:** keep direct-entry search panel and guidance in a styled classical-atlas card; search/focus behavior unchanged.
- **Error:** keep localized error title/body and retry; style consistently; maintain `role="alert"`/status semantics.
- **2D fallback:** redesign `GalaxyFallback2D` to use document glyphs, layered ink/light relationship curves (color+dash+arrow), celestial-atlas background, same selection/pan/zoom/keyboard behavior and `galaxy-fallback-notice`; no circles as paper nodes. Ensure WebGL probe/detection still triggers fallback when context creation fails.
- **Portal:** align preview to the same paper/relationship grammar while staying compact and performant; preserve loading/error/retry/aria/test IDs.

### 2.9 Mobile and reduced-motion behavior

- 390×844: keep stage visible, controls reachable (bottom controls above mobile nav), left panel toggle, inspector sheet on explicit selection, no horizontal overflow; primary touch targets ≥44 px where practical, minimum 24 px WCAG.
- Adjust camera fit for narrow aspect (existing `initialFit`/mobile home logic) so papers remain recognizable and not clipped; test mobile overview, panel, selected/inspector, RTL.
- Reduced motion: disable star/dust drift, pulse animations, paper-open transition travel and camera easing; preserve final states and focus.
- Software/low tier: lower DPR/particle/label/edge complexity; avoid per-frame allocations and per-node texture churn; ensure controls remain responsive.

## 3. Testing strategy

### 3.1 Unit tests

- Preserve and run all existing `apps/web/lib/galaxy/*.test.ts` and add pure helper tests for any new deterministic geometry/paper-scale/label-priority/camera-framing functions (no WebGL required).
- Ensure layout determinism, relationship styles/explanation, filtering, navigation/origin safety remain covered. Test no canonical DTO/schema change.

### 3.2 Component tests

- Update/extend `galaxy-explorer.test.tsx` and `galaxy-portal.test.tsx` for:
  - fallback document selection/relationships/context;
  - paper navigation/search/filter/keyboard/camera history;
  - reduced motion and RTL-safe structure;
  - error/empty/loading states and portal failure/retry;
  - new visual/markup semantics (document motif labels/ARIA, no sphere/dot paper proxies in SVG fallback/portal where testable).
- Keep jsdom tests deterministic; no WebGL dependency.

### 3.3 Playwright E2E tests

- Keep all six `apps/web/tests/galaxy.spec.ts` scenarios passing (Library entry/portal/expand/return; Journey portal/return; unified implementation; provider-disabled internal exploration; identity provenance; visual QA).
- Update the existing Galaxy visual-QA screenshot test only intentionally if needed; avoid accidental churn in `docs/reports/galaxy-visual-qa/` unless explicitly refreshing M1 screenshots as part of M2 evidence. Prefer M2 baseline/candidate workflow in `docs/reports/m2-visual-qa/`.
- Add assertions as needed for loading/error/fallback/reduced-motion/mobile/RTL and context preservation. Keep existing selectors/URLs/context contracts stable.
- Run canonical Galaxy and Journey context-return specs against a disposable DB/production build (M1 process).

### 3.4 Visual regression scenarios

- Capture M2-1 candidate with `scripts/m2-visual-qa.ts` into `docs/reports/m2-visual-qa/m2-1-candidate/` using the same fixture and viewports as baseline.
- Compare with `scripts/compare-m2-visual-qa.ts` against `docs/reports/m2-visual-qa/baseline/`; review all changed captures and diff PNGs where enabled. Required visual review: Galaxy initial, overview/dense, focused/selected, camera transition, loading, empty, error, 2D fallback, reduced-motion, mobile, Persian RTL.
- Manual browser visual acceptance must confirm classical-document identity, no planets/spheres/glowing balls/cards, legible typography, depth, relationship legibility, smooth camera transitions, and no clipping/overflow. Build/test passes alone are insufficient.

### 3.5 Accessibility checks

- Keyboard walkthrough: list/search/filters/inspector/camera/zoom/back/escape; verify visible focus rings.
- Semantic DOM/ARIA: accessible paper list, portal nodes, fallback nodes, loading/error status, inspector labels.
- Reduced-motion context capture + manual check.
- Run axe-core scan (existing `axe-core` dev dependency) or equivalent on Galaxy desktop/mobile/RTL states; record any limitations. Screen-reader manual session remains a documented limitation if unavailable.

### 3.6 Performance measurements

- Use harness/manual browser metrics (FPS over 5 s, canvas/DPR, load/interactive timings, console errors) at desktop/mobile, software vs available hardware GPU. Record actual renderer string (SwiftShader vs hardware).
- Repeated route mount/unmount loop (≥10 navigations) to verify no WebGL context exhaustion/disposal leaks; inspect disposal code for all geometries/materials/textures/controls/listeners.
- Compare against contract PERF targets; record hardware-GPU limitation honestly if only software rendering is available.

## 4. M2-1 acceptance criteria

M2-1 is accepted only when all of the following are observable and evidenced:

1. **Contract GAL-01–GAL-11 pass** (classical document identity, no sphere/planet/ball/card papers; depth/environment; deterministic layout; relationships/provenance; camera transitions/context; inspector sync; unified Portal/fallback; loading/empty/error/fallback; desktop/mobile/LTR/RTL; accessibility; performance/disposal).
2. **Invariants INV-01–INV-09 preserved**: one canonical Paper model, Workspace-authoritative routing, one unified Galaxy implementation, existing Journey multi-Journey architecture untouched, no duplicate models, six locales/RTL, no tag/release.
3. **Regression suites pass**: Galaxy component/unit tests, relevant lib/API tests, canonical Galaxy E2E scenarios, Journey↔Galaxy context-return tests, typecheck/lint, production build, required CI checks; no weakening/skipping essential tests.
4. **Visual evidence accepted**: M2-1 candidate captures compared against M2-0 baseline; manual browser visual review confirms classical-paper universe and usable dense/selected/fallback/mobile/RTL states; no unintended changes to Journey visuals or product-wide surfaces.
5. **Documentation updated**: M2-1 implementation report/evidence recorded; roadmap status for M2-A updated only after acceptance; historical M1 reports/media untouched.
6. **No schema/migration/dependency/navigation/Agent-runtime/CI-policy changes** unless a separately reviewed proposal is explicitly approved.

## 5. Risks and mitigations

| Risk | Why it matters here | Mitigation |
| --- | --- | --- |
| **WebGL performance** | Richer paper geometry, labels, lighting, and edges can drop frame rate, especially on software rendering. | Share/instance geometry/materials/textures; cap label/edge/particle counts by quality tier; detect software renderer; cap DPR; no post-processing chain by default; measure FPS and p95 frame time; keep fallback. |
| **GPU memory/texture churn** | Current `GalaxyCanvas` recreates all node geometries/materials/label textures on graph updates; per-node high-res textures would leak or exhaust memory. | Use shared/instanced paper archetype geometry; cache label/texture atlas or dispose carefully; rebuild only on graph/focal changes (not hover/selection); full disposal + `forceContextLoss`; repeated navigation test. |
| **Mobile rendering/usability** | 390×844 has limited pixels/CPU; controls/panels can obscure stage; DPR 2+ is expensive. | Aspect-aware framing; quality/DPR caps; mobile control layout; 44px primary targets; test mobile captures and no overflow; reduced detail on low tier. |
| **Browser differences** | WebGL/Canvas text/shader support varies; current code has `roundRect` fallback; Three.js context loss possible. | Use standard Three.js APIs/material features already used in Journey; feature-check Canvas APIs; handle context loss/WebGL failure gracefully; validate Chromium baseline and document cross-browser limitation. |
| **Scene complexity/readability** | Dense 20-paper fixture with 54 edges can produce label overlap/hairball; ornamental environment can compete with research data. | Deterministic depth/scale, label priority/collision rules, dim nonincident edges, dark underlays/contrast, restrained lighting, selected/focal readability criteria; list/inspector semantic access; visual QA dense fixture. |
| **Accessibility regression** | 3D canvas is not screen-reader accessible; paper-open/camera motion can disorient; focus/selection can become pointer-only. | Keep DOM list/search/filters/inspector and 2D fallback fully functional; semantic names; focus management; reduced-motion immediate state; keyboard walkthrough + axe; do not rely on color/3D alone. |
| **Existing API/data constraints** | Galaxy must stay a projection over canonical `GalaxyNeighborhoodDto`/`PaperRelationship` with 48-neighbor/600-edge bounds and workspace auth; providers may be disabled. | Do not change DTO/schema/services for visuals; work within bounded neighborhood; use deterministic layout over existing data; provider-disabled fixture proves graceful state. |
| **Architectural coupling / duplicate implementation** | Temptation to fork Portal/fallback visuals or add a new graph model; `wip-m2` contains stale conflicting docs/Docling work. | Keep one `GalaxyExplorer`/`GalaxyCanvas`/`GalaxyFallback2D` implementation and shared helpers; Portal reuses same visual primitives/data; ignore `wip-m2`; no new domain model/navigation. |
| **Test churn/tracked screenshots** | Existing `galaxy.spec.ts` writes tracked `docs/reports/galaxy-visual-qa/*.png`; selectors/context assertions are canonical. | Keep test IDs/behavior; intentionally update screenshots only if required; use M2 candidate directory for new captures; explicit staging, no `git add -A`. |
| **Localization/RTL regressions** | New labels/controls/3D text may be hardcoded or mirrored incorrectly; message key parity is tested. | Use next-intl keys in all six catalogs; logical CSS; don't mirror Latin 3D text; capture fa RTL; run messages.test.ts. |
| **Hardware-GPU evidence gap** | Validation host only has SwiftShader; cannot claim real-GPU FPS. | Record renderer string and software measurements; define hardware acceptance target; validate on hardware when available; state limitation honestly in report. |

## 6. Suggested M2-1 file plan

- **Modify (visual):** `apps/web/components/galaxy/galaxy-canvas.tsx`, `galaxy-fallback.tsx`, `galaxy-portal.tsx`, `galaxy-explorer.tsx` (presentation/stage/overlays only), optionally `galaxy-legend.tsx`/`galaxy-paper-list.tsx` for visual consistency, `apps/web/app/globals.css` only if shared Galaxy CSS additions are needed (keep tokens global and scoped).
- **Add (suggested helpers):** `apps/web/components/galaxy/galaxy-paper.ts` (shared paper archetype/geometry/material/label helpers), `galaxy-environment.ts` (classical celestial-atlas layers/lighting), `galaxy-camera.ts` (deterministic framing/transition config) — names/structure are implementation choices, but pure helpers should be unit-tested.
- **Preserve (data/behavior):** `apps/web/lib/galaxy/*`, Galaxy API routes, `galaxy-inspector.tsx` fields/actions, `galaxy-search-panel.tsx`, `galaxy-filters-panel.tsx`, `galaxy-saved-panel.tsx`, `galaxy-providers-panel.tsx`, `context-memory.tsx`, `session-state.ts`, Journey components/schema/services.
- **Tests:** extend Galaxy component/unit tests and keep/extend `apps/web/tests/galaxy.spec.ts`; use `scripts/m2-visual-qa.ts`/`compare-m2-visual-qa.ts` for candidate evidence; no package.json changes.
- **Report:** add M2-1 evidence/report under `docs/` with before/after comparisons, commands/results, renderer/performance notes, accepted limitations, and updated roadmap M2-A status only after acceptance.
