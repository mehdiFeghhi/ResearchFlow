# M10 — Perplexica Technical Assessment

**Status:** assessment complete; no implementation authorized by this document
**Date:** 2026-12-13
**Milestone:** M10-A
**ResearchFlow baseline:** `fe2e3f63f3881f13e11e5074efa8b9a6dafa5c22` (`main`, M9-D)
**Perplexica candidate:** `BunsDev/perplexica-search-engine-ai` at `348feca3e378fb4157b217724ed508dc707f853f`
**Upstream source inspected for provenance:** `ItzCrazyKns/Vane` at `81b04e803e4b286f5be6b4a937d4d5904542b298`
**Verdict for this assessment:** `PASS WITH DOCUMENTED LIMITATIONS`

This document is a source inspection, not a deployment, benchmark, penetration test or production-readiness claim. The companion documents are:

- `M10-EXTERNAL-RESEARCH-INTEGRATION.md` — ResearchFlow integration architecture and recommendation.
- `M10-EXTERNAL-SOURCE-AND-EVIDENCE-LIFECYCLE.md` — source, evidence and citation lifecycle.
- `M10-EXTERNAL-RESEARCH-SECURITY.md` — threat model and security controls.
- `../reports/M10-A-FINAL-REPORT.md` — acceptance, validation and delivery record.
- `../reports/M10-A-VALIDATION.json` — machine-readable validation record.

---

## 1. Executive summary

The repository named in the mission, `BunsDev/perplexica-search-engine-ai`, is a fork of the project now named **Vane**. At the inspected commit its `package.json` identifies the application as `vane` version `1.12.2`, licensed MIT, and its `src/` tree is byte-identical to the upstream `ItzCrazyKns/Vane` checkout we cloned. The candidate is therefore not a distinct Perplexica codebase: it is a rebranded fork of the same source tradition, currently at the same code as upstream v1.12.2.

The actual implementation is a **single Next.js 16 application** that combines UI, API routes, an in-process research agent, a SearXNG meta-search client, a Playwright/Readability page scraper, a SQLite chat store and a JSON configuration store. It does not expose a raw, authenticated, provenance-bearing search API. Its public `/api/search` endpoint is an **answer API**: it requires a chat model and an embedding model, runs its own classifier/researcher/writer loop, and returns a synthesized `message` plus a `sources` array. In `speed` and `balanced` modes the source content is the search-engine snippet. In `quality` mode the source content is **LLM-extracted facts**, not raw page text.

Key findings:

1. **The agent and answer engine duplicate what ResearchFlow already owns.** Hermes is ResearchFlow's agent runtime; the Tool Gateway, LLM Proxy, approval engine, evidence ledger and canonical research services already exist. Perplexica's classifier, researcher loop, writer and widgets must not become a second orchestration or synthesis path.
2. **The public API is unsuitable for evidence-grade external research.** It returns snippets or LLM-extracted facts, not immutable retrieved content with provenance. It has no canonical URL, redirect chain, content hash, retrieval timestamp, author, publication date, extraction method or source availability state.
3. **The application has no authentication, no tenancy, no rate limiting and no health endpoint.** Its API routes accept unauthenticated requests. `/api/config` returns the full configuration object, including provider `config` values, which can include API keys. `/api/chats` returns all stored chats. `/api/providers` can add or delete providers. This is safe only behind strict network isolation, or after a hardening patch.
4. **The scraper is not SSRF-safe.** It launches Chromium with `--no-sandbox`, follows arbitrary `page.goto(url)` destinations, and has no private-address, redirect or DNS-rebinding policy. ResearchFlow already has `safeFetchUrl` with DNS pinning and IP classification; the Perplexica scraper bypasses all of it.
5. **The only implemented search provider is SearXNG.** There is no search-provider abstraction or fallback. Tavily and Exa are marketing/roadmap items in the README, not implemented adapters. Academic search is a SearXNG engine list (`arxiv`, `google scholar`, `pubmed`), not a scholarly API with normalized metadata.
6. **The licensing and supply-chain posture needs work.** Perplexica is MIT. SearXNG is AGPL-3.0 and is cloned from `master` at Docker build time, unpinned. The image runs as root, grants `NOPASSWD` sudo to the SearXNG user, and uses a hardcoded SearXNG `secret_key` in the shipped settings file.
7. **The candidate fork is not the maintenance channel.** The candidate has issues disabled and no open issues; its last code commit is 2026-04-11. Upstream is active (last commit 2026-12-01, roughly 400 open issues). Any adoption must track upstream, pin a commit/digest, and keep a small patch.

The recommended architecture is therefore **not** "run Perplexica as the research brain". It is a **minimal customized internal search/fetch service** built from a pinned upstream commit with a small, isolated adapter surface: search and page retrieval only, no agent loop, no answer writer, no chat persistence, no LLM keys. ResearchFlow remains authoritative for orchestration, authorization, approvals, evidence, citations and canonical data. The full comparison and decision matrix are in `M10-EXTERNAL-RESEARCH-INTEGRATION.md` §6.

---

## 2. Baseline and provenance verification

### 2.1 ResearchFlow

The assessment was performed in an isolated worktree, `/home/mehd/Researcher_Lab/paper-viewer-m10a`, created from `main` at `fe2e3f6`. The original worktree `/home/mehd/Researcher_Lab/paper-viewer` was not modified. At baseline it contained the same 14 unrelated changes described in the M9-D record (ten modified files and four untracked paths); those changes were left untouched.

