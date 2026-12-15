# ResearchFlow — PDF Document Reader Completion

**Date:** 2026-12-15
**Scope:** original Paper Review source discovery, feature inventory, annotating/preview reader upgrades, PDF proxy test harness, security preservation, validation.

## 1. Source discovery result

Searches across the repository, all worktrees (`product-milestone`, `workstation-ux`, `feat-cinematic-universe`, `feat-experience-transformation`, `feat-m10c1`, `wip-m2`), archive directories, git history/tags/remotes (`upstream/main`) repeated the milestone-3 search. No original Paper Review project source, feature list or migration document exists. Historical parity against that source therefore remains **BLOCKED BY EXTERNAL DEPENDENCY**; this report compares the two current canonical readers and implements the ideal reader requirements that are feasible without inventing history.

## 2. Feature inventory (current state)

| Capability | Preview reader (`pdf-reader.tsx` + client wrapper) | Annotating library reader (`pdf-annotator.tsx` + `paper-workspace.tsx`) | Status |
|---|---|---|---|
| PDF.js rendering (client-only) | Yes (`PdfReaderClient` dynamic ssr:false) | Yes (`react-pdf-highlighter` dynamic ssr:false) | Present |
| Multi-page scroll/layout | Yes | Yes | Present |
| Zoom in/out | Toolbar + `+`/`-` | Toolbar + global `+`/`-` outside inputs | Present |
| Fit page width | Toolbar + `F` | Toolbar + `F` | Present |
| Fit whole page | **Added** toolbar + `0` | **Added** toolbar + `0` | Present |
| Page number jump + total | Existing | **Added** page input with page labels (when `getPageLabels` available) + `of N` | Present |
| Embedded outline/TOC navigation | Existing collapsible outline | Existing Analysis panel outline + jump | Present |
| In-document search | Existing PDFFindController with count/prev/next | **Added** toolbar search panel (Ctrl/Cmd+F), count, next/prev, result list with page+snippet, jump to page; text cached per page | Present |
| Thumbnails | Not implemented (read-only preview) | **Added** lazy rendered page thumbnail panel with jump + `aria-current` | Partial (annotating reader has; preview intentionally light) |
| Text selection + persistent highlights | Read-only selection | Existing highlight annotations with labels/comments | Present |
| Area selection/screenshot | N/A read-only | Existing mouse/touch area capture + PNG crop | Present |
| Notes/comments | N/A | Existing annotation comments, paper comments, chat tab | Present (annotation notes via comment thread; no separate PDF sticky-note object) |
| Annotation label reassignment/delete | N/A | Existing | Present |
| Annotation geometry move/resize | N/A | Not implemented | Missing |
| Stamp/ink/shape tools | N/A | Not implemented | Missing |
| Metadata display | Title/author/header/conference + page count in toolbar | Paper header metadata + page count/labels + Download PDF | Present |
| Download | Same-origin proxy/file URL available; Download link added on library header | **Added** "Download PDF" link to canonical PDF route | Present |
| Keyboard shortcuts | `+`/`-`/`F` new `0` | **Added** global `+`/`-`/`F`/`0`/Ctrl/Cmd+F/Escape, existing j/k/1-4 workspace/tab shortcuts | Present |
| Reading position persistence | Browser reload preserves current page via PDF.js/queue? no explicit local persistence | **Added** localStorage last page per paper keyed `rf-pdf-page:<paperId>`; URL citation `?page=` takes precedence; persisted on page changes/scroll tracking | Present |
| Split view (abstract/analysis/comments/chat) | Preview side panel | Four-tab sticky sidebar (analysis/annotations/comments/chat) | Present |
| Responsive behavior | Existing mobile fit-width/zoom | Existing responsive stack + toolbar wraps | Present (Chromium viewports validated via milestone-3 matrix; dedicated reader mobile checks in completion test desktop only) |
| Accessibility | Toolbar labels/roles; axe route scans | Toolbar labels, aria-current, keyboard, thumbnails alt text; reader not in axe route list | Partial (automated axe scan of paper route not added; keyboard/shortcuts manually tested) |
| Citation/Journey/report integration | Paper preview/save flow | Existing comments, labels, reading state, citations jump, retrieval evidence, reports/findings/tasks links | Present |
| Original Paper Review parity | Source unavailable | Source unavailable | Unverified/Blocked |

## 3. Implementation details

