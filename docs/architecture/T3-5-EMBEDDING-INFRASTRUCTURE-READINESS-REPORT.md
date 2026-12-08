# T3-5 Embedding Infrastructure — Readiness Report

**Status:** `BLOCKED — DECISION REQUIRED` (implementation not started)
**Date:** 2026-12-08
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**Prepared by:** implementation agent (read-only assessment)
**Related:** `PHASE-3-ARCHITECTURE-DECISION-REPORT.md`, `P0-product-decisions.md` §0E.2, `QDRANT_ALIGNMENT.md`, `IMPLEMENTATION_PLAN.md`, `T3-4A-SCOPE-AND-READINESS-REPORT.md`, ADR-024, ADR-031

> **This report is the only artifact created for T3-5.** No source, test, schema, migration, or existing documentation was modified. No file was staged, committed, or pushed. The `T3-5-EMBEDDING-INFRASTRUCTURE-IMPLEMENTATION-REPORT.md` named in the mission template was deliberately **not** produced, because the phase is blocked before implementation and an "implementation report" would misrepresent the state.

---

## 1. Executive summary

T3-5 cannot be implemented under the current approved architecture. It is explicitly gated on **D-38 ("finalized + Qdrant infrastructure readiness")**, and D-38 remains **`DECISION REQUIRED`** in every authoritative record. The prerequisite pre-flight task **T3-1a has never been executed** (no report exists), and the T3-4a readiness report already recorded "**T3-5 is not ready**".

The mission's own stop condition is therefore triggered:

> "Stop without implementation if: D-38 is unresolved in a way that blocks the embedding contract. … produce a readiness report explaining the blocker and the minimum decision required. Do not invent an architecture decision to keep moving." (Mission §19)

The T3-5 boundary is not merely "embedding generation in PostgreSQL". The authoritative task definition assigns T3-5 a **Qdrant write path and Qdrant point-reference/collection fields**, and makes the **generation/uniqueness rules** follow D-38. Those are precisely the unresolved items. Proceeding now would require inventing the D-38 decision, which the mission forbids.

What already exists and is healthy: the P1-T06 external embedding provider adapter (`EmbeddingConfig`, `client.ts`, `config.ts`, `chunk.ts`, `task-handler.ts`) with 46 passing unit tests. That is a sound foundation, but it is a **paper-scoped, vector-discarding validator**, not the canonical `DocumentChunk` embedding persistence contract that T3-5 must define.

**Verdict for this phase: `BLOCKED — not implemented`.** The minimum unblocking decision is set out in §8.

---

## 2. Repository baseline

| Item | Observed value |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `822ccbfcbf9c8cc93a88032cae9bff05de67e13c` |
| Upstream | `origin/feat/t3-3-chunk-persistence` |
| Divergence (`left/right`) | `0 0` |
| Staged files | none |
| Tracked modifications | 24 (all pre-existing T3-4a work) |
| Working-tree entries (`git status --short`) | 55 |
| `docs/product/` | 4 files, untouched |
| Untracked `__pycache__` | 8 `.pyc` (pre-existing T3-4a P3) |

The T3-4a implementation, remediation, and the final independent re-audit are present. This baseline matches the expected historical state; no reset/clean/stash/branch switch was performed.

---

## 3. D-38 verification

D-38 is the Qdrant infrastructure decision. Its status is **`DECISION REQUIRED`** in every current authoritative document:

- `docs/architecture/P0-product-decisions.md:236`:
  > "**DECISION REQUIRED (D-38):** Qdrant collection topology … synchronization responsibilities, re-indexing/rebuild workflow, failure/degradation behaviour, infrastructure/signing-off and the formal retirement of `D-27` and ADR-010's pgvector store choice. This is a **technical/infrastructure decision** … it requires engineering + ops assessment."
- `docs/architecture/QDRANT_ALIGNMENT.md:5`:
  > "**Status:** `APPROVED ARCHITECTURAL DIRECTION` (D-37, 2026-11-30) with **`DECISION REQUIRED`** infrastructure details (D-38)."
- `docs/architecture/PHASE-3-ARCHITECTURE-DECISION-REPORT.md:38`:
  > "**Qdrant technical details still open under D-38:** deployment topology; collection topology; named-vector versus separate-collection strategy; payload schema; indexing/re-indexing lifecycle; backup/recovery; PostgreSQL/Qdrant synchronization; migration and operational procedures."

