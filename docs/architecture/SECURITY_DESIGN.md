# Security and Reliability Design

**Status:** Design with P1 Workspace Foundation controls implemented and validated (P1-T09/T10). Historical design text is preserved; the P1 amendment below governs where they differ.
**Scope:** Encryption, SSRF, uploads, sessions, rate limiting, authorization, isolation, job reliability, audit.
**Companion docs:** `DATA_MODEL.md` §2, `DOCUMENT_INTELLIGENCE.md` §3/§5, `ARCHITECTURAL_DECISIONS.md` (ADR-013 key encryption, ADR-003 queue).

## P1 Workspace Foundation — implementation amendment (2026-11-22)

**Authorization boundary.** All protected requests resolve tenancy through `getWorkspaceContext()`; the route id wins over the session hint, body/query ids are never used, and membership + workspace state are re-verified every request. Unauthorized workspace access returns `404` (never `403`) to avoid existence oracles; an authorized member writing content to an ARCHIVED workspace gets `403 WORKSPACE_ARCHIVED`. The only owner-controlled exceptions are unarchive and soft-delete of an archived workspace. The signed session now carries `defaultWorkspaceId` only as a navigation hint — it is never an authorization source. Session payload parsing fails closed on malformed data.

**Private storage (D-06b absolute rule).** No workspace-owned PDF or derived artifact is written with public access. S3/MinIO objects are private-by-default and streamed only through authenticated routes; Blob writes use `access: "private"` and workspace-prefixed pathnames. Reference validation rejects `http(s)://` values (`LegacyPublicUrlError`) and references whose workspace prefix does not match the resolved context (`CrossWorkspaceReferenceError`). `Paper.blobUrl` is no longer read or written for bytes. All file responses use `Cache-Control: private, no-store`; the old `public, max-age=86400` headers on the live proxy routes were removed. Extracted-text and snapshot caches are keyed by workspace so cache entries cannot cross tenants.

**Legacy exposure (D-06c).** `scripts/migrate-legacy-files.ts` (implementation in `apps/web/lib/legacy-migration.ts`) enumerates legacy `papers/` Blob objects, legacy `papers/` **S3 keys** and `Paper.blobUrl` values, copies bytes per owning workspace into private storage, verifies byte count + SHA-256 + privacy, revokes public originals only after every required copy is verified, clears persisted URLs, drops stale extraction caches, and verifies anonymous GET fails; unresolved ownership is flagged in `MigrationIssue` and the script exits non-zero. **P1-T12:** legacy S3 bytes are migrated directly through the S3 SDK; source deletion remains a separate `P1_S3_INVALIDATE_LEGACY` gate and is never implied by migration completion. **Operator action remains required:** bucket/store policies must deny anonymous access, and signed/public URLs already issued must be treated as compromised (P0 §12 rollback limitation).

**MigrationIssue integrity (P1-T12).** `MigrationIssue` now preserves `firstReason`/`firstDetail` immutably, tracks the current reason/detail, observation count and last observation, and records an append-only `MigrationIssueEvent` history (`OBSERVED`/`REOPENED`/`RESOLVED`). Resolution requires an explicit, non-empty `resolutionReason`; a later, less specific failure can never erase a more specific original diagnosis; a new observation on a resolved issue reopens it. The cutover marker resolves to `MIGRATION_COMPLETE` only when no ownership/byte/verification failure remains, and never remains `MIGRATION_IN_PROGRESS` after resolution.

**P1-T13 closure hardening.**

- **Database-enforced diagnostic history.** `20261124130000_migration_issue_event_append_only` blocks `UPDATE`, `DELETE` and `TRUNCATE` on `MigrationIssueEvent`, mirroring `AuditEvent`. Diagnostic evidence is no longer protected only by application code.
- **Concurrency-safe observations.** `observeMigrationIssue()`/`resolveMigrationIssue()` use a transactional optimistic guard; a competing writer forces a re-read/retry and a competing resolution cannot append a second `RESOLVED` event. Single-writer remains the operational rule, but history cannot be silently lost by an overlap.
- **No silent auto-resolution of ownership ambiguity.** Auto-close requires **both** the current and the immutable first reason to be a byte/destination reason.
- **Fail-closed uploads.** `storePrivatePdf()` verifies byte length + SHA-256 and privacy before returning. A definitive or indeterminate failure deletes the new object best-effort and throws, so upload, arXiv download, snapshot and migration all refuse to persist a reference to an unverified object.
- **Cutover marker repair.** `20261124140000_cutover_marker_repair` corrects a legacy resolved-but-in-progress marker using the evidence still present (blocking issue count) and appends the corresponding history event.
- **Invitations cannot enter a dead workspace.** Acceptance rejects an expired/revoked/spent token and any invitation whose workspace is archived or soft-deleted.
- **Workspace attribution.** Bootstrap now creates user, workspace (`createdById`) and OWNER membership in one transaction; the workspace cannot exist without its creator. Rename/archive/unarchive/soft-delete/restore write their `AuditEvent` in the same transaction as the state change, so a failed audit cannot silently leave an unlogged lifecycle change.

