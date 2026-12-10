# System Architecture — Collaborative AI Research Workspace

**Status:** Target architecture blueprint with dated implementation amendments (P1, Research Library L1a, P4/P5). Historical design text is preserved and annotated where the delivered implementation differs.
**Basis:** Source-level audit of `paper-viewer` @ `f68223d` + direct re-validation of every claim used below.
**Companion docs:** `DATA_MODEL.md`, `DOCUMENT_INTELLIGENCE.md`, `AI_RAG_ARCHITECTURE.md`, `SECURITY_DESIGN.md`, `DEVELOPMENT_ROADMAP.md`, `IMPLEMENTATION_PLAN.md`, `ARCHITECTURAL_DECISIONS.md`.

## P1 Workspace Foundation — implementation amendment (2026-11-22)

**Central tenancy resolver.** `apps/web/lib/workspace-context.ts` exposes `getWorkspaceContext()`, `requireWorkspaceContext()`, `requireWritableWorkspaceContext()` and `getAuthenticatedUser()`. Resolution order: signed session → route workspace id (authoritative) → session default hint → earliest ACTIVE membership. Membership status, workspace status (`ACTIVE`/`ARCHIVED`) and `deletedAt` are re-checked on every call; non-members get `404` with no fallback. Archived workspaces resolve with `writable: false` (reads allowed, writes `403`). No cross-request caching. `auth.ts#getCurrentUser()` is now a thin compatibility wrapper over the resolver — no direct `workspaceMembership.findFirst({where:{userId}})` remains.

**API surface.** New `/api/workspaces` (create/list; context-free), `/api/workspaces/switch` (re-validates then updates the signed default hint and clears the view-mode cookie), and `/api/w/[workspaceId]/…` for read/rename/archive/soft-delete/restore, members, invitations, ownership transfer, audit and private-file replace/delete. Existing routes are extended through the resolver rather than duplicated. `POST /api/invitations/[token]/accept` now supports existing users (membership only, no second account).

**Private storage.** `apps/web/lib/private-storage.ts` writes S3/MinIO objects under workspace-prefixed keys and Vercel Blob objects with `access: "private"` under `workspaces/<id>/papers/<id>/<sha>.pdf`; only the opaque pathname is stored on `WorkspacePaper.blobUrl`. All reads go through authenticated routes that verify object ownership. Extracted text is cached by `(ownerWorkspaceId, paperId)`. A legacy migration script (`scripts/migrate-legacy-files.ts`) copies public objects to private keys, revokes the originals, clears legacy URLs and verifies anonymous access fails.

**Workers.** `createWorker` accepts an injected `validateWorkspace` check; `scripts/task-worker.ts` supplies `verifyTaskWorkspace`, which re-verifies at execution time that the workspace exists, is ACTIVE, is not deleted, and that any referenced `paperId` is still in that workspace's library. Graceful shutdown, claim/heartbeat/stale-recovery semantics and the worker state machine are unchanged.

**Frontend.** Zero-workspace users are redirected to `/onboarding`; a workspace switcher in `AppShell` lists memberships and switches via `/api/workspaces/switch`; the members settings page gains workspace-scoped role change, removal and invitation revocation controls.

## Research Library L1a — implementation amendment (2026-12-02)

> **Status:** **L1a `PASS` for the WORKSPACE-only release** (`RESEARCH_LIBRARY_L1A_11_CLOSURE_REPORT.md`, L1a-11R.1). This is delivered implementation, not a proposed component. `PRIVATE` is **not activated**, `TASK_PARTICIPANTS` is **not implemented**, and L1b has **not started**.

**Catalog model.** `LibraryResource` is the Workspace-owned catalog/access wrapper for one saved paper, unique per `(workspaceId, paperId)` and structurally tied to `WorkspacePaper(workspaceId, paperId)`. `Paper` remains the global bibliographic identity; a resource never makes the global Paper private and never grants access to another Workspace's bytes or derived content. L1 is paper-backed only (`category = PAPER`). `LibraryResourceTask` and `LibraryResourceProject` are append-only, soft-removal reference history; they do not copy content, create a `DocumentVersion`, or grant access. `WorkspacePaper.projectId` remains a separate home filing.

**Authorization composition.** A single server-side resolver (`apps/web/lib/library-access.ts`) is the policy source. It is applied to `/library`, paper/reader and private file routes, annotations/comments/labels/reading state/chat/analysis, retrieval scopes, Topic/Project pages, Task/deliverable surfaces, Activity and save/remove/upload paths. Every request resolves the route Workspace and requires ACTIVE membership; denial is `404`/empty, not an existence oracle. Background/deferred callbacks and the worker re-check the Workspace, paper link, ACTIVE `WORKSPACE` resource and current scope at execution time.

