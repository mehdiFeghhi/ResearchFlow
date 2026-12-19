# ResearchFlow UX/UI Audit and Improvement Blueprint

**Status:** Audit complete — documentation only. No application, runtime, schema, API, or test changes were made.
**Date:** 2026-11-30
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Audit basis:** Current working tree at the reviewed revision, including the uncommitted user work present when the audit started.
**Scope:** Product-wide UX/UI, interaction design, navigation, accessibility, responsive behavior, and a future experience direction consistent with the approved Document Intelligence (`D-33`–`D-36`), Citation/Phase 4, Knowledge Graph (`D-12`–`D-19`), and Agent Runtime (`D-39`–`D-47`) architecture.

> **Naming note (historical audit).** This audit was written when the UI still branded itself **Paper Viewer**; the product documentation called the platform **ResearchFlow**. The current UI now consistently uses **ResearchFlow** (including localized metadata and invitation headings; obsolete “Paper Viewer” strings in invitation/Feishu copy were removed in the v0.1.0 release package). This historical audit uses “ResearchFlow” for the product and “the current UI” for the pre-redesign implementation it reviewed.

---

## 0. How to read this report

Every material statement is labelled so that current behavior is never confused with a design recommendation or a planned capability.

| Label | Meaning |
|---|---|
| **[VERIFIED]** | Observed in the implementation, in the running application, or in existing tests/screenshots. |
| **[RECOMMENDATION]** | A proposed UX improvement. It is not implemented. |
| **[FUTURE]** | Approved product/architecture direction, but not implemented in the current UI. |
| **[NOT IMPLEMENTED]** | Explicitly absent from the current product. |
| **[BLOCKED]** | Depends on an approved but unbuilt substrate (Document Intelligence, Citations, Agent Runtime, graph traversal, etc.) or an open product decision. |
| **[DECISION REQUIRED]** | Cannot be designed safely until a named product/architecture decision is resolved. |

**Evidence discipline.** This audit inspected the actual routes, server pages, client components, API handlers, localization catalogs, feature tests, and existing screenshots. The app was also started locally against a disposable database to inspect the authenticated shell at multiple widths. The disposable database predated the `Project` migration, so the Library page could not render there; Library findings below are therefore based on source and the provided screenshots, not on that partial runtime render. This limitation is called out in §20.

---

## 1. Executive summary

### 1.1 What the product is today

The current implementation is a credible, thoughtfully built **collaborative paper-reading workspace**. Its strongest design decision is architectural and also a UX decision: the workspace, not the individual reader, owns the library, annotations, comments, AI intro, labels, topics, daily digest, and task history. The UI consistently expresses that model through shared reading state, shared annotation threads, visible authorship, and explicit personal/workspace visibility.

That foundation is real and should be preserved. The audit found many deliberate, high-quality details:

- A single PDF renderer across preview and library, rather than an iframe or a device-specific reader (`pdf-reader.tsx`, `pdf-annotator.tsx`).
- Precise text and area annotation, with anchored highlights, hover previews, deep links, and a keyboard-accessible confirmation dialog.
- A coherent visual token system: restrained palette, tinted shadows, one radius scale, global focus-visible styling, and reduced-motion handling.
- Strong empty-state and first-run guidance on Today and in several lists.
- Server-backed, URL-persisted task list/board state and library filter state.
- Accessible custom menus (`RowMenu`, `FilterDropdown`) with roving focus, Escape handling, and real DOM focus rather than an aria-activedescendant shadow cursor.
- Localization across two complete message catalogs, with careful CJK font fallbacks and IME handling.
- Robust Workspace authorization and personal/workspace visibility semantics. Most security work is invisible in the UI because it is correctly enforced server-side.

The product is therefore **not** a weak visual prototype. It is a good v1 collaboration tool whose information architecture, object continuity, and intelligence surfaces have not yet caught up with the breadth of features underneath.

### 1.2 The central UX finding

> **The product has more objects than the interface has a way to connect.**

A member can create a task, write a finding, annotate a paper, discuss a report, file a project, organize topics, and ask a paper-level AI chat. But the interface rarely lets that member move from one object to a related one:

- A paper page does not show the findings, reports, tasks, or topics that reference it.
- A finding links to a paper, but the paper does not link back to the finding.
- A task deliverable links to a paper or annotation, but a paper does not show the tasks waiting on it.
- A project page manages projects but is not a project workspace; it does not show the project’s papers, findings, tasks, or progress.
- A topic page lists papers and topic relations, but not findings, reports, tasks, or evidence paths.
- The “Contributions” page is an annotation/comment history, not a workspace activity or collaboration overview.
- The paper workspace is a reader with four tabs, not an integrated paper-intelligence surface.

This is why the product can feel simultaneously feature-rich and hard to navigate: **the user is asked to remember the relationships the UI does not display.**

### 1.3 Most important verified problems

1. **The global header breaks between 640 px and roughly 1,180 px.**
   - **[VERIFIED]** There are ten top-level items (`app-shell.tsx:23-34`).
   - **[VERIFIED]** At 1,024 px, the rendered navigation is 806 px wide starting at x=270, ending at x=1,077; the document scroll width is 1,077 px while the viewport is 1,024 px. The navigation overlaps the account controls in the screenshot captured during this audit.
   - **[VERIFIED]** The comment claiming the header “scrolls sideways” (`top-nav.tsx:46-50`) is not backed by an `overflow-x-auto` container. The header overflows the page instead.
   - **[VERIFIED]** Below `sm`, the Workspace switcher is hidden (`app-shell.tsx:45-48`) and the mobile menu does not include it (`mobile-nav.tsx:69-88`). The measured Workspace button at 390 px is 0×0. Mobile users cannot see or switch Workspace identity.

2. **Workspace context is not in the page URL.**
   - **[VERIFIED]** Dashboard pages use `getWorkspaceContext({ allowSessionDefault: true })` rather than a route Workspace (`app/(dashboard)/layout.tsx:10`; `papers/[paperId]/page.tsx:26`).
   - **[VERIFIED]** Links generated from tasks and reports include `?workspaceId=...` but the paper page only uses that value for deep-link validation; it does not resolve the page context from it (`papers/[paperId]/page.tsx:24-32`; `research-task-panel.tsx:1091-1101`; `research-outputs-panel.tsx:360-369`).
   - **Impact:** A shared link can open in the recipient’s current default Workspace, produce a 404, or show a different object. This undermines the collaborative premise and conflicts with the approved route-authoritative direction (`D-09`, `P0-product-decisions.md` §3.5).
   - **[BLOCKED]** The full fix is an application-wide route migration, not a cosmetic change.

3. **The primary “intelligence” surface is a four-tab reader, not a paper intelligence workspace.**
   - **[VERIFIED]** `PaperWorkspace` exposes exactly four tabs: Intro, Annotations, Comments, AI Chat (`paper-workspace.tsx:104`).
   - **[VERIFIED]** The document outline is only rendered inside the Intro/Analysis panel (`analysis-panel.tsx:44-94`). Switching to Annotations or Chat removes the outline.
   - **[VERIFIED]** There is no document hierarchy, element inspector, semantic relationship view, citation chip, or evidence path. Those capabilities are **[NOT IMPLEMENTED]**; the schema is only proposed in `DATA_MODEL.md` §12.
   - **Impact:** Reading, navigating, discussing, and asking are separate destinations rather than one continuous research activity.

4. **The current AI chat is a full-text chat, not a source-grounded Agent.**
   - **[VERIFIED]** The paper chat sends up to 60,000 characters of extracted paper text in the system prompt (`api/papers/[paperId]/chat/route.ts:60-76`).
   - **[VERIFIED]** It has no retrieval, page/region citations, evidence handles, tool activity, cancel/stop, regenerate, or save-to-finding path (`paper-chat.tsx`; `api/papers/[paperId]/chat/route.ts`).
   - **[VERIFIED]** Its only persistence action is “Save to comments” (`paper-chat.tsx:123-142, 192-204`).
   - **Impact:** Users cannot verify an answer against the PDF, continue from an answer into a finding or deliverable, or understand what the model used.
   - **[FUTURE]** The approved Agent Runtime, hierarchical retrieval, citations, and explicit publish flow are not implemented.

5. **Task management has strong domain rules but no task object page.**
   - **[VERIFIED]** `/tasks` renders a single client panel; there is no `/tasks/[taskId]` detail route.
   - **[VERIFIED]** Board cards expose only transitions and archive; they omit description, dependencies, deliverables, and any link to a task detail (`research-task-panel.tsx:407-487`).
   - **[VERIFIED]** The dependency picker is limited to tasks already loaded on the current page (`lib/research-task-ui.ts:266-283`), and the list is capped at 50 by default (`lib/research-tasks.ts:29`). A user cannot depend on a task that is not on the loaded page.
   - **Impact:** A task is a dense inline record, not an inspectable unit of work. At scale the board becomes a summary with no drill-down.

6. **The Library presents two parallel taxonomies and too many controls at once.**
   - **[VERIFIED]** The filter row combines time, source, saved-by, labels, project, reading state, and search (`library/page.tsx:446-478`), followed by a canonical Topic row and a second “Topics/Legacy tags” row (`library/page.tsx:512-576`).
   - **[VERIFIED]** The implementation literally exposes the internal term “legacy tags” when canonical topics exist (`library/page.tsx:539-541`).
   - **[VERIFIED]** Filtering is performed after fetching the full visible library in application code (`library/page.tsx:155-185`), with no pagination or sort control.
   - **Impact:** Users must understand the product’s migration history to organize their own library. At larger libraries, the page becomes slow and the filter row becomes visually dominant.

7. **Important pages have no route-level error boundary, no localized 404, and no global page title.**
   - **[VERIFIED]** There are loading files only for Today, Library, Conferences, and Topics; no `error.tsx`, `global-error.tsx`, or `not-found.tsx` exists under `apps/web/app`.
   - **[VERIFIED]** The root metadata is the single title “Paper Viewer” for every route (`app/layout.tsx:7-10`).
   - **[VERIFIED]** `/no-access` is hard-coded English even though the product has a Chinese catalog (`app/no-access/page.tsx:8-14`).
   - **Impact:** A failed query replaces the product with a framework error; browser history and assistive technology cannot distinguish pages; the bilingual experience breaks at a high-stress moment.

8. **Accessibility has strong foundations but critical gaps in the core reading workflow.**
   - **[VERIFIED]** Global `:focus-visible` styling, reduced motion, keyboard menus, and a focus-managed confirmation dialog are present (`globals.css:23-42`; `confirm-dialog.tsx:35-63`).
   - **[VERIFIED]** Creating an annotation is pointer-driven: text selection, hover hit-testing, and area drag (`pdf-annotator.tsx:905-965, 1105-1117`). There is no keyboard route to select text or create a page/passage annotation.
   - **[VERIFIED]** The paper workspace tabs are plain buttons without `role="tab"`, `aria-selected`, or `aria-controls` (`paper-workspace.tsx:579-596`).
   - **[VERIFIED]** Today has no `<h1>`; measured at runtime the page contains zero `h1` elements. Several other pages rely on client components for their only `h1`.
   - **[VERIFIED]** `text-muted` (`#657386`) on `canvas` (`#f1f4f9`) measures **4.38:1**, below WCAG AA 4.5:1 for normal text. The palette is mostly AA-clean on white; the failure is specifically the page-ground combination used for metadata.
   - **[VERIFIED]** 87 occurrences of `text-[11px]` and 29 occurrences of `text-[10px]` exist in product components. Several touch targets are 24–32 px (`RowMenu` 24 px, `PdfControls` 32 px, `MobileNav` 32 px).

### 1.4 Most important interaction opportunities

The highest-leverage improvements are not new features. They are continuity and framing:

1. **Make the Workspace explicit and URL-addressable.** A shared link should open the intended Workspace and object.
2. **Give every research object a page, a stable URL, and a relationship rail.** Paper, task, finding, report, topic, project, and annotation all need a canonical “home” with related objects visible.
3. **Turn the paper page into a reading workspace with progressive disclosure.** Keep the PDF central; make structure, context, and Agent available as contextual panels rather than equal tabs.
4. **Make the AI surface evidence-first.** Citations, source previews, tool activity, and explicit save-to-research-output are what make it a research Agent rather than a chatbot.
5. **Preserve the existing domain rules while improving task ergonomics.** No invented reviewers, approvals, or multi-assignee behavior.
6. **Consolidate navigation into task-oriented groups.** Ten equal tabs is a flat inventory, not an information architecture.

### 1.5 Proposed future product experience in one paragraph

A member enters a Workspace-scoped research workspace, sees what changed and what needs attention, and can move through four connected loops: **Discover → Read → Investigate → Produce**. Papers, topics, tasks, findings, reports, annotations, and Agent conversations are objects with stable URLs and visible relationships. The paper reader is a three-pane workspace: a structure tree on demand, the PDF at the center, and a context rail for summary, evidence, Agent, and discussion. The Agent is always aware of the current Workspace, paper, section, and selection; it shows its evidence and tool activity; answers can be saved explicitly as a finding, report note, annotation, or task deliverable. Knowledge exploration starts from hierarchy and search, then opens a focused relationship graph with provenance and paths, never a default hairball of every node. Tasks retain the approved single-assignee lifecycle while gaining a detail page, board drill-down, and contextual creation from papers, annotations, and findings.

---

## 2. Method and evidence

### 2.1 What was inspected

| Area | Evidence |
|---|---|
| Routes and pages | 26 `page.tsx` files under `apps/web/app`, including dashboard, auth, invite, onboarding, no-access, Today, Conferences, Researchers, Library, paper preview/workspace, Projects, Topics hierarchy/graph, Contributions, Reports, Tasks, and seven Settings routes. |
| API surface | 93 `route.ts` handlers under `apps/web/app/api`, including paper chat, annotations, comments, tasks, reports/findings, topics, contributions, and members. |
| Components | 71 non-test `.tsx` components under `apps/web/components`, including the PDF annotator, annotation sidebar, task panel, research outputs panel, topic tree/graph, workspace switcher, mobile nav, dialogs, menus, toasts, and forms. |
| Domain and architecture | `DOCUMENT_INTELLIGENCE.md`, `DATA_MODEL.md` §12, `AGENT_RUNTIME_ARCHITECTURE.md`, `DEVELOPMENT_ROADMAP.md`, `P0-product-decisions.md`, `P3-PRODUCT-DECISIONS.md`, `P4-IMPLEMENTATION-PLAN.md`, `P5-CLOSURE-REPORT.md`. |
| Styling | `globals.css`, `tailwind.config.ts`, and class usage across components. |
| Tests | 157 test/spec files under `apps/web`, including route, DB, component, and Playwright coverage. |
| Screenshots | Existing product screenshots in `assets/screenshots/`. |
| Runtime | Dev server on a disposable local test database; authenticated shell rendered at 390, 640, 768, 900, 1024, 1180, 1280, and 1440 px. |

**Dashboard routes inspected:** `/today`, `/conferences`, `/researchers`, `/library`, `/projects`, `/topics`, `/topics/graph`, `/contributions`, `/reports`, `/tasks`, `/papers/[paperId]`, `/settings/general`, `/settings/labels`, `/settings/preferences`, `/settings/llm`, `/settings/notifications`, `/settings/members`.

**Entry and account routes inspected:** `/`, `/login`, `/bootstrap`, `/forgot-password`, `/reset-password/[token]`, `/invite/[token]`, `/onboarding`, `/no-access`.

**Workflows inspected:** discovery via Today and Conferences; opening a preview versus a saved paper; reading and PDF navigation; text/area annotation; annotation threads and deep links; paper-level comments; paper AI chat; report/finding create/edit/publish/archive/share/discussion; task create/filter/board/list/assign/transition/dependency/deliverable/activity; topic hierarchy/relations/move/archive; topic graph exploration; project create/archive/filing; contribution history; workspace switching, members, preferences, LLM settings, notifications, login, onboarding, and no-access.

### 2.2 Runtime verification

The following measurements were taken from the running authenticated shell:

