# Admin Feature Coverage Matrix

**Commit tested:** `007e796520835d144ee8f6e5047fed60756b06b6`  
**Final runtime:** Next.js 16.5.3 production build, isolated PostgreSQL 16 QA databases  
**Coverage status key:** `Tested` = scenario executed and expected behavior confirmed; `Tested — defect` = executed and defect(s) confirmed; `Partial` = some required scenarios not executable/not exercised; `Not executed` = inspected only or environment-limited.

## 1. Complete Admin Feature Inventory

### 1.1 Pages / Server Components (`apps/web/app/admin/`)

| Route | File | Purpose |
|---|---|---|
| Layout/nav | `layout.tsx` | Console shell, 9 nav links, admin identity, logout form, `getPlatformAdminUser()` redirect guard |
| `/admin` | `page.tsx` | Platform overview metrics, recent workspaces, recent audit, email delivery stats |
| `/admin/users` | `users/page.tsx` | User list, search, status/verification filters, pagination, links to detail |
| `/admin/users/[userId]` | `users/[userId]/page.tsx` | User account/membership/invitation/delivery/audit details + action panel |
| `/admin/invitations` | `invitations/page.tsx` | Invitation create form, invitation table, filter/pagination |
| `/admin/workspaces` | `workspaces/page.tsx` | Workspace list, search/status filter, counts, pagination |
| `/admin/workspaces/[workspaceId]` | `workspaces/[workspaceId]/page.tsx` | Workspace overview, counts, membership/owner table, recent workspace audit |
| `/admin/monitor` | `monitor/page.tsx` | Live operational event stream (client `LiveMonitor`) |
| `/admin/logs` | `logs/page.tsx` | Bounded operational log search/filter/detail/pagination |
| `/admin/audit` | `audit/page.tsx` | Platform audit search/filter (query/outcome/action)/pagination |
| `/admin/health` | `health/page.tsx` | API/env/DB/storage/email/agent/background/event-stream/provider health cards |
| `/admin/providers` | `providers/page.tsx` | Provider matrix, 30-day usage summary, connection metadata table |

### 1.2 Client Components (`apps/web/components/admin/`)

| Component | Purpose / interactions |
|---|---|
| `live-monitor.tsx` | EventSource connection, status (connecting/connected/reconnecting/disconnected/stale), pause/resume buffer, reconnect, filters/search, event detail, copy diagnostic JSON, duplicate suppression, 600-record cap |
| `admin-user-actions.tsx` | Suspend/reactivate account with confirmation + optional reason, revoke all sessions, self-action disable, status messages |
| `admin-invitation-manager.tsx` | Workspace/email/role creation form, create/resend/revoke with confirmations, status messages, client date rendering |
| `admin-pagination.tsx` | Shared previous/next page links preserving query params |

### 1.3 API Route Handlers (`apps/web/app/api/admin/`)

| Method & path | Auth guard | Handler/service behavior |
|---|---|---|
| `GET /api/admin/overview` | `requirePlatformAdminApi()` | `getAdminOverview()` |
| `GET /api/admin/users` | `requirePlatformAdminApi()` | `listAdminUsers()` with query/status/verification/page/pageSize |
| `GET /api/admin/users/[userId]` | `requirePlatformAdminApi()` | `getAdminUserDetail()` + `AUDIT_VIEWED` audit write |
| `PATCH /api/admin/users/[userId]` | `requirePlatformAdminApi()` | Zod validation; `setUserSuspended()` (transaction user + sessions, last-admin/self guards) |
| `POST /api/admin/users/[userId]/sessions/revoke` | `requirePlatformAdminApi()` | `revokeUserSessions()` (self guard) |
| `GET /api/admin/workspaces` | `requirePlatformAdminApi()` | `listAdminWorkspaces()` (non-deleted only) |
| `GET /api/admin/invitations` | `requirePlatformAdminApi()` | `listAdminInvitations()` (query/state/page) |
| `POST /api/admin/invitations` | `requirePlatformAdminApi()` | Zod validation; `createAdminInvitation()` (workspace active/non-deleted, email, role admin/member, email delivery) |
| `DELETE /api/admin/invitations/[id]` | `requirePlatformAdminApi()` | `revokeAdminInvitation()` (accepted conflict, idempotent revoked) |
| `POST /api/admin/invitations/[id]/resend` | `requirePlatformAdminApi()` | `resendAdminInvitation()` (accepted/revoked conflicts, archived workspace reject, new token) |
| `GET /api/admin/audit` | `requirePlatformAdminApi()` | `listAdminAudit()` + `AUDIT_VIEWED` audit write |
| `GET /api/admin/logs` | `requirePlatformAdminApi()` | `queryAdminLogs()` with sanitization, bounded query layer |
| `GET /api/admin/health` | `requirePlatformAdminApi()` | `getAdminHealth()` |
| `GET /api/admin/providers` | `requirePlatformAdminApi()` | `getAdminProviderOperations()` |
| `GET /api/admin/monitor/stream` | `requirePlatformAdminApi()` + per-IP rate limit 30/60s | SSE stream loop, cursor recovery, 30-minute max, abort cleanup |

