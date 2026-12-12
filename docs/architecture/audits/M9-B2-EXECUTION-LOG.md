# M9-B.2 — Hermes Runtime Recovery & End-to-End Operational Closure — Execution Log

**Status:** complete for the workstreams the environment allows; runtime/image/E2E
blocked by the host's network and container-runtime constraints (evidence below).
**Date:** 2026-12-12.
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m4`.
**Baseline:** `main` at `ad5ce82a73ba1bc0a511929d54100a21ff4b4c86` (M9-B.1 delivery).
**Feature branch:** `feat/m9b2-runtime-recovery`.
**Scope:** M9-B.2 only. M9-C/C2/D/M10/External Research were not started.

---

## 0. Safety baseline

| Item | Observed |
|---|---|
| Branch before work | `main` |
| HEAD before work | `ad5ce82a73ba1bc0a511929d54100a21ff4b4c86` |
| Upstream | `origin/main` at the same SHA |
| Working tree | clean |
| Worktrees | `paper-viewer` (`ff0436b`, 14 unrelated changes), `paper-viewer-m5…m8` preserved |
| Concurrent work | none inside `paper-viewer-m4` |

No reset, clean, broad restore, unsafe stash, force push, `git add .` or
`git add -A` was used. Every file was staged explicitly.

## 1. Environment audit (Workstream A.0)

Commands and observed values (no secret values printed):

| Item | Value |
|---|---|
| OS | Pop!_OS 22.04, kernel `6.17.9-76061709-generic` x86_64 |
| Container runtimes | `docker`, `podman`, `buildah`, `nerdctl`, `ctr`, `runc`, `crun` **all absent** |
| bubblewrap | `bubblewrap 0.6.1` at `/usr/bin/bwrap` (not setuid) |
| User namespaces | `max_user_namespaces=125736`; `newuidmap`/`newgidmap` **absent** |
| Subuid/subgid | `/etc/subuid` and `/etc/subgid` have `mehd:100000:65536` |
| Cgroups | `cgroup2fs` |
| Disk | `/` 27 GB free, `/home` 2.1 GB free |
| Memory | 30 GB total, 20 GB available |
| GPU | RTX 4050 Laptop, 6141 MiB (15 MiB used) |
| Python | 3.10.12 (system), 3.12.11 (`/usr/local/bin`), **3.14.0 installed with `uv`** |
| uv | 0.9.4 |
| PostgreSQL | 16 (`pg_isready` accepting on 127.0.0.1:5432) |
| Ollama | running; `qwen3:8b` (8.2B Q4_K_M), `gemma3:4b`, `enterprise-ai:latest` |
| Qdrant | recovered: `1.20.3`, commit `0e7061a7ad2e0660ca7507ad154eb2e95e6f51c6` |
| Embedding service | recovered: `BAAI/bge-m3`, revision `5617a9f61b028005a4858fdac845db406aefb181`, 1024-d |
| Provider credentials | none configured (no provider env key, no LlmConfig row with a hosted key) |
| Network | `pypi.org/simple` ≥ 42 s or timeout; `files.pythonhosted.org` reachable; GitHub codeload 10–80 kB/s with frequent stalls |

### 1.1 Network measurements

| Target | Observation |
|---|---|
| `https://github.com` | HTTP 200 after 9.8 s |
| `https://codeload.github.com/.../tar.gz/<sha>` | repeated transfers of 9.7 MB, 52.9 MB, 7.8 MB, 0.3 MB then stall/abort; ~10–80 kB/s |
| `https://github.com/.../archive/<sha>.tar.gz` | same endpoint family, 0.6 MB in 25 s |
| `https://api.github.com/.../tarball/<sha>` | 0.7 MB in 25 s |
| `https://raw.githubusercontent.com/.../pyproject.toml` | 46 KB in 6.9 s |
| `git clone --depth 1` | 4 MB in 60 s, then no progress; a second attempt made no progress in 17 min |
| `ghproxy.net`, `gh-proxy.com`, `ghfast.top` | HTTP 429/403 (proxies refuse) |
| `https://pypi.org/simple/<pkg>` | 42 s for one index page, other requests time out |
| `https://pypi.org/pypi/<pkg>/json` | 1–2 s (small JSON works) |

