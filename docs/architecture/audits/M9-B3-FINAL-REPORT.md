# M9-B.3 — Runtime Portability, Operational Reliability & Security Closure — Final Report

**Verdict:** `PASS WITH DOCUMENTED LIMITATIONS`
**Date:** 2026-12-12
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m4`
**Baseline:** `main` at `c5bbb5d3309ef4d7a6449c95184fe5a7c3c4b113` (M9-B.2)
**Pinned Hermes:** v1.0.0, commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`
**Plugin:** `researchflow_hermes` 1.1.0 (13 read-only tools, 0 hooks)

---

## 1. Executive summary

M9-B.3 recovered the pinned Hermes runtime **from source**, ran it inside a real
bubblewrap sandbox, and proved the complete functional path with the local model:

```text
Browser → Agent API → PostgreSQL → task worker → supervisor → bwrap Hermes
        → ResearchFlow LLM Proxy → Ollama qwen3:8b → LLM Proxy → Hermes
        → Tool Gateway → canonical PostgreSQL retrieval → Hermes
        → AgentRunEvent → AgentMessage → SSE → Browser
```

The real run performed five `research.search_evidence` tool calls, streamed 267
events, persisted 72 canonical events plus 3 validated citations, and completed.
A Persian paper-scoped run retrieved Persian evidence and answered **in Persian**
with a validated canonical citation. A second user ran in a separate sandbox
(separate port, home, token) and every cross-user probe was rejected.

Five real defects were found and fixed on the way:

1. Hermes' tool-deferral bridge made the local model call a meta-tool with the
   wrong shape → the 13 tools are now eager.
2. The model emitted `(E1)` / `**E1**` citations → the parser now accepts and
   normalizes them (every handle is still ledger-validated).
3. The plugin serialized tool results with `ensure_ascii=True`, so the model saw
   `\u06cc…` instead of Persian → `ensure_ascii=False`.
4. The model passed a paper **title** as `scopeId` → the conversation's
   server-controlled paper/project scope is now authoritative.
5. Qwen3 answered Persian questions in English → a language directive and a hint
   next to the question.

**Not achieved on this host:** the OCI `1.0.0-rf.2` image, its digest, image SBOM,
vulnerability scan, OCI isolation, seccomp, AppArmor and a default-deny egress
policy. The host has **no container runtime** and **no setuid `newuidmap`**.
These are isolated, documented production gates; the core functional path is
genuinely demonstrated, hence `PASS WITH DOCUMENTED LIMITATIONS`, not `PASS`.

## 2. Baseline Git state

| Item | Value |
|---|---|
| Branch | `main` |
| HEAD | `c5bbb5d3309ef4d7a6449c95184fe5a7c3c4b113` |
| Upstream | `origin/main`, same SHA |
| Worktree | clean |
| Unrelated worktree | `paper-viewer` at `ff0436b`, 14 changes preserved |
| Feature branch | `feat/m9b3-runtime-closure` |

## 3. Runtime recovery evidence

| Item | Evidence |
|---|---|
| Pinned source | `v1.0.0` annotated tag → commit `2e0157dd…` (verified) |
| Source files | 7,214 blobs, 85,737,074 bytes |
| Integrity | **7,213 / 7,214 git blob SHAs match the pinned commit**; only `uv.lock` differs (local install metadata, §5) |
| Acquisition | GitHub tree API manifest + per-file fetch (`raw.githubusercontent.com`, jsdelivr fallback), IPv4 keep-alive |
| Python | 3.14.0 (uv-managed) |
| uv | 0.9.4 |
| Dependencies | 77 packages (`M9-B3-DEPENDENCIES.txt`) |
| Runtime check | `hermes --version` → `vunknown (2026.9.24)`, Python 3.14.0, OpenAI SDK 2.54.0 |
| Plugin check | `plugins doctor researchflow_hermes` → 1.1.0 standalone, **13 tools, 0 hooks**, import/registration OK |
| Sandbox | bubblewrap 0.6.1, one home/port/token per user |