Verified facts:

| Item | Value |
|---|---|
| Remote `main` | `fe2e3f63f3881f13e11e5074efa8b9a6dafa5c22` |
| M9-D implementation commit present | `8bf8df2423aa2279d38238a92bdb2cd6f6dd6370` |
| Assessment branch | `feat/m10a-perplexica-assessment` |
| Assessment worktree | `/home/mehd/Researcher_Lab/paper-viewer-m10a` |
| Original worktree status | unchanged; 14 pre-existing changes preserved |
| M9-D worktree | clean at `fe2e3f6` |

The M9-D documents were read directly: `docs/reports/M9-D-FINAL-REPORT.md`, `docs/architecture/M9-D-ACTION-AUTHORIZATION-MATRIX.md`, `docs/architecture/M9-D-AGENTIC-WORKFLOWS.md` and `docs/architecture/M9-D-APPROVAL-INTEGRATION.md`. Code claims below are checked against the current source, not against those reports.

### 2.2 Perplexica / Vane

The candidate repository was cloned to `/tmp/opencode/perplexica-src`. A separate shallow clone of upstream was made at `/tmp/opencode/vane-upstream` for provenance comparison.

| Item | Value |
|---|---|
| Candidate repository | `github.com/BunsDev/perplexica-search-engine-ai` |
| Candidate default branch | `master` |
| Candidate commit | `348feca3e378fb4157b217724ed508dc707f853f` |
| Candidate commit date | 2026-09-01 |
| Candidate package identity | `vane` 1.12.2, MIT |
| Upstream repository | `github.com/ItzCrazyKns/Vane` |
| Upstream inspected commit | `81b04e803e4b286f5be6b4a937d4d5904542b298` |
| Upstream commit date | 2026-12-01 |
| `src/` comparison | `diff -rq` between candidate and upstream `src/` produced no output |
| Candidate fork metadata | 583 stars, 64 forks, issues disabled, 0 open issues |
| Upstream metadata | roughly 38.5k stars, 4.3k forks, 400 open issues |

The candidate is a fork (`"fork": true` in the GitHub API), not a separately maintained Perplexica product. Its README is the Vane README. The upstream commit after the candidate is a README/deployment-button merge; the source tree inspected here is the same code. Any claim of "Perplexica version X" must therefore be read as "Vane/Perplexica-lineage 1.12.2 at commit 348feca".

### 2.3 Inspection method

- Full clone of the candidate with history (`git fetch --unshallow --tags`) and a separate shallow upstream clone.
- Direct reading of every source file named in this document; no README-only claims.
- `git log`, `git shortlog`, GitHub API metadata, release metadata and license metadata.
- Static source review for routes, authentication, persistence, outbound requests, scraping, model providers, configuration and container build.
- No container build, no service start, no request execution against Perplexica, no dependency audit execution, and no dynamic browser test. Those are explicitly listed as limitations in §11.

### 2.4 What was not verified

- Whether the Dockerfile builds on the current host.
- Whether the application starts with the pinned Node/Next/React combination.
- Whether SearXNG engines (`google scholar`, `pubmed`, etc.) actually return results from the deployment network.
- Whether the Chromium scraper works against modern pages without blocking.
- Runtime latency, memory, CPU, cost or reliability.
- Vulnerability status of the full dependency graph. `yarn` was not installed on the inspection host and no repository audit script exists.

---

## 3. Actual architecture

### 3.1 Application shape

Perplexica/Vane is a Next.js application with a mixed server/client structure:

- **Frontend:** React pages and components under `src/app` and `src/components` (chat UI, library, discover, settings, widgets).
- **API:** Next.js route handlers under `src/app/api`.
- **Agent/orchestration:** TypeScript classes under `src/lib/agents`.
- **Search provider:** a SearXNG HTTP client at `src/lib/searxng.ts`.
- **Page retrieval:** a Playwright + JSDOM + Readability scraper at `src/lib/scraper.ts`.
- **LLM/embedding abstraction:** provider classes under `src/lib/models`.
- **Persistence:** SQLite via `better-sqlite3` + Drizzle at `src/lib/db`.
- **Configuration:** JSON file at `data/config.json`, managed by `src/lib/config/index.ts`.
- **Sessions:** in-process `EventEmitter` map with a 30-minute TTL at `src/lib/session.ts`.
- **Container:** Node 24 base, Playwright Chromium, a cloned SearXNG source tree and Python venv.

### 3.2 Request flow for `/api/search`

The actual path is:

```text
POST /api/search
  -> parse body (query, sources, chatModel, embeddingModel, history, mode)
  -> load chat model and embedding model from ModelRegistry
  -> APISearchAgent.searchAsync
       -> classify (LLM structured object)
       -> run widgets in parallel (weather/stock/calculation)
       -> Researcher.research (LLM tool loop)
            -> web_search / academic_search / social_search
                 -> searchSearxng -> SearXNG JSON API
                 -> optional embedding similarity filtering
            -> scrape_url
                 -> Playwright Chromium -> page.goto -> Readability
            -> quality mode: LLM picks 3 results, scrapes, LLM-extracts facts
       -> writer prompt + LLM stream -> final answer
  -> return { message, sources } (or NDJSON stream)
```

Evidence:

