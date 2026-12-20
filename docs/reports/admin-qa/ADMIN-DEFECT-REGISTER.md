# Admin Defect Register

**Commit:** `007e796520835d144ee8f6e5047fed60756b06b6`  
**Runtime for all reproductions:** Next.js 16.5.3 production build (`next build` + `next start`), Node 24.13.0, isolated PostgreSQL 16 QA database (`rf_admin_qa_20261220` or `rf_admin_qa_empty_20261220`), disposable `example.test` fixtures.  
**Status legend:** `Confirmed defect` = reproduced with evidence; `Potential risk` = code-inspection/design concern not exploited or fault-injected at runtime; `Environmental limitation` = not a repository defect (`PR` entries below are potential risks, not confirmed vulnerabilities).

## 1. Summary

| ID | Severity | Status | Feature / component | Title | Reproducible |
|---|---|---|---|---|---|
| AQ-01 | **Critical** | Confirmed defect | Admin page authorization (`app/admin/layout.tsx` + all pages) | Unauthorized requests receive rendered Admin data in 307 HTML response body | Yes (100%) |
| AQ-02 | Medium | Confirmed defect | Audit filters (`lib/admin/service.ts:763-764`, audit page/API) | Invalid `action`/`outcome` enum values throw Prisma error → HTTP 500 | Yes |
| AQ-03 | Medium | Confirmed defect | Invitation creation (`createInvitation`, `POST /api/admin/invitations`, resend) | Concurrent requests leave two valid pending invitation tokens for one email/workspace | Yes |
| AQ-04 | Medium | Confirmed defect | User detail API (`app/api/admin/users/[userId]/route.ts:25,44`) | Response payload double-nests `{ user: { user: ... } }` | Yes |
| AQ-05 | Medium | Confirmed defect | Admin Invitations client component (`admin-invitation-manager.tsx:160`) | React hydration error #418 for all non-English locales; server/client date locale-timezone mismatch | Yes |
| AQ-06 | Medium | Confirmed defect | User detail layout (`app/admin/users/[userId]/page.tsx:29,102`) | Horizontal page overflow at desktop and mobile viewports | Yes |
| AQ-07 | Medium | Confirmed defect | Mobile table scroll containers (`audit/page.tsx:44`, `providers/page.tsx:16,48,62`) | axe serious `scrollable-region-focusable`: scrollable tables unreachable by keyboard | Yes |
| AQ-08 | Medium | Confirmed defect | Audit recording (`platform-admin.ts`, page components) | Page views are not audited while API GET equivalents are; denied Admin API calls absent from `AuditEvent` DENIED rows | Yes |
| AQ-09 | Low | Confirmed defect | Admin layout mobile nav (`app/admin/layout.tsx`) | Sticky header grows to 243 px at 375 px / 339 px at 320 px width | Yes |
| AQ-10 | Low | Confirmed defect | Provider/Admin localization (`providers/page.tsx:18`, enum labels) | Hard-coded English provider headers and untranslated enum labels in Persian/other locales | Yes |
| AQ-11 | Low | Confirmed defect | Live monitor cursor (`lib/logging/tail.ts:45-48`, stream route) | Event exactly at cursor timestamp is dropped on poll/reconnect; misleading boundary comment/dedup keys | Yes (synthetic probe) |
| AQ-12 | Low | Confirmed defect | Admin POST/PATCH body handling (`proxy.ts`, invitation/user routes) | Chunked >2 MiB body bypasses declared Content-Length limit; routes use unbounded `request.json()` | Yes |
| AQ-13 | Low | Confirmed defect | Scale boundaries (invitations selector, providers, usage) | Workspace selector capped at 100; provider connections capped at 200; usage capped at 20,000 rows; no pagination | Yes (code + boundary) |
| AQ-14 | Low | Confirmed defect | Pagination/workspace metrics | Huge `page` returns empty 200 with unsynchronized page/totalPages; workspace metric inclusion inconsistent | Yes |
| AQ-15 | Low | Confirmed defect | Table/nav semantics (`th` scope/caption, `aria-current`, skip link) | Admin tables lack `scope`/caption; nav lacks active state indicator; no skip link | Yes |
| PR-01 | Medium (potential) | Potential risk | Audit atomicity (`recordPlatformAudit` after commit) | Security-sensitive Admin mutations can commit without durable AuditEvent if audit insert fails | Code inspection |
| PR-02 | Medium (potential) | Potential risk | Health/ops monitoring (`getAdminHealth`) | No Redis/Qdrant/object-storage connectivity or worker/queue liveness checks; status can read ok while worker stalled | Code + empty-state evidence |
| PR-03 | Low (potential) | Potential risk | CSRF (`proxy.ts`, Admin POST/PATCH/DELETE) | No CSRF token/Origin validation; relies on SameSite=Lax; GET audit endpoints have side effects | Code inspection |
| PR-04 | Low (potential) | Potential risk | Provider privacy (`getAdminProviderOperations`) | PlatformAdmin sees all personal connection owner/name/baseUrl/lastTestError metadata | Code + API evidence |
| PR-05 | Low (potential) | Potential risk | Concurrent user updates | Last-writer-wins, no optimistic locking; audit order outside transaction may diverge from final state | Code inspection |

**Confirmed defects:** 15 — Critical 1, High 0, Medium 7, Low 7.  
**Potential risks:** 5 — Medium 2, Low 3.

## 1.1 Remediation Status Update (2026-12-20)

> Original findings above are preserved verbatim as historical audit evidence. Remediation details, root causes, changed files, and new evidence are in `ADMIN-REMEDIATION-REPORT.md` and `evidence/remediation/`. Branch: `fix/admin-security-reliability`; verified on production Next.js 16.5.3 build with 13 passing Playwright security regressions, 7 isolated-PostgreSQL concurrency tests, 14 new unit tests, full web/core suites, and production browser/axe checks.