The pinned source could not be fetched through codeload or `git clone` (429 /
stalls / truncation), so it was reconstructed file-by-file from the GitHub tree
and verified against git blob SHAs. This is the same commit, not a substitute.

## 4. Sandbox isolation evidence

Two independent users were provisioned by the existing supervisor:

| User | Endpoint | Home | PID |
|---|---|---|---|
| A | `http://127.0.0.1:34877` (then `:40345` after recovery) | `/var/tmp/m9b3/sandboxes/m9b1-eval-user-1797066459681` | distinct |
| B | `http://127.0.0.1:41731` | `/var/tmp/m9b3/sandboxes/cmxk9e24r0001i0duqzzdvxg2` | distinct |

Real kernel probes inside the functional sandbox:

| Control | Observation | Status |
|---|---|---|
| Non-root | `uid=10001 gid=10001` | PASS |
| Capabilities | `CapEff: 0000000000000000` | PASS |
| Privilege gain | `NoNewPrivs: 1` | PASS |
| Namespaces | user/pid/ipc/uts/cgroup; `/proc/1/comm` = `bwrap` | PASS |
| Read-only system paths | `/usr`, `/lib`, `/lib64`, `/bin`, `/etc`, runtime read-only | PASS |
| Private `/tmp` | tmpfs; only the runtime bind and the sandbox home are visible | PASS |
| Host secrets | `/etc/shadow` → permission denied; env has only scoped tokens | PASS |
| UID map | single `10001 → 0` mapping | single-UID only (no `newuidmap`) |
| seccomp | `Seccomp: 0` | **NOT ENFORCED** |
| AppArmor | `unconfined` | **NOT ENFORCED** |
| Egress | strict `--unshare-net` blocks app + internet; functional profile reaches the app and **Ollama directly** | **NO DEFAULT-DENY POLICY** |

Cross-user probes (15/15): data endpoint with the wrong/forged/missing token →
401; cross-run reads → 404; A's token with B's session at the Tool Gateway → 404;
B cannot read/create in A's workspace, conversation or run; B's workspace has no
A corpus. `/health` is unauthenticated liveness only and exposes no run data.

## 5. Final Hermes image build result

**BLOCKED.** No `1.0.0-rf.2` image was built.

- `docker`, `podman`, `buildah`, `nerdctl`, `ctr`, `runc`, `crun` are all absent.
- `newuidmap`/`newgidmap` are absent (single-UID mapping only).
- Building an image would additionally need registry access and the pinned
  source; the source is now available, the runtime is not.

The committed `services/hermes/Dockerfile` and plugin remain the deployment
contract. The local run used the same source, lock, Python and plugin.

**Dependency-install note (honest deviation):** uv 0.9.4 cannot parse the newer
lock (`certifi = false`, `exclude-newer = "3 days"`). The local copy normalizes
only the boolean to a no-cutoff timestamp; `--frozen` never re-resolves. Forty
wheels could not be downloaded by uv (truncation), so each was fetched with
`curl -4`, verified as a valid zip, and the lock URL was redirected to the local
copy of the **same artifact** (same SHA256). Package versions and hashes are
unchanged.

## 6. Image digest

Not produced. The M9-A.1 `rf.1` digest is not evidence for `rf.2`.

## 7. SBOM and license results

- **Image SBOM:** not produced (no image).
- **Runtime inventory:** 77 pinned packages recorded in
  `M9-B3-DEPENDENCIES.txt` (real, from the validated venv).
- **License:** upstream Hermes is MIT (Copyright 2025 Nous Research); the
  Dockerfile still copies and verifies the notice. A full transitive license scan
  and vulnerability scan were not run (no scanner, no registry access).
- **Provenance:** `M9-B3-RUNTIME-PROVENANCE.json` records the commit, file
  counts, blob verification, Python/uv/SDK versions and the blocked image.

