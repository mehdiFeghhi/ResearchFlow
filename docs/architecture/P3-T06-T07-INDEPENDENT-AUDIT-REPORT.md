# P3-T06 / P3-T07 — Independent Implementation Audit

**Overall verdict:** `FAIL`
**Audit date:** 2026-11-28
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD (audit baseline):** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`
**Mode:** Audit only. No application code, tests, schema, migration, product decision or roadmap status was modified. The implementation reports were treated as unverified claims; findings below are based on direct code inspection and independently executed tests/diagnostics.

---

## 1. Executive summary

P3-T06 (Contribution API) is implemented correctly: workspace tenancy, central visibility predicates, cursor composition under `AND`, the `paperId + topicId` intersection, active-topic-subtree semantics, reply-count visibility and cross-workspace isolation were verified by code inspection, real-PostgreSQL tests and an independent API diagnostic. No T06-owned correctness or security defect was found.

P3-T07 (Contribution UI) implements badges, author-only share, filters, pagination, states and localization, and the reported unit/component/build results were reproduced exactly. However, an independent browser diagnostic found a **HIGH** functional defect: deep-link selection is applied only once per client component instance (`appliedDeepLink` boolean ref), and selection/notice state is never reset when `initialSelection` changes. Client-side navigation and browser back/forward between deep links on the same paper leave the previously selected annotation highlighted, fail to show the neutral notice for an unresolved target, and leave stale selection after navigating to a URL with no deep link. This contradicts the authoritative T07 deep-link scope and the implementation report's "works end-to-end" claim, and is **not** listed among the documented limitations.

Because a HIGH acceptance defect remains, **both tasks cannot remain marked `COMPLETE WITH DOCUMENTED LIMITATIONS` as evidenced**; T07 in particular must be re-opened or the defect fixed and re-verified. Phase 11 (staging/commit/push) is **not authorized** and was **not executed**.

Confirmed blockers: **none (security/data-leak)**. High-risk findings: **1** (T07 deep-link SPA/history state). No security or data-leakage defect was downgraded to a limitation.

---

## 2. P3-T06 findings

**Verified correct (no finding):**

| Area | Evidence |
|---|---|
| Workspace authorization | `apps/web/app/api/w/[workspaceId]/contributions/route.ts:20` resolves the route id with read context via `resolveApiWorkspace`; non-members/cross-workspace get 404 (`lib/api-workspace.ts:9-24`). Real-DB test: `route.contributions.db.test.ts:289-312`. |
| Annotation visibility | `contributions.ts:281` calls `visibleAnnotationWhere(viewerId)` **inside** `annotation.findMany`; predicate at `packages/core/src/visibility.ts:25-29` is `(visibility = WORKSPACE OR authorId = viewer)`, with `workspaceId` applied separately. |
| Comment visibility | `contributions.ts:315` calls `visibleCommentWhere(viewerId)` inside `comment.findMany`; `packages/core/src/visibility.ts:41-48` handles paper-level (`annotationId: null`) and inherited annotation threads; `effectiveCommentVisibility` fails closed as PERSONAL for a missing relation (`visibility.ts:60-68`). |
| Combined `paperId + topicId` | `contributions.ts:256-272` computes `topicPaperIds ∩ {paperId}`; empty intersection short-circuits before any artifact read. Independent API diagnostic: `?topicId=T1&paperId=P2` → `{"items":[]}`; `?topicId=T1&paperId=P1` → only P1 rows. |
| Active topic subtree | `contributions.ts:237-254` uses `getTopicSubtreeIds` (active only), maps through workspace-scoped `WorkspacePaperTopic`, excludes archived topics; archived/unknown → empty page. Verified in DB test `:372-382` and independent API diagnostic. |
| Member / type filters | `contributions.ts:258` member, `:86-92` Zod enum for type; independently verified `memberId+type` and `memberId+paperId` combinations. |
| Cursor ∧ visibility | `contributions.ts:286` / `:318` place the keyset `OR` inside `AND`, so the central visibility `OR` cannot be overwritten. DB test `:412-456` pages through with PERSONAL rows on page 2 and confirms no leak. Canonical re-encode check `contributions.ts:99-111` rejects tampered cursors. |
| Stable ordering / no duplicates | `compareRows` `:152-163` orders `(createdAt desc, id desc, artifactType asc)`; tie-break `cursorWhere` `:170-183` is consistent with that order; 240-artifact paging test `:467-520` verifies 240 unique rows. |
| Reply-count visibility | Batched `groupBy` at `:363-374` uses `visibleCommentWhere` inside the read; annotation rows count visible thread comments, top-level comments count visible direct replies. |
| Author attribution | `:293`/`:325` select current `author {id,name}` only; no snapshot fabricated (T08 limitation accurate). |
| Deep-link generation | `:185-194` builds `/papers/{paperId}?workspaceId=…&artifact=…&artifactId=…` with URL-encoded components. |
| Query count / N+1 | `:355-375` uses one fixed `Promise.all` batch (≤4 derived queries); no per-row reads. |
| Error handling | `route.ts:25-41` maps validation errors to 400 and `TopicGraphError` to the standard 404; other errors rethrow. |
| Cross-workspace isolation | Every read carries `workspaceId`; topic resolution and derived reads are scoped; DB test `:345-350`. |

**Finding T06-1 (LOW — documentation inaccuracy).** `docs/architecture/P3-T06-IMPLEMENTATION-REPORT.md:34` claims "constant query count (≤ 7 per request)". With `topicId` supplied the module performs `getTopicSubtreeIds` + a `WorkspacePaperTopic` link query + 2 artifact reads + 4 derived reads = **8 or more** queries (`contributions.ts:239,243,278,311,356,360,363,370`). Expected: accurate count; actual: understated by ≥1. Impact: documentation only; no behavior/security effect. Recommended correction: state "≤8 with topic filter, ≤6 without" (or measure precisely). Owner: P3-T06 documentation.

---

## 3. P3-T07 findings

### FINDING T07-1 — HIGH — deep-link state is one-shot; SPA navigation and browser back/forward show stale selection and suppress the neutral notice

- **Exact file/line:** `apps/web/components/paper-workspace.tsx:115` (`deepLinkNotice` state), `:165` (`const appliedDeepLink = useRef(false)`), `:171-172` (`if (… || appliedDeepLink.current) return; appliedDeepLink.current = true;`), `:173-200` (branch logic), `:527` (notice render). No reset of `deepLinkNotice`, `selectedAnnotationId` or the guard when `initialSelection` changes.
- **Reproduction (independent Playwright diagnostic, not part of repo tests):** seed a workspace/paper with two WORKSPACE annotations A and B; sign in; open `/papers/P?workspaceId=W&artifact=annotation&artifactId=A`; select the annotations tab (A highlighted). Then call `window.next.router.push('/papers/P?workspaceId=W&artifact=annotation&artifactId=B')` (same route, SPA navigation). Observed: URL becomes B, an RSC request occurs (`RSC delta = 1`) and `performance.getEntriesByType('navigation').length === 1` (no full reload), yet `article[data-selected="true"]` still contains A's quote. Browser `goBack()` to A also leaves A selected (correct only by accident). SPA push to `artifactId=missing-id` produced **no** neutral notice (`deep-link-unavailable` count 0). SPA push to a URL with no deep link left a stale selected card (count 1). A full `page.goto` reload resets correctly.
- **Expected:** each change of `initialSelection` re-applies selection to the newly referenced authorized artifact; an unresolved target shows the single neutral notice; removing the deep link clears selection and notice.
- **Actual:** selection and notice are effectively frozen after the first deep link within a mounted `PaperWorkspace`; browser history navigation between contribution deep links on the same paper highlights the wrong artifact and silently ignores missing/inaccessible targets.
- **Security/product impact:** no personal-content leak (the stale selection is an already-authorized annotation), but a core T07 functional scope item ("deep links", §2 T07) fails under normal history navigation; UI state contradicts the URL, and the "no existence oracle" neutral-notice behavior is not delivered for unresolved SPA targets. The implementation report `P3-T07-IMPLEMENTATION-REPORT.md:104` claims end-to-end behavior and `:119-126` does not list this limitation.
- **Recommended correction:** replace the boolean `appliedDeepLink` with a record of the last applied `{type,id,workspaceId}` (or key the effect on `initialSelection`), reset `deepLinkNotice` and selection when `initialSelection` becomes null/changes, and add Playwright cases for `router.push` and browser back/forward between two deep links and to a missing deep link.
- **Owning task:** P3-T07.

### FINDING T07-2 — MEDIUM — filter option lists are rebuilt from the (cleared) loaded page during every filter change

- **Exact file/line:** `apps/web/components/contribution-panel.tsx:43` (`setItems([])` on reset), `:90-102` (`paperOptions`/`contributorOptions` derived from `items`), `:125-162` (selects render options from those lists).
- **Reproduction:** on `/contributions` with multiple authors/papers in the first page, change any filter. During the reset fetch `items` is `[]`, so paper and contributor `<option>` lists collapse to "All" while the select's `value` still holds the previously chosen filter id; if the new filter returns zero rows, the chosen author/paper never reappears in the dropdown until the filter is cleared.
- **Expected:** filter choices remain usable while a new result set loads; a user is not forced to clear a filter to discover other choices.
- **Actual:** options depend entirely on the current page and disappear during loading/zero-result states.
- **Security/product impact:** no data leak. Decision D explicitly authorizes deriving options from visible results, so **incomplete enumeration is an intentional product limitation** (documented at `P3-T07-IMPLEMENTATION-REPORT.md:121`), **not an acceptance-criteria defect**. The transient misleading dropdown during loading/zero results is a separate usability defect that is **not** documented.
- **Recommended correction:** retain the previous option set during a reset (derive only on successful responses), or render a disabled placeholder option for the currently selected value.
- **Owning task:** P3-T07.

### FINDING T07-3 — LOW — badge accessible name relies on `aria-label` on a generic `<span>`

- **Exact file/line:** `apps/web/components/visibility-badge.tsx:23-27`.
- **Reproduction:** inspect the rendered badge: `<span aria-label="Visibility: Personal" …>◈ Personal</span>`; the element has no ARIA role that supports naming.
- **Expected:** the accessible name is reliably exposed (e.g., `role="img"` with `aria-label`, or a visually hidden text node).
- **Actual:** some screen readers ignore `aria-label` on generic spans; however the visible localized text is present, so information is not wholly lost.
- **Impact:** minor accessibility inconsistency; no security effect.
- **Recommended correction:** add `role="img"` or `sr-only` text; keep the visible label.
- **Owning task:** P3-T07.

### FINDING T07-4 — INFORMATIONAL (test infrastructure, not T06/T07) — three `annotations.spec.ts` cases fail because the PDF fixture uses plain HTTP

- **Exact file/line:** `apps/web/tests/annotations.spec.ts:44` (`http://127.0.0.1:<port>/sample-paper.pdf`), `apps/web/lib/safe-fetch-url.ts:253` (HTTPS required unless `requireHttps:false`), `apps/web/app/api/papers/[paperId]/proxy-pdf/route.ts:22-27` (calls `safeFetchUrl` without the opt-out).
- **Reproduction:** run the relevant existing Playwright set; the three cases waiting for `.textLayer span` / `.page canvas` time out; the web server logs `SafeFetchError: Outbound request rejected (disallowed-scheme)`.
- **Expected vs actual:** expected a rendered PDF text layer; actual no PDF bytes are proxied.
- **Assessment:** **genuinely environmental/test-infrastructure**, not a hidden T06/T07 product regression. Neither `safe-fetch-url.ts` nor `proxy-pdf/route.ts` is in the T06/T07 change set; the guard is intentional P1-T03 SSRF hardening and must **not** be weakened. The fixture would fail in any environment where the guard is active (including one with object storage, since `ensurePdfSnapshot` also downloads through `safeFetchUrl`).
- **Recommended correction:** seed stored PDF bytes directly for these tests, or introduce a narrowly scoped, explicitly authorized loopback opt-in in the test fixture path — do not relax URL validation globally.
- **Owning task:** test infrastructure (out of P3-T06/T07 scope).

