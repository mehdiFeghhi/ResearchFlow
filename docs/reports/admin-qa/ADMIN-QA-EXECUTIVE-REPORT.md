# Admin QA Executive Report

**Audit date:** 2026-12-20  
**Product:** ResearchFlow (`@paper-viewer/web`)  
**Audit scope:** Complete Admin area (pages, APIs, authorization, sessions, data integrity, monitoring, logs/audit, health, AI operations visibility, UI/UX, accessibility, localization, performance)  
**Overall verdict:** **FAIL** — one release-blocking Critical broken-access-control/data-exposure defect was confirmed in the production build.

## 1. Tested Commit and Repository State

| Item | Value |
|---|---|
| Repository | `/home/mehd/Researcher_Lab/ResearchFlow` |
| Branch tested | `main` (initial audit), then isolated `docs/admin-qa-audit` created only for reports/tests |
| Exact commit tested | `007e796520835d144ee8f6e5047fed60756b06b6` |
| Commit summary | Merge PR #59 — `docs(release): add final authorization and launch execution plan` |
| Remote `origin/main` | `007e796520835d144ee8f6e5047fed60756b06b6` (fetched during audit; 0 commits ahead/behind) |
| Initial working tree | Clean; no uncommitted changes; no user changes modified |
| Existing worktrees | Only canonical `/home/mehd/Researcher_Lab/ResearchFlow` |
| Existing stash | `stash@{0}` preserved untouched |
| Release baseline alters? | No. No deploy, Docker publish, tag, release, DNS/TLS/firewall, credential, or production-data changes were made. |

## 2. Test Environment

- **Final runtime under test:** production `next build` + `next start` using **Next.js 16.5.3** (Turbopack), React 19.2.7, Node.js v24.13.0, pnpm 10.30.3.
- **Dependency note:** the pre-existing `node_modules` was stale (Next.js 15.5.29) while `package.json`/`pnpm-lock.yaml` at the tested commit require Next.js 16.5.3. It was reconciled with `pnpm install --frozen-lockfile` (0 network downloads needed; locked 16.5.3 was already in the store). **All final evidence and test counts were produced on Next.js 16.5.3.** A preliminary Next 15 run is explicitly *not* used for defect claims because `proxy.ts` is only active under Next 16.
- **Engine warning:** Node 24.13.0 satisfies Next 16 but is below the repository's declared Node engine `>=24.15.0`. This is an environmental limitation, not a repository behavior defect.
- **Database:** isolated disposable PostgreSQL 16 database `rf_admin_qa_20261220` (migrated from scratch via `prisma migrate deploy`), plus `rf_admin_qa_vitest_20261220` for unit tests and `rf_admin_qa_empty_20261220` for empty-installation checks. The existing `paper_viewer_l1a09_e2e` database was never modified.
- **Local services available but not wired into the app test env:** PostgreSQL 16 (127.0.0.1:5432), Redis, Qdrant, MinIO. App environment intentionally left without S3, Qdrant, Redis, Agent, or hosted email credentials; email used the explicit local `file` capture adapter for invitation tests. No optional integrations or Agent were enabled.
- **Browser tooling:** Playwright Chromium via system `/opt/google/chrome/google-chrome` (headless), axe-core 4.14.1.
- **Fixture isolation:** all test identities use `example.test` / `example.com`; 7 initial fixture users plus 30 disposable filler users, 4 workspaces (2 active, 1 archived, 1 soft-deleted), invitations in all four states, provider connections in HEALTHY/FAILED/UNTESTED/REVOKED states, background tasks, email delivery, and audit events. No real user or production data was read, changed, or reported.

## 3. Admin Feature Coverage Summary

Discovered Admin surface: **11 pages + 1 layout**, **13 API route files / 16 route methods**, **4 client components**, **1 service module**, plus supporting auth/session/audit/logging/proxy/usage modules and operator CLIs. Full inventory and per-feature coverage are in `ADMIN-FEATURE-COVERAGE-MATRIX.md`.