| ID | Original severity | Remediation status | Verification evidence |
|---|---|---|---|
| AQ-01 | Critical | **Fixed — verified** | Page-level `requirePlatformAdminPage()` on layout + all 11 pages before data fetch; unauthorized HTML returns 307 `/no-access` with 0/22 canary/data leaks and all 44 RSC responses empty. `evidence/remediation/verification-probes.txt`, `evidence/remediation/regression-e2e-final.txt` |
| AQ-02 | Medium | **Fixed — verified** | Enum validation + API 400; page 200; unit/API tests. `evidence/remediation/verification-probes.txt`, `admin/service.test.ts` |
| AQ-03 | Medium | **Fixed — verified** | Partial unique index migration + advisory xact lock + P2002 retry; 4 concurrent API requests leave 1 pending/4 total; 7/7 DB isolation tests pass. `evidence/remediation/invitation-db-test.txt`, `verification-probes.txt` |
| AQ-04 | Medium | **Fixed — verified** | Canonical `{ user, lastActiveAt, memberships, invitations, deliveries, audit }` GET/PATCH shape; no `user.user` nesting; test passes. |
| AQ-05 | Medium | **Fixed — verified** | Deterministic server formatting with explicit locale/timezone; preformatted client labels; all 6 locales zero page errors. `evidence/remediation/inspect-ui-final.txt` |
| AQ-06 | Medium | **Fixed — verified** | Grid/aside/header/input overflow constraints + break rules; long canary at 1440/375/320/fa1280 has no overflow; final browser audit 0 overflow. `evidence/remediation/browser-audit-summary.txt` |
| AQ-07 | Medium | **Fixed — verified** | Shared focusable `AdminTableScroll` regions with accessible names; final axe audit 0 violations across 44 contexts. |
| AQ-08 | Medium | **Fixed — verified** | Page `AUDIT_VIEWED` + `PLATFORM_ADMIN_ACCESS_DENIED` DENIED audit + transactional mutation audits + idempotent no-op; DB probe/regression pass. |
| AQ-09 | Low | **Fixed — verified** | Responsive horizontal-scroll mobile nav, non-sticky mobile header, skip link; 320px header height 339px → 92px. |
| AQ-10 | Low | **Fixed — verified** | Localized provider headers/statuses, workspace roles/membership/inference labels, dates; fa UI scan shows no raw enums. `evidence/remediation/fa-label-check.txt` |
| AQ-11 | Low | **Fixed — verified** | Inclusive cursor timestamp + per-connection sent-key dedup + aligned client/server record keys; boundary probe delivered once. `evidence/remediation/sse-boundary-proof.txt` |
| AQ-12 | Low | **Fixed — verified** | Admin mutation routes use streaming bounded `readJsonBody`; chunked 2.3 MB body returns 413. `evidence/remediation/verification-probes.txt` |
| AQ-13 | Low | **Fixed — verified (provider/usage); workspace selector cap deferred** | Provider pagination + DB-wide summary aggregation; usage `truncated`/row-limit metadata + UI warning; personal owner/baseUrl minimized; unit/E2E tests. Workspace selector remains first 100 workspaces (deferred Low). |
| AQ-14 | Low | **Partially fixed — pagination clamped; metric semantics deferred** | Huge page normalized to last page with rows; archived/active metric inclusion labels remain product decision (deferred Low). |
| AQ-15 | Low | **Fixed — verified** | Focusable labeled table regions, named tables, `scope="col"`, `aria-current`, skip link; axe/regression pass. |
| PR-01 | Potential Medium | **Addressed** | Admin mutations audit transactionally; view/denial events remain best-effort by design. |
| PR-02 | Potential Medium | **Addressed with residual** | Storage live probe + Qdrant live probe + queue/worker/Redis indicators; worker heartbeat remains inferred (architectural residual). |
| PR-03 | Potential Low | **Addressed** | Explicit Origin/Sec-Fetch-Site validation on Admin mutations + logout; SameSite=Lax retained. |
| PR-04 | Potential Low | **Addressed** | Personal provider owner identity/baseUrl no longer exposed; generic Personal label. |
| PR-05 | Potential Low | **Addressed** | Platform-account mutation advisory lock, transactional audit, idempotent no-op; sequential last-writer-wins retained. |

---

## 2. Confirmed Defect Details

### AQ-01 — Critical — Unauthorized Admin page data exposed in redirect response body

- **Feature/component:** Admin page authorization; `apps/web/app/admin/layout.tsx:8-9`; all pages under `apps/web/app/admin/**` (`users/page.tsx:13`, `users/[userId]/page.tsx:10`, `invitations/page.tsx:13`, `workspaces/page.tsx`, `workspaces/[workspaceId]/page.tsx`, `audit/page.tsx:12`, `logs/page.tsx`, `health/page.tsx`, `providers/page.tsx`, `monitor/page.tsx`, `page.tsx`).
- **Severity:** Critical.
- **Reproduction steps:**
  1. Start the production build with a populated database.
  2. Without any cookie: `curl -i http://127.0.0.1:3000/admin/users`.
  3. Observe `HTTP/1.1 307 Temporary Redirect`, `location: /no-access`, and a ~163 KB HTML body. Search body for any user email/name from the database.
  4. Repeat for `/admin`, `/admin/users/<valid-id>`, `/admin/invitations`, `/admin/workspaces`, `/admin/workspaces/<valid-id>`, `/admin/logs`, `/admin/audit`, `/admin/health`, `/admin/providers`.
  5. Repeat with a regular authenticated user cookie (workspace OWNER/ADMIN) — same 307 + body leak.
  6. Raw RSC test: `curl -H 'RSC: 1' http://127.0.0.1:3000/admin/users` → in Next 16 returns 307 with empty body; plain HTML still leaks.
- **Expected behavior:** Unauthorized requests must not execute Admin data queries and must receive a redirect with no Admin data in the response body (HTML or RSC).
- **Actual behavior:** Layout redirects only after parallel page rendering; Admin page queries execute and the complete rendered page is serialized in the 307 response body. Browser users follow the redirect and do not see it, but any HTTP client can read it. Leak matrix: 22/22 unauthorized HTML checks leaked; RSC 22/22 returned empty 307. Leaked data examples: 25 user emails/names/roles/statuses/session counts (`/admin/users`); user details/timezone/memberships/invitations/deliveries/audit (`/admin/users/[id]`); invitation emails/states/delivery (`/admin/invitations`); workspace names/member emails/audit (`/admin/workspaces*`); recent audit actions/targets (`/admin/audit`); 100 operational log records including event names/user IDs/workspace IDs/request IDs (`/admin/logs`, 418–488 KB); provider connection names/owners/statuses/errors (`/admin/providers`); health details (`/admin/health`); installation metrics (`/admin`). `/admin/monitor` leaks only the static page shell.
- **Logs / API / evidence:** `evidence/unauthorized-response-leak-summary.txt` (44-row matrix), `evidence/unauthorized-response-leak-matrix.json`, `evidence/new-admin-regression-e2e-summary.json` (xfailed test "unauthorized admin page redirect body does not contain admin data").
- **Root cause:** Authorization is implemented solely in the Admin layout. Next.js App Router renders layout and page in parallel; `redirect()` thrown by the layout does not prevent the page tree from being rendered/streamed into the response body. Pages fetch data before any role check of their own.
- **Suggested remediation:** Add `getPlatformAdminUser()` + `redirect("/no-access")` at the start of every Admin page before any data fetch, or route pages through a shared guard that returns before rendering children/data. Optionally add defense-in-depth request gating in `proxy.ts`. Add regression coverage for HTML and RSC response bodies. Remove/replace corresponding `test.fail()` once fixed.
- **Reproducible:** Yes, 100%, production Next.js 16.5.3.

