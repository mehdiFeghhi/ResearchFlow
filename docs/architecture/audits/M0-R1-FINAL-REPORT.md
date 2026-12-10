# M0-R1 — Final Report

**Status:** `PASS WITH DOCUMENTED LIMITATIONS`
**Date:** 2026-12-11
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m4`
**Phase:** M0-R1 — Hermes Adoption, Customization & ResearchFlow Integration Architecture
**Implementation status:** **Not started.** Documentation only.

**Canonical package:**

- `docs/architecture/HERMES-INTEGRATION-ARCHITECTURE.md`
- `docs/architecture/HERMES-CUSTOMIZATION-STRATEGY.md`
- `docs/architecture/audits/M0-R1-HERMES-ASSESSMENT.md`
- `docs/architecture/audits/M0-R1-EXECUTION-LOG.md`
- `docs/architecture/audits/M0-R1-FINAL-REPORT.md`

---

## 1. Initial Git state

| Item | Value |
|---|---|
| Worktree | `/home/mehd/Researcher_Lab/paper-viewer-m4` |
| Branch | `main` |
| HEAD | `717cbb3d051e6b2ddcdf179fcd05f97afa3dfca4` |
| Upstream | `origin/main` = same SHA; 0/0 divergence |
| Staged | none |
| Unstaged tracked | none |
| Untracked | none |
| Other worktrees | `paper-viewer` dirty at `ff0436b`; M5/M6/M7/M8 clean at their feature SHAs |

No reset, clean, broad restore, unsafe stash, force push or branch switch of another worktree was performed.

---

## 2. Exact Hermes project and version inspected

| Item | Value |
|---|---|
| Project | **Hermes Agent** by Nous Research |
| Repository | `https://github.com/NousResearch/hermes-agent` |
| Release | **v1.0.0** — “The Olympus Release” |
| Published | **2026-12-08T12:23:18Z** |
| Tag object | `c53eb4ed1981d8343aa7f64dbdf2444b3628a7a1` |
| **Pinned commit** | **`2e0157dd930767521e3f9ed1a7f61a7b59a0576d`** |
| License | **MIT**; no reuse of Nous Research’s Google OAuth client |
| Runtime | Python `>=3.11,<3.15` |
| Persistence | SQLite per profile, FTS5; no PostgreSQL backend |
| Product surfaces | CLI, TUI, Electron desktop, web dashboard, ACP, messaging gateway (25+), cron, API server |

The project identity was established from the existing D-39/ADR-033 exclusions (CLI-as-UI, Telegram, Discord, gateway, desktop, scheduler), which match this repository and no other “Hermes.”

---

## 3. Source-level findings

### 3.1 What Hermes provides

- **Agent loop:** `AIAgent` (`run_agent.py:216`) / `run_conversation` (`agent/conversation_loop.py:1823`) with retries, fallbacks, compression, prompt caching, interrupts and tool dispatch.
- **Providers:** `ProviderProfile` registry, 18+ providers, 3 API modes (`chat_completions`, `codex_responses`, `anthropic_messages`).
- **Tools:** 70+ tools, ~28 toolsets; `ToolEntry` carries schema, handler, availability check, execution timeout and max result size (`tools/registry.py:151`, `:164`, `:168`); dispatch validates args and injects `session_id`/`task_id`/`conversation_id` into handlers (`tools/registry.py:1014`, `:1031`; `tools/calls.py:316`).
- **Sessions:** SQLite + FTS5 (`persistence/sqlite/_schema_ddl.py:189`, `:261`, `:784`), lineage, compression locks, session turn leases, recovery.
- **API server:** `/v1/chat/completions`, `/v1/responses`, `/v1/runs` + events/stop/approval/clarify/resolve-unknown, `/api/sessions`, `/v1/skills`, `/v1/toolsets`, `/api/jobs` (`gateway/platforms/api_server.py:65-81`); bearer auth; multi-profile routing.
- **Plugins:** general, memory provider, model provider, context engine, image-gen, delegation, platform adapters; `ctx.register_tool` (`hermes_cli/plugins_context.py:302`); hooks; `plugins.isolation: host`.
- **Memory:** built-in `MEMORY.md`/`USER.md`; `MemoryProvider` ABC (`agent/memory_provider.py:84`) with `initialize`/`prefetch`/`sync_turn`/`get_tool_schemas`/`handle_tool_call`/`shutdown`; external providers.
- **Skills:** filesystem `SKILL.md` + scripts; bundled/optional/hub/project; curator; write approval.
- **Security:** single-tenant; OS-level isolation is the only boundary; in-process heuristics are not boundaries; profiles are not tenants; skills execute arbitrary Python at import time; plugins run with full privileges.
- **Recovery:** `interrupted`/`unknown` run statuses; `/v1/runs/{id}/resolve-unknown`; `hermes sessions recover`.