### Verified correct in T07 (no finding)

- **Badges:** `visibility-badge.tsx:20-35` distinguishes PERSONAL (`◈`, accent) from WORKSPACE (`◇`, neutral); used in annotation cards (`annotation-sidebar.tsx:318`), comment rows (`comment-row.tsx:117`) and contribution cards (`contribution-card.tsx:37`). No email/role/snapshot text.
- **Unauthorized personal content:** API is the only data source (`contribution-panel.tsx:49-51`); real-DB and independent API diagnostics confirm owner-only PERSONAL and no owner/admin override.
- **Author-only share:** `share-annotation-button.tsx:41-49` returns `null` unless `canShareAnnotation` (`contribution-ui.ts:138-148`) is true; `currentUserId` and `workspaceId` come from server props (`paper-workspace.tsx:488` area / paper page `:27`). Manipulating client state cannot produce a successful share: `shareAnnotation` (`:153-169`) throws on any non-OK response or missing `visibility:"WORKSPACE"`, and `setDone(true)` occurs only after resolution; the T05 route remains authoritative (404/403). No unshare path exists anywhere (route test `share/route.test.ts:196-222` also asserts this).
- **Failed share does not show success:** `share-annotation-button.tsx:51-67` sets `failed` only in `catch`; busy/success/failure states are distinct.
- **Pagination/filter integrity:** `buildContributionsQuery` passes `nextCursor` verbatim (`contribution-ui.ts:54-66`); `mergeContributionPages` de-duplicates on `artifactType:id` (`:72-85`); `requestId` guard (`contribution-panel.tsx:38-69`) was independently verified by delaying the first response and changing the filter mid-flight — final list contained only the newer filter's artifact. Exhausted cursors hide the button (`:209`).
- **No hardcoded user-facing strings** in the six new UI files; en/zh parity enforced and verified (3/3).
- **Scope exclusions** verified absent: unshare, Notes/Findings, graph/SSE, new endpoints, schema/migrations, Activity-derived rows, snapshots, D-11 archival behavior, D-15.5.