- `src/app/api/search/route.ts:8-17` defines the request body, including both `chatModel` and `embeddingModel`.
- `src/app/api/search/route.ts:36-42` loads both models.
- `src/app/api/search/route.ts:52-67` constructs `APISearchAgent` and starts `searchAsync`.
- `src/lib/agents/search/api.ts:10-15` classifies the query.
- `src/lib/agents/search/api.ts:29-37` runs the `Researcher`.
- `src/lib/agents/search/api.ts:55-75` builds the writer context and prompt.
- `src/lib/agents/search/api.ts:77-96` streams the final answer from the chat model.
- `src/lib/agents/search/researcher/index.ts:15-27` sets iteration limits by mode (`2` speed, `6` balanced, `25` quality).
- `src/lib/agents/search/researcher/index.ts:59-77` runs the tool-calling loop.
- `src/lib/agents/search/researcher/index.ts:185-208` merges and de-duplicates search results by exact URL.

### 3.3 Request flow for `/api/chat`

`/api/chat` is the UI chat path. It uses the full `SearchAgent`, persists a chat and messages, and streams block/update events. It is not needed for a headless integration and should not be exposed to ResearchFlow users.

Evidence:

- `src/app/api/chat/route.ts:34-48` validates message, mode, sources, history, files, models and system instructions.
- `src/app/api/chat/route.ts:152-226` creates the search agent and response stream.
- `src/app/api/chat/route.ts:228-233` calls `ensureChatExists`.
- `src/lib/db/schema.ts:6-38` defines `messages` and `chats` tables.
- `src/lib/db/index.ts:6-9` opens `data/db.sqlite`.

### 3.4 Search provider layer

There is no search-provider interface. `searchSearxng(query, opts)` constructs a SearXNG `/search?format=json` URL, appends query/options, applies a 10-second abort timeout and returns `data.results` and `data.suggestions`.

Evidence: `src/lib/searxng.ts:3-8` (options), `21-39` (URL construction), `41-47` (fetch + abort), `53-58` (result shape), `59-65` (timeout handling).

The result shape is minimal:

```ts
interface SearxngSearchResult {
  title: string;
  url: string;
  img_src?: string;
  thumbnail_src?: string;
  thumbnail?: string;
  content?: string;
  author?: string;
  iframe_src?: string;
}
```

`author` is declared but the chat/result normalization does not preserve it. There is no publication date, DOI, arXiv id, journal, source type or content hash in the normalized `Chunk` (`src/lib/types.ts:31-34` is only `{ content, metadata }`).

### 3.5 Search orchestration and ranking

- `web_search` is enabled when `sources` includes `web` and the classifier did not set `skipSearch` (`src/lib/agents/search/researcher/actions/search/webSearch.ts:76-79`).
- Each action accepts up to 3 queries (`webSearch.ts:92-96`).
- `baseSearch.executeSearch` handles `speed`/`balanced` and `quality` differently.
- In `speed`/`balanced`, each result is embedded and filtered by cosine similarity `> 0.5`; results are sorted by similarity; near-duplicates are removed at `> 0.75`; at most 20 are returned (`src/lib/agents/search/researcher/actions/search/baseSearch.ts:50-72`, `130-169`).
- If embedding fails, every result gets `similarity: 1` and no embedding (`baseSearch.ts:73-86`).
- In `quality`, an LLM picks at most 3 results, each is scraped with Playwright, split into 4,000-character chunks, and each chunk is summarized by an LLM extractor into "extracted facts" (`baseSearch.ts:240-286`, `323-408`).
- The researcher merges results by exact URL only (`src/lib/agents/search/researcher/index.ts:189-208`).

### 3.6 Page retrieval and extraction

`Scraper.scrape(url)`:

1. lazily launches Chromium headless shell with `--no-sandbox`, `--disable-setuid-sandbox`, `--disable-dev-shm-usage`, `--disable-gpu`, `--disable-blink-features=AutomationControlled` (`src/lib/scraper.ts:13-31`);
2. creates a browser context with a desktop Chrome user agent and removes `navigator.webdriver` (`56-63`);
3. calls `page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 })` (`70-73`);
4. waits for `load` (5s, ignored on failure) and 500 ms (`75-78`);
5. parses the HTML with JSDOM and Readability (`80-86`);
6. returns `{ content: "# title - url\n...", title }` (`90-96`), and on error returns an error-shaped content string (`97-103`).

There is no URL allowlist, private-IP check, redirect validation, DNS pinning, content-type check, response-size cap, download cap or per-host concurrency limit. `scrape_url` accepts up to 3 model-supplied URLs (`src/lib/agents/search/researcher/actions/scrapeURL.ts`), and the prompt says "NEVER CALL THIS TOOL EXPLICITLY YOURSELF UNLESS INSTRUCTED TO DO SO", but that is a prompt instruction, not an authorization boundary.

### 3.7 Sessions

`SessionManager` is an in-process map of blocks, events and subscribers with a 30-minute TTL (`src/lib/session.ts:5-25`). It is not a durable conversation store. In a multi-replica deployment, a client can reconnect only to the replica that holds the session. `/api/search` creates a session but does not persist it.

### 3.8 Persistence and configuration

