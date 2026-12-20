# ResearchFlow

[![CI](https://github.com/mehdiFeghhi/ResearchFlow/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/mehdiFeghhi/ResearchFlow/actions/workflows/ci.yml)
[![CodeQL](https://github.com/mehdiFeghhi/ResearchFlow/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/mehdiFeghhi/ResearchFlow/actions/workflows/codeql.yml)
[![Deployment smoke](https://github.com/mehdiFeghhi/ResearchFlow/actions/workflows/deploy-smoke.yml/badge.svg?branch=main)](https://github.com/mehdiFeghhi/ResearchFlow/actions/workflows/deploy-smoke.yml)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](./LICENSE)

**ResearchFlow is an open-source, self-hosted collaborative research workstation.** It brings research organisation, literature discovery, paper and document intelligence, research journeys, AI agents, website research, task management and time tracking into one unified Workspace.

Unlike a PDF reader, a reference manager, a chatbot or a project dashboard in isolation, ResearchFlow connects discovery to evidence, evidence to research paths, and research paths to deliverables — with every claim traceable to a canonical source.

## See ResearchFlow in Action

[![ResearchFlow — A Collaborative Research Workstation (video)](docs/media/video/screenshots/thumbnail.jpg)](https://github.com/mehdiFeghhi/ResearchFlow/releases/download/v0.1.1/researchflow-walkthrough.mp4)

**[▶ Watch the full 2 min 32 s product walkthrough](https://github.com/mehdiFeghhi/ResearchFlow/releases/download/v0.1.1/researchflow-walkthrough.mp4)** · [Download the MP4](https://github.com/mehdiFeghhi/ResearchFlow/releases/download/v0.1.1/researchflow-walkthrough.mp4) · [v0.1.1 release](https://github.com/mehdiFeghhi/ResearchFlow/releases/tag/v0.1.1)

This narrated walkthrough is recorded from the real, production-built application: the collaborative Workstation, the Library and canonical papers, the Literature Discovery Galaxy, the living Persian Research Journey, configurable research assistance, and activity, tasks and time tracking. English subtitles are embedded and also available as an [SRT sidecar](docs/media/video/researchflow-walkthrough.srt); the [storyboard, narration and production scripts](docs/media/video/README.md) are included in the repository.

[![ResearchFlow — Research Journey with the Persian carpet and Literature Galaxy Portal](docs/media/screenshots/07-research-journey-portal.png)](docs/media/screenshots/07-research-journey-portal.png)

> **Project status:** **v0.1.1 documentation/media release on the v0.1.0 public source baseline** (annotated tag `v0.1.1`; the immutable `v0.1.0` tag, release and assets are unchanged). The official walkthrough is attached to the [`v0.1.1` GitHub Release](https://github.com/mehdiFeghhi/ResearchFlow/releases/tag/v0.1.1); see [`V0.1.1-RELEASE-NOTES.md`](./docs/release/V0.1.1-RELEASE-NOTES.md). Original public source release: **v0.1.0** (annotated tag `v0.1.0`, public GitHub Release; optional GHCR image publication via the manual release workflow). Supported profile is self-hosted, single-node, non-Agent **Profile A** (`AGENT_ENABLED=false`). **No public production deployment is performed by the release**; production deployment remains an operator action requiring authorized infrastructure and the public deployment checklist. Release-owner risk acceptance for ACC-01/ACC-02 is recorded (2026-12-20), and final candidate/CI/scan evidence is in [`V0.1.0-FINAL-PUBLIC-RELEASE-REPORT.md`](./docs/reports/release-readiness/V0.1.0-FINAL-PUBLIC-RELEASE-REPORT.md). `main` is governed by the `main-protection` ruleset with nine required checks. See [`V0.1.0-RELEASE-NOTES.md`](./docs/release/V0.1.0-RELEASE-NOTES.md), the [release-governance package](./docs/reports/release-governance/RELEASE-GOVERNANCE-EXECUTIVE-REPORT.md), [`V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md`](./docs/release/V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md) and [`RELEASE_PROCESS.md`](./docs/engineering/RELEASE_PROCESS.md). This README describes what the code actually implements, including functional limits and deployment requirements.

---

## Contents

- [See ResearchFlow in Action](#see-researchflow-in-action)
- [Why ResearchFlow exists](#why-researchflow-exists)
- [Core capabilities](#core-capabilities)
- [Product experience](#product-experience)
- [Research Workstation](#research-workstation)
- [Research Journey](#research-journey)
- [Literature Discovery Galaxy](#literature-discovery-galaxy)
- [Library and Document Intelligence](#library-and-document-intelligence)
- [AI Agents and Hermes integration](#ai-agents-and-hermes-integration)
- [Website Research](#website-research)
- [Task Management and Time Tracking](#task-management-and-time-tracking)
- [Architecture overview](#architecture-overview)
- [Technology stack](#technology-stack)
- [Screenshots and product walkthrough](#screenshots-and-product-walkthrough)
- [Self-hosted deployment](#self-hosted-deployment)
- [Configuration and environment variables](#configuration-and-environment-variables)
- [Database and migrations](#database-and-migrations)
- [Background workers and external services](#background-workers-and-external-services)
- [Provider configuration and licensing](#provider-configuration-and-licensing)
- [Localization and accessibility](#localization-and-accessibility)
- [Development setup](#development-setup)
- [Testing and verification status](#testing-and-verification-status)
- [Security and privacy](#security-and-privacy)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [License](#license)
- [Acknowledgements](#acknowledgements)

---

## Why ResearchFlow exists

Research teams do not usually struggle to collect papers. They struggle to keep **evidence, claims, tasks, decisions and time** connected as a project evolves:

- Literature discovery happens in one tool, PDF reading in another, notes in a third, and reporting somewhere else.
- Duplicate paper records split citations and reading history across arXiv, DOI and library imports.
- Exploration paths disappear when a browser tab closes, and AI summaries lose the provenance that would make them trustworthy.
- Time spent on research is invisible until a deadline arrives.

ResearchFlow is built around one idea: **the research workstation is the shared surface, and every specialized environment belongs to it**. A paper discovered in Galaxy resolves to the same canonical `Paper` as a Library item. A research path is a persistent, researcher-owned Journey over that shared evidence. A website snapshot, a PDF passage, a research task, a finding and a report remain connected through stable identifiers and explicit provenance.

The product runs on your own infrastructure. PostgreSQL is the source of truth for research data and access control; object storage holds private files; vector search and external providers are optional and degradable. There is no required managed database, SaaS account or proprietary vector store.

---

## Core capabilities

| Area | What is implemented |
| --- | --- |
| **Collaborative Workspaces** | Workspace-scoped tenancy, memberships and roles (`OWNER`, `ADMIN`, `MEMBER`), invitations, Workspace switching, rename/archive/restore/delete, archived read-only mode, and a platform administration console. |
| **Library** | Workspace catalogue of canonical papers with search, filters, topics, projects, labels, reading state, access scopes and private file access. |
| **Document Intelligence** | Page-aware text extraction, hierarchical document structure, chunks, optional dense embeddings and hybrid retrieval with explicit lexical fallback. |
| **PDF Reader** | Production-built private PDF reader with text selection, highlights, area annotations, comments, labels, in-document search, page thumbnails, page jump, zoom/fit controls and authenticated file streaming. |
| **Research Journey** | Multiple independent Journeys, researcher-owned paths with colour ownership, shared resources, node layouts, path editing, node reports and the Persian carpet visualisation. |
| **Literature Discovery Galaxy** | A live Galaxy Portal on Library papers and Journey paper nodes, plus a full-screen celestial exploration environment with explainable relationships, provider registry and saved explorations. |
| **AI Agents** | Personal research Agent runtime integrated with Hermes Agent, a Tool Gateway, server-side LLM proxy, evidence retrieval, approvals for consequential actions, run events, cancellation and prepared/curated Skills. |
| **Website Research** | First-class website resources with bounded snapshots, version history and change comparison, annotations, reading state, optional isolated browser rendering and encrypted user-owned access sessions. |
| **Tasks and Deliverables** | Structured research tasks with list/table/board views, statuses, priorities, due dates, dependencies, assignees, deliverables, project filing and progress reporting. |
| **Time Tracking** | Task-linked and free-form timers, manual duration entries, confirmation workflow, project rollups, activity journal and reports. |
| **Reports and Findings** | Markdown reading reports, structured findings, collaboration visibility, snapshot-bound website reports, findings/provenance and report sharing/publishing. |
| **Platform and operations** | Signed server-side sessions, password reset/verification, rate limiting, structured logging, append-only audit events, Prometheus-style metrics, backup and restore-verification tooling. |

---

## Product experience

ResearchFlow is one Workstation with several connected environments:

| Environment | Entry point | Purpose |
| --- | --- | --- |
| **Today / Workstation home** | `/today` | Daily research briefing, workspace summary and quick access to active paths and tasks. |
| **Library** | `/library`, `/papers/[paperId]` | Canonical research catalogue and paper workspace, including the PDF reader and Galaxy Portal. |
| **Literature Galaxy** | `/w/[workspaceId]/galaxy` | Full-screen exploration of papers and scholarly relationships, entered from Library, Journey or directly. |
| **Research Journey** | `/w/[workspaceId]/journey` | Researcher-owned paths over papers, tasks, topics, reports, findings and websites, rendered as a Persian carpet. |
| **Websites** | `/w/[workspaceId]/websites` | Captured, versioned and annotated research websites alongside papers. |
| **Tasks** | `/tasks`, `/w/[workspaceId]/work/tasks` | Research work management with tasks, dependencies, deliverables and timers. |
| **Activity / time** | `/w/[workspaceId]/activity` | Research work journal, timers, manual entries and time reporting. |
| **Agent** | `/w/[workspaceId]/agent` | Workspace-grounded conversations, runs, approvals, tool use and research artefacts. |
| **Reports** | `/reports` | Reading reports and research findings with publication and visibility controls. |
| **Settings and Admin** | `/settings`, `/admin` | Workspace, members, labels, providers, Agent runtime, embeddings, profile/preferences, and platform operations. |

**Workspace-authoritative routing:** URLs under `/w/[workspaceId]/…` are the authority for tenancy. Membership, Workspace status and access scope are checked on the server for every request; a missing or foreign Workspace returns `404`, never a silent fallback. ResearchFlow does not create a second application, account system or paper model for Galaxy or Journey.

---

## Research Workstation

The Workstation is the shared shell and navigation rail around all research surfaces.

- **Today** presents the latest daily research briefing and quick links into the Journey and tasks.
- **Command palette / search-or-jump** navigates quickly between Workspaces, papers, tasks and environments.
- **Activity trigger** starts or stops a focus timer from anywhere in the shell.
- **Responsive shell** adapts to desktop, tablet and narrow mobile viewports while keeping timers and primary navigation reachable.
- **Workspace switcher** moves between active Workspaces and surfaces archived ones as read-only.
- **Locale selector** supports six interface locales; Persian and Arabic render right-to-left.

---

## Research Journey

Research Journey is where a team's work takes spatial form. It is not a generic graph viewer:

- A Journey is a named workspace-scoped research programme; a Workspace can hold **multiple independent Journeys**.
- A **path** belongs to a researcher (or the shared layout), carries an ownership colour, and orders canonical nodes: papers, tasks, topics, reports, findings and websites.
- The **Persian carpet** visualisation preserves a distinct research identity: woven regions encode resource families, colour and stitch identify the researcher, beads mark shared attachment points, and relief encodes node state.
- Nodes can be repositioned, and layouts persist per Journey (`shared` or personal view). Path names and colours can be edited from the Journey manage view; Journeys can be renamed, described, archived and restored.
- Selecting a paper node opens its details — including a live **Literature Galaxy Portal** — and can produce node reports and findings.
- Journey context (Journey id, layout, selected entity) is encoded in validated, workspace-scoped URLs and restored when returning from Galaxy.

See [`RESEARCHFLOW-JOURNEY-ACCEPTANCE.md`](./docs/audits/RESEARCHFLOW-JOURNEY-ACCEPTANCE.md) and [`RESEARCHFLOW-CARPET-SPATIAL-EVOLUTION-REPORT.md`](./docs/audits/RESEARCHFLOW-CARPET-SPATIAL-EVOLUTION-REPORT.md).

---

## Literature Discovery Galaxy

The Literature Discovery Galaxy is a **distinct celestial environment inside ResearchFlow**, not a separate application. It reuses the canonical `Paper` identity and extends the existing Library, Journey and workspace authorization model.

- **Galaxy Portal** — a compact live circular view on Library paper pages/previews and inside Journey paper node panels. Hover or focus a node to preview its connection; open Galaxy with the current origin preserved.
- **Full-screen exploration** — deterministic spatial layout, Three.js WebGL rendering with a reduced-motion mode and an interactive 2D SVG fallback, plus accessible paper list, search, filters and inspector.
- **Explainable relationships** — citations (`CITES`), related work, bibliographic coupling, co-citation, semantic similarity, shared author, shared topic and shared venue, each with provider, derivation method, score where applicable and evidence.
- **Canonical identity resolution** — DOI/arXiv provider identities resolve through the existing paper identity/publication service to one canonical paper; conflicting strong identifiers are reported, never silently merged.
- **Search scopes** — current galaxy, My Library and scholarly catalogue; provider errors are isolated and surfaced without breaking internal exploration.
- **Saved explorations and provider settings** — per-user saved sessions; OWNER/ADMIN can configure scholarly providers with encrypted, destination-bound credentials and license acknowledgements.
- **Origin-aware return** — returning from Galaxy restores the original Library query/scroll context or Journey URL, selected node and layout. Return URLs are rebuilt from known route templates; arbitrary redirect URLs are rejected.

Provider adapters ship for **Internal Library**, **OpenAlex**, **Crossref**, **arXiv** and **Semantic Scholar**. External scholarly providers were verified with deterministic transports and E2E runs with providers disabled; live upstream calls and licensing remain operator responsibilities. Semantic Scholar is disabled by default and requires explicit acknowledgement; see [`GALAXY-PROVIDER-LICENSING.md`](./docs/architecture/GALAXY-PROVIDER-LICENSING.md) and [`LITERATURE-DISCOVERY-GALAXY.md`](./docs/architecture/LITERATURE-DISCOVERY-GALAXY.md).

---

## Library and Document Intelligence

The Library is a workspace catalogue over canonical `Paper` records:

- **Canonical identity** — a paper exists once globally; `WorkspacePaper` and `LibraryResource` attach it to a Workspace with project, topic, label, reading state and access metadata.
- **Private files** — PDFs are stored under workspace-prefixed keys in MinIO/S3 and streamed only through authenticated range endpoints. No public object URL is created.
- **PDF reader** — text selection highlights, area annotations with image crops, comments, labels, in-document search, page thumbnails, page jump, zoom and fit controls. Reader capability is intentionally separated from parsing: the reader does not wait for OCR.
- **Extraction pipeline** — uploads create immutable file/document versions, page-aware extraction, chunk sets and canonical chunks. The default `FAST_TEXT` strategy uses local `unpdf` and needs no extra infrastructure; the optional `STRUCTURED` strategy can call an operator-deployed Docling sidecar. OCR/VLM strategies are rejected in the current product (`DOCUMENT_EXTRACTION_STRATEGY=FAST_TEXT` is the default; a bundled Docling service is not included in the Compose stack).
- **Retrieval** — PostgreSQL lexical retrieval always works; dense retrieval uses Qdrant and an embedding provider (bundled BGE-M3 service or OpenAI-compatible endpoint). Hybrid results are fused and carry canonical page/chunk evidence handles; when dense retrieval is unavailable, responses explicitly report lexical fallback.
- **Document intelligence views** — paper workspace panels, search evidence results, annotation/reading state and reports all reference the same canonical document and chunks.

See [`DOCUMENT_INTELLIGENCE.md`](./docs/architecture/DOCUMENT_INTELLIGENCE.md) and [`OCR-INTEGRATION.md`](./docs/architecture/OCR-INTEGRATION.md).

---

## AI Agents and Hermes integration

The Agent is a **personal research collaborator inside a Workspace**, not a generic chat window.

- **Hermes Agent runtime** — ResearchFlow integrates the pinned Hermes Agent runtime through a ResearchFlow-owned adapter and plugin (`services/hermes-plugin`); Hermes is not vendored or rebranded. Personal agents are user-owned; conversations, runs, events, tool calls, approvals and artefacts are recorded in ResearchFlow.
- **Server-side boundaries** — agent sandboxes never receive model provider keys. They call the ResearchFlow LLM proxy, which resolves the Workspace's configured provider and attaches credentials upstream. Tool calls pass through the authenticated Tool Gateway, which revalidates user, Workspace, active run and authorization.
- **Evidence-grounded tools** — paper search/lookup, extracted evidence retrieval, tasks, reports, findings, memory/skills and six website research tools with untrusted-content boundaries.
- **Approvals** — consequential actions (for example publishing a report or creating a task update) require exact-payload approval; the approval is claimed atomically before execution.
- **Production deployment** — `AGENT_ENABLED=false` is the default. Compose is supported for a non-Agent deployment only. The Agent is **conditionally qualified**, not universally production-qualified: host-native OCI deployment only, with documented host prerequisites/limitations, pinned `researchflow/hermes-agent:1.0.0-rf.4` image/plugin 1.4.0 (36 tools), per-user Hermes runtime with namespaces, read-only rootfs, seccomp, Landlock and restricted capabilities, plus a **capable tool-calling model** with adequate context and **provider-specific validation**. Isolated qualification passed live turns with real local vLLM `Qwen3.5-4B-AWQ-4bit`; hosted/larger models and production Agent enablement are not validated/authorized, and the earlier local-7B failure remains a model-selection warning. See [`docs/agents/M1-HERMES-PRODUCTION-READINESS.md`](./docs/agents/M1-HERMES-PRODUCTION-READINESS.md), [`AI-AND-AGENT-QUALIFICATION.md`](./docs/reports/real-world-qualification/AI-AND-AGENT-QUALIFICATION.md), [`docs/deployment/PRODUCTION-DEPLOYMENT.md`](./docs/deployment/PRODUCTION-DEPLOYMENT.md) and [`HERMES-OCI-OPERATIONS.md`](./docs/architecture/HERMES-OCI-OPERATIONS.md). The process sandbox driver is a local development harness only and is refused as a production boundary.

---

## Website Research

Website Research treats public web pages as canonical research resources beside papers:

- **Resources and snapshots** — each Workspace URL is stored once with a normalized identity; captured snapshots are immutable versions with bounded sanitized text, metadata, extractor identity and content hashes.
- **Synchronisation and comparison** — refreshes detect unchanged, metadata-only or content-changed states; versions can be compared while preserving annotations and reports bound to a specific snapshot.
- **Annotations and reading state** — quotes/notes, reading progress and visibility controls are stored against the snapshot version.
- **Optional isolated browser rendering** — `WEBSITE_BROWSER_RENDERING=auto|require` uses an operator-provided Chromium executable in a separate process with network restrictions to capture JavaScript-rendered pages; `off` captures server HTML only.
- **Encrypted session headers** — for user-owned authenticated pages, an operator/user can store a destination-bound encrypted header value; it is masked in the API/UI, never returned to clients, and remains user-owned.
- **Agent integration** — website snapshots can be read and annotated by the Agent with untrusted-content delimiters and snapshot-bound report drafts.

See [`RESEARCHFLOW-WEBSITE-ACCEPTANCE.md`](./docs/audits/RESEARCHFLOW-WEBSITE-ACCEPTANCE.md) and [`RESEARCHFLOW-WEBSITE-SYNCHRONIZATION.md`](./docs/audits/RESEARCHFLOW-WEBSITE-SYNCHRONIZATION.md).

---

## Task Management and Time Tracking

- **Research tasks** are Workspace-scoped and independent from machine/background jobs. They support list, table and board views; filters; status, priority, due date, completion and archive; assignees; dependencies; deliverables; project filing; linked Library resources and discussion threads.
- **Timers** start from a task, project or free-form context. Only one active timer runs per user; state is server-authoritative and survives refreshes.
- **Manual entries** support duration or start/end input with validation and optional task/project/category attribution.
- **Work Journal** records sessions and events, supports confirmation of proposed time, and publishes per-project and per-member rollups to reports.

See [`M8-CONTEXT-AWARE-TIME-TRACKING.md`](./docs/architecture/M8-CONTEXT-AWARE-TIME-TRACKING.md) and [`RESEARCHFLOW-TASK-TIME-TRACKING-REPORT.md`](./docs/audits/RESEARCHFLOW-TASK-TIME-TRACKING-REPORT.md).

---

## Architecture overview

```mermaid
flowchart TB
  Browser["Browser / Next.js 16 App Router UI"] --> Web["ResearchFlow Web<br/>API routes, auth, Workspace context"]
  Web --> PG[("PostgreSQL 16<br/>canonical data, sessions, audit")]
  Web --> S3[("MinIO / S3-compatible storage<br/>private PDFs and objects")]
  Web --> Qdrant[("Qdrant<br/>derived vector index")]
  Web --> Worker["Background worker<br/>extraction, embeddings, galaxy.expand, agent runs"]
  Worker --> PG
  Worker --> Qdrant
  Worker --> Embed["Embedding service (optional)<br/>BGE-M3 / OpenAI-compatible"]
  Web --> Embed
  Web --> ExtSearch["External search service (optional)<br/>authenticated proxy"]
  ExtSearch --> SearXNG["SearXNG"]
  Web --> Scholarly["Scholarly provider adapters (optional)<br/>OpenAlex · Crossref · arXiv · Semantic Scholar"]
  Web --> LLM["LLM provider proxy<br/>generic OpenAI-compatible · Anthropic · Gemini"]
  Worker --> Sandbox["Per-user Hermes Agent sandbox<br/>host-native OCI runtime"]
  Sandbox --> Web
  Sandbox --> LLM
```

### Canonical principles

1. **PostgreSQL is the source of truth.** Qdrant vectors, embeddings and search caches are derived and rebuildable. MinIO/S3 stores private file bytes; metadata and authorization live in PostgreSQL.
2. **One canonical identity.** `Paper` is the bibliographic identity; `WorkspacePaper` and `LibraryResource` attach it to a Workspace. Galaxy, Journey, website resources, reports and findings reference canonical records rather than creating parallel copies.
3. **Workspace-authoritative authorization.** Every request resolves the route Workspace, verifies membership and Workspace status, and applies the Library access scope on the server.
4. **Degradable optional infrastructure.** Lexical retrieval works without Qdrant/embeddings; internal Library exploration works without external scholarly providers; the Workstation works without the Agent runtime.
5. **Durable background work.** `BackgroundTask` rows in PostgreSQL are claimed by an independent worker with retries, idempotency keys, lease/heartbeat and crash recovery.
6. **Provenance over invention.** Relationships, citations, retrieval results and reports carry provider/evidence metadata; uncertainty and degradation are displayed explicitly.

More detail: [`SYSTEM_ARCHITECTURE.md`](./docs/architecture/SYSTEM_ARCHITECTURE.md), [`DATA_MODEL.md`](./docs/architecture/DATA_MODEL.md), [`BACKGROUND_TASKS.md`](./docs/BACKGROUND_TASKS.md), [`CENTRALIZED-LOGGING-AND-OBSERVABILITY.md`](./docs/architecture/CENTRALIZED-LOGGING-AND-OBSERVABILITY.md).

---

## Technology stack

| Layer | Technology |
| --- | --- |
| **Web application** | Next.js 16 (App Router; Turbopack production build), React 19.2, TypeScript, Tailwind CSS, `next-intl` |
| **Domain and persistence** | Prisma ORM 6, PostgreSQL 16, Zod, workspace-scoped domain logic in `@paper-viewer/core` |
| **Files and storage** | MinIO / S3-compatible object storage via AWS SDK; optional Vercel Blob compatibility |
| **Retrieval and vectors** | PostgreSQL lexical search, Qdrant, optional BGE-M3 Python embedding service (FastAPI-style HTTP contract) |
| **PDF and documents** | `pdfjs-dist` reader, `unpdf` direct-text extraction, page-aware chunking, optional Docling structured adapter |
| **Visualisation** | Three.js + SVG/DOM fallbacks for Research Journey and Literature Discovery Galaxy |
| **Agent runtime** | Hermes Agent (pinned runtime assets) + `services/hermes-plugin`, Python contract tests, server-side LLM proxy and Tool Gateway |
| **Testing** | Vitest (unit, component, DB-gated integration), Playwright (Chromium E2E), Python `unittest`, axe-core |
| **Deployment** | Docker Compose production stack, Dockerfile, host-native systemd units in `deploy/`, GitHub Actions CI/CodeQL/Deployment smoke |

---

## Screenshots and product walkthrough

The **[official narrated walkthrough](#see-researchflow-in-action)** is the 2 min 32 s film attached to the [`v0.1.1` release](https://github.com/mehdiFeghhi/ResearchFlow/releases/tag/v0.1.1) — 2560×1440, 30 fps H.264/AAC, English narration with embedded and sidecar subtitles. The earlier [1 min 26 s captioned walkthrough](https://github.com/mehdiFeghhi/ResearchFlow/releases/tag/docs-walkthrough-2026-12) remains on the `docs-walkthrough-2026-12` documentation pre-release as a historical M2-4 asset. Neither MP4 is stored in Git history.

All screenshots below were captured from the actual production build of the integrated application with a curated, fictional demo Workspace (**Aurora Research Collective**). No private or sensitive data is shown. The M2-4 final capture refreshed 20 screenshots (including Galaxy, Journey, paper page, mobile and RTL views) from the stabilized `main` build; `09-document-intelligence.png` and `15-agent-conversation.png` are retained historical captures and are marked in [`docs/media/README.md`](./docs/media/README.md), which records full provenance and the video storyboard.

| Research Workstation | Library catalogue |
| --- | --- |
| ![Workstation Today page](docs/media/screenshots/01-workstation-today.png) | ![Library catalogue](docs/media/screenshots/02-library-catalog.png) |

| Library paper with Galaxy Portal | Literature Discovery Galaxy |
| --- | --- |
| ![Paper page with Galaxy Portal](docs/media/screenshots/03-library-galaxy-portal.png) | ![Full-screen Galaxy exploration](docs/media/screenshots/05-galaxy-exploration.png) |

| Integrated PDF reader | Document Intelligence search |
| --- | --- |
| ![PDF reader with page-aware extraction](docs/media/screenshots/04-pdf-reader.png) | ![Evidence search results](docs/media/screenshots/09-document-intelligence.png) |

| Research Journey (Persian carpet) | Journey paper node Galaxy Portal |
| --- | --- |
| ![Research Journey carpet](docs/media/screenshots/08-research-journey-carpet.png) | ![Journey paper node with Galaxy Portal](docs/media/screenshots/07-research-journey-portal.png) |

| Agent conversation | Tasks and task-linked time tracking |
| --- | --- |
| ![Research Agent conversation](docs/media/screenshots/15-agent-conversation.png) | ![Task manager with selected task](docs/media/screenshots/10-task-manager.png) |

| Work Journal and time reports | Website Research snapshot |
| --- | --- |
| ![Work Journal time tracking](docs/media/screenshots/11-work-journal-time-tracking.png) | ![Website research detail](docs/media/screenshots/12-website-research.png) |

<details>
<summary><strong>More screenshots: Galaxy overview (Day Mode), reports, mobile and Persian RTL</strong></summary>

| Galaxy overview (Day Mode) | Reading reports and findings |
| --- | --- |
| ![Galaxy overview in Day Mode](docs/media/screenshots/06-galaxy-search.png) | ![Reports and findings](docs/media/screenshots/14-reports-deliverables.png) |

| Websites library | Mobile Today |
| --- | --- |
| ![Websites library](docs/media/screenshots/13-websites-library.png) | <img src="docs/media/screenshots/16-mobile-today.png" width="260" alt="Mobile Today view" /> |

| Mobile Research Journey | Mobile Galaxy |
| --- | --- |
| <img src="docs/media/screenshots/17-mobile-journey.png" width="260" alt="Mobile Research Journey" /> | <img src="docs/media/screenshots/18-mobile-galaxy.png" width="260" alt="Mobile Galaxy" /> |

| Persian RTL Journey | Persian RTL Galaxy |
| --- | --- |
| ![Persian RTL Research Journey](docs/media/screenshots/20-rtl-persian-journey.png) | ![Persian RTL Galaxy](docs/media/screenshots/22-rtl-persian-galaxy.png) |

</details>

---

## Self-hosted deployment

### Requirements

- Linux x86_64 host (Docker Compose path tested on Ubuntu-class hosts; native/systemd path documented in [`SELF-HOSTED-INSTALLATION.md`](./docs/deployment/SELF-HOSTED-INSTALLATION.md) and [`PRODUCTION-DEPLOYMENT.md`](./docs/deployment/PRODUCTION-DEPLOYMENT.md); the earlier Vercel/web-only path was retired for v0.1.0).
- Docker Engine 24+ with Compose v2 for the Compose path.
- 4 CPU cores, 8 GB RAM and ~40 GB free disk for the core stack; the optional embedding profile needs roughly 4 GB more RAM and BGE-M3 model files (~2.3 GB). No GPU is required for the core application.
- Outbound HTTPS for image pulls and any enabled external provider. Inbound access is only through your reverse proxy.
- A TLS-terminating reverse proxy for any deployment reachable by other people; the Compose stack publishes the app on `127.0.0.1:3000` only.

### Quick start (Docker Compose)

These are the supported first-install steps from the repository root.

```bash
git clone https://github.com/mehdiFeghhi/ResearchFlow.git
cd ResearchFlow
cp .env.example .env
chmod 600 .env
```

Generate strong secrets (hex avoids URL-encoding issues in connection strings):

```bash
AUTH_SECRET=$(openssl rand -hex 48)
INGEST_API_KEY=$(openssl rand -hex 32)
POSTGRES_PASSWORD=$(openssl rand -hex 24)
MINIO_ROOT_USER="rf$(openssl rand -hex 12)"
MINIO_ROOT_PASSWORD=$(openssl rand -hex 24)
# Generate the bucket-scoped application identity before first start:
S3_ACCESS_KEY_ID="app$(openssl rand -hex 12)"
S3_SECRET_ACCESS_KEY=$(openssl rand -hex 24)
QDRANT_API_KEY=$(openssl rand -hex 32)
LLM_KEY_ENCRYPTION_SECRET=$(openssl rand -hex 48)
```

Edit `.env` and set at least the required core production values:

```dotenv
RESEARCHFLOW_DEPLOYMENT_MODE="production"
APP_URL="https://research.example.org"   # or http://127.0.0.1:3000 for local preview
POSTGRES_USER="paper"
POSTGRES_PASSWORD="<generated>"
POSTGRES_DB="paper_viewer"
MINIO_ROOT_USER="<generated root identity>"
MINIO_ROOT_PASSWORD="<generated root secret>"
S3_ACCESS_KEY_ID="<generated application identity>"
S3_SECRET_ACCESS_KEY="<generated application secret>"
S3_BUCKET="paper-pdfs"
AUTH_SECRET="<generated>"
INGEST_API_KEY="<generated>"
QDRANT_API_KEY="<generated>"
LLM_KEY_ENCRYPTION_SECRET="<generated>"
AGENT_ENABLED="false"
```

> **Back up `LLM_KEY_ENCRYPTION_SECRET` separately from the database.** Losing it makes every stored provider key unrecoverable; setting it in the same place as a database backup defeats the purpose.

The optional integration secrets in `.env.example` (`EMBEDDING_SERVICE_API_KEY`, `EXTERNAL_SEARCH_INTERNAL_TOKEN`, `SEARXNG_SECRET`) ship blank so the core stack starts without them. If you enable the embedding or external-search profiles below, generate and set each required value first (`openssl rand -hex 32`).

Start the stack:

```bash
docker compose -f docker-compose.prod.yml config --quiet
docker compose -f docker-compose.prod.yml up -d --build
```

This builds the application image, starts PostgreSQL, MinIO and Qdrant, runs the one-shot `minio-provision` service (bucket plus bucket-scoped application credentials), applies migrations through the `migrate` service, then starts `app` and `worker`. The application never receives the MinIO root credentials.

Verify health:

```bash
docker compose -f docker-compose.prod.yml ps
curl -fsS http://127.0.0.1:3000/api/health
```

`/api/health` returns `{"status":"ok","checks":{...}}` when the app can serve traffic. Compose configuration, migrations and the first-use flow are exercised in the required **Deployment smoke** GitHub Actions workflow.

### First use

On a fresh database the first visit redirects to `/bootstrap`. The first account becomes the initial Workspace owner; the application refuses a second bootstrap owner. After that:

1. Sign in and open **Settings** to name the Workspace and invite or create members.
2. Upload a paper (PDF) from **Library**. The upload is deduplicated by content hash, stored in private object storage, queued for extraction, and becomes readable when processing completes.
3. Configure an AI provider in **Settings → AI providers** (or the legacy **Settings → LLM** fallback) if you plan to use AI features.
4. Optional: configure email delivery, embedding retrieval, external search, website browser rendering or the host-native Agent runtime.

### Optional infrastructure profiles

```bash
# BGE-M3 embedding service (requires model files; see .env.example)
docker compose -f docker-compose.prod.yml --profile embedding up -d --build

# SearXNG + authenticated external-search proxy (no public port)
docker compose -f docker-compose.prod.yml --profile external-search up -d --build
```

- **Embedding service**: set `EMBEDDING_SERVICE_URL=http://embedding:8001/v1`, `EMBEDDING_SERVICE_API_KEY` and the model identity variables. Without it, uploads and lexical retrieval still work and dense retrieval reports degradation explicitly.
- **External search**: set `EXTERNAL_SEARCH_ENABLED=true`, `EXTERNAL_SEARCH_BASE_URL=http://external-search:8090`, `EXTERNAL_SEARCH_INTERNAL_TOKEN` and `SEARXNG_SECRET`. Workspace-level consent is still required before the Agent may use external research.
- **Agent runtime**: the conditionally qualified Agent deployment is **host-native OCI**, not a container inside Compose. `AGENT_ENABLED=true` requires the OCI sandbox driver, a per-user Hermes runtime, host namespaces, a configured allowlist and a capable tool-calling model validated for the chosen provider; see [`PRODUCTION-DEPLOYMENT.md`](./docs/deployment/PRODUCTION-DEPLOYMENT.md) and [`HERMES-OCI-OPERATIONS.md`](./docs/architecture/HERMES-OCI-OPERATIONS.md). Keep `AGENT_ENABLED=false` by default. The process sandbox driver is for local development only and is refused as a production boundary.

### Operations

All commands use `docker compose -f docker-compose.prod.yml`.

```bash
# Inspect logs
docker compose -f docker-compose.prod.yml logs -f --tail=200 app worker

# Stop / restart (volumes preserved)
docker compose -f docker-compose.prod.yml stop
docker compose -f docker-compose.prod.yml restart app worker

# Update after review: backup, rebuild, migrate explicitly, restart
docker compose -f docker-compose.prod.yml run --rm migrate
docker compose -f docker-compose.prod.yml up -d app worker
```

- **Migrations are forward-only.** Take a backup first; roll back by restoring a verified backup or shipping a new forward migration.
- **Backups and restore drills** are implemented in `deploy/scripts/backup.sh` and `deploy/scripts/restore-verify.sh`; host-native systemd timers install scheduled backups and freshness checks. Always validate a restore into a separate database/bucket before relying on a backup.
- **Audit spool**: if PostgreSQL is unavailable, audit events are fsynced to a local spool and can be drained with `pnpm audit:spool:drain`.
- **Metrics and alerting**: `METRICS_TOKEN` enables `GET /api/metrics` (bearer token; returns `404` otherwise). `RESEARCHFLOW_ALERT_WEBHOOK_URL` delivers health/backup alerts. Secrets are never included in metrics.
- **Reverse proxy**: terminate TLS in front of `127.0.0.1:3000`, set `APP_URL` to the public HTTPS URL, and set `TRUST_PROXY=true` only when the proxy sets `X-Forwarded-For`.
- **Cron**: `CRON_SECRET` gates `/api/cron/*` routes. The optional daily-digest trigger workflow requires `APP_URL` and `CRON_SECRET` repository variables.

### Host-native deployment

For the conditionally qualified host-native OCI Agent runtime, host/systemd production layout, OCI sandbox provisioning and backup timers, follow [`docs/deployment/PRODUCTION-DEPLOYMENT.md`](./docs/deployment/PRODUCTION-DEPLOYMENT.md) (and the historical host-native/prerequisite details in [`docs/architecture/PRODUCTION-DEPLOYMENT.md`](./docs/architecture/PRODUCTION-DEPLOYMENT.md)) and [`HERMES-OCI-OPERATIONS.md`](./docs/architecture/HERMES-OCI-OPERATIONS.md). Keep `AGENT_ENABLED=false` unless separately authorized and validate host prerequisites with `python3 services/hermes/verify-runtime.py` and the OCI smoke script `apps/web/scripts/m9b4-oci-smoke.ts` before exposing any enabled Agent service.

---

## Configuration and environment variables

All configuration is environment-driven. [`.env.example`](./.env.example) is the canonical, commented list of every supported variable. Never commit `.env` or real credentials.

| Group | Key variables | Notes |
| --- | --- | --- |
| **Deployment** | `RESEARCHFLOW_DEPLOYMENT_MODE`, `APP_URL`, `SESSION_COOKIE_SECURE`, `TRUST_PROXY`, `MAX_PDF_UPLOAD_MB`, `MAX_JSON_BODY_BYTES` | Production refuses placeholder or short secrets at startup. `SESSION_COOKIE_SECURE=false` is only for direct-HTTP local previews. |
| **Database** | `DATABASE_URL`, `DIRECT_URL` | PostgreSQL connection strings. Compose overrides them to the internal service. |
| **Authentication** | `AUTH_SECRET`, `INGEST_API_KEY`, `CRON_SECRET` | Signed session key (32+ chars), machine ingest key, cron bearer token. |
| **Private storage** | `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET`, `S3_FORCE_PATH_STYLE`, `S3_ENDPOINT` | Use bucket-scoped credentials; never `minioadmin`. Optional `BLOB_READ_WRITE_TOKEN` only for Vercel Blob compatibility. |
| **LLM providers** | `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`, `LLM_KEY_ENCRYPTION_SECRET`, `LLM_KEY_ENCRYPTION_VERSION` | Environment fallback; Workspace providers are stored encrypted in the database. The legacy `LLM_API_KEY`/`LLM_*` values are only a fallback when no database provider is configured. |
| **Embeddings / Qdrant** | `QDRANT_URL`, `QDRANT_API_KEY`, `EMBEDDING_SERVICE_URL`, `EMBEDDING_SERVICE_API_KEY`, `EMBEDDING_SERVICE_MODEL`, `EMBEDDING_SERVICE_DIMENSIONS` | Optional dense retrieval. Keep `QDRANT_ALLOW_PRIVATE_NETWORK` and trusted-host lists tight. |
| **Agent** | `AGENT_ENABLED`, `AGENT_SANDBOX_DRIVER`, `AGENT_INTERNAL_SECRET`, `AGENT_SANDBOX_ROOT`, `AGENT_OCI_*`, `AGENT_HERMES_*`, `AGENT_EGRESS_ALLOWLIST` | Disabled by default (`AGENT_ENABLED=false`); conditionally qualified for host-native OCI only with a capable tool-calling model/provider-specific validation. See `.env.example`, [`PRODUCTION-DEPLOYMENT.md`](./docs/deployment/PRODUCTION-DEPLOYMENT.md), [`HERMES-OCI-OPERATIONS.md`](./docs/architecture/HERMES-OCI-OPERATIONS.md) and [`AGENT-SECURITY-CONTRACT.md`](./docs/architecture/AGENT-SECURITY-CONTRACT.md). |
| **Email** | `EMAIL_PROVIDER` (`resend`/`smtp`/`file`), `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM` | Required for real invitations and password-reset delivery. `file` is non-production only. |
| **External research** | `EXTERNAL_SEARCH_ENABLED`, `EXTERNAL_SEARCH_BASE_URL`, `EXTERNAL_SEARCH_INTERNAL_TOKEN`, `SEARXNG_SECRET`, `EXTERNAL_SEARCH_*` | Optional proxy in front of SearXNG; workspace consent and per-run budgets are enforced by the app. |
| **Galaxy providers** | `GALAXY_OPENALEX_*`, `GALAXY_CROSSREF_*`, `GALAXY_ARXIV_*`, `GALAXY_SEMANTIC_SCHOLAR_*`, `GALAXY_PROVIDER_TIMEOUT_MS`, `GALAXY_PROVIDER_CACHE_TTL_HOURS` | Optional external scholarly metadata. Semantic Scholar is disabled by default and requires license acknowledgement. |
| **Document extraction** | `DOCUMENT_EXTRACTION_STRATEGY` (`FAST_TEXT` default; optional `STRUCTURED`), `DOCLING_*` | Direct-text extraction works out of the box. `STRUCTURED` requires a separately deployed Docling service; OCR/VLM strategies are not supported. |
| **Website research** | `WEBSITE_BROWSER_RENDERING` (`off` default; `auto`/`require`), `WEBSITE_BROWSER_EXECUTABLE_PATH`, `WEBSITE_BROWSER_TIMEOUT_MS` | Browser rendering is optional and requires a host Chromium/Chrome executable. |
| **Operations** | `METRICS_TOKEN`, `RESEARCHFLOW_ALERT_WEBHOOK_URL`, `LOG_DIR`, `LOG_LEVEL`, `LOG_RETENTION_DAYS`, `AUDIT_SPOOL_DIR`, `BACKUP_STATUS_FILE` | Structured JSON logs, metrics/health endpoints and backup freshness reporting. |

> Do not invent configuration values from examples: `.env.example` contains development defaults and placeholders that production startup deliberately rejects. Generate real secrets and review the comments for every enabled optional integration.

---

## Database and migrations

- The Prisma schema lives in [`packages/db/prisma/schema.prisma`](./packages/db/prisma/schema.prisma); migrations are under `packages/db/prisma/migrations/`.
- **Fresh database (local):**

  ```bash
  pnpm db:generate
  pnpm db:migrate:deploy
  ```

- **Fresh database (Compose):** the `migrate` service runs `prisma migrate deploy`; `docker compose -f docker-compose.prod.yml run --rm migrate` is idempotent.
- **Production rule:** never run `prisma migrate dev` or `db push` against production. Migrations are additive/forward-only where practical; destructive changes require an explicit runbook (see [`P1-LEGACY-MIGRATION-RUNBOOK.md`](./docs/P1-LEGACY-MIGRATION-RUNBOOK.md)).
- **Validation:** a fresh PostgreSQL 16 database applies **83 migrations** with zero failed migrations and zero schema drift (`prisma migrate diff --exit-code`). The required CI database job also runs the general upgrade rehearsal from the supported previous baseline (`pre-galaxy-main`, 80 migrations) through `deploy/scripts/upgrade-rehearsal.sh`, verifying fixture preservation and zero drift. Schema, migration-related and tenancy tests are DB-gated and run in CI against disposable databases whose names contain `test`; disposable-database guards remain enforced.
- **Recovery:** `deploy/scripts/backup.sh` produces encrypted database/object/vector/sandbox artefacts; `deploy/scripts/restore-verify.sh` restores into a separate database and bucket and verifies hashes before any production switch.

---

## Background workers and external services

| Service | Required? | Role and notes |
| --- | --- | --- |
| **PostgreSQL 16** | **Required** | Canonical data, sessions, audit events, background task queue. |
| **MinIO / S3-compatible storage** | **Required** for PDFs and private files | Bucket-scoped credentials; authenticated range streaming only. |
| **Background worker** (`pnpm tasks:worker` / Compose `worker`) | **Required** for processing and Agent runs | Same image/codebase as the web app. Processes document extraction/chunking, embeddings, `galaxy.expand` and Agent runs. Scheduled digests and website synchronisation run through their own routes/operations. Scale replicas safely: claims are atomic and handlers are idempotent. |
| **Qdrant** | Included in Compose; optional for lexical-only operation | Stores derived vectors for dense retrieval. Can be rebuilt from canonical chunks/embeddings. |
| **Embedding service** (`--profile embedding` or external) | Optional | BGE-M3-compatible embeddings, 1024-dimensional by default. Without it, lexical retrieval is used and labelled. |
| **SearXNG + external-search service** (`--profile external-search`) | Optional | Search and fetch for Agent external research with SSRF controls, consent and budgets. |
| **Hermes Agent runtime** | Optional; disabled by default | Host-native per-user OCI sandbox path; not supported inside the default Compose stack. |
| **Website browser renderer** | Optional | Operator-supplied Chromium executable for JavaScript-rendered website snapshots. |
| **Docling structured extraction sidecar** | Optional | Operator-deployed sidecar for `STRUCTURED` extraction; not bundled in Compose; OCR/VLM not supported in v1. |
| **LLM provider** (external API or local server such as Ollama/vLLM) | Optional for core research; required for AI features | Generic OpenAI-compatible configuration plus native Anthropic and Gemini adapters via the server-side proxy. |
| **Email provider** (Resend or SMTP) | Optional; required for real invitation/reset delivery | The `file` outbox is only for local/test environments. |

**Worker startup (local development):**

```bash
# Terminal 1
pnpm dev
# Terminal 2 (after database is migrated and .env is configured)
pnpm tasks:worker
```

The worker logs structured JSON and exposes liveness through its process; inspect `BackgroundTask` rows and worker logs for job state. See [`BACKGROUND_TASKS.md`](./docs/BACKGROUND_TASKS.md).

---

## Provider configuration and licensing

- **LLM providers**: configure personal or Workspace-shared connections under **Settings → AI providers** (or the legacy Workspace **Settings → LLM** / environment fallback). The provider layer is vendor-agnostic: generic OpenAI-compatible endpoints and local vLLM/Ollama, plus native Anthropic and Gemini adapters, are available and selectable; no vendor is required for core operation. Keys are encrypted at rest with AES-256-GCM and bound to the saved destination; provider keys never reach browsers or Agent sandboxes.
- **Email**: Resend (including signed webhook verification) or generic SMTP with TLS. The `file` provider writes an outbox for local validation only.
- **External research**: SearXNG is used behind the authenticated `external-search` service; the service fails closed without `EXTERNAL_SEARCH_INTERNAL_TOKEN` and never exposes a public port by default.
- **Literature Discovery Galaxy providers**:
  - Internal Library is always available.
  - OpenAlex, Crossref and arXiv adapters are implemented and enabled by default; operators provide any required API key/contact mailto values and must review each provider's current terms.
  - **Semantic Scholar is disabled by default** and requires explicit license acknowledgement (`GALAXY_SEMANTIC_SCHOLAR_LICENSE_ACKNOWLEDGED=true`) and an operator-owned API key; persistent caching is opt-in.
  - ResearchFlow ships **no centralized provider credentials or shared API tier**. All outbound provider calls are operator-controlled, SSRF-protected and timeout/retry bounded.
  - See [`GALAXY-PROVIDER-LICENSING.md`](./docs/architecture/GALAXY-PROVIDER-LICENSING.md) before enabling or relying on any provider. Attribution obligations and terms can change; review them for your deployment.
- **Web content**: captured websites and external search results are untrusted data. They are bounded, sanitized and delimited in Agent prompts; source pages remain subject to their own terms and copyright.

---

## Localization and accessibility

- **Six UI locales** ship with complete message catalogues of equal key coverage: English (`en`), Chinese (`zh`), Persian (`fa`), Arabic (`ar`), French (`fr`) and German (`de`).
- **RTL support**: Persian and Arabic set `dir="rtl"` and `lang`, with logical CSS properties, mirrored navigation and right-to-left Galaxy/Journey layouts.
- **Catalog parity** is enforced by `apps/web/app/messages.test.ts` for keys, placeholders and namespace coverage.
- **Accessibility**: landmarks, labelled controls, keyboard-reachable Galaxy controls, focus-visible styles, reduced-motion handling for Journey/Galaxy animations, accessible paper lists and dialogs. Responsive and zoom checks have been performed with Chromium automation; no automated axe regression suite is currently checked into the repository. Manual screen-reader certification and physical-device testing are not claimed.
- **Interface language** can be switched in profile settings (persisted) or with the `NEXT_LOCALE` cookie; the Agent panel also exposes an interface-language selector.

---

## Development setup

Local development does not require Docker. **Prerequisites:** Linux or macOS, Node.js 24 LTS (`>=24.15.0`; validated in CI and the production Docker image), Corepack/pnpm 10, PostgreSQL 16, and optionally MinIO/S3, Qdrant and an embedding/LLM endpoint.

```bash
corepack enable
pnpm install --frozen-lockfile
cp .env.example .env
chmod 600 .env
```

Set at least `DATABASE_URL`/`DIRECT_URL` (a PostgreSQL database), `AUTH_SECRET`, `INGEST_API_KEY`, `LLM_KEY_ENCRYPTION_SECRET`, and — if you use uploads/PDFs — `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET`, `S3_FORCE_PATH_STYLE=true`. For local development you may set `RESEARCHFLOW_DEPLOYMENT_MODE=development`; production validation is intentionally stricter.

```bash
# Generate Prisma Client and apply all migrations
pnpm db:generate
pnpm db:migrate:deploy

# Start the web application
pnpm dev

# In a second terminal: background worker
pnpm tasks:worker
```

Open `http://localhost:3000`. On a fresh database, `/bootstrap` creates the first owner account and Workspace.

Useful commands:

```bash
pnpm -r lint                          # typecheck every workspace
pnpm -r test                          # standard Vitest suite (DB/external gates skip)
pnpm --filter @paper-viewer/web build # production Next.js build
pnpm --filter @paper-viewer/web exec playwright test
```

If you use MinIO locally, create the bucket and scoped credentials with `packages/storage/scripts/create-bucket.mjs` (or the Compose `minio-provision` service). Never use `minioadmin` in production.

---

## Testing and verification status

### Commands

```bash
# Static checks and standard tests
pnpm -r lint
pnpm -r test

# Python service contract tests (stdlib + embedding service)
python3 -m unittest discover -s services/hermes-plugin/tests -v
(cd services/embedding-service && python3 -m unittest discover -s tests -v)

# Database-gated tests require disposable PostgreSQL databases whose names contain "test".
# CI sets DATABASE_URL/DIRECT_URL, P3_T01_UPGRADE_DATABASE_URL and the individual
# *_TEST_DATABASE_URL gates (including GALAXY_TEST_DATABASE_URL); see .github/workflows/ci.yml.
pnpm --filter @paper-viewer/db exec vitest run --maxWorkers=1 --no-file-parallelism
pnpm --filter @paper-viewer/web exec vitest run --maxWorkers=1 --no-file-parallelism

# Browser E2E against an already-running production build
E2E_BASE_URL=http://127.0.0.1:3000 \
E2E_CHROMIUM_PATH=/usr/bin/google-chrome \
pnpm --filter @paper-viewer/web exec playwright test \
  tests/product-milestone.spec.ts tests/product-completion.spec.ts \
  tests/website-sync.spec.ts tests/website-session-render.spec.ts \
  tests/pdf-reader-completion.spec.ts tests/preview-pdf.spec.ts tests/pdf-zoom.spec.ts \
  tests/journey.spec.ts tests/journey-positioning-report.spec.ts \
  tests/activity-journal.spec.ts tests/time-tracking-ux.spec.ts \
  tests/members-page.spec.ts tests/task-draft-safety.spec.ts tests/galaxy.spec.ts
```

Never point DB-gated tests at a production database; the suites refuse non-disposable database names.

### Verification snapshot (2026-12-17, M1 final candidate `f94316a`)

Validated final integrated candidate: `f94316aaa232cdd917182b211509acb603f787a1` (application code identical to `062aae44af4a05e8c7eda91f6d234eb656378bdb`; the follow-up PR changed only the pinned Qdrant image/workflow). Full evidence is in [`M1-FINAL-REGRESSION-REPORT.md`](./docs/release/M1-FINAL-REGRESSION-REPORT.md) and the resolution audit in [`M1-BLOCKER-RESOLUTION-REPORT.md`](./docs/release/M1-BLOCKER-RESOLUTION-REPORT.md).

| Check | Result |
| --- | --- |
| `pnpm install --frozen-lockfile`, `pnpm db:generate`, `prisma validate` | **PASS** |
| `pnpm -r lint` (4 workspaces) | **PASS** |
| Standard unit/component tests (`pnpm -r test`) | **PASS** — 2,189 passed / 754 skipped across 262 passed and 70 skipped files |
| `pnpm audit --prod --audit-level high` | **PASS** — 0 advisories (353 production dependencies; overrides `deepmerge-ts` 8.0.2, `effect` 3.22.1) |
| PostgreSQL migrations on fresh disposable databases | **PASS** — 82 migrations applied, 0 failed; schema diff clean |
| Upgrade rehearsal from supported baseline | **PASS** — 80 → 82 migrations in local disposable PostgreSQL 16 and required CI; fixture preserved, 0 failed, no drift; upgraded DB booted production build `/api/health` ok |
| DB-gated `packages/db` suite | **PASS** — 315 passed (33 files) |
| DB-gated `apps/web` suite (including Galaxy real-PostgreSQL suite) | **PASS** — 2,359 passed / 21 skipped (266 passed, 6 skipped files) |
| Python contract tests | **PASS** — Hermes plugin 11 tests OK (1 skipped); Hermes runtime manifest/initializer 8 tests OK; image policy 6 tests OK; embedding service 25 tests OK (4 skipped) |
| Production Next.js build | **PASS** |
| Playwright Chromium E2E on production build + fresh PostgreSQL + MinIO | **PASS** — 47/47 (41 canonical product specs + 6 Galaxy scenarios) in ~1.2 min |
| GitHub Actions on final `main` (CI, CodeQL, Deployment smoke) | **PASS** on `f94316a`; the eight required checks in effect at that candidate were green; image scan policy PASS (Browser E2E was added as a ninth required check in the stabilization milestone) |
| Container security scan (Trivy 0.70.0) | **PASS policy** — CRITICAL=0, HIGH=10 individually owned, unexpired exceptions (`reviewBy` 2027-03-31); SBOM/image ID retained; see [`M1-CONTAINER-SECURITY-REPORT.md`](./docs/security/M1-CONTAINER-SECURITY-REPORT.md) |
| Docker Compose deployment smoke | **PASS in CI** — multi-stage image build, SBOM/Trivy scan, pinned MinIO/Qdrant (static musl asset + health/readiness gate), bucket-scoped MinIO, 82 migrations and first-use smoke; Docker CLI was not available on the local validation host |
| Hermes production OCI profile | **PASS on final code** — `1.0.0-rf.4` / plugin 1.4.0 / 36 tools; production OCI smoke, isolation 51/51, cross-user 15/15, live tool runs, SSE replay, cancellation, recovery, approval lifecycle, restart persistence and cleanup verified; 4096-token Ollama run fails truthfully `empty_final_answer`, 16384-token run succeeds; see [`M1-HERMES-PRODUCTION-READINESS.md`](./docs/agents/M1-HERMES-PRODUCTION-READINESS.md) |
| Manual browser QA | **PASS (Chromium)** — English LTR, Persian RTL, 390 px mobile, Library, Journey, Galaxy, Agent disabled/enabled interface, empty/error states, keyboard focus/command palette and critical accessibility interactions inspected; screenshots captured locally; no release-blocking defect found |
| Live external scholarly providers / live paid LLM APIs / live email delivery / SearXNG / real BGE-M3 inference | **Not exercised live in M1** — deterministic adapter/contract tests cover failure handling; local Ollama OCI runs were exercised; accepted limitation documented |
| WebKit E2E, physical mobile/tablet and manual screen-reader certification | **Not verified** (responsive/RTL checks use Chromium; no manual screen-reader or WebKit/Firefox certification claimed) |

Known test-harness notes: legacy Playwright specs outside the canonical set still contain older fixture/selector assumptions and are not part of the release-critical suite; the scheduled `digest-trigger` workflow is operational automation and fails unless `APP_URL` and `CRON_SECRET` are configured as repository variables (it is not a required check).

### Verification snapshot (2026-12-18, Main Stabilization & M2-4 final evidence)

The stabilization milestone merged code PR #51 (`a38f9e2384e73b93a42ecbebe7770728754416b0`) and completed the M2-4 final product walkthrough/visual QA on the merged production build. No `v0.1.0` tag, software GitHub Release or public deployment was created.

| Area | Result |
| --- | --- |
| Runtime / framework | Node.js 24 LTS `>=24.15.0` (Docker pinned 24.24.0, CI Node 24); Next.js 16.5.3 with Turbopack warning-free build; React 19.2.7 |
| Required checks on `main` | 9 required contexts including new **Browser E2E** (25 release-critical Playwright specs, 115 tests): all green; ruleset `main-protection` updated |
| Local unit/browser verification | Web unit/component 228 files / 1,895 tests passed (54 skipped), core 25/246, storage 2/2, db unit 17/110; release-critical browser E2E 115/115 on production build; task-manager 3×6/6 |
| Security / supply chain | `pnpm audit --prod` clean; Node 24.24.0 image scan policy PASS — CRITICAL=0, HIGH=10 matching owned unexpired exceptions; Compose first-use smoke PASS in required CI |
| M2-4 final visual/walkthrough evidence | 134 captures across 21 surfaces/52 states, 27 axe scans 0 violation types, 0 horizontal overflow, 0 unexpected console errors, 61/61 Light/Dark pairs compared, six-locale/RTL and context-preservation checks; replacement 86.0 s walkthrough MP4 verified on `docs-walkthrough-2026-12` |
| Documentation | [`FINAL-MAIN-STABILIZATION-REPORT.md`](./docs/reports/release-readiness/FINAL-MAIN-STABILIZATION-REPORT.md), [`PUBLICATION-READINESS-REPORT.md`](./docs/reports/release-readiness/PUBLICATION-READINESS-REPORT.md), [`M2-4-FINAL-PRODUCT-WALKTHROUGH-REPORT.md`](./docs/reports/m2-visual-qa/M2-4-FINAL-PRODUCT-WALKTHROUGH-REPORT.md), security/test/performance audits, issue register, updated roadmap/release notes/media — verdict **READY WITH DOCUMENTED LIMITATIONS** |
| Live/manual limitations | Live paid providers/email/embedding/external search, host-native Agent OCI re-run, hardware-GPU performance, manual screen-reader/touch/Firefox/WebKit sessions were not performed at that time; see issue register and publication report |

### Verification snapshot (2026-12-19, Production Deployment & Operational Acceptance)

The production acceptance milestone fixed two operational defects in PR #53 (SMTP STARTTLS negotiation — every real STARTTLS submission previously failed; optional Compose `external-search` command invoking removed `pnpm`) and completed isolated non-public production validation. **No `v0.1.0` tag, software GitHub Release, registry push or public deployment was created.**

| Area | Result |
| --- | --- |
| Required checks on PR #53 code commit `6969805` | All 9 required contexts + CodeQL passed (`CI 50393176752`, `Deployment smoke 50393176492`, `CodeQL 50393176759`), including actual Docker image build/SBOM/Trivy policy (CRITICAL=0 / HIGH=10 matching owned unexpired exceptions / 0 blocking) and Compose first-use smoke. |
| Local production rehearsal | Node 24.24 / Next.js 16.5.3 clean build, PostgreSQL 16.14 fresh 83 migrations + 80→83 upgrade, isolated MinIO bucket-scoped/private PDF, Qdrant v1.20.3 + real BGE-M3 hybrid retrieval 10/10, Apache TLS proxy HSTS/CSP/secure cookies, SMTP STARTTLS/AUTH delivery, session revocation, metrics auth, DB/MinIO/Qdrant outage recovery. |
| Integrations | Real local Ollama provider connection/streaming/tool call; live OpenAlex/Crossref/arXiv health/search; local TLS SMTP reset/verification delivery; local embedding auth/model/input failures; optional external-search Node command auth/degraded/graceful shutdown. Hosted paid LLM/embedding APIs, external SMTP relay, live SearXNG and Agent conversational capacity remain unverified/conditional. |
| Backup/restore & Agent | Encrypted backup + isolated restore (PostgreSQL, S3 hashes, Qdrant points, Hermes 616/616 files) and restored app login/PDF/hybrid retrieval passed; Agent OCI smoke + **51/51 isolation** passed and disabled-by-default routes return 404; local 7B Agent conversational run failed truthfully `empty_final_answer` at 16k/32k context. |
| Browser/accessibility | Chromium 159 + Firefox 151 passed login/keyboard/dialog, Library, real PDF reader, Journey, Galaxy stage/zoom, theme persistence, Persian RTL, mobile/touch emulation, reduced motion and forced-colors emulation (Chromium) with **0 axe violations / 0 console errors**; WebKit and manual screen-reader/physical-touch sessions not performed. |
| Verdict / reports | **READY WITH DOCUMENTED LIMITATIONS** — technically ready for supported self-hosted non-Agent Profile A deployment with operator duties/risk acknowledgment; conversational Agent requires a capable model/provider. Evidence: [`FINAL-OPERATIONAL-ACCEPTANCE-REPORT.md`](./docs/reports/production-acceptance/FINAL-OPERATIONAL-ACCEPTANCE-REPORT.md) and phase reports under `docs/reports/production-acceptance/`. |

### Verification snapshot (2026-12-19, Real-World Deployment & Release Candidate Qualification)

The real-world qualification milestone continued from baseline `b82c541` with isolated loopback staging (no authorized remote/public host was available) and made **no application code changes**; it added the reports under [`docs/reports/real-world-qualification/`](./docs/reports/real-world-qualification/). **No `v0.1.0` tag, software GitHub Release, registry push or public deployment was created.**

| Area | Result |
| --- | --- |
| Deployment / lifecycle | Node 24.24.0 + Next.js 16.5.3 production build, PostgreSQL 16.14 fresh 83 migrations + 80→83 upgrade rehearsal (0 failed, no drift), bucket-scoped MinIO, Qdrant v1.20.3, real BGE-M3 embedding, loopback Apache TLS proxy (HSTS/CSP/secure cookies/XFF overwrite), local TLS SMTP; restart/outage recovery and full-stack cold restart persisted session/PDF SHA/hybrid retrieval. |
| Multi-researcher / security | 12 simultaneous synthetic researchers across 3 workspaces at 4/8/12 concurrency: **0 errors** over 4,366 mixed-load requests (8.9 cores max CPU on 12-CPU host, ~5.1 GB staged RSS); **51/51** functional security/isolation checks; rate-limit/spoofed-XFF, tenant/role/IDOR, MinIO/Qdrant/embedding/PostgreSQL auth and no-secret-leakage checks passed. |
| Resilience | Encrypted backup (6 artifacts, 29 objects, 78 Qdrant points) ~3.3 s and isolated restore ~9.2 s: counts/hashes/restored app login/PDF SHA/hybrid retrieval **11/11** passed; live-target and corrupt-backup guards rejected; failed/stale backup and dependency-health webhook alerts delivered; monitoring gaps for disk/cert/CPU-memory/queue/auth-failure/migrations remain operator duties. |
| Workflows | **65** fresh Playwright tests passed (58 release-critical + 7 PDF preview/reader/zoom) and **11/11** workflow API checks; 20 core workflows and Journey→Galaxy→Journey consistency passed. Legacy non-gated `private-pdf-workflow.spec.ts` has an English-locale selector ambiguity after PDF/citation steps. |
| AI / Agent | Real local vLLM `Qwen3.5-4B-AWQ-4bit` (16k context) non-stream/stream/tool/context/timeout/auth/429/concurrent checks passed; real BGE-M3 auth/inference/throughput/failure recovery passed; **host-native OCI Agent live turns succeeded** (single tool, empty workspace, 2-tool multi-step), 15/15 cross-user isolation, 7/7 gateway/proxy auth, **51/51** adversarial OCI isolation with cleanup. `AGENT_ENABLED=false` remains default and Compose non-Agent; hosted provider/Agent production enablement is not authorized. |
| Verdict / reports | **READY WITH DOCUMENTED LIMITATIONS** — see [`FINAL-RELEASE-CANDIDATE-QUALIFICATION.md`](./docs/reports/real-world-qualification/FINAL-RELEASE-CANDIDATE-QUALIFICATION.md), [`ISSUE-REGISTER.md`](./docs/reports/real-world-qualification/ISSUE-REGISTER.md) and the phase reports. Public release/deployment remains **not authorized**; prior accepted container exceptions, public-host/off-host-backup/hosted-provider/manual-accessibility conditions remain explicit. |

### Verification snapshot (2026-12-19, Release Authorization & Public Deployment Readiness)

The final release audit verified current `main` (`2a32176edc68afd7140d4acfc35dfd483bf52a32`), re-inspected the CI scan artifact, reviewed GitHub alert state, and prepared the release package without tagging, publishing or deploying. **No `v0.1.0` tag, GitHub Release, public image or public deployment was created.**

| Area | Result |
| --- | --- |
| Required CI / security state | All 9 required contexts green on `2a32176` (CI `50417764516`, Deployment smoke `50417764413`, CodeQL `50417764409`); fresh image-scan artifact policy PASS 0 CRITICAL/10 unchanged owned HIGH exceptions/0 blocking; `pnpm audit --prod --audit-level high` clean; 0 open code-scanning/Dependabot/secret-scanning alerts. Exceptions and scanner policies unchanged; ACC-01/ACC-02 acceptance remains **pending explicit release-manager sign-off**. |
| Release package | Updated release notes/changelog, added [`V0.1.0-RELEASE-VALIDATION-REPORT.md`](./docs/release/V0.1.0-RELEASE-VALIDATION-REPORT.md), [`V0.1.0-RELEASE-DECISION.md`](./docs/release/V0.1.0-RELEASE-DECISION.md), [`V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md`](./docs/release/V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md) and [`PUBLIC-DEPLOYMENT-READINESS-CHECKLIST.md`](./docs/deployment/PUBLIC-DEPLOYMENT-READINESS-CHECKLIST.md); expanded backup/operations guidance (production requirements, RPO/RTO assumptions, monitoring/alerting matrix). |
| Product/documentation consistency | Replaced obsolete “Paper Viewer” copy with “ResearchFlow” in invitation headings (six locales), Feishu test card and related tests/comments; made generic provider/embedding hint examples provider-neutral and defaulted add-provider to the generic OpenAI-compatible endpoint; corrected README/deployment/Agent wording; retired the legacy Vercel/web-only English deployment guide (`docs/DEPLOYMENT.md` redirects to current guides), migrated KEK rotation/cron scheduling guidance, and marked historical/profile docs clearly. Locale/RTL claims remain scoped to the six complete catalogs and automated evidence. |
| Verdict / boundary | **READY WITH DOCUMENTED LIMITATIONS** — no open code blocker in tested core Profile A scope; ACC-01/ACC-02 acceptance and public-host/DNS/TLS/firewall/off-host-backup/external-monitoring/hosted-provider conditions remain explicit. Activation of tag/GitHub Release/public image/public deployment/Agent requires separate explicit human authorization. |

### Verification snapshot (2026-12-19, Final Production Readiness & Deployment Rehearsal)

An isolated production rehearsal from `ca01676f0d074afab2ffb75ce07c202e731d94c5` (after PR #55) validated the deployment profile end-to-end and found three deployment-script/template defects, fixed in focused PR #56 (merged `main` `65591310825694befdf42d0865a6219f44429b44`). **No `v0.1.0` tag, GitHub Release, registry publication or public deployment was created.**

| Area | Result |
| --- | --- |
| Rehearsal | 47/47 API workflow checks; bootstrap/login/session/signup/verification/password reset; workspace isolation; PDF upload + worker READY + private download SHA match; hybrid retrieval with real BGE-M3; Journey/tasks/Galaxy; local Ollama provider test; Agent disabled 404; metrics/auth boundaries; restart/outage recovery; encrypted backup (6 artifacts) and verified isolated restore (DB/S3/Qdrant/restored app); health/metrics/alert delivery |
| Fixes in PR #56 | Production env template no longer enables embedding URL with blank key (lexical-only template validation passes); backup handles empty Hermes homes root; restore derives PostgreSQL connection from `DATABASE_URL` with target validation/guards; docs/templates aligned; regression tests 10 Python deploy tests + 11 env tests |
| Security / policy | Current-main (`ca01676`), PR #56 head (`3f9db53`) and merged-main (`6559131`) image-scan artifacts: policy PASS, 0 CRITICAL / 10 unchanged owned HIGH exceptions, 0 blocking; `pnpm audit --prod --audit-level high` clean; 0 open code-scanning/Dependabot/secret-scanning; no secrets in rehearsal logs/evidence; policy/ruleset/exceptions unchanged |
| Verdict / boundary | **CONDITIONAL GO** — no open code blocker in tested core Profile A scope; public release authorization still requires explicit ACC-01/ACC-02 acceptance, public-host prerequisites (`REL-01`), operational DR/monitoring readiness (`REL-02`/`REL-03`) and separate authorization for tag/publication/deployment/Agent. Reports: [`docs/reports/final-production-readiness/`](./docs/reports/final-production-readiness/) |

---

## Security and privacy

- **Tenancy**: every Workspace request resolves membership and Workspace status server-side; archived Workspaces are read-only; foreign Workspace ids return `404` without an existence oracle.
- **Sessions and authentication**: canonical server-side sessions with signed cookies; logout, password change and reset revoke sessions; login/reset/bootstrap endpoints are rate-limited; unknown accounts still run a dummy bcrypt comparison.
- **Secrets**: provider keys are encrypted with AES-256-GCM and destination-bound; production startup rejects placeholder or short secrets; secrets are never logged or returned to the browser or Agent sandbox.
- **Outbound security**: one SSRF-hardened fetch path blocks credentials-in-URL, non-HTTP(S) schemes, private/loopback/metadata addresses (except explicitly trusted internal services), mixed DNS answers and cross-origin credential redirects.
- **Agent isolation**: server-side LLM proxy, scoped sandbox tokens, Tool Gateway authorization, exact-payload approvals, untrusted-content boundaries and host-native OCI isolation for production deployments.
- **Browser hardening**: per-request nonce CSP (`script-src` with `strict-dynamic`), HSTS in production, frame denial, content-type sniffing protection, referrer and permissions policies.
- **Privacy**: no third-party APM or telemetry is required; research data remains in your PostgreSQL/object storage. Back up `LLM_KEY_ENCRYPTION_SECRET` separately from database backups.

Report vulnerabilities privately as described in [`SECURITY.md`](./SECURITY.md). Do not open a public issue for an unfixed security problem. Further detail: [`SECURITY_POSTURE.md`](./docs/engineering/SECURITY_POSTURE.md) and [`RESEARCHFLOW-SECURITY-REVIEW.md`](./docs/audits/RESEARCHFLOW-SECURITY-REVIEW.md).

---

## Roadmap

ResearchFlow is pre-`v0.1.0`; the following items are deliberately **not** presented as complete today. The tracked
release roadmap is [`docs/release/ROADMAP.md`](./docs/release/ROADMAP.md).

- **Release `v0.1.0`** once the final release gates in [`RELEASE_PROCESS.md`](./docs/engineering/RELEASE_PROCESS.md) are closed and recorded; prepare SBOM/image digest and release notes through the documented manual release workflow.
- **M2 — Galaxy & Journey visual redesign and walkthrough production (COMPLETE, PASS WITH DOCUMENTED LIMITATIONS)**: delivered classical scholarly Galaxy redesign, elevated Persian carpet Journey, product-wide Light/Dark/System design system, Persianate authentication redesign and final M2-4 walkthrough/visual QA (134 captures, 27 axe scans 0 violations, 61/61 theme pairs, replacement 86.0 s walkthrough MP4 and refreshed media). Evidence: [`M2-4-FINAL-PRODUCT-WALKTHROUGH-REPORT.md`](./docs/reports/m2-visual-qa/M2-4-FINAL-PRODUCT-WALKTHROUGH-REPORT.md) and [`ROADMAP.md`](./docs/release/ROADMAP.md).
- **External scholarly providers**: live OpenAlex/Crossref/arXiv probes are documented; continue operator-level provider validation/licensing review and keep provider failures isolated. Semantic Scholar remains disabled by default pending license review.
- **Production Agent deployment**: host-native OCI profile uses the pinned `researchflow/hermes-agent:1.0.0-rf.4` image and documented host prerequisites; keep `AGENT_ENABLED=false` by default and Compose non-Agent.
- **Document extraction**: keep `FAST_TEXT` first-class; if structured/OCR extraction is offered, ship and validate an operator-deployable Docling sidecar and explicit provenance. OCR/VLM strategies are not supported in the current product.
- **Browser and accessibility coverage**: expand WebKit and manual screen-reader/physical-touch/real forced-colors checks (Chromium and Firefox automated flows already passed), and retire stale legacy E2E fixtures.
- **Provider and external integration live validation**: exercise paid hosted models, external SMTP/Resend relay delivery, live SearXNG and keyed scholarly providers in a representative deployment with real credentials; keep optional integrations disabled until validated.
- **Collaboration depth**: richer annotation tools (stamps/ink/shape tools) and real-time collaboration are not implemented today; evaluate them after the beta feedback cycle.

---

## Contributing

1. Read [`docs/engineering/BRANCH_POLICY.md`](./docs/engineering/BRANCH_POLICY.md), [`CI_CD_POLICY.md`](./docs/engineering/CI_CD_POLICY.md) and [`SECURITY.md`](./SECURITY.md).
2. Open a focused branch from `main`; keep changes scoped and tests alongside behaviour changes.
3. Before opening a pull request, run `pnpm -r lint`, `pnpm -r test`, the production build and the relevant DB-gated/Playwright suites. Add migrations as additive, forward-only changes and document any operator action.
4. Never commit `.env` files, credentials, generated databases, local audit artifacts or private research data. Repository artifacts and documentation are English-only.
5. PRs to `main` must pass the nine required checks in the `main-protection` ruleset and keep the branch up to date. Merged branches are preserved rather than deleted automatically.

---

## License

ResearchFlow is licensed under the **GNU Affero General Public License v3.0**. See [`LICENSE`](./LICENSE) for the full text. Principal third-party components and dependency-license information are summarized in [`THIRD-PARTY-NOTICES.md`](./THIRD-PARTY-NOTICES.md); the release SPDX SBOM provides the per-package inventory.

---

## Acknowledgements

ResearchFlow builds on open-source software:

- [Hermes Agent](https://github.com/NousResearch/hermes-agent) (MIT) — integrated as the Agent runtime through `services/hermes-plugin`; ResearchFlow does not vendor or rebrand Hermes.
- [Next.js](https://nextjs.org/), [React](https://react.dev/), [Prisma](https://www.prisma.io/), [PostgreSQL](https://www.postgresql.org/) and [Tailwind CSS](https://tailwindcss.com/) — web, data and interface stack.
- [Qdrant](https://qdrant.tech/) (Apache-2.0) — derived vector search.
- [MinIO](https://min.io/) — self-hosted S3-compatible object storage.
- [BGE-M3](https://huggingface.co/BAAI/bge-m3) (BAAI) — default embedding model for the optional embedding service.
- [SearXNG](https://docs.searxng.org/) (AGPL-3.0) — optional metasearch backend for external research.
- [Three.js](https://threejs.org/), [pdf.js](https://mozilla.github.io/pdf.js/) / `pdfjs-dist`, and `unpdf` — visualisation, PDF reading and direct-text extraction.

See the dependency manifests and `docs/engineering/` policies for the complete list and governance details.
