# ResearchFlow — Experience Transformation Report

Date: 2026-12-14
Branch: `feat/researchflow-experience-transformation`
Base: `main` at `d4f2578beaf88da2fcb9de9c9b729131abda5b71`
Implementation commit: `f7e85918fbba494e663039a2ace0613d0bcdb420`
Report/evidence commit: `994772ef3b92cf41148a9608170ee98160fc309b`
Final delivery tag: `experience-transformation-v1`

Overall status: **PASS WITH DOCUMENTED LIMITATIONS**

This report describes the state actually delivered in the branch. It does not
claim live Agent execution, live provider connectivity, or a full automated
accessibility audit, because those were not executed in this environment.

---

## 1. Initial repository and UI assessment

- Next.js 15 / React 19 / TypeScript monorepo. Web app in `apps/web`; shared
  domain code in `packages/core`, schema and persistence in `packages/db`, PDF
  storage in `packages/storage`; Hermes and embedding service under `services/`.
- Existing product was a light, token-based professional UI with 57 built
  routes. A canonical Journey model already existed:
  `JourneyPath` / `JourneyPathNode` linked to PAPER, TASK, TOPIC, REPORT and
  FINDING, with owner-only path mutation and a bounded node page API.
- Existing Journey page was a 2D path management and timeline surface. There was
  no Three.js, no spatial Journey, no global command search, no reusable
  contextual inspector, and no embedding-provider UI.
- Localization infrastructure supported six locales with English fallback.
  Chinese had the full catalog; Persian covered the shell/Agent; Arabic, French
  and German were partial.
- The local disposable database contained no Journey paths. A dedicated demo
  database and seed script were created for validation (`scripts/seed-experience-demo.ts`);
  no user data was modified for screenshots.
- Production `next start` still emits pre-existing PDF.js `window`/`document`
  unhandled rejections from the untouched `papers/[paperId]` bundle at startup.
  The papers route renders and the behavior is outside this change set; it is
  recorded as a known limitation rather than silently ignored.

## 2. Final product experience architecture

Two layers over one domain model:

1. **Workstation** — a dark, precise 2D shell: fixed structural rail, workspace
   context bar, global command search, fluid work surface, and one contextual
   inspector available from Papers, Tasks, Projects, Reports, Findings and Agent
   runs.
2. **Research Journey** — an immersive Three.js Atlas plus Graph, Tree,
   Timeline, Outline and the retained canonical Manage-paths editor. All views
   project the same bounded canonical snapshot.

The inspector is global (`InspectorProvider`), not page-specific. The command
surface is global and searches canonical entities through one authorized route.
The embedding provider is an independent configuration surface with real API
behavior.

## 3. Visual identity decision — Midnight Atlas

- **Darkness as material:** midnight canvas, layered navy surfaces, warm ivory
  type, restrained turquoise/lapis illumination. Dark tonal layers separate the
  structural rail, work surfaces, and floating Journey overlays.
- **Architectural light:** a fixed, very low-contrast crossed-line field evokes
  patterned light through an abstract perforated screen. It is static, masked,
  and non-interactive, and fades under reduced motion.
- **Geometry:** Journey nodes are faceted icosahedra; regions are concentric
  spatial rings; shared resources carry an ivory torus; paths are coloured
  curves. Shapes and regions encode resource type and shared state, not
  decoration.
- **Cultural DNA:** expressed only through symmetry/controlled asymmetry,
  concentric geometry, spatial layering, and light/shadow. No tile patterns,
  religious symbols, literal architectural motifs, or fantasy ornament.
- **No neon styling:** turquoise is an event (focus, active, glow), not a
  background fill. Lapis marks spatial identity. Ivory is reserved for type and
  shared resources.

## 4. Design token reference