**Access scopes.**

| Scope | Status | Behavior |
|---|---|---|
| `WORKSPACE` | **APPROVED + IMPLEMENTED** | Any ACTIVE member reads; owner or `OWNER`/`ADMIN` manages core metadata/archive/ownership; any ACTIVE member curates Topics; no access outside the Workspace |
| `PRIVATE` | **APPROVED DESIGN — NOT ACTIVATED** | If activated, owner-only with no admin override; no new shared references; no creation/transition path exists in L1a |
| `TASK_PARTICIPANTS` | **APPROVED DESIGN — NOT IMPLEMENTED** | Fails closed; L1b requires `TaskManager` and the exhaustive `Creator ∪ Active Assignees ∪ Task Manager` resolver; no role-only admin access |

**No new runtime plane.** Research Library uses the existing Next.js app, `packages/core` rules, Prisma/PostgreSQL and private object storage. It adds no second reader, upload pipeline, service, vector store, Agent or graph component. Archive is the only retirement; there is no hard delete/purge/cross-Workspace sharing.

### Delivery status cross-check (committed evidence, 2026-12-02)

| Workstream | Status |
|---|---|
| Phase 2 | **PASS** |
| Phase 3 / T3-1 | T3-0 **PASS**; T3-1 schema **IMPLEMENTED**; extraction/chunking/embeddings/Qdrant **not implemented** |
| P4 | **`CLOSED WITH DOCUMENTED GATE`**; T01–T05/T07/T08 **DONE**; T09 closure complete; **P4-T06 `DECISION-GATED / NOT STARTED`** |
| P5 | **`PARTIAL`**; Citation/Conversation substrate absent; citation attachment/resolution and AI-answer publishing **BLOCKED**; T5-5 gated/partial |
| Research Library L1a | **`PASS` for WORKSPACE-only**; `PRIVATE` **not activated**; `TASK_PARTICIPANTS` **not implemented**; L1b **NOT STARTED** |
| Qdrant | `D-37` approved direction; `D-38` **`DECISION REQUIRED`**; **not implemented** |
| Agent Runtime / Hermes | Approved direction/requirements; `D-40` **resolved for v1 by M0-R1**; `D-44`–`D-47` details **`DECISION REQUIRED`**; **no runtime implemented** |
| Knowledge Graph | `D-12`–`D-19` **`PROPOSED`**; no graph database or generic `KnowledgeNode` |
| Research lineage | `D-21`/ADR-021 **`REGISTERED — NOT APPROVED`**; no `DERIVED_FROM` schema/UI |
| Time Tracking / Solidtime | Assessment only; `UD1`–`UD13` unresolved; **no implementation** |

## 2026-11-30 amendment — Document Intelligence, Qdrant and Agent Runtime

> **Status:** APPROVED ARCHITECTURAL DIRECTIONS (`D-33`–`D-47`) with technical details still open. This amendment extends the target topology; it does not implement anything. Historical sections below are preserved and annotated where their wording conflicts.

**New architectural planes.**

1. **Document Intelligence hierarchy plane.** PostgreSQL stores a canonical, Workspace-owned, arbitrary-depth document element hierarchy and typed intra-document relationships, plus extraction/semantic-enrichment provenance and user corrections. LLM semantic enrichment is additive and optional; source evidence is never replaced. This is **document-level** intelligence, not the cross-paper Knowledge Graph (`D-33`–`D-36`, ADR-029/030/037).
2. **Derived vector plane.** **Qdrant** is the intended vector store, replacing the pgvector direction. It is a derived, rebuildable index; PostgreSQL remains canonical. Hybrid retrieval keeps `D-10b` (independent dense + lexical, RRF, compatibility filters, lexical fallback) and adds hierarchy/relationship candidates (`D-37`, ADR-031, `QDRANT_ALIGNMENT.md`).
3. **Agent Runtime plane.** A server-side ResearchFlow Agent Runtime adapts Hermes **Agent Core** behind a ResearchFlow-owned adapter. Each user has an independent Agent identity with private Skills and hybrid memory (global personal + Workspace-scoped research memory). Workspace access is only through server-authorized tools (`D-39`–`D-47`, `AGENT_RUNTIME_ARCHITECTURE.md`).

**Boundary rule.** Three structures must remain distinct: (a) intra-document element hierarchy/relationships; (b) the research Topic tree; (c) the cross-paper Knowledge Graph. They are not one graph model (`SYSTEM_ARCHITECTURE.md` §6.3).

