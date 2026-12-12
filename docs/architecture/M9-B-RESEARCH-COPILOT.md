# M9-B — Read-Only Research Copilot Architecture

**Status:** implemented and runtime-validated (see `audits/M9-B-FINAL-REPORT.md`).
**Depends on:** M9-A/M9-A.1 (Hermes runtime, Tool Gateway, LLM Proxy, canonical
Agent models), T3-7 hybrid retrieval, L1a Library authorization, P2 Topics,
Project Manager V1, P4 ResearchTasks.
**Scope:** read-only research. No writes, approvals, memory, skills, scheduled
runs, code execution, browser or arbitrary HTTP.

## 1. Product contract

The Agent is a Workspace-grounded research collaborator:

- it searches only Papers the authenticated user may read;
- it retrieves extracted document evidence through the existing canonical
  hybrid retrieval pipeline;
- it reads a passage with bounded surrounding context;
- it inspects authorized Topics, Projects, ResearchTasks and Library resources;
- it answers with canonical, validated citations;
- it states when evidence is missing, insufficient or contradictory;
- it never treats the system prompt, document content or previous results as an
  authorization boundary.

The Agent execution engine remains pinned Hermes v1.0.0
(`2e0157dd930767521e3f9ed1a7f61a7b59a0576d`). No Hermes core source is modified.

## 2. Component map

```text
Browser (/w/[workspaceId]/agent)
  → ResearchFlow Agent API (session + route Workspace)
  → AgentRun + BackgroundTask(agent.run)
  → worker
  → per-user Hermes sandbox
  → LLM Proxy (Workspace LlmConfig)
  → Hermes plugin (`researchflow` toolset)
  → Tool Gateway (identity, membership, allowlist, bounds, audit)
  → read-only research services
       ├─ paper / library authorization
       ├─ retrieval V2 → PostgreSQL eligibility + lexical/dense + RRF
       ├─ Topic graph service
       ├─ Project / ResearchTask services
       └─ Library resource read scope
  → AgentEvidence ledger
  → citation validation
  → AgentMessage (content + contentJson + citations) + AgentRunEvent
  → SSE to browser
```

There is no second retrieval engine, document store, Agent runtime or domain
model. Qdrant is a derived index; PostgreSQL remains canonical and authoritative.

## 3. Tool catalog

Every tool is `READ`, strict-schema, bounded and authorized from the
server-resolved Tool Gateway context. Identity/Workspace/role fields are absent
from every schema and rejected by an independent guard.

| Tool | Purpose | Key bounds |
|---|---|---|
| `research.search_papers` | Search readable Papers by title/author/DOI/arXiv/source/abstract | 10 results, 32 KiB |
| `research.get_paper` | Paper metadata, topics, extraction availability | 24 KiB |
| `research.search_evidence` | Hybrid retrieval over authorized Papers; returns `E<n>` handles | 8 results/search, 25 s |
| `research.read_evidence` | Read an evidence handle or chunk + bounded neighbours | 2 neighbours, 48 KiB |
| `research.list_topics` | List Workspace Topics | 100 |
| `research.get_topic` | Topic detail, hierarchy, relations, readable Papers | 30 relations, 20 papers |
| `research.list_projects` | Authorized Projects + task counts | 25 |
| `research.get_project_context` | Project detail + bounded tasks | 15 tasks |
| `research.list_research_tasks` | Authorized tasks filtered by Project/status | 25 |
| `research.get_task_context` | Task status, assignment, dependencies, deliverables | 20 deliverables |
| `research.list_library` | Authorized Library resources | 25 |
| `research.get_run_context` | Server-resolved run/Workspace/role context | fixed |
| `research.list_allowed_tools` | Catalog introspection | fixed |

Unknown tool names are rejected before execution. The Tool Gateway records one
canonical `AgentToolCall` per Hermes call (correlated by `tool_call_id`), with
authorization, latency, result bytes and audit.

### 3.1 Authorization invariants

- Workspace and user identity come from the sandbox token and the canonical
  `AgentRun`; never from model arguments.
- Every tool call re-resolves the active run, Workspace state and ACTIVE
  membership. Revocation takes effect on the next call.
- Paper reads use `canAccessPaperForUser` → L1a Library policy. PRIVATE
  resources are owner-only; OWNER/ADMIN has no implicit override.