**Membership/ownership invariants.** Creation requires only a signed session (zero-workspace users allowed). Ownership transfer is atomic; the last ACTIVE OWNER cannot be demoted, removed or have their membership disabled. Removing a member deletes only the membership row — authored annotations/comments and their attribution survive. An invitation grants no access until accepted; replay, revocation and expiry are rejected; existing-user acceptance never creates a second account.

**Audit (D-08).** `AuditEvent` is append-only with no update/delete API, OWNER-only reads, no FKs (snapshot attribution survives user/workspace deletion), and sanitized metadata with a content-field denylist. Activity Feed rows remain a separate, non-immutable concept; reading progress, task execution and contributions are not conflated with audit events.

**Preserved P1-T03–T07 guarantees:** credential envelope format, KEK rotation, embedding credential protection, `safeFetchUrl` IP pinning/redirect revalidation, credential masking, and worker graceful shutdown are unchanged; the worker only gained an injected execution-time workspace check.

---

## 0. Threat model (what we defend against)

| Adversary / event | Attack surface | Control |
|---|---|---|
| Stolen session cookie | `paper_viewer_session` HMAC cookie | short expiry + server-side revocation (`Session`) |
| Malicious workspace member | user-supplied PDF URLs, LLM base URLs, LLM cost | SSRF guard, key non-exfiltration, rate limits, RBAC |
| DB read / backup leak | `LlmConfig.apiKey` plaintext | envelope encryption |
| Cross-tenant snooping | any route or vector query | server-side membership checks + `workspaceId` on rows + 404 + Qdrant filters |
| Library scope bypass / `PRIVATE` or `TASK_PARTICIPANTS` leak | catalog, paper, file, retrieval, activity, Task/Project reference surfaces | single Workspace-scoped resolver + composition + 404/empty; only `WORKSPACE` activated (§12) |
| Agent cross-user memory/Skill/session access | Agent Runtime, tools, memory, Skills | server-side ownership/authorization; prompts/profiles are not boundaries (§11) |
| Workspace content leaking into global memory | memory writes/promotion | scope constraints + explicit promotion only; no automatic sync (§11) |
| Qdrant cross-Workspace or incompatible-space retrieval | vector search | Workspace/version/compatibility filters before exposure; Qdrant never authorizes (§11) |
| Hermes upstream compromise/instability | adapted Agent Core | pinned version, adapter boundary, license/security review (`D-40`) |
| Abuse of login/reset/LLM/Agent | unthrottled endpoints | rate limiting (Redis or in-memory); Agent quotas/cost limits |
| Crash mid-job | worker processing | claims/locks, idempotency, retries, dead-letter |
| Malicious/invalid input | 13 raw `.parse` call sites | `safeParse` sweep → 400 |

---

## 1. LLM API key encryption

**Current:** `LlmConfig.apiKey` is plaintext; only masked in API responses. Any DB read = key leak.

**Design — envelope encryption:**
- Generate a deployment **KEK** (key-encryption key) from a dedicated secret `LLM_KEY_ENCRYPTION_SECRET` (≥32 bytes) via HKDF-SHA256 (domain-separated), distinct from `AUTH_SECRET` so rotating auth doesn't strand keys.
- Per key: random 12-byte IV; encrypt `apiKey` with **AES-256-GCM**; store `{ ciphertext, iv, authTag, keyVersion }` on `LlmConfig` (new columns; drop `apiKey` after migration).
- `resolveLlmConfig()` decrypts in memory only; never logs the key; `maskApiKey` still governs API responses.
- `keyVersion` enables rotation: decrypt with old KEK, re-encrypt with new, flip version; a re-encrypt migration/script handles this.
- Env fallback key (`LLM_API_KEY`) is deployment-owned and not stored in the DB; still never exposed.
- **Tests:** encrypt→decrypt round-trip; tampered `authTag` rejected; wrong KEK fails; rotation produces readable keys.