| Viewport | Document scroll width | Header navigation right edge | Workspace control |
|---|---:|---:|---|
| 390 px | 390 px | hidden | 0×0 (hidden) |
| 640 px | **1,077 px** | 1,077 px | 134×34 |
| 768 px | **1,077 px** | 1,077 px | 134×34 |
| 900 px | **1,077 px** | 1,077 px | 134×34 |
| 1,024 px | **1,077 px** | 1,077 px | 134×34 |
| 1,180 px | 1,180 px | 1,077 px | 134×34 |
| 1,280 px | 1,280 px | 1,077 px | 134×34 |
| 1,440 px | 1,440 px | 1,157 px | 134×34 |

At 1,024 px the header visibly overlapped the account controls. The root cause is structural: ten `shrink-0` top-level links, a Workspace switcher, brand, avatar, display name, and sign-out action are all placed in one non-wrapping row (`app-shell.tsx:42-68`).

### 2.3 Evidence caveats

- The screenshots in `assets/screenshots/` were captured before the current ten-item navigation existed. They show four or five top-level tabs, not the current ten. They remain useful for reading-workspace, library density, conference rows, and settings layout, but they are **not** evidence of the current shell.
- The local disposable database used for runtime inspection lacked the `Project` table. The Library route therefore raised a Prisma error in that database. This is an environment limitation, not a product defect; Library findings are supported by source and the existing screenshots.
- No production data, real user content, or live Workspace was used.
- This report describes the reviewed working tree. It does not treat planned capabilities in architecture documents as implemented.

---

## 3. Current product UX assessment

### 3.1 Maturity by area

| Area | Maturity | Assessment |
|---|---|---|
| Workspace collaboration | **Strong** | Shared library, annotations, comments, activity, roles, visibility, and attribution are real and coherent. The UI mostly communicates ownership and authorship well. |
| Reading experience | **Adequate** | The PDF, annotations, area selection, outline, and discussions are genuinely useful. The surrounding workspace is still tab-based and does not preserve reading context across tasks. |
| Navigation and IA | **Fragile** | Ten flat tabs, no grouping, no global search, no breadcrumbs, no Workspace-qualified URLs, and no relationship navigation. The shell breaks at common tablet/laptop widths. |
| Research outputs | **Partial** | Reports and findings exist with publication, discussion, and safe Markdown. They lack citations, relations UI, detail pages, filters, and links from papers/topics/tasks. |
| Task management | **Adequate foundation, weak ergonomics** | Strong permissions and lifecycle rules; no detail page, weak board drill-down, loaded-page-only dependencies, and very dense inline cards. |
| Knowledge organization | **Partial** | Topic hierarchy and semantic graph exist, but they are management-heavy and disconnected from findings, reports, and tasks. |
| Agent / AI | **Partial, not Agent** | A paper-level streaming chat exists. It is not source-grounded, does not expose evidence, and is not integrated with research outputs. |
| Visual design | **Good foundations, drifting execution** | Token discipline is above average. Typography and page frames have drifted; density and tiny text are recurring problems. |
| Accessibility | **Mixed** | Excellent focus/menu/dialog details, but critical keyboard, heading, contrast, touch-target, and error-boundary gaps. |
| Responsive design | **Fragile** | Content stacking is generally considered. The global shell and mobile Workspace identity are not. |

### 3.2 Strongest UX decisions to preserve

1. **Workspace as the default unit.** Shared annotations, comments, intros, labels, and activity are the product’s differentiator. Do not introduce private-first defaults that erode it.
2. **Explicit publication and visibility.** Reports and findings separate draft, publish, archive, and share; UI copy is careful about personal vs workspace. This should remain explicit.
3. **One PDF engine.** Preview and library use the same renderer, so a saved paper does not change behavior. This is a strong consistency decision.
4. **Small, deliberate interaction details.** IME protection, focus return, Escape handling, reduced motion, optimistic annotation creation, and the deep-link neutral notice are all worth keeping.
5. **Server-authoritative tenancy.** No UX recommendation in this report should move authorization into the client or make a client-supplied Workspace id authoritative.

### 3.3 The product’s core UX tension

The product simultaneously presents:

- a **reader** (PDF, annotations, comments, intro),
- a **library** (papers, labels, projects, topics),
- a **research workflow** (tasks, reports, findings, contributions),
- a **knowledge structure** (topics, relations, graph), and
- an **AI surface** (paper chat).

Each is individually understandable. Together, they are arranged as ten equal destinations. The user has to build the mental model of how they relate. The future design should make the relationships visible instead of adding more destinations.

---

## 4. Page-by-page findings

The following findings are current-state observations unless labelled otherwise. Priorities refer to the backlog in §14.

### 4.1 Global shell and navigation

**Routes affected:** all dashboard routes.

**[VERIFIED] Current behavior**

- Ten top-level items are rendered as one flat row: Today, Conferences, Researchers, Library, Projects, Topics, Contributions, Reports, Tasks, Settings (`app-shell.tsx:23-34`).
- The header is sticky and one line at every width (`app-shell.tsx:39-69`).
- The Workspace switcher is hidden below `sm` (`app-shell.tsx:45-48`).
- The mobile menu contains the same ten links and sign-out, but no Workspace switcher (`mobile-nav.tsx:69-88`).
- The header overflows between 640 and roughly 1,180 px, measured at 1,077 px content width on narrower viewports.
- At 1,024 px the navigation overlaps the account controls.
- There is no skip link, no global search, no command palette, no notification center, and no recent-object menu.
- Desktop `nav` has no accessible name (`app-shell.tsx:50`); multiple page-level navs exist elsewhere.
- Browser titles are identical for every route (`app/layout.tsx:7-10`).

**UX problem.** The shell communicates “inventory of features,” not “research workflow.” The overflow is a functional failure, not just a visual defect. Mobile users lose Workspace identity, which is the product’s core context.

**[RECOMMENDATION]** Replace the flat tab row with a grouped navigation model and a compact top bar. Keep the Workspace name, global search, Agent entry point, and account in the top bar. Move the remaining sections into a collapsible rail on wide screens and a bottom navigation / “More” sheet on mobile. Put the Workspace switcher inside the mobile menu and show the current Workspace in the mobile header or page header.

**Priority:** P0 for the breakage and missing mobile Workspace context; P1 for the grouped IA.

### 4.2 Today

**Route:** `/today`.

**[VERIFIED] Current behavior**

- The page shows a seven-day set of digests, with the lead digest expanded and older days as native `<details>` (`today/page.tsx:21-27, 150-322`).
- The lead card is headed by a date `<h2>`, not an `<h1>` (`today/page.tsx:168-170`). Runtime measurement found zero `h1` elements.
- Empty state is a clear first-run guide with a “Set research preferences” CTA (`today/page.tsx:131-148`).
- The digest list is a narrow, sticky aside on wide screens and stacks below the briefing on narrow screens (`today/page.tsx:156-269`).
- A digest progress banner handles in-flight and stalled runs (`today/page.tsx:123-129`).
- The page does not show the current Workspace name except in the global switcher (hidden on mobile).
- It does not surface task progress, recent findings, recent annotations, or a “continue reading” affordance.

**Strengths.** The briefing-plus-list composition is editorially strong. The empty state gives a next action instead of a blank screen. The date labeling avoids pretending an old digest is today’s.

**Problems.** The page has no page title in the accessibility tree; it reads as an untitled dashboard. The “Today” concept is only a digest feed, not a daily research cockpit. A returning user cannot see what changed in tasks, findings, or collaborations without leaving the page.

**[RECOMMENDATION]** Add a real page header with `<h1>Today</h1>` and a one-line orientation (“Research Team · Tuesday, …”). Add a compact “Continue where you left off” row and a “Research pulse” block showing assigned tasks, new findings/reports, and new workspace annotations. Keep the digest as the page’s main content, not its entire identity.

**Priority:** P1 for the page header and daily orientation; P2 for the pulse block.

### 4.3 Library

**Route:** `/library`.

**[VERIFIED] Current behavior**

- The page combines upload/link entry, view-mode toggle, six filter dropdowns, search, a canonical-topic chip row, a second topic/legacy-tag chip row, an active-filter summary, and paper rows (`library/page.tsx:434-685`).
- Filtering is performed in application code after fetching all visible `WorkspacePaper` rows (`library/page.tsx:116-185`). There is no pagination or sort control.
- The implementation distinguishes canonical `Topic` from legacy `WorkspacePaper.tags`; when canonical topics exist, it labels the second row “Legacy tags” (`library/page.tsx:512-576`).
- Rows show title, authors, date, source, PDF badge, saver, project, topic chips, and label chips (`library/page.tsx:601-659`).
- The row title is a link; labels are on the right. Actions such as reading state and removal live on the paper page.
- Empty states are filter-aware and offer “clear filters” (`library/page.tsx:660-683`).
- The page has a loading skeleton, but it mirrors only four filter controls while the real page renders six plus search (`library/loading.tsx`).

**Strengths.** URL-persisted filters, counts over the full vocabulary, a clear active-filter summary, and deliberate separation of row navigation from destructive actions. The empty states are better than most products.

**Problems.**

- The filter row is visually heavy and cognitively expensive. A user must decode time, source, saver, labels, project, state, canonical topics, legacy tags, and search.
- “Canonical topics” and “legacy tags” are implementation terms. A researcher should not need to know which taxonomy is canonical.
- There is no sort control and no pagination; the entire library is fetched and filtered in JS. The code itself flags this as a scale limitation (`library/page.tsx:155-160`).
- The empty library still offers upload, but the primary empty message is a sentence rather than a guided action.
- The loading skeleton does not match the real page at this point.

**[RECOMMENDATION]** Consolidate to one topic taxonomy in the UI. If legacy tags must remain, present them as “Tags” with a migration banner for admins rather than exposing the word “legacy.” Move secondary filters into a “Filters” popover with active-filter chips. Add sort (recently saved, publication date, title, reading state) and cursor pagination. Add a “Save view” affordance later. Keep the row density but make the title, topic, and saved-by relationships visually scannable.

**Priority:** P1 for taxonomy consolidation, sort, and scale; P2 for the filter popover and saved views.

### 4.4 Paper preview

**Route:** `/papers/[paperId]` when the paper is not in the library.

**[VERIFIED] Current behavior**

- Read-only preview with title, authors, identifiers, Scholar link, save-to-library, abstract/PDF, and generated intro (`paper-preview.tsx`).
- Uses the same `PdfReader` as the library for consistent rendering (`paper-preview.tsx:116-117`).
- Explains the read-only state and the intro lifecycle (`paper-preview.tsx:141-179`).
- The page does not show a Workspace name or a breadcrumb.
- The intro aside is a single scrolling card; there is no outline, chat, annotations, or related objects.

**Strengths.** Clear read-only framing, explicit save action, graceful no-PDF/no-abstract fallbacks, and a good use of the same PDF engine.

**Problems.** The only path forward is “Save to library.” There is no “open source,” “add to project,” or “create task” from preview. The header’s back behavior is history-dependent and can return to an unrelated page if the paper was opened from a shared link. The page still looks like the library reader, but with most of its tools removed; the visual transition is not explained beyond a small notice.

**[RECOMMENDATION]** Make the preview a first-class “inspect before saving” object with clear provenance and actions: save, add to project, create a reading task, and open source. Show a context line (“Opened from Conferences · SOSP 2026”). Preserve the paper’s identity if the user saves and is redirected into the library version.

**Priority:** P2.

### 4.5 Paper workspace and PDF reader

**Routes:** `/papers/[paperId]` in the library.

**[VERIFIED] Current behavior**

- A two-column layout: PDF and metadata on the left, a sticky 360 px sidebar on the right (`paper-workspace.tsx:410-553`).
- Four tabs: Intro, Annotations, Comments, AI Chat (`paper-workspace.tsx:104, 579-596`).
- The Intro tab includes the PDF outline and the generated intro. The outline is not available on other tabs (`analysis-panel.tsx:44-94`).
- Reading state sits above the tabs; labels, project, download, and remove are in the metadata card (`paper-workspace.tsx:487-511`).
- `j`/`k` navigate previous/next paper; `1`–`4` switch tabs (`paper-workspace.tsx:371-396`).
- Previous/next are not visible controls; they are keyboard-only (`paper-workspace.tsx:416-418`).
- The sidebar becomes a fixed `70vh` panel below `lg` (`paper-workspace.tsx:604`).
- The PDF pane is a fixed `calc(100vh - 3rem)` with an internal scroll (`pdf-annotator.tsx:1060-1070`; `pdf-reader.tsx:102-115`).
- There is no breadcrumb showing Library → Project/Topic → Paper, and no “related research” rail.
- The current tab is not URL-persisted except when a deep link selects annotations/comments (`paper-workspace.tsx:186-233`).

**Strengths.** The PDF is treated as the page’s protagonist. The sidebar’s fixed height keeps composers reachable. The annotation selection/scroll behavior is carefully engineered. The j/k and 1–4 accelerators are a thoughtful expert affordance.

**Problems.**

- The four tabs force a choice between reading context and working context. A reader who switches to Annotations loses the outline; a reader in Chat loses both outline and annotations.
- The tab controls are not semantic tabs. Keyboard and screen-reader users do not get tab roles or state.
- The only visible navigation back is a lone back arrow; there is no object trail.
- The design has no way to relate the paper to the rest of the workspace.
- The fixed-height nested scroll is awkward on phones: the page scrolls to the PDF, then the PDF scrolls internally, then the sidebar becomes another 70vh scroll region.
- The “Intro” label mixes a generated summary with a table of contents. The information architecture conflates “paper structure” and “generated interpretation.”

**[RECOMMENDATION]** Reframe the paper page as a reading workspace:

- Default **Read** mode: PDF center, compact context rail with Summary / Evidence / Agent / Discussion.
- **Explore** mode: structure tree on the left, PDF center, selected-element inspector on the right.
- **Ask** mode: persistent Agent panel beside the PDF, with selection context and evidence.
- Keep discussion and annotations as layers of the same paper object, not separate destinations.
- Make the outline persistent while reading, either in the left structure pane or as a collapsible drawer.
- Add a breadcrumb/context line and a “Related in this workspace” section.
- On mobile, offer a full-screen reader mode rather than nested viewport scrolling.

**Priority:** P1 for the breadcrumb, persistent outline, semantic tabs, and related rail; P2 for the full three-pane model; future work for Document Intelligence.

### 4.6 Annotations

**Route:** `/papers/[paperId]` → Annotations tab.

**[VERIFIED] Current behavior**

- Create via text selection or area selection; the selection tip offers labels and an optional first comment (`pdf-annotator.tsx:484-581`).
- Annotations support personal/workspace visibility, labels, sharing, delete, copy quote/image, sorting, filtering by label and author, page grouping, collapsed threads, and replies (`annotation-sidebar.tsx`).
- Hover preview over highlights shows author, labels, and first comment (`pdf-annotator.tsx:464-482, 1122-1139`).
- Deep links select annotations and focus comments, including collapsed threads (`annotation-sidebar.tsx:87-111`).
- The annotation card itself is clickable via an `article` `onClick`, but is not a button/link and has no `tabIndex` (`annotation-sidebar.tsx:321-338`).
- Creation has no “Ask AI about this,” “Create finding,” or “Create task” action; the tip is labels + comment only.
- Collaboration updates arrive by 30-second polling (`paper-workspace.tsx:168-171`).

**Strengths.** This is the strongest interaction in the product. The highlight, area selection, hover preview, label color, thread, deep link, and sharing model form a coherent annotation object. The area image copy is a genuinely useful detail.

**Problems.** Annotation creation is pointer-dependent. The annotation is not connected to findings, tasks, or AI. The only asynchronous update signal is a poll; there is no “new annotations” indicator or live state. The card click affordance is not keyboard-equivalent. Annotation-level search is absent; filters are label/author/sort only.

**[RECOMMENDATION]** Add a context action bar on selection: Highlight, Area, Ask Agent, Save as finding, Create task, Copy citation. Make the annotation card a real focusable control or provide an explicit jump button (one already exists for the quote; extend it to the card). Add a clear “new since your last visit” marker for collaborative updates. Keep polling as a fallback until SSE is implemented.

**Priority:** P0 for keyboard creation; P1 for selection actions and new-activity feedback; P2 for annotation search.

### 4.7 AI chat

**Route:** `/papers/[paperId]` → AI Chat tab.

**[VERIFIED] Current behavior**

