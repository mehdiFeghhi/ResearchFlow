<h1 align="center">ResearchFlow</h1>

<p align="center">
  <strong>An open-source research workspace for connected scientific knowledge.</strong><br/>
  From paper discovery to evidence, tasks, and published findings — without losing the thread between them.
</p>

<p align="center">
  ResearchFlow is a self-hostable, Workspace-scoped environment for research teams. It connects the papers a
  team reads, the annotations and discussions around them, the topics and projects that organize them, the tasks
  that move the work forward, and the reports and findings that come out the other side.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue?style=flat-square" alt="License: AGPL-3.0" /></a>
  <img src="https://img.shields.io/badge/status-active%20development-F59E0B?style=flat-square" alt="Status: active development" />
  <img src="https://img.shields.io/badge/Next.js-15-black?style=flat-square" alt="Next.js 15" />
  <img src="https://img.shields.io/badge/TypeScript-strict-3178C6?style=flat-square" alt="TypeScript strict mode" />
  <img src="https://img.shields.io/badge/PostgreSQL-16-336791?style=flat-square" alt="PostgreSQL 16" />
  <img src="https://img.shields.io/badge/Prisma-6-2D3748?style=flat-square" alt="Prisma 6" />
  <img src="https://img.shields.io/badge/self--hosted-Docker%20Compose-2496ED?style=flat-square" alt="Self-hosted with Docker Compose" />
</p>

<p align="center">
  <a href="#the-problem">Why</a>&nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#what-is-researchflow">Overview</a>&nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#core-capabilities">Capabilities</a>&nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#research-library">Research Library</a>&nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#ai-and-research-intelligence">AI</a>&nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#architecture">Architecture</a>&nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#roadmap">Roadmap</a>&nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#getting-started">Get started</a>&nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#security-and-data-isolation">Security</a>
</p>

<p align="center">
  <sub>
    ResearchFlow is under active development. This README separates what is implemented today from what is
    designed or planned. The status labels are intentional: <code>Implemented</code>,
    <code>In Progress</code>, and <code>Planned</code>.
  </sub>
</p>

---

## The Problem

Modern research is not short of tools. It is short of continuity between them.

| Where the work lives | What gets lost |
|---|---|
| Papers sit in reference managers, publisher sites, arXiv tabs, and group-chat links. | The team's shared reading history is scattered across personal libraries. |
| Notes and highlights sit inside one person's PDF reader. | The most careful reading in the group is invisible to everyone else. |
| Findings sit in slide decks, documents, and chat threads. | The path from a claim back to its source evidence is reconstructed by memory. |
| Tasks sit in a generic project tracker. | Work is disconnected from the paper, annotation, or finding it is supposed to produce. |
| AI tools see a prompt or an uploaded file, not the team's structured research context. | Answers are hard to verify, hard to scope, and impossible to audit. |

The cost is not storage. It is **context**: the relationships between a paper, the passage that mattered, the
question someone asked, the task it created, and the finding that eventually cited it.

ResearchFlow is built around a different premise: a research team should work inside one connected system, where
artifacts keep their provenance and access rules as they move through the research lifecycle. Discovery should
lead to reading; reading should produce evidence; evidence should inform tasks and outputs; and AI should operate
inside that structure rather than beside it.

---

## What Is ResearchFlow?

ResearchFlow is an integrated research environment, not a bundled set of unrelated utilities. It is designed for
research groups, labs, and small organizations that need more control than a SaaS reference manager provides and
more research context than a general-purpose project tracker captures.

The core philosophy is simple:

> Research artifacts should not merely be stored. They should be connected, contextualized, traceable, and useful
> throughout the research lifecycle.

Four ideas shape the architecture:

**The Workspace is the unit of collaboration.** Papers, annotations, topics, projects, tasks, reports, findings,
and AI configuration belong to a Workspace. Membership and role are checked on the server for every request; a
Workspace is a security boundary, not a folder label.

**Artifacts are connected, not duplicated.** A paper is one global bibliographic identity. A Workspace's library
entry, document representation, annotations, and reading state are Workspace-owned. A task deliverable can point at
the paper or annotation it is about. A finding can point at the paper or report it came from. The same object is
referenced from multiple contexts instead of being copied into each one.

**Evidence has to survive the workflow.** Highlights are anchored to a pinned PDF. Historical references keep
their attribution when a member leaves. Reports and findings separate draft from published state. The long-term
goal is for claims to remain traceable to the evidence that supports them.

**AI belongs inside the permission model.** Model configuration is Workspace-scoped, credentials are encrypted at
rest, and AI features use the same access checks as the rest of the product. The direction is evidence-grounded
research assistance — not a chatbot with an unrestricted view of everyone's data.

ResearchFlow is therefore **not** just a PDF reader, a reference manager, a task board, or a RAG chatbot. Those
capabilities exist because research needs them, but the product's identity comes from connecting them.

---

## Core Capabilities

**Status legend**

| Label | Meaning |
|---|---|
| ✅ **Implemented** | Present in the source tree and covered by the repository's tests or verification reports. |
| 🚧 **In Progress** | A usable foundation exists, but an important part of the capability is still missing or intentionally bounded. |
| 🧭 **Planned** | An approved or proposed direction; not available in the current build. |

