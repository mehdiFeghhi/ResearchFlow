# ResearchFlow — Product-Wide UX/UI Engineering, Audit and Functional Validation

**Date:** 2026-12-15  
**Scope:** The complete ResearchFlow Workstation, Research Journey, per-node reports and time tracking  
**Branch:** `feat/workstation-ux-audit`  
**Base:** `5c8102b` — `carpet-spatial-evolution-v1` (current Persian carpet foundation over `main`)  
**Implementation commits:** `9382b8b`, `8f8c824`, `ca23197`  
**Evidence/spec commit:** `07b9852`  
**Status:** implemented, tested in a real browser, production-built, and documented. Not merged or pushed.

---

## 1. Executive summary

ResearchFlow now behaves as one coherent collaborative research workstation rather than a collection of admin surfaces around a graph demo. The work in this cycle covered four foundational product capabilities and a complete route-level UX pass:

1. **Multiple canonical Journeys per Workspace.** A new `Journey` container is the durable parent of researcher paths. A Workspace can host several independent Journeys with different collaborators while every Paper, Task, Topic, Report or Finding remains a single canonical resource.
2. **User-controlled spatial organization.** Nodes can be dragged on the Persian carpet or nudged with the keyboard. Positions are persisted in a new `JourneyNodeLayout` model with shared and personal scopes, optimistic concurrency, undo/redo and reset. The automatic layout remains deterministic and collision-aware.
3. **A real per-node Report experience.** The canonical `ReadingReport` model now anchors to any supported node family and stores structured sections. A Report tab in the Journey inspector supports read, create, edit, save, publish, author attribution, status and completion, with the existing Workspace/ResearchOutput permissions.
4. **Practical time tracking.** The timer is visible at every breakpoint, can be started from a Task, keeps one canonical active session, supports pause/resume/stop and description edits, and feeds a redesigned Journal and reporting overview (today, this week, total tracked, manual vs automatic, projects, tasks and recent sessions).

The product-wide pass also fixed concrete layout defects found in the audit: the sidebar's Settings entry clipping at 900 px, mobile Projects page overflow, Activity reports mobile overflow, Journey header controls escaping the viewport at 1280–1366 px, the start-activity dialog being trapped by the sticky header's backdrop filter, and an empty Journey with no next action. The Agent-disabled state now explains the deployment state and offers useful next steps.

### Final validation snapshot

| Gate | Result |
|---|---|
| Repository-wide TypeScript (`pnpm -r lint`) | **PASS** — 4 workspaces |
| Repository-wide unit/integration tests (`pnpm -r test`) | **PASS** — 200 files, 1,695 tests; 50 files/527 tests skipped by existing DB-gated suites |
| Production build (`next build`) | **PASS** |
| Existing Journey E2E | **PASS** — 5/5 |
| Existing Activity Journal E2E | **PASS** — 2/2 |
| New Journey positioning/report/multi-Journey E2E | **PASS** — 3/3 |
| New time-tracking UX E2E | **PASS** — 3/3 |
| Responsive matrix (9 routes × 9 viewports) | **PASS** — 81/81, zero document-level horizontal overflow |
| Browser console/page errors in captured workflows | **0** |
| Localization (6 locales, RTL and LTR) | **PASS** — no raw message keys, no overflow |
| Accessibility smoke checks | **PASS** — labels, accessible names, H1s, focus-visible rule, keyboard report tab, dialog focus/Escape |
| Hardware-GPU FPS | **NOT VERIFIED** — only SwiftShader software rendering available |

---

## 2. Initial repository and architecture state

- Canonical repository: `/home/mehd/Researcher_Lab/ResearchFlow` on `main` at `d4f2578`.
- The Persian Carpet work was not on `main`; it lived on `feat/cinematic-research-universe` at `5c8102b`, which is the stated visual foundation and the base for this audit. A separate worktree/branch was created at `/home/mehd/Researcher_Lab/worktrees/active/workstation-ux` to avoid disturbing existing worktrees or the untracked consolidation report in the primary worktree.
- Stack: Next.js 15 App Router, React 19, TypeScript, Tailwind, Prisma/PostgreSQL, Three.js, next-intl, Playwright, Vitest.
- Product model before the change: `JourneyPath` was Workspace-scoped and described as one shared Journey with researcher paths. There was no Journey container, no persisted spatial position model, no structured node report, and time tracking existed as a capable but visually dense legacy journal.
- The demo database was recreated from migrations and `seed-experience-demo.ts` during evidence capture, so the screenshots represent a clean reproducible dataset with two independent Journeys and four collaborators.

