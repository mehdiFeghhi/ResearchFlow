# M9-B.3 — Runtime Portability, Operational Reliability & Security Closure — Execution Log

**Date:** 2026-12-12
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m4`
**Baseline:** `main` at `c5bbb5d3309ef4d7a6449c95184fe5a7c3c4b113` (M9-B.2)
**Feature branch:** `feat/m9b3-runtime-closure`
**Scope:** M9-B.3 only. M9-C/C2, M9-D, M10 and External Research were not started.

---

## 0. Safety baseline

| Item | Observed |
|---|---|
| Branch before work | `main` |
| HEAD before work | `c5bbb5d3309ef4d7a6449c95184fe5a7c3c4b113` |
| Upstream | `origin/main`, same SHA |
| Working tree | clean |
| Worktrees | `paper-viewer` (`ff0436b`, 14 unrelated changes) and `paper-viewer-m5…m8` preserved |
| Concurrent work | none inside `paper-viewer-m4` |

No reset, clean, broad restore, unsafe stash, force push, `git add .` or `git add -A`
was used. Every file was staged explicitly.

## 1. Environment audit (Phase 0)

| Item | Value |
|---|---|
| OS / kernel | Pop!_OS 22.04 LTS, `6.17.9-76061709-generic` x86_64 |
| Container runtimes | `docker`, `podman`, `buildah`, `nerdctl`, `ctr`, `runc`, `crun` **absent** |
| bubblewrap | `0.6.1` (`/usr/bin/bwrap`, not setuid) |
| `newuidmap` / `newgidmap` | **absent** (`/etc/subuid` has `mehd:100000:65536`, unusable) |
| User namespaces | `max_user_namespaces=125736` |
| Cgroups | cgroup2fs |
| Disk / memory | `/` 27 GB free, `/home` 2.1 GB free; 30 GB RAM, RTX 4050 6 GB |
| Python | system 3.10.12; uv-managed **3.14.0** |
| uv | 0.9.4 |
| Ollama | 0.40.21; `qwen3:8b`, `gemma3:4b`, `enterprise-ai:latest` |
| Qdrant | 1.20.3 (`0e7061a7ad2e0660ca7507ad154eb2e95e6f51c6`) on `127.0.0.1:6333` |
| Embedding service | BGE-M3 revision `5617a9f61b028005a4858fdac845db406aefb181` on `127.0.0.1:8001` |
| PostgreSQL | 16 on `127.0.0.1:5432` |
| Hosted provider credential | none |

### 1.1 Network measurements

| Target | Observation |
|---|---|
| `github.com` | 200 after 9–13 s |
| `codeload.github.com/.../tar.gz/<sha>` | 429 and truncated transfers (9–53 MB) with no `Range` support |
| `git clone --depth 1` | stalls at ~4 MB; partial clone stalls before the first tree |
| `ghproxy.net`, `gh-proxy.com`, `ghfast.top` | 429 / 403 |
| `raw.githubusercontent.com` | 200; ~1 s per file after the first request, intermittent 429 |
| `cdn.jsdelivr.net/gh/...` | 200; usable fallback |
| `pypi.org/simple` | ~42 s per page or timeout |
| `files.pythonhosted.org` | reachable but frequently stalls; IPv6 has no route (DNS returns IPv6 first) |

**Key discovery:** this host resolves IPv6 first with no working IPv6 route.
Python's `urllib` and `curl` without `-4` hang for minutes per request. Forcing
IPv4 (and reusing the connection) made the source fetch and wheel downloads
usable.

## 2. Phase A — source acquisition

The pinned source is `v1.0.0` → `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`
(verified through the annotated tag object `c53eb4ed1981d8343aa7f64dbdf2444b3628a7a1`).

Acquisition path:

1. The GitHub **tree API** was walked for the directories the gateway runtime
   needs (root modules, `agent`, `gateway`, `hermes_cli`, `plugins`, `providers`,
   `tools`, `locales`, …), producing a 7,214-blob manifest.
2. Each blob was fetched from `raw.githubusercontent.com` (primary) or
   `cdn.jsdelivr.net` (fallback) with keep-alive IPv4 connections.
3. **Every file was verified against its git blob SHA** after download.

Result: **7,213 / 7,214 files match the pinned commit byte-for-byte**; the only
difference is `uv.lock` (see §3). Total 85,737,074 bytes. The tree lives at
`/var/tmp/m9b3/hermes-src` (relocated out of `/tmp` so the sandbox can mount a
private `/tmp`).

## 3. Phase A — dependency installation

`uv 0.9.4` cannot parse the newer lock metadata (`certifi = false` and
`exclude-newer = "3 days"`). The local copy normalizes only the boolean to a
no-cutoff timestamp; `--frozen` never re-resolves, so the pinned versions are
unchanged. `exclude-newer` remains a parse warning and is not used.

The network truncated large wheels. The installer was driven iteratively:

- `uv sync --frozen --offline` reports the next missing artifact;
- the exact URL is fetched with `curl -4 --http1.1` (resumable, stall-detected);
- the wheel is verified as a valid zip;
- the lock URL is redirected to the local copy (same artifact, same SHA256).

**40 wheels** were supplied this way; the rest came from the uv cache. Final
inventory: **77 packages**, recorded in `M9-B3-DEPENDENCIES.txt`.

Verification:

```text
hermes --version  -> Hermes Agent vunknown (2026.9.24), Python 3.14.0, OpenAI SDK 2.54.0
hermes plugins doctor researchflow_hermes
  -> researchflow_hermes 1.1.0 (standalone)
  -> OK: runtime discovery, manifest parsing, import, and registration passed
  -> registrations: 13 tool(s), 0 hook(s)