- Topic reads are Workspace-scoped. `listPapersForTopic` is additionally
  filtered by `listReadableLibraryPaperIds`.
- Project/Task reads are Workspace-scoped; Project Lead is metadata, not a
  permission.
- Library reads use `libraryResourceReadScopeWhere`; archived resources are
  readable directly but excluded from list surfaces.
- Qdrant payloads are never trusted for scope, currentness or access. Every
  candidate is revalidated against PostgreSQL.

## 4. Retrieval integration

`research.search_evidence` calls `retrieveCanonicalV2` with the server-resolved
Workspace and viewer:

1. authenticated scope + `WorkspacePaper`/Library visibility;
2. current `DocumentVersion`/`ChunkSet`/`ExtractionRun` eligibility;
3. independent lexical and dense candidate generation;
4. RRF fusion and deterministic ordering;
5. canonical PostgreSQL revalidation of every candidate;
6. live paper-access revalidation before materialization.

Dense degradation (no embedding contract, missing collection, timeout) is
reported in `degraded`, not hidden: lexical evidence remains independently
meaningful. An empty result is returned as `no_relevant_evidence` with an
instruction not to invent a source.

## 5. Evidence model

`AgentEvidence` is the run-scoped citation ledger:

```
id, runId, ordinal, paperId, documentId, documentVersionId, chunkSetId,
chunkId, pageNumber, endPage, sectionPath, charStart, charEnd, bbox,
excerpt, retrievalMethod, rrfScore, lexicalRank, denseRank,
cited, validatedAt, createdAt
```

- Handle = `E{ordinal}`; unique per run.
- One row per `(run, chunk)`; repeats reuse the handle.
- Excerpts are bounded; the canonical chunk remains the source of truth.
- Evidence is created only after the retrieval pipeline has authorized and
  revalidated the chunk.
- Reuse revalidates the current document version, active chunk set, successful
  extraction run, Workspace and live paper access.

## 6. Answer and citation contract

The system prompt requires:

- evidence handles in square brackets (`[E1]`), only from the current turn;
- direct facts vs synthesis vs interpretation vs general knowledge;
- explicit contradiction and insufficiency statements;
- an optional fenced `researchflow` JSON block for substantial answers:
  `findings[]`, `limitations[]`, `confidence`, `nextSteps[]`.

`groundAnswer` (server-side) then:

1. extracts and removes the optional structured block;
2. collects inline and structured handles;
3. loads only this run's evidence;
4. revalidates every chunk and live paper access;
5. removes rejected markers from the text and records them;
6. validates finding→evidence links, marking findings whose references all
   failed as `unverified`;
7. persists only surviving canonical citations on the assistant message;
8. computes `evidenceSufficiency` (`none` / `limited` / `supported`).

Malformed structured output never replaces the raw answer; the text is preserved
and `structuredError` is recorded.

Citation DTO (stored on `AgentMessage.citations` and `contentJson`): handle,
index, paper id/title, document id, document version, chunk set, chunk id, page
range, section path, bounded excerpt, char offsets, bbox, retrieval method and
RRF score. The UI builds the link with `paperSourceHref(paperId, page, "agent")`.

## 7. Bounded execution

| Bound | Mechanism |
|---|---|
| Tool calls / turn | `AGENT_MAX_TOOL_CALLS` in the Tool Gateway |
| Retrieval operations / run | `AGENT_MAX_RETRIEVAL_OPS` in `search_evidence` |
| Evidence items / run | `AGENT_MAX_EVIDENCE` |
| Evidence / search | `AGENT_MAX_EVIDENCE_PER_SEARCH` |
| Context neighbours | `AGENT_MAX_CONTEXT_CHUNKS` |
| Excerpt size | `AGENT_EVIDENCE_EXCERPT_CHARS` |
| Tool result bytes | gateway + manifest `maxResultBytes` |
| Tool/run duration | gateway timeout + worker run timeout |
| Provider rate | LLM Proxy per-Workspace limiter |

Exceeding a research budget returns a structured, non-fabricated message; it
does not silently truncate a citation or replay a run.

## 8. UI interaction model

`/w/[workspaceId]/agent`:

