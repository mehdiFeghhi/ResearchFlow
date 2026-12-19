# Admin Security Audit

**Commit:** `007e796520835d144ee8f6e5047fed60756b06b6`  
**Runtime:** Next.js 16.5.3 production build (`next build` + `next start`), Node 24.13.0, isolated QA database  
**Method:** Code review of all Admin routes/pages/services/auth/session/audit/proxy modules, direct API and raw HTTP integration probes, database-backed checks, Playwright browser checks, and destructive-safe negative tests on disposable fixtures only. No external systems, production infrastructure, real credentials, or real user data were touched.

## 1. Security Verdict

**FAIL — Critical broken access control / sensitive data exposure (AQ-01) confirmed in production build.**

The Admin **API** authorization model is well implemented: every `/api/admin/*` route handler calls `requirePlatformAdminApi()`, which resolves the canonical session row and re-reads `User.platformRole`, `disabledAt`, and `emailVerifiedAt` from PostgreSQL on each request. Every unauthenticated API call returned 401 and every regular/workspace-admin user call returned 403.

The Admin **page** authorization model is not sufficient: `apps/web/app/admin/layout.tsx` is the only guard for 11 Server Component pages. Because Next.js renders layouts and pages in parallel, Admin data queries execute and rendered data appears in the HTTP 307 redirect response body to unauthenticated and non-admin callers. This is a release-blocking data exposure.

## 2. Role Model and Authorization Analysis

| Principal | Expected access | Observed |
|---|---|---|
| Unauthenticated | No Admin APIs/pages | All 10 Admin GET APIs and 5 mutation endpoints → 401; browser navigation → 307 `/no-access`. **But raw 307 HTML body contains rendered Admin data (AQ-01).** |
| Regular user | No Admin APIs/pages | All Admin APIs → 403; browser page URL `/no-access`. **Raw 307 body leaks data (AQ-01).** |
| Workspace OWNER/ADMIN (non-PlatformAdmin) | No Admin APIs/pages | Tested with fixture user owning/administering workspaces: all Admin APIs 403; page `/no-access`; no implicit platform authority from workspace role. |
| PlatformAdmin (verified, active) | Full Admin console | All Admin APIs 200; all 11 pages 200; writes/audits work as documented. |
| PlatformAdmin but `emailVerifiedAt = null` | No Admin access | Login creates session but Admin API 403 and Admin page 307 `/no-access`. |
| Suspended PlatformAdmin | Immediate loss of session/access | Existing session request → 401; login rejected generic invalid credentials; sessions revoked with reason `platform-admin-suspension`. |
| Demoted PlatformAdmin (`platformRole → USER`) | Immediate loss of Admin access | Same active session: Admin API 200 → 403 after DB role change → 200 after regrant. No token-cached role. |

### Positive authorization controls verified

- `lib/platform-admin.ts:16-31` checks session + canonical DB user (`disabledAt === null`, `emailVerifiedAt !== null`, `platformRole === "PLATFORM_ADMIN"`). Workspace OWNER/ADMIN is never consulted.
- Every route file in `app/api/admin/**` calls `requirePlatformAdminApi()`; no Admin Server Actions exist; no unguarded mutation route was found.
- Self-suspend and self-session-revocation return 400; last active platform administrator check exists for suspending other platform admins (code inspection).
- Missing resource IDs return 404, invalid IDs do not leak other resources; PlatformAdmin's global scope is intentional and workspace-scoped roles provide no path into Admin APIs.
- Soft-deleted workspaces are excluded from Admin workspace listing/detail and invite creation returns 404; archived workspaces reject new invitations with 400.

### AQ-01 — Critical: unauthenticated Admin page data exposure in redirect responses

**Affected:** `apps/web/app/admin/layout.tsx:8-9` plus all pages in `apps/web/app/admin/**` (`users/page.tsx:13`, `users/[userId]/page.tsx:10`, `audit/page.tsx:12`, etc.).

**Reproduction (production Next 16.5.3):**
```bash
curl -s -D - -o /tmp/body.html http://127.0.0.1:3000/admin/users
# HTTP/1.1 307 Temporary Redirect
# location: /no-access
# body size ~163 KB, contains account emails/names from the database
```
Same for an authenticated regular user cookie, and for every Admin page. Raw RSC requests (`RSC: 1`) under Next 16 returned `307` with empty body and did not leak; plain HTML requests did leak.

