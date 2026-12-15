# ResearchFlow — Technical Architecture Findings

**Date:** 2026-12-15
**Scope:** canonical data model, tenancy, auth, integrations, Agent runtime, migrations.

## 1. Canonical architecture verified

- **Identity & tenancy:** `getWorkspaceContext` remains the single resolver. Route workspace IDs are authoritative; legacy session-default routes resolve an active membership deterministically and never use a stale/default foreign workspace as authorization. Platform role (`User.platformRole`) remains separate from `WorkspaceMembership.role`.
- **Sessions:** database-backed `Session` rows with hashed bearer tokens (`tokenHash`), logout/password/reset/suspension and now platform-admin session revocation. Legacy unsigned/session-less cookies are rejected.
- **Models:** 88 Prisma models covering canonical user/workspace/project/journey/task/activity/library/document/website/provider/agent domains. No duplicate document, report, provider or identity models were introduced.
- **Journey:** `Journey` → `JourneyPath` → `JourneyPathNode` over canonical entities (`PAPER/TASK/TOPIC/REPORT/FINDING/WEBSITE`). Node layouts are per journey/scope (`shared`/`personal`) with optimistic versions. Journey differs from Topic Knowledge Graph.
- **Library:** `LibraryResource` remains the canonical catalog row over `WorkspacePaper`; paper/website lanes are intentionally distinct. Website snapshots carry immutable versions and hashes.
- **Agent:** canonical `Agent`, `AgentConversation`, `AgentMessage`, `AgentRun`, events/tool calls/artifacts/approvals/evidence/sandbox; Hermes stays outside the repo runtime via the pinned plugin/tool gateway/proxy contracts.

## 2. Changes in this milestone

1. Additive enum migration `20261216090000_admin_session_revocation` adds `AuditAction.USER_SESSIONS_REVOKED`.
2. Admin service adds `revokeUserSessions` (transactionally revokes active sessions without suspension; self-revocation disabled; audited) and `resendAdminInvitation` (issues fresh token, revokes old pending link via canonical `createInvitation`, records delivery).
3. Admin workspace detail read model exposes membership role/status and entity counts without loading private research content.
4. Website tool schemas added to `services/hermes-plugin/researchflow_hermes/tools/schemas.py` and `plugin.yaml` (v1.4.0, 36 tools). `research.create_report_draft` and `research.create_note` schemas/execution now bind canonical website + immutable snapshot IDs.
5. `ProcessSandboxDriver` now forwards `AGENT_MEMORY_ENABLED`, `AGENT_SKILLS_ENABLED`, write-approval and bundled-skills settings into generated Hermes `config.yaml` (matching OCI driver).
6. `FilterDropdown` keyboard handling now supports Enter/Space activation.
7. Deliverable draft resets synchronously on task identity change; form keyed per task.
8. Root metadata, error, not-found, no-access, activity/project error boundaries and usage table headers are localized in all six catalogs.
9. CI DB-gated environment includes `WEBSITE_TOOLS_TEST_DATABASE_URL`.

## 3. API and boundary review

- 191 route handlers inspected; workspace-scoped mutations resolve `resolveApiWorkspace` (writable check) and re-authorize on every call.
- PDF proxy retains HTTPS/private-network rejection; explicit E2E proves `http://127.0.0.1` PDF source is rejected 502.
- Website rendering remains isolated through `playwright-core`; every request is fetched via `safeFetchUrl` with private-network approval only when the canonical URL itself is loopback. Conditional headers/304 and embed-blocking headers are preserved in browser-rendered capture.
- Website sessions are per workspace/user/host, AES-256-GCM encrypted and destination-bound; only masked hints returned; revocation deletes encrypted material.
- Email SMTP adapter validates TLS, AUTH PLAIN/LOGIN, bounded timeouts; Resend webhook verifies Svix HMAC/timestamp and updates delivery status by provider id/recipient.
- Provider credentials stay encrypted/destination-bound; proxy strips provider override fields, preserves tool conversation fields and usage/cache metrics.

## 4. Migration verification

- `prisma validate`: valid.
- Fresh disposable DB: 80 migrations applied, 88 tables, no drift (`prisma migrate diff --exit-code` exit 0), 43 audit/append-only triggers present.
- Existing verification DB incrementally applied latest migration successfully.
- No historical migration was edited.

## 5. Known architectural boundaries

- Legacy session-default pages (e.g. `/library`, `/reports`, `/settings/*`) remain compatibility routes redirecting/resolving active context; workspace-authoritative `/w/[workspaceId]/*` routes are used for new surfaces and never fall back.
- Website snapshots do not enter paper `Document`/`Chunk`/`Qdrant` pipelines by design; Agent website tools expose immutable snapshot provenance directly.
- Local process sandbox driver is development-only and explicitly refused in production; OCI/external runtime remains deployment configuration.