---

## 2. SSRF protection

**Current (verified):** LLM *test* endpoint enforces `https://` and refuses to attach the stored key when the base URL changes — good, but narrow. `fetchPdfFromUrl` and `proxy-pdf` fetch user-influenced URLs with `redirect:"follow"` and no IP/host blocklist (only an ACM/IEEE denylist). `paper-text`/`pdf-snapshot` also fetch with `redirect:"follow"`.

**Design — a single shared `safeFetchUrl()` in `packages/core`/`apps/web/lib`:**
1. **Scheme:** `https://` only (http blocked except explicit localhost dev via env flag).
2. **DNS resolution:** resolve hostname → all A/AAAA records; reject if any is loopback (`127/8`, `::1`), RFC1918 (`10/8`,`172.16/12`,`192.168/16`), link-local (`169.254/16` — cloud metadata), CGNAT (`100.64/10`), IPv6 ULA (`fc00::/7`), unspecified, or multicast.
3. **Redirects:** `redirect:"manual"`; re-validate each `Location` (scheme + DNS + IP) up to a small hop limit. Never blindly follow.
4. **Host denylist:** retain the ACM/IEEE publisher denylist as a *convenience* layer, but the IP-level blocklist is the real control.
5. **Ports:** allow 443 (and 80 only under dev flag); block everything else.
6. **Timeouts + response caps:** `AbortSignal.timeout`, max download bytes, max content length check.
7. **LLM endpoints:** generalize the existing test-endpoint rule — the stored key is attached only when the base URL matches the configured host; changing it requires supplying a new key (already implemented) — and apply the same `safeFetchUrl` to *all* outbound LLM calls.
8. **Sidecar:** private network only, never a user-supplied URL; the worker builds the address from config.

**Tests:** unit cases for each blocked range, IPv6, redirect chains to internal hosts, DNS rebinding (resolved IP re-check), scheme downgrade; integration test that a member cannot fetch `169.254.169.254` via the PDF-URL route.

---

## 3. File upload validation

**Current:** `validatePdfUpload` checks extension + MIME + size. Direct upload does **not** check magic bytes; the snapshot path does (`looksLikePdf`).

**Design (extend existing module):**
- Promote `%PDF` magic-byte check to `packages/core/upload-validation.ts`; apply to **both** direct uploads and URL downloads.
- Enforce size cap (existing) and a page-count cap post-parse (bound Docling cost).
- Reject files whose declared MIME disagrees with content; store with the fixed object key derived from `workspaceId/paperId/sha256` (no user-controlled path components).
- Serve PDFs only through authorized routes with `Content-Type: application/pdf` and `X-Content-Type-Options: nosniff`.
- Area screenshots (`areaImage`) → object storage (later phase); served from a dedicated route with the same auth checks.

---

## 4. Session expiration and revocation

**Current:** cookie has no `maxAge`/`expires`, payload `{userId}`, no server record — permanent until `AUTH_SECRET` rotation.

**Design (see `DATA_MODEL.md` §2.1):**
- Cookie payload `{userId, sessionId, exp}`; HMAC signature unchanged (`timingSafeEqual`).
- `Session` row with `expiresAt`, `revokedAt`, `lastSeenAt`, `currentWorkspaceId`.
- Sliding window: renew `expiresAt` on activity (throttled `lastSeenAt` writes); absolute cap (e.g. 30 days idle, 90 days absolute).
- `logout` sets `revokedAt`; new "sign out everywhere" revokes all sessions for the user; admin can revoke a specific session.
- `getCurrentUser()` rejects expired/revoked sessions and resolves `currentWorkspaceId` (enables workspace switching).
- Reuse `PasswordReset.usedAt`/`Invitation.expiresAt` precedent for token hygiene.

**Tests:** expired/revoked rejection; signature tampering; workspace switch invalidated after member removal; sliding renewal.

---

## 5. Rate limiting

**Current:** none (only LLM 429 *retries*, not admission control).

