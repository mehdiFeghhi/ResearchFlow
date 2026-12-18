# Technical Assessment — Collaborative AI Research Workspace

> **Historical audit (2026-11-21) — not a current architecture decision.** This document is preserved as the pre-Phase-1 assessment. Its pgvector recommendations and diagrams describe the audit date and are **superseded in direction** by the approved Qdrant direction (`D-37`, 2026-11-30). PostgreSQL remains canonical; Qdrant is a derived, rebuildable index; Qdrant infrastructure/topology is `D-38` (`DECISION REQUIRED`). See `architecture/P0-product-decisions.md` §0E.2 and `architecture/QDRANT_ALIGNMENT.md`. Do not implement pgvector as the target store.
>
> **Later delivery (2026-12-02):** the audit predates the delivered phases. Research Library L1a is **`PASS` for WORKSPACE-only** (`PRIVATE` not activated; `TASK_PARTICIPANTS` not implemented; L1b not started). The P4 human research-task workstream (this audit's Phase 6) is **`CLOSED WITH DOCUMENTED GATE`** (T06 decision-gated/not started). Roadmap Phase 5 (Reading Reports/Findings/Discussions; this audit's Phase 4) is **`PARTIAL`**: the Citation/Conversation substrate is absent and citation/AI-answer publishing is blocked. The Knowledge Graph remains **`PROPOSED`** and unimplemented (this audit's "Phase 5", the roadmap's Phase 7 / P0 P5). These statuses do not retroactively make the audit's recommendations approved.

**Repository audited:** `paper-viewer` (github.com/tshi92/paper-viewer), branch `main` @ `f68223d`
**Audit date:** 2026-11-21
**Method:** Source-level inspection of all application code (27,301 lines of TypeScript across 4 workspace projects), database schema and 23 migrations, CI configuration, and deployment manifests. Verification performed by running `pnpm -r lint` (typecheck: **clean**), `pnpm -r test` (unit: **286/286 passing**), and inspecting the git tree (**unmodified** — no source code, migrations, or configuration were changed during this audit).
**License:** AGPL-3.0 (network copyleft — any modified version served over the network must publish its source; directly relevant to the product plan).

---

## 1. Current Architecture

### 1.1 Technology stack (as implemented)

| Layer | Technology | Evidence |
|---|---|---|
| Framework | Next.js 16.5 (App Router), React 19.2, TypeScript 5.9 | `apps/web/package.json`, `next.config.mjs` |
| API | Next.js Route Handlers (37 routes under `app/api/*`) — **not** a separate backend service | `find apps/web/app/api -name route.ts` |
| Database | PostgreSQL 16 + Prisma 6 (schema-first, 23 migrations) | `packages/db/prisma/schema.prisma` |
| Object storage | S3-compatible (MinIO locally) **or** Vercel Blob (production); dual-path abstraction | `packages/storage/src/pdf-storage.ts`, `apps/web/lib/pdf-snapshot.ts` |
| PDF rendering | `pdfjs-dist` 4.4.168 (preview) + `react-pdf-highlighter` 8.0.0-rc.0 (annotated reader) | `pdf-reader.tsx`, `pdf-annotator.tsx` |
| PDF text extraction | `unpdf` (pure-JS), **not Docling** | `apps/web/lib/pdf-extract.ts` |
| LLM access | Raw `fetch` to OpenAI-compatible `/chat/completions`; no SDK | `apps/web/lib/llm.ts` |
| Auth | Hand-rolled HMAC-SHA256 signed cookie + bcryptjs | `apps/web/lib/session.ts` |
| i18n | `next-intl`, zh/en, cookie + `Accept-Language` | `apps/web/i18n/request.ts` |
| Tests | Vitest (41 unit files) + Playwright (26 E2E specs) | `vitest.workspace.ts`, `apps/web/tests/` |
| Deploy | Vercel (crons, Blob) + Neon Postgres as designed target; Docker Compose for **local services only** | `vercel.json`, `docker-compose.yml` |

### 1.2 Architecture style

A **well-structured modular monolith**:

```
apps/web            Next.js app: pages (18), API routes (37), components (50), lib (36 modules)
packages/core       Pure domain logic: permissions, labels, llm-config, upload-validation, notify
packages/db         Prisma schema + client + migrations
packages/storage    S3 object-storage helpers (stateless, no Prisma import)
```

Dependency direction is clean: `web → core/db/storage`, `db → core`. `packages/core` is deliberately Prisma-free and testable in isolation. Server Components do data access directly via Prisma; Client Components talk to Route Handlers over `fetch`. There is **no** queue, **no** WebSocket layer, **no** background worker process — all asynchronous work runs inside Vercel Cron route handlers (`daily-digest`, `researchers`, `pdf-snapshots`) or inline in request handlers using `after()`.

**Key architectural fact:** concurrency control is handled at the database level with claim/lock patterns (digest run lock `lockedAt`, first-writer-wins analysis, unique-constraint idempotency, claim-before-send for Feishu) rather than with Redis — even though **Redis is declared in `docker-compose.yml` and never used anywhere in the code** (verified by grep). It is dead infrastructure.