A repository-wide search found **no** later record that finalizes, approves, or supersedes D-38. The planning documents (`QDRANT_ALIGNMENT.md`, `IMPLEMENTATION_PLAN.md`, `DEVELOPMENT_ROADMAP.md`) continue to describe D-38 as open and as a T3-5/T3-5a gate.

**Verified: D-38 is unresolved.**

### 3.1 D-38 open items that touch T3-5

From `docs/architecture/QDRANT_ALIGNMENT.md` §4 (and P0 §0E.2):

1. Deployment topology.
2. Collection topology.
3. Named-vector vs separate-collection strategy.
4. **Payload schema and mandatory filter fields** (`workspaceId`, document/version IDs, chunk/element IDs, model, dimensions, `configFingerprint`).
5. **Indexing and re-indexing lifecycle, including rebuild-from-PostgreSQL and model migration.**
6. Backup and recovery.
7. **PostgreSQL/Qdrant synchronization and failure/degradation.**
8. Migration/ops and formal retirement of `D-27`/ADR-010.

Items 4, 5 and 7 are exactly the decisions T3-5 needs to define its metadata fields, generation identity, and re-embed/supersession lifecycle.

---

## 4. T3-5 gate verification

The authoritative task definition leaves no room for interpretation:

- `docs/architecture/PHASE-3-ARCHITECTURE-DECISION-REPORT.md:778` (T3-5 row):
  > Dependency: "T3-3, T3-4a, T3-1a; **D-10b APPROVED**; **D-38 finalized + Qdrant infrastructure readiness**."
  > Deliverable: "`Embedding` metadata (no pgvector column); **Qdrant point reference/collection fields per D-38**."
- `docs/architecture/QDRANT_ALIGNMENT.md:138`:
  > "Depends on T3-3, T3-4a, approved `D-10b`, **finalized D-38 design** and Qdrant infrastructure readiness. It writes canonical embedding metadata to PostgreSQL **and the derived vectors to Qdrant**."
- `docs/architecture/IMPLEMENTATION_PLAN.md:181`:
  > "T3-5 — Embedding persistence implementation. PostgreSQL canonical embedding metadata **plus derived vector write path**. Depends on T3-3, T3-4a, approved D-10b, **finalized D-38** and Qdrant infrastructure readiness."
- `docs/architecture/T3-4A-SCOPE-AND-READINESS-REPORT.md:633`:
  > "**T3-5 is not ready.** It depends on D-38 finalization and an operational embedding endpoint."
- `docs/architecture/DEVELOPMENT_ROADMAP.md:97`:
  > "**Qdrant technical/infrastructure decision D-38 and readiness for T3-5/T3-5a**."

**T3-1a status:** no T3-1a report or artifact exists under `docs/architecture/` (`ls | grep -i t3-1a` returns nothing). The pre-flight assessment that must produce D-38 inputs has not been performed.

| Gate | Required | Observed | Satisfied |
|---|---|---|---|
| T3-3 chunk persistence | Implemented/verified | Present (`ChunkSet`/`DocumentChunk`) | Yes |
| T3-4a document intelligence | Implemented (awaiting audit) | Present | Yes (uncommitted, preserved) |
| D-10b | Approved | Approved 2026-11-30 | Yes |
| **D-38** | **Finalized** | **`DECISION REQUIRED`** | **No** |
| **Qdrant infrastructure readiness** | Ready | Not deployed; not assessed | **No** |
| **T3-1a pre-flight** | Complete | **No artifact** | **No** |

**Both hard T3-5 gates are unmet. Implementation is blocked by the mission's stop condition.**

---

## 5. Phase boundary verification (T3-5 vs T3-5a vs T3-7)

The approved separation is unambiguous and must not be renegotiated silently:

| Phase | Responsibility (authoritative) |
|---|---|
| T3-4a | Extraction, normalization, provenance, chunk generation — implemented |
| **T3-5** | Embedding metadata + write path; `document.embed`; config fingerprint; re-embed; dense search repository; **Qdrant point refs per D-38** |
| T3-5a | Qdrant collections/indexes, synchronization, rebuild/re-index, reconciliation |
| T3-6 | Upload/reprocess integration |
| T3-7 | Hybrid retrieval, ranking, RRF |

A "PostgreSQL-only embedding metadata" interpretation would (a) contradict the authoritative T3-5 deliverable list, and (b) still require the generation/uniqueness rules that the mission itself says "must follow D-38" (mission §9.2). Moving the Qdrant write path from T3-5 to T3-5a is a **boundary change** that requires explicit authorization, not an implementation detail.

---

## 6. Existing embedding infrastructure inventory