- Streams a reply over SSE, shows a blinking cursor, auto-scrolls, and persists user/assistant messages per user/workspace/paper (`paper-chat.tsx:53-121`; `api/papers/[paperId]/chat/route.ts`).
- Empty state suggests three questions (`paper-chat.tsx:163-172`).
- Only assistant messages can be saved to comments; copy is available for all messages (`paper-chat.tsx:192-215`).
- Errors are placed into the streaming bubble and remain there; there is no retry button, no cancel/stop, and no regenerate (`paper-chat.tsx:73-79`).
- The “busy” state is distinguished for a shared LLM concurrency slot (`paper-chat.tsx:73-79`).
- The system prompt sends the full paper text (up to 60,000 characters) and instructs the model to answer from it (`api/papers/[paperId]/chat/route.ts:60-76`).
- No citations, page numbers, evidence handles, tool activity, context chips, or source links are returned.

**Strengths.** Streaming, optimistic user message, IME-safe Enter handling, a clear private-chat note, and a practical concurrency message. The chat is visually clean.

**Problems.** The interface does not communicate what the model actually used. An answer can sound authoritative without a verifiable source. There is no way to stop a long generation, recover from a failed one, or turn a useful answer into a finding. The chat is isolated from selection and from the rest of the paper; the user must manually describe what they are looking at. The full-text prompt is a cost and context strategy, not a retrieval design.

**[RECOMMENDATION]** Treat this as a temporary paper-chat surface, not the future Agent:

- Add a visible context chip set (“Paper · §4.2 · Selected passage”) once selection context exists.
- Return numbered citations with page/region chips and an evidence drawer.
- Show a compact activity line (“Searching paper · Reading §4.2 · Checking Table 3”) once tools exist.
- Add Stop, Retry, Regenerate, and a clear error state with the model’s reported reason.
- Add “Save to finding/report/task deliverable” once the publish substrate exists. Until then, keep “Save to comments” but label it as a workaround, not a research output.
- Do not market this as the Agent Runtime.

**Priority:** P1 for current-state honesty, stop/retry, and selection context; **[BLOCKED]** for citations and publish.

### 4.8 Conferences

**Route:** `/conferences`.

**[VERIFIED] Current behavior**

- Facet chips by venue/year, a search field, a program list, and pagination of 50 (`conferences/page.tsx`; `catalog-list.tsx:16-17`).
- Rows show title, authors, PDF badge, source chip, Scholar icon, and save/in-library action (`catalog-list.tsx:130-209`).
- The title itself is static; it is not a link (`catalog-list.tsx:141-149`). Only the PDF/source/save actions navigate.
- The page has a loading skeleton and an empty state (`conferences/loading.tsx`).
- Search is title/author substring matching (`catalog-list.tsx:75-83`).
- The current program opens by default; there is no “all papers” firehose.

**Strengths.** Strong conference-browsing density, clear program facets, explicit preprint labeling, and a deliberately scoped default. The paging and empty states are good.

**Problems.** The row’s primary affordance is missing: clicking the title does nothing. Users must infer that “PDF” is the way to open the paper. For a paper without an inline PDF, the only entry is the publisher link or save action. There is no per-row keyboard focus target. There is no “open details” or “preview” label.

**[RECOMMENDATION]** Make the title a link to the paper preview or workspace, with the row actions remaining separate. Add a visible “Open” affordance for non-PDF entries. Keep the PDF/source badges as secondary metadata, not the only navigation. Add a “saved by me” filter if the library grows.

**Priority:** P1.

### 4.9 Researchers

**Route:** `/researchers`.

**[VERIFIED] Current behavior**

- A monthly hot-topics issue; tracked researchers; a window of recent papers; list/bars/timeline views; a search field; direction chips; a researcher drawer (`researchers/page.tsx`; `researchers-view.tsx`).
- The rich editorial layout uses bespoke type sizes (`text-[14.5px]`, `text-[13px]`, `text-[12.5px]`, `text-[21px]`, `text-[15.5px]`) rather than the product’s general scale (`researchers-view.tsx:165-200, 638`; `hot-topics-card.tsx:72-93`).
- The drawer manages focus, Escape, and scroll lock (`researchers-view.tsx` drawer effect).
- The page has no loading skeleton or route-level error boundary.

**Strengths.** It has a distinct editorial voice without abandoning the product palette. The hot-topics card and timeline are more inviting than a flat table. The drawer is keyboard-aware.

**Problems.** The typography drifts from the rest of the product, which makes the page feel like a separate microsite. The density is high: view controls, search, direction chips, months, and a drawer all compete. The page does not connect to Topics or Projects. There is no obvious “follow this researcher” state beyond the sync/admin control.

**[RECOMMENDATION]** Keep the editorial treatment but bring it onto the shared type scale. Add a short orientation line and a “followed researchers” filter. Link direction chips to the matching Topic where one exists. Add empty/error/loading states that match the rest of the shell.

**Priority:** P2 for type/density; P3 for topic linkage.

### 4.10 Topics — hierarchy

**Route:** `/topics`.

**[VERIFIED] Current behavior**

- A two-pane hierarchy: tree on the left, selected-topic details on the right (`topic-hierarchy-view.tsx:529-926`).
- Tree is keyboard-native: disclosure buttons and real links, with `aria-current` and `aria-expanded` (`topic-tree.tsx`).
- Breadcrumb for the selected topic (`topic-hierarchy-view.tsx:655-670`).
- Selected topic shows parent, children, metadata, relations, and papers (`topic-hierarchy-view.tsx:770-918`).
- Metadata includes internal implementation values `depth` and `sortOrder` (`topic-hierarchy-view.tsx:807-815`).
- Archived topic handling is explicit.
- Empty state says “No topics yet” with a New topic button.

**Strengths.** The tree is one of the most accessible custom structures in the product. Breadcrumb + parent/children + relations + papers is the right content model. Create/edit/move/archive are discoverable without overwhelming the tree.

**Problems.** The details pane is management-heavy. Showing `depth` and `sortOrder` is admin/implementation metadata with little research meaning. Relations are editable inline in the detail view, which makes a content page feel like a configuration form. The selected-topic “Papers” list is the only research output; findings, reports, and tasks are absent.

**[RECOMMENDATION]** Hide `depth`/`sortOrder` behind an admin “Details” disclosure. Separate “Overview” from “Manage” actions. Add tabs for Papers, Findings, Reports, Tasks, and Activity on the selected topic once those relationships exist. Keep the tree as the primary navigation.

**Priority:** P2 for metadata/management separation; P1 for cross-object tabs once the models are available.

### 4.11 Topics — semantic graph

**Route:** `/topics/graph`.

**[VERIFIED] Current behavior**

- A bounded semantic graph of Topic relations, with root selection, relation-type checkboxes, depth, node limit, and selected-node inspector (`topic-graph-view.tsx:420-600`).
- SVG canvas uses a radial layout; nodes are keyboard-focusable `role="button"` elements (`topic-graph-canvas.tsx:91-144`).
- Canvas has a minimum width of 640 px and horizontal overflow on small screens (`topic-graph-canvas.tsx:42-49`).
- No zoom/pan, no search within graph, no expand/collapse of neighborhoods, and no drag.
- Edges are directed/symmetric, with a legend and `<title>` text.
- The page explicitly excludes hierarchy edges (`topics/graph/page.tsx:56-58`).

**Strengths.** The graph is bounded, deterministic, and not a generic canvas toy. The accessibility fallback of focusable nodes and text labels is better than most graph implementations. The separation between hierarchy and semantic graph is conceptually correct.

**Problems.** A radial SVG with 640 px minimum width is not a usable mobile graph. Depth/node-limit controls are technical knobs, not research controls. There is no way to ask “what connects these two topics?” or “show the papers behind this topic.” The selected node inspector is a good start but remains a topic-only object.

**[RECOMMENDATION]** Reframe the graph as a **focus + context** exploration:

- Default to the selected topic’s neighborhood, not a full graph.
- Add zoom/pan, search, expand/collapse, and a “focus” action.
- Keep a list/table alternative for keyboard and screen-reader users.
- Add filters for object type, relation type, provenance, and time.
- On node selection, show a unified inspector with links to papers, findings, tasks, and reports.
- Do not add paper/finding nodes until the cross-paper `KnowledgeRelation` substrate exists.

**Priority:** P2 for current graph usability; **[BLOCKED]** for cross-paper graph.

### 4.12 Projects

**Route:** `/projects`.

**[VERIFIED] Current behavior**

- Flat project CRUD: create, edit, archive, delete only when empty (`project-manager.tsx`).
- Papers can be filed to a project from the paper page (`project-picker.tsx`).
- The library can filter by project.
- The project list shows paper counts.
- A project is not a workspace/home; there is no `/projects/[projectId]` route.

**Strengths.** The flat project model is simple and matches the approved architecture. Archive-with-papers is a safe alternative to deletion. The project picker is available where filing happens.

**Problems.** A project is a filing label, not a research container. Users cannot see a project’s papers, findings, tasks, reports, activity, or progress in one place. The project page looks like an admin CRUD page and gives no sense of research momentum.

**[RECOMMENDATION]** Add a project home that composes existing objects: papers, findings, reports, tasks, and activity, with a “New task” and “New report” action. Keep management actions in a settings drawer. This is a high-value IA move that does not require new domain entities.

**Priority:** P1.

### 4.13 Contributions

**Route:** `/contributions`.

**[VERIFIED] Current behavior**

- A cursor-paginated list of workspace-visible annotations and top-level comments, with paper/topic/contributor/type filters (`contribution-panel.tsx`; `contribution-card.tsx`).
- Rows show type, visibility, timestamp, author, paper, topic ids, reply count, and a deep link.
- Filter option vocabularies are accumulated from loaded pages (`contribution-panel.tsx:35-39, 97-107`).
- The page has loading/error/empty states.
- It does not include findings, reports, task events, reading interactions, or system/AI artifacts (approved D-15.2 scope).

**Strengths.** The contribution view is privacy-aware, derived, and deep-linked. It avoids exposing content in the list while still letting users open the artifact.

**Problems.** The label “Contributions” implies the whole collaboration history, but the page is only annotation/comment history. Users looking for task activity, findings, or reports will not find them. The filters are incomplete on first load because they are built from the current result set. There is no date range or “my contributions” shortcut.

**[RECOMMENDATION]** Either rename the page to “Discussion activity” / “Reading contributions,” or expand it into a unified activity view that includes reports, findings, tasks, and Agent-published outputs. Until then, add a one-line scope statement at the top and a link to Reports and Tasks. Add a date filter and a “Mine” toggle.

**Priority:** P1 for naming/orientation; P2 for unified activity.

### 4.14 Reports and findings

**Route:** `/reports`.

**[VERIFIED] Current behavior**

- One page with two side-by-side columns: Reading reports and Findings (`research-outputs-panel.tsx:521-1001`).
- Both columns always show a create form above the list (`research-outputs-panel.tsx:526-593, 750-836`).
- Reports support title/body Markdown, paper anchor, visibility, edit, publish, archive, share, finding count, and discussion.
- Findings support statement/detail Markdown, paper anchor, report anchor, visibility, provenance display, edit, publish, archive, share, and discussion.
- The list shows full report/finding bodies inline (`research-outputs-panel.tsx:688-692, 943-947`).
- Filters are only status and include-archived (`research-outputs-panel.tsx:487-513`).
- No citations, no finding relations UI, no detail route, no paper/topic/author filters, and no link from paper/topic/task to outputs.

**Strengths.** The domain model is visible and honest: draft vs published, personal vs workspace, provenance, author attribution, and discussion. The Markdown editor is safe and accessible, with Write/Preview tabs. The two-column layout is understandable on a wide screen.

**Problems.**

- The page is a create-and-list console, not a research output surface. The creation forms dominate the top of both columns even when the user only wants to read.
- At mobile widths the two columns stack into two long forms, making the page feel like an admin console.
- A long report body expands inline; scanability collapses.
- There is no citation, evidence, or relation display. The P5 closure report explicitly records citations and AI-answer publishing as blocked.
- A finding cannot be reached from the paper it cites except by going to Reports and scanning.
- There is no detail view or stable URL for a report/finding, so users cannot share a specific finding inside the app.

**[RECOMMENDATION]** Split the page into a list/browse surface and a report/finding detail surface:

- List: filters by type, status, visibility, paper, topic, author, and date; compact cards with title/statement, anchor, author, status, and citation count.
- Detail: full Markdown, anchors, citations/evidence, relations, discussions, and actions.
- Creation: a modal or dedicated editor route, not a permanently expanded form.
- Add cross-links from Paper, Topic, Project, and Task.
- Prepare space for citations and relation chips, but do not render empty placeholders before the substrate exists.

**Priority:** P1 for list/detail, filters, cross-links; **[BLOCKED]** for citations and finding relations.

### 4.15 Tasks

**Route:** `/tasks`.

**[VERIFIED] Current behavior**

- A single panel with a create form, view toggle, filters, progress rollup, and list/board (`research-task-panel.tsx`).
- List cards show description, creator, assignee, due date, status/priority/overdue/archived badges, transitions, assignment, archive, dependencies, deliverables, and the deliverable form (`research-task-panel.tsx:895-1174`).
- Board cards show title, priority, overdue/archived, assignee, due, blocked-by/blocks, transitions, and archive. They do not show description, deliverables, or a detail link (`research-task-panel.tsx:407-487`).
- The create form is always open above the board (`research-task-panel.tsx:506-572`).
- Dependency candidates are limited to currently loaded tasks (`lib/research-task-ui.ts:266-283`).
- Task activity is a separate panel above the task list (`tasks/page.tsx:53-55`).
- Task-anchored Discussions exist in schema/API but are not surfaced in the task UI (P5 closure report §4).
- No reviewer, approval, or multi-assignee behavior exists, consistent with deferred P4-T06 / D-05b.

**Strengths.** The domain rules are well expressed: single assignee, creator/owner/admin rights, overdue handling, status transitions, dependency history, deliverables, former-member attribution, and a progress rollup. The board/list toggle is URL-persisted. The task activity feed is a useful in-app notification substitute.

**Problems.**

- There is no task detail page. A task is a long inline card; board users cannot drill in.
- Board cards are summaries without the information needed to decide: description, latest deliverable, dependency state, or discussion.
- Assignment controls appear only in the list view, not on board cards. A board user must switch views to assign.
- The dependency picker cannot reach tasks outside the loaded page.
- The always-open create form consumes top-of-page space and makes the page look like a form rather than a workspace.
- Deliverable anchors are limited to PAPER, ANNOTATION, TOPIC, TEXT. Findings and notes are not available, consistent with the approved P4-T04 scope.

**[RECOMMENDATION]** Introduce `/tasks/[taskId]` as the canonical task object:

- Header: title, status, priority, assignee, due date, creator, project/topic/paper context.
- Tabs/sections: Overview, Deliverables, Dependencies, Discussion, Activity.
- Board cards link to the detail page; assignment and quick transition remain available without leaving the board.
- Create form moves behind a “New task” button or inline composer.
- Dependency picker uses a bounded search endpoint rather than loaded-page candidates.
- Keep exactly the approved statuses, single assignee, and assignment authority. Do not add reviewers, approvals, or multi-assignee behavior.

**Priority:** P1.

### 4.16 Settings

**Routes:** `/settings/general`, `/settings/labels`, `/settings/preferences`, `/settings/llm`, `/settings/notifications`, `/settings/members`.

**[VERIFIED] Current behavior**

- Settings uses a left nav on desktop and wrapping tabs on mobile (`settings/layout.tsx:26-30`; `settings-nav.tsx:18-35`).
- General: profile, language, password (`settings/general/page.tsx`).
- Preferences: raw newline/comma fields for topics, keywords, categories, exclusions, papers per day (`settings/preferences/page.tsx:49-117`). Non-admins see a read-only view.
- LLM: load/test/save with admin gating and an output-language select that saves on change (`llm-settings-form.tsx`).
- Notifications: Feishu webhook and push hour, admin-only (`settings/notifications/page.tsx`; `notification-settings-form.tsx`).
- Members: a server-rendered invite form, a server-rendered member list, a server-rendered invitation list, **and** a client `MembersManager` that renders members and invitations again (`settings/members/page.tsx:68-135`; `members-manager.tsx:98-160`).
- `MembersManager` uses hard-coded English “Remove” and “Revoke” (`members-manager.tsx:132, 153`) and `window.confirm` with an English sentence (`members-manager.tsx:64`).
- Push hour is displayed in Beijing time and is not timezone-configurable (`today/page.tsx:104-108`).