---

## 1. Design principles

These are the rules every decision in this blueprint obeys:

1. **Extend, don't rewrite.** The existing modular monolith is coherent, tested (286 unit + 26 E2E specs), and correctly factored. New capabilities attach to it.
2. **One deployable app, one worker plane, no domain microservices.** Compute-heavy work moves out of request handlers into a worker process *sharing the same codebase and schema*. A derived vector index (Qdrant) and the Agent Runtime are infrastructure planes, not domain services (2026-11-30 amendment; see above).
3. **PostgreSQL is the single source of truth for domain data.** Vectors live in a **derived, rebuildable Qdrant index** (`D-37`); the historical "including vectors (pgvector)" wording is superseded in direction. One canonical database/transactional boundary remains.
4. **Server-side authorization everywhere.** Client hints are never trusted; every mutation resolves membership and checks a `packages/core` permission predicate.
5. **Explicit relationships and constraints in the DB.** Polymorphic anchoring is expressed as nullable FKs + `CHECK exactly-one`, never as free-text ids or JSON blobs.
6. **Idempotency by unique constraint** (the pattern the codebase already uses) for every background job.
7. **Design for multi-tenancy from day one** — `workspaceId` on every new tenant-scoped row, enforced in SQL.

---

## 2. What exists today (verified)

### 2.1 Layout

```
apps/web            Next.js 15 App Router: 18 pages, 37 route handlers, 50 components, 36 lib modules
packages/core       Pure domain logic (Prisma-free): permissions, labels, llm-config, upload-validation, notify
packages/db         Prisma schema (25 models), client, 23 migrations
packages/storage    Stateless S3/MinIO helpers (pdf-storage, object-storage)
```

Dependency direction is clean: `web → core/db/storage`, `db → core`. `packages/core` is deliberately Prisma-free and unit-testable in isolation. Server Components read via Prisma directly; Client Components call Route Handlers over `fetch`.

### 2.2 Verified strengths to build on

| Strength | Evidence | Why it matters |
|---|---|---|
| Composite-FK tenancy | `Annotation`, `Comment`, `ReadingStateRecord` FK `(workspaceId, paperId) → WorkspacePaper` | Deleting a library entry cascades exactly the right rows; tenant scoping is structural, not by convention. |
| Idempotency by unique constraint | `DailyDigest(workspaceId,date)`, `PaperAnalysis`, `PaperDirection`, label names | Copy this for every new job. |
| Claim/lock concurrency | `DailyDigest.lockedAt` + `updateMany` conditional claim (`daily-digest.ts:384`) | Proven mutex model for background work. |
| Citation navigation primitive | `pdf-annotator.tsx` `scrollToId`/`scrollToPage`, registered via `registerScrollTo`/`registerScrollToPage`; proven by `annotation-jump.spec.ts` | Citations render by reusing this jump/scroll path — no new viewer work. |
| Provider-agnostic LLM layer | `llm.ts` (retry/timeout/JSON-mode/thinking-disable), `llm-config.ts` (DB-over-env), `adaptive-pool.ts` (429 backoff) | Embeddings slot into the same config + transport. |
| Token hashing + constant-time compare | `PasswordReset`/`Invitation` SHA-256 hashes; `cron-auth.ts` `timingSafeEqual` | Copy for session revocation and any new secret. |
| Content-addressed storage | `PaperFile.objectKey = workspaces/{ws}/papers/{paper}/files/{sha256}.pdf`, `sha256` column | Reuse for `Document`/`DocumentVersion` keys and extraction dedup. |
| PDF magic-byte check | `pdf-snapshot.ts` `looksLikePdf` (`%PDF` prefix) | **Already exists but is NOT applied to the upload path** — promote it to shared validation. |
| Streaming SSE | `chat/route.ts:162` `text/event-stream` | Reuse for citation events + future live updates. |
| `after()` background inline work | `save/route.ts:96,113` | Precedent for "respond fast, finish later" — the worker generalizes this. |

### 2.3 Verified gaps (re-confirmed during this design pass)

