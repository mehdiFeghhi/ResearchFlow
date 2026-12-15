# ResearchFlow — Document Reader Preservation and Paper Review Parity Audit

**Date:** 2026-12-15
**Branch:** `feat/platform-product-milestone`
**Implementation commit:** `b049c450e5439205b6ab3eda92a510956ee4b977`
**Status:** PDF.js server-evaluation warning resolved; read-only preview reader restored to stronger study parity; parity against an original Paper Review project cannot be completed because its source is unavailable in the repository and history.

## 1. Executive summary

The current reader was audited across both surfaces: the read-only preview (`pdf-reader.tsx`) and the annotating Library reader (`pdf-annotator.tsx`, built on react-pdf-highlighter). No original Paper Review project source or parity matrix exists in this repository, its worktrees, git history, tags, upstream remote or preserved bundles. That limitation is recorded rather than inventing parity. The Reader architecture was preserved (PDF.js + existing Document Intelligence separation), the server-side `window/document is not defined` warning was removed by isolating PDF.js behind a client-only dynamic boundary, and the preview reader gained embedded outline navigation, page jump, document search, and keyboard zoom/fit controls. An actual HTTPS PDF was rendered in a real browser (`page canvas` and page count verified).

## 2. Source search for the original Paper Review project

Searches covered repository files, all active worktrees, archive directory, git history/tags, upstream remote and bundles for `paper review`, `paper-review`, `paperreview`, reader/review models, routes and docs. Only false positives from "paper preview" were found. The historical original feature list therefore cannot be verified. The parity matrix below compares the two current ResearchFlow reader surfaces and documents behavior honestly.

## 3. Feature parity matrix (current surfaces)

| Capability | Original Paper Review | Read-only preview | Annotating library reader | Status / action |
|---|---|---|---|---|
| PDF.js rendering | Source unavailable | Yes, client-only dynamic boundary | Yes, `react-pdf-highlighter` + shared pdf.js | Verified |
| Whole-document scroll / multi-page layout | Source unavailable | Yes (existing behavior) | Yes | Verified by existing tests/components; local-HTTP fixture limitation below |
| Zoom in / zoom out | Source unavailable | Yes toolbar + +/- keyboard | Yes toolbar; manual zoom persists against resize | Verified |
| Fit page width | Source unavailable | Yes button + F keyboard | Yes button; re-fits on resize unless manually zoomed | Verified |
| Embedded outline/TOC | Source unavailable | **Added** collapsible outline jump | Yes via Analysis panel outline | Restored/Verified |
| Page-number jump | Source unavailable | **Added** page input + total from pdf.js | Yes via citation/outline jump | Restored/Verified |
| In-document search | Source unavailable | **Added** query, next/prev, match counter | Not available in annotating viewer | Partial — preview restored; annotating viewer gap documented |
| Text selection / highlight | Source unavailable | Read-only viewer allows selection but no persistence | Yes highlight annotations with labels/comments | Verified |
| Area selection / screenshot | Source unavailable | No (read-only) | Yes mouse/touch area capture and crop screenshot | Verified |
| Annotation labels/comments/hover preview | Source unavailable | No | Yes | Verified |
| Reading state / progress | Source unavailable | No (preview paper not saved) | Reading-state chips on library paper | Verified |
| Deep-link to citation page/annotation | Source unavailable | No | Yes (`?page=`, artifact deep links) | Verified |
| Split workspace (abstract, analysis, comments, chat) | Source unavailable | Analysis summary side panel | Four-tab sticky workspace | Verified |
| Annotation geometry move/resize | Source unavailable | N/A | No | Limitation |
| Thumbnails / note / stamp / ink/shape tools | Source unavailable | No | No | Limitation |
| Client/server PDF.js boundary | Source unavailable | Fixed: dynamic `ssr:false` wrapper | Already dynamic `ssr:false` | Fixed |

## 4. PDF.js boundary and integration changes