**Evidence matrix:** 11 pages × 2 unauthorized identities (anonymous, regular user) × 2 request modes = 44 checks. All 22 HTML responses leaked the rendered Admin page (22 failures); all 22 RSC responses were `307` empty (22 passes). Sensitive data confirmed in leaked bodies:

| Page | Leaked body content (isolated fixtures, example.test) |
|---|---|
| `/admin` | Installation counts, recent workspaces, recent audit, admin name |
| `/admin/users` | 25 account emails/names, roles, verification/suspension status, session counts |
| `/admin/users/[id]` | Target email, timezone, locale, memberships, invitations, email deliveries, audit history |
| `/admin/invitations` | Invitation emails, roles, states, delivery provider/status |
| `/admin/workspaces`, `/admin/workspaces/[id]` | Workspace names/IDs, creator, member emails/roles, audit events |
| `/admin/audit` | Recent audit actions (`USER_SUSPENDED`, `USER_REACTIVATED`, `AUDIT_VIEWED`, `PLATFORM_INVITATION_CREATED`, etc.), actors, targets |
| `/admin/logs` | 100 operational log records (~418–488 KB): events, user IDs, workspace IDs, request/trace IDs, sanitized metadata |
| `/admin/health` | Check sources, DB latency, counts |
| `/admin/providers` | Connection names, owner labels, statuses, last-test error text |
| `/admin/monitor` | Static page shell only (no server-fetched records) |

**Root cause:** Next App Router renders layout and page concurrently; `redirect()` in `layout.tsx` does not prevent the page Server Component from querying and serializing data into the response body. The browser follows the redirect and hides this from a human user, but any HTTP client can read it.

**Remediation:**
1. Gate every Admin page itself before data fetching (`const admin = await getPlatformAdminUser(); if (!admin) redirect("/no-access");` at the top of each page or in a shared page helper invoked before queries).
2. Add defense-in-depth request gating in `proxy.ts` if feasible (cookie-presence check), but keep canonical DB role verification in the page/route layer.
3. Add a regression test asserting unauthorized HTML and RSC responses contain no Admin data. The new `apps/web/tests/admin-security-regression.spec.ts` includes this as a `test.fail()` until fixed.

## 3. Session Management Review

| Control | Result | Evidence |
|---|---|---|
| Cookie flags | `paper_viewer_session`: `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age=2592000`; `Secure` defaults true in production code (`SESSION_COOKIE_SECURE` explicitly set false only for local HTTP QA). Cookie carries signed envelope only; no role/grant. | `evidence/session-rbac-workflow.txt`, `apps/web/lib/session.ts` |
| Canonical row validation | Every request resolves `Session` row; checks userId match, `revokedAt`, `expiresAt`, user `disabledAt`, and exact `tokenHash` of cookie. | Code + expiry/revocation tests |
| Logout | Header form POST `/api/auth/logout`; revokes current session row then clears cookie; replay of captured logged-out cookie → 401; other session stays valid. | `evidence/session-rbac-workflow.txt`, `evidence/browser-interactions-fixed.json` |
| Expiry | Setting session `expiresAt` into past caused 401 immediately (Next 16 production). Token also has `exp` claim checked. | `evidence/session-rbac-workflow.txt` |
| Renewal | Fixed 30-day TTL; `lastSeenAt` refreshed at most once/minute; no sliding renewal endpoint implemented. Documented behavior, not a defect. | Code inspection |
| Multiple sessions | Supported; admin "revoke sessions" revoked all active sessions for target (revokedCount 3); victim cookie from each prior session returned 401; logout of one admin session did not revoke the other. | `evidence/session-rbac-workflow.txt` |
| Suspension / role change | Suspend transaction sets `disabledAt` + revokes sessions (`platform-admin-suspension`); existing cookie 401 and login generic failure; reactivation restores login. Role demotion takes effect on next request (403) without session invalidation. | `evidence/session-rbac-workflow.txt` |
| Disabled/unverified login | Suspended account rejected at login; unverified account can get limited session but cannot reach Admin (403/307) and Admin API checks verified email. | `evidence/session-rbac-workflow.txt` |
| Login rate limit / timing | Existing login path uses per-IP/account failure limiter and constant bcrypt comparison against a dummy hash for unknown users; existing unit tests cover rate limiter; wrong password/suspended login returned identical `/login?error=invalid`. | Code + `evidence/session-rbac-workflow.txt` |

