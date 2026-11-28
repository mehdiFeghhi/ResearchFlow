# P3-T07 — Implementation Report

**Status:** `COMPLETE WITH DOCUMENTED LIMITATIONS` (2026-11-28). All authoritative T07 acceptance criteria were verified; limitations are listed in §11. The Stage 4 plan is retained verbatim in §1.
**Date:** 2026-11-28
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093` (unchanged; no commit, push, reset, clean, stash or branch switch)

**Authority:** `P3-ROADMAP.md` §2 P3-T07 (authoritative scope); `P3-PRODUCT-DECISIONS.md` §8 (Decisions A–D authorize T06 completion and T07); `P3-T07-READINESS-REPORT.md` §§0, 4–7 and `P3-T07-BLOCKER-RESOLUTION-REPORT.md` (findings used as input). T06 is `COMPLETE WITH DOCUMENTED LIMITATIONS`; T07 is `COMPLETE WITH DOCUMENTED LIMITATIONS` after verification (§13). The historical readiness verdict in `P3-T07-READINESS-REPORT.md` §§1–10 is preserved as context.

---

## 1. Implementation plan (Stage 4)

### 1.1 Existing components / infrastructure to reuse

- **T06 API** `GET /api/w/[workspaceId]/contributions` (query module `apps/web/lib/contributions.ts`) — unchanged; the only contribution data source.
- **T05 share API** `POST /api/w/[workspaceId]/papers/[paperId]/annotations/[annotationId]/share` — unchanged; author-only, idempotent, one-way, archived-workspace 403.
- **Visibility model:** `AnnotationView.visibility` already serialized (`lib/annotation-view.ts`, `lib/annotation-types.ts`); central predicates stay server-side. Paper-level comments are `WORKSPACE` (`comment-panel.tsx` `PAPER_LEVEL_VISIBILITY`); annotation-thread comments inherit the annotation.
- **UI primitives:** `Avatar`, `TimeStamp`, `CommentRow`, `RowMenu`, `LabelChip`, `ConfirmDialog`, `toast`, `ViewModeToggle`, `FilterDropdown`; `annotation-sidebar`'s collapsed-thread logic and author filter; `paper-workspace`'s `selectedAnnotationId` and `registerScrollTo`; `pdf-annotator`'s existing selection-scroll effect (no annotator change).
- **Topics API** `GET /api/w/[workspaceId]/topics` (active topics, `{ topics }` with id/name) for topic-filter labels.
- **Routing/tenancy:** dashboard layout resolves workspace context; client fetch passes the authoritative route `workspaceId`.

### 1.2 Files expected to change

**New:** `lib/contribution-ui.ts` (+ unit test), `components/visibility-badge.tsx`, `components/share-annotation-button.tsx` (+ component tests), `components/contribution-panel.tsx` (+ component test), `app/(dashboard)/contributions/page.tsx`, Playwright `tests/contributions.spec.ts`, this report.

**Modified:** `components/annotation-sidebar.tsx` (badge, author-only share control, comment anchors/expand-focus), `components/comment-panel.tsx` (badge, comment anchors/focus), `components/comment-row.tsx` (optional id/visibility + focus target), `components/paper-workspace.tsx` (initial selection, unavailable notice), `app/(dashboard)/papers/[paperId]/page.tsx` (searchParams validation, preview-branch notice), `components/app-shell.tsx` (nav item), `messages/en.json` + `messages/zh.json` (symmetric keys), `P3-ROADMAP.md` (status only after verification).

### 1.3 Contribution panel / page structure

Server page (`/contributions`) resolves workspace context (same pattern as dashboard layout) and renders a client `ContributionPanel` with `workspaceId` and `currentUserId`. The panel owns filter state, fetches the T06 API, and renders one card per item: type label, visibility badge, author, paper title, topic chips, reply count, created time, and a link using the API `deepLink`. No Notes/Findings/Reading Reports/graph/Activity-derived rows are added.

### 1.4 Visibility badges

A small `VisibilityBadge` component renders `PERSONAL` vs `WORKSPACE` with distinct icon/text/color and an `aria-label`, reusing `VisibilityValue`. Used in annotation cards, comment rows (thread-inherited visibility), and contribution cards. No email/role/snapshot data.

### 1.5 Author-only share control

`ShareAnnotationButton` is rendered only when `annotation.visibility === "PERSONAL" && annotation.author.id === currentUserId` and the workspace is active (server-provided flag). It POSTs `{}` to the T05 route, shows loading/success/failure feedback via `toast` + inline `role="status"`/`role="alert"`, calls back on success to flip local visibility to `WORKSPACE`, and exposes **no** unshare control. Non-authors, already-shared rows and archived workspaces get no actionable control; the server remains authoritative (404/403).

### 1.6 Filters

Four `<select>` filters (paper, topic, contributor, type) plus "All". Values are passed to the API unchanged (`paperId`, `topicId`, `memberId`, `type`) and combined into one fetch. Contributor options are derived from distinct `author.id`/`author.name` of **currently loaded contribution items** (Decision D: no `/members`, no emails/roles/invitations). Paper options derive from loaded items; topic options from the active topics API. Changing any filter resets pagination and invalidates in-flight requests (request id guard) so stale responses cannot overwrite newer results.

### 1.7 Pagination

Append `nextCursor` verbatim; do not assume `total` or `hasMore`. `items.length === 0` is the empty state; `nextCursor !== null` drives "Load more". Accumulate pages by `artifactType:id` to prevent duplicates; preserve filters and cursor in one state object; drop responses from superseded requests.

### 1.8 Deep-link handling

Paper page accepts `searchParams` (`workspaceId`, `artifact`, `artifactId`). It ignores a mismatched `workspaceId`, validates `artifact ∈ {annotation, comment}` and non-empty id, and passes an `initialSelection` to `PaperWorkspace`. Annotations: after the authorized annotation fetch resolves, set `selectedAnnotationId`, switch to the annotations tab and let the existing annotator effect scroll. Comments: paper-level roots are focused after tabs load; annotation-thread roots select the owning annotation, expand the collapsed thread (beyond two comments) and focus the row via a `data-comment-id` anchor. Missing/deleted/hidden/wrong-paper/wrong-workspace/invalid values all produce one identical neutral translated notice (inline `role="alert"`), also on the `PaperPreview` branch — no existence oracle, no `notFound()` for artifacts.

### 1.9 Loading / empty / error states

Skeleton (`role="status"`) while the first page loads; translated empty state; `role="alert"` error banner with a Retry action; a separate "loading more" state on the pagination button; share feedback states; neutral unavailable-artifact notice.

### 1.10 Localization

Add symmetric `nav.contributions`, `contributions.*`, `visibility.*`, `share.*`, `deepLink.*` and a view-mode-as-lens explanatory key to **both** `messages/en.json` and `messages/zh.json` in the same order with identical ICU placeholders. `app/messages.test.ts` enforces parity. No unrelated translation edits.

### 1.11 Test strategy

- **Unit/component (Vitest + React Testing Library where available):** badge rendering (both values, no sensitive data), share control author-only + non-author absence + success/failure flows, list rendering with all fields, each filter independently + combined, contributor selection from visible authors, cursor pagination with duplicate prevention and stale-response guard, loading/empty/error states.
- **E2E (Playwright, seeded fixtures):** author creates PERSONAL (seeded directly via Prisma — no production visibility switch) → teammate cannot see → author shares → teammate sees; contribution filters by member/topic; deep-link annotation selection and comment focus/expansion; inaccessible/deleted artifact neutral notice; moderation controls hidden for personal.
- **Guards/regression:** `messages.test.ts` parity, static visibility guard, `pnpm -r lint`, full suite, production build, `git diff --check`.

---

## 2. Scope implemented

Implemented exactly the authoritative `P3-ROADMAP.md` §2 T07 scope: personal/workspace visibility badges on annotations and comments; author-only one-way share control for `PERSONAL` annotations; a contribution history page over `GET /api/w/[workspaceId]/contributions` with paper/topic/contributor/type filters, cursor pagination and deep links; loading/empty/error/pagination-loading/share-feedback/unavailable-artifact states; en/zh copy; and view-mode-as-lens explanatory copy. No server contract, schema, migration, authorization rule or Activity semantics was changed.

## 3. Component and API architecture

- **Data source:** the T06 read model only (`GET /api/w/[workspaceId]/contributions`). The client never reads Prisma directly and never calls the owner/admin `/members` endpoint.
- **Pure helper layer** `apps/web/lib/contribution-ui.ts`: query construction (opaque cursor passed verbatim), page merge with `artifactType:id` de-duplication, contributor/paper option derivation, deep-link parsing, the author-only share gate and the T05 POST helper. No React and no database access.
- **Presentational layer:** `VisibilityBadge`, `ContributionCard`, `ContributionEmpty/Loading/Error`, `ShareAnnotationButton`.
- **Container:** `ContributionPanel` owns filter state, a request-id guard against stale responses, `nextCursor` pagination and topic labels from the existing `GET /api/w/[workspaceId]/topics`.
- **Page:** `app/(dashboard)/contributions/page.tsx` resolves tenancy server-side and passes only the authoritative `workspaceId`.
- **Paper workspace:** `paper-workspace.tsx` applies validated deep-link selections after the authorized annotation payload loads; `annotation-sidebar.tsx` and `comment-panel.tsx` expand/focus comment anchors via `comment-row.tsx` ids.

## 4. Files created and modified

**Created (12):** `docs/architecture/P3-T06-COMBINED-FILTER-FIX-REPORT.md`; `docs/architecture/P3-T07-IMPLEMENTATION-REPORT.md`; `apps/web/lib/contribution-ui.ts`; `apps/web/lib/contribution-ui.test.ts`; `apps/web/components/visibility-badge.tsx`; `apps/web/components/share-annotation-button.tsx`; `apps/web/components/contribution-card.tsx`; `apps/web/components/contribution-states.tsx`; `apps/web/components/contribution-panel.tsx`; `apps/web/components/contribution-ui.test.tsx`; `apps/web/app/(dashboard)/contributions/page.tsx`; `apps/web/tests/contributions.spec.ts`.

**Modified (17):** `apps/web/lib/contributions.ts` (T06 combined-filter intersection); `apps/web/lib/contributions.test.ts`; `apps/web/app/api/w/[workspaceId]/contributions/route.contributions.db.test.ts`; `apps/web/components/annotation-sidebar.tsx`; `apps/web/components/comment-panel.tsx`; `apps/web/components/comment-row.tsx`; `apps/web/components/paper-workspace.tsx`; `apps/web/components/app-shell.tsx`; `apps/web/components/view-mode-toggle.tsx`; `apps/web/app/(dashboard)/papers/[paperId]/page.tsx`; `apps/web/messages/en.json`; `apps/web/messages/zh.json`; `docs/architecture/P3-PRODUCT-DECISIONS.md`; `docs/architecture/P3-ROADMAP.md`; `docs/architecture/P3-T06-IMPLEMENTATION-REPORT.md`; `docs/architecture/P3-T07-READINESS-REPORT.md`; `docs/architecture/P3-T07-BLOCKER-RESOLUTION-REPORT.md`.

No Prisma schema, migration, new backend route, or Activity/audit code was touched.

## 5. UI behavior

Each contribution card shows type, visibility badge, author (current name only), paper title, active topic labels, reply count, timestamp and an "Open" deep link. Annotation cards and comment rows carry the same badge; paper-level comments are shown as `WORKSPACE` (the inherited rule). The view-mode toggle now carries a short explanatory line stating it is a lens, not a permission; cookie semantics and `filterThreadsByParticipant` are unchanged.

## 6. Share-flow behavior

`ShareAnnotationButton` renders only when `visibility === PERSONAL`, `author.id === currentUserId` and the workspace is active. It POSTs the strict `{}` body to `POST /api/w/[workspaceId]/papers/[paperId]/annotations/[annotationId]/share`, shows a "Sharing…" busy label, a success status/toast and a failure alert/toast, and flips the local visibility to `WORKSPACE` on success before re-reading annotations. Non-authors, already-shared rows and archived workspaces get no actionable control; the server remains authoritative (404/403). An idempotent repeat share is accepted without a second mutation. **No unshare control exists.**

## 7. Filter and pagination behavior

Filters map 1:1 to the API (`paperId`, `topicId`, `memberId`, `type`) and are combined in one request. Contributor options come only from distinct `author.id`/`author.name` of loaded contributions (no email, role, invitation or member-directory call); paper options likewise; topic labels come from the existing topics API with id fallbacks. `nextCursor` is appended verbatim; pages are merged by `artifactType:id` so overlaps never duplicate rows; changing a filter resets items and increments a request id so an in-flight response cannot overwrite newer results. No `total` or `hasMore` is invented — the button appears iff `nextCursor !== null`.

## 8. Deep-link behavior

`/papers/{paperId}?workspaceId=…&artifact=annotation|comment&artifactId=…` is parsed server-side. A mismatched/missing `workspaceId`, unknown artifact type or empty id is ignored (paper opens normally). A valid annotation target is selected and scrolled using the existing annotator effect after the authorized payload loads. A valid comment target is focused via `data-comment-id`: paper-level roots in the comments tab; annotation-thread roots select the owning annotation, expand the thread past the two-comment collapse threshold, then focus. Missing, deleted, hidden `PERSONAL`, wrong-paper and wrong-workspace targets all produce one identical translated neutral notice, including on the preview branch — no existence oracle.

## 9. Localization

Symmetric `nav.contributions`, `viewMode.lensNote`, `visibility.*`, `share.*`, `contributions.*` and `deepLink.unavailable` keys were added to both catalogs in the same order with identical ICU placeholders. `app/messages.test.ts` passes; no unrelated translation was changed.

## 10. Security and visibility guarantees

- All contribution rows come from the visibility-filtered T06 API; the client never broadens a read.
- Badges expose only the visibility scalar already present on authorized rows — no email, role, snapshot, invitation or hidden-artifact information.
- Contributor options are derived from already-visible authors; the restricted `/members` endpoint was not opened and no directory endpoint was added.
- Share gating mirrors the T05 server rule; a denied share leaves the row `PERSONAL` and is reported without retrying as another user.
- Deep links resolve only within datasets already loaded under the central predicates; unrelated failures are indistinguishable.
- Static visibility guard (`packages/db/tests/annotation-visibility.test.ts`): **10/10 passed**; no raw SQL or direct annotation/comment read was added in UI code.

## 11. Known limitations

1. **Contributor/paper options depend on loaded pages** (Decision D workaround); authors not yet paged in are not offered in the dropdown. No new directory endpoint was authorized.
2. **Current attribution only.** `author.name` comes from the current `User`; no snapshot or historical/immutable-attribution claim (T08/R-06 remains open).
3. **No archived/departed-member categories.** The API returns current-visibility rows only; no archival or retention behavior was invented (T09/D-11 details remain open).
4. **No absolute counts.** The list shows loaded items and uses `nextCursor` as the only "more" signal; no `total`/`hasMore` exists.
5. **Reply-count granularity** matches T06 (whole visible annotation thread vs direct replies on a top-level comment).
6. **Preview-branch deep links** cannot be resolved to an artifact because that branch loads none; the neutral notice is shown.
7. **Environment-limited E2E:** three pre-existing `annotations.spec.ts` cases that require a PDF text layer could not run here — the local `http://` fixture is rejected by the unchanged HTTPS-only `safeFetchUrl` guard. They are reported as failed, not passed; they are unrelated to T07 code.