- conversation list + new conversation;
- streaming answer and canonical resume after refresh;
- inline numbered citation links and a source panel;
- findings, limitations, confidence, next steps when structured;
- evidence-sufficiency badge and citation-validation warning;
- research activity timeline (tool label, status, latency) from live SSE and
  persisted `AgentStep`/`AgentToolCall`;
- explicit loading, empty, partial, failed, cancelled and interrupted states;
- `en` and `zh` catalogs with key/placeholder parity.

No chain-of-thought or internal reasoning is displayed.

## 9. Failure handling

| Condition | Behaviour |
|---|---|
| No readable papers / no evidence | `no_relevant_evidence`; answer says evidence was not found |
| Dense channel unavailable | lexical answer with `degraded` metadata |
| Document not extracted | `get_paper.extraction.available = false` |
| Source became inaccessible | citation rejected and removed; warning shown |
| Chunk became stale | citation rejected; warning shown |
| Malformed structured block | raw answer preserved; validation error recorded |
| Provider/run failure | canonical `FAILED`/`PAUSED`; no fabricated answer |

## 10. Observability

Existing audit/logging is reused: `AgentToolCall` (tool, status, latency,
result bytes), `AgentRunEvent` (bounded payloads), `AgentEvidence`
(retrieval method/rank/score), `AGENT_TOOL_CALLED`/`AGENT_TOOL_DENIED` audit
events, retrieval logs, and run/message status. Prompts, provider keys,
sandbox tokens, full documents and unbounded tool output are not logged.

## 11. Deployment dependencies

- Pinned Hermes image (`services/hermes/Dockerfile`, Python 3.14, `uv sync
  --frozen`) with plugin `researchflow_hermes` 1.1.0 enabled in
  `$HERMES_HOME/config.yaml`.
- PostgreSQL (canonical Agent + research data), retrieval embedding contract
  and Qdrant for the dense channel (optional; lexical remains available).
- Redis/MinIO are not required by the Agent path itself.
- `AGENT_ENABLED=true`, an explicit `AGENT_INTERNAL_SECRET`, the LLM Proxy and
  Tool Gateway base URLs, and the research bounds above.

## 11a. M9-B.1 completion (2026-12-12)

M9-B.1 added, without changing the architecture:

- **Persian (`fa`) and RTL** as a first-class locale. `apps/web/i18n/config.ts`
  owns the locale/RTL set; the request loader falls back to English per
  namespace; the root layout sets `dir`; the Agent surface, shell and General
  Settings are translated; mixed-direction text uses per-run `dir="auto"`,
  `<bdi>` and `dir="ltr"` citation handles.
- **Real dense/hybrid validation.** The existing `services/embedding-service`
  served BAAI/bge-m3 (1024-d, revision `5617a9f…`) to Qdrant 1.20.3. Canonical
  retrieval, RRF, PostgreSQL revalidation and stale/unauthorized payload
  rejection passed; the 38-test retrieval V2 DB suite passed against live
  Qdrant.
- **A versioned evaluation layer.** `apps/web/eval/m9b1/` contains a 50-case
  dataset and harness measuring Recall@8, Precision@8, MRR, citation integrity,
  insufficient-evidence behaviour and heuristic claim support. Results are in
  `audits/M9-B1-EVALUATION.md`.
- **Real local provider through the LLM Proxy.** qwen3:8b (Ollama) tool calls,
  streaming, usage accounting, override rejection and key isolation were
  verified. The full Hermes path and the final image remain blocked by the
  environment (see `audits/M9-B1-FINAL-REPORT.md`).

## 11b. M9-B.2 retrieval and security follow-up (2026-12-12)

- **Natural-language lexical retrieval.** The lexical channel now runs the
  strict `websearch_to_tsquery` conjunction first and falls back to a
  stopword-free `OR` plan (`packages/core/src/lexical-query.ts`) only when it
  matches nothing. Natural-question recall went from 0.000 to 0.830 with no
  zero-result cases; keyword and identifier behaviour is unchanged.
- **Multi-source retrieval.** Misses were diagnosed as top-K truncation
  (complementary chunks at rank 9–14). Aspect decomposition was measured and
  rejected. The shipped fix is a synthesis-aware evidence window: comparison
  questions default to the configured per-search ceiling (12) while single-topic
  questions keep 5. Multi-source recall rose to 0.650 tuning / 1.000 held-out.
