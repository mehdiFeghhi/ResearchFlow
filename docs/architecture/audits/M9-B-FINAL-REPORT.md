# M9-B — Read-Only Research Copilot — Final Report

**Verdict:** `PASS WITH DOCUMENTED LIMITATIONS`
**Date:** 2026-12-12
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m4`
**Baseline:** `main` at `6da6d65cc6f61f045989c6c260cefc992898b074`
**Pinned Hermes:** v1.0.0, commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`

---

## A. Executive summary

M9-B turns the validated Hermes foundation into a Workspace-grounded research
copilot. The Agent now searches readable Papers, retrieves real extracted
evidence through the existing canonical hybrid retrieval pipeline, reads a
passage with bounded context, inspects authorized Topics/Projects/ResearchTasks/
Library resources, and returns answers whose citations are validated against a
run-scoped canonical evidence ledger.

Real Hermes execution, real PostgreSQL, real lexical retrieval and a real
Chromium browser were used. The only provider was a local OpenAI-compatible
HTTP service, not an LLM. The rebuilt image could not be produced in this
environment because PyPI became unreachable mid-milestone; the pinned M9-A.1
image root filesystem was used with the M9-B plugin package layered in by the
validation harness. The M9-B Dockerfile and plugin are committed and are
expected to build normally in CI.

The product contract answered every M9-B acceptance criterion that does not
depend on an external LLM credential or a new OCI image build.

## B. Implemented capabilities

- **Paper discovery:** title/author/DOI/arXiv/source/abstract search over saved,
  readable Papers; metadata; topics; extraction availability.
- **Evidence retrieval:** `research.search_evidence` over `retrieveCanonicalV2`
  with Workspace/Project/Paper scope, paper/page/block filters, lexical and
  dense channels, RRF and canonical PostgreSQL revalidation.
- **Source reading:** `research.read_evidence` by handle or chunk id, plus up to
  two neighbouring chunks, each revalidated for currentness and access.
- **Citation/source inspection:** stable `E<n>` handles, canonical paper/chunk/
  page/section/bbox/char-offset citations, page-level source navigation.
- **Topic/graph exploration:** topic list/detail, hierarchy, `TopicRelation`
  edges, readable related papers.
- **Project/ResearchTask context:** project detail/lead/task counts and bounded
  tasks; task status/priority/assignee/dependencies/deliverables.
- **Library inspection:** authorized resources with scope/state, respecting
  PRIVATE owner-only access.
- **Evidence-grounded answers:** optional strict structured findings,
  limitations, confidence and next steps; server-side citation validation.
- **Research UI:** streaming, conversation resume, inline numbered citations,
  source panel, findings/limitations, evidence-sufficiency badge, citation
  warning, research activity timeline, explicit failure/partial states.
- **Internationalization:** `en` and `zh` catalogs with key/placeholder parity.

## C. Architecture decisions

| Decision | Rationale |
|---|---|
| Reuse `retrieveCanonicalV2` | No second retrieval engine; authorization, currentness, RRF and citations already canonical |
| Add `AgentEvidence` ledger | A citation handle must resolve to a real, run-scoped, revalidated chunk; tool-call previews are not a citation contract |
| Validate citations server-side | Prompt instructions are not a security or integrity boundary |
| Keep identity out of every schema | The Tool Gateway derives user/Workspace/role from the sandbox token and run |
| Structured block optional | Simple questions stay short; complex answers get typed findings/limitations |
| Keep Hermes pinned | No core modification; the plugin is the only integration seam |
| Page-level source link | The existing source route supports `?page=`; no chunk-bbox route exists |

## D. Tool catalog

| Tool | Read-only capability | Bound |
|---|---|---|
| `research.search_papers` | Paper discovery | 10 |
| `research.get_paper` | Metadata/topics/extraction | 24 KiB |
| `research.search_evidence` | Hybrid document evidence | 8/search, 25 s |
| `research.read_evidence` | Passage + bounded context | 2 neighbours |
| `research.list_topics` | Topic list | 100 |
| `research.get_topic` | Topic detail/graph/papers | 30 relations, 20 papers |
| `research.list_projects` | Project list | 25 |
| `research.get_project_context` | Project + tasks | 15 tasks |
| `research.list_research_tasks` | Task list | 25 |
| `research.get_task_context` | Task detail/deliverables | 20 |
| `research.list_library` | Library resources | 25 |
| `research.get_run_context` | Server context | fixed |
| `research.list_allowed_tools` | Catalog | fixed |

