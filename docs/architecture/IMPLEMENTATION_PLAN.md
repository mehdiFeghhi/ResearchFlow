# Implementation Plan — Phase 1 Broken into Testable Engineering Tasks

**Status:** Proposed plan (no implementation)
**Purpose:** Turn Phase 1 (Foundations: Security + Session + Self-Host Container) into small, independently testable engineering tasks. Each task is a self-contained PR with its own tests and acceptance criteria; tasks are ordered but several are parallelizable.
**Companion docs:** `DEVELOPMENT_ROADMAP.md` (all phases), `SECURITY_DESIGN.md` (rationale), `DATA_MODEL.md` §2 (schema).

## P1 Workspace Foundation — implementation record (2026-11-22)

The original task breakdown below is preserved as the historical plan. Implemented additions:

| Area | Delivered |
|---|---|
| Context | `lib/workspace-context.ts`, `lib/api-workspace.ts`, session default hint, `auth.ts` wrapper, `/onboarding`, `/no-access`, switcher |
| Lifecycle | `lib/workspace-management.ts`, `/api/workspaces`, `/api/w/[workspaceId]` (+ restore), audit/activity emission |
| Membership | `lib/invitations.ts`, workspace-scoped members/invitations/ownership-transfer/audit APIs, extended invitation acceptance, members manager UI |
| Tenancy | `20261122130000_workspace_foundation` migration, composite FKs, workspace-scoped `PaperFileExtract`, `PaperChatMessage`, `PaperAnalysis` |
| Files | `lib/private-storage.ts`, private writes in upload/download/snapshot routes, `/api/w/[workspaceId]/files`, `scripts/migrate-legacy-files.ts` |
| Workers | `lib/background/workspace-guard.ts`, injected `validateWorkspace` in `createWorker`, wired in `scripts/task-worker.ts` |
| Tests | `workspace-context`, `workspace-management`, `private-storage`, `paper-text`, `workspace-guard`, workspaces/file routes |

**Deferred to later phases (unchanged):** D-02 visibility columns/share endpoints (P2/P3), knowledge graph/notes/findings APIs, research tasks, Workspace AI. **Operator-dependent:** legacy public-object revocation and bucket/store policy changes (see SECURITY_DESIGN amendment).

---

## Task granularity rules

- Each task = one PR, one concern, independently mergeable, with tests that fail before and pass after.
- No task changes application source, migrations, dependencies, or config beyond what its acceptance criteria state (in execution these will be the *only* code changes; this document itself is design-only).
- Prefer adding a helper + tests, then migrating call sites in a separate mechanical task.
- Every task preserves existing behavior unless its acceptance criteria explicitly change it.

---

## Phase 1 tasks

### P1-T01 — Envelope encryption helper (pure, no callers yet)
- **Objective:** Introduce `encryptSecret`/`decryptSecret` (AES-256-GCM + HKDF KEK) in `apps/web/lib/encryption.ts`.
- **Files:** new `lib/encryption.ts`, `lib/encryption.test.ts`, `lib/env.ts` (`LLM_KEY_ENCRYPTION_SECRET`).
- **Tests:** round-trip; tampered authTag rejected; wrong KEK fails; version field respected.
- **Acceptance:** helper available and fully unit-tested; no behavior change.
- **Dependencies:** none. **Unblocks:** P1-T02.

### P1-T02 — Encrypt `LlmConfig.apiKey` at rest
- **Objective:** Store ciphertext; decrypt in `resolveLlmConfig`.
- **Files:** `schema.prisma` (4 new columns on `LlmConfig`), migration, `settings/llm/route.ts`, `llm-config.ts`, key-rotation script.
- **Tests:** write→read round-trip via API; masked output unchanged; rotation re-encrypts readable.
- **Acceptance:** DB rows contain no plaintext key; existing keys migrated; rotation runbook documented.
- **Dependencies:** P1-T01.