No session weakness was confirmed in the Admin scope.

## 4. Web/API Security Review

### CSRF
- Session cookies are `SameSite=Lax`; cross-site subrequest/POST requests do not carry session cookies in modern browsers, which is the primary mitigation for the Admin JSON mutation endpoints (`POST`/`PATCH`/`DELETE`).
- No custom CSRF token or Origin/Referer validation is implemented, and admin client fetch calls do not send a CSRF header (`PR-03`, potential risk). For same-site top-level GET navigations, cookies are sent to `GET /api/admin/audit` and `GET /api/admin/users/[id]`, both of which write `AUDIT_VIEWED` rows; an external site could cause audit-event noise via navigation but cannot read the JSON response due to SOP. Recommendation: add Origin check/CSRF token for defense-in-depth and move audit-view writes to non-GET semantics or treat GET as non-mutating.

### XSS / Injection / Deserialization
- Stored XSS probe: setting disposable user name to `<img src=x onerror=window.__xss=1>` and viewing `/admin/users/qa_filler_30` rendered literal text in `<h1>`, created 0 `<img>` elements and `window.__xss` remained undefined. React escaping held. (`evidence/final-probes.txt`)
- SQL injection probe: encoded `' OR 1=1--` and quote payloads in `/api/admin/users?query=` returned `total=0`, no error and no row broadening. Prisma parameterizes queries.
- JSON inputs: invitation creation and user PATCH use Zod schemas; invalid types/role/email/length rejected 400. However, unbounded `request.json()` is used in Admin routes (see body-limit finding AQ-12), and audit enum filters are cast without runtime enum validation causing 500 (AQ-02).
- No unsafe deserialization, `eval`, or raw HTML rendering was found in Admin components; log `JSON.stringify` output is rendered as escaped text.

### Sensitive data exposure / secret handling
- Provider credentials are not selected by `getAdminProviderOperations()` and not present in `/api/admin/providers` JSON or `/admin/providers` HTML (confirmed keys and HTML scan; no `credentialEnvelope`, `credentialDestination`, `apiKeyMasked`, or `sk-`). `baseUrl` and `lastTestError` metadata are exposed to PlatformAdmin via API; these are validated URLs/standardized test messages, not credentials. Personal connection owner/name/status metadata visibility is a privacy consideration (`PR-04`).
- Operational logs pass through `sanitizeLogRecord()` allow-list metadata sanitizer before Admin responses; health exposes config/status and counts, not secret values.
- Production 500 responses on Admin API returned empty body; production error boundary shows generic `Something went wrong` text without stack traces. Dev stack traces were not used for security claims.
- **AQ-01 overrides these positives:** all Admin data above is readable by unauthenticated clients via the redirect response body.

### Security headers / CSP / transport
Verified on final Next.js 16.5.3 production server (`evidence/security-integrity-probes.txt`):
- `Content-Security-Policy`: `default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self' 'nonce-<random>' 'strict-dynamic'; style-src 'self' 'unsafe-inline'; ...; connect-src 'self'` — per-request nonce present; no `unsafe-eval` in production; no CSP console violations in browser runs.
- `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` restricted, `Strict-Transport-Security` present in production build.
- Admin API responses have `cache-control: no-store`; no `Access-Control-Allow-Origin` header observed.
- Correlation headers `x-request-id`, `x-trace-id`, `traceparent` present from Next 16 Proxy.
- Note: an initial preliminary run with stale `node_modules` (Next 15.5.29) did not execute `proxy.ts` and lacked CSP. That was an environment drift issue corrected via frozen lockfile install; final Next 16.5.3 results show CSP active and are the only results used for release assessment.