| Area | Result |
|---|---|
| A. Dashboard rendering/metrics/empty states | Metrics match isolated DB exactly; empty installation states render correctly; no auto-refresh; DB-outage error path not fault-injected. |
| B. Authentication/session management | Logout, replay rejection, expiry, revocation, suspension, role-change immediacy, multi-session, self-action blocks verified. Fixed 30-day TTL, no sliding renewal (by design). |
| C. Authorization/RBAC | **API enforcement is correct (401/403/200)**, including workspace-owner vs PlatformAdmin separation. **Page-level authorization is broken: unauthorized redirect bodies leak rendered Admin data (AQ-01).** |
| D. User management | List/search/filter/pagination/detail/suspend/reactivate/revoke-sessions tested. Defects: double-nested API payload (AQ-04), user-detail overflow (AQ-06), view-audit inconsistency (AQ-08). |
| E. Workspace management | Read-only list/detail/memberships/counts tested; isolation boundaries verified at auth layer; selector cap/truncation and metric semantics defects (AQ-13/AQ-14). No workspace mutation surface exists in Admin. |
| F. Live monitoring/events | SSE connect, event delivery, pause/resume, reconnect, second tab, cleanup, unauthorized access, rate limit verified. Cursor boundary event loss confirmed (AQ-11); auto-reconnect from network fault not simulated. |
| G. Logs and audit | Filtering/search/pagination/details/sanitization verified; append-only DB triggers verified. Invalid audit enum causes HTTP 500 (AQ-02); audit-view consistency gap (AQ-08); Activity and AuditEvent remain semantically distinct. |
| H. AI operations | Read-only provider matrix/usage/connections and health visibility verified; credentials never exposed; provider status derives from recorded tests, not live probes; truncation limits documented (AQ-13). |
| I. Health/operational monitoring | DB/environment/API checks and configured/unconfigured states honest; degraded states from failed tasks/providers verified. Missing Redis/Qdrant/object-storage connectivity and worker-liveness checks (PR-02). |
| J. UI/UX/accessibility/localization | Light/dark/system pass; zero desktop axe violations in tested modes; mobile overflow on user detail (AQ-06), serious mobile table keyboard issue (AQ-07), hydration errors in 5 non-English locales (AQ-05), tall sticky mobile nav (AQ-09), hard-coded English provider headers/enums (AQ-10). |
| Security hardening | Next 16 CSP with per-request nonce, strict-dynamic, frame denial, nosniff, HSTS, no-store verified. Stored XSS and SQL injection probes passed; append-only triggers held; stream rate limit 30/min enforced. Chunked >2 MB admin body bypassed edge limit (AQ-12). |
| Data integrity/performance | Overview counts match DB; suspension/session revocation transactional; concurrent invitation creation leaves two pending tokens (AQ-03). Local API latency ~8–27 ms; no controlled load test performed. |

## 4. Test Execution Summary

All counts below are actual executed tests/checks; 0 blocked.

| Category | Total | Pass | Fail | Skipped | Notes |
|---|---:|---:|---:|---:|---|
| Existing Web Vitest (`@paper-viewer/web test`) | 2,445 | 1,896 | 0 | 549 | 228 files passed, 54 skipped; 0 failed |
| Existing Core Vitest (`@paper-viewer/core test`) | 246 | 246 | 0 | 0 | 25 files passed |
| Existing Admin Playwright E2E specs | 2 | 2 | 0 | 0 | `product-milestone` admin test + `product-completion` platform-admin test |
| **Newly added Playwright spec (`apps/web/tests/admin-security-regression.spec.ts`)** | **8** | **2** | **6** | **0** | 6 failures are `test.fail()` expected failures proving confirmed defects; 0 unexpected failures |
| New audit harness checks (API matrices, leak matrix, browser contexts, interaction, security probes, empty states, locale/a11y) | 335 | 289 | 46 | 0 | Detailed category breakdown in `ADMIN-TEST-RESULTS.md` |
| **Grand total executed** | **3,036** | **2,435** | **52** | **549** | Blocked: **0** |