### 3.2 What Hermes does not provide

- Multi-tenant authorization or Workspace isolation.
- ResearchFlow domain tools, retrieval, citations or canonical data access.
- ResearchFlow approvals bound to a domain payload hash/expiry.
- PostgreSQL canonical persistence.
- A safe execution model for user-authored skills.
- A generic domain tool authorization layer (only availability checks).

---

## 4. Integration architecture selected

**Option C — an isolated Hermes runtime per ResearchFlow user, plus a ResearchFlow-owned integration layer.**

```text
Browser → ResearchFlow Agent API → AgentRun (PostgreSQL)
                                  → Hermes Supervisor
                                      → per-user Hermes sandbox (v1.0.0)
                                          → ResearchFlow LLM Proxy
                                          → ResearchFlow Tool Gateway
                                          → SQLite runtime store
                                  ← SSE /v1/runs/{id}/events
                                  → event bridge → AgentRunEvent mirror
```

Rejected:

- **Option A (embedded Hermes):** Python/Node mismatch; couples releases; weak sandbox.
- **Option B (one shared Hermes service):** Hermes is single-tenant; profiles are not tenants; cross-user risk.

Selected Option C preserves Hermes’ strengths and ResearchFlow’s multi-tenant security model.

---

## 5. Responsibility matrix

| Capability | Hermes | ResearchFlow | Integration |
|---|---|---|---|
| Agent runtime | Owns the loop | Product ownership | Supervisor + Runs API |
| Model execution | Owns provider transport | Workspace provider config/keys | ResearchFlow LLM Proxy |
| Conversations | Runtime transcript | Canonical conversation/messages | `hermesSessionId` mapping + mirror |
| Tools | Registry/dispatch | Domain authorization | ResearchFlow plugin + Tool Gateway |
| Skills | Skill engine | Curated prompt-only content | Curated image skills; no user code |
| Memory | MemoryProvider seam | Ownership/privacy/scopes | ResearchFlow `MemoryProvider` |
| Identity | None | Canonical user/Workspace | Tool Gateway `session_id` → run |
| Workspace context | None | Canonical Workspace | Run-bound context; revalidated |
| Retrieval | None | `retrieveCanonicalV2` | Read tools via Tool Gateway |
| Approvals | Shell heuristic | Canonical domain approvals | Two-phase ResearchFlow approvals |
| Run history | SQLite/events | Product-visible canonical | Event bridge/mirror |
| Audit | Runtime events | Canonical `AuditEvent` | Mirror + audit actions |

No duplicate ownership: Hermes owns execution; ResearchFlow owns authority and canonical state.

---

## 6. Reusable Hermes capabilities

- Agent loop, retries, fallbacks, compression, prompt caching, interrupts.
- Provider abstraction and OpenAI-compatible transport.
- Tool registry, schema validation, dispatch, timeouts, result bounds.
- Session persistence, FTS5, lineage, leases, recovery.
- Runs API with SSE, stop, approval, clarify, resolve-unknown, idempotency.
- Plugin API, hooks and `plugins.isolation: host`.
- `MemoryProvider` ABC.
- Curated skill playbooks (prompt-only subset).
- Docker/OpenShell isolation options.

## 7. Required ResearchFlow extensions

- Per-user sandbox supervisor and lifecycle.
- `researchflow_hermes` plugin package (tools, memory provider, provider profile).
- ResearchFlow Tool Gateway (authorization, context validation, domain tools, citations, bounds).
- ResearchFlow LLM Proxy (workspace config, key isolation, streaming, budget).
- Event bridge and canonical mirror (`AgentRunEvent`/`AgentStep`/`AgentToolCall`).
- Canonical Agent schema and APIs.
- Two-phase approvals and canonical write integration.
- Curated skill registry.
- Sandbox/network/security policy and image/SBOM.

---

## 8. Security findings