### Data model changes

- `Journey` (new): Workspace-scoped collaborative container; name, description, creator snapshot, archive state.
- `JourneyPath.journeyId` (new, required): composite FK to `Journey(workspaceId, id)`; existing paths backfilled into one deterministic default Journey per affected Workspace.
- `JourneyNodeLayout` (new): shared/personal placement, bounds, version and updater snapshots.
- `ReadingReport.subjectType` / `subjectId`: validated canonical node anchor; `paperId` remains the Library-paper anchor and is mirrored for PAPER reports.
- `ReadingReport.sections`: structured section document.
- Activity enum values for Journey lifecycle/layout plus the existing report activity types.
- `ActivityType` vocabulary extended and report/query filters extended without creating parallel report or activity models.

The migration is additive and backfills existing paths in place. It was applied successfully to the demo database and the production build was generated from the resulting schema.

---

## 3. Complete route inventory

### 3.1 Application pages

| Route | Purpose / workspace context | Permission context |
|---|---|---|
| `/` | Session entry / redirect to Today or onboarding | authenticated |
| `/login` | Sign in | public |
| `/bootstrap` | One-time first-user bootstrap | public if uninitialized |
| `/forgot-password` | Password reset request | public |
| `/reset-password/[token]` | Password reset completion | public token |
| `/onboarding` | Create/join first Workspace | authenticated |
| `/invite/[token]` | Invitation acceptance | public token |
| `/no-access` | Access denial | authenticated |
| `/today` | Workstation overview, daily research frontier | session-default Workspace |
| `/library` | Research Library catalog and filters | session/default Workspace, Library access |
| `/library/[resourceId]` | Authorized Library bridge to canonical paper | resource authorization |
| `/library/[resourceId]/manage` | Library resource management | owner/admin or scoped permission |
| `/papers/[paperId]` | Paper reader/workspace | Workspace Paper access |
| `/projects` | Legacy project list | session-default Workspace |
| `/reports` | Reading reports and findings | D-02 visibility |
| `/tasks` | Legacy human task surface | Workspace membership |
| `/today`, `/topics`, `/topics/graph`, `/search`, `/conferences`, `/researchers`, `/contributions` | Research/network surfaces | Workspace membership |
| `/settings`, `/settings/general`, `/settings/labels`, `/settings/preferences`, `/settings/llm`, `/settings/embedding`, `/settings/agent`, `/settings/notifications`, `/settings/members` | Workspace and personal settings | role-dependent |
| `/w/[workspaceId]/journey` | Research Journey Atlas, Graph, Tree, Timeline, Outline, Manage paths | Workspace membership; owner-only path mutation |
| `/w/[workspaceId]/journey/art-direction` | Carpet concept studio and art-direction comparison | Workspace membership |
| `/w/[workspaceId]/projects` | Workspace-authoritative Projects | Workspace membership |
| `/w/[workspaceId]/projects/[projectId]` | Project detail, activity, tasks | Workspace membership; management role |
| `/w/[workspaceId]/work/tasks` | Workspace Task Manager with detail/board/list/table | Workspace membership; assignment rules |
| `/w/[workspaceId]/agent` | Research Agent console | agent runtime + Workspace membership |
| `/w/[workspaceId]/activity` | Research Work Journal and timer | Workspace membership |
| `/w/[workspaceId]/activity/reports` | Time reporting | personal; project/task; workspace for OWNER/ADMIN |

### 3.2 API families

The application contains 120+ route handlers. The ones changed or newly added in this cycle:

| API | Behaviour |
|---|---|
| `GET /api/w/:ws/journey` | Snapshot; accepts `journeyId`, `layout=shared|personal`, `includeArchived`, `nodeLimit`; backward compatible without `journeyId` |
| `GET/POST /api/w/:ws/journeys` | list/create canonical Journeys |
| `PATCH /api/w/:ws/journeys/:id` | rename/describe/archive/restore, creator or OWNER/ADMIN |
| `PUT /api/w/:ws/journeys/:id/layout` | save one or many positions with optimistic versions |
| `DELETE /api/w/:ws/journeys/:id/layout` | reset a scope or one node |
| `GET /api/w/:ws/node-reports` | visible per-node report bundle + permission flags |
| `GET/POST /api/w/:ws/reports` | report list/create with optional subject anchor and structured sections |
| `GET/PATCH /api/w/:ws/reports/:id` | canonical report read/update with sections |
| `GET /api/w/:ws/inspect` | now adds the canonical Journey relation when a resource is on a path |