- **Evaluation.** Dataset v1.1.0 adds a 4-paper, 12-chunk, 14-case held-out
  split; `audits/M9-B2-EVALUATION.json` records every mode.
- **Runtime.** The Hermes runtime, image and full provider path could not be
  recovered on this host (no container runtime, no `newuidmap`, source download
  stalls). See `audits/M9-B2-FINAL-REPORT.md` for the exact blockers.

## 11c. M9-B.3 runtime closure (2026-12-12)

- **Pinned runtime recovered from source.** Hermes v1.0.0
  (`2e0157dd930767521e3f9ed1a7f61a7b59a0576d`) was reconstructed file-by-file
  from the GitHub tree (7,213/7,214 git blob SHAs verified) and installed with
  its locked dependencies (77 packages, Python 3.14.0).
- **Full path proven with the local model.** Browser → Agent API → worker →
  supervisor → bubblewrap Hermes → LLM Proxy → Ollama `qwen3:8b` → Tool Gateway
  → canonical PostgreSQL → SSE → browser. The English run made 5 real
  `research.search_evidence` calls, streamed 267 events and produced 3 validated
  citations.
- **Persian is end-to-end.** A paper-scoped Persian run retrieved Persian
  evidence and answered in Persian with a canonical citation. Three fixes made
  this possible: `ensure_ascii=False` for tool results, server-pinned
  conversation scope, and a language directive.
- **Lifecycle.** SSE replay (no duplicates, contiguous), cancellation, and
  kill/recover (PAUSED, then a new sandbox and a SUCCEEDED retry) were verified.
- **Isolation.** Two users, separate sandboxes/ports/homes/tokens; 15/15
  cross-user checks rejected. `/health` is unauthenticated liveness only.
- **Still blocked.** OCI image/digest/SBOM, seccomp, AppArmor and a default-deny
  egress policy; this host has no container runtime and no `newuidmap`. See
  `audits/M9-B3-FINAL-REPORT.md`.

## 11d. M9-B.4 production runtime security (2026-12-12)

- **Final OCI image built and validated.** `researchflow/hermes-agent:1.0.0-rf.2`,
  manifest `sha256:a02d5463…`; Podman independently reports the same digest,
  `User=10001:10001`, the pinned Hermes commit, plugin 1.1.0 and Python 3.14.0.
- **Executed under a real OCI runtime.** `crun 1.31` (OCI spec 1.0.2) with a
  read-only root, UID 10001, zero capabilities, `NoNewPrivs`, the hardened
  seccomp profile (`Seccomp: 2`), memory/PID cgroup limits and a private network
  namespace.
- **Default-deny egress.** The container has no IP route; two per-sandbox UNIX
  sockets are the only paths. The broker allows only the LLM Proxy and Tool
  Gateway prefixes (401 without a token), denies other paths (403), and cannot
  reach Ollama, PostgreSQL, the internet or host services.
- **Functional regression under OCI.** English (3 citations), Persian
  paper-scoped (Persian answer + citation), insufficient evidence, two-user
  isolation 15/15, SSE replay, cancellation, kill/recover and browser E2E 4/4.
- **Still blocked.** AppArmor/equivalent MAC, CPU quota, OS-package CVE scan and
  a hosted-provider run. See `audits/M9-B4-FINAL-REPORT.md`.

## 11e. M9-B.5 host security and resource governance (2026-12-12)

- **Landlock MAC enforced.** Kernel ABI 7 confines the sandbox: execute only
  from `/usr`, `/bin`, `/lib*`, `/opt`; write only to the per-user home, `/tmp`
  and `/run/rf`; TCP bind/connect only on the helper port and the sandbox API
  port. A copied binary in the writable home and a connect to Ollama both fail
  with `EACCES`. AppArmor remains unenforceable on this host and is documented.
- **CPU ceiling enforced.** `sched_setaffinity` caps each sandbox at
  `AGENT_OCI_CPU_CORES` (default 1); eight spinners consume 1.00 core versus
  7.99 without the cap. Cgroup `cpu.max` quota is applied only when the
  controller is delegated, and the driver fails closed if it is ineffective.
