# P3-T07-1 — SPA Deep-Link Synchronization Fix and Independent Re-Audit

**Verdict:** `PASS`
**Date:** 2026-11-28
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093` (unchanged)
**Scope:** Fix finding T07-1 only (deep-link synchronization under Next.js SPA navigation and browser history), add directly related regression coverage, re-audit independently. No T06 code, schema, migration, API contract, product decision or roadmap status was changed.

---

## 1. Original defect and reproduction

Source finding: `docs/architecture/P3-T06-T07-INDEPENDENT-AUDIT-REPORT.md` §3, FINDING T07-1 (HIGH).

- **Symptom (confirmed before the fix):** after the first deep link is applied, navigating to another `artifactId` on the same paper via Next's App Router left the original annotation selected; navigating to a missing id did not show the neutral notice; navigating to a URL without `artifactId` left stale selection. Browser back/forward was affected.
- **Reproduction before the fix (this task):** I added `apps/web/tests/contributions-deep-link-spa.spec.ts` and ran it against the unmodified implementation on a disposable PostgreSQL DB. The first serial test failed at the `A → B` assertion (`locator('article[data-selected="true"]').filter({ hasText: QUOTE-B })` not visible); the remaining three did not run because the suite is serial. This matches the independent audit's reproduction.
- Root cause location (pre-fix): `apps/web/components/paper-workspace.tsx:165` (`const appliedDeepLink = useRef(false)`), `:171-172` (early return + set-once), and the absence of any reset of `deepLinkNotice`/`selectedAnnotationId` when `initialSelection` changed.

## 2. Root cause

Next.js App Router keeps the `PaperWorkspace` client component mounted when only `searchParams` change (verified in the audit: one RSC request, `performance.getEntriesByType("navigation").length === 1`). The deep-link effect used a boolean `appliedDeepLink` ref as a one-shot latch, keyed on nothing. After the first mount it always early-returned, so:

- a new `initialSelection` was never reconciled;
- `deepLinkNotice` was never cleared;
- a removed deep link never cleared `selectedAnnotationId`.

The defect was state reconciliation, not authorization or data fetching.

## 3. Chosen implementation strategy

Replace the boolean latch with an explicit per-URL reconciliation record:

```ts
const deepLinkSync = useRef<{ key: string; reconciled: boolean } | null>(null);
```

In the effect (`apps/web/components/paper-workspace.tsx:177-224`):

1. Wait until the authorized annotation payload has loaded (`annotationsLoaded`).
2. Compute a URL key: `` `${type}:${id}` `` or `"none"`.
3. If the key changed: clear `deepLinkNotice` and `selectedAnnotationId` (this removes stale selection/notice before resolving the new target) and mark the key unreconciled. If the new URL has no deep link, mark reconciled and stop.
4. If the same key is already reconciled, do nothing — so the 30-second annotation poll cannot re-apply selection or re-trigger scrolling.
5. Resolve the selection against the already-authorized annotation/comment data exactly as before (annotation select, paper-level comment tab, annotation-thread tab, otherwise the single neutral notice), then mark reconciled.

This keeps the existing router/layout architecture, has no new fetch, no global state, no full reload, and no change to authorization or visibility. It also naturally handles the delayed-response race: when the response finally lands, the effect runs against the latest `initialSelection`.

Files changed for the fix: `apps/web/components/paper-workspace.tsx` only (effect and its comment). The public props and child component contracts are unchanged.

## 4. Regression tests added

New file: `apps/web/tests/contributions-deep-link-spa.spec.ts` (4 tests, real App Router via `window.next.router.push`, plus `goBack`/`goForward`; `history.pushState` is not used for navigation).

| Test (line) | Required cases covered |
|---|---|
| `URL is authoritative across SPA transitions, removal and invalid ids` (`:85`) | A1 initial A, A2 A→B, A3 B→A, A4 removal, A5 nonexistent id, C8/C9/C10 (selection matches URL, no stale selection, invalid id → notice, no unrelated selection) |
| `browser back and forward restore the matching selection` (`:115`) | B6 back, B7 forward |
| `manual selection survives no-deep-link navigation and adds no annotation fetches` (`:133`) | D11 manual selection, D13 no extra annotation fetches |
| `a delayed annotation response cannot overwrite the latest URL state` (`:151`) | D14 stale async response vs latest navigation, A2 under load |

The spec seeds a workspace, paper and two WORKSPACE annotations via Prisma (no production visibility switch) and signs in through the UI. It does not weaken any server-side check; it exercises the real API and router.

## 5. Exact commands executed

All test databases were disposable PostgreSQL databases created for this session and dropped afterwards. No `.env` file was created (environment variables were passed inline).

```bash
# Reproduction (before the fix): 1 failed, 3 did not run (serial suite)
DATABASE_URL=… AUTH_SECRET=… INGEST_API_KEY=… pnpm --filter @paper-viewer/web exec \
  playwright test tests/contributions-deep-link-spa.spec.ts --project=chromium --reporter=line