**Design:**
- Keyed by `(route-class, IP)` and, where authenticated, `(route-class, userId)`:
  - `auth` (login, forgot/reset, bootstrap, invite accept): strict, e.g. 5/min/IP.
  - `llm` (chat, analyze, discover): token/cost-aware, e.g. 10/min/user + global cap.
  - `upload`: e.g. 10/hour/user.
  - `general`: generous default.
- **Storage:** Redis (already in Compose) with an in-memory sliding-window fallback for single-instance/Vercel deployments. Redis becomes *useful* rather than dead infra; it is **not** the job queue.
- Middleware / shared helper returns `429` with `Retry-After`; LLM-limit errors reuse the existing `llm_busy` shape.
- Bcrypt cost-12 already slows login; rate limiting stops reset-token and LLM-cost abuse.

**Tests:** rule boundaries, IP vs user keys, fallback store parity, `Retry-After` correctness.

---

## 6. Workspace and project authorization

- `getCurrentUser()` always resolves membership for the **session's active workspace** (`currentWorkspaceId`), never `findFirst` (the verified current bug).
- Every route: `requireCurrentUser()` → membership → `packages/core` predicate → act. No client-supplied `workspaceId` is trusted.
- New predicates: `canManageProjects`, `canManageResearchAreas`, `canAssignTasks`, `canEditOwnedContent`, `canViewResearchOutput`, `canPublishToDiscussion` (see `DATA_MODEL.md` §1.1).
- Member admin (currently missing): `PATCH`/`DELETE /api/members/[userId]` guarded by owner/admin; last-owner protection; audit log.
- Project access in v1 = workspace membership; `ProjectMember` deferred to the first restricted-access feature.
- `PaperChatMessage`→`Conversation` migration adds `workspaceId`, closing the S5 leak before multi-workspace ships.

---

## 7. Cross-tenant isolation

1. **Structural:** composite FKs `(workspaceId, anchorPaperId) → WorkspacePaper` on paper-linked rows; `workspaceId` on every new entity; `Embedding.workspaceId` for vector-layer filtering.
2. **Query discipline:** a shared `withWorkspace(workspaceId)` helper scopes Prisma calls; retrieval uses `buildRetrievalScope` (AI_RAG §2.1).
3. **Uniform 404** on cross-tenant resource access (no existence oracles).
4. **Tests:** for every new entity, a test creates two workspaces and asserts no cross-read/write; retrieval/embedding tests assert workspace filtering.
5. **Cron/ingest:** existing Bearer+`timingSafeEqual` guards retained; multi-workspace jobs iterate memberships serially with the `lockedAt` mutex and `workspace-rotation.ts` fairness.

---

## 8. Background job retries and idempotency

**Queue:** Postgres `SKIP LOCKED` (ADR-003) — enqueue in the same transaction as the domain write, so jobs are never lost.

- **Claim:** conditional `updateMany` sets `status=running`, `lockedAt=now()` only when `status IN (queued,failed)` and lock is null/stale (>10 min) — identical to `daily-digest.ts:384`.
- **Retries:** `attempts++`, `runAt = now + backoff(attempt)` (exponential + jitter), statuses `queued→running→failed→queued…→dead` after max (5).
- **Idempotency:** every job has a unique key (`@@unique([documentVersionId,type,workspaceId])`); duplicate enqueues are no-ops. Handlers must be safe to re-run (upserts, first-writer-wins, seal rows).
- **Poison jobs:** `dead` status + `lastError`, surfaced in `/api/health` and an admin view; never block the queue.
- **Heartbeat:** long jobs refresh `lockedAt`; stale locks are reclaimable.
- **Concurrency caps** per job type; graceful shutdown finishes in-flight jobs.
- **Rule:** no job mutates live data until all its stages succeed — cutover is atomic (Document Intelligence §5.10).

---

## 9. Audit logging

> **P1-T10-F correction.** The original design names a model `AuditLog`; the implemented model is **`AuditEvent`** (`packages/db/prisma/schema.prisma`, P1/D-08). The historical text below is preserved for provenance; the corrected statements in this box govern.