**Strengths.** The admin gating is clear. General settings are personal and workspace settings are separated. LLM test/save is a good safety affordance. Preferences’ read-only view respects roles.

**Problems.**

- Members is visibly duplicated: the same member and invitation lists render twice. This is confirmed in the runtime screenshot captured for this audit.
- Hard-coded English and a native `window.confirm` break the otherwise bilingual, designed experience.
- Preferences is a raw text-entry form; users must know comma/newline syntax for topics and categories.
- The notification schedule exposes a fixed Beijing-time hour with no timezone label in the settings UI. Teams outside China will misread it.
- There is no in-app notification preference; “Notifications” means Feishu push only.
- Settings has no page-level browser titles.

**[RECOMMENDATION]** Remove the duplicate server lists and let `MembersManager` own the interactive list, or make the server lists read-only and remove the client duplicate. Localize all strings and replace `window.confirm` with `ConfirmDialog`. Show the timezone next to the push hour. Replace raw preference fields with chip/tag inputs and arXiv category autocomplete. Add page titles and a short “what this affects” line per section.

**Priority:** P1 for member duplication/localization; P2 for preference inputs and timezone.

### 4.17 Auth, onboarding, and no-access

**Routes:** `/login`, `/bootstrap`, `/forgot-password`, `/reset-password/[token]`, `/invite/[token]`, `/onboarding`, `/no-access`.

**[VERIFIED] Current behavior**

- Auth pages use a centered, focused form layout with accessible labels and inline errors.
- Invite page has a designed reading order and motion that respects reduced motion (`globals.css:68-86`).
- Onboarding creates a Workspace when the user has none (`onboarding/page.tsx`).
- `/no-access` is hard-coded English (`no-access/page.tsx:8-14`).
- Missing-paper and missing-topic cases rely on Next.js default 404 behavior; no custom `not-found.tsx` exists.
- The root layout defines a single static title.

**Strengths.** Auth flows are simple and uncluttered. Error copy is human and actionable. The invite page is one of the more polished moments in the product.

**Problems.** The bilingual promise breaks at `/no-access`. A user who follows a stale or cross-workspace link lands on a framework error or an English dead end rather than a contextual recovery path. There is no “return to your workspace” action on most 404 paths.

**[RECOMMENDATION]** Add `not-found.tsx`, `error.tsx`, and `global-error.tsx` with localized copy and a clear recovery action. Localize `/no-access`. Add a Workspace-aware “return to Today” link. Add per-page metadata titles.

**Priority:** P1.

### 4.18 Loading, empty, error, and success states

**[VERIFIED] Current behavior**

- Route skeletons exist for Today, Library, Conferences, and Topics only.
- Tasks, Reports, Contributions, and Papers have in-component loading text/state.
- Empty states exist for Library, Topics, Tasks, Reports, Findings, Contributions, Today, and Conferences.
- Toasts are used for cross-page success/error feedback; success/info auto-dismiss, errors persist (`toast.tsx:53-78`).
- Confirmation dialogs are accessible and focus-managed.
- Many failures collapse into a generic `actionError` banner or a generic message with no retry (`research-outputs-panel.tsx:515-519`).
- No route-level error boundary or custom 404 exists.

**Strengths.** The product is better than average at empty-state copy and at distinguishing loading from empty. Toast roles and live regions are considered.

**Problems.** Loading coverage is uneven. Several screens flash or blank. Error recovery is inconsistent: some lists offer retry, others do not. A failed server query can drop the user into the framework error overlay in development or a generic error page in production. Success feedback is clear for saves but not for every mutation.

**[RECOMMENDATION]** Define one state matrix for every object page: loading skeleton, empty, partial, error with retry, success with next action. Add a shared `<PageState>`/`<AsyncBoundary>` pattern. Add route-level error boundaries and a localized not-found page. Keep toast usage for cross-page actions, but use inline state for page data.

**Priority:** P1 for error boundaries and recovery; P2 for skeleton coverage.

---

## 5. Workflow analysis

### 5.1 Paper discovery → reading → annotation → AI

| Step | Current experience | Friction | Opportunity |
|---|---|---|---|
| Discover | Today digest, Conferences catalog, Researchers view. | Three separate discovery surfaces; no shared “saved/read later” queue; Conference titles are not clickable. | A shared discovery inbox or “Continue reading” queue; clickable rows everywhere. |
| Open | Paper preview if unsaved; full workspace if saved. | Preview-to-library transition changes the available tools; no breadcrumb/origin context. | Keep object identity stable and explain the mode change; preserve origin. |
| Read | PDF center, intro/TOC in the Intro tab. | Switching tabs removes the TOC; no persistent structure. | Persistent outline/structure pane; full-screen mobile reader. |
| Select | Text selection or area drag. | No selection action beyond annotation; no keyboard path. | Selection toolbar with Ask, Save, Cite, Task. |
| Annotate | Labels + optional comment, then thread. | Good, but disconnected from findings/tasks/AI. | Add “promote to finding/task” and “ask about this.” |
| Ask | Separate AI Chat tab; full paper in prompt. | No selection context, no citations, no save path. | Context-aware Agent with evidence. |
| Return | Back button or j/k. | j/k is hidden; no recent trail; no link back to origin. | Visible previous/next, recent history, breadcrumbs. |

**Verdict:** The individual reading steps are good; the transitions are weak. A reader spends effort re-establishing context at each tab boundary.

### 5.2 Research collaboration and tasks

| Step | Current experience | Friction | Opportunity |
|---|---|---|---|
| Create task | Always-open form at top of `/tasks`. | Consumes space; no context from a paper/annotation. | New-task drawer/detail; “Create task” from selection/finding. |
| Assign | Owner/admin picker in list view only. | Board users must switch views. | Assignment on board cards and detail. |
| Track | Board/list + progress rollup. | No task detail; board cards lack deliverables/dependencies. | Task detail; richer board cards. |
| Deliver | Deliverable form inside every task card. | Repetitive, dense; anchors limited to approved types. | Deliverables section on detail; keep approved anchors. |
| Review results | No review/approval (deferred). | Users cannot mark a deliverable reviewed. | Do not invent. Wait for D-05b. |
| Connect | Deliverables link to paper/annotation/topic. | Paper does not show tasks waiting on it; findings not available as deliverables. | Related tasks on paper; do not add finding anchors before approval. |

**Verdict:** The task domain is stronger than its interface. The missing detail route is the main structural gap.

### 5.3 Knowledge organization

| Step | Current experience | Friction | Opportunity |
|---|---|---|---|
| Navigate topics | Hierarchy tree with breadcrumb. | Management metadata competes with research content. | Overview/Manage split. |
| Understand relationships | Semantic graph with selected-node inspector. | No zoom/pan/search; technical depth/limit controls; topic-only. | Focus+context graph with filters and object inspector. |
| Explore research structure | Topic papers list. | No findings, reports, tasks, or activity. | Topic tabs for all related objects. |
| Move between objects | Mostly one-way links. | Paper → finding, paper → task, finding → topic are missing. | Relationship rail on every object. |

**Verdict:** The taxonomy is present but the knowledge is not navigable as a network. This is the largest gap between the current product and the “research intelligence” goal.

### 5.4 Workflow duplication and missing connections

**Duplicated/overlapping concepts**

- “Annotations” and “Comments” both contain threaded discussion; annotation-level discussions live inside Annotations, paper-level discussions live in Comments.
- “Contributions” is a reading-contribution history, not the workspace’s full contribution history.
- “Reports” contains both reports and findings; the nav label does not say so.
- Library has canonical Topics and legacy Tags.
- Members settings has two member lists and two invitation lists.
- “Notifications” means Feishu push, not in-app notifications.

**Missing contextual links**

- Paper → Findings/Reports/Tasks/Topics.
- Finding → Paper/Report/Topic/Task (paper/report exist; topic/task do not).
- Task → Paper/Annotation/Topic deliverables (exists), but Paper → Tasks (does not).
- Project → Papers/Findings/Reports/Tasks/Progress (only paper count exists).
- Topic → Findings/Reports/Tasks (only papers).
- Agent answer → Finding/Report/Task/Annotation (does not exist).
- Graph node → source object (only Topic pages).

**Missing return paths**

- Paper page has only a back button; no breadcrumb or object trail.
- A shared link has no Workspace qualification.
- Browser history title is always “Paper Viewer.”

---

## 6. Visual design assessment

### 6.1 What is working

The token system is coherent and intentionally documented:

- A restrained palette: `border`, `control`, `canvas`, `surface`, `shimmer`, `ink`, `muted`, `accent`, and semantic danger/success colors (`tailwind.config.ts:14-42`).
- One radius scale with explicit semantics (`tailwind.config.ts:43-53`).
- Tinted, wide shadows rather than neutral gray (`tailwind.config.ts:54-62`).
- Global `:focus-visible` outlines and reduced-motion handling (`globals.css:23-42`).
- A CJK-aware font stack (`globals.css:14-20`).
- A consistent card language: white card on a darker canvas, faint border, soft shadow.

This is a stronger foundation than many internal tools. The problem is not the palette; it is the scale and consistency of its application.

### 6.2 Typography and readability

**[VERIFIED] The type scale has drifted.**

- Page titles use `text-lg` (Library, paper title), `text-xl` (Tasks, Reports, Contributions), and `text-2xl` (Topics, Settings, Conferences) depending on the route.
- Component text includes `text-[10px]` (29 occurrences), `text-[10.5px]`, `text-[11px]` (87), `text-[11.5px]`, `text-[12.5px]`, `text-[13px]`, `text-[14.5px]`, `text-[15px]`, `text-[15.5px]`, and `text-[21px]`.
- The Researchers page is the clearest example of a bespoke editorial scale (`researchers-view.tsx:165-200, 638`; `hot-topics-card.tsx:72-93`).

**Impact.** Metadata and task details are frequently 10–11 px, which is below a comfortable reading size on laptop displays and hostile to low-vision users. The same visual role (page title, metadata, badge, card heading) has different sizes on different pages. The product feels less coherent than its tokens suggest.

**[RECOMMENDATION]** Define a small semantic type scale and use it everywhere:

- Display: 28–32 px / 1.15
- Page title: 24 px / 1.25
- Section title: 18 px / 1.35
- Card title: 15–16 px / 1.4
- Body: 14–15 px / 1.55
- Meta: 12–13 px / 1.45
- Micro-label: 11–12 px, uppercase only for genuinely secondary labels

Set a minimum body size of 14 px for content and 12 px for metadata. Keep 10–11 px only for non-essential counters or badges, never for instructions, dependencies, or task details.

### 6.3 Color and contrast

**[VERIFIED] Contrast measurements**

| Pair | Ratio | Use | Assessment |
|---|---:|---|---|
| `muted #657386` on white | 4.83:1 | Body-adjacent metadata on cards | Passes AA for normal text. |
| `muted` on `surface #f7f8fb` | 4.55:1 | Inset metadata | Passes, narrowly. |
| `muted` on `canvas #f1f4f9` | **4.38:1** | Page subtitles, lede text, empty-state copy | **Fails AA for normal text.** |
| `accent #256f8f` on white | 5.60:1 | Links/actions | Passes. |
| `control #8a95a4` on white | 3.04:1 | Form-control borders | Passes the 3:1 non-text requirement. |
| `danger #dc2626` on white | 4.83:1 | Error text | Passes. |
| `success #15803d` on white | 5.02:1 | Success text | Passes. |

The failure is narrow but real: muted copy directly on the canvas is common (page subtitles, ledes, empty-state descriptions). The design’s own comments claim AA-checked semantic colors, but the muted/canvas pair was not included in that check.

**Recommendation.** Either darken `muted` slightly or darken/lighten the canvas pairing. A simple fix is a dedicated `muted-on-canvas` token, or using `ink` at reduced weight rather than `muted` for page-level supporting copy. Verify with a contrast checker across all semantic combinations, including `accent/10` pills and disabled states.

### 6.4 Spacing, layout, and hierarchy

**Strengths**

- Cards have generous internal padding; long-form reading is comfortable.
- The Today briefing uses a deliberate reading column and a narrower sticky list.
- Settings uses a conventional sidebar and a constrained form width.
- The PDF page correctly prioritizes the document over chrome.

**Problems**

- Page frames differ: some pages are a single card; some are full-width sections; some are a grid of cards; some have no page header.
- The header is `px-4` while main content is `px-6`, creating a small alignment discontinuity.
- Tasks and Reports place creation forms above content, so the primary hierarchy is “form first, results second.” On repeated visits this is backwards.
- Library’s filter block is denser than the paper rows it filters, so the controls visually outweigh the content.
- The paper sidebar gives equal visual weight to Reading state, four tabs, and the active panel; the active panel is the work area but not clearly dominant.
- Settings members has a two-column layout followed by a duplicate full-width list; the hierarchy is confusing.

**Recommendation.** Establish a standard page frame: optional eyebrow, `<h1>`, descriptive line, primary action, then content. Move creation forms behind a button or drawer. Give filters a quieter “Filters” row with active chips. Let the primary object (paper, task detail, report detail) dominate.

### 6.5 Component consistency

**[VERIFIED] There is no shared component primitive layer.** The codebase has many well-written bespoke components but repeats button, input, card, badge, and tab class recipes inline. For example:

- Primary buttons vary between `bg-accent`, outlined `border-control`, and text links.
- Chips use `rounded`, `rounded-sm`, `rounded-md`, and `rounded-full` in different contexts.
- Cards sometimes use `shadow-card`, sometimes only a border, sometimes a surface background.
- Tabs exist in at least three implementations: paper workspace (plain buttons), Markdown editor (proper ARIA tabs), and settings nav (links).
- Error banners use several different border/background recipes.

**Recommendation.** Extract a small design-system layer:

- `Button` (primary, secondary, ghost, danger; sizes)
- `IconButton` with accessible label
- `Field`/`Input`/`Select`/`Textarea` with label, hint, error, and character count
- `Card`/`Panel`/`SectionHeader`
- `Badge`/`StatusBadge`/`VisibilityBadge`
- `Tabs` with full ARIA semantics
- `Toolbar`/`FilterBar`
- `EmptyState`/`ErrorState`/`LoadingState`
- `Dialog`/`Sheet`
- `DataTable` for dense task/contribution lists

Do not begin with a visual redesign. Begin with primitives that encode the existing tokens, then migrate high-traffic pages.

### 6.6 Iconography

**[VERIFIED]** Icons are a mix of inline SVGs, Unicode glyphs, and text:

- SVG: Scholar, arXiv, menu, chevrons, search, markers.
- Unicode/text: `←`, `×`, `+`, `−`, `▾`, `›`, `▸`, `↔`, `→`, `←`.
- Some icon-only buttons have `aria-label`; many are text characters.

**Impact.** The visual weight of icons varies, and some glyphs render differently across platforms/fonts. The icon-only zoom rail uses `+`, `−`, and a text “Fit” label, which is functional but not visually consistent.

**Recommendation.** Adopt one small icon set with consistent stroke width and size tokens. Use text labels for actions whose meaning is not universal. Keep `aria-label` on every icon-only control. Do not rely on a glyph as the only affordance for a destructive or primary action.

### 6.7 Visual feedback and motion

**Strengths**

- Toasts use semantic colors and roles; errors persist.
- Buttons use `active:scale-[0.98]` in several places for tactile feedback.
- Reduced motion is respected globally and explicitly.
- Loading skeletons shimmer and freeze under reduced motion.

**Problems**

- Some actions have no success feedback beyond a server refresh.
- Streaming chat has a cursor but no “thinking/using sources” state.
- Long-running analysis shows “Generating…” but no progress or cancel.
- The annotation poll has no visible “new since last view” state.
- Error banners often lack a retry action.

**Recommendation.** Standardize feedback: optimistic state + inline success + retryable error. For long-running work, show a compact stage, elapsed time, and cancel where safe. For collaborative updates, show a “new annotations/comments” chip rather than silently replacing data.

### 6.8 Information density

The product has two density modes that are not consciously separated:

- **Reading density:** Today briefing, paper intro, report body. Comfortable and editorial.
- **Operational density:** Library filters, task cards, annotation cards, settings. Very compact, with 10–11 px metadata and many controls.

The operational density is occasionally too high, especially:

- Task list cards with nested dependency, deliverable, and deliverable-form sections.
- Report/finding cards with full Markdown bodies.
- Library filter rows with two topic systems.
- Annotation cards with label editor, thread, replies, and actions in one column.

**Recommendation.** Introduce intentional density variants: “comfortable” for reading and “compact” for lists, with the compact variant still using ≥12 px metadata. Use progressive disclosure for secondary details rather than shrinking type.

---

## 7. Interaction design assessment

### 7.1 Navigation interaction

- **[VERIFIED]** TopNav active state uses `aria-current` and a tinted pill. Good.
- **[VERIFIED]** On paper pages, the active tab follows `?from=`. Good contextual touch.
- **[VERIFIED]** The back button prefers browser history, then the `?from=` section, then `/library`. Good for normal flow, fragile for shared links.
- **[VERIFIED]** There are no breadcrumbs except in Topics.
- **[VERIFIED]** There is no global search or command palette.
- **[VERIFIED]** Workspace switching refreshes the current route rather than navigating to a Workspace home. If the current object does not exist in the new Workspace, the user can land on a 404 with no recovery.
- **[VERIFIED]** The Workspace switcher menu is fetched on open and has no loading/error/empty state (`workspace-switcher.tsx:23-35, 91-130`).
- **[VERIFIED]** The active Workspace item has no `aria-current`; the role labels are raw API values (`workspace-switcher.tsx:97-112`).

**Recommendation.** Make navigation object-aware:

- Top bar: Workspace switcher, global search, Agent, notifications, account.
- Rail: grouped destinations.
- Object pages: breadcrumb + related-object rail.
- Workspace switch: navigate to a safe Workspace home or preserve the object only if it exists in the target Workspace; otherwise show a contextual “not in this workspace” recovery.
- Add `aria-current` and localized role labels to the switcher; add loading/empty/error states.

### 7.2 Reading interaction

- **[VERIFIED]** Text selection and area selection are pointer-driven.
- **[VERIFIED]** The selection tip freezes the selection as a ghost highlight while labels are chosen. Excellent.
- **[VERIFIED]** Annotation creation failure keeps the tip open and preserves input. Excellent.
- **[VERIFIED]** The annotation list sorts by position/time and groups by page. Good.
- **[VERIFIED]** The PDF outline jumps pages but cannot jump to a section anchor in the text layer. It is a page-jump list, not a structural navigator.
- **[VERIFIED]** The PDF controls are a floating vertical rail at the left edge. Good for reachability; the tooltip is pointer-only but the buttons have labels.
- **[VERIFIED]** There is no page-number input, search-in-PDF, thumbnail strip, or reading progress indicator.
- **[VERIFIED]** The current page is not reflected in the URL, so a reader cannot share “page 7.”

**Recommendation.** Add page/selection deep links (`?page=7&selection=...`), a page jump input, and a reading progress indicator. Keep the page-jump outline as a fallback until Document Intelligence provides structural anchors. Add “Ask about this page/section” to the selection and outline actions.

### 7.3 Form and mutation interaction

- **[VERIFIED]** Most forms use real labels and inline validation messages.
- **[VERIFIED]** Some forms rely on `aria-label` rather than visible labels; acceptable but less scannable.
- **[VERIFIED]** Optimistic updates are used carefully in annotations and chat; reports/tasks generally refetch.
- **[VERIFIED]** Busy states disable buttons, but many lists do not distinguish “loading more” from “empty.”
- **[VERIFIED]** `MembersManager` uses `window.confirm` and hard-coded English, unlike the rest of the product.
- **[VERIFIED]** Some server-rendered forms (invite, preferences) do not show a success state beyond a redirect/refresh.
- **[VERIFIED]** Character counts are present in the Markdown editor, which is good.
- **[VERIFIED]** The task and report creation forms remain expanded, so accidental duplicate submissions are possible after a successful create if the user does not notice the list update.

**Recommendation.** Standardize form states: idle, dirty, submitting, success, error, retry. After create, collapse/reset the form and focus the new item or show a success toast with “Open.” Use the shared `ConfirmDialog` for all destructive actions. Associate field errors with inputs via `aria-describedby` and `aria-invalid`.

### 7.4 AI interaction

- **[VERIFIED]** Chat streams and persists.
- **[VERIFIED]** It auto-scrolls only after a user sends, which avoids hijacking scroll while reading history.
- **[VERIFIED]** It has no stop/cancel, retry, regenerate, edit, or branch.
- **[VERIFIED]** It shows a private-chat note.
- **[VERIFIED]** It has a “Save to comments” action but no explicit publish-to-finding/report.
- **[VERIFIED]** It has no source/evidence display.
- **[VERIFIED]** It does not expose model identity, token usage, or confidence.

**Recommendation.** Define an Agent interaction contract before adding more chat surfaces. The contract should cover context, evidence, tool activity, long-running jobs, saving, privacy, and failure. See §11.

### 7.5 Feedback and perceived performance

- **[VERIFIED]** Route skeletons exist for four pages.
- **[VERIFIED]** PDF loading/error text is present.
- **[VERIFIED]** Analysis generation survives navigation through a module-level flight store and polls server props (`analysis-panel.tsx:117-153`). This is a strong pattern.
- **[VERIFIED]** Analysis generation has a 305 s deadline and a toast on failure. Good.
- **[VERIFIED]** Tasks and Reports show text loading states but no skeleton.
- **[VERIFIED]** The 30 s annotation poll can silently replace data; there is no “new” indicator.
- **[VERIFIED]** Some actions refetch the entire list after a mutation; acceptable at current scale but will feel slow with more data.

**Recommendation.** Reuse the analysis flight pattern for other long-running work. Add skeletons for object pages. Add a collaborative “new activity” indicator. Keep optimistic updates limited to actions with clear local ownership (annotations, chat), and refetch for shared workflow objects (tasks, reports).

---

## 8. Accessibility assessment

### 8.1 WCAG-oriented findings

| Area | Status | Evidence and impact |
|---|---|---|
| **1.1.1 Non-text content** | Partial | Most icon-only controls have `aria-label`; the PDF itself is canvas/text-layer based and has no textual alternative for the full document. Area images have alt text. |
| **1.3.1 Info and relationships** | Partial | Good use of headings, lists, tables, `fieldset`, and `aria-labelledby` in Tasks/Reports/Topics. Today has no `h1`; paper tabs are not semantic tabs; some page frames rely on client components for their only `h1`. |
| **1.4.3 Contrast** | Partial | Most pairs pass; `muted` on `canvas` is **4.38:1** and fails AA normal text. Tiny 10–11 px metadata amplifies the problem. |
| **1.4.4 Resize/reflow** | Fails at common widths | Header overflow at 640–1,024 px creates horizontal scrolling and overlap. This is a reflow failure, not just a layout bug. |
| **1.4.11 Non-text contrast** | Pass (mostly) | `control` border is 3.04:1; focus rings use accent. Some decorative borders are intentionally faint. |
| **2.1.1 Keyboard** | Fails for core reading action | Annotation creation requires text selection or pointer drag. There is no keyboard path to create an annotation, select a passage, or use the selection tip. |
| **2.4.1 Bypass blocks** | Missing | No skip link. Main landmark exists (`<main>`), but keyboard users must tab through ten nav items on every page. |
| **2.4.3 Focus order** | Mostly good | Dialogs and menus manage focus well. Annotation cards are clickable without focus. Mobile menu does not move focus into the panel. |
| **2.4.7 Focus visible** | Good | Global `:focus-visible` outline. Some SVG/canvas controls have custom focus rings. |
| **2.5.8 Target size** | Partial | Many controls are 24–32 px (`RowMenu` 24, `PdfControls` 32, `MobileNav` 32, small chips). |
| **3.3.2 Labels/instructions** | Mostly good | Forms use labels or `aria-label`. Raw preference syntax is under-explained. |
| **4.1.2 Name/role/value** | Partial | Menus and tabs: MarkdownEditor is correct; paper tabs are not. Graph nodes use `role="button"` on SVG groups, which is workable but inconsistent. |

### 8.2 Critical accessibility issues

1. **Keyboard users cannot create annotations.** This is the core research action. The selection tip, text selection, and area drag are pointer-only. A keyboard fallback is required: focusable page text or a “Annotate page/section” command, with a passage picker at minimum.
2. **Header overflow breaks reflow and zoom.** At 200% zoom on a 1,024 px display, the header is even more likely to overlap. The fix is structural, not a font-size tweak.
3. **Mobile users lose Workspace context.** The Workspace switcher is hidden with no replacement. This is both an accessibility and a product-context failure.
4. **Today has no `h1`.** Screen-reader heading navigation starts at level 2 or lower. Add a real page heading.
5. **Paper tabs are not tabs.** Add `role="tablist"`, `role="tab"`, `aria-selected`, `aria-controls`, and keyboard arrow navigation, or use links with `aria-current`.
6. **Contrast failure on page-level metadata.** Darken `muted` or use a dedicated on-canvas token. Recheck all uses.
7. **Touch targets are small.** Increase icon buttons to at least 40–44 px on touch, or add padding that preserves the visual size.
8. **No skip link.** Add “Skip to main content” as the first focusable element.

### 8.3 Screen-reader and semantic recommendations

- Give each `<nav>` an accessible name (`Main`, `Settings`, `Topic hierarchy`).
- Use `<main id="main">` and a skip link.
- Ensure one `<h1>` per page and a logical heading order.
- Mark the paper workspace tab panel with `role="tabpanel"` and `aria-labelledby`.
- For the PDF, provide a “Text view” or “Page outline” alternative that exposes page text and annotation actions without requiring pointer selection.
- Announce new annotations/comments with a polite live region, not a silent poll.
- Keep the existing `role="alert"`/`role="status"` patterns; extend them to all async failures.
- Add `aria-current="true"` to the active Workspace in the switcher.

### 8.4 Touch and mobile recommendations

- Increase hit areas for row menus, PDF controls, chips, and menu buttons.
- Avoid nested scroll regions on mobile: the PDF pane and sidebar should not both be fixed-height scroll containers inside a page scroll.
- Add a mobile full-screen reader mode with a clear exit.
- Keep the Workspace switcher reachable in the mobile header or menu.
- Ensure the graph has a list/table alternative and does not require horizontal scrolling at 320–390 px.

---

## 9. Responsive design assessment

### 9.1 Global shell

**[VERIFIED] Failure.** The header is the primary responsive defect:

- 390 px: no horizontal overflow, but Workspace switcher is 0×0 and absent from the menu.
- 640–1,024 px: document width 1,077 px; header overlaps account controls.
- 1,180 px and above: no page overflow, though the nav and account area are still tight.
- The `TopNav` comment claims sideways scrolling, but no scroll container exists.

**Recommendation.** Use a breakpoint-driven navigation model:

- `< 640`: brand + Workspace name + search icon + Agent icon + avatar + menu; bottom nav for primary sections; Workspace switcher and secondary sections in the menu.
- `640–1,024`: compact icon/label rail or collapsible sidebar; do not show ten equal tabs.
- `≥ 1,024`: grouped rail + top bar; no horizontal overflow at 200% zoom.

### 9.2 Paper workspace

- Below `lg` (1,024 px), the sidebar stacks under the PDF and takes `70vh` (`paper-workspace.tsx:604`).
- The PDF pane itself is `calc(100vh - 3rem)` (`pdf-annotator.tsx`), so on a phone the page has a long PDF viewport followed by a 70vh panel, with nested scrolling.
- The metadata card, reading state, tabs, and panel add vertical chrome before the actual work area.
- The floating PDF controls are centered on the PDF pane, which is reachable but can overlap text on narrow screens.

**Recommendation.** On mobile, offer a distraction-free reader: full-screen PDF, floating page/annotation controls, and a bottom sheet for annotations/chat. Outside reader mode, let the PDF take a natural height instead of a fixed viewport. Keep the reading state and metadata in a collapsible summary.

### 9.3 Library

- The filter row wraps, but six dropdowns + search + two topic rows produce a tall control stack before the first paper.
- Rows stack at `sm`; labels and topic chips wrap. This is reasonable.
- The active-filter summary can become a long sentence with many filters.
- No pagination means long libraries produce a very long page.

**Recommendation.** Collapse secondary filters into a sheet/popover on narrow screens, show active chips, and add pagination or virtualization. Keep the paper title and one key action visible above the fold.

### 9.4 Tasks

- Board: 1 column on mobile, 2 at `md`, 5 at `xl` (`research-task-panel.tsx:830-832`). On a phone, five status sections become a very long vertical page.
- List: each task card contains description, metadata, transitions, assignment, dependencies, deliverables, and a deliverable form. On mobile this is a long nested card.
- The create form remains expanded above the list on every visit.

**Recommendation.** On mobile, default to “My tasks” with a status filter, not the full five-column board. Use a task detail page/sheet for the nested content. Collapse the create form behind a button.

### 9.5 Reports and findings

- Two columns at `lg`, stacked below.
- On mobile the page becomes two large creation forms followed by two lists.
- Long Markdown bodies expand fully.

**Recommendation.** Default to a single list with a type switch, move creation behind a button/modal, and open a detail view for reading. This is better at every width.

### 9.6 Graph

- `min-w-[640px]` forces horizontal scrolling on phones (`topic-graph-canvas.tsx:48`).
- No zoom/pan means the user cannot compensate for the fixed canvas.
- The selected-node panel is below the graph, so selection feedback may be off-screen.

**Recommendation.** Add zoom/pan, a fit-to-view control, a list alternative, and a responsive inspector drawer. Do not use a 640 px minimum as the only mobile strategy.

### 9.7 Settings and members

- Settings nav wraps into tabs on mobile; acceptable.
- Members stacks the invite form above member and invitation cards; the duplicate client list makes the page even longer.
- Preference fields are full-width textareas; okay on mobile but raw syntax remains hard.

**Recommendation.** Remove duplication, use a single member table/list, and make preference fields chip-based.

---

## 10. Future Paper Intelligence experience

> **Status: [FUTURE] — approved product/architecture direction, not implemented.** This section describes the intended UX. The current product has no `DocumentElement` hierarchy, `DocumentElementRelation`, `DocumentEnrichment`, `DocumentRepresentation`, `Citation`, or Qdrant index. The schema in `DATA_MODEL.md` §12 is proposed, and no UI may imply these objects exist.

### 10.1 Principles

1. **Reading stays primary.** The PDF is never displaced by a dashboard.
2. **Structure is optional until needed.** The default view is readable; the hierarchy opens on demand.
3. **Every generated statement has provenance.** An LLM summary, claim, or relationship is visibly labelled and linked to source evidence.
4. **Extraction and inference are distinct.** Extracted structure, LLM-inferred semantics, and user-confirmed corrections must not look alike.
5. **Progressive disclosure beats simultaneity.** Do not show PDF, full hierarchy, graph, chat, notes, and metadata at once.
6. **Context survives navigation.** Moving from a passage to a figure to an Agent answer preserves the paper, section, and selection.

### 10.2 The three-pane model

```
┌──────────────────────────────────────────────────────────────────────┐
│ Paper header: title · authors · venue · reading state · actions      │
│ Breadcrumb: Library / Project / Topic / Paper                        │
├───────────────┬──────────────────────────────────────┬───────────────┤
│ Structure     │ PDF canvas                           │ Context rail  │
│ (on demand)   │                                      │ Summary       │
│               │  selection toolbar                   │ Evidence      │
│ Sections      │  page / region overlays              │ Agent         │
│ Figures       │  citation highlights                 │ Discussion    │
│ Tables        │                                      │               │
│ Claims        │                                      │               │
│ Concepts      │                                      │               │
├───────────────┴──────────────────────────────────────┴───────────────┤
│ Element inspector / evidence drawer (opens over the lower pane)      │
└──────────────────────────────────────────────────────────────────────┘
```

**Default (Read):** PDF center, right rail closed or showing a compact summary. No structure tree. This is what most reading sessions need.

**Explore:** structure tree opens on the left; selecting a section/figure/table/claim highlights it in the PDF and opens the element inspector. The right rail stays available but is not required.