| Capability | What it does | Status |
|---|---|---|
| **Workspace collaboration** | Multiple Workspaces, invitations, owner/admin/member roles, workspace switching, ownership transfer, archive and soft delete, audit history. | ✅ Implemented |
| **Paper discovery and management** | Daily arXiv digest, top-conference catalog, manual PDF upload, arXiv/PDF URL import, cross-source duplicate detection, labels, reading state, and a shared paper library. | ✅ Implemented |
| **PDF reading** | In-app PDF rendering, table of contents, pinned PDF snapshots, page navigation, and keyboard shortcuts for moving through the library. | ✅ Implemented |
| **Annotations and discussion** | Text and area highlights anchored to the PDF, per-annotation threads, paper-level comments, personal/workspace visibility, and role-aware moderation. | ✅ Implemented |
| **Topics** | Arbitrary-depth Workspace Topic trees, paper-to-topic classification, and typed semantic relations between topics with a graph view. | ✅ Implemented |
| **Projects** | Flat Workspace projects, paper filing, project filters, and project-scoped retrieval. Access follows Workspace membership; there is no separate project membership model. | ✅ Implemented |
| **Research tasks** | Human task lifecycle, priority, due dates, single active assignee, dependencies, a task board, progress rollups, and activity history. | ✅ Implemented |
| **Task deliverables** | Typed deliverables attached to a task: paper, annotation, topic, or free text, with soft withdrawal and attribution. | ✅ Implemented |
| **Reports and findings** | Markdown reading reports, findings with provenance and visibility, draft/publish/archive flows, discussions, and finding-to-finding relations at the schema level. | ✅ Implemented |
| **Research Library** | A Workspace catalog built on `LibraryResource`, with search, facets, pagination, and detail navigation into the existing paper workspace. | ✅ Implemented |
| **Paper AI** | Workspace-configured LLM, structured paper analysis, and streaming chat over a paper's extracted text with personal chat history. | ✅ Implemented |
| **Retrieval substrate** | Paper, project, and workspace scopes; deterministic chunks; lexical ranking; optional external-embedding reranking; lexical fallback. | 🚧 In Progress |
| **Evidence-grounded answers and citations** | Verified, clickable citations that land on the exact page or region; citation persistence and publishing AI answers as findings. | 🧭 Planned |
| **Cross-paper knowledge graph** | A Workspace-level graph over papers, topics, findings, and research relationships. The current Topic graph is not that cross-paper graph. | 🧭 Planned |
| **Agentic research workflows** | A server-side agent runtime with per-user identity, tools, private skills, and scoped memory. | 🧭 Planned |

### Where the boundaries are

- **The Research Library is deliberately bounded.** The current release exposes Workspace-scoped paper-backed
  resources only. `PRIVATE` and `TASK_PARTICIPANTS` are present in the schema but fail closed in the shipped
  resolver.
- **Paper chat is not citation-grounded RAG.** It sends a bounded slice of the paper's extracted text to the model.
  The retrieval API and embedding provider exist, but there is no persisted vector index and no citation store yet.
- **Document intelligence is a foundation, not a finished pipeline.** `Document` and `DocumentVersion` establish
  Workspace-owned document tenancy. Extraction, hierarchical document structure, page-aware chunks, and persisted
  embeddings are not wired into upload or reading flows.
- **The knowledge graph is not implemented end to end.** Topic relationships have a graph view; `FindingRelation`
  exists as schema groundwork. Cross-paper graph APIs, traversal, and visualization remain planned.
- **No Agent Runtime is present.** Hermes is an architectural direction, not an integration in this repository.

---

## Research Library

The Research Library deserves special attention because it is where ResearchFlow's data philosophy becomes
visible.

The Library is **not** a second paper database. It is a Workspace-owned catalog, access, and reference layer above
the existing paper and document infrastructure. A resource can exist independently of any task or project, while
optionally being referenced by them. References are associations, never ownership and never duplicate documents.

| Layer | Model | Meaning |
|---|---|---|
| **Bibliographic identity** | `Paper` | The global identity of a paper: title, authors, DOI, arXiv ID, abstract, source, and publication metadata. It is shared as metadata, not as a Workspace's private content. |
| **Workspace association** | `WorkspacePaper` | The paper's membership in a specific Workspace library, including project filing, imported-by attribution, reading state, annotations, and comments. |
| **Workspace resource** | `LibraryResource` | The Workspace's catalog and access record for that paper: category, title, description, owner snapshot, access scope, lifecycle state. One resource per Workspace/Paper. |
| **Workspace document** | `Document` / `DocumentVersion` | The Workspace-owned representation of the document and its immutable byte revisions. Schema foundation only today; no extraction pipeline populates it yet. |
| **Optional references** | `LibraryResourceTask` / `LibraryResourceProject` | Append-only reference history linking a resource to a task or project without duplicating the resource. Schema groundwork exists; user-facing reference management is not exposed yet. |
| **Private bytes** | `PaperFile` | Workspace-owned PDF bytes stored under Workspace-prefixed private object keys, read only through authenticated routes. |

### What is available today

- A Workspace-authenticated `/library` catalog driven by `LibraryResource`, not an unfiltered paper scan.
- Title and author search, category and lifecycle filters, source, topic, project, label, saver, time, and
  reading-state facets.
- Bounded, deterministic pagination and access-filtered facet counts.
- An authorized `/library/[resourceId]` detail bridge that redirects into the existing `/papers/[paperId]`
  workspace, so the Library never opens a second reader or a second document pipeline.
- Workspace-scoped access enforcement composed with the existing paper, annotation, file, topic, project,
  retrieval, activity, and task surfaces.
- English and Simplified Chinese catalog strings, loading states, and a Library-scoped error boundary.

### Design rules that shape the Library

1. **Global identity, local representation.** `Paper` is global. Private bytes, document versions, extraction
   output, annotations, and access decisions are Workspace-owned.