---

## 2. Component Inventory

### 2.1 Frontend (apps/web)

| Area | Components | Notes |
|---|---|---|
| **PDF reader** | `pdf-annotator.tsx` (1,143 lines — largest file in repo), `pdf-reader.tsx`, `pdf-controls.tsx`, `paper-preview.tsx` | Custom fork-wrapping of `react-pdf-highlighter` (`StablePdfHighlighter` subclass re-implements area selection for touch/keyboard, screenshot capture, highlight repainting) |
| **Paper workspace** | `paper-workspace.tsx` (525), `annotation-sidebar.tsx` (534), `comment-panel.tsx`, `comment-row.tsx`, `analysis-panel.tsx`, `paper-chat.tsx` | Tabbed sidebar: analysis / annotations / comments / chat; **annotations poll every 30 s** (`setInterval` in `paper-workspace.tsx`) |
| **Library** | `library/page.tsx` (467), `library-search.tsx`, `filter-dropdown.tsx`, `label-chip.tsx`, `reading-state-chips.tsx` | Server Component with URL-driven filters |
| **Digest / discovery** | `today/page.tsx`, `digest-progress-banner.tsx`, `save-to-library-button.tsx` | |
| **Catalog** | `conferences/page.tsx`, `catalog-list.tsx`, `conference-sync-button.tsx` | |
| **Researchers** | `researchers-view.tsx` (691), `hot-topics-card.tsx`, `researcher-sync-button.tsx` | |
| **Settings** | `settings/*` — `llm-settings-form`, `notification-settings-form`, `password-settings-form`, `profile-settings-form`, `label-settings`, `language-settings-form` | |
| **Shell / auth** | `app-shell.tsx`, `top-nav.tsx`, `mobile-nav.tsx`, login/bootstrap/invite/reset pages | |

**Quality observation:** component organization is flat (`components/` has 50 files, no subdirectories). This is manageable today but will not scale to the larger feature set; grouping by feature domain is a low-risk reorganization, not a rewrite.

### 2.2 Backend (37 Route Handlers)

- **Auth (5):** login, logout, forgot-password, reset-password, bootstrap (one-time owner creation)
- **Papers (16):** `papers` (list/upload), `discover`, `ingest` (API-key webhook), `[paperId]`: `save`, `remove`, `file`, `download`, `proxy-pdf`, `arxiv-pdf`, `analyze`, `chat`, `annotations` (+`[annotationId]`, `area-image`), `comments` (+`[commentId]`), `labels`, `reading-state`
- **Workspace (7):** `settings/{llm,notifications,password,preferences,profile}`, `workspace/labels` (+`[labelId]`), `members/invitations`
- **Invitations (1):** `invitations/[token]/accept`
- **Cron (3):** `daily-digest`, `researchers`, `pdf-snapshots` — all Bearer-`CRON_SECRET` gated with constant-time compare, 404 when secret unset
- **External sync (2):** `conferences/sync`, `researchers/sync` — admin/owner role gated

### 2.3 Shared libraries (`apps/web/lib`, 36 modules)

Notable, reusable building blocks: `llm.ts` (retry/timeout/JSON-mode/thinking-disable), `llm-config.ts` (DB-over-env resolution), `daily-digest.ts` (856 lines — the whole pipeline incl. locks), `pdf-snapshot.ts` (pinning + pruning), `paper-text.ts` (4-channel text retrieval + cache), `conference-sync.ts` (827), `researcher-sync.ts`, `adaptive-pool.ts` (LLM concurrency adaptation on 429), `prompts.ts`, `library-dedup.ts`, `paper-identity.ts`, `permissions.ts` (in core), `cron-auth.ts`, `view-mode.ts`, `workspace-rotation.ts`.

---

## 3. Database Model

23 models in `schema.prisma`. Core relationships:

```
User ──< WorkspaceMembership >── Workspace ──< Invitation
  │                                    │
  │                                    ├──< WorkspacePaper >── Paper (GLOBAL, shared across workspaces)
  │                                    │        │
  │                                    │        ├──< Annotation ──< AnnotationLabel >── Label
  │                                    │        ├──< Comment (threaded, optional annotationId)
  │                                    │        ├──< ReadingStateRecord (per user)
  │                                    │        └──< WorkspacePaperLabel >── Label
  │                                    ├──< LlmConfig (1:1, API key in plaintext)
  │                                    ├──< ResearchPreferences (1:1)
  │                                    ├──< PaperDirection (LLM classification, per workspace)
  │                                    └──< ResearcherDigest (monthly issue, immutable seal)
  │
  ├──< PaperChatMessage (per user, per paper — no workspaceId!)
  ├──< PasswordReset (token hash, single-use)
  └──< PaperAnalysis (paperId + optional workspaceId — structured AI intro)

Paper ──< PaperFile (S3 objectKey, sha256, pageCount, status)
      ──< PaperFileExtract (1:1, flat text cache, 100k char cap)
      ──< ConferenceEntry (venue/year — global catalog)
      ──< ResearcherPaper >── Researcher (global researcher index)

DailyDigest (workspaceId+date unique, paperIds[], pendingPaperIds[], lockedAt mutex)
```