- Shared `lib/pdf-viewer.ts`: added `FIT_PAGE = "page-fit"` and `fitViewerToPage`; existing zoom/fit width/crop helpers retained.
- `components/pdf-controls.tsx`: optional `onFitPage` rail button (preview + annotator).
- `components/pdf-reader.tsx` (preview): added fit-page control and `0` shortcut; existing outline/search/page jump/dynamic client boundary retained.
- `components/pdf-annotator.tsx`:
  - `StablePdfHighlighter.zoomToFitPage`; existing manual-zoom/refit/StrictMode/selection/area behavior unchanged.
  - `ReaderDocument` bridge captures the loaded PDFDocument; page count and page labels loaded; text extraction per page cached for search.
  - Added global keyboard handler (ignores typing fields), page tracking via rAF after scroll, localStorage persistence/restoration, toolbar page form/search/thumbnails toggle, search panel, lazy `PdfThumbnails` component rendering canvases sequentially with cancellation cleanup and alt text.
  - Search matches bounded at 500 with `searchTooMany` notice; result clicks jump via existing `scrollToPage` retry logic.
- `components/paper-workspace.tsx`: passes `persistenceKey={paper.id}` and `initialPage={initialPage}` to `PdfAnnotator`; added "Download PDF" link to the canonical `pdfUrl` route; all existing tabs/timers/deep links unchanged.
- `app/api/papers/[paperId]/proxy-pdf/route.ts`: catches `SafeFetchError` and returns a generic 502 without exposing source URL; production destination policy unchanged (HTTPS, public addresses, ports 80/443, response size cap, content-type check).

## 4. Test harness remediation (no security weakening)

Previously `preview-pdf.spec.ts` and `pdf-zoom.spec.ts` served PDF fixtures from plain HTTP `127.0.0.1`, which the production `proxy-pdf` route correctly rejects (blocked-address/disallowed-scheme). This milestone:

- Keeps production policy intact and adds an E2E assertion `the production PDF proxy still rejects an insecure local destination`: a paper pointing at `http://127.0.0.1:9/private.pdf` returns HTTP 502 and body does not reveal the URL.
- Serves fixture bytes to the browser in reader UI specs through explicit test-only Playwright interception of the authenticated same-origin `/api/papers/:id/(proxy-pdf|file)` routes for that page only. No server env flag or production exception exists.
- Fixed `pdf-zoom.spec.ts` fixture setup to include the canonical `libraryResource` row required for the annotating workspace route.
- New `tests/pdf-reader-completion.spec.ts` uses the same isolated fixture transport and verifies real annotating reader interactions.

## 5. Browser test results

- `tests/preview-pdf.spec.ts`: **4 passed** — mobile-width preview renders all 6 pages/canvas for page 1 and page 6, no iframe, zoom+fit width, unreachable snapshot fallback to live copy, insecure local PDF rejected 502.
- `tests/pdf-zoom.spec.ts`: **2 passed** — zoom in survives debounce/resize, zoom out holds, fit width restores pane-fit behavior.
- `tests/pdf-reader-completion.spec.ts`: **1 passed** — annotating reader present (area tool), Download PDF link href, search P3X/P4X jumps to pages 3/4 with count, thumbnails panel renders thumbnail image and navigates to page 2, manual page jump to 5, Fit page fits page inside pane, reload restores page 5 from localStorage.
- Existing `tests/auth.spec.ts` (2/2) and milestone/website suites remain passing; no regression observed in reader routes.
- Earlier reader unit tests (`lib/pdf-viewer.test.ts` 7/7, `pdf-outline.test.ts`) pass.

## 6. Known limitations

1. Original Paper Review source unavailable; historical feature parity cannot be proven.
2. Annotating reader still lacks annotation geometry move/resize, note/stamp/ink/shape annotation tools, and PDF-level thumbnail navigation inside the preview (annotating reader thumbnails added; preview kept lightweight).
3. Notes are represented by annotation/comment threads; there is no separate PDF sticky-note object/model (avoided duplicate annotation model).
4. Large PDF memory/perf, scanned/image-only PDF OCR (Document Intelligence owns OCR/extraction), mixed-language/complex-table PDFs and physical mobile WebKit/Safari were not exhaustively benchmarked/validated in this pass. PDF.js remains client-only; Document Intelligence separation unchanged.
5. LocalStorage reading position is per-browser, not synced across devices; canonical reading-state chips remain server-side.
6. Existing `contributions.spec.ts` and other historical specs that create local HTTP PDF fixtures may still use old fixture assumptions; they were not part of this pass and are documented for the integration suite.
7. Automated axe-core scan was run on 19 app routes + 4 RTL routes; the paper reader route with a loaded PDF was not included in that automated scan (toolbar labels/accessibility tested via Playwright roles/keyboard, not full axe).