**Ask:** Agent opens in the right rail with context chips showing Paper / Section / Selection. The PDF remains visible; evidence chips jump to the exact page/region.

**Inspect:** a table/figure/claim opens a detail drawer with source text, caption, provenance, relationships, and actions. The PDF stays behind it; closing returns to the same place.

### 10.3 Progressive disclosure matrix

| Capability | Default | On demand | Hidden until eligible |
|---|---|---|---|
| PDF | Always | — | — |
| Page outline | Collapsed | Toggle | — |
| Full semantic hierarchy | Hidden | “Explore structure” | Until extraction is ready |
| Figures/tables/equations | Inline markers only | Select element | Until extracted |
| Claims/concepts/definitions | Hidden | “Show semantics” | Until enrichment exists |
| Relationships | Hidden | Element inspector | Until relation data exists |
| Agent | Closed/compact | Ask/selection | Until configured |
| Annotations | Inline highlights | Annotation rail | — |
| Discussion | Hidden | Discussion tab | — |
| Evidence/citations | Inline markers | Evidence drawer | Until citations exist |
| Source quality/status | Small badge | Inspector | Always for generated content |

### 10.4 Element hierarchy UX

The hierarchy is **not** a fixed ontology. The UI should group element types by user intent, not expose the database taxonomy:

- **Structure:** parts, sections, subsections, appendix, references.
- **Evidence:** figures, tables, equations, captions, footnotes.
- **Argument:** claims, hypotheses, findings, limitations, future work.
- **Method:** methods, algorithms, models, experiments, datasets.
- **Concepts:** definitions, concepts, terms.

**Interaction rules**

- The tree uses disclosure buttons and real links; arrow keys move, Enter opens, Left/Right collapse/expand.
- The tree supports arbitrary depth; no fixed “three levels” visual limit.
- A selected element highlights its page/region and opens an inspector.
- The tree can be filtered by element type, section, or “only elements with evidence.”
- A “focus” action collapses siblings and keeps a breadcrumb path.
- The tree should never require the user to read every node to find something; search is always available.
- Unknown element types degrade to a generic “element” with text, not a crash or blank.

### 10.5 Element inspector

A selected element should show:

- Type and section path.
- Source text (immutable) and page/region.
- Caption/alt text for figures/tables.
- Extraction provenance: extracted, layout-derived, or user-corrected.
- LLM interpretation, clearly marked generated, with model/config and confidence.
- Relationships: “discusses,” “visualizes,” “supports,” “contradicts,” “defines,” “refers to,” with origin/status.
- Actions: Ask about this, Copy citation, Save as finding, Create task, Add note.
- A “show in PDF” action that scrolls and highlights the exact region.

**Do not** display an inferred relationship as a fact. Use a status chip (`Extracted`, `AI-inferred`, `Confirmed`, `Corrected`) and an explanation of what that means. A user must be able to confirm/correct an inferred relation; those corrections become first-class records with attribution.

### 10.6 Source-grounded answers

The Agent’s answer card should have:

1. **Context strip:** Paper · section path · selected element.
2. **Answer** in readable Markdown.
3. **Inline citation chips:** `[1] p.7 §4.2` etc.
4. **Evidence drawer:** quoted text, page/region, extraction status, source element.
5. **Epistemic labels:** “From the paper,” “Synthesized from §3–§4,” “AI inference — verify.”
6. **Actions:** Save to finding, Add to report, Create task, Copy with citations, Ask follow-up.

Clicking a citation must scroll the PDF to the page and highlight the exact quoted region where possible, degrading explicitly to page-level when text matching fails. This is the existing `D-23`/`D-32` direction; the UI must not fake precision.

### 10.7 Failure and partial states

- **Extraction pending:** PDF and flat text still work; structure pane shows “Structure is being prepared,” not an empty tree.
- **Extraction failed:** show a retry action and a clear reason; do not hide the PDF.
- **No LLM:** structure and lexical retrieval still work; semantic labels/Agent are disabled with an explanation.
- **No embeddings/Qdrant:** lexical/hierarchy retrieval works; the Agent says evidence search is degraded.
- **Partial hierarchy:** show what exists; unknown elements remain readable text.
- **Stale/superseded citation:** show a pinned-citation notice and an explicit “re-anchor” action; never silently move the highlight.

### 10.8 Acceptance criteria for the future Paper Intelligence UX

- A user can read the PDF, open the structure tree, select a section/figure/table, inspect provenance, ask about it, follow a citation, and save the result without losing their place.
- Every generated summary/relationship is visually distinct from extracted text.
- Every Agent answer has at least one resolvable citation where the source supports one, with an explicit “no citation” state when it does not.
- The structure tree is keyboard-operable and has a list/text alternative.
- A user can hide all intelligence panels and still read the paper comfortably.
- The interface never presents the illustrative taxonomy as a fixed ontology.

---

## 11. Future Agent interaction UX

> **Status: [FUTURE] — approved architecture direction, not implemented.** The current “AI Chat” is a paper-level full-text chat. The Agent Runtime, per-user identity, memory, private Skills, tool registry, and citation substrate are not implemented (`AGENT_RUNTIME_ARCHITECTURE.md`; `P0` §0E).

### 11.1 Principles

1. **The Agent is a collaborator with a visible context, not a generic chatbot.**
2. **Evidence before prose.** The answer is not complete until its sources are inspectable.
3. **Show work at the right altitude.** Show “Searching library,” “Reading §4.2,” “Checking Table 3” — not raw chain-of-thought or internal tool payloads.
4. **Private by default, explicit to share.** Conversations belong to the user; findings/reports are separate published objects.
5. **Memory is visible and scoped.** The user can see whether context is paper, Workspace, or personal, and can remove it.
6. **Long-running work is a first-class state.** Research tasks can take minutes; the UI must support leaving and returning.
7. **The Agent never bypasses authorization.** The UI must not imply it can see papers the user cannot.

### 11.2 Conversation anatomy

```
┌─────────────────────────────────────────────────────────────┐
│ Agent                                    [Private] [New]   │
│ Context: Paper · §4.2 · Selection · Workspace               │
├─────────────────────────────────────────────────────────────┤
│ You: How does this compare with the KV-cache paper?         │
│                                                             │
│ Agent:                                                      │
│   Working · Searching library · Reading §4.2 · Checking ... │
│                                                             │
│   Answer text with [1] and [2] inline...                    │
│                                                             │
│   [1] p.7 §4.2  [2] p.12 Table 3   [Open evidence]          │
│                                                             │
│   [Save to finding] [Add to report] [Create task] [Copy]    │
├─────────────────────────────────────────────────────────────┤
│ Ask about this paper, section, or selection...       [Send] │
└─────────────────────────────────────────────────────────────┘
```

### 11.3 Context model

The Agent should show context as removable chips:

- **Workspace** — always server-resolved.
- **Paper** — current paper.
- **Section/element** — current section, figure, table, claim.
- **Selection** — a quoted passage.
- **Project/Topic** — optional scope.
- **Memory** — “Using your research preferences” or “Workspace memory” with a disclosure.

**Rules**

- Context chips are visible before the question is sent.
- The user can remove any chip except the authoritative Workspace.
- Changing context is explicit; the Agent does not silently expand from paper to workspace.
- The UI distinguishes **Paper AI**, **Workspace AI**, and **Agent** scopes. They are not interchangeable.
- A cross-Workspace memory chip never appears. The architecture requires strict isolation.

### 11.4 Answer states

| State | UI |
|---|---|
| Idle | Context chips, suggested questions, scope selector. |
| Planning | “Preparing…” with a short stage list; cancel available. |
| Tool activity | Compact timeline: search, read, inspect table, compare. |
| Streaming answer | Answer text plus inline citation placeholders resolved as evidence arrives. |
| Complete with evidence | Citation chips, evidence drawer, save actions. |
| Complete without evidence | Explicit “No source found” state; do not present as fact. |
| Partial/degraded | “Structure unavailable; searched full text” or “Vector search unavailable; lexical only.” |
| Error | Human reason, retry, and a link to settings if configuration is the cause. |
| Long-running research task | Background job card with progress, pause/cancel where safe, and a notification when complete. |

### 11.5 Tool activity visibility

Show a **research activity timeline**, not raw logs:

- “Searched the workspace for KV-cache papers.”
- “Opened *Mismatch Matters*.”
- “Read §4.2 and Table 3.”
- “Compared two findings.”
- “Prepared an answer.”

Each step can expand to show the object it touched and the authorization scope. Never expose secrets, raw prompts, model internals, or another tenant’s identifiers.

### 11.6 Saving and publishing

The Agent must not silently write to shared knowledge. Use explicit actions:

- **Save as annotation** — anchored to the selected passage, private by default.
- **Save as finding** — opens a prefilled finding editor with citations; user chooses visibility and publication.
- **Add to report** — appends a cited block to an existing report draft.
- **Create task** — prefilled title/description and paper anchor; user assigns and sets due date.
- **Copy with citations** — plain text/Markdown with source references.

Every saved object records `provenance=ai_assisted`, the model/config, and the citations copied at save time (per ADR-014). The UI shows the provenance badge.

### 11.7 Agent identity and memory UX

- Agent settings belong to the user, not the Workspace (`D-41`).
- Show two memory scopes separately: **Personal memory** (user-owned, across Workspaces) and **Workspace research memory** (isolated per Workspace).
- A Workspace memory item never appears in another Workspace.
- Promotion from Workspace memory to personal memory requires an explicit, auditable action; until `D-44` is resolved, the safe default is **no promotion**.
- Skills are private by default and visibly user-owned. No automatic sharing.
- Sessions can be Workspace-tagged; the UI must not mix Workspace A content into Workspace B.

### 11.8 Long-running research tasks

For tasks that take minutes:

- Create a job card with a stable URL (`/agent/jobs/[id]` or equivalent).
- Show stage, elapsed time, and a bounded progress indicator.
- Allow navigation away; show a persistent status chip in the shell.
- On completion, show a result card and a notification.
- On failure, show the stage that failed and a retry.
- Never block the whole page on a long-running Agent call.

### 11.9 Agent UX anti-patterns to avoid

- A generic chat bubble with no context.
- “Thinking…” with no indication of what is being read.
- A confident answer with no citation.
- A citation that opens a page but not the quoted region.
- Automatically publishing Agent output to the Workspace.
- Mixing personal and Workspace memory in one undifferentiated list.
- Exposing tool names, JSON payloads, or model chain-of-thought.
- A second, unrelated chat surface for Workspace AI that does not share the Agent’s context or evidence model.

---

## 12. Dynamic and interactive knowledge exploration

> **Status: current Topic graph is real; cross-paper Knowledge Graph, finding relations UI, evidence paths, and task dependency graph are [NOT IMPLEMENTED] or [BLOCKED].**

### 12.1 Three exploration modes, not one graph

Knowledge exploration should have three complementary modes:

1. **Hierarchy** — the primary, predictable structure. Topics and subtopics; paper sections and elements.
2. **Focus graph** — a local, interactive neighborhood around a selected object. Shows relationships and provenance without rendering the whole Workspace.
3. **Evidence path** — a linear, readable chain from question → claim → evidence → source. This is often more useful than a graph for explaining *why* an answer is supported.

A graph is not the default for all knowledge. It is a lens for relationship questions.

### 12.2 Recommended graph interaction model

| Interaction | Behavior |
|---|---|
| Initial view | Selected Topic or Project plus one-hop neighborhood; not the entire Workspace. |
| Zoom/pan | Wheel/pinch zoom, drag pan, fit-to-view, reset. |
| Focus | Click a node to center it; dim unrelated nodes; keep breadcrumb of focus path. |
| Expand/collapse | Expand a node’s neighbors on demand; collapse to reduce clutter. |
| Search | Search nodes by title/type; jump to a node. |
| Filters | Object type, relation type, provenance/origin, member, project/topic, time. |
| Inspector | Side panel with title, type, summary, provenance, relationships, and “Open object.” |
| Path highlight | Select two nodes to highlight the shortest path or all paths. |
| Navigation | Clicking a Paper node opens the existing Paper Workspace, not a second reader. |
| Empty/degraded | If no relations exist, show a clear explanation and a link to create/verify one. |

### 12.3 Scale and performance

- Never render all nodes by default.
- Use a bounded neighborhood query (depth + node limit) with a visible “showing X of Y” state.
- Prefer focus + context over a global overview.
- Cluster by type or topic when node count is high.
- Virtualize or use a canvas/WebGL renderer only after a prototype proves the need; the current lightweight SVG is adequate for small bounded graphs.
- Provide a list/table alternative for accessibility and for users who prefer scanning.
- Preserve graph state in the URL (`root`, `types`, `depth`, `limit`, `focus`) as the current Topic graph already does.
- Make “expand” incremental, not a full re-query that resets the view.

### 12.4 Cross-paper graph dependencies

The cross-paper Knowledge Graph requires:

- Approved `KnowledgeRelation` semantics (`D-12`–`D-19`).
- Canonical entity projection (Paper, Topic, Finding, Report, Task) at read time.
- Bounded traversal APIs and provenance.
- Human review of AI-suggested edges.
- Visibility filtering before graph assembly.

Until then:

- Keep the Topic graph.
- Do not add paper/finding nodes to it.
- Do not merge intra-document `DocumentElementRelation` edges into the cross-paper graph (`D-34`/ADR-037).
- `FindingRelation` exists in schema but has no graph API/UI (P5 closure report §4). Do not imply otherwise.

### 12.5 Task dependency visualization

Task dependencies are currently textual “blocked by / blocks” chips. A future graph could show a dependency subgraph, but the dedicated task UI remains canonical (`D-19`). Recommendation: show a small dependency chain in the task detail page, not a full graph. Use the graph only for workspace-level planning if it proves useful.

---

## 13. Task management UX

### 13.1 Domain rules to preserve

The audit recommends **no change** to the following approved behavior:

- Statuses: `TODO`, `IN_PROGRESS`, `BLOCKED`, `DONE`, `CANCELLED`.
- Single active assignee. Assignment/reassignment/unassignment is OWNER/ADMIN only (`canAssignTasks`).
- The assignee may transition their own task but does not gain edit/archive rights.
- Creator or OWNER/ADMIN may edit, transition, archive, and manage dependencies.
- Task visibility is Workspace-only; archived Workspace is read-only.
- Dependencies do not cross Workspaces, cannot self-loop, and cannot create cycles.
- Deliverable anchors are `PAPER`, `ANNOTATION`, `TOPIC`, `TEXT` only (P4-T04).
- Deliverable submission is allowed for the assignee, creator, or OWNER/ADMIN; withdrawal follows the same domain.
- No reviewer, approval, multi-assignee, or cross-workspace task behavior. P4-T06 / D-05b remain deferred.
- No hard delete; archive is the lifecycle end.
- Activity/audit attribution survives member departure.

### 13.2 Recommended task experience

**List**

- Compact rows with title, status, priority, assignee, due date, and dependency indicator.
- Clicking a row opens the task detail.
- “My tasks,” “Unassigned,” “Overdue,” “Blocked,” and status filters.
- A “New task” button opens a drawer or dedicated create page.

**Board**

- Five status columns.
- Cards show title, assignee, due date, priority, a dependency indicator, and the latest deliverable count/status.
- Card click opens detail; quick status transition and assignment remain available.
- On mobile, default to “My tasks” list, not a five-column board.
- No drag-and-drop required; buttons are accessible and preserve the domain rules.

**Task detail**

```
Task: Investigate KV-cache eviction baselines
Status · Priority · Assignee · Due · Created by
Project/Topic/Paper context
[Overview] [Deliverables] [Dependencies] [Discussion] [Activity]

Overview: description, status transitions, assignment, archive.
Deliverables: list + submit form (approved anchors only).
Dependencies: blocked-by / blocks with bounded search, cycle errors.
Discussion: task-anchored Discussion (schema/API already exist; UI deferred).
Activity: task events with actor snapshots.
```

**Contextual creation**

- From a paper selection: “Create task” prefills the paper and annotation anchor.
- From a finding/report: “Create task” prefills a text reference; do not add finding/report deliverable anchors until approved.
- From a topic: “Create task” prefills the topic anchor.
- From the project home: “New task” prefills the project context (if the task model gains a project link; currently it does not, so keep project context in the description/links rather than inventing a field).

### 13.3 UX problems to fix first