## 8. Real Ollama model and version

| Item | Value |
|---|---|
| Runtime | Ollama 0.40.21, `127.0.0.1:11434` |
| Model | `qwen3:8b` (8.2B, Q4_K_M), RTX 4050 6 GB |
| Alternatives present | `gemma3:4b`, `enterprise-ai:latest` |
| Model access | only through the ResearchFlow LLM Proxy; the workspace `LlmConfig` is encrypted and destination-bound |

Qwen3 is a reasoning model; it emits a long thinking trace before the answer.
The proxy and Hermes allow enough output budget for it to finish. `gemma3:4b`
produced Persian but does not support tool calls through this Ollama build, so
Qwen3 was kept for the tool path.

## 9. Full Hermes-to-provider request trace

Real English run (`cmxkcp1390018i0v1k1ukcsoa`):

| Step | Observation |
|---|---|
| Browser/API | conversation + message accepted (202), canonical `AgentRun` created |
| Worker | claimed the task, provisioned/reused the sandbox, created the Hermes run |
| Hermes → LLM Proxy | `POST /api/internal/agent/llm/v1/chat/completions` with the sandbox token |
| Proxy → Ollama | `http://127.0.0.1:11434/v1/chat/completions`, decrypted workspace key server-side |
| Ollama → Hermes | streamed `message.delta` chunks |
| Tool call | `research.search_evidence` ×5, gateway `200`, `ALLOWED` |
| Retrieval | canonical hybrid retrieval over PostgreSQL + Qdrant |
| Evidence | handles `E1…E5` recorded in the run ledger |
| Answer | 3 canonical citations (`E4`, `E2`, `E1`), validated against paper/document/chunk/page |
| Events | 267 streamed, 267 persisted (`AgentRunEvent`) |
| Terminal | `run.completed` → `SUCCEEDED`, assistant message `COMPLETE` |

No provider key, database URL or host secret entered the sandbox; the proxy
rejects provider overrides (`base_url`, `api_key`, …) and the sandbox token is
scoped to one sandbox.

## 10. English and Persian live streaming results

| Scenario | Result |
|---|---|
| English live run | 5 tool calls, 267 events, 3 citations, streaming observed |
| Persian live run (paper-scoped) | 1 tool call, 88 events, **Persian answer**, 1 canonical citation `E1` from «بازیابی ترکیبی متون علمی فارسی» |
| Insufficient evidence (EN) | searched, stated the evidence does not cover the question, **0 citations** |
| Browser E2E | English and Persian both passed, including RTL and reload persistence |

Persian required three real fixes: UTF-8 tool results (`ensure_ascii=False`),
paper-scoped context to keep the evidence Persian, and a language directive. The
final Persian run is genuine model output, not a fixture.

## 11. Agent tool execution evidence

| Check | Result |
|---|---|
| Tool selected | `research.search_evidence` |
| Arguments | model-generated query (Persian or English) |
| Gateway auth | sandbox token accepted, `ALLOWED` |
| Canonical read | real PostgreSQL chunks, current versions |
| Result to Hermes | JSON evidence with stable handles |
| Recorded once | `AgentToolCall` + `AgentStep` + events; no duplicates (DB suite) |
| Citations | validated against the ledger and live access |
| Unauthorized exposure | none; scope pinned to the conversation's paper/project |

A second user's run selected `research.list_topics` with an unsupported `query`
argument and the tool correctly failed; the run still completed without
fabricating evidence. This is a model-choice artifact, recorded honestly.

## 12. Event persistence and SSE replay

| Check | Result |
|---|---|
| Persistence | 267 events (English), 88 (Persian), 114 (insufficient) |
| Replay | 130 events; reconnect with `Last-Event-ID: 5` returned seq 6–129, **0 duplicates**, contiguous |
| Disconnect | client abort closes the stream; canonical events remain |
| Terminal frame | `done` frame carries only the terminal status |
| Cancellation | observed RUNNING → `POST /cancel` 200 → `CANCELLED`; late events cannot flip the terminal state |

