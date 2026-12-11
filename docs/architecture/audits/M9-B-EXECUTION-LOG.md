# M9-B — Read-Only Research Copilot — Execution Log

**Status:** in progress.
**Date:** 2026-12-12.
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m4`.
**Baseline:** `main` at `6da6d65cc6f61f045989c6c260cefc992898b074` (M9-A.1 delivery).
**Scope:** M9-B only. M9-C/D, M10, External Research not started.

---

## 0. Safety baseline

| Item | Observed |
|---|---|
| Branch before work | `main` |
| HEAD before work | `6da6d65cc6f61f045989c6c260cefc992898b074` |
| Upstream | `origin/main`, in sync |
| Working tree | clean |
| Feature branch | `feat/m9b-research-copilot` |
| Unrelated worktrees | `paper-viewer` and M5–M8 worktrees preserved |

No reset, clean, broad restore, unsafe stash, force push, `git add .` or
`git add -A` was used.

## 1. Phase 0 — architecture audit

Inspected the merged M9-A/M9-A.1 foundation, retrieval V2, Library/Paper
authorization, Topics/graph, Projects, ResearchTasks, citation/source links,
i18n and the Hermes plugin.

Key findings:

- `retrieveCanonicalV2` already provides authenticated scope, PostgreSQL
  eligibility, lexical + dense channels, RRF fusion, canonical revalidation and
  typed citations. It is the correct evidence source; no second engine.
- Paper visibility is `canAccessPaperForUser` + the Library L1a resolver.
  PRIVATE resources are owner-only; Qdrant is never an authorization source.
- Topics are Workspace-scoped; `TopicRelation` is the existing graph edge.
  `listPapersForTopic` is not itself paper-authorized, so the tool filters it
  through `listReadableLibraryPaperIds`.
- Project access is Workspace membership (no `ProjectMember`); Project Lead is
  metadata, not a permission.
- ResearchTasks are readable by any active Workspace member.
- The existing paper route accepts `?page=` and `paperSourceHref` builds the
  canonical source link. No chunk highlight route exists; page-level navigation
  is the supported contract.
- The i18n catalog supports `en`/`zh`, not `fa`; the mission's Persian wording
  is treated as "the second locale". Adding a new locale is a platform-wide
  change and was not attempted.

## 2. Phase 1–2 — tool catalog

Added a typed, read-only catalog under `apps/web/lib/agent/tools/`:

- `types.ts` — execution context and manifest.
- `authorization.ts` — readable paper search/metadata.
- `evidence-store.ts` — canonical chunk revalidation + evidence ledger.
- `evidence-tools.ts` — `search_evidence`, `read_evidence`.
- `paper-tools.ts` — `search_papers`, `get_paper`.
- `context-tools.ts` — topics, projects, tasks, library.
- `registry.ts` — catalog assembly + run context/list tools.

All tools are `READ`, strict-schema, bounded, timed out and authorized from the
Tool Gateway context. Identity/Workspace fields are rejected by strict schemas
and by the existing `assertNoIdentityFields` guard.

## 3. Phase 3 — evidence grounding

- New `AgentEvidence` model + migration `20261211214030_m9b_agent_evidence`.
  It stores canonical pointers, a bounded excerpt and retrieval metadata, with
  one row per `(run, chunk)` and a stable `E<n>` handle.
- `answer.ts` parses an optional strict `researchflow` JSON block and inline
  `[E<n>]` handles, revalidates each handle (current chunk pointers + live
  Paper access), drops invalid handles and persists only validated citations.
- `persistAssistantMessage` now stores citations and structured content on the
  canonical assistant message.
- The worker grounds every non-empty final answer before persistence.

## 4. Phase 4 — orchestration and bounds

- The system prompt now defines the research workflow, citation rules,
  fact/synthesis/interpretation distinction and the optional structured block.
- New configuration bounds: `AGENT_MAX_EVIDENCE`,
  `AGENT_MAX_EVIDENCE_PER_SEARCH`, `AGENT_MAX_CONTEXT_CHUNKS`,
  `AGENT_EVIDENCE_EXCERPT_CHARS`, `AGENT_MAX_RETRIEVAL_OPS`.
- The evidence budget and retrieval-operation budget are enforced in the tool
  handler; the existing gateway still enforces tool-call count, timeout and
  result bytes.

## 5. Phase 7 — UI

- Assistant messages render inline numbered citations linked to
  `/papers/{paperId}?from=agent&page={page}`.
- Added a source panel with canonical title/page/section/excerpt.
- Added findings, limitations, confidence and next-step sections when the
  structured block is valid.
- Added an explicit evidence-sufficiency badge and a citation-validation
  warning.
- Added a live/persisted research activity timeline (tool calls, status,
  latency) without exposing reasoning.
- Errors, partial answers and failed messages remain visible.

## 6. Tests added

- `tools/registry.test.ts` — schema/identity/bounds/read-only invariants.
- `answer.test.ts` — structured block and handle parsing.
- `agent-research.db.test.ts` — real PostgreSQL + real lexical retrieval:
  paper search, author search, evidence retrieval, context read, prompt
  injection containment, citation grounding, invalid/stale citation rejection,
  access-revocation rejection, structured validation, evidence budget,
  retrieval-operation budget, topic/project/task/library authorization.
- Plugin tests updated for all 13 tools and identity-field rejection.

## 7. Live runtime validation

### 7.1 Runtime artifact

The committed Dockerfile builds Python 3.14 + `uv sync --frozen` + plugin
1.1.0. The rebuild in this environment was blocked by a PyPI/PyPI-file outage
(`uv==0.13.14` download stalled; retries exhausted). The validation therefore
used the pinned M9-A.1 image root filesystem:

- Image ID `558618634f77f4a731352966827ff8b10792daa8899c1def5d8b7d46158cc8bd`
- Digest `sha256:23faa6d72152659bfbd9813881ed89f51350b73497e387f093ce21a8a9164b45`
- The harness layered the committed `researchflow_hermes` 1.1.0 package into
  `/opt/researchflow/hermes-plugin` and the Hermes venv before boot.

`hermes plugins doctor` against that root filesystem reported
`researchflow_hermes 1.1.0 (standalone)`, **13 tools**, 0 hooks.

### 7.2 Real Hermes run (API)

Prompt: “What do the papers say about citation graph neural networks?”

- Hermes run `run_a8b300a1516642ecb3a99ab348f6a7ea` → `SUCCEEDED`.
- One `AgentToolCall`: `research.search_evidence`, `ALLOWED`, `SUCCEEDED`,
  `hermesToolCallId=call_m9b_1`, 1,017 result bytes.
- One `AgentEvidence`: `E1`, page 1, method `lexical`; dense reported
  `embeddings-not-configured`.
- Assistant message `COMPLETE`, 198 chars, one canonical citation; structured
  finding references `E1`; `evidenceSufficiency=limited`.

### 7.3 Browser E2E

`apps/web/tests/agent-research.spec.ts` → **3/3 passed** in Chromium:

1. grounded answer, inline citation, source panel, source navigation,
   refresh/persistence, follow-up;
2. insufficient-evidence answer with no citation;
3. cross-user `/no-access`.

Latest E2E research runs: `cmxjl7cmq000ai0m7net6m9bj` (question),
`cmxjl7nrf000ni0m7puds2m33` (follow-up), `cmxjl7sil0011i0m7r3x8hq8b`
(insufficient evidence). Each research run has exactly one tool call and one
evidence row; the follow-up re-retrieved rather than reusing prior evidence.

### 7.4 Final regression

| Suite | Result |
|---|---|
| Web | 177 files, 1478 passed, 489 skipped |
| Core / DB / Storage | 223 / 110 / 2 passed |
| M9-B DB | 19/19 |
| M9-A DB + LLM + worker | 27/27 |
| Plugin host | 6 passed, 1 skipped |
| Runtime init | 2/2 |
| Browser E2E | 3/3 |
| Typecheck/lint | passed |
| Production build | passed |
| Prisma validate + fresh migrate | passed |
| `git diff --check` | passed |

## 8. Git delivery

| Item | SHA |
|---|---|
| Feature branch | `feat/m9b-research-copilot` |
| Feature commit | `6abaecdc0bb88f8b344c2b4b08165046734efe78` |
| Remote feature | `6abaecdc0bb88f8b344c2b4b08165046734efe78` |
| Merge commit (`--no-ff`) | `a13c2a9d9a75dea4cb8794d9cc094a4ebd9a6d06` |
| Post-merge tree equality | `5cee7fcc747b37bdb65a89df8c6dfc63d4c31e4a` (feature = main) |
| Final remote `main` | docs-only metadata commit; exact SHA reported in the delivery response |

No force push, reset, clean, broad restore, unsafe stash, `git add .` or
`git add -A` was used.