1. Task detail route and board drill-down.
2. Collapse the create form.
3. Board assignment and latest deliverable visibility.
4. Bounded dependency search instead of loaded-page-only candidates.
5. Surface task-anchored Discussion in the task UI (API exists).
6. Add “Related tasks” to paper pages (read-only, derived from deliverables/links).
7. Preserve the existing permissions and status model exactly.

---

## 14. Prioritized improvement backlog

**Complexity:** S = roughly 1–3 days; M = roughly 1–2 weeks; L = a sprint or more; XL = multi-sprint / cross-cutting.
**Priority:** P0 = critical usability/accessibility; P1 = high-impact workflow; P2 = important refinement; P3 = optional/advanced.

### 14.1 P0 — Critical usability and accessibility

| ID | Affected page/workflow | Current behavior | Problem | Proposed solution | User benefit | Complexity | Dependencies |
|---|---|---|---|---|---|---|---|
| **UX-P0-01** | Global shell, all routes, mobile | Ten flat tabs overflow to 1,077 px at 640–1,024 px; header overlaps account controls; Workspace switcher hidden on mobile with no replacement. | Navigation is unusable at common widths; mobile users lose Workspace identity. | Replace flat tabs with grouped top bar + rail/bottom nav; add Workspace switcher to mobile header/menu; enforce no overflow at 320–1,440 px and 200% zoom. | Users can navigate and know which Workspace they are in on any device. | M | None. Must be first. |
| **UX-P0-02** | All links, deep links, task/report anchors | Pages resolve Workspace from session default; `?workspaceId=` is ignored for page context. | Shared links can open the wrong Workspace or 404; collaborative links are unreliable. | Adopt `/w/[workspaceId]/...` routes; resolve route Workspace server-side; preserve legacy redirects; make object links Workspace-qualified; use `from`/origin metadata. | Links are shareable and context-correct; users can return to the exact object and Workspace. | XL | D-09 direction; no schema change. Coordinate with alerting/redirects. |
| **UX-P0-03** | Paper reading, annotation creation | Text/area annotation requires pointer selection or drag; no keyboard path. | Keyboard users cannot perform the core research action. | Add a keyboard-operable “Annotate page/section” flow with a focusable passage picker or page-text view; expose it from the PDF toolbar, outline, and annotation panel; ensure focus returns after save. | WCAG 2.1.1 compliance for the core workflow; annotation becomes usable without a mouse. | M–L | PDF component; may use page text/outline; Document Intelligence would improve precision but is not required for a page-level fallback. |

### 14.2 P1 — High-impact workflow improvements

| ID | Affected page/workflow | Current behavior | Problem | Proposed solution | User benefit | Complexity | Dependencies |
|---|---|---|---|---|---|---|---|
| **UX-P1-01** | Global navigation | Ten flat tabs; no grouping or global search. | Users cannot form a mental model or jump directly to an object. | Group into Discover / Library / Research / Workspace; add global search and a command palette (objects + actions). | Faster navigation and discoverability; fewer tabs. | M | UX-P0-01; object routes. |
| **UX-P1-02** | Paper, Task, Finding, Report, Topic, Project | Objects link one way or not at all; only Topics has breadcrumbs. | Users must remember relationships; return paths are weak. | Standard object header with breadcrumb, origin, and a “Related in this Workspace” rail. Add backlinks from Paper/Topic/Project. | Context continuity; fewer dead ends. | M–L | Object detail routes; existing models; no schema for read-only derived links. |
| **UX-P1-03** | Library | Two taxonomies; six filters; no sort/pagination; full in-memory filtering. | Cognitive overload; scale risk; “legacy tags” exposes internals. | One topic taxonomy in UI; secondary filters in a popover; active chips; sort; cursor pagination/virtualization. | Faster finding and a scalable library. | M–L | Product decision on legacy tag presentation; query support. |
| **UX-P1-04** | Paper workspace | Four tabs; outline disappears outside Intro; no selection actions. | Reading context is fragmented; annotations are disconnected from AI. | Persistent outline/structure drawer; selection toolbar (Ask, Save, Cite, Task); URL-persisted tab/page; related rail. | Continuous reading and investigation. | M | UX-P0-03; later Document Intelligence for semantic anchors. |
| **UX-P1-05** | AI chat | No citations, stop/retry, regenerate, context chips, or save-to-finding. | Answers are unverifiable and not reusable. | Add Stop/Retry/Regenerate, context chips, clear error states, and “Save to comments” labeling now; plan citation/evidence and publish after Phase 4/5. | Trust and recoverability; a path to research output. | M now / L later | Current chat; Citation/Conversation for evidence; Phase 5 for publish. |
| **UX-P1-06** | Tasks | No detail route; board cards lack deliverables/dependencies; dependency picker only sees loaded page; create form always open. | Tasks are hard to inspect, assign, and connect at scale. | Add `/tasks/[taskId]`; board drill-down; “New task” drawer; bounded dependency search; surface task Discussion. | Better task ownership and tracking without changing domain rules. | M–L | Existing task APIs; task-anchored Discussion UI (schema/API exists). |
| **UX-P1-07** | Reports & findings | Permanent create forms; full bodies inline; only status filter; no detail route; no cross-links. | The page is a console, not a research output surface; outputs are hard to scan/share. | List + detail; “New” action; filters by paper/topic/author/date; compact cards; cross-links. | Usable research outputs; shareable findings. | M | Existing report/finding APIs; Citation later. |
| **UX-P1-08** | All routes | No error/not-found boundaries; one browser title; `/no-access` hard-coded English. | Failures become framework errors; bilingual experience breaks; history is opaque. | Add localized `error.tsx`, `global-error.tsx`, `not-found.tsx`; per-route metadata; localized no-access with recovery link. | Graceful failure and orientation. | S–M | None. |
| **UX-P1-09** | Global accessibility | No skip link; Today lacks h1; paper tabs lack ARIA; contrast 4.38; small targets; annotation keyboard gap. | WCAG failures in core flows. | Add skip link; one h1 per page; semantic tabs; contrast token; 40–44 px touch targets; keyboard annotation flow; name navs. | Inclusive access; fewer support issues. | M | UX-P0-01, UX-P0-03. |
| **UX-P1-10** | Conferences | Paper title is static; only PDF/source/save actions navigate. | Users click the title and nothing happens; non-PDF papers are hard to open. | Make title/row the primary link; keep actions separate; add “Open” label. | Discoverability and fewer misclicks. | S | None. |
| **UX-P1-11** | Settings → Members | Member and invitation lists render twice; hard-coded Remove/Revoke; `window.confirm`. | Confusing, unlocalized, inconsistent destructive action. | Single list; localized actions; shared ConfirmDialog. | Clarity and trust in admin actions. | S | None. |
| **UX-P1-12** | Projects | Project page is CRUD only; no project home. | Projects do not function as research containers. | Add project home with papers, findings, reports, tasks, activity, progress; keep management in a drawer. | A coherent project-level workflow. | M | Existing project/paper models; read-only aggregation. |

### 14.3 P2 — Important interaction and visual refinements

| ID | Affected page/workflow | Current behavior | Problem | Proposed solution | User benefit | Complexity | Dependencies |
|---|---|---|---|---|---|---|---|
| **UX-P2-01** | Design system | Inline button/card/badge recipes; mixed radii and sizes. | Visual drift and inconsistent behavior. | Extract primitives for Button, Field, Card, Badge, Tabs, Toolbar, State, Dialog. | Consistency and faster delivery. | M | UX-P1-01/02 patterns. |
| **UX-P2-02** | Typography | 10–11 px metadata is common; page titles vary. | Readability and hierarchy suffer. | Adopt a semantic type scale; minimum 12 px meta, 14 px body. | Comfortable reading and scanning. | S–M | UX-P2-01. |
| **UX-P2-03** | Contrast | `muted` on `canvas` is 4.38:1. | AA failure for page-level supporting text. | Add `muted-on-canvas` token or darken muted; recheck all combinations. | Accessibility. | S | None. |
| **UX-P2-04** | Today | No h1; digest-only identity; no task/finding pulse. | The landing page is not a daily research cockpit. | Add h1, Workspace/date orientation, continue-reading and research pulse. | Better return experience. | S–M | UX-P1-02. |
| **UX-P2-05** | Paper mobile | Fixed-height PDF + 70vh sidebar inside page scroll. | Nested scrolling and reachability issues on phones. | Full-screen reader mode; natural-height PDF outside mode; bottom sheet for side panels. | Better mobile reading. | M | UX-P1-04. |
| **UX-P2-06** | Topic hierarchy | Shows `depth` and `sortOrder`; management inline. | Internal metadata and admin controls compete with research content. | Hide metadata in admin details; separate Overview/Manage. | Cleaner research surface. | S | None. |
| **UX-P2-07** | Topic graph | No zoom/pan/search; 640 px minimum; technical depth/limit controls. | Poor mobile and exploration experience. | Add zoom/pan/fit/search/focus; list alternative; friendly filters. | Usable graph exploration. | M–L | UX-P1-02; cross-paper graph later. |
| **UX-P2-08** | Settings → Preferences | Raw comma/newline fields. | Users must know syntax; errors are easy. | Chip/tag inputs, category autocomplete, validation. | Fewer input errors. | M | None. |
| **UX-P2-09** | Settings → Notifications | Fixed Beijing hour; no timezone label. | Global teams misread the schedule. | Show timezone; add a timezone selector or explicit “Beijing time” label. | Correct expectations. | S | Product decision on schedule model. |
| **UX-P2-10** | Tasks list | Always-open create form; dense nested cards. | Page feels like a form; scanning is hard. | New-task button/drawer; compact rows; detail page for nested content. | Better scan and focus. | S–M | UX-P1-06. |
| **UX-P2-11** | Reports list | Full Markdown bodies inline. | Long reports dominate the list. | Excerpt/truncate with “Read” link; detail view. | Scannability. | S | UX-P1-07. |
| **UX-P2-12** | Contributions filters | Option vocabularies built from loaded pages. | Users cannot filter to a value not yet loaded. | Bounded server-supplied facet options or a searchable select. | Reliable filtering. | S–M | API facet support. |
| **UX-P2-13** | Global | 30 s annotation polling with no new-activity indicator. | Collaborative updates feel stale or abrupt. | Add “new annotations” chip and a visible last-updated state; SSE later. | Trust in live collaboration. | S now / M later | SSE (Phase 8). |
| **UX-P2-14** | Workspace switcher | Fetches on open with no loading/error; raw role labels; no aria-current. | Slow/empty menu and unlocalized roles. | Add loading/empty/error state; localized roles; aria-current; keyboard arrow navigation. | Confident switching. | S | UX-P0-01. |

### 14.4 P3 — Optional polish and advanced enhancements

| ID | Affected page/workflow | Current behavior | Problem | Proposed solution | User benefit | Complexity | Dependencies |
|---|---|---|---|---|---|---|---|
| **UX-P3-01** | Global | No command palette. | Power users must click through tabs. | Add command palette for objects/actions (search papers, create task, ask Agent). | Speed and discoverability. | M | UX-P1-01. |
| **UX-P3-02** | Library/Reports/Tasks | No saved views. | Repeating complex filters is tedious. | Saved personal/team views with URL state. | Faster recurring workflows. | M | Filter/pagination work. |
| **UX-P3-03** | Collaboration | No presence, live annotation updates, or unread indicators. | Shared reading feels asynchronous in a way that is hard to perceive. | Presence dots, “new since last visit,” SSE annotations. | Stronger shared-reading feel. | M–L | Phase 8; SSE. |
| **UX-P3-04** | Paper intelligence | No semantic overlay, element inspector, or evidence path. | Product remains a reader, not an intelligence workspace. | Implement the future three-pane model in §10. | Core future differentiation. | XL | Phase 3H/4; D-33–D-36. |
| **UX-P3-05** | Agent | No Agent runtime, memory, skills, or tools. | Current chat is generic and ungrounded. | Implement Agent UX in §11 after runtime exists. | Research collaborator. | XL | Phase 4, Phase 10, D-40–D-47. |
| **UX-P3-06** | Knowledge graph | Topic-only semantic graph. | No cross-paper knowledge exploration. | Focus graph + evidence path after `KnowledgeRelation`. | Research structure discovery. | XL | Phase 7 / D-12–D-19. |
| **UX-P3-07** | Task planning | No dependency visualization or calendar. | Dependencies are textual; planning span is unclear. | Small dependency chain in task detail; optional timeline view. | Better planning. | M | UX-P1-06. |
| **UX-P3-08** | Product identity | UI says “Paper Viewer”; docs say “ResearchFlow.” | Brand discontinuity. | Decide product naming; update UI copy/metadata consistently. | Coherent identity. | S | Product decision. |

---

## 15. Proposed future experience