2. **Access is composed, not cosmetic.** It is not enough to hide a resource in `/library`; every saved-paper
   surface must apply the same read predicate. Library access is therefore composed with existing domain access
   rather than added as a page-level filter.
3. **The Library is independent by default.** Tasks and projects reference resources; they do not own them, wrap
   them, or delete them by implication.
4. **Unsupported scopes fail closed.** `PRIVATE` and `TASK_PARTICIPANTS` are reserved and denied in the current
   resolver. They are not "soft-launched" scopes.
5. **Archive is not deletion.** The resource lifecycle is `ACTIVE` / `ARCHIVED`; historical records and
   attribution are preserved.

**Current boundary:** L1 is paper-backed only. Books, technical reports, datasets, documentation, cover
generation, non-paper document anchors, and the `TASK_PARTICIPANTS` scope are future work. See the
[Library assessment](docs/architecture/RESEARCH_LIBRARY_ARCHITECTURE_ASSESSMENT.md), the
[L0 decision gate](docs/architecture/RESEARCH_LIBRARY_L0_DECISION_GATE.md), and the
[L1a-05 implementation report](docs/architecture/RESEARCH_LIBRARY_L1A_05_IMPLEMENTATION_REPORT.md).

---

## AI and Research Intelligence

ResearchFlow's AI direction is **research assistance grounded in the team's own material**, not a general chat
surface attached to a database. The current build is intentionally narrower than that direction.

### Implemented AI functionality

| Capability | Implementation |
|---|---|
| **Workspace model configuration** | Any OpenAI-compatible chat-completions endpoint can be configured per Workspace. Base URL, model, API key, and output language are Workspace settings. Newly saved API keys are encrypted with AES-256-GCM and bound to the destination they were approved for; an explicit migration command encrypts legacy plaintext rows. |
| **Structured paper analysis** | Generates motivation, problem, method, key findings, and significance fields for a Workspace/paper, with an explicit regeneration path; concurrent generation requests reuse the existing result. |
| **Streaming paper chat** | Streams answers over SSE using the paper's extracted text and the member's own chat history. Chat history is personal but Workspace-owned. |
| **Daily overview** | The digest pipeline produces a Workspace-level summary of the day's selected papers. |
| **Embedding configuration** | A separate, encrypted OpenAI-compatible embedding configuration, with response validation and a background embedding task. Vectors are validated but not persisted today. |
| **Retrieval API** | `POST /api/w/[workspaceId]/retrieval` supports `paper`, `workspace`, and `project` scopes; uses deterministic chunks over the existing extracted-text cache; ranks lexically and optionally reranks with external embeddings; degrades to lexical retrieval when embeddings are unavailable. |

### What is not claimed

> **Not in the current build:** Qdrant, pgvector, Docling, page-aware `DocumentChunk` records, persisted
> embeddings, verified citations, a citation/conversation persistence layer, Workspace AI, cross-paper graph
> traversal, and the Hermes Agent Runtime.

The retrieval implementation is a **recovery substrate**, not the completed Phase 4 architecture. It does not
persist vectors, does not use an independent dense candidate list, and cannot yet resolve a citation to a page
and region. The architecture documents describe the target design; they do not describe shipped behavior.

### The longer-term direction

- **Evidence-grounded answers.** Retrieval should return numbered evidence blocks with page, section, and
  region provenance; model-emitted citations should be validated against the retrieved set before display.
- **Document intelligence.** Page-aware extraction, a canonical document-element hierarchy, typed intra-document
  relationships, and structure-aware representations should let the system navigate a paper instead of stuffing
  it into a prompt.
- **Hybrid retrieval.** Independent dense and lexical candidate generation, fused with reciprocal rank fusion,
  plus hierarchy and relationship candidates, with lexical fallback when embeddings are unavailable.
- **Structured research knowledge.** Findings, reports, discussions, tasks, and papers should form a typed,
  provenance-bearing graph rather than a flat search index.
- **Workspace-aware AI.** Answers should respect Workspace membership, resource access scope, and personal
  visibility before any content reaches a model.
- **Agentic workflows.** A server-side agent runtime is intended to adapt Hermes Agent Core behind a
  ResearchFlow-owned boundary, with server-authorized tools, per-user identity, private skills, and scoped
  personal and Workspace memory.

**On Hermes:** the repository contains an architecture document for a future Agent Runtime that adapts Hermes
Agent Core. There is no Hermes dependency, runtime, tool registry, memory store, or agent UI in the current
codebase. Treat it as a planned architectural direction, not a completed feature.

Further reading: [AI and RAG architecture](docs/architecture/AI_RAG_ARCHITECTURE.md),
[Document Intelligence](docs/architecture/DOCUMENT_INTELLIGENCE.md),
[Embedding architecture](docs/EMBEDDING_ARCHITECTURE.md), and
[Agent Runtime architecture](docs/architecture/AGENT_RUNTIME_ARCHITECTURE.md).

---

## Architecture

ResearchFlow is a modular monolith with a separate worker process that shares the same codebase and schema. The
application is optimized for self-hosting, with a supported Vercel deployment path for the reader, collaboration,
and scheduled-digest features.

### Current runtime architecture