## 13. Lexical retrieval root-cause analysis (M9-B.2, revalidated)

`DocumentChunk.searchVector` is `to_tsvector('simple', searchText)` and
`websearch_to_tsquery` ANDs every term. A natural question contributes function
words no chunk contains, so the conjunction matched **0/45** cases. The M9-B.2
strict-then-relaxed planner runs the strict query first and falls back to a
stopword-free `OR` only when it matches nothing. M9-B.3 re-ran the retrieval DB
suite (39/39) and did not change retrieval behavior.

## 14. Lexical retrieval before/after metrics (M9-B.2 baseline)

| Metric | Before | After |
|---|---|---|
| Natural-question zero-result | 45/45 | 0/45 |
| Natural-question recall@8 | 0.000 | 0.830 |
| Keyword probe | 0.830 | 0.830 (unchanged) |

## 15. Dense and hybrid retrieval metrics (M9-B.2 baseline)

| Mode | All recall | MRR |
|---|---|---|
| Dense | 0.877 | 0.776 |
| Hybrid (natural) | 0.865 | 0.736 |
| Hybrid keyword | 0.877 | 0.740 |
| Hybrid synthesis window (production policy) | 0.889 | 0.737 |
| Lexical natural | 0.830 | 0.656 |

Dataset v1.1.0, 64 cases (50 tuning + 14 held-out), real BGE-M3 + Qdrant 1.20.3.
M9-B.3 did not redesign retrieval; it re-ran the suites and kept the metrics.

## 16. Multi-source retrieval diagnosis and improvement (M9-B.2 baseline)

Misses are dominated by top-K truncation (gold chunks at rank 9–14). Query
decomposition was measured and rejected. The shipped fix is a synthesis-aware
evidence window (K=12 for comparison questions, 5 otherwise): multi-source recall
0.617 → 0.650 (tuning) and 0.833 → 1.000 (held-out). M9-B.3 kept this behavior
and re-ran the DB suites.

## 17. Security test results

| Check | Result |
|---|---|
| Non-root / capabilities / NoNewPrivs | PASS (probe) |
| Read-only system paths, private `/tmp`, restricted mounts | PASS (probe) |
| `/etc/shadow`, host secrets | denied |
| Sandbox env | only scoped tokens; no DB/provider keys |
| Data-plane auth (no/forged/cross token) | 401 |
| Cross-run access | 404 |
| Cross-workspace / conversation / run via API | 404 |
| Tool Gateway cross-session | 404 |
| PRIVATE ownership, revocation, prompt injection, forged/stale evidence | covered by the re-run DB suites |
| seccomp / AppArmor / egress policy | **NOT ENFORCED** |
| OCI lifecycle / multi-UID map | **BLOCKED** |

## 18. Browser E2E results

`apps/web/tests/agent-m9b3-runtime.spec.ts`, Chromium against the live app:
**4/4 passed in 3.4 minutes** (English citations, Persian RTL + citation,
insufficient evidence, cross-user `/no-access`).

## 19. Production security gate matrix

| Gate | Status | Prerequisite |
|---|---|---|
| OCI runtime start | BLOCKED | Docker/Podman host |
| setuid `newuidmap`/`newgidmap` | BLOCKED | install helpers or accept single-UID |
| Non-root / caps / NoNewPrivs | PASS (bwrap) | re-verify in OCI |
| Read-only rootfs / restricted mounts | PASS (bwrap) | re-verify in OCI |
| seccomp | NOT ENFORCED | OCI `--security-opt seccomp=…` |
| AppArmor | NOT ENFORCED | host profile + OCI option |
| Default-deny egress | NOT ENFORCED | OCI network policy / proxy |
| Secret isolation | PASS | keep token-only env |
| Data-plane token auth | PASS | — |
| Resource limits | PASS (bwrap rlimits) | re-verify in OCI |

