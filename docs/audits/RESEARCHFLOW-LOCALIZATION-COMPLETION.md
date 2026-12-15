# ResearchFlow — Complete Six-Locale Localization and RTL Validation

**Date:** 2026-12-15
**Locales:** `en`, `zh` (Simplified Chinese), `fa` (Persian, RTL), `ar` (Arabic, RTL), `fr` (French), `de` (German).

## 1. Result

All six message catalogs are complete with identical keys and valid ICU syntax:

| Locale | Flattened keys | ICU parse errors (all values) | Direction |
|---|---:|---:|---|
| en | 2,553 | 0 | LTR |
| zh | 2,553 | 0 | LTR |
| fa | 2,553 | 0 | RTL |
| ar | 2,553 | 0 | RTL |
| fr | 2,553 | 0 | LTR |
| de | 2,553 | 0 | LTR |

Previously partial `fa`/`ar`/`fr`/`de` catalogs (legacy library/topics/tasks/activity/projects/journey/search/researchers/outputs/labels/LLM/annotations/notifications/discussion/conferences/processing/comments/contributions and remaining keys, plus all newly added milestone-3/4 keys) were completed in this milestone. Every entry was validated for key parity and placeholder/tag/plural compatibility; all 15,318 values across six locales parse with `@formatjs/icu-messageformat-parser`.

## 2. Work performed

- Exported the exact missing-key inventory per locale and generated translation task files under a temporary work directory.
- Translated all missing keys per locale (parallel translation passes) into natural UI copy, preserving ICU placeholders/selectors (including plural `#`), HTML tags, quotes/newlines, product names (`ResearchFlow`, `arXiv`, `PDF`, `API`, `Agent` where natural) and technical identifiers.
- Merged validated outputs into `apps/web/messages/{fa,ar,fr,de}.json` with English key ordering, zero missing keys, and no extra keys. A small German heading was adjusted to "Webseiten" to avoid presenting an English fallback as a translation.
- `app/messages.test.ts` extended with a completeness test: all six catalogs must have identical flattened key sets and identical placeholders per key; the existing en/zh ordering, Persian, Agent/shell and enum-label tests still pass (13/13 tests).
- No repository source/test/documentation content was translated; only end-user message catalogs contain non-English text, as required.

## 3. New keys covered in this milestone

All new milestone-3/4 namespaces and keys are present in every locale:

- Identity: `auth` additions (signup/verification/resend/error/status strings).
- Account: `profile`.
- AI providers/usage: `providers`, `usage`.
- Websites: `websites` including version synchronization, snapshots, compare/diff labels, reports references, authenticated access session panel/statuses.
- Admin: `admin` (overview/users/invitations/workspaces/monitor/logs/audit/health/providers/actions/states).
- PDF Reader: `pdf` additions (`zoomFitPage`, `zoomFitPageShort`, `thumbnails`, `showThumbnails`, `hideThumbnails`, `pageJump`, `searchInDocument`, `searchClose`, `searchMatches`, `searchTooMany`, `keyboardHintExtended`), `workspace.downloadFile`.
- Navigation/settings/onboarding: `nav.websites`, `settingsNav.providers/usage`, onboarding create-workspace concepts, `workspace.backToSettings`, journey/inspector/website labels.

## 4. Rendered validation (real Chromium)

For each of the six locales, a logged-in browser context with `NEXT_LOCALE=<locale>` loaded 10 routes (`/profile`, `/settings/providers`, `/settings/usage`, `/workspaces/new`, `/settings/general`, `/w/:ws/websites`, `/admin`, `/admin/users`, `/admin/monitor`, `/login`): **60/60 checks passed** (`docs/audits/validation/milestone-4/localization.json`):

- `document.documentElement.lang === locale` for every route.
- `dir === rtl` for fa/ar and `ltr` for en/zh/fr/de on every route.
- No raw translation keys in rendered text (regex search over visible body text for namespace.key patterns).
- No document-level horizontal overflow on any page at 1440×900.
- H1 headings translated for all non-English locales (no English fallback heading; German "Webseiten" corrected).
- Screenshots: `10-locale-{en,zh,fa,ar,fr,de}-profile.png`, `11-locale-{fa,ar}-admin-rtl.png`, `13-locale-zh-admin.png` in `docs/audits/screenshots/milestone-4/`.

axe-core WCAG 2.0/2.1/2.2 A/AA scan included four Persian RTL routes (`fa-profile`, `fa-admin`, `fa-websites`, `fa-providers`) with **0 violations** after fixes; 19 English routes also 0 violations (`axe.json`).

## 5. Formatting and RTL notes

- Existing `next-intl` locale resolution/cookie architecture retained; switching language in Profile or General settings persists to browser cookie and `User.preferredLocale`, immediately updates document `dir`/`lang` (tested for Persian RTL in `product-milestone.spec.ts`), and survives refresh/login.
- Dates/numbers/currency use `Intl.*` with active locale in usage/admin/profile/emails; technical IDs, URLs, hashes, emails and logs are wrapped with `dir="ltr"` where needed.
- Persian/Arabic templates set `dir="rtl"` and right alignment; layout uses logical CSS properties (`ms-*`, `me-*`, `start/end`) in new surfaces; shell/nav/RTL screenshots reviewed.

## 6. Limitations

- Automated translation of legacy strings was validated for key/ICU/HTML/placeholder correctness and rendered smoke; native-speaker stylistic review of every translated legacy string has not been performed. Reported UI captures are the evidence for rendered quality.
- Existing third-party email provider templates (Resend/email clients) were rendered in unit tests for structure/escaping/RTL attributes, not visually inspected in every email client.
- Some legacy route-specific screens not included in the localization smoke (e.g., conference/digest detail, agent console with live runtime, project detail) inherit the completed catalog but were not individually screenshot-reviewed in all six locales in this pass.
