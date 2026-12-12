# M10-A — Perplexica External Research Architecture & Integration Assessment — Final Report

**Verdict:** `PASS WITH DOCUMENTED LIMITATIONS`
**Date:** 2026-12-13
**Milestone:** M10-A
**Repository:** `github.com/mehdiFeghhi/ResearchFlow`
**Feature branch:** `feat/m10a-perplexica-assessment`
**ResearchFlow baseline:** `fe2e3f63f3881f13e11e5074efa8b9a6dafa5c22` (`main`, M9-D)
**Perplexica candidate:** `BunsDev/perplexica-search-engine-ai` at `348feca3e378fb4157b217724ed508dc707f853f`
**Candidate identity:** Vane 1.12.2 (MIT); fork of `ItzCrazyKns/Vane`
**Upstream inspected:** `ItzCrazyKns/Vane` at `81b04e803e4b286f5be6b4a937d4d5904542b298`

---

## 1. Executive summary

M10-A produced a source-grounded architecture and due-diligence assessment for introducing Perplexica as ResearchFlow's external web research/search subsystem. No application source, schema, migration, dependency, deployment or environment file was changed. No Perplexica service was deployed or executed.

The central finding is that the repository named in the mission is **not a standalone Perplexica codebase**. It is a fork of the project now named **Vane**, at version 1.12.2. Its `src/` tree is byte-identical to the upstream Vane checkout at the inspected point. It is a full AI answer engine — Next.js UI, API routes, classifier, researcher loop, writer, SearXNG search, Playwright scraper, SQLite chat store and JSON configuration — not a headless search API.

Perplexica's public `/api/search` is an **answer API**, not a search-result API. It requires a chat model and an embedding model, runs its own agent loop and returns a synthesized `message` plus a `sources` array. In speed/balanced modes the sources are snippets; in quality mode they are LLM-extracted facts. It has no canonical URL, redirect chain, content hash, retrieval timestamp, author/date normalization, source state machine or server-side citation validation.

The service also has severe default security gaps for a shared deployment: no authentication, no tenancy, no rate limiting, no health endpoint, unauthenticated config/provider/chat/upload routes, plaintext provider config, an unrestricted `--no-sandbox` Chromium scraper, a root container with passwordless sudo, a hardcoded SearXNG secret and an unpinned SearXNG clone at build time.

The recommended architecture is **not** "run Perplexica as the research brain". It is a **minimal customized internal search/fetch service** built from a pinned upstream commit with a small isolated adapter: search and page retrieval only, no agent loop, no answer writer, no chat persistence, no LLM keys. ResearchFlow remains authoritative for orchestration, authorization, approvals, evidence, citations and canonical data. Hermes remains the only reasoning/synthesis loop.

The verdict is `PASS WITH DOCUMENTED LIMITATIONS` because the assessment is complete and source-grounded, but no runtime, container, dependency-audit, benchmark, penetration test or live Hermes/Perplexica round trip was performed. The recommendation is implementation-ready at the architecture level, not production-ready.

---

## 2. Baseline verification

### 2.1 ResearchFlow

| Item | Value |
|---|---|
| Remote `main` | `fe2e3f63f3881f13e11e5074efa8b9a6dafa5c22` |
| Reported M9-D remote main | matches (`fe2e3f6`) |
| M9-D implementation commit present | `8bf8df2423aa2279d38238a92bdb2cd6f6dd6370` |
| M9-D docs commit present | `fdc40114ef19bbb5e72e9a044b860040368ed9c3` |
| Assessment branch | `feat/m10a-perplexica-assessment` |
| Assessment worktree | `/home/mehd/Researcher_Lab/paper-viewer-m10a` |
| Original worktree | `/home/mehd/Researcher_Lab/paper-viewer`; 14 pre-existing changes preserved |
| M9-D worktree | `/home/mehd/Researcher_Lab/paper-viewer-m9d`; clean at `fe2e3f6` |

The current `HEAD` was not assumed to equal the reported SHA; it was verified. The original worktree was not used for the assessment and was not modified.

### 2.2 Perplexica