### 15.1 Navigation architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│ ResearchFlow   [Workspace ▾]   [Search papers, topics, tasks…]  Agent │
│                                                         🔔  Avatar  │
├───────────────┬─────────────────────────────────────────────────────┤
│ Discover      │  Main content                                      │
│  Today        │                                                     │
│  Conferences  │                                                     │
│  Researchers  │                                                     │
│ Library       │                                                     │
│  All papers   │                                                     │
│  Projects     │                                                     │
│  Topics       │                                                     │
│ Research      │                                                     │
│  Tasks        │                                                     │
│  Reports      │                                                     │
│  Activity     │                                                     │
│ Workspace     │                                                     │
│  Members      │                                                     │
│  Settings     │                                                     │
└───────────────┴─────────────────────────────────────────────────────┘
```

**Rules**

- The Workspace is always visible and always part of the URL.
- Global search finds papers, topics, tasks, findings, reports, and people.
- The Agent entry point is persistent but does not dominate the page.
- “Contributions” becomes either “Activity” (unified) or “Reading contributions” (honest scope).
- Settings is a workspace destination, not an equal research destination.
- On mobile, primary destinations become a bottom bar; the rest live in a “More” sheet with the Workspace switcher.

### 15.2 Object page template

Every research object should share a frame:

```
Breadcrumb: Workspace / Library / Project / Paper
Title
Type · status · owner · dates · visibility
Primary actions
Tabs/sections
Related in this Workspace
Activity/discussion
```

**Applies to:** Paper, Task, Finding, Report, Topic, Project, Annotation (as a focused view), Agent session/job.

This one template solves a large part of the “where am I / what else is connected” problem without adding navigation complexity.

### 15.3 Paper reading experience

- **Read mode:** PDF center, context rail closed/compact.
- **Explore mode:** structure tree + PDF + element inspector.
- **Ask mode:** PDF + Agent with context chips and evidence.
- **Annotate:** selection toolbar and annotation rail; never hidden behind a tab switch.
- **Mobile:** full-screen reader + bottom sheet for annotations/Agent.
- **URL:** `/w/[workspaceId]/papers/[paperId]?page=7&element=...` preserves location.

### 15.4 Agent interaction model

- Persistent, context-aware entry point.
- Paper AI and Workspace AI are distinct scopes; the Agent is the shared runtime, not a third unrelated chat.
- Evidence-first answers, visible tool activity, explicit save-to-output.
- Private by default, explicit publication.
- Memory and Skills settings are user-owned and clearly scoped.
- Long-running jobs are visible in the shell and resumable.

### 15.5 Document Intelligence visualization

- Hierarchy tree as the primary structure.
- PDF overlays for selected elements.
- Inspector drawer for provenance and relationships.
- Evidence path for answers.
- Graph only as a focused lens, never the default representation.
- Epistemic status always visible: extracted, AI-inferred, confirmed, corrected.

### 15.6 Task and deliverable experience

- Task list + board + detail page.
- Domain rules unchanged.
- Contextual creation from paper/annotation/topic.
- Deliverables visible on detail and summarized on board cards.
- Discussion and activity on the task detail.
- No reviewer/approval/multi-assignee until approved.

### 15.7 Knowledge exploration

- Topic hierarchy is the stable map.
- Focus graph is a relationship lens.
- Evidence path is the explanation layer.
- Cross-paper graph waits for `KnowledgeRelation`.
- Every node opens its source object; every edge shows provenance.

### 15.8 Design-system improvements

- Semantic type scale and spacing scale.
- Shared primitives listed in §6.5.
- One accessible tab implementation.
- One page-state pattern.
- One icon set.
- One form pattern with label/hint/error/character count.
- Contrast-checked tokens.
- Density variants for reading vs operations.
- Documented in Storybook or an internal component gallery if the team has one; otherwise a single `components/ui` folder and a visual regression page.

### 15.9 How the parts work together

The future product has four loops:

1. **Discovery loop:** Today/Conferences/Researchers → paper preview → save → library.
2. **Reading loop:** Library → paper → read → annotate → discuss → ask → cite.
3. **Production loop:** Paper/annotation/Agent answer → finding/report/task → discuss → publish.
4. **Knowledge loop:** Topic/Project → related papers/findings/tasks → graph/evidence path → new question.

The same objects appear in every loop, with stable URLs and a shared relationship rail. The user never has to remember where an object “lives”; the interface shows it.

---

## 16. Dependencies and implementation sequence

### 16.1 Track 0 — UX stabilization (can start now)

No Document Intelligence or Agent Runtime dependency.

1. Fix the shell and mobile Workspace context (UX-P0-01).
2. Adopt Workspace-qualified routes (UX-P0-02).
3. Add route-level error/not-found boundaries and page titles (UX-P1-08).
4. Add skip link, h1, semantic tabs, contrast token, target sizes (UX-P1-09).
5. Add keyboard annotation fallback (UX-P0-03).
6. Add task detail route, board drill-down, collapsed create form (UX-P1-06).
7. Add report/finding list-detail and filters (UX-P1-07).
8. Add object breadcrumb + related rail using existing models (UX-P1-02).
9. Add project home (UX-P1-12).
10. Consolidate Library taxonomy and add sort/pagination (UX-P1-03).
11. Fix Members duplication/localization, Conferences row links (UX-P1-10/11).
12. Extract design primitives and type scale (UX-P2-01/02).

### 16.2 Track 1 — Document Intelligence shell (after Phase 3/3H)

Depends on `DocumentElement`, `DocumentElementRelation`, `DocumentEnrichment`, extraction status, and active version selection.

- Structure tree.
- Element inspector.
- Figure/table/equation overlays.
- Provenance and epistemic labels.
- Semantic filters.
- Paragraph/section anchors.

Do not build these against the current flat text cache. Do not fake a hierarchy.

### 16.3 Track 2 — Citations and grounded chat (after Phase 4)

Depends on `Citation`, `Conversation`, `ConversationMessage`, page-aware chunks, and retrieval.

- Citation chips.
- Evidence drawer.
- Page/region jump.
- “No citation” state.
- Conversation persistence and scopes.
- Paper/project/workspace scope selector.

Do not call the current full-text chat “grounded” or “cited.”

### 16.4 Track 3 — Research output publishing (after Phase 5)

Depends on citation attach/resolution and explicit AI-answer publishing.

- Save Agent answer as finding/report note with citations.
- `provenance=ai_assisted` badge.
- Publish flow with visibility choice.
- AI answer → discussion.

### 16.5 Track 4 — Knowledge graph and Workspace AI (after Phase 7/9)

Depends on `KnowledgeRelation`, graph traversal APIs, provenance, and bounded neighborhoods.

- Focus graph.
- Cross-paper graph.
- Evidence paths.
- Workspace AI scope.

### 16.6 Track 5 — Agent Runtime (after Phase 10 / D-40–D-47)

Depends on runtime, identity, sessions, memory, private Skills, tool authorization, and model provider abstraction.

- Persistent Agent entry point.
- Context chips.
- Tool activity.
- Memory settings.
- Private Skills.
- Long-running research jobs.
- Agent-generated output publishing.

### 16.7 Sequencing principle

> **Do not build a UI for data that does not exist.**

Build the shell, object pages, and navigation now. Build the paper-intelligence UI only when the hierarchy and citations exist. Build the Agent UI only when the runtime can supply evidence and authorization. This preserves trust and avoids placeholder interfaces that teach users the wrong model.

---

## 17. Current vs future capability matrix

| Capability | Current status | Evidence | Future direction |
|---|---|---|---|
| Workspace switching | Implemented | `workspace-switcher.tsx`; runtime | Workspace-qualified URLs, mobile switcher, localized roles, loading/error states. |
| Shared annotations | Implemented | `pdf-annotator.tsx`, `annotation-sidebar.tsx` | Keyboard creation, selection actions, real-time updates, links to findings/tasks. |
| Paper-level AI chat | Implemented, ungrounded | `paper-chat.tsx`; `chat/route.ts` | Replace/augment with grounded Agent; citations; tool activity; save paths. |
| Reading reports | Implemented | `research-outputs-panel.tsx` | List/detail, filters, citations, cross-links, AI-assisted publish later. |
| Research findings | Implemented | `research-outputs-panel.tsx` | Detail, relations UI, citations, topic/task links. |
| Finding relations | Schema only | `FindingRelation` model; P5 closure §4 | Graph API/UI in Phase 7. |
| Task management | Implemented | `research-task-panel.tsx`, task APIs | Detail page, board drill-down, bounded dependency search, task Discussion UI. |
| Task review/approval | Not implemented, deferred | P4-T06 / D-05b | Do not implement until approved. |
| Task multi-assignee | Not implemented | P4 plan | Do not invent. |
| Topic hierarchy | Implemented | `topic-hierarchy-view.tsx` | Overview/Manage split; cross-object tabs. |
| Topic semantic graph | Implemented, topic-only | `topic-graph-view.tsx` | Zoom/pan/search/focus; list alternative; cross-paper graph later. |
| Cross-paper Knowledge Graph | Not implemented | No `KnowledgeRelation` model | Phase 7 / D-12–D-19. |
| Document hierarchy | Not implemented | No `DocumentElement` model | Phase 3H; D-33–D-36. |
| Tables/figures/equations elements | Not implemented | No element model | Phase 3H. |
| Semantic enrichment | Not implemented | No `DocumentEnrichment` | Phase 3H; D-35. |
| Citations | Not implemented | No `Citation` model; P5 closure | Phase 4/5. |
| Conversation persistence | Current paper chat only | `PaperChatMessage` | Phase 4 `Conversation`/`ConversationMessage`; Phase 10 Agent sessions. |
| Workspace AI | Not implemented | Phase 9 proposed | Phase 9 after graph/provenance. |
| Agent Runtime | Not implemented | `AGENT_RUNTIME_ARCHITECTURE.md` | Phase 10; D-39–D-47. |
| Per-user memory/Skills | Not implemented | Proposed schema | Phase 10; D-44. |
| Global error boundary | Not implemented | No `error.tsx` | Add now. |
| Custom 404 | Not implemented | No `not-found.tsx` | Add now. |
| Global search | Not implemented | Library/Conferences only | Add now/soon. |
| In-app notification center | Not implemented | Task activity only | Future activity/notification surface. |
| Project home | Not implemented | `/projects` CRUD only | Add now. |
| Workspace-qualified URLs | Not implemented | Session default | Add now; D-09 direction. |

---

## 18. Verification and acceptance plan for the recommendation set

This section proposes how to verify the UX work once it is scheduled. It is not implemented.

| Area | Metric / check |
|---|---|
| Shell | No horizontal overflow at 320, 390, 640, 768, 1,024, 1,280, and 1,440 px; no overlap at 200% zoom; Workspace switch reachable at every width. |
| Workspace links | A link opened in a different session/Workspace lands on the correct object or a neutral “not available in this Workspace” state, never the wrong object. |
| Keyboard annotation | A keyboard-only user can create, select, and open an annotation; focus returns to a sensible place; axe/keyboard audit passes. |
| Paper intelligence | If implemented: selecting a section/figure/table opens correct provenance; citations land on the quoted page/region; no fabricated precision. |
| Agent | If implemented: every answer displays evidence or an explicit no-evidence state; tool activity is named but not raw; save actions create draft outputs only. |
| Tasks | A task can be opened, acknowledged, transitioned, assigned, and have a deliverable submitted from a mobile and keyboard-only flow. |
| Reports/findings | A user can create, find, open, cite (future), discuss, and share an output without scanning the full page. |
| Accessibility | Automated axe checks on core routes plus manual keyboard/screen-reader passes for paper, task, report, and settings. |
| Responsive | No fixed 640 px minimum graph on mobile; no nested full-height scroll traps in reader mode; touch targets ≥ 40 px. |
| Error states | Simulated API failure on each object route shows a localized, recoverable error, not a framework overlay. |
| Performance | Library/task/report lists remain responsive at representative workspace size; no unbounded client-side filtering without pagination. |

---

## 19. Supporting screenshots and references

### 19.1 Existing screenshots

These files exist in `assets/screenshots/` and were used as supporting evidence. **Caveat:** they show the earlier four/five-tab shell, not the current ten-item shell.

| File | Useful evidence |
|---|---|
| `assets/screenshots/today.png` | Briefing + list composition, editorial reading column, digest CTA. |
| `assets/screenshots/library1.png` | Library filter density, rows, labels, saved-by metadata. |
| `assets/screenshots/library2.png` | Paper workspace: PDF + Intro/TOC + reading state; four-tab sidebar. |
| `assets/screenshots/library3.png` | Paper AI chat: streaming answer without citations; layout evidence only, since the capture predates the current visibility note. |
| `assets/screenshots/library4.png` | Annotations tab: filter/sort, page grouping, quote cards, area preview. |
| `assets/screenshots/library5.png` | Comments tab: paper-level thread, reply, composer. |
| `assets/screenshots/conferences.png` | Catalog facets, dense rows, PDF/Source/Scholar/Save actions; static titles. |
| `assets/screenshots/settings1.png` | Preferences form: raw topics/keywords/categories/exclusions fields. |
| `assets/screenshots/settings2.png` | LLM settings (as described by README alt text). |
| `assets/screenshots/settings3.png` | Notification settings (as described by README alt text). |

### 19.2 Source evidence index

| Claim | Evidence |
|---|---|
| Ten flat nav items; overflow-prone header | `apps/web/components/app-shell.tsx:23-68`; `apps/web/components/top-nav.tsx:37-62` |
| Mobile menu omits Workspace switcher | `apps/web/components/mobile-nav.tsx:69-88`; `apps/web/components/app-shell.tsx:45-48` |
| Session-default Workspace, not route-qualified | `apps/web/app/(dashboard)/layout.tsx:10`; `apps/web/app/(dashboard)/papers/[paperId]/page.tsx:26` |
| `?workspaceId` links not used for page context | `apps/web/components/research-task-panel.tsx:1091-1101`; `apps/web/components/research-outputs-panel.tsx:360-369`; `apps/web/lib/contribution-ui.ts:153-163` |
| Four paper tabs; no tab semantics | `apps/web/components/paper-workspace.tsx:104, 579-596` |
| Outline only in Intro/Analysis | `apps/web/components/analysis-panel.tsx:44-94, 240-267` |
| Full-text chat; no citations | `apps/web/app/api/papers/[paperId]/chat/route.ts:58-76`; `apps/web/components/paper-chat.tsx` |
| Save-to-comments only | `apps/web/components/paper-chat.tsx:123-142, 192-215` |
| Keyboard/pointer annotation flow | `apps/web/components/pdf-annotator.tsx:905-965, 1105-1117` |
| Library dual taxonomy | `apps/web/app/(dashboard)/library/page.tsx:512-576` |
| Library in-memory filtering / no pagination | `apps/web/app/(dashboard)/library/page.tsx:116-185` |
| Conference title static | `apps/web/app/(dashboard)/conferences/catalog-list.tsx:141-149` |
| Task list/board; no detail route | `apps/web/components/research-task-panel.tsx:407-487, 829-871, 895-1174` |
| Dependency candidates limited to loaded page | `apps/web/lib/research-task-ui.ts:266-283`; `apps/web/lib/research-tasks.ts:29` |
| Reports/findings always-open forms; no citations | `apps/web/components/research-outputs-panel.tsx:521-836` |
| Topic graph fixed min width; no zoom | `apps/web/components/topics/topic-graph-canvas.tsx:42-49`; `apps/web/components/topics/topic-graph-view.tsx:420-501` |
| Topic metadata exposes depth/sortOrder | `apps/web/components/topics/topic-hierarchy-view.tsx:807-815` |
| Members duplicated + hard-coded actions | `apps/web/app/(dashboard)/settings/members/page.tsx:68-135`; `apps/web/components/members-manager.tsx:64, 98-160` |
| No error/not-found routes | `find apps/web/app -name 'error.tsx' -o -name 'not-found.tsx'` returned no matches |
| One static browser title | `apps/web/app/layout.tsx:7-10` |
| Today has no h1 | `apps/web/app/(dashboard)/today/page.tsx:131-170`; runtime measurement found zero h1 |
| Contrast token failure | `apps/web/tailwind.config.ts:25-42`; measured 4.38:1 for `muted` on `canvas` |
| Tiny type usage | 87 × `text-[11px]`, 29 × `text-[10px]`, plus bespoke sizes in `researchers-view.tsx` and `hot-topics-card.tsx` |
| Reduced motion / focus styles | `apps/web/app/globals.css:23-42` |
| Confirm dialog focus management | `apps/web/components/confirm-dialog.tsx:35-63` |
| Accessible filter menu | `apps/web/components/filter-dropdown.tsx:75-199` |
| Accessible row menu | `apps/web/components/row-menu.tsx:31-118` |

### 19.3 Architecture references

| Topic | Reference |
|---|---|
| Hierarchical paper intelligence | `docs/architecture/DOCUMENT_INTELLIGENCE.md`; `P0-product-decisions.md` §0E.1 (D-33–D-36) |
| Proposed hierarchy/agent schema | `docs/architecture/DATA_MODEL.md` §12 |
| Agent Runtime | `docs/architecture/AGENT_RUNTIME_ARCHITECTURE.md` |
| Roadmap phases | `docs/architecture/DEVELOPMENT_ROADMAP.md` |
| Workspace context / D-09 | `docs/architecture/P0-product-decisions.md` §3.5 |
| Task scope and deferrals | `docs/architecture/P4-IMPLEMENTATION-PLAN.md`; `P5-CLOSURE-REPORT.md` §8 |
| Citation/AI-answer blocking | `docs/architecture/P5-CLOSURE-REPORT.md` §4, §8, §10 |

---

## 20. Audit limitations

1. **No live production data.** The runtime shell was rendered against a disposable test database. The Library route failed there because the database predated the `Project` migration; no product conclusion about Library rendering was drawn from that failure.
2. **Screenshots predate the current shell.** They are supporting evidence for reading, annotation, chat, conference, and settings layouts, not for the current ten-tab navigation.
3. **No screen-reader session.** Accessibility findings are based on source, semantic inspection, contrast measurement, and keyboard-flow reasoning. A manual NVDA/VoiceOver pass is still required before closing accessibility work.
4. **No performance profiling at production scale.** Library filtering is observably in-memory; no timing benchmark was run. The report flags scale risk, not a measured regression.
5. **Future sections are design direction.** They are consistent with the approved architecture but are not approved implementation. No feature described in §10–§12 should be represented as existing.
6. **Product naming is unresolved.** The report uses ResearchFlow for the product and notes the current Paper Viewer UI name. A naming decision is a product/design task, not an implementation detail.

---

## 21. Final audit conclusion

The current product is a strong collaborative reading foundation with a real domain model, real Workspace authorization, and several excellent interaction details. Its primary UX problem is not a lack of features. It is **a lack of visible continuity** between the objects those features create.

The highest-value path is:

1. **Stabilize the shell and Workspace context.** Fix overflow, mobile Workspace identity, and Workspace-qualified links.
2. **Make every object a place.** Add detail routes, breadcrumbs, and a relationship rail for papers, tasks, findings, reports, topics, and projects.
3. **Consolidate the vocabulary.** One topic taxonomy, honest Contributions scope, one Members list, one notification concept.
4. **Make the reader a workspace.** Persistent structure, contextual selection actions, and a clear path from reading to research output.
5. **Add intelligence only with evidence.** Document hierarchy, citations, and Agent tools must be built on the approved substrate; do not fake them in the UI.
6. **Preserve the domain.** No reviewer, approval, or multi-assignee behavior until approved; no weakening of Workspace authorization or visibility.

Done in that order, ResearchFlow can move from “a good shared paper reader with tasks and reports” to “a research collaboration and intelligence platform” without discarding the strong foundation already built.