### P1-T03 — `safeParse` sweep (13 call sites)
- **Objective:** Replace raw `.parse`/`JSON.parse` in request handlers with `safeParse` → 400.
- **Files:** the ~10 route files identified (`chat`, `annotations`, `comments`, `labels`, `download`, `workspace/labels`, `members/invitations`, `settings/llm`, `papers` JSON paths).
- **Tests:** for each route, malformed body returns 400 (not 500).
- **Acceptance:** no raw `.parse`/`JSON.parse` on request bodies remains; error shape consistent.
- **Dependencies:** none (parallelizable).

### P1-T04 — Shared `safeFetchUrl` guard
- **Objective:** Implement scheme/DNS/IP/redirect/port validation as a reusable helper.
- **Files:** new `lib/safe-fetch.ts` + tests.
- **Tests:** blocks loopback/RFC1918/link-local/CGNAT/ULA/IPv6/metadata; re-validates redirects; https-only; timeouts/size caps.
- **Acceptance:** helper fully unit-tested; no callers yet (no behavior change).
- **Dependencies:** none. **Unblocks:** P1-T05.

### P1-T05 — Apply SSRF guard to all outbound fetches
- **Objective:** Route `fetchPdfFromUrl`, `proxy-pdf`, `paper-text.downloadBytes`, `pdf-snapshot.downloadPdf`, and LLM calls through `safeFetchUrl`.
- **Files:** `api/papers/route.ts`, `proxy-pdf`, `lib/paper-text.ts`, `lib/pdf-snapshot.ts`, `lib/llm.ts`.
- **Tests:** route-level test that internal/metadata URLs are rejected; existing external PDF still works.
- **Acceptance:** no user-influenced fetch bypasses the guard; LLM key exfiltration rule preserved.
- **Dependencies:** P1-T04.

### P1-T06 — Unified upload validation (magic bytes)
- **Objective:** Promote `%PDF` check from `pdf-snapshot` into `core` and apply to direct + URL uploads; add page-count cap.
- **Files:** `packages/core/upload-validation.ts` + tests, `api/papers/route.ts`.
- **Tests:** non-PDF with `.pdf` name rejected; both upload paths; page cap.
- **Acceptance:** invalid bytes rejected everywhere; existing valid uploads unaffected.
- **Dependencies:** none (but lands well after P1-T05).

### P1-T07 — Session model + migration
- **Objective:** Add `Session` table; cookie payload `{userId, sessionId, exp}`.
- **Files:** `schema.prisma` + migration, `lib/session.ts`, tests.
- **Tests:** create/read/expire/revoke Session; cookie signature verification unchanged.
- **Acceptance:** sessions persist server-side; no behavior change for valid users.
- **Dependencies:** none. **Unblocks:** P1-T08, P1-T09.

### P1-T08 — Expiry and revocation in auth flow
- **Objective:** `getCurrentUser` rejects expired/revoked sessions; logout revokes; sliding renewal; "sign out everywhere".
- **Files:** `lib/auth.ts`, `api/login|logout|forgot-password|reset-password|invitations/[token]/accept`, new `api/sessions/revoke-all`.
- **Tests:** expired cookie → 401; revoked session → 401; renewal extends expiry; revoke-all kills all.
- **Acceptance:** stolen/expired cookies no longer grant access.
- **Dependencies:** P1-T07.

### P1-T09 — Session-carried workspaceId + switcher
- **Objective:** Add `Session.currentWorkspaceId`; new `POST /api/session/workspace { workspaceId }` validates membership; `getCurrentUser` returns the active workspace (replaces `findFirst`).
- **Files:** `session.ts`, `auth.ts`, new route, `components/app-shell.tsx` (switcher UI).
- **Tests:** switch validates membership; removed member can't switch back; `getCurrentUser` no longer uses `findFirst`.
- **Acceptance:** deterministic workspace selection; switcher works — *note: full 44-route signature migration may be split if scope grows.*
- **Dependencies:** P1-T07/P1-T08.