- `AuditEvent` is written by P1 for membership, role, ownership, invitation and workspace lifecycle events (D-08). Credential-change, content-sharing and future phase events are defined in the `AuditAction` enum but not yet emitted. The token is never stored: only its hash lives in `Invitation`, and audit `targetId` identifies the invitation.
- **Append-only:** no update/delete API; `AuditEvent` has no foreign keys (immutable `actorId`/`actorName`/`workspaceName` snapshots). P1-T10 additionally enforces this at the database level with BEFORE UPDATE/DELETE/TRUNCATE triggers. `metadata` is scrubbed by `sanitizeAuditMetadata()` (flat scalars, content/credential key denylist).
- Indexes: `@@index([workspaceId, createdAt])`, `@@index([workspaceId, action])`, `@@index([workspaceId, targetType, targetId])`. There is **no** `@@index([actorId, createdAt])`.
- Access: OWNER only (`GET /api/w/[workspaceId]/audit`). The Activity Feed is a separate, mutable, all-member table.
- **Retention (approved 2026-11-22, D-08b/c):** 12 months Activity, 24 months Audit, 30-day Workspace recovery. Cleanup is operational; **no automatic purge exists in P1**, and no purge job is enabled.
- **Observability v1 (2026-12-03):** audit rows now carry `event`, `outcome`, `subsystem`, `requestId`, `traceId` and `errorCode` (additive). Non-transactional audit writes retry, then fsync the complete payload to `AUDIT_SPOOL_DIR` and raise `AuditDeliveryError`; `pnpm audit:spool:drain` replays it. Transactional writes still fail the business transaction. Audit-trail reads are OWNER-only and emit `AUDIT_VIEWED`. Operational logs are centrally redacted and never stored in the canonical database; see `CENTRALIZED-LOGGING-AND-OBSERVABILITY.md`.

---

## 10. Security control summary

| Risk (audit ref) | Control | Status in design |
|---|---|---|
| No rate limiting (S1) | Redis/in-memory limiters | Phase 1 |
| Session never expires/revoked (S2) | `Session` + sliding expiry + revoke | Phase 1 |
| Plaintext LLM key (S3) | AES-256-GCM envelope + rotation | Phase 1 |
| Raw `.parse` → 500 (S4) | `safeParse` sweep | Phase 1 |
| `PaperChatMessage` no workspaceId (S5) | `Conversation` migration | Phase 2 |
| SSRF on PDF/LLM fetches (S6) | `safeFetchUrl` + redirect re-check | Phase 1 |
| CSRF (S7) | Keep `SameSite=Lax` + JSON + no permissive CORS | Preserved |
| Cron/ingest secrets (S8) | `timingSafeEqual` | Already correct |
| Job reliability | `SKIP LOCKED` claim + idempotency + dead-letter | Phase 3 |
| Cross-tenant isolation | composite FKs + workspaceId + 404 + tests | All phases |
| Research Library scope enforcement | single resolver + access-filtered composition + 404/empty | **L1a implemented (WORKSPACE only)** |
| `PRIVATE` / `TASK_PARTICIPANTS` activation | owner-only / participant-resolver designs are approved but deliberately not enabled | **Not activated (L1a)**; L1b not started |
| Agent cross-user memory/Skill access | server-side scope/ownership filters; no prompt/profile reliance | Phase 10 / `D-47` |
| Workspace content promoted to global memory | explicit promotion only; no automatic sync | Phase 10 / `D-44` |
| Qdrant cross-Workspace/incompatible retrieval | pre-similarity filters; Qdrant derived/not authorizing | Phase 3H / `D-38` |
| Hermes upstream compromise | adapter boundary, pinned version, licensing/security review | Phase 10 / `D-40` |

**Residual risks requiring human decision:**
- **AGPL-3.0** (verified license): any self-hosted modified fork served over a network must publish its source. If the intended product is proprietary, licensing must be settled before derivation (audit A7).
- Vercel deployment cannot host the worker → worker-dependent intelligence features require the self-hosted Compose topology (ADR-007).
- Encryption KEK is a deployment secret; losing it means re-entering LLM keys (documented runbook needed).

---

## 11. Agent Runtime, memory, Skills and Qdrant isolation (2026-11-30)

> **Status:** the twelve invariants below are **APPROVED ARCHITECTURAL REQUIREMENTS** (`D-47`). Detailed policies are **DECISION REQUIRED** (`D-44`–`D-47`). No runtime, memory, Skill, Qdrant or Hermes implementation is authorized by this section.

### 11.1 Mandatory invariants

