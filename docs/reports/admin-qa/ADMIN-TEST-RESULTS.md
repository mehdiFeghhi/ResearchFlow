# Admin Test Results

**Commit tested:** `007e796520835d144ee8f6e5047fed60756b06b6`  
**Final test runtime:** Next.js 16.5.3 production build (Turbopack), Node.js v24.13.0, pnpm 10.30.3, PostgreSQL 16 (isolated QA databases), Chromium headless, axe-core 4.14.1.

## 1. Total Test Counts

| Category | Total | Pass | Fail | Skipped | Blocked |
|---|---:|---:|---:|---:|---:|
| Existing Web Vitest (`@paper-viewer/web test`) | 2,445 | 1,896 | 0 | 549 | 0 |
| Existing Core Vitest (`@paper-viewer/core test`) | 246 | 246 | 0 | 0 | 0 |
| Existing Admin Playwright E2E (2 filtered tests) | 2 | 2 | 0 | 0 | 0 |
| Newly added Playwright spec (in repo) | 8 | 2 | 6 (expected `test.fail()`) | 0 | 0 |
| New audit harness checks | 335 | 289 | 46 | 0 | 0 |
| **Grand total executed** | **3,036** | **2,435** | **52** | **549** | **0** |

All 52 failures are either deliberate expected-failure regression tests for confirmed defects (6) or audit checks that exposed confirmed defects (46). There were **0 unexpected automated-test failures** and **0 blocked tests**. The 549 skipped Vitest tests are pre-existing environment-gated tests (e.g. `*_TEST_DATABASE_URL` not set), not failures.

## 2. Environment Preparation and Isolation

- **Dependency drift discovered and corrected:** pre-existing `node_modules` contained Next.js `15.5.29`, while the tested commit's `package.json` and `pnpm-lock.yaml` pin Next.js `16.5.3`. `pnpm install --frozen-lockfile` reconciled the tree (Next 16.5.3 already present in store; no lockfile changes). All final evidence in this report and `evidence/` is from Next.js 16.5.3. The Next 15 preliminary probe lacked CSP because `proxy.ts` is Next 16-only; that preliminary observation was discarded as an environment-drift artifact, not a repository defect.
- **Node engine warning:** Node v24.13.0 is below declared `>=24.15.0`; build and tests completed successfully with the warning. Environmental limitation.
- **Isolated databases (created from `prisma migrate deploy`):**
  - `rf_admin_qa_20261220` — main production-build server integration/Playwright/browser tests.
  - `rf_admin_qa_vitest_20261220` — Vitest run database.
  - `rf_admin_qa_empty_20261220` — empty-installation checks (only one PlatformAdmin user).
  - The pre-existing database `paper_viewer_l1a09_e2e` was never modified.
- **Fixture summary (disposable `example.test` data):** 7 seed users (2 active admins, 1 unverified admin, 1 regular user, 1 victim, 1 unverified user, 1 suspended user) + 30 filler users; 4 workspaces (2 active, 1 archived, 1 soft-deleted); memberships including disabled; 1 project, 2 tasks (1 archived), 1 journey, 1 website; invitations pending/expired/accepted/revoked; provider connections HEALTHY/FAILED/UNTESTED/REVOKED; background tasks PENDING/FAILED; email deliveries; audit events. Email used local `file` adapter.
- **Safety:** No destructive external tests, no production infrastructure, no credentials modified, no `.env` changes. Evidence files sanitized to redact session cookie values and contain no secret values.

## 3. Existing Automated Suites (Executed)

Commands were run with isolated QA database URLs and local test environment; exact summary is in `evidence/existing-automated-tests.txt`.

| Suite | Command | Result |
|---|---|---|
| Web unit/integration | `pnpm --filter @paper-viewer/web test` | 228 files passed, 54 skipped (282); 1,896 passed, 549 skipped, 0 failed (2,445); 11.62 s |
| Core unit | `pnpm --filter @paper-viewer/core test` | 25 files passed; 246 passed, 0 failed; 675 ms |
| Existing Admin E2E 1 | `playwright test tests/product-milestone.spec.ts -g "platform administration"` against production QA server | 1 passed (12.1 s) |
| Existing Admin E2E 2 | `playwright test tests/product-completion.spec.ts -g "platform admin resends"` against production QA server | 1 passed (8.3 s) |
| Production build | `pnpm --filter @paper-viewer/web build` | Success, Next.js 16.5.3 Turbopack, 81/81 static pages generated, TypeScript finished; 0 build errors |
| Lint/typecheck | `pnpm --filter @paper-viewer/web lint` (`tsc --noEmit`) | Exit 0 (re-run after adding regression spec) |

**Coverage observation:** before this audit, Admin had no service/API-level unit tests and only 2 broad happy-path E2E tests (which did not check redirect response bodies, audit enum validation, API payload shape, concurrency, non-English hydration, overflow, or mobile/keyboard behavior). Existing tests passed while AQ-01..AQ-08 remained present.