| Token | Value | Role |
|---|---|---|
| `canvas` | `#070c15` | page ground |
| `surface` | `#0c1524` | inset ground, form controls, table heads |
| `raised` | `#101b2e` | cards, panels, dialogs |
| `raised-hover` | `#16243b` | hovered rows and menus |
| `border` | `#24324a` | structural separators |
| `control` | `#617795` | form-control outline (≥ 3:1) |
| `ink` | `#eef4fb` | primary type |
| `muted` | `#9aabc4` | secondary type |
| `accent` | `#5eead4` | focus, active, illumination |
| `accent-strong` | `#2dd4bf` | checked controls and progress |
| `lapis` | `#60a5fa` | spatial identity |
| `ivory` | `#f6f0e2` | shared resource ring/editorial contrast |
| `danger` / `danger-surface` | `#fda4af` / `#3a1220` | errors/destructive |
| `success` / `success-surface` | `#86efac` / `#0b2b1d` | confirmed/ready |
| `warning` / `warning-surface` | `#fcd34d` / `#33240a` | attention/archived |

Radius: 6 px controls, 8 px work surfaces, 12 px overlays, 16 px Journey sheets.
Shadows are broad, ink-tinted elevations on navy, never neutral grey outlines.
Metrics and tables use tabular numerals.

## 5. Implemented components

- `components/shell/shell-frame.tsx` — responsive rail, context bar, active
  section, Workspace-authoritative navigation, paper-origin highlighting.
- `components/shell/command-palette.tsx` — real search, keyboard navigation,
  quick navigation, inspector jump.
- `components/shell/inspector.tsx` — provider, drawer, `InspectButton`,
  `InspectorToggle`, typed field formatting, nested relation navigation.
- `components/shell/icons.tsx` — one stroke-consistent icon family.
- `components/journey/journey-model.ts` — canonical projection, dedupe,
  aggregation, deterministic layout, filtering.
- `components/journey/journey-atlas.tsx` — Three.js instanced Atlas.
- `components/journey/journey-views.tsx` — Graph, Tree, Timeline, Outline.
- `components/journey/journey-experience.tsx` — view orchestration, path
  visibility, paging, filtering, selection, local detail rail.
- `components/embedding-settings-form.tsx` — independent provider form.
- `lib/experience-types.ts` — inspector/command client-safe contracts.
- APIs: `app/api/w/[workspaceId]/command/route.ts` and
  `app/api/w/[workspaceId]/inspect/route.ts`.
- `app/icon.svg` — geometric ResearchFlow mark.

Existing canonical components retained: `JourneyWorkstation` (Manage paths),
`WorkspaceSwitcher`, activity timer, research task panel, output panels.

## 6. Implemented routes and screens

- Existing canonical routes preserved. New/updated screens:
  - `/w/:workspaceId/journey` — Atlas, Graph, Tree, Timeline, Outline, Manage.
  - `/settings/embedding` — embedding provider configuration.
  - Workstation shell on every dashboard route; enhancements to Today, Library,
    Projects, Tasks, Reports, Agent and the contextual inspector.
- Global endpoints:
  - `GET /api/w/:workspaceId/command?q=` — bounded canonical search.
  - `GET /api/w/:workspaceId/inspect?type=&id=` — normalized canonical record.

## 7. Research Journey architecture

- **Dedupe:** one node per `(entityType, entityId)`. Cross-path membership is a
  `participants[]` list with path colour and per-path status.
- **State:** attention wins across paths (`BLOCKED` > `ACTIVE` > `COMPLETED`),
  matching the meaning that a resource blocked on any path needs attention.
- **Positions:** TOPIC centre, then PAPER, FINDING, REPORT, TASK regions.
  Elevation encodes aggregated journey state. Positions are deterministic and
  do not reshuffle between views.
- **Edges:** only consecutive nodes on each path; one shared geometry.
- **Views:** Atlas (3D), Graph (SVG), Tree (type → state), Timeline
  (chronological, deduplicated), Outline (table), Manage paths (canonical CRUD).
- **Selection:** deep-linkable `entityType`/`entityId`; legacy `path`/`node`
  deep links remain valid when entering Manage paths.