### AQ-02 — Medium — Invalid audit enum filter returns HTTP 500 instead of 400/empty

- **Feature/component:** Platform audit filters; `lib/admin/service.ts:757-784` (`listAdminAudit` lines 763-764), `app/api/admin/audit/route.ts`, `app/admin/audit/page.tsx`.
- **Severity:** Medium.
- **Reproduction steps:**
  1. As PlatformAdmin call `GET /api/admin/audit?action=NOT_A_REAL_ACTION` or `?outcome=NOPE`.
  2. Observe HTTP 500 with empty response body (`PROD API invalid audit enum: status=500 body=[]`).
  3. Visit `/admin/audit?action=NOT_A_REAL_ACTION`; observe HTTP 500 and generic error boundary ("Something went wrong / This view could not be rendered").
  4. Same on empty installation database (500).
- **Expected behavior:** Invalid enum filter rejected as 400 (API) or ignored/empty-result (page); no unhandled exception or 500 error page.
- **Actual behavior:** Raw query value cast to Prisma `AuditAction`/`AuditOutcome` without validation; Prisma throws validation error, unhandled → 500.
- **Root cause:** `action: input.action as AuditAction` and `outcome: input.outcome as AuditOutcome` bypass runtime enum validation; workspace audit API validates `Object.values(...).includes(...)` whereas Admin service does not.
- **Suggested remediation:** Validate with Zod enum derived from Prisma enums or check `Object.values(AuditAction/AuditOutcome).includes`; return 400 or ignore invalid filter consistently; add test.
- **Evidence:** `evidence/api-edge-cases.txt` lines for audit invalid action/outcome; `evidence/security-integrity-probes.txt`; `evidence/empty-installation-states.json`; `evidence/new-admin-regression-e2e-summary.json`.
- **Reproducible:** Yes.

### AQ-03 — Medium — Concurrent invitation creation leaves multiple pending tokens

- **Feature/component:** Invitation creation/resend; `lib/invitations.ts#createInvitation`, `lib/admin/service.ts#createAdminInvitation`/`resendAdminInvitation`, `POST /api/admin/invitations`, `POST /api/admin/invitations/[id]/resend`.
- **Severity:** Medium.
- **Reproduction steps:**
  1. As PlatformAdmin send two simultaneous `POST /api/admin/invitations` requests for the same `workspaceId` (`qa_ws_1`) and same email (e.g. `qa-race-...@example.test`, role `member`).
  2. Both return `201` (`CONCURRENT invites codes: 201 201`).
  3. Query DB: `select count(*) from "Invitation" where email=... and "acceptedAt" is null and "revokedAt" is null;` → **2** pending rows (total rows 2).
- **Expected behavior:** At most one active/pending invitation token for a workspace+email; second concurrent request should conflict/idempotently resolve or revoke the other pending token, preserving the documented "re-inviting invalidates outstanding tokens" guarantee.
- **Actual behavior:** Both concurrent transactions commit new pending invitations; both tokens remain valid for 7 days and both emails are sent. A subsequent revoke of one visible pending row can leave another pending link usable. Sequential re-invite/resend/expired-resend correctly revoked old rows (1 pending + revoked rows), proving this is concurrency-specific.
- **Root cause:** `createInvitation` runs `UPDATE pending → revoked` then `INSERT` inside a READ COMMITTED transaction with no lock or serializable isolation. Concurrent `UPDATE` snapshots do not see the other transaction's newly inserted row; there is no partial unique index on active `(workspaceId,email)` invitations.
- **Suggested remediation:** Serialize per `(workspaceId, email)` using `pg_advisory_xact_lock`/row lock, use SERIALIZABLE with retry, and add a partial unique index for pending invitations handling unique conflicts idempotently. Add concurrency test.
- **Evidence:** `evidence/security-integrity-probes.txt`, `evidence/new-admin-regression-e2e-summary.json`.
- **Reproducible:** Yes.

### AQ-04 — Medium — User detail API returns double-nested user object

- **Feature/component:** `GET /api/admin/users/[userId]` and `PATCH /api/admin/users/[userId]` (`app/api/admin/users/[userId]/route.ts:25,44`), `getAdminUserDetail()` (`lib/admin/service.ts`).
- **Severity:** Medium.
- **Reproduction steps:**
  1. As PlatformAdmin `curl -b cookie http://127.0.0.1:3000/api/admin/users/qa_victim_1`.
  2. Observe JSON: `{"user":{"user":{"id":"qa_victim_1",...},"lastActiveAt":...,"memberships":[...], ...}}`.
  3. PATCH response returns `{"ok":true,"user":{"user":{...},"memberships":...}}` similarly.
- **Expected behavior:** API returns a stable single-wrapped shape, e.g. `{ user: {...}, memberships: [...], ... }` or `{ ...detail }`, matching documented/client expectations.
- **Actual behavior:** Service returns `{ user, lastActiveAt, memberships, invitations, deliveries, audit }`; route wraps that entire object under another `user` key. UI calls service directly and is unaffected, but API consumers receive malformed nesting (new regression test expects `body.user.id`; receives undefined).
- **Root cause:** Route wraps `detail` in `{ user: detail }` while `detail` already contains a `user` field.
- **Suggested remediation:** Change route response to return `detail` fields at expected level (e.g. `Response.json(detail)` or explicit `{ user: detail.user, ... }`) and update any consumer/tests. Add API contract test.
- **Evidence:** `evidence/api-edge-cases.txt` ("user detail valid API shape"), `evidence/new-admin-regression-e2e-summary.json`.
- **Reproducible:** Yes.

### AQ-05 — Medium — Non-English Admin Invitations hydration mismatch (React #418)