All other APIs remain in their existing authorization-scoped route families (papers, documents, library, tasks, projects, topics, findings, discussions, members, invitations, agent, activity, health, cron and internal tool routes).

---

## 4. UX audit findings

### What already worked

- The Midnight Atlas shell, typography, focus-visible style, skip link, dense information hierarchy and the Persian carpet language are coherent and distinctive.
- All major routes already had loading/empty/error states or were given them during this pass.
- Authorization is consistently server-side; the inspector, Journey and activity APIs re-resolve Workspace permission rather than trusting client state.
- The carpet already had a stable automatic layout, shared-resource deduplication, path focus, reduced motion, camera presets and disposal.

### Problems found and addressed

| Finding | Severity | Resolution |
|---|---|---|
| Journey header controls escaped the viewport at 1280–1366 px because the whole row was a horizontal scroll strip with no visible affordance | High | Header row and tablist wrap; layout controls moved into a compact canvas toolbar |
| Sidebar Settings entry clipped behind the footer at 900 px | High | Tightened rail spacing/padding so all destinations fit at 900 px and scroll clearly at 768 px |
| Projects page overflowed at 360–390 px | High | `min-w-0`/`w-full` flex fixes; form labels wrap and table remains an inner scroll region |
| Activity reports overflowed at 360–390 px after adding report cards | High | `min-w-0` on report cards; tables scroll inside their card |
| Start activity dialog was positioned inside the sticky blurred header (fixed-position containing block) | High | Dialog (and timer/idle/context overlays) now render through a body portal; focus and Escape verified |
| Empty Journey had no explanation or primary action | Medium | Centred empty state with Manage paths (and optional show-all action) |
| Agent disabled state was a single line of text | Medium | Explanatory empty state with settings and task links |
| Workshop switcher left half the rail empty and truncated names | Low | Full-width switcher; truncation only where necessary |
| Journey drag had no affordance, persistence, undo or keyboard alternative | Critical product gap | Selected-node drag handle, nudge pad, Arrow keys, collisions, save status, undo/redo/reset |
| No canonical per-node report | Critical product gap | Details/Report tabs with structured sections and existing permissions |
| Timer was hidden on small screens and lacked Task integration | High product gap | Always-visible compact shell timer, Task track-time panel, pause/resume/stop, single active timer semantics |
| Activity reporting had no meaningful manual-vs-automatic view or today/week/total overview | Medium | Report overview, quick presets, source split, project/task bars |

---

## 5. Layout and dimension audit

### Shell

| Dimension | Result |
|---|---|
| Desktop rail | 272 px, fixed, scrollable nav; 64 px top bar |
| Main content | max 1560 px, responsive 16/24/32 px gutters |
| Journey path rail | 252 px desktop; slide-over at narrow widths |
| Journey detail rail | 320 px at ≥1280 px; bottom sheet below |
| Inspector | 420 px right drawer with overlay and focus management |
| Journey selector | 360 px menu, capped to viewport |
| Layout toolbar | compact overlay in the canvas (bottom start on desktop/mobile); no longer competes with header tabs |
| Timer | compact 32–36 px pill in the shell, active at every breakpoint |
| Tables | inner `overflow-x-auto` regions; document width never overflows |

The full responsive matrix at **1920×1080, 1600×900, 1440×900, 1366×768, 1280×800, 1024×768, 768×1024, 390×844 and 360×800** reported **81/81 pass**. The audit intentionally distinguishes a table that scrolls inside its card from a document-level overflow; no route produced document-level horizontal overflow.

Visual checks found and corrected:
- header tab/toolbar collision at laptop widths;
- clipped sidebar destination;
- modal trapped in the sticky header;
- Journey status/note overlap (status pill now replaces the note while active);
- two-card reports page min-width pressure on phones;
- start dialog losing its heading above a sticky header containment block.

---

## 6. Design-system findings

The existing Midnight Atlas tokens remain the system of record. This cycle did not fork a second design language.