```mermaid
flowchart TB
  subgraph client["Client"]
    B["Browser"]
  end

  subgraph web["apps/web — Next.js 15 App Router"]
    P["Server Components<br/>pages and layouts"]
    API["Route Handlers<br/>/api/*"]
    CTX["Workspace context<br/>membership and RBAC"]
    SVC["Domain services<br/>library · projects · tasks<br/>outputs · discussions · retrieval"]
  end

  subgraph worker["Worker process"]
    WK["Background task consumer<br/>same codebase and schema"]
  end

  PG[("PostgreSQL 16<br/>canonical source of truth")]
  OBJ[("Private object storage<br/>S3 / MinIO or Vercel Blob")]
  LLM["OpenAI-compatible<br/>LLM and embedding providers"]
  CRON["Cron triggers<br/>Vercel Cron · GitHub Actions · host cron"]
  EXT["External feeds<br/>arXiv · conference catalog · Feishu · Resend"]

  B --> P
  B --> API
  P --> CTX
  API --> CTX
  CTX --> SVC
  SVC --> PG
  SVC --> OBJ
  SVC --> LLM
  SVC --> EXT
  API -.-> PG
  PG -.-> WK
  WK --> PG
  WK --> OBJ
  WK --> LLM
  CRON --> API
```

The diagram shows the **current** runtime. The dotted PostgreSQL paths represent `BackgroundTask` enqueue and
claim. The diagram deliberately omits Qdrant, Docling, a document-extraction worker, and the Agent Runtime
because none of them is present.

### Layers and responsibilities

| Layer | What exists today |
|---|---|
| **Presentation** | Next.js 15 App Router, React 19 Server and Client Components, Tailwind CSS, `next-intl` for English/Simplified Chinese, `react-pdf-highlighter` and `pdfjs-dist` for PDF reading and anchored annotations. |
| **Application / API** | Next.js Route Handlers under `apps/web/app/api`, Server Components for authenticated pages, Zod validation, and SSE for streamed chat responses. |
| **Domain and services** | `packages/core` contains Prisma-free domain rules for permissions, visibility, tasks, research outputs, discussions, topics, and upload validation. `apps/web/lib` contains database-backed services for Workspace context, the Library, projects, retrieval, reports, findings, and background work. |
| **Persistence** | PostgreSQL 16 through Prisma 6. PostgreSQL is the canonical source of truth for domain data, activity, audit, and the background-task queue. |
| **Document and file infrastructure** | Private PDF bytes in S3-compatible object storage (MinIO self-hosted) or Vercel Blob, with Workspace-prefixed keys, integrity checks, and authenticated read routes. `Document` and `DocumentVersion` provide Workspace-owned document tenancy. |
| **AI and retrieval** | An OpenAI-compatible transport with retry, timeout, JSON mode, encrypted per-Workspace credentials, and a bounded retrieval service. No vector database and no persisted vector index. |
| **Background work** | A worker process (`apps/web/scripts/task-worker.ts`) claims durable `BackgroundTask` rows from PostgreSQL, with heartbeat, stale-task recovery, retries, and execution-time Workspace checks. |
| **Authorization** | A server-side Workspace resolver plus role predicates in `packages/core`. Tenant isolation is reinforced by composite foreign keys in PostgreSQL; the application does not rely on client-supplied Workspace IDs. |

### Current versus planned architecture

| Area | Current state | Planned extension |
|---|---|---|
| **Workspace isolation** | Implemented through server-side context resolution and composite tenant FKs. | Continue extending the same model to every new resource. |
| **Document intelligence** | `Document` / `DocumentVersion` tenancy schema. | Page-aware extraction, element hierarchy, typed element relations, structure-aware representations. |
| **Retrieval** | In-process chunks over cached extracted text, lexical + optional embedding rerank, lexical fallback. | Persisted chunks and embedding metadata, independent dense + lexical retrieval, Qdrant as a derived index, hierarchy/relationship candidates. |
| **Citations** | Not implemented. | Citation validation, persistence, SSE citation events, PDF jump-to-region. |
| **Knowledge graph** | Topic tree and typed Topic relations with a graph view; `FindingRelation` schema. | Cross-paper typed graph projection, bounded traversal, provenance-aware visualization. |
| **Agent runtime** | Not implemented. | Server-side ResearchFlow Agent Runtime adapting Hermes Agent Core behind a ResearchFlow-owned boundary. |

### Deployment shapes

- **Self-hosted (primary target):** `docker-compose.prod.yml` runs the app, an independent worker, PostgreSQL 16,
  and MinIO. The app is published on loopback by default; TLS is expected to be terminated by a reverse proxy.
- **Vercel path:** Next.js on Vercel, PostgreSQL on a managed provider such as Neon, private PDFs in Vercel Blob,
  and Vercel Cron for scheduled work. The worker-dependent capabilities degrade to cron-triggered or unavailable.
- **Health:** `/api/health` provides a minimal unauthenticated liveness/readiness probe that reports only
  environment and database status flags.

The Mermaid diagram is intentionally a current-state diagram. The target topology, including Docling, Qdrant, and
the Agent Runtime, is documented in
[System Architecture](docs/architecture/SYSTEM_ARCHITECTURE.md) and
[Document Intelligence](docs/architecture/DOCUMENT_INTELLIGENCE.md).

---

## Data Model and Design Principles

ResearchFlow's schema is the main reason its features can share context without sharing private data.

### 1. Workspace isolation is structural

Every tenant-scoped record carries a `workspaceId`. Relationships that could cross a tenant boundary use
composite foreign keys, so a paper, annotation, task, report, or discussion cannot point at a row from another
Workspace even if application code regresses.

Examples in the current schema:

- `WorkspacePaper(workspaceId, paperId)` is the library anchor.
- `Annotation`, `Comment`, and `ReadingStateRecord` reference the Workspace/paper pair.
- `Project` uses a composite Workspace key for paper filing; `Topic` uses one for parent/child relationships.
- `ResearchTask`, `TaskDependency`, `TaskDeliverable`, `ReadingReport`, `ResearchFinding`, and `Discussion` all
  carry Workspace-scoped composite references.
- `LibraryResource` references `WorkspacePaper(workspaceId, paperId)`, preventing a global paper from being
  wrapped by the wrong Workspace.

This is application-enforced authorization plus database-enforced referential integrity. It is **not** PostgreSQL
Row-Level Security; every protected request still resolves membership on the server.

### 2. Global identity is separate from Workspace ownership

`Paper` is the global bibliographic identity. The Workspace owns its association (`WorkspacePaper`), its catalog
entry (`LibraryResource`), its private bytes (`PaperFile`), its document representations (`Document`,
`DocumentVersion`), its annotations, and its research outputs.

That separation lets two Workspaces save the same DOI while keeping separate PDFs, highlights, reading state,
access decisions, and AI context.

### 3. Attribution survives departure

Historical records use nullable user references plus immutable name snapshots. Deleting a user or removing a
membership does not erase the annotation, comment, task, report, finding, or discussion they authored. The display
becomes "former member" or "unassigned" while the historical record remains intact.

The same principle applies to audit and reference history: `AuditEvent` deliberately has no foreign keys, and
task/project reference rows preserve creator and remover snapshots.

### 4. Archive is the default retirement mechanism

Workspaces, papers, topics, projects, tasks, reports, and findings use soft archive or soft deletion where the
research record must remain recoverable. Archive is not a synonym for delete. Historical versions, references, and
attribution are preserved, and destructive hard-delete paths are deliberately narrow.

### 5. Idempotency is a database property

Jobs and workflows that can race use unique constraints and conditional updates rather than best-effort
application checks. Examples include the daily digest lock, first-writer-wins paper analysis, one LibraryResource
per Workspace/Paper, unique task dependencies, and idempotent background-task claims.

### 6. Constraints encode exactly-one semantics

Where a row must choose one anchor or one shape, the schema and migrations use `CHECK` constraints and composite
foreign keys rather than free-form JSON. A `Discussion` has exactly one anchor; a `TaskDeliverable` has exactly one
typed anchor shape; Task and Topic relationships reject self-loops.

### 7. Three structures stay distinct

ResearchFlow deliberately separates three concepts that are easy to conflate:

| Structure | Question it answers | Current state |
|---|---|---|
| **Topic tree** | How does this Workspace organize its research subjects? | Implemented: hierarchical `Topic` rows and `WorkspacePaperTopic` links. |
| **Document hierarchy** | How is one paper structured, and what evidence relates to what inside it? | Planned: `Document` / `DocumentVersion` foundation only. |
| **Cross-paper knowledge graph** | How do papers, topics, claims, findings, and research outputs relate across the Workspace? | Planned: `FindingRelation` schema groundwork; no graph API or visualization. |

The intra-document hierarchy is not the Topic tree, and neither is the cross-paper knowledge graph. Keeping these
independent prevents a single over-generalized node/edge model from becoming the product's data model.

---

## Technology Stack

| Layer | Technology | Purpose |
|---|---|---|
| **Runtime** | Node.js 22 | Application and worker runtime. |
| **Framework** | Next.js 15 (App Router) | Server-rendered pages, route handlers, streaming responses, deployment. |
| **UI** | React 19, Tailwind CSS 3 | Interactive research workspace and responsive layout. |
| **Language** | TypeScript 5, strict mode | End-to-end type safety across the monorepo. |
| **Database** | PostgreSQL 16 | Canonical relational store for domain data, activity, audit, and the task queue. |
| **ORM** | Prisma 6 | Schema, generated client, and additive migrations. |
| **PDF** | `pdfjs-dist`, `react-pdf-highlighter` | PDF rendering, text and area highlights, page navigation. |
| **Markdown** | `react-markdown`, `remark-gfm` | Safe rendering of reports, findings, comments, and AI responses. |
| **Localization** | `next-intl` | English and Simplified Chinese UI; AI output language is a separate Workspace setting. |
| **Authentication** | HMAC-signed session cookie, `bcryptjs` | Local account authentication, password hashing, and server-side Workspace authorization. |
| **Object storage** | S3-compatible storage via `@aws-sdk/client-s3`, optional Vercel Blob | Private PDF storage and workspace-scoped object access. |
| **AI transport** | OpenAI-compatible HTTP APIs via `fetch` and a centralized safe-fetch layer | Chat, structured analysis, embeddings, and retrieval reranking. |
| **Background work** | Node worker (`tsx`) and a PostgreSQL-backed task queue | Durable embedding and infrastructure jobs; execution-time Workspace checks. |
| **Testing** | Vitest 2, Playwright 1.49 | Unit, integration, component, and end-to-end tests. |
| **Monorepo** | pnpm 10 workspaces | `apps/web` plus `packages/core`, `packages/db`, and `packages/storage`. |
| **Deployment** | Docker, Docker Compose, Vercel | Self-hosted primary target and managed deployment path. |
| **External data** | arXiv, `csconf-papers`, Feishu (Lark), Resend | Paper discovery, conference catalog, digest notifications, and email. |

---

## Roadmap

The roadmap below is a status view, not a dated delivery plan. It is derived from the repository's architecture
and implementation documents; no completion percentages or release dates are implied.

