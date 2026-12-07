# WF-0 — Product Decision Register

**Document type:** Canonical product decision register and architecture reconciliation
**Workflow:** WF-0 — Product Decision Consolidation
**Status:** `APPROVED` for the twelve WF-0 confirmed product-owner decisions in §5, the six Project Manager decisions `PD-PM-01`–`PD-PM-06` in §5A, and the four Project Leadership decisions `PD-PM-07`–`PD-PM-10` in §5B. Every implementation recommendation remains `PROPOSED`, `DEFERRED`, or `BLOCKED` unless it is explicitly listed as approved.
**Date:** 2026-12-06 (original); amended 2026-12-07 and 2026-12-08
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD at inspection:** `feat/t3-3-chunk-persistence` / `5b4416bc46972828f3e1cbf204572734ed4a7b39`
**Branch / HEAD at Project Manager amendment:** `feat/t3-3-chunk-persistence` / `e1e4e3ba0b8dbbeb89f1e138527e9f7ba29d36f2`
**Branch / HEAD at Project Leadership amendment:** `feat/t3-3-chunk-persistence` / `860a3db63d8eb8682600e000fa788803ea4ea16a`
**Scope:** Documentation only. This register authorizes no source code, schema, migration, API, route, component, production UI, commit, or push.

**Reconciled documents:**

1. `docs/product/RESEARCHFLOW-PRODUCT-VISION.md`
2. `docs/product/RESEARCHFLOW-UX-ARCHITECTURE.md`
3. `docs/product/RESEARCHFLOW-EXISTING-SYSTEM-INTEGRATION.md`
4. `docs/product/RESEARCHFLOW-UX-IMPLEMENTATION-ROADMAP.md`

> **Authority note.** This register is canonical only for the decisions it records. It does not silently promote a `PROPOSED` item from the four source documents, and it does not reopen an approved decision from `P0-product-decisions.md`, `ARCHITECTURAL_DECISIONS.md`, `DATA_MODEL.md`, or the current schema. Where the source documents conflict, §9 records the conflict instead of choosing a winner by implication.

> **Amendment note (2026-12-07).** The Product Owner explicitly approved six additional Project Manager decisions, `PD-PM-01`–`PD-PM-06`, recorded in §5A. They resolve the Project Manager blocking questions that were previously `BLOCKED` in §13 (`UQ-02`, `UQ-04`, `UQ-05`) and the sequencing conflict `PM-Q25`. The original WF-0 record, its statuses, its contradictions, and its unresolved questions are preserved; resolved rows are marked `RESOLVED` with a pointer to §5A and §13.1 rather than being deleted or rewritten. These six approvals authorize the Project Manager V1 implementation contract in `docs/architecture/PROJECT-MANAGER-V1-IMPLEMENTATION-SCOPE.md`. They do **not** authorize implementation, schema, API, or UI work in this documentation mission.

> **Amendment note (2026-12-08).** The Product Owner explicitly approved four additional Project Leadership decisions, `PD-PM-07`–`PD-PM-10`, recorded in §5B. They add an optional per-Project Lead responsibility without changing Workspace roles, Task authorization predicates, or the accepted `PD-PM-02` rules. They do not introduce `ProjectMember`, a project role system, or a permission bundle. The Project Manager V1 contract now includes the Project Lead data, API, activity, lifecycle, and acceptance requirements. These four approvals still authorize **no implementation**; a separate implementation mission is required.

---

## 1. Purpose, scope, and reading rules

### 1.1 Purpose

The four source documents describe a strong product direction, but they were written as a vision, a UX specification, an integration audit, and a roadmap. Each contains its own status vocabulary, its own open-decision list, and overlapping recommendations. That makes it impossible to tell, without cross-reading, which statements are:

- already confirmed by the Product Owner;
- existing architecture that cannot be changed by implication;
- useful architectural recommendations that still need approval;
- unresolved questions that block implementation.

This register resolves that problem. It establishes one canonical list of twelve product decisions, records the evidence behind each one, states explicitly what each decision does **not** authorize, and maps the unresolved material that remains.

### 1.2 What this register does

- Records the twelve product-owner decisions supplied for WF-0 in one canonical place.
- Reconciles those decisions with the four source documents and with the verified existing system.
- Separates confirmed decisions from architectural constraints, recommendations, and unresolved questions.
- Identifies contradictions and terminology collisions between the source documents.
- Defines acceptance criteria for the decision consolidation itself.
- Provides a traceability matrix from each decision to the four source documents.

### 1.3 What this register does not do

- It does not approve the overall product vision, the UX architecture, or the roadmap as implementation programs.
- It does not approve any schema, model, API, route, component, or UI change.
- It does not approve `WV-01`–`WV-15`, `INT-01`–`INT-15`, or `UX-D1`–`UX-D12` in bulk.
- It does not resolve every open question. §13 lists what remains.
- It does not change the status of an existing architectural decision.
- It does not treat a shared Journey path as a grant of access to an underlying resource.

### 1.4 Source precedence

When statements conflict, use this order:

1. **Confirmed product-owner decisions for WF-0** (§5, `PD-01`–`PD-12`).
2. **Approved product and architectural decisions** in `P0-product-decisions.md`, `ARCHITECTURAL_DECISIONS.md`, and the approved sections of `DATA_MODEL.md`.
3. **Verified existing behavior** in the schema, domain rules, services, routes, and UI, as recorded in the integration audit and re-checked for this register.
4. **The four source documents**, which are all `PROPOSED` or audit material and do not authorize implementation by themselves.
5. **Recommendations in this register**, which are `PROPOSED` unless explicitly marked otherwise.

A lower layer never overrides a higher layer silently. If a higher-layer decision is ambiguous, the ambiguity is recorded as an unresolved question.

### 1.5 Critical authorization rule

> **Journey visibility is not resource authorization.**

A member who can see another researcher's path can see that the path exists and how it is shaped. That member does **not** automatically gain access to every paper, annotation, report, finding, task, project, file, or discussion referenced by that path. Every canonical object must be re-authorized against the existing Workspace, Library, task, project, and D-02 visibility rules before its content or even its existence is shown.

This rule applies to the Workstation, the Task Manager, the Project Manager, the inspector, search, counts, facets, participant lists, graph edges, and AI context assembly.

---

## 2. Status and classification vocabulary

### 2.1 Decision status

| Status | Meaning in this register |
|---|---|
| `APPROVED` | Explicitly confirmed by the Product Owner for the stated scope. It is still not, by itself, authorization to implement schema, API, or UI. |
| `PROPOSED` | A recommendation or direction awaiting explicit approval. It must not be described as decided. |
| `DEFERRED` | Intentionally not decided now. Deferral is not rejection, but it is also not permission. |
| `BLOCKED` | Cannot be accepted or implemented until a named dependency, decision, or architectural gap is resolved. |

### 2.2 Classification

| Classification | Meaning |
|---|---|
| **CPO — Confirmed product-owner decision** | Supplied as a WF-0 product decision. Recorded in §5. |
| **EAC — Existing architectural constraint** | Approved, accepted, or implemented behavior that this register must work within. Not re-opened by implication. Recorded in §7. |
| **AR — Architectural recommendation** | A design proposal from the source documents or this register. Not approved unless the Product Owner explicitly approves it. Recorded in §8. |
| **UQ — Unresolved question** | A question that cannot be answered from the available decisions and evidence. Recorded in §13. |

### 2.3 Status discipline

- A `PROPOSED` recommendation is never written as `APPROVED` in this register.
- An `APPROVED` product decision does not automatically approve the mechanism proposed to implement it.
- A `DEFERRED` decision is not a soft approval.
- A `BLOCKED` item must name the blocker.
- An `EAC` is not a product decision to re-litigate in WF-0; changing it requires its own decision and, where relevant, a migration gate.

---

## 3. Evidence baseline

### 3.1 Source-document status

| Document | Stated status | Role in this register |
|---|---|---|
| `RESEARCHFLOW-PRODUCT-VISION.md` | `PROPOSED` | Product direction, object model, principles, and `WV-01`–`WV-15`. |
| `RESEARCHFLOW-UX-ARCHITECTURE.md` | `PROPOSED` | Target IA, screens, interaction model, visual grammar, and `UX-D1`–`UX-D12`. |
| `RESEARCHFLOW-EXISTING-SYSTEM-INTEGRATION.md` | Audit and mapping only | Verified current-system evidence, gaps `G1`–`G18`, and `INT-01`–`INT-15`. |
| `RESEARCHFLOW-UX-IMPLEMENTATION-ROADMAP.md` | `PROPOSED` | Phases `WF-0`–`WF-8`, gates, and sequencing. |

The integration audit explicitly states that it did not run a fresh full test suite or a fresh database migration. This register therefore treats its capability claims as source-inspection evidence, not as a fresh runtime certification. Where this register needed a behavior claim, it re-checked the relevant source file.

### 3.2 Existing-system evidence used

| Evidence | What it establishes |
|---|---|
| `packages/db/prisma/schema.prisma` | Canonical entities; no `JourneyPath`, `ResearchQuestion`, `KnowledgeRelation`, `TimeEntry`, `TaskManager`, or task-to-project link exists. |
| `packages/core/src/permissions.ts` | Workspace roles are `owner`, `admin`, `member`; project management and task assignment are OWNER/ADMIN; task editing is creator/OWNER/ADMIN. |
| `packages/core/src/research-tasks.ts` | Task reads are structural and workspace-wide for active members, not D-02 personal visibility. |
| `packages/core/src/visibility.ts` | `PERSONAL` annotations, reports, and findings are author-only; OWNER/ADMIN get no automatic personal access. |
| `apps/web/lib/workspace-context.ts` | Route Workspace is authoritative; session default is a legacy fallback. |
| `apps/web/components/app-shell.tsx` | Ten flat top-level destinations. |
| `apps/web/app/(dashboard)/tasks/page.tsx` | Task surface is a board/list panel; no task detail route. |
| `apps/web/app/(dashboard)/projects/page.tsx` | Project surface is a CRUD management component; no project detail/home. |
| `apps/web/components/project-manager.tsx` | A component named `ProjectManager` exists, but it is a small CRUD list, not the full structured Project Manager interface. |
| `docs/architecture/RESEARCH_LIBRARY_L0_DECISION_GATE.md` | "Task Manager" already has a specific L1b meaning: a designated manager principal for `TASK_PARTICIPANTS`, not a UI. |
| `docs/architecture/DATA_MODEL.md` | `Project` is flat; no `ProjectMember`; reports/findings/tasks do not carry a project FK; adding one is future work. |

### 3.3 Working-tree preservation

At inspection, `docs/product/` was entirely untracked, and `docs/architecture/T3-4A-SCOPE-AND-READINESS-REPORT.md` was also untracked. Those files were read but not modified. This register is a new documentation file only.

---

## 4. Decision summary

The twelve decisions below are the confirmed product-owner decisions for WF-0. Each is recorded in full in §5.

| ID | Decision | Status | Classification | Implementation gate |
|---|---|---|---|---|
| `PD-01` | ResearchFlow is a Collaborative Research Workstation. | `APPROVED` | CPO | No schema gate. Default destination and IA remain `PROPOSED`. |
| `PD-02` | Research Journey is a shared collaborative environment; members can see one another's research paths. | `APPROVED` | CPO | Journey membership and private-path mode remain unresolved. |
| `PD-03` | Each researcher has an independently identifiable, color-coded research path. | `APPROVED` | CPO | Palette, color limit, and shared-node rendering remain `PROPOSED`. |
| `PD-04` | Multiple researchers may interact with the same canonical resource, such as a Paper. | `APPROVED` | CPO | Journey projection shape remains `PROPOSED`. |
| `PD-05` | Task Manager and Project Manager are structured management interfaces. | `APPROVED` | CPO | IA placement, naming, and the task-project link remain `PROPOSED`/`BLOCKED`. |
| `PD-06` | Managers can manage and inspect open Tasks and open Projects within their management scope. | `APPROVED` | CPO | The definition of "manager" and "management scope" was `BLOCKED` (`UQ-02`); resolved for v1 by `PD-PM-02`. |
| `PD-07` | Researchers can inspect their relevant open Tasks and Projects. | `APPROVED` | CPO | "Relevant" as a filter versus an access restriction remains `BLOCKED` (`UQ-03`). |
| `PD-08` | Task and Project management interfaces are primarily table-oriented, with graph-based representations of their management relationships. | `APPROVED` | CPO | Graph sources, task-project edges, and the graph library remain `PROPOSED`/`BLOCKED`. |
| `PD-09` | Research Journey is an interactive environment for exploring, connecting, working, recording, and advancing research. | `APPROVED` | CPO | Concrete journey schema and actions remain `PROPOSED`. |
| `PD-10` | Journey visualization must represent the actual research trajectory, not merely task dependencies. | `APPROVED` | CPO | Explicit `JourneyStep` model and TaskDependency overlay remain `PROPOSED`. |
| `PD-11` | Task Manager, Project Manager, and Research Journey must reuse canonical domain entities; no duplicate Task, Project, or Paper models. | `APPROVED` | CPO and EAC | Additive gaps must be resolved without duplicate models. |
| `PD-12` | Research Journey and Knowledge Graph are distinct conceptual systems. | `APPROVED` | CPO and EAC | `KnowledgeRelation` model remains `PROPOSED`. |

> The summary statuses above apply to the decision statements, not to every clause in the detailed sections. Each detailed decision contains a "decision boundary" table that marks the implementation-level sub-items as `PROPOSED`, `DEFERRED`, or `BLOCKED`.

> **Amendment note.** This table is the 2026-12-06 WF-0 summary. The 2026-12-07 Project Manager amendment in §5A resolves the `PD-05` task-project gate and the `PD-06` manager-scope gate. The 2026-12-08 Project Leadership amendment in §5B adds `PD-PM-07`–`PD-PM-10`; it does not alter the twelve WF-0 decisions or `PD-PM-01`–`PD-PM-06`. Those rows remain historically accurate only for the earlier date.

---

## 5. Detailed decisions

> **Historical-scope note.** The twelve subsections below preserve the 2026-12-06 record, including the statuses that were current at that time. Where a 2026-12-07 decision in §5A later resolves one of their `PROPOSED`/`BLOCKED` items (`PD-PM-01`, `PD-PM-02`, `PD-PM-03`), §5A and §13.1 control. The original text is not deleted; it is the audit trail of what was not yet decided.

### 5.1 PD-01 — ResearchFlow is a Collaborative Research Workstation

| Field | Value |
|---|---|
| **Decision ID** | `PD-01` |
| **Decision title** | ResearchFlow is a Collaborative Research Workstation |
| **Status** | `APPROVED` |
| **Classification** | Confirmed product-owner decision |
| **Authority** | WF-0 product-owner decision set, 2026-12-06 |

#### Problem statement

The current product reads as a collection of adjacent modules: a PDF reader, a Library, a topic tree, a task board, a project list, reports, findings, and settings. A researcher must remember relationships that the interface should be able to show. The product lacks a single identity and a center of gravity that explains why these capabilities belong together.

#### Existing system behavior

- ResearchFlow is a single Next.js App Router application with `apps/web`, `packages/core`, `packages/db`, and `packages/storage`.
- Workspace tenancy is implemented and server-authoritative for API routes.
- The dashboard shell exposes ten flat destinations: Today, Conferences, Researchers, Library, Projects, Topics, Contributions, Reports, Tasks, and Settings.
- Canonical objects already exist: `Paper`, `WorkspacePaper`, `LibraryResource`, `Topic`, `Project`, `ResearchTask`, `TaskAssignment`, `TaskDependency`, `TaskDeliverable`, `ReadingReport`, `ResearchFinding`, `Discussion`, `Annotation`, `Comment`, and `Activity`.
- There is no Workstation route, no journey model, no global search, no task detail route, and no project detail/home.
- Dashboard pages still resolve Workspace from the session default (`allowSessionDefault: true`), even though API routes use `/api/w/[workspaceId]/...`.

#### Available alternatives

1. **Module bundle.** Keep the ten destinations and add more pages. This preserves the current fragmentation and gives no product center.
2. **PDF-reader-centric product.** Make reading the primary experience and attach the rest. This under-serves planning, execution, evidence, and outputs.
3. **Generic project/task manager with papers attached.** This makes ResearchFlow compete with generic work tools and loses the research-specific object model.
4. **Collaborative Research Workstation.** Treat the Workstation as the composition layer over canonical research objects, with Library, Work, Knowledge, Outputs, and Team feeding it.

#### Recommended decision

Adopt alternative 4. ResearchFlow's identity is a **Collaborative Research Workstation**, not a dashboard, not a PDF reader with tabs, and not a task board with papers attached. The Workstation is the experience layer that composes canonical objects; it is not a second data store.

**Confirmed:** the product identity and center-of-gravity statement.

**Not confirmed by `PD-01`:** that the Workstation is the default post-login destination (`WV-01`), that the IA must have exactly six destinations, or that any specific route or shell must be built now. Those remain `PROPOSED` in §8.

#### Data model implications

- No new table is required by the identity statement alone.
- The Workstation must compose existing canonical entities rather than duplicate them.
- Any journey layer is a separate, gated investment (`PD-09`, `PD-10`, §11), not a prerequisite for the identity.
- The Workstation must not introduce a second Paper, Task, Project, Document, Report, Finding, Deliverable, or Time model.

#### Authorization and visibility implications

- The Workspace remains the collaboration and security boundary.
- The Workstation may not widen access to any object.
- Any Workstation route must resolve the route Workspace and re-authorize each canonical object.
- The Workstation must not become an existence oracle: inaccessible objects are absent, not labelled as forbidden.

#### UX implications

- The product should feel like one environment with continuity across paper, question, task, experiment, finding, report, and deliverable.
- The interface should expose relationships instead of requiring memory.
- The Workstation should be calm, dense, and scholarly, not a vanity dashboard.
- The other surfaces should feed the Workstation or provide focused deep-work pages that link back to it.

#### Dependencies

- `PD-02`–`PD-12` for the journey, management, reuse, and separation decisions.
- `WV-01`, `WV-09`, and `WV-13` for default destination, inspector, and route strategy; all remain `PROPOSED`.
- `WF-1` for a shell and continuity layer; not authorized by this register.

#### Acceptance criteria

- The canonical product identity is used consistently in architecture and UX documents.
- No document describes ResearchFlow as a generic dashboard, a PDF reader, or a task board as its primary identity.
- Every major canonical object is reachable from the Workstation concept without creating a duplicate model.
- The Workstation is described as a composition layer, not a second source of truth.
- The default-destination and IA decisions are separately approved before implementation.

#### Decision boundary

| Component | Status | Note |
|---|---|---|
| Collaborative Research Workstation identity | `APPROVED` | Confirmed by `PD-01`. |
| Workstation as default post-login destination | `PROPOSED` | `WV-01`; not confirmed by `PD-01`. |
| Six-destination IA and shell | `PROPOSED` | UX architecture recommendation; see `C-03`. |
| Workstation route and implementation | `PROPOSED` | Requires `WF-1` authorization. |
| No duplicate canonical models | `APPROVED` | Also an existing architectural constraint. |

---

### 5.2 PD-02 — Research Journey is a shared collaborative environment

| Field | Value |
|---|---|
| **Decision ID** | `PD-02` |
| **Decision title** | Research Journey is a shared collaborative environment; members can see one another's research paths |
| **Status** | `APPROVED` |
| **Classification** | Confirmed product-owner decision |
| **Authority** | WF-0 product-owner decision set, 2026-12-06 |

#### Problem statement

Research work is currently visible only through separate objects and pages. A researcher's actual path through papers, questions, experiments, and outputs is not represented, so the team cannot see where members share reading, where they diverge, or where work is blocked. At the same time, a naive shared view could expose personal annotations or private content.

#### Existing system behavior

- There is no journey, path, shared-node, path-membership, or step model.
- `Annotation`, `ReadingReport`, and `ResearchFinding` support `PERSONAL` and `WORKSPACE` visibility. `PERSONAL` content is readable only by its author; OWNER/ADMIN get no automatic access.
- `ResearchTask` visibility is structural: every active member may read the Workspace's task list. "My tasks" is a filter, not a second tenant.
- `Project` visibility is workspace-wide; project management is OWNER/ADMIN.
- Path visibility is undefined. `UX-D1` and `INT-01` both record it as unresolved.
- The product vision's `WV-11` says personal/path privacy should follow the existing D-02 model, but D-02 governs content visibility, not the visibility of a trajectory.