### Rate limiting / DoS / resource controls
- `GET /api/admin/monitor/stream` enforces `accountFlowLimiter` 30 connections/60 s per client IP: 32 rapid authenticated requests produced 30×200 then 2×429 with `Retry-After: 51`. Streams cap at 30 minutes and close/clean up on abort; browser navigation and tab close produced `ADMIN_MONITOR_STREAM_CLOSED` logs. Each stream polls bounded log queries every 1 s; 30 concurrent streams per IP remain a CPU/file-scan consideration.
- Other Admin APIs have no dedicated rate limiter; they require a PlatformAdmin session, so risk is privileged self-abuse/credential-compromise amplification. Consider modest rate limits on expensive endpoints (logs/audit/providers/overview) as hardening.
- `proxy.ts` rejects declared `Content-Length > 2 MiB` on Admin API POST/PATCH with 413 (verified 2.3 MB declared body → 413). **Chunked bodies bypass the Content-Length check:** a 2.3 MB chunked POST to `/api/admin/invitations` reached the route and was parsed by `request.json()` before returning 400 validation instead of 413 (AQ-12). Admin routes lack bounded body readers; low exploitability (requires PlatformAdmin session) but defense-in-depth gap.
- Log queries are bounded by 24 h default, 31-day max, 500 files, 96 MB/file, 250k scanned lines, limit max 500, offset max 10,000; provider usage fetch caps at 20,000 records; provider connections at 200 (AQ-13 scale truncation).
- Production build uses Next.js 16.5.3 (lockfile-pinned), which per repository release docs was selected to include 15.5.31 security fixes; `pnpm install --frozen-lockfile` confirmed lockfile consistency. No `pnpm audit` run was performed in this audit (not part of Admin scope).

### AQ-02 — Medium: invalid audit enum filter causes HTTP 500
- `GET /api/admin/audit?action=NOT_A_REAL_ACTION` and `?outcome=NOPE` return 500 with empty body; `/admin/audit?action=NOT_A_REAL_ACTION` returns error-boundary page HTTP 500.
- Cause: `listAdminAudit()` casts raw query strings to `AuditAction`/`AuditOutcome` (`lib/admin/service.ts:763-764`) without enum validation; Prisma rejects the invalid enum. Workspace audit route already validates via `Object.values(AuditAction).includes(...)`.
- Remediation: validate against Prisma enum values (Zod enum) and return 400 (API) or ignore invalid filter (page), or return filtered empty result. Existing test `admin-security-regression.spec.ts` xfail covers it.

## 5. Audit Log Integrity

| Check | Result |
|---|---|
| Append-only database enforcement | Direct `UPDATE` and `DELETE` on `AuditEvent` rejected by trigger `audit_event_append_only()` ("AuditEvent is append-only: UPDATE/DELETE is not permitted"). |
| Actor/action/resource recording | Suspend/reactivate/session revoke/invitation create/resend/revoke and audit/user detail API reads create `AuditEvent` rows with actor, target, outcome, metadata; verified DB rows (e.g. `USER_SUSPENDED`, reason metadata, `USER_SESSIONS_REVOKED`, `PLATFORM_INVITATION_CREATED`). |
| Timestamps | Rows use DB/server UTC timestamps; display uses server/client locale formatting — note AQ-05/AQ-10 localization inconsistency (not timestamp corruption). |
| Sensitive metadata | Audit sanitizer strips content/secret keys (`body|content|quote|text|path|url|token|secret|password|apikey|api_key|prompt`); suspend reason is stored intentionally. No secrets found in Admin audit/log output. |
| Activity vs AuditEvent distinct | Separate tables/models: mutable `Activity` (workspace journal) vs append-only `AuditEvent`; Admin surfaces query only `AuditEvent`; invitation creation writes both `Activity` (`MEMBER_INVITED`) and `AuditEvent` (`MEMBER_INVITED` + platform invitation event). No conflation observed. |
| Audit-view consistency (AQ-08) | Navigating to `/admin/audit` page did **not** increment `AUDIT_VIEWED` (26 → 26), while `GET /api/admin/audit` did (26 → 27). Opening `/admin/users/qa_victim_1` page did not increment target User `AUDIT_VIEWED` (12 → 12), while API GET did (12 → 13). |
| Denied/failed operations (AQ-08) | Three non-admin denied Admin API calls logged `AUTH_PLATFORM_ACCESS_DENIED` operationally but created **0** `AuditEvent` rows with outcome `DENIED` (0 → 0). Failed mutations (400/404/409) similarly do not create denied/failure audit rows. |
| Atomicity (PR-01) | `setUserSuspended` transaction covers user + session revocation, but `recordPlatformAudit()` (`recordAuditSafe`) runs after commit outside the transaction; `revokeUserSessions` / `revokeAdminInvitation` update and audit are separate. If audit DB write fails, mutation persists with only local spool/fallback. Potential compliance/integrity risk; not fault-injected at runtime. |