- **Feature/component:** `apps/web/components/admin/admin-invitation-manager.tsx:160` (`new Date(invitation.expiresAt).toLocaleDateString()`), rendered for non-empty invitation table; date formatting across Admin pages.
- **Severity:** Medium.
- **Reproduction steps:**
  1. In production build, authenticate as PlatformAdmin, set `NEXT_LOCALE=fa` (also tested ar-EG, fr-FR, de-DE, zh-CN), and navigate to `/admin/invitations` with at least one invitation row.
  2. Capture browser `pageerror` events: `Error: Minified React error #418` (hydration text content mismatch) for all non-English locales; `en-US` has no error.
  3. Compare server-rendered vs client-hydrated date text (e.g. server en-US vs browser Persian calendar `۱۴۰۵/۱۰/۶`, Arabic digits, French/German `27/12/2026`, Chinese `2026/12/27`).
- **Expected behavior:** SSR HTML and client hydration output match for every supported locale; dates formatted consistently using explicit locale/time zone; no React hydration error.
- **Actual behavior:** Hydration error in 5/6 non-English locales, React repairs client tree, and other Admin pages use server-default `toLocaleString()`/`toLocaleTimeString()` (locale/timezone not tied to user preference), producing inconsistent date display.
- **Root cause:** Client component formats a `Date` during SSR using server default locale/timezone, while browser uses its own locale/timezone on hydration; language-dependent digits/calendar differ.
- **Suggested remediation:** Pass preformatted strings from server using explicit locale/timezone, or format with an explicit shared locale/timezone via `Intl.DateTimeFormat` on both server/client after mount without mismatches; add locale hydration tests.
- **Evidence:** `evidence/browser-locale-hydration-overflow-keyboard.txt` (6 locales), `evidence/browser-ui-ux-audit.json` (`faDesktop` `/admin/invitations` pageErrors), `evidence/new-admin-regression-e2e-summary.json`.
- **Reproducible:** Yes; 5/5 non-English tested locales, 0/1 English.

### AQ-06 — Medium — User detail page horizontal overflow at all viewports

- **Feature/component:** `apps/web/app/admin/users/[userId]/page.tsx:29` grid and `<aside className="space-y-5">` at line 102; `components/admin/admin-user-actions.tsx` reason input.
- **Severity:** Medium.
- **Reproduction steps:**
  1. Authenticate as PlatformAdmin and navigate to `/admin/users/qa_victim_1`.
  2. Measure `document.documentElement.scrollWidth` vs `clientWidth`: 1440 → 1459 (+19); 375 → 404 (+29); 320 → 404 (+84); fa 1280 → 1299 (+19).
  3. Inspect overflowing elements: account-actions label/input (`Reason (optional)`) extends to `right=1459` at 1440; at mobile grid column expands to 388 px.
- **Expected behavior:** No horizontal page overflow at desktop/mobile/RTL viewports; cards and inputs fit their grid track.
- **Actual behavior:** Grid item intrinsic min-width (input default size) widens the sidebar track; page horizontally scrolls and content can clip.
- **Root cause:** `<aside>` lacks `min-w-0`, grid track uses hard `320px` instead of `minmax(0,320px)`, and reason input lacks `w-full min-w-0`.
- **Suggested remediation:** Use `grid-cols-[minmax(0,1fr)_minmax(0,320px)]`, `min-w-0` on aside/labels, `w-full min-w-0` on inputs. Add responsive regression test.
- **Evidence:** `evidence/browser-ui-ux-audit.json`, `evidence/browser-locale-hydration-overflow-keyboard.txt` (overflow culprits), `evidence/new-admin-regression-e2e-summary.json`.
- **Reproducible:** Yes.

### AQ-07 — Medium — Mobile scrollable table regions not keyboard focusable (axe serious)

- **Feature/component:** `apps/web/app/admin/audit/page.tsx:44`, `apps/web/app/admin/providers/page.tsx:16,48,62` overflow wrappers (also applies structurally to other `overflow-x-auto` tables).
- **Severity:** Medium.
- **Reproduction steps:**
  1. Open `/admin/audit` and `/admin/providers` at 375×812 mobile viewport.
  2. Run axe-core 4.14.1 WCAG/best-practice scan.
  3. Observe `scrollable-region-focusable` impact **serious**, 1 node on audit (`.overflow-x-auto`), 2 nodes on providers.
- **Expected behavior:** Horizontally scrollable table containers are keyboard focusable (or tables reflow on mobile) so keyboard-only users can scroll to off-screen columns.
- **Actual behavior:** `overflow-x-auto` div has no tabindex/role and contains no focusable content in some cases, failing keyboard accessibility.
- **Root cause:** Plain overflow wrapper without `tabIndex={0}`/role/accessible label; tables not responsive-stacked.
- **Suggested remediation:** Add `tabIndex={0}`, `role="region"`, `aria-label` to each scrollable table wrapper, or provide mobile card layout / focusable cells. Re-run axe mobile.
- **Evidence:** `evidence/browser-ui-ux-audit.json` (`mobileLight` axe violations), `evidence/browser-ui-ux-summary.txt`.
- **Reproducible:** Yes.

### AQ-08 — Medium — Audit-view and denied-operation consistency gaps

- **Feature/component:** Audit recording; `app/admin/audit/page.tsx`, `app/admin/users/[userId]/page.tsx`, `lib/platform-admin.ts`, `/api/admin/audit` and `/api/admin/users/[userId]` GET handlers.
- **Severity:** Medium.
- **Reproduction steps:**
  1. Record `count(*)` of `AuditEvent` with `action='AUDIT_VIEWED'`.
  2. Request `/admin/audit` as PlatformAdmin (server-rendered page) → count unchanged (26 → 26).
  3. Request `/api/admin/audit?page=1` → count increments (26 → 27).
  4. Same for user detail: page `/admin/users/qa_victim_1` does not add target User `AUDIT_VIEWED` (12 → 12); API GET does (12 → 13).
  5. Send 3 non-admin requests to `/api/admin/users` (403 logged as `AUTH_PLATFORM_ACCESS_DENIED`); `count(*)` AuditEvent `outcome='DENIED'` remains 0 → 0.
- **Expected behavior:** Reading sensitive Admin data is audited consistently whether via UI page or API; denied Admin API access and failed administrative mutations produce auditable `DENIED`/`FAILURE` records (or documented policy makes the scope explicit).
- **Actual behavior:** Only API GETs write `AUDIT_VIEWED`; page views are unrecorded. Authorization denials only produce operational log entries, no AuditEvent outcome DENIED.
- **Root cause:** Audit writes are placed in API route handlers rather than shared service/page access; `requirePlatformAdminApi` logs via logger only; failed mutation services return errors without `recordPlatformAudit(outcome: "FAILURE"/"DENIED")`.
- **Suggested remediation:** Emit `AUDIT_VIEWED` once in the shared data-access path used by both page and API (or explicitly accept UI/API difference), and record denied/failed platform-admin attempts as AuditEvent with outcome/errorCode.
- **Evidence:** `evidence/security-integrity-probes.txt` ("AUDIT_VIEWED counts", "USER AUDIT_VIEWED counts", "AuditEvent DENIED").
- **Reproducible:** Yes.