#### Available alternatives

1. **Private by default.** A path is visible only to its owner until explicitly shared. This maximizes privacy but weakens the collaborative premise.
2. **Shared paths by default within a Journey.** Members can see one another's path shape and membership; underlying content remains separately authorized.
3. **Shared skeleton with private overlay.** The path shape is shared, but annotations, notes, and personal work are hidden unless explicitly shared.
4. **Per-path visibility.** Each path chooses its own visibility. This is flexible but adds a permission model and UX burden.

#### Recommended decision

Adopt alternative 2, with the protections of alternative 3 where content is personal. A Journey is a shared collaborative environment. Members of that Journey can see one another's research paths: the path owner, color, name, status, and path membership. That visibility is a **trajectory visibility**, not a content grant.

**Confirmed:** shared collaborative environment; members can see one another's paths.

**Not confirmed by `PD-02`:**

- whether "Journey" means the whole Workspace or a smaller container (`UQ-01`);
- whether a member may keep a private/personal path (`UQ-07`);
- whether a path has a `visibility` column or inherits Workspace membership;
- whether a path can be co-edited;
- that a visible path grants access to any underlying paper, annotation, report, finding, task, or project.

The recommended v1 interpretation is: a Journey is Workspace-scoped, and its members are the active Workspace members. A narrower Journey membership model is a separate decision and is not approved here.

#### Data model implications

- A future `JourneyPath` needs at least Workspace, owner, name, color key, and status.
- A path visibility field is `PROPOSED`, not required by the confirmed decision. If introduced, its default should be `WORKSPACE` within the Journey, consistent with the confirmed shared behavior.
- A future `JourneyPathNode` separates participation from the shared canonical object.
- A future `JourneyNode` is a projection/membership record, not a copy of the canonical resource.
- No schema is created by this register.

#### Authorization and visibility implications

- **Path visibility:** members of the Journey can see the path.
- **Resource visibility:** each paper, annotation, report, finding, task, project, and file is re-authorized independently.
- **Personal content:** D-02 remains authoritative. A visible path does not make a `PERSONAL` annotation or report readable.
- **Participant lists and counts:** include only participants whose path and content the viewer may see. A hidden participant must not be inferred from a count.
- **Edit authority:** path ownership is owner-only unless a future sharing/co-editing decision says otherwise. Seeing a path is not editing it.
- **Cross-Workspace:** no cross-Workspace journey or path visibility.
- **No existence leak:** if a resource referenced by a visible path is inaccessible, the inspector shows an unavailable/empty state without revealing its title or content.

#### UX implications

- The path rail and team lens make paths visible.
- A shared resource node shows participating paths, not a single owner's color.
- The inspector names the path owner and the canonical object.
- Personal content is absent from shared sections, not greyed out with a revealing label.
- Archiving a path hides it from default views but preserves history and attribution.

#### Dependencies

- `PD-03` and `PD-04` for path identity and shared resources.
- `PD-12` for the distinction from the Knowledge Graph.
- `WV-02` and `WV-11`; both remain `PROPOSED` in their detailed form.
- `UX-D1` / `INT-01`; the default path visibility question is partially resolved for Journey paths by `PD-02`, but private-path mode remains open.
- `UQ-01` and `UQ-07`.

#### Acceptance criteria

- Two active members of the same Journey can see each other's path identity and membership.
- A shared Paper appears once as a canonical resource, with multiple path participations.
- A visible path does not grant access to a `PERSONAL` annotation, report, or finding.
- An inaccessible resource behind a visible path does not leak its title, metadata, or existence.
- A path cannot be edited by a non-owner without a separate approved sharing rule.
- No cross-Workspace path is visible.

#### Decision boundary

| Component | Status | Note |
|---|---|---|
| Shared collaborative Journey | `APPROVED` | Confirmed by `PD-02`. |
| Members can see one another's paths | `APPROVED` | Confirmed by `PD-02`. |
| Journey membership = active Workspace membership for v1 | `PROPOSED` | Recommended interpretation; `UQ-01`. |
| Path visibility field and default | `PROPOSED` | Do not add schema yet. |
| Private/personal path mode | `DEFERRED` | Not confirmed; `UQ-07`. |
| Path co-editing | `DEFERRED` | Not confirmed. |
| Path visibility grants resource access | **Rejected** | Contradicts the critical authorization rule. |

---

### 5.3 PD-03 — Each researcher has an independently identifiable, color-coded path

| Field | Value |
|---|---|
| **Decision ID** | `PD-03` |
| **Decision title** | Each researcher has an independently identifiable, color-coded research path |
| **Status** | `APPROVED` |
| **Classification** | Confirmed product-owner decision |
| **Authority** | WF-0 product-owner decision set, 2026-12-06 |

#### Problem statement

When several researchers use the same canonical paper or question, a single shared node can become visually ambiguous. The interface needs a stable way to identify whose trajectory is whose without copying the underlying resource or encoding object type through color.

#### Existing system behavior

- There is no path or color assignment model.
- The application has a coherent token system (`canvas`, `surface`, `border`, `ink`, `muted`, `accent`, `danger`, `success`) and a global focus-visible style.
- Color is already used for status and semantic treatment in different parts of the UI.
- There is no `colorKey` field and no fixed path palette.

#### Available alternatives

1. **Color by resource type.** Paper is one color, task another. This makes shared participation unreadable and confuses type with ownership.
2. **Color by status.** Blocked and active are colored. This duplicates the status badge and changes as work changes.
3. **Color by researcher/path.** Each path has a stable color. Shared nodes show participating paths.
4. **No color.** Rely on labels and shape only. This is accessible but loses a useful path-identity cue.

#### Recommended decision

Adopt alternative 3. A path has a stable, owner-associated color. Color identifies the path, not the resource type. Every color encoding must also have a label, icon, shape, pattern, or text alternative.

**Confirmed:** independently identifiable, color-coded research paths.

**Not confirmed by `PD-03`:** the exact palette, the number of colors, the storage shape, the "other paths" aggregate, the segmented-ring treatment, or that color must never encode resource type. Those are architectural/UX recommendations in §8.

The recommended implementation is a fixed accessible palette of eight path colors, stored as a `colorKey` rather than arbitrary hex, with an "Other paths" aggregate beyond eight visible paths. Shared nodes use a neutral fill and a segmented ring of participant colors. This recommendation is `PROPOSED`.

#### Data model implications

- A future `JourneyPath` should store a stable `colorKey` (enum or constrained string), not a per-render random hex.
- Color assignment should be deterministic: assign the next unused key, do not randomize per render.
- A shared canonical resource must not store an owner color. Color belongs to path participation or path membership.
- No color model is created by this register.

#### Authorization and visibility implications

- Color is not an authorization signal. A path color does not grant access.
- A path's color and owner are visible only where the path is visible.
- A hidden participant must not be revealed by a color segment or count.
- Color must not be used to imply that a shared resource belongs to one researcher.

#### UX implications

- The legend lists path colors and owners.
- Shared nodes use participant chips or a segmented ring.
- Object type is encoded by icon, shape, and label, not by path color.
- Status is encoded by badge and text, not by path color.
- The palette must meet contrast requirements on canvas, surface, and white backgrounds.
- Beyond the visible color limit, use an aggregate and a participant list rather than generating arbitrary colors.

#### Dependencies

- `PD-02` for path visibility.
- `PD-04` for shared resources.
- `UX-D10` for the color limit and "other paths" behavior.
- `WV-04`; remains `PROPOSED`.

#### Acceptance criteria

- Each visible path has a stable identity and color across views.
- Color is assigned to the path, not to the resource type.
- A shared Paper does not take one owner's color.
- Color is never the only signal of path, status, or type.
- The palette is accessible and bounded.
- A hidden path is not disclosed by a color legend or participant count.

#### Decision boundary

| Component | Status | Note |
|---|---|---|
| Independently identifiable, color-coded paths | `APPROVED` | Confirmed by `PD-03`. |
| Fixed eight-color palette | `PROPOSED` | UX recommendation; `UX-D10`. |
| `colorKey` storage | `PROPOSED` | Future journey schema. |
| Shared node segmented ring | `PROPOSED` | UX recommendation. |
| Color never encodes resource type | `PROPOSED` | Product principle in the vision; not separately approved in WF-0. |
| "Other paths" aggregate | `PROPOSED` | UX recommendation. |

---

### 5.4 PD-04 — Multiple researchers may interact with the same canonical resource

| Field | Value |
|---|---|
| **Decision ID** | `PD-04` |
| **Decision title** | Multiple researchers may interact with the same canonical resource, such as a Paper |
| **Status** | `APPROVED` |
| **Classification** | Confirmed product-owner decision |
| **Authority** | WF-0 product-owner decision set, 2026-12-06 |

#### Problem statement

Three researchers may study the same paper for different reasons. If the product represents that as three paper records, the team loses shared reading history, annotations, references, and canonical identity. If it represents it as one shared read-only record, researchers lose their independent paths and work.

#### Existing system behavior

- `Paper` is global bibliographic identity.
- `WorkspacePaper` is the Workspace association, unique on `(workspaceId, paperId)`.
- `LibraryResource` is the Workspace catalog/access wrapper, unique on `(workspaceId, paperId)` in L1.
- Annotations, comments, reading state, reports, and findings are Workspace-scoped and, where applicable, visibility-scoped.
- Tasks, assignments, dependencies, and deliverables are Workspace-scoped.
- There is no path or journey membership model.
- No mechanism currently represents "the same paper used by three different researcher paths."

#### Available alternatives

1. **Copy the paper per researcher.** This preserves personal context but destroys canonical identity and shared evidence.
2. **One shared canonical resource with many path memberships.** The paper exists once; each researcher has a path through it.
3. **One shared read-only resource.** This prevents duplication but does not support independent trajectories.
4. **Merge the researchers' paths into one team path.** This loses individual ownership and divergence.

#### Recommended decision

Adopt alternative 2. The canonical `Paper`, `WorkspacePaper`, and `LibraryResource` remain single records. Multiple researchers interact with the same canonical resource through independent path memberships, annotations, reading state, tasks, and outputs. A shared journey node is a projection/membership record, not a copy.

**Confirmed:** multiple researchers may interact with the same canonical resource.

**Not confirmed by `PD-04`:** the exact `JourneyNode`/`JourneyPathNode` schema, whether a shared node is derived at read time or stored, or the final uniqueness constraint. Those remain `PROPOSED`/`BLOCKED` (`UQ-08`).

#### Data model implications

- Reuse `Paper`, `WorkspacePaper`, and `LibraryResource`.
- One shared journey node per canonical entity per Workspace is the recommended projection.
- Path membership is separate from the shared node.
- Per-user annotations, reading state, task assignments, and personal content keep their existing ownership and visibility.
- No per-path Paper copy and no second catalog/access model.

#### Authorization and visibility implications

- Shared resource visibility is resolved through the existing Library access resolver.
- A shared node is not an authorization grant.
- A researcher's personal annotation or personal report remains author-only.
- A shared task is workspace-readable under the existing structural task visibility; it does not become personal.
- Participant lists show only visible participants.
- Cross-Workspace references are impossible or rejected at the API boundary.

#### UX implications

- A paper node appears once, with participant paths.
- The inspector shows "who is studying this" only for authorized participants.
- Reading state is shown per member where visibility permits.
- Creating a second path from the same paper creates path membership, not a second paper.
- The team lens overlays paths without duplicating the resource.

#### Dependencies

- `PD-02` and `PD-03`.
- `PD-11` for canonical reuse.
- `WV-03`; remains `PROPOSED`.
- `UQ-08`.

#### Acceptance criteria

- Three researchers can study the same Paper without creating a second `Paper`, `WorkspacePaper`, or `LibraryResource`.
- Each researcher has an independent path membership.
- A shared Paper node shows participants, not one owner.
- Per-user annotations and reports remain visibility-filtered.
- No cross-Workspace resource can be attached to a journey node.

#### Decision boundary

| Component | Status | Note |
|---|---|---|
| Multiple researchers on one canonical resource | `APPROVED` | Confirmed by `PD-04`. |
| Shared `JourneyNode` projection | `PROPOSED` | Future schema; `WV-03`, `UQ-08`. |
| Separate `JourneyPathNode` membership | `PROPOSED` | Future schema. |
| Per-user annotations/reading state remain separate | `APPROVED` | Existing D-02 and ownership constraints. |
| Per-researcher Paper copy | **Rejected** | Contradicts `PD-04` and `PD-11`. |

---

### 5.5 PD-05 — Task Manager and Project Manager are structured management interfaces

| Field | Value |
|---|---|
| **Decision ID** | `PD-05` |
| **Decision title** | Task Manager and Project Manager are structured management interfaces |
| **Status** | `APPROVED` |
| **Classification** | Confirmed product-owner decision |
| **Authority** | WF-0 product-owner decision set, 2026-12-06 |

#### Problem statement

Tasks and Projects currently have shallow, list-oriented surfaces. The task page is a board/list panel with inline detail; the project page is a small CRUD list. Neither is a structured management interface for inspecting and managing open work. The term "Task Manager" is also already used in the architecture for a different concept: the designated manager principal in the L1b `TASK_PARTICIPANTS` access model.

#### Existing system behavior

- `/tasks` is a board/list panel (`ResearchTaskPanel`) with filters and inline detail. There is no `/tasks/[taskId]` route.
- Tasks have status, priority, due date, one active assignee, dependencies, deliverables, and activity.
- Task reads are workspace-wide for active members (`canReadResearchTasks`).
- Task editing is creator/OWNER/ADMIN; assignment is OWNER/ADMIN; the current assignee may transition status.
- `/projects` uses `ProjectManager`, a small CRUD component. There is no `/projects/[projectId]` route.
- `Project` is flat, groups papers through `WorkspacePaper.projectId`, and has no `ProjectMember`.
- Project reads are workspace-wide; project management is OWNER/ADMIN.
- There is no direct task-to-project foreign key. `ResearchTask` has no `projectId`; `DATA_MODEL.md` says adding one is future work.
- "Task Manager" in `RESEARCH_LIBRARY_L0_DECISION_GATE.md` means an explicitly designated member who gains `TASK_PARTICIPANTS` access. No `TaskManager` model exists yet; L1b is not implemented.

#### Available alternatives

1. **One combined Work surface.** Tasks and Projects share a single management screen. Simpler navigation, but it blurs two different management scopes.
2. **Two structured management interfaces.** A Task Manager for task lifecycle and a Project Manager for project lifecycle, both composing canonical entities.
3. **Journey-only management.** Manage everything through the journey canvas. This turns a research trajectory into a task board and loses table-scale administration.
4. **Generic admin tables.** Treat tasks and projects as CRUD tables with no research context.

#### Recommended decision

Adopt alternative 2. Task Manager and Project Manager are two structured management interfaces over the same canonical entities:

- **Task Manager:** open tasks, status, priority, assignee, due date, dependencies, deliverables, related resources, activity, and (later) time. It is the dedicated task management surface, not the journey.
- **Project Manager:** open projects, project lifecycle, paper filing, project composition, references, and (once a canonical task-project relation exists) project work. It is a management interface over the flat `Project`, not a new project model or membership boundary.

Both interfaces compose the existing canonical models and services. Neither creates a second Task, Project, Paper, or Deliverable model.

**Confirmed:** structured Task Manager and Project Manager interfaces exist as product surfaces.

**Not confirmed by `PD-05`:**

- whether they are top-level destinations, sections under Work/Projects, or both (`UQ-05`);
- the exact naming that avoids the existing "Task Manager" principal collision (`UQ-06`);
- that the current `ProjectManager` component is sufficient;
- that a Project can contain Tasks before a canonical task-project association exists (`UQ-04`);
- any new role, reviewer workflow, or multi-assignee behavior.

#### Data model implications

- Reuse `ResearchTask`, `TaskAssignment`, `TaskDependency`, `TaskDeliverable`, `Project`, `WorkspacePaper`, `LibraryResourceProject`, and `LibraryResourceTask`.
- No new `TaskManager` model is needed for the **interface**. The L1b **Task Manager principal** is a separate concept and remains unimplemented.
- No `ProjectMember`.
- The missing task-project association is a real gap for Project Manager composition. A future additive association is `PROPOSED` and must not be faked through tags or JSON.
- Task detail and project detail DTOs/routes are `PROPOSED`, not authorized.

#### Authorization and visibility implications

- Task reads remain workspace-wide for active members under current rules unless a new visibility decision changes them.
- Project reads remain workspace-wide under current rules.
- Task editing, assignment, project management, and filing keep their existing permission predicates.
- The Task Manager **interface** is not the Task Manager **principal**. The interface does not grant `TASK_PARTICIPANTS` access; the principal is an L1b concept.
- "Manager" is not a Workspace role. The role model remains `owner`, `admin`, `member` until a separate decision.
- All management actions are server-authorized and audited where appropriate.

#### UX implications

- Each interface has a stable object identity, filters, grouping, and a detail surface.
- The Task Manager is not a second execution model; it is the dedicated management view of `ResearchTask`.
- The Project Manager is not a second project model; it is the management view of `Project`.
- The interface should distinguish "manage" from "inspect" and should show only actions the viewer may perform.
- The interface must not imply multi-assignee or reviewer/approval behavior that is not implemented.
- The Journey can link to both interfaces; neither becomes a separate product silo.

#### Dependencies

- `PD-06` and `PD-07` for manager/researcher scope.
- `PD-08` for table/graph presentation.
- `PD-11` for canonical reuse.
- `ADR-004` (flat Project) and `ADR-005` (no `ProjectMember`).
- `D-05b` for multi-assignee/reviewer: `DEFERRED`, not required for the management interface.
- `UQ-02`, `UQ-04`, `UQ-05`, and `UQ-06`.

#### Acceptance criteria

- A Task Manager interface exists as a distinct structured surface over canonical `ResearchTask`.
- A Project Manager interface exists as a distinct structured surface over canonical `Project`.
- A task appears once across Task Manager, Journey, project scope (when a relation exists), paper inspector, and time (when available).
- A project appears once across Project Manager, Journey scope, and analytics.
- Neither interface creates a duplicate Task, Project, Paper, Deliverable, or Time model.
- The interfaces do not imply multi-assignee, reviewer, or approval behavior.
- The "Task Manager principal" concept is not conflated with the interface in schema, API, or UX copy.

#### Decision boundary

| Component | Status | Note |
|---|---|---|
| Task Manager interface | `APPROVED` | Confirmed by `PD-05`. |
| Project Manager interface | `APPROVED` | Confirmed by `PD-05`. |
| IA placement as destinations or sections | `RESOLVED` for Project routes | `PD-PM-03` approves `/w/[workspaceId]/projects`; broader six-destination IA remains `PROPOSED`. |
| UI naming that avoids the L1b principal collision | `PROPOSED` | `UQ-06`; non-blocking copy question. |
| Task detail and project detail routes | `RESOLVED` for Project | `PD-PM-03` approves the Project detail route; Task detail remains the WF-3A Task Manager. |
| Task-project canonical association | `APPROVED` | `PD-PM-01` supersedes the earlier `BLOCKED`/`UQ-04` state; needed for full project composition; not yet implemented. |
| ProjectMember / project manager role | `DEFERRED` | `ADR-005`; not approved. |
| Reviewer/approval and multi-assignee | `DEFERRED` | `D-05b`; not part of this decision. |

---

### 5.6 PD-06 — Managers can manage and inspect open Tasks and open Projects within their management scope

| Field | Value |
|---|---|
| **Decision ID** | `PD-06` |
| **Decision title** | Managers can manage and inspect open Tasks and open Projects within their management scope |
| **Status** | `APPROVED` |
| **Classification** | Confirmed product-owner decision |
| **Authority** | WF-0 product-owner decision set, 2026-12-06 |

#### Problem statement

The product needs a clear management capability: a manager should be able to inspect and act on open work without being able to see or change everything in the Workspace. Today there is no "manager" role or management-scope model. The available permissions are role-based and task-specific, and they do not match a general manager concept.

#### Existing system behavior

