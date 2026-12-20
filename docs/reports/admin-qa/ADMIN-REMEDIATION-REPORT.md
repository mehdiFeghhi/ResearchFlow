# Admin Security Remediation & Reliability Hardening Report

**Date:** 2026-12-20  
**Starting commit:** `007e796520835d144ee8f6e5047fed60756b06b6` (`main`) + audit reports commit `20b6c507c07c82fcf2fd8cc7fc3d9c5a81aa01de` (PR #60, `docs/admin-qa-audit`, merged to `main` as `ec374e004c4c2674b45a350c8fc8495251933ea5` during remediation; its reports/evidence are preserved and extended here)  
**Remediation branch:** `fix/admin-security-reliability` (rebased ancestry: `20b6c50` is an ancestor of current `origin/main`, so the PR diff contains only remediation changes)  
**Runtime verified:** Next.js 16.5.3 production build (`next build` + `next start`), Turbopack, Node.js v24.13.0, pnpm 10.30.3, isolated PostgreSQL 16 databases (`rf_admin_remediation_qa_20261220`, `rf_admin_remediation_vitest`, `rf_admin_remediation_inv_test`), Playwright Chromium.  
**Final verdict:** **CONDITIONAL PASS** — AQ-01 Critical and all confirmed Medium defects are fixed and verified; no Critical/High findings remain. A small set of Low items and environment-dependent probes remain documented below for explicit acceptance.

> The original audit reports and evidence under `docs/reports/admin-qa/` are preserved unchanged. This report and `evidence/remediation/` record the remediation changes and new verification evidence.

---

## 1. Root Cause, Implementation, and Verification by Defect

### AQ-01 — Critical — Unauthorized Admin data in redirect response bodies

**Root cause.** Authorization existed only in `apps/web/app/admin/layout.tsx`. Next.js App Router renders layout and page in parallel; when the layout called `redirect("/no-access")`, each Admin page had already begun/run its Server Component data fetch and its output was serialized into the 307 response body. The browser followed the redirect, but raw HTTP clients received rendered Admin pages.

**Implementation.**
- Added `requirePlatformAdminPage()` in `apps/web/lib/platform-admin.ts`: resolves the canonical DB session and requires active, email-verified `PLATFORM_ADMIN`, then calls `redirect("/no-access")`; returns the admin (including IANA timezone for deterministic formatting).
- Updated the Admin layout and **every** Admin page before any data fetch:
  - `app/admin/page.tsx`
  - `app/admin/users/page.tsx`
  - `app/admin/users/[userId]/page.tsx` (removed `Promise.all([getAdminUserDetail, getPlatformAdminUser])`)
  - `app/admin/invitations/page.tsx`
  - `app/admin/workspaces/page.tsx`, `workspaces/[workspaceId]/page.tsx`
  - `app/admin/monitor/page.tsx`, `logs/page.tsx`, `audit/page.tsx`, `health/page.tsx`, `providers/page.tsx`
- Preserved the API guard (`requirePlatformAdminApi`) on every Admin route; no workspace-role fallback or session-default authority was added. PlatformAdmin remains independent of `WorkspaceRole`.
- `proxy.ts` is not used as a second authorization authority because it cannot perform the canonical DB-backed session/role check without duplicating auth logic; all page routes now redirect before queries and all API routes enforce the guard directly.

**Verification.**
- 13-test Playwright regression suite (`apps/web/tests/admin-security-regression.spec.ts`) covers anonymous and non-admin requests to all 11 Admin pages (including nested `/admin/users/[id]` and `/admin/workspaces/[id]`) in HTML and RSC modes with unique canary values. Every unauthorized HTML request returned `307 Location: /no-access`; every RSC request returned `307` with **zero-byte body**; no canary or Admin table markup appeared.
- Production probe (`evidence/remediation/verification-probes.txt`): 22/22 anonymous HTML checks and 22/22 non-admin HTML checks leaked **0** data markers; 44/44 RSC responses returned empty bodies.
- Valid PlatformAdmin requests to all 11 pages return `200` with expected canary content; browser client-side RSC navigation (`/admin` → `/admin/users`) works.
- Note: the unauthorized 307 HTML body still contains Next's generic error/root shell with the global i18n message catalog (~153 KB) and requested route parameters; it contains no Admin page markup, no authenticated page data, and no canary values. Database data queries are not reached because the page guard returns before them.

### AQ-02 — Medium — Invalid audit filters caused HTTP 500

**Root cause.** `listAdminAudit()` cast raw query strings to Prisma enums without runtime validation.

**Implementation.**
- Added `isAuditAction()` / `isAuditOutcome()` runtime guards in `lib/admin/service.ts`; invalid values are never passed to Prisma.
- `GET /api/admin/audit` now returns `400` with `{ error: "Invalid audit action filter" | "Invalid audit outcome filter" }` and `cache-control: no-store`.
- Audit page validates filters, ignores invalid values, and renders `200` with empty/valid results instead of the error boundary.
- Added unit tests for enum validation, invalid/valid filter propagation, and API/page verification.

**Verification.** `action=NOT_A_REAL_ACTION` → 400; `outcome=NOPE` → 400; valid filter → 200; `/admin/audit?action=NOT_A_REAL_ACTION` → 200.

### AQ-03 — Medium — Concurrent invitation creation leaves multiple pending tokens

**Root cause.** `createInvitation()` performed `UPDATE pending → revoked` then `INSERT` inside a default READ COMMITTED transaction with no lock or unique constraint. Concurrent transactions did not see each other's new row.

**Implementation.**
- New migration `packages/db/prisma/migrations/20261220090000_admin_invitation_active_uniqueness/migration.sql`:
  - Revokes historical duplicate active invitations (keeps newest per workspace/email) using a window function.
  - Adds partial unique index `Invitation_workspaceId_email_active_key` on `(workspaceId, email) WHERE acceptedAt IS NULL AND revokedAt IS NULL`.
- Updated Prisma schema comment and `lib/invitations.ts`:
  - Transaction acquires `pg_advisory_xact_lock(hashtext('researchflow:invitation:<workspaceId>:<email>'))` before revoke-and-create, serializing same-pair writes.
  - Bounded retry loop (3 attempts) on unique violation `P2002` as defense against direct/uncoordinated writers.
  - `createInvitation` accepts an optional DB client and optional platform audit payload so the platform `PLATFORM_INVITATION_CREATED` AuditEvent now commits inside the same transaction as the invitation/workspace audit/activity rows.
- Added PostgreSQL concurrency suite `apps/web/lib/admin/invitation-concurrency.db.test.ts` (7 tests, env-gated by `ADMIN_QA_TEST_DATABASE_URL`, refuses DB names without `test` or equal to `DATABASE_URL`): 8 simultaneous creates, DB partial-index enforcement, existing pending, expired unrevoked, explicitly revoked, independent addresses, concurrent retry; plus unit tests for retry and transactional platform audit.

**Verification.** New isolated-DB suite: 7/7 passed. Production API probe: 4 simultaneous `POST /api/admin/invitations` all `201`, DB pending count = **1** (total 4, 3 revoked). E2E regression test 3 concurrent requests → 1 pending.

### AQ-04 — Medium — User detail API double nesting

**Root cause.** `getAdminUserDetail()` returned `{ user, memberships, ... }`; route wrapped it as `{ user: detail }`.

**Implementation.** Canonical response schema is the detail object itself: `GET` returns `detail` (`{ user, lastActiveAt, memberships, invitations, deliveries, audit }`), and `PATCH` returns `{ ok: true, ...detail }`. No compatibility wrapper preserves the ambiguous nesting. Frontend action components already consumed `{ error }` / `{ ok }` only and need no change.

**Verification.** `top_keys=['audit','deliveries','invitations','lastActiveAt','memberships','user']`, `user.id` correct, `user.user` absent; missing user remains 404. Regression test covers both shape and 404.

### AQ-05 — Medium — Non-English Admin Invitations hydration errors

**Root cause.** A client component formatted `expiresAt` with `toLocaleDateString()` during SSR and hydration; server and browser locales/timezones differ (five non-English locales failed React #418). Other Admin pages used server-default locale/timezone.

**Implementation.**
- Added `lib/admin/format.ts` (`formatAdminDate`, `formatAdminDateTime`, `formatAdminTime`) that always supplies an explicit resolved locale and the PlatformAdmin's IANA timezone, with validation/fallback (`en`, `UTC`) and deterministic output.
- `requirePlatformAdminPage()` now returns the admin's timezone; `getPlatformAdminUser()` selects it.
- All 11 Admin pages use `getLocale()` + the admin timezone for dates instead of implicit server/client locale.
- `AdminInvitationManager` now receives a server-preformatted `expiresAtLabel` string and performs no date locale formatting during initial render/hydration.
- Added complete locale keys (provider statuses, roles, memberships, inference policies, personal connection label, usage truncation, skip link) to all six message catalogs with matching ICU placeholders (messages test suite passes).

**Verification.** All six locales (en/zh/fa/ar/fr/de) load `/admin/invitations` with **zero page errors**; screenshots/checks show localized date formats and correct RTL (`dir=rtl`) for fa/ar.

### AQ-06 — Medium — User detail horizontal overflow

**Root cause.** Grid used a fixed `320px` track; the `<aside>` lacked `min-w-0`; the reason input had intrinsic minimum width; the header flex item lacked `min-w-0`, so long names/emails drove document width beyond viewport.

**Implementation.**
- Layout `lg:grid-cols-[minmax(0,1fr)_minmax(0,320px)]`, `min-w-0` on aside/header children, `w-full min-w-0` on suspension reason input, `break-all`/`max-w-full` for long user names/emails/IDs.
- Regression test uses an intentionally long canary username/email/workspace name.

**Verification.** Final production browser audit: 0 overflow pages across light desktop 1440, dark desktop, mobile 375, Persian RTL 1280; long-canary test passes at 1440, 375, 320 and fa 1280 (document scrollWidth equals clientWidth = 375 even with ~100-character unbroken name/email).

### AQ-07 — Medium — Mobile scrollable tables not keyboard focusable

**Implementation.** Added reusable `components/admin/admin-table-scroll.tsx` (`role="region"`, `aria-label`, `tabIndex={0}`, `min-w-0 overflow-x-auto`; global `:focus-visible` supplies visible focus outline). Replaced all Admin table overflow wrappers (dashboard, users, user detail, invitations client component, workspaces, workspace detail, audit, providers ×3). Added `aria-label` to tables and `scope="col"` to all header cells.

**Verification.** Final axe-core 4.14.1 audit across 44 page-contexts: **0 violations** (previously 2 serious mobile `scrollable-region-focusable` nodes); regression test verifies every region has `tabindex="0"` and accessible name, all headers are scoped, tables named, nav has `aria-current="page"` and skip link.

### AQ-08 — Medium — Audit-view/denied-operation consistency and transaction boundaries

**Implementation.**
- Added new enum value `PLATFORM_ADMIN_ACCESS_DENIED` (migration `20261220090100_admin_audit_access_denied_action`) and catalog entry in `lib/audit.ts`.
- `requirePlatformAdminApi(request)` now writes an `AuditEvent` with `outcome=DENIED`, `action=PLATFORM_ADMIN_ACCESS_DENIED`, actor session userId, target `AdminApi`, targetId `METHOD /path`, errorCode `FORBIDDEN` for authenticated non-admin denials. Unauthenticated 401s remain operational logs (no actor; avoids anonymous ledger flooding).
- All Admin API routes pass their request to the guard.
- Page-level `AUDIT_VIEWED` events added to `/admin/audit` (`PlatformAudit` view) and `/admin/users/[id]` (`User` view), matching API GET behavior; duplicate views are distinct real user views, 404 user page does not audit.
- Transactional audit for Admin mutations:
  - `setUserSuspended`: single transaction with advisory lock `researchflow:platform-admin-account-mutations`, state check, user/session updates, and `recordAuditInTransaction` SUCCESS or DENIED (self/last-admin) audit rows. Idempotent no-op updates emit no duplicate audit.
  - `revokeUserSessions`: transactional lock + session update + audit (DENIED for self).
  - `revokeAdminInvitation`: transactional conditional revoke + audit (no duplicate when already revoked).
  - `createAdminInvitation` / `resendAdminInvitation`: platform `PLATFORM_INVITATION_CREATED` audit moved into the `createInvitation` transaction alongside `MEMBER_INVITED` AuditEvent and Activity; delivery status remains in `EmailDelivery`; email send stays after commit (avoiding network I/O in DB transaction). `resendFrom` retained.
- `AUDIT_VIEWED`/denied-access events remain best-effort via `recordAuditSafe` (no mutation to roll back).

**Verification.** Probe: audit page view increments `AUDIT_VIEWED`; user detail page increments target `AUDIT_VIEWED`; non-admin API call increments `PLATFORM_ADMIN_ACCESS_DENIED` DENIED; suspend writes SUCCESS audit in same transaction; no-op reactivate produces 0 events; append-only triggers remain intact. E2E regression test verifies page/denied audit rows. Unit tests verify transactional audit callbacks and idempotence.

### AQ-09 — Low — Tall sticky mobile header

**Implementation.** Mobile nav no longer wraps into a tall block: `AdminNav` is a client component with horizontal scroll on mobile (`overflow-x-auto`, `shrink-0` links) and normal wrap only at `sm+`; header is sticky only at `sm+`; skip link added.

**Verification.** Header height at 320 px reduced from **339 px to 92 px**; at 375 px navigation stays compact; no document overflow; all links remain keyboard focusable and nav is not hidden.

### AQ-10 — Low — Localization gaps

**Implementation.** Provider matrix headers and connection statuses use translated keys; workspace/membership/inference enum values mapped to localized labels; date/time uses locale-aware formatter; all new keys added to all 6 catalogs. Verified in Persian UI: no raw `HEALTHY/FAILED/UNTESTED/REVOKED` or `PERSONAL_ONLY/ACTIVE/member` visible; localized dates/labels render.

### AQ-11 — Low — SSE cursor boundary event loss

**Implementation.**
- `getRecentLogRecords()` and `readOperationalLogsAfter()` use inclusive timestamp comparison (`>= cursor`) so events sharing the cursor millisecond are not dropped; ring/file merge still deduplicates by `logRecordKey`.
- Monitor stream route tracks per-connection `sentKeys` (bounded to 4,000) to emit each record once despite inclusive polling; SSE `id` is now the stable `logRecordKey(safeRecord)`.
- Client `recordKey` includes `userId` and `workspaceId`, matching server `logRecordKey`.

**Verification.** Synthetic probe record at exact cursor timestamp is delivered (previously 0 hits) and emitted once across repeated polls (`evidence/remediation/sse-boundary-proof.txt`); unsupported duplicate flood suppressed per connection; browser monitor `product-milestone` E2E still passes.

### AQ-12 — Low — Chunked Admin body bypassed 2 MiB limit

**Implementation.** Admin mutation routes (`POST /api/admin/invitations`, `PATCH /api/admin/users/[userId]`) now use existing streaming `readJsonBody()` (checks declared Content-Length and enforces byte cap while reading, including chunked bodies) and return `413` for oversized bodies. `proxy.ts` comment about bounded route readers is now accurate for Admin routes.

**Verification.** Declared 2.3 MB body → 413; chunked 2.3 MB body → 413.

### AQ-13 — Low — Silent provider/usage truncation and metadata exposure

**Implementation.**
- `getAdminProviderOperations({ page, pageSize })`: paginated connection query (default 25, max 100) with `connectionsTotal`, `connectionsPage`, `connectionsPageSize`, `connectionsTotalPages`; provider summary computed via database `groupBy` across all connections (`revokedAt null` active statuses + revoked group), not from the current page; sort deterministic.
- `/api/admin/providers` accepts `page`/`pageSize`; `/admin/providers` supports pagination via `AdminPagination`, shows total count, localized headers/statuses, focusable table regions.
- `getUsageDashboard` now fetches `USAGE_ROW_LIMIT + 1` (20,001), reports `rowLimit`, `includedRows`, and `truncated`; both Admin providers and user usage pages show an explicit warning when truncated instead of silently undercounting. New translation key `usageTruncated` in all 6 locales.
- Provider metadata minimization: personal (`USER`) connections expose `ownerLabel: "Personal"` and `baseUrl: null`; user relation no longer queried for personal connections; workspace connections keep owner workspace name/baseUrl for operations. Credentials were never selected and remain excluded.
- Added unit tests with 20,001 usage rows and 260 provider connections; API/E2E tests cover pagination + personal metadata redaction.
- **Deferred sub-item:** invitations workspace selector still loads first 100 workspaces (`listAdminWorkspaces({ pageSize: 100 })`); installations with >100 workspaces cannot select beyond page 1 in that selector. Documented as Low deferred (not silently truncating provider/usage results addressed in this milestone).

### AQ-14 — Low — Pagination bounds and workspace metric semantics

**Implementation.**
- `listAdminUsers`, `listAdminInvitations`, `listAdminWorkspaces`, `listAdminAudit` now count first, compute `totalPages`, clamp page to `[1, totalPages]`, then fetch the clamped page. Huge page `2147483648` now returns `page=2` / `totalPages=2` with actual last-page rows instead of empty results with impossible page metadata.
- **Deferred sub-item:** workspace detail metric inclusion semantics (projects/tasks/journeys counts include archived records; library resources counted ACTIVE only) remain as originally implemented; changing meaning/labels requires explicit product decision. Documented as deferred Low.

### AQ-15 — Low — Table/navigation semantics

**Implementation.** Admin table wrappers have `role="region"` + `aria-label` + `tabIndex=0`; tables have `aria-label`; all `<th>` have `scope="col"`; `AdminNav` sets `aria-current="page"`; skip-to-content link added to layout with localized key and `#admin-main`; RTL logical `start` class used.

**Verification.** Regression tests assert scoped headers, named tables, focusable regions, active nav link, skip link; axe 0 violations across all modes.

---

## 2. Additional Security/Reliability Items

| Item | Remediation | Residual |
|---|---|---|
| Audit writes outside mutation transaction (PR-01) | Admin account/invitation mutations now write SUCCESS/DENIED audit in the same `$transaction`; invitation platform audit moved inside `createInvitation` transaction; `recordAuditInTransaction` rolls back mutation on audit failure. | View/denial events are non-mutating/best-effort via `recordAuditSafe`; email send stays after commit intentionally. |
| Missing health checks (PR-02) | `getAdminHealth()` now: probes S3 `HeadBucket` / Blob `list` with 3 s timeout when configured; reports `unconfigured`/`error`/`ok` truthfully; probes Qdrant live (`GET /collections`, retry disabled, 3 s timeout) when configured and `disabled` when unset; adds measured queue age/due count/lease freshness checks (`backgroundProcessing`, `workers`, `queue`); `redis` explicitly `not-used` because PostgreSQL is the durable queue (no Redis client exists); metric sources updated. Health subtitle updated in all 6 locales. | No separate worker heartbeat table exists; worker state is inferred from lease freshness/due PENDING age and source text says so. Configured live S3/Qdrant probes were unit-tested via mocks but not exercised against real configured backends in this environment (unconfigured in QA env); target environment should verify. |
| Concurrent user updates (PR-05) | Global platform-account mutation advisory lock serializes suspend/reactivate/session revoke, state transitions, and transactional audit ordering; no-op repeated state returns idempotently without duplicate audit. | Last-writer-wins semantics remain for sequentially conflicting admin intentions; no optimistic version field added. |
| CSRF (PR-03) | Added `lib/admin/csrf.ts`: validates `Origin` against request/APP_URL/host origins when present, rejects `Sec-Fetch-Site: cross-site`, rejects malformed Origin with 403 no-store; applied to all Admin mutation routes and logout POST. SameSite=Lax cookie remains primary layer; non-browser clients without Origin continue to work. | GET `/api/admin/audit` and user detail still write `AUDIT_VIEWED` on safe GET navigation; low risk, documented. |
| Provider metadata (PR-04) | Personal provider owner identity and endpoint `baseUrl` removed from Admin API/UI; only provider ops metadata remains. | Connection name/defaultModel/lastTestError still visible for operations; product privacy review can further minimize if desired. |
| Provider/usage limits | See AQ-13. | Workspace selector cap 100 deferred Low. |

---

## 3. Files Changed (Summary)

- **Authorization/AQ-01:** `apps/web/lib/platform-admin.ts`, `apps/web/app/admin/layout.tsx`, all 11 `apps/web/app/admin/**/page.tsx`.
- **Audit/CSRF/health/services:** `apps/web/lib/admin/service.ts`, `apps/web/lib/admin/csrf.ts`, `apps/web/lib/admin/format.ts`, `apps/web/lib/audit.ts`, `apps/web/lib/invitations.ts`, `apps/web/lib/private-storage.ts`, `packages/storage/src/pdf-storage.ts`, `apps/web/lib/usage/service.ts`.
- **Logging/monitor:** `apps/web/lib/logging/tail.ts`, `apps/web/lib/logging/sink.ts`, `apps/web/app/api/admin/monitor/stream/route.ts`, `apps/web/components/admin/live-monitor.tsx`.
- **UI/UX:** `apps/web/components/admin/admin-nav.tsx` (new), `admin-table-scroll.tsx` (new), `admin-invitation-manager.tsx`, `admin-user-actions.tsx`, `app/admin/providers/page.tsx`, `app/admin/users/[userId]/page.tsx`, `app/admin/users/page.tsx`, `app/admin/workspaces/page.tsx`, `app/admin/workspaces/[workspaceId]/page.tsx`, `app/admin/audit/page.tsx`, `app/admin/health/page.tsx`, `app/admin/logs/page.tsx`, `app/admin/page.tsx`, `app/admin/invitations/page.tsx`, `app/admin/monitor/page.tsx`, `app/(dashboard)/settings/usage/page.tsx`.
- **APIs:** all `apps/web/app/api/admin/**/route.ts` pass `request` to guard; mutation routes add CSRF + bounded body readers; `apps/web/app/api/auth/logout/route.ts` adds CSRF; `audit` validates filters; `providers` paginates.
- **Database:** `packages/db/prisma/schema.prisma` (new `AuditAction` value, Invitation invariant comment); migrations `20261220090000_admin_invitation_active_uniqueness`, `20261220090100_admin_audit_access_denied_action`.
- **Messages:** `apps/web/messages/{en,zh,fa,ar,fr,de}.json` new admin/usage keys.
- **Tests:** `apps/web/tests/admin-security-regression.spec.ts` (replaced 8-test defect repro suite with 13 passing regressions), `apps/web/lib/admin/invitation-concurrency.db.test.ts` (new 7-test DB suite), `apps/web/lib/admin/service.test.ts` (new 10 tests), `apps/web/lib/usage/service.test.ts` (new 2 tests), `apps/web/lib/invitations.test.ts` (+2 tests), `apps/web/package.json` script `test:admin-invitations-db`.

---

## 4. Test Execution Results (Final Build)

| Suite | Command / environment | Result |
|---|---|---|
| Web Vitest | `pnpm --filter @paper-viewer/web test` (full suite, env-gated DB tests skipped) | **1,910 passed, 0 failed, 556 skipped** (2,466 total, 285 files: 230 passed, 55 skipped) |
| PostgreSQL invitation concurrency | `ADMIN_QA_TEST_DATABASE_URL=<disposable test DB> pnpm --filter @paper-viewer/web exec vitest run lib/admin/invitation-concurrency.db.test.ts` | **7 passed, 0 failed** (the 7 tests counted skipped in default web suite were executed here) |
| Core Vitest | `pnpm --filter @paper-viewer/core test` | **246 passed, 0 failed** |
| New Admin security/regression Playwright | `tests/admin-security-regression.spec.ts` against production build | **13 passed, 0 failed, 0 skipped** |
| Existing Admin E2E | `product-milestone.spec.ts -g "platform administration"` and `product-completion.spec.ts -g "platform admin resends"` against production build | **2 passed, 0 failed** |
| Production build | `pnpm --filter @paper-viewer/web build` (Next.js 16.5.3 Turbopack) | **Success**, 81/81 static pages, TypeScript passed |
| TypeScript | `pnpm --filter @paper-viewer/web lint` (`tsc --noEmit`) | **Exit 0** |
| Migrations | `prisma migrate deploy` on fresh PostgreSQL 16 QA databases | **All 85 migrations applied**; partial unique index + enum present |

**Final executed count:** **2,178 passed, 0 failed, 549 effectively skipped, 0 blocked** (1,910 web + 7 isolated DB + 246 core + 15 Playwright). The 549 skipped are pre-existing environment-gated tests (external `*_TEST_DATABASE_URL`/service gates); the additional 7 skipped in the default web run are the new DB suite, executed separately with PostgreSQL above. Baseline web suite grew from 2,445 to 2,466 tests (+14 unit tests, +7 env-gated DB tests); new Playwright regression tests increased from 8 (6 expected failures) to 13 ordinary passing tests.

**Evidence:** `evidence/remediation/` contains `verification-probes.txt`, `regression-e2e-final.txt`, `existing-admin-milestone-e2e.txt`, `existing-admin-completion-e2e.txt`, `web-vitest-final.txt`, `core-vitest-final.txt`, `invitation-db-test.txt`, `build-and-lint-final.txt`, `browser-audit-summary.txt`, `browser-audit.json`, `inspect-ui-final.txt`, `fa-label-check.txt`, `sse-boundary-proof.txt`.

---

## 5. Remaining Risks and Deferred Findings

1. **AQ-13 workspace selector cap (Low, deferred):** invitation creation UI receives first 100 workspaces from `listAdminWorkspaces({ pageSize: 100 })`; >100 installations need selector pagination/search. Provider/usage truncation has been replaced with explicit pagination/truncation metadata.
2. **AQ-14 workspace metric semantics (Low, deferred):** Projects/Tasks/Journeys counts include archived records while Library resources counts ACTIVE only. Product decision required on labels/semantics; pagination boundary normalization is fixed.
3. **Worker heartbeat architecture (residual):** No dedicated worker heartbeat table exists; health accurately infers liveness from BackgroundTask lease freshness and due queue age and documents that an idle worker cannot be positively confirmed. Adding an explicit heartbeat table would be a larger architectural enhancement.
4. **Configured live external probes:** S3 HeadBucket/Blob list and Qdrant live probe code paths were unit-tested with mocks; QA environment had no S3/Qdrant configuration, so real configured connectivity was not exercised end-to-end. Status behavior for unconfigured/error and no-secret-leak behavior was verified. Target deployment should verify configured S3/Qdrant probes.
5. **Non-browser CSRF clients:** Requests without `Origin`/`Sec-Fetch-Site` are allowed and rely on SameSite=Lax; normal browser workflows send headers verified by tests. GET audit-view writes remain side-effecting but read-only; low risk accepted/documented.
6. **Node engine:** Node v24.13.0 is below declared `>=24.15.0`; build/tests succeeded with warning (environmental limitation).
7. **Unchanged scope:** Full 65-file Playwright suite and monorepo service tests were not run in full; only Admin-focused suites plus existing Admin specs were executed. No load/soak test was performed. Audit reports and original evidence remain preserved; no production data modification.

**Final assessment:** Critical AQ-01 is eliminated in the production build with comprehensive HTML/RSC/page/API/session/RBAC regression coverage, and AQ-02 through AQ-13/AQ-15 plus key reliability findings are fixed and verified. With only Low/product-decision and environment-specific residuals remaining, the remediation is **CONDITIONAL PASS** for release consideration after explicit acceptance of Section 5 items.

---

## 6. Final Remediation Closure — IV-01 and IV-02 (2026-12-20)

> Sections 1–5 above are the remediation-author record at the original remediation stage. The independent verification report (`ADMIN-REMEDIATION-VERIFICATION-REPORT.md`) verified commit `39a7365375e6eb57ba60291e723233a9b0307042` and issued **CONDITIONAL PASS** with two new Low findings, IV-01 and IV-02. This section records their closure on the same PR #61 branch (`fix/admin-security-reliability`), without rewriting the historical record.

### 6.1 IV-01 — Admin horizontal overflow — Fixed

- **Routes:** `/admin`, `/admin/workspaces/[workspaceId]`.
- **Implementation commit:** `1ee36ec` (`fix(admin): wrap long workspace and audit tokens without page overflow`).
- **Root cause:** Unbroken long workspace/audit/member tokens escaped flex/grid/text containers in the overview recent-audit list, workspace-detail heading and metadata, and workspace-detail recent-audit list.
- **Fix:** Added targeted `min-w-0` plus wrapping utilities (`break-words`, `[overflow-wrap:anywhere]`, and `break-all` on the LTR workspace identifier) in `apps/web/app/admin/page.tsx` and `apps/web/app/admin/workspaces/[workspaceId]/page.tsx`. Existing `AdminTableScroll` focusable/named regions are preserved; no global `overflow-x: hidden/clip` was introduced and no content was removed. RTL/LTR behavior and `dir="ltr"` on identifiers are preserved.
- **Regression tests:** New `apps/web/tests/admin-overflow-regression.spec.ts` seeds long unbroken workspace identifier/name, long audit event/actor/target tokens, and long unbroken member name/email. It asserts `/admin` and `/admin/workspaces/[workspaceId]` have no document/body overflow, no hidden/clip global overflow, wrapped text/readable content, and keyboard-focusable table regions at 1440, 375, and 320 px in `en` (LTR) and `fa` (RTL) — 12 route contexts. Result: **1 passed, 0 failed**.

### 6.2 IV-02 — Provider pagination clamp — Fixed

- **Endpoint:** `GET /api/admin/providers` → `getAdminProviderOperations()` in `apps/web/lib/admin/service.ts`.
- **Implementation commit:** `b17e291` (`fix(admin): clamp provider pagination page to valid totalPages range`).
- **Fix:** Count connections first, compute `connectionsTotalPages`, clamp normalized page to `Math.min(page, connectionsTotalPages)` and use that safe page for `skip`/response metadata, matching the other four Admin list functions. Malformed, negative, zero, fractional and infinite page inputs normalize to page 1 via existing `clampPage`; out-of-range and extremely large integers (including `2147483648`) clamp to the last valid page with real rows. Response fields and `pageSize` clamp contract are unchanged.
- **Regression tests:** Added 9 unit tests in `apps/web/lib/admin/service.test.ts` and an API regression test in `apps/web/tests/admin-security-regression.spec.ts`. Results: `service.test.ts` **19 passed, 0 failed**; Admin Playwright suite including the new API test **14 passed, 0 failed**.

### 6.3 Final verification results (Node.js v24.15.0)

- `pnpm --filter @paper-viewer/web test` → **1,919 passed, 0 failed, 556 skipped** (2,475 total; 230 passed files / 55 skipped files).
- Real-PostgreSQL invitation concurrency suite (`lib/admin/invitation-concurrency.db.test.ts`, isolated disposable DB) → **7 passed, 0 failed**.
- `@paper-viewer/core` → **246 passed**; `@paper-viewer/storage` → **2 passed**; `@paper-viewer/db` unit run → **110 passed, 0 failed, 205 skipped**.
- Admin Playwright: IV-01 `admin-overflow-regression.spec.ts` **1 passed**; `admin-security-regression.spec.ts` (AQ-01 regression suite + all Admin regressions + new IV-02 API test) **14 passed, 0 failed**; existing Admin E2E (`product-milestone` platform administration and `product-completion` platform admin resends) **2 passed, 0 failed**.
- `pnpm -r lint` (TypeScript for web/core/db/storage) → **exit 0**.
- `pnpm --filter @paper-viewer/web build` → **success**, Next.js **16.5.3**, **81/81** static pages generated under Node.js v24.15.0.
- Fresh disposable PostgreSQL 16.14 databases → **85/85** migrations applied.
- No existing security tests were weakened or removed.
- AQ-01 regression suite remains passing; all 11 remote PR checks were green at the prior verified head `1a7d571`, and the closure commits must re-pass CI on the updated PR head.

### 6.4 Remaining accepted limitations and backend conditions

The remaining Low/operational items and their classification (impact, v0.1.0 relevance, remediation necessity, explicit risk acceptance, deferral safety) are recorded in `ADMIN-DEFECT-REGISTER.md` Section 6.3 and `FINAL-ADMIN-REMEDIATION-CLOSURE.md`. Target-environment verification of AWS S3, Vercel Blob, and Qdrant remains a production-enablement condition; it does not block PR merge of code that does not claim production readiness.

**Closure verdict:** **PASS** for Admin remediation closure — IV-01 and IV-02 fixed, AQ-01 regression suite passing, relevant Admin tests and production build successful, no new Critical/High/Medium issues, and remaining Low limitations explicitly documented. PR #61 is ready for human-approved merge; not merged, and production readiness is not claimed until target-environment backend verification is completed.