| Area | Current state | Next meaningful step |
|---|---|---|
| **Workspace foundation** | ✅ Implemented — central Workspace context, membership, invitations, private storage, audit, worker authorization. | Continue hardening operational boundaries and deployment guidance. |
| **Multi-workspace, topics, projects** | ✅ Implemented — workspace switching, Topic hierarchy, semantic Topic relations, flat projects, paper filing, project-scoped retrieval. | Extend project and topic workflows only where the product model is approved. |
| **Reading and collaboration** | ✅ Implemented — shared library, PDF reading, annotations, comments, visibility, contribution activity. | Collaboration polish and operational scale improvements. |
| **Research tasks** | ✅ Implemented — lifecycle, single assignee, dependencies, deliverables, board, progress, activity. | Reviewer workflow and multi-assignee remain decision-gated; they are not implemented. |
| **Reports, findings, discussions** | ✅ Implemented core — Markdown outputs, draft/publish/archive, discussions, visibility, audit. | Citation attachment and explicit publishing of AI answers remain blocked on the citation substrate. |
| **Research Library L1a** | ✅ Implemented — Workspace catalog, facets, detail bridge, access composition. | L1b `TASK_PARTICIPANTS`, `PRIVATE` release criteria, lifecycle controls, and reference management. |
| **Document intelligence (Phase 3 / 3H)** | 🚧 In Progress — Workspace-owned `Document` / `DocumentVersion` schema exists. | Extraction persistence, page-aware chunks, document hierarchy, representations, and indexing. |
| **Retrieval and evidence (Phase 4)** | 🚧 In Progress — scoped retrieval, lexical ranking, optional embedding rerank, lexical fallback. | Persisted retrieval units, independent dense + lexical fusion, citation validation, and PDF-region navigation. |
| **Knowledge graph** | 🚧 In Progress — Topic tree and Topic semantic graph are usable; `FindingRelation` is schema-only. | Typed cross-paper graph projection, bounded traversal, provenance-aware visualization. |
| **Agentic research intelligence (Phase 10)** | 🧭 Planned — architecture direction only. | Hermes feasibility and boundary assessment, runtime, authorized tools, per-user identity, private skills, and scoped memory. |

---

## Getting Started

### Prerequisites

| Requirement | Why |
|---|---|
| Node.js 22+ | Application and worker runtime. |
| pnpm 10 (through Corepack) | Monorepo install and scripts. |
| Docker with Compose | Local PostgreSQL 16 and MinIO. You can substitute your own PostgreSQL 16 and S3-compatible storage. |
| An OpenAI-compatible LLM endpoint | Optional for local development; required for AI features. |
| A private object-storage backend | MinIO locally, S3-compatible storage self-hosted, or Vercel Blob on Vercel. |

### Local development