- Workspace roles are `owner`, `admin`, and `member`.
- `canManageProjects` is OWNER/ADMIN.
- `canAssignTasks` is OWNER/ADMIN.
- `canEditResearchTask` is creator or OWNER/ADMIN.
- The current assignee may transition a task; detail editing stays creator/OWNER/ADMIN.
- Every active member may read the Workspace task list and view projects.
- The "Task Manager" principal in L1b is a designated member for `TASK_PARTICIPANTS` access, not a general management role. It is not implemented.
- There is no `ProjectMember` model and no project-manager role.
- Archived Workspaces are read-only.

#### Available alternatives

1. **OWNER/ADMIN only.** Only Workspace owners and admins can manage. This is the current behavior and is simple, but it does not model a team lead who is not an admin.
2. **Task creator and assignee.** Use existing task authority. This is precise for tasks but not a general management scope.
3. **Explicit manager principal per Task and per Project.** Introduce manager associations. This is flexible but adds schema and a new permission model.
4. **Hybrid.** Reuse existing roles for workspace-wide management; use creator/assignee for task-specific actions; add an explicit Task Manager principal only when L1b requires it; defer ProjectMember.

#### Recommended decision

Adopt alternative 4 for v1. "Manager" is a functional designation, not a new Workspace role. Management authority is the union of existing, explicitly verified predicates:

- Workspace OWNER/ADMIN: workspace-wide project management and task assignment; task edit via the existing creator/OWNER/ADMIN rule.
- Task creator: task detail editing and archiving.
- Current assignee: task status transition.
- Future Task Manager principal: designated task management and `TASK_PARTICIPANTS` access, once L1b is approved and implemented.
- Project manager: OWNER/ADMIN until a separate ProjectMember or project-manager decision is approved.

**Confirmed:** managers can manage and inspect open Tasks and Projects within a management scope.

**Not confirmed by `PD-06`:** who counts as a manager, whether "management scope" is workspace-wide or project/task-scoped, whether a new role or association is required, or whether a manager can see personal content. These were `BLOCKED` pending `UQ-02`; `PD-PM-02` now resolves the v1 mapping for Project/Task management.

The recommended mapping above is `PROPOSED`, not approved. It deliberately avoids inventing a role and avoids treating the L1b Task Manager principal as a general manager.

#### Data model implications

- No new role enum is recommended for v1.
- A future `TaskManager` principal association is `PROPOSED`/`BLOCKED` under L1b; it is not the management interface.
- `ProjectMember` remains `DEFERRED` under `ADR-005`.
- A future project-manager association is `DEFERRED`; do not infer it from `Project.createdById`.
- No duplicate Task or Project model.

#### Authorization and visibility implications

- Management authority is checked server-side on every action.
- Management authority is not a resource-access grant. A manager who can edit a task does not automatically gain access to every paper or personal annotation related to it.
- OWNER/ADMIN still get no automatic access to another member's `PERSONAL` content.
- A manager's view must not become surveillance: time, personal reading, and personal notes remain separately governed.
- A non-manager receives a neutral denial or an absent action, not an existence leak.
- All management actions should emit appropriate activity/audit events.

#### UX implications

- Management actions are visible only when permitted.
- The interface distinguishes "inspect" from "manage."
- Managers can filter to open work, but the interface must state the scope.
- Researchers see the relevant inspection surface without management controls.
- The interface must not imply a reviewer/approver role.

#### Dependencies

- `PD-05` and `PD-07`.
- `UQ-02` for the definition of manager and management scope.
- `D-05b` for reviewer/multi-assignee; `DEFERRED`.
- L1b for the Task Manager principal; not implemented.
- `ADR-005` for no `ProjectMember`.

#### Acceptance criteria

- The definition of "manager" and "management scope" is explicitly approved before implementation.
- A manager can perform only the actions allowed by that scope.
- A manager cannot read personal content merely by holding management authority.
- A researcher can inspect relevant open work without gaining management actions.
- No new Workspace role is introduced without a separate decision.
- The Task Manager interface is not used as a grant of `TASK_PARTICIPANTS` access.

#### Decision boundary

| Component | Status | Note |
|---|---|---|
| Managers can manage/inspect open work within scope | `APPROVED` | Confirmed by `PD-06`. |
| Definition of "manager" | `RESOLVED` | `PD-PM-02`; existing roles/predicates; original `UQ-02` blocker retained as history. |
| Management scope model | `RESOLVED` | `PD-PM-02`; Workspace read + OWNER/ADMIN Project management + task creator/OWNER/ADMIN move. |
| Reuse existing role/task predicates for v1 | `APPROVED` | `PD-PM-02`; no new role or ProjectMember. |
| New Manager role | `DEFERRED` | Not approved; avoid inventing. |
| ProjectMember / project-manager association | `DEFERRED` | `ADR-005`. |
| Task Manager principal (L1b) | `BLOCKED` | Approved concept, no schema/implementation. |

---

### 5.7 PD-07 — Researchers can inspect their relevant open Tasks and Projects

| Field | Value |
|---|---|
| **Decision ID** | `PD-07` |
| **Decision title** | Researchers can inspect their relevant open Tasks and Projects |
| **Status** | `APPROVED` |
| **Classification** | Confirmed product-owner decision |
| **Authority** | WF-0 product-owner decision set, 2026-12-06 |

#### Problem statement

A researcher needs a focused view of the open tasks and projects that matter to them, without navigating the whole Workspace. "Relevant" is not defined. If it is implemented as a new access restriction, it conflicts with the existing workspace-wide read model for tasks and projects.

#### Existing system behavior

- Every active member can read the Workspace task list.
- "My tasks" is currently a filter over that list, not a separate tenant.
- Every active member can view projects.
- There is no project membership and no task-project association.
- Personal content visibility is governed by D-02 only for annotations, reports, and findings; tasks and projects do not have a `PERSONAL` visibility column.
- There is no "relevant" query or saved relevance model.

#### Available alternatives

1. **All workspace tasks/projects.** Keep the current read model. Simple, but not focused.
2. **Assigned/created only.** Show only tasks the researcher created or is assigned to. Narrow, but may hide shared context.
3. **Explicit relevance filter.** Include assignment, creation, participation, project scope, path membership, and shared resource context as default filters.
4. **Restricted relevance access.** Use relevance as an authorization boundary. This requires a new visibility/permission model.

#### Recommended decision

Adopt alternative 3 as a **default view and filter**, not a new access restriction. A researcher can inspect:

- tasks they created or are assigned to;
- tasks where they are a participant or manager, where those concepts exist;
- projects they manage, created, or are associated with through an approved project relationship;
- work in a Journey path they participate in;
- work related to a resource they can read.

Because current task/project reads are workspace-wide, the relevant view is a focus mechanism. If the Product Owner intends "relevant" to mean "only relevant work is readable," that is a new access-control decision and is `BLOCKED` under `UQ-03`.

**Confirmed:** researchers can inspect relevant open Tasks and Projects.

**Not confirmed by `PD-07`:** the relevance formula, whether irrelevant work is hidden or merely de-emphasized, whether access is restricted, or whether project membership is required.

#### Data model implications

- No new model is required for a filter-based relevance view.
- A saved-view or preference model is `PROPOSED`, not required.
- A restricted relevance model would require a new visibility/authorization design; not approved.
- Do not invent project membership to make relevance work.

#### Authorization and visibility implications

- The default relevant view is permission-filtered.
- The existing workspace-wide read of tasks/projects remains unless a new decision changes it.
- Personal annotations/reports/findings remain D-02.
- Counts and empty states must not reveal work the viewer cannot read.
- If relevance becomes an access boundary, it must be enforced server-side and tested for existence leaks.

#### UX implications

- "My work" or "Relevant work" is a focused default, with a clear route to the broader Workspace view.
- The interface explains why an item is relevant (assigned, creator, project, path).
- Empty states guide the researcher to the broader list or to create work.
- No hidden work is implied by a count.

#### Dependencies

- `PD-06`.
- `UQ-03` for filter versus restriction.
- `UQ-10` for the definition of "open."
- Existing task/project read predicates.

#### Acceptance criteria

- A researcher can see a focused list of relevant open tasks and projects.
- The relevance basis is visible or explainable.
- The researcher can reach the broader authorized list.
- No personal content is exposed.
- No new access restriction is implemented without an approved decision.
- The view remains correct when the researcher has no assignments or projects.

#### Decision boundary

| Component | Status | Note |
|---|---|---|
| Researchers inspect relevant open work | `APPROVED` | Confirmed by `PD-07`. |
| Relevance as default filter | `PROPOSED` | Recommended interpretation. |
| Relevance as access restriction | `BLOCKED` | `UQ-03`; conflicts with current structural read. |
| Definition of "open" | `PROPOSED` | `UQ-10`. |
| Saved relevance views | `DEFERRED` | Not required for the decision. |

---

### 5.8 PD-08 — Task and Project management interfaces are primarily table-oriented, with graph-based management relationships

| Field | Value |
|---|---|
| **Decision ID** | `PD-08` |
| **Decision title** | Task and Project management interfaces are primarily table-oriented, with graph-based representations of their management relationships |
| **Status** | `APPROVED` |
| **Classification** | Confirmed product-owner decision |
| **Authority** | WF-0 product-owner decision set, 2026-12-06 |

#### Problem statement

The source documents disagree about tables and graphs. The UX architecture calls a giant undifferentiated table an anti-pattern for the primary experience and makes the journey canvas the center. The current task surface is a board/list and the project surface is a CRUD list. There is no management relationship graph for tasks or projects. The product needs a management presentation that supports scale, bulk understanding, and relationship inspection without turning the Journey into a task board.

#### Existing system behavior

- The task surface has board and list views, filters, inline task details, dependencies shown as blocked-by/blocks chips, deliverables, and activity.
- The project surface is a small CRUD list with paper counts and library references.
- `TaskDependency` exists and is cycle-checked; it is a task-to-task dependency edge.
- The Topic graph exists, but it is topic-only and is not a cross-entity management graph.
- There is no task-project link, no project relationship graph, and no cross-entity `KnowledgeRelation` API/UI.
- The UX audit recommends showing a small dependency chain in task detail, not a full graph.

#### Available alternatives

1. **Board-first.** Optimize for status columns and card movement. Good for execution flow, weak for large-scale inspection and relationship analysis.
2. **Table-first with a secondary graph.** Use a structured table for management, with a graph view for dependencies and relationships.
3. **Graph-first.** Make the relationship graph the primary management surface. This risks a hairball and poor bulk operations.
4. **Card dashboard.** Summarize counts and cards. This is the vanity dashboard anti-pattern.

#### Recommended decision

Adopt alternative 2. Task Manager and Project Manager are **primarily table-oriented**:

- sortable, filterable, groupable columns;
- explicit counts and pagination or virtualization;
- row selection and detail inspection;
- bulk actions only where permissions allow;
- stable URL state.

They include **secondary graph representations of management relationships**:

- Task graph: `TaskDependency` edges (blocked-by/blocks), plus assignment/status context where useful.
- Project graph: project-to-paper/resource relationships through `WorkspacePaper.projectId` and `LibraryResourceProject`; project-to-task relationships only when a canonical task-project association is approved.
- The graph is bounded, focus-plus-context, and has a table/list fallback.
- The graph is not the Journey and does not replace the canonical Task Manager table.

**Confirmed:** table-oriented management interfaces with graph-based management relationships.

**Not confirmed by `PD-08`:** the exact columns, bulk actions, graph library, graph edge vocabulary, whether the graph is embedded or a separate view, or the task-project association. Those remain `PROPOSED`/`BLOCKED`.

The UX anti-pattern "a giant undifferentiated table as the primary view" is reconciled by scope: it applies to the Journey/general dashboard, not to a structured management table with filters, grouping, detail, and a relationship graph. The table must be designed, not dumped.

#### Data model implications

- Reuse `TaskDependency` for the task graph.
- Reuse `Project`, `WorkspacePaper.projectId`, and `LibraryResourceProject` for the project-paper/resource graph.
- A project-task graph requires a canonical task-project association. That association was `PROPOSED`/`BLOCKED` (`UQ-04`) and is now `APPROVED` by `PD-PM-01`; it is not implemented. It must not be simulated with tags, JSON, or a duplicate `ProjectTask` model that bypasses the existing task domain.
- No generic `GraphNode`/`GraphEdge` store.
- No duplicate Task or Project model.

#### Authorization and visibility implications

- Every table row and graph node is permission-filtered before display or count.
- A graph edge must not reveal an inaccessible node.
- Participant/assignee counts must not reveal hidden work.
- Management actions are permission-gated per row and per bulk action.
- Graph traversal is bounded and server-side; no client-trusted IDs.

#### UX implications

- Tables are the default for management; the graph is a view switch, not the default.
- Tables support keyboard navigation, sticky headers, column visibility, density, and a list fallback.
- The graph is focus-plus-context, not the whole Workspace.
- The legend distinguishes task dependency, project filing, and any future semantic relation.
- The table is not an "undifferentiated" dump; it has hierarchy, filters, and clear purpose.
- The Journey remains a separate canvas with its own visual grammar.

#### Dependencies

- `PD-05`, `PD-06`, and `PD-07`.
- `UX-D5` for graph library/canvas technology; remains `PROPOSED`.
- `UQ-04` for task-project edges.
- `UQ-09` for project graph edge sources.
- `UQ-13` for graph library.

#### Acceptance criteria

- Task Manager and Project Manager default to a structured table view.
- Both provide a secondary graph view of management relationships.
- The table supports at least 1,000 rows through pagination or virtualization without losing keyboard access.
- The graph is bounded, legible, and has a list/table fallback.
- The graph uses canonical relationships; no duplicate or fabricated edges.
- No management graph becomes the Journey or replaces the canonical table.
- An inaccessible node is absent, not a greyed-out leak.

#### Decision boundary

| Component | Status | Note |
|---|---|---|
| Table-primary Task Manager | `APPROVED` | Confirmed by `PD-08`. |
| Table-primary Project Manager | `APPROVED` | Confirmed by `PD-08`. |
| Secondary management relationship graph | `APPROVED` | Confirmed by `PD-08`. |
| Exact table columns and bulk actions | `PROPOSED` | UX design. |
| Task graph via `TaskDependency` | `PROPOSED` | Existing relation; presentation not approved. |
| Project graph via existing FKs | `PROPOSED` | No task-project edge yet. |
| Task-project association | `APPROVED` | `PD-PM-01` supersedes the earlier `BLOCKED`/`UQ-04` state; not implemented. |
| Graph library | `PROPOSED` | `UX-D5`; prototype required. |
| Graph as primary management view | **Rejected** | Contradicts `PD-08`. |

---

### 5.9 PD-09 — Research Journey is an interactive research environment

| Field | Value |
|---|---|
| **Decision ID** | `PD-09` |
| **Decision title** | Research Journey is an interactive environment for exploring, connecting, working, recording, and advancing research |
| **Status** | `APPROVED` |
| **Classification** | Confirmed product-owner decision |
| **Authority** | WF-0 product-owner decision set, 2026-12-06 |

#### Problem statement

A journey can easily become a static visualization: a graph of nodes that looks impressive but does not help a researcher do work. The product needs the Journey to be an interactive environment where researchers explore resources, connect ideas, perform work, record results, and advance their research. It must not become a task board in disguise or a decorative graph.

#### Existing system behavior

- There is no Workstation or journey route.
- Work is performed through separate task, paper, topic, report, finding, and discussion surfaces.
- There is no shared selection model, contextual inspector, or journey action surface.
- Tasks have lifecycle transitions; reports and findings have draft/publish; annotations attach evidence.
- The integration audit classifies the Workstation and journey layer as `MISSING`.

#### Available alternatives

1. **Static journey map.** A read-only visualization of relationships. Useful for orientation but not for advancing work.
2. **Task board clone.** A board of journey tasks. This collapses the Journey into execution and loses exploration and evidence.
3. **Read-only inspector.** A continuity layer over existing objects. Valuable as WF-1, but not the full Journey.
4. **Interactive research environment.** Explore, connect, perform work, record results, and advance the path, with canonical actions.

#### Recommended decision

Adopt alternative 4. The Journey is the interactive composition layer:

- explore resources from the Library and existing canonical surfaces;
- connect ideas with path steps and, separately, knowledge relations;
- perform work by creating or opening canonical tasks, experiments (task kinds), and readings;
- record results as canonical findings, reports, annotations, and deliverables;
- advance the research by changing path-node status and adding next steps;
- inspect any selected object in a contextual inspector.

The Journey is not a second execution system. "Perform work" creates or transitions canonical `ResearchTask` objects and records canonical outputs; it does not create a parallel journey task model.

**Confirmed:** the Journey is an interactive research environment.

**Not confirmed by `PD-09`:** the exact actions, the journey schema, which actions are allowed from which node, whether the Journey can transition tasks directly, or the inspector's final section set. Those remain `PROPOSED`/`BLOCKED` (`UQ-15`, `UQ-20`).

#### Data model implications

- The Journey layer is a membership/projection layer over canonical entities.
- Candidate models (`JourneyPath`, `JourneyNode`, `JourneyPathNode`, `JourneyStep`) remain `PROPOSED`.
- Actions create canonical objects: `ResearchQuestion` (proposed), `ResearchTask`, `ReadingReport`, `ResearchFinding`, `Annotation`, `TaskDeliverable`.
- No duplicate Task, Paper, Project, Document, Report, Finding, or Deliverable model.
- No generic graph store as source of truth.

#### Authorization and visibility implications

- Every action is authorized against the canonical object and the viewer's Workspace membership.
- Path visibility does not grant action rights.
- Creating work from a node preserves the canonical link and does not widen access.
- A personal note or annotation created in the Journey remains personal under D-02.
- AI-suggested links remain proposals until a human accepts them.

#### UX implications

- The Journey has a canvas, path rail, inspector, and contextual creation actions.
- Selecting a node updates the inspector and URL without leaving the Journey.
- "Open full page" is explicit for deep work.
- The empty state guides the first resource, question, and task.
- The Journey is keyboard-accessible and has a list/table fallback.
- The Journey never becomes a decorative dashboard or a task board clone.

#### Dependencies

- `PD-01`, `PD-02`, `PD-03`, `PD-04`, `PD-10`, `PD-11`, and `PD-12`.
- `WV-02`, `WV-03`, `WV-05`, and `WV-09`; all remain `PROPOSED`.
- `WF-2`; not authorized by this register.
- `UQ-15` and `UQ-20`.

#### Acceptance criteria

- A researcher can explore a resource, connect a question, perform canonical work, record a canonical result, and advance a path from the Journey.
- Every action creates or updates a canonical object; no parallel journey task/report/finding model exists.
- Selecting a node opens a meaningful inspector without leaving the Journey.
- The Journey is not a static graph, a task board, or a dashboard of counts.
- The Journey is usable with keyboard and screen reader, with a list fallback.
- The Journey does not grant access to any resource merely by showing a path.

#### Decision boundary

| Component | Status | Note |
|---|---|---|
| Journey as interactive research environment | `APPROVED` | Confirmed by `PD-09`. |
| Explore/connect/work/record/advance capability | `APPROVED` | Confirmed by `PD-09`. |
| Concrete journey actions | `PROPOSED` | `UQ-15`, `UQ-20`. |
| Journey schema | `PROPOSED` | `WV-02`/`WV-03`; not approved. |
| Journey as task board clone | **Rejected** | Contradicts `PD-09`. |
| Journey as static visualization only | **Rejected** | Contradicts `PD-09`. |

---

### 5.10 PD-10 — Journey visualization represents the actual research trajectory, not merely task dependencies

| Field | Value |
|---|---|
| **Decision ID** | `PD-10` |
| **Decision title** | Journey visualization must represent the actual research trajectory, not merely task dependencies |
| **Status** | `APPROVED` |
| **Classification** | Confirmed product-owner decision |
| **Authority** | WF-0 product-owner decision set, 2026-12-06 |

#### Problem statement

The only implemented relationship graph relevant to work is `TaskDependency`. It is tempting to reuse it as the journey graph. That would misrepresent research: a researcher reads a paper, asks a question, runs an experiment, records a finding, and writes a report in an order and branching structure that task dependencies do not capture. A task dependency is a planning constraint, not a research trajectory.