# After the fix
… playwright test tests/contributions-deep-link-spa.spec.ts --project=chromium --reporter=line
… playwright test tests/contributions.spec.ts tests/contributions-deep-link-spa.spec.ts --project=chromium --reporter=line

# Unit / component / localization / guard / types
pnpm --filter @paper-viewer/web exec vitest run lib/contribution-ui.test.ts components/contribution-ui.test.tsx app/messages.test.ts
pnpm --filter @paper-viewer/db exec vitest run tests/annotation-visibility.test.ts
pnpm -r lint

# Full suite (with the disposable T06 DB) and build
P3_T06_TEST_DATABASE_URL=… pnpm -r test
pnpm --filter @paper-viewer/web build
git diff --check
```

## 6. Test results (exact)

| Check | Result |
|---|---|
| New T07-1 regression spec **after fix** | **4/4 passed** |
| New spec **before fix** (reproduction) | **1 failed, 3 did not run** (serial) |
| `tests/contributions.spec.ts` + new spec | **10/10 passed** |
| Existing T07 unit tests (`lib/contribution-ui.test.ts`) | **11 passed** |
| Existing T07 component tests (`components/contribution-ui.test.tsx`) | **7 passed** |
| Localization parity (`app/messages.test.ts`) | **3 passed** |
| Static visibility guard (`packages/db/tests/annotation-visibility.test.ts`) | **10 passed** |
| TypeScript typecheck (project lint) | **4 packages, 0 errors** |
| Full repository suite | **962 passed, 104 skipped, 0 failed** (core 80; storage 2; db 37 + 87 skipped; web 843 + 17 skipped) |
| Production build | **Compiled successfully** |
| `git diff --check` | **clean** |

Skipped tests are **not** reported as passed: `packages/db` gated suites (87) and two `apps/web` gated files (17) were skipped because their separate database/env gates were not configured for this run. The full E2E suite was not run; only the T07 contribution specs and the new regression spec were executed.

**ESLint note:** the repository has no ESLint configuration or `eslint` binary; its `lint` script is `tsc --noEmit` across the workspace (`pnpm -r lint`), which passed. This is an environmental/tooling fact, not a skipped test.

## 7. Security / regression assessment

- **Workspace isolation / visibility / authorization:** unchanged. The fix only reconciles UI state against `initialSelection` and the already-authorized `annotations`/paper comments; no new fetch, query, endpoint, schema or predicate. Static visibility guard 10/10; full suite 0 failed.
- **Personal-content boundaries:** unchanged; selection can only target artifacts already present in the visibility-filtered annotation payload.
- **Filter behavior / stale-response protection:** untouched; the T07 contribution tests and full suite remain green.
- **API contract:** unchanged (no API files touched).
- **`safeFetchUrl` / URL validation:** untouched.
- **No full reload / no router replacement:** `window.location.reload()` is not used; `router` is only used indirectly by Next navigation; the fix adds no navigation call.
- **No new requests:** test 3 asserts no extra `/api/papers/:id/annotations` fetches across no-deep-link navigations.
- **Scope isolation:** only `apps/web/components/paper-workspace.tsx` and the new regression spec were changed for this task (plus this report). No unrelated files were modified.

## 8. Independent re-audit

Method: inspected the final effect and then re-ran the **original audit scenarios** with an external Playwright diagnostic (outside the repository test suite) using Next's real router (`window.next.router.push`) and `goBack`/`goForward`, waiting for settled selection at each step.

| Question | Independent answer | Evidence |
|---|---|---|
| 1. URL authoritative during SPA navigation? | **Yes** | External diagnostic: push B → QB selected; push A → QA selected. |
| 2. Can stale selected annotations survive navigation? | **No** (within a mounted component) | Key change clears `selectedAnnotationId` before resolving the new target. |
| 3. Browser back/forward correct? | **Yes** | goBack → B selected; goForward → A selected; repo test 2 also passes. |
| 4. Removing `artifactId` clears selection? | **Yes** | External S5: `selected=[]`, `notice=0`; repo test 1. |
| 5. Invalid IDs handled? | **Yes** | External S6: `selected=[]`, `notice=1`; then recovery S7 selects B and clears notice. |
| 6. Can async operations overwrite newer navigation? | **No** | Repo test 4 delays the first annotation response 2s, navigates to B, and B is selected once data lands; the per-key `reconciled` guard ignores later repeats. |
| 7. Unrelated files/behaviors changed? | **No** | Only the effect in `paper-workspace.tsx`, the new spec, and this report. |
| 8. Security/authorization regressions? | **No** | No data access change; static guard 10/10; full suite green. |

### Verification classification

- **Verified behavior:** all scenarios in §4/§8 (real router + browser history), no extra requests, typecheck, full suite, build.
- **Inferred behavior:** if a deep-linked artifact appears only *after* the initial authorized dataset load (e.g., created by a collaborator later), the UI shows the neutral notice and will not retroactively select it on a later poll; the next URL navigation reconciles correctly. This conservative behavior matches "not in authorized loaded data ⇒ neutral notice" and does not leak existence.
- **Untested behavior:** RTL layouts (en/zh are both LTR; no RTL catalog exists), and navigation across *different* papers (the page remounts on the dynamic segment, outside T07-1's same-route scope).
- **Environmental limitation:** the three `annotations.spec.ts` PDF-text-layer failures remain the pre-existing HTTP-fixture vs HTTPS-only `safeFetchUrl` issue documented in the audit (T07-4); they are unrelated and were not re-run as part of this fix.

## 9. Remaining limitations

1. The inferred later-appearing-artifact behavior in §8 (neutral notice, no retroactive selection) is retained deliberately.
2. The previously documented T07 limitations (current-author attribution, no archived/departed-member categories, no absolute totals, loaded-page-derived filter options, preview-branch deep links) are unchanged and out of scope here.
3. The audit's other findings (T07-2 MEDIUM dropdown clearing, T06-1 LOW doc count, T07-3 LOW badge aria, T07-4 INFORMATIONAL test infra) are **not** addressed by this scoped fix.

## 10. Final verdict

`PASS`

The original T07-1 defect is demonstrably resolved under actual Next.js SPA navigation and browser history, with regression coverage and an independent re-audit. The fix is minimal and does not alter security, authorization, API contracts, schema or unrelated behavior.

---

## Git / Phase 11 status

**Nothing was staged, committed, or pushed.** Per the task's conditional Phase 11, a passing verdict requires explicit authorization before any Git operation, so implementation and testing stopped at the audit boundary.

- Branch: `feat/llm-api-key-encryption`; HEAD unchanged: `81edda5c4f48be3d5400c121b81567d7051b6093`; staged: 0.
- `git diff --check`: clean; no `.env`, `test-results`, `playwright-report`, or database artifacts remain.

**Proposed staging set (awaiting explicit authorization):**

1. `apps/web/components/paper-workspace.tsx` — T07-1 fix (this file also carries previously uncommitted T07 UI work, which belongs to the same feature).
2. `apps/web/tests/contributions-deep-link-spa.spec.ts` — new regression spec.
3. `docs/architecture/P3-T07-1-FIX-AND-RE-AUDIT-REPORT.md` — this report.

**Proposed commands (not executed):**

```bash
git add apps/web/components/paper-workspace.tsx \
        apps/web/tests/contributions-deep-link-spa.spec.ts \
        docs/architecture/P3-T07-1-FIX-AND-RE-AUDIT-REPORT.md
git diff --cached --check
git diff --cached --stat
git commit -m "fix(research): synchronize P3-T07 deep links across SPA navigation"
git push origin feat/llm-api-key-encryption
```

Note: the working tree contains broader pre-existing uncommitted P3 work. A commit limited to the three paths above would isolate this fix, but `paper-workspace.tsx` necessarily includes the earlier T07 changes in that file. Explicit confirmation of the intended commit scope (fix-only vs. full T06/T07 delivery) is required before proceeding.