**Design decisions worth preserving:**

1. **`Paper` is global; `WorkspacePaper` is the per-workspace join** with `state` (visible/archived), `tags`, `importedById`. Cross-workspace dedup via `@@unique([source, sourceId])`, `@@unique([doi])`, `@@unique([arxivId])`. This is the correct shape for "one global bibliographic identity, with private files and derived representations owned per workspace." Do not read the audit's "one copy of the PDF" wording as cross-workspace byte sharing: the later approved `D-06c`/`D-22` rules make private files, document versions, extraction outputs, chunks, embeddings and citations Workspace-owned. Global Paper identity never authorizes another Workspace's content.
2. **Annotations and Comments hang off the composite FK `(workspaceId, paperId)`** → `WorkspacePaper`, so deleting a paper from a library cascades exactly the right rows.
3. **Idempotency by unique constraint** everywhere (digest day, analysis first-writer, direction classification, label names) — a mature pattern to extend.
4. Token secrets stored as **SHA-256 hashes** (`Invitation`, `PasswordReset`) — correct.
5. `Annotation.position` is `Json` holding a `react-pdf-highlighter` `ScaledPosition` — **coordinates are only valid against pinned PDF bytes**, which is exactly why `pdf-snapshot` pinning exists.

**Schema gaps for the target product:** no project/folder hierarchy, no report/finding entities, no knowledge-graph tables, no task/assignment tables, no chunk/embedding tables (no `pgvector`), no session-revocation table, no audit log, no `workspaceId` on `PaperChatMessage`, no member-role-change or membership-revocation path (roles are set at invite time and never altered afterward).

---

## 4. Existing Capabilities (verified in code, not README)

| # | Target capability | Status | Evidence |
|---|---|---|---|
| 1 | Collaborative workspaces/projects | **Partial** — single workspace per deployment in practice: `getCurrentUser()` does `findFirst({userId})` on memberships with **no workspace switcher UI**, so a user with 2 memberships gets an arbitrary one. No "project" entity exists at all. | `lib/auth.ts:19` |
| 2 | Hierarchical research organization (tree) | **Missing** — flat labels + free-text tags only | `schema.prisma` Label/WorkspacePaper.tags |
| 3 | Paper management & collaborative reading | **Implemented** — library, dedup across 3 sources, save/archive, per-user reading state, filters/search, labels, who-saved-it | `library/page.tsx`, `library-dedup.ts` |
| 4 | PDF viewing, highlighting, annotations, discussions | **Implemented (strong)** — text + area highlights, label coloring, per-annotation threads, paper-level threaded comments, moderation rules, pinned snapshots, outline/TOC, zoom, area screenshots served via dedicated route | `pdf-annotator.tsx`, annotations/comments routes, 6 E2E specs |
| 5 | AI paper analysis, configurable OpenAI-compatible API | **Implemented** — per-workspace base URL/model/API key (DB over env fallback), masked key exposure, "test connection" with SSRF guard, structured intro fields (summary/motivation/problem/method/keyFindings/whyItMatters), first-writer-wins + regenerate, streaming chat with 20-message history | `llm.ts`, `llm-config.ts`, `settings/llm/route.ts`, `analyze/route.ts` |
| 6 | Document extraction with Docling | **Missing** — extraction is `unpdf` flat text (`extractText, mergePages:true`) with a 100k-char DB cache; no layout, no tables, no figures, no per-page structure | `pdf-extract.ts`, `paper-text.ts` |
| 7 | RAG with verifiable citations to page + region | **Missing** — chat stuffs `paperContent.slice(0,60000)` into a single system prompt; no chunking, no embeddings, no vector store, no citation objects. Grep for `embedding/vector/chunk/pgvector/citation` returns nothing relevant. | `chat/route.ts:75-82` |
| 8 | Structured research reports & findings | **Missing** — the closest artifact is `PaperAnalysis` (a per-paper intro, not a report, not a finding, not cross-paper) | `schema.prisma:147` |
| 9 | Knowledge graph across papers/areas | **Missing** — nearest thing is `PaperDirection` (workspace-local LLM classification into hard-coded direction IDs in `lib/researchers.ts`), which is a taxonomy, not a graph | `schema.prisma:213` |
| 10 | Task assignment & progress tracking | **Missing** — no task/assignment/progress entities anywhere; `ReadingStateRecord` is a reading status, not a task | full-text grep |

**Also implemented and relevant:** daily arXiv digest pipeline with lock/claim idempotency, Feishu push, conference catalog sync from GitHub, researcher tracking + monthly hot-topics issue, invitation-only membership with hashed single-use links, password reset, en/zh i18n, AGPL license.