---

## 4. Security assessment

| Check | Conclusion |
|---|---|
| Workspace authorization | PASS — route-id authoritative read context; 404 for non-members and cross-workspace. |
| Annotation/comment SQL visibility | PASS — central predicates invoked inside every read (including counts); static guard 10/10. |
| Cursor cannot overwrite visibility | PASS — `AND: [cursorWhere(...)]` preserves top-level visibility `OR`; real-DB page-2 test shows no PERSONAL leak. |
| PERSONAL only for author | PASS — verified for owner, member and admin in unit + real-DB + independent API diagnostics. |
| No existence leak | PASS — combined-filter empty intersection and missing/invalid deep links return uniform empty/neutral behavior on full loads; **exception** is finding T07-1 for SPA history navigation, where the neutral notice is not shown (no positive leak, but inconsistent behavior). |
| UI mirrors server authorization | PASS — share gate and badge rendering derive from authorized response data; server remains authoritative. |
| New data exposure | PASS — no emails, roles, invitations, snapshots or hidden content rendered; contributor options use only `author.id`/`name`. |
| Security conclusion | **No security or data-leakage defect found.** T07-1 is functional/acceptance, not security. |

---

## 5. Pagination/filter assessment

- Individual filters (`paperId`, `topicId`, `memberId`, `type`) verified via real DB and an independent API diagnostic.
- Important combinations verified independently: `paperId+topicId` matching/non-matching, `memberId+type`, `memberId+paperId`, and **all four filters together with `limit=1` plus cursor page 2** (two rows, no duplicates, `nextCursor` exhausted to null).
- Contributor+type and contributor+paper are covered by the DB test (`route.contributions.db.test.ts:358-370`) and the independent diagnostic.
- Cursor passed unchanged, exhausted cursor → button hidden, no duplicate items, filter state preserved across pages, changing filters resets cursor/items, and stale in-flight responses cannot overwrite newer results (independent delayed-response diagnostic).
- Deriving filter choices from loaded pages is an **authorized product limitation** (Decision D), not an acceptance defect; the transient dropdown clearing is finding T07-2.