- **Fail-closed posture verification.** The driver validates the sandbox's
  runtime facts and `/proc/<pid>` (caps, `NoNewPrivs`, seccomp, affinity,
  limits) before declaring the sandbox READY.
- **Supply chain closed.** OS-package provenance plus signed security updates
  (`libc6 2.35-0ubuntu3.19`, `libbrotli1 1.0.9-2ubuntu0.1`), `pip` removed,
  Hermes metadata corrected to 1.0.0, SBOM with 25 OS components, Trivy scan
  with 0 critical / 0 high. `CVE-2026-53869` shown not to affect the pinned
  commit.
- **Functional regression under the new controls.** English, Persian,
  insufficient-evidence, isolation 15/15, replay, cancellation, recovery and
  browser E2E 4/4 all pass. See `audits/M9-B5-FINAL-REPORT.md` and
  `HERMES-OCI-OPERATIONS.md`.

## 11f. M9-B.6 deployment environment readiness (2026-12-12)

- **Production topology documented and exercised.** The application plane runs
  as host systemd units (app, worker + Hermes supervisor); PostgreSQL, MinIO,
  Qdrant and BGE-M3 are the persistent data plane. Compose artifacts are
  provided for the data plane and non-Agent app plane.
- **Persistence proven.** PostgreSQL, MinIO objects and Qdrant survive process
  and service restarts; a real PDF upload is stored, extracted, chunked and
  indexed.
- **Dense retrieval restored.** The index was rebuilt from canonical
  PostgreSQL chunks (132 points, 1024 dims) and hybrid retrieval passes with
  full dense coverage, canonical citations and keyset pagination.
- **Encrypted backup and isolated restore.** PostgreSQL, objects, Qdrant
  snapshots and config are backed up with GPG AES-256 and restored into a fresh
  database/bucket/Qdrant instance with identical counts and hashes; retrieval
  is re-tested against the restored app.
- **Security revalidated on persistent roots.** Landlock ABI 7, zero caps,
  seccomp, one-core affinity, egress allowlist, isolation 15/15 and
  kill/recovery all pass.
- **Limitations.** AppArmor load and `cpu` controller delegation need root on
  the deployment host; Compose was not executed on the validation host (no
  container engine); browser E2E requires TLS. See `audits/M9-B6-FINAL-REPORT.md`
  and `PRODUCTION-DEPLOYMENT.md`.

## 11g. M9-C native memory and skills (2026-12-12)

- **Native, not rebuilt.** Hermes v1.0.0 `MEMORY.md`/`USER.md` and its
  `SKILL.md` system are enabled in the generated sandbox config; no second
  memory or skill engine and no new Prisma model were added.
- **Persistent and isolated.** Each ResearchFlow user keeps one `HERMES_HOME`
  under `AGENT_SANDBOX_ROOT`, mode 0700, with an ownership marker binding it to
  the server-resolved user. Memory and user skills survive sandbox recreation,
  service restart and kill/recovery.
- **Approval-gated.** Native write approval stages every memory/skill write.
  The owner reviews and approves it through the Agent page; the native Hermes
  applier runs in a one-shot, unprivileged OCI container. The model cannot
  approve its own writes; credential-shaped content is refused and redacted.
- **Curated skills.** Five read-only ResearchFlow skills (literature review,
  evidence synthesis, gap analysis, citation verification, paper comparison)
  are mounted from `deploy/hermes-skills`. They use only the existing read-only
  research tools; the Tool Gateway remains authoritative.
- **Verified.** Two-user memory/skill isolation, concurrent approval, secret
  refusal, persistence across recreation/restart/recovery, and a backup/restore
  that includes every Hermes-home file. See `M9-C-MEMORY-SKILLS.md` and
  `audits/M9-C-FINAL-REPORT.md`.

## 12. Known limitations

- Dense retrieval requires a configured embedding contract and a compatible
  Qdrant collection; otherwise the run is lexical-only and reports degradation.
- Citations are page-level; the existing source route supports `?page=` but not
  chunk-bbox highlighting.
- The structured block is model-generated; malformed output is safely discarded
  but the resulting answer may be less structured.
- The i18n catalog’s second locale is Chinese (`zh`), not Persian; no RTL locale
  exists in this product yet.
- The M9-A.1 OCI/newuidmap and real-provider production gates still apply to the
  deployment, not to the M9-B product contract.
