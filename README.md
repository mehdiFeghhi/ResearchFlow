<h1 align="center">ResearchFlow</h1>

<p align="center">
  <strong>A collaborative research workstation for connected scientific knowledge.</strong><br/>
  Collect sources, read and discuss them, organize the work, trace the journey, and produce
  evidence-backed deliverables — without losing the thread between them.
</p>

<p align="center">
  ResearchFlow is a self-hostable, Workspace-scoped research environment. It connects a shared
  research library, document intelligence, topics and projects, research tasks, a personal research
  journey, time tracking, and a Hermes-powered research agent that operates under ResearchFlow's
  identity, authorization, approval, and audit model.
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
  <a href="#what-is-researchflow">Overview</a>&nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#core-capabilities">Capabilities</a>&nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#architecture">Architecture</a>&nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#external-research-and-search">External research</a>&nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#ai-agents-and-hermes">Agents</a>&nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#document-intelligence">Document intelligence</a>&nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#installation-and-setup">Setup</a>&nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#deployment-status">Status</a>&nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#contributors">Contributors</a>
</p>

<p align="center">
  <sub>
    Active development. No tagged release exists yet. This README separates implemented behavior,
    partially validated behavior, and planned work. See <a href="#deployment-status">Deployment status</a>
    for the current verification record.
  </sub>
</p>

---

## What is ResearchFlow?

ResearchFlow is a **Collaborative Research Workstation**, not a PDF viewer, a reference manager, a
generic task board, or a general-purpose chatbot. Those capabilities exist because research needs
them, but the product's identity comes from connecting them around a shared research record.

It is designed for research groups, labs, and small organizations that need more control than a
hosted reference manager and more research context than a general project tracker.

- **The Workspace is the collaboration and security boundary.** Papers, library resources,
  annotations, topics, projects, tasks, reports, findings, journey paths, time records, agent
  conversations, and provider configuration belong to a Workspace. Membership and role are resolved on
  the server for every protected request.
- **Canonical resources are shared; representations are Workspace-owned.** A paper has one global
  bibliographic identity. Its Workspace association, private PDF bytes, extracted versions,
  annotations, reading state, and access decisions are Workspace-owned. Tasks, reports, findings, and
  journey nodes reference that object rather than copying it.
- **Research work leaves a trace.** Task history, activity events, time sessions, audit events, agent
  runs, tool calls, evidence handles, approvals, and artifacts are persisted. Reports and findings
  have draft and published states. Agent-created outputs carry validated citation snapshots.
- **Knowledge organization and personal trajectory are different things.** Topics describe how a
  Workspace classifies research subjects. The **Research Journey** records the path an individual
  researcher took through canonical resources. A cross-paper **Knowledge Graph** is a separate,
  planned capability.
- **AI operates inside the permission model.** A user's personal agent runs in an isolated Hermes
  sandbox. It reaches models only through the ResearchFlow LLM Proxy and research data only through
  the ResearchFlow Tool Gateway. The model never supplies its own identity, Workspace, role,
  permissions, provider credentials, or approval.

---

## Core capabilities

| Capability | What it provides | Status |
|---|---|---|
| **Workspace collaboration** | Multiple Workspaces, invitations, owner/admin/member roles, switching, ownership transfer, archive/restore, append-only audit. | ✅ Implemented |
| **Research Library** | A Workspace catalog over paper-backed `LibraryResource` records with search, facets, lifecycle state, task/project reference history, and authorized navigation. | ✅ Implemented |
| **Discovery and import** | Daily arXiv digest, conference catalog, manual PDF upload, arXiv/PDF URL import, cross-source duplicate detection. | ✅ Implemented |
| **Reading and discussion** | In-app PDF rendering, outline navigation, pinned snapshots, text/area highlights, per-annotation threads, paper comments, visibility, moderation. | ✅ Implemented |
| **Topics** | Arbitrary-depth topic trees, paper classification, typed semantic relations, and a topic graph view. | ✅ Implemented |
| **Projects** | Flat Workspace projects, Project Lead metadata, paper filing, project activity, project-scoped retrieval. Access follows Workspace membership. | ✅ Implemented |
| **Research tasks** | Lifecycle, priority, due dates, one active assignee, dependencies, a board, progress rollups, activity history. | ✅ Implemented |
| **Task deliverables** | Paper, annotation, topic, or free-text deliverables with soft withdrawal and attribution. | ✅ Implemented |
| **Reports and findings** | Markdown reports, findings with provenance/visibility, draft/publish/archive, discussions, finding-relation schema. | ✅ Implemented |
| **Research Journey** | Shared per-researcher paths through papers, tasks, topics, reports, and findings; node status, ordering, team lens, deep links, archive. | ✅ Implemented |
| **Human time tracking** | Timer, manual entry, context-assisted tracking, observed presence, review/confirmation, project/task reports, CSV export. | ✅ Implemented |
| **Document Intelligence** | Private PDFs, page-aware extraction, structured blocks, immutable chunk sets/versions, status, reprocessing, optional embeddings. | ✅ Core / 🚧 structured parsing |
| **Hybrid retrieval** | PostgreSQL full-text plus optional Qdrant dense retrieval, RRF, page/block provenance, lexical fallback. | ✅ Implemented |
| **Research Copilot** | Personal Hermes agent with 30 gateway-authorized tools, grounded citations, memory, skills, approvals, artifacts, cancellation, event replay. | ✅ Implemented / operator-enabled |
| **External search and fetch** | Workspace-consented SearXNG search and SSRF-safe page retrieval, with explicit untrusted-content labeling. | ✅ Implemented / opt-in |
| **Agent time tracking** | The agent can record its real run interval against an assigned task as a pending-review session. | ✅ Implemented |
| **Cross-paper Knowledge Graph** | Semantic relations across papers, claims, findings, and outputs with provenance and verification state. | 🧭 Planned |
| **External evidence persistence** | First-class external source, snapshot, evidence, and citation records. | 🧭 Planned |
| **Workspace AI / multi-agent teams** | Shared Workspace agents, agent-to-agent delegation, scheduled autonomous runs. | 🧭 Planned |

---

## Research workflow

1. **Discover** papers through the arXiv digest, conference catalog, or a PDF/URL import.
2. **Read** a pinned PDF and capture highlights, comments, and discussions.
3. **Organize** material in the Library, topic tree, and projects.
4. **Plan** work with tasks, assignments, dependencies, and deliverables.
5. **Investigate** with Workspace search, hybrid retrieval, and the agent; inspect evidence and
   citations rather than accepting an ungrounded answer.
6. **Track** human and agent work against projects and tasks.
7. **Produce** reports and findings, separating draft from published state and preserving attribution.
8. **Trace** the path through the Research Journey — who worked on what, in which order, and why.