- **Single-workspace assumption:** `getCurrentUser()` (`auth.ts:19`) does `workspaceMembership.findFirst({ userId })` with no ordering and no `workspaceId` in the session payload. **44 route files** import `getCurrentUser`/`requireCurrentUser`, so the signature change is a mechanical but wide-reaching edit. No workspace-switcher UI exists.
- **No `workspaceId` on `PaperChatMessage`** — scoping is `(paperId, userId)` only; a cross-tenant leak vector the moment papers are shared. Must be fixed *before* multi-workspace ships.
- **No membership mutation path** — no route touches `WorkspaceMembership.update/delete`; roles are frozen at invite time, members cannot be removed.
- **Session never expires, cannot be revoked** — `session.ts` cookie has no `maxAge`/`expires`, payload is `{ userId }` only, no server-side record.
- **Rate limiting absent** — only LLM 429 *retry* handling exists (`LlmRateLimitError`), not request admission control.
- **LLM API key plaintext** in `LlmConfig.apiKey` (masked on read only).
- **SSRF:** `fetchPdfFromUrl` (user-supplied URL, `redirect:"follow"`, only an ACM/IEEE host denylist) and `proxy-pdf` (fetches `paper.pdfUrl` with `redirect:"follow"`) have no private-IP/loopback/metadata guard. The LLM *test* endpoint already enforces `https://` + refuses to attach the stored key to a new host — a partial guard worth generalizing.
- **Chat is not RAG:** `chat/route.ts` stuffs `paperContent.slice(0,60000)` into one system prompt; no chunking, embeddings, vector store, or citation objects.
- **Extraction is flat:** `pdf-extract.ts` uses `unpdf` with `mergePages: true`, destroying page/region structure; `PaperFileExtract` caches 100k chars.
- **No Dockerfile / app container**; `docker-compose.yml` declares Redis that **no code uses** (dead infra); `../DEPLOYMENT.md` self-hosting is 6 shell commands + an external cron.
- **CI gap:** typecheck + unit only; 26 Playwright E2E specs are not in CI (need live stack).
- **`Annotation.areaImage`** stores base64 PNG data-URLs (≤500 KB) in Postgres.

### 2.4 Corrections to the audit report

| Audit claim | Reality (verified) | Impact |
|---|---|---|
| "23 Prisma models" | **25 models** (6 enums) | Count only; no design impact. |
| "13 routes use raw `zod.parse`" | 13 `.parse(` matches, of which **3 are `JSON.parse`** → ≈10 genuine raw `zod.parse` | Sweep is slightly smaller than stated; still worth doing. |
| SSRF guard described as absent on LLM test | LLM test endpoint **does** enforce `https://` + key non-exfiltration (`settings/llm/route.ts:212-224`) | Reuse this pattern as the template for the general SSRF guard. |
| Recommends `GraphNode`/`GraphEdge` tables | The brief requires **`FindingRelation` as the first-class edge**; nodes are `Finding` rows | Simplification adopted — see §6.3 and `DATA_MODEL.md`. |

Everything else material in the audit was re-verified and holds.

---

## 3. Target topology

```
┌────────────────────────────  Self-hosted (Docker Compose — primary target)  ───────────────────────────┐
│                                                                                                        │
│  ┌──────────────────────┐   ┌──────────────────────┐   ┌────────────────────────────────────────────┐    │
│  │ app  (Next.js)       │   │ worker (Node, same   │   │ docling sidecar (Python, HTTP, internal)  │    │
│  │  pages + API routes  │   │  codebase/schema)    │   │  - Docling convert → structured JSON      │    │
│  │  SSE + citation jump │   │  - extract jobs      │   │  - NO DB, NO product logic                │    │
│  │  auth + RBAC         │   │  - embed jobs        │   │  - reached only by worker over private net │    │
│  └──────────┬───────────┘   │  - graph build       │   └───────────────────┬────────────────────────┘    │
│             │               │  - reports/digests   │                       │ HTTP (internal)             │
│             │               └──────────┬───────────┘                       │                             │
│             │                          │                                     │                             │
│             ▼                          ▼                                     │                             │
│  ┌──────────────────────────────────────────────────────────┐               │                             │
│  │ PostgreSQL 16 (canonical source of truth; no pgvector)    │◄──────────────┘                             │
│  │  - existing 25 tables                                    │                                            │
│  │  - + Project, ResearchArea, Document/Version/Chunk,       │                                            │
│  │    Embedding, ReadingReport/Finding/Relation, Discussion,  │                                            │
│  │    Task/Assignment, Citation, Conversation, Session,      │                                            │
│  │    AuditLog (new additive migrations)                    │                                            │
│  │  - + job queue via SKIP LOCKED on ExtractionJob table    │                                            │
│  └──────────────────────────────────────────────────────────┘                                            │
│  ┌───────────────────────┐  ┌───────────────────────────────┐                                            │
│  │ MinIO / S3            │  │ Redis (OPTIONAL — rate limit  │                                            │
│  │ PDFs + area images +  │  │ only; in-memory fallback if   │                                            │
│  │ derived blobs         │  │ absent. NOT used for queue.)  │                                            │
│  └───────────────────────┘  └───────────────────────────────┘                                            │
│  ┌───────────────────────┐                                                            external:          │
│  │ supercronic/ofelia    │  → calls existing Bearer-guarded /api/cron/* endpoints     · OpenAI-compat   │
│  │ (or host cron)        │                                                            LLM (per workspace)│
│  └───────────────────────┘                                                            · arXiv · GitHub   │
│                                                                                       · Feishu · Resend  │
└────────────────────────────────────────────────────────────────────────────────────────────────────────┘

Vercel path (legacy, kept working): Next.js functions + Vercel Cron. The worker-dependent features
(Docling extraction, embeddings, graph build) degrade to cron-triggered or are unavailable on Vercel;
see §5.3.
```

