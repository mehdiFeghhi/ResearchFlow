# Independent Verification Report — Admin Security Remediation (PR #61)

**Date:** 2026-12-20  
**Verification scope:** PR #61 (`fix/admin-security-reliability` → `main`)  
**Exact commit tested:** `39a7365375e6eb57ba60291e723233a9b0307042`  
**Base inspected:** `origin/main` = `ec374e004c4c2674b45a350c8fc8495251933ea5` (merge of audit PR #60; `20b6c50` is an ancestor of both `origin/main` and PR #61)  
**Runtime:** Node.js `v24.15.0`, pnpm `10.30.3`, Next.js `16.5.3` production build (`next build` + `next start`), PostgreSQL 16.14 disposable databases, local isolated Qdrant `1.20.3` and S3-compatible service (Moto `5.2.7`), Chromium/Playwright + axe-core `4.14.1`.  
**Independent verdict:** **CONDITIONAL PASS** — the Critical AQ-01 disclosure is eliminated and all confirmed Critical/Medium defects are fixed with adequate regression coverage. No Critical/High security issue remains. Two new Low-severity residuals and the previously documented Low/operational residuals require explicit acceptance (or follow-up) before human-approved merge.

> This report is an independent verification artifact. The original audit reports/evidence under `docs/reports/admin-qa/` are preserved unchanged, and the remediation report remains the implementation author's record. Findings below are based on code inspection and probes executed independently with fresh canary fixtures distinct from those in the remediation evidence.

---

## 1. Independent Verification Methodology

1. **Repository/PR inspection:** verified `git status --porcelain` clean, branch ancestry, complete diff `20b6c50..39a7365` and `origin/main...HEAD`, original evidence unchanged, no unrelated changes, PR #61 state/checks/reviews.
2. **Code review:** inspected `lib/platform-admin.ts`, `session.ts`, `proxy.ts`, Admin layout, all 11 Admin pages, all 13 Admin API route files, CSRF helper, audit writer/transaction helpers, invitation flow/migration, health/storage/Qdrant probes, logging/SSE, usage service, provider/audit services, and all new tests.
3. **Fresh environment on Node 24.15.0:** installed official Node v24.15.0, ran `pnpm install --frozen-lockfile`, generated Prisma client, created three fresh disposable PostgreSQL databases, applied all 85 migrations, confirmed partial unique index and enum, built production Next.js 16.5.3.
4. **Fresh seeded fixtures:** inserted unique independent canary users, workspace, invitation, email delivery, provider connections, audit event, and log record (`VFY…A7F3`); verified real canaries appear on authorized 200 pages before scanning unauthorized responses.
5. **AQ-01 raw HTTP probes:** redirects disabled via curl; 11 Admin pages × 3 unauthorized identities (anonymous, workspace OWNER, workspace ADMIN) × 2 modes (HTML, `RSC: 1`) = 66 requests, plus 6 RSC/prefetch requests with Next router headers, plus path/user-manipulated nested IDs and session-state combinations. For every response, checked status, `Location`, body size, every canary, rendered Admin markers, secrets/env values, DB URL, stack/source paths.
6. **Independent defect probes:** invalid audit filters, concurrent invitations (API + direct DB), canonical user payload, page `AUDIT_VIEWED`, denied-operation `AuditEvent`, state idempotence, transactional rollback fault injection, append-only trigger, chunked body limit, CSRF, provider pagination/metadata, SSE boundary, pagination bounds, session expiry/suspension/revocation/demotion/verification.
7. **Browser/UI verification:** Playwright Chromium + axe-core across 66 page-contexts (light/dark/system, desktop/mobile, Persian/Arabic RTL), all six locales on key pages, theme resolution, mobile header metrics, nav `aria-current`, focusable table regions/scoped headers, logout form, outside-Admin smoke.
8. **Backend integration:** started isolated Qdrant 1.20.3 and local S3-compatible Moto with disposable bucket/credentials; tested healthy, missing bucket, service down, recovery, wrong Qdrant key, and black-hole timeout behavior on a separate production server instance. No production credentials/data or external infrastructure were used.
9. **Regression suites:** ran frozen install, monorepo TypeScript checks, full Web/Core/Storage/DB Vitest runs, new real-PostgreSQL invitation suite, new Playwright Admin regression suite, and existing Admin E2E specs under Node 24.15.0. Checked remote CI status and PR merge state.

**Independent vs inherited:** Every test number in Section 5 labeled “independent” was executed during this verification on Node 24.15.0 against commit `39a7365`. CI workflow results are cited as remote repository checks, not local re-execution. The full 65-file Playwright suite and full CI-equivalent database-gated monorepo matrix were not re-run locally; their remote CI jobs passed.

---

## 2. AQ-01 — Independent Security Verification

### 2.1 Authorization placement and canonical logic

- `apps/web/lib/platform-admin.ts` implements `requirePlatformAdminPage()` via `getPlatformAdminUser()`, which calls canonical `getSessionPayload()` and checks the database `User`: active (`disabledAt === null`), email-verified (`emailVerifiedAt !== null`), and `platformRole === "PLATFORM_ADMIN"`. No workspace role or session-default fallback is consulted.
- `getSessionPayload()` independently validates signed token, canonical `Session` row, matching `tokenHash`, user ID, revocation, expiry, and disabled state. Logout/revocation/role changes therefore take effect on the next request.
- `requirePlatformAdminPage()` is the **first** statement in `app/admin/layout.tsx` and in every Admin `page.tsx` before `await params`/`searchParams` or any data query:
  `/admin`, `/admin/users`, `/admin/users/[userId]`, `/admin/invitations`, `/admin/workspaces`, `/admin/workspaces/[workspaceId]`, `/admin/monitor`, `/admin/logs`, `/admin/audit`, `/admin/health`, `/admin/providers` (11/11).
- All 13 Admin API route files call `requirePlatformAdminApi(request)` on every exported method (GET/POST/PATCH/DELETE). No Admin Server Actions exist. `proxy.ts` remains correlation/CSP/body-limit middleware only and is not a second authorization authority (avoids duplicate DB auth logic).
- The layout guard is retained as defense in depth, but the page-level guard is what precedes/prevents protected page queries.

### 2.2 Independent raw HTTP results

| Check | Independent result |
|---|---|
| Unauthorized HTML (anonymous + workspace OWNER + workspace ADMIN × 11 pages) | **33/33 HTTP 307**, `Location: /no-access`; **0 canary hits**, 0 rendered Admin markers |
| Unauthorized RSC (`RSC: 1`, same 33) | **33/33 HTTP 307**, **0-byte bodies**, 0 canary hits |
| Extra RSC + `Next-Router-State-Tree` + `Next-Url` + `Next-Router-Prefetch` (anonymous + owner × 3 nested/base routes) | **6/6 HTTP 307**, 0-byte bodies, 0 canary hits |
| Nested manipulated IDs (`/admin/users/vfy_canary_user`, `/admin/workspaces/vfy_ws_1`) | 307 `/no-access`, no email/name/workspace data; only the caller-supplied path segment is echoed in the generic shell |
| Valid PlatformAdmin pages | **11/11 HTTP 200**, expected canary values present (including long username/email, workspace, invitation, provider, audit, log) |
| Valid PlatformAdmin client-side RSC navigation | Playwright `/admin` → `/admin/users` succeeds and renders canary user |
| Expired session | API 401; HTML 307 `/no-access` 0 leaks; RSC 307 0 bytes |
| Suspended account | API 401; HTML 307 `/no-access` 0 leaks; RSC 307 0 bytes |
| Revoked session | API 401; HTML 307 `/no-access` 0 leaks; RSC 307 0 bytes |
| Role-demoted PlatformAdmin (`USER`) | API 403; HTML 307 0 leaks; RSC 307 0 bytes; `PLATFORM_ADMIN_ACCESS_DENIED`/`DENIED` audit row created |
| Unverified PlatformAdmin | API 403; HTML 307 0 leaks; RSC 307 0 bytes |
| Workspace OWNER/ADMIN (regular users) | API GET/mutation matrix 403; pages 307 0 leaks (no workspace-role escalation) |
| Direct Admin API matrix (3 identities × 10 GET + 5 mutations) | **45/45 expected** (anonymous 401, non-admin 403), no canary values in any response body |

**Proof that canaries were real:** all 11 authorized Admin pages returned 200 and contained their respective independent fixture values; `/admin/logs` contained the synthetic `VFY-CANARY-LOG-MESSAGE-VFY20261220A7F3`; `/admin/users/vfy_canary_user` contained `Pacific/Kiritimati` and the long canary user; `/admin/providers` contained the canary provider/error and did **not** contain the personal base URL.

### 2.3 Residual generic 307 response body investigation

An unauthorized HTML response (e.g. `/admin/users`) is ~154 KB because Next.js serializes a generic root error shell (`<html id="__next_error__">`) and the root `NextIntlClientProvider` message catalog. Independent inspection confirmed:

- No `<main>`, no `<h1>`, no `data-testid="admin-"`, no Admin page markup.
- No fixture/canary values; no database URL, no environment secret (`AUTH_SECRET`, `INGEST_API_KEY`, S3/Qdrant credentials), no `/home/...` source paths, no stack traces.
- It contains **static UI translation strings** for the current locale (e.g. "Platform overview", "Total users", nav labels) and the **server host default timezone** (`Asia/Tehran`, escaped in the RSC payload). The canary user's timezone is `Pacific/Kiritimati`, which is absent; the system timezone is host metadata, not user data.
- Caller-supplied route path segments appear in the routing tree; that is the request path, not fetched data.
- Database-backed Admin page queries are not reached because `await requirePlatformAdminPage()` redirects before any service call (confirmed statically and by canary/session probes).

**Assessment:** This is generic Next.js/framework and static i18n output, not protected Admin information and not an AQ-01 disclosure. Optional hardening: pass an explicit fixed timezone (e.g. UTC) to `NextIntlClientProvider` and reduce the serialized locale catalog if response size is undesired; neither is a merge blocker.

### 2.4 Authorization architecture risks

- **No duplicate auth logic:** page and API guards both delegate to the same canonical DB checks.
- **Current placement is complete:** every existing page invokes the guard before protected data fetching; nested routes included.
- **Future-page risk (IV-03, informational):** protection is still a per-page convention. A future Admin page that forgets `requirePlatformAdminPage()` could reintroduce the defect; the layout guard alone cannot prevent parallel page execution. Recommend a lightweight structural test that enumerates `app/admin/**/page.tsx` and asserts the guard call exists before service calls (or a shared wrapper enforced by convention/review). This is not a defect in PR #61 because all 11 pages are protected and verified.

---

## 3. Finding-by-Finding Verification

| ID / item | Independent status | Independent evidence / notes |
|---|---|---|
| **AQ-01** Critical | **Fixed — verified** | 66 raw checks + 6 extra RSC checks + 11 authorized pages + session states; no canary leak. See Section 2 and `evidence/verification/aq01-verification-matrix.json`. |
| **AQ-02** Medium | **Fixed — verified** | API invalid action/outcome → 400 with error JSON; valid filter → 200; `/admin/audit?action=NOT_A_REAL_ACTION` → 200 rendered page; unit tests cover Prisma payload exclusion of invalid enums. |
| **AQ-03** Medium | **Fixed — verified** | 4 simultaneous API POSTs all 201 → DB **1 pending / 4 total**, 4 `PLATFORM_INVITATION_CREATED` audit rows; direct duplicate active insert rejected by partial unique index `Invitation_workspaceId_email_active_key`; fresh PostgreSQL concurrency suite **7/7 passed** (8-way race, index, pending, expired, revoked, independent pair, retry); migration applied on fresh DB. |
| **AQ-04** Medium | **Fixed — verified** | `GET /api/admin/users [id]` top-level keys `{audit, deliveries, invitations, lastActiveAt, memberships, user}`; `user.id` correct; `user.user` absent; missing user 404 with error JSON; PATCH code path mirrors detail shape + `ok`. |
| **AQ-05** Medium | **Fixed — verified** | Browser checks in all six locales (`en`, `zh`, `fa`, `ar`, `fr`, `de`) on `/admin/invitations`, `/admin/providers`, `/admin/users/[id]`: 0 page errors, 0 console errors; correct `lang`/`dir` (fa/ar `rtl`); deterministic server preformatted `expiresAtLabel`. Browser E2E suite also passes six-locale hydration check. |
| **AQ-06** Medium | **Fixed — verified for original user-detail defect; new Low residual IV-01** | Long canary user (80+ unbroken chars), email, ID: `/admin/users/[id]` no document overflow at 1440, 375, 320 and fa 1280. **New:** long unbroken workspace/audit tokens still overflow `/admin` and `/admin/workspaces/[id]` on narrow mobile (Section 4, IV-01). |
| **AQ-07** Medium | **Fixed — verified** | All table wrappers use `AdminTableScroll` (`role="region"`, `aria-label`, `tabIndex=0`, `overflow-x-auto`); tables named; 11/11 pages `th` counts equal `th[scope="col"]`; axe 0 violations across 66 contexts; keyboard focus visible via global `:focus-visible`. |
| **AQ-08** Medium | **Fixed — verified** | Page `/admin/audit` increments `AUDIT_VIEWED` PlatformAudit (30→31); user detail increments User target (28→29); owner API 403 creates `PLATFORM_ADMIN_ACCESS_DENIED|AdminApi|GET /api/admin/users|DENIED|FORBIDDEN`; suspend/repeat/reactivate/repeat sequence produces +1/+0/+1/+0 audit rows; self-suspend 400 writes DENIED/SELF_SUSPEND; append-only UPDATE rejected by trigger; **fault injection**: failing audit trigger causes suspend HTTP 500 with `disabledAt` unchanged and no new audit row, and invitation create HTTP 500 with 0 Invitation/Activity/MEMBER_INVITED rows (transaction rollback confirmed). |
| **AQ-09** Low | **Fixed — verified** | At 375 and 320 px, Admin header height 92 px (was 339 px pre-remediation); mobile nav remains internally scrollable with all 9 links; skip link present; no unrelated page overflow except IV-01. |
| **AQ-10** Low | **Fixed — verified** | Persian browser check: providers page shows translated statuses and no raw `HEALTHY/FAILED/UNTESTED/REVOKED`; user detail shows translated inference/role/status and no raw `PERSONAL_ONLY/ACTIVE/member/owner`. Message catalogs have parity across all 6 locales (221 admin keys each). |
| **AQ-11** Low | **Fixed — verified** | Synthetic log event at exact cursor timestamp `2026-12-20T00:00:00.000Z`; stream `after=<exact ts>` emitted exactly **1** data event (and 1 stable `id:` line) over repeated polling; client/server key shapes aligned. |
| **AQ-12** Low | **Fixed — verified** | 2.3 MB chunked `POST /api/admin/invitations` → 413 `{"error":"Request body too large"}`; declared oversized body already rejected at proxy; both Admin JSON mutation routes use streaming `readJsonBody`. |
| **AQ-13** Low | **Fixed for provider pagination/usage truncation; workspace-selector cap deferred** | Providers page 1 with pageSize 2 returns 2 rows, total 3, pages 2, summary totals 3; personal owner `baseUrl` returned as `null` and not present in Admin HTML; usage API includes `rowLimit=20000`, `includedRows`, `truncated`; unit tests cover 20,001-row truncation and UI warning code exists on both pages. **Deferred Low:** invitation page still requests first 100 workspaces only; installations >100 need selector paging/search. **New Low IV-02:** provider pagination does not clamp huge page values. |
| **AQ-14** Low | **Partially fixed — verified** | Huge page (`2147483648`) clamps correctly for users/invitations/workspaces (`page=1,totalPages=1`, rows returned) and audit (`page=2,totalPages=2`, 12 rows). Workspace metrics still count all projects/tasks/journeys while Library resources count ACTIVE only; label semantics remain a documented product decision. |
| **AQ-15** Low | **Fixed — verified** | Same evidence as AQ-07/AQ-09; `aria-current="page"` exactly 1 matching link on 66/66 contexts; skip link count 1; 0 axe violations; named/focusable tables; all headers scoped; 6-locale/RTL and theme checks pass. |
| **PR-01** audit transactions | **Addressed — verified** | Transactional audit in suspend/revoke/invitation flows; fault-injection rollback verified both account suspend and invitation creation; view/denial audit events remain intentionally best-effort (`recordAuditSafe`) with spool fallback. Email send remains after commit. |
| **PR-02** health coverage | **Addressed with documented residuals** | Real isolated S3-compatible and Qdrant probes verified healthy/unhealthy/recovery/wrong-key/timeout (Section 6); worker/queue DB probe verified degraded on stale lease and overdue pending task; after cleanup `workers=idle`, `queue=ok`, stale counts zero. `redis=not-used` truthful (no Redis client exists; PostgreSQL queue). No worker heartbeat table exists; worker state is explicitly sourced from lease freshness and UI status is neutral for idle. |
| **PR-03** CSRF | **Addressed — verified** | Cross-origin Origin, `Sec-Fetch-Site: cross-site`, malformed Origin all → 403; no invitation row created; logout cross-origin → 403; same-origin browser Sign out form works and post-logout API is 401. GET audit writes documented low risk. |
| **PR-04** provider metadata | **Addressed with minor residual** | Personal connection owner identity/base URL redacted in JSON (`baseUrl: null`, `ownerLabel: "Personal"`) and absent from Admin HTML. Connection name/defaultModel/lastTestError (standardized messages) remain for operations; no credentials selected/exposed. Low privacy residual accepted/documented. |
| **PR-05** concurrent updates | **Addressed with accepted residual** | Global advisory transaction lock + transactional audit + idempotent no-op verified sequentially/concurrently via code/tests and state probes; last-writer-wins semantics for two different sequential admin intentions remains documented (not a correctness blocker for v0.1.0). |

**Partially fixed / deferred decision review:**
- **AQ-13 workspace selector cap (Low):** acceptable release limitation for v0.1.0 if explicitly documented/accepted; admins on >100-workspace installs can still invite via API using workspace ID but UI selector cannot select past first 100. This is a usability limitation, not a security/data-integrity defect.
- **AQ-14 archived-inclusion labels (Low):** documentation/UX issue requiring product wording decision (e.g. clarify totals include archived records vs active library resources). Not a security blocker; do not silently downgrade/remove the finding.

---

## 4. New Independent Findings (Not in Original Audit)

| ID | Severity | Finding | Evidence / assessment |
|---|---|---|---|
| **IV-01** | **Low** (UI) | Mobile horizontal document overflow with long unbroken workspace/audit values: `/admin` (375px: scrollWidth 401; 320px: 401) from recent-audit line; `/admin/workspaces/[id]` (375px: 782; 320px: 782) from `<h1>` workspace name lacking break/min-w-0. | Independent browser audit with long canary workspace/actor tokens; user-detail AQ-06 is fixed. Content remains accessible via horizontal scroll; no security impact. Recommend adding `break-words`/`break-all` + `min-w-0` constraints to workspace detail heading and recent-audit list text, plus a regression test. Not introduced by this PR's feature logic; escaped remediation test scope. |
| **IV-02** | **Low** | Provider connections pagination only clamps to `>=1`, not to `totalPages`: `GET /api/admin/providers?page=2147483648` returned `connectionsPage=2147483648`, `connectionsTotalPages=1`, 0 rows (total=3). | AQ-14-type boundary inconsistency in the new provider pagination; list results are not silently presented as complete (total/pages reported), but API metadata is invalid. Recommend `safePage = Math.min(page, totalPages)` matching the four other Admin list functions. |
| **IV-03** | **Informational** | Future Admin pages rely on convention to call `requirePlatformAdminPage()` before fetching; layout guard alone does not stop parallel page rendering in App Router. | Recommend structural test scanning Admin page files/guard order or a shared page wrapper if future pages are added. Current 11/11 verified. |
| **IV-04** | **Informational / hardening** | `rejectCrossOriginRequest` allows `x-forwarded-host`/`x-forwarded-proto` request headers as allowed-origin inputs (and both http/https forms). No browser exploit was demonstrated (custom headers require CORS preflight; SameSite=Lax remains primary), and browser tests pass. | Recommendation: only derive allowed origin from trusted proxy configuration (or overwrite headers at proxy) and avoid trusting client-supplied forwarding headers for CSRF decisions. Not a merge blocker. |

No new Critical, High, or Medium security vulnerability was found.

---

## 5. Environment, Build, and Test Results

### 5.1 Node.js 24.15.0 compatibility and frozen install

- Official Node **v24.15.0** (`linux-x64`) installed under `/tmp/opencode/node24`; `node -v` → `v24.15.0`.
- `pnpm install --frozen-lockfile` (pnpm 10.30.3) → **exit 0**, “Lockfile is up to date, resolution step is skipped”, already up to date. No dependency versions changed.
- `pnpm -r lint` (TypeScript `tsc --noEmit` for apps/web, packages/core, packages/db, packages/storage) → **exit 0**.
- `prisma generate` → success; fresh `prisma migrate deploy` on three fresh DBs → **85/85 migrations applied**; verified partial unique index definition and `PLATFORM_ADMIN_ACCESS_DENIED` enum.
- `pnpm --filter @paper-viewer/web build` under Node 24.15.0 → **success**, Next.js **16.5.3** (Turbopack), 81/81 pages generated, TypeScript build pass.
- No Node engine warning under Node 24.15.0 (declared `>=24.15.0` satisfied).

### 5.2 Independent test statistics (Node 24.15.0)

| Suite | Independent result |
|---|---|
| Web Vitest (`pnpm --filter @paper-viewer/web test`) | **1,910 passed, 0 failed, 556 skipped** (2,466 total; 230 passed files, 55 skipped files) |
| Real-PostgreSQL invitation concurrency (`lib/admin/invitation-concurrency.db.test.ts`, isolated `ADMIN_QA_TEST_DATABASE_URL`) | **7 passed, 0 failed** |
| Core Vitest (`@paper-viewer/core`) | **246 passed, 0 failed** |
| Storage Vitest (`@paper-viewer/storage`) | **2 passed, 0 failed** |
| DB unit Vitest (`@paper-viewer/db`, env-gated DB tests skipped) | **110 passed, 0 failed, 205 skipped** |
| New Admin Playwright regressions (`tests/admin-security-regression.spec.ts`) | **13 passed, 0 failed, 0 skipped** (independently executed twice: 13/13 both runs) |
| Existing Admin E2E (`product-milestone` platform administration; `product-completion` platform admin resends) | **2 passed, 0 failed** |
| **Totals across independent local suites** | **2,290 passed, 0 failed, 0 blocked**; **761 reported skips** in default runs (754 effectively skipped after 7 separately executed invitation DB tests); 205 of those are env-gated `packages/db` DB/service tests |

**Skip explanations:** Web skipped tests are pre-existing environment-gated suites (external test DB/service URLs); the 7 new invitation DB tests skipped in the default web run were executed separately against an isolated PostgreSQL database. `packages/db` skipped tests are similarly DB/service-gated. No test was marked blocked. Full 65-file Playwright suite and full CI-equivalent DB-gated monorepo matrix were not re-run locally; remote CI jobs for those passed.

### 5.3 Browser / UI independent results

- 66 Admin page contexts across 6 modes (light desktop, dark desktop, system-dark desktop, mobile 375, fa RTL 1280, ar RTL 1280): all 200; **0 axe violations, 0 page errors, 0 console errors, 0 bad responses**.
- Navigation: active `aria-current` correct on 66/66 contexts; 9 nav links present; mobile header height 92 px; all table pages have focusable named regions and all `th` are scoped (11/11 pages per mode); axe 0.
- All six locales on `/admin/invitations`, `/admin/providers`, `/admin/users/[id]`: 200, correct `lang`/`dir`, 0 page/console errors (fa/ar RTL). Theme `light`/`dark`/`system` resolves correctly for both OS schemes.
- Outside-Admin smoke: Admin Sign out form works (redirect `/login`; old session API 401); owner `/settings/usage` 200 no errors; owner `/w/vfy_ws_1/projects` 200.
- **Finding IV-01:** mobile overflow on `/admin` and `/admin/workspaces/[id]` only when fixtures include pathological long unbroken tokens (details in Section 4).

### 5.4 Git/PR/CI state

- PR #61 is **OPEN**, base `main`, head `39a7365375e6eb57ba60291e723233a9b0307042`; `mergeable: MERGEABLE`, `mergeStateStatus: CLEAN`; no reviews and no comments.
- All 11 remote checks completed **SUCCESS**: Static checks and standard tests; PostgreSQL migrations and DB-gated tests; Production build; Python service contract tests; Browser E2E; both CodeQL analyses; CodeQL; Build, SBOM and scan application image; Start Compose stack and exercise first use; GitGuardian.
- Diff review: 74 files changed versus merged audit base; all changes map to remediation implementation, tests, reports/evidence, two migrations, messages, package test script. Original `docs/reports/admin-qa/evidence/*` (non-remediation) unchanged. No unrelated product changes or dependency version changes found.
- Worktree was clean before this verification report commit; no merge was performed.

---

## 6. Backend Health Integration Verification

**Provisioned isolated services (disposable, localhost only):**
- Qdrant **1.20.3** (musl binary) on `127.0.0.1:16333` with configured API key and disposable storage.
- Moto **5.2.7** S3-compatible endpoint on `127.0.0.1:5000` with disposable bucket `verify-private-pdfs` and disposable credentials. (Upstream AWS S3/MinIO was not contacted; this exercises the real AWS SDK `HeadBucket` request path over HTTP against an S3-compatible service.)
- Separate production Next.js instance on `127.0.0.1:3010` configured with those services, sharing only disposable QA database; no production credentials/data.
- Black-hole TCP listener on `127.0.0.1:5999` for timeout test on separate production instance `127.0.0.1:3011`.

**Results:**

| Scenario | Storage check | Qdrant check | Notes |
|---|---|---|---|
| Both configured healthy | `ok`, configured true, backend s3, latency ~10 ms | `ok`, latency ~3 ms | No endpoint/access key/secret/API key/DB URL in response |
| S3 bucket missing | `error` (configured true, latency ~10 ms) | `ok` | Unhealthy state truthfully reported; recovery after bucket recreate → `ok` |
| S3 service stopped | `error`, latency ~132 ms | `ok` | Recovery after restart + bucket recreation → `ok` |
| Qdrant service stopped | `ok` | `error` | Recovery after restart → `ok` |
| Qdrant wrong API key | `ok` | `error` | Confirms auth failure detection; original key restored → `ok` |
| Both endpoints black-holed (Qdrant configured timeout 30 s) | `error`, latency 3019 ms | `error`, latency 3010 ms | Total health response duration 6122 ms; probe caps at ~3 s each (`min(config.timeoutMs, 3000)`), no hang |
| Unconfigured main QA server | `unconfigured`, configured false, backend none | `disabled` | Correct honest unconfigured states; `redis=not-used` |
| Worker/queue DB probe | — | — | Inserted stale RUNNING lease + overdue PENDING task → `backgroundProcessing=degraded`, `workers=degraded`, `queue=degraded`, `staleRunningLeases=1`, `pendingDue=1`, `oldestPendingAgeMs=600032`; after cleanup workers idle/queue ok/stale 0 (background still degraded due seeded FAILED task) |

**Not verified / limitations:**
- Vercel Blob probe path (`BLOB_READ_WRITE_TOKEN`) was not exercised with a real token; no production/real Blob credential used.
- Upstream AWS S3/MinIO was not exercised; S3-compatible protocol was verified via Moto only. Target deployment must verify configured live S3/Blob/Qdrant endpoints. No configured backend secret was leaked in health responses.

---

## 7. Remaining Limitations and Conditions

1. **IV-01 (Low, new):** mobile overflow for pathological long unbroken workspace/audit tokens on `/admin` and `/admin/workspaces/[id]`. Fix in a small follow-up or explicitly accept for v0.1.0.
2. **IV-02 (Low, new):** `/api/admin/providers` does not clamp huge page to `totalPages`; align with other Admin paginators or accept.
3. **AQ-13 selector cap (Low, deferred):** invitation UI selectors only load first 100 workspaces; no security impact; documented release limitation.
4. **AQ-14 metric labels (Low, deferred):** workspace counts include archived Projects/Tasks/Journeys while Library counts ACTIVE only; product wording/semantics decision.
5. **Worker heartbeat (residual):** health infers liveness from BackgroundTask lease freshness + due queue age; no heartbeat table, source text explicitly discloses this; idle workers cannot be positively confirmed.
6. **Provider metadata (minor residual):** personal provider connection `name`, `defaultModel`, and standardized `lastTestError` remain visible to PlatformAdmin; owner identity/baseUrl/credentials are not exposed. Privacy sign-off if stricter minimization desired.
7. **CSRF hardening (IV-04) & future page guard (IV-03):** informational; no demonstrated exploit / current gap. Consider structural Admin page guard test and trusted-proxy-only forwarding headers as hardening.
8. **Environment/operational:** local verification used isolated Moto/Qdrant and disposable DB/Chromium; target production must run configured live S3/Blob/Qdrant probes. Node v24.15.0 compatibility verified locally; remote CI uses `node-version: 24`.

---

## 8. Merge Qualification

### Verdict: **CONDITIONAL PASS**

**Why safe to merge (subject to conditions):**
- AQ-01 is independently proven eliminated in the Next.js 16.5.3 production build: all 66 unauthorized HTML/RSC checks across anonymous, workspace owner, and workspace admin identities produced no Admin page data/canaries; RSC bodies are empty; session expiry/suspension/revocation/demotion/unverified states are also closed; valid PlatformAdmin functionality remains intact.
- All confirmed Critical/Medium defects AQ-01 through AQ-08 are fixed and independently verified, including real-PostgreSQL invitation uniqueness/concurrency and fault-injected transactional audit rollback.
- AQ-09 through AQ-15/PR items are fixed or explicitly documented with evidence; no Critical/High or open Medium security issue remains.
- Build, TypeScript, frozen install, Vitest, Playwright Admin regressions, PostgreSQL integration, browser/RTL/locale/theme/axe checks, and health integration probes all passed under supported Node v24.15.0.
- PR #61 CI has all checks green, is mergeable/clean, has no review comments, and diff contains no unrelated changes or altered original audit evidence.

**Explicit conditions for merge approval:**
1. Explicitly accept (or schedule/fix in a follow-up) the two new **Low** items **IV-01** (long-token mobile overflow on `/admin` and workspace detail) and **IV-02** (provider pagination huge-page clamp).
2. Explicitly accept the documented Low/deferred residuals: AQ-13 workspace selector >100 cap, AQ-14 archived-inclusion metric labeling, worker heartbeat inference limitation, provider metadata minor residual, and optional CSRF/forwarded-host + future page guard hardening.
3. Before production enablement, verify configured live S3 (or Vercel Blob) and Qdrant health probes in the target deployment (local integration used isolated Moto/Qdrant; Blob path remains unverified).

No code changes are required for the security-critical remediation itself. Per instructions, this verification did not merge PR #61, create a release/tag, publish images, or deploy.

---

## 9. Evidence and Artifacts

- **Verification report:** `docs/reports/admin-qa/ADMIN-REMEDIATION-VERIFICATION-REPORT.md`
- **Independent evidence (new):** `docs/reports/admin-qa/evidence/verification/`
  - `aq01-verification-summary.txt` — independent AQ-01 raw probe summary
  - `aq01-verification-matrix.json` — 66-row unauthorized HTML/RSC matrix + extra RSC + residual/path analysis
  - `defect-verification-probes.json` — AQ-02..AQ-15, PR probes, session states, fault-injection results
  - `backend-health-verification.json` — isolated Qdrant/S3-compatible healthy/unhealthy/recovery/timeout/worker probes
  - `browser-ui-verification.json` — 66-context browser/axe summary, locales, themes, IV-01 details
  - `environment-and-test-results.txt` — exact environment, commands/counts, CI check output, repo state
- **Existing remediation records preserved:** `docs/reports/admin-qa/ADMIN-REMEDIATION-REPORT.md`, `ADMIN-DEFECT-REGISTER.md`, `ADMIN-RELEASE-READINESS.md`, `evidence/remediation/`; original audit reports/evidence unchanged.

---

## Addendum — Post-Verification Closure of IV-01 and IV-02 (2026-12-20)

> This addendum is appended during final remediation closure. Sections 1–9 above are the preserved independent verification record for commit `39a7365375e6eb57ba60291e723233a9b0307042`; the historical **CONDITIONAL PASS** verdict and its conditions are not rewritten here.

### Scope and commits

- **PR:** #61 (`fix/admin-security-reliability` → `main`), base `main` at `ec374e004c4c2674b45a350c8fc8495251933ea5`.
- **Prior verified commit:** `39a7365375e6eb57ba60291e723233a9b0307042`; subsequent verification-report commit `1a7d571bac2115e35645798538ebe2d234c24585` held all 11 CI checks green and had no review comments.
- **Closure implementation commits:** `1ee36ec` (IV-01 overflow wrapping) and `b17e291` (IV-02 provider pagination clamp). Documentation closure is the final commit on the same branch. No unrelated changes or existing security-test removals/weakenings were introduced.

### IV-01 resolution

- **Status:** Fixed at `/admin` and `/admin/workspaces/[workspaceId]`.
- **Change:** Targeted wrapping and `min-w-0` on recent-audit list text, workspace-detail heading/ID/created-by metadata, and recent workspace-audit text; workspace identifier retains `dir="ltr"` and logical RTL layout is preserved. Tables continue to use focusable named `AdminTableScroll` regions. No global overflow clipping/hiding was added.
- **Regression test:** `apps/web/tests/admin-overflow-regression.spec.ts` covers long unbroken workspace IDs/names, audit event/actor/target tokens and member strings across `/admin` and `/admin/workspaces/[workspaceId]` at 1440, 375, and 320 px in `en` (LTR) and `fa` (RTL) — 12 route contexts. Result: **1 passed, 0 failed**.

### IV-02 resolution

- **Status:** Fixed for `GET /api/admin/providers`.
- **Change:** `getAdminProviderOperations()` counts first, computes `connectionsTotalPages`, and clamps the normalized page to `[1, totalPages]` before querying rows, matching the other Admin list functions. Malformed, negative, zero, fractional and infinite pages normalize to page 1; huge/out-of-range values including `2147483648` return the last valid page with rows. Existing response contract and `pageSize` clamping are unchanged.
- **Regression tests:** 9 unit tests added to `apps/web/lib/admin/service.test.ts` (`19 passed` total); new API regression test added to `apps/web/tests/admin-security-regression.spec.ts` covering malformed/empty/zero/negative/fractional/infinite, `totalPages+1`, `999999`, `2147483648`, and `9007199254740991` (`14 passed` total including the preserved AQ-01 regression suite).

### Addendum re-test results (Node.js v24.15.0)

| Suite | Result |
|---|---|
| `apps/web` Vitest (`pnpm --filter @paper-viewer/web test`) | **1,919 passed, 0 failed, 556 skipped** (2,475 total) |
| PostgreSQL invitation concurrency (`ADMIN_QA_TEST_DATABASE_URL` disposable DB) | **7 passed, 0 failed** |
| `@paper-viewer/core` Vitest | **246 passed, 0 failed** |
| `@paper-viewer/storage` Vitest | **2 passed, 0 failed** |
| `@paper-viewer/db` unit Vitest | **110 passed, 0 failed, 205 skipped** |
| Playwright IV-01 (`admin-overflow-regression.spec.ts`) | **1 passed, 0 failed** (12 route contexts) |
| Playwright Admin regressions + AQ-01 suite (`admin-security-regression.spec.ts`) | **14 passed, 0 failed** |
| Existing Admin E2E (`product-milestone` platform administration; `product-completion` platform admin resends) | **2 passed, 0 failed** |
| `pnpm -r lint` (TypeScript web/core/db/storage) | **exit 0** |
| `pnpm --filter @paper-viewer/web build` | **success**, Next.js 16.5.3, **81/81** pages |
| Fresh disposable PostgreSQL 16.14 migrations | **85/85 applied** |

**Skip note:** 556 Web skips are pre-existing environment-gated suites (including the 7 invitation DB tests executed separately against PostgreSQL); 205 `packages/db` skips are env-gated DB/service tests; 0 blocked. No existing security test was removed or weakened.

### Addendum backend conditions

Protocol-level checks for S3 `HeadBucket` (AWS SDK against local S3-compatible Moto) and Qdrant `GET /collections` (real local Qdrant) were completed in the independent verification, as was local integration testing of healthy/unhealthy/recovery/timeout behavior. Vercel Blob was only unit-tested with mocks. Actual target-environment AWS S3, Vercel Blob, and Qdrant verification remains pending and required before production enablement; no production credentials or fabricated external integration results were used.

### Addendum verdict

**PASS for Admin remediation closure** — IV-01 and IV-02 are fixed, AQ-01 regression tests remain passing, relevant Admin tests and production build pass under Node.js v24.15.0, no new Critical/High/Medium issues exist, and remaining Low limitations are explicitly documented in `ADMIN-DEFECT-REGISTER.md` (Section 6.3) and `FINAL-ADMIN-REMEDIATION-CLOSURE.md`. PR #61 remains unmerged and ready for human-approved merge; production readiness is not claimed until target-environment backend verification is completed.