## 20. Exact test counts

| Suite | Result |
|---|---|
| Web unit/component/route | **1487 passed**, 491 skipped (178 files passed) |
| Core | **233 passed** |
| DB package | **110 passed**, 205 DB-gated skipped |
| Storage | **2 passed** |
| Agent DB + unit (foundation 14, research 20, proxy 5, worker 8, policy 8, registry 8, answer 5, context 3) | **71 passed** |
| Retrieval V2 DB + live Qdrant | **39 / 39** |
| Plugin | 8 tests, 1 skipped |
| Runtime initializer | 2 passed |
| Browser E2E (live) | **4 / 4** |
| Typecheck / build / Prisma / `git diff --check` | all passed |

## 21. Real versus mocked

| Area | Real | Not real / not run |
|---|---|---|
| PostgreSQL, Qdrant, BGE-M3 | yes | — |
| Hermes pinned source + plugin | yes (7,213 blobs verified) | — |
| LLM Proxy → Ollama qwen3:8b | yes | — |
| Tool Gateway + canonical retrieval | yes | — |
| SSE, replay, cancellation, recovery | yes | — |
| bwrap isolation probes | yes | — |
| OCI image / digest / SBOM / scan | — | **blocked** |
| seccomp / AppArmor / egress policy | — | **not enforceable here** |
| Hosted provider | — | **no credential** |

## 22. Remaining limitations

1. No OCI image, digest, image SBOM or vulnerability scan.
2. No OCI isolation; seccomp, AppArmor and a default-deny egress policy are open.
3. Single-UID user namespace (no `newuidmap`).
4. Hosted-provider validation blocked (no credential).
5. Qwen3:8b is slow (~60–220 s per research turn) and occasionally chooses a
   non-evidence tool or a poor query; the agent remains bounded and honest.
6. `gemma3:4b` produces Persian but cannot call tools through this Ollama build;
   Qwen3 was kept.
7. The runtime venv inventory is not an image SBOM.
8. Hermes warns that its bundled SQLite 3.50.4 has the WAL-reset bug and falls
   back to `journal_mode=DELETE`; upstream issue, not a ResearchFlow defect.

## 23. Production readiness assessment

The **functional** system is dependable: real model, real tools, canonical
persistence, citations, streaming, replay, cancellation, recovery and two-user
isolation are all demonstrated. The **production security** gates are not closed:
there is no OCI runtime, no seccomp/AppArmor, no enforced egress policy and no
image/SBOM. ResearchFlow is therefore **not production-ready** and this report
does not claim otherwise.

## 24. Recommendation for M9-C

Do not start M9-C on this host. First:

1. Build and scan `researchflow/hermes-agent:1.0.0-rf.2` on a Docker/Podman host
   with registry access; record the digest and SBOM.
2. Run the same E2E (English + Persian) against the image with OCI isolation,
   seccomp, AppArmor and a default-deny egress policy.
3. Add a hosted-provider run through the same LLM Proxy.
4. Keep `M9-B2-EVALUATION.json` and this report's scripts as the regression
   baseline.

## 25. Commit, merge, and remote SHAs

| Item | SHA |
|---|---|
| Feature branch | `feat/m9b3-runtime-closure` |
| Feature commit | `e62a2f3929da13da46a3503c89ffebbb519511d7` |
| Remote feature | `e62a2f3929da13da46a3503c89ffebbb519511d7` |
| Merge commit (`--no-ff`) | `1cf1ef02ffaaa80498e48f01dc4656e9c03110a3` |
| Post-merge tree equality | `9d2cc15c7d0586d68e927208779cd282e14de10e` (feature = main) |
| Final remote `main` | docs-only metadata commit containing this table; exact SHA in the delivery response |

No force push, reset, clean, broad restore, unsafe stash, `git add .` or
`git add -A` was used.