**2026-11-30 topology amendment (APPROVED DIRECTIONS; details open):**

```
┌──────────────────────────── Self-hosted primary target ────────────────────────────┐
│  app (Next.js) ── worker (same codebase/schema) ── docling sidecar (internal)       │
│        │                    │                                                       │
│        │                    ├── PostgreSQL (canonical: domain, hierarchy, memory,   │
│        │                    │    Skills, audit, embedding metadata)                   │
│        │                    ├── Qdrant (derived, rebuildable dense-vector index)      │
│        │                    ├── MinIO/S3 (private Workspace-owned bytes/blobs)        │
│        │                    └── Agent Runtime (server-side, shared, isolated user     │
│        │                         contexts) ── Hermes Core Adapter ── provider(s)      │
│        └── Agent API / authorized tools / SSE                                        │
└─────────────────────────────────────────────────────────────────────────────────────┘
```

- Qdrant is **not** a source of truth; it can be rebuilt from PostgreSQL + embeddings (`QDRANT_ALIGNMENT.md`).
- The Agent Runtime is a **new infrastructure plane**, not a new domain service; tool calls enforce ResearchFlow authorization (`AGENT_RUNTIME_ARCHITECTURE.md`).
- Both additions require infrastructure/ops decisions (`D-38`, `D-40`, `D-45`, `D-46`) and are not implemented by this document.

### 3.1 Why this shape

- **One app image + one Python sidecar image.** No service mesh, no distributed transactions, no schema sprawl.
- **The sidecar is infrastructure, like MinIO.** It holds no product state and encodes no business rules. All orchestration, persistence, and permission checks stay in TypeScript where the existing test suite applies.
- **The worker is a second process of the same codebase** (`apps/worker`), not a separate repo/service. It imports `packages/db`, `packages/core`, `packages/storage` — identical schema, identical permission predicates.
- **The queue lives in Postgres** (SKIP LOCKED claims on `ExtractionJob`) — see `ARCHITECTURAL_DECISIONS.md` ADR-003. This keeps enqueue transactional with the domain write that triggers it and adds *zero* new infrastructure.

---

## 4. Components and responsibilities

| Component | Responsibility | Does NOT do |
|---|---|---|
| **`apps/web` (Next.js)** | HTTP API, auth/session, server-side RBAC, page rendering, PDF viewer + annotations, SSE streaming, citation navigation UI. Enqueues background jobs; never runs long compute. | No Docling calls, no embedding loops, no graph builds. |
| **Research Library (implemented L1a)** | Workspace-scoped catalog/access layer over saved papers: single access resolver, `/library` catalog/detail, management, Task/Project reference history, archive/restore. | No second reader or upload pipeline; no `PRIVATE`/`TASK_PARTICIPANTS` activation; no hard delete, cross-Workspace sharing, agent or vector integration. |
| **`apps/worker`** | Long-running loop: claim jobs → run extraction/embedding/graph/report/digest handlers → persist → retry with backoff. Shares schema + `packages/*`. | No HTTP surface for users; no auth of its own (jobs carry `workspaceId` + `actorId`). |
| **`packages/core`** | Prisma-free domain rules: permissions, tree/graph invariants (depth caps, relation-kind validation), chunking strategy, citation validation, prompt assembly (pure functions). | No I/O, no Prisma. |
| **`packages/db`** | Prisma schema, client, migrations (additive only). | — |
| **`packages/storage`** | S3/MinIO get/put/del + object-key builders (content-addressed). | No business logic. |
| **Docling sidecar** | Stateless `POST /convert` → structured JSON (page-aware blocks, bboxes, tables, headings). | No DB, no auth of users, no persistence. |
| **PostgreSQL** | Canonical system of record: domain data, document hierarchy/elements/relationships, provenance, versions, embedding metadata, Agent identity/memory/Skills/sessions, FTS, job queue, audit. | Not a dense-vector index under the 2026-11-30 direction. |
| **Qdrant (intended, not implemented)** | Derived, rebuildable dense-vector index for approved representations, with mandatory Workspace/version/compatibility filters before results. | No canonical hierarchy/relationships/citations; no authorization source; no Qdrant-only truth. |
| **Agent Runtime (intended, not implemented)** | Server-side user Agent orchestration, context assembly, tool dispatch, memory/Skill integration behind a ResearchFlow-owned boundary. | No cross-user memory/Skill access; no prompt-based authorization; no canonical domain storage. |
| **Hermes Core Adapter (proposed)** | Replaceable adapter around adapted upstream Agent Core components. | No domain logic; no unstable-internal coupling; no whole-Hermes product surfaces. |
| **Redis (optional)** | Rate-limit counters only, when configured. In-memory fallback otherwise. | **Not** the job queue. |