---

## 6. Deep-link assessment

- Full-load annotation and comment deep links (paper-level root and collapsed annotation thread) work and were verified in the new Playwright spec (6/6 pass) — selection, expansion and focus anchors (`data-comment-id`) function, and StrictMode replay is handled by setting the focus guard inside the timer (`annotation-sidebar.tsx:103-110`, `comment-panel.tsx:55-62`).
- Query-parameter validation and workspace matching are correct (`contribution-ui.ts:119-130`; paper page `:25-32`); invalid/mismatched values are ignored without an existence oracle.
- Preview branch: the neutral notice is rendered whenever a *valid* deep-link selection is present (`paper page:117-128`). Scope: the preview branch is used for papers not saved in the workspace library; it deliberately loads no annotations/comments, so a valid deep link there always shows the notice — even if an artifact exists on an archived `WorkspacePaper` row. This is a **false negative**, not a leak; the documented limitation (`P3-T07-IMPLEMENTATION-REPORT.md:126`) accurately describes it.
- **FAIL area:** SPA navigation / browser back/forward — finding T07-1 (stale selection, missing notice, stale selection after removing the deep link). This is the sole reason the deep-link assessment is not a pass.

---

## 7. Localization/accessibility assessment

- en/zh key lists and ICU placeholders identical in the same order: `app/messages.test.ts` 3/3 pass independently.
- No hardcoded user-facing strings in new components; only `aria-hidden` glyphs are literal.
- RTL: en and zh catalogs are both LTR; no `dir` handling required or present. No finding.
- Accessibility: native `<select>` elements with `aria-label`; loading `role="status"`, error/notice `role="alert"`, share button `aria-label`, comment anchors focusable with `tabIndex=-1`. One LOW issue: finding T07-3 (badge accessible name). Keyboard basics were covered by the relevant E2E set (view-mode/comment-edit) with no regressions.

