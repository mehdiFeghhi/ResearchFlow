# ResearchFlow — Website Research Nodes and Integrated Research Browser

**Date:** 2026-12-15
**Branch:** `feat/platform-product-milestone`
**Implementation commit:** `b049c450e5439205b6ab3eda92a510956ee4b977`
**Status:** canonical website resources, snapshot reader/browser, annotations, reading progress, failure states and Journey integration implemented and real-browser tested. Authenticated/JavaScript page browsing and Agent website tools are not implemented and are documented limitations.

## 1. Executive summary

ResearchFlow now treats websites as canonical Workspace research resources rather than PDFs or duplicate paper rows. A WebsiteResource stores URL identity once per Workspace; immutable WebsiteSnapshots store bounded extracted metadata/text; annotations and reading progress are user-owned; and `WEBSITE` is a first-class Journey node type with per-node report support. The browser UI provides a same-window reading environment with address bar, tabs, back/forward, snapshot refresh, extracted content, links, annotations, reading progress and honest failure/embed-blocked states.

## 2. Initial architecture findings and design decisions

- The repository had URL/arXiv PDF ingest, a centralized SSRF-safe outbound fetch layer (`safeFetchUrl`), M10 external search/fetch tooling (`lib/external-research`) and non-executing HTML-to-text extraction. No public Website resource, browser UI, website annotations or WEBSITE Journey node existed.
- `LibraryResource` is paper-only by DB CHECK and `Document`/`AgentEvidence` are paper/PDF-specific; they were not overloaded. A separate canonical `WebsiteResource` domain avoids damaging those invariants while still deduplicating by `(workspaceId, normalizedUrl)`.
- ResearchFlow serves its own CSP (`frame-ancestors 'none'`, `frame-src` self). Direct third-party iframes cannot be relied on and many sites block embedding. The integrated reader therefore renders a stored, sanitized text snapshot in a browser-like shell, explicitly detects `X-Frame-Options`/CSP `frame-ancestors` from the fetch response, and tells the user when embedding is blocked instead of showing an empty iframe.
- No browser-automation runtime or authenticated browser-session product exists in this deployment. The milestone deliberately does not bypass paywalls/logins, execute third-party JavaScript, or copy browser cookies.

## 3. Canonical data model

Additive migration `20261215112030_product_milestone_platform_providers_websites`:

- `WebsiteResource`: id, workspaceId FK, url, normalizedUrl (unique per Workspace), title, domain, resourceType (`ARTICLE/DOCUMENTATION/REPOSITORY/BLOG/PORTAL/DYNAMIC_APP/OTHER`), description, author, publishedAt, language, siteName, currentVersion, extractionStatus (`READY/FAILED`), accessStatus (`PUBLIC/EMBED_BLOCKED/ACCESS_RESTRICTED/UNAVAILABLE`), lastFetchedAt, creator snapshot, timestamps.
- `WebsiteSnapshot`: immutable version per website, requested/final URL, HTTP status/content type, extracted metadata, bounded textContent, contentHash, byteLength, truncated, extractor/version, links JSON, embedBlocked, extractionStatus, errorCode, fetchedAt.
- `WebsiteAnnotation`: workspaceId, websiteId, snapshotId, userId/userNameSnapshot, quote, note, position JSON, visibility (`PERSONAL` default, `WORKSPACE`), timestamps. Personal annotations are visible only to their author; only the owner can delete.
- `WebsiteReadingState`: unique `(websiteId, userId)`, progress 0..1, scrollOffset, lastSnapshotId, updatedAt. Per-user and separate from shared resource/snapshots.
- `JourneyEntityType.WEBSITE`: wired through core Journey types, node-report templates, web Journey target loader (bounded/authorized), candidates, node add authorization, Inspector type/route, Journey UI glyphs/region ordering/model labels and `journeyEntityType.WEBSITE` translations in all six locales.
- Website resource identity is Workspace-scoped; multiple researchers in the Workspace reference the same resource via paths/nodes, reports and annotations rather than duplicating it.

## 4. Fetch, SSRF and extraction security

- `normalizeWebsiteUrl` (core) accepts only http/https, rejects credentials, upgrades public http to https, strips hash/tracking params, sorts query params, normalizes trailing slashes; loopback http is allowed only for local development.
- `fetchWebsiteSnapshot` uses `safeFetchUrl` (DNS/IP blocklists for non-global ranges, connection pinning, per-hop redirect validation, redirect limit 5, no credentialed URLs). Public fetches require HTTPS; only exact loopback local endpoints can opt into private-network allowance.
- Bounds: 1.5 MB response cap, 20s header/25s total timeout, 160k text cap, `Accept-Encoding: identity` (compressed bodies rejected), content-type allowlist HTML/XHTML/text, max 80 extracted links, no JavaScript execution, no arbitrary subresource fetching.
- Metadata extraction is bounded regex/linear scanning over decoded HTML: title/og title, description, author, published date (validated 1900..now+1d), language, site name, canonical URL, links resolved against the requested URL and limited to http/https. PDFs are rejected with a message directing users to the Library/Document Reader, avoiding a second PDF pipeline.
- Responses 401/402/403 map to `ACCESS_RESTRICTED`; other non-2xx/fetch/extraction failures become FAILED snapshots with explicit error codes (`http_404`, `unsupported_content_type`, `timeout`, `blocked-address`, etc.). No fabricated fallback content.
- Annotations/progress routes re-resolve Workspace context and verify the website, snapshot and annotation belong to that Workspace; owner-only delete; archived Workspaces are read-only.