### P1-T10 — Rate limiting helper
- **Objective:** Redis sliding-window limiter + in-memory fallback, shared helper.
- **Files:** new `lib/rate-limit.ts` + tests; `lib/env.ts` (Redis optional).
- **Tests:** rule boundaries; IP vs user keys; fallback parity; `Retry-After`.
- **Acceptance:** helper tested; no callers yet.
- **Dependencies:** none. **Unblocks:** P1-T11.

### P1-T11 — Apply rate limits to sensitive routes
- **Objective:** auth / llm / upload classes; 429 + `Retry-After` (`llm_busy` reuse).
- **Files:** login, forgot/reset, bootstrap, invite-accept, chat, analyze, discover, papers upload.
- **Tests:** exceeding limits returns 429; separate buckets per class.
- **Acceptance:** no unlimited sensitive route remains.
- **Dependencies:** P1-T10.

### P1-T12 — Membership administration (missing today)
- **Objective:** `PATCH /api/members/[userId] { role }`, `DELETE /api/members/[userId]`; owner/admin only; last-owner protection.
- **Files:** new routes, `packages/core/permissions.ts` (new predicate), members settings UI.
- **Tests:** role change; removal; last-owner rejection; non-admin 403; audit rows.
- **Acceptance:** roles mutable and members removable; audit logged.
- **Dependencies:** P1-T09 (workspace resolution).

### P1-T13 — AuditLog table + emit on auth events
- **Objective:** Add `AuditLog`; emit from login/logout/revoke/member changes/LLM config change.
- **Files:** `schema.prisma` + migration, new `lib/audit.ts`, call sites.
- **Tests:** audit rows created; metadata contains no secrets; append-only (no update route).
- **Acceptance:** key security events observable; no secret leakage.
- **Dependencies:** P1-T02, P1-T12.

### P1-T14 — Health endpoint
- **Objective:** `GET /api/health` — DB ping, queue depth (placeholder), sidecar ping (placeholder), version.
- **Files:** new route + test.
- **Tests:** 200 healthy; non-200 on DB failure.
- **Acceptance:** deployment can probe app health.
- **Dependencies:** none.

### P1-T15 — Containerize the app
- **Objective:** Multi-stage `Dockerfile` (Node 22, builder→runner, `prisma migrate deploy` on boot, standalone build); `docker-compose.prod.yml` with app + Postgres(+pgvector in the historical P1 deployment) + MinIO + Redis + supercronic calling existing Bearer cron endpoints; secrets from env, no `minioadmin` defaults. **Phase 3 vector direction is Qdrant (`D-37`), not pgvector; the historical P1 Compose wording is preserved and does not authorize pgvector for Phase 3.**
- **Files:** new `Dockerfile`, `docker-compose.prod.yml`, `.dockerignore`, CI image-build job.
- **Tests:** `docker build` succeeds in CI; `docker compose up` smoke test (login → library).
- **Acceptance:** one command runs the whole stack; cron authenticated; no hard-coded secrets.
- **Dependencies:** P1-T14 (health for readiness).

---

## Phase 1 task dependency summary

```
P1-T01 ──▶ P1-T02 ──▶ P1-T13
P1-T04 ──▶ P1-T05 ──▶ P1-T06
P1-T07 ──▶ P1-T08 ──▶ P1-T09 ──▶ P1-T12 ──▶ P1-T13
P1-T10 ──▶ P1-T11
P1-T03 (independent)
P1-T14 ──▶ P1-T15
```

Parallel tracks: encryption (T01→T02), fetch safety (T04→T05→T06), session (T07→T08→T09→T12), rate limiting (T10→T11), input hygiene (T03), deployment (T14→T15). T13 joins encryption + session tracks.

---

## Definition of done (every task)

- Tests written **first** (fail before, pass after) and green in `pnpm -r test`.
- `pnpm -r lint` (typecheck) clean.
- No applied migration edited; new migrations additive.
- `packages/core` remains Prisma-free.
- Route changes include membership check + `safeParse`.
- Behavior preserved except explicit acceptance criteria.
- PR description states objective, files, tests, acceptance, and risks.