- Buttons now consistently use semantic token surfaces (`border-border/70`, `bg-accent`, `text-[#04121a]` on luminous accent) in the changed surfaces. Legacy `bg-white` compatibility continues to map to raised navy for untouched legacy screens.
- Inputs in new/modified forms use `border-control/60`, `bg-canvas/60` or `bg-surface/70`, visible labels, and `h-9` controls. The start dialog uses a proper raised dialog surface rather than a white island.
- Status is never encoded by colour alone: timer state has text + dot, reports show status labels, review state shows text, shared resources retain ring + text.
- New surfaces use the existing spacing scale and radius roles (controls 6 px, cards 8 px, overlays 12–16 px). The Activity and Journey panels use `min-w-0` to keep dense grids responsive.
- `ShellIcon` remains the single stroke-consistent icon family; no emoji is used as an interface icon. The drag handle uses a typographic grip mark with an accessible label.
- Focus-visible remains a global 2 px accent outline; keyboard and dialog focus checks passed.
- The Agent disabled state and Journey empty state now use the same card/empty-state composition as other research surfaces.

---

## 7. Implemented UI improvements

- **Workstation shell:** always-visible timer, compact mobile header, clear workspace context, tightened rail, full-width workspace switcher.
- **Today/Library/Tasks/Projects/Topics/Search/Settings/Conferences/Researchers/Contributions:** opened at every required viewport; content, hierarchy and overflow verified. Projects mobile layout and table/card containment repaired.
- **Inspector:** Journey relation added for canonical resources on a path, making the resource → Journey → Node → Report path discoverable from Library/Paper/Task/Report/Finding inspection.
- **Agent:** meaningful disabled state with settings/task links; active runtime remains deployment-dependent.
- **Journey:** multiple-Journey selector, new-Journey form, empty state, path rail, layout toolbar, drag/nudge/undo/redo/reset, report tab, status/error feedback.
- **Activity:** redesigned Journal first screen, persistent shell timer, Task track-time panel, six-metric dashboard, weekly project bars, recent sessions, job/entry source split, today/week/total reports, manual entry validation.
- **Dialogs/drawers:** start-activity and timer overlays portal to the body; Escape and initial focus verified. Inspector/command palette remain keyboard accessible.

---

## 8. Research Journey improvements

- Preserved the Persian carpet identity: infinite field, Tabriz composition, Toranj/Lachak, Eslimi/Khataei/Boteh, woven relief, silk ribbons, glass/silk materials, family-specific node forms, researcher thread colours/stitches and shared ports.
- Added the canonical container layer without duplicating any resource. The Journey selector now lists Journeys first and the current Journey's paths second.
- Added deterministic shared/personal placement, collision-aware automatic layout, live thread updates after a move, save-state feedback and keyboard alternatives.
- Added a Report tab to the node detail rail; selection and report editing survive tab switching and node context.
- Empty and error states are explicit and recoverable.
- View switching (Atlas, Graph, Tree, Timeline, Outline, Manage paths) still operates over the same snapshot and never creates a mock entity. Only the Atlas is spatial/persisted; the 2D views retain deterministic 2D projections because their coordinate systems are not the carpet.

### Collaboration/personal semantics

- **Shared layout** is the Journey-level collaborative arrangement; any active Workspace member may change it while the Workspace is writable.
- **Personal layout** is stored under `user:<viewerId>` and never affects collaborators. Personal rows do not leak to another viewer.
- **Different views:** Atlas layout is persisted; Graph/Tree/Timeline/Outline are computed views, not competing spatial canvases.
- **Save semantics:** each placement is saved explicitly at drop/nudge; no fake local-only persistence.
- **Conflicts:** optimistic versions return `409 LAYOUT_CONFLICT`; the UI exposes the error and can close/retry. The two-user probe verified stale shared save conflict and personal/shared isolation.

### Interaction details

- Drag affordances: hover cursor, selected-node handle, elevated/selected rings and updated labels.
- Dragging feedback: selected halo/beam, live node/edge rebuild, `Saving position…` status.
- Saving feedback: `Position saved`; errors show inline with close/retry.
- Undo/redo: full-scope layout snapshots, including return to automatic placement.
- Reset: clears only the current scope; Reset view remains a separate camera action.
- Keyboard: handle Arrow keys, Shift for a larger step; nudge pad in Details; report tabs are Enter-activatable.
- Touch: Pointer Events cover touch; the canvas uses `touch-none`; orbit is suspended during node drag.
- Performance: position changes reuse the existing instanced carpet scene; geometry/material/LOD/disposal architecture is unchanged.

---

## 9. Node-positioning architecture and behaviour

### Model

`JourneyNodeLayout` is the canonical record of deliberate placement:

```
workspaceId, journeyId, ownerKey ("shared" | "user:<id>"), ownerId,
entityType, entityId, x, z, version, updatedById, updatedByNameSnapshot,
createdAt, updatedAt
UNIQUE(journeyId, ownerKey, entityType, entityId)
```