The main authenticated surfaces are Today, Library, Search, Topics, Projects, Tasks, Journey, Reports,
Activity, Agent, and Settings. Workspace API routes live under `/api/w/[workspaceId]/…`; agent-internal
routes live under `/api/internal/agent/…`.

---

## Architecture

ResearchFlow is a modular monolith plus a separate background worker. The worker shares the same
codebase and PostgreSQL schema, and supervises per-user Hermes sandboxes in a production Agent
deployment.

```mermaid
flowchart TD
  Browser["Browser"]

  subgraph AppPlane["Application plane"]
    App["Next.js 15 application<br/>pages and route handlers"]
    Auth["Workspace resolver<br/>session, membership, roles"]
    Domain["Domain services<br/>library, topics, projects, tasks,<br/>outputs, journey, activity"]
    Worker["Background worker<br/>document, embedding, agent.run"]
    Gateway["Tool Gateway<br/>authorization, budgets,<br/>approvals, audit"]
    Proxy["LLM Proxy"]
  end

  subgraph DataPlane["Canonical and derived data"]
    PG[("PostgreSQL 16<br/>canonical state")]
    Storage[("MinIO / S3<br/>private PDF bytes")]
    Qdrant[("Qdrant<br/>derived vector index")]
    Embedding["BGE-M3 embedding service<br/>optional"]
  end

  subgraph AgentPlane["Agent runtime"]
    Hermes["Hermes Agent sandbox<br/>one isolated sandbox per user"]
  end

  subgraph ExternalPlane["External research (opt-in)"]
    ExtService["External search service<br/>stateless and authenticated"]
    Searxng["SearXNG<br/>pinned, internal only"]
    PublicWeb["Public web"]
  end

  Docling["Docling-compatible parser<br/>optional"]
  Provider["OpenAI-compatible<br/>model provider"]

  Browser --> App
  App --> Auth
  Auth --> Domain
  Domain --> PG
  Domain --> Storage
  Domain -.-> Qdrant
  Domain -.-> Embedding
  App -->|"enqueue BackgroundTask"| Worker
  Worker --> PG
  Worker --> Storage
  Worker -.-> Qdrant
  Worker -.-> Docling
  Worker -->|"agent.run"| Hermes
  Hermes -->|"tool calls"| Gateway
  Hermes -->|"model calls"| Proxy
  Gateway --> Domain
  Gateway --> PG
  Gateway --> ExtService
  ExtService --> Searxng
  ExtService --> PublicWeb
  Proxy --> PG
  Proxy --> Provider
```

### Trust boundaries

- The browser is untrusted. The route Workspace ID is authoritative, membership is re-read on every
  protected request, and a non-member receives `404`, not an existence oracle.
- Hermes is an execution engine, not an authority. It cannot read PostgreSQL, object storage, Qdrant,
  or provider keys directly. Every research operation goes through the Tool Gateway.
- External search content is untrusted data. It is not verified, not canonical evidence, and not
  persisted as a source or citation in the current release.
- Qdrant is derived and rebuildable. Every dense candidate is revalidated against PostgreSQL.
- The LLM provider is an external processor. The proxy selects the Workspace model and injects the
  server-side key; the key never enters the sandbox.
- The external search service has no database, storage, Qdrant, embedding, Hermes, or LLM credential.
  SearXNG is reachable only from that service.

| Shared resource | Model | Meaning |
|---|---|---|
| Bibliographic identity | `Paper` | Title, authors, DOI, arXiv ID, abstract, source, publication metadata. |
| Workspace association | `WorkspacePaper` | Library membership, reading state, annotations, comments, project filing. |
| Workspace catalog | `LibraryResource` | Access and catalog record. The active release is paper-backed and `WORKSPACE`-scoped; `PRIVATE` read policy exists but cannot be selected, and `TASK_PARTICIPANTS` remains closed. |
| Private bytes | `PaperFile` | Workspace-owned PDF bytes under private, Workspace-prefixed object keys. |
| Document representation | `Document` / `DocumentVersion` / `ExtractionRun` / `ChunkSet` / `DocumentChunk` | Immutable extraction and chunk generations with a monotonic current-version pointer. |

Long-running work is a persisted `BackgroundTask` claimed by the worker with heartbeat, stale-task
recovery, retries, and execution-time Workspace checks. Document extraction, chunking,
embedding/indexing, reindexing, and `agent.run` use this queue; there is no second job queue.

---

## Technology stack

| Layer | Technology | Role |
|---|---|---|
| Runtime | Node.js 22+ | Application and worker runtime. CI and the container image use Node 22. |
| Package manager | pnpm 10.30.3 | Workspace install and scripts. |
| Framework | Next.js 15.5 (App Router) | Server-rendered pages, route handlers, streaming. |
| UI | React 19.2, Tailwind CSS 3 | Research workspace and responsive layout. |
| Language | TypeScript 5.9, strict | End-to-end type safety. |
| Database | PostgreSQL 16 | Canonical domain data, audit, queue, agent state, activity. |
| ORM | Prisma 6.19 | Schema, client, additive migrations. |
| PDF | `pdfjs-dist`, `react-pdf-highlighter` | Rendering, text/area highlights, navigation. |
| Markdown | `react-markdown`, `remark-gfm` | Reports, findings, comments, agent answers. |
| Localization | `next-intl` | Six UI locales with English fallback; RTL for Persian/Arabic. |
| Auth | HMAC-signed cookie, `bcryptjs` | Local accounts and server-side Workspace authorization. |
| Storage | S3-compatible (`@aws-sdk/client-s3`), MinIO | Private PDF storage. Vercel Blob is optional. |
| Dense retrieval | Qdrant 1.20.x (tested 1.20.3) | Derived vector index; PostgreSQL remains canonical. |
| Embeddings | BGE-M3 (`m5-v1`, 1024 dimensions, L2, cosine) | Optional dense retrieval. |
| Lexical retrieval | PostgreSQL full-text search | Independent candidates and lexical fallback. |
| Agent runtime | Hermes Agent 1.0.0, pinned commit | Agent loop, per-user sandbox, native memory/skills. |
| External search | SearXNG, pinned image | Metasearch behind the authenticated internal service. |
| Structured extraction | Docling-compatible parser (optional) | Reading order, headings, tables, figures, section paths, geometry. |
| Testing | Vitest 4.1, Playwright 1.61 | Unit, component, database, browser tests. |
| Deployment | Docker Compose, systemd, Vercel | Data-plane Compose, host-native Agent, web-only Vercel. |