## 2. Workstream A — runtime and sandbox recovery

### 2.1 What was lost

The M9-B.1 host restart removed `/tmp/opencode` (podman/bwrap store, the pinned
`1.0.0-rf.1` root filesystem, the Hermes runtime harness and the local seed
files). The audit above confirms no container runtime and no Hermes installation
remain. Nothing was assumed to survive.

### 2.2 Recovery attempts

1. **Source archive (codeload).** A resumable retry loop with stall detection
   (`--speed-limit 2000 --speed-time 45`) ran 40 attempts. The largest complete
   transfer was 52.9 MB; the archive was truncated (`gzip: unexpected end of
   file`), and codeload ignores `Range` (a `Range: bytes=0-0` request returned
   `200` with the full body), so no resume is possible. Later attempts degraded
   to 7.8 MB, 9.8 MB and 313 bytes.
2. **Git protocol.** `git clone --depth 1` reached 4 MB in 60 s once, then
   stalled; a fresh attempt produced no objects in 17 minutes. Partial-clone
   (`--filter=blob:none --sparse`) also stalled before the first tree.
3. **GitHub proxies.** `ghproxy.net`, `gh-proxy.com` and `ghfast.top` returned
   `429`/`403`; they are not usable.
4. **PyPI package.** `hermes-agent` exists on PyPI but at version `0.19.0` with
   `requires_python <3.14`, which contradicts the pinned upstream
   (v1.0.0, Python 3.14 only). It is a different artifact; substituting it would
   violate the pin and was rejected.
5. **Python 3.14.** Installed successfully with `uv python install 3.14`
   (`cpython-3.14.0-linux-x86_64-gnu`), so the interpreter is available once the
   source is.

**Outcome:** the pinned source could not be obtained in this environment. The
Hermes runtime was **not recovered**; no sandbox was started, so two-user
sandbox isolation, Tool Gateway connectivity and event-bridge runtime checks
could not be repeated live. This is **BLOCKED**, not passed.

The committed `services/hermes/Dockerfile`, plugin 1.1.0 and the 13-tool
contract are unchanged and remain the deployment contract.

## 3. Workstream B — final image build

No container runtime exists (`docker`/`podman`/`buildah` absent, no
`newuidmap`), and the pinned source archive could not be downloaded (§2.2).
Therefore:

- no `1.0.0-rf.2` image was built;
- no digest, SBOM or license scan was produced;
- the previous M9-A.1 image/digest is **not** reused as proof.

This workstream is **BLOCKED**. The exact failing dependency is the Hermes
source archive download (codeload), followed by PyPI index resolution and the
absent OCI runtime.

## 4. Workstream C — full Hermes-to-provider path

Not run: it depends on the runtime from §2. The M9-B.1 evidence for the LLM
Proxy (qwen3:8b tool call, streaming, usage, override rejection, key isolation)
remains the latest real-provider evidence; it is not re-claimed here as a full
Hermes path.

Hosted-provider validation remains **BLOCKED** (no credential exists).

## 5. Workstream D — natural-language lexical retrieval

### 5.1 Root cause (measured)

`DocumentChunk.searchVector` is `to_tsvector('simple', searchText)`. The query
runs `websearch_to_tsquery('simple', normalizeLexicalQuery(question))`, which
ANDs every term. For a real dataset question:

```text
how does the hybrid retrieval method combine lexical and dense results
→ 'how' & 'does' & 'the' & 'hybrid' & 'retrieval' & 'method' & 'combine' &
  'lexical' & 'and' & 'dense' & 'results'          (numnode = 21)
→ 0 matching chunks
```

The OR form of the same content terms matches 14 chunks. The failure is not the
index, the normalizer, Persian folding or the GIN plan; it is the conjunction of
function words that no chunk contains.

A controlled probe over the 45 tuning answer cases compared coverage floors:

| Relaxed query | Zero-result cases | Recall@8 | MRR |
|---|---|---|---|
| OR, no coverage floor | 0/45 | 0.807 | 0.677 |
| OR, ≥2 terms matched | 6/45 | 0.622 | 0.614 |
| OR, ≥3 terms matched | 22/45 | 0.374 | 0.411 |