#### Existing system behavior

- `TaskDependency` is implemented with cycle detection and is shown as blocked-by/blocks chips.
- There is no journey path, step, path-node, or shared-node model.
- The Topic graph is topic-only and is not a research trajectory.
- `FindingRelation` exists in schema but has no API/UI.
- There is no `KnowledgeRelation`.
- The UX audit recommends a small dependency chain in task detail, not a full graph.

#### Available alternatives

1. **Derive the Journey from TaskDependency.** Cheap, but wrong: it shows planning constraints, not the researcher's actual path.
2. **Derive the Journey from activity timestamps.** It shows what happened, but not intent, branching, planned work, or abandoned paths.
3. **Explicit path membership and JourneyStep edges.** The researcher's trajectory is represented directly.
4. **Hybrid: explicit path plus optional task-dependency overlay.** The Journey shows the actual trajectory; task dependencies are a separate, labeled layer.

#### Recommended decision

Adopt alternative 4. The Journey's primary edges are `JourneyStep` / path-membership edges that represent "this researcher moved from A to B" or "this researcher placed A on their path." `TaskDependency` may be shown as a distinct overlay or inspector section, clearly labeled as a planning dependency. It must never be the sole source of the Journey graph.

**Confirmed:** the Journey must represent the actual trajectory, not merely task dependencies.

**Not confirmed by `PD-10`:** the exact `JourneyStep` schema, whether steps are stored or derived, whether revisits/merges are allowed, or how the task-dependency overlay is presented. Those remain `PROPOSED` (`UQ-08`, `UQ-18`).

#### Data model implications

- A future `JourneyPath`, `JourneyNode`, `JourneyPathNode`, and `JourneyStep` are the recommended trajectory layer.
- `TaskDependency` remains a separate task-planning relation.
- `KnowledgeRelation` remains a separate semantic layer (`PD-12`).
- No generic graph store and no duplicate Task model.
- A path step does not create a task dependency; a task dependency does not create a path step.

#### Authorization and visibility implications

- Path visibility is separate from task visibility.
- A task-dependency overlay must not reveal a task the viewer cannot read.
- A JourneyStep that references an inaccessible object is omitted or shown as unavailable without leaking content.
- A visible path does not grant task edit or transition rights.

#### UX implications

- The visual grammar distinguishes actual path edges, planned edges, task dependencies, knowledge relations, and AI proposals.
- The Journey shows reading, questions, experiments, findings, reports, and other trajectory points, not only tasks.
- A task dependency overlay is optional and labeled.
- The Journey does not fabricate edges from unrelated activity.
- Timeline and Tree views preserve the actual-trajectory semantics.

#### Dependencies

- `PD-09` and `PD-12`.
- `WV-08`; remains `PROPOSED`.
- `UQ-08` and `UQ-18`.

#### Acceptance criteria

- The Journey can show a path from a Paper to a Question to an Experiment to a Finding to a Report without requiring task dependencies.
- A task-dependency overlay, if present, is visually and semantically distinct.
- A task dependency is never the only connection shown for a research trajectory.
- A path step and a task dependency are separate records/relations.
- Inaccessible objects are omitted without leaking existence.
- The Journey does not fabricate edges from activity timestamps.

#### Decision boundary

| Component | Status | Note |
|---|---|---|
| Journey represents actual trajectory | `APPROVED` | Confirmed by `PD-10`. |
| Task dependencies are not the Journey | `APPROVED` | Confirmed by `PD-10`. |
| Explicit `JourneyStep` model | `PROPOSED` | `WV-03`, `UQ-08`. |
| Task-dependency overlay | `PROPOSED` | Presentation not approved. |
| Journey derived only from `TaskDependency` | **Rejected** | Contradicts `PD-10`. |

---

### 5.11 PD-11 — Task Manager, Project Manager, and Research Journey reuse canonical domain entities

| Field | Value |
|---|---|
| **Decision ID** | `PD-11` |
| **Decision title** | Task Manager, Project Manager, and Research Journey must reuse canonical domain entities; no duplicate Task, Project, or Paper models |
| **Status** | `APPROVED` |
| **Classification** | Confirmed product-owner decision and existing architectural constraint |
| **Authority** | WF-0 product-owner decision set, 2026-12-06; existing `DATA_MODEL.md` and integration audit |

#### Problem statement

A new Journey layer and two new management interfaces create a strong temptation to introduce `JourneyTask`, `JourneyProject`, `ProjectPaper`, or a second Paper model. That would fork identity, break authorization, duplicate evidence, and make reports inconsistent. The product needs an explicit reuse rule that survives future feature pressure.

#### Existing system behavior

- Canonical entities already exist for Paper, Workspace Paper association, Library catalog/access, Document, Topic, Task, Assignment, Dependency, Deliverable, Report, Finding, Discussion, Annotation, and Activity.
- The schema contains no `JourneyTask`, `JourneyProject`, `ProjectPaper`, or duplicate Paper model.
- `Project` is flat and groups papers through `WorkspacePaper.projectId`.
- There is no task-project link.
- The integration audit has a "must not be duplicated" table and the roadmap has an explicit non-goal list.
- Existing canonical services and visibility predicates are the only supported path to data.

#### Available alternatives

1. **Duplicate models per surface.** Easy short-term, catastrophic for identity and authorization.
2. **Reuse canonical entities plus a thin journey membership/projection layer.** Preserves identity and supports trajectories.
3. **Use a generic graph node/edge store as truth.** Duplicates canonical entities and weakens integrity.
4. **Store journey data in JSON on canonical rows.** Avoids new tables but makes querying, authorization, and integrity opaque.

#### Recommended decision

Adopt alternative 2. Task Manager, Project Manager, and Research Journey are views/compositions over canonical entities:

- Task Manager uses `ResearchTask` and its existing satellite models.
- Project Manager uses `Project`, `WorkspacePaper`, `LibraryResourceProject`, and (when approved) a canonical task-project association.
- Research Journey adds only the path/node/membership/step layer and references canonical entities.
- Reports use `ReadingReport`; findings use `ResearchFinding`; deliverables use `TaskDeliverable`; time uses `TimeEntry` only after approval.
- No second Task, Project, Paper, Document, Report, Finding, Deliverable, or Time model.
- No generic graph store as the source of truth.

**Confirmed:** canonical reuse and no duplicate Task/Project/Paper models.

**Not confirmed by `PD-11`:** which new journey/membership models are approved, the exact `JourneyNode` shape, or the journey projection. `PD-PM-01` separately approves an additive task-project association (one nullable `ResearchTask.projectId`, not implemented). `UQ-08` remains for the journey projection.

#### Data model implications

Canonical reuse table:

| Concept | Canonical model | Prohibited duplicate |
|---|---|---|
| Paper identity | `Paper` | Per-researcher paper copy; `JourneyPaper` |
| Workspace Paper association | `WorkspacePaper` | Per-path WorkspacePaper |
| Library catalog/access | `LibraryResource` | Second catalog/access model |
| Task | `ResearchTask` | `JourneyTask`, `TaskManagerTask` |
| Assignment | `TaskAssignment` | Second assignee table |
| Dependency | `TaskDependency` | Journey-only dependency table |
| Deliverable | `TaskDeliverable` | Second deliverable table |
| Project | `Project` | `JourneyProject`, project node type |
| Report | `ReadingReport` | Second report model |
| Finding | `ResearchFinding` | Second finding model |
| Discussion | `Discussion` | Second thread model |
| Document | `Document`, `DocumentVersion`, extraction/chunk models | Second document pipeline |
| Time | `TimeEntry` (once approved) | Activity-derived time; second timer model |

Allowed new models are limited to the journey membership/projection layer, `ResearchQuestion` (if approved), `KnowledgeRelation` (if approved), `TimeEntry` (if approved), `TaskExternalReference` (if approved), and an additive task-project association (if approved). Each is gated separately.

#### Authorization and visibility implications

- Canonical authorization is the only authorization.
- A Journey node, Task Manager row, or Project Manager row cannot be an authorization bypass.
- A shared node re-authorizes the canonical entity.
- A management interface cannot expose a canonical object the viewer cannot read.
- Personal content remains D-02.

#### UX implications

- One object has one identity and one stable URL.
- The same task looks like a task in the Journey, Task Manager, project scope, paper inspector, and time.
- The same project looks like a project in the Project Manager, Journey scope, and analytics.
- The same paper looks like a paper in the Library, Journey, and inspector.
- No surface invents a second "journey task" or "project paper" concept.

#### Dependencies

- `PD-05`, `PD-09`, and `PD-12`.
- `INT-03` for the journey projection shape.
- The integration audit's "must not be duplicated" table.
- `UQ-04` and `UQ-08`.

#### Acceptance criteria

- There is exactly one canonical Task, Project, and Paper model.
- No `JourneyTask`, `JourneyProject`, `ProjectPaper`, or duplicate Paper table exists.
- The Task Manager and Project Manager use canonical services and IDs.
- The Journey references canonical entities rather than copying content.
- A code review can trace every management/journey row back to a canonical entity.
- A generic graph store is not introduced as the source of truth.

#### Decision boundary

| Component | Status | Note |
|---|---|---|
| Reuse canonical Task/Project/Paper | `APPROVED` | Confirmed by `PD-11`; also existing constraint. |
| No duplicate Task/Project/Paper models | `APPROVED` | Confirmed and existing. |
| Journey membership/projection layer | `PROPOSED` | Exact schema not approved. |
| `ResearchQuestion` | `PROPOSED` | `WV-05`; not approved. |
| Task-project association | `APPROVED` | `PD-PM-01`; one nullable `ResearchTask.projectId`, zero-or-one; additive only; not implemented. |
| Generic graph node/edge store | **Rejected** | Not a source of truth. |

---

### 5.12 PD-12 — Research Journey and Knowledge Graph are distinct conceptual systems

| Field | Value |
|---|---|
| **Decision ID** | `PD-12` |
| **Decision title** | Research Journey and Knowledge Graph are distinct conceptual systems |
| **Status** | `APPROVED` |
| **Classification** | Confirmed product-owner decision; consistent with the proposed architecture direction |
| **Authority** | WF-0 product-owner decision set, 2026-12-06; `P0 §0V.12` and `ADR-016` (both `PROPOSED`) |

#### Problem statement

Both the Journey and the Knowledge Graph are graph-like views over research objects. If they are conflated, the product will treat "Alice went from Paper A to Question Q" as if it were "Paper A supports Question Q," or vice versa. That destroys the difference between a personal trajectory and a semantic claim, and it makes AI-suggested relations indistinguishable from human path decisions.

#### Existing system behavior

- `TopicRelation` implements a topic-only semantic graph.
- `FindingRelation` exists in schema but has no API/UI.
- There is no `KnowledgeRelation`, no cross-entity graph API, and no universal graph node store.
- There is no Journey or path model.
- `P0 §0V.12` recommends typed canonical entities plus a `KnowledgeRelation` edge table and a read-time graph projection; `ADR-016` is `PROPOSED`.
- `ADR-017` proposes provenance and human/AI separation; it is `PROPOSED`.

#### Available alternatives

1. **One graph for everything.** Treat journey steps and knowledge relations as the same edge type. Simple, but semantically wrong.
2. **Journey as a view of the Knowledge Graph.** The Journey becomes a filtered semantic graph. This loses personal trajectory and planning.
3. **Two distinct layers with optional overlay.** Journey represents who went where; Knowledge Graph represents what is related and why.
4. **Journey only.** Drop the semantic graph. This loses evidence and knowledge relationships.

#### Recommended decision

Adopt alternative 3. The two systems are distinct:

- **Research Journey:** who went where, on which path, planned versus actual, with path ownership and color.
- **Knowledge Graph:** what is related and why, with typed semantic edges, provenance, evidence, and verification status.

They may be shown together as overlays, but they are not merged into one edge table or one visual grammar. The Knowledge Graph is a typed relational projection over canonical entities, not a generic node store. AI-suggested relations remain proposals until a human accepts them.

**Confirmed:** the two systems are distinct.

**Not confirmed by `PD-12`:** the `KnowledgeRelation` schema, the relation taxonomy, the review workflow, or the visual overlay design. Those remain `PROPOSED` (`WV-08`, `WV-12`, `INT-11`, `INT-12`).

#### Data model implications

- `JourneyStep` and `KnowledgeRelation` are separate concepts and should not share a semantic edge table.
- `TopicRelation` and `FindingRelation` remain specialized relations and may be projected into the Knowledge Graph later; they are not Journey edges.
- No generic `GraphNode`/`GraphEdge` as the source of truth.
- The Knowledge Graph uses canonical entities as nodes; no duplicate Paper/Topic/Finding entities.
- AI-suggested edges carry provenance and status; they never auto-verify.

#### Authorization and visibility implications

- Both layers are Workspace-scoped and visibility-filtered.
- A Journey edge does not grant access to a Knowledge relation, and a Knowledge relation does not grant access to a resource.
- A knowledge edge endpoint that the viewer cannot read is omitted.
- AI suggestions respect the existing LLM/embedding authorization and D-02.
- No cross-Workspace graph traversal.

#### UX implications

- The Journey and Knowledge Graph have separate labels, legends, filters, and entry points.
- A node can show both layers only with explicit visual distinction.
- Journey color encodes path; knowledge edge style encodes relation kind and provenance.
- AI proposals are labeled and require human acceptance.
- No default hairball; both are focus-plus-context and bounded.
- The Knowledge Graph links to the existing Paper Workspace; it does not create a second reader.

#### Dependencies

- `PD-10` and `PD-11`.
- `WV-08` and `WV-12`; both `PROPOSED`.
- `ADR-016` and `ADR-017`; both `PROPOSED`.
- `INT-11` and `INT-12`.
- `WF-7`; not authorized.

#### Acceptance criteria

- A Journey step and a Knowledge relation are separate records with separate semantics.
- The UI distinguishes "Alice went here" from "this supports that."
- A Journey path is never used as a semantic claim.
- A Knowledge edge is never used as a substitute for a personal trajectory.
- AI-suggested relations remain proposed until human acceptance.
- No generic graph store is introduced as the source of truth.
- Both layers are permission-filtered and bounded.

#### Decision boundary

| Component | Status | Note |
|---|---|---|
| Journey and Knowledge Graph are distinct | `APPROVED` | Confirmed by `PD-12`. |
| Optional overlay with distinct visual grammar | `PROPOSED` | UX recommendation. |
| `KnowledgeRelation` typed edge model | `PROPOSED` | `WV-08`/`WV-12`; `ADR-016` proposed. |
| AI relation provenance/review | `PROPOSED` | `ADR-017`; not approved. |
| One merged graph for journey and knowledge | **Rejected** | Contradicts `PD-12`. |
| Generic graph node store as truth | **Rejected** | Existing direction and `PD-11`. |

---

## 5A. Approved Project Manager decisions (2026-12-07)

This section records six Product Owner decisions that were explicitly approved on 2026-12-07. They are appended to the WF-0 register without altering the original twelve decisions. The original `PROPOSED`/`DEFERRED`/`BLOCKED` history remains in §8, §9, and §13.

### 5A.0 Summary

| ID | Decision | Status | Classification | Supersedes / resolves |
|---|---|---|---|---|
| `PD-PM-01` | Optional Task-to-Project association: `ResearchTask` may belong to zero or one Project. | `APPROVED` | Product-owner decision | `UQ-04`; `PM-Q04`, `PM-Q05`; `AR-09` |
| `PD-PM-02` | Project and Task authorization uses existing Workspace roles and existing task predicates; no ProjectMember or project role. | `APPROVED` | Product-owner decision | `UQ-02`; `PM-Q03`; `AR-10` |
| `PD-PM-03` | Project Manager routes are Workspace-authoritative `/w/[workspaceId]/projects` and `/w/[workspaceId]/projects/[projectId]`. | `APPROVED` | Product-owner decision | `UQ-05` (Project IA); `PM-Q06`; `AR-13` |
| `PD-PM-04` | Archived Projects remain readable, are excluded from active selectors, cannot receive new associations, and preserve history. | `APPROVED` | Product-owner decision | `PM-Q09`, `PM-Q10`, `PM-Q11`, `PM-Q12` |
| `PD-PM-05` | Projects with Tasks or other dependents cannot be hard-deleted; archive instead. | `APPROVED` | Product-owner decision | `PM-Q13`; `D-20` extension |
| `PD-PM-06` | Project Manager precedes T3-4a in the implementation sequence. | `APPROVED` | Product-owner decision | `PM-Q25`; roadmap sequencing |

These approvals define product behavior and implementation boundaries. They do **not** mark any Project Manager capability as implemented. The current schema still has no `ResearchTask.projectId`, no Project Lead field, no `PROJECT_*` activity types, and no Workspace-authoritative Project page.

> The separate Project Leadership decisions `PD-PM-07`–`PD-PM-10` are recorded in §5B. They extend the Project Manager contract without changing `PD-PM-01`–`PD-PM-06`.

---

### 5A.1 PD-PM-01 — Optional Task-to-Project Association

| Field | Value |
|---|---|
| **Decision ID** | `PD-PM-01` |
| **Decision title** | Optional Task-to-Project association |
| **Status** | `APPROVED` |
| **Classification** | Confirmed product-owner decision |
| **Authority** | Project Manager decision package, 2026-12-07 |
| **Related decisions** | `PD-05`, `PD-08`, `PD-11`, `UQ-04`, `PM-Q04`, `PM-Q05`, `AR-09`, `C-09` |

#### Decision

- `ResearchTask` remains the canonical task entity.
- A `ResearchTask` may belong to zero or one `Project`.
- A Task may remain independent of any Project.
- A Task must never belong to multiple Projects simultaneously.
- Project association must be Workspace-scoped and enforced through database constraints.
- Do not introduce a duplicate `ProjectTask` or equivalent association entity unless a demonstrated technical requirement makes it unavoidable and the Product Owner approves it.

#### Rationale

The existing `Project` groups papers through `WorkspacePaper.projectId`, a single nullable home-filing reference. The smallest consistent task relation is the same shape: one nullable `ResearchTask.projectId`. This preserves `PD-11`, keeps project task filters and progress rollups indexable, avoids a new join model, and allows a Task to move between Projects by updating one field with activity history. A many-to-many `ProjectTask` join would add authorization, rollup, and UI complexity without an approved requirement.

#### Consequences

- The schema gains one nullable `ResearchTask.projectId` with a composite Workspace foreign key to `Project(workspaceId, id)`.
- Existing Tasks remain valid with `projectId = NULL`; no backfill is required.
- A Task can be created with or without a Project, associated, moved, or unfiled.
- Project progress is derived from canonical Tasks; it is not persisted on `Project`.
- Cross-Workspace association is impossible at the database boundary even if request IDs are manipulated.
- A Task in zero Projects is not an error, a draft state, or a hidden state.

#### Decision boundary

| Component | Status | Note |
|---|---|---|
| Nullable `ResearchTask.projectId` | `APPROVED` for V1 | Not implemented in this mission. |
| Zero-or-one Project per Task | `APPROVED` | No many-to-many in V1. |
| Standalone Tasks remain valid | `APPROVED` | `projectId = NULL` is normal. |
| Composite Workspace FK | `APPROVED` | Database-enforced. |
| Duplicate `ProjectTask` model | **Rejected for V1** | Requires a demonstrated technical need and separate approval. |

---

### 5A.2 PD-PM-02 — Project and Task Authorization

| Field | Value |
|---|---|
| **Decision ID** | `PD-PM-02` |
| **Decision title** | Project and Task authorization |
| **Status** | `APPROVED` |
| **Classification** | Confirmed product-owner decision |
| **Authority** | Project Manager decision package, 2026-12-07 |
| **Related decisions** | `PD-05`, `PD-06`, `PD-07`, `PD-11`, `UQ-02`, `PM-Q03`, `AR-10`, `C-07`, `ADR-005` |

#### Decision

- Workspace members may read Projects within their Workspace.
- Workspace OWNER and ADMIN may create, edit, archive, and manage Projects.
- The Task creator, Workspace OWNER, and Workspace ADMIN may move a Task between Projects.
- Existing Task-level permissions remain intact.
- Project membership and Workspace membership must not be conflated.
- No Project-specific roles or `ProjectMember` model in V1.

All authorization must be enforced server-side.