```bash
# 1. Clone the repository
git clone https://github.com/mehdiFeghhi/ResearchFlow.git
cd ResearchFlow

# 2. Enable the pinned package manager
corepack enable

# 3. Install dependencies
pnpm install

# 4. Start PostgreSQL and MinIO
docker compose up -d
docker compose run --rm minio-client

# 5. Configure the environment
cp .env.example .env
# Set AUTH_SECRET, INGEST_API_KEY, and LLM_KEY_ENCRYPTION_SECRET before using stored credentials.
# Local database and MinIO defaults in .env.example match docker-compose.yml.

# 6. Generate the Prisma client and apply migrations
pnpm db:generate
pnpm db:migrate

# 7. Start the app
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000), then visit `/bootstrap` to create the first owner account.
The bootstrap route disables itself once an owner exists.

### Environment configuration

The full list lives in [`.env.example`](.env.example). The variables that matter first are:

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | Yes | Application PostgreSQL connection string. |
| `DIRECT_URL` | Yes | Direct PostgreSQL connection used by Prisma migrations. It may equal `DATABASE_URL` when no pooler is used. |
| `AUTH_SECRET` | Yes | Session-cookie signing key. Generate a long random value; do not reuse the example. |
| `INGEST_API_KEY` | Yes | Authenticates the external ingest endpoint. |
| `APP_URL` | Yes | Absolute public base URL used in invitation, password-reset, and notification links. |
| `CRON_SECRET` | Yes for scheduled work | Bearer secret for `/api/cron/*`; cron routes are unavailable without it. |
| `LLM_KEY_ENCRYPTION_SECRET` | Required for stored LLM/embedding keys | Key-encryption key for AES-256-GCM credential envelopes. Back it up. |
| `S3_*` | Required for local/S3 storage | S3-compatible endpoint, credentials, bucket, and path-style setting. |
| `POSTGRES_*` / `MINIO_*` | Required for the production Compose stack | Database and object-store container credentials; also used to construct the internal connection strings. |
| `BLOB_READ_WRITE_TOKEN` | Optional | Vercel Blob storage; leave empty for a fully self-hosted S3/MinIO deployment. |
| `LLM_API_KEY` / `LLM_BASE_URL` / `LLM_MODEL` | Optional | Deployment-level fallback model configuration. Prefer configuring the model per Workspace in Settings. |
| `RESEND_API_KEY` | Optional | Sends invitation and password-reset email. Without it, invitation links can be copied manually. |

Never commit `.env` or paste real credentials into issues, pull requests, or documentation.

If you are upgrading a database that predates encrypted credential envelopes, run the explicit, idempotent
migration once after configuration:

```bash
pnpm llm:keys:migrate
```

See [Deployment](docs/DEPLOYMENT.md) for KEK rotation and recovery procedures.

### Self-hosted production

```bash
cp .env.example .env
# Fill in every required production value, including PostgreSQL and MinIO credentials.

docker compose -f docker-compose.prod.yml up -d --build
```

The production stack runs the app, an independent worker, PostgreSQL 16, and MinIO. The one-shot `migrate`
service applies Prisma migrations on startup. The app is bound to loopback by default; terminate TLS with a
reverse proxy and forward traffic to it.

See [Deployment](docs/DEPLOYMENT.md) for the full guide, including Vercel + Neon + Blob setup, the bootstrap flow,
cron scheduling, LLM-key encryption and rotation, self-hosting without Vercel, migrations, backups, and
troubleshooting.

### Tests

```bash
pnpm lint       # TypeScript checks across the monorepo
pnpm test       # Vitest unit, component, and integration suites
pnpm test:e2e   # Playwright; requires the development stack and a browser
```

The default CI workflow runs typecheck and unit tests. Playwright suites require a running application stack and
are not part of the default workflow. Some database-backed suites are opt-in and read their disposable database
URLs from test-specific environment variables; without those variables they are skipped rather than treated as
passing.

### Background worker

Embedding and infrastructure tasks are executed by the worker, not inside the request that creates them:

```bash
pnpm tasks:worker
```

In production, the Compose `worker` service runs the same process. See
[Background tasks and activity](docs/BACKGROUND_TASKS.md).

### Naming note

The internal package namespace still uses the historical `@paper-viewer/*` names, and some UI copy retains the
predecessor product name. ResearchFlow is the product and architecture direction; the package names are an
implementation detail that has not yet been migrated.

---

## Project Structure

```text
ResearchFlow/
├── apps/
│   └── web/                       Next.js 15 App Router application
│       ├── app/
│       │   ├── (auth)/            Login, bootstrap, password reset
│       │   ├── (dashboard)/       Today, conferences, researchers, library, projects,
│       │   │                      topics, contributions, reports, tasks, settings
│       │   ├── api/               Route handlers for auth, papers, workspaces, library,
│       │   │                      projects, tasks, outputs, retrieval, cron, health
│       │   └── invite/            Invitation acceptance
│       ├── components/            Reader, annotations, tasks, projects, reports,
│       │                          discussions, settings, navigation
│       ├── lib/                   Domain services, retrieval, storage, auth, workspace
│       │                          context, background tasks, AI transport
│       ├── messages/              English and Simplified Chinese UI catalogs
│       ├── tests/                 Playwright end-to-end specs and fixtures
│       └── scripts/               Task worker and migration scripts
│
├── packages/
│   ├── core/                      Prisma-free domain rules and validation
│   ├── db/                        Prisma schema, client, migrations, backfills
│   └── storage/                   S3/MinIO object-storage helpers
│
├── docs/
│   ├── architecture/              System design, data model, security, roadmap,
│   │                              implementation reports, research-library decisions
│   ├── DEPLOYMENT.md              Deployment and operations guide
│   ├── BACKGROUND_TASKS.md        Worker lifecycle, APIs, monitoring, recovery
│   └── EMBEDDING_ARCHITECTURE.md  External embedding integration
│
├── assets/screenshots/            Historical UI screenshots from the predecessor UI
├── Dockerfile
├── docker-compose.yml             Local PostgreSQL, MinIO, and bucket setup
├── docker-compose.prod.yml        Self-hosted production stack
├── vercel.json                    Vercel build, cron, and region configuration
└── pnpm-workspace.yaml
```

---

## Security and Data Isolation

ResearchFlow treats the Workspace as a security boundary. The implementation is deliberately server-first: the
client can request a Workspace, but it cannot authorize one.

### Implemented controls

| Area | Control |
|---|---|
| **Workspace authorization** | The route Workspace ID is authoritative; membership and Workspace state are re-read on every protected request. Non-members receive `404`, not an existence oracle. Archived Workspaces are read-only. |
| **Tenant-aware relationships** | Workspace-scoped rows use `workspaceId` plus composite foreign keys for paper, topic, task, project, output, discussion, and file relationships. |
| **Private file access** | Workspace-owned PDFs are stored under Workspace-prefixed private keys. Reads go through authenticated routes; public URLs are rejected as storage references. |
| **Credential protection** | Stored LLM and embedding API keys use AES-256-GCM envelopes and a deployment KEK. Stored keys are bound to the destination approved when they were saved. A legacy plaintext migration command is provided for rows created before envelope encryption. |
| **Outbound HTTP** | Centralized safe-fetch handling resolves and validates destinations, rejects blocked address ranges, pins the connection, requires HTTPS by default, and re-validates redirects for SSRF protection. |
| **Invitations and resets** | Invitation and password-reset tokens are stored as hashes, are single-use, and expire. |
| **Audit history** | `AuditEvent` is append-only, with database triggers blocking update, delete, and truncate. Actor and Workspace values are immutable snapshots. |
| **Attribution** | Authored research records retain name snapshots when a member leaves; historical attribution is not authorization. |
| **Library access composition** | A central resolver composes LibraryResource access with existing paper, annotation, file, topic, project, retrieval, activity, and task access. |

### Current boundaries

These are deliberate limits, not hidden behavior:

- **The Library release is Workspace-scoped.** `PRIVATE` and `TASK_PARTICIPANTS` are reserved in the schema but
  denied by the current resolver. They are not production-supported scopes.
- **Authentication is local-account based.** There is no SSO, MFA, or external identity provider.
- **Sessions are signed cookies.** The current implementation does not provide server-side session revocation or
  an explicit expiry policy.
- **There is no general request rate limiter.** LLM retry and backoff are not admission control.
- **Tenant isolation is not PostgreSQL RLS.** It is enforced by server-side authorization and composite foreign
  keys. New routes must use the central Workspace resolver; a direct database query that omits the tenant filter
  is a bug, not a supported pattern.
- **No third-party security audit is claimed.** The repository documents and tests its security design, but that
  is not the same as an external audit or a production certification.

See [Security and Reliability Design](docs/architecture/SECURITY_DESIGN.md) for the design rationale and
implementation amendments.

---

## Documentation Map

| If you want to understand… | Read |
|---|---|
| The full system design and target topology | [System Architecture](docs/architecture/SYSTEM_ARCHITECTURE.md) |
| The relational model and proposed extensions | [Data Model](docs/architecture/DATA_MODEL.md) |
| Why the architecture looks this way | [Architectural Decisions](docs/architecture/ARCHITECTURAL_DECISIONS.md) |
| Security, tenancy, credentials, and audit | [Security and Reliability Design](docs/architecture/SECURITY_DESIGN.md) |
| Structured logging, observability, and audit delivery | [Centralized Logging and Observability](docs/architecture/CENTRALIZED-LOGGING-AND-OBSERVABILITY.md) |
| The phased delivery plan and current status | [Development Roadmap](docs/architecture/DEVELOPMENT_ROADMAP.md) |
| Research Library product and architecture | [Library assessment](docs/architecture/RESEARCH_LIBRARY_ARCHITECTURE_ASSESSMENT.md) · [L0 decision gate](docs/architecture/RESEARCH_LIBRARY_L0_DECISION_GATE.md) · [L1a-05 report](docs/architecture/RESEARCH_LIBRARY_L1A_05_IMPLEMENTATION_REPORT.md) |
| Retrieval, citations, and the RAG direction | [AI and RAG Architecture](docs/architecture/AI_RAG_ARCHITECTURE.md) |
| Document hierarchy and structure-aware retrieval | [Document Intelligence](docs/architecture/DOCUMENT_INTELLIGENCE.md) |
| The planned Agent Runtime and Hermes boundary | [Agent Runtime Architecture](docs/architecture/AGENT_RUNTIME_ARCHITECTURE.md) |
| Deployment, migrations, backups, and self-hosting | [Deployment](docs/DEPLOYMENT.md) |
| Background jobs, worker lifecycle, and recovery | [Background Tasks](docs/BACKGROUND_TASKS.md) |
| External embedding configuration | [Embedding Architecture](docs/EMBEDDING_ARCHITECTURE.md) |

---

## Contributing

ResearchFlow is an ambitious system with a deliberately explicit design record. Contributions are most useful
when they respect that record.

### Where to start

1. **Read the architecture before changing it.** Start with
   [System Architecture](docs/architecture/SYSTEM_ARCHITECTURE.md),
   [Data Model](docs/architecture/DATA_MODEL.md), and the relevant implementation report under
   `docs/architecture/`.
2. **Choose a bounded problem.** Good first contributions include test coverage, documentation corrections,
   accessibility and localization fixes, retrieval-quality fixtures, and small operational improvements.
3. **Open an issue before a schema or authorization change.** Tenant isolation, access scopes, audit behavior, and
   attribution rules are product-level decisions, not incidental refactors.
4. **Do not present planned behavior as shipped.** If a feature is schema-only or decision-gated, label it as such
   in code comments, tests, and documentation.

### Quality expectations

- `pnpm lint` must pass.
- `pnpm test` must pass; add or update tests for changed behavior.
- Database changes must be additive migrations. Never edit an applied migration.
- New routes must resolve the Workspace on the server and validate input with Zod `safeParse`.
- Tenant-scoped queries must include the authoritative Workspace filter.
- UI changes should preserve English and Simplified Chinese strings where the surface is localized.
- Documentation should distinguish **Implemented**, **In Progress**, and **Planned** behavior.
- Do not include real credentials, private deployment URLs, or research data in issues, tests, or fixtures.

### Pull request workflow

There is no formal `CONTRIBUTING.md`, CLA, or DCO in the repository yet. The practical workflow is the standard
open-source one: fork the repository, create a focused branch, make the smallest coherent change, run the relevant
checks, and open a pull request that explains the behavior change, the tests added, and any architecture or
migration impact.

For changes that touch the data model, authorization, audit, or AI boundaries, include a short design note in the
pull request and link the relevant decision or implementation document.

---

## License and Attribution

ResearchFlow is licensed under the **GNU Affero General Public License v3.0**. See [LICENSE](LICENSE).

The AGPL is a strong copyleft license. If you run a modified version of ResearchFlow as a network service, the
license requires that users of that service be offered the corresponding source code.

ResearchFlow is developed from the open-source `paper-viewer` codebase. The upstream project is
[tshi92/paper-viewer](https://github.com/tshi92/paper-viewer). Upstream license and attribution requirements
continue to apply.

---

## The Long View

Research should not end in a folder of PDFs and a chat thread that scrolled away.

The long-term goal of ResearchFlow is a research environment where a question can travel from a paper to the
passage that answers it, from that passage to the annotation and discussion around it, from the discussion to the
task it created, and from the task to the finding that cites it — with the same permissions, provenance, and
historical context at every step.

That is a larger problem than a paper reader. It is also a more useful one.

<p align="center">
  <sub>
    Start with the <a href="docs/architecture/SYSTEM_ARCHITECTURE.md">architecture</a>,
    run the <a href="#getting-started">local stack</a>,
    or read the <a href="docs/architecture/DEVELOPMENT_ROADMAP.md">roadmap</a>.
    The repository is the source of truth; the documents explain the decisions behind it.
  </sub>
</p>
