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
- **Objective:** Multi-stage `Dockerfile` (Node 22, builder→runner, `prisma migrate deploy` on boot, standalone build); `docker-compose.prod.yml` with app + Postgres(+pgvector) + MinIO + Redis + supercronic calling existing Bearer cron endpoints; secrets from env, no `minioadmin` defaults.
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

- **Phase 2:** T2-1 session workspaceId full 44-route migration → T2-2 Project model/API → T2-3 ResearchArea tree + core cycle/depth rules → T2-4 PaperResearchArea + UI → T2-5 library filters → E2E.
- **Phase 3:** T3-1 worker skeleton + queue → T3-2 docling sidecar + contract → T3-3 Document/Version/Job schema → T3-4 extract handler → T3-5 chunker (core) → T3-6 embed handler → T3-7 paper-text adapter + status UI → E2E.
- **Phase 4:** T4-1 retrieval (hybrid + scopes + ACL) → T4-2 citation validation → T4-3 SSE citations → T4-4 Conversation migration → T4-5 citation chips/jump UI → E2E.
- **Phase 5:** T5-1 ReadingReport / Finding / FindingRelation schema → T5-2 editor → T5-3 Discussion + publish → T5-4 permissions/audit → E2E.
- **Phase 6:** T6-1 Task schema → T6-2 assignment → T6-3 board/rollups → T6-4 notifications → E2E.
- **Phase 7:** T7-1 FindingRelation → T7-2 LLM extraction worker → T7-3 graph view → E2E.
- **Phase 8:** SSE annotations, presence, area-image storage, component grouping, E2E in CI.

> **v2 P5 product-vision update (PROPOSED, not APPROVED):** the Phase 7 outline above is the historical finding-only baseline. Phase 7 / P5 is now the integrated Interactive Knowledge Graph & Research Intelligence capability — graph engine and provenance-bearing `KnowledgeRelation` over typed canonical entities, graph query/traversal APIs, interactive Workspace map, activity/contribution integration, navigation into the existing Paper Workspace, task integration and evidence traceability — with the Workspace AI assistant in Phase 9. The task-level breakdown must be re-estimated from the authoritative scope in `P0-product-decisions.md` v4 §0V / D-12–D-19, `P1-T08-product-architecture-assessment.md` §11.7/§18 and `DEVELOPMENT_ROADMAP.md` Phase 7 / Phase 9. Do not treat T7-1…T7-3 as the complete phase.