Explicitly there are **no Admin Server Actions**; all Admin mutations are client `fetch()` calls to the route handlers above. The logout control posts to `/api/auth/logout`.

### 1.4 Backend Modules, Helpers, Background/CLI Processes

| Module | Role |
|---|---|
| `lib/platform-admin.ts` | `getPlatformAdminUser()` (session + DB user active/verified/PLATFORM_ADMIN), `requirePlatformAdminApi()` (401/403 + denied log), `recordPlatformAudit()` (workspace-null platform audit via `recordAuditSafe`) |
| `lib/admin/service.ts` | All Admin query/mutation services (overview, users, invitations, workspaces, audit, logs, health, providers) |
| `lib/session.ts` | Signed cookie + canonical Session row resolution, logout revocation, revocation helpers, 30-day fixed TTL, lastSeen refresh |
| `lib/audit.ts` | Append-only AuditEvent writer/spool fallback/transactional writer, metadata sanitizer |
| `lib/logging/query.ts`, `lib/logging/tail.ts`, `lib/logging/sink.ts` | Bounded JSONL log query, cursor tail reader, ring buffer, log sink status |
| `lib/usage/service.ts` | 30-day aggregated AI usage dashboard (up to 20,000 rows fetched) |
| `proxy.ts` | Next.js 16 Proxy: request IDs/traceparent, per-request nonce CSP, declared Content-Length API body limit (2 MiB default / 64 MiB upload paths) |
| `scripts/platform-admin.ts` | Operator CLI to list/grant/revoke `PLATFORM_ADMIN` with transactional audit (not exposed over HTTP; not executed in this audit) |
| `scripts/admin-account.ts` | Operator CLI disable/enable/revoke-sessions/list-sessions (not exposed over HTTP; not executed in this audit) |
| `scripts/drain-audit-spool.ts` | Drains local audit spool after DB failures (not executed in this audit) |
| Background processes relevant to Admin | SSE stream per open monitor connection (1 s polling loop, 30-min cap), inline transactional email delivery during invitation create/resend, audit spool fallback, Next's process log sink/ring. No dedicated Admin worker queue. |
| Auth/account background context | Email verification tokens/cooldown, background task worker (`apps/web/scripts/task-worker.ts`) feed Admin health counts but were not started in this audit. |

## 2. Coverage Matrix