T3-5 is not starting from zero. The P1-T06 adapter already exists and is provider-independent:

| File | Role | Status |
|---|---|---|
| `apps/web/lib/embedding/types.ts` | Provider enum (`openai-compatible`), runtime/model types, bounds, `EmbeddingError` codes | Present |
| `apps/web/lib/embedding/client.ts` | OpenAI-compatible `/embeddings` client; `safeFetchUrl` SSRF/DNS/IP-pinning; exact count/index/dimension/finite validation; bounded input/batch/response; retry/backoff | Present |
| `apps/web/lib/embedding/config.ts` | Resolve per-Workspace `EmbeddingConfig`; destination binding; decrypt ordering; fail-closed | Present |
| `apps/web/lib/embedding/chunk.ts` | Deterministic chunking + checksum (paper-scoped legacy) | Present |
| `apps/web/lib/embedding/task-handler.ts` | `embedding.generate` handler (paper-scoped; validates then **discards** vectors) | Present |
| `apps/web/lib/background/task-types.ts:38` | `"embedding.generate": REQUIRED_USER` | Present |
| `apps/web/scripts/task-worker.ts:16` | Registers `EMBEDDING_HANDLERS` | Present |

Schema:

- `packages/db/prisma/schema.prisma:2072` — `EmbeddingConfig` (one row per Workspace: provider, baseUrl, model, dimensions, encrypted key envelope + destination, batchSize, timeoutMs).
- **No `Embedding` metadata model exists.** A strict search for `^model Embedding {` / `^model ChunkEmbedding {` / `^model EmbeddingRecord {` returns nothing. Only `EmbeddingConfig` exists.
- Existing canonical generation model: `ChunkSet` (`schema.prisma:1228`), `DocumentChunk` (`schema.prisma:1268`), `DocumentVersion.activeChunkSetId` (`schema.prisma:1045`), `BackgroundTask` (`schema.prisma:1588`).
- Enums: `ChunkSetStatus` = `BUILDING | READY | FAILED`; `DocumentVersionStatus` includes `NO_EXTRACTABLE_TEXT`; `PageTextSource` = `DIRECT_TEXT | OCR | NO_TEXT | OCR_FAILED`.

Baseline test evidence (read-only, this session):

```
pnpm --filter @paper-viewer/web exec vitest run lib/embedding
Test Files  4 passed (4)
     Tests  46 passed (46)
```

This confirms the existing provider adapter is a valid, tested foundation. It does **not** constitute T3-5 (no canonical `DocumentChunk` persistence, no fingerprint lifecycle, no idempotency on chunk sets, no Qdrant metadata).

---

## 7. Why D-38 blocks the embedding contract

T3-5's core acceptance requirements cannot be satisfied deterministically without the missing decision:

1. **Metadata schema / Qdrant fields.** T3-5 must persist "Qdrant point reference/collection fields per D-38". Until the payload schema and collection topology are decided, the columns and their nullability are undefined. Writing them now would invent D-38 item 2/3/4.
2. **Generation identity and uniqueness.** The mission requires deterministic generation identity and "exact generation and uniqueness rules must follow D-38" (§9.2). D-38 item 4/5 defines the mandatory compatibility fields and the re-index/model-migration lifecycle that the unique constraint must encode.
3. **Re-embed / supersession.** Model change and ChunkSet replacement must supersede stale embeddings deterministically. D-38 item 5 defines the re-indexing/model-migration lifecycle; without it, "stale" cannot be defined relative to `activeChunkSetId`.
4. **Write path boundary.** T3-5 is defined to write derived vectors to Qdrant. Whether that write is transactional-after-canonical-commit, best-effort, or outbox-based is D-38 item 7 (sync/failure/degradation). Choosing now would be an unapproved architecture decision.
5. **Pgvector exclusion is only directionally settled.** `D-27`/ADR-010 are "superseded in direction", but their formal retirement is a D-38 deliverable. The mission forbids independently choosing between JSON/array/pgvector/other, and D-38 is where that choice is ratified.

Consequently, any T3-5 implementation now would necessarily embed guessed answers to D-38. The mission explicitly forbids that.

---

## 8. Minimum decision required to unblock T3-5

Only one of the following is needed to proceed. Neither is currently granted.

### Option A (preferred, minimal scope change) — Authorize a metadata-only T3-5 split

Explicitly amend the T3-5/T3-5a boundary so that:

- T3-5 persists **canonical embedding metadata in PostgreSQL only** (no vector values, no Qdrant point writes, no collection dependency).
- T3-5a owns **all** Qdrant point/collection writes, sync, rebuild and reconciliation.
- The `Embedding` metadata model may omit concrete Qdrant point/collection columns (or use a nullable, D-38-deferred reference), and D-38 remains a T3-5a gate.

This still requires a decision on the **generation/uniqueness/supersession semantics** (Option A cannot avoid that), specifically:

1. Is an embedding keyed by `(workspaceId, documentChunkId, provider, model, dimensions, configFingerprint)`?
2. Does "current" mean "belongs to `DocumentVersion.activeChunkSetId`", and does a ChunkSet flip mark prior embeddings superseded (retained for `D-26`) rather than deleted?
3. On model/config change, is the old row superseded (history retained) and a new row created, never updated in place?
4. Are vector values persisted in PostgreSQL at all under Option A? (Recommendation: no — defer to Qdrant/T3-5a.)

### Option B (full gate) — Finalize D-38 (or the T3-5-relevant subset) and complete T3-1a

Resolve D-38 items 2–5 and 7 for the embedding path, and produce the T3-1a pre-flight evidence, then implement T3-5 as originally specified (metadata + Qdrant write path).

**Minimum decision statement requested from engineering/ops:** choose Option A or Option B; if Option A, ratify the four generation/uniqueness points above and record the boundary amendment in the decision register (`P0-product-decisions.md`, `QDRANT_ALIGNMENT.md`, `PHASE-3-ARCHITECTURE-DECISION-REPORT.md`).

### 8.1 Environmental note (secondary, not the primary blocker)

`T3-4A-SCOPE-AND-READINESS-REPORT.md:633–634` also records that no operational embedding endpoint exists, and that the adapter intentionally blocks localhost/private endpoints (so the local `bge-m3` weights cannot be used without an explicit security/policy decision). This is a **live-verification** limitation. It would not by itself prevent a mocked implementation, but it must be documented and is a further reason not to claim production readiness.

---

## 9. Affected schema / API / worker contracts (once unblocked)

The following would change under either option; they are listed so the decision can be evaluated concretely. **None was modified.**

| Contract | Current state | T3-5 change |
|---|---|---|
| Prisma schema | `EmbeddingConfig` only; no `Embedding` model | Add `Embedding` metadata model (additive) with composite tenant FK, model/dimension/fingerprint, generation linkage, uniqueness, lifecycle status |
| Migration | Latest `20261208150000_t3_4a_run_engine_discovery` | Additive migration only; **no pgvector extension** |
| Composite FKs | `ChunkSet`/`DocumentChunk` prove workspace/version/run | Embedding must join the same Workspace/chunk-set/version/run chain |
| Uniqueness | n/a | Deterministic unique key (exact columns depend on §8 decision) |
| Worker | `embedding.generate` (paper-scoped, discards vectors) | Add `document.embed` (or extend) that reads canonical `DocumentChunk` rows for the active chunk set |
| Task payload | `{ paperId }` | Must carry Workspace/document/version/chunk-set refs; worker re-validates ownership |
| Lifecycle | `BackgroundTask` retries; `ChunkSet` immutable | Embedding status + supersession on ChunkSet/model change; idempotent upsert |
| Observability | Existing structured logging | Add safe embedding lifecycle events (no text, no vectors, no keys) |
| Qdrant | None | T3-5a (or T3-5 under Option B) |

The existing `safeFetchUrl`, encryption, `BackgroundTask`, `activateGeneration`, and tenant-isolation primitives are sufficient and should be reused; no second framework or queue is needed.

---

## 10. Environmental and operational readiness

| Capability | Status (evidence) |
|---|---|
| Existing provider adapter (contract) | **Verified** — 46/46 unit tests pass |
| PostgreSQL persistence (canonical) | **Available** — schema/migrations present |
| Worker/queue integration | **Available** — `BackgroundTask` + handler registry |
| Operational embedding endpoint | **Not verified / absent** — `T3-4A-SCOPE-AND-READINESS-REPORT.md:631–634` |
| Local `bge-m3` weights | Present, but **blocked** by the adapter's SSRF policy (localhost/private denied) |
| Qdrant deployment | **Absent**, and not authorized before D-38 |
| Live provider inference | **Not executed** |

This report makes no claim of production provider readiness.

---

## 11. Baseline verification performed

Read-only checks executed during this assessment:

| Check | Result |
|---|---|
| `git branch --show-current` | `feat/t3-3-chunk-persistence` |
| `git rev-parse HEAD` | `822ccbfcbf9c8cc93a88032cae9bff05de67e13c` |
| `git rev-list --left-right --count @{u}...HEAD` | `0 0` |
| `git diff --cached --name-only` | empty (nothing staged) |
| `pnpm --filter @paper-viewer/web exec vitest run lib/embedding` | **46 passed (4 files)** |
| Agent/architecture cross-check of D-38 | **`DECISION REQUIRED`** (no resolution found) |
| T3-1a artifact search | **none** |
| Strict `Embedding` metadata model search | **none** (only `EmbeddingConfig`) |

No source, test, schema, migration, or documentation file was edited. No database was created or migrated. No stage/commit/push/merge/reset/clean/stash/branch switch occurred.

---

## 12. Risk of proceeding without the decision

If T3-5 were implemented now by guessing D-38:

- **Schema rework / migration churn**: Qdrant point/collection columns and the unique key would likely be wrong, forcing a second additive migration.
- **Mixed or unaddressable vectors**: without the finalized fingerprint/uniqueness rule, incompatible spaces could be combined or stale vectors treated as current — a data-integrity defect the mission explicitly forbids.
- **Boundary violation**: writing to Qdrant now would implement T3-5a work ahead of authorization.
- **Decision-laundering**: a guessed schema would silently become the de facto D-38 decision, contrary to §4.1/§19.

These are acceptance-level risks, not cosmetic ones.

---

## 13. Explicitly not implemented / not authorized

- No `Embedding` metadata model or migration.
- No `document.embed` handler or change to `embedding.generate`.
- No Qdrant client, collection, index, upsert, sync or rebuild.
- No change to `ChunkSet`, `DocumentChunk`, `DocumentVersion`, `BackgroundTask`, `activateGeneration`, T3-4a extraction/OCR, or the PDF Reader.
- No retrieval, RRF, query embeddings, citation or RAG code.
- No new architecture decision.

---

## 14. Readiness findings

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| RD-01 | **Blocker** | D-38 is `DECISION REQUIRED` and is an explicit T3-5 dependency including the metadata/Qdrant write path. | P0:236; QDRANT_ALIGNMENT:5,138; PHASE-3:778 |
| RD-02 | **Blocker** | Required T3-1a pre-flight has not been produced; no artifact exists. | `docs/architecture/` has no T3-1a report |
| RD-03 | Blocker (secondary) | No operational embedding endpoint; localhost is intentionally blocked, so live verification is impossible without a separate policy decision. | `T3-4A-SCOPE-AND-READINESS-REPORT.md:631–634` |
| RD-04 | Info | Existing P1-T06 adapter is healthy and reusable (46/46 tests). | `lib/embedding/*`; test run |
| RD-05 | Info | No `Embedding` metadata model exists yet; only `EmbeddingConfig`. | `schema.prisma:2072`; strict grep |

RD-01 and RD-02 block T3-5 as specified. RD-03 blocks only live verification.

---

## 15. Recommended next steps

1. **Obtain the minimum decision (§8):** either (A) explicitly authorize a metadata-only T3-5 split and ratify the four generation/uniqueness rules, or (B) finalize the T3-5-relevant subset of D-38 and complete T3-1a.
2. On approval, record the decision in `P0-product-decisions.md`, `QDRANT_ALIGNMENT.md`, and `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` (status change, not a silent edit).
3. Re-run this readiness check; if the gate is satisfied, implement T3-5 with additive migrations, canonical-`DocumentChunk` inputs, deterministic fingerprint/uniqueness, idempotent upsert, bounded retry, and Workspace revalidation.
4. Resolve the embedding-endpoint policy separately for live verification; mocked provider tests are not evidence of production inference.

---

## 16. Final Git status

- Branch `feat/t3-3-chunk-persistence`; HEAD `822ccbfcbf9c8cc93a88032cae9bff05de67e13c`; upstream `origin/feat/t3-3-chunk-persistence`; divergence `0 0`.
- Staged: none. No commit, push, merge, reset, clean, stash, or branch switch.
- This assessment created exactly one file: `docs/architecture/T3-5-EMBEDDING-INFRASTRUCTURE-READINESS-REPORT.md`.
- No source, test, schema, migration, or existing documentation was modified.
- `docs/product/` remains untouched (4 files).
- Pre-existing T3-4a working-tree changes are preserved unchanged (24 tracked modifications + prior untracked set).
- No Persian text was introduced.

**Stop.** No fixes or T3-5 implementation performed; awaiting the decision described in §8.