### AQ-09 — Low — Tall sticky mobile Admin header

- **Feature/component:** `apps/web/app/admin/layout.tsx` header/nav wrapping.
- **Severity:** Low.
- **Reproduction steps:** Open any Admin page at 375×812 or 320×640 viewport; measure header bounding height: 243 px at 375, 339 px at 320; header is `sticky top-0`.
- **Expected behavior:** Compact mobile header that preserves content viewport; navigation collapsible.
- **Actual behavior:** 9 nav links wrap into multiple rows plus title/actions; sticky header consumes 30%–53% of viewport height while scrolling.
- **Root cause:** `flex-wrap` nav with all links visible and sticky header.
- **Suggested remediation:** Add mobile menu/disclosure for nav; make nav non-sticky or reduce header content on small screens.
- **Evidence:** `evidence/browser-ui-ux-audit.json` (`navHeight` 243 at 375), `evidence/browser-locale-hydration-overflow-keyboard.txt` (`NARROW320 navH:339`), `evidence/screenshots/mobile_admin.png`.
- **Reproducible:** Yes.

### AQ-10 — Low — Localization gaps in provider headers and enum labels

- **Feature/component:** `app/admin/providers/page.tsx:18` hard-coded `HEALTHY/FAILED/UNTESTED/REVOKED`; user/workspace/provider pages rendering raw enum strings (`member`, `ACTIVE`, `PERSONAL_ONLY`, etc.); locale-unaware dates (see AQ-05).
- **Severity:** Low.
- **Reproduction steps:** Set `NEXT_LOCALE=fa`, login as PlatformAdmin, open `/admin/providers`; table headers remain `HEALTHY`, `FAILED`, `UNTESTED`, `REVOKED`; open `/admin/invitations` or `/admin/workspaces/qa_ws_1` and observe raw `member`, `ACTIVE` in Persian UI.
- **Expected behavior:** All visible Admin labels localized consistently with the 208-key catalog; user-facing labels used instead of raw database enums.
- **Actual behavior:** Mixed English headers/raw enum values in RTL localized pages. Catalog keys themselves are complete across all 6 locales (checked programmatically).
- **Root cause:** Hard-coded English literals in JSX and direct enum string rendering without translation maps.
- **Suggested remediation:** Move provider matrix headers into `admin` messages; add localized label maps for platform/workspace/membership/provider enums across locales; centralize localized date formatting.
- **Evidence:** `evidence/browser-interactions.json` (`hardcodedProviderHeaders`, `rawEnums`), `evidence/browser-locale-hydration-overflow-keyboard.txt`.
- **Reproducible:** Yes.

### AQ-11 — Low — SSE monitor cursor drops events at exact cursor timestamp

- **Feature/component:** `lib/logging/tail.ts:45-48` (`readOperationalLogsAfter` filters `timestamp > after.getTime()`), `app/api/admin/monitor/stream/route.ts:55-61` (cursor update/comment).
- **Severity:** Low.
- **Reproduction steps:**
  1. Append a valid sanitized-shape log record with a chosen timestamp `T` (`2026-12-19T22:00:00.000Z`, event `QA_CURSOR_BOUNDARY_PROBE`) to the local QA log file.
  2. Open `GET /api/admin/monitor/stream?after=2026-12-19T21:59:59.999Z` (1 ms before T) with admin cookie and read 3 s → event delivered (`hits=2`).
  3. Open stream `?after=2026-12-19T22:00:00.000Z` (exact timestamp T) → event omitted (`hits=0`).
- **Expected behavior:** Per stream route comment, records at the cursor timestamp should be re-sent/deduplicated so no events are lost at boundaries.
- **Actual behavior:** Strict `>` filter excludes any record exactly at cursor timestamp; if a batch is truncated at a timestamp or multiple events share the same millisecond, remaining records are permanently skipped after cursor advances. Stream comment ("Records exactly at the cursor timestamp are re-sent on poll… so none are lost at boundaries") contradicts code. Additionally browser dedup key omits `userId`/`workspaceId` vs server `logRecordKey`, and SSE `id` is `timestamp|event` (not unique for same event+timestamp).
- **Root cause:** Timestamp-only cursor with strict > comparison and no tie-break sequence/id; mixed dedup keys.
- **Suggested remediation:** Use a monotonic `(timestamp, id)` cursor or re-read inclusive `>=` with stable record ids and cursor tracking; align client/server dedup keys; add boundary test.
- **Evidence:** `evidence/security-integrity-probes.txt` (`SSE_CURSOR boundary probe: after_minus_1ms_hits=2 after_exact_timestamp_hits=0`), code lines referenced.
- **Reproducible:** Yes via synthetic log probe in isolated QA log dir.

### AQ-12 — Low — Chunked Admin request body bypasses 2 MiB edge limit

- **Feature/component:** `proxy.ts:39-68` checks only `Content-Length`; `app/api/admin/invitations/route.ts:29`, `app/api/admin/users/[userId]/route.ts:32` parse `await request.json()` without bounded reader.
- **Severity:** Low (requires authenticated PlatformAdmin).
- **Reproduction steps:**
  1. Generate >2 MiB JSON body (2.3 MB).
  2. As PlatformAdmin `POST /api/admin/invitations` with `Content-Length` → HTTP 413 `{"error":"Request body too large"}` (pass).
  3. Same POST with `Transfer-Encoding: chunked` (no Content-Length) → proxy allows it; route parses 2.3 MB JSON and returns HTTP 400 `Validation failed` (not 413).
- **Expected behavior:** Oversized Admin request bodies rejected at edge or bounded route reader with 413 regardless of transfer encoding.
- **Actual behavior:** Chunked oversized bodies are buffered by `request.json()`; memory/CPU cost unbounded per request by authenticated admin.
- **Root cause:** Proxy only inspects declared Content-Length; admin routes do not use bounded body reader helpers used elsewhere.
- **Suggested remediation:** Use a shared bounded JSON/body reader for Admin routes (check actual bytes read against limit), or enforce stream limit in proxy/server. Align comment claim that route-level bounded readers cover chunked bodies.
- **Evidence:** `evidence/final-probes.txt`.
- **Reproducible:** Yes.