## 6. Data Integrity and Concurrency

- **AQ-03 (Medium) — Concurrent invitation creation leaves multiple valid pending tokens.** Two simultaneous `POST /api/admin/invitations` for the same `workspaceId`/`email` both returned 201 and created **2** pending invitations (`acceptedAt IS NULL AND revokedAt IS NULL` count = 2, total rows = 2). Sequential re-invite/resend correctly revokes old pending tokens (1 pending + 1 revoked), and expired-invitation resend created 1 new pending + revoked old expired row. Root cause: `createInvitation()` uses an `UPDATE ... WHERE pending` followed by `INSERT` inside a default READ COMMITTED transaction with no lock/serializable guard or partial unique constraint; concurrent transactions do not see each other's new row. Consequence: a resend/revoke race can leave an older invitation link usable for 7 days even though the administrator expects it invalidated; duplicate emails may be sent. Remediation: serialize on `(workspaceId, email)` via advisory transaction lock or `SELECT ... FOR UPDATE` on workspace plus a partial unique index for active invitations (handle unique conflict), or SERIALIZABLE with retry; return 409/idempotent response when a pending invitation already exists or reconcile concurrency.
- **AQ-04 (Medium) — API user detail payload double nesting.** `GET /api/admin/users/[userId]` returns `{"user":{"user":{...},"lastActiveAt":...,"memberships":...}}` because `getAdminUserDetail()` returns `{user, memberships, ...}` and route wraps `{user: detail}`. `PATCH` returns `{"ok":true,"user":{"user":{...}}}`. UI service calls avoid it, but API contract is malformed and breaks consumers. Remediation: return `{...detail}` or `{ user: detail.user, memberships: detail.memberships, ... }` consistently.
- **Validation** for PATCH body, reason length, invitation email/role/workspaceId, archived/deleted workspace, accepted/revoked invitation conflicts all behaved correctly (400/404/409).
- **Partial failure behavior** could not be fault-injected without disrupting shared local PostgreSQL; transaction structure inspected (see PR-01).
- **Concurrent user updates** not stress-tested; last-writer-wins with audit writes outside transaction noted as PR-05.

## 7. Risk Assessment Summary

| Severity | Count | IDs |
|---|---:|---|
| Critical (confirmed) | 1 | AQ-01 |
| High (confirmed) | 0 | — |
| Medium (confirmed) | 7 | AQ-02, AQ-03, AQ-04, AQ-05, AQ-06, AQ-07, AQ-08 |
| Low (confirmed) | 7 | AQ-09, AQ-10, AQ-11, AQ-12, AQ-13, AQ-14, AQ-15 |
| Potential risk Medium | 2 | PR-01, PR-02 |
| Potential risk Low | 3 | PR-03, PR-04, PR-05 |

**Security release recommendation:** Do not ship a release candidate until AQ-01 is fixed and verified. AQ-03 should be fixed before RC due invitation-token integrity implications. AQ-02, AQ-05, AQ-06, AQ-07, AQ-08 should be resolved or explicitly accepted with owner sign-off. Verify the 6 `test.fail()` cases in `apps/web/tests/admin-security-regression.spec.ts` become normal passing tests after remediation.

## 8. Evidence References

- `evidence/api-authorization-matrix.txt` — all Admin API 401/403/200 baseline checks (38 cases)
- `evidence/admin-page-access-matrix.txt` — page statuses/redirects (35 cases)
- `evidence/api-edge-cases.txt` — validation/boundary/missing-resource checks (46 cases)
- `evidence/session-rbac-workflow.txt` — session, suspension, role-change, revocation, expiry checks (redacted cookies)
- `evidence/security-integrity-probes.txt` — concurrency, audit view consistency, append-only triggers, headers/CSP, invalid enum 500, SSE cursor, latency
- `evidence/unauthorized-response-leak-summary.txt` / `evidence/unauthorized-response-leak-matrix.json` — AQ-01 leak matrix
- `evidence/final-probes.txt` — SQLi/XSS probes, declared/chunked body limits, stream rate limit
- `evidence/new-admin-regression-e2e-summary.json` — newly added regression spec with expected failures
- `evidence/existing-automated-tests.txt` — existing automated suite summary
- `evidence/empty-installation-states.json` — empty install health/provider states