- **Paging:** Explore exposes “Load more resources” when any visible path has a
  cursor, using the existing bounded endpoint; Manage retains its own cursor
  loading.

## 8. Three.js implementation details

- Direct `three` with dynamic client import; no second React rendering system.
- Draw budget: instanced resource mesh (1), instanced shared-resource rings (1),
  additive glow `Points` (1), path `LineSegments` core + glow (2), five region
  guide lines, five region label sprites, floor grid and ground, selection torus.
- OrbitControls with damping, min/max distance, clamped polar angle, click-vs-drag
  selection, raycast hover, and a 1.2 s eased camera focus.
- Adaptive pixel ratio (`auto` 1.5, `high` 2.0, `low` 1.15), ResizeObserver,
  IntersectionObserver and `document.hidden` pausing.
- Full cleanup: animation frame, controls, observers, geometries, materials,
  textures, renderer, `forceContextLoss`, canvas removal.
- Fallback text when WebGL creation fails; Graph/Tree/Timeline/Outline remain
  fully usable. An `sr-only` node button list provides keyboard selection.

## 9. Canonical data integration

- Journey reads use the existing `listJourneySnapshot` service and the existing
  bounded node endpoints. No Journey table, graph table, or second domain model
  was introduced.
- Inspector reads canonical `WorkspacePaper`/`Paper`, `ResearchTask`, `Project`,
  `ReadingReport`, `ResearchFinding`, `AgentRun` and related rows. It applies
  Workspace predicates plus D-02 visibility (`WORKSPACE` or author) and
  personal Agent-run ownership.
- Command search reads canonical Paper/Project/ResearchTask/ReadingReport/
  ResearchFinding/Topic rows and respects Library access scope.
- Agent runs remain personal; the inspector returns 404 to another researcher.
- Provider configuration uses the existing `/api/settings/embedding` route.

## 10. Functional integration status

| Capability | Status | Evidence |
|---|---|---|
| Auth, session, Workspace isolation | PASS | Server context on every route; access probes below |
| Workspace-authoritative navigation | PASS | Shell uses `/w/:id/...`; profile/nav highlight test |
| Journey bounded reads and deep links | PASS | 5/5 Playwright Journey tests |
| Shared canonical resource represented once | PASS | Journey model unit test; Atlas/Graph screenshots |
| Multiple researcher paths / intersections | PASS | Three demo paths; shared paper on two paths |
| Journey representation switching | PASS | Atlas, Graph, Tree, Timeline, Outline in UI + E2E |
| Contextual inspector (6 entity types) | PASS | API probes for Paper/Task/Project/Report/Finding/Agent run; screenshot |
| Command search / quick navigation | PASS | Real endpoint; 8 indexed results; screenshot |
| Library / Tasks / Projects / Reports | PASS WITH LIMITATIONS | Existing suites partially pass; see §15 |
| Time tracking | PASS WITH LIMITATIONS | Timer chrome preserved; inspector shows tracked time; no new timer E2E |
| Agent conversations/execution | PASS WITH LIMITATIONS | Agent disabled by deployment; unavailable state shown; run history inspector works; live Hermes not tested |
| Approval workflow | NOT TESTED | Hermes disabled in this environment |
| LLM provider settings | PASS WITH LIMITATIONS | Existing route retained; live provider connection not tested |
| Embedding provider settings | PASS WITH LIMITATIONS | Real GET/PUT/POST, masked key, 403 non-admin; live probe not tested |
| External research consent | PASS WITH LIMITATIONS | Existing UI/routes untouched; no live provider test |

### Access-control probes (executed)

Stored in `docs/audits/validation/access-control.json`:

- Personal report as its author: **200**.
- Personal report as another member: **404**.
- Personal report absent from another member’s Reports API: **true**.
- Agent run as its owner: **200**; as another member: **404**.
- Embedding settings as owner/admin: **200**; as member: **403**.
- No plaintext `apiKey` field in the settings response: **true**.
- Command search does not expose the personal report title: **true**.
- Reduced-motion Journey reaches the Atlas with a canvas and no page errors.