---

## Later phases — task-level outline (less granular)

- **Phase 2:** T2-1 session workspaceId full 44-route migration → T2-2 Project model/API → T2-3 Topic tree + core cycle/depth rules → T2-4 WorkspacePaperTopic + UI → T2-5 library filters → E2E. **Status (2026-11-30, closure audit + OPEN-6 approval): Phase 2 verdict PASS.** T2-1, T2-5 and the T2-3/T2-4 capabilities are implemented as `Topic`/`WorkspacePaperTopic` (R-05); OPEN-7 naming reconciliation is RESOLVED by R-05 and the closure-audit documentation correction. T2-2 is implemented as Project + `WorkspacePaper.projectId` + filing/auth APIs/UI + project retrieval scope. **OPEN-6 is RESOLVED:** the Product Owner approved Option A on 2026-11-30 (archived Projects stay readable/authorized-retrievable, hide from active pickers, reject new filings, preserve records/links, and remain membership/visibility-authorized). The implementation already matched; no runtime change was required. Phase 2-relevant unit/API/DB and Playwright flows pass; the full browser suite has unrelated environment-sensitive failures documented in the closure audit. See `PHASE-2-CLOSURE-AUDIT.md` §5.5, `T2-2-IMPLEMENTATION-REPORT.md` and `PHASE-2-3-DEPENDENCY-RECOVERY-AUDIT.md`.**
- **Research Library L1a (delivered 2026-12-02; not a renumbered phase):** **`PASS` for the WORKSPACE-only release** (`RESEARCH_LIBRARY_L1A_11_CLOSURE_REPORT.md`; L1a-01–L1a-11). `LibraryResource` is a Workspace-owned catalog/access wrapper over `WorkspacePaper`; `Paper` remains global identity. `WORKSPACE` is implemented/verified; `PRIVATE` is approved design but **not activated** (separate decision/security run); `TASK_PARTICIPANTS` is approved with modification but **not implemented**, reserved for L1b. L1b is **`NOT READY` / `NOT AUTHORIZED TO START`** pending a finalized `TaskManager` representation; the requirement is approved, the representation is unresolved. References are non-granting append-only history; archive is the only retirement. No hard delete, cross-Workspace sharing, Qdrant/embedding or Agent integration exists in L1a.
- **Phase 3:** **T3-0 decision gate PASS (2026-11-30); T3-1 workspace-owned document tenancy schema IMPLEMENTED and verified (2026-11-30); T3-2 extraction persistence and active pointers IMPLEMENTED, REMEDIATED and verified (2026-12-05); T3-3 chunker core and chunk persistence IMPLEMENTED and verified (2026-12-06).** Authoritative investigation: `PHASE-3-ARCHITECTURE-DECISION-REPORT.md`; approval records: P0 §0D and §0E; implementation evidence: `T3-1-IMPLEMENTATION-REPORT.md`, `T3-2-IMPLEMENTATION-REPORT.md`, `T3-2-REMEDIATION-REPORT.md` and `T3-3-IMPLEMENTATION-REPORT.md`. `Document`, `DocumentVersion`, the `DocumentVersionStatus` enum, the `PaperFile(ownerWorkspaceId, id)` composite unique and composite tenant FKs now exist. T3-2 adds `ExtractionRun`, `ExtractedPage`, `ExtractionBlock`, `Document.currentVersionId`, `DocumentVersion.activeExtractionRunId`, `DocumentVersion.extractor`, the DB-enforced extraction state machine, terminal snapshot/provenance immutability, new-run retry semantics, a DB-enforced BackgroundTask correlation, a READY current-version guard, success completeness and explicit transactional pointer activation. T3-3 adds `ChunkSet`, `DocumentChunk`, `DocumentVersion.activeChunkSetId`, the DB-enforced chunk-set state machine, immutable chunks, the page-preserving pure chunker, a GIN-indexed `searchVector` and explicit chunk-set activation. Embeddings, retrieval, workers and Qdrant remain unimplemented. The Product Owner approved document tenancy (`D-22`), embedding persistence Option C (`D-10b`), active-version retrieval (`D-25`), dependency-based retention (`D-26`) and user-confirmed re-anchoring (`D-32`); engineering finalized the citation coordinate standard (`D-23`). **Qdrant is the approved intended vector store (`D-37`); the historical pgvector proposal `D-27` is superseded in direction and must not be implemented.** Qdrant deployment/collection/payload/sync/re-index/backup/ops remains **`D-38` (`DECISION REQUIRED`)**. `D-21`/`D-30` remain deferred; `D-24`, `D-28`, `D-29` and `D-31` remain technical proposals.

  **Separated workstreams:**
  1. **T3-1 — Workspace-owned document tenancy schema.** `Document`, `DocumentVersion`, enums, `PaperFile` composite unique and composite tenant FKs. **No vector backend assumption; no vector column/table; IMPLEMENTED and verified (2026-11-30).** See `T3-1-IMPLEMENTATION-REPORT.md`.
  2. **T3-2 — Extraction persistence and active pointers.** `ExtractionRun`, `ExtractedPage`, `ExtractionBlock`, `Document.currentVersionId`, `DocumentVersion.activeExtractionRunId`, state machine, tenant composite FKs, terminal snapshot/provenance immutability, new-run retry semantics, database-enforced BackgroundTask correlation, current-version READY protection, success completeness and explicit transactional activation. **Repository/state-machine only; no engine, worker, chunking or vector work. IMPLEMENTED, REMEDIATED and verified (2026-12-05).** See `T3-2-IMPLEMENTATION-REPORT.md` and `T3-2-REMEDIATION-REPORT.md`.
  3. **T3-3 — Chunker core and chunk persistence.** Pure page-preserving chunker in `packages/core`; `ChunkSet`, `DocumentChunk`, `DocumentVersion.activeChunkSetId`, composite tenant FKs, DB-enforced lifecycle/immutability, GIN `searchVector`, and an atomic rebuild service. **No embeddings, retrieval, worker, queue or vector store. IMPLEMENTED and verified (2026-12-06).** See `T3-3-IMPLEMENTATION-REPORT.md`.
  4. **T3-1a — Vector-store infrastructure pre-flight (Qdrant).** Assess deployment/ops readiness and D-38 inputs. No collections/indexes/integration. May run in parallel; does not block T3-1/T3-2/T3-3.
  5. **T3-5 — Embedding persistence implementation.** PostgreSQL canonical embedding metadata plus derived vector write path. Depends on T3-3, T3-4a, approved D-10b, **finalized D-38** and Qdrant infrastructure readiness.
  6. **T3-5a — Qdrant integration.** Collections/indexes, synchronization, rebuild/re-index and reconciliation. Depends on T3-5 and D-38.

  **Target sequence:** **T3-0 (PASS) → T3-1 tenancy schema [IMPLEMENTED 2026-11-30] → T3-2 extraction persistence [IMPLEMENTED+REMEDIATED 2026-12-05] → T3-3 chunker core + `ChunkSet`/`DocumentChunk` [IMPLEMENTED 2026-12-06] → Project Manager V1 (`PD-PM-01`–`PD-PM-06`, separate mission) → T3-4a unpdf page-aware worker → T3-4b Docling sidecar → T3-5 embedding persistence (D-38) → T3-5a Qdrant integration → T3-6 upload/reprocess/status + lazy backfill → T3-7 retrieval v2 (independent dense + lexical + RRF) → T3-8 Citation schema + resolver.** T3-1a (Qdrant pre-flight) runs in parallel with the early pipeline tasks. T4-2/T4-3/T4-4/T4-5 and the Phase 5 citation/AI-answer work depend on T3-7/T3-8.

  **Resequencing note (2026-12-07):** `PD-PM-06` approves Project Manager V1 ahead of T3-4a. Project Manager is a product workstream over the accepted `ResearchTask`/`Project` models, not a Phase 3 document task. T3-4a remains the next **document-intelligence** task after Project Manager V1; its `unpdf` worker scope, no-migration constraint, and combined activation requirement are unchanged. See `PROJECT-MANAGER-V1-IMPLEMENTATION-SCOPE.md` and `WF-0` §5A.

  No embedding table, Docling sidecar, pgvector extension, Qdrant collection/index or vector index exists today; `PaperFileExtract` remains a flat `unpdf(mergePages: true)` cache and the P1 embedding adapter discards vectors (D-10a). Approval of the decisions does **not** complete any implementation task. See `PHASE-2-3-DEPENDENCY-RECOVERY-AUDIT.md` §3–§8, `QDRANT_ALIGNMENT.md` and the report's §10.