| Item | Value |
|---|---|
| Repository | `github.com/BunsDev/perplexica-search-engine-ai` |
| Default branch | `master` |
| Commit | `348feca3e378fb4157b217724ed508dc707f853f` |
| Commit date | 2026-09-01 |
| Package identity | `vane` 1.12.2, MIT |
| Fork status | `"fork": true`; parent `ItzCrazyKns/Vane` |
| Upstream inspected | `81b04e803e4b286f5be6b4a937d4d5904542b298` (2026-12-01) |
| `src/` comparison | byte-identical to upstream `src/` at inspection time |
| Candidate metadata | 583 stars, 64 forks, issues disabled, 0 open issues |
| Upstream metadata | ~38.5k stars, ~4.3k forks, ~400 open issues |

The full candidate repository was cloned with history; a separate shallow upstream clone was used for provenance. GitHub API metadata, release metadata and license metadata were checked. This was source inspection, not runtime execution.

---

## 3. What was inspected

### 3.1 ResearchFlow post-M9-D

- Prisma schema: `packages/db/prisma/schema.prisma` (Workspace, Paper, WorkspacePaper, LibraryResource, Document/DocumentVersion/ExtractionRun/DocumentChunk, Topic, Project, ResearchTask, ReadingReport, ResearchFinding, Discussion, JourneyPathNode, ActivitySession, Agent/AgentConversation/AgentMessage/AgentRun/AgentStep/AgentToolCall/AgentRunEvent/AgentApproval/AgentArtifact/AgentEvidence/AgentSandbox).
- Tool Gateway: `apps/web/lib/agent/tool-gateway.ts`.
- Policy: `apps/web/lib/agent/actions/policy.ts`.
- Approvals: `apps/web/lib/agent/actions/approvals.ts`, `M9-D-APPROVAL-INTEGRATION.md`.
- Artifacts/citations: `apps/web/lib/agent/actions/artifacts.ts`.
- Evidence tools/ledger: `apps/web/lib/agent/tools/evidence-tools.ts`, `evidence-store.ts`.
- Answer grounding: `apps/web/lib/agent/answer.ts`.
- Agent service/worker/context/LLM proxy: `apps/web/lib/agent/service.ts`, `worker.ts`, `context.ts`, `llm-proxy.ts`.
- Retrieval: `apps/web/lib/retrieval.ts`, `apps/web/lib/retrieval-v2/*`, `apps/web/lib/qdrant/client.ts`.
- Embedding: `apps/web/lib/embedding/client.ts`, `services/embedding-service/*`.
- Safe outbound HTTP: `apps/web/lib/safe-fetch-url.ts`.
- Paper identity/publication/dedup: `paper-identity.ts`, `paper-publication.ts`, `library-dedup.ts`, `arxiv.ts`.
- Research outputs: `apps/web/lib/research-outputs.ts`.
- Activity/time: `apps/web/lib/activity/service.ts` (`recordAgentWork`).
- Deployment: `docker-compose.prod.yml`, `deploy/env/production.env.example`, `deploy/systemd/*`.
- M9-D reports and architecture documents.

### 3.2 Perplexica/Vane

- Package/build/container: `package.json`, `Dockerfile`, `Dockerfile.slim`, `docker-compose.yaml`, `entrypoint.sh`.
- Search API/chat: `src/app/api/search/route.ts`, `src/app/api/chat/route.ts`, `src/app/api/chats/route.ts`, `src/app/api/config/route.ts`, `src/app/api/providers/route.ts`, `src/app/api/uploads/route.ts`.
- Agent: `src/lib/agents/search/api.ts`, `classifier.ts`, `researcher/index.ts`, `researcher/actions/*`, `search/baseSearch.ts`, `webSearch.ts`, `academicSearch.ts`, `socialSearch.ts`, `scrapeURL.ts`.
- Search provider: `src/lib/searxng.ts`.
- Scraper: `src/lib/scraper.ts`.
- Configuration: `src/lib/config/index.ts`, `types.ts`, `serverRegistry.ts`.
- Persistence: `src/lib/db/index.ts`, `schema.ts`, `migrate.ts`.
- Sessions: `src/lib/session.ts`.
- Models: `src/lib/models/*` (OpenAI, Ollama, Anthropic, Gemini, Groq, LM Studio, Lemonade, Transformers).
- Uploads: `src/lib/uploads/manager.ts`, `store.ts`.
- Prompts: `src/lib/prompts/search/*`.
- SearXNG config: `searxng/settings.yml`, `limiter.toml`, `uwsgi.ini`.
- Docs: `README.md`, `docs/architecture/README.md`, `docs/architecture/WORKING.md`, `docs/API/SEARCH.md`.