- Chat/message persistence: `data/db.sqlite` via Drizzle (`src/lib/db/index.ts:6-9`, `src/lib/db/schema.ts:6-38`).
- Configuration: `data/config.json` (`src/lib/config/index.ts:8-11`), written by `saveConfig` (`128-133`), seeded from environment (`175-220`).
- Provider API keys are stored in the provider `config` object in memory and in `config.json`. There is no encryption envelope. This differs from ResearchFlow's encrypted `LlmConfig`/`EmbeddingConfig` design.
- `GET /api/config` returns `values = configManager.getCurrentConfig()` (`src/app/api/config/route.ts:11-35`). It does not strip provider `config`, so a caller can receive provider keys and base URLs. This is a source-level finding; no runtime exploit was executed.
- `POST /api/config` writes an arbitrary key/value path (`src/app/api/config/route.ts:45-69`), including `search.searxngURL`.
- `GET /api/chats` returns all chats (`src/app/api/chats/route.ts:3-7`).
- `POST /api/providers` adds a provider with arbitrary `config` (`src/app/api/providers/route.ts:35-62`); `PATCH`/`DELETE /api/providers/[id]` modify/delete providers.

### 3.9 Authentication and tenancy

No authentication middleware exists in the inspected tree. There is no `middleware.ts`. The route handlers do not resolve a session, user, workspace or permission. The only session-like object is the in-process `SessionManager`, which is a stream/session helper, not an identity or authorization system.

This means:
- Any caller who can reach the port can run searches, consume configured LLM quota, read all chats, mutate configuration, add providers and upload files.
- There is no workspace isolation. All chats and uploads share one SQLite database and one uploads directory.
- The service cannot be exposed to ResearchFlow users or the public internet without a hardening layer.

### 3.10 Configuration and secrets

- Provider secrets arrive through environment variables (`OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OLLAMA_BASE_URL`, etc.) or through the UI.
- `initializeFromEnv` writes them into the JSON config (`src/lib/config/index.ts:195-220`).
- The Docker image ships a SearXNG `settings.yml` with a hardcoded `secret_key` (`searxng/settings.yml:13`) and a comment saying it is overwritten by `${SEARXNG_SECRET}`. The entrypoint does not export `SEARXNG_SECRET`, so the shipped value is the effective default unless the operator overrides it externally.
- The final image runs as root after `USER root` (`Dockerfile:64`), and `searxng` is granted `NOPASSWD: ALL` sudo (`Dockerfile:71`).

### 3.11 Container and deployment

`Dockerfile`:

- Node 24.5.0 slim builder and runtime.
- `yarn install --frozen-lockfile`.
- Next standalone build.
- Installs Playwright and Chromium (`Dockerfile:37-38`).
- Clones SearXNG from `https://github.com/searxng/searxng` at build time (`56-57`), creates a Python venv and installs it editable (`59-62`).
- Exposes `3000` and `8080` (`73`).
- Starts `entrypoint.sh`, which launches SearXNG with Flask on `0.0.0.0:8080` and then `node server.js` (`entrypoint.sh`).

`docker-compose.yaml` is a single `vane` service with a named data volume and no healthcheck. There is no separate SearXNG service in the compose file because the image bundles it.

---

## 4. Capability audit

Status meaning:

- **Implemented** — a real code path exists and is reachable.
- **Partial** — a code path exists but is narrow, dependent on an external engine, or lacks a required integrity property.
- **Not implemented** — no code path found; documentation/roadmap only.

| Capability | Status | Actual implementation and limitation |
|---|---|---|
| General web search | **Implemented** | `web_search` -> `searchSearxng`; up to 3 queries per action. Returns snippets/titles/URLs. In speed/balanced, no page retrieval. In quality, page retrieval is LLM-summarized. |
| Academic/scientific search | **Partial** | `academic_search` calls SearXNG with `engines: ['arxiv','google scholar','pubmed']` (`academicSearch.ts:50-52`). No scholarly API, no DOI/arXiv normalization, no PDF retrieval, no author/venue/date normalization. Engine availability and blocking are deployment-dependent. |
| News search | **Partial** | `/api/discover` uses `bing news` queries for a fixed topic/domain list (`src/app/api/discover/route.ts`). It is a discovery card, not a research source type or citation path. |
| Image search | **Implemented** | `/api/images` uses an LLM-generated image query and SearXNG image engines (`src/lib/agents/media/image.ts`). Not relevant to research evidence. |
| Video search | **Implemented** | `/api/videos` uses an LLM-generated query and YouTube/SearXNG (`src/lib/agents/media/video.ts`). Not relevant to research evidence. |
| Focused search | **Not implemented** | The current source has three sources (`web`, `discussions`, `academic`) at `src/lib/agents/search/types.ts:7`; focus modes are not present. `site:` queries exist only in the discover route. |
| Multi-query search | **Implemented** | Each action accepts up to 3 queries; balanced/quality can iterate multiple times (`researcher/index.ts:15-27`, `59-77`). |
| Follow-up research | **Partial** | `history` is passed into the classifier/researcher/writer, and the classifier produces a standalone follow-up. There is no durable research project/state; Perplexica sessions are in-memory and not canonical. |
| Source extraction | **Implemented** | Playwright + JSDOM + Readability in `src/lib/scraper.ts`; also used by `scrape_url` and quality mode. No provenance beyond title/url. |
| Source quality filtering | **Partial** | Embedding similarity `> 0.5` and an LLM picker that is told to favor reputable sources. No domain reputation allowlist, no peer-review flag, no metadata validation. |
| Search result ranking | **Partial** | Cosine similarity to the query and descending sort in speed/balanced; LLM picker in quality. No RRF across search channels; RRF exists only in upload search. No calibrated relevance. |
| Citation generation | **Partial** | The writer prompt asks for `[n]` citations (`src/lib/prompts/search/writer.ts`), and `sources` is returned. There is no server-side mapping from claim to source, no quote verification, no per-source validity check, and no access control on the source list. |
| Streaming responses | **Implemented** | `/api/search` supports NDJSON/SSE-style streaming and non-streaming responses (`src/app/api/search/route.ts:69-200`); `/api/chat` streams block updates. |
| Search history | **Implemented** | SQLite `chats` and `messages` rows; no auth, no tenancy, no retention policy. |
| Conversational context | **Implemented** | `history` array is passed to the agent; classifier rewrites a standalone question. |
| Search provider fallback | **Not implemented** | Only SearXNG. Tavily and Exa are README roadmap statements (`README.md:27`), not adapters. |
| Provider abstraction (LLM) | **Implemented** | OpenAI, Anthropic, Gemini, Groq, Ollama, LM Studio, Lemonade and Transformers providers under `src/lib/models/providers`. This is LLM abstraction, not search abstraction. |
| Embedding/reranking | **Partial** | Embeddings via configured provider; cosine similarity; no dedicated reranker; embedding failure silently disables similarity filtering. |
| Document upload/search | **Implemented** | PDF/DOCX/text upload, local chunking/embedding and RRF search (`src/lib/uploads`). This duplicates ResearchFlow document ingestion and is out of scope. |
| API authentication | **Not implemented** | No middleware or per-route identity check. |
| Rate limiting | **Not implemented** | No per-IP, per-user or per-run limits. |
| Health/readiness | **Not implemented** | No `/api/health` or `/health` route; compose has no healthcheck. |
| Background processing | **Not implemented** | Work runs in the request/session process; no queue, worker or durable job. |
| Persistence/tenancy | **Partial** | SQLite single-tenant; no workspace/user model. |