### 4.1 Communication boundaries

| From → To | Protocol | Payload / contract |
|---|---|---|
| Browser → web | HTTPS, cookie session (HMAC + `Session` row) | JSON route handlers; `zod` `safeParse` → 400 |
| web → Postgres | Prisma (TCP) | Parameterized queries; tenant filter mandatory |
| worker → Postgres | Prisma + `SKIP LOCKED` claims | claim/lock + idempotency keys on `ExtractionJob` |
| worker → docling sidecar | HTTP POST (private network) | PDF bytes in, structured JSON out; timeout + bounded retries |
| worker → LLM | `fetch` OpenAI-compatible (`llm.ts`) | Chat + `/embeddings`; per-workspace config via `resolveLlmConfig` |
| web → LLM | same, streaming SSE | Token deltas + citation events |
| app/worker → MinIO/S3 | `@aws-sdk/client-s3` | Workspace-owned content-addressed object keys |
| worker → Qdrant (intended) | HTTPS/Qdrant client | Derived index; Workspace/version/compatibility filters; rebuildable |
| web → Agent Runtime | Internal authenticated service call | `userId` + server-resolved Workspace context; bounded request/response; no client-supplied authorization |
| Agent Runtime → tools | ResearchFlow service/tool interface | Server-side membership/visibility/tool authorization on every call |
| Agent Runtime → model provider | Provider abstraction | No domain/provider coupling; local/self-hosted transport policy `D-46` |
| cron scheduler → web | HTTPS `Authorization: Bearer CRON_SECRET` | Existing `cron-auth.ts` constant-time compare |

**Rule:** the sidecar is reachable *only* from the worker's private network and is never exposed through the app's public routes. The app never talks to Docling directly.

---

## 5. Runtime flows

### 5.1 PDF upload → extraction → RAG-ready (happy path)

```
1. POST /api/papers (multipart or URL)
   - validatePdfUpload + %PDF magic-byte check (promote from pdf-snapshot) + size cap
   - sha256 → Workspace-scoped content-addressed objectKey → putPdfObject (MinIO/S3, private)
   - create Paper (global identity; metadata dedupe) + WorkspacePaper
   - create Document (Workspace-owned, 1:1 WorkspacePaper) + DocumentVersion(v1) [same tx]
   - enqueue BackgroundTask(extract) + domain ExtractionRun                  [same tx]
   - respond 201 immediately (no blocking on Docling)
2. worker claims task → downloads bytes from MinIO → POST /convert to sidecar
   - sidecar returns layout blocks/elements (type, text, page, bbox, section path, table/figure/equation data)
   - persist ExtractionRun + pages/blocks + DocumentElement hierarchy (Workspace-owned) [tx]
   - optionally enqueue semantic enrichment (LLM-optional; additive, provenance-bearing)
3. worker builds structure-aware representations/chunks (page-preserving)
   - persist canonical representations; active pointer flips only after success
   - enqueue embedding/index task
4. worker embeds approved representation types via EmbeddingConfig
   - persist canonical embedding metadata in PostgreSQL
   - index derived vectors in Qdrant with Workspace/version/compatibility payload filters
5. chat / retrieval now has hierarchy-aware, page+region-aware, citable evidence
   - dense (Qdrant) + lexical + hierarchy/relationship candidates → RRF
```

**Failure rule:** Qdrant/embedding/LLM-enrichment failure must not lose canonical extraction or block lexical/hierarchy retrieval (`D-10b`/`D-37`). Historical versions/runs remain while dependencies exist (`D-26`).

### 5.2 Chat with verifiable citations