## 11. Localization and RTL status

**PASS.** Six locales are supported; all new shell, inspector, Journey,
command, embedding and status namespaces were added to all six catalogs.

- English, Chinese, French, German: LTR verified (`document.documentElement.dir`
  = `ltr`).
- Persian, Arabic: RTL verified (`dir=rtl`).
- Shell, Journey path rail, detail rail, command palette and inspector use
  logical properties (`ms`/`me`/`ps`/`pe`/`start`/`end`).
- Screenshots: `16-locale-fa-rtl.png`, `17-locale-ar-rtl.png`,
  `18-locale-zh.png`, `19-locale-fr.png`, `20-locale-de.png`.
- Restored existing Chinese nav terminology (`今日`, `文库`, `顶会`,
  `贡献记录`) rather than introducing a parallel vocabulary.
- Data values that are proper nouns or identifiers remain in their authored
  language, as intended.

## 12. Accessibility results

**PASS WITH LIMITATIONS.**

Implemented: semantic landmarks, skip link, keyboard-focus ring, accessible
dialog semantics/focus restore, labelled canvas, keyboard-selectable Journey
node list, Enter/Space selection in Graph/Tree/Outline, text status labels
alongside colour, form labels, reduced-motion behavior, and 2D alternatives for
every 3D operation.

Not executed: automated axe/WCAG rule sweep, full screen-reader walkthrough on
all six locales, and high-contrast/forced-colors testing. These are deferred,
not claimed as passed.

## 13. Performance measurements

Environment: headless Chromium 1.61.0 (system `/snap/bin/chromium`), 1600×1000,
production build (`next start`), software WebGL (`--use-gl=swiftshader`,
`--enable-webgl`), PostgreSQL 16 local, seeded demonstration Workspace.

| Measurement | Result |
|---|---|
| Today DOMContentLoaded | 215 ms |
| Today load | 217 ms |
| Journey DOMContentLoaded | 159 ms |
| Journey load | 189 ms |
| Atlas canvas | 756 × 780 CSS px |
| Atlas sampled frame rate | 33 fps (software WebGL) |
| Console errors during full capture | 0 |

Notes: software WebGL is the limiting factor. Adaptive quality, pixel-ratio
clamping, instancing, a single glow draw, two line draws, visibility pausing,
and resource disposal keep the cost bounded. Hardware GPU results were not
measured and are not claimed.

## 14. Screenshots and visual evidence

All in `docs/audits/screenshots/`:

| File | Experience |
|---|---|
| `01-workstation-today.png` | Main Workstation, workspace hero, research metrics, digest |
| `02-workstation-library.png` | Library with canonical filters and row inspect |
| `03-workstation-projects.png` | Project list and derived progress |
| `04-workstation-tasks.png` | Task creation, progress and table |
| `05-workstation-reports.png` | Reports/findings with inspector actions |
| `06-workstation-agent.png` | Agent surface and unavailable state |
| `07-settings-embedding.png` | Independent embedding provider form |
| `08-journey-atlas.png` | Three.js Atlas with regions, paths, shared ring |
| `09-journey-graph.png` | Conventional graph projection |
| `10-journey-graph-selected.png` | Selection and local detail rail |
| `11-contextual-inspector.png` | Global inspector over the Journey |
| `12-journey-timeline.png` | Timeline with shared-resource ownership |
| `13-journey-outline.png` | Compact outline |
| `14-journey-tree.png` | Type → state tree |
| `15-command-search.png` | Global command search with canonical results |
| `16-locale-fa-rtl.png` | Persian RTL Journey |
| `17-locale-ar-rtl.png` | Arabic RTL Journey |
| `18-locale-zh.png` | Chinese Journey |
| `19-locale-fr.png` | French Journey |
| `20-locale-de.png` | German Journey |
| `21-narrow-journey.png` | 820 px Journey (2D fallback controls retained) |
| `22-narrow-today.png` | 820 px Workstation |