### 4.1 What "academic search" actually is

The academic action does not query arXiv, PubMed or Google Scholar APIs directly. It asks SearXNG to use those engines. That means:

- result shape is whatever SearXNG returns, usually title/url/snippet;
- there is no DOI/arXiv extraction, no PubMed ID, no journal/venue, no publication type, no open-access status;
- a "paper" result is indistinguishable from a blog post in the normalized `Chunk`;
- the quality path may summarize a PDF or HTML page, but the summary is LLM output, not a citable passage.

This is a fundamental gap for ResearchFlow's evidence model, which needs canonical paper identity and chunk-level provenance.

### 4.2 What "citation" actually is

The writer prompt asks the model to cite `[1]`, `[2]`, etc. The `sources` array is the ordered search result list. There is no validation that:

- the cited index exists;
- the cited source supports the sentence;
- the source URL is reachable;
- the source is the same content that was read;
- the source is accessible to the current user/workspace;
- the citation survives a page change.

The UI renders citations against the source list, but the model is the authority. This is the opposite of ResearchFlow's M9-D model, where only a server-validated evidence handle can become a citation.

### 4.3 What is genuinely reusable

Reusable **concepts**:

- SearXNG as one search provider;
- multi-query expansion;
- Readability-style content extraction;
- source diversity heuristics;
- speed/balanced/quality as a product idea (not as an agent runtime).

Reusable **code** is limited:

- `searchSearxng` is a small, understandable SearXNG client, but it has no SSRF policy and depends on Perplexica's config manager.
- `Scraper` is not safe to reuse as-is.
- `executeSearch` is coupled to the Perplexica `SessionManager`, research blocks, LLM and embedding abstractions.
- The agent/classifier/writer are not reusable in ResearchFlow because Hermes already owns that role.

---

## 5. Integration surface audit

### 5.1 HTTP routes

All routes below are Next.js route handlers. None of the inspected handlers performs authentication or workspace authorization.

| Route | Methods | Authentication | Purpose | Integration suitability |
|---|---|---|---|---|
| `/api/search` | POST | None | Answer API with search + LLM synthesis | **Not suitable as raw search**; requires chat+embedding models; returns answer + snippets/extracted facts |
| `/api/chat` | POST | None | Full chat agent, streams blocks, persists chat | **Exclude**; duplicates Hermes and writes SQLite |
| `/api/chats` | GET | None | List all chats | **Exclude**; data leak surface |
| `/api/chats/[id]` | GET, DELETE | None | Read/delete one chat | **Exclude** |
| `/api/config` | GET, POST | None | Read/update config | **Exclude or harden**; GET can expose provider config incl. keys |
| `/api/config/setup-complete` | POST | None | Mark setup complete | **Exclude** |
| `/api/providers` | GET, POST | None | List/add providers | **Exclude**; provider mutation |
| `/api/providers/[id]` | PATCH, DELETE | None | Update/delete provider | **Exclude** |
| `/api/providers/[id]/models` | GET, POST, DELETE | None | Model list/mutation | **Exclude** |
| `/api/uploads` | POST | None | Upload and parse PDF/DOCX/text | **Exclude**; duplicates ResearchFlow ingestion and is unauthenticated |
| `/api/images` | POST | None | Image search | **Exclude** |
| `/api/videos` | POST | None | Video search | **Exclude** |
| `/api/suggestions` | POST | None | LLM suggestions | **Exclude** |
| `/api/discover` | GET | None | News discovery | **Exclude** |
| `/api/weather` | GET | None | Weather widget | **Exclude** |
| `/api/reconnect/[id]` | GET | None | Reconnect to in-process stream | **Exclude** |
| `/api/health` | — | — | Not present | **Add in M10-B** |

### 5.2 Request/response contract of `/api/search`

Request (`src/app/api/search/route.ts:8-17`):