- Hermes is **single-tenant**; the only boundary is OS-level isolation. In-process approval gates, redaction, scanners, profiles and tool allowlists are not boundaries (`SECURITY.md:34`, `:60-63`, `:218`).
- Skills execute arbitrary Python at import time (`SECURITY.md:153`); user-authored skills are therefore not safe for v1.
- Plugins run with full agent privileges; only the signed ResearchFlow plugin is allowed.
- The API server exposes the full toolset including terminal; it must be internal-only and constrained.
- Provider keys and DB credentials must never enter Hermes; the LLM Proxy and Tool Gateway are the only paths.
- Prompt injection is contained by the tool allowlist, Tool Gateway authorization, no dangerous tools and citation validation — not by Hermes prompts.
- The selected architecture adds: per-user sandbox, non-root/read-only root, dropped caps, seccomp/AppArmor, egress allowlist, no host mounts, scoped service tokens, and a canonical audit mirror.
- Two-phase approvals prevent prompt-injection-to-write escalation; Hermes’ shell approval is not used for domain writes.

---

## 9. Persistence and execution integration

- **Canonical:** PostgreSQL `Agent`, `AgentConversation`, `AgentMessage`, `AgentRun`, `AgentStep`, `AgentToolCall`, `AgentRunEvent`, `AgentApproval`, `AgentArtifact`, memory, curated skills.
- **Runtime-local:** Hermes SQLite sessions/messages/FTS5/leases/compression; not canonical; rebuildable.
- **Mapping:** `AgentConversation.hermesSessionId`, `AgentRun.hermesRunId`, `runtimeVersion`, `runtimeStatus`, `retryOfRunId`; tool-call/step ids; event `seq`/`source`.
- **Mirror:** consume `/v1/runs/{id}/events`; append-only, idempotent; sanitized previews; no chain-of-thought.
- **Recovery:** Hermes `interrupted`/`unknown` → ResearchFlow paused/failed; `resolve-unknown` or retry; no blind write replay.
- **Cancellation:** `/v1/runs/{id}/stop`; mirror `CANCELLED`.
- **Idempotency:** `Idempotency-Key = AgentRun.id`; tool-level keys; writes reconciled.

---

## 10. Customization and upgrade strategy