### AQ-13 — Low — Listing/scale caps silently truncate Admin data without pagination

- **Feature/component:** `app/admin/invitations/page.tsx:19` `listAdminWorkspaces({ pageSize: 100 })`; `lib/admin/service.ts:942` provider connections `take: 200`; `lib/admin/service.ts:960` `getUsageDashboard` whose `fetchRows` takes 20,000 rows (`lib/usage/service.ts`).
- **Severity:** Low (scale boundary).
- **Reproduction/verification:** Code inspection plus API boundary tests: `pageSize=999999` clamps to 100 (max `MAX_PAGE_SIZE=100`). Invitations create form only receives first 100 workspaces, so installations with >100 workspaces cannot select a workspace outside that page (no pagination/search in selector). Provider page/lookup caps connections at 200 and computes summary counts only from those rows; no pagination. Usage 30-day totals/breakdowns are computed from at most 20,000 most recent records; no truncation indicator in response/UI despite usage honesty guidelines.
- **Expected behavior:** Either paginate/search selectors and connection lists, or surface explicit truncation/limits and compute counts/aggregates at DB level; all workspaces selectable.
- **Actual behavior:** Silent omission/undercounting beyond caps; workspace selector incomplete >100; provider summary inaccurate if >200 rows; usage totals potentially undercount >20k records.
- **Root cause:** Fixed take/pageSize caps without pagination or truncation metadata; application-side aggregation over capped rows.
- **Suggested remediation:** Add server-side search/pagination for workspace selector and provider connections; compute provider counts via `groupBy`/DB aggregation; aggregate usage in SQL or return truncation flags and paginate.
- **Evidence:** `evidence/api-edge-cases.txt` (pageSize clamp), source lines above; runtime >100/200 dataset not seeded (code-confirmed boundary).
- **Reproducible:** Code-confirmed; not dynamically seeded beyond 37 users/4 workspaces.

### AQ-14 — Low — Pagination boundary and workspace metric semantics inconsistencies

- **Feature/component:** Admin list pages `page = Number(params.page ?? "1")`; `lib/admin/service.ts#clampPage`; `getAdminWorkspaceDetail()` counts (lines 681-685).
- **Severity:** Low.
- **Reproduction/verification:**
  1. `GET /api/admin/users?page=2147483648` → HTTP 200 with `users: []`, `total: 7`, `page: 2147483648`, `pageSize: 25`, `totalPages: 1` (page not clamped to valid range/404/400; response reports impossible page > totalPages). Same for workspaces huge page.
  2. Workspace detail counts include archived rows for projects/tasks/journeys (`prisma.researchTask.count({ where: { workspaceId } })` etc.) while library resources count only `state: "ACTIVE"` and active members only `status: "ACTIVE"`. Fixture ws1 has 2 tasks total, 1 archived; page displays Tasks = 2 with no archived indicator. Labels are generic ("Tasks", "Projects", "Journeys", "Library resources"), making inclusion semantics inconsistent/unclear.
- **Expected behavior:** Out-of-range page normalized (clamp to `totalPages` or return validation error/empty with honest page); metric labels or queries consistently define active vs total inclusion.
- **Actual behavior:** Huge page returns 200 with unnormalized page/totalPages mismatch; archived inclusion differs per metric and is undisclosed.
- **Root cause:** Positive-integer clamp has no upper bound tied to `totalPages`; per-metric count queries mix active-only and all-row semantics.
- **Suggested remediation:** Clamp page to `totalPages` after count or validate range; rename labels to “Active tasks”/“Total tasks including archived” or count consistently; document on UI.
- **Evidence:** `evidence/api-edge-cases.txt` (`users page huge int`, `workspaces page huge`, `users pageSize huge`), code lines 681-685; runtime task count verification (`WS1_TASKS_TOTAL 2 archived 1`, included in audit command output and noted in report).
- **Reproducible:** Yes.

### AQ-15 — Low — Table semantics and nav active-state gaps

- **Feature/component:** All Admin tables (`app/admin/**`), `components/admin/admin-pagination.tsx`, `app/admin/layout.tsx` nav.
- **Severity:** Low.
- **Reproduction/verification:** DOM inspection across all 11 pages: every table has `ths > 0` but `scopedThs: 0` and `caption: false` (Dashboard, Users, User Detail, Invitations, Workspaces, Workspace Detail, Audit, Providers). Nav links lack `aria-current="page"`; no skip-to-main-content link exists. Wrapped `<label>` form controls, one `h1` per page, and `role="status"` messages are present and correct.
- **Expected behavior:** Table headers associated programmatically with columns/rows via `scope` and tables named via `<caption>`/`aria-labelledby`; current nav destination indicated; skip link available for keyboard users.
- **Actual behavior:** Screen readers may not associate headers/table purpose reliably; no active nav indicator or skip link.
- **Root cause:** Markup omits `scope`, caption/label, `aria-current`, skip link.
- **Suggested remediation:** Add `scope="col"` to column headers (and row headers where applicable), table captions/`aria-labelledby`, `aria-current="page"` in Admin nav, optional skip link to `<main id="admin-main">`.
- **Evidence:** `evidence/browser-ui-ux-audit.json` (`tables` arrays with `scopedThs:0`, `caption:false`), `evidence/browser-locale-hydration-overflow-keyboard.txt`.
- **Reproducible:** Yes.

---

## 3. Potential Risks (Not Confirmed Runtime Vulnerabilities)

### PR-01 — Medium — Audit writes are outside admin mutation transactions
- **Component:** `lib/admin/service.ts#setUserSuspended` (transaction lines ~288-305, audit call line 301), `revokeUserSessions` (update then audit line 332), `revokeAdminInvitation` (update then audit line 510), `resendAdminInvitation`/`createAdminInvitation` (invitation transaction commits, email send, then `recordPlatformAudit`).
- **Concern:** Platform/business mutation commits first; `recordPlatformAudit()` uses `recordAuditSafe()` (best-effort with spool fallback) rather than `recordAuditInTransaction()` inside the business transaction. If the AuditEvent insert fails after commit, the Admin action is persisted while the audit event exists only in local spool (or is lost if spool/drain fails). Security-critical admin changes ideally share the transaction with their audit row as workspace lifecycle code already does with `recordAuditInTransaction`.
- **Remediation:** For suspension/reactivation/session revoke/invitation revoke (and preferably create/resend commit portion), write `AuditEvent` in the same `$transaction` using `recordAuditInTransaction`; keep email delivery outside transaction but record audit after successful commit with explicit retry/alerting. Not fault-injected at runtime in this audit (would require breaking DB audit writes).

