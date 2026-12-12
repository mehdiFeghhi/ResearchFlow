# M9-B.1 — Research Copilot Completion & Validation — Execution Log

**Status:** complete with documented external blockers.
**Date:** 2026-12-12.
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m4`.
**Baseline:** `main` at `4b8bf3bf93fb55fc35b5beebaa6aa558afc780fc` (M9-B delivery).
**Feature branch:** `feat/m9b1-copilot-completion`.
**Scope:** M9-B.1 only. M9-C/C2/D/M10/External Research were not started.

---

## 0. Safety baseline

| Item | Observed |
|---|---|
| Branch before work | `main` |
| HEAD before work | `4b8bf3bf93fb55fc35b5beebaa6aa558afc780fc` |
| Upstream | `origin/main` at the same SHA |
| Working tree | clean |
| Existing worktrees | `paper-viewer` (`ff0436b`, 14 unrelated changes) and M5–M8 worktrees preserved |
| Feature branch | `feat/m9b1-copilot-completion` |

No reset, clean, broad restore, unsafe stash, force push, `git add .` or
`git add -A` was used. Files were staged individually.

## 1. Phase 0 — audit

- i18n had `zh` and `en` only (`apps/web/i18n/request.ts`); the root layout did
  not set `dir`.
- The Agent UI used a few physical-direction utilities (`text-left`, `ml-1`,
  `pl-4`) and rendered message text without bidi isolation.
- The repository already contains the official M5 embedding service
  (`services/embedding-service`) and a complete local `BAAI/bge-m3` model at
  `/home/mehd/models/bge-m3`. A Python 3.12 environment with torch 2.9 + CUDA
  and sentence-transformers 5.1 already existed (`/home/mehd/open-webui/.venv`).
- No Qdrant binary or container image was installed. Qdrant 1.20.3 was
  downloaded and run as the pinned/tested version.
- No hosted LLM credential existed in the repository or database. Ollama
  `qwen3:8b` was available locally and supports OpenAI-compatible tool calls.
- The Hermes image build toolchain (podman/bwrap rootfs, pinned image store)
  lived in ephemeral `/tmp/opencode` and was lost when the host restarted during
  the milestone (see §4).

## 2. Workstream A — Persian and RTL

Implemented:

- `apps/web/i18n/config.ts`: shared `zh|en|fa` locale list, RTL set, `fa-IR`
  acceptance mapping, client-safe helpers.
- `apps/web/i18n/request.ts`: Persian loader plus an English deep fallback per
  namespace, so a partial locale never renders a raw message key. English and
  Chinese remain complete and unchanged.
- `apps/web/messages/fa.json`: complete Persian Agent surface (62 keys), nav,
  common chrome and General Settings; ICU placeholders match English.
- `apps/web/app/layout.tsx`: `<html lang dir>` now derives `dir="rtl"` for
  Persian.
- `apps/web/components/language-settings-form.tsx`: Persian option and
  descriptions; shared cookie helper in `apps/web/lib/locale-cookie.ts`.
- `apps/web/components/agent/agent-language-switch.tsx`: compact Agent-page
  locale switch (en/fa/zh) that writes `NEXT_LOCALE` and refreshes server
  components.
- Agent components: logical CSS (`text-start`, `ms-1`, `ps-4`, `me-3`),
  locale-inherited paragraph direction, per-run `dir="auto"`, citation links
  `dir="ltr"`, `<bdi>` isolation for unknown handles, canonical source links
  `dir="auto"`, LTR page labels, locale-aware date formatting.
- `apps/web/app/messages.test.ts`: Persian placeholder/coverage tests and a
  `fa-IR` locale-resolution test.

Verification:

- `app/messages.test.ts` 10/10.
- Persian/RTL browser UI E2E: **1/1 passed** in Chromium against the real app
  and real PostgreSQL (`tests/agent-research-ui.spec.ts`). It asserts
  `html[dir=rtl]`, computed RTL paragraph direction, `dir="ltr"` citations,
  bidi-isolated source titles, mirrored grid (rail to the right), Persian
  findings/limitations/source labels, source navigation, refresh persistence,
  and English/Chinese regression.
- The full live-Hermes Persian streaming test was not run because the sandbox
  runtime was unavailable (§4); the UI test uses a canonical seeded message.

## 3. Workstream B — dense and hybrid retrieval

Environment:

- Official `services/embedding-service` started with the local model:
  `BAAI/bge-m3`, revision `5617a9f61b028005a4858fdac845db406aefb181`,
  1024 dimensions, CLS pooling, L2 normalization, Cosine.
- `GET /health` 200; `GET /v1/models` reported the exact identity; a Persian +
  English batch returned two 1024-d vectors with norm 1.0.
- Qdrant `v1.20.3` (the pinned/tested version) on `127.0.0.1:6333` with an API
  key.

Evidence:

- `retrieval-v2.db.test.ts` against the live Qdrant and a disposable database:
  **38/38 passed**, including `returns a canonically validated dense result
  from a real Qdrant filter` (13.1 s) and the stale/unauthorized payload cases.
- `apps/web/eval/m9b1/run.ts` seeded 12 papers / 36 real chunks, generated real
  BGE-M3 vectors, created canonical `Embedding` rows and uploaded real payload
  v2 points through `createConfiguredEmbeddingSink()`, then ran the canonical
  `retrieveCanonicalV2` in four modes.

Measured results (K=8, 45 answer cases; 5 insufficient cases excluded from
retrieval aggregates):

| Mode | Recall | Precision | MRR |
|---|---|---|---|
| Lexical keyword probe | 0.815 | 0.815 | 0.667 |
| Dense | 0.907 | 0.907 | 0.772 |
| Hybrid (natural question) | 0.907 | 0.907 | 0.772 |
| Hybrid (keyword query) | 0.867 | 0.867 | 0.746 |

RRF: all 45 keyword-hybrid cases contained items from **both** channels.
Lexical found a gold chunk that dense missed in 33 cases (set-level), while
dense remained stronger overall.

Important finding: the canonical lexical channel uses
`websearch_to_tsquery`, which ANDs normalized terms. With the **unchanged
natural-language question**, lexical returned **0 candidates in 45/45 cases**
(`M9-B1-LEXICAL-NATURAL.json`). Dense therefore carries natural-language hybrid
answers. This is reported honestly, not hidden; the keyword probe above is what
demonstrates the lexical channel itself is healthy.

Per-language (dense/hybrid): English 0.898/0.744; Persian 1.000/0.852; mixed
0.800/0.800. Per-category tables are in `M9-B1-EVALUATION.md`.

## 4. Workstream C — final Hermes image

Attempted from the committed `services/hermes/Dockerfile` in a bwrap/podman
chroot with host networking:

- Step 7 (`pip install uv==0.13.14`) eventually succeeded at ~52.7 kB/s.
- The source archive / `uv sync --frozen` stage did not complete before the host
  restarted; PyPI and GitHub downloads were severely throttled.
- The restart removed `/tmp/opencode`, including the podman store, the
  bwrap-podman wrapper, the pinned `1.0.0-rf.1` image/rootfs, the runtime
  harness and the local seed file. No `docker`, `podman`, `buildah`, Qdrant
  binary or Hermes install remains on the host.

Therefore the final `1.0.0-rf.2` image was **not built or inspected** in this
milestone. This item is **BLOCKED**, not passed. The committed Dockerfile still
pins Hermes `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`, Python 3.14 and plugin
1.1.0. Plugin contract tests still report 13 tools and 0 hooks (host-level).

## 5. Workstream D — real provider

No hosted provider credential exists (no `LlmConfig` row with a real key, no
provider env key). The real-provider work therefore used a real local model:
Ollama `qwen3:8b` through the OpenAI-compatible endpoint.

Validated through the **ResearchFlow LLM Proxy** with a derived sandbox token,
a READY sandbox and an active canonical run:

- Non-streaming tool-call request: `200`; qwen3 returned a real
  `research_search_evidence` tool call with `{"query":"citation graphs"}`;
  usage `265` tokens was persisted to the run.
- Streaming request: `200`; 30 SSE `data:` frames and `[DONE]`.
- Provider override (`"provider":"openai"`): `400 INVALID_ARGUMENT`.
- Forged sandbox token: `401 UNAUTHENTICATED`.
- The workspace key string did not appear in the response.

This proves real provider inference, proxy authentication, model selection,
streaming, usage accounting, override rejection and key isolation. It does
**not** prove the full Hermes → proxy → provider → Hermes path in this
milestone because the Hermes sandbox runtime was lost. That full-path item is
**BLOCKED**. The hosted-provider (credentialed) item is also **BLOCKED**.

## 6. Workstream E — evidence grounding

- Versioned dataset: `apps/web/eval/m9b1/dataset.json` v1.0.0, 12 papers, 36
  chunks, **50 cases**: 10 direct, 10 semantic, 10 multi-source, 5 conflicting,
  5 insufficient, 5 Persian, 5 mixed Persian/English.
- Harness: `apps/web/eval/m9b1/run.ts`; natural-language lexical probe:
  `apps/web/eval/m9b1/lexical-natural.ts`.
- Real run output: `docs/architecture/audits/M9-B1-EVALUATION.json`.

Citation integrity:

- 44/44 answer cases with citations were canonical (paper, document, page and
  chunk all matched the seeded canonical row).
- Forged handle `E9999`: rejected, zero citations.
- Membership revocation before citation: rejected, zero citations.
- 5/5 insufficient-evidence cases produced no citations and
  `evidenceSufficiency=none`.

Claim support (deterministic keyword heuristic, explicitly not an NLI oracle):
65 claims, 56 supported, 0 unsupported-keyword citations, 0 uncited claims,
9 not retrieved (retrieval miss). Supported rate 86.2%. Multi-source recall
(0.733 dense) is the weakest retrieval category and is reported separately.

## 7. Browser E2E

| Scenario | Result |
|---|---|
| Persian locale, RTL, mixed direction, citations, source navigation, refresh, en/zh regression | **1/1 passed** (real app + PostgreSQL, seeded canonical message) |
| Live Hermes English question → citation → source → refresh → follow-up | Not run in M9-B.1 (sandbox runtime lost); M9-B historical result 3/3 |
| Live Hermes Persian streaming | Not run (same blocker) |

## 8. Security and regression

- M9-B Agent DB suite: **19/19** (identity-field rejection, cross-workspace,
  PRIVATE resources, prompt injection containment, forged/stale/revoked
  citations, budgets, topic/project/task/library authorization).
- Retrieval V2 dense suite: **38/38** including real Qdrant payload validation.
- Web unit/component/route: **1481 passed**, 489 skipped.
- Core 223; DB 110 passed / 205 DB-gated skipped; Storage 2.
- Plugin host 7 tests (1 skipped); runtime initializer 2.
- Typecheck/lint, production build, Prisma validate, `git diff --check`: passed.
- No new write tool, no prompt-based authorization, no direct DB/Qdrant/storage
  access from Hermes, no provider key in Hermes/logs/responses.

## 9. Failures and corrections

1. **Page/chunk composite FK** — first eval seed reused one `ExtractedPage` for
   chunks on different pages. Fixed by creating one page row per page number in
   both seed paths.
2. **Lexical probe all-zero** — the initial keyword query still ANDed rare
   words. Fixed by making the lexical probe an explicit OR keyword query, and
   documented the natural-language AND behaviour separately.
3. **Worker “unknown task type”** — `pnpm --filter` from the multi-worktree
   workspace launched workers from every worktree; an older worker claimed the
   task. Fixed by running exactly one M4 worker with its own tsx/tsconfig.
4. **RTL computed direction** — a `dir="auto"` container with only child spans
   resolved LTR. Fixed by inheriting paragraph direction from the locale and
   keeping per-run `dir="auto"` isolation; browser test then passed.
5. **Host restart** — terminated the image build, Hermes sandboxes, Qdrant and
   the real-provider run mid-flight. Work was resumed with the artifacts that
   survived (repo, PostgreSQL data, local model, Ollama); blocked items are
   recorded above rather than retried with fabricated evidence.

## 10. Git delivery

| Item | SHA |
|---|---|
| Feature branch | `feat/m9b1-copilot-completion` |
| Feature commit | `6105f0c02605a4d8bd196a937b5c955ceaadb6af` |
| Remote feature | `6105f0c02605a4d8bd196a937b5c955ceaadb6af` |
| Merge commit (`--no-ff`) | `fd8dced418a41f97787d8c8b54d6499a4fd65894` |
| Post-merge tree equality | `2db0cfb5e6c8bf17663aee33e6b1f938b51fa295` (feature = main) |
| Final remote `main` | docs-only metadata commit; exact SHA reported in the delivery response |

No force push, reset, clean, broad restore, unsafe stash, `git add .` or
`git add -A` was used.