A coverage floor destroys recall because chunks are short and specific. The
implemented planner therefore uses a plain OR of content terms, ranked by the
existing `ts_rank_cd`.

### 5.2 Implementation

- `packages/core/src/lexical-query.ts` (new): `planLexicalQuery()` returns the
  strict normalized query, a stopword-free `OR` query (≤32 terms), the content
  terms and the removed stopwords. The stopword set is normalized at module
  load, so Persian yeh/kaf folding applies to it too. English and Persian
  function words are covered; CJK is left to the M2 bigram normalizer.
- `apps/web/lib/retrieval-v2/lexical.ts`: strict query first (unchanged
  keyword/identifier/quote behaviour, no extra round trip). Only when the strict
  conjunction returns nothing does the same statement run with the relaxed OR
  query. Both statements share the workspace/paper/currentness predicates, the
  page/block filters and the `statement_timeout`.
- No new retriever, no change to Qdrant, RRF, cursors or canonical validation.

### 5.3 Verification

- `packages/core/tests/lexical-query.test.ts` 10/10.
- New DB test in `retrieval-v2.db.test.ts`: a natural-language question returns
  the canonical chunk, keyword queries keep strict behaviour, a PRIVATE paper
  stays invisible to a non-owner, and stopword-only queries return nothing.
  Full suite 39/39 against live Qdrant.

## 6. Workstream E — multi-source retrieval

### 6.1 Diagnosis

Rank of each gold chunk at depth 50 on the real corpus (tuning + held-out):

```text
multi-01  rag-method@2  dpr-method@14
multi-03  transformer-arch@12  bge-multilingual@1
multi-04  rag-limit@5  dpr-limit@13  bge-limit@25
multi-05  gnn-method@1  dpr-method@12
multi-06  dpr-results@9  fa-hybrid-eval@3  faith-results@8
multi-07  fa-extract-limit@9  parsbert-limit@1
ho-multi-03  splade-method@2  colbert-method@22
```

Most misses are **candidate-window truncation** (rank 9–14 with K=8), a minority
are genuine ranking misses (17–30). They are not authorization, citation or
context-assembly failures.

### 6.2 Rejected hypothesis: query decomposition

A deterministic aspect splitter plus RRF merge was implemented and measured on
the same corpus (`hybrid_multi_aspect` in the evaluation output):

| Strategy | All R | Multi-source R (tuning) | Held-out multi R |
|---|---|---|---|
| Primary hybrid, K=8 | 0.865 | 0.617 | 0.833 |
| RRF merge of aspects, no cap | 0.860 | 0.641 | 0.833 |
| RRF merge, per-paper cap 2 | 0.836 | 0.654 | — |
| Primary-first + aspects | 0.865 | 0.667 | 0.833 |

Decomposition did not improve multi-source recall; it displaces strong
whole-question results. It was **not** shipped in the Agent. The experiment
stays reproducible in `apps/web/eval/m9b1/multi-aspect.ts` and is labelled
evaluation-only.

### 6.3 Supported fix: synthesis-aware evidence window

Measured recall versus K on the real corpus:

| K | All R | Multi R (tuning) | Held-out R | Held-out multi R |
|---|---|---|---|---|
| 8 | 0.865 | 0.667 | 0.917 | 0.833 |
| 10 | 0.883 | 0.667 | 0.917 | 0.833 |
| **12** | **0.915** | **0.769** | **0.958** | **1.000** |
| 16 | 0.939 | 0.833 | 1.000 | 1.000 |

Implemented:

- `research.search_evidence` accepts `limit` up to 12.
- `AGENT_MAX_EVIDENCE_PER_SEARCH` default 12 (range 1–12).
- `isSynthesisQuery()` (comparison/synthesis markers, English + Persian) makes a
  synthesis question default to the configured window; a single-topic question
  keeps the previous default of 5.
- The run evidence budget (40) and `maxResultBytes` still bound the result.

No autonomous loop, no write tool, no new authorization path.

## 7. Workstream F — production security readiness

Observed on this host with a real `bwrap` sandbox (non-root UID, single UID map):