- **Configuration** (toolsets, limits, memory off, API server, plugin isolation) first.
- **Standalone `researchflow_hermes` package** using the published plugin API (tools, memory provider, provider profile).
- **No fork; no core source modification.**
- Pin v1.0.0 commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`; build a ResearchFlow image; SBOM/NOTICE.
- Contract tests on every upgrade: plugin discovery, tool allowlist, `session_id`, memory lifecycle, provider proxy, Runs API, cancellation/recovery, security.
- Roll back by image tag; rebuild the session from PostgreSQL if the upstream schema changes.
- Track upstream releases/security advisories; prefer a generic upstream hook/PR over a fork.

---

## 11. Revised M9 roadmap

| Milestone | Objective | Status | First usable? |
|---|---|---|---|
| **M0** | Original decisions + docs | Complete (historical) | No |
| **M0-R1** | Hermes adoption/customization/integration architecture | Complete | No |
| **M9-A** | Hermes adoption & integration foundation: pinned image, sandbox, plugin, Tool Gateway, LLM Proxy, event bridge, schema/APIs, cancellation/recovery | Ready after approval | Foundation |
| **M9-B** | Read-only cited research copilot: read tools, retrieval, citations, UI, run timeline, E2E | Planned | **Yes** |
| **M9-C** | Memory (`USER`/`USER_WORKSPACE`) + curated prompt-only skills | Planned | No |
| **M9-C2** | Shared `WORKSPACE` memory + Workspace skills | Deferred | No |
| **M9-D** | Approval-gated writes: two-phase tools, canonical outputs, attribution, audit | Planned | No |
| **M10** | Research Journey integration | Planned | No |

**First usable release:** M9-A + M9-B.
**Write-capable release:** M9-D; M9-C optional/parallel.
**Dependencies:** M9-A → M9-B → {M9-C, M9-D}; M9-C → M9-C2; {M9-B, M9-D} → M10. No cycles.

Full scope/exclusions/acceptance: `AGENT-IMPLEMENTATION-ROADMAP.md`.

---

## 12. Updated documentation

**Created (5):**

- `docs/architecture/HERMES-INTEGRATION-ARCHITECTURE.md`
- `docs/architecture/HERMES-CUSTOMIZATION-STRATEGY.md`
- `docs/architecture/audits/M0-R1-HERMES-ASSESSMENT.md`
- `docs/architecture/audits/M0-R1-EXECUTION-LOG.md`
- `docs/architecture/audits/M0-R1-FINAL-REPORT.md`

**Updated (13):**

- `docs/architecture/AGENT-ARCHITECTURE-DECISIONS.md`
- `docs/architecture/AGENT-IMPLEMENTATION-ROADMAP.md`
- `docs/architecture/AGENT-SECURITY-CONTRACT.md`
- `docs/architecture/AGENT_RUNTIME_ARCHITECTURE.md`
- `docs/architecture/ARCHITECTURAL_DECISIONS.md`
- `docs/architecture/P0-product-decisions.md`
- `docs/architecture/DATA_MODEL.md`
- `docs/architecture/AI_RAG_ARCHITECTURE.md`
- `docs/architecture/SECURITY_DESIGN.md`
- `docs/architecture/DEVELOPMENT_ROADMAP.md`
- `docs/architecture/SYSTEM_ARCHITECTURE.md`
- `docs/architecture/audits/AGENT-SYSTEM-ARCHITECTURE-AUDIT-2026-12-11.md` (historical note)
- `docs/architecture/audits/M0-FINAL-REPORT.md` (historical note)

---

## 13. Validation results

| Check | Result |
|---|---|
| Exact Hermes source/version | PASS — v1.0.0, tag `c53eb4e`, commit `2e0157d…`, published 2026-12-08 |
| Source-level claims | PASS — file/symbol evidence recorded in the assessment |
| Licensing/dependencies | PASS — MIT; no OAuth client reuse; exact-pinned Python deps; SBOM/NOTICE required |
| Integration model | PASS — Option C selected; A/B rejected with reasons |
| Capability ownership | PASS — responsibility matrix; no duplicate ownership |
| Memory/skills compatibility | PASS — MemoryProvider adapter; curated prompt-only skills; user skills deferred |
| Security contract | PASS — Hermes trust boundary, sandbox, Tool Gateway, LLM Proxy, §25 controls |
| Revised roadmap | PASS — no cycles; M9-A/M9-B first usable |
| Cross-references | PASS — new docs and amended decisions cross-reference each other |
| Stale “Hermes deferred” statements | PASS — remaining mentions are historical and explicitly marked superseded |
| `git diff --check` | PASS |
| Full documentation diff | PASS |
| Application code/schema/migration/dependency/env/runtime change | NONE |

Commands used:

```bash
git status --porcelain=v1
git diff --name-only
git diff --check
grep -R "Hermes" docs/architecture
grep -R "model Agent" packages/db/prisma/schema.prisma
find apps/web/app -path '*agent*'
```

---

## 14. Changed files

18 documentation files total: 5 new M0-R1 docs + 13 updated architecture/audit docs. No application source, Prisma schema, migration, dependency, environment file or runtime behavior was changed.

---

## 15. Git delivery and remote verification

| Item | Value |
|---|---|
| Feature branch | `feat/m0-r1-hermes-integration` |
| Feature commit | `67847fd3a231af1f2f9eeb6c30f8ceb0fbe395fc` |
| Feature remote | `67847fd3a231af1f2f9eeb6c30f8ceb0fbe395fc` |
| Merge strategy | `git merge --no-ff` |
| Merge commit | `633a2bf656518490e88b267b5e1d7d2effa02fdc` |
| Post-merge tree equality | `80deb4c8c1d169d2f5a6b167658daac38b9f9031` (feature and `main`) |
| Remote `main` after merge | `633a2bf656518490e88b267b5e1d7d2effa02fdc` |
| Delivery-record commit | `0074b9082a5946a7815ac311b907d97b917d32f0` |
| Final remote `main` at delivery-record commit | `0074b9082a5946a7815ac311b907d97b917d32f0` (verified with `git ls-remote`; the final metadata-only record commit is reported in the final response) |

Post-merge checks: `git diff --check` PASS; working tree contains only documentation; no application code, schema, migration, dependency, environment file or runtime behavior was changed.

No force push, reset, clean, broad restore, unsafe stash or `git add .`/`-A` was used. The original dirty worktree at `paper-viewer` (`ff0436b`, 14 unrelated changes) was preserved.

---

## 16. Explicit confirmation

**No Agent runtime implementation was started.** No Hermes code was vendored, no Hermes dependency was added, and no application code, Prisma schema, migration, dependency, environment file, worker handler, API route or UI was modified. M0-R1 is an architecture and integration-planning phase only.

---

## Verdict

`PASS WITH DOCUMENTED LIMITATIONS`

The Hermes integration architecture is coherent and evidence-backed: Hermes v1.0.0 is the runtime, ResearchFlow owns authorization/domain/canonical state, and M9-A can start without building a parallel runtime. The documented limitations are non-blocking: per-user sandbox orchestration/cost, exact v1.0.0 config-key validation and `session_id` spike, user-authored skills (deferred because Hermes skills execute Python), shared Workspace memory/Workspace skills (M9-C2), and upstream plugin-API stability (pinned/contract-tested).