**Documented-but-absent / misleading claims to be aware of:** README badges advertise "Vercel + Neon" as *the* deployment; Docker Compose exists **only for local Postgres/Redis/MinIO** — there is **no Dockerfile and no app container** (§9). `docker-compose.yml` ships Redis that no code uses. `.env.example` still says "Kimi file_id" era defaults (`LLM_BASE_URL=https://api.moonshot.ai/v1`, `LLM_MODEL=kimi-k2.5`) while `env.ts` defaults to `deepseek-v4-pro` — inconsistent but harmless.

---

## 5. Missing Capabilities (gap analysis vs. the 10 product goals)

1. **Multi-workspace + project hierarchy** — no project entity, no tree, no workspace switcher; membership model supports multiple workspaces but the app assumes exactly one.
2. **Docling extraction** — no Python runtime anywhere in the repo; extraction pipeline is JS-only.
3. **RAG layer** — no chunking, no embeddings, no vector extension, no retrieval, no citation type. Chat is full-text-in-prompt (60k chars).
4. **Citation UX** — no mechanism links an AI answer to a page/region; the closest existing primitive is `Annotation.position` + the "jump to annotation" E2E (`annotation-jump.spec.ts`), which is exactly the rendering primitive a citation needs.
5. **Reports & findings** — no document model, no editor, no link from findings → papers/annotations.
6. **Knowledge graph** — no nodes/edges, no cross-paper relation extraction, no visualization surface.
7. **Tasks & assignment** — no task model, no assignee, no progress rollup.
8. **Member administration** — cannot change a member's role or remove a member after invite (no route touches `WorkspaceMembership` for update/delete); no invitation revoke/list endpoint (only accept).
9. **Realtime collaboration** — 30-second polling for annotations/comments; no presence, no live cursors.
10. **Self-hosted app container** — no Dockerfile; cron requires an external scheduler hitting a Bearer endpoint (documented workaround only).
11. **Operational basics** — no rate limiting on login/LLM routes, no audit log, no backup story for MinIO/Blob beyond "it's your bucket", no `pgvector`, no health endpoint.

---

## 6. Technical Risks

### Security