```

`hermes doctor` warns that the bundled SQLite 3.50.4 is affected by the WAL-reset
bug; Hermes falls back to `journal_mode=DELETE`. This is an upstream runtime
property, not a ResearchFlow defect.

## 4. Phase C/D — sandbox and full path

Hermes was started by the existing `ProcessSandboxDriver` (development harness,
explicitly enabled with `AGENT_ALLOW_INSECURE_LOCAL_SANDBOX=true`), wrapped in a
bubblewrap launcher that adds the strongest isolation this host can enforce:

```text
--unshare-user --unshare-pid --unshare-ipc --unshare-uts --unshare-cgroup
--uid 10001 --gid 10001 --cap-drop ALL --die-with-parent --new-session
--ro-bind /usr /lib /lib64 /bin /etc <runtime> <uv-python>
--tmpfs /tmp --bind <HERMES_HOME> <HERMES_HOME> --proc /proc --dev /dev
```

The functional profile keeps the host network namespace because the runtime must
reach the LLM Proxy and Tool Gateway on loopback. The strict profile adds
`--unshare-net`.

### 4.1 Defects found and fixed during the real run

1. **Tool deferral bridge.** Hermes deferred all 13 tools behind a
   `tool_search`/`tool_call` meta-tool; Qwen3 called `tool_call` with the wrong
   arguments (`{"query": …}` instead of `{"calls": …}`) and looped. Fix:
   `tools.tool_search.enabled: off` in the generated sandbox config, so the
   small, fixed read-only toolset is eager. Test added in
   `sandbox/policy.test.ts`.
2. **Citation markers.** The model emitted `(E1)` and `**E1**`; the grounding
   parser accepted only `[E1]`. Fix: normalize parenthesized and bold handles to
   `[E1]`, still validating every handle against the run ledger. Tests added.
3. **Persian/CJK tool results were escaped.** The plugin used
   `json.dumps` with the default `ensure_ascii=True`, so the model received
   `\u06cc…` instead of Persian words and could not read the evidence. Fix:
   `_model_json` uses `ensure_ascii=False`. Test added.
4. **Model-supplied scope id.** Qwen3 passed the paper *title* as `scopeId`,
   producing `PAPER_NOT_FOUND`. Fix: when the conversation is paper/project
   scoped, that server-controlled scope is authoritative; the model cannot widen
   or substitute it. DB test added.
5. **Persian output language.** Qwen3 answered Persian questions in English.
   Fix: a language directive in the run instructions and a short hint next to
   the question when the message contains Arabic-script characters. Unit test
   added.
6. **`/health` is unauthenticated.** Verified that Hermes exposes liveness
   without a token while `/v1/runs/*` returns 401 without/with a forged or
   cross-user token. The isolation probes were corrected to test the data plane.

## 5. Phase E — lifecycle

| Scenario | Result |
|---|---|
| SSE replay | 114 events; resume from `Last-Event-ID: 5` returned seq 6–113, **0 duplicates**, contiguous |
| Cancellation | run observed RUNNING, `POST /cancel` 200, final status **CANCELLED** |
| Runtime kill | sandbox SIGKILLed while RUNNING → run **PAUSED** (never SUCCEEDED) |
| Recovery | next run re-provisioned a new sandbox (pid `208088`, endpoint `:40345`) and **SUCCEEDED**; first conversation history intact |
| Idempotency | `createMessageAndRun` rejects a second live run; event ingestion is unique on `(runId, source, hermesEventSeq)` (re-run DB suite) |

## 6. Phase G — cross-user isolation (15/15)

| Check | Result |
|---|---|
| A data endpoint with A token | 200 |
| A data endpoint with B token / forged / none | 401 / 401 / 401 |
| B data endpoint with A token | 401 |
| A cannot read B's Hermes run | 404 |
| B cannot read A's Hermes run | 404 |
| A token cannot use B session at the Tool Gateway | 404 `Session not found` |
| B cannot read/create in A workspace | 404 |
| B cannot read A conversation/run | 404 |
| B workspace corpus | 0 chunks; A has 48 |

## 7. Phase F — browser E2E

`apps/web/tests/agent-m9b3-runtime.spec.ts`, Chromium, real app + worker + Hermes
+ Qwen3: **4/4 passed in 3.4 minutes**:

1. English evidence-backed answer with rendered citations and reload persistence.
2. Persian paper-scoped answer, RTL `<html dir="rtl">`, Persian heading, citation,
   reload persistence.
3. Insufficient evidence stated with zero citations.
4. Second user is redirected to `/no-access` for the first user's workspace.

## 8. Phase H — regression

| Suite | Result |
|---|---|
| Web unit/component/route | **1487 passed**, 491 skipped (178 files) |
| Core | **233 passed** |
| DB package | **110 passed**, 205 DB-gated skipped |
| Storage | **2 passed** |
| Agent DB suites (foundation, research, LLM proxy, worker, policy, registry, answer, context) | **71 passed** |
| Retrieval V2 DB + live Qdrant | **39 / 39** |
| Plugin | 8 tests, 1 skipped |
| Runtime initializer | 2 passed |
| Typecheck (all packages) | passed |
| Production build | passed |
| Prisma validate | passed |
| `git diff --check` | passed |

## 9. Failures and corrections

| # | Failure | Correction |
|---|---|---|
| 1 | IPv6-first DNS with no IPv6 route hung every download | Force IPv4 + keep-alive; documented |
| 2 | `codeload` 429/truncation, `git clone` stalls | Tree-API + per-file fetch with git-blob verification |
| 3 | uv 0.9.4 cannot parse the newer lock | Normalize `certifi = false` only; pins/hashes unchanged |
| 4 | 40 wheels missing/truncated | Resumable curl + zip verification + local URL redirect |
| 5 | Tool deferral made the model call a meta-tool wrongly | Disable `tool_search` (eager 13 tools) |
| 6 | `(E1)` / `**E1**` not parsed | Normalize markers, keep ledger validation |
| 7 | `ensure_ascii=True` hid Persian text from the model | `ensure_ascii=False` |
| 8 | Model used a title as `scopeId` | Pin conversation scope server-side |
| 9 | Qwen3 answered Persian in English | Language directive + input hint |
| 10 | Replay probe counted the terminal `done` frame | Ignore non-seq frames in the probe |
| 11 | Isolation probe tested unauthenticated `/health` | Test `/v1/runs/*` data plane |

## 10. Blocked items

1. **OCI image `1.0.0-rf.2`** — no container runtime and no `newuidmap`; not built,
   no digest, no image SBOM, no vulnerability scan.
2. **OCI isolation / seccomp / AppArmor / default-deny egress** — not enforceable
   on this host; bwrap is a development fallback only.
3. **Hosted provider** — no credential.
4. **Multi-UID user namespace** — `newuidmap`/`newgidmap` absent; single UID map.

## 11. Git delivery

| Item | SHA |
|---|---|
| Feature commit | `e62a2f3929da13da46a3503c89ffebbb519511d7` |
| Remote feature | `e62a2f3929da13da46a3503c89ffebbb519511d7` |
| Merge commit (`--no-ff`) | `1cf1ef02ffaaa80498e48f01dc4656e9c03110a3` |
| Post-merge tree equality | `9d2cc15c7d0586d68e927208779cd282e14de10e` |
| Final remote `main` | docs-only metadata commit; exact SHA in the delivery response |

Post-merge verification: web **1487 passed / 491 skipped**, core **233 passed**,
`git diff --check` clean, worktree clean.