| # | Feature | Frontend / component | Backend endpoints / service | Scenarios tested | Coverage status | Evidence references |
|---|---|---|---|---|---|---|
| A1 | Dashboard metrics and counts | `app/admin/page.tsx` | `GET /api/admin/overview`; `getAdminOverview()` | Normal render; values compared to DB (users 37/35/2/1/3, workspaces 3/2/1, pending invitations 6); empty installation with admin only; light/dark, mobile, fa RTL; page auth redirect | Tested — page-body leak AQ-01; no auto-refresh by design | `evidence/api-edge-cases.txt`, `evidence/empty-installation-states.json`, `evidence/browser-ui-ux-audit.json`, `evidence/unauthorized-response-leak-matrix.json` |
| A2 | Recent workspaces / recent audit / email delivery stats | `app/admin/page.tsx` | `getAdminOverview()` queries | Populated fixture; empty installation messages; consistency of API response | Tested — AQ-01 | `evidence/empty-installation-states.json`, `evidence/api-authorization-matrix.txt` |
| B1 | Admin login / session creation | `app/(auth)/login/page.tsx`, login route (shared) | `POST /api/auth/login`, `setSession()` | Valid admin login 303 + cookie; wrong password generic failure; suspended login rejected; unverified admin session cannot access Admin; cookie flags | Tested | `evidence/session-rbac-workflow.txt`, `evidence/security-integrity-probes.txt` |
| B2 | Logout / session revocation / replay | `app/admin/layout.tsx` logout form | `POST /api/auth/logout`, `revokeCurrentSession()` | Browser logout → `/login`; replay logged-out cookie → 401; other admin session remains valid; admin revoke-sessions invalidates all victim sessions | Tested | `evidence/session-rbac-workflow.txt`, `evidence/browser-interactions-fixed.json` |
| B3 | Session expiry / role change / suspension immediacy | Admin layout/API | `getSessionPayload()`, `getPlatformAdminUser()` | Expired Session row → 401; demote admin → 403 immediately; regrant → 200; suspend admin → existing session 401; unverified platform admin → 403 API/307 page | Tested | `evidence/session-rbac-workflow.txt` |
| B4 | Multiple sessions / renewal | Admin layout/API | `Session` model | Two admin sessions; logout one keeps other; admin revoke-all across victim sessions; fixed 30-day TTL (no sliding renewal endpoint) | Tested (renewal behavior inspected: fixed TTL, no renewal) | `evidence/session-rbac-workflow.txt`, `apps/web/lib/session.ts` |
| C1 | API-level RBAC for all Admin APIs | — | All 13 route files using `requirePlatformAdminApi()` | Unauthenticated GET/mutations 401; regular authenticated user (including workspace owner/admin) GET/mutations 403; PlatformAdmin GET baseline 200; direct API bypass of UI | Tested | `evidence/api-authorization-matrix.txt`, `evidence/new-admin-regression-e2e-summary.json` |
| C2 | Page-level authorization / direct navigation | `app/admin/layout.tsx` + all pages | `getPlatformAdminUser()` only in layout | Unauth/non-admin browser navigation redirects to `/no-access`; **direct HTTP response body leak checked via HTML and RSC** | **Tested — Critical defect AQ-01** | `evidence/unauthorized-response-leak-summary.txt`, `evidence/unauthorized-response-leak-matrix.json`, `evidence/admin-page-access-matrix.txt` |
| C3 | PlatformAdmin vs Workspace roles / horizontal escalation | Admin pages/layout | `getPlatformAdminUser()` checks `User.platformRole` only | Workspace OWNER/ADMIN (`qa_user`) denied all Admin APIs (403) and Admin pages; PlatformAdmin need not be workspace member; workspace-role changes cannot grant Admin APIs | Tested | `evidence/api-authorization-matrix.txt`, `evidence/session-rbac-workflow.txt` |
| C4 | IDOR / cross-workspace data access | Admin pages/APIs | Platform-wide Admin queries | PlatformAdmin can read all workspaces/users by arbitrary ID by design; missing IDs 404; regular users denied before resource lookup; user object IDs not accepted from unauthenticated callers | Tested (authorized global scope) — AQ-01 exposes to unauth | `evidence/api-edge-cases.txt`, `evidence/api-authorization-matrix.txt` |
| D1 | User list/search/filter/pagination/sorting | `app/admin/users/page.tsx`, `admin-pagination.tsx` | `GET /api/admin/users`; `listAdminUsers()` | Normal list 25/37; page 2 → 12 rows; query search; status active/suspended; verification verified/unverified; invalid filter values ignored; huge page no crash; fixed `createdAt desc` (no sort UI) | Tested — UI pagination/search/filter confirmed | `evidence/browser-interactions-fixed.json`, `evidence/api-edge-cases.txt`, `evidence/browser-ui-ux-audit.json` |
| D2 | User detail / status / role / activity / memberships / deliveries | `app/admin/users/[userId]/page.tsx` | Page + `GET /api/admin/users/[userId]`; `getAdminUserDetail()` | Existing user page render; missing user → 404 page/API; data sections; self-action buttons disabled; API shape; horizontal overflow; view audit | **Tested — defects AQ-04, AQ-06, AQ-08** | `evidence/api-edge-cases.txt`, `evidence/browser-interactions-fixed.json`, `evidence/browser-locale-hydration-overflow-keyboard.txt`, `evidence/security-integrity-probes.txt` |
| D3 | Suspend / reactivate / revoke sessions | `admin-user-actions.tsx` | `PATCH /api/admin/users/[userId]`, `POST .../sessions/revoke`; `setUserSuspended()`, `revokeUserSessions()` | Valid suspend/reactivate via UI + API; sessions revoked; victim cookie 401; login rejected; self-suspend/self-revoke 400; cancel dialog unchanged; invalid boolean/reason/body 400; 404; audit events written; DB session reason verified | Tested (happy/failure paths); concurrent updates not stress-tested (PR-05) | `evidence/browser-interactions.json`, `evidence/session-rbac-workflow.txt`, `evidence/api-edge-cases.txt` |
| E1 | Workspace list/filter/pagination | `app/admin/workspaces/page.tsx` | `GET /api/admin/workspaces`; `listAdminWorkspaces()` | Normal non-deleted list; soft-deleted excluded; query/status active/archived/junk; page/pageSize clamp; huge page; empty filter state; counts; UI render/theme/RTL | Tested — AQ-01, boundary AQ-14 | `evidence/api-edge-cases.txt`, `evidence/browser-interactions.json`, `evidence/browser-ui-ux-audit.json` |
| E2 | Workspace detail/members/audit | `app/admin/workspaces/[workspaceId]/page.tsx` | Page; `getAdminWorkspaceDetail()` | Existing workspace detail; missing/deleted → 404; membership table; recent workspace audit; archived task counted in Tasks (semantics AQ-14); no mutation surface in Admin | Tested — AQ-14, AQ-01 | `evidence/browser-interactions.json`, `evidence/api-edge-cases.txt` |
| E3 | Cross-workspace access attempts | Admin auth layer | `requirePlatformAdminApi()`, layout guard | Non-admin workspace owner denied Admin APIs/pages; PlatformAdmin global read by design | Tested — AQ-01 | `evidence/api-authorization-matrix.txt`, `evidence/unauthorized-response-leak-matrix.json` |
| F1 | Live monitor SSE connect/events/pause/reconnect/tabs/cleanup | `live-monitor.tsx`, `app/admin/monitor/page.tsx` | `GET /api/admin/monitor/stream` | Connected status; new audit log event delivered; pause buffers (`Resume (0)` → `Resume (1)`); resume flushes; manual reconnect; second tab; close/navigation emits `ADMIN_MONITOR_STREAM_CLOSED`; unauth 401/nonadmin 403 | Tested — cursor boundary defect AQ-11; auto-reconnect on network fault not simulated | `evidence/browser-interactions.json`, `evidence/api-authorization-matrix.txt`, `evidence/security-integrity-probes.txt` |
| F2 | Monitor stream rate limit / resource cleanup | Route + limiter | `accountFlowLimiter` key `admin:stream:ip`; abort listener; 30-minute loop cap | 32 rapid authenticated connections: 30×200, 2×429 with `Retry-After: 51`; browser close cleanup logged; request abort cleanup observed | Tested | `evidence/final-probes.txt`, `evidence/browser-interactions.json` |
| F3 | Event ordering/duplicates/missing at cursor | `live-monitor.tsx` | `readOperationalLogsAfter()` (`lib/logging/tail.ts:45-48`) | Synthetic boundary record at exact cursor timestamp: omitted (`after-1ms` hit, exact timestamp 0 hits); code inspection of dedup keys | **Tested — defect AQ-11** | `evidence/security-integrity-probes.txt` |
| G1 | Logs search/filter/pagination/details/sanitization | `app/admin/logs/page.tsx` | `GET /api/admin/logs`; `queryAdminLogs()`, `queryOperationalLogs()`, `sanitizeLogRecord()` | Default 100 records; source/scanned lines shown; search/level/category/from/to; next link offset; invalid level/from ignored; limit clamp 500/offset clamp 10000; empty state; detail rendering; sanitized metadata allow-list | Tested — AQ-01 body leak (488 KB unauth) | `evidence/browser-interactions.json`, `evidence/api-edge-cases.txt`, `evidence/unauthorized-response-leak-summary.txt` |
| G2 | Audit list/filter/search/pagination/details | `app/admin/audit/page.tsx` | `GET /api/admin/audit`; `listAdminAudit()` | Valid action/outcome/query filters; invalid date ignored; empty state; pagination; append-only DB triggers (UPDATE/DELETE rejected); Activity vs Audit distinct tables/semantics | **Tested — defects AQ-02 (500), AQ-08 (view audit)** | `evidence/api-edge-cases.txt`, `evidence/browser-interactions.json`, `evidence/security-integrity-probes.txt` |
| G3 | Audit integrity/consistency | Service + audit writer | `recordPlatformAudit()` → `recordAuditSafe()`; `recordAuditInTransaction()` | Append-only triggers verified; suspend/revoke/invite audit rows verified; denied API calls absent from AuditEvent; page vs API `AUDIT_VIEWED` counts compared | **Tested — AQ-08; potential risk PR-01** | `evidence/security-integrity-probes.txt`, `evidence/session-rbac-workflow.txt` |
| H1 | Provider matrix/usage/connections visibility | `app/admin/providers/page.tsx` | `GET /api/admin/providers`; `getAdminProviderOperations()`, `getUsageDashboard()` | Populated and empty fixtures; status counts (HEALTHY/FAILED/UNTESTED/REVOKED); no credential fields or API key in HTML/API; baseUrl/lastTestError metadata in API; truncation limits; local usage empty; credentials excluded | Tested — AQ-13 boundary; privacy note PR-04 | `evidence/browser-interactions.json`, `evidence/empty-installation-states.json`, `evidence/api-edge-cases.txt` |
| H2 | AI/Agent runtime visibility | Health page/service | `getAdminHealth()` (`agentRuntime`, providers) | Agent disabled state shown; no Agent enabled in test env; provider health based on recorded statuses not live probe | Tested read-only; live provider probe not exercised in Admin | `evidence/empty-installation-states.json`, `evidence/browser-interactions.json` |
| I1 | Health checks (env/db/api/storage/email/agent/background/eventStream/providers) | `app/admin/health/page.tsx` | `GET /api/admin/health`; `getAdminHealth()` | Empty env: db/env/api ok, storage/email unconfigured, agent disabled, background/providers ok; fixture with failed task/provider: degraded statuses; durations/sources shown; no Redis/Qdrant/worker connectivity checks | Tested — coverage gap PR-02; real outage fault injection not executed | `evidence/empty-installation-states.json`, `evidence/browser-interactions.json`, `evidence/security-integrity-probes.txt` |
| J1 | Theme light/dark/system | All Admin pages | Root layout + CSS tokens (`globals.css` maps `bg-white` to `--rf-raised`) | Light, dark, system OS preference resolved; computed surfaces and axe contrast in light/dark; screenshots | Tested — passed | `evidence/browser-ui-ux-audit.json`, `evidence/browser-interactions.json`, `evidence/screenshots/light_admin_users.png`, `evidence/screenshots/dark_admin_users.png` |
| J2 | Responsive/mobile | All Admin pages | Tailwind responsive layout | 1440×1000, 375×812, 320×640; overflow measurements; axe at mobile; screenshots | **Tested — defects AQ-06, AQ-07, AQ-09** | `evidence/browser-ui-ux-audit.json`, `evidence/browser-locale-hydration-overflow-keyboard.txt`, `evidence/screenshots/mobile_admin.png` |
| J3 | RTL/Persian/localization | All Admin pages, messages catalogs | `i18n`, `messages/{en,zh,fa,ar,fr,de}.json` | 208 Admin keys present across 6 locales; fa RTL html dir/lang; fa UI render/screenshots; non-English hydration checks; hard-coded provider headers/raw enums | **Tested — defects AQ-05, AQ-10** | `evidence/browser-ui-ux-audit.json`, `evidence/browser-locale-hydration-overflow-keyboard.txt`, `evidence/screenshots/fa_admin_users.png` |
| J4 | Keyboard/a11y semantics/forms/console/network | All Admin pages/components | React markup + axe-core 4.14.1 | 22-tab keyboard walk with visible 2px focus outline; axe WCAG2/21/22/best-practice across contexts; table scope/caption inspection; 0 console errors (except AQ-05 hydration); CSP no violations; form labels; status roles; 404/500 error states | **Tested — defects AQ-07, AQ-15, AQ-05** | `evidence/browser-ui-ux-audit.json`, `evidence/browser-locale-hydration-overflow-keyboard.txt`, `evidence/browser-interactions.json` |
| K1 | Security headers/CSP/no-store | `proxy.ts`, `next.config.mjs` | Next 16 Proxy + config | CSP nonce + strict-dynamic, frame-ancestors none, X-Frame DENY, nosniff, Referrer-Policy, Permissions-Policy, HSTS (prod), no-store API/page; no CORS header; cookie flags | Tested | `evidence/security-integrity-probes.txt`, `evidence/session-rbac-workflow.txt` |
| K2 | Injection/XSS/CSRF/body limits | Admin forms/pages/APIs | React escaping, Prisma, Zod, `proxy.ts` body limit | Stored XSS in user name rendered literally/no execution; SQLi query payload returned 0; declared 2.3 MB body → 413; chunked 2.3 MB reached route validation (AQ-12); CSRF relies on SameSite Lax (PR-03) | Tested — AQ-02, AQ-12; PR-03 | `evidence/final-probes.txt`, `evidence/api-edge-cases.txt`, `evidence/session-rbac-workflow.txt` |
| L1 | Performance | All pages/APIs | Query services | Local production API latencies 8–27 ms (3 samples); DOMContentLoaded ~35–139 ms; monitor `networkidle` delayed by persistent SSE (measurement artifact); provider 20k row cap/log scan bounds; no load test | Partial — local single-user measurements only | `evidence/security-integrity-probes.txt`, `evidence/browser-ui-ux-audit.json` |
| M1 | Operator CLI / spool drain / background worker | `scripts/platform-admin.ts`, `scripts/admin-account.ts`, `scripts/drain-audit-spool.ts`, `scripts/task-worker.ts` | Separate tsx CLIs | Static inspection only; not executed (avoid altering operator state beyond API scope) | Not executed (static inspection) | `apps/web/scripts/*.ts` |