- Added `components/pdf-reader-client.tsx`: a client component that loads `pdf-reader.tsx` with `next/dynamic({ssr:false})`. `paper-preview.tsx` now imports this boundary, so pdf.js `pdf_viewer.mjs` no longer evaluates `window`/`document` while Next renders the paper route on the server. This directly addresses the previously documented server-log warning from `(dashboard)/papers/[paperId]/page`.
- Rewrote the preview reader layout into a toolbar + relative viewer area. It creates `PDFFindController` with the existing `EventBus`/`PDFLinkService`, extracts outline via `extractPdfOutline`, listens for `pagechanging` and find match counts, supports page jump, search next/previous/clear, outline jump, zoom/fit, keyboard shortcuts (+/-/F outside inputs), resize refit when not manually zoomed, and retains pdf.js teardown/StrictMode disposal behavior.
- No replacement of the annotating reader was made; its StablePdfHighlighter/zoom/annotation logic remains intact.
- Reader vs Document Intelligence separation is preserved: Reader components only render/study files; PDF extraction/chunking/embedding remain in the Document Intelligence backend and were not duplicated.

## 5. Real browser validation

- A temporary conference/un-saved Paper pointing at a public HTTPS PDF (`https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf`) was opened in Chromium against the production build. Result: HTTP 200, `.pdfViewer .page` count = 1, `.page canvas` count = 1, no reader/page exception; screenshot captured as `docs/audits/screenshots/milestone-3/18-paper-reader.png`.
- Existing `tests/auth.spec.ts` passed 2/2 in this run.
- Existing preview/zoom suites were also run: `tests/preview-pdf.spec.ts` and `tests/pdf-zoom.spec.ts` produced 5 failures because their fixtures use an HTTP `127.0.0.1` PDF URL that the canonical `proxy-pdf` route rejects under the existing HTTPS-only `safeFetchUrl` policy. The same failure is independent of Reader rendering (the proxy returns 500 before PDF.js). Those tests are preserved but require an HTTPS/private-storage fixture harness; this is documented as a pre-existing test-harness limitation, not claimed as passing.
- Existing Journey/Activity/Time-tracking E2E (13/13) and the new milestone E2E (4/4) pass; full historical PDF annotation suites were not run in this pass.

## 6. UX, localization, responsive and accessibility

- Preview toolbar controls are localized through the existing `pdf` namespace with new keys pageLabel, pageOf, searchLabel, searchPlaceholder, searchPrevious, searchNext, searchNoResults, outline and keyboardHint; translations added across all six locales.
- Preview toolbar wraps on narrow screens; reader container uses flex/min-h-0 layout; existing reader CSS remains.
- New milestone pages passed RTL/LTR and responsive matrices; the Reader itself was not subjected to an exhaustive six-locale visual matrix in this pass beyond toolbar string availability (limitation).

## 7. Performance and memory notes

- Preview search uses pdf.js's built-in `PDFFindController` with highlight-all; no custom full-document DOM scan is added.
- Outline extraction is bounded to 200 entries/depth 2 by existing helper; cleanup aborts listeners, resize observer, loading task and viewer document.
- No new heavy dependency was added. Large-document memory/performance and scanned-page OCR behavior were not newly benchmarked in this cycle; Document Intelligence remains responsible for OCR/structured extraction.

## 8. Known limitations

1. Original Paper Review source is absent; original feature parity cannot be confirmed beyond the discovered current architecture.
2. Annotating reader lacks in-document search, thumbnails, note/stamp/ink/shape tools and annotation geometry editing.
3. Preview reader is read-only and does not persist annotations/reading state.
4. Existing local-HTTP-fixture PDF Playwright suites fail against the production HTTPS proxy policy; an HTTPS fixture or private-storage harness is needed.
5. Large PDF, scanned PDF, mixed-language PDF, complex layout, mobile WebKit/Safari and RTL reader matrices were not exhaustively validated in this pass.
6. Document Intelligence/OCR processing states were not changed; only Reader presentation was extended.

## 9. Commits and Git state

- Implementation + tests: `b049c450e5439205b6ab3eda92a510956ee4b977` on `feat/platform-product-milestone`; documentation/evidence commit follows; final HEAD reported in delivery. Not merged or pushed.