1. A User Agent cannot access another user's personal memory.
2. A User Agent cannot access another user's private Skills.
3. Global personal memory is shared only across Workspaces of the same User.
4. Workspace research memory is isolated by Workspace.
5. Workspace document representations cannot leak across Workspaces.
6. Qdrant retrieval must apply Workspace and document-version filters **before** similarity results are exposed.
7. Tool calls must enforce active membership and authorization **server-side**.
8. Agent prompts are **not** security boundaries.
9. Hermes profile isolation alone is **not** sufficient proof of multi-tenant security.
10. Workspace context must not be persisted into global personal memory without explicit user authorization.
11. Session retrieval must respect the same ownership and Workspace boundaries as the data used in that session.
12. Agent-generated changes to persistent research data must follow ResearchFlow's domain authorization and audit policies.

If a required policy is not defined, record **DECISION REQUIRED**; do not invent one.

### 11.2 Enforcement layers

| Layer | Required enforcement | Not sufficient |
|---|---|---|
| Identity/auth | Authenticated `userId` from the signed session; server-resolved Workspace context | Client-supplied user/workspace/agent ids |
| Agent identity | One identity per User; ownership check on every read/write of personality/preferences/sessions | Workspace membership implying Agent sharing |
| Memory access | `scope=USER` filtered by `userId`; `scope=WORKSPACE` filtered by `userId + workspaceId`; no cross-Workspace union; no automatic promotion | Prompt instructions; memory labels; UI filtering only |
| Private Skills | `ownerUserId = actingUser` enforced in data access; no sharing columns/endpoints by implication | Skill name/profile/directory separation |
| Tool calls | Membership + role/visibility + resource ownership re-checked server-side per call | Agent prompt/tool description; model self-restraint |
| Sessions | User-owned; Workspace-tagged turns; retrieval respects current membership/Workspace boundaries | Session history treated as global memory |
| Qdrant | Workspace + active version/run/set + representation + model/dimensions/fingerprint filters before similarity; server-only credentials | Post-filtering results; Qdrant payload as authorization |
| Runtime | Per-user context isolation, quotas, secret scoping, bounded execution, cleanup | Shared mutable global context; profile isolation alone |
| Writes/audit | Domain authorization + audit/activity for persistent changes; sanitized metadata | Agent-generated writes bypassing normal routes/policies |
| Hermes boundary | Pinned upstream, adapter boundary, license/security review, no direct domain coupling | Importing unstable internals throughout the domain |

### 11.3 Memory-specific rules

- Global personal memory is **User-owned**, not Workspace-owned. It may be used across that user's Workspaces.
- Workspace research memory is keyed by `(userId, workspaceId)` and must never be read with only `userId`.
- Workspace-derived content must not be written to global memory without an explicit, auditable, user-authorized promotion operation (`D-44`).
- Automatic promotion and cross-Workspace synchronization are prohibited. No background job may implement them.
- Leaving/deleting a Workspace must make its research memory unreachable from other Workspaces.
- Memory content must be bounded/sanitized and must not contain secrets or another user's private data.
- Session history is not memory and must not be silently promoted.

### 11.4 Private Skills

- Skills are User-owned and private; no automatic Workspace sharing/publishing.
- Ownership is enforced server-side on every read/write/execute.
- A Skill cannot grant permissions the user lacks; every tool call re-authorizes.
- Skill instructions are untrusted input, not authorization.
- Sharing/publishing/collaborative management is out of scope; do not add endpoints/columns by implication.

### 11.5 Qdrant

- Qdrant is a derived, rebuildable index, never a source of truth or authorization authority.
- Every query filters Workspace, active document version/run/set, representation type and embedding compatibility before similarity results are exposed.
- Cross-Workspace retrieval and incompatible-vector comparison must be impossible by construction and covered by tests.
- Qdrant credentials are server-side; no client-direct access.
- Deleting/archiving a Workspace/document must make derived points unreachable even before physical cleanup.
- Rebuild/re-index/failure behavior is `D-38` (`QDRANT_ALIGNMENT.md`).

### 11.6 Hermes boundary

- Do not rely on Hermes profile isolation for tenant security.
- Adapt upstream Agent Core behind a ResearchFlow-owned boundary; pin versions and preserve license/attribution.
- Complete the source-level security/licensing/upstream assessment (`D-40`) before code extraction.
- Tool authorization, memory scoping and audit remain ResearchFlow responsibilities, not upstream defaults.

### 11.7 Decisions required