## 3. Scenario Coverage Notes (Required Test Scenarios)

| Required scenario class | Coverage |
|---|---|
| 1. Normal successful operation | Tested for every Admin page/API and UI mutation (dashboard, users, invitations, workspaces, monitor, logs, audit, health, providers). |
| 2. Unauthenticated request | Tested for all 13 Admin API route files (401) and all 11 pages (browser redirect + raw body leak finding); stream 401. |
| 3. Authenticated non-admin request | Tested for all Admin APIs/pages including workspace OWNER/ADMIN; 403 API / `/no-access` page, but **body leak applies to non-admin too (AQ-01)**. |
| 4. Invalid input | Tested invalid email/role/workspaceId, invalid PATCH boolean/reason/body, invalid enum audit filters (AQ-02), invalid dates/levels/state ignored, huge/negative/NaN pagination, invalid IDs 404. |
| 5. Missing resource | Missing user ID page/API 404; missing workspace page/API 404; missing invitation revoke/resend 404; deleted workspace invite 404; archived workspace invite 400. |
| 6. Boundary conditions | Expired invitation resend (201; old revoked + new pending); accepted/revoked invitation conflicts 409; idempotent revoke; self actions 400; workspace selector cap 100 (AQ-13); provider take 200/usage 20k caps (AQ-13); huge page returned empty 200 (AQ-14); SSE cursor boundary (AQ-11). |
| 7. Backend failure | **Not fault-injected at runtime** (shared local services protected). Degraded health indicators verified using failed background task/provider rows; DB-outage branch inspected only (PR-02). Client fetch failure handling inspected in components; no network-failure browser injection executed. |
| 8. Concurrent or repeated operation | Concurrent invitation creation executed → defect AQ-03. Repeated revoke invitation idempotent pass; repeated suspend/reactivate sequential pass; concurrent user updates not stress-tested (PR-05). |
| 9. Direct API access | Tested outside UI for every Admin endpoint (401/403/200/validation/edge cases) and RSC requests (`RSC: 1`) for all pages (307 empty under Next 16; HTML body still leaks AQ-01). |
| 10. Cross-workspace access attempt | Regular user with OWNER/ADMIN workspace memberships denied Admin APIs/pages; PlatformAdmin global access is intended; soft-deleted workspace excluded from list/detail and invite 404; non-member semantics for Admin APIs are platform-global by design. |

## 4. Areas Not Executed / Environmental Limitations

- Full 65-file Playwright E2E suite: only 2 existing Admin specs + new Admin regression spec were executed; 63 other spec files were not run.
- 54 Vitest files (549 tests) were skipped by their own environment gates (`*_TEST_DATABASE_URL`, external services) and were not enabled.
- Redis/Qdrant/MinIO live connectivity and DB/queue outage injection were not performed; Admin health does not include them (PR-02).
- Agent and hosted AI/email integrations were intentionally not enabled; invitation email used the `file` capture adapter.
- No uncontrolled load/stress test; performance numbers are loopback single-user samples.
- Auto-reconnect after forced server-side stream termination and out-of-order delayed events were not simulated; reconnection button, second tab, cleanup, and cursor boundary were tested.
- Operator CLIs (`platform-admin`, `admin-account`, `drain-audit-spool`, `task-worker`) were not executed in this audit to avoid changing operator state beyond API scope.
- Browser coverage is Chromium only; Firefox/WebKit and real assistive-technology screen readers were not exercised (axe-core + manual semantics inspection used).
