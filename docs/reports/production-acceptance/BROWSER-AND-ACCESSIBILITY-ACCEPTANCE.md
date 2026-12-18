# ResearchFlow — Browser and Accessibility Operational Acceptance

**Date:** 2026-12-19
**Milestone:** Production Deployment & Operational Acceptance — Phase F
**Application tested:** production Next.js 16.5.3 build, Node 24.24.0, React 19.2.7, behind local Apache TLS proxy (`https://localhost:18443`) with real PostgreSQL/MinIO/BGE-M3-backed data
**Verdict:** **PASS WITH DOCUMENTED LIMITATIONS** — Chromium and Firefox automated operational checks passed with zero axe violations and zero console errors; WebKit could not be installed on this host, and no manual screen-reader, physical touch-device, or OS forced-colors session was performed.

---

## 1. Scope and baseline preservation

- Historical M2-4 baseline evidence under `docs/reports/m2-visual-qa/` was preserved unchanged and used as prior baseline, not as a substitute for this run.
- New operational acceptance flows were run against the authenticated production application through TLS proxy with English and Persian locale contexts, desktop 1440×900, mobile 390×844, real stored PDF reader, Journey, Galaxy (`?paperId=` stage and zoom control), Settings appearance control, keyboard interaction, touch emulation, reduced motion, forced-colors emulation (Chromium), and axe-core WCAG 2 A/AA + 2.1/2.2 AA tag scans on six pages.
- Evidence artifacts from this run were captured as machine-readable summaries in the disposable validation workspace; no product files were changed for testing.

## 2. Browser availability and execution matrix

| Browser | Version | Result | Notes |
|---|---|---|---|
| Chromium (system `/snap/bin/chromium`, Playwright automation with software SwiftShader flags) | **159.0.8154.58** | Executed — all planned flows passed | Desktop, mobile/touch, RTL, reduced motion, forced colors, axe, keyboard, dialog. |
| Firefox (Playwright bundled fallback build) | **151.0** | Executed — all planned flows passed | Desktop, mobile/touch, RTL, reduced motion, axe, keyboard, dialog. |
| WebKit (Playwright bundled build) | Not available | **NOT TESTED** | `playwright install webkit` stalled at 0–10 % of the WebKit download in two attempts (500 s and 600 s timeouts); no system WebKit browser is installed. Firefox/WebKit certification remains outstanding. |

## 3. Functional cross-browser results

Identical result matrix for **Chromium 159** and **Firefox 151**; console error count **0** in both, page error count **0**.

| Flow | Result in Chromium | Result in Firefox | Observed evidence |
|---|---|---|---|
| Login page load / heading / focus order | **PASS** | **PASS** | `h1` “Sign in”; keyboard Tab order: Email input → Forgot your password? link → Password input → submit button; no horizontal overflow (1440). |
| Keyboard authentication | **PASS** | **PASS** | Filled credentials, pressed Enter in password field, reached `/today`. |
| Today workstation + command dialog | **PASS** | **PASS** | Heading “Welcome back, Acceptance Owner”; command dialog opened and closed with Escape. |
| Library catalogue | **PASS** | **PASS** | `sample-paper` visible; no overflow. |
| Paper/PDF reader (real private PDF via MinIO) | **PASS** | **PASS** | Reader rendered pages 1 & 2; text layer contained “Annotation fixture page one” and “Annotation fixture page two” markers; no overflow. |
| Research Journey | **PASS** | **PASS** | Heading “Research Journey”; `[data-testid=journey-experience]` rendered with canvas; no overflow. |
| Literature Discovery Galaxy | **PASS** | **PASS** | Heading “Literature Discovery Galaxy”; explorer + `galaxy-stage` rendered; zoom-in control clicked successfully; no fallback notice during run; no overflow. |
| Theme switch and persistence | **PASS** | **PASS** | Settings General appearance: selected Dark → `data-theme=dark`, cookie set, remained dark after page reload and with emulated OS light preference (explicit choice wins); selected Light → persisted light after reload. |
| Persian RTL Today + Journey | **PASS** | **PASS** | `NEXT_LOCALE=fa` → `lang=fa`, `dir=rtl` on both pages; no horizontal overflow (1440 width). |
| Mobile 390×844 layout (Today, Library, paper reader, Journey, Galaxy) | **PASS** | **PASS** | `scrollWidth == innerWidth == 390` on all five pages. |
| Touch interaction (emulated) | **PASS** | **PASS** | Tapping `sample-paper` on Library navigated to `/papers/<id>?from=library`; real tap worked (`isMobile`/`hasTouch` context; Firefox touch context without mobile emulation). |
| Reduced motion | **PASS** | **PASS** | `prefers-reduced-motion: reduce` matched; Journey experience rendered with no overflow. |
| Forced colors | **PASS (emulated Chromium)** | Not run | `forced-colors: active` matched in Chromium context; Today rendered with no overflow. Not a real OS forced-colors session. |

## 4. Automated accessibility (axe-core)

`axe-core` injected from `apps/web/node_modules/axe-core/axe.min.js`; tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`; English Light theme contexts.

| Page | Chromium violations | Chromium passes | Firefox violations | Firefox passes |
|---|---:|---:|---:|---:|
| Login (`/login`) | **0** | 24 | **0** | 24 |
| Today (`/today`) | **0** | 26 | **0** | 26 |
| Library (`/library`) | **0** | 27 | **0** | 27 |
| Paper/PDF reader (`/papers/<id>`) | **0** | 32 | **0** | 32 |
| Research Journey | **0** | 31 | **0** | 31 |
| Literature Discovery Galaxy | **0** | 26 | **0** | 26 |

These automated scans support, but do not replace, manual assistive-technology testing.

## 5. Limitations and non-claims

1. **No manual screen-reader session:** NVDA, JAWS, VoiceOver or Orca behavior was not tested. Axe scans, accessible names and keyboard operability are automated checks, not screen-reader certification.
2. **WebKit not tested:** Playwright WebKit download could not complete in this environment; Safari/WebKit behavior on macOS/iOS is unverified.
3. **No physical touch/mobile device:** mobile/touch checks used emulated viewport/touch in desktop browsers, not real hardware or on-screen keyboard behavior.
4. **No OS forced-colors or high-contrast session:** Chromium forced-colors emulation passed layout check; no Windows High Contrast/OS-level manual verification.
5. **No manual visual contrast audit:** axe scans target rendered states but no manual color-vision/contrast inspection or screen magnification session was performed.
6. **Representative flow coverage:** flows covered the core operational surfaces (auth, Today, Library, real PDF reader, Journey, Galaxy, Settings/theme, mobile, RTL, keyboard, dialog, reduced motion); not every admin/error/profile page was manually exercised in every browser.

## 6. Conclusion

Chromium and Firefox operational browser runs passed every tested flow with zero axe violations and zero console errors, including real PDF reading, Journey, Galaxy stage/zoom, theme persistence, keyboard/dialog interaction, mobile/touch emulation, Persian RTL, and reduced-motion behavior. Because WebKit and manual assistive-technology testing remain unverified, the phase verdict is **PASS WITH DOCUMENTED LIMITATIONS** and the milestone cannot claim unconditional cross-browser/accessibility certification.