---

## 8. Test integrity and exact results (independently executed)

| Check | Command | Result |
|---|---|---|
| T06 targeted (unit + route + real PostgreSQL) | `P3_T06_TEST_DATABASE_URL=… vitest run contributions.test.ts route.test.ts route.contributions.db.test.ts` (37 migrations applied) | **3 files, 59 passed** (29 + 9 + 21) |
| T07 unit/component + localization | `vitest run lib/contribution-ui.test.ts components/contribution-ui.test.tsx app/messages.test.ts` | **3 files, 21 passed** (11 + 7 + 3) |
| Static visibility guard | `vitest run tests/annotation-visibility.test.ts` | **10 passed** |
| Typecheck/lint | `pnpm -r lint` (4 packages) | **all passed, 0 errors** |
| Full repository suite | `P3_T06_TEST_DATABASE_URL=… pnpm -r test` | **962 passed, 104 skipped, 0 failed** (core 80; storage 2; db 37 + 87 skipped; web 843 + 17 skipped) |
| Production build | `pnpm --filter @paper-viewer/web build` | **Compiled successfully** |
| Whitespace | `git diff --check` | **clean** |
| New Playwright spec | `playwright test tests/contributions.spec.ts` | **6/6 passed** |
| Relevant existing Playwright specs | `view-mode, annotations, comment-edit, annotation-moderation, paper-workspace` | **11 passed, 3 failed** (the three `annotations.spec.ts` HTTP-fixture cases; finding T07-4) |
| Independent API diagnostic | all filter combinations + personal boundary | **passed** (after correcting two incorrect expectations in the diagnostic itself) |
| Independent stale-response diagnostic | delayed first request + filter change mid-flight | **passed** |
| Independent SPA/history diagnostic | Next `router.push` between deep links, `goBack`, missing target, plain URL | **exposed finding T07-1** |

Skipped tests were **not** counted as passed: `packages/db` gated suites (87) and two `apps/web` gated files (17). The full E2E suite beyond the relevant specs was not run. Reported counts in the implementation reports match independent execution; the only integrity issue is the unreported SPA/history deep-link defect (T07-1) behind the "end-to-end" claim.

---

## 9. Product-scope compliance

Verified absent in the T06/T07 change set: unshare; Notes/Findings contributions; Knowledge Graph integration; SSE/real-time presence; PDF-reader redesign; new contribution models/schema/migrations; new backend endpoints; Activity-derived contributions; R-06 author snapshots; D-11 archival behavior; D-15.5 functionality. No new `Contribution`/`Note`/`Finding` Prisma model exists. The schema file is modified relative to HEAD, but that diff is **pre-existing** (present in the audit baseline) and not part of T06/T07. Roadmap and product-decision updates (statuses `COMPLETE WITH DOCUMENTED LIMITATIONS`, §8 Decisions A–D) are internally consistent **as documentation**, but the T07 status is not supported for the deep-link criterion by implementation evidence (finding T07-1).