### PR-02 — Medium — Health/monitoring coverage gaps can read healthy during partial outages
- **Component:** `getAdminHealth()` (`lib/admin/service.ts:829-930`), `app/admin/health/page.tsx`.
- **Concern:** Health cards cover only api/environment/database/storage(config)/email(config)/agentRuntime/backgroundTask status counts/eventStream log sink/providers recorded statuses. There are **no** Redis health, Qdrant health, object-storage connectivity probe, worker heartbeat/liveness, or queue-age/stalled-job checks. `backgroundProcessing.status` is `"degraded"` only when `FAILED > 0`; with 0 tasks and no worker it reports `"ok"` (observed on empty DB and fixture with pending/FAILED fixture: pending-only queue would report ok). `providers.status` reports `"ok"` when no failed connections even if all are UNTESTED. Storage/email explicitly report configuration only (honest docs), but an operator can still see green overall cards during worker stall, Redis/Qdrant outage, or untested providers.
- **Remediation:** Add explicit checks/heartbeats for Redis/Qdrant/object storage connectivity, worker liveness and oldest pending task age, distinguish untested providers from healthy, and show an explicit “not checked” status rather than derived ok. Document tested vs untested.

### PR-03 — Low — CSRF relies solely on SameSite=Lax; side-effecting GET audit writes
- **Component:** Admin mutation API routes and `GET /api/admin/audit` / `GET /api/admin/users/[userId]`; client fetch calls.
- **Concern:** No CSRF token or Origin/Referer validation; `SameSite=Lax` blocks cross-site POST/PATCH/DELETE cookies in modern browsers, but GET navigations from external sites send cookies and trigger `AUDIT_VIEWED` writes / noisy audit rows. If a deployment embeds the app under unusual same-site domains or legacy browsers, Lax guarantees vary.
- **Remediation:** Add Origin check middleware/helper and/or double-submit CSRF token for mutating Admin routes; avoid audit writes on safe GET or document/make them idempotent with rate limiting.

### PR-04 — Low — Personal provider connection metadata visible to PlatformAdmin
- **Component:** `getAdminProviderOperations()` (`lib/admin/service.ts:938-1005`), `GET /api/admin/providers`.
- **Concern:** PlatformAdmin sees every user's personal provider connection owner/name/provider/baseUrl/defaultModel/isDefault/status/lastTestError via API (UI shows owner/provider/name/status/last test; baseUrl not displayed in UI but returned in API JSON). Credentials/keys are excluded. Product note says personal credentials remain owned by researcher and “never readable here”; connection metadata is readable. Confirm this matches privacy policy/consent; consider redacting personal base URLs/owner emails if not explicitly intended.
- **Remediation:** Product/privacy sign-off; optionally expose only aggregate counts for USER-owned connections or redact baseUrl/owner details for personal connections.

### PR-05 — Low — Concurrent user updates are last-writer-wins; audit ordering outside transaction
- **Component:** `setUserSuspended`/`revokeUserSessions`; `User` model has no version column.
- **Concern:** Two admins concurrently suspending/reactivating same account will serialize row updates (last commit wins) without optimistic concurrency/conflict response; because audit events are written after each transaction, audit event insertion order can differ from transaction commit order. Consider explicit state check (`disabledAt` expected) or version field and transactional audit (PR-01). Not stress-tested at runtime.

---

## 4. Verified Non-Defects / Passed Checks (Selected)

- API authorization matrix: all Admin APIs returned 401 unauthenticated, 403 regular/workspace-owner authenticated, 200 PlatformAdmin baseline; no API route missing `requirePlatformAdminApi`.
- Session controls: logout revocation/replay 401, expiry 401, suspended user 401, role demotion immediate 403, unverified admin denied, self-suspend/self-revoke blocked, multi-session behavior correct.
- Provider credentials absent from Admin API/HTML (no `credentialEnvelope`/`apiKey` leakage); audit/log metadata sanitizer active.
- CSP/security headers active under Next 16.5.3 (`proxy.ts`); no console CSP violations. Cookie flags correct; production `Secure` default true (local QA explicitly false).
- Append-only AuditEvent triggers reject UPDATE/DELETE; Activity vs AuditEvent remain separate.
- Stored XSS payload rendered as text; no script execution. SQLi query payloads returned 0 rows, no broadening/error.
- Stream rate limit: 30 allowed/min then 429 with Retry-After 51; unauthorized 401/403; cleanup logs on close.
- Light/dark/system themes render with correct token mapping; zero axe violations on desktop light/dark; 208/208 Admin keys complete in all 6 locale catalogs.
- Empty installation states render correctly and health reports unconfigured states honestly (lack of connectivity checks noted PR-02).
- Overview API metrics matched direct DB counts exactly (37 users/35 verified/2 unverified/1 suspended/3 platform admins; 3 workspaces/2 active/1 archived; 6 pending invitations).
- Declared >2 MiB body rejected 413; invalid input validation (email/role/workspaceId/PATCH boolean/reason length) returns 400; missing resources 404; accepted/revoked invitation conflicts 409; expired invitation resend issues new pending and revokes old.

## 5. Evidence Index

All evidence paths are relative to `docs/reports/admin-qa/` and exist under `evidence/`: `unauthorized-response-leak-matrix.json`, `unauthorized-response-leak-summary.txt`, `api-authorization-matrix.txt`, `admin-page-access-matrix.txt`, `api-edge-cases.txt`, `session-rbac-workflow.txt`, `security-integrity-probes.txt`, `final-probes.txt`, `browser-ui-ux-audit.json`, `browser-ui-ux-summary.txt`, `browser-locale-hydration-overflow-keyboard.txt`, `browser-interactions.json`, `browser-interactions-fixed.json`, `empty-installation-states.json`, `new-admin-regression-e2e-summary.json`, `existing-automated-tests.txt`, and `screenshots/`.

---

## 6. Final Closure Update (2026-12-20)

> Sections 1–5 above and the independent verification report are preserved unchanged as historical evidence. This section records the closure of the two independent-verification Low findings (IV-01, IV-02) and classifies every remaining Low/operational item for v0.1.0. Full closure evidence is in `FINAL-ADMIN-REMEDIATION-CLOSURE.md`.

### 6.1 IV-01 — Low — Mobile horizontal overflow with long unbroken workspace/audit tokens — Fixed