| # | Risk | Severity | Detail |
|---|---|---|---|
| S1 | **No rate limiting anywhere** — login, password reset, chat, analyze are all unlimited | High | `grep ratelimit` finds nothing; bcrypt cost 12 slows login somewhat but reset-token and LLM-cost abuse are unbounded. Self-hosting makes this the deployment's own exposure. |
| S2 | **Session cookie never expires and cannot be revoked** — no `maxAge`/`expires`, no server-side session record | Medium | Stolen cookie = permanent access until `AUTH_SECRET` rotation. `PasswordReset`/`Invitation` set a good precedent (`usedAt`, `expiresAt`) to copy. |
| S3 | **LLM API key stored in plaintext** in `LlmConfig.apiKey` | Medium | Masked in API responses (`maskApiKey`) but any DB read = key leak. Acceptable short-term; envelope encryption with `AUTH_SECRET`-derived key is a contained fix. |
| S4 | **13 routes use raw `zod.parse`** → malformed body throws → generic 500 instead of 400 | Low | e.g. `chat/route.ts:43`, `annotations/route.ts:113`. Availability/UX, not a breach. |
| S5 | **`PaperChatMessage` has no `workspaceId`** — scoping is `(paperId, userId)` only | Low | Works today because chat requires `WorkspacePaper` membership; becomes a cross-tenant leak vector the moment papers are shared across workspaces. Fix before multi-workspace. |
| S6 | **SSRF surface is real but partially guarded** — LLM test endpoint enforces `https://` and won't attach the stored key to a new host; but `proxy-pdf`/`fetchPdfFromUrl` fetch **user-supplied URLs** with `redirect:"follow"` and no IP/host blocklist (only ACM/IEEE denylist) | Medium | A member can point the server at internal `http://169.254.169.254` or `http://minio:9000`. Needs a private-IP/loopback/metadata blocklist before wider exposure. |
| S7 | **No CSRF token** | Low | Mitigated in practice: mutations are POST/PATCH/DELETE with `SameSite=Lax` cookies and JSON bodies (cross-origin `fetch` won't carry the cookie without CORS approval). Acceptable; keep it that way when adding routes. |
| S8 | **Cron/ingest secrets are Bearer-compared with `timingSafeEqual`** | ✅ Positive | Good pattern, already correct. |

### Architectural / scalability

| # | Risk | Detail |
|---|---|---|
| A1 | **Everything runs in request handlers / serverless cron** | Docling extraction, embedding, graph building, and report rendering are all *long, memory-heavy* jobs. Vercel Hobby's function limits (already strained: `maxDuration=300` on chat/analyze) cannot host them. This is the single biggest driver of the recommended architecture (§7). |
| A2 | **`pdf-annotator.tsx` at 1,143 lines** is a fork-plus-patch of `react-pdf-highlighter@8.0.0-rc.0` (a *release candidate*) | Upgrading the library or extending annotation types is high-friction. The subclass is well-commented, but it is the highest-risk file in the repo. |
| A3 | **`Annotation.areaImage` stores base64 PNG data-URLs in Postgres** (up to 500 KB each) | DB bloat; should move to object storage as files grow. |
| A4 | **Flat `components/` (50 files)** and **26k-line `apps/web`** | Not urgent, but feature work in §8 should introduce domain folders to avoid a 100-file flat directory. |
| A5 | **Annotation collaboration = 30 s polling** | Fine for a reading group, insufficient for "collaborative" claims; upgrade path is SSE (already streaming in chat) rather than WebSockets. |
| A6 | **Redis in Compose is unused** | Either delete it or (recommended) use it for rate limiting + job queue — do not carry dead services into production compose. |
| A7 | **AGPL-3.0** | Any fork you host must publish modified source to its users. If the product is proprietary, a license strategy must be settled *before* derivation. |
| A8 | **E2E suite requires a full running stack** (Playwright `webServer: pnpm dev` + Postgres + MinIO + seeded data) and is **not in CI** — CI runs typecheck + unit only | Regressions in UI flows will not be caught automatically. |

### What is *not* a risk (verified strengths to build on)

- Clean package boundaries and a genuinely Prisma-free `core` package.
- Consistent permission helpers (`canManageWorkspaceSettings`, `canDeleteAnnotation`, `canModifyComment`) used at every mutation.
- Token hashing, constant-time secret comparison, enumeration-safe login errors, shared password policy module.
- Idempotency-by-unique-constraint discipline; claim/lock patterns for all concurrent jobs.
- 286 passing unit tests + 26 E2E specs + clean typecheck on a fresh install.
- Documented, reasoned comments explaining *why* (rare and valuable — preserve this culture).

---

## 7. Recommended Architecture

### 7.1 Principle: extend the monolith, add one worker plane — no microservices

**Justification.** The existing modular monolith is coherent, well-tested, and correctly factored (`core` is pure, `storage` is stateless). The product's new demands (Docling, embeddings, graph build, report rendering) are *compute* problems, not *service-boundary* problems. Splitting into microservices would introduce network failure modes, distributed transactions over a schema that already encodes idempotency in constraints, and an operational burden (multiple deployables, service discovery) that directly contradicts "self-hosted" for a research group. The failure mode to solve is "long jobs don't fit in a request handler" — that is solved by **one worker process sharing the same codebase**, not by service decomposition.

**Implementation implications.** One new deployable (`apps/worker` or a `WORKER_MODE` entry in the existing app), same Prisma schema, same `packages/*`. On Vercel the worker can be skipped (cron routes keep working); in Docker Compose the worker runs as a second container of the same image.

### 7.2 Target topology

```
┌─────────────────────────────────────────────────────────────────┐
│  Docker Compose (self-hosted)          Vercel (existing path)   │
│                                                                 │
│  ┌──────────────┐  ┌──────────────┐   ┌──────────────────────┐  │
│  │ app (Next.js)│  │ worker       │   │ Next.js functions    │  │
│  │  - pages     │  │  - Docling   │   │  - existing routes   │  │
│  │  - API routes│  │  - embed     │   │  - cron routes       │  │
│  │  - SSE       │  │  - graph     │   │  (worker jobs degrade│  │
│  └──────┬───────┘  │  - reports   │   │   to cron-triggered)  │  │
│         │          └──────┬───────┘   └──────────┬───────────┘  │
│         ▼                 ▼                      ▼              │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │ PostgreSQL 16 + pgvector   (single source of truth)      │   │
│  │  - existing 23 tables                                    │   │
│  │  - + project tree, report/finding, graph, task,           │   │
│  │    chunk/embedding, session tables (new migrations)      │   │
│  └──────────────────────────────────────────────────────────┘   │
│  ┌───────────────┐  ┌───────────────────────────────────────┐   │
│  │ MinIO / S3    │  │ Redis (optional: rate-limit + job     │   │
│  │ PDFs + blobs  │  │ queue; already in Compose, currently  │   │
│  │               │  │ unused)                               │   │
│  └───────────────┘  └───────────────────────────────────────┘   │
│  ┌───────────────┐                                              │
│  │ docling sidecar│  Python, HTTP, internal-only, no DB access  │
│  └───────────────┘                                              │
└─────────────────────────────────────────────────────────────────┘
        External: OpenAI-compatible LLM (per workspace) · arXiv ·
                  GitHub csconf-papers · Feishu webhook · Resend
```

**Why a Docling sidecar rather than in-process:** Docling is Python; the app is Node. Options evaluated:

| Option | Verdict |
|---|---|
| In-process (node bindings) | ❌ Docling has no production Node binding; `docling` → `docling-serve` is the supported path. |
| Full microservice with its own DB | ❌ Contradicts §7.1; splits the transactional story. |
| **Stateless HTTP sidecar, no DB, called by worker** | ✅ Keeps one source of truth, one schema, one deployable app image + one Python image. Internal network only. |

**Justification:** the sidecar is *infrastructure*, like MinIO — it holds no product state and encodes no business rules. All orchestration, persistence, and permission checks stay in the TypeScript worker where the existing test suite applies.

### 7.3 Recommended additions (each with justification & implications)

**R1 — Project tree + multi-workspace session (goal 1 & 2)**
- *What:* `Project` model (`id, workspaceId, parentId, name, order`, adjacency-list tree) + `WorkspacePaper.projectId?` (nullable — null = library root, preserving all existing rows); session carries `workspaceId` explicitly (signed into the HMAC payload) with a switcher in `AppShell`.
- *Why:* adjacency list + recursive CTE is the simplest tree that Prisma/Postgres handle natively; nullable `projectId` means **zero data migration risk** for existing libraries. Signing `workspaceId` into the session removes the `findFirst` ambiguity (risk: none — same `getSessionPayload` plumbing).
- *Implications:* new migration (additive only); `getCurrentUser` changes signature (touch every route — do it once, mechanically); labels/prefs/LLM config are already workspace-scoped so they follow automatically. Hierarchy depth cap (e.g. 5) enforced in `core` to keep UI and CTEs simple.

**R2 — Docling extraction pipeline (goal 6)**
- *What:* worker calls sidecar → structured JSON (page-aware text blocks, tables, figures, headings) → new `PaperDocument`/`DocumentBlock` tables (page number, block order, bbox, text) → replaces `PaperFileExtract` as the chat source; keep the old cache as fallback.
- *Why:* page- and bbox-aware blocks are the **prerequisite for R3** — a citation that cannot name a page and a region is not verifiable. `unpdf`'s `mergePages:true` destroys exactly that information. Backfill lazily (on first open) rather than in one migration.
- *Implications:* one new container; ingestion becomes async (status enum on `PaperFile` already exists: `uploaded/processing/ready/failed` — extend rather than add); the existing `analyze` route's `maxDuration=300` pattern shows the current ceiling; all callers of `getPaperText` keep working via an adapter.

**R3 — RAG with verifiable citations (goal 7)**
- *What:* chunk `DocumentBlock`s (page-preserving) → embeddings via the **same OpenAI-compatible endpoint** the workspace already configures (most support `/embeddings`; where they don't, fall back to lexical BM25 over `DocumentBlock` — see fallback note) → `pgvector` on the existing Postgres → retrieve top-k → answer with a strict citation schema → render citations with the **existing annotation jump mechanism** (`annotation-jump.spec.ts` proves the primitive: scroll-to-page + highlight region).
- *Why pgvector, not a vector DB:* one database to back up, one transactional boundary with citations and papers, no new service — consistent with §7.1 and with "self-hosted". Chunk rows store `page`, `bbox`, and `text` so every citation is *verifiable against the pinned PDF bytes* (the snapshot feature already guarantees the bytes don't drift).
- *Fallback:* if the configured provider has no embeddings endpoint, ship lexical retrieval first (Postgres `tsvector` over blocks) — RAG quality drops but citations still work, and the retrieval interface stays swappable.
- *Implications:* new migration with `CREATE EXTENSION vector` (note: requires superuser or pre-enabled extension on Neon — pre-flight check needed); chat route switches from "60k chars in prompt" to "retrieved blocks + citation tokens"; UI adds citation chips → click → jump. `LlmConfig` may need an optional `embeddingModel` column.

**R4 — Reports & findings (goal 8)**
- *What:* `Report` (workspaceId, projectId?, title, status) + `Finding` (reportId, body, authorId) + `Citation` join (`findingId → documentBlockId | annotationId | paperId`, with quoted text). Markdown body, rendered by the **existing** `markdown-renderer.tsx`.
- *Why this shape:* findings are the atom that the knowledge graph (R5) connects; citations reusing `Annotation`/`DocumentBlock` IDs means a finding points at the *same* addressable region a human highlight uses — no parallel coordinate system.
- *Implications:* additive migrations; reuse `Comment`-style threading for discussion on findings; permissions reuse `canModifyComment` semantics.

**R5 — Knowledge graph (goal 9)**
- *What:* `GraphNode` (workspaceId, kind: paper|finding|topic|researcher, refId) + `GraphEdge` (fromId, toId, kind: cites|extends|contradicts|supports|related, provenance: `llm|human`, confidence). Populated by an LLM pass over findings + `PaperDirection`/`Label` taxonomy; visualized read-only first (existing `react-markdown`-era stack → add one graph view component).
- *Why relational, not Neo4j:* the graph is per-workspace and small (hundreds–thousands of nodes); Postgres handles recursive queries fine at that scale, and a graph DB would be the first unnecessary microservice. Provenance column keeps LLM-inferred edges distinguishable from human assertions — essential for a research tool's credibility.
- *Implications:* one migration; graph build runs in the worker; edges are append-only with unique `(fromId,toId,kind,provenance)` for idempotent rebuilds — mirroring the digest's seal pattern.

> **v2 P5 product-vision update (PROPOSED, not APPROVED):** R5 above is the original audit-era scope (finding nodes + finding edges, read-only view). It is preserved as history. The v2 vision (P0 v4 §0V; D-12–D-19; ADR-016–020) expands this into an integrated capability: a relational Knowledge Graph Engine over typed canonical entities (including the existing `Paper`) with provenance-bearing `KnowledgeRelation` edges and a read-time graph projection — **not** a universal generic `KnowledgeNode` table — plus an interactive per-Workspace graph map, a Research Activity & Contribution Layer (distinct `ReadingProgress` / `ReadingActivity` / `Annotation` / `Note` / `Finding` / `Contribution`), navigation into the existing Paper Workspace, Workspace AI with evidence/inference separation, and Research Task integration. Relationships distinguish human-created from AI-suggested and never auto-verify AI output. No new database system is introduced. Phase labels differ across documents: this audit's **Phase 5**, the roadmap's **Phase 7** and the P0/assessment **P5** are the same capability.

**R6 — Tasks & progress (goal 10)**
- *What:* `Task` (workspaceId, projectId?, title, assigneeId?, status: todo|doing|done, dueAt?, linkedTo: paperId|findingId|reportId?) + per-member progress rollups computed in queries.
- *Why now:* smallest of the features; the membership/permission layer already supports assignee validation (`WorkspaceMembership` lookup). Keep status transitions in `core` (pure, testable) like `paper-status.ts` does today.
- *Implications:* additive migration; notifications reuse `notify.ts`; no new infrastructure.

**R7 — Security hardening (pre-requisite, do first)**
- Rate limiting (Redis already in Compose, currently unused → use it; in-memory fallback for Vercel) on login/reset/chat/analyze.
- Session `maxAge` + server-side revocation table (copy `PasswordReset.usedAt` pattern).
- `safeParse` sweep across the 13 raw `.parse` call sites.
- SSRF blocklist (loopback/RFC1918/link-local/metadata) for `fetchPdfFromUrl`/`proxy-pdf`.
- Move `LlmConfig.apiKey` to envelope encryption; move `areaImage` to object storage.
- *Justification:* every R1–R6 feature multiplies the attack surface of these holes; hardening first avoids re-touching routes twice.

**R8 — Containerize the app (goal: self-hosted)**
- *What:* multi-stage `Dockerfile` (builder → runner, Node 22, `prisma migrate deploy` on boot) + Compose service wiring app + worker + Postgres(+pgvector) + MinIO + sidecar; drop unused Redis *or* put it to work per R7; add a `docker-compose.prod.yml` with secrets instead of the current hard-coded `minioadmin`.
- *Why:* today "self-hosted" means "run these 6 shell commands and own your own process supervisor"; a compose file with an app image is the actual deliverable for a research group. Crons move to the container's scheduler or a `ofelia`/`supercronic` sidecar calling the existing Bearer endpoints — the endpoints already exist and are correctly guarded.
- *Implications:* one Dockerfile, no code changes (the app already binds `0.0.0.0` in `dev`); CI gains a image-build job.

### 7.4 What to extend vs. rewrite — explicit inventory

| Extend as-is (do not rewrite) | Why |
|---|---|
| `pdf-annotator.tsx` + annotation/comment routes | Fullest, best-tested feature; citation rendering plugs into its jump/scroll primitive |
| `llm.ts` / `llm-config.ts` / `adaptive-pool.ts` | Already provider-agnostic OpenAI-compatible with retry/throttle; embeddings calls slot in |
| `daily-digest.ts` lock/claim patterns | Proven idempotency model — copy it for graph builds and extraction |
| `paper-text.ts` retrieval chain | Becomes the adapter over `PaperDocument` without touching callers |
| `permissions.ts` + `cron-auth.ts` + token hashing | Correct security primitives; extend with session revocation |
| `WorkspacePaper`/`Paper` global-vs-workspace split | Exactly the right tenancy model for the product |
| `markdown-renderer.tsx`, `next-intl` i18n, settings forms | Directly reusable by reports/UI additions |
| Prisma migrations (23, all additive-style) | Continue the pattern; never edit applied migrations |

---

## 8. Proposed Implementation Roadmap

> Order is dependency-driven: security and tenancy first (everything else touches those routes), then the data foundation (extraction) that RAG and reports both consume.

### Phase 0 — Hardening & self-host container (1–2 weeks)
R7 (rate limits, session expiry/revocation, safeParse sweep, SSRF blocklist, key encryption) + R8 (Dockerfile, prod compose, cron scheduler, remove/repurpose Redis).
*Exit criteria:* app runs end-to-end via `docker compose up`; login is rate-limited; `pnpm test` + new security unit tests green.

### Phase 1 — Workspaces, projects, tree (2–3 weeks)
R1: `Project` tree, `WorkspacePaper.projectId`, signed `workspaceId` session, workspace switcher, project navigation UI (tree view in library/sidebar), membership admin (role change + removal — currently missing entirely).
*Exit criteria:* a user can belong to 2 workspaces and switch; papers can live in a nested project; existing libraries unaffected (nullable column, no backfill).
*Risk:* `getCurrentUser` signature change touches all 37 routes — do it as one mechanical PR with typecheck as the safety net.

### Phase 2 — Docling extraction pipeline (2–3 weeks)
R2: sidecar image, worker process, `DocumentBlock` schema, async status machine on `PaperFile`, lazy backfill, adapter in `paper-text.ts`.
*Exit criteria:* a newly opened paper produces page-aware blocks; chat falls back gracefully when extraction is pending/failed; `unpdf` path retained as fallback.
*Risk:* sidecar cold start + CPU cost — batch and cache by `sha256` (the hash already exists on `PaperFile`).

### Phase 3 — RAG with verifiable citations (3–4 weeks)
R3: pgvector migration (+ Neon pre-flight), chunking from blocks, embedding calls through `resolveLlmConfig`, retrieval endpoint, citation schema in chat, citation-chip → jump-to-page/region UI, lexical fallback.
*Exit criteria:* every answer carries ≥1 clickable citation that lands on the exact quoted page region in the pinned PDF; a test asserts citation→page correctness against fixture PDFs (fixtures already exist in `tests/fixtures/`).
*Dependency:* Phases 1–2 (block data + tenancy).

### Phase 4 — Reports & findings (2–3 weeks)
R4: Report/Finding/Citation models, editor (markdown reuse), discussion via Comment patterns, export (PDF/Markdown), permissions.
*Exit criteria:* a finding can cite an annotation, a document block, or a paper, and the citation resolves.

### Phase 5 — Knowledge graph (2–3 weeks) — expanded in v2
R5 (historical baseline): node/edge schema, LLM extraction worker job with provenance, idempotent rebuild, read-only graph view (filter by kind/confidence), deep-links into papers/findings.
*Exit criteria (baseline):* graph renders per workspace; every edge shows provenance; rebuild twice → no duplicates.

**v2 expansion (PROPOSED):** this phase is not a single table or view. It now spans the Knowledge Graph Engine, graph query/traversal APIs, an interactive Workspace graph map with progressive disclosure, activity/contribution integration, navigation into the existing Paper Workspace, Workspace AI integration, Research Task integration, and authorization/provenance/evidence traceability. Minimum contracts are required from earlier phases (workspace isolation; canonical Paper ownership; Note/Annotation ownership and visibility; Finding semantics and contribution activity; ResearchTask references), but P5 implementation is **not** moved into P1. See P0 v4 §0V and the roadmap's Phase 7 / P5 for full scope, acceptance criteria and dependencies.

### Phase 6 — Tasks & progress (1–2 weeks)
R6: Task model, assignment (member picker from `WorkspaceMembership`), status board per project, progress rollups on Today page, notifications via existing `notify.ts`.
*Exit criteria:* assign a task to a member from a paper/finding; board reflects status; weekly progress visible.

### Phase 7 — Collaboration polish (parallelizable, ongoing)
SSE-based live annotation updates (replace 30 s polling — chat already proves SSE works here), presence indicators, `areaImage` → object storage, E2E suite into CI (compose-based service container), component folder grouping.
*Justification for last:* it improves an already-shipped feature; it blocks none of Phases 1–6.

### Cross-cutting gates (every phase)
1. Never edit an applied migration — additive migrations only.
2. Keep `packages/core` Prisma-free; new domain rules go there with unit tests.
3. Keep the README-claim discipline: features land in code + tests before they are documented.
4. AGPL obligation: publish modified source to your users if the deployment is a modified fork — settle the licensing question before Phase 1 if the product will be proprietary.

---

## Appendix A — Audit verification log

| Check | Result |
|---|---|
| `pnpm install --frozen-lockfile` (fresh) | ✅ clean |
| `pnpm -r lint` (tsc across 4 packages) | ✅ clean |
| `pnpm -r test` | ✅ 286/286 (web 247, core 30, db 7, storage 2) |
| Git tree modified by audit | ❌ none (`git status` clean) |
| Migrations modified | ❌ none (23 applied migrations untouched) |
| E2E (26 Playwright specs) | ⚠️ not executed — requires live stack (Postgres/MinIO/dev server); documented as CI gap (A8) |
| Docling / embeddings / vector / citation code | ❌ confirmed absent by full-text search |
| Redis usage in code | ❌ confirmed absent (Compose declares it; nothing imports it) |
| Dockerfile for app | ❌ confirmed absent |

## Appendix B — Numbers

- 27,301 lines TypeScript (apps/web + packages), 26,487 in apps/web alone
- 37 API route files · 18 pages · 50 components · 36 lib modules
- 23 Prisma models · 23 migrations · 6 enums
- 41 unit test files (286 tests) · 26 E2E specs (~90 tests) · CI = typecheck + unit only
- Largest files: `pdf-annotator.tsx` (1,143), `daily-digest.ts` (856), `conference-sync.ts` (827), `researchers-view.tsx` (691)
