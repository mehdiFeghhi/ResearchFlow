# M9-B.1 — Research Copilot Completion & Validation — Final Report

**Verdict:** `PASS WITH DOCUMENTED LIMITATIONS`
**Date:** 2026-12-12
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m4`
**Baseline:** `main` at `4b8bf3bf93fb55fc35b5beebaa6aa558afc780fc`
**Pinned Hermes:** v1.0.0, `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`

---

## 1. Executive summary

M9-B.1 closes the two largest M9-B gaps that could be closed in this
environment:

1. **Persian/RTL is now a first-class locale.** The Agent surface, shell and
   language settings are translated, the root document direction is RTL for
   Persian, mixed-direction content is isolated, and a real Chromium test
   passes RTL layout, citations, source navigation, refresh persistence and
   English/Chinese regression.
2. **Dense and hybrid retrieval are real and measured.** The official M5
   embedding service served real BGE-M3 vectors (1024-d, exact HF revision) to
   a real Qdrant 1.20.3 instance. Canonical hybrid retrieval, RRF fusion,
   PostgreSQL revalidation and stale/unauthorized payload rejection were
   exercised. A 50-case, versioned evaluation dataset produced reproducible
   retrieval and citation metrics.

The final Hermes image and the full Hermes → proxy → hosted-provider path could
not be completed. The image build was already limited by ~50 kB/s package
downloads, and a host restart removed the ephemeral podman/bwrap store and the
Hermes sandbox runtime. These are recorded as **BLOCKED**, not passed. A real
local model (`qwen3:8b` via Ollama) was nevertheless validated through the LLM
Proxy with tool calling, streaming, usage accounting, override rejection and
key isolation.

## 2. Persian/RTL implementation

| Area | Result |
|---|---|
| Locale list | `zh`, `en`, `fa`; `fa-IR`/`fa-AF` map to `fa` |
| Root direction | `<html dir="rtl">` for Persian; `ltr` otherwise |
| Fallback | English deep fallback per namespace; no raw keys |
| Agent catalog | 62 Persian keys; nav/common/settings chrome translated |
| Mixed direction | paragraph inherits locale; each text run `dir="auto"`; citations `dir="ltr"`; titles/excerpts isolated |
| Layout | logical `text-start`, `ms-*`, `ps-*`, `me-*`; mirrored grid |
| Switching | Settings → General and a compact Agent-page selector |
| Dates | locale-aware `fa-IR`/`zh-CN`/`en-US` formatting |
| Browser test | **1/1 passed** (real app + PostgreSQL) |
| Live Hermes Persian streaming | BLOCKED with the sandbox runtime |

## 3. Dense retrieval configuration

- Service: existing `services/embedding-service` (not a new system).
- Model: `BAAI/bge-m3`, revision
  `5617a9f61b028005a4858fdac845db406aefb181`.
- Dimensions 1024; CLS pooling; L2 normalization; Cosine; max input 8192.
- Qdrant `v1.20.3` (the repository's pinned/tested version), API key required,
  private-network policy explicitly trusted for loopback.
- Real vectors were produced on GPU; `/v1/models` identity matched the
  configured contract; a Persian + English batch returned two unit-norm 1024-d
  vectors.

## 4. Qdrant integration evidence

- `retrieval-v2.db.test.ts` against live Qdrant: **38/38 passed**, including
  the real dense filter test, canonical revalidation, stale generation, forged
  payload scope and PRIVATE-paper exclusion.
- The evaluation harness created canonical `EmbeddingGeneration`/`Embedding`
  rows and uploaded payload-v2 points through the canonical sink. Every
  candidate was revalidated against PostgreSQL before appearing in a result.

## 5. Hybrid retrieval metrics

45 answer cases, K=8:

| Mode | Recall | Precision | MRR |
|---|---|---|---|
| Lexical keyword probe | 0.815 | 0.815 | 0.667 |
| Dense | 0.907 | 0.907 | 0.772 |
| Hybrid natural | 0.907 | 0.907 | 0.772 |
| Hybrid keyword | 0.867 | 0.867 | 0.746 |

- 45/45 keyword-hybrid cases contained both-channel items (RRF proven).
- Natural-language lexical AND returned 0/45 candidates; dense carries
  conversational hybrid answers. This is documented as a real limitation.
- Persian dense recall 1.000 (MRR 0.852); English 0.898 (MRR 0.744); mixed
  0.800 (MRR 0.800).

Full tables: `M9-B1-EVALUATION.md`.

## 6. Final Hermes image build evidence

**BLOCKED.**

- The committed Dockerfile pins the exact Hermes commit, Python 3.14 and plugin
  1.1.0.
- The build reached and completed `pip install uv==0.13.14` (18.2 MB at
  ~52.7 kB/s), but the source/`uv sync` stage did not finish before the host
  restarted.
- The restart removed the ephemeral `/tmp/opencode` podman/bwrap toolchain,
  the pinned `rf.1` image/rootfs and the sandbox harness. No container runtime
  remains (`docker`, `podman`, `buildah` absent).
- Therefore no `1.0.0-rf.2` image, digest or SBOM was produced in M9-B.1.
  The M9-B report's environment limitation remains, and CI with registry access
  must build and scan the image.

## 7. Image digest and SBOM

Not produced (see §6). The Dockerfile still writes `uv pip freeze` to
`/opt/researchflow/sbom.txt` and verifies the upstream MIT license at build
time. Plugin contract tests on the host report 13 tools and 0 hooks.

## 8. Real provider smoke test

**Partial: real local provider through the LLM Proxy; full Hermes path BLOCKED;
hosted credential BLOCKED.**

- Provider: Ollama `qwen3:8b`, OpenAI-compatible, loopback.
- Non-streaming: `200`, real `research_search_evidence` tool call, usage 265
  tokens persisted to `AgentRun.usage`.
- Streaming: `200`, 30 SSE frames, `[DONE]`.
- Provider override: `400 INVALID_ARGUMENT`.
- Forged sandbox token: `401 UNAUTHENTICATED`.
- The workspace key never appeared in the response.
- No hosted provider credential exists, so no OpenAI/Anthropic/etc. test is
  claimed.

## 9. Evidence-grounding dataset and metrics

- Dataset v1.0.0: 12 papers, 36 chunks, **50 cases** (10 direct, 10 semantic,
  10 multi-source, 5 conflicting, 5 insufficient, 5 Persian, 5 mixed).
- Citation integrity: **44/44** canonical citations; forged handle rejected;
  revoked membership rejected; 5/5 insufficient cases cited nothing.
- Claim support (deterministic keyword heuristic): 56/65 supported (86.2%),
  0 unsupported-keyword citations, 0 uncited claims, 9 retrieval misses.
- Multi-source is the weakest retrieval category (dense 0.733; hybrid-keyword
  0.583), reported separately.

## 10. Citation integrity results

| Check | Result |
|---|---|
| Canonical paper/document/page/chunk | 44/44 |
| Forged handle `E9999` | rejected |
| Stale chunk (M9-B DB suite) | rejected |
| Revoked membership | rejected |
| Insufficient evidence | 0 citations, 5/5 |
| Malformed structured block | raw answer preserved (M9-B suite) |

## 11. Security results

- Identity/authorization fields rejected by every strict schema and the
  gateway guard.
- Cross-workspace paper/project/task/topic → uniform not-found.
- PRIVATE Library resources owner-only.
- Prompt injection in document text remains data; no tool or identity grant.
- No direct DB/Qdrant/MinIO/shell/HTTP access from Hermes.
- Tool-call, evidence, retrieval-operation, timeout and result-size bounds
  enforced.
- Provider key isolation verified in the real-proxy smoke.
- All tools remain read-only; no write tool was added.

## 12. Browser E2E results

| Scenario | Result |
|---|---|
| Persian locale, RTL, mixed direction, citations, source nav, refresh, en/zh | **1/1 passed** |
| Live Hermes English (M9-B historical) | 3/3 passed before M9-B.1 |
| Live Hermes Persian / full streaming | Not run — sandbox runtime lost |

The Persian test used the real Next.js app and real PostgreSQL with a canonical
seeded message; it did not use component mocks.

## 13. Test matrix

| Suite | Result |
|---|---|
| Web unit/component/route | 177 files, **1481 passed**, 489 skipped |
| Core | **223 passed** |
| DB package | **110 passed**, 205 DB-gated skipped |
| Storage | **2 passed** |
| M9-B Agent DB suite | **19/19** |
| Retrieval V2 DB + live Qdrant | **38/38** |
| Plugin host | 7 tests, 1 skipped |
| Runtime initializer | **2 passed** |
| Persian/RTL browser UI | **1/1** |
| Typecheck/lint (all packages) | passed |
| Production build | passed |
| Prisma validate + fresh migration | passed |
| `git diff --check` | passed |

## 14. Real versus mocked

| Area | Real | Not real / not run |
|---|---|---|
| PostgreSQL | yes | — |
| BGE-M3 embeddings | yes, official model + service | — |
| Qdrant dense retrieval | yes, v1.20.3 | — |
| Hybrid + RRF | yes | — |
| Persian UI browser | yes | — |
| LLM Proxy + local model | yes, qwen3:8b via Ollama | — |
| Hosted LLM credential | — | BLOCKED (no credential) |
| Full Hermes real-provider run | — | BLOCKED (runtime lost) |
| Hermes `rf.2` image | — | BLOCKED (build/toolchain lost) |

## 15. Remaining limitations

1. Final Hermes image, digest and SBOM not produced.
2. Full Hermes → proxy → real-provider path not rerun in M9-B.1.
3. Hosted-provider test blocked by missing credentials.
4. Live Hermes Persian streaming blocked by the lost sandbox runtime.
5. Natural-language lexical AND semantics return no candidates; dense carries
   conversational hybrid answers.
6. Multi-source retrieval remains the weakest category.
7. Claim support is a keyword heuristic, not entailment.
8. Persian fallback for non-Agent namespaces is English; the Agent surface and
   shell are complete.
9. M9-A.1 production gates (OCI/newuidmap, egress/seccomp/AppArmor) still apply.

## 16. Production readiness implications

Persian/RTL, dense/hybrid retrieval, canonical citations and the evaluation
layer are production-shaped and reuse the approved architecture. Production
rollout is still gated by the Hermes image build/scan, a real hosted-provider
smoke through Hermes, and the M9-A.1 sandbox hardening gates. None of the
M9-B.1 changes weakens those gates.

## 17. Commit, merge, and remote SHAs

| Item | SHA |
|---|---|
| Feature branch | `feat/m9b1-copilot-completion` |
| Feature commit | `6105f0c02605a4d8bd196a937b5c955ceaadb6af` |
| Remote feature | `6105f0c02605a4d8bd196a937b5c955ceaadb6af` |
| Merge commit (`--no-ff`) | `fd8dced418a41f97787d8c8b54d6499a4fd65894` |
| Post-merge tree equality | `2db0cfb5e6c8bf17663aee33e6b1f938b51fa295` (feature = main) |
| Final remote `main` | docs-only metadata commit containing this table; exact SHA in the delivery response |

No force push, reset, clean, broad restore, unsafe stash, `git add .` or
`git add -A` was used. The unrelated `paper-viewer` worktree remains untouched.

## 18. Recommendation for M9-C

M9-C should not begin until the Hermes image and real-provider gates are
scheduled. When it does:

- keep the Tool Gateway and run-scoped evidence ledger as the only authorization
  and citation boundary;
- never treat conversation history or memory as an authorization grant;
- revalidate reused evidence;
- keep the new Persian/RTL catalog and bidi rules for any memory or skill UI;
- reuse the evaluation harness to detect retrieval regressions.