| ID | Policy still required |
|---|---|
| D-38 | Qdrant topology/sync/rebuild/failure/ops and formal pgvector retirement |
| D-40 | Hermes component reuse/security/licensing/upstream maintenance |
| D-44 | Memory promotion/consent/retention/deletion/audit/encryption/session boundary |
| D-45 | Shared-runtime isolation mechanism/quotas/secrets/sandboxing |
| D-46 | Model-selection and local/self-hosted transport/SSRF/allow-list policy |
| D-47 | Tool-authorization matrix, agent-write/audit/rate/cost policy |

**No runtime implementation was performed by this section.**

---

> **M0 Agent security contract (2026-12-11).** The twelve invariants above remain mandatory. The implementation baseline and normative enforcement details are frozen in `AGENT-SECURITY-CONTRACT.md` (identity, `runAsUserId`, tool allowlisting, ActorContext injection, strict schemas, prompt-injection boundaries, citation validation, approval binding, cross-Workspace isolation, membership revocation, cancellation/recovery, idempotency, secrets and audit). Where §11 is high-level, the M0 contract is the acceptance checklist. Memory scopes are `USER`, `USER_WORKSPACE` and `WORKSPACE` (shared deferred); Agent execution is recorded in `AgentRun`, never human `ActivitySession`. No implementation is authorized by this note.
>
> **M0-R1 Hermes boundary (2026-12-11).** The runtime is Hermes Agent v1.0.0. Hermes is single-tenant; its own policy states the only security boundary is OS-level isolation and profiles are not tenants. ResearchFlow therefore runs one Hermes sandbox per user, exposes only ResearchFlow tools, disables terminal/browser/file/code/MCP/cron/delegation, keeps provider keys in the ResearchFlow LLM Proxy, and authorizes every tool call in the ResearchFlow Tool Gateway. Hermes never receives ResearchFlow DB credentials, workspace provider keys or user tokens. The normative controls are `AGENT-SECURITY-CONTRACT.md` §2.2 and §25; the architecture is `HERMES-INTEGRATION-ARCHITECTURE.md`. No implementation is authorized by this note.

## 12. Research Library access-scope security (L1a, 2026-12-02)

> **Status:** L1a is **`PASS` for the WORKSPACE-only release** (`RESEARCH_LIBRARY_L1A_11_CLOSURE_REPORT.md`, L1a-11R.1). **`WORKSPACE` is implemented and tested.** **`PRIVATE` is approved as a design but not activated.** **`TASK_PARTICIPANTS` is approved as a design but not implemented** and always fails closed. L1b has not started. No Task Manager, non-paper resource, Qdrant, embedding, Agent or Knowledge Graph integration exists in L1a.

### 12.1 Boundary and resolver

- Every Library request starts from the server-resolved route Workspace and an **ACTIVE** `WorkspaceMembership`; a missing/inactive membership, deleted Workspace, or foreign resource returns `404`.
- A single server-side resolver is the access-policy source. List/count/facet surfaces use its query predicate; detail, file, metadata and mutation surfaces call it before returning data or bytes.
- Client-supplied `workspaceId`, role, owner, scope or task/reference ids are never authorization inputs. There is no permission cache; membership/scope/state are re-read per request.
- Archived Workspaces are readable per scope but all management/writes are denied. Archived resources remain readable per scope but read-only except restore.
- Denial is `404`/empty (no existence oracle). A management denial on an already-readable resource is `403`. Cross-Workspace rows are impossible through composite tenant FKs and still return `404` at the service boundary.

### 12.2 Access-scope matrix

| Scope | Read | Write / management | Activation status |
|---|---|---|---|
| **`WORKSPACE`** | Any ACTIVE member of the owning Workspace; lists/counts/search/retrieval/activity filtered to readable resources | Owner or `OWNER`/`ADMIN` for core metadata, archive/restore, ownership transfer; any ACTIVE member for Topic curation; references follow their own authority | **APPROVED + IMPLEMENTED + VERIFIED (L1a)** |
| **`PRIVATE`** | Owner only, if activated; `OWNER`/`ADMIN` get no override; not listed/counted for anyone else | Owner only; no new shared Task/Project references | **APPROVED DESIGN — NOT ACTIVATED**; no creation/transition path; excluded by the WORKSPACE-only release gate |
| **`TASK_PARTICIPANTS`** | If implemented, exactly `Task Creator ∪ Current Active Assignees ∪ Task Manager` for qualifying active Task references; union across tasks | Owner/authorized editor plus task edit authority for access-granting reference changes | **APPROVED DESIGN — NOT IMPLEMENTED**; resolver fails closed; requires L1b `TaskManager` + RT-01–RT-16 |