## 12. Explicit exclusions

Not implemented: unshare; Notes/Findings; knowledge graph; SSE/realtime presence; PDF-reader redesign; new contribution models/schema/migrations; new backend endpoints; Activity-semantics changes; R-06 snapshots; D-11 archival behavior; D-15.5/G01–G03 functionality.

## 13. Test results (exact)

| Check | Result |
|---|---|
| New helper unit tests (`lib/contribution-ui.test.ts`) | **11 passed** |
| New component tests (`components/contribution-ui.test.tsx`) | **7 passed** |
| T06 targeted (unit + route + real PostgreSQL) | **3 files, 59 passed** (29 + 9 + 21) |
| Localization parity (`app/messages.test.ts`) | **3 passed** |
| Static visibility guard | **10 passed** |
| `pnpm -r lint` (tsc --noEmit × 4 packages) | **all passed, 0 errors** |
| Full repository suite (`pnpm -r test`) | **962 passed, 104 skipped, 0 failed** (core 80; storage 2; db 37 + 87 skipped; web 843 + 17 skipped) |
| Production build (`pnpm --filter @paper-viewer/web build`) | **Compiled successfully**; `/contributions` listed as dynamic |
| `git diff --check` | **clean** |
| New Playwright spec (`tests/contributions.spec.ts`) | **6/6 passed** (real API, seeded PERSONAL fixtures, no mocked security checks) |
| Relevant existing Playwright specs | **11 passed, 3 failed** (the 3 are the PDF-text-layer environment limitation in §11) |

Skipped tests are **not** reported as passed: `packages/db` gated suites (87) and two `apps/web` gated files (17). Full E2E suite beyond the relevant specs was not run in this environment.

## 14. Final Git preservation report

- Branch: `feat/llm-api-key-encryption`; HEAD: `81edda5c4f48be3d5400c121b81567d7051b6093` — **unchanged** from the Phase 0 baseline.
- Staged changes: **0**; no commit, push, reset, clean, stash or branch switch was performed.
- All pre-existing modified/deleted/untracked entries in the baseline remain present; only the files listed in §4 were added or edited.
- Temporary E2E `.env`, test databases and Playwright artifacts were removed; no repository config was changed.
- P3-T07 is marked complete only after the verification above; P3-T08/T09 and G01–G04 remain blocked/deferred as recorded.