## 4. Newly Added Automated Tests

**File:** `apps/web/tests/admin-security-regression.spec.ts` (8 Playwright tests, run-scoped fixtures created via Prisma and cleaned up in `afterAll`). Executed against the production QA server: **8 executed — 2 passed, 6 failed as expected via `test.fail()`; 0 unexpected failures, 0 skipped** (`evidence/new-admin-regression-e2e-summary.json`, `evidence/new-admin-regression-e2e-summary.txt`).

| Test | Expected status | Actual | Defect |
|---|---|---|---|
| Admin APIs reject unauthenticated and non-admin callers | pass | passed | Locks API auth contract |
| Admin API responses carry CSP, frame denial and no-store cache headers | pass | passed | Locks hardening headers |
| Invalid audit enum filter returns a client error instead of HTTP 500 | expected failure | failed (received 500 vs 400) | AQ-02 |
| Unauthorized admin page redirect body does not contain admin data | expected failure | failed (body contained admin email) | AQ-01 |
| User detail API returns one user object rather than double nesting | expected failure | failed (`body.user.id` undefined) | AQ-04 |
| Concurrent invitations for one address leave a single pending token | expected failure | failed (pending count 2 vs 1) | AQ-03 |
| Non-English invitations page hydrates without a React error | expected failure | failed (React pageerror) | AQ-05 |
| User detail page does not overflow horizontally at desktop width | expected failure | failed (overflow true) | AQ-06 |

These tests will fail as "unexpected pass" once the defects are fixed, signalling that the `test.fail()` marker should be removed.

## 5. New Audit Harness Checks (Executed)

The audit harness scripts were executed against the production QA server and isolated databases; their outputs are preserved under `evidence/` (English, sanitized). These are **not** committed as suite tests except the 8 Playwright tests above.

| # | Category | Cases | Pass | Fail | Failures mapped to | Evidence |
|---|---|---:|---:|---:|---|---|
| 1 | Admin API authorization matrix (unauth/non-admin/admin baseline) | 38 | 38 | 0 | — | `evidence/api-authorization-matrix.txt` |
| 2 | Admin page access matrix (redirects/status/404) | 35 | 35 | 0 | — (status-only checks did not catch AQ-01; leak matrix did) | `evidence/admin-page-access-matrix.txt` |
| 3 | API edge/validation/boundary cases | 46 | 43 | 3 | AQ-02 ×2, AQ-04 | `evidence/api-edge-cases.txt` |
| 4 | Session/RBAC/workflow/DB integrity checks | 35 | 35 | 0 | — | `evidence/session-rbac-workflow.txt` |
| 5 | Security/integrity probes (concurrency, audit consistency, append-only, headers, invalid enum, SSE cursor, latency) | 23 | 17 | 6 | AQ-03, AQ-08 ×3, AQ-02, AQ-11 | `evidence/security-integrity-probes.txt` |
| 6 | Unauthorized response-body leak matrix (11 pages × 2 identities × HTML/RSC) | 44 | 22 | 22 | AQ-01 (22 HTML leaks; 22 RSC passed) | `evidence/unauthorized-response-leak-matrix.json` |
| 7 | Browser page audits (4 contexts × 11 pages: errors/axe/overflow/hydration) | 44 | 37 | 7 | AQ-06 ×4, AQ-07 ×2, AQ-05 ×1 | `evidence/browser-ui-ux-audit.json` |
| 8 | Browser interaction scenarios | 17 | 17 | 0 | — | `evidence/browser-interactions.json`, `evidence/browser-interactions-fixed.json` |
| 9 | Empty-installation scenarios (overview/users/invitations/workspaces/audit/providers/health/logs/invalid audit) | 9 | 8 | 1 | AQ-02 (invalid audit page 500) | `evidence/empty-installation-states.json` |
| 10 | SQLi/XSS/body-size/stream rate-limit probes | 8 | 7 | 1 | AQ-12 (chunked 2.3 MB body accepted by route) | `evidence/final-probes.txt` |
| 11 | Locale/hydration, keyboard, narrow-viewport diagnostics (6 locales + 22 tab stops + 8 narrow pages) | 36 | 30 | 6 | AQ-05 ×5 locales, AQ-06 ×1 narrow page | `evidence/browser-locale-hydration-overflow-keyboard.txt` |
| | **Total audit harness checks** | **335** | **289** | **46** | | |