- `y` is derived from canonical Journey state; status still controls relief. This keeps the carpet's elevation grammar meaningful.
- Positions are bounded to ±120 world units and rounded to three decimals.
- Deleting rows returns nodes to the deterministic auto layout. Shared and personal scopes are independent.

### Automatic layout

The automatic layout is computed from canonical type regions, golden-angle distribution, status elevation and a key hash; a bounded relaxation pass enforces minimum separation. It is deterministic for a given resource set and does not use random placement.

### Drag and save flow

1. Pointer down on a node captures the node and a horizontal plane at its elevation; orbit is suspended.
2. Pointer move maps screen motion to world X/Z, preserving the grab offset.
3. The parent updates a preview layout; connected threads and ports rebuild from the new positions.
4. On drop, `resolveNodeCollision` pushes the moved node out of overlap.
5. `PUT …/layout` saves the position with the version last seen.
6. Success replaces the saved layout and closes the preview; failure restores the last saved state and reports the error.
7. Reload/new session reads the persisted row.

### Conflict and permissions

- Shared: any active member in a writable Workspace; owner/admin are not privileged over another researcher's personal layout.
- Personal: only the viewer's `user:<id>` rows; not readable or mutable by another participant.
- Stale versions reject; no last-write-wins overwrite.
- Server activity records layout lifecycle with ids/scope only.

---

## 10. Per-node Report implementation

### Canonical relationship

A node report is a `ReadingReport`, not a second report model.

- PAPER: `paperId` + mirrored `subjectType=PAPER`/`subjectId`.
- TASK/TOPIC/FINDING: validated `subjectType`/`subjectId`; the subject is re-authorized on every read/write.
- REPORT: the node is the canonical ReadingReport row; its Report section edits the row itself.
- Legacy paper-linked reports without mirrored subject fields remain readable and are merged into the PAPER node report list.

### Editor UX

- Details | Report tabs in the Journey inspector; selection context is retained.
- Visible title, structured section textareas, narrative body for REPORT, visibility (create only), author, status, last updated, completion percent and section filled/empty indicators.
- Save state (`Saving…`, `Saved`, `Unsaved changes`, error), explicit Publish when the author/moderator has permission, and save-before-publish guard.
- New-report creation from an empty state or `New report`; one report can be selected when multiple exist.
- Server errors return a visible alert with Retry; a route-level failure screenshot is captured.

### Responsibility and permissions

- Existing canonical ResearchOutput rules are authoritative:
  - any active Workspace member may create a report;
  - authors edit their own reports;
  - OWNER/ADMIN may moderate WORKSPACE-visible reports;
  - PERSONAL reports remain author-only under D-02;
  - Task assignment identifies operational responsibility for task work, but report authorship is attributed through the canonical report author snapshot. No parallel ACL was introduced.
- Verified with author Ava and member Lina: read shared report, read-only UI, 403 on unauthorized PATCH; member authored her own separate task report through the canonical endpoint.

---

## 11. Time-tracking UX improvements

### Primary timer

- Always visible in the shell on desktop and mobile when active; compact but not dominant.
- Shows elapsed clock, task/project/description, running/paused dot, Pause/Resume, Stop and Journal link.
- When idle, the same space provides Start activity.
- The canonical server rejects a second active timer; the UI never offers a duplicate Start while running.
- Pause/resume and server-authoritative duration survive refresh.

### Task integration

- Task detail contains a `Track time on this task` panel: start, elapsed, editable description, Pause/Resume/Stop, journal link and a clear warning if another task's timer is running.
- Existing recorded/awaiting-review task activity summary remains below it, so task evolution and time history stay in one view.
- Start uses the existing ActivitySession/task assignment/project validation; automatic tracking semantics were not changed.

### Journal

- Metrics: Today recorded/confirmed/this week/total tracked/awaiting review/unassigned.
- Active timer card with existing paused/running states and task/project/category association.
- This-week-by-project bars from canonical report data.
- Recent sessions with source, task/project, duration and review state.
- Manual entry remains explicit, validated, and confirmations are separate from timer sessions.
- Manual entries start confirmed; timer/context-assisted entries remain pending review.

### Reporting

- Today / This week / This month / All time quick presets and a personal overview strip.
- Scope/project/task/category/member/source/review filters, CSV export.
- Grouped project/task/member/category tables with proportional bars.
- Source card distinguishes manual vs automatic entries.
- Latest sessions/day chart answer real “where did time go?” questions rather than decorative charts.