#### Rationale

No manager role or project membership exists, and `ADR-005` deliberately defers `ProjectMember`. The existing predicates already express the required behavior: `canViewProjects` (any active member), `canManageProjects` (OWNER/ADMIN), and `canEditResearchTask` (creator or OWNER/ADMIN). Reusing them avoids a second RBAC model, preserves the accepted WF-3A task permissions, and keeps Project a flat Workspace scope rather than a membership boundary.

#### Consequences

- Project read is workspace-wide; Project management is OWNER/ADMIN.
- Task association and movement use `canEditResearchTask`; the current assignee does not gain project-move authority merely by being assigned.
- Creating a Task with a Project uses `canCreateResearchTask`; the creator then holds the normal creator authority.
- A MEMBER may move only a Task they created. OWNER/ADMIN may move any Task in the Workspace.
- No `ProjectMember`, project role, project invitation, or project-level privacy is introduced.
- Project actions are never a grant of access to a Paper, personal annotation, report, finding, or discussion.

#### Decision boundary

| Component | Status | Note |
|---|---|---|
| Workspace-wide Project read | `APPROVED` | `canViewProjects`. |
| OWNER/ADMIN Project management | `APPROVED` | `canManageProjects`. |
| Task creator/OWNER/ADMIN task-project movement | `APPROVED` | Reuses `canEditResearchTask`. |
| Assignee project-move authority | **Rejected** | Assignee keeps transition rights only. |
| `ProjectMember` / project role | **Rejected for V1** | Remains deferred by `ADR-005`. |
| Client-side-only authorization | **Rejected** | Server enforcement required. |

---

### 5A.3 PD-PM-03 — Workspace-Authoritative Project Manager Routes

| Field | Value |
|---|---|
| **Decision ID** | `PD-PM-03` |
| **Decision title** | Workspace-authoritative Project Manager routes |
| **Status** | `APPROVED` |
| **Classification** | Confirmed product-owner decision |
| **Authority** | Project Manager decision package, 2026-12-07 |
| **Related decisions** | `PD-05`, `PD-08`, `UQ-05`, `PM-Q06`, `AR-13`, `C-03`, WF-3A Workspace-authoritative route pattern |

#### Decision

Canonical routes:

- `/w/[workspaceId]/projects`
- `/w/[workspaceId]/projects/[projectId]`

Project Manager must use the explicitly selected Workspace. No session-default Workspace fallback is permitted.

Preserve the accepted WF-3A Task Manager routing and architecture.

#### Rationale

The accepted WF-3A implementation already establishes `/w/[workspaceId]/work/tasks` as the Workspace-authoritative management route. Project Manager must follow the same pattern; a session-default page would create a second, weaker tenant-resolution path. The route shape also keeps Project as a Workspace scope rather than a new top-level product silo.

#### Consequences

- Both Project pages resolve the route Workspace and require an active membership.
- Foreign or missing project IDs return uniform 404 semantics; they never fall back to another Workspace.
- The existing `/projects` page may remain as a legacy session-default surface only until the new routes are accepted; it must not be the canonical implementation.
- Task Manager remains at `/w/[workspaceId]/work/tasks`; project task links point to that surface with a selected task, not a second task detail route.
- The route decision does not by itself resolve the broader six-destination IA or the L1b "Task Manager" naming collision.

#### Decision boundary

| Component | Status | Note |
|---|---|---|
| `/w/[workspaceId]/projects` | `APPROVED` | Workspace-authoritative list. |
| `/w/[workspaceId]/projects/[projectId]` | `APPROVED` | Workspace-authoritative detail. |
| Session-default fallback | **Rejected** | No fallback on new Project routes. |
| WF-3A Task Manager route | `APPROVED` and preserved | No new task detail route. |
| Broader six-destination IA | `PROPOSED` | Not resolved by this decision. |
| Task Manager principal naming (`UQ-06`) | `PROPOSED` | Non-blocking copy question. |

---

### 5A.4 PD-PM-04 — Archived Project Behavior

| Field | Value |
|---|---|
| **Decision ID** | `PD-PM-04` |
| **Decision title** | Archived Project behavior |
| **Status** | `APPROVED` |
| **Classification** | Confirmed product-owner decision |
| **Authority** | Project Manager decision package, 2026-12-07 |
| **Related decisions** | `D-20`, `PM-Q09`, `PM-Q10`, `PM-Q11`, `PM-Q12`, `PD-PM-05` |

#### Decision

Archived Projects:

- Remain readable and retrievable.
- Are excluded from active Project selectors.
- Cannot receive newly associated Tasks.
- Cannot accept new Project-scoped work.
- Preserve historical Tasks, Deliverables, Activity, and references.
- Must not be silently deleted or made inaccessible.

Any exceptional administrative operation must preserve canonical authorization and historical integrity.

#### Rationale

`D-20` already establishes this lifecycle for papers: archived Projects stay readable and retrievable, hide from active pickers, reject new filings, and preserve records and links. Extending the same lifecycle to Tasks and Project-scoped work keeps Project archive a scope decision, not a destructive operation. It also avoids a second, conflicting lifecycle model for tasks.

#### Consequences

- Archive is a boolean scope transition, not a Task cancellation and not a delete.
- Existing Tasks in an archived Project remain readable. Their canonical Task lifecycle continues under the existing Task permissions; Project archive does not freeze or cascade-archive them.
- New Task association into an archived Project is rejected with `409 PROJECT_ARCHIVED`.
- Removing/unfiling a Task from an archived Project, or moving it to an active Project, remains allowed for an actor with `canEditResearchTask`.
- Existing Papers, Deliverables, Activity, and Library references remain readable and unchanged.
- OWNER/ADMIN may edit Project metadata (name, description, sort order) and restore the Project unless a later decision says otherwise.
- Archived Projects are retrievable by direct ID and by an explicit archived filter, never by the default active selector.

#### Decision boundary

| Component | Status | Note |
|---|---|---|
| Readable / retrievable archived Project | `APPROVED` | Direct detail and archived filter. |
| Excluded from active selectors | `APPROVED` | Default list excludes archived. |
| New Task association into archived Project | **Rejected** | `409 PROJECT_ARCHIVED`. |
| New Project-scoped work | **Rejected** | Archive is not an active scope. |
| Historical Tasks/Deliverables/Activity/references | `APPROVED` preserved | No cascade deletion. |
| Task lifecycle frozen by Project archive | **Not approved** | Tasks remain independently governed. |
| Metadata edit / restore while archived | `APPROVED` for OWNER/ADMIN | Preserves authorization. |

---

### 5A.5 PD-PM-05 — Project Deletion Policy

| Field | Value |
|---|---|
| **Decision ID** | `PD-PM-05` |
| **Decision title** | Project deletion policy |
| **Status** | `APPROVED` |
| **Classification** | Confirmed product-owner decision |
| **Authority** | Project Manager decision package, 2026-12-07 |
| **Related decisions** | `D-20`, `PM-Q13`, `PD-PM-04`, `PD-PM-01` |

#### Decision

- Hard deletion of Projects containing Tasks or other dependent records is prohibited.
- Such Projects must be archived instead.
- Hard deletion may be allowed only for an empty Project with no dependent records or historical references.
- Database constraints and service-layer checks must enforce this policy.
- Never rely exclusively on UI restrictions.

#### Rationale

`WorkspacePaper.projectId` already uses `onDelete: Restrict` so a Project with papers cannot be silently deleted. The new Task association must use the same rule. `LibraryResourceProject` is append-only reference history and currently uses `onDelete: Cascade`; that is weaker than the approved policy and must be hardened to preserve historical references. Deletion must be refused at both the service layer and the database, not merely hidden in the UI.

#### Consequences

- A Project hard-delete eligibility check counts at least: Tasks, WorkspacePapers, and LibraryResourceProject references; future `TimeEntry` references must be added when they exist.
- `ResearchTask.project` uses `onDelete: Restrict`.
- `WorkspacePaper.project` already uses `onDelete: Restrict`.
- `LibraryResourceProject.project` must be changed from `onDelete: Cascade` to `Restrict` (or an equivalent database-enforced restriction) in the V1 migration set.
- A failed eligibility check returns `409 PROJECT_NOT_EMPTY`; the UI offers archive. The database `P2003`/restrict error maps to the same stable code.
- Archive is the normal retirement path; deletion is the exception for an empty, unreferenced Project.

#### Decision boundary

| Component | Status | Note |
|---|---|---|
| Delete Project with Tasks | **Prohibited** | `RESTRICT` + service count. |
| Delete Project with Papers | **Prohibited** | Existing `RESTRICT`. |
| Delete Project with Library references | **Prohibited** | Harden current `Cascade`. |
| Delete empty unreferenced Project | Allowed | OWNER/ADMIN only. |
| UI-only restriction | **Rejected** | Server and database required. |
| Archive instead | `APPROVED` | Normal retirement. |

---

### 5A.6 PD-PM-06 — Roadmap Resequencing

| Field | Value |
|---|---|
| **Decision ID** | `PD-PM-06` |
| **Decision title** | Roadmap resequencing: Project Manager precedes T3-4a |
| **Status** | `APPROVED` |
| **Classification** | Confirmed product-owner decision |
| **Authority** | Project Manager decision package, 2026-12-07 |
| **Related decisions** | `PM-Q25`, `PD-PM-01`–`PD-PM-05`, `T3-4A-SCOPE-AND-READINESS-REPORT.md` |

#### Decision

Project Manager is approved to precede T3-4a. Update the canonical roadmap and implementation plan accordingly. Do not delete or silently discard T3-4a; preserve its approved scope and move it to the appropriate subsequent position.

#### Rationale

Project Manager depends on the already-accepted WF-3A task foundation and the existing Project model; it does not depend on the document-intelligence worker. T3-4a is a backend document-pipeline task with no dependency on Project Manager. Sequencing Project Manager first delivers product value on an already-accepted surface without changing T3-4a's technical scope. The two workstreams are independent, so the reorder does not invalidate T3-4a design work.

#### Consequences

- The implementation sequence is: accepted WF-3A baseline → Project Manager V1 → T3-4a → the rest of the Phase 3 sequence.
- T3-4a remains the next **document-intelligence** task after Project Manager; its scope, `unpdf` worker responsibilities, activation semantics, and no-migration constraint are unchanged.
- The WORKSTATION plan no longer describes Task/Project management as "after Journey strengthening" in a way that contradicts the approved order.
- Roadmap references that called T3-4a unconditionally "next" are amended to say "next after Project Manager V1" without rewriting historical reports.
- Project Manager implementation still requires its own scoped authorization and the V1 contract; this decision alone does not authorize code.

#### Decision boundary

| Component | Status | Note |
|---|---|---|
| Project Manager before T3-4a | `APPROVED` | `PD-PM-06`. |
| T3-4a scope preserved | `APPROVED` | No technical rewrite. |
| T3-4a deleted or discarded | **Rejected** | Must remain in sequence. |
| Project Manager implemented by this decision | **No** | Separate authorization required. |
| WF-2.1 Journey strengthening before Project Manager | **Not approved** | Separate proposed work; not a prerequisite. |

---

## 5B. Approved Project Leadership decisions (2026-12-08)

This section records four Product Owner decisions that add a flexible, per-Project
leadership responsibility. They are appended without altering the twelve WF-0
decisions, `PD-PM-01`–`PD-PM-06`, or any historical record.

### 5B.0 Summary

| ID | Decision | Status | Classification | Relates to |
|---|---|---|---|---|
| `PD-PM-07` | Optional zero-or-one Project Lead per Project, referencing an existing Workspace member. | `APPROVED` | Product-owner decision | `PD-PM-01`, `PD-PM-02`, `PD-11` |
| `PD-PM-08` | Project leadership is a responsibility, not a Workspace authorization grant. | `APPROVED` | Product-owner decision | `PD-PM-02`, `PD-06`, `UQ-02` |
| `PD-PM-09` | Project Lead coordinates and monitors the Project; existing Task predicates remain authoritative. | `APPROVED` | Product-owner decision | `PD-PM-02`, `PD-PM-04`, `PD-PM-07` |
| `PD-PM-10` | Project Lead assignment/lifecycle: same-Workspace member, zero-or-one, archived freeze, history preserved. | `APPROVED` | Product-owner decision | `PD-PM-04`, `PD-PM-05`, `D-11`, `D-20` |

**Terminology.** In this register, **Project Lead** is the assigned person and
responsibility. **Project Manager** is the product management surface and its
contract. **Project Owner** is not a synonym for Project Lead; "owner" remains
reserved for the Workspace OWNER role and canonical resource ownership.

These decisions define a responsibility assignment, not a permission bundle and
not a new membership system.

---

### 5B.1 PD-PM-07 — Flexible Project Leadership

| Field | Value |
|---|---|
| **Decision ID** | `PD-PM-07` |
| **Decision title** | Flexible Project Leadership |
| **Status** | `APPROVED` |
| **Classification** | Confirmed product-owner decision |
| **Authority** | Project Leadership decision package, 2026-12-08 |
| **Related decisions** | `PD-PM-01`, `PD-PM-02`, `PD-11`, `ADR-004`, `ADR-005` |

#### Decision

Approve an optional Project Lead assignment for each Project.

- Each Project has zero or one Project Lead.
- The Project Lead references an existing Workspace member.
- A user may lead multiple Projects.
- Project leadership is scoped to one Project at a time.
- Project leadership does not alter Workspace membership or Workspace roles.
- No separate `ProjectMember` entity is introduced.
- No duplicate Project or Task ownership model is introduced.

#### Rationale

Projects need a visible responsible coordinator without turning Workspace roles
into per-Project roles or introducing a second membership system. A single
optional lead reference is the smallest model that supports a MEMBER leading
Project A while remaining a contributor in Project B, and a user leading several
Projects. It preserves the flat `Project` model (`ADR-004`) and the no-ProjectMember
constraint (`ADR-005`).

#### Consequences

- `Project` gains one optional lead reference to an existing Workspace member.
- The lead is visible in the Project list and Project detail.
- A Project may be unassigned; unassigned is a normal state.
- The lead is a responsibility assignment, not a Workspace role and not a
  permission grant.
- Assignment and reassignment are OWNER/ADMIN actions under `PD-PM-02`.
- No `ProjectMember`, project role, project invitation, or duplicate ownership
  model is introduced.
- The V1 contract defines the exact schema, validation, API, activity, and
  concurrency rules.

#### Decision boundary

| Component | Status | Note |
|---|---|---|
| Zero-or-one Project Lead | `APPROVED` | Optional; unassigned is valid. |
| Lead references an existing Workspace member | `APPROVED` | Same Workspace; no non-member. |
| User may lead multiple Projects | `APPROVED` | No global uniqueness. |
| Lead scoped to one Project | `APPROVED` | No cross-Project lead role. |
| Workspace role changes | **Rejected** | Leadership never changes OWNER/ADMIN/MEMBER. |
| `ProjectMember` / project roles | **Rejected for V1** | `ADR-005`; `PD-PM-02`. |
| Duplicate Project/Task ownership | **Rejected** | `PD-11`; canonical entities remain. |

---

### 5B.2 PD-PM-08 — Project Leadership Is Not Workspace Authorization

| Field | Value |
|---|---|
| **Decision ID** | `PD-PM-08` |
| **Decision title** | Project Leadership Is Not Workspace Authorization |
| **Status** | `APPROVED` |
| **Classification** | Confirmed product-owner decision |
| **Authority** | Project Leadership decision package, 2026-12-08 |
| **Related decisions** | `PD-PM-02`, `PD-PM-06`, `UQ-02`, `PD-06`, `PD-11` |

#### Decision

Explicitly separate leadership responsibility from Workspace authorization.

Project Lead assignment must not automatically grant:

- Workspace OWNER or ADMIN privileges;
- access to private resources the user could not otherwise access;
- permission to bypass existing Task authorization predicates;
- permission to bypass Workspace tenant isolation;
- permission to bypass archived Project restrictions;
- permission to perform destructive operations reserved for OWNER/ADMIN.

Existing Workspace authorization and canonical Task-level authorization remain
authoritative.

#### Rationale

A responsibility label is not a permission system. Granting implicit authority
would silently change `PD-PM-02`, create a second RBAC path, and undermine the
existing Task creator/assignee/OWNER/ADMIN model. The lead must be able to
coordinate without becoming an authorization bypass.

#### Consequences

- `canManageProjects` remains OWNER/ADMIN.
- `canAssignTasks` remains OWNER/ADMIN.
- `canEditResearchTask` remains creator or OWNER/ADMIN.
- `canTransitionResearchTaskAsActor` is unchanged.
- Library, annotation, report, finding, discussion, and Journey visibility rules
  are unchanged.
- Archived Workspace and archived Project restrictions apply to the lead exactly
  as they apply to any other member.
- A MEMBER Project Lead does not gain task assignment or destructive authority.
- The V1 contract documents operations the existing model does not permit rather
  than inventing a bypass.

#### Decision boundary

| Component | Status | Note |
|---|---|---|
| Lead as responsibility only | `APPROVED` | Not a role, not a permission bundle. |
| Implicit OWNER/ADMIN grant | **Rejected** | `PD-PM-02` remains authoritative. |
| Implicit Task-predicate bypass | **Rejected** | Existing predicates remain. |
| Private-resource access | **Rejected** | D-02 and Library rules remain. |
| Cross-Workspace access | **Rejected** | Workspace is the security boundary. |
| Archived-restriction bypass | **Rejected** | No lead exception. |
| Destructive operations | **Rejected** | OWNER/ADMIN only. |

---

### 5B.3 PD-PM-09 — Project Lead Operational Responsibilities

| Field | Value |
|---|---|
| **Decision ID** | `PD-PM-09` |
| **Decision title** | Project Lead Operational Responsibilities |
| **Status** | `APPROVED` |
| **Classification** | Confirmed product-owner decision |
| **Authority** | Project Leadership decision package, 2026-12-08 |
| **Related decisions** | `PD-PM-02`, `PD-PM-04`, `PD-PM-07`, `PD-PM-08` |

#### Decision

Define Project Lead as the person responsible for coordinating and monitoring the
Project. The V1 product contract covers:

- Project coordination;
- monitoring Task progress and outstanding work;
- reviewing Project-level progress derived from canonical Tasks;
- helping coordinate assignments and execution;
- being visibly identified as the Project's responsible lead;
- updating leadership assignment subject to the approved authorization policy.

Do not create editable duplicate progress values or duplicate Task ownership.

For Task operations, preserve the existing canonical Task authorization
predicates. Do not silently grant a MEMBER Project Lead unrestricted Task
management permissions. If the existing authorization model does not support an
operation, document that limitation explicitly rather than creating an
authorization bypass.

#### Rationale

The lead needs a clear, visible responsibility and a truthful progress view. The
Project Manager already derives progress from canonical Tasks and must not
introduce a second progress store. Operational coordination is valuable even when
the lead cannot perform every management action; the product should state the
boundary instead of hiding it.

#### Consequences

- Project progress remains derived from `ResearchTask`; no editable Project
  percentage or duplicate Task ownership.
- The lead is visible in Project list/detail and is linked to the Project
  activity.
- The lead can read Project Tasks and Activity under existing member read rules.
- The lead may create their own Tasks and exercise existing creator/assignee
  rights, exactly like any member.
- Task assignment remains OWNER/ADMIN. A MEMBER lead who needs an assignment
  change must coordinate with an OWNER/ADMIN.
- Archiving, deleting, or editing Project metadata remains OWNER/ADMIN.
- No new Task predicate is created for the lead.
- The V1 contract records "coordination without assignment authority" as a
  documented limitation, not a silent bypass.

#### Decision boundary

| Component | Status | Note |
|---|---|---|
| Coordinate and monitor the Project | `APPROVED` | Responsibility and visibility. |
| Review derived Project progress | `APPROVED` | Canonical Task-derived counts only. |
| Visible responsible lead | `APPROVED` | List/detail/activity identification. |
| Update lead assignment | `APPROVED` subject to `PD-PM-02` | OWNER/ADMIN only in V1. |
| Editable duplicate progress | **Rejected** | No persisted Project progress. |
| Duplicate Task ownership | **Rejected** | `ResearchTask` remains canonical. |
| Implicit Task assignment authority | **Rejected** | `canAssignTasks` stays OWNER/ADMIN. |
| Implicit Task edit authority over others | **Rejected** | `canEditResearchTask` unchanged. |