- `@paper-viewer/web` production build (Next.js 16.5.3 Turbopack): **success**, TypeScript check passed.
- `@paper-viewer/web` lint (`tsc --noEmit`): **success** (including the newly added regression spec).
- Existing automated suites do **not** cover the Admin-specific security defects below; 63 other Playwright spec files were not executed (only Admin-focused tests were run). The 549 skipped Vitest tests are pre-existing DB/external-env-gated tests, not failures.

## 5. Critical Findings

### AQ-01 — Critical — Unauthorized requests receive rendered Admin data in the redirect response body

- **Affected component:** `apps/web/app/admin/layout.tsx` and all Admin pages under `apps/web/app/admin/**`.
- **Confirmed on:** Next.js 16.5.3 production build, isolated QA database.
- **Reproduction:** Send an unauthenticated or non-PlatformAdmin request to any Admin page, e.g.:
  ```bash
  curl -i http://127.0.0.1:3000/admin/users
  ```
- **Expected:** `307` redirect to `/no-access` with no Admin data in the response body; Admin data queries must not run for unauthorized callers.
- **Actual:** HTTP status is `307` with `Location: /no-access`, but the response body (and normal streaming HTML body) contains the fully rendered Admin page backed by live database data. In the leak matrix (11 pages × 2 unauthorized identities × HTML/RSC = 44 checks), **all 22 HTML requests leaked the rendered page body** (22/22 failed; RSC requests in Next 16 returned `307` with empty body and passed). Examples from production:
  - `/admin/users` (`162 KB`): contains 25 real account emails/names, verification/status/platform role, session counts.
  - `/admin/users/[id]` (`160 KB`): target user email/timezone/membership/invitation/audit metadata.
  - `/admin/invitations` (`156 KB`): invitation emails, states, delivery providers.
  - `/admin/workspaces` and `/admin/workspaces/[id]`: workspace names, IDs, member emails.
  - `/admin/audit` (`164 KB`): recent audit actions/outcomes, including `USER_SUSPENDED`, `USER_REACTIVATED`, `AUDIT_VIEWED`, `PLATFORM_INVITATION_CREATED`.
  - `/admin/logs` (`418–488 KB`): 100 operational log records (event names, user IDs, request IDs, workspace IDs, metadata).
  - `/admin/providers` (`162 KB`): connection names/owners/status/last-test errors.
  - `/admin`, `/admin/health`: installation metrics and health details.
  - `/admin/monitor`: static page shell (no server-fetched records; still an unauthorized page render).
- **Root cause:** Authorization is only enforced in `apps/web/app/admin/layout.tsx:8-9`. Next.js App Router renders layouts and pages in parallel; each Admin page fetches Admin data in its own Server Component (`app/admin/users/page.tsx:13`, `audit/page.tsx:12`, etc.) before/while the layout throws `redirect()`, and the rendered page output is serialized into the redirect response body. Browser navigation follows the redirect and hides this, but any HTTP client can read the body directly.
- **Evidence:** `evidence/unauthorized-response-leak-summary.txt`, `evidence/unauthorized-response-leak-matrix.json`, `evidence/admin-page-access-matrix.txt` (status-only matrix; note status-only checks would miss this), `evidence/new-admin-regression-e2e-summary.json` (expected failure of redirect-body test).
- **Remediation:** Enforce PlatformAdmin authorization in every Admin page (or a shared page-level guard invoked *before* each data fetch) and return/redirect without querying or rendering Admin data; consider defense-in-depth in `proxy.ts` (session presence check) and reject unauthorized RSC/HTML requests centrally. Add a regression test asserting the 307 body contains no Admin data. Keep API-side `requirePlatformAdminApi()` (already correct) as the canonical check.

