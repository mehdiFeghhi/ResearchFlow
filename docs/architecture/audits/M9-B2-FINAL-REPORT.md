# M9-B.2 — Hermes Runtime Recovery & End-to-End Operational Closure — Final Report

**Verdict:** `BLOCKED` — runtime, image and full end-to-end closure are blocked by
this host; lexical retrieval, multi-source retrieval and the production-security
assessment are complete and measured.
**Date:** 2026-12-12
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m4`
**Baseline:** `main` at `ad5ce82a73ba1bc0a511929d54100a21ff4b4c86` (M9-B.1)
**Pinned Hermes:** v1.0.0, `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`
**Plugin:** `researchflow_hermes` 1.1.0 (13 read-only tools)

---

## 1. Executive summary

M9-B.2 set out to recover the Hermes runtime, rebuild the final image and prove
the complete browser → Agent → Hermes → LLM Proxy → model → Tool Gateway →
PostgreSQL → SSE path. **That chain could not be recovered on this host:**

- there is no container runtime (`docker`, `podman`, `buildah`, `runc`, `crun`
  are all absent) and no setuid `newuidmap`/`newgidmap`;
- the pinned Hermes source archive cannot be downloaded: codeload transfers
  stall at 9–53 MB, ignores `Range`, and no proxy/mirror is reachable.

Those three workstreams are **BLOCKED**, not passed. No image digest, SBOM or
full-Hermes trace is claimed.

The independent workstreams did complete, with real measurements on real
infrastructure:

1. **Natural-language lexical retrieval is fixed.** The root cause was
   `websearch_to_tsquery`'s AND of function words (21 terms → 0 matches). A
   strict-then-relaxed planner now makes the lexical channel answer natural
   questions: recall **0.000 → 0.830** with a **0.00 zero-result rate**, on the
   same corpus, plus a held-out split.
2. **Multi-source retrieval was diagnosed and improved.** The misses are
   dominated by top-K truncation (gold chunks at rank 9–14). Query
   decomposition was implemented, measured and **rejected** (it lowers recall).
   The supported fix — a synthesis-aware evidence window (K=12 for comparison
   questions) — raises multi-source recall **0.617 → 0.650** (tuning) and
   **0.833 → 1.000** (held-out), and overall recall **0.865 → 0.889**.
3. **Production security readiness is assessed with real probes.** The bwrap
   fallback gives non-root, no capabilities, `NoNewPrivs`, read-only root and
   namespaces, but **no seccomp, no AppArmor, no egress policy and no OCI
   lifecycle**. The production gates remain open and are documented exactly.

## 2. Baseline Git state

| Item | Value |
|---|---|
| Branch | `main` |
| HEAD | `ad5ce82a73ba1bc0a511929d54100a21ff4b4c86` |
| Upstream | `origin/main` at the same SHA |
| Worktree | clean |
| Unrelated worktree | `paper-viewer` at `ff0436b`, 14 changes preserved |
| Feature branch | `feat/m9b2-runtime-recovery` |

No reset, clean, broad restore, unsafe stash, force push, `git add .` or
`git add -A` was used.

## 3. Runtime recovery evidence

| Probe | Result |
|---|---|
| `docker`/`podman`/`buildah`/`nerdctl`/`ctr`/`runc`/`crun` | absent |
| `bwrap` | 0.6.1 (not setuid) |
| `newuidmap`/`newgidmap` | absent; `/etc/subuid` entry exists but cannot be used |
| `max_user_namespaces` | 125736 |
| cgroups | cgroup2fs |
| Python 3.14 | installed via `uv` (`cpython-3.14.0-linux-x86_64-gnu`) |
| Hermes source | **not obtained** (see §4) |
| Hermes installation | none |
| Sandboxes started | 0 |

The M9-B.1 host restart removed the podman/bwrap store and the pinned rootfs;
nothing was assumed to survive.

## 4. Sandbox isolation evidence

The only executable isolation primitive is bubblewrap. A real probe
(`--unshare-user --unshare-pid --unshare-ipc --unshare-uts --unshare-cgroup
--cap-drop ALL --uid 10001 --gid 10001`) observed:

| Property | Observation |
|---|---|
| Identity | `uid=10001 gid=10001`; `/etc/shadow` unreadable |
| Capabilities | `CapEff: 0000000000000000` |
| Privilege gain | `NoNewPrivs: 1` |
| PID/IPC/UTS/cgroup/user namespaces | isolated; `/proc/1` is `bwrap` |
| UID mapping | single mapping only (no setuid `newuidmap`) |
| seccomp | `Seccomp: 0` |
| AppArmor | `unconfined` |
| Network | `--unshare-all` yields loopback only, but the real runtime path needs host loopback for proxy/gateway; no egress allowlist exists |

**Two-user sandbox isolation was not verified live** because no runtime could be
started. It remains verified at the code/test level (per-sandbox tokens, one
sandbox per user, forged token `401`, A→B `401`, gateway scoping) from the
M9-A.1/M9-B suites, which were re-run (§19).

## 5. Final Hermes image build result

**BLOCKED.** No `1.0.0-rf.2` image was built.

Build prerequisites that failed:

1. **Source download.** `codeload.github.com/.../tar.gz/<pinned-sha>` produced
   complete transfers of 9.7 MB and 52.9 MB (truncated, `gzip: unexpected end
   of file`), then 7.8 MB, 9.8 MB and 313 bytes. A `Range: bytes=0-0` request
   returns `200` with the full body, so the archive cannot be resumed. GitHub
   `archive/` and API tarball endpoints behave the same. `git clone --depth 1`
   reached 4 MB once and then stalled; a second attempt made no progress in
   17 minutes. `ghproxy.net`, `gh-proxy.com` and `ghfast.top` return 429/403.
2. **No OCI runtime.** Even with the source, there is no runtime to build or run
   the image.
3. **PyPI index.** `pypi.org/simple/<pkg>` takes ~42 s per page and often times
   out, so a full `uv sync` would be unreliable.

The PyPI project `hermes-agent` is a different artifact (`0.19.0`,
`requires_python <3.14`) and was rejected as a substitute for the pinned commit.

## 6. Image digest

Not produced. The M9-A.1 digest
`sha256:23faa6d72152659bfbd9813881ed89f51350b73497e387f093ce21a8a9164b45`
belongs to `1.0.0-rf.1` and is **not** evidence for `rf.2`.

## 7. SBOM and license results

Not produced for `rf.2`. The Dockerfile still writes `uv pip freeze` to
`/opt/researchflow/sbom.txt` and fails the build if the upstream MIT notice is
missing. Plugin contract tests on the host still report 13 tools and 0 hooks.

## 8. Real Ollama model and version

| Item | Value |
|---|---|
| Runtime | Ollama on `127.0.0.1:11434` |
| Model | `qwen3:8b`, 8.2B, Q4_K_M |
| Alternatives present | `gemma3:4b`, `enterprise-ai:latest` |
| GPU | RTX 4050 Laptop, 6 GB |
| Usage | **not exercised in M9-B.2** (no Hermes runtime) |

## 9. Full Hermes-to-provider request trace

**Not run.** The last real trace is M9-B.1's LLM-Proxy-only validation
(qwen3:8b tool call, 265 tokens persisted, 30 SSE frames, override `400`,
forged token `401`, no key leakage). It is not re-claimed here as a full
Hermes path.

## 10. English and Persian live streaming results

**Not run** (no runtime). The Persian/RTL browser test from M9-B.1 remains the
latest Persian UI evidence; it used a seeded canonical message, not a live run.

## 11. Agent tool execution evidence

**Not re-run live.** The 13-tool catalog, strict schemas, read-only side effects,
identity-field rejection and Tool Gateway authorization remain covered by the
re-run M9-B DB suite (19/19) and the tool catalog tests (8/8).

## 12. Event persistence and SSE replay

**Not re-run live.** Covered by the M9-B DB suite (`AgentRunEvent`, SSE replay,
cancellation) which passed again in this milestone.

## 13. Lexical retrieval root-cause analysis

`DocumentChunk.searchVector` is `to_tsvector('simple', searchText)`.
`websearch_to_tsquery('simple', normalizedQuestion)` ANDs every term:

```text
'how' & 'does' & 'the' & 'hybrid' & 'retrieval' & 'method' & 'combine' &
'lexical' & 'and' & 'dense' & 'results'      → 0 chunks
```

The OR form of the same content terms returns 14 chunks. The index, the M2
normalizer (including Persian folding), the GIN plan and the chunk corpus are
healthy; the conjunction of function words is the failure.

Coverage floors were measured and rejected:

| Relaxed query | Zero-result | Recall@8 | MRR |
|---|---|---|---|
| OR, no floor | 0/45 | 0.807 | 0.677 |
| OR, ≥2 terms | 6/45 | 0.622 | 0.614 |
| OR, ≥3 terms | 22/45 | 0.374 | 0.411 |

## 14. Lexical retrieval before/after metrics

Same dataset, same corpus, same K=8, real PostgreSQL:

| Metric | M9-B.1 (natural question) | M9-B.2 |
|---|---|---|
| Zero-result cases | 45/45 | **0/45** |
| Recall@8 | 0.000 | **0.807** (tuning) / **0.917** (held-out) |
| MRR | 0.000 | 0.633 (tuning) / 0.741 (held-out) |
| Mean candidates | 0.0 | 6.1 |

Keyword probe unchanged (0.807 tuning / 0.917 held-out), so exact-match and
keyword behaviour was preserved. The planner runs the strict query first and
only falls back when it matches nothing.

## 15. Dense and hybrid retrieval metrics

Dataset v1.1.0: 16 papers, 48 chunks, 64 cases (50 tuning + 14 held-out). Real
BGE-M3 + Qdrant 1.20.3. K=8 unless stated.

| Mode | All R | MRR | Zero | Mean candidates |
|---|---|---|---|---|
| Dense | 0.877 | 0.776 | 0.00 | 8.0 |
| Hybrid (natural) | 0.865 | 0.736 | 0.00 | 8.0 |
| Hybrid keyword | 0.877 | 0.740 | 0.00 | 8.0 |
| **Hybrid synthesis (production policy)** | **0.889** | 0.737 | 0.00 | 8.8 |
| Lexical keyword probe | 0.830 | 0.667 | 0.00 | 6.5 |
| Lexical natural (new planner) | 0.830 | 0.656 | 0.00 | 6.3 |
| Multi-aspect (rejected experiment) | 0.860 | 0.718 | 0.00 | 8.0 |

By split:

| Mode | Tuning R | Held-out R |
|---|---|---|
| Dense | 0.867 | 0.917 |
| Hybrid | 0.852 | 0.917 |
| Hybrid synthesis | 0.870 | 0.958 |
| Lexical natural | 0.807 | 0.917 |

RRF: 57/57 keyword-hybrid answer cases contained items from both channels.
Lexical found a gold chunk dense missed in 47 cases (set level).

## 16. Multi-source retrieval diagnosis

Gold-chunk ranks at depth 50 on the real corpus:

```text
multi-01  rag-method@2   dpr-method@14
multi-03  transformer-arch@12  bge-multilingual@1
multi-04  rag-limit@5    dpr-limit@13   bge-limit@25
multi-05  gnn-method@1   dpr-method@12
multi-06  dpr-results@9  fa-hybrid-eval@3  faith-results@8
multi-07  fa-extract-limit@9  parsbert-limit@1
ho-multi-03  splade-method@2  colbert-method@22
```

The dominant failure is **candidate-window truncation** (rank 9–14 at K=8); a
minority are genuine ranking misses (17–30). It is not an authorization,
citation-validation or context-assembly failure, and it is not caused by the
retrieval pipeline losing the chunk.

## 17. Multi-source improvements and metrics

**Rejected:** deterministic aspect decomposition + RRF merge.

| Strategy | All R | Tuning multi R | Held-out multi R |
|---|---|---|---|
| Primary hybrid K=8 | 0.865 | 0.617 | 0.833 |
| RRF merge, no cap | 0.860 | 0.641 | 0.833 |
| RRF merge, cap 2 | 0.836 | 0.654 | — |
| Primary-first + aspects | 0.865 | 0.667 | 0.833 |

**Shipped:** synthesis-aware evidence window.

| K | All R | Tuning multi R | Held-out multi R |
|---|---|---|---|
| 8 | 0.865 | 0.667 | 0.833 |
| 10 | 0.883 | 0.667 | 0.833 |
| **12** | **0.915** | **0.769** | **1.000** |
| 16 | 0.939 | 0.833 | 1.000 |

The Agent now accepts `limit` up to 12, defaults the per-search window to 12 for
synthesis questions (comparison/synthesis markers, English + Persian) and keeps
5 for single-topic questions. The run evidence budget (40), result-size bound
and read-only tool set are unchanged. Evaluated mode: `hybrid_synthesis`
(0.889 overall, 0.650 tuning multi-source, 1.000 held-out multi-source).

## 18. Security test results

| Check | Result |
|---|---|
| Non-root sandbox identity | PASS (probe) |
| Capabilities dropped | PASS (probe) |
| `NoNewPrivs` | PASS (probe) |
| Read-only root / restricted mounts | PASS (probe) |
| seccomp | **NOT ENFORCED** (bwrap harness) |
| AppArmor | **NOT ENFORCED** (`unconfined`) |
| Network egress allowlist | **NOT ENFORCED** |
| OCI lifecycle / multi-UID mapping | **BLOCKED** (no runtime, no `newuidmap`) |
| Sandbox env excludes DB/provider secrets | PASS (unit test + code) |
| Forged sandbox token | PASS (`401`) |
| Cross-user sandbox token | PASS (`401`) |
| Cross-workspace / PRIVATE ownership | PASS (M9-B DB suite) |
| Membership revocation | PASS (evaluation + DB suite) |
| Prompt-injection containment | PASS (DB suite) |
| Forged/stale evidence | PASS (evaluation + DB suite) |
| Provider key isolation | PASS (M9-B.1 proxy evidence; not re-run) |

## 19. Browser E2E results

| Scenario | Result |
|---|---|
| Persian/RTL UI (M9-B.1, real app + PostgreSQL) | 1/1 passed (historical) |
| Live Hermes English/Persian streaming | **Not run** — no runtime |
| Cross-user browser isolation | **Not re-run** — no runtime |

## 20. Production security gate matrix

| Gate | Status | Required prerequisite |
|---|---|---|
| OCI runtime start | BLOCKED | Docker/Podman host with registry access |
| setuid `newuidmap`/`newgidmap` | BLOCKED | install setuid helpers or use a single-UID policy |
| Non-root UID | PASS (bwrap) | re-verify in OCI |
| Capability drop / `no-new-privileges` | PASS (bwrap) | re-verify in OCI |
| Read-only rootfs | PASS (bwrap) | re-verify in OCI |
| seccomp profile | NOT ENFORCED | OCI `--security-opt seccomp=…` |
| AppArmor profile | NOT ENFORCED | host profile + OCI option |
| Default-deny egress | NOT ENFORCED | OCI network policy / proxy |
| Resource limits | PASS (bwrap rlimits) | re-verify in OCI |
| Secret isolation | PASS | keep token-only env |

## 21. Exact test counts

| Suite | Result |
|---|---|
| Web unit/component/route | **1483 passed**, 490 skipped (177 files, 46 skipped) |
| Core | **233 passed** |
| DB package | **110 passed**, 205 DB-gated skipped |
| Storage | **2 passed** |
| Agent DB suites (foundation 14, research 19, LLM proxy 5, worker 8) | **46 passed** |
| Sandbox policy | **8 passed** |
| Tool catalog | **8 passed** |
| Retrieval V2 DB + live Qdrant | **39/39** |
| Plugin host | 7 tests, 1 skipped |
| Runtime initializer | **2 passed** |
| Typecheck/lint (all packages) | passed |
| Production build | passed |
| Prisma validate | passed |
| `git diff --check` | passed |

One parallel web run had a single transient failure while the evaluation
harness was running; two immediate reruns passed 1483/1483.

## 22. Real versus mocked

| Area | Real | Not real / not run |
|---|---|---|
| PostgreSQL | yes | — |
| BGE-M3 embeddings | yes (exact model + revision) | — |
| Qdrant dense retrieval | yes (1.20.3) | — |
| Hybrid + RRF | yes | — |
| Lexical planner | yes, real corpus | — |
| Multi-source measurement | yes, real corpus + held-out | — |
| bwrap isolation probes | yes | — |
| Hermes runtime | — | **not available** |
| Hermes image | — | **not built** |
| Full Hermes → provider | — | **not run** |
| Hosted provider | — | **no credential** |
| OCI / seccomp / AppArmor / egress | — | **not enforceable here** |

## 23. Remaining limitations

1. Hermes runtime not recovered; no image, digest or SBOM.
2. Full Hermes → LLM Proxy → model path not revalidated.
3. Hosted-provider validation blocked (no credential).
4. Live Persian streaming and cross-user browser isolation not re-run.
5. OCI, seccomp, AppArmor and egress gates remain open.
6. Hybrid at K=8 has slightly lower MRR than dense (0.736 vs 0.776) because the
   relaxed lexical channel adds some lower-ranked candidates; the synthesis
   window recovers overall recall (0.889 vs 0.877).
7. Multi-source retrieval is still the weakest category (0.650 tuning) and
   includes genuine ranking misses beyond rank 12.
8. Claim support is a keyword heuristic, not entailment (72/81).
9. Persian non-Agent namespaces still fall back to English (unchanged).

## 24. Production readiness assessment

Retrieval, citations and evidence grounding are production-shaped and now
measured on a held-out split. The runtime is **not** production-ready: there is
no image, no OCI isolation, no seccomp/AppArmor, no egress policy and no
verified full-provider path. M9-B.2 does not weaken any gate and does not claim
production readiness.

## 25. Recommendation for M9-C

Do not start M9-C yet. First:

1. Build and scan `researchflow/hermes-agent:1.0.0-rf.2` on a host with registry
   access; record digest and SBOM.
2. Run the full Hermes → LLM Proxy → hosted model path, including Persian
   streaming and cross-user isolation.
3. Enforce seccomp/AppArmor/egress and a setuid-`newuidmap` OCI start.
4. Reuse `M9-B2-EVALUATION.json` as the retrieval regression baseline, keeping
   the lexical planner and synthesis window.

## 26. Commit, merge, and remote SHAs

| Item | SHA |
|---|---|
| Feature branch | `feat/m9b2-runtime-recovery` |
| Feature commit | `c06b312b1c74ccf9727a96da132218b05b5df8aa` |
| Remote feature | `c06b312b1c74ccf9727a96da132218b05b5df8aa` |
| Merge commit (`--no-ff`) | `d07f107d66e82a6ad2d50692b329e90721f7eab5` |
| Post-merge tree equality | `84b01837355a38f962ffd6a7c48df579269e7a58` (feature = main) |
| Final remote `main` | docs-only metadata commit containing this table; exact SHA in the delivery response |

No force push, reset, clean, broad restore, unsafe stash, `git add .` or
`git add -A` was used.