## 5. API and UI

| Surface | Behaviour |
|---|---|
| `GET/POST /api/w/:ws/websites` | List/filter; add URL, reuse existing canonical row on normalized URL match, else fetch snapshot + create resource |
| `GET/PATCH /api/w/:ws/websites/:id` | Detail with latest snapshot, snapshot history, visible annotations, viewer reading state; update resource type |
| `POST /api/w/:ws/websites/:id/refresh` | Fetch new immutable snapshot version and update resource metadata/status |
| `GET/POST /api/w/:ws/websites/:id/annotations` | List visible annotations; create quote/note with visibility + ownership |
| `DELETE .../annotations/:annotationId` | Owner-only delete |
| `PUT .../progress` | Upsert user reading progress and scroll offset |
| `/w/:ws/websites` | Add form + searchable canonical website library |
| `/w/:ws/websites/:id` | WebsiteBrowser: address bar, tab strip of Workspace websites, Back/Forward/Reload snapshot, Open source, progress bar/restore, extracted reading view, failure/embed notice, annotation composer/list/delete, source metadata, links navigation |

- Reading view supports text selection to prefill a quote, manual quote/note editing, personal vs Workspace visibility, completion progress and scroll restoration. Links on a page open through the same canonical add-or-reuse flow.
- Shell navigation adds a Workspace Websites destination; Journey report templates include WEBSITE sections; Journey target href opens the Research Browser.

## 6. Validation results

- Core unit tests (`packages/core/tests/websites.test.ts`): URL normalization/tracking cleanup/HTTPS upgrade, loopback retention, unsafe scheme/credential rejection, resource-type classification, date validation.
- Real-browser E2E (`tests/product-milestone.spec.ts`, local 127.0.0.1 site): added a canonical article, displayed reading view, saved a personal annotation, verified persistence after reload, scrolled and persisted reading progress (>0), navigated via an extracted link and back, detected an `X-Frame-Options: DENY` page as embed-blocked while still reading, handled a 404 with an honest failure state, reused the canonical resource ID on re-adding the same URL, and added the website as a WEBSITE Journey node verified through the snapshot API.
- Localization: Websites namespace and related keys complete in all six locales; live render in en/zh/fa/ar/fr/de showed correct lang/dir, no raw keys, no overflow.
- Responsive: website library/browser routes passed 9 viewports in the milestone matrix (117/117 overall new-route checks).
- Console errors: 0 in captured milestone new-route workflows.

## 7. Screenshots and evidence

- `docs/audits/screenshots/milestone-3/16-websites-library.png`
- `17-website-browser.png`
- `21-mobile-websites.png`, `21-tablet-websites.png`
- `19-locale-*-profile.png` (locale validation), `docs/audits/validation/milestone-3/localization.json`, `responsive.json`, `accessibility.json`

## 8. Limitations and next milestone boundaries

1. No JavaScript-rendered page extraction; only server HTML/text snapshots. SPA/JS-only pages may show partial/empty extraction honestly.
2. No authenticated/isolated browser sessions, paywall/login automation, cookie import, or embedded live third-party browser view. Sites requiring login cannot be read; source link is provided. Any future authenticated browser feature must use an isolated, user-controlled session design and policy review.
3. No page screenshots/OCR for websites; PDF content remains the Document Reader's responsibility.
4. Website snapshots are not yet indexed into Document Intelligence/Qdrant embeddings or retrieval; they are stored searchable source snapshots only. This avoids inserting unverified web content into paper evidence tables without provenance design.
5. No Agent website tool was added in this milestone; existing M10 external search/fetch tools remain separate, consent-gated and return untrusted data. An Agent website read tool should reuse this canonical snapshot service and untrusted-data wrapping later.
6. Extraction is heuristic metadata/text extraction, not a readability/DOM engine; content quality varies by site.
7. Canonical dedupe is per Workspace, not cross-Workspace global sharing; cross-Workspace sharing was not added because authorization semantics for global web resources were not defined.

## 9. Commits and Git state

- Implementation + tests: `b049c450e5439205b6ab3eda92a510956ee4b977` on `feat/platform-product-milestone`; documentation/evidence commit follows; final HEAD in delivery. Not merged or pushed.
