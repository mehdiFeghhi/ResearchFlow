# Admin UX and Accessibility Audit

**Commit:** `007e796520835d144ee8f6e5047fed60756b06b6`  
**Runtime:** Next.js 16.5.3 production build, Playwright Chromium (system Chrome), axe-core 4.14.1  
**Viewports / modes:** Light desktop 1440×1000; Dark desktop 1440×1000; System theme from OS preference; Mobile 375×812 and 320×640; English LTR and Persian RTL (1280×900, 375 width); Arabic/French/German/Chinese hydration checks.  
**Method:** All 11 Admin pages rendered in each context, console/page/network error capture, navigation timing, horizontal-overflow measurements, computed theme/surface inspection, axe WCAG 2A/AA/2.1/2.2/best-practice scans, 22-step keyboard focus walk, DOM/table semantics inspection, interaction testing, and screenshots.

## 1. Summary of Results

| Context | Pages audited | Console/page/network errors | Axe violations | Horizontal overflow | Notes |
|---|---:|---|---|---|---|
| Light desktop 1440×1000 | 11 | 0 | 0 | 1 page (`/admin/users/[id]`, 1459/1440) | Theme colors and contrast passed axe. |
| Dark desktop 1440×1000 | 11 | 0 | 0 | 1 page (`/admin/users/[id]`, 1459/1440) | Semantic token mapping works: `bg-white` remaps to `--rf-raised` (`rgb(16,27,46)` dark / `rgb(251,247,237)` light); dark surfaces/text passed axe. |
| Mobile light 375×812 | 11 | 0 | 2 serious nodes on 2 pages (`/admin/audit` 1, `/admin/providers` 2) | 1 page (`/admin/users/[id]`, 404/375) | `scrollable-region-focusable` on horizontally scrollable tables. Header height 243 px. |
| Persian RTL desktop 1280×900 | 11 | **1 pageerror** (`/admin/invitations`, React #418) | 0 | 1 page (`/admin/users/[id]`, 1299/1280) | `html lang=fa dir=rtl` correct; 208/208 Admin translation keys present in all 6 locales. |
| Narrow 320×640 diagnostic | 8 | — | — | 1 page (`/admin/users/[id]`, 404/320) | Header nav height 339 px on all pages at 320 width. |
| Non-English hydration check | 1 page × 6 locales | fa/ar/fr/de/zh: React #418; en-US: clean | — | — | Hydration mismatch only on Admin Invitations client component. |

Navigation timing on production (DOMContentLoaded 26–139 ms; `load` mostly 33–139 ms; `/admin/logs` ~76–110 ms with many server-rendered log rows). `/admin/monitor` wall timing of ~10.5 s is a measurement artifact: `networkidle` waits for the persistent SSE connection and times out after 8 s; DOMContentLoaded itself is 27–61 ms.

## 2. Confirmed UX/Accessibility Findings

### AQ-05 — Medium — Non-English Admin Invitations hydration mismatch (React error #418)
- **Where:** `apps/web/components/admin/admin-invitation-manager.tsx:160` renders `new Date(invitation.expiresAt).toLocaleDateString()` inside a `"use client"` component without an explicit locale/time zone.
- **Observed:** In production, Playwright `pageerror` captured minified React error #418 ("text content does not match server-rendered HTML") on `/admin/invitations` for `fa-IR`, `ar-EG`, `fr-FR`, `de-DE`, and `zh-CN` browser locales; `en-US` had zero errors. Example rendered server/browser date formats differed (e.g. `۱۴۰۵/۱۰/۶` Persian calendar vs server en-US digits; `٢٧‏/١٢‏/٢٠٢٦` Arabic; `27/12/2026` French/German; `2026/12/27` Chinese).
- **Impact:** Hydration failure causes React to discard/repair client tree; console error, potential flicker/extra client render, and date format depends on browser locale/timezone instead of the account/server. Also server-rendered dates across Admin pages use `toLocaleString()` / `toLocaleDateString()` / `toLocaleTimeString()` with no explicit locale/timezone (e.g. server default en-US/timezone), so displayed times are not consistently localized to the user's `preferredLocale`/`timezone`.
- **Evidence:** `evidence/browser-ui-ux-audit.json` (`faDesktop` `/admin/invitations` `pageErrors`), `evidence/browser-locale-hydration-overflow-keyboard.txt` (all 6 locales), `evidence/screenshots/fa_admin_users.png`.
- **Remediation:** Pass ISO strings and a deterministic `Intl.DateTimeFormat` configuration using explicitly agreed server+client locale and timezone (or defer locale-dependent formatting to client-only with a stable fallback), or pre-format on the server and pass strings. Add locale hydration regression test. The new `admin-security-regression.spec.ts` includes a `test.fail()` for this.

### AQ-06 — Medium — User detail page overflows horizontally on all viewports
- **Where:** `apps/web/app/admin/users/[userId]/page.tsx:29` grid `lg:grid-cols-[minmax(0,1fr)_320px]` with `aside className="space-y-5"` at line 102; account-action input has intrinsic minimum width and the aside lacks `min-w-0`/constrained track.
- **Measured:** 1440 px viewport → document `scrollWidth=1459` (+19 px); 375 → `404` (+29 px); 320 → `404` (+84 px); fa 1280 → `1299` (+19 px). Overflowing element identified in browser: account-actions `<span class="font-medium">Reason (optional)</span>` and `<input>` at `right=1459` (desktop); at mobile the grid column expands to 388 px causing all sections to overflow.
- **Impact:** Unwanted horizontal scroll on account detail page at desktop and mobile; content clipping risk on small screens.
- **Evidence:** `evidence/browser-ui-ux-audit.json`, `evidence/browser-locale-hydration-overflow-keyboard.txt`, `evidence/screenshots/mobile_admin_users.png` (note screenshot is users list; overflow is on detail page as measured in JSON).
- **Remediation:** Use `lg:grid-cols-[minmax(0,1fr)_minmax(0,320px)]`, add `min-w-0` to the `<aside>` and form labels, add `w-full min-w-0` to the reason input/button container. New regression spec includes `test.fail()` for overflow.

### AQ-07 — Medium — Mobile horizontally scrollable table regions are not keyboard accessible
- **Axe rule:** `scrollable-region-focusable` (impact **serious**) on `/admin/audit` (1 node `.overflow-x-auto`) and `/admin/providers` (2 nodes) at 375 px viewport.
- **Cause:** `overflow-x-auto` wrappers around tables (`app/admin/audit/page.tsx:44`, `app/admin/providers/page.tsx:16,48,62`) have no `tabindex="0"`, role, or accessible name; keyboard users cannot scroll the table region when it overflows on narrow screens.
- **Evidence:** `evidence/browser-ui-ux-audit.json` (`mobileLight` axe violations), `evidence/browser-ui-ux-summary.txt`.
- **Remediation:** Add `tabIndex={0}`, `role="region"`, and an `aria-label` to scrollable table wrappers, or use responsive stacked cards on mobile, or make table cells/links focusable. Re-run axe mobile.

### AQ-09 — Low — Tall sticky mobile header consumes large viewport area
- **Measured:** Sticky header height 243 px at 375×812 (30% of viewport) and **339 px at 320×640** (>50% of viewport) because 9 navigation links + admin identity/actions wrap in a sticky header. No horizontal overflow, but content area is heavily reduced while scrolling.
- **Evidence:** `evidence/browser-ui-ux-audit.json` (`navHeight`), `evidence/browser-locale-hydration-overflow-keyboard.txt` (`NARROW320`), `evidence/screenshots/mobile_admin.png`.
- **Remediation:** Collapse Admin section links into a mobile disclosure menu/drawer; keep only title + sign-out/back on the compact bar, or make nav non-sticky on small screens.

### AQ-10 — Low — Localization consistency gaps in Persian/other locales
- **Observed in fa-RTL UI:** Provider matrix table still shows hard-coded English headers `HEALTHY`, `FAILED`, `UNTESTED`, `REVOKED` (`app/admin/providers/page.tsx:18`); raw enum labels such as `member`, `ACTIVE`, `PERSONAL_ONLY` appear untranslated across Users/Workspaces/User Detail/Providers; server-formatted dates/times use server locale rather than the selected locale (related to AQ-05). All 208 Admin message keys exist with matching placeholders in `en/zh/fa/ar/fr/de` and the main strings/nav/labels are translated correctly.
- **Evidence:** `evidence/browser-interactions.json` (`Persian RTL localization and hard-coded English scan`), `evidence/browser-locale-hydration-overflow-keyboard.txt`, `evidence/screenshots/fa_admin_users.png`.
- **Remediation:** Move provider matrix header labels into `admin` translation namespace; add label maps for enum values (`WorkspaceRole`, `MembershipStatus`, `WorkspaceStatus`, `InferencePolicy`, `PlatformRole`, provider statuses) in all locale catalogs; centralize locale-aware date formatting.

### AQ-15 — Low — Table semantics and navigation state gaps
- **Observed:** Every Admin table across Dashboard, Users, User Detail, Invitations, Workspaces, Workspace Detail, Audit, Providers has `<th>` cells with **no `scope` attributes** and no `<caption>`/`aria-label`; user-detail page’s main data sections use headings but tables lack programmatic names. Admin nav links have no `aria-current="page"` for the active section, and there is no skip-to-content link. Form controls are properly wrapped in `<label>` elements (verified keyboard/focus), status messages use `role="status"`, and page headings have exactly one `h1` on every page.
- **Evidence:** `evidence/browser-ui-ux-audit.json` (`tables`: `scopedThs: 0`, `caption: false` on all tables), `evidence/browser-ui-ux-audit.json` keyboard outputs.
- **Remediation:** Add `scope="col"`/`scope="row"` and table captions or `aria-labelledby`; add `aria-current` to active nav link; optionally add skip link to `<main>`.

## 3. Theme, Color, Contrast, and Visual States

- **Theme resolution:** Root layout defaults `data-theme-preference="system"`; OS light → `data-theme="light"` with canvas `rgb(242,236,223)`; OS dark → `data-theme="dark"` with canvas `rgb(7,12,21)`. Explicit `RF_THEME` cookie light/dark overrides correctly. All 11 pages rendered in both themes with zero axe color-contrast violations (axe reported some incomplete contrast nodes due to gradients/overlays, not violations; computed text/surface pairs use semantic tokens with strong contrast).
- **Semantic token check:** `bg-white` in Admin is remapped in `app/globals.css` to `var(--rf-raised)`, observed as `rgb(251,247,237)` light and `rgb(16,27,46)` dark; no white-on-white dark-mode text defect.
- **Screenshots:** `evidence/screenshots/light_admin_users.png`, `dark_admin_users.png`, `mobile_admin_users.png`, `fa_admin_users.png`, `mobile_admin.png`.
- **Loading states:** No `loading.tsx` or skeleton/loading components exist under `app/admin/**`; navigation relies on Next.js route transition behavior. No broken link/button found; all nav links resolved to `200` for PlatformAdmin.
- **Empty states:** Verified on empty installation and filter empties:
  - Dashboard recent workspaces/audit/email: “Nothing to show yet.” / “No email delivery attempts recorded yet.”
  - Users filter empty: “No users match these filters.”
  - Invitations empty: “No invitations match these filters.”; no active workspaces message + disabled create button when workspace list empty.
  - Workspaces/Audit empty: “Nothing to show yet.”
  - Providers empty matrix/connections: “Nothing to show yet.” (usage tables render empty rows without an explicit message).
  - Logs empty search: “No operational events match yet.”
- **Error states:** Missing user/workspace pages show friendly localized 404 “Page not found” UI; invalid audit filter causes generic root error boundary HTTP 500 (`Something went wrong`, AQ-02); client action failures display generic “Action failed.” status text (code inspection).
- **Confirmation/validation UX:** Suspend/revoke/resend use native `window.confirm()` (localized, tested accept and cancel paths; cancel leaves state unchanged). Invitation client button disables when workspace/email empty; server validation error “Validation failed” shown in status message (not field-level errors).

## 4. Interaction and Keyboard Audit

- **Keyboard walk (22 Tab stops on `/admin/users`):** Focus moves through all 9 Admin nav links, Workstation, Sign out, search input, status select, verification select, Filter button, Reset link, then user detail links. Every focused element showed `outline: solid 2px rgb(12,107,100)`; no invisible focus traps; form controls reachable in visual order.
- **Interactions verified:** Users pagination (25 rows page 1 → 12 rows page 2), search/filter/reset, detail navigation, self-action buttons disabled with explanatory note, suspend/reactivate with confirm and DB verification, cancel dialog unchanged, invalid invitation email error, create/resend/revoke invitation flow (DB states pending→revoked), logs filter/empty/next offset, audit filter/empty, 404 pages, empty states, health/provider content, monitor connect/event delivery/pause/resume/reconnect/second tab/cleanup, logout → `/login` → `/admin` → `/no-access`, system theme resolution. All 17 interaction scenarios passed after correcting one test-harness locator (not an app failure; see `ADMIN-TEST-RESULTS.md`).
- **Live monitor a11y/interaction:** Event rows are buttons with detail expansion; status badge has `role="status"`; pause/resume shows pending count; reconnect works; copying diagnostic JSON has fallback catch. No aria-expanded/controls relationship on event rows (minor observation, Low).
- **Console/network:** 0 console errors and 0 bad HTTP responses across all 44 page-mode renders except the Persian/non-English React hydration page error (AQ-05). Aborted `/api/admin/monitor/stream` request observed only when navigating away from the monitor page, confirming EventSource cleanup; not a network failure.

## 5. Recommendations Priority

1. **Must fix before RC:** AQ-05 hydration mismatch, AQ-06 horizontal overflow.
2. **Should fix before RC:** AQ-07 mobile keyboard-unfocusable scroll regions; AQ-09 tall mobile header if mobile support is release-critical.
3. **Quality polish:** AQ-10 localization headers/enums and date formatting; AQ-15 table semantics/nav current state/skip link; explicit loading skeletons if required by product UX expectations.

## 6. Evidence References

- `evidence/browser-ui-ux-audit.json` — full 44 page-context measurements, axe results, console/page errors, timings
- `evidence/browser-ui-ux-summary.txt` — concise per-context summary
- `evidence/browser-locale-hydration-overflow-keyboard.txt` — overflow culprit, per-locale hydration errors, keyboard walk, 320 px checks
- `evidence/browser-interactions.json` and `evidence/browser-interactions-fixed.json` — UI interaction scenarios and corrected pagination/search/detail/logout confirmations
- `evidence/empty-installation-states.json` — empty installation UI and health states
- `evidence/screenshots/` — light/dark/mobile/fa Admin screenshots
- `evidence/unauthorized-response-leak-summary.txt` — note that raw 307 bodies leak page HTML (AQ-01; see Security Audit)