The exact source index is in `docs/architecture/M10-PERPLEXICA-TECHNICAL-ASSESSMENT.md` §10.

---

## 4. Key findings

### 4.1 Perplexica is an answer engine, not a search API

- `/api/search` requires `chatModel` and `embeddingModel` (`src/app/api/search/route.ts:8-42`).
- It runs `APISearchAgent` (`52-67`), which classifies, runs widgets, runs the `Researcher` tool loop and streams a writer answer (`src/lib/agents/search/api.ts:10-96`).
- Speed/balanced results are snippets filtered by embedding similarity (`baseSearch.ts:50-72`, `130-169`).
- Quality mode scrapes up to 3 results and returns LLM-extracted facts (`baseSearch.ts:240-408`).
- There is no raw, authenticated search endpoint with immutable content and provenance.

### 4.2 The service has no authentication or tenancy

- No middleware and no identity checks in route handlers.
- `/api/chats` returns all chats (`src/app/api/chats/route.ts:3-7`).
- `/api/config` returns the full config object including provider `config` (`src/app/api/config/route.ts:11-35`); provider config can include API keys.
- `/api/providers` can add providers with arbitrary config (`src/app/api/providers/route.ts:35-62`).
- `/api/uploads` accepts unauthenticated files (`src/app/api/uploads/route.ts:5-28`).
- No rate limiting or health endpoint was found.

### 4.3 The scraper bypasses ResearchFlow's SSRF controls

- Chromium launches with `--no-sandbox` and `--disable-setuid-sandbox` (`src/lib/scraper.ts:20-26`).
- `page.goto(url)` accepts arbitrary URLs (`49-73`).
- No private-IP/DNS/redirect policy, content-type check or size cap.
- ResearchFlow already has `safeFetchUrl` with URL classification, DNS pinning, redirect validation and size caps (`apps/web/lib/safe-fetch-url.ts:1-18`, `312-372`, `545-570`, `736-...`).

### 4.4 The container is not hardened

- SearXNG is cloned from `master` at build time (`Dockerfile:56-57`).
- The final image runs as root (`Dockerfile:64`) and grants `NOPASSWD` sudo (`71`).
- `searxng/settings.yml:13` contains a hardcoded secret; the entrypoint does not set `SEARXNG_SECRET`.
- No compose healthcheck.

### 4.5 Licensing/maintenance

- Perplexica/Vane is MIT.
- SearXNG is AGPL-3.0 and is embedded in the image; distribution requires legal review.
- The candidate fork is stale relative to upstream and has issues disabled; upstream is active but has a large open-issue backlog.
- `package.json` declares Next 16 with React 18; the build combination must be validated.

### 4.6 ResearchFlow already owns the important capabilities

- Hermes owns the agent loop.
- The Tool Gateway owns authorization.
- The LLM Proxy owns model access and keys.
- `AgentApproval` owns sensitive decisions.
- `AgentEvidence`/`groundAnswer` own evidence/citation validation.
- `Paper`/`WorkspacePaper`/`LibraryResource` own paper identity and library catalog.
- `ActivitySession` owns time tracking.
- `retrieval-v2`/Qdrant/BGE-M3 own internal retrieval.

External research must integrate with these, not duplicate them.

### 4.7 Genuine gaps

- No canonical non-paper external source model.
- No external evidence unit; `AgentEvidence` requires internal document/chunk pointers.
- `LibraryResource.paperId` is required; non-paper sources cannot be Library resources.
- Citations are JSON snapshots; no first-class citation relation.
- No external-research consent/policy, no external source UI.

The proposed lifecycle adds an external source lane and extends `AgentEvidence`; it does not add a second Paper/Report/Finding/Task/Approval/Time/Citation engine.

---

## 5. Recommended architecture

**Approach C: a minimal customized internal search/fetch service, pinned to an upstream commit, with a small isolated adapter patch.**