---

## 12. Localization and RTL validation

All six supported locales were rendered in the actual browser: English, Simplified Chinese, Persian, Arabic, French and German.

| Check | Result |
|---|---|
| `lang` and `dir` | Correct: `fa`/`ar` = RTL, others LTR |
| Journey selector, layout toolbar, drag handle, report editor | No raw message keys |
| Localized drag handle | Persian `کشیدن`, Arabic `سحب`, Chinese `拖动`, French `Glisser`, German `Ziehen` |
| Report title/sections after locale change | Loaded correctly (no raw keys) |
| Activity/journal heading | Localized in all six (`Research Work Journal` / `科研工作日志` / `دفتر کار پژوهشی` / `سجل العمل البحثي` / `Journal de travail de recherche` / `Forschungstagebuch`) |
| Horizontal overflow in RTL/LTR | None |
| Browser errors | 0 |
| Notes | Legacy Persian/Arabic/French/German catalogs remain partial by design; untranslated legacy namespaces fall back to English. The new Journey, report and main timer/journal strings have translations in all six catalogs; Activity received a focused partial translation in fa/ar/fr/de for the new timer/reporting surface. |

RTL inspection confirmed mirrored rail, selector, report rail, inspector, forms, tables and toolbar; icons that encode direction use logical classes (`rtl:rotate-180` where applicable). Mixed-language resource titles remain readable via natural bidi behavior.

---

## 13. Accessibility findings

- Global focus-visible rule remains present; keyboard focus is visible on links, buttons, inputs, tabs and the drag handle.
- Custom route audit found:
  - one visible H1 per audited route;
  - zero visible form controls without a wrapping/for/aria label;
  - zero visible buttons/links without an accessible name;
  - zero visible images without alt text;
  - correct `lang`/`dir` on all routes.
- Keyboard checks:
  - Report tab reachable and activated with Enter;
  - drag handle ArrowRight nudge persisted;
  - Start-activity dialog focuses the description and closes on Escape;
  - command palette and inspector retain their existing Escape/focus handling.
- Colour is not the sole status signal in changed surfaces: text labels accompany timer state, review state, report status and Journey state.
- Dense Workstation target sizes are 28–36 px for secondary icon controls and larger for primary actions; this meets the 24 px minimum but is below the 44 px mobile recommendation for some compact controls. This is documented rather than hidden.

No automated axe-core dependency was added; the checks above are DOM/role/name/focus-based and were combined with visual inspection. A full automated WCAG audit remains a limitation.

---

## 14. Responsive testing results

`docs/audits/validation/ux-transformation/responsive.json` records 81 checks:

- Viewports: 1920×1080, 1600×900, 1440×900, 1366×768, 1280×800, 1024×768, 768×1024, 390×844, 360×800.
- Routes: Today, Library, Projects, Tasks, Reading reports, Activity, Activity reports, Journey, Agent.
- Result: **81/81 pass**, 0 page overflows, 0 load errors.

Representative evidence:
- Desktop 1440 workstation and Journey captures;
- tablet 768 Journey;
- mobile 390 Today/Tasks/Journey/selected Journey/Node report/Activity/Activity reports;
- mobile 360 Today;
- 1024/1280/1366 Journey after header wrapping.

Tables scroll within cards rather than forcing the document wide. Canvas priorities are preserved: decorative legend/notes disappear before the work surface; the Journey remains usable with 2D views and the Atlas fallback.

---

## 15. Browser test results

### Existing regression suites

- `tests/journey.spec.ts` — **5/5 pass** (bounded reads, private-resource absence, owner-only controls, all views, 390 px responsive).
- `tests/activity-journal.spec.ts` — **2/2 pass** (context timer, pause/resume/stop, canonical session/context rows, journal, manual entry/edit/delete, reports, cross-Workspace rejection).

### New acceptance suites

`tests/journey-positioning-report.spec.ts` — **3/3 pass**
1. Multiple Journeys switch and create without mixing paths; empty state visible.
2. Real handle drag saves, refresh persists, keyboard nudge, undo, reset, personal/shared isolation.
3. Per-node report create/save/reload/publish; member read-only view; member PATCH 403; member can author a task report.

`tests/time-tracking-ux.spec.ts` — **3/3 pass**
1. Task timer start, shell visibility, duplicate API rejection, refresh persistence, pause/resume/stop, canonical row.
2. Manual entry validation, journal persistence, reporting overview/all-time preset.
3. Mobile active timer / start dialog / Escape / no horizontal overflow.