### Other Priority Findings

| ID | Severity | Summary |
|---|---|---|
| AQ-02 | Medium | Invalid `action`/`outcome` filter on Admin audit API/page throws unhandled Prisma enum error → HTTP 500 instead of 400/empty result. |
| AQ-03 | Medium | Two concurrent Admin invitation requests for the same email/workspace both return 201 and leave **2 pending tokens**, breaking the re-invite invalidation guarantee. |
| AQ-04 | Medium | `GET`/`PATCH /api/admin/users/[userId]` returns `{ user: { user: {...}, memberships... } }` (double-nested) instead of a single user object. |
| AQ-05 | Medium | Non-English Admin invitations page (`fa`, `ar`, `fr`, `de`, `zh`) throws React hydration error #418 in production due to SSR/client date-format mismatch. |
| AQ-06 | Medium | `/admin/users/[userId]` overflows horizontally at all viewports (1440px → 1459px; 375px → 404px; 320px → 404px; fa 1280px → 1299px). |
| AQ-07 | Medium | Mobile `/admin/audit` and `/admin/providers` fail axe `scrollable-region-focusable` (serious); horizontally scrollable tables cannot be reached/focused by keyboard. |
| AQ-08 | Medium | Admin audit/user-detail **page** views are not recorded as `AUDIT_VIEWED`, while their API GET equivalents are; denied 401/403 Admin API attempts are only operational logs, not AuditEvent `DENIED` rows. |

Full details, all Low findings (AQ-09..AQ-15), and potential risks (PR-01..PR-05) are in `ADMIN-DEFECT-REGISTER.md` and `ADMIN-SECURITY-AUDIT.md`.

## 6. Release-Readiness Assessment

**Verdict: FAIL — not suitable for release candidate.**

AQ-01 is a release-blocking Critical broken-access-control defect: any unauthenticated internet user can retrieve Admin account lists, invitation addresses, audit history, workspace/member data, operational logs, and provider operations metadata simply by reading the body of the `307` response from `/admin/*`. The fact that browsers follow the redirect does not mitigate direct HTTP access. AQ-03 (concurrent invitation token integrity) should also be resolved before RC; AQ-02/AQ-05/AQ-06/AQ-07 are strongly recommended RC blockers or require explicit risk acceptance.

**Conditions to re-qualify (minimum):**
1. Fix AQ-01 and re-run the unauthorized response-body leak matrix (expected 0 leaks for HTML and RSC).
2. Fix AQ-02 (validate enum filters) and AQ-03 (serialize/constrain pending invitation creation).
3. Fix AQ-04 API contract and AQ-05 hydration mismatch; fix AQ-06/AQ-07 responsive/accessibility defects.
4. Convert the six `test.fail()` regressions to normal passing tests and re-run Vitest, build, existing Admin E2E, and the new Admin regression spec.
5. Document explicit risk acceptance for remaining Low findings and potential risks (PR-01..PR-05), especially audit-mutation atomicity and health coverage gaps.

## 7. Deliverables and Evidence Index

All reports are in `docs/reports/admin-qa/`:

- `ADMIN-QA-EXECUTIVE-REPORT.md` (this file)
- `ADMIN-FEATURE-COVERAGE-MATRIX.md`
- `ADMIN-SECURITY-AUDIT.md`
- `ADMIN-UX-AND-ACCESSIBILITY-AUDIT.md`
- `ADMIN-TEST-RESULTS.md`
- `ADMIN-DEFECT-REGISTER.md`
- `ADMIN-RELEASE-READINESS.md`
- `evidence/` — raw sanitized evidence files, JSON results, and selected screenshots
- New test addition: `apps/web/tests/admin-security-regression.spec.ts`

No secrets, session tokens, real credentials, or real user data were copied into reports or evidence.