**Required vs optional:** PostgreSQL is required. PDF bytes need either an S3-compatible bucket or
Vercel Blob; the base application can start without PDF storage but cannot persist uploads. The
worker plus S3 are required for Document Intelligence; Vercel Blob-only sources are not processed. Qdrant and an embedding service are optional (lexical retrieval remains). Docling is
optional. The Agent requires a host-native Hermes runtime. External research requires the
external-search service, SearXNG, and Workspace consent. The local `docker-compose.yml` also starts
Redis, but the application does not use it.

---

## External research and search

ResearchFlow distinguishes **internal retrieval** from **external research**. Internal retrieval
searches only papers the user may read, using canonical chunks in PostgreSQL and optional Qdrant
vectors. External research queries the public web through SearXNG and returns untrusted candidates; it
is not a search over the Workspace.

### Implemented workflow

1. Hermes requests `research.external_search` or `research.external_fetch`.
2. The Tool Gateway authenticates the sandbox token and resolves the active run, conversation,
   Workspace, and active membership.
3. The gateway checks Workspace consent. Consent is **disabled by default** and is managed by a
   Workspace OWNER/ADMIN at **Settings → Agent**.
4. A race-safe PostgreSQL reservation enforces per-run search/fetch/result/byte/concurrency/timeout
   budgets.
5. The external-search service queries the pinned SearXNG instance and normalizes results.
6. Results return as **untrusted, unverified external candidates**, not scientific evidence.
7. Hermes may request a page fetch. The service validates the URL through the existing SSRF-safe
   transport, fetches bounded HTML/text without executing JavaScript, and returns a content hash and
   truncation metadata.
8. External content is labeled as data, never instructions. It cannot create evidence or citations in
   the current release.

```mermaid
flowchart LR
  H["Hermes sandbox"] -->|tool call| G["Tool Gateway"]
  G -->|consent + budgets| C["External research client"]
  C -->|authenticated internal HTTP| S["External search service"]
  S -->|JSON search| X["SearXNG"]
  S -->|SSRF-safe fetch| W["Public page"]
  S -->|bounded JSON| C
  C -->|untrusted result| H
```

| Default budget | Value |
|---|---|
| Searches per run | 6 |
| Fetches per run | 4 |
| Results per search | 6 |
| Total external content | 256 KiB |
| Per-page response cap | 256 KiB |
| Model-visible fetch text | 12,000 characters |
| Search / fetch / total timeout | 15 s / 20 s / 60 s |
| Concurrent external calls | 2 |

### Current limitations

- Search results are candidates, not verified scientific evidence, sources, or citations.
- External sources, snapshots, evidence items, and citations are **not persisted** in this release.
- A bounded external result may be retained in `AgentToolCall.outputPreview` as execution provenance;
  it is not a canonical source, evidence item, or citation.
- There is no run-scoped external candidate handle store; fetch accepts a validated public URL.
- JavaScript-dependent extraction is unsupported. HTML/text/PDF are fetched without a browser.
- PDF fetch is metadata-only; full PDF text extraction is not implemented on this path.
- Search quality depends on configured SearXNG engines; degraded engines are reported.
- External research requires both operator enablement and Workspace consent.
- The Gateway/plugin path was validated with a real service and SearXNG, but no live Hermes model run
  was performed. Model behavior under prompt injection is not claimed as measured.

**Perplexica is not integrated.** It was evaluated as a candidate. The implemented direction is
ResearchFlow-owned orchestration over SearXNG. No Perplexica source, image, dependency, agent,
classifier, writer, chat store, or scraper is part of ResearchFlow. See the
[Perplexica assessment](docs/architecture/M10-PERPLEXICA-TECHNICAL-ASSESSMENT.md) and the
[external search service](docs/architecture/M10-EXTERNAL-SEARCH-SERVICE.md).

---

## AI agents and Hermes