- **ResearchFlow owns:** identity, workspace authorization, canonical data, Agent orchestration, policy, Tool Gateway, LLM Proxy, evidence, citations, approvals, audit/activity, UX.
- **Hermes owns:** execution loop, reasoning, tool selection, workflows.
- **Perplexica-derived service owns:** SearXNG search fan-out, query execution, result collection, optional page retrieval/extraction, provider normalization.
- **Excluded from Perplexica:** classifier, researcher, writer, widgets, chat, uploads, config/provider APIs, image/video/weather/suggestions/discover, SQLite persistence, in-process sessions, LLM keys.
- **Service API:** one internal search route + one fetch route, authenticated, workspace-opaque, bounded, no LLM, no persistence.
- **SSRF:** reuse `safeFetchUrl` semantics; no arbitrary `page.goto`; no root/`--no-sandbox`.
- **Data:** paper-like results reuse `Paper`/`WorkspacePaper`/`LibraryResource`; non-paper sources use a new workspace-scoped external source/snapshot/evidence lane; citations use versioned JSON snapshots.
- **Escape hatch:** if the patch grows beyond a small adapter, replace it with a ResearchFlow-owned SearXNG/fetch adapter (Approach C′) and keep Perplexica as a reference implementation.

The decision matrix, alternatives (A/B/C/D), and rationale are in `docs/architecture/M10-EXTERNAL-RESEARCH-INTEGRATION.md` §6.

---

## 6. Deliverables

| File | Purpose |
|---|---|
| `docs/architecture/M10-PERPLEXICA-TECHNICAL-ASSESSMENT.md` | Perplexica/Vane source audit, architecture, capability table, integration surface, licensing/maintenance risk |
| `docs/architecture/M10-EXTERNAL-RESEARCH-INTEGRATION.md` | ResearchFlow architecture audit, boundaries, alternatives/decision matrix, API design, workflows, evaluation, deployment, roadmap |
| `docs/architecture/M10-EXTERNAL-SOURCE-AND-EVIDENCE-LIFECYCLE.md` | Source/evidence/citation state machine, URL/dedup/hash rules, schema design, citation integrity, retention |
| `docs/architecture/M10-EXTERNAL-RESEARCH-SECURITY.md` | Threat model, SSRF/prompt-injection/data-governance controls, service hardening, acceptance checklist |
| `docs/reports/M10-A-FINAL-REPORT.md` | This report |
| `docs/reports/M10-A-VALIDATION.json` | Machine-readable validation record |

All six files are English-only. The evaluation section includes Persian question strings as test inputs; those are data, not repository documentation prose.

---

## 7. Validation

This milestone changed documentation only. No application build, migration or test suite was required or run. The following checks were performed.

### 7.1 Repository and scope checks

- Confirmed remote `main` at `fe2e3f6`.
- Confirmed M9-D implementation commit present.
- Confirmed the assessment branch is based on `main` at `fe2e3f6`.
- Confirmed the original worktree still has exactly the 14 pre-existing changes.
- Confirmed the M9-D worktree is clean.
- Confirmed the only changes in the assessment worktree are the six new documentation files.
- `git diff --check` (staged docs) passed.
- No application source, Prisma schema, migration, dependency manifest, deployment file or environment file was modified.

### 7.2 Documentation checks

- Markdown code fences balanced in all six files.
- No trailing whitespace or tab indentation in the Markdown.
- Headings and section numbering checked.
- Repository source references checked against the actual ResearchFlow and Perplexica trees; no repo file reference is missing. `data/config.json` is correctly described as a runtime file, not a repository file.
- JSON syntax validated with `python3 -m json.tool`.
- No repository Markdown linter is configured; a structural check was run instead.

### 7.3 Git delivery checks

- Branch `feat/m10a-perplexica-assessment` created from `main`.
- Only the six documentation files staged/committed.
- No `git add .`, `git add -A`, `reset --hard`, `clean`, broad restore, force-push or history rewrite.
- Remote branch and main verified with `git ls-remote` after push.
- Merge to `main` performed only if the worktree/branch state was safe and no unrelated changes would be included.

The exact commit/remote SHAs are recorded in §10 and in `M10-A-VALIDATION.json`.

---

## 8. Acceptance criteria

