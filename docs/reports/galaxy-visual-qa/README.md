# Literature Discovery Galaxy — Visual QA Evidence

Captured by `apps/web/tests/galaxy.spec.ts` (Playwright, Chromium, zh-CN
default locale, production build) against a real seeded PostgreSQL workspace.

| File | State |
| --- | --- |
| `01-library-list.png` | Library list with validated Galaxy entry link and preserved filters |
| `02-library-paper-portal.png` | Library paper page with compact live circular Galaxy Portal and hover inspection |
| `03-galaxy-initial.png` | Full Galaxy initial state (Three.js WebGL scene, focal paper, bounded neighborhood, inspector, legend, controls) |
| `04-galaxy-inspector.png` | Paper inspection state with metadata, provenance and explained relationships |
| `05-galaxy-search.png` | Search panel with distinct scopes (This galaxy / My Library / Scholarly catalog) |
| `06-galaxy-expanded.png` | Multi-paper expanded graph after exploring from a connected paper |
| `07-return-library.png` | Return-to-origin Library state with query context restored |
| `08-journey-portal.png` | Existing Research Journey (Persian carpet intact) with Galaxy Portal in paper node details |
| `09-galaxy-mobile.png` | Mobile 390×844 Galaxy view with on-canvas controls and bottom panel navigation |
| `10-galaxy-mobile-panel.png` | Mobile left panel (papers list) |
| `11-galaxy-rtl-fa.png` | Persian RTL Galaxy layout |

## Findings fixed during visual QA

- Legend rendered a raw `{venue}` placeholder for the shared-venue relation;
  split the legend label from the evidence-bearing explanation key in all six
  locales.
- Mobile initial state opened the inspector sheet over the whole scene; the
  inspector now opens only on explicit selection on small viewports.
- Camera framing clipped direct neighbors and made labels oversized after
  focusing a connected paper; adjusted deterministic layout radii, initial/focus
  camera distances, narrow-aspect fit scaling and label scale.
- Mobile scene controls overlapped the bottom toolbar; controls are raised above
  the mobile navigation bar.

## Rendering note

Headless Chromium in this environment rendered the Three.js WebGL scene using
its software WebGL path (SwiftShader/llvmpipe rather than a physical GPU). The
2D accessible fallback is covered by jsdom component tests; no physical GPU
performance benchmark is claimed.