---

## 10. Findings by severity

| Severity | ID | Summary | Owning task |
|---|---|---|---|
| **BLOCKER** | — | None (no security/data-leak defect) | — |
| **HIGH** | T07-1 | Deep-link selection one-shot on SPA/browser-history navigation; stale selection and no neutral notice | P3-T07 |
| **MEDIUM** | T07-2 | Filter option lists cleared during loading/zero results (incomplete enumeration is an authorized limitation; transient clearing is not) | P3-T07 |
| **LOW** | T06-1 | Query-count claim understated (≤7 vs ≥8 with topic filter) | P3-T06 docs |
| **LOW** | T07-3 | `aria-label` on generic `<span>` for visibility badge | P3-T07 |
| **INFORMATIONAL** | T07-4 | Three pre-existing `annotations.spec.ts` failures from HTTP PDF fixture vs HTTPS-only guard; do not weaken guard | Test infrastructure |
| **INFORMATIONAL** | — | Implementation report §8/§11 omits the SPA/history deep-link limitation | P3-T07 docs |

---

## 11. Overall verdict

`FAIL`

Rationale: one confirmed HIGH functional defect (T07-1) breaks an authoritative T07 scope item (deep-link integration) under browser back/forward and SPA navigation and is not covered by any documented limitation. A task with an unverified acceptance criterion cannot remain `COMPLETE WITH DOCUMENTED LIMITATIONS`. There is no security or data-leakage defect, so no finding was downgraded to a limitation.

**Can P3-T06 remain marked complete?** Yes — no T06-owned correctness or security defect was found; the LOW documentation count discrepancy does not affect acceptance criteria.

**Can P3-T07 remain marked complete?** No — T07-1 must be fixed and re-verified, or the status must be revised to reflect the open defect.

---

## 12. Recommended corrective tasks

1. **P3-T07 (HIGH):** replace the one-shot `appliedDeepLink` boolean in `paper-workspace.tsx` with per-selection tracking; reset `deepLinkNotice`, selected annotation and comment focus when `initialSelection` changes or clears; add Playwright coverage for `router.push` between two deep links, `browser.goBack()`, unresolved targets and removal of the deep link.
2. **P3-T07 (MEDIUM):** keep the previous paper/contributor option set during a reset fetch so the dropdown is not emptied while results load or after a zero-result filter.
3. **P3-T07 (LOW):** make the badge's accessible name robust (`role="img"` or sr-only text).
4. **P3-T06 docs / P3-T07 docs (LOW/INFO):** correct the query-count claim and the deep-link limitations list.
5. **Test infrastructure (INFO):** give `annotations.spec.ts` stored PDF bytes or a narrowly scoped loopback opt-in; do not change `safe-fetch-url.ts`.

---

## Git Delivery (Phase 11)

**Not executed.** The audit verdict is `FAIL`, so Phase 11 is not authorized. No file was staged, committed, pushed, reset, cleaned or stashed. No remote operation was attempted.

- Verdict: `FAIL`
- Files staged and committed: **none**
- Commit hash / message: **none**
- Branch: `feat/llm-api-key-encryption`; HEAD unchanged: `81edda5c4f48be3d5400c121b81567d7051b6093`
- Remotes observed (not contacted): `origin` = `https://github.com/mehdiFeghhi/ResearchFlow.git`, `upstream` = `https://github.com/tshi92/paper-viewer.git`
- Push verification: **not applicable / not performed**
- Files intentionally excluded from any commit: all pre-existing modified/deleted/untracked files in the recorded baseline
- Outstanding issues: finding T07-1 (HIGH) must be corrected before T07 can remain complete; T07-2/T06-1/T07-3/T07-4 are lower priority.

**Files created by this audit:** exactly one — `docs/architecture/P3-T06-T07-INDEPENDENT-AUDIT-REPORT.md`.

**Git preservation verification:** `git branch --show-current` and `git rev-parse HEAD` match the audit baseline; `git diff --cached --stat` empty; `git diff --check` clean; `git status --short` matches the recorded baseline (temporary E2E environment files, databases and Playwright artifacts were removed).