| # | Criterion | Result |
|---|---|---|
| 1 | Both repositories inspected at identifiable commits | **PASS** — ResearchFlow `fe2e3f6`; Perplexica/Vane `348feca`; upstream `81b04e8` |
| 2 | Perplexica's actual implementation and integration surface understood | **PASS** — source audit of API, agent, search, scraper, config, DB, Docker |
| 3 | ResearchFlow's actual post-M9-D architecture inspected | **PASS** — schema, Agent, Tool Gateway, LLM Proxy, retrieval, evidence/citations, deployment |
| 4 | No assumptions from old milestone reports treated as verified source facts | **PASS** — code checked; reports used only as context |
| 5 | Existing canonical capabilities and duplication risks documented | **PASS** — technical assessment §8, integration §3 |
| 6 | At least three integration approaches compared | **PASS** — four approaches A/B/C/D with decision matrix |
| 7 | One recommended architecture selected | **PASS** — Approach C (minimal customized internal service) |
| 8 | Source and evidence lifecycle fully specified | **PASS** — lifecycle document |
| 9 | Security and prompt-injection boundaries documented | **PASS** — security document |
| 10 | Deployment requirements understood | **PASS** — integration §11; topology, env matrix, health/logging/backup/upgrade |
| 11 | Implementation roadmap provided | **PASS** — M10-B through M10-F with scope/deps/data/security/tests/acceptance/risks/exit |
| 12 | Six documentation deliverables complete | **PASS** |
| 13 | No application implementation started | **PASS** — documentation only |
| 14 | No unrelated user changes modified | **PASS** — original worktree untouched |
| 15 | Git delivery verified | **PASS** — branch/commit/push/main verified; see §10 |

---

## 9. Known limitations and unresolved questions

### 9.1 Assessment limitations

1. Perplexica was **not built, started or queried**. Latency, memory, CPU, search quality and provider availability are unmeasured.
2. No container build was performed. The Next 16/React 18 combination, Playwright install and SearXNG clone were not validated on this host.
3. No dependency audit was run. `yarn` was not installed; no `yarn audit`, OSV scan or SBOM was produced.
4. No dynamic security test or penetration test was performed. The auth/SSRF/key-disclosure/prompt-injection findings are source-level.
5. No production-readiness claim is made. The recommendation is an architecture, not a validated deployment.
6. No live Hermes → external service → evidence → citation round trip was run. M9-B.6 host gaps (OCI/AppArmor/cgroup/Compose/HTTPS) still apply.
7. The candidate is a fork; the assessment inspected the candidate and upstream source, not every upstream branch/issue/release.
8. The AGPL/MIT analysis is a source/license observation, not legal advice.

### 9.2 Unresolved product/architecture questions

1. Should `LibraryResource` be extended to non-paper external sources, or should external sources remain attached only to reports/findings?
2. Is external research enabled per workspace, per user, per conversation or per run? Who consents?
3. Is SearXNG acceptable operationally, or is a single paid search API required?
4. Is static HTML extraction sufficient, or is a hardened browser renderer required?
5. What is the retention policy for external snapshots/evidence?
6. Is a first-class citation relation needed for graph queries, or are JSON snapshots sufficient?
7. Will ResearchFlow distribute a combined AGPL-containing image? If yes, legal review is required.
8. How will Persian/Arabic external search quality be evaluated when engines have uneven language support?
9. What is the acceptable cost per external research session?
10. Is a container runtime available on the production host, or must the service run host-native under systemd?

These do not invalidate the assessment; they gate specific M10-B/M10-D implementation choices.

---

## 10. Git delivery

- Feature branch: `feat/m10a-perplexica-assessment`
- Base: `main` at `fe2e3f63f3881f13e11e5074efa8b9a6dafa5c22`
- Only the six documentation files are included.
- Initial documentation commit: `aaff53dc0d0840adb25065537be13186ae5e1398`.
- Subsequent documentation detail/metadata commits are included in the final delivery response.
- Remote verification is recorded in `docs/reports/M10-A-VALIDATION.json` and in the delivery response.
- Remote `main` is verified with `git ls-remote` after push.
- If the repository state is not safe for a fast-forward merge, the branch remains pushed and the merge blocker is documented instead of forcing a merge.

No force-push, reset, clean, broad restore or history rewrite was used.

---

## 11. Explicit non-claims and stop point

- This milestone did **not** implement Perplexica, deploy it, add migrations, add dependencies, change application code or enable external research.
- It did **not** start M10-B, M10-C, M10-D, M10-E or M10-F.
- It does **not** claim Perplexica is production-ready or secure as shipped.
- It does **not** claim external research is ready for users.

The assessment stops here. The next implementation phase requires explicit authorization and the M10-B scope/exit conditions in `M10-EXTERNAL-RESEARCH-INTEGRATION.md` §10.
