# P3-T07 — Readiness Assessment (Read-Only Review)

**Verdict (original assessment):** `BLOCKED` — at the time of review, T07 was not authorized to start. **Superseded by §0 (post-authorization update):** T06 is now `COMPLETE WITH DOCUMENTED LIMITATIONS` and P3-T07 is `AUTHORIZED` to proceed. Sections 1–10 below are retained verbatim as the historical assessment; §0 is authoritative for current status. The original assessment changed no application code, tests, schema, migration, or behavior; only this report was added.

**Date:** 2026-11-28
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093` (unchanged; no commit, push, reset, clean, stash, or branch switch)

---

## 0. Post-authorization update (2026-11-28)

> **Status:** this section supersedes the historical `BLOCKED` verdict in §§1–10. It records the Product Owner authorizations under which T07 is now implemented; the original readiness assessment below is preserved verbatim and is not rewritten.

### 0.1 Resolved T06 gate

- The combined `paperId + topicId` intersection defect was confirmed as **T06-owned** (Decision C), reproduced against the real query implementation, fixed by intersecting `topicPaperIds ∩ {paperId}`, and covered by 7 unit + 4 real-PostgreSQL regression tests on both artifact paths (`P3-T06-COMBINED-FILTER-FIX-REPORT.md`).
- Stage 2 verification passed: 59 targeted tests, 10/10 static visibility guards, clean typecheck/lint, 944 passed / 104 skipped / 0 failed full regression, successful production build, clean `git diff --check`.
- P3-T06 is formally **`COMPLETE WITH DOCUMENTED LIMITATIONS`** (`P3-ROADMAP.md` §2/§4; `P3-T06-IMPLEMENTATION-REPORT.md` §14). Its seven §10 limitations are retained verbatim; no T06-owned correctness/security defect remains.

### 0.2 Resolved Product Owner dependency clarification

- `P3-PRODUCT-DECISIONS.md` §8 records Decisions A–D. R-06 author snapshots/historical attribution, the D-11 technical/legal details for departed members and retained content, D-15.5, and G01–G03 are **future dependencies that do not independently block T07**.
- Those deferred decisions are **not approved** by §8: R-06, D-11 technical/legal details, D-15.5 and G01–G03 keep their existing statuses; G04 (unshare) stays `APPROVED: KEEP DEFERRED` / do not implement.
- The member-filter gate is resolved by Decision D: no new member-directory endpoint; contributor options are derived from distinct `author.id` / `author.name` already returned by the visibility-filtered Contribution API, with no emails, roles or invitations exposed.

### 0.3 Remaining T08 / T09 boundaries

- **T08 / R-06:** T07 renders current `author.name` only; no snapshot field, no historical/immutable-attribution claim, no departed-author behavior. Snapshot/FK work stays T08-owned and blocked on R-06.
- **T09 / D-11 details:** T07 invents no archived/departed-member UI categories and no retention behavior; it displays only what the current-visibility API returns. Archival representation, admin visibility and legal erasure stay T09-owned and unresolved.
- T08–T11 remain blocked/deferred; T07 does not change Activity semantics, add Notes/Findings/graph/SSE, or alter schema/migrations/backends.

### 0.4 T07 authorization

- P3-T07 is `COMPLETE WITH DOCUMENTED LIMITATIONS` after verified implementation (`P3-ROADMAP.md` §2 T07 and §4 Wave 3b; `P3-T07-IMPLEMENTATION-REPORT.md` §13). It was authorized by `P3-PRODUCT-DECISIONS.md` §8; the original assessment below remains historical.
- The proposed-implementation text in §9 below was marked "Not applicable" under the old `BLOCKED` verdict; implementation now follows the authoritative §2 roadmap scope and the findings of §§4–7 here plus `P3-T07-BLOCKER-RESOLUTION-REPORT.md`.

---

## 1. Executive summary and verdict

| Question | Finding |
|---|---|
| Authoritative task definition | `P3-ROADMAP.md` §2 P3-T07, lines 158–172. |
| Acceptance criteria | Share flow works end-to-end; personal content stays hidden until shared; contribution history usable; no unauthorized control exposed (line 169). |
| Explicit exclusions | No unshare; no `Note`/`Finding` editors (gated); no graph; no SSE/presence; no PDF-reader redesign (line 162). |
| Dependencies | P3-T05 and P3-T06 (line 163); no schema changes; consume existing endpoints only (lines 164–165). |
| Authorized to start? | **No.** `P3-ROADMAP.md` line 172 and §4 line 327 mark T07 `BLOCKED`; §4 line 332 requires a *completed* T06; §1 rule 24 / §4 line 320 authorize only T01–T06. |
| Product decisions unresolved? | Yes. R-06 (identity snapshots), D-11 technical/legal details, D-15.5, G01, G02, G03 remain open (`P3-PRODUCT-DECISIONS.md` §5–§6). None is a T07 technical blocker, but §2.7 line 225 and §6 line 516 explicitly keep T07 out of scope/unauthorized. |
| T06 limitations affect T07? | Yes — documented in §7: current-name-only attribution, no historical snapshot; archived personal content not listed; no annotation/comment anchor; no `total`; reply-count granularity. |

**Verdict: `BLOCKED`.** The authoritative authorization gate is unresolved. Separately, the API audit found one functional defect (combined `paperId` + `topicId`) and one UI data-source gap (member picker for ordinary members) that must be resolved or explicitly handled when T07 is authorized; neither changes the verdict because T07 cannot modify the backend under its own "consume existing endpoints only / no server contract changes" rule.

### Document conflict and authority

- `P3-ROADMAP.md` §2 T07 lists dependencies **only** T05 and T06; §4 line 327 says T07 is blocked on completed T06.
- `P3-PRODUCT-DECISIONS.md` §6 line 516 says T07 and all later tasks remain unauthorized while R-06, D-11 technical/legal details, and D-15.5 are unresolved — a broader gate than the roadmap's task dependency list.
- `P1-T08-product-architecture-assessment.md` §11.5 (lines 639–650) describes an older "Collaborative Paper Workspace" phase including **unshare**, Notes/Findings panels and activity emission on every mutation. `P3-ARCHITECTURE-RECONCILIATION.md` line 64 classifies that section as `HISTORICAL`: "P0 governs; never approved as a phase plan". `DEVELOPMENT_ROADMAP.md` Phase 5/8 (lines 130–144) is a `PROPOSED` plan for later phases, not the P3 execution scope.
- **Authority:** `P3-ROADMAP.md` §2 is authoritative for task definition, dependencies and status; `P3-PRODUCT-DECISIONS.md` is authoritative for approval scope. They conflict on *why* T07 is gated, but both currently say T07 is not authorized. Resolution of that conflict requires a Product Owner decision; this review does not resolve it.

---

## 2. Authoritative scope and acceptance criteria

Exact scope (`P3-ROADMAP.md` §2 T07):

1. **Objective:** surface personal/shared state, the share action, and contribution history in the product UI.
2. **Functional scope:** personal/workspace badges on annotations and comments; share control for the author of a personal annotation; contribution panel/page with filters (paper/topic/member/type) and deep links; empty/loading/error states; en/zh copy; view-mode copy clarified as a lens, not a permission.
3. **Explicit exclusions:** no unshare; no `Note`/`Finding` editors (gated); no graph; no SSE/presence; no redesign of the PDF reader.
4. **Dependencies:** P3-T05, P3-T06. **No schema change. No backend/API change** beyond consuming existing endpoints; no new mutation surface beyond share.
5. **Authorization:** UI hides actions the server would deny; server remains authoritative; personal content never rendered to non-authors.
6. **Testing:** Playwright — author creates personal → teammate cannot see → author shares → teammate sees; contribution filter by member/topic; moderation controls hidden for personal; keyboard/accessibility basics; i18n keys present.
7. **Acceptance:** share flow works end-to-end; personal content stays hidden until shared; contribution history usable; no unauthorized control exposed.
8. **Completion definition:** UI + Playwright flows + copy; no server contract changes.

Supporting: `P3-DOMAIN-MODEL.md` §5.1 authorization matrix (lines 301–317) confirms share is author-only, OWNER/ADMIN have no personal override, moderated actions apply only to `WORKSPACE`, and contribution listing is visibility-filtered for all active members. §3.9 (line 204) labels the `author { id, name, snapshot }` shape as *proposed*.

---

## 3. Product decision status

| Decision | Status | Relevance to T07 |
|---|---|---|
| D-02 / D-02a / D-02b / D-02c | `APPROVED` | Two-level visibility; author-only personal reads; one-way explicit share; UI must reflect server state, not override it. |
| D-02d / R-04 (unshare) | `APPROVED: KEEP DEFERRED` | T07 must expose **no** unshare control. |
| D-15 / D-15.1 | `APPROVED` | Contribution view is derived; UI must not imply a stored Contribution entity. |
| D-15.2 / D-15.3 / D-15.4 / D-15.6 | `APPROVED` 2026-11-28 | Approved artifact set, personal reading exclusion, artifact-lifetime retention, reply aggregation. T06 implemented these. |
| **R-06** (identity snapshots) | `NEEDS PRODUCT OWNER APPROVAL` | T08-owned; T07 must display current `User.name` only, with no snapshot/historical claim. |
| **D-11 technical/legal details** | `NEEDS PRODUCT OWNER APPROVAL` | T09-owned; no archived-personal UI behavior may be invented. |
| **D-15.5, G01, G02, G03** | `NEEDS PRODUCT OWNER APPROVAL` | No direct topic contributions, Notes, Findings, or graph in T07. |
| D-11 product policy (retain/archive) | `APPROVED` | Do not reassign or delete; do not display archived personal content that the API does not return. |

---

## 4. Existing UI architecture findings

No contribution UI exists: the only files matching `*contribution*` under `apps/web` are T06's query module, its unit test and its DB test. Relevant conventions:

- **Navigation/layout:** `apps/web/app/(dashboard)/layout.tsx` resolves workspace context once and redirects to `/login`, `/onboarding`, or `/no-access`; `apps/web/components/app-shell.tsx` defines the only nav list (lines 24–29: today, conferences, researchers, library, topics, settings), with sticky header, `TopNav` on `sm+` and `MobileNav` below. `components/workspace-switcher.tsx` shows the `fetch` + `router.refresh()` + `toast.error` pattern. A contribution history route would be a new `{href:"/contributions"}` nav item plus `nav.contributions` copy in both catalogs; none exists today.
- **Paper Workspace:** `apps/web/app/(dashboard)/papers/[paperId]/page.tsx` is a server component resolving session/workspace, fetching annotations/comments, and applying the view-mode lens (`readViewMode`, `filterThreadsByParticipant`); `components/paper-workspace.tsx` owns selection state (`selectedAnnotationId`) and renders `ViewModeToggle`. No URL-driven annotation/comment selection exists.
- **Annotation/comment UI:** `components/annotation-sidebar.tsx` has author filtering (`authorFilter`), moderation conditions keyed on `annotation.author.id === currentUserId` and `annotation.visibility`, `Avatar`/author name rendering, and `CommentRow` for threads. `components/comment-panel.tsx` builds paper-level threads, shows authors and reply placeholders, and computes author filters. `components/comment-row.tsx` provides shared header/edit/delete/reply UI with `replyCount` used as a delete warning. **There is no visibility badge and no share control** in these components — both are T07 work.
- **View mode:** `apps/web/lib/view-mode.ts` documents the cookie lens and explicitly states it is not a security boundary; `components/view-mode-toggle.tsx` renders a two-state segmented control with `aria-pressed`. User-facing copy (`messages/en.json` §`viewMode`, lines 508–512; `messages/zh.json` line 508) is currently "View / Team view / Only mine" — it does **not** state that the lens is not a permission. T07 must add that copy.
- **API/data fetching:** pages are predominantly server components using Prisma directly; client components use `fetch` + local state/toast patterns (e.g. annotation/comment row mutations). No SWR/React Query, no shared client hook for cursor pagination, and no contribution client exists. Loading/empty/error strings exist in `messages/en.json`/`zh.json` for library, annotations, comments, topics.
- **Member identity:** `Avatar` (`components/avatar.tsx`) plus `author.name ?? author.email` display in annotation sidebar/comment panel; `components/members-manager.tsx` and `settings/members/page.tsx` show workspace members. `GET /api/w/[workspaceId]/members` is **owner/admin only** (`canManageWorkspaceSettings`, lines 17–19), so ordinary members cannot enumerate members.
- **Localization:** `next-intl` with parallel `messages/en.json` and `messages/zh.json`; keys are grouped by feature (`nav`, `comments`, `annotations`, `viewMode`, `topics`, `common`), with ICU plurals. `apps/web/app/messages.test.ts` enforces identical key lists in the same order and matching placeholders across en/zh, so T07 copy must be added symmetrically. No contribution/share/visibility-badge keys exist (the only `contribution` hit is an unrelated chat suggestion key); `chat.visibilityNote` ("Only visible to you") refers to AI chat, not annotations.
- **Authorization/scoping:** server routes call `resolveApiWorkspace(workspaceId)`; client calls must pass the route workspace id (session default is not authoritative). Archived workspaces are read-only (share POST returns 403).
- **Reusable UI primitives:** `components/avatar.tsx`, `components/time-stamp.tsx`, `components/filter-dropdown.tsx` (URL-driven listbox with keyboard support), `components/filter-link.tsx`, `components/topics/topic-subnav.tsx` (tab pattern), `app/(dashboard)/topics/loading.tsx` (skeleton), and `components/comment-row.tsx` for thread rendering. `paper-workspace.tsx` already polls annotations every 30 s with sequence invalidation and drives PDF selection via `selectedAnnotationId` — useful for implementing deep-link selection.
- **Accessibility/responsive:** Tailwind `sm`/`md`/`lg` breakpoints, `aria-label`/`aria-pressed`/`aria-current`, `role="status"` skeletons and `role="alert"` errors; Playwright config pins `zh-CN`/chromium with fixtures seeded in `beforeAll`. No spec mentions contributions, share, or visibility badges — T07 must add them.
- **Static guard:** `packages/db/tests/annotation-visibility.test.ts` scans `apps/web/app`, `apps/web/lib`, `apps/web/components`. A UI component that only `fetch`es the T06 API (no `prisma.annotation.*`/`prisma.comment.*` call, no raw SQL) does not trigger the guard; direct DB reads in UI code would require the central visibility predicates inside every read call.

---

## 5. T06 API contract assessment (verified from implementation)

Actual implementation inspected: `apps/web/lib/contributions.ts` and `apps/web/app/api/w/[workspaceId]/contributions/route.ts` (not only the report), plus `route.test.ts`, `route.contributions.db.test.ts`, `contributions.test.ts` and `P3-T06-IMPLEMENTATION-REPORT.md`.

| UI requirement | API support | Evidence / caveat |
|---|---|---|
| Cursor pagination + `nextCursor` | Supported | `ContributionPage` type at `contributions.ts:54–58`; canonical cursor encode/decode `:94–111`; keyset merging `:262–330`; `nextCursor` from last row `:390–403`. No `total` — UI cannot show absolute counts. |
| `paperId` filter | Supported | Query schema `:86–92`, `paperWhere` `:256–257`. |
| `topicId` filter (active subtree) | Supported alone | `getTopicSubtreeIds` active-only `:237–254`; archived root → empty page. |
| `memberId` filter | Supported | `memberWhere` `:258`; author id/name in items `:374–388`. |
| `type` filter | Supported | Enum limited to `annotation`/`comment` `:28–29`, `:90`. |
| Combined `paperId` + `topicId` | **Defective** | `const paperConstraint = paperId ?? topicPaperIds` at `:256` discards the topic subtree when a paper id is present. T06 tests cover `paperId + type + memberId` and topic filters separately, not this combination. |
| Maximum page size | Supported | `MAX_CONTRIBUTION_LIMIT = 100` `:32`; clamp `:127–135`, `:233`. |
| Author attribution | Supported with limitation | `author: { id, name }` from current `User` `:278`, `:310`, `:380`; no snapshot (T08). |
| Visibility metadata | Supported | `visibility` from annotation row or `effectiveCommentVisibility` `:321`, `:382`. |
| Paper/topic info | Supported | `paperId`, `paperTitle`, batched `topicIds` `:335–360`, `:374–388`; archived topics excluded. |
| `replyCount` | Supported | Batched `groupBy` `:340–360`; annotation = visible thread comments, top-level comment = visible direct replies. No reply rows (D-15.6). |
| Deep links | Contract only | `/papers/{paperId}?workspaceId=…&artifact=…&artifactId=…` `:185–194`. No annotation/comment anchor exists, so T07 must implement selection from these parameters or links will open the paper without highlighting. |
| Error responses | Supported | Route `:18–41`: 401/404 from `resolveApiWorkspace`, 400 `INVALID_INPUT`, 404 `TOPIC_NOT_FOUND`, 403 only for writes elsewhere. |
| Loading/pagination implications | UI-owned | Default limit 50; fetch must preserve raw opaque `nextCursor` (canonical re-encode check at `:106–109` means reformatting breaks it); invalid cursor → 400. |

Additional API/UI gaps:

1. **Member filter option source:** `/api/w/[workspaceId]/members` is owner/admin-only; a member cannot populate a member dropdown from an existing endpoint. Options are to derive authors from already-fetched contribution items (page-limited) or defer the picker until an authorized member-list endpoint exists. This is a UI data gap, not a contribution visibility failure.
2. **No `total`/`hasMore` boolean:** presence of `nextCursor` is the only "more pages" signal; an empty `items` array is the empty state.
3. **Playwright personal-content flow:** T05's report (`§8` line 154) notes there is no production create path that sets `visibility: PERSONAL` — new annotations default to `WORKSPACE` (D-02b). The required Playwright "author creates personal → teammate cannot see → share → teammate sees" flow needs a seeded PERSONAL fixture or a test-only setup path; T07 must not add a production visibility switch.

---

## 6. T08 / T09 / T05 dependency analysis

- **T08 / R-06:** snapshots and non-cascading attribution belong to T08; R-06 is unapproved. T07 can safely render `author.name` from the current `User` as *current* attribution, but must not label it as historical/immutable, must not show a snapshot field, and must not claim departed authors are preserved. Deletion semantics are unchanged. `P3-DOMAIN-MODEL.md` §3.9's `author.snapshot` is proposed only.
- **T09 / D-11 details:** archived personal content and admin-visibility details are unresolved and owned by T09. The T06 API returns only current-visibility rows; T07 must not add "archived", "recoverable" or departed-member categories that the API does not provide. No retention/archival behavior may be invented.
- **T05:** share endpoint is implemented (`POST /api/w/[workspaceId]/papers/[paperId]/annotations/[annotationId]/share`), author-only, workspace-scoped, idempotent, `z.object({}).strict()` body, 403 in archived workspaces. T07 should **display resulting visibility state** and expose only the author's share action for a PERSONAL annotation; no unshare, no bulk share, no new mutation surface. UI gating must mirror the server: hide the action for non-authors, already-WORKSPACE rows, and archived workspaces; the server remains authoritative (404 for non-authors).
- **Archived papers/topics:** T06 lists contributions on archived papers under current visibility; archived topics are excluded by the topic filter. T07 should not introduce a separate "archived contribution" presentation.

---

## 7. Risk register

| Severity | Finding | Evidence | Handling |
|---|---|---|---|
| **BLOCKER** | T07 is not authorized: roadmap marks it `BLOCKED` on completed T06, T06 report explicitly does not mark T06 complete, product decisions keep T07 out of scope. | `P3-ROADMAP.md:172,327,332,336`; `P3-PRODUCT-DECISIONS.md:225,516`; `P3-T06-IMPLEMENTATION-REPORT.md:3,168`. | Requires formal T06 completion/authorization update by the Product Owner. Do not implement. |
| **HIGH** | Combined `paperId` + `topicId` filter silently ignores the topic subtree. | `contributions.ts:256`; no test covers this combination in `route.contributions.db.test.ts`. | Cannot be fixed by T07 (no server contract changes). Either avoid combining those filters in the UI or obtain a T06-scope correction before T07. |
| **HIGH** | Ordinary members cannot enumerate workspace members for the `memberId` filter. | `GET /api/w/[workspaceId]/members` returns 403 for non-managers (`members/route.ts:17–19`). | Derive filter options from contribution authors as an interim UI-only approach, or defer the picker; do not add a new endpoint in T07. |
| **HIGH** | `deepLink` has no anchor implementation; paper page ignores `artifact`/`artifactId` parameters. | `contributions.ts:185–194`; `paper-workspace.tsx` uses local `selectedAnnotationId`; T06 report §10 item 4. | T07 must read these params and drive selection/highlight; otherwise "stable deep links" acceptance fails. |
| **MEDIUM** | View-mode copy does not state it is a lens, not a permission. | `messages/en.json:508–512`, `zh.json:508`; requirement at roadmap line 161. | Add en/zh copy in T07; no server change. |
| **MEDIUM** | Author display can only be current `User.name`; no snapshot/historical claim is safe. | T06 report §10 item 1; `P3-DOMAIN-MODEL.md:204`; R-06 open. | Label as current attribution only; never infer permanence. |
| **MEDIUM** | No `total`/`hasMore`; member filter and "N results" UI cannot be exact. | `contributions.ts:54–58,390–403`. | Use `items.length` and `nextCursor !== null`; do not fabricate totals. |
| **MEDIUM** | Share control must be hidden for non-authors and archived workspaces; T05 returns 404/403 respectively. | T05 report §5/§6; `share/route.ts` via T05 report lines 31–36. | Mirror server gating in UI; server remains authoritative. |
| **LOW** | `replyCount` granularity differs by artifact type (whole annotation thread vs direct comment replies). | T06 report §10 item 5. | Use precise labels; do not call it "total replies everywhere". |
| **LOW** | Cursor is canonical and strict; reformatted cursors are rejected. | `contributions.ts:106–109`. | Store/pass `nextCursor` verbatim; handle 400 by resetting to first page. |
| **LOW** | No client calls the share endpoint and no contribution/visibility i18n keys exist; en/zh catalogs must stay key-identical. | No `fetch` to `/share` or `/contributions` in any `.tsx`; `app/messages.test.ts` enforces aligned en/zh keys; T05 report §8 item 6 leaves feed copy to T07. | Add both catalogs in matching order; do not reuse chat-only "Only visible to you" copy for artifact badges. |
| **INFORMATIONAL** | Historical `P1-T08` §11.5 mentions unshare, Note/Finding panels and activity-on-every-mutation; superseded by P3 decisions. | `P3-ARCHITECTURE-RECONCILIATION.md:64`; roadmap T07 lines 162–165. | Excluded by approved scope; do not implement. |
| **INFORMATIONAL** | `DEVELOPMENT_ROADMAP.md` Phase 5/8 is a proposed plan, not T07 scope. | `P3-ARCHITECTURE-RECONCILIATION.md:66–68`; `DEVELOPMENT_ROADMAP.md:130–144`. | Ignore for T07. |

No cross-workspace leakage, visibility bypass, duplicate-pagination or stale-deeplink *API* defect was found beyond the items above; T06's real-DB suite (17/17) and full regression (933 passed, 0 failed) were reported as executed in `P3-T06-IMPLEMENTATION-REPORT.md` §8–§9.

---

## 8. Implementation readiness conclusion

**`BLOCKED`.** The authoritative documents do not authorize T07 implementation: `P3-ROADMAP.md` still lists T07 as blocked on a completed T06, T06's implementation report deliberately does not mark T06 complete, and `P3-PRODUCT-DECISIONS.md` §2.7/§6 keep T07 out of scope pending R-06, D-11 technical details, D-15.5 (and the G-series decisions). The four T06 sub-decisions are approved, and no *technical* blocker prevents eventual UI work, but readiness cannot be asserted while the authorization record says otherwise.

The exact gating items to resolve before T07 starts:

1. Formal completion/authorization of P3-T06 in the authoritative roadmap and decision record (or an explicit Product Owner instruction that verified-with-limitations T06 satisfies the dependency).
2. Reconciliation of the broader product-decision gate (§6 line 516) with the roadmap's T07 dependency list (§2 line 163), or an explicit decision that R-06 / D-11 details / D-15.5 do not gate T07.
3. A T07-compatible decision on the `paperId` + `topicId` combined-filter defect and the member-picker data source, given T07 may not change the backend.

This review does not start T07 and does not change any status line in the roadmap.

---

## 9. Proposed implementation plan

**Not applicable — T07 is BLOCKED.** No implementation plan is authorized by this assessment. The findings in §4–§7 are input for a future T07 plan only after the gates in §8 are resolved.

---

## 10. Confirmation

- This was a **read-only assessment**. No application code, test, schema, migration, configuration or existing documentation was modified.
- The only file added is `docs/architecture/P3-T07-READINESS-REPORT.md`.
- Branch and HEAD are unchanged; no commit, push, reset, clean, stash or branch switch was performed.
- **P3-T07 implementation has NOT started.** No UI component, route, test, i18n key, or Playwright flow for T07 was created or modified.