- **Phase 4:** T4-1 retrieval (hybrid + scopes + ACL) → T4-2 citation validation → T4-3 SSE citations → T4-4 Conversation migration → T4-5 citation chips/jump UI → E2E. **P4-T4-1 recovery substrate is PARTIAL (`P4-T4-1-IMPLEMENTATION-REPORT.md`): paper/workspace/project scope + ACL over existing cached extraction is implemented; project scope now resolves through the Phase 2 Project filings (`T2-2-IMPLEMENTATION-REPORT.md`). The recovery is lexical-first reranking, not independent dense retrieval. **D-10b approval (2026-11-30) does not complete T4-1**; completion still requires T3-7. T4-1 completion requires T3-7; T4-2 requires T3-8 + T3-7; T4-3 requires T4-2; T4-4 requires T3-8 (citation owner); T4-5 requires T4-2/T4-3. Page-aware `DocumentChunk`/`Embedding` persistence and T4-2–T4-5 remain unimplemented. Phase 5 remains PARTIAL because Citation/AI-answer acceptance depends on these. See `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §10.**
- **Phase 5:** T5-1 ReadingReport / Finding / FindingRelation schema → T5-2 editor → T5-3 Discussion + publish → T5-4 permissions/audit → E2E. **Overall status: `PARTIAL`.** **T5-1 first slice implemented as P5-T01 (`P5-T01-IMPLEMENTATION-REPORT.md`); T5-2 Markdown editor implemented as P5-T02 (`P5-T02-IMPLEMENTATION-REPORT.md`); T5-3 threaded Discussion and publication auditability implemented as P5-T03 (`P5-T03-IMPLEMENTATION-REPORT.md`); T5-4 permissions and audit completion implemented as P5-T04 (`P5-T04-IMPLEMENTATION-REPORT.md`); P5-T05 closure audit is PARTIAL (`P5-CLOSURE-REPORT.md`) because the roadmap's Citation/AI-answer acceptance criteria remain blocked on the absent Phase 4 citation substrate. No Citation table was invented; Discussion anchors are report, finding and human task per ADR-009; FindingRelation remains schema-only until the graph task. The citation slice now depends on T3-8 + T4-2; AI-answer publishing depends on T4-4 + T4-2 + ADR-014. See `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §10.5.**
- **Phase 6:** T6-1 Task schema → T6-2 assignment → T6-3 board/rollups → T6-4 notifications → E2E. **P4 delivery status (2026-11-29): `CLOSED WITH DOCUMENTED GATE`** (`P4-CLOSURE-REPORT.md`). P4-T01–T05 and T07–T08 are `DONE`; T09 closure is complete; **P4-T06 reviewer workflow is `DECISION-GATED / NOT STARTED`** on `D-05b`. No reviewer/approver table, `IN_REVIEW` status, approval electorate or multi-assignee behaviour is implemented; do not describe it as delivered.
- **Phase 7:** T7-1 FindingRelation → T7-2 LLM extraction worker → T7-3 graph view → E2E. **Status:** historical finding-only outline; the expanded Knowledge Graph remains **`PROPOSED`** (`D-12`–`D-19`, ADR-016–ADR-020) and **not implemented**. No graph database is adopted and no generic `KnowledgeNode` store is approved; canonical typed entities remain the source of truth with a read-time projection. `FindingRelation` is schema-only.
- **Phase 8:** SSE annotations, presence, area-image storage, component grouping, E2E in CI.
- **Phase 3H (extension inside Phase 3; APPROVED DIRECTION, schema PROPOSED, not scheduled):** 3H-1 `DocumentElement` hierarchy + `DocumentElementRelation` (arbitrary depth, provenance, extracted/LLM-inferred/user-confirmed origin) → 3H-2 structural normalization → 3H-3 LLM-optional semantic enrichment (additive/re-runnable, never replaces source) → 3H-4 structure-aware representations → 3H-5 Qdrant indexing/rebuild (after `D-38`) → 3H-6 hierarchy-aware retrieval/citations → 3H-7 evaluation/isolation. **Document-level intelligence only; not the cross-paper Knowledge Graph.** See `DEVELOPMENT_ROADMAP.md` Phase 3H, `DOCUMENT_INTELLIGENCE.md` §3A–3D and `DATA_MODEL.md` §12. **No migration or implementation is authorized by this outline.**
- **Phase 10 (APPROVED DIRECTION; implementation not authorized):** 10A Hermes component/feasibility assessment (`D-40`) → 10B Agent Runtime core/adapter/isolation (`D-45`/`D-46`) → 10C per-user identity/sessions (`D-41`/`D-44`) → 10D authorized ResearchFlow tools (needs Phase 2 + 3H + 4) → 10E private Skills (`D-42`) → 10F hybrid memory (`D-43`/`D-44`) → 10G end-to-end paper-aware Agent. Phase 10 does not replace Phase 9. See `AGENT_RUNTIME_ARCHITECTURE.md`, P0 §0E and `SECURITY_DESIGN.md` §11. **No runtime, memory, Skill, Qdrant or Hermes code is authorized.**