```
POST /api/papers/[paperId]/chat  (or project/workspace scope)
  → buildRetrievalScope(workspaceId, scope, scopeId) → allowed paperIds (RBAC)
  → hierarchy-aware retrieval: orient (paper/section summary) → select → bounded expand
  → hybrid candidates (Qdrant dense + Postgres lexical, RRF) + typed relationship traversal
  → assemble numbered context blocks [1..k] with hierarchy/evidence provenance labels
  → stream LLM via existing requestChatCompletions(..., stream:true)
  → validate model-emitted citation markers against retrieved representations/chunks
  → persist Conversation/Message + Citation rows (pinned version/run + element/chunk/page/bbox/quote)
  → SSE: token deltas + a final `citations` event
Client: citation chip → registerScrollToPage(page) + highlight bbox → existing jump path
```

### 5.3 Vercel (legacy) degradation

The worker cannot run as a long-lived process on Vercel. Therefore:

- Existing features (digest, researchers, snapshots) keep their Vercel Cron routes unchanged.
- New worker-only features (Docling extraction, embeddings, graph build) **require the worker**; on Vercel they report `extraction pending` and the UI shows a clear "run the worker" affordance. `unpdf` text remains the fallback for chat.
- This is documented as an explicit trade-off (ADR-007): **self-hosted + worker is the primary supported target** for the new intelligence features; Vercel remains a supported *reader/collaboration* deployment.

---

## 6. Cross-cutting concerns

### 6.1 Authorization model (server-side only)

```
WorkspaceRole = owner | admin | member          (existing)

canManageWorkspaceSettings(role)                → owner|admin   (existing: LLM, labels, invitations)
canRemovePaper(role)                            → any member    (existing)
canDeleteAnnotation / canModifyComment(role, isAuthor) → author|admin|owner (existing)

NEW predicates (packages/core/permissions.ts, Prisma-free + unit-tested):
  canManageProjects(role)        → owner|admin        (create/rename/archive Project)
  canManageResearchAreas(role)   → owner|admin        (create/rename/delete tree nodes)
  canAssignTasks(role)           → owner|admin        (assign to others)
  canEditReport/ Finding(role, isAuthor) → author|admin|owner  (mirror canModifyComment)
  canViewResearchOutput(role)    → any workspace member   (reports, findings)
  canManageAiConfig(role)        → alias of canManageWorkspaceSettings
```

**Project access (v1):** inherits workspace membership — `ProjectMembership` is **deferred** (see `DATA_MODEL.md` §4.3 and ADR-005). Every route resolves `workspaceId` from the session (never from the request body) and checks membership before touching project-scoped rows.

### 6.2 Tenant isolation rules

1. Every new tenant-scoped table carries `workspaceId` and is indexed on it.
2. Rows that belong to a paper keep the composite FK `(workspaceId, anchorPaperId) → WorkspacePaper` where applicable, so library deletion cascades correctly.
3. Document/Chunk/Embedding/Element access is **derived**: `canAccessPaper(workspaceId, paperId)` (existing) gates them; all document-derived rows carry `workspaceId`. Qdrant search additionally filters by Workspace, active document version/run/set and embedding compatibility **before** results are exposed.
4. Cross-tenant access attempts return **404** (not 403) to avoid existence oracles, matching current behavior.

### 6.3 Three structures — document hierarchy, research tree, cross-paper graph

> **2026-11-30:** the historical §6.3 described two projections (research tree + finding-only graph). The approved hierarchical document intelligence adds a **third, separate** structure. Do not conflate them.

```
 DOCUMENT HIERARCHY (Workspace-owned)        RESEARCH TREE (projection)              CROSS-PAPER KNOWLEDGE GRAPH
 ────────────────────────────────────        ─────────────────────────              ──────────────────────────
 DocumentElement.parentId (arbitrary depth)  Topic/ResearchArea.parentId            canonical typed entities
 + typed element relationships               + WorkspacePaper topic/project         + provenance-bearing
   (discusses/supports/defines/...)          + Task classification                  KnowledgeRelation edges
 + extraction/enrichment provenance          (classification/browsing)              (papers/topics/claims/findings)
 + page/bbox/version/run
```

- **Document hierarchy** answers "how is this paper structured, and what evidence relates to what?" It is scoped to one Workspace-owned document/version. It belongs to document intelligence (`D-33`–`D-36`) and is **not** a cross-paper graph.
- **Research tree** answers "where does this live?" (classification, browsing, filtering).
- **Cross-paper graph** answers "how do these papers/topics/claims/findings relate across the Workspace?" It remains governed by `D-12`–`D-19`/ADR-016–ADR-020.

They must not share one undifferentiated node/edge model. Intra-document element relationships are not `KnowledgeRelation` edges and do not become graph nodes by default. The historical finding-only graph (`Finding` + `FindingRelation`, ADR-006) remains the recorded baseline; the v2 typed graph projection is still `PROPOSED`.

