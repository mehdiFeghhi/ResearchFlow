# P2-T04 Report — Topic Hierarchy UI & Semantic Graph Exploration

**Task:** P2-T04 (fourth implementation task of Phase P2)
**Date:** 2026-11-25
**Status:** **COMPLETE**
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD (unchanged):** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`

P2-T05 and P2-T06 were **not started**.

---

## 1. Initial Git state

Recorded before any P2-T04 edit:

| Item | Value |
|---|---|
| Branch | `feat/llm-api-key-encryption` |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` |
| Staged files | 0 |
| Tracked modified files | 61 |
| Tracked deleted files | 3 (64 tracked paths in `git diff`) |
| Untracked entries in `git status --short` | 71 |
| Untracked files expanded | 149 |
| `git diff --check` | Clean (exit 0) |

The working tree already contained the completed P2-T01/T02/T03/T03.1 work plus unrelated user work. No stage, commit, push, reset, clean, stash, branch switch or checkout was performed.

## 2. Existing frontend architecture discovered

- **Framework:** Next.js 15 App Router + React 19, TypeScript strict mode (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`).
- **Routing:** dashboard pages live in `apps/web/app/(dashboard)/…` (`/today`, `/library`, `/researchers`, `/settings`); APIs live under `/api/w/[workspaceId]/…`. Workspace tenancy is resolved server-side by `getWorkspaceContext` / `resolveApiWorkspace`; page routes use the authenticated session default rather than a workspace URL segment.
- **Navigation:** `AppShell` renders the global top nav from `nav` messages; `TopNav`/`MobileNav` provide active state and the mobile hamburger.
- **Data fetching:** server components read through Prisma/services directly; client components mutate through existing API routes and call `router.refresh()`. There is no React Query/SWR or client cache.
- **Forms/feedback:** native controlled forms, `toast` for success/error, `ConfirmDialog` for destructive actions, inline `role="alert"` errors, Tailwind design tokens and shared skeleton loaders.
- **Design system:** Tailwind with the existing `border`, `surface`, `accent`, `danger`, `success` tokens; no component library.
- **Graph/tree dependency:** none. No existing visualization library and no component-testing library. Existing tests are Vitest logic/route tests plus Playwright browser tests.
- **Backend contracts:** inspected the actual P2-T03/T03.1 implementations and tests, not just docs. Tree/detail/graph/relation/paper endpoints, role predicates, archive semantics and the explicit-direction contract matched the documentation. The old P2-T04 plan named files that did not exist yet; that section was updated to the implemented structure.

## 3. Implemented UI architecture

Two separate routes share Topic display primitives but not graph semantics:

- `/topics` — hierarchy browser and management.
- `/topics/graph` — bounded semantic-graph explorer.

Reads run in server components through the existing `@paper-viewer/db/topic-graph` service; mutations run in client components through the existing HTTP APIs. This preserves the project’s single data path and avoids a second client cache/state architecture.

The graph is rendered by a **custom lightweight SVG radial layout** (`apps/web/components/topics/topic-graph-canvas.tsx` + `layoutTopicGraph`). No graph dependency was added: the backend already returns a bounded node/edge list, and the layout is deterministic and testable.

## 4. Routes and components

### Added routes

| Route | Purpose |
|---|---|
| `/topics` | Server-rendered workspace hierarchy; `?topic=`, `?archived=1`. |
| `/topics/graph` | Server-rendered bounded graph; `?root=`, `?types=`, `?depth=`, `?limit=`. |
| `/topics/loading.tsx` | Route-level skeleton mirroring the two-column shell. |

### Added components/helpers

| File | Role |
|---|---|
| `components/topics/topic-subnav.tsx` | Hierarchy/Graph switch; keeps experiences distinct. |
| `components/topics/topic-tree.tsx` | Accessible nested tree with disclosure buttons and selected state. |
| `components/topics/topic-hierarchy-view.tsx` | Tree + detail + create/edit/move/archive/restore client flows. |
| `components/topics/topic-graph-view.tsx` | Controls, node details, relationship create/convert/delete. |
| `components/topics/topic-graph-canvas.tsx` | SVG nodes/edges; arrow vs dashed symmetric edge. |
| `components/topics/topic-views.test.tsx` | Static render tests for tree and graph semantics. |
| `lib/topic-ui.ts` | Pure tree/graph/direction/error helpers. |
| `lib/topic-client.ts` | Shared JSON mutation wrapper. |
| `lib/topic-ui.test.ts` | Unit tests for all pure helpers and client wrapper. |
| `tests/topics.spec.ts` | Playwright primary flows. |

### Modified existing files

- `components/app-shell.tsx` — added the **Topics** nav item.
- `messages/en.json`, `messages/zh.json` — added `nav.topics` and the `topics` message namespace.
- `vitest.config.ts` — includes component `.test.tsx` files alongside app/lib tests.

## 5. Hierarchy Navigation behavior

- The server loads the workspace topic list once per render; branch expansion is client state and performs **no extra request**.
- The tree shows nested active topics, disclosure state, selected topic (`aria-current`), archived badges only in the archived section, and archived topics never in the active tree.
- Selecting a topic updates the URL and loads its detail via the server component: name, description, breadcrumb/ancestors, parent, direct children, metadata, semantic relations and associated papers.
- Empty workspace, empty branch, missing selection, invalid selection and load errors have dedicated copy.
- Management:
  - any member can create a topic/subtopic;
  - OWNER/ADMIN can edit name/description/sibling order, move, archive and restore;
  - members see an explanatory hint instead of disabled structural controls;
  - read-only archived workspaces render a banner and no mutation controls.
- Move options exclude the topic itself and all descendants, show the destination path, and require a confirmation that names the destination. Backend cycle/self errors are mapped to readable messages.
- Archive/restore use the existing confirmation pattern and the P2-T03.1 batch semantics; archived topics are inspectable through **Show archived** and restorable from the detail panel.
- Associated papers are displayed read-only; paper-topic mutations remain on their existing paper workflows.

## 6. Semantic Graph Exploration behavior

- The graph page requests `includeHierarchy=false`; only `TopicRelation` edges are drawn. Parent-child edges remain exclusive to the hierarchy page.
- Nodes are Topics; `RELATED_TO` renders as a dashed undirected line, `PREREQUISITE_OF` as a solid line with an arrow pointing to the dependent topic.
- The legend, edge `<title>`, and node/edge ARIA text repeat the distinction, so colour is never the only signal.
- Controls: starting topic, type filters, depth (0–10), node limit (1–200); the UI clamps to backend-supported bounds and never requests an unbounded graph.
- Selecting a node highlights it and its immediate connections and shows a detail panel with “Center graph here” and “Open in hierarchy”.
- Backend truncation (`truncated`, `nodeLimitReached`, `depthLimitReached`) is shown explicitly.
- Relationship management:
  - create with explicit type and source/target;
  - inspect type and relative direction;
  - convert type;
  - delete with confirmation;
  - `RELATED_TO → PREREQUISITE_OF` shows two radio choices (`A → B` / `B → A`) and the Update button stays disabled until one is chosen. The canonical stored order is never silently reused.
- Errors map `TOPIC_RELATION_DIRECTION_REQUIRED`, `TOPIC_RELATION_DIRECTION_MISMATCH`, duplicates, prerequisite cycles, permissions, archived workspaces and validation failures to actionable `topics.*` copy.

## 7. API integration details

Reads and mutations reuse the existing endpoints unchanged:

- `GET/POST /api/w/[workspaceId]/topics`
- `PATCH /api/w/[workspaceId]/topics/[topicId]`
- `PATCH /api/w/[workspaceId]/topics/[topicId]/hierarchy`
- `GET /api/w/[workspaceId]/topics/[topicId]/graph`
- `GET/POST /api/w/[workspaceId]/topic-relations`
- `PATCH/DELETE /api/w/[workspaceId]/topic-relations/[relationId]`

Server pages call the same service functions directly (`getWorkspaceHierarchy`, `getTopicHierarchy`, `listTopicRelations`, `listPapersForTopic`, `getTopicGraph`, `listTopics`) to avoid an internal HTTP hop.

No schema change, no new API, no validation bypass. The only backend-touching change is none: P2-T01/T02/T03/T03.1 behavior was preserved.

## 8. Authorization handling

- Read access: any active workspace member (server resolver + page).
- Create topic and create relationship: any active member, matching the backend.
- Edit/move/archive/restore: OWNER/ADMIN controls only; backend re-checks.
- Relationship update/delete: creator or OWNER/ADMIN; the UI uses the relation’s `createdById`.
- Members see no structural or moderation controls, only the explanatory hint.
- Archived workspace writes show a read-only banner and hide mutation controls; the resolver/API remains authoritative.
- Non-members never reach the page/context; the existing `404` behavior is unchanged.

## 9. Testing and validation results

### New unit/component tests

| Suite | Result |
|---|---|
| `apps/web/lib/topic-ui.test.ts` | **13/13 passed** — tree/orphan/archive partitioning, expansion, descendant move guard, parent options, hrefs, graph clamps/layout/neighbors, direction drafts, relative direction, error mapping, fetch wrapper |
| `apps/web/components/topics/topic-views.test.tsx` | **3/3 passed** — nested tree rendering, collapse, selection, archived exclusion, symmetric vs directed SVG edges/markers/aria |
| `apps/web/tests/topics.spec.ts` | **3/3 passed** — hierarchy browse/expand/create/edit/move/archive/restore; graph selection/type conversion/duplicate/cycle/create/delete; member permission controls |

Playwright ran against real Next.js + PostgreSQL with a system Chromium because this environment could not download the bundled browser. The committed spec uses the normal Playwright config; the temporary local browser-path config was removed.

### Regression suites

| Suite | Result |
|---|---|
| `apps/web` unit/API | **67 files / 691 tests passed** |
| `packages/core` | **9 files / 65 tests passed** |
| `packages/db` unit | **21 passed**, 61 real-DB tests skipped by design without URLs |
| P2-T03 real PostgreSQL | **29/29 passed** |
| P2-T01 real PostgreSQL | **17/17 passed** |
| P2-T02 real PostgreSQL | **15/15 passed** |
| `packages/storage` | **2/2 passed** |
| Next production build | Passed; `/topics` and `/topics/graph` emitted |
| `pnpm -r lint` / typecheck | All workspaces passed |
| `git diff --check` | Exit 0 |

The full pre-existing Playwright suite was not run; the new P2-T04 browser spec was run end-to-end and existing non-browser regression suites passed.

## 10. Known limitations

1. **Custom SVG graph, not a full graph canvas.** No pan/zoom/drag or force simulation; nodes are placed on deterministic distance rings. This fits the bounded backend view and avoids a new dependency, but very dense rings are visually crowded.
2. **Hierarchy is fully loaded per render.** Expansion is client-only, but the initial server read is the whole workspace list; no virtualization for very large topic sets.
3. **Reordering is a numeric sibling-order field.** The backend has no atomic reorder endpoint, so there is no drag-and-drop reorder.
4. **Associated papers are read-only here.** The task requires displaying existing associations; add/remove remains on paper workflows.
5. **Relation list is bounded by the existing 500-row API limit**, and graph nodes by the existing 200-node limit. The UI reports graph truncation.
6. **No visual/screenshot regression suite.** Logic, static rendering and primary browser flows are covered.
7. **Archived-workspace pages** are normally not reachable through the session-default resolver (it selects active workspaces); the read-only banner is defensive, while API authorization remains the enforcement point.

## 11. Deferred work

- **P2-T05:** legacy dual-write, `?topic=` subtree filtering, AI classification against canonical topics, library chip/breadcrumb integration. **Not started.**
- **P2-T06:** deprecation decision, legacy-field closure, full P2 exit validation. **Not started.**
- Graph visualization polish (pan/zoom, drag, minimap), topic drag-and-drop reorder, paper association editing from the topic panel, and a visual regression suite are outside P2-T04 scope.

## 12. Final Git state

| Item | Value |
|---|---|
| Branch | `feat/llm-api-key-encryption` (unchanged) |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` (unchanged) |
| Staged files | 0 |
| Tracked modified files | 62 (61 pre-existing + `apps/web/vitest.config.ts`) |
| Tracked deleted files | 3 (pre-existing) |
| Untracked entries in `git status --short` | 77 (71 pre-existing + 6 new task paths) |
| Untracked files expanded | 163 (149 pre-existing + 14 new task files) |
| `git diff --check` | Clean (exit 0) |

Task-created files:

- `apps/web/app/(dashboard)/topics/page.tsx`
- `apps/web/app/(dashboard)/topics/graph/page.tsx`
- `apps/web/app/(dashboard)/topics/loading.tsx`
- `apps/web/components/topics/topic-subnav.tsx`
- `apps/web/components/topics/topic-tree.tsx`
- `apps/web/components/topics/topic-hierarchy-view.tsx`
- `apps/web/components/topics/topic-graph-view.tsx`
- `apps/web/components/topics/topic-graph-canvas.tsx`
- `apps/web/components/topics/topic-views.test.tsx`
- `apps/web/lib/topic-ui.ts`
- `apps/web/lib/topic-ui.test.ts`
- `apps/web/lib/topic-client.ts`
- `apps/web/tests/topics.spec.ts`
- `docs/architecture/P2-T04-REPORT.md`

Task-modified existing files:

- `apps/web/components/app-shell.tsx` (pre-existing modified file; added Topics nav)
- `apps/web/messages/en.json`, `apps/web/messages/zh.json` (pre-existing modified; added copy)
- `apps/web/vitest.config.ts` (test include patterns)
- `docs/architecture/DATA_MODEL.md`, `docs/architecture/P2-knowledge-hierarchy-plan.md` (pre-existing untracked docs)

Everything else in the working tree was already present. Nothing was staged, committed or pushed.

---

## Final status

**P2-T04 COMPLETE**

Hierarchy navigation and semantic graph exploration are implemented as separate, integrated workspace routes using the existing backend APIs and authorization. Symmetric and directed relationships are visually and semantically distinct, and converting `RELATED_TO → PREREQUISITE_OF` requires an explicit user-selected direction. Tests, typecheck, build and documentation are complete; P2-T05 and P2-T06 were not started.