---

### 5B.4 PD-PM-10 — Project Lead Assignment and Lifecycle

| Field | Value |
|---|---|
| **Decision ID** | `PD-PM-10` |
| **Decision title** | Project Lead Assignment and Lifecycle |
| **Status** | `APPROVED` |
| **Classification** | Confirmed product-owner decision |
| **Authority** | Project Leadership decision package, 2026-12-08 |
| **Related decisions** | `PD-PM-04`, `PD-PM-05`, `D-11`, `D-20`, `ADR-005` |

#### Decision

Define the assignment lifecycle:

- A Project may have no lead.
- Assigning a lead requires an existing member of the same Workspace.
- A non-member cannot be assigned.
- Cross-Workspace assignment is prohibited.
- Removing a lead does not delete the Project or its Tasks.
- Changing a lead does not rewrite historical Task creator or assignee identities.
- Archived Projects retain their historical Project Lead reference or an
  appropriate historical representation, according to the existing lifecycle
  model.
- Archived Projects cannot receive new assignments or new Project-scoped work.

Inspect existing membership, Project archive, and authorization conventions
before defining implementation details.

#### Rationale

The lifecycle must reuse the Workspace membership model and D-11 attribution
discipline. A lead is a member reference with a durable name snapshot, not a new
membership row. Archive must preserve history, and a departing or disabled member
must not erase Project history or leave an unusable authorization path.

#### Consequences

- New assignments require an `ACTIVE` `WorkspaceMembership` in the same
  Workspace.
- The schema stores a nullable membership reference plus an immutable lead name
  snapshot for D-11 attribution.
- Membership disable/delete clears the live reference while preserving the name
  snapshot; the Project can then be reassigned by OWNER/ADMIN.
- Explicit lead removal clears the current lead and records an Activity event;
  it does not touch Tasks or the Project.
- Archived Projects freeze the lead assignment: no assign/reassign/remove.
- Archived Projects retain the lead reference or the historical snapshot.
- Cross-Workspace assignment is rejected by the service and the database guard.
- Historical Task creator/assignee snapshots are never rewritten.
- No `ProjectMember` row is created.

#### Decision boundary

| Component | Status | Note |
|---|---|---|
| Zero lead | `APPROVED` | Unassigned is valid. |
| Assign/reassign/remove | `APPROVED` for OWNER/ADMIN | `PD-PM-02` applies. |
| Same-Workspace active member | `APPROVED` | Non-member and cross-Workspace rejected. |
| Removing lead deletes Project/Tasks | **Rejected** | No cascade. |
| Rewrite Task creator/assignee | **Rejected** | D-11 snapshots remain. |
| Archived Project new assignment | **Rejected** | `PD-PM-04` applies. |
| Archived Project historical lead | `APPROVED` preserved | Reference or snapshot. |
| `ProjectMember` row | **Rejected for V1** | No duplicate membership. |

---

## 6. Decision status ledger

This ledger makes the approved/recommended boundary explicit at a glance. It is not a second decision list; it decomposes the twelve WF-0 decisions and the ten Project Manager/Project Leadership decisions.

| Item | Parent | Status | Note |
|---|---|---|---|
| Collaborative Research Workstation identity | `PD-01` | `APPROVED` | Confirmed product identity. |
| Workstation as default post-login destination | `PD-01` | `PROPOSED` | `WV-01`; not confirmed. |
| Six-destination IA | `PD-01` | `PROPOSED` | UX recommendation. |
| Shared Journey environment | `PD-02` | `APPROVED` | Confirmed. |
| Members see one another's paths | `PD-02` | `APPROVED` | Confirmed. |
| Journey membership = active Workspace membership | `PD-02` | `PROPOSED` | `UQ-01`. |
| Path visibility field/default | `PD-02` | `PROPOSED` | No schema. |
| Private/personal path mode | `PD-02` | `DEFERRED` | `UQ-07`. |
| Path co-editing | `PD-02` | `DEFERRED` | Not confirmed. |
| Color-coded path identity | `PD-03` | `APPROVED` | Confirmed. |
| Fixed eight-color palette | `PD-03` | `PROPOSED` | `UX-D10`. |
| `colorKey` storage | `PD-03` | `PROPOSED` | Future schema. |
| Shared-node segmented ring | `PD-03` | `PROPOSED` | UX recommendation. |
| Multiple researchers on one canonical resource | `PD-04` | `APPROVED` | Confirmed. |
| `JourneyNode` projection | `PD-04` | `PROPOSED` | `UQ-08`. |
| `JourneyPathNode` membership | `PD-04` | `PROPOSED` | Future schema. |
| Task Manager interface | `PD-05` | `APPROVED` | Confirmed. |
| Project Manager interface | `PD-05` | `APPROVED` | Confirmed. |
| IA placement of both interfaces | `PD-05` | `RESOLVED` for Project | `PD-PM-03`; Task Manager placement remains `PROPOSED`. |
| Task Manager naming vs L1b principal | `PD-05` | `PROPOSED` | `UQ-06`; not a Project Manager blocker. |
| Task detail / project detail routes | `PD-05` | `RESOLVED` for Project | `PD-PM-03` approves the Project detail route; Task detail remains the WF-3A manager surface. |
| Task-project canonical association | `PD-05` | `APPROVED` | `PD-PM-01`; zero-or-one; not yet implemented. |
| Managers manage within scope | `PD-06` | `APPROVED` | Confirmed. |
| Definition of manager/scope | `PD-06` | `RESOLVED` | `PD-PM-02`; existing roles/predicates. |
| Reuse existing roles for v1 | `PD-06` | `APPROVED` | `PD-PM-02`. |
| New Manager role | `PD-06` | `DEFERRED` | Not approved. |
| ProjectMember | `PD-06` | `DEFERRED` | `ADR-005`. |
| Researchers inspect relevant open work | `PD-07` | `APPROVED` | Confirmed. |
| Relevance as default filter | `PD-07` | `PROPOSED` | Recommended. |
| Relevance as access restriction | `PD-07` | `BLOCKED` | `UQ-03`. |
| Definition of "open" | `PD-07` | `PROPOSED` | `UQ-10`. |
| Table-primary management | `PD-08` | `APPROVED` | Confirmed. |
| Secondary management graph | `PD-08` | `APPROVED` | Confirmed. |
| Task graph via `TaskDependency` | `PD-08` | `PROPOSED` | Presentation not approved. |
| Project graph via existing FKs | `PD-08` | `PROPOSED` | `UQ-09`. |
| Graph library | `PD-08` | `PROPOSED` | `UX-D5`. |
| Journey as interactive environment | `PD-09` | `APPROVED` | Confirmed. |
| Concrete journey actions | `PD-09` | `PROPOSED` | `UQ-15`, `UQ-20`. |
| Journey schema | `PD-09` | `PROPOSED` | `WV-02`/`WV-03`. |
| Journey represents actual trajectory | `PD-10` | `APPROVED` | Confirmed. |
| Explicit `JourneyStep` model | `PD-10` | `PROPOSED` | `UQ-08`. |
| Task-dependency overlay | `PD-10` | `PROPOSED` | `UQ-18`. |
| Canonical reuse; no duplicate Task/Project/Paper | `PD-11` | `APPROVED` | Confirmed and existing. |
| Journey membership layer | `PD-11` | `PROPOSED` | Exact schema not approved. |
| `ResearchQuestion` | `PD-11` | `PROPOSED` | `WV-05`. |
| Journey and Knowledge Graph distinct | `PD-12` | `APPROVED` | Confirmed. |
| `KnowledgeRelation` model | `PD-12` | `PROPOSED` | `WV-08`/`WV-12`. |
| AI relation review | `PD-12` | `PROPOSED` | `ADR-017`. |
| Optional task-project association | `PD-PM-01` | `APPROVED` | Zero-or-one; composite Workspace FK; not implemented. |
| Project/Task authorization via existing roles | `PD-PM-02` | `APPROVED` | No ProjectMember or project role. |
| Workspace-authoritative Project routes | `PD-PM-03` | `APPROVED` | `/w/[workspaceId]/projects` and detail. |
| Archived Project behavior | `PD-PM-04` | `APPROVED` | Readable, no new associations, history preserved. |
| Project deletion policy | `PD-PM-05` | `APPROVED` | Empty-only delete; archive otherwise. |
| Project Manager before T3-4a | `PD-PM-06` | `APPROVED` | T3-4a scope preserved. |
| Optional Project Lead | `PD-PM-07` | `APPROVED` | Zero-or-one; same-Workspace member; no ProjectMember. |
| Leadership is not authorization | `PD-PM-08` | `APPROVED` | No implicit role, Task-predicate, tenant, or archive bypass. |
| Lead responsibilities | `PD-PM-09` | `APPROVED` | Coordinate/monitor; derived progress; existing Task predicates. |
| Lead assignment lifecycle | `PD-PM-10` | `APPROVED` | Same-Workspace active member; archived freeze; history preserved. |

---

## 7. Existing architectural constraints

These are not new product decisions. They are the current architecture that the twelve decisions must respect. Changing any of them requires its own decision and, where relevant, a migration gate.

| Constraint | Evidence | Effect on WF-0 |
|---|---|---|
| Workspace is the collaboration and security boundary. | `Workspace`, `WorkspaceMembership`, `workspace-context.ts`; P0 D-01/D-09. | No cross-Workspace Journey, management interface, graph, or search. |
| API routes are route-Workspace-authoritative; page routes are not yet. | `/api/w/[workspaceId]/...`; dashboard pages use `allowSessionDefault: true`. | New page routes must become Workspace-authoritative; do not assume the current pages are. |
| `Paper` is global identity; `WorkspacePaper` is the Workspace association; `LibraryResource` is the catalog/access wrapper. | `schema.prisma`; P0 D-06; ADR-022. | One Paper, one WorkspacePaper, one LibraryResource per Workspace/Paper. |
| Library L1 is paper-only. | `LibraryResource.paperId` required; migration CHECK `category = 'PAPER'`. | Non-paper resources are `BLOCKED` on Library L2. |
| D-02: `PERSONAL` content is author-only; OWNER/ADMIN get no automatic personal access. | `visibility.ts`; P0 D-02/D-02a. | Any shared inspector, path, graph, or search must filter personal content. |
| Task reads are structural and workspace-wide for active members. | `canReadResearchTasks`. | "Relevant" should be a filter unless a new access model is approved. |
| Task editing is creator/OWNER/ADMIN; assignment is OWNER/ADMIN; the assignee may transition. | `permissions.ts`, `research-tasks.ts`. | "Manager" cannot be implemented as a new role without a decision. |
| Single active assignee; multi-assignee and reviewer/approval are deferred. | `TaskAssignment` partial unique index; D-05b. | Do not imply multi-assignee or review in Task Manager or Journey. |
| Project is flat; no `ProjectMember`. | `Project`; ADR-004/ADR-005; `DATA_MODEL.md`. | Project Manager is a management interface, not a membership boundary. `PD-PM-02` preserves this for V1; `PD-PM-07` adds only an optional Project Lead reference, not a membership model. |
| Project reads are workspace-wide; project management is OWNER/ADMIN. | `canViewProjects`, `canManageProjects`. | A manager view must not imply a new project role. `PD-PM-08` keeps Project Lead outside authorization. |
| Project Lead is a per-Project responsibility, not a Workspace role. | `WorkspaceMembership`; `PD-PM-07`–`PD-PM-10`. | No lead-specific permission bundle; no role mutation; no `ProjectMember`. |
| There is no direct task-project link in the schema, but the association is now approved for V1. | `ResearchTask` has no `projectId`; `PD-PM-01` approves one nullable association. | Project composition of tasks is `APPROVED`/not implemented; no `ProjectTask` model. |
| Topic graph is topic-only; `FindingRelation` is schema-only. | `TopicRelation`; no `KnowledgeRelation`. | The management graph and Journey are not the Topic graph. |
| No `JourneyPath`/`JourneyNode`/`JourneyPathNode`/`JourneyStep`. | `schema.prisma` has no journey models. | The central Journey layer is new and `PROPOSED`. |
| No `ResearchQuestion`, `KnowledgeRelation`, `TimeEntry`, `TaskManager`, or `TaskExternalReference`. | `schema.prisma`. | These are proposed additions, not current capabilities. |
| `TaskManager` in L1b means a designated principal for `TASK_PARTICIPANTS`, not a UI. | `RESEARCH_LIBRARY_L0_DECISION_GATE.md`; no `TaskManager` model. | The UI term must be disambiguated (`UQ-06`). |
| `TASK_PARTICIPANTS` is approved in principle but not implemented. | L1a closure; resolver fails closed. | Do not use it as a live access mechanism. |
| No global search or command palette; ten flat nav items. | `app-shell.tsx`; integration G5/G17. | Workstation continuity is not present yet. |
| No task detail, report detail, finding detail, project detail, or question detail routes. | Route inspection; integration G4. | "Open full page" has nowhere to go yet. |
| No `TimeEntry`; UD1–UD13 unresolved. | Schema; time assessment. | Time sections and analytics are `BLOCKED`. |
| No citations, agent, or Workspace AI. | Schema; integration G13/G14. | Do not claim evidence-grounded AI or citations. |
| No generic graph store as source of truth. | Current schema; `P0 §0V.12` direction; `ADR-016` proposed. | Do not introduce one for Journey or management graph. |

---

## 8. Architectural recommendations not approved

These recommendations are useful, but they are not product-owner decisions. They must not be described as approved. Each has a gate.

| ID | Recommendation | Status | Why not approved | Gate |
|---|---|---|---|---|
| `AR-01` | Workstation is the default post-login destination. | `PROPOSED` | `PD-01` confirms identity, not the default route. | `WV-01`; product-owner approval. |
| `AR-02` | Six primary destinations plus Settings. | `PROPOSED` | UX recommendation; conflicts with a possible Project Manager destination. | `UQ-05`; IA approval. |
| `AR-03` | Journey schema: `JourneyPath`, `JourneyNode`, `JourneyPathNode`, `JourneyStep`. | `PROPOSED` | `PD-09`/`PD-10` confirm behavior, not the model. | `WV-02`/`WV-03`, `INT-03`, `UQ-08`. |
| `AR-04` | A Journey is Workspace-scoped; members are active Workspace members. | `PROPOSED` | `PD-02` says "members of a Journey," not who they are. | `UQ-01`. |
| `AR-05` | Path visibility defaults to `WORKSPACE` within the Journey. | `PROPOSED` | Shared behavior is confirmed; the field/default is not. | `UQ-07`; schema decision. |
| `AR-06` | Fixed eight-color path palette; `colorKey`; "Other paths" aggregate. | `PROPOSED` | `PD-03` confirms color-coded paths, not the palette. | `UX-D10`; design approval. |
| `AR-07` | `ResearchQuestion` is a first-class model. | `PROPOSED` | Vision recommendation; no schema/API/UI. | `WV-05`, `INT-04`; schema gate. |
| `AR-08` | `ResearchTask.workKind` for reading/experiment/implementation/writing/review/meeting. | `PROPOSED` | Not in the twelve decisions; additive schema. | `WV-06`, `INT-05`. |
| `AR-09` | Additive task-project association for Project Manager composition. | `APPROVED` | `PD-PM-01` approves the design; not implemented. | V1 implementation contract; schema gate. |
| `AR-10` | Map "manager" to existing roles + creator/assignee + future Task Manager principal. | `APPROVED` for v1 Project/Task management | `PD-PM-02`; the L1b principal remains separate. | V1 implementation contract. |
| `AR-11` | "Relevant" is a default filter, not an access restriction. | `PROPOSED` | `PD-PM-02` does not decide relevance semantics. | `UQ-03`. |
| `AR-12` | Rename the UI to "Task Management" and reserve "Task Manager" for the L1b principal. | `PROPOSED` | Naming is not confirmed. | `UQ-06`; copy decision. |
| `AR-13` | Project Manager is a surface within Work/Projects, not a seventh destination. | `APPROVED` for routes | `PD-PM-03` approves Workspace routes; the broader IA remains open. | `UQ-05`; IA approval. |
| `AR-14` | Table columns, filters, grouping, bulk actions, and graph toggle. | `PROPOSED` | `PD-08` confirms table-first, not the design. | UX design review. |
| `AR-15` | `KnowledgeRelation` typed edge table with provenance; no generic node store. | `PROPOSED` | `PD-12` confirms separation, not the model. | `WV-08`/`WV-12`, `ADR-016`. |
| `AR-16` | Native `TimeEntry` module with tracked/estimated/predicted separation. | `PROPOSED`/`BLOCKED` | Time is missing; UD1–UD13 unresolved. | Time phase; UD1–UD13. |
| `AR-17` | `TaskExternalReference` and deliverable-kind extension. | `PROPOSED` | Additive schema; not approved. | `WV-07`, `INT-06`, `INT-07`. |
| `AR-18` | Global search and command palette over authorized objects. | `PROPOSED` | Not in the twelve decisions. | `WF-1`; search scope approval. |
| `AR-19` | Phased Workspace-authoritative route migration. | `PROPOSED` | `WV-13`; route strategy not approved. | `UQ-17`; route approval. |
| `AR-20` | Define open Task as TODO/IN_PROGRESS/BLOCKED and open Project as `archived = false`. | `PROPOSED` | Useful but not confirmed. | `UQ-10`. |
| `AR-21` | Task-dependency overlay on the Journey, visually distinct from path steps. | `PROPOSED` | `PD-10` requires separation, not an overlay. | `UQ-18`. |
| `AR-22` | Shared node uses neutral fill + segmented participant ring. | `PROPOSED` | UX recommendation. | Design review. |

---

## 9. Contradictions and inconsistencies between the source documents

This section records conflicts rather than resolving them silently. "Nature" distinguishes a direct contradiction from a target-versus-current gap, a terminology collision, or an unresolved inconsistency.