### Browser and console health

- All captured workflows: **0 browser console errors, 0 page errors, 0 failed requests** in `docs/audits/validation/ux-transformation/console-errors.json`.
- Production server log did emit a pre-existing `window/document is not defined` module-evaluation warning from the PDF reader bundle when Next preloaded the paper route. The affected paper and Library-resource routes themselves returned HTTP 200, rendered their H1, and produced no browser errors. This warning predates the audited changes and was not remediated in this cycle (see limitations).

---

## 16. Screenshot index

All images are in `docs/audits/screenshots/ux-transformation/`.

| # | File | Evidence |
|---|---|---|
| 01 | `01-today.png` | Workstation Today overview |
| 02 | `02-library.png` | Library catalog |
| 03 | `03-projects.png` | Projects |
| 04 | `04-tasks.png` | Task Manager |
| 05 | `05-reading-reports.png` | Reading reports/findings |
| 06 | `06-agent.png` | Agent disabled deployment state |
| 07 | `07-topics.png` | Topics hierarchy |
| 08 | `08-search.png` | Search surface |
| 09 | `09-settings.png` | Settings |
| 10 | `10-journey-overview.png` | Journey overview, multiple nodes |
| 11 | `11-journey-selector.png` | Multi-Journey selector |
| 12 | `12-journey-empty-state.png` | Empty Journey with action |
| 13 | `13-journey-selected-node.png` | Selected node details |
| 14 | `14-journey-drag-in-progress.png` | Node drag interaction |
| 15 | `15-journey-rearranged.png` | Saved/custom layout |
| 16 | `16-journey-node-report.png` | Node report |
| 17 | `17-journey-report-editor.png` | Report editor/footer |
| 18 | `18-context-inspector.png` | Contextual inspector |
| 19 | `19-command-palette.png` | Command palette |
| 20 | `20-start-activity-dialog.png` | Body-portaled timer dialog |
| 21 | `21-task-detail.png` | Task detail |
| 22 | `22-task-active-timer.png` | Task + active shell timer |
| 23 | `23-journal-active-timer.png` | Journal with active timer |
| 24 | `24-activity-reports.png` | Full activity report |
| 24b | `24b-activity-reports-viewport.png` | Report viewport |
| 25 | `25-report-readonly-collaborator.png` | Collaborator read-only report |
| 26 | `26-mobile-today.png` | Mobile Today |
| 27 | `27-mobile-tasks.png` | Mobile Tasks |
| 28 | `28-mobile-journey.png` | Mobile Journey overview |
| 28b | `28b-mobile-journey-selected.png` | Mobile selected node / bottom sheet |
| 29 | `29-mobile-node-report.png` | Mobile report |
| 30 | `30-mobile-activity.png` | Mobile Journal |
| 30b | `30b-mobile-activity-reports.png` | Mobile reports |
| 31 | `31-tablet-journey.png` | Tablet Journey |
| 32 | `32-locale-{fa,ar,zh,fr,de}-journey.png` | All locales, Journey; fa/ar RTL |
| 33 | `33-locale-{fa,ar,zh}-report.png` | Localized report editor; fa/ar RTL |
| 34 | `34-locale-fa-activity-rtl.png` | Persian RTL Journal |
| 35 | `35-locale-zh-activity.png` | Chinese LTR Journal |
| 36 | `36-node-report-error-state.png` | Report error state |
| 37 | `37-mobile-360-today.png` | 360 px workstation |
| 38 | `38-paper-reader.png` | Paper reader route |
| 39 | `39-library-resource.png` | Authorized Library resource bridge |
| 40 | `40-project-detail.png` | Project detail |

Machine-readable validation: `docs/audits/validation/ux-transformation/` (`responsive.json`, `localization.json`, `accessibility.json`, `collaboration.json`, `performance.json`, `console-errors.json`).

---

## 17. Performance measurements

Measured on the final production build with Chromium + SwiftShader (software Vulkan), 1440×900, 21 Journey nodes:

| Measurement | Value |
|---|---|
| Canvas | 488×557 CSS px |
| WebGL renderer | ANGLE / SwiftShader Device (Subzero) |
| FPS sampled over 2.5 s | **9 FPS (software)** |
| DOMContentLoaded / load | 374 ms / 387 ms |
| Journey node count | 21 |
| Device pixel ratio | 1 |
| Hardware concurrency | 12 |

