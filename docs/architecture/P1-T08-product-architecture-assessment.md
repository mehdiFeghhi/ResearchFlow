# P1-T08 — ResearchFlow Product Architecture Assessment

> **Status:** Read-only assessment. No application source, schema, migration, configuration, or deployment file was modified. The original assessment created this report. **v2 update:** §11.7/§11.8/§13/§14 and the new §18 addendum were later added in place to record the PROPOSED Knowledge Graph / Workspace Intelligence product-vision update; the §1–§17 snapshot is preserved as history and the P0 v4 contract governs where they differ (§17, §18). No decision was promoted to `APPROVED`.
>
> **Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
> **Branch / HEAD assessed:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`
> **Date:** 2026-11-22 (original assessment); v2 vision addendum 2026-11-22

---

## 1. Executive Summary

ResearchFlow today is a **single-workspace, all-content-shared collaborative PDF reading group**, not yet a multi-workspace Research Collaboration & Knowledge Management Platform. It has a solid, security-conscious foundation — a Postgres/Prisma monorepo, role-based workspace membership, an in-app PDF reader with anchored annotations and threaded comments, per-user reading state, a durable machine-task queue, and careful credential/SSRF handling from P1-T03–P1-T07. Those are real, verified assets.

The gap to the product vision is structural rather than cosmetic. Four of the five pillars are missing or only partially present:

| Pillar | Status | One-line verdict |
|---|---|---|
| Workspace & Membership | **PARTIAL** | Data model and invitations exist, but the entire application assumes **one workspace per user** and offers no workspace creation, switching, removal, or role change. |
| Visual Knowledge & File Management (Tree / Graph) | **MISSING** | No hierarchy, no collections, no relation model, no tree/graph UI, no graph library. "Topics" are flat LLM-generated string tags. |
| Collaborative Research Workspace | **PARTIAL** | Papers, annotations, comments and attribution work well, but **every contribution is workspace-visible by design**; there is no personal/shared ownership, no notes/findings, and contribution history is not emitted. |
| Research Task Management (human) | **MISSING** | `BackgroundTask` is a machine execution queue with a worker and state machine; it cannot safely represent human assignments. A separate domain is required. |
| Knowledge Graph | **MISSING** | No edge/relation entity, no traversal, no graph queries. The relational DB is a suitable foundation; no graph database is warranted. |

**The single most important finding:** the authentication layer resolves a user to exactly one workspace via `findFirst` and the session carries only `userId` (`apps/web/lib/auth.ts:19-22`, `apps/web/lib/session.ts:7-9`). Every API and page is scoped to `user.workspaceId`. Multi-workspace support therefore requires a cross-cutting change to identity/context resolution **before** any new pillar can be built on top; this is both the first roadmap dependency and the highest-risk migration.

**Recommended sequence adjustment:** keep Workspace & Membership first (expanded to include the multi-workspace context refactor), then the knowledge hierarchy, then run **Collaborative Paper Workspace and Research Task Management in parallel** (both depend only on workspace foundation, not on each other), then Knowledge Graph (needs established entities to relate), then AI assistance (primitives already exist but retrieval depends on the knowledge model). See §11.

**Report placement note (updated):** at the time of the original assessment the repository had no `docs/` directory and `.gitignore` ignored `docs/`, so this report was intentionally untracked. **A later explicit instruction consolidated all Markdown documentation under `paper-viewer/docs/`** (architecture/product docs in `docs/architecture/`, repo-level docs at the `docs/` root, `README.md` retained at the repository root) and removed the `docs/` entry from `.gitignore`. This report now lives at `docs/architecture/P1-T08-product-architecture-assessment.md` and is **no longer ignored**; links in this document were updated for the new locations. No content of the original assessment was rewritten by that move.

---

## 2. Current Architecture Overview

### 2.1 Monorepo layout

pnpm workspace with `apps/*` and `packages/*` (`pnpm-workspace.yaml:1-3`, `package.json:1-37`):

| Unit | Role | Evidence |
|---|---|---|
| `apps/web` | Next.js 15 App Router application (UI + API routes + server-side services) | `apps/web/package.json:1-41` |
| `packages/core` | Pure shared policy/validation logic (permissions, labels, paper status, upload validation, LLM config helpers) | `packages/core/src/permissions.ts`, `packages/core/src/labels.ts`, `packages/core/src/upload-validation.ts` |
| `packages/db` | Prisma schema, migrations, seed, key-migration/rotation scripts | `packages/db/prisma/schema.prisma`, `packages/db/prisma/migrations/` |
| `packages/storage` | S3/MinIO PDF object storage abstraction | `packages/storage/src/object-storage.ts`, `packages/storage/src/pdf-storage.ts` |

There is no backend service separate from the Next.js app: API routes call Prisma and shared libraries directly. Background work runs in a separate Node process driven by `scripts/task-worker.ts` (`package.json:16`).

### 2.2 Technology and conventions

- React 19, Next.js 15 App Router, Tailwind, next-intl (zh/en), Zod validation, Vitest, Playwright (`apps/web/package.json:12-40`).
- **Server components query Prisma directly**; client components handle PDF rendering, annotation UI, and forms. Example: the library page runs a `prisma.workspacePaper.findMany` with `workspaceId: user.workspaceId` directly in the page (`apps/web/app/(dashboard)/library/page.tsx:50-93`).
- No global client state library, no data-fetching cache (SWR/React Query), and **no graph/tree visualization dependency** (`apps/web/package.json:12-29`).
- Authorization is a small set of pure role predicates in `packages/core/src/permissions.ts:1-44`, applied per route (`canManageWorkspaceSettings`, `canDeleteAnnotation`, `canModifyComment`, `canRemovePaper`).
- Security conventions established in P1-T03–P1-T07: centralized SSRF-safe outbound fetch (`apps/web/lib/safe-fetch-url.ts:1-19`), AES-256-GCM envelope encryption with destination binding (`packages/db/prisma/schema.prisma:325-341`, `559-574`), sanitized activity metadata (`apps/web/lib/background/activities.ts:1-44`), and explicit credential round-trip semantics (`apps/web/app/api/settings/llm/route.ts`).

### 2.3 Current architecture diagram

```mermaid
flowchart TB
  Browser["Browser / Next.js App Router"]
  Pages["Server Components<br/>(library, paper, today, settings)"]
  Client["Client Components<br/>(PDF reader, annotations, chat)"]
  API["API Routes<br/>(Zod validation + role checks)"]
  Auth["lib/auth.ts<br/>getCurrentUser() → single workspaceId"]
  Core["packages/core<br/>permissions, labels, validation"]
  Domain["lib services<br/>papers, topics, LLM, digest, embedding"]
  Worker["scripts/task-worker.ts<br/>in-process worker"]
  Prisma["Prisma Client / packages/db"]
  PG[("PostgreSQL<br/>28 models")]
  Blob[("Vercel Blob / S3-MinIO<br/>pinned PDF bytes")]
  Provider["External LLM / embedding / arXiv / Feishu"]

  Browser --> Pages --> API
  Browser --> Client --> API
  Pages --> Prisma
  Pages --> Auth
  API --> Auth
  API --> Core
  API --> Domain
  API --> Prisma
  Worker --> Domain
  Worker --> Prisma
  Auth --> Prisma
  Prisma --> PG
  Domain --> Blob
  API --> Blob
  Domain -->|safeFetchUrl| Provider
  Worker -->|safeFetchUrl| Provider
```

**Reading:** every request is channelled through `user.workspaceId`, which is derived from a single membership lookup. There is no domain layer between API routes and Prisma beyond miscellaneous `lib/` helpers, and no separate knowledge model at all.

### 2.4 What the current product actually is

`../../README.md:31-66` describes the product honestly: a self-hosted group reading tool built around a daily arXiv digest, a conference catalog, a shared library, shared PDF annotations, discussions, and AI chat. It explicitly states "**the workspace is the default and the individual is the exception**" (`../../README.md:45`) and "**Everything in a workspace is shared**" (`apps/web/lib/view-mode.ts:4-8`). The personal mode is documented as "a lens, not a permission" — nothing is hidden from the team. This is a deliberate, working design for a reading group, but it is in direct tension with the target vision's personal-vs-shared contribution model.

---

## 3. Product Pillar Assessment

### 3.1 Status matrix

| Pillar / capability | Classification | Principal evidence |
|---|---|---|
| Workspace & Membership — data model, roles, invitations | **EXISTING (within one workspace)** | `schema.prisma:105-146` (`Workspace`, `WorkspaceMembership`, `Invitation`, role enum, unique constraints) |
| Workspace & Membership — multi-workspace, create/switch/remove/role change | **MISSING** | `auth.ts:19-22`, `session.ts:7-9`, `bootstrap/route.ts:16-22,40-56`, no workspace API directory |
| Visual Knowledge — hierarchy (topics/projects/collections/tree) | **MISSING** | No hierarchy field on any content model; `lib/topics.ts:5-21` treats topics as flat string tags |
| Visual Knowledge — graph relations / Graph View | **MISSING** | No relation model in schema; no graph dependency in `apps/web/package.json` |
| File management (PDF upload/storage) | **PARTIAL** | `PaperFile` + object storage exist (`schema.prisma:364-377`, `papers/route.ts`), but bytes attach to the **global** `Paper`, with no per-workspace file tree or document type |
| Collaborative Research — shared reading, annotations, comments, attribution | **EXISTING** | `Annotation`, `Comment`, `ReadingStateRecord` with `authorId`/`userId` (`schema.prisma:394-475`); routes enforce workspace ownership (`annotations/route.ts:64-155`, `comments/route.ts:25-92`) |
| Collaborative Research — personal vs shared contributions | **NEEDS REFACTORING** | No visibility field on `Annotation`/`Comment`; "personal" is a cookie filter (`view-mode.ts:4-8`, `annotations/route.ts:88-97`) |
| Collaborative Research — notes, findings, summaries, reviews/approvals | **MISSING** | Only `PaperAnalysis` (AI intro, workspace-scoped) exists (`schema.prisma:177-193`); no human-authored note/finding/review entity |
| Collaborative Research — contribution history | **MISSING** | `ActivityType` declares paper/contribution events but no caller emits them (`lib/background/activities.ts:16-20`, `app/api/activities/route.ts:7-12`); `recordActivity` only used for tasks/embedding (grep: 3 call sites) |
| Research Task Management — machine execution | **EXISTING** | `BackgroundTask` + worker + state machine + idempotency (`schema.prisma:477-522`, `lib/background/*`, `app/api/tasks/*`) |
| Research Task Management — human assignments | **MISSING** | No assignee, due date, priority, dependency, deliverable, review, or approval fields anywhere in schema |
| Knowledge Graph — relational foundation | **EXISTING (foundation only)** | Postgres FKs, composite keys and indexes exist (`schema.prisma`, initial migration `20260616200844_phase_1_foundation/migration.sql`) |
| Knowledge Graph — explicit typed relations / traversal | **MISSING** | No `KnowledgeRelation`-like table, no query API, no graph UI |
| AI services (supporting) | **PARTIAL** | LLM config/chat/analysis and external embedding client exist; **vectors are deliberately not persisted** (`../EMBEDDING_ARCHITECTURE.md:97-107`) |
| Frontend graph/tree rendering at scale | **UNVERIFIED** | No graph library, no prototype, no benchmark; cannot conclude feasibility from the repository alone |
| Production cross-workspace implications of globally shared `Paper`/`PaperFile` bytes | **UNVERIFIED** | Code-level semantics are clear (`schema.prisma:148-175,364-377`, `file/route.ts:19-31`) but no production data/deployment was inspected |

Legend: **EXISTING** = implemented and suitable · **PARTIAL** = exists but needs extension · **MISSING** = not implemented · **NEEDS REFACTORING** = exists but structurally unsuitable · **UNVERIFIED** = insufficient evidence.

### 3.2 Pillar 1 — Workspace & Membership Management

**Current status: PARTIAL.** The relational vocabulary is largely present: `WorkspaceRole` (`owner/admin/member`), `Workspace`, `WorkspaceMembership` with `@@unique([workspaceId,userId])`, and `Invitation` with hashed single-use tokens and expiry (`schema.prisma:11-15,105-146`; initial migration lines 1-58, 135-148, 180-187). Role policy is centralized and tested (`packages/core/src/permissions.ts:1-44`).

What prevents an EXISTING rating is that **the application cannot operate with more than one workspace per user**:

1. `getCurrentUser()` calls `prisma.workspaceMembership.findFirst({ where: { userId } })` — no workspace selector, no `orderBy`, deterministic only by accident (`apps/web/lib/auth.ts:13-35`).
2. The signed session payload contains only `{ userId }` (`apps/web/lib/session.ts:7-9,41-49`). There is no active-workspace concept to switch.
3. `/bootstrap` refuses to run if any owner exists and creates exactly one `Workspace` named "Research Team" (`apps/web/app/api/bootstrap/route.ts:16-22,40-56`). There is **no workspace create endpoint** anywhere under `apps/web/app/api/` (verified by directory listing and grep for `workspace.create` — only cron code enumerates workspaces).
4. Invitation acceptance **always creates a new user** and redirects `?error=taken` when the email already exists (`apps/web/app/api/invitations/[token]/accept/route.ts:60-85`). An existing member cannot be invited into a second workspace.
5. The members page lists members and invites only; there is no role-change or member-removal API (`apps/web/app/(dashboard)/settings/members/page.tsx:42-55`; only `api/members/invitations/route.ts` exists).

**Reusable:** membership table, role enum, permission helpers, hashed-token invitation flow, workspace-scoped Prisma query pattern, i18n settings UI.

**Missing:** active-workspace context (session or route), workspace create/rename/delete/archive, multi-workspace invitation acceptance, member removal, role change, "leave workspace", workspace switcher UI.

**Required changes:**
- **DB:** mostly additive — add `Workspace.slug`/`status`, `WorkspaceInvitation` evolution (allow existing users, `invitedById`, revoked state), possibly `WorkspaceMemberStatus`. No schema change is required merely to store multiple memberships; the blocker is application logic.
- **API:** `GET/POST /api/workspaces`, `GET/PATCH/DELETE /api/workspaces/[id]`, `POST /api/workspaces/[id]/members`, `PATCH/DELETE /api/workspaces/[id]/members/[userId]`, invitation accept that handles existing users. **Every existing route must re-validate membership against the active workspace**, not `findFirst`.
- **Frontend:** workspace switcher in `AppShell` (`components/app-shell.tsx:9-18`), workspace settings, invite/join flows.

**Security implications:** this is the highest-risk work in the whole roadmap. Today, tenancy is enforced by `user.workspaceId` from `findFirst`; introducing a switchable context creates an IDOR risk if any route trusts a client-supplied workspace id without checking membership. Recommendation: resolve the active workspace **server-side** from a signed session claim plus a membership check on every request (central helper), never from a query parameter alone; see ADR-09.

**Risks:** partial migration leaves some routes on `findFirst` and others on explicit context — a silent cross-tenant read path. Treat as an atomic, repository-wide refactor with a test that enumerates all routes for the scoping pattern.

### 3.3 Pillar 2 — Visual Knowledge & File Management (Tree / Graph)

**Current status: MISSING.** There is no hierarchy and no relationship model to project into a graph:

- No content entity has a `parentId`, `path`, `order`, or `depth` field. The only self-referencing relation in the schema is `Comment.parentId` for discussion threads (`schema.prisma:439-460`), which is not knowledge organization.
- "Topics" are flat strings: `WorkspacePaper.tags String[]` (`schema.prisma:343-362`) and `ResearchPreferences.topics/keywords String[]` (`schema.prisma:269-287`), gathered and de-duplicated as a flat sorted array (`apps/web/lib/topics.ts:5-21`). No topic entity, no subtopics.
- `PaperDirection` looks like a topic relation but is a workspace-specific classification of tracked researchers' papers (`schema.prisma:238-252`), not a user-organized hierarchy.
- No `ResearchProject`, `ResearchCollection`, `Note`, or `Document` model exists. `PaperAnalysis` is an AI-generated intro, not a user note.
- No graph/tree visualization dependency exists in `apps/web/package.json:12-29`; a grep across components for `graph|tree|hierarch|folder|collection` returned only topic chip rendering and comment text.
- File handling is PDF-only and attached to the canonical global `Paper` (`PaperFile` at `schema.prisma:364-377`; `file/route.ts:19-31`), with no folder/document/collection concept and no per-workspace asset ownership.

**Reusable:** `Paper` + `WorkspacePaper` as the leaf "paper" node; `Label`/`WorkspacePaperLabel` as a flat faceted classification layer (`schema.prisma:379-392,425-433`); object storage; the library list page as a flat-view baseline.

**Recommended approach:** introduce a **single generic hierarchy node** (`KnowledgeNode`) with `workspaceId`, `parentId` (self-relation), `kind` (topic/collection/project/note/folder…), `title`, `ownerId`, `visibility`, and `position`, plus typed payload tables only where a kind needs structured fields. Tree View is then a recursive projection over `parentId`; Graph View is a projection over `KnowledgeRelation` edges (§3.6). This avoids duplicating the same paper/note/project entity in two views — a direct answer to the vision's "without duplicating the underlying knowledge entities" requirement.

**Security implications:** every node must carry `workspaceId`; parent and child must be validated in the same workspace at the API layer (the existing `Comment` parent check at `comments/route.ts:64-72` is the pattern to copy, because Prisma cannot enforce it in the schema — see the explicit warning at `schema.prisma:435-438`).

**Risks:** polymorphic nodes weaken referential integrity compared with per-type tables; mitigate with a strict `kind → payload table` registry and application-level validation. Recursive queries need indexing on `(workspaceId, parentId)` and cycle prevention on moves (UNVERIFIED: no prototype exists to validate this at target scale).

### 3.4 Pillar 3 — Collaborative Research Workspace

**Current status: PARTIAL.** This is the strongest existing pillar. Every saved paper is a genuine collaboration surface:

- Shared library membership via `WorkspacePaper` with `state: visible|archived`, `tags`, `importedById` (`schema.prisma:343-362`); removing a paper only archives it so annotations and comments survive (`../../README.md:56-61`, `papers/[paperId]/page.tsx:18-29`).
- Anchored text/area annotations with author attribution and PDF-coordinate pinning (`schema.prisma:394-413`; `annotations/route.ts:19-155`).
- Threaded comments at paper level or under a specific annotation, with same-workspace validation of parent and annotation (`schema.prisma:439-460`; `comments/route.ts:60-92`).
- Per-user reading state (`schema.prisma:462-475`) and per-user chat history (`schema.prisma:289-298`).
- Role-based moderation of others' annotations/comments (`permissions.ts:19-44`).

**The blocking gap is ownership semantics.** The design deliberately makes everything shared: "Everything in a workspace is shared; the personal view narrows what is shown to what involves you… **It is a lens, not a permission: nothing is hidden from the team**" (`apps/web/lib/view-mode.ts:4-8`). The API enforces this by returning all workspace annotations and applying the personal filter in JS based on a cookie (`annotations/route.ts:82-99`). The vision requires the opposite: personal annotations that the author may later **share** with members, shared notes, findings, comments on contributions, and a visible contribution history. `Annotation` has no `visibility` or `sharedAt` field; `Comment` has none either.

Additional gaps:
- No human-authored **Note**, **ResearchFinding**, summary, or critical-analysis entity. `PaperAnalysis` (`schema.prisma:177-193`) is LLM-generated, one per workspace/paper, and is not a user contribution with attribution or review.
- No review/approval concept for contributions.
- **History is not recorded.** `ActivityType` enumerates `PAPER_CREATED`, `PDF_UPLOADED`, `AI_ANALYSIS_REQUESTED`, `RESEARCH_COLLECTION_MODIFIED`, `USER_SETTINGS_CHANGED`, etc. (`lib/background/activities.ts:16-20`, `app/api/activities/route.ts:7-12`), but a grep for `recordActivity(` finds call sites only in task creation/cancellation, the worker, and embedding settings. No annotation, comment, save, note, or finding emits an activity. The `Activity` table is explicitly "NOT a security audit log" and has an operational retention policy (`schema.prisma:524-545`).

**Recommendation:** extend `Annotation`/`Comment` (and new `Note`/`ResearchFinding`) with `visibility: PERSONAL|WORKSPACE`, `ownerId`, and `sharedAt`; default new rows to `WORKSPACE` in a first migration to **preserve today's behavior**, then let users create personal drafts and promote them explicitly. Emit `Activity` events for every contribution, with sanitized metadata and a separate immutable audit log only if compliance requires it (ADR-08).

**Risks:** a rushed "personal" implementation that merely filters in the UI would reproduce today's flaw at a higher layer. Visibility must be enforced **in the Prisma `where` clause** on every read, not post-fetch.

### 3.5 Pillar 4 — Research Task Management (human)

**Current status: MISSING** — and the existing task infrastructure should **not** be extended into this domain.

`BackgroundTask` (`schema.prisma:477-522`) is a machine execution job: `type` must match a registered handler (`tasks/route.ts:40-43`), payload/result are sanitized metadata only, it has `attempts/maxAttempts`, `lockedAt/lockedBy` optimistic claims, `runAfter`, idempotency keys, and a strict worker-owned state machine `PENDING→QUEUED→RUNNING→COMPLETED|FAILED` (`lib/background/task-state.ts:8-19`, `lib/background/worker.ts:56-115,122-140`). Its `TaskStatus` enum is uppercase machine states; its consumers are a poller, not people. Embedding tasks additionally require owner/admin and a workspace-owned `WorkspacePaper` row (`tasks/route.ts:44-61`).

Human research tasks have incompatible requirements: assignees, deadlines, priorities, dependency graphs, deliverables, review/approval, and progress driven by people. Reusing `BackgroundTask` would (a) pollute the worker's claim query with rows it cannot execute, (b) expose machine-only transitions as user actions, (c) force human metadata into a column documented as metadata-only, and (d) blur two distinct audit trails.

**Recommendation:** introduce a separate `ResearchTask` aggregate (`ResearchTask`, `TaskAssignment`, `TaskDependency`, `TaskDeliverable`, `TaskReview`) with its own workflow state machine (e.g. `TODO → IN_PROGRESS → IN_REVIEW → DONE`, with `BLOCKED`), its own API (`/api/research-tasks*`) and UI. **Reuse the engineering patterns** from the background system — explicit state transitions, idempotency, sanitized metadata, workspace scoping, activity events — but not its tables, enums, or worker. A `TaskDeliverable` may reference a `KnowledgeNode`, `Paper`, `Annotation`, or `ResearchFinding` by (workspaceId, id), mirroring the existing composite-FK discipline.

### 3.6 Pillar 5 — Knowledge Graph

**Current status: MISSING.** There is no edge entity, no typed predicate, no traversal API, and no graph projection. The vision's examples ("Paper A supports Finding B", "Researcher D authored Paper A", "Project F investigates Topic E") have no representational home. Some of the underlying facts are already captured structurally — `ResearcherPaper` for authorship (`schema.prisma:227-236`), `WorkspacePaper` for a paper's presence in a workspace, `PaperDirection` for classification — but they are isolated tables, not a traversable graph.

**Relational modeling is the right first choice.** Prisma/Postgres already provides the required primitives: composite keys and composite FKs (`Comment` → `(workspaceId,paperId)` at `schema.prisma:451`), unique constraints, GIN-able array columns, and recursive CTEs via raw Prisma queries. No evidence in the repository demonstrates a traversal depth, write volume, or latency requirement that a graph database would solve better; adding Neo4j would also contradict the documented self-hosting goal (`../EMBEDDING_ARCHITECTURE.md:99-105` makes the analogous argument for vector stores).

Recommended model: a single `KnowledgeRelation` table with `workspaceId`, `subjectType`, `subjectId`, `predicate`, `objectType`, `objectId`, `createdById`, `metadata`, indexes on `(workspaceId,predicate,subjectId)` and `(workspaceId,objectType,objectId)`, and a unique constraint on `(workspaceId,predicate,subjectId,objectId)`. Keep a small, versioned predicate vocabulary (supports, contradicts, cites, authored_by, contains, investigates, references) with optional user-defined predicates only after a concrete need is shown. Traversal via bounded recursive SQL with an explicit depth cap and a `visited` set to avoid cycles.

AI/embeddings remain supporting capabilities: the embedding client validates and checksums vectors but discards them (`../EMBEDDING_ARCHITECTURE.md:97-107`). Retrieval/RAG should be gated on a demonstrated product query and built on `(paperId, model, dimensions, chunkIndex)` keyed vectors, not used as a substitute for explicit relations.

---

## 4. Database and Domain Model Assessment

### 4.1 Current model inventory (28 models / 8 enums)

| Group | Models | Assessment |
|---|---|---|
| Identity & tenancy | `User`, `Workspace`, `WorkspaceMembership`, `Invitation`, `PasswordReset` | Reusable. Single-workspace assumption is in code, not schema. |
| Research library (global) | `Paper`, `PaperFile`, `PaperFileExtract`, `PaperAnalysis`, `ConferenceEntry`, `Researcher`, `ResearcherPaper` | Canonical global paper + file bytes; reuse as library layer. |
| Workspace association & curation | `WorkspacePaper`, `Label`, `AnnotationLabel`, `WorkspacePaperLabel`, `ReadingStateRecord`, `PaperDirection`, `ResearchPreferences`, `DailyDigest`, `ResearcherDigest` | Strong composite-key discipline; flat tags only. |
| Collaboration | `Annotation`, `Comment` | Reusable but needs visibility/ownership. |
| AI config & chat | `LlmConfig`, `EmbeddingConfig`, `PaperChatMessage` | Keep unchanged; security-sensitive. |
| Machine execution & activity | `BackgroundTask`, `Activity` | Keep machine-only; activity not yet emitted for contributions. |

Enums: `WorkspaceRole`, `ReadingState`, `WorkspacePaperState`, `PaperFileStatus`, `LabelScope`, `AnnotationType`, `TaskStatus`, `ActivityType` (`schema.prisma:11-69`).

### 4.2 Integrity and isolation patterns worth preserving

- **Composite foreign keys tie tenant identity to association rows:** `Annotation` → `WorkspacePaper(workspaceId,paperId)` (`schema.prisma:407`), likewise `Comment` and `ReadingStateRecord` (`451`, `470`). This is a stronger guarantee than a bare `paperId` FK and should be reused for any new per-workspace entity that references a paper.
- **Unique constraints encode idempotency:** `WorkspaceMembership(workspaceId,userId)`, `WorkspacePaper(workspaceId,paperId)`, `ReadingStateRecord(workspaceId,paperId,userId)`, `BackgroundTask(workspaceId,idempotencyKey)`, `Activity` indexes (`schema.prisma:130,360,473,518,542-544`).
- **Cascade policy:** nearly all tenant-owned rows use `onDelete: Cascade` from `Workspace`; `WorkspacePaper.importedBy` uses `SetNull` to preserve history when a user is removed (`schema.prisma:354`). Note that user deletion cascades away authored annotations/comments (`408,452`) — a retention decision worth revisiting if "review history of contributions" becomes a requirement.
- **Documented application-level invariant:** the schema explicitly warns that Prisma cannot enforce a reply's parent belonging to the same workspace, so the API must check it (`schema.prisma:435-438`); the comments route does (`comments/route.ts:64-72`).

### 4.3 Gaps and redesign needs

1. **No universal `workspaceId` convention on global entities.** `Paper`, `PaperFile`, `PaperAnalysis` are global or partially workspace-scoped (`PaperAnalysis.workspaceId String?` with no relation, `schema.prisma:177-193`). Any new entity must state its ownership explicitly (ADR-07).
2. **No soft-delete convention.** Only `WorkspacePaper.state=archived` exists as a recoverable removal (`schema.prisma:24-27,343-362`). Contributed knowledge needs `deletedAt`/`archivedAt` plus a defined retention policy.
3. **No visibility/ownership field on contributions** (§3.4).
4. **No hierarchy, no relations, no human tasks** (§3.3–3.6).
5. **Search does not scale by design.** The library page fetches all matching papers and filters authors/state in JS, with a code comment acknowledging that tens of thousands of papers would need raw SQL or a full-text index (`library/page.tsx:95-100,117-120`). Treating this as a known debt, not a bug.
6. **Migration history is additive and convention-following** (27 migration directories, including P1-T05/T06 additions), which supports the expand-migrate-contract strategy recommended in §9.

### 4.4 Proposed domain relationships

```mermaid
erDiagram
  USER ||--o{ WORKSPACE_MEMBERSHIP : has
  WORKSPACE ||--o{ WORKSPACE_MEMBERSHIP : contains
  WORKSPACE ||--o{ INVITATION : issues
  WORKSPACE ||--o{ KNOWLEDGE_NODE : owns
  KNOWLEDGE_NODE ||--o{ KNOWLEDGE_NODE : "parent (tree)"
  WORKSPACE ||--o{ WORKSPACE_PAPER : owns
  PAPER ||--o{ WORKSPACE_PAPER : "canonical entry"
  WORKSPACE_PAPER ||--o{ ANNOTATION : anchors
  USER ||--o{ ANNOTATION : authors
  ANNOTATION ||--o{ COMMENT : discusses
  KNOWLEDGE_NODE ||--o{ NOTE : "typed payload"
  KNOWLEDGE_NODE ||--o{ RESEARCH_FINDING : "typed payload"
  KNOWLEDGE_NODE ||--o{ KNOWLEDGE_RELATION : "subject"
  KNOWLEDGE_NODE ||--o{ KNOWLEDGE_RELATION : "object"
  WORKSPACE ||--o{ RESEARCH_TASK : owns
  RESEARCH_TASK ||--o{ TASK_ASSIGNMENT : assigns
  USER ||--o{ TASK_ASSIGNMENT : "is assignee"
  RESEARCH_TASK ||--o{ TASK_DEPENDENCY : "depends on"
  RESEARCH_TASK ||--o{ TASK_DELIVERABLE : produces
  TASK_DELIVERABLE }o--|| KNOWLEDGE_NODE : "references"
  RESEARCH_TASK ||--o{ TASK_REVIEW : reviewed_by
  WORKSPACE ||--o{ ACTIVITY : records
  WORKSPACE ||--o{ BACKGROUND_TASK : "machine jobs (separate)"
```

Only genuinely many-to-many or attributed relationships become join models; 1:N ownership uses direct FKs. Human tasks and machine tasks are deliberately disjoint.

---

## 5. API Assessment

### 5.1 Existing strengths

- **Consistent auth gate:** routes call `requireCurrentUser()`/`getCurrentUser()` and return 401; privileged operations call `canManageWorkspaceSettings(user.role)` (`tasks/route.ts:31-48`, `settings/llm/route.ts:163,179,205,277`, `members/invitations/route.ts:19-25`).
- **Consistent tenancy scoping:** queries include `workspaceId: user.workspaceId` or validate it against a composite key (`library/page.tsx:71-93`, `annotations/route.ts:64-86`, `papers/[paperId]/analyze/route.ts:34-45`).
- **Zod validation** on request bodies and query strings; several routes use `safeParse` with structured 400 responses (`tasks/route.ts:16-38,89-101`).
- **Explicit, documented invariants** for comment threading and label ownership (`comments/route.ts:64-78`, `annotations/route.ts:116-123`).
- **Transaction/locking patterns** for concurrency: analysis first-writer-wins (`analyze/route.ts:47-59`), digest mutex (`schema.prisma:310-323`), optimistic task claims (`schema.prisma:477-492`).

### 5.2 Weaknesses and extensibility limits

- **No workspace context in the API contract.** No route accepts or validates a target workspace; tenancy is implicit in `findFirst`. A future multi-workspace API must make this explicit and check membership server-side.
- **Mixed validation style:** some routes `parse()` (throws → 500 on malformed input, e.g. `annotations/route.ts:113`, `invitations accept:35-42`), others `safeParse()` with 400. Standardize before adding many endpoints.
- **Mixed error semantics:** JSON `{ error }` in API routes vs `new Response("Forbidden")` in the invitation route (`members/invitations/route.ts:23-25`) and redirect-based flows in bootstrap/invite pages. Acceptable for form posts, but inconsistent for a growing API surface.
- **Pagination is largely absent.** Activity/tasks cap `limit` at 200 (`activities/route.ts:14-19`, `tasks/route.ts:25-29`); library pages fetch everything and filter in JS (`library/page.tsx:95-100`). New graph/tree/task endpoints need cursor pagination from day one.
- **Transaction boundaries are per-operation.** Annotation creation writes annotation + labels + optional first comment in one nested `create` (`annotations/route.ts:125-152`), which is good; new aggregates (task + assignment + dependencies) will need explicit `$transaction`.
- **Auditability is thin:** no uniform `recordActivity` call in mutation routes (§3.4), and no security audit log distinct from the feed.

### 5.3 Endpoints to introduce (grouped by pillar)

| Pillar | New API surface (indicative) |
|---|---|
| Workspace | `/api/workspaces` (POST/GET), `/api/workspaces/[id]` (PATCH/DELETE), `/api/workspaces/[id]/members` (GET/POST/PATCH/DELETE), `/api/workspaces/[id]/invitations`, `/api/invitations/[token]/accept` (extend for existing users) |
| Knowledge tree | `/api/knowledge/nodes` (GET/POST, `?parentId`), `/api/knowledge/nodes/[id]` (GET/PATCH/DELETE/MOVE), `/api/knowledge/search` |
| Collaborative | `/api/notes`, `/api/findings`, `/api/annotations/[id]/share`, `/api/contributions`, extend `/api/activities` with contribution event types |
| Human tasks | `/api/research-tasks` (GET/POST), `/api/research-tasks/[id]` (GET/PATCH), `/api/research-tasks/[id]/assign`, `/dependencies`, `/deliverables`, `/reviews`, `/activities` |
| Knowledge graph | `/api/graph/relations` (GET/POST/DELETE), `/api/graph/traverse` (bounded `?depth`), `/api/graph/predicates` |
| AI (later) | `/api/graph/suggest-relations`, retrieval endpoint only after a demonstrated query |

All of these must reuse the existing safeguards: `safeFetchUrl` for outbound calls, sanitized metadata (`lib/background/sanitize.ts`), and server-side workspace/visibility filtering.

---

## 6. Frontend Assessment

### 6.1 Current structure

- Route groups: `(auth)` (login, bootstrap, forgot/reset password), `(dashboard)` (today, conferences, researchers, library, papers/[paperId], settings/*), plus `/invite/[token]`.
- `AppShell` renders a single five-item tab bar — Today, Conferences, Researchers, Library, Settings — with no workspace switcher, no tree/graph, and no tasks (`components/app-shell.tsx:9-18`).
- Page composition is server-first: Prisma queries in page components, client components for interaction (`library/page.tsx:37-93`, `papers/[paperId]/page.tsx:14-160`).
- The paper page already supports two modes: a read-only preview for digest/catalog papers and a full workspace for saved papers, with PDF snapshot pinning and anchored annotations (`papers/[paperId]/page.tsx:53-155`).
- Reusable UI exists for annotations (`annotation-sidebar.tsx`, `pdf-annotator.tsx`), comments (`comment-panel.tsx`, `comment-row.tsx`), paper rows (`paper-preview.tsx`), filters, chips, dialogs, toasts, and settings forms.
- No state-management or graph library is present (`apps/web/package.json:12-29`).

### 6.2 Fit for the target experience

**Verdict: suitable as a foundation, not as the target.** The component vocabulary (panels, chips, sidebars, markdown rendering) can be reused, but the information architecture is a flat, source-oriented list (Today / Conferences / Researchers / Library). The vision asks for a workspace-oriented, hierarchical/graphically navigable environment with tasks and contribution history. There is no route, component, or data source for a tree, graph, or task board today.

**Recommended frontend architecture:**

1. **Workspace context in the shell.** Add a workspace switcher and workspace-scoped routes (see ADR-09), so every URL is unambiguously tenant-scoped.
2. **A research workspace hub** (`/w/[workspace]/…`) with consistent tabs: **Knowledge Tree**, **Knowledge Graph**, **Library**, **Tasks**, **Activity**. These are projections of the same underlying `KnowledgeNode` + `KnowledgeRelation` rows, not separate stores.
3. **Tree View:** recursive tree component over `GET /api/knowledge/nodes?parentId=`; drag-and-drop reparenting behind a permission check; lazy expansion for large trees.
4. **Graph View:** lazy-loaded route using a graph library (React Flow / Cytoscape — a new dependency, to be justified in its own ADR), fed by `GET /api/graph/relations`; bounded depth and node count; click-through to the same paper/note/finding pages used by the tree.
5. **Collaborative paper reading** stays the detailed surface: annotations, shared notes, findings, discussions, and contextual "create task" / "promote personal contribution to workspace" actions. The existing `paper-workspace.tsx`, `annotation-sidebar.tsx`, and `comment-panel.tsx` are the base.
6. **Tasks:** list/board views with filters (assignee, due, status) and a detail drawer with dependencies, deliverables, and review actions.
7. **Data fetching:** keep server components for first paint; introduce a client cache (SWR/TanStack Query) only where interactive views need it; keep API routes as the single mutation boundary so authorization and activity emission stay centralized.

**Risk:** building Tree and Graph as isolated pages that duplicate the paper/note entities — explicitly warned against in the vision. The shared `KnowledgeNode`/`KnowledgeRelation` model (§4.4) is the mitigation.

---

## 7. Background Processing Assessment

### 7.1 Verified design

The P1-T05 worker is a durable, Postgres-backed machine executor (`../BACKGROUND_TASKS.md`; `schema.prisma:477-522`):

- **Claims:** optimistic conditional updates on `(status, lockedAt)`; several worker processes can poll safely (`worker.ts:1-8,122-140`).
- **State machine:** explicit allowed transitions with crash recovery `RUNNING→PENDING` reserved for the worker (`task-state.ts:1-42`).
- **Failure handling:** handler exceptions fail the task with sanitized errors and retry up to `maxAttempts`; stale RUNNING rows are requeued; graceful shutdown releases this worker's tasks (`worker.ts:56-115,148-193`).
- **Workspace context:** propagated in `task.workspaceId` and re-checked at execution (`worker.ts:56-62`, `tasks/route.ts:53-61`).
- **Idempotency and safety:** `@@unique([workspaceId,idempotencyKey])`, metadata sanitization, and a documented rule that payload/result never contain API keys, document contents, or webhook URLs (`schema.prisma:490-492`; `sanitize.ts`).
- **P1-T06 embedding handler:** registered handler type `embedding.generate`, owner/admin only, deterministic chunking/checksum, vectors discarded (`../EMBEDDING_ARCHITECTURE.md:109-125`).

### 7.2 Division of responsibility

| Keep in machine execution | Move to human workflow domain |
|---|---|
| PDF snapshot/refresh, arXiv/conference sync, daily digest, embedding generation, AI intro generation; retries, heartbeats, stale recovery, locked claims, `TaskStatus` machine states | Review a paper, investigate a topic, compare methods, extract results, write a literature review, validate a finding, prepare a report — with assignees, deadlines, priorities, dependencies, deliverables, reviews/approvals |

`BackgroundTask` may be used *by* human workflows (e.g. a deliverable triggers re-embedding), but a human task must never be enqueued as a `BackgroundTask`: the worker's claim query would see rows no handler can run, and human status semantics would collide with machine transitions.

### 7.3 Gaps

- No UI for the existing task system in the main navigation; tasks are API/worker-only (no `/tasks` page in the dashboard route listing).
- Activity events for contributions are not emitted (§3.4).
- No scheduling primitives beyond `runAfter` and cron; no per-workspace concurrency/fairness controls (not required by the vision yet).

---

## 8. Security and Multi-Tenancy Assessment

### 8.1 Guarantees to preserve (P1-T03–P1-T07)

| Phase | Guarantee | Evidence |
|---|---|---|
| P1-T03 | Centralized SSRF protection: canonical URL parsing, IP/DNS blocklist, connection pinning, re-validated redirects, timeouts, size caps; all outbound routes migrated | `apps/web/lib/safe-fetch-url.ts:1-19`, `apps/web/app/api/papers/ssrf.test.ts`, `papers/route.ts:53-67` |
| P1-T04 | Self-hosting with Postgres/MinIO, health endpoint, documented KEK rotation, backup/restore and rollback | `Dockerfile`, `docker-compose.prod.yml`, `apps/web/app/api/health/route.ts`, `../DEPLOYMENT.md` |
| P1-T05 | Workspace-scoped tasks/activity, sanitized metadata, explicit state transitions, no secrets in payload/result | `schema.prisma:477-545`, `lib/background/sanitize.ts`, `tasks/route.ts` |
| P1-T06 | Encrypted per-workspace LLM/embedding credentials with destination binding, fail-closed decryption, masked GET values; no vector persistence | `schema.prisma:325-341,559-574`, `../EMBEDDING_ARCHITECTURE.md:88-107`, `lib/llm-key-store.ts` |
| P1-T07 | LLM key round-trip classification (empty / exact mask / new key / foreign mask / first-time mask), `keyChanged` only on PUT, KEK-loss recovery preserved | `apps/web/app/api/settings/llm/route.ts`, `../EMBEDDING_ARCHITECTURE.md:72` (parallel embedding contract) |

### 8.2 Current controls

- **Authentication:** HMAC-signed, httpOnly, sameSite=lax session cookie containing only `userId` (`session.ts:11-49`); passwords bcrypt-hashed with policy (`bootstrap/route.ts:36`, `invitations accept:60`).
- **Authorization:** three roles with centralized predicates; privileged settings, sync, invitations, and embedding tasks restricted to owner/admin (grep results across `app/api/settings/*`, `members/invitations`, `researchers/sync`, `conferences/sync`, `tasks`).
- **Tenant isolation:** every query is scoped to `user.workspaceId`; composite FKs prevent cross-workspace anchors; API-level parent/annotation checks (`comments/route.ts:64-78`, `annotations/route.ts:116-123`).
- **Input validation:** Zod on routes; upload validation and size caps (`core/upload-validation.ts`, `papers/route.ts:58-64`).
- **Auditability:** `Activity` feed exists but is explicitly not an audit log (`schema.prisma:524-529`); no immutable audit trail, no field-level history, no retention automation (operational policy only).

### 8.3 Risks for the target architecture

1. **`findFirst` tenancy is fragile under multi-workspace.** A single missed `workspaceId` becomes a cross-tenant read. Mitigation: centralized request context + repository-wide test.
2. **Global `Paper`/`PaperFile` bytes.** A canonical paper uploaded in workspace A is the same `Paper` row; workspace B that saves it can read the stored bytes through `file/route.ts:19-31` after passing `canAccessPaper`. This may be acceptable (shared external material) but must be an explicit decision (ADR-07), especially for user-uploaded documents.
3. **Visibility enforcement must be server-side** once personal contributions exist; the current cookie-lens approach would leak private notes if copied.
4. **New relation/deliverable endpoints are prime IDOR candidates** — both endpoints of a relation must be validated in the caller's workspace.
5. **Deletion/retainment:** user deletion cascades authored annotations/comments away (`schema.prisma:408,452`), which conflicts with "review the history of research discussions and contributions" unless history is denormalized or ownership is transferred.
6. **Credential and SSRF guarantees must not be regressed** by new AI/graph features; all new outbound calls go through `safeFetchUrl`, and no new code may store plaintext credentials, webhook URLs, or document text in task payloads/activity metadata.

**UNVERIFIED:** no live database, deployment, or production tenant data was inspected; isolation conclusions are code/schema-level only. No runtime penetration test was performed.

---

## 9. Target Architecture Proposal

### 9.1 Domain boundaries (adapted to the existing monorepo)

Do **not** split into microservices. Keep the monorepo and introduce module boundaries inside `apps/web/lib` plus pure policy in `packages/core`:

| Boundary | Responsibility | Fits existing convention |
|---|---|---|
| Identity & Access | session, active workspace context, roles, invitations | extend `lib/auth.ts`, `lib/session.ts`, `core/permissions.ts` |
| Workspace Management | workspace CRUD, membership, settings, preferences | new `lib/workspaces/*` + `/api/workspaces/*` |
| Research Library | canonical `Paper`, files, dedupe, digest, catalog | existing `lib/paper-*`, `lib/library-dedup`, `lib/arxiv`, `lib/conference-sync` |
| Knowledge Management | `KnowledgeNode` tree, notes, findings, search | new `lib/knowledge/*` |
| Collaborative Research | annotations, comments, visibility, contributions, activity | extend existing annotation/comment routes + `lib/background/activities.ts` |
| Research Task Management | human tasks, assignments, dependencies, reviews | new `lib/research-tasks/*` (distinct from `lib/background/*`) |
| Knowledge Graph | typed relations, traversal, predicates | new `lib/graph/*` |
| AI Services | LLM config/chat/analysis, embedding client | existing `lib/llm*`, `lib/embedding/*` — unchanged contract |
| Background Execution | machine queue, worker, handlers, state machine | existing `lib/background/*` — unchanged |

### 9.2 Data architecture decisions

- **Ownership:** every tenant-owned row carries `workspaceId`; global canonical rows (`Paper`, `Researcher`, `ConferenceEntry`) remain global by design and are joined through workspace-scoped associations.
- **Personal vs shared:** `visibility: PERSONAL|WORKSPACE` + `ownerId` (+ `sharedAt`) on contributions and knowledge nodes; all reads filter in SQL. Backfill existing annotations/comments as `WORKSPACE` to preserve behavior; consider making them personal only after an explicit migration (and a product decision).
- **Relations:** direct FKs for 1:N ownership; explicit join models when the relationship has attributes (roles, state, labels, order, assignments, predicates); `KnowledgeNode.parentId` self-relation for the tree; `KnowledgeRelation` typed edges for the graph.
- **Referential integrity:** reuse composite `(workspaceId, …)` FKs where a row references a workspace-scoped entity; validate cross-row workspace equality in the API where Prisma cannot.
- **Indexing:** `(workspaceId, createdAt)`, `(workspaceId, type)`, `(workspaceId, parentId)`, `(workspaceId, visibility, ownerId)`, `(workspaceId, predicate, subjectId)`, `(workspaceId, objectType, objectId)`; add `pg_trgm`/full-text index only when the documented library-search debt is addressed.
- **Soft vs hard deletion:** `deletedAt`/`archivedAt` on knowledge and contributions; keep `WorkspacePaper.state=archived` semantics; hard-delete only transient/queue rows. Preserve contribution history on user removal by reassigning or retaining an author snapshot (name at time of contribution).
- **Activity & audit:** emit `Activity` for every meaningful contribution with sanitized, size-capped metadata; add a separate append-only `AuditEvent` only for security-sensitive actions (membership/role changes, credential changes, cross-workspace sharing) if compliance requires it.
- **Migration strategy:** additive `expand → backfill → contract` migrations; each pillar's migrations are self-contained and reversible where possible; never rewrite the credential envelope format or the task state machine in the same migration as a feature.

### 9.3 Target application architecture

```mermaid
flowchart TB
  subgraph Client["Client (Next.js 15)"]
    Shell["Workspace-aware AppShell<br/>switcher + nav"]
    Tree["Knowledge Tree"]
    Graph["Knowledge Graph (lazy)"]
    Paper["Paper Collaboration<br/>annotations/notes/findings"]
    Tasks["Research Tasks<br/>board + detail"]
    Activity["Activity / Contributions"]
  end

  subgraph API["API layer (Zod + auth + workspace context + errors)"]
    WAPI["Workspace & Membership"]
    KAPI["Knowledge / Tree"]
    CAPI["Collaboration / Contributions"]
    TAPI["Human Research Tasks"]
    GAPI["Graph Relations / Traversal"]
    AAPI["AI Services (existing)"]
    MAPI["Machine Tasks (existing)"]
  end

  subgraph Lib["Domain services (apps/web/lib/** + packages/core)"]
    WCtx["Request workspace context<br/>(server-side membership check)"]
    KnowSvc["Knowledge service"]
    CollabSvc["Visibility + activity service"]
    TaskSvc["Research task state machine"]
    GraphSvc["Relation + traversal service"]
    Sec["safeFetchUrl · encryption · sanitize · permissions"]
  end

  Prisma["Prisma / PostgreSQL"]
  Worker["Existing background worker<br/>(machine jobs only)"]
  Ext["LLM / embedding / arXiv / Feishu<br/>(via safeFetchUrl)"]

  Shell --> WAPI & KAPI & TAPI & GAPI
  Tree --> KAPI
  Graph --> GAPI
  Paper --> CAPI
  Tasks --> TAPI
  Activity --> CAPI
  API --> WCtx --> Prisma
  WAPI --> WCtx
  KAPI --> KnowSvc
  CAPI --> CollabSvc
  TAPI --> TaskSvc
  GAPI --> GraphSvc
  AAPI --> Sec
  MAPI --> Sec
  KnowSvc & CollabSvc & TaskSvc & GraphSvc --> Sec
  KnowSvc & CollabSvc & TaskSvc & GraphSvc --> Prisma
  Worker --> Prisma
  Worker --> Sec --> Ext
```

### 9.4 High-level research workflow

```mermaid
sequenceDiagram
  actor R as Researcher
  participant W as Workspace Hub
  participant K as Knowledge Tree
  participant P as Paper Collaboration
  participant T as Research Tasks
  participant G as Knowledge Graph
  participant A as Activity

  R->>W: select workspace (server-validated membership)
  R->>K: organize paper / note / project into hierarchy
  K->>P: open shared paper as a node
  R->>P: annotate, write note, record finding (PERSONAL)
  R->>P: share selected contribution → WORKSPACE
  P->>A: emit contribution activity
  R->>T: create "validate finding" task, assign, set due date
  T->>K: link deliverable to the finding/node
  R->>T: submit for review; reviewer approves
  T->>G: approved relation becomes explicit edge
  G->>K: graph and tree expose the same entities
  R->>G: traverse bounded graph for literature review
```

---

## 10. Architectural Decision Records

Decisions are marked **[Can decide now]** when repository evidence is sufficient, or **[Needs product clarification]** when a product choice is required first.

### ADR-01 — Workspace ownership and membership semantics
- **Context:** the schema supports many workspaces per user, but auth resolves one (`auth.ts:19-22`); bootstrap allows exactly one (`bootstrap/route.ts:16-22`).
- **Alternatives:** (a) keep one workspace per user and model teams as a single tenant; (b) allow multiple workspaces with a server-resolved active context; (c) organization → workspace hierarchy.
- **Recommended:** (b) for the next horizon. User belongs to many workspaces; roles stay `owner/admin/member` per membership; active workspace resolved server-side. Defer (c) until a real multi-team customer appears.
- **Trade-offs:** (b) requires a cross-cutting auth/context refactor and membership checks on every route; (c) adds another tenancy layer with no evidence of demand.
- **Consequences:** workspace becomes the unit of isolation, settings, and billing/quota. **[Needs product clarification]** on who may create workspaces and whether a user may belong to none.

### ADR-02 — Personal vs shared annotations
- **Context:** all contributions are currently workspace-visible; "mine" is a cookie lens (`view-mode.ts:4-8`).
- **Alternatives:** (a) keep all shared and rename the lens; (b) add `visibility: PERSONAL|WORKSPACE` with `sharedAt`; (c) separate personal and workspace tables.
- **Recommended:** (b), defaulting new rows to `WORKSPACE` in the first migration so today's behavior is preserved; personal drafts are explicitly promoted.
- **Trade-offs:** (a) fails the vision; (c) duplicates annotation logic and complicates queries. (b) requires SQL-level filtering everywhere and a backfill decision.
- **Consequences:** a private-by-default contribution is invisible to teammates until shared; admins/owners must not be able to read personal drafts unless policy says otherwise. **[Needs product clarification]** on whether owners/admins can see personal items and whether "share" is reversible.

### ADR-03 — Knowledge Tree data model
- **Context:** no hierarchy exists; topics are flat tags (`lib/topics.ts:5-21`).
- **Alternatives:** (a) `parentId` on each concrete entity; (b) generic `KnowledgeNode` with `kind` and typed payloads; (c) materialized path / nested set; (d) closure table.
- **Recommended:** (b) with a DB-enforced acyclic `parentId` self-relation, `(workspaceId,parentId)` index, and recursive CTE reads; append (d) only if traversal benchmarks justify it.
- **Trade-offs:** (a) keeps strong typing but duplicates tree logic per entity and complicates a unified view; (b) centralizes navigation at the cost of polymorphic payload validation; (c) fast reads, painful moves.
- **Consequences:** Tree and Graph read the same `KnowledgeNode` rows; no entity duplication between views. **[Can decide now]**, with runtime cycle prevention to be specified.

### ADR-04 — Knowledge Graph relationship model
- **Context:** no relation entity; relational DB is a strong fit (§3.6).
- **Alternatives:** (a) typed `KnowledgeRelation` edge table in Postgres; (b) JSON adjacency lists on nodes; (c) Neo4j/graph DB; (d) derive all edges from existing FKs only.
- **Recommended:** (a), with a versioned predicate vocabulary and bounded recursive traversal. No graph database without a measured requirement (depth, write volume, latency) that Postgres cannot meet.
- **Trade-offs:** (a) simple, transactional, tenant-scoped; (c) expressive traversals but new infra, backup story, and self-hosting cost; (d) cannot represent "supports/contradicts" semantics.
- **Consequences:** graph queries stay inside the existing Prisma/Postgres operational model. **[Can decide now]**.

### ADR-05 — Human research tasks vs background execution tasks
- **Context:** `BackgroundTask` is a machine queue with handlers and a worker (§3.5).
- **Alternatives:** (a) extend `BackgroundTask` with assignee/due fields; (b) separate `ResearchTask` aggregate reusing patterns but not tables; (c) use an external issue tracker.
- **Recommended:** (b). Keep `lib/background/*` untouched for machine work; add `lib/research-tasks/*` with its own state machine, API, and UI.
- **Trade-offs:** (a) is less code but corrupts the queue's semantics and claim query; (c) fragments the research workflow and adds an external dependency.
- **Consequences:** two clearly named domains with distinct audits; human tasks can reference machine jobs only via deliverables. **[Can decide now]**.

### ADR-06 — Paper ownership and workspace association
- **Context:** `Paper` is globally deduplicated by DOI/arXiv/source (`schema.prisma:148-175`); bytes are global `PaperFile`; `WorkspacePaper` is the per-workspace association.
- **Alternatives:** (a) keep global canonical paper + workspace association; (b) clone a paper per workspace; (c) make files workspace-owned.
- **Recommended:** (a) for external/canonical papers; add a distinct workspace-owned `WorkspaceAsset`/document type for user-uploaded non-paper files if the vision requires private documents. Decide explicitly whether uploaded PDF bytes may be read by any workspace that saves the same canonical paper.
- **Trade-offs:** (a) maximizes dedupe and shared-intro savings; (c) improves isolation but breaks the "one entry point, one intro per workspace" behavior documented in `../../README.md:56-61`.
- **Consequences:** file-access semantics become an explicit, testable policy rather than an accident of the global FK. **[Needs product clarification]** on private uploads.

### ADR-07 — Entity ownership and workspace scoping convention
- **Context:** `PaperAnalysis.workspaceId` exists without a relation (`schema.prisma:177-193`), while `Annotation` uses composite FKs; conventions vary.
- **Alternatives:** (a) case-by-case; (b) convention: every tenant row has `workspaceId`, and references to tenant rows use composite `(workspaceId,id)` FKs.
- **Recommended:** (b), with a documented lint/review checklist and API-level equality checks where Prisma cannot express them (as already done for comments).
- **Trade-offs:** (b) adds columns/indexes; (a) invites subtle cross-tenant joins.
- **Consequences:** consistent isolation story for new domains. **[Can decide now]**.

### ADR-08 — Activity and audit event strategy
- **Context:** `Activity` is a sanitized feed, not an audit log (`schema.prisma:524-529`); contribution events are declared but not emitted.
- **Alternatives:** (a) reuse `Activity` for everything; (b) `Activity` for collaboration feed + append-only `AuditEvent` for security events; (c) external observability only.
- **Recommended:** (b). Emit `Activity` for annotations, notes, findings, comments, shares, task transitions; emit `AuditEvent` for membership/role changes, credential changes, and cross-workspace sharing if compliance requires.
- **Trade-offs:** (b) adds a table and emission discipline; (a) conflates user-facing feed with compliance data and retention rules.
- **Consequences:** "review the history of contributions" becomes implementable; retention must be defined operationally. **[Needs product clarification]** on retention/compliance requirements.

### ADR-09 — Workspace context resolution (route vs cookie/session)
- **Context:** session has only `userId`; adding an active workspace is required for multi-workspace support.
- **Alternatives:** (a) store `activeWorkspaceId` in the signed session/cookie; (b) include workspace in every URL (`/w/[workspaceId]/…`) and validate membership server-side; (c) hybrid.
- **Recommended:** (b) for correctness and deep-linking, with (a) as a transitional default; in both cases **re-check membership on every request** and never trust a client-supplied id alone.
- **Trade-offs:** (b) requires a broad route refactor but makes tenancy explicit in every link; (a) is lower churn but risks stale context and ambiguous shared links.
- **Consequences:** a central `getWorkspaceContext()` becomes the single tenancy choke point. **[Needs product clarification]** on URL/branding preferences.

### ADR-10 — Vector persistence / retrieval timing
- **Context:** embeddings are validated then discarded; no vector store (`../EMBEDDING_ARCHITECTURE.md:97-107`).
- **Alternatives:** (a) add pgvector now; (b) defer until a concrete retrieval query exists, then add `PaperChunk/PaperEmbedding` keyed by `(paperId,model,dimensions,chunkIndex)`; (c) external vector DB.
- **Recommended:** (b), consistent with the existing self-hosting rationale; keep the handler idempotent so persistence can be added without changing the API.
- **Trade-offs:** (a) adds an extension and re-embedding/rotation burden without a validated query; (c) adds infra.
- **Consequences:** AI remains a supporting capability; relation-based graph queries are not blocked by vector work. **[Can decide now]**.

---

## 11. Implementation Roadmap

### 11.1 Assessment of the proposed sequence

The suggested order (1 Workspace → 2 Knowledge → 3 Collaboration → 4 Tasks → 5 Graph → 6 AI) is **mostly appropriate but needs two adjustments**:

1. Phase 1 must explicitly include the **single→multi-workspace context refactor**; without it, later phases would be built on a tenancy model that has to be replaced.
2. Phases 3 and 4 can run **in parallel** once Phase 1 is complete: human tasks depend on workspace membership but not on collaboration entities, while collaboration depends on visibility decisions from Phase 2's ADRs. Running them together shortens the critical path. Graph must wait for the entities it relates (Phases 2–4); AI assistance last, except small non-retrieval assists that reuse existing primitives.

**Recommended sequence:** `P0 (decisions & guards) → P1 (workspace foundation) → P2 (knowledge hierarchy) → P3 ∥ P4 (collaboration | human tasks) → P5 (graph) → P6 (AI assists)`.

### 11.2 Phase P0 — Decisions and regression guards

- **Objective:** lock the ADRs that unblock design; add tests that protect existing security guarantees.
- **Scope:** product clarification on ADR-01/02/06/08/09; a route-scoping audit test; regression tests for P1-T03–T07 invariants.
- **Dependencies:** none.
- **Files likely affected:** `docs/architecture/*` (new ADRs), new test files under `apps/web`.
- **Migrations:** none. **API/Frontend:** none.
- **Security:** baseline the SSRF, credential masking, destination binding, and worker-state tests so later refactors cannot silently weaken them.
- **Acceptance:** all [Needs product clarification] ADRs have recorded answers; a test enumerates API routes for `workspaceId` scoping.
- **Testing:** existing suites as regression baseline (525 web tests at P1-T07; re-run at each phase).
- **Risks:** decisions deferred too long → rework in later phases.

### 11.3 Phase P1 — Workspace & Membership foundation

- **Objective:** make multi-workspace a first-class, safe context.
- **Scope:** active-workspace resolution, workspace CRUD, invitations for existing users, member removal/role change, workspace switcher.
- **Dependencies:** P0 decisions (ADR-01, ADR-07, ADR-09).
- **Files:** `lib/auth.ts`, `lib/session.ts`, `core/permissions.ts`, new `lib/workspaces/*`, all `app/api/**` routes (scoping), `components/app-shell.tsx`, `app/(dashboard)/settings/members/page.tsx`, bootstrap/invite pages.
- **Migrations:** likely small additive changes (`Workspace.slug/status`, `Invitation` extension); **no destructive migration**.
- **API:** the workspace endpoints in §5.3; every existing route re-validates membership.
- **Frontend:** switcher, workspace settings, join/accepted-invite flows.
- **Security:** central `getWorkspaceContext()`; explicit membership check on every request; no client-trusted workspace id; preserve session signing and role checks.
- **Acceptance:** a user can create/join/switch between two workspaces; data from workspace A is never visible in B; all existing tests pass.
- **Testing:** unit + integration tests for context resolution, cross-workspace IDOR attempts on every route, Playwright switcher flow.
- **Risks:** **highest** — partial migration creates cross-tenant reads; must be atomic and heavily tested.

### 11.4 Phase P2 — Knowledge Management & hierarchy

- **Objective:** introduce the unified tree substrate and human-authored notes/findings.
- **Dependencies:** P1, ADR-03, ADR-06, ADR-07.
- **Files:** new `lib/knowledge/*`, new API routes, new tree components; reuse `Label`/`WorkspacePaperLabel` as facets.
- **Migrations:** add `KnowledgeNode` (+ indexes, self-FK), optional typed payload tables, `visibility`/`ownerId` on contributions, `deletedAt`; backfill existing rows as `WORKSPACE`.
- **API:** `/api/knowledge/nodes*` and `/api/notes`, `/api/findings`; server-side visibility filtering.
- **Frontend:** Knowledge Tree tab with recursive nodes; link papers/notes/projects to nodes.
- **Security:** same-workspace validation of parent/child (mirror `comments/route.ts:64-72`); personal rows filtered in SQL.
- **Acceptance:** a user can build a multi-level tree containing papers, notes, and projects; Tree and Library show the same entities; no duplicate rows.
- **Testing:** tree CRUD/move/cycle tests, visibility tests, recursive query depth/cycle tests.
- **Risks:** polymorphic payload validation; recursive query performance at scale (UNVERIFIED).

### 11.5 Phase P3 — Collaborative Paper Workspace (parallel with P4)

- **Objective:** real personal/shared contributions and contribution history.
- **Dependencies:** P1, P2, ADR-02, ADR-08.
- **Files:** extend `app/api/papers/[paperId]/annotations/*`, `comments/*`, `components/annotation-sidebar.tsx`, `components/comment-panel.tsx`, `lib/view-mode.ts`; new share/contribution routes; `lib/background/activities.ts` call sites across mutation routes.
- **Migrations:** `visibility`/`sharedAt` on `Annotation`/`Comment` if not done in P2; new `Note`/`ResearchFinding` payload tables if not done in P2.
- **API:** share/unshare endpoints, contribution listing, activity emission on every mutation.
- **Frontend:** personal/shared badges, "promote to workspace" action, notes/findings panels, contribution history view.
- **Security:** visibility in `where` clauses; no reliance on the cookie lens for confidentiality; sanitized activity metadata.
- **Acceptance:** a personal annotation is invisible to teammates until shared; sharing emits an activity; the original author is always attributed.
- **Testing:** visibility matrix tests (author/member/admin, personal/shared), activity emission tests, Playwright sharing flow.
- **Risks:** accidental leakage via cached/list endpoints; history retention on user deletion.

### 11.6 Phase P4 — Human Research Task Management (parallel with P3)

- **Objective:** a dedicated human task domain, isolated from the machine queue.
- **Dependencies:** P1, ADR-05.
- **Files:** new `lib/research-tasks/*`, `app/api/research-tasks/**`, new task UI components/hub tab.
- **Migrations:** `ResearchTask`, `TaskAssignment`, `TaskDependency`, `TaskDeliverable`, `TaskReview`, plus a dedicated status enum; **do not alter `BackgroundTask`**.
- **API:** CRUD, assignment, dependency, deliverable, review, and transition endpoints with an explicit human state machine.
- **Frontend:** task list/board, detail drawer, filters by assignee/due/status, contextual "create task from paper/finding".
- **Security:** workspace scoping, assignee must be a workspace member, dependencies must be in the same workspace, reviews restricted by role/policy.
- **Acceptance:** a task can be assigned, given a deadline/priority, blocked by a dependency, linked to a deliverable, submitted and approved; no `BackgroundTask` row is created for human tasks.
- **Testing:** state-machine tests, assignment/dependency validation, IDOR tests, Playwright task flow.
- **Risks:** scope creep into the worker; unclear approval rules (product question).

### 11.7 Phase P5 — Interactive Knowledge Graph & Research Intelligence (expanded in v2)

> **v2 vision update.** The original, narrower P5 definition is preserved below as the **historical baseline** from this assessment. §11.7.1–§11.7.8 expand P5 into the four-subsystem product capability defined in `P0-product-decisions.md` §0V (decisions D-12–D-19). This is a `PROPOSED` product direction, not an `APPROVED` decision. Where the two documents differ, the P0 v4 contract governs going forward; this historical ADR text is not silently rewritten (§17).

**Historical baseline (as assessed):**

- **Objective:** typed explicit relations and bounded traversal over existing entities.
- **Dependencies:** P2–P4 (needs nodes, findings, tasks/papers to relate), ADR-04, ADR-10.
- **Files:** new `lib/graph/*`, `app/api/graph/**`, lazy-loaded graph UI.
- **Migrations:** `KnowledgeRelation` table + indexes + unique constraint; optional predicate vocabulary table.
- **API:** relation CRUD, bounded traversal, predicate listing.
- **Frontend:** Graph View tab with depth/node caps, click-through to shared entity pages.
- **Security:** both endpoints of every relation validated in the caller's workspace; read visibility applied to traversed nodes.
- **Acceptance:** relations such as supports/contradicts/authored_by/contains can be created and traversed; tree and graph show the same entities; no new database system introduced.
- **Testing:** relation integrity, cycle handling, depth caps, permission-filtered traversal, performance benchmark at target scale.
- **Risks:** unbounded traversals; user-defined predicates proliferating without governance.

#### 11.7.1 Objective and scope

P5 is not only a graph table or a visualization component. It delivers: (1) Knowledge Graph data model and relationship engine; (2) graph query and traversal APIs; (3) interactive Workspace graph visualization; (4) research activity and contribution integration; (5) navigation into the existing Paper Workspace; (6) Workspace AI integration; (7) Research Task integration; (8) authorization, provenance and evidence traceability.

The Graph is a functional product capability for exploring a Workspace's accumulated research knowledge, not decoration. It is one integrated surface alongside the Paper Workspace, Paper AI, Workspace AI, research activity and tasks.

#### 11.7.2 Knowledge Graph Engine (relational, not Neo4j)

Use PostgreSQL + Prisma. Keep canonical typed entities as the source of truth (existing `Paper`/`WorkspacePaper`, `Researcher`/`ResearcherPaper`, new `Topic`, `Note`, `Finding`, `Project`, `ResearchTask`, `Annotation`). Add a typed, provenance-bearing `KnowledgeRelation` edge table and a **read-time graph projection** that maps `(entityType, entityId)` to graph nodes. Do **not** adopt a universal generic `KnowledgeNode` table for every entity type: polymorphic `refId` cannot be FK-enforced and would duplicate `Paper`. (Trade-off analysis: P0 v4 §0V.12; D-12.)

Node candidates (illustrative, not an approved taxonomy): `Paper`, `Topic`, `Researcher`, `Note`, `Finding`, `Project`, `Research Task`. Relationship candidates: `RELATED_TO`, `ABOUT`, `EXTENDS`, `CONTRADICTS`, `CITES`, `STUDIED_BY`, `CONTRIBUTED_TO`, `DERIVED_FROM`, `BELONGS_TO`, `ASSOCIATED_WITH`. Distinguish five separate concepts — knowledge entities, explicit relationships, activities/events, personal reading state, task progress — and do not turn activities into nodes.

Every relation records `workspaceId`, type, source/target, `createdById`, `createdAt`, origin (`HUMAN`|`AI_SUGGESTED`), evidence/explanation where applicable. AI-suggested edges are proposals (`status=proposed`), never silently verified.

#### 11.7.3 Interactive graph visualization

Per-Workspace dynamic research map: zoom/pan; search papers/topics/findings/members; click to inspect; highlight connected entities; filters by node type, relation type, member, project/topic and time range; expand/collapse neighborhoods; navigate to related entities. Progressive disclosure: initial view prioritizes papers and topics; other layers appear through filters. Bounded depth/node counts and paginated neighborhoods keep it readable and performant as the Workspace grows.

#### 11.7.4 Research Activity & Contribution layer

Make collective activity visible (who studied/annotated/noted; findings per paper; topic contributors; questions investigated; tasks/deliverables per paper/topic). Keep concepts distinct: `ReadingProgress` (existing `ReadingStateRecord`; `UNREAD|IN_PROGRESS|COMPLETED`), `ReadingActivity` (timestamped events — an activity, not a node), `Annotation`, `Note`, `Finding`, `Contribution` (attribution + Activity projection, not a parallel artifact copy). Opening a paper does not imply read/completed. Personal interactions honour D-02 visibility and are not emitted to the shared feed.

#### 11.7.5 Navigation into the existing Paper Workspace

Clicking a Paper node opens the **existing** paper workspace — no second reader. Preserve originating context (e.g. `fromEntityType`, `fromEntityId`, optional `relationshipId`) so the reader can show why the paper was selected. The Paper Workspace remains canonical for PDF reading, Paper AI, passage/region selection and explanation, annotations, notes, shared contributions and relevant findings.

#### 11.7.6 Workspace AI integration (implemented in P6, contracted in P5)

A Workspace-level assistant answers questions over authorized collective knowledge (papers, topics, notes, annotations, findings, explicit relations, contributions, task metadata/progress). It must distinguish (1) explicitly recorded member findings, (2) synthesized conclusions from multiple sources, (3) AI hypotheses/recommendations; never present (3) as (1); provide traceable references; respect Workspace isolation and per-resource visibility. Paper AI and Workspace AI are complementary scopes (§0V.8), not competing implementations.

#### 11.7.7 Research Task integration

The Graph may visualize `Topic → Paper → Finding → Research Task → Assigned Member` and offer contextual navigation, but the dedicated task interface (P4/D-05a) remains canonical. Knowledge (what is known), Activity (what members did) and Tasks (what members should do) stay semantically separate; Workspace AI reasons over all three without conflating them.

#### 11.7.8 Dependencies, acceptance and risks (v2)

- **Dependencies:** P1 (Workspace isolation, `Paper`/`WorkspacePaper` ownership, context resolver) · P2 (`KnowledgeNode` tree, canonical `Topic`, `Note`/visibility) · P3 (`Finding` semantics, Activity emission) · P4 (`ResearchTask` references research entities) · ADR-04/ADR-10 · D-07/D-12/D-13. **Minimum contracts only** are needed from earlier phases; P5 implementation is not moved into P1.
- **Files:** `lib/graph/*` (engine, projection, traversal), `app/api/graph/**`, graph view components, Paper Workspace context-link component, activity/contribution query endpoints, Workspace AI query endpoint (P6).
- **Migrations:** `KnowledgeRelation` (+ indexes, unique provenance key, optional predicate vocabulary); no second Paper entity; no generic node table.
- **API:** relation CRUD/review (AI-suggested → verified), bounded traversal, neighborhood/filter/search, contribution queries, graph→paper contextual links, Workspace AI query with references.
- **Frontend:** Workspace graph map with progressive disclosure and filters; node inspector; neighborhood expand/collapse; context-preserving paper deep link; task contextual navigation.
- **Security:** both relation endpoints validated in-caller Workspace; D-02 visibility in every traversal; human vs AI provenance visible; no unverified AI edge presented as team knowledge; source/evidence references never cross Workspaces.
- **Acceptance:** per-Workspace graph renders from canonical entities; provenance shown on every edge; two rebuilds produce no duplicates and human edges survive; initial view prioritizes papers/topics; filters and bounded neighborhoods work; clicking a Paper opens the existing workspace with originating context; Workspace AI separates evidence from inference; tasks are navigable but not replaced.
- **Testing:** relation integrity/self-loop/idempotency, provenance separation, permission- and visibility-filtered traversal, depth caps, neighborhood pagination, graph→paper context deep link, Workspace AI evidence-tier tests, performance benchmark at target scale.
- **Risks:** unbounded traversals; unapproved predicate proliferation; graph library choice (select in P5); topic canonicalization deferred to P2 must land before typed Topic edges; large-Workspace rendering performance.

### 11.8 Phase P6 — Advanced AI-assisted research (Workspace AI)

- **Objective:** assist the workflow without making AI the product.
- **Dependencies:** P2–P5; existing LLM/embedding/worker primitives (P1-T05/T06).
- **Files:** extensions to `lib/embedding/task-handler.ts`, `lib/llm*`, new suggest/assist endpoints; optional `PaperChunk/PaperEmbedding` if ADR-10 is revisited.
- **Migrations:** only if vector persistence is approved; keyed by `(paperId,model,dimensions,chunkIndex)`.
- **API:** relation suggestions, finding extraction drafts, literature-review outlines — all drafts requiring human acceptance.
- **Frontend:** "suggest" actions inside tree/graph/paper/task views.
- **Security:** all outbound calls through `safeFetchUrl`; credentials remain envelope-encrypted and destination-bound; no document text or keys in task payloads/activity metadata.
- **Acceptance:** suggestions are opt-in, attributable as AI-generated, and never auto-commit knowledge relations without review.
- **Testing:** suggestion quality smoke tests, credential/SSRF regression tests, idempotency tests.
- **Risks:** reintroducing RAG-first product framing; unvalidated model output polluting the graph.

**v2 addition — Workspace AI assistant (D-17/D-18, P0 v4 §0V.7–0V.8):** P6 also delivers the Workspace-level research intelligence assistant. It answers questions over authorized collective knowledge (e.g. "which papers support this finding?", "what has the team learned?", "which topics have received little attention?") and must separate (1) member-recorded findings, (2) synthesized conclusions, and (3) AI hypotheses/recommendations — never presenting (3) as (1). Answers carry traceable source references and obey Workspace isolation and D-02 visibility. Paper AI and Workspace AI are two complementary scopes (P0 §0V.8), not competing implementations. This work depends on P5's relation/provenance model; the assistant cannot write verified knowledge without human acceptance (D-13).

---

## 12. Risks and Technical Debt

| # | Risk / debt | Severity | Evidence | Mitigation |
|---|---|---|---|---|
| R1 | Single-workspace auth (`findFirst`, `userId`-only session) blocks the whole vision | **Critical** | `auth.ts:19-22`, `session.ts:7-9`, `bootstrap:16-22` | Phase P1 atomic refactor with central context + IDOR tests |
| R2 | All contributions shared; no personal ownership | High | `view-mode.ts:4-8`, `annotations/route.ts:88-97`, no visibility field in schema | ADR-02; SQL-level visibility; behavior-preserving backfill |
| R3 | No hierarchy/relation model; tree & graph would be greenfield | High | schema inventory; `lib/topics.ts:5-21` | ADR-03/04; generic node + edge table |
| R4 | Human tasks could be wrongly merged into the machine queue | High | `BackgroundTask` design (`task-state.ts`, `worker.ts`) | ADR-05; separate domain, keep `lib/background` untouched |
| R5 | Contribution activity declared but not emitted | Medium | `activities.ts:16-20`, only task/embedding call sites | Emit on all mutations in P3/P4 |
| R6 | Global paper/file bytes; cross-workspace access semantics implicit | Medium | `schema.prisma:148-175,364-377`, `file/route.ts:19-31` | ADR-06; explicit asset ownership policy and tests |
| R7 | Library filtering scales only to hundreds of papers | Medium | `library/page.tsx:95-100,117-120` | Add full-text/trigram index when needed; cursor pagination for new endpoints |
| R8 | No graph/tree dependency or prototype | Medium | `apps/web/package.json:12-29`; component grep | Prototype in P5 before committing to a library; depth caps |
| R9 | No member removal / role change / workspace delete | Medium | members page and API inventory | P1 scope |
| R10 | Uncommitted P1-T03–T07 work (29 modified + 19 untracked paths at baseline) is substantial and unprotected by a commit | Medium | Git baseline in §14 | Do not commit per task rules; ensure later phases start from a preserved tree; coordinate with owner |
| R11 | No integration tests against a real DB; behavior verified via mocks | Medium | test suite uses in-memory Prisma fakes (e.g. `app/api/tasks/route.test.ts`) | Add integration coverage for tenancy-critical paths |
| R12 | User deletion cascades authored contribution history away | Low/Medium | `schema.prisma:408,452` | Author snapshots / ownership transfer in P3 |
| R13 | Documentation convention mismatch (no `docs/` dir) — **resolved** by the later consolidation | Low (historical) | repository root listing at assessment time | Resolved: all docs now under `paper-viewer/docs/` and `docs/` is no longer gitignored; no further action |
| R14 | UNVERIFIED performance and production behavior | Low | no live DB/prod inspection | Validate with benchmarks and a staging tenant in P1/P5 |

---

## 13. Open Product Questions

1. Can any user create workspaces, or only an owner/admin? Is there a limit? Can a user belong to zero workspaces? (ADR-01)
2. Are personal annotations/notes truly private — even from workspace owners/admins? Is sharing reversible? (ADR-02)
3. What is the distinction between a **project**, **collection**, **topic**, and **folder**? Are they one hierarchy with different kinds, or separate concepts? (ADR-03)
4. When a paper is uploaded by a member, are its bytes private to that workspace or shared across all workspaces that save the same canonical paper? (ADR-06)
5. Who may review and approve a human research task? Can a task be assigned to more than one member, or across workspaces? (ADR-05, P4)
6. Which graph predicates are in the initial vocabulary, and may users define their own? Are relations directional and typed only, or do they carry weights/confidence? (ADR-04)
7. Are "findings" human-authored only, or may AI extract draft findings that a human accepts? (P3/P6)
8. What retention period applies to activity/contribution history and to soft-deleted content? Is an immutable compliance audit log required? (ADR-08)
9. Should workspace context be part of every URL, or is a session-based switcher preferred? (ADR-09)
10. Is there a concrete retrieval/RAG query that justifies persisting vectors in the near term, or should graph relations remain the primary knowledge structure? (ADR-10)
11. Should the flat `tags`/`topics` vocabulary be migrated into `KnowledgeNode` topics, and what happens to existing digest preferences (`ResearchPreferences.topics`)?
12. How should contribution attribution behave when a member leaves the workspace or is deleted?

**v2 product-vision questions (P5/P6 — all `PROPOSED`, none `APPROVED`; see P0 v4 §15.1):**

13. Is the recommended relational model accepted — canonical typed entities + a typed `KnowledgeRelation` edge table + read-time graph projection, with **no** universal generic `KnowledgeNode` store? (D-12)
14. Which node and relationship types are in the initial approved vocabulary? The §0V.3 candidate lists are illustrative, not exhaustive. (D-04b/D-13)
15. What is the human-review workflow for AI-suggested relationships, and what evidence/explanation fields are required before an edge is "verified"? (D-13)
16. Which interactions are personal vs. visible to the Workspace, and is `Contribution` modeled as attribution + Activity or as a first-class entity? (D-15)
17. What context should the Paper Workspace receive and display when entered from a graph relationship? (D-16)
18. What evidence/citation standard must Workspace AI answers meet, and which questions are out of scope? (D-17/D-18)
19. Which graph visualization library is chosen, and what are the accepted depth/node-count caps for large Workspaces? (D-14)

---

## 14. Final Recommendations

1. **Start with tenancy, not features.** The multi-workspace context refactor (P1) is the prerequisite for every pillar; treat it as the project's critical path and highest-risk change.
2. **Preserve what already works.** The library/annotation/comment system, role policy, SSRF layer, credential encryption/destination binding, worker state machine, and activity sanitization are production-quality foundations. Extend them; do not rewrite them in the same change as a new feature.
3. **Make ownership explicit.** Add `visibility`/`ownerId` to contributions and backfill as workspace-shared to preserve behavior; enforce in SQL, never in a cookie or post-fetch filter.
4. **Model tree and graph over one substrate.** A generic `KnowledgeNode` plus a typed `KnowledgeRelation` edge table gives both views the same entities and keeps Postgres as the single source of truth — no Neo4j without a measured need.
5. **Keep human tasks and machine jobs separate.** Reuse the background system's *patterns* (state machine, idempotency, sanitization, activity events) but not its tables, enums, or worker.
6. **Emit contribution history.** The `Activity` table exists but is nearly unused; wiring it into every mutation is a comparatively cheap change that unlocks the vision's "history of discussions and contributions".
7. **Sequence pragmatically:** P0 decisions → P1 workspace → P2 knowledge → P3/P4 in parallel → P5 graph → P6 AI assists. Gate P6 on a concrete retrieval need; keep AI assistive and human-reviewed.
8. **Do not weaken P1-T03–P1-T07 guarantees.** Every new outbound call uses `safeFetchUrl`; every new credential path uses existing envelopes and destination binding; no secrets, document text, or webhook URLs in task payloads or activity metadata.
9. **Treat the v2 P5 vision as one integrated capability (P0 v4 §0V).** Graph engine, interactive map, activity/contribution visibility, Paper Workspace navigation, Workspace AI and task integration ship as connected parts of one product. Keep knowledge / activity / tasks separate, keep AI suggestions unverified until reviewed, and only require the minimum foundational contracts from P1–P4 rather than pulling P5 implementation forward.

---

## 15. Repository Areas Inspected

- **Structure/config:** root listing, `package.json`, `pnpm-workspace.yaml`, `apps/web/package.json`, `docs` convention check.
- **Database:** full `packages/db/prisma/schema.prisma` (574 lines), initial foundation migration, P1-T05 background/activity migration, migration directory inventory (28 SQL migrations).
- **API:** auth/session/signed-cookie and permission helpers; workspace bootstrap, invitations create/accept, members page; papers list/upload/file/analyze/annotations/comments; tasks, activities; settings LLM (incl. P1-T07 fix), embedding, preferences, notifications; cron routes; SSRF tests.
- **Frontend:** `app-shell`, `top-nav`, dashboard layout/library/paper/members pages, annotation/comment/paper components, view-mode logic, dependency list.
- **Background:** worker, store, config, task-state, handlers, serialize, sanitize, activities, embedding task handler, `scripts/task-worker.ts`.
- **Security:** `safe-fetch-url.ts`, `encryption.ts`/`llm-key-store.ts` (via P1-T06/T07 files), destination binding, paper-access helpers, `../EMBEDDING_ARCHITECTURE.md`, `../DEPLOYMENT.md`, `../BACKGROUND_TASKS.md`, `../../README.md`.
- **Not inspected (unverified):** running database contents, live deployment/runtime behavior, production tenant data, external systems, and any code outside `paper-viewer`. No tests were executed as part of this read-only assessment; test counts cited are from the prior P1-T07 phase record.

---

## 16. Git State and Safety Verification

**Initial state (recorded before inspection):**

| Item | Value |
|---|---|
| Branch | `feat/llm-api-key-encryption` |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` |
| Commit | `81edda5 fix(security): bind LLM credentials to provider destination` |
| Status | 48 entries: 29 modified tracked files, 19 untracked paths |
| Diff stat | `29 files changed, 1036 insertions(+), 140 deletions(-)` |
| `git diff --check` | Clean |

Untracked inventory at baseline included: `.dockerignore`, `BACKGROUND_TASKS.md`, `Dockerfile`, `EMBEDDING_ARCHITECTURE.md`, `docker-compose.prod.yml`, `apps/web/app/api/activities/`, `apps/web/app/api/health/`, `apps/web/app/api/papers/ssrf.test.ts`, `apps/web/app/api/settings/embedding/`, `apps/web/app/api/tasks/`, `apps/web/lib/background/`, `apps/web/lib/embedding/`, `apps/web/lib/safe-fetch-*.ts`, `apps/web/scripts/task-worker.ts`, and the P1-T05/T06 migration directories.

**Safety record:** no `git reset`, `clean`, `checkout`, `stash`, `restore`, commit, push, or any destructive operation was run. No dependency install, schema/migration edit, or source/config/Docker change was made. The only write was the creation of this report.

**Final verification (at the time of the original assessment):** branch and HEAD unchanged; `git status --short` still reported exactly the same 48 entries (29 modified tracked files + 19 untracked paths) as the baseline; `git diff --stat` still reported `29 files changed, 1036 insertions(+), 140 deletions(-)`; `git diff --check` clean. No existing source file was modified. The only new file was this report, which was **gitignored** at that time (`.gitignore:10: docs/`) and therefore did not appear in `git status`.

**Current state (after the later documentation-consolidation instruction):** all Markdown docs now live under `paper-viewer/docs/`, the `docs/` ignore rule has been removed from `.gitignore`, and these documents are no longer ignored. No commit, push or staging has been performed; the repository owner can add them when ready. Branch, HEAD and the pre-existing uncommitted application work remain unchanged.

---

## 17. Addendum — P0-T03 consistency note

This assessment is a historical, read-only snapshot. The ADRs in §10 were written before product decisions existed and retain their original "[Needs product clarification]" / "[Can decide now]" wording. They are **not** superseded in place; `P0-product-decisions.md` (now v4; v3 was P0-T03) is the authoritative, implementation-ready contract. Where the two documents differ, the P0 contract governs P1. Specifically:

| P1-T08 passage | P0 v3 position |
|---|---|
| §3.6 / ADR-06 "decide explicitly whether uploaded PDF bytes may be read by any workspace that saves the same canonical paper" | Decided as `PROPOSED` direction D-06: uploaded bytes are **Workspace-owned**, and P0-T03 additionally **prohibits public object access** (§3.3.1 of the P0 document). Storage keys or a `workspaceId` column alone are not confidentiality. |
| §8.3 risk 2 "may be acceptable (shared external material)" | No longer open for user uploads: cross-Workspace byte and derived-artifact access is prohibited and must be regression-tested in P1. |
| §9.2 / ADR-08 "add a separate append-only `AuditEvent` only ... if compliance requires it" | Replaced by the `PROPOSED` two-log model D-08: Activity Feed plus append-only Audit Log, with exact retention and audit fate still `NEEDS PRODUCT OWNER INPUT`. |
| ADR-01 "[Needs product clarification] on who may create workspaces" | Addressed by `PROPOSED` D-01 (any authenticated user, no quotas in this phase) and P0-T03 C-01 (creation needs no existing membership or resolved context). |
| ADR-09 route-bound recommendation with session as transitional default | Refined by `PROPOSED` D-09: route-authoritative context with a session default that can never override it. |
| §13 Open Questions 1, 2, 4, 8, 9 | Answered as `PROPOSED` directions in P0 v3; the remaining product-owner questions are tracked in P0 §15 and remain unresolved. |
| §11.3 Phase P3 "share/unshare endpoints" | P0 v3 C-03: P1 has no sharing; P2/P3 may ship one-way `PERSONAL → WORKSPACE`; unshare is `DEFERRED` pending reference/artifact/comment/audit analysis. |

No Mermaid diagram in this assessment requires correction; the target model (shared `KnowledgeNode` substrate, typed relational `KnowledgeRelation`, separate human tasks) is unchanged as of P0-T03. **The v2 product-vision update (§18) refines the graph node model; see §18 below.**

---

## 18. Addendum — v2 product vision: Interactive Knowledge Graph & Workspace Intelligence

> **Status:** `PROPOSED` product direction, recorded for this historical assessment. This addendum does not rewrite the §1–§17 snapshot. The authoritative, implementation-ready contract is `P0-product-decisions.md` v4 §0V and decisions D-12–D-19. No decision in this addendum is `APPROVED`.

### 18.1 Relationship to this assessment

The v2 vision expands P5 (§11.7) from "typed relations between findings" to four integrated subsystems plus Workspace AI and Research Task integration. The earlier baseline remains as history; §11.7.1–§11.7.8 and §11.8 carry the expanded definition. The P0 v4 contract governs where this snapshot and the v2 direction differ.

### 18.2 Minimum foundational contracts required from P1–P4

P5 implementation is **not** moved into P1. Earlier phases provide only these contracts:

| Phase | Minimum contract P5 depends on |
|---|---|
| **P1** | Workspace isolation (`getWorkspaceContext`, composite tenant FKs); canonical `Paper` + `WorkspacePaper` ownership; `PaperChatMessage.workspaceId` / `PaperAnalysis` relations; Activity + Audit emission; D-02 visibility semantics recorded; worker tenant re-verification. |
| **P2** | `KnowledgeNode` tree substrate; canonical `Topic` home (D-03b flat-tag migration); `Note` ownership and `PERSONAL`/`WORKSPACE` visibility; per-resource `ownerId`/`visibility` columns. |
| **P3** | `Finding` semantics (author, evidence, visibility); Notes/Annotations contributions emit Activity; Contribution attribution approach settled (D-15). |
| **P4** | `ResearchTask` (D-05a) can reference research entities (paper/finding/topic) by `(workspaceId, id)`; human task domain kept separate from `BackgroundTask`. |

If a contract is missing, P5 must degrade gracefully (e.g. omit Topic edges until `Topic` is canonical) rather than reimplement an earlier phase's entity.

### 18.3 Consolidated P5 scope

1. Knowledge Graph data model and relationship engine (D-12/D-13).
2. Graph query and traversal APIs (bounded, paginated).
3. Interactive Workspace graph visualization (D-14).
4. Research activity and contribution integration (D-15).
5. Navigation into the existing Paper Workspace (D-16).
6. Workspace AI integration (D-17/D-18; AI surfaces in P6).
7. Research Task integration (D-19).
8. Authorization, provenance and evidence traceability (D-07/D-13/D-17).

### 18.4 Historical notes preserved

- The model "shared `KnowledgeNode` substrate + typed `KnowledgeRelation`" (ADR-03/ADR-04 in §10) was the v1 assessment recommendation. D-12 now recommends typed canonical entities + `KnowledgeRelation` + a read-time projection, and explicitly does **not** use a universal `KnowledgeNode` as every entity's store. `KnowledgeNode` remains the P2 tree substrate only.
- No decision was promoted to `APPROVED`; the candidate node/relationship lists are illustrative. Open items are in P0 v4 §15.1 and §13 questions 13–19 of this assessment.

### 18.5 Git safety

This addendum and the §11.7/§11.8/§13/§14 edits are documentation-only. No source, schema, migration, API, frontend, test, dependency or runtime configuration was changed; no commit, push, stage, reset, clean, stash or branch switch was performed; all pre-existing uncommitted work was preserved. The later documentation consolidation moved the docs under `paper-viewer/docs/` and removed `docs/` from `.gitignore` (an explicit user instruction), but made no further code or configuration changes and performed no Git write operations.