```json
{
  "optimizationMode": "speed | balanced | quality",
  "sources": ["web", "academic", "discussions"],
  "chatModel": { "providerId": "uuid", "key": "model-key" },
  "embeddingModel": { "providerId": "uuid", "key": "embedding-key" },
  "query": "string",
  "history": [["human", "..."], ["assistant", "..."]],
  "stream": false,
  "systemInstructions": "string"
}
```

Response (non-stream): `{ "message": string, "sources": Chunk[] }`, where `Chunk = { content: string, metadata: Record<string, any> }`. The metadata actually populated is `title`, `url`, and in speed/balanced an embedding/similarity that is deleted before return (`baseSearch.ts:160-169`). In quality, `content` is an LLM-extracted bullet list, not raw page text.

Streaming: one JSON object per line, with `type` values `init`, `sources`, `response`, `done` (`search/route.ts:118-200`). It is not a standard SSE `data:` stream; it is newline-delimited JSON with `Content-Type: text/event-stream`.

### 5.3 Errors, retries, cancellation

- `/api/search` returns 400 for missing `sources`/`query`, 500 for generic errors (`search/route.ts:23-28`, `201-207`).
- The non-streaming path has no overall timeout; it waits for `session` events. Individual SearXNG calls have a 10s timeout (`searxng.ts:41-42`).
- The streaming path has an `AbortController` that closes the stream on client cancel (`search/route.ts:115-137`, `189-191`), but it does not cancel the underlying researcher/LLM work explicitly.
- There is no retry policy, circuit breaker or provider fallback.
- There is no per-request cancellation token passed into `searchSearxng` or `Scraper`.

### 5.4 Headless operation

Can Perplexica operate without its frontend? **Yes, mechanically**: the API routes are server-side Next.js handlers and do not require the React UI. But "headless" does not mean "integration-ready":

- the app still serves the UI and unauthenticated admin routes unless the deployment blocks them;
- `/api/search` still runs the classifier, researcher, widgets and writer; it is not a raw search endpoint;
- the app still initializes SQLite and config files at startup (`src/instrumentation.ts` imports migrations and config);
- sessions are in-process and not durable;
- there is no health endpoint, no auth and no service contract for another backend.

The smallest safe adapter is therefore **one internal route** (or a small companion module) that exposes search and fetch only, with no LLM, no chat persistence and no UI. That is the recommended direction in the integration document.

### 5.5 Is there an official API?

Yes: `docs/API/SEARCH.md` documents `/api/providers` and `/api/search`, including streaming. It is an official **answer API**, not a search-result API. It requires provider IDs from the service's own configuration, which makes it tightly coupled to Perplexica's model registry. It is not suitable as a stable internal contract for ResearchFlow without an adapter.

---

## 6. Security posture relevant to integration

This section records source-level findings. The full threat model and required controls are in `M10-EXTERNAL-RESEARCH-SECURITY.md`.

| Finding | Evidence | Consequence |
|---|---|---|
| No authentication or authorization on API routes | No middleware; handlers do not resolve identity; `src/app/api/chats/route.ts`, `config/route.ts`, `providers/route.ts` | Any network caller can use the service, read data, mutate config and spend LLM quota |
| Config endpoint can return provider secrets | `src/app/api/config/route.ts:11-35` returns `getCurrentConfig()` without stripping `config`; provider config includes `apiKey` in `src/lib/models/providers/openai/index.ts` | Secret disclosure if the service is reachable |
| Provider keys stored in plaintext JSON | `src/lib/config/index.ts:128-133`, `195-220`; no encryption | Filesystem/backup compromise exposes keys |
| Search URL is configurable without validation | `src/lib/config/index.ts:106-114`; `src/lib/searxng.ts:25-27` builds a URL from it | SSRF to internal services if config is mutable |
| Scraper accepts arbitrary URLs | `src/lib/scraper.ts:49-73` `page.goto(url)` | SSRF, private-network access, metadata access, redirect abuse |
| Chromium launched with `--no-sandbox` and `--disable-setuid-sandbox` | `src/lib/scraper.ts:20-26` | Weak process isolation for hostile pages |
| Final image runs as root; SearXNG has `NOPASSWD` sudo | `Dockerfile:64`, `71` | Container compromise has broad privileges |
| SearXNG source cloned from `master` at build time | `Dockerfile:56-57` | Non-reproducible build; unreviewed upstream changes |
| Hardcoded SearXNG secret in shipped settings | `searxng/settings.yml:13`; entrypoint does not set `SEARXNG_SECRET` | Predictable secret unless operator override is applied correctly |
| No rate limiting | No code found | Cost/quota exhaustion and search abuse |
| No health endpoint | Route list; compose has no healthcheck | Cannot distinguish ready from wedged |
| Upload endpoint unauthenticated | `src/app/api/uploads/route.ts:5-28` | Disk exhaustion and parser attack surface |
| In-process sessions | `src/lib/session.ts:5-25` | Multi-replica inconsistency; memory growth under load |
| SQLite single-tenant store | `src/lib/db/index.ts`, `db/schema.ts` | No workspace isolation; not a canonical store |

These findings do not automatically disqualify Perplexica as a **search provider**. They do disqualify it as a directly exposed service or as a system of record. The recommendation is to run it as a non-public, hardened, search-only service.

---

## 7. Licensing, maintenance and dependency risk

### 7.1 License