This is **not** hardware GPU performance. The 21-node carpet remains interactive and drag saves are responsive enough in this environment; the E2E suites completed without timeout on the production build. Hardware FPS, large-Journey drag smoothness and mobile GPU thermal behaviour remain unverified. Existing architecture still provides:
- instanced node and edge geometry;
- shared materials/textures with disposal;
- adaptive pixel ratio and low-quality path on software renderers;
- smooth LOD fades;
- visibility/intersection pausing;
- no permanent particle system.

The drag preview rebuilds the node/edge data group for each position update. This is acceptable for the measured 21-node demo but remains a candidate for optimization on much larger Journeys.

---

## 18. Remaining limitations

1. **Agent runtime** — disabled in this deployment. The Agent page, disabled state, actions and approvals UI were inspected, but live conversations/tool execution/approval decisions were not exercised.
2. **Hardware GPU performance** — unavailable. The 9 FPS result is SwiftShader software rendering and must not be read as hardware performance.
3. **Full historical Playwright suite** — the complete 60+ spec suite was not run in one pass; the existing suites directly affected by Journey and Activity were run, plus the new acceptance suites. Paper reader, Library-resource bridge and project detail were smoke-tested separately (HTTP 200, no browser errors).
4. **Full automated WCAG audit** — no axe-core dependency was added. DOM/role/name/focus checks and visual inspection passed; a complete tool-driven WCAG audit is still pending.
5. **Two-user simultaneous dragging** — conflict behaviour was verified through the canonical API (stale version → 409, personal/shared isolation) rather than two live pointer sessions; the client surfaces the conflict, but simultaneous drag UX was not visually stress-tested.
6. **Legacy partial locales** — Persian/Arabic/French/German catalogs remain partial by existing design. New Journey/report strings and the primary timer/reporting labels are translated; older legacy namespaces continue to fall back to English.
7. **Production server startup warning** — the PDF reader bundle's browser-global evaluation warning appears in the server log during prefetch/initialization. It does not prevent the paper or Library routes from returning 200 and did not appear as a browser error. It is pre-existing and outside the changed surfaces.
8. **Migration rollback** — the migration is additive with an in-place backfill; no down migration was authored or rehearsed.
9. **Large-Journey live drag** — the bounded 255-node backend contract is tested; continuous drag performance at that size was not measured.
10. **Touch gestures** — mobile layouts, timer start/stop, report tabs and empty states were tested at 390/360 px; multi-touch pinch/orbit gestures were not separately automated.

---

## 19. Exact commit hashes

| Commit | Role |
|---|---|
| `5c8102b` | Base: current Persian carpet foundation (`carpet-spatial-evolution-v1`) |
| `9382b8b389d09cb24f2775a3da9b8fbbd51f09f8` | Schema, migration, core Journey/activity/node-report primitives and unit tests |
| `8f8c82408435cfd7dd62bdc97c5afc8a970d8487` | Journey/multi-Journey/layout/report services, APIs, inspector relation |
| `ca23197271295cef8dc74ff31b16bff72b2e12e5` | Workstation UI, carpet drag/report tabs, timer UX, messages, E2E acceptance suites |
| `07b9852d001422712a80135a3da4758baa5e92bf` | Product experience spec, screenshots and machine-readable validation |
| `5160abbceb1eab9889a6c5bf59e06e44e99e73f0` | Comprehensive product-wide audit report |
| `c94caec03b9d74522d697a4b84a77bf7681508cd` | Deterministic browser-navigation waits so the existing and new E2E suites are stable under concurrent workers |

A final documentation update accompanies these commits on `feat/workstation-ux-audit`; the branch is not merged or pushed. The final HEAD is reported in the delivery response and in `git log -1` on the branch.

---

## 20. Final Git state

- Branch: `feat/workstation-ux-audit`
- Worktree: `/home/mehd/Researcher_Lab/worktrees/active/workstation-ux`
- Base: `5c8102b`
- All implementation, tests, spec, screenshots and validation files are explicitly staged/committed; no broad `git add -A`, reset, clean or force push was used.
- Existing worktrees and the primary worktree's untracked `docs/audits/LOCAL-REPOSITORY-CONSOLIDATION-REPORT.md` were not modified.
- The demo database is local test data, not repository state. Evidence screenshots were captured from a clean migration + seed.
- Final `git status` is clean after the documentation commit(s); the last code/test commit is `c94caec`. `main` was not modified, merged or pushed.