- **Affected routes:** `/admin` and `/admin/workspaces/[workspaceId]`.
- **Prior evidence:** At 375 px and 320 px, `/admin` had `scrollWidth` 401 and `/admin/workspaces/[workspaceId]` had `scrollWidth` 782 because the recent-audit list text and workspace-detail heading/identifier did not wrap unbroken tokens.
- **Resolution:** Added targeted `min-w-0` and wrapping (`break-words`, `[overflow-wrap:anywhere]`, `break-all` for the LTR workspace identifier) to the overview recent-audit list, workspace-detail heading/ID/created-by metadata, and recent workspace-audit list. No global `overflow: hidden`/`clip` fix was added. Scrollable tables remain inside `AdminTableScroll` focusable named regions.
- **Regression coverage:** `apps/web/tests/admin-overflow-regression.spec.ts` seeds a long unbroken workspace ID and name, long audit event/actor/target tokens, and a long unbroken member name/email. It verifies `/admin` and `/admin/workspaces/[workspaceId]` at 1440, 375 and 320 px in `en` (_LTR_) and `fa` (_RTL_) — 12 route contexts — for no document/body overflow, no global overflow hiding, readable content and focusable table regions.
- **Status:** **Fixed — verified** (1/1 Playwright test passing across all 12 contexts under Node.js 24.15.0).

### 6.2 IV-02 — Low — Provider pagination did not clamp huge page values — Fixed

- **Affected endpoint:** `GET /api/admin/providers` (`getAdminProviderOperations`).
- **Prior evidence:** `page=2147483648` returned `connectionsPage=2147483648`, `connectionsTotalPages=1`, and an empty row set despite existing connections.
- **Resolution:** Count connections first, compute `connectionsTotalPages`, then clamp the normalized page to `min(page, connectionsTotalPages)` before querying rows, matching the four other Admin list functions. `clampPage` already normalizes malformed, negative, zero, fractional and infinite inputs to page 1; clamped out-of-range values now return the last valid page and its rows. Existing response contract keys are unchanged, and `pageSize` clamping is untouched.
- **Regression coverage:** 9 unit tests in `apps/web/lib/admin/service.test.ts` (invalid values, out-of-range/large pages, single-page total, combined pageSize clamp) plus an API regression in `apps/web/tests/admin-security-regression.spec.ts` covering `abc`, empty, `0`, `-5`, `2.5`, `Infinity`, `1e309`, `totalPages+1`, `999999`, `2147483648`, and `9007199254740991`.
- **Status:** **Fixed — verified** (unit tests 19/19 in `service.test.ts`; API regression passing in the 14/14 Admin Playwright suite under Node.js 24.15.0).

### 6.3 Remaining Low-Severity and Operational Item Classification

| Item | Actual impact | Affects v0.1.0 | Remediation necessary now | Explicit risk acceptance required | Safe to defer |
|---|---|---|---|---|---|
| **AQ-13 — invitation workspace selector capped at 100** | Invitation UI loads only the first 100 workspaces (newest first); admins on installations with more than 100 workspaces cannot select later workspaces in the UI. The API still accepts any active `workspaceId`, and provider/usage truncation issues were already fixed. Usability limit only; no security or data-integrity defect. | Scale-dependent; only affects installations with >100 workspaces. | No — API workaround exists; selector paging/search is a follow-up usability enhancement. | Yes — document/accept as a v0.1.0 limitation for large installations (or track a follow-up). | Yes. |
| **AQ-14 — archived-inclusion metric labeling** | Workspace detail Projects/Tasks/Journeys counts include archived records, while Library resources counts ACTIVE only; generic labels do not disclose inclusion semantics. Could mislead an operator reading counts; no data modification or security impact. Pagination clamping is fixed. | Yes, as a Low UX/labeling ambiguity; not a functional blocker. | No — requires a product wording/semantics decision; safe follow-up. | Yes — product owner must accept the existing label semantics for v0.1.0 or schedule a wording change. | Yes. |
| **Worker liveness inferred from task leases** | Admin health infers worker state from `BackgroundTask` RUNNING lease freshness and overdue pending queue age; there is no worker heartbeat table, so an idle worker cannot be positively confirmed. The UI/source explicitly discloses this. Operational observability limitation, not request-path correctness or security. | Yes, as an operational monitoring limitation. | No — adding a heartbeat table is a larger architecture change; current health reports degraded on stale leases/overdue work and discloses inference. | Yes — release/operations owner should accept the monitoring limitation and rely on target-environment queue/worker checks. | Yes, with documented operational acceptance. |
| **Provider metadata visibility** | PlatformAdmin sees personal connection `name`, `defaultModel`, `isDefault`, status and standardized `lastTestError`; owner identity, personal `baseUrl`, and credentials are redacted/absent. Minor privacy-minimization residual for an already-privileged operator; no credential exposure. | Yes, as a minor privacy residual. | No — owner/baseUrl/credential minimization is already in place; further redaction is optional product/privacy hardening. | Yes — privacy/product sign-off on remaining operational metadata for v0.1.0. | Yes. |
| **Future Admin page-guard convention (IV-03)** | All 11 existing Admin pages call `requirePlatformAdminPage()` before data fetching and AQ-01 is closed; however a future page that omits the guard could reintroduce disclosure because the layout guard alone runs in parallel with pages. No current runtime gap. | No current runtime impact (11/11 pages verified guarded). | No — recommended follow-up structural test or shared wrapper; current code is complete and regression-covered. | No — informational hardening; no current vulnerability to accept. | Yes. |
| **Trusted-proxy-only forwarded-host CSRF inputs (IV-04)** | `rejectCrossOriginRequest` allows origins derived from `x-forwarded-host`/`x-forwarded-proto` request headers, plus both http/https schemes. No browser exploit was demonstrated: custom headers need CORS preflight, `Sec-Fetch-Site`/Origin checks and SameSite=Lax remain in force, and browser tests pass. Hardening residual. | No demonstrated exploit; defense-in-depth hardening only. | No — tightening allowed origins to trusted proxy configuration/header overwrite is recommended follow-up. | No — informational residual; no demonstrated vulnerability. | Yes. |

**Other residuals preserved:** the generic unauthorized 307 HTML shell (no protected data/canaries; optional fixed-timezone/smaller catalog hardening), best-effort `AUDIT_VIEWED`/denial spool writes, side-effecting GET audit views, sequential last-writer-wins admin intentions, and target-environment backend verification limits are documented in `FINAL-ADMIN-REMEDIATION-CLOSURE.md`. No finding was silently removed or downgraded.