- `WORKSPACE` visibility never implies `PRIVATE`, `TASK_PARTICIPANTS`, public or system-wide access.
- For `TASK_PARTICIPANTS`, role-only `OWNER`/`ADMIN`, reviewers, approvers, Project members, task viewers, commenters and deliverable submitters do **not** gain access. Task participants are not an approval/reviewer electorate.
- `PRIVATE` protects Workspace-owned metadata/bytes/derived content; it does not retract a globally public `Paper` copy that exists outside the resource.

### 12.3 Composition and resource-level checks

The resolver is composed into, not duplicated by, every saved-paper surface:

- `/library` list/detail and catalog facets/counts;
- paper page, private file/proxy/download/arXiv routes;
- annotations, comments, labels, area images, reading state and chat/analysis;
- retrieval (`paper`, `project`, `workspace`) candidate sets;
- Topic/project pages and project retrieval;
- Task/deliverable anchors and Library Task/Project references;
- Activity and notification rows;
- save/remove/upload paths.

Reference rows never grant access and never copy content. `WorkspacePaper.projectId` is a separate filing, not a Library access grant. For `TASK_PARTICIPANTS`, adding a reference is an access-granting action and requires explicit authority/audit in L1b; removing the last reference preserves the stored scope and falls back to owner-only.

### 12.4 Background, deferred and file authorization

- The worker validator re-checks Workspace ACTIVE/not deleted, creator membership for USER tasks, a visible `WorkspacePaper`, and an ACTIVE `WORKSPACE` catalog row before invoking a handler.
- Deferred snapshot/analysis callbacks re-check the requester's membership, Workspace, paper link and current scope at execution time.
- The single PDF read path uses `canAccessPaperForUser` and workspace-owned storage; it never returns a storage URL or legacy public URL. File responses use `Cache-Control: private, no-store`.
- Real S3/Blob byte retrieval was not end-to-end exercised in L1a; the application authorization boundary and route composition were tested. Do not claim object-store verification.

### 12.5 Lifecycle, attribution and retention

- Archive is the only user-facing retirement in L1; archive/restore synchronizes `LibraryResource.state` and `WorkspacePaper.state` in one transaction with a version guard and audit row. No hard delete/purge/destructive cascade is exposed.
- Owner departure follows the per-scope policy: retain `WORKSPACE` as unowned with snapshot, archive `PRIVATE` with no transfer, retain `TASK_PARTICIPANTS` for qualifying participants; `ownerId` is `SetNull` and D-11 snapshots are immutable.
- D-26 dependency-based retention continues to apply. No purge job or legal-erasure workflow exists.

### 12.6 Implemented vs approved vs proposed

| Control / policy | Classification |
|---|---|
| `WORKSPACE` library resource authorization, tenancy FKs, 404/empty semantics, archive/restore, references, D-11 snapshots | **IMPLEMENTED + TESTED (L1a)** |
| `PRIVATE` owner-only access design | **APPROVED REQUIREMENT — NOT ACTIVATED** |
| `TASK_PARTICIPANTS` participant design (`Creator ∪ Active Assignees ∪ Task Manager`) | **APPROVED DESIGN — NOT IMPLEMENTED** (L1b) |
| `TaskManager`, participant resolver/composition, RT-01–RT-16 | **NOT IMPLEMENTED** |
| Hard delete/purge/legal erasure/Workspace deletion, non-paper resources, `LibraryResourceTopic`, real object-store verification | **DEFERRED / NOT IMPLEMENTED** |
| Time Tracking / Solidtime assessment (`UD1`–`UD13`, including monitoring/privacy) | **ASSESSMENT ONLY — NOT IMPLEMENTED**; unresolved |
| Qdrant, embeddings, Agent tools/memory, Knowledge Graph | **OUT OF SCOPE / NOT IMPLEMENTED** |

**No security guarantee is claimed for an unactivated scope.** L1a's verified guarantee is WORKSPACE-only isolation with no cross-Workspace access and no `PRIVATE`/`TASK_PARTICIPANTS` exposure.