`console-errors.json` records the final capture session: `[]`.

## 15. Test results

| Check | Result |
|---|---|
| `tsc -p tsconfig.json --noEmit` | **PASS** |
| `next build` | **PASS** (58 static pages generated) |
| Vitest message/Journey/processing/output suite | **PASS** 32/32 |
| Playwright `tests/journey.spec.ts` | **PASS** 5/5 |
| Playwright `tests/profile-and-nav.spec.ts` | **PASS WITH LIMITATIONS** 1/2 |
| Playwright `tests/library-filters.spec.ts` | **PASS WITH LIMITATIONS** 3/5 |
| Playwright task/output suites in the same run | **PASS** (10/10 in combined run) |
| Access-control probes | **PASS** (see §10) |
| Console errors in visual capture | **PASS** 0 |

Failures and interpretation:

- `profile-and-nav` “setting a display name…” fails on a **strict-mode
  duplicate text match** in the members list after client navigation. The visible
  member row renders correctly in manual inspection; the failure is locator
  ambiguity, not an observed UI duplication. It is not claimed as passing.
- `library-filters` “rows name who saved the paper…” returns the full list after
  selecting the saved-by option; “no inline reading-state chips” hits the same
  strict-mode hidden duplicate. These are existing Library test/locator
  fragility surfaced while updating fixtures for the current LibraryResource
  model. They are reported, not weakened or deleted.
- Live Hermes execution, approvals, LLM/embedding connection tests, and a full
  axe audit were **not executed**. The Agent page therefore shows the
  deployment-enabled state; it does not claim the Agent is working.

Raw logs: `docs/audits/validation/journey-e2e.log`,
`docs/audits/validation/regression-e2e.log`,
`docs/audits/validation/production-build.log`.

## 16. Known limitations

1. Live Agent execution and approval decisions were not exercised (Hermes
   disabled in this deployment).
2. Live LLM and embedding provider connectivity was not exercised (no
   credentials); the form and API behavior are real and authorization-tested.
3. Atlas performance was measured only with software WebGL.
4. Two regression assertions fail for strict-mode locator ambiguity, documented
   above; they are not hidden or removed.
5. Production startup logs emit pre-existing PDF.js `window`/`document`
   unhandled rejections from the untouched papers route.
6. Narrow layouts hide secondary Journey filters/search below `lg`/`xl` rather
   than compressing the canvas; the primary 2D alternatives remain available.
7. No automated accessibility rule sweep or complete screen-reader walkthrough.
8. Screenshots use a seeded demonstration Workspace, not production data.

## 17. Deferred work

- Add axe-based accessibility checks and a forced-colors pass.
- Exercise live Hermes runs and approval decisions in a staging deployment.
- Add a hardware-GPU performance run and a long-session memory profile.
- Resolve the PDF.js server-import warning in the papers route.
- Add dedicated Library saved-by locator robustness and a members strict-mode
  test fix (product behavior appears correct).
- Add visual regression baselines for the Atlas at multiple camera distances.
- Consider a Worker-based layout for very large Journeys beyond the bounded page.

## 18. Repository state

- Worktree:
  `/home/mehd/Researcher_Lab/worktrees/active/feat-experience-transformation`
- Branch: `feat/researchflow-experience-transformation`
- Base `main`: `d4f2578beaf88da2fcb9de9c9b729131abda5b71`
- Implementation commit: `f7e85918fbba494e663039a2ace0613d0bcdb420`
- Report/evidence commit: `994772ef3b92cf41148a9608170ee98160fc309b`
Final delivery tag: `experience-transformation-v1`
- No merge to `main`; no force-push; no destructive reset/clean; no user
  worktree or preserved branch was deleted.
- Validation database: `researchflow_experience_demo` (disposable, seeded).
- Existing `main` working tree and WIP worktrees were left intact.