- **Future capability (REGISTERED — not approved, not scheduled): Derived Research Projects / Research Lineage.** Create an independently managed Project derived from a completed/archived Project while retaining explicit provenance (`DerivedProject --DERIVED_FROM--> SourceProject`), referencing prior ReadingReports/ResearchFindings/Discussions/Papers, and recording confirmation/refinement/contradiction/supersession of earlier findings. This is **not** a task breakdown and authorizes no schema, API, UI, `DERIVED_FROM` relation, Project cloning, finding versioning/supersession, cross-Workspace reference or Knowledge Graph change. Scope and open design questions: `FUTURE-RESEARCH-LINEAGE.md`; decision register P0 `D-21`; direction ADR-021. A separate design and approval phase is required.
- **Future capability (ASSESSMENT ONLY — not adopted, not scheduled): Time Tracking.** `SOLIDTIME_REUSE_AND_INTEGRATION_ASSESSMENT.md` evaluates Solidtime as a reference/candidate implementation only. No `TimeEntry` schema, timer API/UI, deployment, code extraction or Kimai/Solidtime integration is approved. `UD1`–`UD13` remain unresolved; a separate design and approval phase is required.

> **v2 P5 product-vision update (PROPOSED, not APPROVED):** the Phase 7 outline above is the historical finding-only baseline. Phase 7 / P5 is now the integrated Interactive Knowledge Graph & Research Intelligence capability — graph engine and provenance-bearing `KnowledgeRelation` over typed canonical entities, graph query/traversal APIs, interactive Workspace map, activity/contribution integration, navigation into the existing Paper Workspace, task integration and evidence traceability — with the Workspace AI assistant in Phase 9. The task-level breakdown must be re-estimated from the authoritative scope in `P0-product-decisions.md` v4 §0V / D-12–D-19, `P1-T08-product-architecture-assessment.md` §11.7/§18 and `DEVELOPMENT_ROADMAP.md` Phase 7 / Phase 9. Do not treat T7-1…T7-3 as the complete phase.