- Perplexica/Vane: **MIT** (`LICENSE`, `package.json:4`). MIT permits commercial use, modification and distribution with notice.
- SearXNG: **AGPL-3.0** (verified from the `searxng/searxng` GitHub API). The Perplexica Dockerfile embeds SearXNG source and a Python venv in the same image. If the combined image is distributed to customers, AGPL source-offer/source-availability obligations should be reviewed by counsel. Internal self-hosting is a different analysis, but the deployment must still preserve license notices and offer corresponding source for any distributed modified AGPL component.
- Playwright/Chromium, JSDOM, Readability and the model SDKs have their own licenses; a full SBOM/license scan is a prerequisite for M10-B.
- The candidate repository is a fork; it carries the upstream MIT notice. No trademark analysis of the "Perplexica"/"Vane" names was performed.

### 7.2 Maintenance

| Signal | Candidate fork | Upstream Vane |
|---|---|---|
| Stars | 583 | ~38.5k |
| Forks | 64 | ~4.3k |
| Issues | Disabled, 0 open | ~400 open |
| Last code commit | 2026-04-11 | 2026-12-01 |
| Last commit | 2026-09-01 (README) | 2026-12-01 (README/deploy) |
| Releases | No independent release history observed | v1.12.2 (2026-04-10) |
| Bus factor | Effectively upstream | Single primary maintainer plus contributors |

The candidate is not a maintenance channel. If Perplexica is adopted, track `ItzCrazyKns/Vane`, pin a commit and image digest, and keep the patch small. Upstream has a large open-issue backlog and a fast-moving API; contract tests are mandatory.

### 7.3 Dependency and runtime risk

- `package.json` declares `next@^16.0.7` with `react@^18` and `react-dom@^18`. That combination must be verified in a real build; it is unusual for Next 16 and is a compatibility risk.
- Native/native-adjacent dependencies: `better-sqlite3`, `pdf-parse`, `@napi-rs/canvas`, `playwright`, `jsdom`, `officeparser`, `@huggingface/transformers`. They increase image size, build time and CVE surface.
- `yarn.lock` is present (6,264 lines), but no dependency audit script exists. `yarn` was not installed on the inspection host, so `yarn audit` was not run.
- The Dockerfile adds Playwright Chromium at build/runtime and clones SearXNG from `master`; the image is not reproducible unless the SearXNG commit and base image digest are pinned.
- The image runs as root and grants passwordless sudo. This is a container hardening defect, not a research feature.

### 7.4 Data retention, telemetry, outbound leakage

Source inspection found:

- Chat and message content stored in `data/db.sqlite`.
- Uploaded files and extracted content stored under `data/uploads`.
- Provider config and keys in `data/config.json`.
- SearXNG queries sent to multiple upstream search engines; result pages fetched directly from arbitrary URLs.
- A client-side call to `https://free.freeipapi.com/api/json` for approximate location (`src/lib/actions.ts:25`), and weather calls to OpenStreetMap/open-meteo. These are UI features, not research, but they are outbound data flows.
- No analytics/telemetry SDK was found in the inspected source. This is a source-level observation, not a network capture.

The research-relevant leakage is the **query itself** and the **pages fetched**. A query can reveal an unpublished hypothesis, a patient/participant term, a proprietary project name or a security-sensitive topic. External research must be workspace-opt-in and must not send secrets or unnecessary personal data.

---

## 8. What Perplexica can and cannot own

### 8.1 Can own

- Search-provider fan-out (SearXNG).
- Query execution against search engines.
- Result collection and normalization at the provider boundary.
- Page retrieval and text extraction, **if** it is re-hardened (SSRF-safe fetch, size/time limits, no unrestricted browser).
- Provider-specific quirks and engine lists.

### 8.2 Cannot own

- Agent planning, tool selection or multi-step reasoning — Hermes owns this.
- Final answer synthesis — Hermes owns this.
- User identity, workspace authorization or membership.
- Approvals.
- Canonical research data, evidence, citations or audit.
- The LLM provider key or the ResearchFlow LLM Proxy relationship.
- Conversation state shown to the user.
- Library/task/report/finding persistence.
- Time tracking.

### 8.3 The critical mismatch

ResearchFlow needs **evidence-grade retrieval**: a stable source identity, an immutable retrieved snapshot, a content hash, a passage with offsets and a server-validated citation. Perplexica provides **answer-grade retrieval**: snippets or LLM-extracted facts, an ordered source list and a prompt that asks the model to cite. The gap is not a small adapter; it is a different contract. The integration design must add the evidence contract in ResearchFlow and use Perplexica only for the provider/fetch layer.

---

## 9. Conclusions

1. The candidate is Vane/Perplexica 1.12.2 at `348feca`; it is a fork, and its source matches upstream at the inspected point.
2. Perplexica is a full answer engine, not a search API. Its agent, writer, widgets, chat store and uploads duplicate or conflict with ResearchFlow.
3. The unmodified `/api/search` API is not suitable for external evidence collection: it requires LLMs, returns synthesized content, and lacks provenance.
4. The service has severe default security gaps for a shared deployment: no auth, no tenancy, no rate limits, no health, plaintext config, SSRF-prone scraping, root container and unpinned SearXNG.
5. The reusable core is small: SearXNG search and a page-fetch/extract path. Both need hardening and a provenance contract.
6. The recommended path is a minimal customized internal service (search/fetch only), not a fork of the agent/answer engine, and not a direct dependency on the unmodified public API. If the patch cannot stay small, replace it with a ResearchFlow-owned adapter over SearXNG and a hardened fetch layer.
7. No production-readiness claim is made. M10-B must build, harden, test and operate the service before any user-facing external research is enabled.

---

## 10. Source inspection index