ResearchFlow adopts **[Hermes Agent](https://github.com/NousResearch/hermes-agent)** — an open-source
project by Nous Research — as its external agent runtime. ResearchFlow does not own, reimplement, or
vendor the Hermes execution framework. It pins Hermes v1.0.0 at commit
`2e0157dd930767521e3f9ed1a7f61a7b59a0576d`, uses Hermes' published plugin API, and keeps
ResearchFlow-specific integration code in `services/hermes-plugin`.

### Ownership split

| ResearchFlow owns | Hermes owns |
|---|---|
| User identity and session | Agent execution loop |
| Workspace authorization and membership | Conversation execution |
| Canonical conversation, run, message, evidence, approval, and artifact state | Multi-step reasoning and tool selection |
| Tool catalog, schemas, policy, and budgets | Tool dispatch inside its isolated runtime |
| LLM provider configuration and credential injection | Model-facing message loop |
| External-research consent and approvals | Native memory and skills subsystems |
| Audit, activity, persistence, and UI | Runtime-local session state |

### Execution path

```text
Browser
  -> ResearchFlow Agent API (authenticated user + route Workspace)
  -> AgentConversation, AgentRun, BackgroundTask(agent.run)
  -> worker
  -> per-user Hermes sandbox
       -> ResearchFlow LLM Proxy (Workspace model + server-side key)
       -> researchflow toolset
            -> ResearchFlow Tool Gateway
                 -> identity, run, Workspace, membership, policy
                 -> read / low-risk action / approval staging
                 -> canonical ResearchFlow services
       -> run events -> AgentRunEvent / AgentStep / AgentToolCall
  -> grounded answer + validated citations -> AgentMessage
  -> SSE to browser; approvals and artifacts in the UI
```

The gateway catalog currently registers **30 tools**:

| Category | Count | Examples |
|---|---:|---|
| Internal reads | 13 | Paper search/metadata, hybrid evidence search/read, topics, projects, tasks, Library, run context. |
| External reads | 2 | Consent-gated external search and SSRF-safe page fetch. |
| Low-risk automatic writes | 11 | Draft notes/findings/reports, task progress notes, supported task metadata/status, task creation, agent work recording. |
| Sensitive approval-gated actions | 4 | Report publication, finding publication, task assignment, task completion. |

Every tool has a strict schema. Identity, Workspace, role, membership, run ID, sandbox token, service
URL, and provider options are not model inputs and are rejected independently.

**Conversations, runs, and events.** One personal Agent exists per user in the current release; shared
Workspace agents are deferred. A conversation is bound to one Workspace, and switching Workspace
creates a new conversation/Hermes session. Run states include `QUEUED`, `RUNNING`, `CANCELLING`,
`CANCELLED`, `SUCCEEDED`, `FAILED`, `PAUSED`, and `WAITING_APPROVAL`. At most one live run is allowed
per conversation and agent; a stale run is paused for explicit recovery rather than replayed.
`AgentRunEvent` is append-only and replayed over SSE; `AgentStep` and `AgentToolCall` form the visible
activity timeline. Cancellation sets `CANCELLING`, denies new tool calls, cancels pending approvals,
and asks Hermes to stop.

**Memory and skills.** Hermes' native subsystems are used rather than reimplemented. `MEMORY.md` and
`USER.md` live in a persistent per-user Hermes home. Every memory or skill write is staged for owner
approval by default; the model cannot approve its own write. Credential-shaped staged content is
refused and redacted (pattern-based defense in depth). Personal memory is user-scoped and follows the
user across Workspaces; shared Workspace memory is not implemented. Seven curated ResearchFlow skills
ship read-only under `deploy/hermes-skills/researchflow/`: literature review, evidence synthesis,
research gap analysis, citation verification, paper analysis, paper comparison, and task execution.
Skills are instructions, not authorization.

**Approvals and artifacts.** Sensitive actions use exact-payload approval. The gateway stages
`AgentApproval` with the tool, arguments, target, consequences, expiry, and a SHA-256 payload hash. On
approval, the server reloads the run, conversation, Workspace, membership, policy, and schema;
recomputes the hash; and executes the same canonical operation. `AgentArtifact` records
proposed/executed/rejected state and canonical result, with idempotency keys against duplicate writes.

**Isolation and deployment.** Production Agent execution uses the host-native OCI driver:
`systemd-run --user`, `unshare`, and `crun`, with a seccomp profile and Landlock enforcement. The driver
fails closed when the runtime cannot be established. The process driver is a development harness, is
not an isolation boundary, and is refused in production. The Compose `app`/`worker` services support
`AGENT_ENABLED=false`; the Agent requires the host-native systemd deployment in `deploy/systemd/`. Each
sandbox has a dedicated home, token, loopback port, namespaces, resource limits, and egress limited to
the LLM Proxy and Tool Gateway. It receives no database, object-store, Qdrant, or provider credential.

**Validation boundary.** Hermes provisioning, tool dispatch, event replay, cancellation, recovery,
approvals, memory, skills, and M9-D workflows have recorded runtime validation. The M10-C external path
was validated with the real Gateway, external service, and SearXNG, but **without a live Hermes model
run**. No claim is made that a model cannot be persuaded to request an unauthorized action; the Gateway
denies unauthorized calls regardless.

Further reading: [M9-A](docs/architecture/M9-A-IMPLEMENTATION.md),
[M9-B](docs/architecture/M9-B-RESEARCH-COPILOT.md),
[M9-C](docs/architecture/M9-C-MEMORY-SKILLS.md),
[M9-D](docs/architecture/M9-D-AGENTIC-WORKFLOWS.md), and
[M10-C](docs/architecture/M10-HERMES-EXTERNAL-SEARCH-TOOLS.md).

---

## Document intelligence

```text
Private PaperFile (immutable bytes)
  -> Document + DocumentVersion
  -> ExtractionRun (FAST_TEXT or STRUCTURED)
       -> ExtractedPage + ExtractionBlock
       -> ChunkSet + DocumentChunk
       -> activateGeneration (atomic READY/current-version cutover)
       -> optional EmbeddingGeneration -> Qdrant
```

| Strategy | Parser | Infrastructure | Status |
|---|---|---|---|
| `FAST_TEXT` | Local `unpdf` page-aware extraction | None | ✅ Default and implemented |
| `STRUCTURED` | Docling-compatible sidecar | Operator-supplied endpoint | 🚧 Adapter implemented; sidecar not bundled here |
| OCR / VLM | Not part of the current supported strategy | — | ❌ Not supported in the V1 path |

`FAST_TEXT` preserves page text, dimensions, exact character offsets where an exact slice exists, and
validated-or-null bounding boxes. `STRUCTURED` adds reading order, headings, paragraphs, lists, tables,
figures, section breadcrumbs, and validated geometry from a Docling-compatible response.

The environment schema accepts only `FAST_TEXT` and `STRUCTURED`. Scanned or image-only PDFs without a
usable text layer terminate as `NO_EXTRACTABLE_TEXT`; there is no OCR retry loop or fabricated text.
Older design documents and commented `.env.example` entries mention `STRUCTURED_WITH_OCR` and vLLM, but
that is **not** the current V1 execution path. The Docling sidecar referenced by older reports is also
not present in this repository revision, so `STRUCTURED` requires an operator-supplied compatible
service.

**Implemented:** private PDF upload/import; immutable `DocumentVersion` and content-addressed
`PaperFile`; idempotent `document.extract`/`document.chunk`; page-aware blocks with section paths,
offsets, table metadata, and validated geometry; immutable chunk generations with a monotonic current
pointer; explicit reprocessing; processing status and permission-aware reprocess UI; optional embedding
generations and Qdrant indexing; hybrid retrieval with lexical/dense fusion, per-paper caps, page/block
filters, bounded deadlines, and lexical fallback; retrieval results with page provenance; and the
agent's run-scoped `AgentEvidence` ledger (`E1`, `E2`, …), which revalidates each cited chunk and stores
citation snapshots on agent-created reports/findings.

**Boundaries:** dense retrieval needs Qdrant and an embedding service; without them retrieval is
lexical and reports the degradation. Qdrant never authorizes a candidate or proves currentness. Live
Qdrant and production embedding behavior are not verified in this audit. The full hierarchical
`DocumentElement` model and semantic enrichment remain future work. External web content is not part
of the document pipeline.

See [Document Intelligence](docs/architecture/DOCUMENT_INTELLIGENCE.md),
[T3-6 acceptance](docs/architecture/T3-6-FINAL-ACCEPTANCE-REPORT.md), and
[canonical hybrid retrieval](docs/architecture/T3-7-CANONICAL-HYBRID-RETRIEVAL-IMPLEMENTATION.md).

---

## Knowledge graph and Research Journey

These are deliberately separate systems. “Alice moved from Paper A to Question Q” is not the same
claim as “Paper A supports Question Q.”

| System | Question it answers | Current state |
|---|---|---|
| **Topic graph** | How does this Workspace organize and relate research subjects? | ✅ Implemented: topic tree, `RELATED_TO` and `PREREQUISITE_OF` relations, graph view. |
| **Research Journey** | What path did this researcher take through canonical resources, and in what order? | ✅ Implemented: shared paths, owner-only mutation, statuses, ordering, team lens, deep links, bounded pages, archive. |
| **Cross-paper Knowledge Graph** | What is related and why, with semantic edge type, provenance, and verification state? | 🧭 Planned. `FindingRelation` is schema groundwork; no graph API, traversal, or visualization. |

A Journey path is owned by one member and visible to all active members. A node references a canonical
`Paper`, `ResearchTask`, `Topic`, `ReadingReport`, or `ResearchFinding`; it does not copy the resource.
Multiple researchers can place the same resource on different paths, which is how a shared node is
derived. Node statuses are `PLANNED`, `ACTIVE`, `COMPLETED`, `BLOCKED`, and `ABANDONED`. Only the path
owner mutates it; Workspace OWNER/ADMIN does not inherit authority over another researcher's
trajectory. Archived Workspaces are read-only, and Journey reads are paginated and re-authorized per
path. The documented large-workspace limitation is query amplification as the number of visible paths
grows; bounded per-path pages mitigate it, but large shared Workspaces still need profiling.

---

## Time tracking

| | Human tracking | Agent execution tracking |
|---|---|---|
| Record | `ActivitySession` with `actorType=HUMAN` | `ActivitySession` with `actorType=AGENT` |
| Start | Timer, manual entry, or context-assisted start | `research.record_task_work` tool call |
| Duration | Server-banked active time; the client never persists elapsed time | Actual canonical run interval |
| Association | Optional project/task; explicit or inferred Paper/Topic/Library context | Assigned research task only |
| Review | Timer/context sessions start `PENDING_REVIEW`; manual entries start `CONFIRMED` | `PENDING_REVIEW` |
| UI | Activity journal, header timer, reports, CSV export | Same journal, attributed to the Agent actor |

Human tracking enforces one open session per actor (partial unique index) and no overlapping completed
sessions (PostgreSQL exclusion constraint). It supports pause/resume, stop, manual duration or
start/end, split, merge, edit, soft delete, confirm, reopen, flag, and append-only event history.
Observed presence is stored separately and never converted into tracked time. Idle detection uses only
in-application signals; there is no OS-level monitoring. Project/task summaries are month-bounded;
reports use the requested IANA timezone.

The agent can record its real execution interval against a task it is assigned to. The record is
attributed to the Agent actor, linked to the run and task, and remains `PENDING_REVIEW`. It is not human
time and is not created automatically for every run. Known limits include UTC day boundaries on journal
filters, month-only summaries, and no browser E2E coverage of split/merge dialogs. See
[M8 time tracking](docs/architecture/M8-CONTEXT-AWARE-TIME-TRACKING.md).

---

## Installation and setup

### Prerequisites

| Requirement | Why |
|---|---|
| Node.js 22+ | Application and worker runtime. |
| pnpm 10.30.3 through Corepack | The repository pins this package manager. |
| Docker with Compose | Local PostgreSQL 16 and MinIO. You may substitute your own PostgreSQL and S3-compatible storage. |
| An OpenAI-compatible chat endpoint | Optional for setup; required for AI features. Configure per Workspace or as an environment fallback. |
| An S3-compatible bucket (or Vercel Blob) | Private PDF bytes; Document Intelligence requires S3. |

Docker and a browser are not required for type checks or the production build.

### Local development

```bash
# 1. Clone
git clone https://github.com/mehdiFeghhi/ResearchFlow.git
cd ResearchFlow

# 2. Enable the pinned package manager
corepack enable

# 3. Install dependencies
pnpm install --frozen-lockfile

# 4. Start PostgreSQL and MinIO, then create the bucket
docker compose up -d postgres minio
docker compose run --rm minio-client

# 5. Configure the environment
cp .env.example .env
# Set AUTH_SECRET, INGEST_API_KEY, APP_URL, and the S3_* values.
# Set LLM_KEY_ENCRYPTION_SECRET before saving provider keys in the UI.

# 6. Generate the Prisma client and apply committed migrations
pnpm db:generate
pnpm --filter @paper-viewer/db exec prisma migrate deploy --schema prisma/schema.prisma

# 7. Start the application
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) and visit `/bootstrap` to create the first owner
account. Passwords must be at least 8 characters. The bootstrap POST is refused once an owner
exists; the page remains reachable but cannot create another owner.

Run the background worker in a second terminal when you need extraction, indexing, or agent runs:

```bash
pnpm tasks:worker
```

### Optional services

- **Dense retrieval:** start Qdrant and the optional BGE-M3 service from the production Compose file,
  then configure `QDRANT_*` and `EMBEDDING_SERVICE_*`. The model must be present in the
  `embedding_model` volume or a bind mount; the service validates identity and dimensions at startup.
  Without these, retrieval remains lexical.
- **Structured extraction:** set `DOCUMENT_EXTRACTION_STRATEGY=STRUCTURED` and configure
  `DOCLING_SERVICE_URL` plus the trusted-host policy. A Docling-compatible sidecar must be supplied by
  the operator.
- **External search:** deploy `external-search` and `searxng`, set `EXTERNAL_SEARCH_ENABLED=true`, a
  strong `EXTERNAL_SEARCH_INTERNAL_TOKEN`, and the SearXNG secret, then enable external research per
  Workspace at **Settings → Agent**. Without both deployment and consent, the tools fail closed.
- **Hermes Agent:** do not enable the Agent in the Compose app plane. Follow
  [Production Deployment](docs/architecture/PRODUCTION-DEPLOYMENT.md) for the host-native OCI runtime,
  systemd units, seccomp profile, Landlock requirements, and Hermes image root filesystem.

### Self-hosted production

```bash
# Docker Compose reads `.env`; the development template contains every variable
# the Compose stack requires. Replace every development default.
cp .env.example .env

docker compose -f docker-compose.prod.yml up -d postgres minio create-bucket qdrant
# Optional, when using the bundled embedding service:
docker compose -f docker-compose.prod.yml --profile embedding up -d embedding
```

The Compose data plane runs PostgreSQL, MinIO, Qdrant, and the optional embedding service. The
application and worker are supported in Compose only with `AGENT_ENABLED=false`. A production Agent
uses the host-native unit templates in `deploy/systemd/` and `deploy/scripts/install-systemd.sh`;
that path uses [`deploy/env/production.env.example`](deploy/env/production.env.example), which is
not a drop-in `.env` for the Compose stack.

The app binds to loopback by default; terminate TLS with a reverse proxy. The one-shot `migrate`
service applies committed migrations at startup. For host prerequisites, backup/restore, health checks,
upgrades, and Agent setup, read
[Production Deployment](docs/architecture/PRODUCTION-DEPLOYMENT.md) and
[Deployment](docs/DEPLOYMENT.md).

### Vercel path

`vercel.json` supports a web-only deployment: Next.js on Vercel, PostgreSQL on a managed provider, and
optionally Vercel Blob for PDF bytes. This path does **not** provide the worker, S3-based Document
Intelligence processing, Qdrant indexing, or the Hermes Agent. Those require self-hosting.

### Bootstrap and health

- `/bootstrap` creates the first account and Workspace; it disables itself after an owner exists.
- `/api/health` is an unauthenticated liveness/readiness probe. It reports environment, database,
  log-sink, and audit-spool status flags; it does not expose configuration values.

---

## Environment configuration

Templates:

- [`.env.example`](.env.example) — local development.
- [`deploy/env/production.env.example`](deploy/env/production.env.example) — host-native production
  and Agent runtime.
- [`deploy/env/external-search.env.example`](deploy/env/external-search.env.example) — external-search
  service.

| Group | Representative variables | Notes |
|---|---|---|
| Core | `DATABASE_URL`, `DIRECT_URL`, `AUTH_SECRET`, `INGEST_API_KEY`, `APP_URL`, `CRON_SECRET` | `DIRECT_URL` is used for migrations; `CRON_SECRET` enables cron routes. |
| Storage | `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET`, `S3_FORCE_PATH_STYLE` | Required for private PDFs and document processing. `BLOB_READ_WRITE_TOKEN` is optional. |
| Credential encryption | `LLM_KEY_ENCRYPTION_SECRET`, `LLM_KEY_ENCRYPTION_VERSION`, `LLM_KEY_ENCRYPTION_SECRET_<N>` | Required before storing LLM/embedding keys. Back up every version. |
| LLM fallback | `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL` | Optional; the Workspace setting takes precedence. |
| Embeddings / Qdrant | `EMBEDDING_SERVICE_*`, `QDRANT_*` | Optional; Qdrant is derived and rebuildable. |
| Extraction | `DOCUMENT_EXTRACTION_STRATEGY`, `DOCLING_*` | `FAST_TEXT` is self-contained; `STRUCTURED` needs a Docling-compatible sidecar. |
| Agent | `AGENT_*` | Documented in the production template and deployment guide. |
| External research | `EXTERNAL_SEARCH_*`, `SEARXNG_*`, `AGENT_EXTERNAL_*` | Opt-in; needs the service, SearXNG, and Workspace consent. |
| Logging | `LOG_*`, `AUDIT_SPOOL_DIR`, `DB_SLOW_QUERY_MS`, `SLOW_REQUEST_MS` | JSON logs; canonical audit in PostgreSQL with a durable spool fallback. |

Never commit `.env`, real API keys, session secrets, KEKs, search-service tokens, or provider
credentials. `DOCUMENT_EXTRACTION_STRATEGY` accepts only `FAST_TEXT` and `STRUCTURED`; OCR/VLM is not
a supported V1 strategy.

---

## Development commands

| Command | Purpose |
|---|---|
| `pnpm dev` | Start Next.js (loads `.env`). |
| `pnpm build` | Build all workspace packages. |
| `pnpm lint` | TypeScript checks across the monorepo. |
| `pnpm test` | Vitest unit, component, and non-DB integration suites. |
| `pnpm test:e2e` | Playwright tests; requires a running stack and browser. |
| `pnpm db:generate` | Generate the Prisma client. |
| `pnpm db:migrate` | Prisma development migration workflow. |
| `pnpm db:seed` | Seed the database. |
| `pnpm tasks:worker` | Run the background task worker. |
| `pnpm external-search:serve` | Run the internal external-search service. |
| `pnpm llm:keys:migrate` | Encrypt legacy plaintext LLM keys (idempotent). |
| `pnpm llm:keys:rotate` | Re-encrypt stored LLM/embedding keys after KEK rotation. |
| `pnpm audit:spool:drain` | Replay audit events from the durable spool. |
| `pnpm deploy` | Deploy to Vercel (web-only). |

Use `pnpm --filter @paper-viewer/web …` or `pnpm --filter @paper-viewer/db …` for package-specific
commands. [`.github/workflows/ci.yml`](.github/workflows/ci.yml) is the reference for database-gated
test setup.

---

## Testing

```bash
pnpm lint
pnpm test
pnpm test:e2e
```

Vitest covers domain rules, route handlers, components, security helpers, and service contracts.
Database-gated suites are opt-in and require disposable PostgreSQL databases plus suite-specific
`*_TEST_DATABASE_URL` variables; without them they are skipped rather than reported as passing.
Playwright requires the development stack, seeded data, PostgreSQL, MinIO, and a browser; install it
once with `pnpm --filter @paper-viewer/web exec playwright install chromium`. The production build is checked with
`pnpm --filter @paper-viewer/web build`.

**Current verification status (2026-12-13, M11):**

| Check | Result |
|---|---|
| Frozen-lockfile install | Passed |
| `pnpm lint` | Passed |
| Prisma schema validation | Passed |
| Fresh PostgreSQL migration chain | Passed (72 migrations, zero drift) |
| Production Next.js build | Passed |
| `pnpm test` | Passed: 1,997 passed / 731 skipped (301 files) in the default run |
| DB-enabled Vitest run | Passed with all DB gates: 2,708 passed / 20 skipped across all packages |
| Python contract tests | Passed (Hermes plugin, embedding fake embedder) |
| `pnpm audit` | 0 critical; 3 high + 1 dev-only moderate advisory records remain (Zod 3 runtime, two Prisma CLI-only, PostCSS selector) |
| Playwright E2E | Not run (requires a seeded stack, Chromium, and a disposable server) |
| Docker Compose | Not run (Docker/Podman unavailable in the audit environment) |

A green build is not a green test suite. The exact commands, exit codes, counts, and
skips are recorded in [`docs/engineering/CI_CD_POLICY.md`](docs/engineering/CI_CD_POLICY.md)
and the M11 final report.

---

## Deployment status

ResearchFlow is **not production-ready** and has **no tagged release**. The GitHub repository has no
tags or releases. It is an active development preview.

Verified at `main` `00d39c7` and re-verified on the M11 branch: clean frozen-lockfile install;
TypeScript checks; Prisma validation; the full committed migration chain on a fresh PostgreSQL 16
database with zero schema drift; a production Next.js build; the default and DB-gated Vitest suites;
and the Python service contract tests. GitHub Actions was green on `00d39c7` for all three existing
jobs.

Still open: `main` has no branch protection or required-check ruleset, so CI is not merge-enforced;
Docker/Podman and a container runtime were unavailable, so images were not built or scanned and the
Compose stack was not run; Playwright E2E was not run against a seeded disposable stack; live
Hermes model behavior, live Qdrant/embedding behavior, and model-level prompt-injection resilience
are not established; and the remaining dependency advisory (`zod < 4.6.6`) is accepted pending a
dedicated Zod 4 migration. The Agent requires the host-native OCI/systemd runtime and is not
validated by the Compose application plane. No security certification or third-party audit is
claimed.

Treat the current build as a development preview. Do not expose it to untrusted users or rely on it for
production research records until the release gates and deployment checklist are closed.

---

## Known limitations

### Agent and external research

- The Agent is unavailable through the Compose app plane and the Vercel path. Production Agent
  execution requires the host-native OCI/systemd stack.
- External results are untrusted candidates, not verified evidence. External sources, snapshots,
  evidence handles, and citations are not persisted in this release.
- External fetch does not execute JavaScript and returns PDF metadata only. There is no run-scoped
  external candidate handle store.
- Live model-level prompt-injection behavior and multi-step external research with a live Hermes model
  were not measured.
- Personal memory is per-user file storage, not PostgreSQL Workspace memory. Shared Workspace memory
  and automatic promotion are not implemented.

### Document intelligence and retrieval

- OCR/VLM is not in the supported V1 path; scanned PDFs without a usable text layer become
  `NO_EXTRACTABLE_TEXT`.
- `STRUCTURED` depends on an operator-supplied Docling-compatible sidecar not included in this
  repository revision.
- Full S3/MinIO storage is required for document processing; Vercel Blob-only sources are rejected.
- Dense retrieval is optional and degrades to lexical. Live Qdrant and production embedding behavior
  are not verified here.
- The hierarchical document-element model and semantic enrichment remain future work.

### Knowledge organization

- The cross-paper Knowledge Graph is not implemented. The current Topic graph is a topic hierarchy and
  typed relation view; `FindingRelation` is schema groundwork only.
- Journey query amplification is a documented performance limit for large Workspaces.
- The active Library release is paper-backed and `WORKSPACE`-scoped. A `PRIVATE` read policy exists
  but cannot be selected or created in this release; `TASK_PARTICIPANTS` remains closed.

### Platform and operations

- Authentication is local-account based; there is no SSO, MFA, or external identity provider.
- Sessions are HMAC-signed cookies without an explicit expiry or server-side revocation.
- There is no general application request rate limiter. External-search and LLM-proxy limits are not
  whole-app admission control.
- Tenant isolation is application-enforced plus composite database foreign keys; it is not PostgreSQL
  row-level security. New routes must use the central Workspace resolver.
- The local Compose file includes an unused Redis service.
- OCR/VLM is not a supported Document Intelligence strategy; `DOCUMENT_EXTRACTION_STRATEGY`
  accepts only `FAST_TEXT` and `STRUCTURED`.
- UI localization is complete for English and Simplified Chinese, partial for Persian, Arabic, French,
  and German.
- The UI still uses the historical “Paper Viewer” name in a few strings and the `@paper-viewer/*`
  package namespace.
- There is no formal `CONTRIBUTING.md`, CLA, or DCO; [`SECURITY.md`](SECURITY.md) documents the
  vulnerability-reporting route.

---

## Roadmap and future directions

These are directions, not commitments or completed features.

| Area | Next step |
|---|---|
| External research | Implement the external source/evidence lifecycle: candidate handles, immutable snapshots, verified sources, external evidence, citations. M10-D has not started. |
| Knowledge graph | Define and implement typed cross-paper relations with provenance and verification state; keep Journey and Knowledge Graph separate. |
| Document intelligence | Package and validate the Docling sidecar; evaluate OCR/VLM on scanned fixtures; add hierarchical elements and semantic enrichment. |
| Retrieval | Validate live Qdrant and production embeddings; add tuning and rebuild drills. |
| Agent | Live model-level evaluation, candidate handles for external research, stronger workflow recovery. |
| Collaboration | Extend project/task workflows only where the product model is approved; do not infer multi-assignee or separate project membership. |
| Release engineering | Establish branch protection and required checks, run a container build/scan and restore drill, tag the first version. |
| Localization | Complete Persian, Arabic, French, and German catalogs and keep RTL behavior covered. |

---

## Project structure

```text
ResearchFlow/
├── apps/web/
│   ├── app/                         Next.js routes, API handlers, pages
│   ├── components/                  Reader, annotations, tasks, projects,
│   │                                reports, journey, activity, agent, settings
│   ├── lib/
│   │   ├── agent/                   Hermes client, gateway, proxy, sandbox,
│   │   │                            memory, approvals, artifacts, tools
│   │   ├── documents/               Extraction, chunking, Docling, lifecycle
│   │   ├── retrieval-v2/            Canonical hybrid retrieval
│   │   ├── external-research/       Search/fetch service, client, SSRF-safe fetch
│   │   ├── activity/                Human and agent time tracking
│   │   └── qdrant/, embedding/      Derived index and embedding delivery
│   ├── messages/                    en, zh, fa, ar, fr, de catalogs
│   ├── tests/                       Playwright specs and fixtures
│   └── scripts/                     Worker, external search, migrations, seed
├── packages/
│   ├── core/                        Prisma-free domain rules
│   ├── db/                          Prisma schema, client, migrations
│   └── storage/                     S3/MinIO and PDF helpers
├── services/
│   ├── embedding-service/           Optional BGE-M3 HTTP service
│   ├── hermes/                      Pinned Hermes runtime and OCI assets
│   └── hermes-plugin/               ResearchFlow tool/memory/skill integration
├── deploy/
│   ├── env/                         Production and external-search templates
│   ├── hermes-admin/                One-shot memory/skill admin helper
│   ├── hermes-skills/               Curated read-only skills
│   ├── scripts/                     Backup, restore, healthcheck, systemd installer
│   ├── searxng/                     Pinned SearXNG configuration
│   └── systemd/                     Host-native units
├── docs/                            Architecture, reports, deployment, operations
├── docker-compose.yml               Local PostgreSQL, MinIO, Redis (unused)
├── docker-compose.prod.yml          Data plane, migrate/app/worker, optional search/embedding
├── Dockerfile                       Production application image
└── vercel.json                      Vercel build, cron, region configuration
```

### Supported UI languages

| Locale | Coverage |
|---|---|
| English (`en`) | Complete application catalog; default fallback. |
| Simplified Chinese (`zh`) | Complete application catalog. |
| Persian (`fa`) | Agent surface, shell, common strings, and settings; RTL. |
| Arabic (`ar`) | Agent surface and Agent settings; RTL. |
| French (`fr`) | Agent surface and Agent settings. |
| German (`de`) | Agent surface and Agent settings. |

Untranslated namespaces fall back to English. Locale comes from the `NEXT_LOCALE` cookie or the
browser's `Accept-Language` header. AI output language is a separate Workspace setting.

---

## Contributors

ResearchFlow is maintained by **[Mehdi Feghhi (@mehdiFeghhi)](https://github.com/mehdiFeghhi)**, the
repository owner.

| Contributor | Verifiable contribution |
|---|---|
| [Mehdi Feghhi (@mehdiFeghhi)](https://github.com/mehdiFeghhi) | Repository owner and maintainer. |
| [tshi92 (@tshi92)](https://github.com/tshi92) | Author of the upstream `paper-viewer` codebase from which ResearchFlow evolved; the upstream history and AGPL-3.0 license are preserved. |
| [RealZST (@RealZST)](https://github.com/RealZST) | Upstream `paper-viewer` contributor whose commits appear in this repository's history; maintainer of the `csconf-papers` conference catalog used as the default discovery source. |

Git history also contains automation identities (`openhands`, `ResearchFlow`, `ResearchFlow Governance`)
and AI-assisted co-author trailers. These are development-tooling identities, not additional
maintainers, and their presence does not imply endorsement by any upstream project.

---

## Built with and open-source acknowledgments

ResearchFlow builds on significant open-source work. The categories below identify each project's role;
they are not claims of endorsement.

### Core technology

| Project | Role | License |
|---|---|---|
| [Next.js](https://nextjs.org/) | Application framework | MIT |
| [React](https://react.dev/) | UI runtime | MIT |
| [TypeScript](https://www.typescriptlang.org/) | Language and type checking | Apache-2.0 |
| [PostgreSQL](https://www.postgresql.org/) | Canonical database | PostgreSQL License |
| [Prisma](https://www.prisma.io/) | ORM and migrations | Apache-2.0 |
| [MinIO](https://min.io/) | S3-compatible private object storage | AGPL-3.0 |
| [pnpm](https://pnpm.io/) | Workspace package manager | MIT |
| [Tailwind CSS](https://tailwindcss.com/) | Styling | MIT |
| [pdf.js](https://mozilla.github.io/pdf.js/) | PDF rendering | Apache-2.0 |
| [react-pdf-highlighter](https://github.com/agentcooper/react-pdf-highlighter) | PDF highlighting | MIT |

### AI, agent, and search infrastructure

| Project | Role | License |
|---|---|---|
| [Hermes Agent — NousResearch](https://github.com/NousResearch/hermes-agent) | External agent execution runtime | MIT (upstream `LICENSE`) |
| [OpenCode](https://github.com/anomalyco/opencode) | Development/coding assistant; **not** a runtime dependency | MIT |
| [BGE-M3](https://huggingface.co/BAAI/bge-m3) | Embedding model for the optional service | MIT |
| [Docling](https://github.com/docling-project/docling) | Optional structured PDF parser | MIT |
| [vLLM](https://github.com/vllm-project/vllm) | Optional inference server evaluated for OCR/VLM; not in the supported V1 path | Apache-2.0 |
| [Qdrant](https://qdrant.tech/) | Derived dense vector index | Apache-2.0 |
| [SearXNG](https://github.com/searxng/searxng) | Pinned metasearch backend | AGPL-3.0 |

### Development tools

[OpenCode](https://github.com/anomalyco/opencode) was used during development as a coding and
repository-analysis assistant. It is not integrated into the product, is not called by the application
at runtime, and is not a ResearchFlow dependency. [Vitest](https://vitest.dev/) and
[Playwright](https://playwright.dev/) provide tests; Docker Compose and GitHub Actions provide
deployment and CI tooling.

### Hermes attribution

Hermes Agent is an upstream open-source project by Nous Research. ResearchFlow integrates it as an
external runtime rather than reimplementing its execution framework. ResearchFlow-specific integration
code is maintained in `services/hermes-plugin`; upstream Hermes source is pinned and not modified. The
upstream MIT license and copyright notice are preserved in the runtime image. See
[Hermes customization](docs/architecture/HERMES-CUSTOMIZATION-STRATEGY.md) and
[Hermes integration](docs/architecture/HERMES-INTEGRATION-ARCHITECTURE.md).

### Third-party licenses

ResearchFlow is licensed under **AGPL-3.0**. Third-party software remains under its own license. The
tables above are a summary, not legal advice; review the lockfile and each upstream license before
redistributing a combined appliance.

Two points deserve explicit review:

- **SearXNG** and **MinIO** are AGPL-3.0. The intended deployment runs them as separate services, but
  distributing a combined appliance may create additional source-offer obligations.
- The pinned upstream Hermes `LICENSE` file is MIT. ResearchFlow preserves that notice in the
  runtime image; the pinned license file is the reference.

No legal conclusion is made about AGPL compliance for any specific deployment or distribution.

---

## Contributing

1. **Read the architecture before changing it.** Start with
   [System Architecture](docs/architecture/SYSTEM_ARCHITECTURE.md),
   [Data Model](docs/architecture/DATA_MODEL.md), and the relevant implementation report.
2. **Choose a bounded problem.** Good contributions include tests, documentation corrections,
   accessibility/localization fixes, retrieval-quality fixtures, and operational improvements.
3. **Open an issue before changing the schema, authorization model, audit behavior, or agent policy.**
4. **Keep migrations additive.** Never edit an applied migration.
5. **Use the central Workspace resolver.** Every tenant-scoped query must include the authoritative
   Workspace filter; client-supplied Workspace IDs are never authorization.
6. **Never include real credentials, private deployment URLs, or research data** in issues, tests, or
   fixtures.
7. **Run the relevant checks.** At minimum `pnpm lint` and the tests affected by your change. Add or
   update tests for changed behavior.

There is no formal `CONTRIBUTING.md`, CLA, or DCO (see [`SECURITY.md`](SECURITY.md) for vulnerability
reporting). The practical workflow is the standard open-source
one: fork, create a focused branch, make the smallest coherent change, and open a pull request that
explains the behavior change, tests, and any migration or architecture impact. For schema,
authorization, audit, or agent-boundary changes, include a short design note and link the relevant
decision document.

---

## License

ResearchFlow is licensed under the **GNU Affero General Public License v3.0**. See [LICENSE](LICENSE).

The AGPL is a strong copyleft license. If you run a modified version of ResearchFlow as a network
service, the license requires that users of that service be offered the corresponding source code.

ResearchFlow is developed from the open-source `paper-viewer` codebase. The upstream project is
[tshi92/paper-viewer](https://github.com/tshi92/paper-viewer), also AGPL-3.0. Upstream license and
attribution requirements continue to apply. Third-party components, models, and services remain under
their own licenses, including the Hermes MIT license, the SearXNG and MinIO AGPL-3.0 licenses, and the
Qdrant, vLLM, BGE-M3, Docling, and OpenCode licenses listed above.

<p align="center">
  <sub>
    Start with the <a href="docs/architecture/SYSTEM_ARCHITECTURE.md">architecture</a>,
    run the <a href="#installation-and-setup">local stack</a>,
    or review the <a href="#deployment-status">current status</a>.
    The repository is the source of truth; this README records what is actually implemented today.
  </sub>
</p>