Notes:
- Interaction scenario #8: the first run reported 16/17 because one test-harness locator used the wrong section index (not an application failure); the affected search/filter scenario and pagination/detail/logout flows were re-executed with corrected waits and passed (`evidence/browser-interactions-fixed.json`). Final functional result: 17/17 pass.
- Leak matrix RSC mode (`RSC: 1`) in Next.js 16 returned `307` with empty body for all 22 unauthorized checks; HTML mode returned `307` with rendered Admin page body for all 22 checks.
- SQLi section in `final-probes.txt` records two successfully encoded probes returning `total=0`; one shell-unencoded raw `curl` URL probe was malformed and is excluded as a harness tooling issue.
- Concurrency/local probes created additional invitation/audit rows only in isolated `rf_admin_qa_20261220`; no real data touched.
- New test spec was typechecked with `tsc --noEmit` exit 0.

## 6. Failed Checks and Defect Mapping

| Failure group | Count | Defect | Evidence |
|---|---:|---|---|
| Unauthorized HTML body leaks | 22 (leak matrix) + 1 E2E expected failure | AQ-01 | `evidence/unauthorized-response-leak-matrix.json` |
| API invalid audit enum / page 500 | 2 edge + 1 security probe + 1 empty-installation + 1 E2E expected failure | AQ-02 | `evidence/api-edge-cases.txt`, `evidence/security-integrity-probes.txt`, `evidence/empty-installation-states.json` |
| Concurrent pending invitations | 1 security probe + 1 E2E expected failure | AQ-03 | `evidence/security-integrity-probes.txt` |
| User detail API double nesting | 1 edge + 1 E2E expected failure | AQ-04 | `evidence/api-edge-cases.txt` |
| Non-English invitations hydration | 5 locale diagnostics + 1 fa page audit + 1 E2E expected failure | AQ-05 | `evidence/browser-locale-hydration-overflow-keyboard.txt` |
| User detail horizontal overflow | 4 page audits + 1 narrow diagnostic + 1 E2E expected failure | AQ-06 | `evidence/browser-ui-ux-audit.json` |
| Mobile scrollable table keyboard access | 2 mobile axe failures | AQ-07 | `evidence/browser-ui-ux-audit.json` |
| Audit view/denied-event consistency | 3 security probe checks | AQ-08 | `evidence/security-integrity-probes.txt` |
| SSE cursor boundary loss | 1 security probe check | AQ-11 | `evidence/security-integrity-probes.txt` |
| Chunked admin body limit bypass | 1 final probe | AQ-12 | `evidence/final-probes.txt` |

## 7. Tests Not Executed / Blocked / Limitations

| Area | Status | Reason |
|---|---|---|
| Other 63 Playwright spec files | Not executed | Only Admin-focused existing tests (2) plus new Admin spec (8) were executed; full E2E suite outside Admin scope/time. |
| 54 skipped Vitest files / 549 tests | Skipped | Pre-existing DB/external-env gates (`*_TEST_DATABASE_URL`, etc.) not enabled. |
| DB outage / storage outage / worker absence fault injection | Not executed | Shared local infrastructure protected; code inspection only (PR-02/PR-01). |
| Next.js dev-mode behavior final | Not used for results | Dev server only used during initial reconnaissance before locked Next 16 production build was established; final results are production Next 16.5.3. |
| Real Redis/Qdrant/object-storage connectivity | Not applicable/not exposed | Admin health does not query these services in this build (PR-02); test env intentionally left without S3/Qdrant/Agent credentials. |
| Auto-reconnect after forced SSE disconnect | Not executed | Manual reconnect, second tab, navigation cleanup, and cursor boundary were tested; network-fault auto-reconnect path inspected only. |
| Concurrent user suspend/reactivate stress test | Not executed | Sequential and UI flows tested; concurrency behavior assessed by code inspection (PR-05). |
| Operator CLIs (`platform-admin`, `admin-account`, `drain-audit-spool`, `task-worker`) | Not executed | Avoided changing operator state outside Admin API scope; static code inspection only. |
| Screen reader real AT / Firefox / WebKit | Not executed | Chromium + axe-core 4.14.1 + manual semantics/keyboard inspection only. |
| Controlled load/soak/hundreds-of-thousands data | Not executed | Local single-user latency samples only; no uncontrolled load test. |
| Node engine version | Environmental limitation | Node 24.13.0 < declared `>=24.15.0`; build/test completed with warning. |

## 8. Evidence Index

All raw sanitized outputs are under `docs/reports/admin-qa/evidence/`:

- `existing-automated-tests.txt`, `new-admin-regression-e2e-summary.txt`, `new-admin-regression-e2e-summary.json`
- `api-authorization-matrix.txt`, `admin-page-access-matrix.txt`, `api-edge-cases.txt`, `session-rbac-workflow.txt`
- `security-integrity-probes.txt`, `final-probes.txt`
- `unauthorized-response-leak-matrix.json`, `unauthorized-response-leak-summary.txt`
- `browser-ui-ux-audit.json`, `browser-ui-ux-summary.txt`, `browser-locale-hydration-overflow-keyboard.txt`
- `browser-interactions.json`, `browser-interactions-fixed.json`, `empty-installation-states.json`
- `screenshots/` (light/dark/mobile/Persian Admin screenshots)