No write/delete/execute/shell/browser tool exists. Unknown tools are rejected
before execution.

## E. Security and authorization evidence

| Check | Result |
|---|---|
| Identity fields in any tool input | rejected by strict schema + gateway guard |
| Cross-Workspace paper | `get_paper`/retrieval return uniform not-found |
| Cross-Workspace project/task/topic | uniform not-found |
| PRIVATE Library resource | owner-only; excluded from another user's search/license list |
| Membership revoked | citation rejected and removed from the answer |
| Sandbox token | scoped to one sandbox; cross-token API calls `401` |
| Prompt injection in a document | returned as untrusted data; no tool/identity grant |
| Direct DB/Qdrant/storage access from Hermes | none; only Tool Gateway HTTP |
| Tool-call budget / retrieval budget / evidence budget | enforced and tested |
| Audit | one `AgentToolCall`, evidence ledger, bounded run events, audit event |

## F. Evidence grounding and citation validation

Real run (`cmxjl7cmq000ai0m7net6m9bj`, first E2E question):

- one `research.search_evidence` call, `authorization=ALLOWED`, status
  `SUCCEEDED`;
- one `AgentEvidence` row, handle `E1`, paper
  `Graph Neural Networks for Citation Analysis`, page 1, retrieval `lexical`;
- assistant message persisted `COMPLETE` with one citation;
- `contentJson.structured` findings reference `E1`; `evidenceSufficiency` is
  `limited` (one source);
- final text cites `[E1]`, which the UI renders as a link to
  `/papers/<paperId>?from=agent&page=1`;
- dense channel reported `embeddings-not-configured`; lexical remained
  meaningful, so the answer is honest about degradation.

Validation negatives:

| Scenario | Result |
|---|---|
| Invented handle `E999` | removed from text; recorded as rejected; zero citations |
| Access revoked after retrieval | citation rejected; zero citations |
| Chunk no longer current | citation rejected; zero citations |
| Structured finding with only invalid handle | finding marked `unverified`, no evidence links |
| Malformed structured block | raw answer preserved; validation error recorded |
| No relevant evidence | explicit “No relevant evidence” answer, zero citations |

Multi-source synthesis is supported: two distinct evidence handles produce two
validated citations and `evidenceSufficiency=supported` in the DB suite.

## G. Retrieval integration results

The M9-B DB suite (`agent-research.db.test.ts`, 19/19 passed) used real
PostgreSQL and the real lexical channel over real `DocumentChunk` rows:

- authorized Workspace scope resolved;
- title and JSON-author search;
- current `DocumentVersion`/`ChunkSet`/`ExtractionRun` eligibility;
- lexical candidates + RRF materialization;
- canonical revalidation and live access re-check;
- stale chunk rejected after the active chunk set changed;
- foreign Workspace excluded;
- dense absence reported as a degradation, not a silent failure.

Dense retrieval was not executed because no embedding contract/Qdrant
collection was configured in the disposable environment. The M9-A/M6 retrieval
suites remain the dense evidence; M9-B did not alter that pipeline.

## H. Real Hermes execution results

- Pinned Hermes v1.0.0 ran in two isolated non-root sandboxes (UID 10001,
  `CapEff=0`, `NoNewPrivs=1`, read-only root, separate homes/tokens/ports).
- `hermes plugins doctor` on the actual runtime root filesystem:
  `researchflow_hermes 1.1.0 (standalone)`, **13 tools**, 0 hooks.
- The provider received only Hermes' `tool_search`/`tool_describe`/`tool_call`
  bridge, yet the plugin's real tool name was dispatched and executed through
  the gateway.
- The agent run created one canonical tool call, one evidence row, one
  assistant message with citations, and a terminal `SUCCEEDED` run.
- A follow-up in the same conversation retrieved evidence again (previous
  evidence is not an authorization/reuse grant) and produced a second grounded
  answer.
- A “no evidence” prompt produced an explicit insufficient-evidence answer with
  no citation.

Image note: the committed Dockerfile pins Python 3.14 and `uv sync --frozen` and
builds plugin 1.1.0. This environment's PyPI access failed during the rebuild;
the runtime validation therefore layered the committed plugin onto the pinned
M9-A.1 image (`558618634f…`, digest `sha256:23faa6d…`). This is an environment
limitation, not a product change.

## I. UI and browser E2E results

`apps/web/tests/agent-research.spec.ts` passed **3/3** in Chromium against the
live app, real Hermes sandboxes, real PostgreSQL and real lexical retrieval:

1. login → Agent → new conversation → ask a question → streamed grounded
   answer → inline citation + source panel → open the cited paper at the cited
   page → refresh → persisted answer/citations → follow-up answer;
2. “no evidence” question → explicit insufficient-evidence answer with
   `No sources cited`;
3. User B cannot reach User A's workspace/Agent page (`/no-access`).

The UI test also asserts every rendered citation href is a canonical
`/papers/<id>?from=agent&page=<n>` URL, never a free-form identifier.

## J. Test matrix

| Category | Result |
|---|---|
| Web unit/component/route | 177 files, **1478 passed**, 489 skipped |
| Core | **223 passed** |
| DB package | **110 passed**, 205 skipped (DB-gated) |
| Storage | **2 passed** |
| M9-B DB integration | **19 passed** |
| M9-A + LLM proxy + worker DB | **27 passed** |
| Plugin (host) | 6 passed, 1 skipped (real runtime only) |
| Runtime initializer | **2 passed** |
| Browser E2E (real Hermes) | **3 passed** |
| Hermes plugin doctor (runtime rootfs) | 13 tools, standalone |
| Typecheck/lint (all packages) | passed |
| Next.js production build | passed |
| Prisma validate + fresh migration deploy | passed |
| `git diff --check` | passed |

## K. Real versus mocked

| Area | Real | Mocked/stub |
|---|---|---|
| PostgreSQL | yes | — |
| Retrieval lexical channel | yes | — |
| Retrieval dense channel | not configured | not claimed |
| Hermes runtime | yes, pinned v1.0.0 | — |
| Tool Gateway | yes | — |
| Browser | yes, Chromium | — |
| LLM/provider | no external LLM | real local OpenAI-compatible HTTP provider stub |
| Image rebuild | blocked by PyPI outage | M9-A.1 image + committed plugin overlay |

## L. Remaining limitations

1. **Image rebuild not completed in this environment.** PyPI/uv download failed
   repeatedly; the M9-B plugin was validated on the pinned M9-A.1 image rootfs.
   CI with registry access must build and scan the `rf.2` image.
2. **Real LLM provider still untested.** No credential is available; the local
   HTTP provider exercises the full protocol but not a real model's citation
   behavior. This remains a production gate from M9-A.1.
3. **Dense retrieval not exercised in M9-B.** No embedding contract/Qdrant
   collection was configured; lexical-only runs are honest and degraded.
4. **Claim-level semantic verification is not an NLI oracle.** Citations are
   validated against real evidence; the system does not prove that every
   sentence is entailed by its source. The prompt requires claim-to-source
   discipline and the UI exposes evidence for inspection.
5. **Page-level source navigation only.** The existing route supports `?page=`;
   chunk-bbox highlighting is not implemented.
6. **`en`/`zh` only.** The product has no Persian/RTL locale; the mission's
   Persian wording was interpreted as the existing second locale.
7. **M9-A.1 production gates remain:** OCI start with setuid `newuidmap`,
   egress/seccomp/AppArmor enforcement, and a real-provider smoke test.

## M. Production readiness implications

The M9-B product contract is verified on the validated runtime boundary:
read-only tools, server-controlled authorization, canonical evidence,
citation revalidation, bounded execution, honest degradation and browser UX.
Production rollout of the Agent remains gated by the M9-A.1 infrastructure
items and a real-provider test; M9-B does not weaken those gates.

## N. Git delivery

| Item | SHA |
|---|---|
| Feature branch | `feat/m9b-research-copilot` |
| Feature commit | `6abaecdc0bb88f8b344c2b4b08165046734efe78` |
| Remote feature | `6abaecdc0bb88f8b344c2b4b08165046734efe78` |
| Merge commit (`--no-ff`) | `a13c2a9d9a75dea4cb8794d9cc094a4ebd9a6d06` |
| Post-merge tree equality | `5cee7fcc747b37bdb65a89df8c6dfc63d4c31e4a` (feature = main) |
| Final remote `main` | docs-only metadata commit containing this report; exact SHA in the delivery response |

No force push, reset, clean, broad restore, unsafe stash, `git add .` or
`git add -A` was used. Unrelated worktrees remain untouched.

## O. Recommendation

**M9-B is ready for acceptance with the documented limitations.** Begin M9-C
only after the image rebuild and real-provider gates are scheduled; M9-C must
not treat conversation history or memory as an authorization source, and must
continue to use the same Tool Gateway and evidence ledger.