| ID | Sources | Nature | Conflict | Resolution / recommendation | Status |
|---|---|---|---|---|---|
| `C-01` | Roadmap §4 (WF-0 includes shell/routes/primitives) vs the WF-0 task brief (documentation-only) | Direct scope contradiction | The roadmap defines WF-0 as decisions **and** foundations, with acceptance criteria for a rendered shell, routes, and primitives. The current WF-0 is a documentation-only decision consolidation. | Treat the current effort as **WF-0A — Decision Consolidation**. Do not implement the roadmap's WF-0 shell work under this task. Amend or re-label the roadmap later; do not silently rewrite it. | `BLOCKED` |
| `C-02` | Roadmap §4.1/§4.5 (approve or reject the `WV`/`INT`/`UX` decisions needed for WF-1–WF-3; explicitly status those items) vs this register (12 decisions) | Completion-gate contradiction | The roadmap's WF-0 acceptance expects explicit statuses for the inherited decisions needed by the next phases. This register records the 12 confirmed decisions and leaves many inherited items `PROPOSED`/`DEFERRED`/`BLOCKED`. | Do not declare the roadmap's WF-0 gate complete. This register is a consolidation, not a full closure of every inherited decision. §13 lists the remaining blockers. | `BLOCKED` |
| `C-03` | UX §2.1/§2.4 (six destinations; Projects are scopes, not destinations) vs `PD-05`/`PD-06` (Project Manager structured interface) | Direct IA tension | A Project Manager interface may need a top-level entry, but the UX architecture explicitly rejects a project silo and a second navigation tree. | `PD-PM-03` approves Workspace-authoritative Project routes; the broader six-destination IA and nav placement remain `PROPOSED`. Keep Project as a scope, not a second tree. | `RESOLVED` for routes; `PROPOSED` for IA |
| `C-04` | Vision §1/§5.1 ("Task Manager" interface) vs `RESEARCH_LIBRARY_L0_DECISION_GATE.md` (Task Manager principal) and integration §4.2 ("TaskManager representation unresolved") | Terminology collision | "Task Manager" means a UI in the product vision and a designated L1b access principal in the architecture. Using one term for both will corrupt permission discussions. | Use "Task Management interface" for the UI and reserve "Task Manager" for the L1b principal. Or define both terms explicitly wherever used. `UQ-06`. | `PROPOSED` |
| `C-05` | UX §1.4 ("giant undifferentiated table as the primary view" is an anti-pattern) vs `PD-08` (management interfaces are primarily table-oriented) | Apparent contradiction | The UX document rejects table-first experiences; the product decision requires table-first management. | Scope the anti-pattern to the Journey/general dashboard. A structured management table with filters, grouping, detail, and a graph is not the anti-pattern. State this distinction in UX copy and review. | `PROPOSED` |
| `C-06` | Vision `WV-11` and UX §7.2 (PERSONAL path/content not shown) vs `PD-02` (members can see one another's paths) | Direct visibility tension | The source documents leave path visibility unresolved and emphasize personal-path privacy; the product decision requires shared path visibility. | `PD-02` resolves the default for **Journey paths**: members can see one another's paths. It does not make personal annotations/reports/findings visible. Private-path mode remains `DEFERRED`. | `APPROVED` for path visibility; `DEFERRED` for private paths |
| `C-07` | `PD-06` ("managers can manage") vs existing roles/permissions (no manager role) | Direct model tension | The product decision names managers, but the system has only owner/admin/member and task-specific predicates. | `PD-PM-02` resolves v1 management as existing OWNER/ADMIN project management plus task creator/OWNER/ADMIN task editing. No Manager role is invented. | `RESOLVED` |
| `C-08` | `PD-07` ("relevant" tasks/projects) vs current workspace-wide task/project reads | Access-semantics tension | If "relevant" is an access restriction, it conflicts with `canReadResearchTasks` and `canViewProjects`. | Treat "relevant" as a default filter in v1. A restricted model requires a new visibility decision and tests. `UQ-03`. | `PROPOSED`; restriction `BLOCKED` |
| `C-09` | UX §9.18 and roadmap WF-4 (Project scope composes Tasks) vs `DATA_MODEL.md` (no task-project FK; adding one is future work) | Target-versus-current contradiction | The target UX assumes tasks can be composed under a project; the schema has no task-project relation. | `PD-PM-01` approves one nullable `ResearchTask.projectId`; `PD-PM-05` blocks deletion with tasks. The schema change is approved but not implemented. Do not fake it with tags/JSON or a duplicate model. | `RESOLVED`; implementation pending |
| `C-10` | `PD-08` (graph-based management relationships) vs integration `G2` (no cross-entity relationship layer) and current schema | Capability gap | Task dependencies exist, but there is no project relationship graph and no cross-entity relation API. | Use `TaskDependency` for the task graph; use existing project-paper/resource FKs for the project graph. A richer project graph needs an approved association. Do not introduce a generic graph store. | `PROPOSED`; richer graph `BLOCKED` |
| `C-11` | Vision `WV-03` and UX §7.4 (shared `JourneyNode` projection) vs integration `INT-03` (derived projection vs direct typed path references is unresolved) | Unresolved inconsistency | Two source documents present a projection as the model; the integration audit says the model is still open. | Do not treat `WV-03` as approved. Choose the projection shape in a schema decision; validate polymorphic integrity. `UQ-08`. | `PROPOSED` |
| `C-12` | Vision §9.6 and integration §4.11 (Journey and Knowledge Graph distinct) vs UX §9.13 (Knowledge Graph) and UX §6 (Journey graph) | Conceptual overlap | Both surfaces are graph views and could be mistaken for one feature, especially with a shared node inspector. | Keep separate labels, legends, filters, and data models. Allow an explicit overlay only with visual distinction. `PD-12`. | `APPROVED` for separation; overlay `PROPOSED` |
| `C-13` | Vision §5.1 ("Task Manager is not a separate product") vs `PD-05` ("Task Manager is a structured management interface") | Wording tension | A "structured interface" can sound like a separate product, which the vision rejects. | Treat Task Manager as a management surface inside the Workstation ecosystem, not a separate product or silo. It shares canonical entities and links back to the Journey. | `PROPOSED` |
| `C-14` | `PD-10` (trajectory not task dependencies) vs UX §6.2 (Tree children derived from JourneyStep and optionally knowledge relations) and current `TaskDependency` | Semantic risk | A Tree/Graph could be populated from task dependencies or knowledge relations and be mislabeled as the Journey. | Make `JourneyStep` the primary journey edge; label any task-dependency or knowledge-relation overlay. Do not derive the Journey solely from either. `UQ-18`. | `APPROVED` for separation; overlay `PROPOSED` |
| `C-15` | Vision §8.2 ("one shared journey graph per Workspace") vs `PD-02` ("members of a Journey") and UX §7.3 (a user may have multiple paths) | Ambiguity | It is unclear whether there is one Workspace Journey with many paths, or multiple Journeys with their own membership. | Recommended v1: one Workspace-scoped Journey environment with many paths. Multiple Journey containers require a membership model and are not approved. `UQ-01`. | `PROPOSED` |
| `C-16` | Vision §7.2 (Projects are not journey nodes) vs `PD-05`/`PD-08` (Project Manager graph) | Scope tension | A project graph could be mistaken for a project journey node. | Keep Project as a management/scope object, not a Journey node. The Project Manager graph is a management relationship view, not a research trajectory. | `PROPOSED` |
| `C-17` | Roadmap §3/§4 (WF-0–WF-8) vs current branch docs/product untracked state and current WF-0 documentation-only task | Process inconsistency | The roadmap is `PROPOSED` and untracked; the current task uses the same `WF-0` label for a narrower documentation gate. | Record the label collision and do not treat the roadmap as the authoritative current workflow. Re-label or amend the roadmap in a later documentation change. | `BLOCKED` |
| `C-18` | "Project Lead" responsibility vs Workspace OWNER/ADMIN/MEMBER authorization | Conceptual collision risk | A responsibility label could be mistaken for a permission bundle, silently changing `PD-PM-02` and Task predicates. | `PD-PM-08` explicitly separates responsibility from authorization. Lead assignment grants no role, Task-predicate, tenant, archive, or destructive-operation bypass. | `APPROVED` |

### 9.1 Contradiction handling rule

A contradiction is not resolved by choosing the most convenient source. It is resolved only by:

1. an explicit product-owner decision for the product question; or
2. an existing approved architectural decision or verified schema constraint for the architecture question; or
3. a documented `PROPOSED` reconciliation that remains visibly unapproved.

`C-06` is the clearest example: `PD-02` resolves path visibility, but it does not resolve resource visibility. The two must remain separate.

---

## 10. Authorization and visibility composition

### 10.1 Five independent layers

The Workstation and management interfaces must evaluate five layers in order. A failure at any layer hides the object or action.

| Layer | Question | Authoritative source |
|---|---|---|
| 1. Workspace membership | Is the viewer an active member of this Workspace? | `getWorkspaceContext` / `resolveApiWorkspace` |
| 2. Journey membership/path visibility | May the viewer see this path? | `PD-02` and the future path model |
| 3. Canonical resource access | May the viewer read this Paper/LibraryResource/Task/Project? | Library resolver; task/project predicates |
| 4. Content visibility | May the viewer read this annotation/report/finding/discussion? | D-02 visibility predicates |
| 5. Management authority | May the viewer perform this action? | `permissions.ts` predicates and future approved scope |

### 10.2 Invariants

1. **Path visibility is not resource access.** Seeing a path never grants layer 3 or 4.
2. **Resource access is not management authority.** Reading a task does not grant editing, assignment, or transition.
3. **Management authority is not personal-content access.** OWNER/ADMIN and managers get no automatic D-02 access.
4. **Counts are visibility-filtered.** A count, facet, participant list, or graph badge must not reveal a hidden object.
5. **Denials are non-revealing.** Direct access to an inaccessible object returns 404/empty semantics, not a forbidden label that confirms existence.
6. **No cross-Workspace composition.** Journey, task, project, graph, search, and AI context are Workspace-scoped.
7. **A shared node re-authorizes.** Every inspector, action, and graph expansion re-checks the canonical entity.
8. **Archived Workspaces are read-only.** Reads may remain; mutations are disabled.

### 10.3 Actor matrix

This matrix records current behavior and proposed management semantics. "Proposed" cells are not approved.

| Actor | See own path | See others' paths | Read Paper | Read personal annotation | Edit Task | Assign Task | Manage Project | Assign Project Lead |
|---|---|---|---|---|---|---|---|---|
| Active member / researcher | Yes | Yes, within the Journey (`PD-02`) | Per Library access | Only own (`D-02`) | If creator/OWNER/ADMIN | No | No | No |
| Project Lead (any Workspace role) | Yes | Yes | Per Library access | Only own | If creator/OWNER/ADMIN | No | No (unless OWNER/ADMIN) | No (unless OWNER/ADMIN) |
| Task creator | Yes | Yes | Per Library access | Only own | Yes | No | No | No |
| Current assignee | Yes | Yes | Per Library access | Only own | Transition only | No | No | No |
| Workspace OWNER/ADMIN | Yes | Yes | Per Library access | Only own, unless author | Yes, per predicate | Yes | Yes | Yes |
| Future Task Manager principal | Yes | Yes | Per task/Library policy | Only own | Proposed; not implemented | No | No | No |
| Project manager (future) | Yes | Yes | Per Library access | Only own | Not implied | Not implied | Proposed; `ProjectMember` deferred | Not implied |
| Non-member | No | No | No | No | No | No | No | No |

### 10.4 Shared-paper scenario

Alice, Bob, and Carol study the same Paper on three paths.

- The Paper exists once as `Paper` / `WorkspacePaper` / `LibraryResource`.
- Each researcher has a path membership and a stable color.
- All three paths are visible to Journey members under `PD-02`.
- Alice's `PERSONAL` annotation is visible only to Alice.
- A `WORKSPACE` annotation is visible to members who can read the Paper.
- A task referencing the Paper is workspace-readable under the current task rule; its personal discussion, if any, follows D-02.
- If Carol's path references a Paper that Alice cannot access through the Library, Alice sees Carol's path but not the Paper's title or content. The inspector shows an unavailable state.
- A count of participants includes only participants Alice may see.

### 10.5 Management scope scenario

A manager opens the Task Manager.

- The manager sees open tasks within the approved management scope.
- The manager can perform only the actions permitted by `PD-06` and the approved scope.
- The manager cannot open a personal annotation merely because it is attached to a managed task.
- A researcher opening the same task may see the task but not the manager's private notes or another member's personal content.
- A bulk action is authorized per row, not just at the page level.

### 10.6 Project Lead scenario

A Workspace MEMBER leads Project A and is a regular contributor in Project B.

- The user's Workspace role remains `member` in both Projects.
- In Project A, the user is shown as Project Lead and can coordinate and monitor
  progress under normal member read rules.
- In Project B, the user has no special responsibility.
- The user may create their own Tasks and transition Tasks assigned to them, as
  before.
- The user cannot assign Tasks, edit another member's Task, archive/delete the
  Project, read another member's personal content, or bypass an archived Project
  or Workspace restriction merely because they lead Project A.
- An OWNER/ADMIN can reassign or remove the leadership. The user cannot
  self-assign or reassign leadership.
- Removing the lead does not delete Project A, its Tasks, or its history.

---

## 11. Data model implications

### 11.1 No schema change in WF-0

This register creates no table, column, enum, index, migration, API, or UI. It records implications for future decisions.

### 11.2 Reuse map

| Need | Canonical model | Decision |
|---|---|---|
| Paper identity | `Paper` | Reuse. |
| Workspace paper association | `WorkspacePaper` | Reuse. |
| Library catalog/access | `LibraryResource` | Reuse. |
| Task | `ResearchTask` | Reuse. |
| Assignment | `TaskAssignment` | Reuse; single active. |
| Dependency | `TaskDependency` | Reuse; task graph. |
| Deliverable | `TaskDeliverable` | Reuse; kinds may be extended later. |
| Project | `Project` | Reuse; flat; no membership. |
| Report | `ReadingReport` | Reuse. |
| Finding | `ResearchFinding` | Reuse. |
| Discussion | `Discussion` | Reuse. |
| Annotation | `Annotation` | Reuse; evidence. |
| Topic | `Topic` | Reuse; knowledge hierarchy. |
| Activity | `Activity` | Reuse; shared feed. |
| Audit | `AuditEvent` | Reuse; security events. |

### 11.3 Proposed new models and gates

| Proposed model/purpose | Status | Gate | Notes |
|---|---|---|---|
| `JourneyPath` (owner, name, colorKey, status, optional scope) | `PROPOSED` | `WV-02`/`WV-03`; `UQ-01`/`UQ-07`/`UQ-08` | No schema now. |
| `JourneyNode` (shared canonical projection) | `PROPOSED` | `WV-03`; `INT-03`; `UQ-08` | Unique per Workspace + entity type + entity ID if adopted. |
| `JourneyPathNode` (path membership, role, journey status, order) | `PROPOSED` | `WV-02`; `UQ-08` | Separates participation from canonical content. |
| `JourneyStep` (directed path edge) | `PROPOSED` | `WV-08`; `UQ-08`/`UQ-18` | Not a knowledge relation or task dependency. |
| `ResearchQuestion` | `PROPOSED` | `WV-05`; `INT-04` | First-class question; not a Topic or Task. |
| `KnowledgeRelation` | `PROPOSED` | `WV-08`/`WV-12`; `ADR-016` | Typed edge + read-time projection; no generic node store. |
| `TimeEntry` | `PROPOSED`/`BLOCKED` | UD1–UD13; privacy review | Native time; no activity-derived time. |
| `TaskExternalReference` | `PROPOSED` | `WV-07`; `INT-07` | URLs/IDs only; no credentials. |
| Task-project association | `APPROVED` | `PD-PM-01` | One nullable `ResearchTask.projectId`; no duplicate `ProjectTask` model. Not implemented. |
| Project Lead reference | `APPROVED` | `PD-PM-07`–`PD-PM-10` | Optional `Project.leadMembershipId` + `leadNameSnapshot`; same-Workspace guard; no `ProjectMember`. Not implemented. |
| `TaskManager` principal | `PROPOSED`/`BLOCKED` | L1b | Distinct from the Task Manager interface. |
| `ProjectMember` / project manager role | `DEFERRED` | `ADR-005`; `UQ-14` | Not approved. |

### 11.4 Known data gaps

| Gap | Impact | Current handling |
|---|---|---|
| No task-project link | Project Manager cannot authoritatively compose tasks under a project. | `APPROVED` by `PD-PM-01`; not implemented. |
| No `TaskManager` principal | L1b `TASK_PARTICIPANTS` cannot be implemented; the term collides with the UI. | `BLOCKED`; do not conflate. |
| No project membership | Project access is workspace-wide; no restricted project. | `DEFERRED`; `ADR-005`. |
| No Project Lead field | Projects have no responsible lead identity. | `APPROVED` by `PD-PM-07`–`PD-PM-10`; not implemented. |
| No journey layer | No shared paths, nodes, or trajectory. | `PROPOSED`; central investment. |
| No path visibility field | Sharing semantics are not enforceable in schema yet. | `PROPOSED`; `UQ-07`. |
| No `ResearchQuestion` | Questions are encoded as topics/tasks or free text. | `PROPOSED`; `WV-05`. |
| No `KnowledgeRelation` | Cross-entity semantic graph is not possible. | `PROPOSED`; `WV-12`. |
| No `TimeEntry` | Time analytics and inspector time are impossible. | `BLOCKED`; UD1–UD13. |
| Library paper-only | Non-paper resources cannot be first-class nodes. | `BLOCKED`; Library L2. |
| No detail routes | Inspector "open full page" has no destination for tasks/reports/findings/projects. | `PROPOSED`; `WF-3`. |

---

## 12. UX implications

### 12.1 Three distinct surfaces

| Surface | Primary question | Default mode | Relationship view |
|---|---|---|---|
| Research Journey | Where are we, how did we get here, and what next? | Interactive canvas with path rail and inspector | Explicit journey steps; optional overlays. |
| Task Manager | What work is open, who owns it, and what blocks it? | Structured table | Task dependency graph; assignment/status context. |
| Project Manager | What projects are open, what do they contain, and how are they related? | Structured table | Project-resource graph; task graph when a canonical relation exists. |

The three surfaces share canonical entities and object headers, but they do not share a single visual grammar for all relationships. Path color, task dependency, project filing, and knowledge relation are different encodings.

### 12.2 Table versus graph

- The Journey is not a table-first management screen; it is a research canvas with an accessible Outline/Table fallback.
- The Task Manager and Project Manager are table-first; their graph is secondary and bounded.
- A "giant undifferentiated table" is still an anti-pattern. The management table must have purpose, hierarchy, filters, grouping, and detail.
- A "default graph of everything" is also an anti-pattern. The management graph starts from a focus and expands.

### 12.3 Manager and researcher views

- A manager view exposes management actions within the approved scope.
- A researcher view exposes inspection and relevant work, without implying management authority.
- Neither view exposes personal content by role.
- The interface explains why an action is unavailable rather than silently failing.

### 12.4 States and accessibility

Every new surface must design:

- empty, loading, partial-error, no-access, archived, and long-running states;
- one `<h1>`, landmarks, skip link, and accessible names;
- keyboard navigation for tables, canvas, inspector, and graph;
- a list/table fallback for every canvas;
- contrast, target sizes, reduced motion, and CJK/i18n;
- responsive behavior at 390, 640, 768, 1024, 1280, and 1440 px.

### 12.5 What is not approved

- The final screen inventory and route map.
- The graph library.
- The table columns and bulk actions.
- The path palette and color limit.
- The inspector section set.
- The mobile behavior.
- Any production UI implementation.

### 12.6 Project Lead terminology

- **Project Manager** is the product surface and implementation contract. It is
  not a person and not a Workspace role.
- **Project Lead** is the optional assigned person responsible for coordinating
  and monitoring one Project.
- **Workspace Role** is `OWNER`, `ADMIN`, or `MEMBER` and remains the
  authorization model.
- **Task Creator** and **Task Assignee** remain Task-level identities and
  permissions.
- **Project Owner** is not used as a synonym for Project Lead in V1. "Owner"
  remains reserved for the Workspace OWNER role and canonical resource
  ownership.
- The UI must not label a Project Lead as "Project Owner" or imply that the lead
  has OWNER/ADMIN authority.

---

## 13. Unresolved questions

These questions block or shape implementation. They are not implicitly answered by the twelve WF-0 decisions or the ten Project Manager/Project Leadership decisions, except where §13.1 records an explicit resolution.

| ID | Question | Affects | Why unresolved | Options / recommendation | Status |
|---|---|---|---|---|---|
| `UQ-01` | Is a Journey the whole Workspace, a project/topic scope, or a separate container with its own membership? | `PD-02`, `PD-09`, `PD-10` | `PD-02` says "members of a Journey" but does not define membership; vision says one shared graph per Workspace. | Recommended v1: one Workspace-scoped Journey environment; active Workspace members are Journey members. Multiple Journeys need a membership model. | `BLOCKED` |
| `UQ-02` | Who is a "manager," and what is their management scope? | `PD-05`, `PD-06`, `PD-07` | No manager role exists; current permissions are role/task-specific; L1b Task Manager is a different concept. | Recommended v1: reuse existing roles + creator/assignee; no new role. Project manager remains OWNER/ADMIN until `ProjectMember` is approved. | `RESOLVED` — `PD-PM-02`; see §13.1 |
| `UQ-03` | Does "relevant" mean a default filter or an access restriction? | `PD-07` | Current tasks/projects are workspace-readable; a restriction would be a new visibility model. | Recommended: default filter; broader authorized list remains reachable. Restriction requires a separate decision. | `BLOCKED` |
| `UQ-04` | Is there a canonical task-project association, and what shape? | `PD-05`, `PD-08`, Project Manager | No task `projectId`; `DATA_MODEL.md` says future work; Project only groups papers. | Recommended: additive canonical association, not a duplicate task/project model. | `RESOLVED` — `PD-PM-01`; see §13.1 |
| `UQ-05` | Is Project Manager a top-level destination, a section under Work/Projects, or a project-scoped home? | `PD-05`, `PD-08`, IA | UX rejects a project silo; the product decision requires a structured interface. | Recommended: surface within Work/Projects or project scope; not a seventh silo. | `RESOLVED` for routes — `PD-PM-03`; broader IA remains `PROPOSED`; see §13.1 |
| `UQ-06` | How do we name the Task Manager UI without colliding with the L1b Task Manager principal? | `PD-05`, `PD-06` | Same term, two meanings. | Recommended: "Task Management" for the interface; reserve "Task Manager" for the principal. | `PROPOSED` |
| `UQ-07` | May a member keep a private/personal path, and what does path visibility mean then? | `PD-02`, `PD-03` | `PD-02` confirms shared paths; UX leaves default path visibility open; D-02 covers content, not trajectory. | Recommended: shared by default within the Journey; private path mode is a separate opt-in decision. | `DEFERRED` |
| `UQ-08` | Is `JourneyNode` a stored projection, a read-time projection, or direct typed path references? | `PD-04`, `PD-10`, `PD-11` | Vision and UX assume a projection; integration `INT-03` says it is open. | Recommended: a thin projection with unique `(workspaceId, entityType, entityId)` and service-level integrity; no generic node store. | `PROPOSED` |
| `UQ-09` | Which canonical edges feed the Project Manager graph? | `PD-08` | Project groups papers/resources, but has no task link and no cross-entity graph. | Recommended: project-paper/resource edges now; task edges only after `UQ-04`. | `PROPOSED` |
| `UQ-10` | What counts as an "open" Task and an "open" Project? | `PD-06`, `PD-07` | Task statuses are TODO/IN_PROGRESS/BLOCKED/DONE/CANCELLED; Project has `archived`, not open/closed. | Recommended: open Task = TODO/IN_PROGRESS/BLOCKED and not archived; open Project = `archived = false`. | `PROPOSED` |
| `UQ-11` | What is the path color limit and assignment policy? | `PD-03` | `PD-03` confirms color-coded paths, not the palette. | Recommended: eight accessible colors, deterministic assignment, "Other paths" aggregate. | `PROPOSED` |
| `UQ-12` | Is the Workstation the default post-login destination? | `PD-01` | Identity is confirmed; default route is not. | `WV-01`; product-owner approval required. | `PROPOSED` |
| `UQ-13` | Which graph library/canvas technology is used? | `PD-08`, Journey | UX says prototype before choosing; no dependency should be added now. | Prototype with existing React/SVG or a lightweight approach; no product dependency until proven. | `DEFERRED` |
| `UQ-14` | Is a project manager/`ProjectMember` model needed? | `PD-06`, Project Manager | `ADR-005` defers it; project access is workspace membership. | Keep workspace-wide access; no `ProjectMember` until a restricted-project need is approved. | `DEFERRED` |
| `UQ-15` | Which actions may a researcher perform directly from the Journey? | `PD-09` | "Perform work" is confirmed, but the action set is not. | Recommended: create/open task, question, finding, report, annotation, deliverable; transition only where permitted. | `PROPOSED` |
| `UQ-16` | How are participant counts and shared-node participants filtered? | `PD-02`, `PD-04` | A visible path can reference hidden content; counts could leak. | Count only visible participants; omit inaccessible resources entirely. | `PROPOSED` |
| `UQ-17` | How and when do legacy page routes migrate to `/w/[workspaceId]/...`? | `PD-01`, all surfaces | `WV-13` proposes phased migration; current pages use session default. | New routes first; redirects only after stability; no all-at-once migration. | `PROPOSED` |
| `UQ-18` | Is TaskDependency shown on the Journey as an overlay, and how is it labeled? | `PD-10` | Trajectory and dependency must be distinct; overlay design is open. | Optional overlay, visually distinct, never the sole journey edge. | `PROPOSED` |
| `UQ-19` | Does the roadmap's full WF-0 decision gate need to close before any implementation? | `PD-01`–`PD-12`, roadmap | The roadmap requires all `WV`/`INT`/`UX` decisions; this register closes only the 12. | Resolve the decisions needed for the next phase; record the rest as deferred. Do not claim full WF-0 closure. | `BLOCKED` |
| `UQ-20` | What does "advance their research" mean operationally in the Journey? | `PD-09` | The phrase is directional, not a workflow specification. | Define a small action set: add resource, record question, plan work, record result, change path status, link evidence. | `PROPOSED` |
| `UQ-21` | Is one Workspace Journey graph compatible with multiple researcher paths and multiple projects? | `PD-02`, `PD-10` | Vision says one shared graph per Workspace; UX allows multiple paths per user; project scope is a filter. | Recommended: one Workspace journey graph; paths and projects are lenses/scopes, not separate graphs. | `PROPOSED` |
| `UQ-22` | Does a Project Lead receive additional Task assignment or management authority? | `PD-PM-08`, `PD-PM-09` | The responsibility could be mistaken for a permission bundle. | `PD-PM-08`/`PD-PM-09`: no. Existing `canAssignTasks`, `canEditResearchTask`, and transition predicates remain authoritative. Coordination is a responsibility, not a permission grant. | `RESOLVED` |
| `UQ-23` | How is the Project Lead represented when the member is disabled or deleted? | `PD-PM-10`, `D-11` | A live membership reference can become unusable after departure. | New assignments require an ACTIVE member. Disable/delete clears the live reference through the membership guard while retaining the immutable `leadNameSnapshot`; Activity preserves assignment history. | `RESOLVED` (implementation rule) |
| `UQ-24` | Can an archived Project's lead be assigned, reassigned, or removed? | `PD-PM-04`, `PD-PM-10` | Archive must preserve history but also prevent new work. | No new assignment, reassignment, or removal while archived. Keep the reference or historical snapshot; restore re-enables OWNER/ADMIN assignment. | `RESOLVED` |

### 13.1 Resolution of previously blocked Project Manager questions

The following resolutions are effective as of 2026-12-07 and 2026-12-08 and are recorded in §5A and §5B. The original question text and recommendations remain above for history.

| Question | Resolution | Authority | Residual note |
|---|---|---|---|
| `UQ-02` manager and scope | Existing Workspace roles: any active member reads Projects; OWNER/ADMIN manage Projects; task creator/OWNER/ADMIN move Tasks. No ProjectMember, no new role. | `PD-PM-02` | The L1b Task Manager principal remains a separate unimplemented concept. |
| `UQ-04` task-project association | One nullable `ResearchTask.projectId`; zero-or-one Project; composite Workspace FK; no duplicate `ProjectTask`. | `PD-PM-01` | Schema change approved; not implemented. |
| `UQ-05` Project Manager IA | Canonical routes `/w/[workspaceId]/projects` and `/w/[workspaceId]/projects/[projectId]`. | `PD-PM-03` | The broader six-destination IA and navigation placement remain `PROPOSED`. |
| `UQ-06` Task Manager naming | Not resolved by the six Project Manager decisions. | — | UI copy question, not a Project Manager technical blocker. |
| `UQ-10` definition of "open" | Not a new product approval. V1 uses `archived = false` for an open Project and the existing `RESEARCH_TASK_ACTIVE_STATUSES` (`TODO`, `IN_PROGRESS`, `BLOCKED`) for active work. | Existing canonical semantics | Implementation convention; no persisted project progress. |
| `UQ-14` ProjectMember | Remains `DEFERRED`; `PD-PM-02` explicitly excludes ProjectMember and project roles in V1. | `ADR-005`, `PD-PM-02` | No change. |
| `UQ-22` lead permissions | Project Lead grants no additional Task assignment or management authority. | `PD-PM-08`, `PD-PM-09` | Documented V1 coordination limitation. |
| `UQ-23` departed lead | New assignments require an ACTIVE member; disable/delete clears the live reference and retains the name snapshot. | `PD-PM-10`, `D-11` | Implementation rule; no ProjectMember. |
| `UQ-24` archived lead | No assign/reassign/remove while archived; retain history. | `PD-PM-04`, `PD-PM-10` | Restore re-enables OWNER/ADMIN assignment. |

The following previously open items remain unresolved and are **not** required for Project Manager V1: `UQ-01`, `UQ-03`, `UQ-06`, `UQ-07`, `UQ-08`, `UQ-09`, `UQ-11`–`UQ-13`, `UQ-15`–`UQ-21`. `UQ-22`–`UQ-24` are resolved above. They must not be treated as approved by implication.

---

## 14. WF-0 completion criteria

### 14.1 This consolidation deliverable

This document is complete for the consolidation task when:

- [x] All twelve supplied product decisions are recorded with the required fields.
- [x] The six Project Manager decisions and four Project Leadership decisions are recorded with explicit statuses and boundaries.
- [x] Each decision has an explicit status from the approved vocabulary.
- [x] Confirmed decisions are separated from architectural constraints, recommendations, and unresolved questions.
- [x] No architectural recommendation is marked `APPROVED` without product-owner authorization.
- [x] Path visibility is explicitly separated from resource access.
- [x] Contradictions between the four documents are recorded.
- [x] The data model, authorization, and UX implications are stated for every decision.
- [x] Unresolved questions and blockers are listed.
- [x] No source code, schema, migration, API, or UI file is modified.

### 14.2 Roadmap WF-0 gate

The roadmap's broader WF-0 gate is **not** satisfied by this document. The roadmap expects explicit statuses for the inherited `WV`/`INT`/`UX` decisions needed by WF-1–WF-3, plus shell/routes/primitives work. This register closes the twelve supplied decisions and records the remaining items in §8, §9, and §13. `C-01`, `C-02`, and `UQ-19` record the gap.

### 14.3 Pre-implementation gate

No implementation should start from this register until:

1. the Product Owner approves or rejects the `PROPOSED` items needed for the next phase;
2. `UQ-01`, `UQ-02`, `UQ-03`, `UQ-04`, `UQ-05`, and `UQ-06` are closed for the management/journey slice;
3. the journey model shape (`UQ-08`) and path visibility (`UQ-07`) are decided;
4. the schema/API/UI work receives its own scoped authorization and tests.

---

## 15. Verification log

### 15.1 Baseline preservation

- The repository is `/home/mehd/Researcher_Lab/paper-viewer`.
- Branch: `feat/t3-3-chunk-persistence`; HEAD: `5b4416bc46972828f3e1cbf204572734ed4a7b39`.
- At inspection, `docs/product/` was untracked, and `docs/architecture/T3-4A-SCOPE-AND-READINESS-REPORT.md` was untracked.
- These files were read but not modified.
- This register is a new file under `docs/architecture/`.

### 15.2 Documentation consistency checks

Checks performed after writing this document:

- Required fields present for all twelve WF-0 decisions and all ten Project Manager/Leadership decisions.
- Unique `PD-01`–`PD-12` and `PD-PM-01`–`PD-PM-10` identifiers.
- Status values restricted to `APPROVED`, `PROPOSED`, `DEFERRED`, and `BLOCKED`.
- No `APPROVED` label applied to an `AR` recommendation.
- Contradiction records reference source sections.
- Authorization invariant appears in the executive rules, `PD-02`, `PD-04`, `PD-06`, `PD-10`, and §10.
- No source/schema/API/UI references were modified.

### 15.3 Git checks and results

- `git diff --check` exited `0` with no tracked whitespace errors.
- The new untracked document was checked with `git diff --no-index --check /dev/null docs/architecture/WF-0-PRODUCT-DECISION-REGISTER.md`. The command's expected diff exit was `1`; it reported no whitespace errors.
- `git status --short` shows only documentation entries: the pre-existing untracked `docs/product/` directory, the pre-existing untracked `docs/architecture/T3-4A-SCOPE-AND-READINESS-REPORT.md`, and the new register. No tracked file is modified.
- No commit or push is performed.

### 15.4 Consistency results

- 12 decision sections; all required fields present.
- 12 unique `PD-01`–`PD-12` identifiers in sequence.
- 17 contradiction rows (`C-01`–`C-17`).
- 22 recommendation rows (`AR-01`–`AR-22`), with 0 marked `APPROVED`.
- 24 unresolved-question rows (`UQ-01`–`UQ-24`); `UQ-22`–`UQ-24` record the Project Leadership limitations and are marked resolved. The source-precedence rule is stated in §1.4 rather than listed as an open question.
- Status vocabulary restricted to `APPROVED`, `PROPOSED`, `DEFERRED`, and `BLOCKED`.
- All Markdown tables passed pipe-count consistency checks.
- The critical authorization rule is present.

### 15.5 Change report

| Path | Change |
|---|---|
| `docs/architecture/WF-0-PRODUCT-DECISION-REGISTER.md` | Created. |

No application source code, Prisma schema, migration, API route, or UI component was modified.

### 15.6 Project Manager amendment (2026-12-07)

| Path | Change |
|---|---|
| `docs/architecture/WF-0-PRODUCT-DECISION-REGISTER.md` | Amended: §5A records `PD-PM-01`–`PD-PM-06`; §6, §7, §8, §9, §11, §13, and §17 updated with explicit resolution pointers. |
| `docs/architecture/WORKSTATION-AUTONOMOUS-IMPLEMENTATION-PLAN.md` | Sequencing and blocker status reconciled. |
| `docs/architecture/PROJECT-MANAGER-READINESS-AND-ARCHITECTURE-ASSESSMENT.md` | Verdict and decision matrix updated to `READY`. |
| `docs/architecture/PROJECT-MANAGER-V1-IMPLEMENTATION-SCOPE.md` | Created as the V1 implementation contract. |
| `docs/architecture/DEVELOPMENT_ROADMAP.md` | Sequencing note amended; T3-4a scope preserved. |
| `docs/architecture/IMPLEMENTATION_PLAN.md` | Target sequence amended; T3-4a scope preserved. |
| `docs/architecture/T3-4A-SCOPE-AND-READINESS-REPORT.md` | Sequencing references amended only; technical scope unchanged. |

No application source code, Prisma schema, migration, API route, test, or UI component was modified in the amendment. No implementation is authorized by the amendment.

### 15.7 Project Leadership amendment (2026-12-08)

| Path | Change |
|---|---|
| `docs/architecture/WF-0-PRODUCT-DECISION-REGISTER.md` | Amended: §5B records `PD-PM-07`–`PD-PM-10`; §5A.0, §6, §7, §9, §10, §11, §12, §13, and §17 updated with leadership boundaries. |
| `docs/architecture/PROJECT-MANAGER-V1-IMPLEMENTATION-SCOPE.md` | Extended with the Project Lead schema, API, activity, lifecycle, authorization, and acceptance contract. |
| `docs/architecture/PROJECT-MANAGER-READINESS-AND-ARCHITECTURE-ASSESSMENT.md` | Reassessed with the four leadership decisions; readiness remains `READY`, implementation remains pending. |
| `docs/architecture/WORKSTATION-AUTONOMOUS-IMPLEMENTATION-PLAN.md` | Cross-reference added only; no sequencing or dependency change. |

No application source code, Prisma schema, migration, API route, test, or UI component was modified. No implementation is authorized by the amendment.

> **Implementation record (2026-12-08).** A separate implementation mission later
> delivered the approved Project Manager V1 contract (schema, migration,
> services, APIs, UI and tests). Its evidence is recorded in
> `PROJECT-MANAGER-V1-IMPLEMENTATION-SCOPE.md` §17. This register still records
> product decisions, not implementation acceptance; independent acceptance is a
> separate mission.

---

## 16. Traceability matrix

| Decision | Primary source sections | Supporting source |
|---|---|---|
| `PD-01` | Vision §1, §2, §6, §10; UX §1–§2; integration §3, §5; roadmap §3 | P0 §0V; `app-shell.tsx`; workspace-context |
| `PD-02` | Vision §8, `WV-02`, `WV-11`; UX §7; integration §4.1, §9.2; roadmap WF-2 | D-02; `visibility.ts`; `UX-D1`/`INT-01` |
| `PD-03` | Vision §5.4, §8.4, `WV-04`; UX §7.2, §15.4; integration §5.2; roadmap WF-2 | `UX-D10`; visual system |
| `PD-04` | Vision §8; UX §7; integration §4.2, §5.3; roadmap WF-2 | `Paper`, `WorkspacePaper`, `LibraryResource` |
| `PD-05` | Vision §5.1; UX §2.1, §9.7, §9.18; integration §4.6, §4.7; roadmap WF-4 | `ResearchTaskPanel`, `ProjectManager`; `ADR-004`/`ADR-005` |
| `PD-06` | Vision §4.9; UX §9.7, §9.18; integration §9.3; roadmap WF-4 | `permissions.ts`; D-05b; L1b Task Manager |
| `PD-07` | Vision §4.1; UX §9.2, §9.7; integration §4.7; roadmap WF-1 | `canReadResearchTasks`, `canViewProjects` |
| `PD-08` | UX §1.4, §6.5, §9.7, §9.18; integration §4.7, `G2`; roadmap WF-4 | `TaskDependency`; UX audit §12.5 |
| `PD-09` | Vision §6; UX §5; integration §5.1; roadmap WF-2 | Integration `G1`; journey gap |
| `PD-10` | Vision §9.6; UX §6.2; integration §4.11; roadmap WF-2 | `TaskDependency`; `WV-08`; `INT-12` |
| `PD-11` | Vision §5.6; UX §2.4; integration §10; roadmap §16 | `DATA_MODEL.md`; integration must-not-duplicate table |
| `PD-12` | Vision §9.6; UX §9.13; integration §4.11; roadmap WF-7 | P0 §0V.12; `ADR-016`/`ADR-017`; `FindingRelation` |
| `PD-PM-07` | Project Leadership decision package; `PD-PM-02`; `ADR-004`/`ADR-005` | `Project`; `WorkspaceMembership`; `PD-11` |
| `PD-PM-08` | Project Leadership decision package; `PD-PM-02`; `PD-06` | `permissions.ts`; `canManageProjects`; `canAssignTasks`; `canEditResearchTask` |
| `PD-PM-09` | Project Leadership decision package; `PD-PM-04`; `PD-PM-07` | `ResearchTask`; derived progress; existing Task predicates |
| `PD-PM-10` | Project Leadership decision package; `PD-PM-04`; `PD-PM-05` | D-11 attribution; D-20 archive; `WorkspaceMembership`; Project lifecycle |

---

## 17. Approval and next steps

### 17.1 What the Product Owner has approved

The twelve decisions in §5 are approved for the scope stated in each "Confirmed" clause. The six Project Manager decisions `PD-PM-01`–`PD-PM-06` in §5A are approved for the scope stated in each decision boundary. The four Project Leadership decisions `PD-PM-07`–`PD-PM-10` in §5B are approved for the scope stated in each decision boundary. That approval covers product behavior and the Project Manager V1 contract, not implementation.

### 17.2 What still needs a decision

The Product Owner must explicitly approve, reject, or defer the remaining `PROPOSED` items in §8 and the unresolved questions in §13. The highest-priority Product Manager items (`UQ-02`, `UQ-04`, `UQ-05`) are resolved by §5A and §13.1; the leadership items (`UQ-22`–`UQ-24`) are resolved by §5B and §13.1. The remaining items are not Project Manager V1 blockers, except where a later feature explicitly depends on them:

1. `UQ-01` — Journey membership and multiplicity.
2. `UQ-03` — relevance as filter versus access restriction.
3. `UQ-06` — Task Manager UI naming versus the L1b principal (UI copy; non-blocking).
4. `UQ-07` — private/personal path mode.
5. `UQ-08` — journey projection shape.
6. `UQ-10` — formal definition of "open" (V1 uses existing canonical statuses).
7. `UQ-13` — graph library.
8. `UQ-14` — `ProjectMember` (remains deferred; excluded from V1).

### 17.3 What must not happen

- Do not implement schema, migrations, APIs, or UI from this register.
- Do not add a second Task, Project, Paper, Document, Report, Finding, Deliverable, or Time model.
- Do not treat a visible Journey path as resource access.
- Do not invent a Manager role, `ProjectMember`, or a duplicate `ProjectTask` model.
- Do not add `ProjectMember`, project roles, Project Journey nodes, direct report/finding project FKs, or project time fields in Project Manager V1.
- Do not treat Project Lead as a Workspace role or a permission bundle.
- Do not grant a Project Lead implicit Task assignment/edit rights, private-resource access, tenant bypass, archived-restriction bypass, or destructive authority.
- Do not claim Project Lead is implemented.
- Do not claim T3-4a is deleted or that its scope changed.
- Do not claim the roadmap's full WF-0 gate is complete.
- Do not commit or push as part of this documentation task unless the documentation-only verification in the mission succeeds.

---

*End of register.*
