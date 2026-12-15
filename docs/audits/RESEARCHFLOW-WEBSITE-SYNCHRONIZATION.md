# ResearchFlow — Website Node Synchronization, Version History and Comparison

**Date:** 2026-12-15
**Scope:** canonical website refresh semantics, change detection, immutable snapshots, concurrency, artifacts integrity, UI and tests.

## 1. Operations are distinct

| Operation | Trigger | Effect |
|---|---|---|
| Browser **Reload view** | Reload icon / `browser-reload` | Re-fetches the currently displayed snapshot detail from ResearchFlow; no external request, no new snapshot version. |
| **Refresh snapshot** | "Refresh snapshot" button / `POST /api/w/:ws/websites/:id/refresh` | Fetches the canonical URL through SSRF-safe retrieval (with user's scoped session header if configured and JS rendering if enabled), compares to the previous readable snapshot, appends a new immutable snapshot version and updates the current pointer or records a failed attempt. |
| **Open source** | Link | Opens the live source URL in a new browser tab; no ResearchFlow state change. |

## 2. Data model (additive)

Migration `20261215134541_website_sync_versioning`:
- `WebsiteChangeStatus { INITIAL, UNCHANGED, METADATA_ONLY, CONTENT_CHANGED, UNAVAILABLE, ACCESS_RESTRICTED, EXTRACTION_FAILED }`.
- `WebsiteResource`: `lastChangeStatus`, `lastCheckedAt`, `lastRefreshError`, `refreshLeaseUntil`.
- `WebsiteSnapshot`: `changeStatus`, `comparedToVersion`, `etag`, `lastModified`.
- `ReadingReport.subjectSnapshotId` (nullable, immutable reference from WEBSITE report to exact snapshot).

Migration `20261215135000_website_snapshot_access_status`:
- `WebsiteSnapshot.accessStatus` with backfill from `WebsiteResource`.

`WebsiteSnapshot` rows remain immutable: no update API exists; refresh only inserts a new version. `WebsiteAnnotation.snapshotId` already existed; annotations are created against the currently selected snapshot and displayed with their snapshot version. `WebsiteReadingState` remains per-user and progress persistence is restricted to the current snapshot (historical viewing does not overwrite current position).

## 3. Change detection

- Request uses conditional headers `If-None-Match` / `If-Modified-Since` from the previous readable snapshot.
- `304 Not Modified` is converted by the service into a new snapshot version marked `UNCHANGED` copying previous content/metadata; `safeFetchUrl` was fixed to return 304 with a null body/headers (Fetch spec forbids body for 304) — unit test added.
- `200` responses are always compared by normalized extracted text (`\s+` collapsed) and metadata, not by headers alone:
  - content differs → `CONTENT_CHANGED`
  - content same, title/description/author/publishedAt/language/siteName differs → `METADATA_ONLY`
  - content and metadata same → `UNCHANGED`
  - previous had no readable snapshot and new is readable → `INITIAL` (new resource) or `CONTENT_CHANGED` (recovered refresh)
- Failures are classified honestly and never as unchanged: 401/402/403 → `ACCESS_RESTRICTED`; extraction-type errors (`no_readable_text`, `unsupported_content_type`, `pdf_belongs_to_document_reader`, `compressed_body_rejected`) → `EXTRACTION_FAILED`; other HTTP/network/timeout → `UNAVAILABLE`.
- New `browser_render_failed` error when JS rendering is required and unavailable; failure snapshot recorded.
- When optional isolated browser rendering is active (`WEBSITE_BROWSER_RENDERING=auto|require`), the top-level document request still receives the previous snapshot's `If-None-Match` / `If-Modified-Since` headers, a 304 is returned as an `UNCHANGED` version without launching a second fetch, and the captured response's ETag/Last-Modified plus X-Frame-Options/CSP `frame-ancestors` embed-blocked signal are preserved. `website-sync.spec.ts` and the product website test were re-run with `WEBSITE_BROWSER_RENDERING=require` and passed (verifying conditional 304 and embed-blocked note in the browser-rendered path).

## 4. Refresh lifecycle and integrity

1. Acquire DB lease: atomic `updateMany` on `WebsiteResource` when `refreshLeaseUntil IS NULL OR < now`; set lease now+60s. A concurrent request gets HTTP 409 `{code:"REFRESH_IN_PROGRESS"}`. Lease released in `finally` (matching lease value).
2. Load previous latest readable snapshot and latest snapshot version; new version = max + 1.
3. Resolve user's scoped website access session header (if any), fetch snapshot with signal/conditional headers.
4. Classify change; always insert new immutable snapshot version with changeStatus/comparedToVersion/etag/lastModified/accessStatus.
5. If readable: update canonical resource metadata/currentVersion=newVersion/lastFetchedAt/lastCheckedAt/lastChangeStatus/lastRefreshError=null/extractionStatus/accessStatus in one transaction.
6. If failed/unreadable: **preserve** `currentVersion`, readable snapshot, metadata and extraction status; record failed snapshot in history and set `lastChangeStatus`, `lastRefreshError`, `lastCheckedAt`, `accessStatus` (latest branch outcome) without replacing the readable snapshot. UI shows warning with preserved readable version.
7. Audit event `WEBSITE_REFRESHED` with version/previousVersion/changeStatus/extractionStatus/accessStatus/outcome/errorCode; operational log event `WEBSITE_SNAPSHOT_FETCHED` or `WEBSITE_FETCH_FAILED`.

## 5. Version history and comparison

- Detail API supports `?snapshotId=` selection; server page supports the same; UI shows current vs historical badge, "Return to current snapshot", and history list newest-first with version, timestamp, change status, compared-to version, extraction status/HTTP/error, hash prefix, current/viewing badges, view button.
- `GET /api/w/:ws/websites/:id/compare?from=<version>&to=<version>`:
  - validates workspace and that both snapshots belong to the website;
  - metadata diff (`title`, `description`, `author`, `publishedAt` date-normalized, `language`, `siteName`);
  - bounded paragraph LCS diff (max 800 paragraphs per side, truncated flag; segments added/removed/unchanged; stats);
  - if either snapshot is not READY / has no text, returns `textComparable:false`, `contentSame:null`, `unavailableReason` (`from_snapshot_unavailable`, `to_snapshot_unavailable`, `text_unavailable`) rather than claiming identical.
- UI comparison panel lets user choose from/to versions, renders metadata before/after, added/removed/unchanged segments (color + text labels, accessible line-through for removed), stats and honest unavailable message.
- Existing reports remain bound: WEBSITE report creation auto-binds `subjectSnapshotId` to the current readable snapshot if not supplied (or validates a supplied snapshot belongs to website/workspace). Refresh never edits report rows. Website detail returns reports with snapshot version labels. Annotation rows keep snapshotId and show snapshot version.

## 6. Tests executed

`apps/web/tests/website-sync.spec.ts` (real browser, local fixture server) — **passed**:
1. add canonical article; annotate; create WEBSITE report → `subjectSnapshotId` equals v1 snapshot.
2. source content changed → refresh creates v2 `CONTENT_CHANGED` with `comparedToVersion:1`, both snapshots present.
3. old annotation/report still reference v1; view v1 shows historical content and no v2 text; return to current restores v2.
4. compare JSON and UI show added/removed paragraphs.
5. report still points to v1 after refresh.
6. metadata-only title change → v3 `METADATA_ONLY`, content same, metadata diff includes title.
7. unchanged refresh → conditional request 304 (`httpStatus:304`), v4 `UNCHANGED`, comparedToVersion 3.
8. source 503 → v5 failed attempt recorded, `lastChangeStatus:UNAVAILABLE`, currentVersion stays 4, readable v4 content still displayed, last-refresh warning visible.
9. recovery → v6 `UNCHANGED`, failed v5 remains in history; compare v4→v5 reports `textComparable:false`, `contentSame:null`, `to_snapshot_unavailable`.
10. concurrent refresh: first 200, second 409 `REFRESH_IN_PROGRESS`.
11. workspace isolation: cross-workspace read/refresh/compare all 404.

Also:
- `lib/websites/diff.test.ts` (7): change classification, metadata normalization, bounded LCS diff, 800-paragraph truncation, empty input, 304 handling.
- `lib/safe-fetch-url.test.ts`: 304 response with maxResponseBytes returns headers/null body.
- Existing `tests/product-milestone.spec.ts` website workflow remains passing (canonical reuse, embed-blocked note, 404 failure state, annotation persistence, progress, link navigation, Journey node).

## 7. Limitations

- Refresh is manual only. A scheduled automatic refresh was not added; the intended design currently treats site refresh as an explicit researcher action respecting site rate/terms; any future scheduler should use the durable `BackgroundTask` mechanism and per-site rate policies.
- One refresh requests only the canonical page URL, not linked subpages or subresources (unless JS rendering is enabled for extraction); no crawling.
- Paragraph diff is a bounded LCS summary, not a semantic HTML/DOM diff; large pages truncate at 800 paragraphs.
- Reading progress is stored per user for current snapshot; historical snapshots show text but do not store separate per-version positions.
- Existing reports created before migration have `subjectSnapshotId = null` (shown as snapshot reference unavailable) and are not rewritten.
- Source-site robots.txt/Terms are not automatically evaluated by the fetch path; the user triggers manual refreshes of canonical pages they are authorized to read.