> **v2 P5 update (PROPOSED, not APPROVED):** §6.3 describes the historical finding-only graph. The v2 product vision expands the graph to multiple node types (`Paper`, `Topic`, `Researcher`, `Note`, `Finding`, `Project`, `Research Task`) and adds an Interactive Workspace Graph Visualization, a Research Activity & Contribution Layer, navigation into the existing Paper Workspace, Workspace AI and task integration. The recommended model retains typed canonical entities (including the existing `Paper`) as the source of truth and adds a provenance-bearing typed `KnowledgeRelation` table plus a read-time graph projection — **not** a universal generic `KnowledgeNode` store (ADR-016 supersedes ADR-006's findings-only scope; P0 v4 §0V). Activities, personal reading state and task progress are explicitly *not* graph nodes. See `P0-product-decisions.md` §0V and `P1-T08-product-architecture-assessment.md` §11.7/§18.

---

## 7. Repository changes (planned)

```
apps/
  web/            (existing — extended)
  worker/         NEW  long-running job consumer (shares packages/*)
  agent-runtime/  PROPOSED  server-side Agent Runtime (Phase 10; not implemented)
services/
  docling/        NEW  Python sidecar (Dockerfile, FastAPI, /convert, /health)
  qdrant/         PROPOSED  derived vector store (deployment/topology D-38; not implemented)
packages/
  core/           extended: permissions, tree rules, chunking/representation, hierarchy/relationship rules, citation validation
  agent-core/     PROPOSED  ResearchFlow-owned Agent interfaces/adapters (D-40; not implemented)
  db/             extended: schema + additive migrations
  storage/        extended: area-image + derived-blob keys
docker-compose.yml          extended: app, worker, docling, postgres, qdrant (intended), minio, (redis optional), cron
docker-compose.prod.yml     NEW  secrets via env/file, no hard-coded minioadmin
Dockerfile                  NEW  multi-stage (builder → runner, Node 22, `prisma migrate deploy` on boot)
```

No existing package boundary is violated. `packages/core` stays Prisma-free. The `agent-runtime`/`agent-core`/`qdrant` entries are **PROPOSED**; no package or service is created by this document.

---

## 8. Deployment

| Concern | Decision |
|---|---|
| Primary target | Docker Compose: `app` + `worker` + `docling` + `postgres` + `qdrant` (intended) + `minio` + `cron`; Agent Runtime deployment `PROPOSED` |
| DB extension | **pgvector is no longer the intended store.** Do not add `CREATE EXTENSION vector` as a target requirement; Qdrant deployment/topology is `D-38` |
| Migrations | `prisma migrate deploy` on container boot (additive only; never edit applied migrations) |
| Cron | supercronic/ofelia → existing Bearer-guarded `/api/cron/*` (endpoints already correct) |
| Secrets | env / Docker secrets; never committed; `minioadmin` defaults replaced; Qdrant/Agent/provider credentials server-side |
| Health | new `/api/health` (db ping, sidecar ping, queue depth, Qdrant/Agent health `PROPOSED`) |
| CI | typecheck + unit + **image build** + (stretch) compose-based E2E |

---

## 9. Explicit non-goals (v1)

- No domain microservices, no graph DB (Neo4j), no Kubernetes requirement. **2026-11-30 exception recorded:** Qdrant is an intended **derived** vector index (not a source-of-truth domain service), and the Agent Runtime is an intended server-side infrastructure plane. Both require separate infrastructure decisions; this is not authorization to implement them.
- No realtime presence/cursors in v1 (SSE live annotations are a later polish phase).
- No per-project membership/permissions in v1 (`ProjectMembership` deferred).
- No rewriting of `pdf-annotator.tsx` (1,143 lines) or the annotation/comment E2E suite.
- No whole-Hermes product integration; no automatic Skill sharing; no automatic/cross-Workspace memory promotion; no cross-paper graph expansion from document elements (2026-11-30).
- No `PRIVATE` or `TASK_PARTICIPANTS` Library activation, no L1b Task Manager, and no cross-Workspace/public Library sharing (L1a remains WORKSPACE-only).
- **Time Tracking / Solidtime is an assessment only, not an adopted component or implementation.** `SOLIDTIME_REUSE_AND_INTEGRATION_ASSESSMENT.md` records unresolved decisions `UD1`–`UD13`; no time-entry schema, API, UI or Solidtime deployment exists.

See `ARCHITECTURAL_DECISIONS.md` for full rationale and trade-offs of each decision.
