# ResearchFlow — PDF Reader Acceptance Report

**Date:** 2026-12-15
**Scope:** annotating reader, preview reader, PDF proxy security.

## Validated capabilities

- Whole-document PDF rendering through pdfjs in annotating reader and preview reader.
- Toolbar: page jump + page labels/total, in-document search with count/next/previous (Ctrl/Cmd+F), lazy thumbnails, zoom in/out, fit page, fit width, keyboard shortcuts, download/open file, reading position restoration, outline in Analysis panel.
- Annotations: highlight, area select, label/comment, moderation/authorization; comments/discussions; deep links; reading state chips (verified by `pdf-reader-completion.spec.ts`, `preview-pdf.spec.ts`, `pdf-zoom.spec.ts` and unit tests).
- Proxy security: production PDF proxy/ingest rejects cleartext/loopback destinations with 502 without leaking URL (`preview-pdf.spec.ts` explicit rejection test); E2E reader specs use explicit test-only Playwright route interception for fixture bytes, not a production policy relaxation.
- Responsive/zoom/accessibility: reader routes included in app QA; toolbar controls have accessible labels and keyboard shortcuts; `pdf-zoom.spec.ts` covers scrollbar-induced zoom behavior.
- Local PDF fixture rendering and citation navigation verified in Chromium; private PDF storage workflow requires S3/MinIO credentials and remains environment-gated.

## Limitations

- Original Paper Review source unavailable; full historical capability parity cannot be claimed.
- Missing advanced annotation editing: geometry move/resize and stamp/ink/shape tools.
- Large-document performance on low-end hardware not benchmarked; no physical touch-device/WebKit verification.