| Control | Observation | Status |
|---|---|---|
| Non-root | `uid=10001 gid=10001`, `/etc/shadow` unreadable | PASS |
| Capabilities | `CapEff: 0000000000000000` (`--cap-drop ALL`) | PASS |
| Privilege gain | `NoNewPrivs: 1` | PASS |
| Namespaces | user/pid/ipc/uts/cgroup via `--unshare-*`; `/proc/1` is `bwrap` | PASS |
| Read-only root | rootfs bound read-only | PASS |
| seccomp | `Seccomp: 0` in the bwrap harness | **NOT ENFORCED** |
| AppArmor | `/proc/self/attr/current` → `unconfined` | **NOT ENFORCED** |
| Network egress | `--unshare-all` gives loopback only, but the runtime path needs host loopback for the proxy/gateway; no egress allowlist exists without an OCI network policy | **NOT ENFORCED** |
| Multi-UID mapping | `newuidmap`/`newgidmap` absent → single UID mapping only | **BLOCKED** |
| OCI lifecycle | no container runtime | **BLOCKED** |
| Secrets | sandbox env allowlist excludes `DATABASE_URL`, `AUTH_SECRET`, provider keys; only scoped sandbox tokens (unit-tested) | PASS |
| Cross-user tokens | forged token `401`; A→B `401`; gateway scopes to the sandbox's single run (M9-A.1 + M9-B DB suites) | PASS |

The bwrap harness is a development fallback, not OCI isolation. Production
remains gated on an OCI runtime with `newuidmap`, seccomp/AppArmor profiles and
a default-deny egress policy.

## 8. Evaluation

Dataset v1.1.0: 16 papers, 48 chunks, 64 cases (50 tuning + 14 held-out).
Real PostgreSQL + real BGE-M3 + real Qdrant 1.20.3. K=8 except the synthesis
policy (K=12 for synthesis questions).

| Mode | All R | MRR | Zero-result | Mean candidates |
|---|---|---|---|---|
| Dense | 0.877 | 0.776 | 0.00 | 8.0 |
| Hybrid (natural) | 0.865 | 0.736 | 0.00 | 8.0 |
| Hybrid keyword | 0.877 | 0.740 | 0.00 | 8.0 |
| **Hybrid synthesis (production policy)** | **0.889** | 0.737 | 0.00 | 8.8 |
| Lexical keyword probe | 0.830 | 0.667 | 0.00 | 6.5 |
| **Lexical natural (M9-B.2 planner)** | **0.830** | 0.656 | **0.00** | 6.3 |
| Multi-aspect (rejected) | 0.860 | 0.718 | 0.00 | 8.0 |

Held-out: dense 0.917, hybrid 0.917, synthesis 0.958, lexical natural 0.917,
multi-source synthesis 1.000.

Citation integrity: 57/57 canonical; forged handle rejected; revoked membership
rejected. Insufficient evidence: 7/7 refused with no citations. Claim support
(keyword heuristic): 72/81 (88.9%), 0 unsupported-keyword citations, 9 retrieval
misses.

## 9. Failures and corrections

1. **codeload truncation** — retry loop with stall detection; archive has no
   range support, so partial transfers cannot be resumed. Documented as the
   blocking dependency.
2. **Aspect decomposition did not work** — measured, rejected and removed from
   the Agent; the negative result is kept in the evaluation harness.
3. **Coverage floors hurt recall** — measured at ≥2 and ≥3 terms; the planner
   uses plain OR.
4. **Widened `limit` broke an existing boundary test** — the test asserted
   `limit: 9` is rejected. Updated to assert the new documented ceiling (12)
   instead of weakening the bound.
5. **Probe scripts imported `@prisma/client` from `/tmp`** — moved under
   `apps/web/eval/m9b1` while measuring, then deleted.

## 10. Git delivery

| Item | SHA |
|---|---|
| Feature commit | `c06b312b1c74ccf9727a96da132218b05b5df8aa` |
| Remote feature | `c06b312b1c74ccf9727a96da132218b05b5df8aa` |
| Merge commit (`--no-ff`) | `d07f107d66e82a6ad2d50692b329e90721f7eab5` |
| Post-merge tree equality | `84b01837355a38f962ffd6a7c48df579269e7a58` |
| Final remote `main` | docs-only metadata commit; exact SHA in the delivery response |

Post-merge verification: web **1483 passed / 490 skipped**, core **233
passed**, `git diff --check` clean, worktree clean.