The following files were read directly for this assessment. Line references in this document refer to these files at the inspected commits.

### Perplexica / Vane

- `package.json`
- `README.md`
- `LICENSE`
- `Dockerfile`, `Dockerfile.slim`, `docker-compose.yaml`, `entrypoint.sh`
- `searxng/settings.yml`, `searxng/limiter.toml`, `searxng/uwsgi.ini`
- `docs/architecture/README.md`, `docs/architecture/WORKING.md`, `docs/API/SEARCH.md`
- `src/app/api/search/route.ts`
- `src/app/api/chat/route.ts`
- `src/app/api/chats/route.ts`, `src/app/api/chats/[id]/route.ts`
- `src/app/api/config/route.ts`, `src/app/api/config/setup-complete/route.ts`
- `src/app/api/providers/route.ts`, `src/app/api/providers/[id]/route.ts`
- `src/app/api/uploads/route.ts`
- `src/app/api/images/route.ts`, `src/app/api/videos/route.ts`, `src/app/api/discover/route.ts`
- `src/lib/agents/search/api.ts`, `classifier.ts`, `types.ts`
- `src/lib/agents/search/researcher/index.ts`
- `src/lib/agents/search/researcher/actions/registry.ts`, `plan.ts`, `done.ts`, `scrapeURL.ts`
- `src/lib/agents/search/researcher/actions/search/baseSearch.ts`, `webSearch.ts`, `academicSearch.ts`, `socialSearch.ts`
- `src/lib/searxng.ts`, `src/lib/scraper.ts`
- `src/lib/config/index.ts`, `types.ts`, `serverRegistry.ts`
- `src/lib/db/index.ts`, `schema.ts`, `migrate.ts`
- `src/lib/session.ts`
- `src/lib/models/registry.ts`, `base/llm.ts`, `base/embedding.ts`
- `src/lib/models/providers/openai/*`, `ollama/index.ts`
- `src/lib/uploads/manager.ts`, `store.ts`
- `src/lib/prompts/search/writer.ts`, `researcher.ts`, `classifier.ts`
- `src/lib/types.ts`

### ResearchFlow

- `packages/db/prisma/schema.prisma`
- `packages/db/prisma/migrations/20261213010000_m9d_agentic_actions`
- `apps/web/lib/agent/tool-gateway.ts`
- `apps/web/lib/agent/actions/policy.ts`, `approvals.ts`, `artifacts.ts`, `execution.ts`
- `apps/web/lib/agent/tools/registry.ts`, `types.ts`, `evidence-tools.ts`, `evidence-store.ts`, `action-tools.ts`
- `apps/web/lib/agent/context.ts`, `service.ts`, `worker.ts`, `event-bridge.ts`, `answer.ts`, `llm-proxy.ts`
- `apps/web/lib/retrieval.ts`, `retrieval-v2/*`
- `apps/web/lib/qdrant/client.ts`
- `apps/web/lib/embedding/client.ts`
- `apps/web/lib/safe-fetch-url.ts`
- `apps/web/lib/arxiv.ts`, `paper-identity.ts`, `paper-publication.ts`, `library-dedup.ts`
- `apps/web/lib/research-outputs.ts`, `research-tasks.ts`, `activity/service.ts`
- `apps/web/lib/library-access.ts`, `paper-access.ts`
- `apps/web/app/api/internal/agent/tools/[toolName]/route.ts`
- `apps/web/app/api/internal/agent/llm/v1/chat/completions/route.ts`
- `apps/web/app/api/w/[workspaceId]/agent/**`
- `services/hermes-plugin/researchflow_hermes/tools/*`
- `services/embedding-service/**`
- `docker-compose.prod.yml`, `deploy/env/production.env.example`, `deploy/systemd/*`
- `docs/reports/M9-D-FINAL-REPORT.md`
- `docs/architecture/M9-D-ACTION-AUTHORIZATION-MATRIX.md`
- `docs/architecture/M9-D-AGENTIC-WORKFLOWS.md`
- `docs/architecture/M9-D-APPROVAL-INTEGRATION.md`

---

## 11. Limitations of this assessment

1. **No runtime execution.** Perplexica was not built, started or queried. Latency, memory, CPU, actual search quality and provider availability are unmeasured.
2. **No container build.** The Dockerfile was inspected, not built. The Next 16/React 18 combination, Playwright install and SearXNG clone were not validated on this host.
3. **No dependency audit.** `yarn` was not installed; no `yarn audit`, OSV scan or SBOM was produced.
4. **No dynamic security test.** The authentication, SSRF, key-disclosure and prompt-injection findings are source-level findings; no exploit was executed.
5. **No evidence of production use.** The candidate fork has no independent release/operations history. Upstream activity is not a guarantee of stability.
6. **No final product decision on non-paper Library resources.** ResearchFlow's `LibraryResource` is paper-backed (`paperId` required). The assessment identifies this as a gap; it does not decide whether to extend it.
7. **No first-class citation relation.** ResearchFlow stores citation snapshots as JSON on reports/findings. A citation graph remains future work; this assessment does not authorize it.
8. **No live Hermes/Perplexica round trip.** The existing M9-B.6 host gaps still apply (OCI/AppArmor/cgroup/Compose/HTTPS), and no external research tool exists yet.
9. **No legal advice.** The AGPL/MIT analysis is a source/license observation, not counsel review.
10. **The candidate is a fork.** The assessment inspected the candidate and the upstream source; it did not audit every upstream branch, every open issue or every historical release.
