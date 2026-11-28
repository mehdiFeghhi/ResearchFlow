# P3-T07 — Blocker Resolution Review

**Overall resolution status (at time of review):** `ANALYSIS COMPLETE — FORMAL GATES STILL OPEN`. No blocker was silently removed, no decision was approved, and T07 was not authorized or implemented. The findings resolve the *questions* raised by `P3-T07-READINESS-REPORT.md` and identify owners, smallest fixes, and the exact Product Owner decisions still required. Only this report was added.

> **Post-authorization note (2026-11-28):** the gates described below as open were subsequently resolved by explicit Product Owner decision. `P3-PRODUCT-DECISIONS.md` §8 records Decisions A–D (T06 completion, T07 dependency clarification, combined-filter ownership, member-filter derivation); the associated fixes and documentation updates are recorded in `P3-T06-COMBINED-FILTER-FIX-REPORT.md`, `P3-T06-IMPLEMENTATION-REPORT.md` §13–§14, `P3-ROADMAP.md` §2/§4 and `P3-T07-READINESS-REPORT.md` §0. P3-T06 is `COMPLETE WITH DOCUMENTED LIMITATIONS` and P3-T07 is `COMPLETE WITH DOCUMENTED LIMITATIONS` after verified implementation (`P3-T07-IMPLEMENTATION-REPORT.md` §13). The analysis and tables below are retained verbatim as the historical basis for those decisions; they are not a current status statement.

**Date:** 2026-11-28
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093` (unchanged)

---

## 1. Executive summary

| Blocker from readiness review | Confirmed? | Real owner | Resolution |
|---|---|---|---|
| T07 not authorized / T06 not formally complete | **Confirmed as a documentation/authorization gate**, not a technical failure | Product Owner + planning docs | Evidence supports T06 `COMPLETE — WITH DOCUMENTED LIMITATIONS`; apply after explicit PO authorization (proposed edits in §2, §10). |
| Product-decision gate conflict (`P3-PRODUCT-DECISIONS.md` §6 line 516 vs `P3-ROADMAP.md` §2 line 163) | **Confirmed conflict** | Product Owner | Minimal decision: clarify R-06 / D-11 details / D-15.5 do not gate T07, or explicitly keep them as gates. No decision was invented here. |
| Combined `paperId` + `topicId` filter defect | **Confirmed by execution** | T06 (API correctness) | Intersect topic papers with `paperId` instead of `??`; add six regression cases (§6). Not T07's responsibility. |
| Member picker data gap | **Confirmed as a UI design constraint; not a genuine blocker** | T07 (UI-only) | Derive member options from contribution `author {id,name}` already visible to members; do not weaken `/members` or add an endpoint in T07. |
| Deep-link anchor gap | **Confirmed; genuine T07 implementation prerequisite** | T07 | Parse `artifact`/`artifactId`, verify workspace, select/focus existing annotation or comment after data loads, show a translated notice when unavailable (§8). |
| T08/T09 limitations | **Not genuine T07 blockers** | T08 / T09 | Keep open; document current-name-only attribution and no archived-personal categories in T07. |

**T07 remains `BLOCKED` until the formal gates are resolved.** This report does not change any roadmap status.

---

## 2. T06 completion assessment

### 2.1 Acceptance criteria evidence

`P3-ROADMAP.md` §2 T06 lines 142–152 (11 numbered clauses). Evidence:

| Criterion | Evidence |
|---|---|
| Read-only visibility-filtered listing | `apps/web/lib/contributions.ts:262–326` uses `visibleAnnotationWhere`/`visibleCommentWhere` inside every read; route exports only `GET` (`route.ts:18`). |
| Approved artifact types only (`type`, paper/topic/member filters, cursor, `limit` ≤100) | `contributions.ts:28–32,86–145,227–258`; T06 DB test covers authorization, filters, pagination, replies; combined paper+topic case was not covered — see §6. |
| `PERSONAL` only for author; no cross-workspace | SQL predicates plus route `workspaceId`; 17 real-DB tests including author/owner/non-member/cross-workspace. |
| Topic subtree via P2 substrate | `getTopicSubtreeIds` active-only; archived topics excluded; DB test covers active subtree and archived root. |
| No stored `Contribution` table | `schema.prisma` has no `Contribution` model; no migration added (T06 report §7). |
| No Activity-only reconstruction | No `Activity`/`ReadingStateRecord` read in the query module. |
| Stable pagination / no duplicates | Keyset cursor `(createdAt,id,artifactType)`, 240-artifact paging test, duplicate checks. |
| Reply aggregation | Batched visibility-filtered `groupBy`; no reply rows. |
| Author/visibility/paper/topic/deep-link fields | Response contract verified in unit/route/DB tests. |
| Tests + documented contract | 48 targeted tests, 933 passed / 0 failed full suite, `P3-T06-IMPLEMENTATION-REPORT.md` §8–§9. |

**Conclusion:** all authoritative T06 acceptance criteria are met. The later-discovered combined-filter defect (§6) is a T06-owned correctness issue, not a missing acceptance criterion; it should be corrected under T06, not transferred to T07.

### 2.2 Documented limitations: blocking or deferred?

| T06 report §10 limitation | Blocking T06 completion? | Owner |
|---|---|---|
| 1. No author snapshots; current `User.name` only | No — explicitly T08/R-06 | T08 |
| 2. Archived personal content not listed | No — T09/D-11 details | T09 |
| 3. Archived papers remain listed under current visibility | No — approved semantics, no new rule invented | Documentation |
| 4. `deepLink` contract only, no anchor | No — T07 renders selection | T07 |
| 5. `replyCount` granularity | No — documented semantics | Documentation |
| 6. Cursor key order | No — intentional hardening | Documentation |
| 7. Activity pruning irrelevant | No — approved D-15.4 behavior | Documentation |

**None is genuinely blocking.** T06 can be marked `COMPLETE — WITH DOCUMENTED LIMITATIONS` without removing or rewriting any limitation. This follows established precedent: `P3-T01-IMPLEMENTATION-REPORT.md:3,313–315` and `P3-T02-IMPLEMENTATION-REPORT.md:3,165–172` use that exact status for limitations owned by later tasks; `P3-T04-AUDIT-REPORT.md:166` uses `PASS WITH DOCUMENTED LOW-RISK LIMITATIONS`. No authoritative document defines the phrase, but the convention is consistent. The later-discovered combined-filter defect (§6) is **not** among the seven limitations and must be corrected under T06 rather than hidden by a completion label.

### 2.3 Contradictory status wording

| Location | Current text | Contradiction |
|---|---|---|
| `P3-ROADMAP.md:3,9` | "T06 authorized", "authorized scope T01–T06" | Does not reflect T06 implementation/verification. |
| `P3-ROADMAP.md:154` | T06 `APPROVED — INITIAL SCOPE` | Conflicts with implemented+verified status. |
| `P3-ROADMAP.md:326` | Wave 3 T06 `APPROVED — INITIAL SCOPE` | Same. |
| `P3-ROADMAP.md:327,332` | T07 `BLOCKED`, "Depends on completed P3-T06 (not started)" | "Not started" is now factually outdated; completion still formally unrecorded. |
| `P3-ROADMAP.md:336` | "This document does not itself mark a task complete" | Still true; needs an explicit completion record. |
| `P3-T06-IMPLEMENTATION-REPORT.md:3` | `IMPLEMENTED — VERIFIED`, "does not mark T06 complete" | Honest but leaves dependency unresolved. |
| `P3-PRODUCT-DECISIONS.md:516` | "authorize P3-T06 only; T07 unauthorized while R-06/D-11/D-15.5 unresolved" | Broader gate than roadmap T07 dependencies. |

There is **no `P3-T06-AUDIT-REPORT.md`**; earlier audits (T02-R1, T04) exist but no independent T06 audit was produced. This is informational — T06's completion definition requires API + query module + tests + contract, all present.

### 2.4 Proposed documentation changes (not applied)

1. `P3-ROADMAP.md:154` → **Status:** `COMPLETE — WITH DOCUMENTED LIMITATIONS` (2026-11-28), referencing `P3-T06-IMPLEMENTATION-REPORT.md` §10.
2. `P3-ROADMAP.md:326` → Wave 3 status `COMPLETE — WITH DOCUMENTED LIMITATIONS`.
3. `P3-ROADMAP.md:327` → T07 status `AUTHORIZATION PENDING` (not `READY`), "depends on Product Owner decision §10.A/B".
4. `P3-ROADMAP.md:332` → replace "not started" with "T06 complete with documented limitations; T07 blocked on authorization".
5. `P3-ROADMAP.md:3,9,320,336` → update authorized scope to T01–T06 complete / T07 pending authorization; keep "no task marked complete by this document" wording or replace with an explicit completion record.
6. `P3-T06-IMPLEMENTATION-REPORT.md` → add a short "Completion record" addendum with date/evidence; **do not** delete or rewrite §10.
7. `P3-PRODUCT-DECISIONS.md:516` → apply only after the Product Owner decision in §10.B.

No change to `P3-T06-READINESS-REPORT.md` is required; it is a historical assessment already marked as such in its §0.

---

## 3. Product decision conflict analysis

`P3-ROADMAP.md` §2 T07 line 163 lists dependencies **P3-T05 and P3-T06 only**. `P3-PRODUCT-DECISIONS.md` §2.7 line 225 says the 2026-11-28 approvals authorize T06 only, and §6 line 516 broadens the gate to R-06, D-11 technical/legal details and D-15.5. Authority: roadmap governs task definition/dependencies; product decisions govern approval scope. The conflict must be resolved by the Product Owner, not by this report.

Decision table (status as recorded; none changed here):

| ID | Current status | T07 impact | Minimum decision required | Recommendation |
|---|---|---|---|---|
| **R-06** (identity snapshots) | `ANALYSIS COMPLETE — NEEDS PRODUCT OWNER APPROVAL` | Only affects whether UI may show a durable snapshot. T07 can show current name only. | **None before T07.** If snapshots must appear in UI, approve R-06 first. | Keep open; T08-owned. Document "current attribution" limitation in T07. |
| **D-11 technical/legal details** | `NEEDS PRODUCT OWNER APPROVAL` / legal review | Only affects archived personal content/admin visibility. T06 API does not list such rows. | **None before T07.** | Keep open; T09-owned. T07 must not invent archived categories. |
| **D-15.5** (direct topic contributions) | `NEEDS PRODUCT OWNER APPROVAL` | Topic filter derives via `WorkspacePaperTopic`; no direct topic rows exist. T07 filters by topic through the API. | **None before T07**, provided UI does not imply direct topic contributions. | Keep open; G03-owned. |
| **G01 / G02** (Note / Finding) | `NEEDS PRODUCT OWNER APPROVAL` | T07 explicitly excludes Note/Finding editors. | **None.** | Keep open. |
| **G03** (graph/direct topic contributions) | `NEEDS PRODUCT OWNER APPROVAL` | T07 excludes graph and direct topic contributions. | **None.** | Keep open. |
| **Authorization gate (§6 line 516)** | Broad gate recorded | Currently blocks T07 despite roadmap dependencies being satisfied. | **PO clarification** that R-06/D-11 details/D-15.5 do not gate T07, or explicit confirmation they do. | Required before T07. |

**Distinction:** the four listed product decisions are future dependencies that can safely remain open; the *authorization sentence* that couples them to T07 is the actual gate requiring a decision.

---

## 4. D-15.5 assessment

D-15.5 asks whether a contribution may attach directly to a `Topic`. Status remains `NEEDS PRODUCT OWNER APPROVAL`. T06 implements topic filtering by resolving the active topic subtree and joining through `WorkspacePaperTopic` (`contributions.ts:237–254`); the response `topicIds` come from paper-topic links (`:340–360`). No contribution-topic relation exists.

T07's required topic filter is therefore fully served by the existing API without D-15.5. The UI must present topic filtering as "papers tagged with this topic (and active descendants)", not as contributions posted directly onto a topic. **D-15.5 is not a T07 blocker**; it remains a G03/T08-era product question.

---

## 5. R-06 / D-11 dependency analysis

- **R-06:** T08 owns author/actor snapshots and non-cascading FKs. The API returns `author: {id, name}` from current `User` rows (`contributions.ts:278,310,380`); no snapshot field exists. T07 can render this as present-day attribution and must not describe it as preserved historical identity. Deletion cascades remain unchanged. Safe to defer.
- **D-11 technical/legal:** T09 owns archival representation, retrieval, admin visibility, erasure and FK/deletion strategy. The approved product policy (retain + archive, no reassignment) is already recorded. T06 lists current-visibility rows only; T07 must not add archived/departed-member categories. Safe to defer.
- **Archived papers/topics:** T06 keeps contributions on archived papers under existing visibility; archived topics are excluded from subtree filters. T07 should not introduce a separate archived presentation. Documentation-only.

---

## 6. T06 API defect analysis (confirmed)

### 6.1 Reproduction and trace

A temporary vitest diagnostic (created and removed; final working tree matches baseline) called the real `listContributions` with mocked Prisma and observed:

```
DIAG combined paperId+topicId => {"in":["paper-explicit"]}
DIAG topicId only => {"in":["paper-from-topic"]}
```

Trace: `parseContributionQuery` (`contributions.ts:86–145`) accepts both parameters. `listContributions` (`:231`) resolves the topic subtree to `topicPaperIds` (`:237–254`), then:

```
:256  const paperConstraint = paperId ?? (topicPaperIds === undefined ? undefined : topicPaperIds);
:257  const paperWhere = paperConstraint === undefined ? {} : { paperId: { in: [paperConstraint].flat() } };
```

`??` short-circuits when `paperId` is present, so `topicPaperIds` is computed but discarded. The resulting `paperWhere` is applied to the annotation read (`:267`) and comment read (`:302`). Cursor predicates are added under `AND` (`:271,303`) and do not affect this composition.

### 6.2 Affected combinations

| Combination | Behavior |
|---|---|
| `paperId` only | Correct — exact paper. |
| `topicId` only | Correct — topic subtree papers. |
| `paperId` + `topicId` | **Wrong** — topic filter ignored; returns contributions for the paper even if it is outside the topic subtree. |
| `paperId` + `topicId` + cursor/memberId/type | Same defect persists on every page. |
| `topicId` resolving to no active papers | Correct — empty page short-circuit at `:249–253`. |

### 6.3 Smallest proposed fix (T06-owned, not applied)

Replace the override with an intersection:

```ts
const topicPapers = topicPaperIds; // undefined when no topicId
const paperIds =
  paperId === undefined
    ? topicPapers
    : topicPapers === undefined
      ? [paperId]
      : topicPapers.filter((candidate) => candidate === paperId);
const paperWhere = paperIds === undefined ? {} : { paperId: { in: paperIds } };
```

An empty array correctly yields no rows; an optional short-circuit matching `:249–253` avoids artifact reads. No response-contract change; no schema change.

### 6.4 Required regression tests (T06 scope)

1. `paperId` only — only that paper's contributions.
2. `topicId` only — active subtree papers, archived topics excluded.
3. `paperId` + `topicId` where the paper is in the subtree — rows returned once.
4. `paperId` + `topicId` where the paper is **not** in the subtree — empty page; also verify no personal rows leak.
5. Topic subtree resolving to no matching papers — empty page without artifact reads (existing case).
6. Visibility stacked with all applicable filters — WORKSPACE rows visible to members, PERSONAL only to author, with both filters active.
7. Cursor pagination with combined filters — stable ordering, `nextCursor` preserves filters, no duplicates across pages.

Owner: **T06**. Verification: targeted unit + route tests and a real-PostgreSQL DB test, then full regression. This must not be transferred to T07 ("no server contract changes").

---

## 7. Member filter contract analysis

### 7.1 Why the restriction exists

`GET /api/w/[workspaceId]/members` (`members/route.ts:10–48`) requires `canManageWorkspaceSettings(context.role)`, defined as `role === "owner" || role === "admin"` (`packages/core/src/permissions.ts:5–7`). It returns `email`, `name`, `role`, `status`, `joinedAt` **and pending invitations with emails** — an administrative settings surface, not a directory. The restriction is explicitly authorized by `P0-product-decisions.md:617` ("List members / invitations | O ✓ | A ✓ | M – | existing members page") and mirrored in the manager-only settings page/layout and invitation routes. Weakening it would expose emails, roles, membership state and invitation data to all members and contradict P0 §8.

### 7.2 Does T07 need a picker?

The acceptance wording is "contribution filter by member/topic" (`P3-ROADMAP.md:168`). A picker is a UX convenience, not a stated requirement. The contribution API already returns `author: {id, name}` (no email) to every active member (`contributions.ts:41–52,278,310,380`), and existing annotation/comment reads already expose author id, name and email to members (`lib/annotation-view.ts:4–13`; paper page `:253–261`). `P3-DOMAIN-MODEL.md:315` authorizes members to *apply* the member filter but does not grant directory enumeration. Therefore a usable filter can be built from data the member is already authorized to see; label it "Contributors" (not "Members") and use a neutral fallback for null names (R-06 policy: name only, never email — `P3-DECISION-RATIFICATION-REPORT.md:101,143`).

### 7.3 Alternatives and recommendation

| Design | Privacy/authorization | Scope |
|---|---|---|
| **A (recommended):** T07 derives member options from `author.id`/`author.name` of loaded contribution items; optional free-text id entry for authors not yet loaded. | No new exposure; no email; no endpoint change. | UI-only, T07. Limitation: options depend on loaded pages. |
| B: new minimal directory endpoint for active members returning only `{id, name}` (never email/role/status/invitations). | Consistent with existing author exposure; still a new read surface requiring a decision. | Backend change — not permitted in T07. |
| C: open the existing `/members` endpoint to all members. | **Rejected** — exposes emails/roles/invitations. | Would weaken authorization. |

**Recommendation:** design A for T07. If product later requires a complete picker, approve a separate minimal-directory task (B). Do not choose C.

---

## 8. Deep-link integration contract

### 8.1 Current state

`contributions.ts:185–194` emits `/papers/{paperId}?workspaceId={workspaceId}&artifact=annotation|comment&artifactId={id}`. The paper page (`apps/web/app/(dashboard)/papers/[paperId]/page.tsx`) currently takes only `params`, does **not** read `searchParams`, and passes no initial selection. `paper-workspace.tsx` owns local `selectedAnnotationId`, `onSelect`/`onJump`, and `pdf-annotator.tsx` smooth-scrolls via registered scroll functions. No comment row has an addressable id/anchor or focus behavior.

### 8.2 Concrete UI contract (T07-owned)

1. Paper page accepts `searchParams: Promise<{ workspaceId?: string; artifact?: string; artifactId?: string }>`; compares the supplied `workspaceId` with the route/workspace context and ignores mismatches (no cross-workspace selection). Non-members still get 404 from the existing server path.
2. Validate `artifact ∈ {annotation, comment}` and non-empty `artifactId`; invalid values are ignored (paper opens normally) — no error that could leak artifact existence.
3. Pass an `initialSelection` prop (type + id) to `PaperWorkspace`.
4. **Annotation:** after the client annotation list loads (fetched in `paper-workspace.tsx:121–144`, not by the page), set `selectedAnnotationId` and switch the sidebar to annotations. The existing `pdf-annotator.tsx:852–869` effect scrolls to the mark once highlights arrive, so **no annotator change is needed**. If the id is absent, show a translated notice.
5. **Comment:** determine whether the id is a paper-level root (`annotationId === null`, present in `page.tsx:163–177` comments) or an annotation-thread root (only inside `AnnotationView.comments`; the server-side page query excludes those). For paper-level, switch to the comments tab and focus/scroll the root row; for annotation threads, select the owning annotation, switch to annotations, expand the thread (`annotation-sidebar.tsx:65,225–231` collapses after two comments), then focus the row. `comment-panel.tsx:177` and `annotation-sidebar.tsx:423–445` currently use only React `key` — no DOM anchor — so T07 must add `data-comment-id`/`id` and a focus effect; `CommentRow` has no id prop today.
6. Target artifacts are always loaded through existing authorized datasets before selection; no new DB read by raw id. If T07 instead resolves a comment id on the server, the read **must** include `visibleCommentWhere(user.id)`/`visibleAnnotationWhere(user.id)` inside the read call — the static guard scans `apps/web/app`, `lib`, `components`.
7. Missing, deleted, hidden `PERSONAL`, wrong-paper, wrong-workspace and invalid `artifact` values produce **one identical neutral notice** while the paper still renders — no existence oracle. Prefer the inline `role="alert"` banner convention (`paper-workspace.tsx:445–452`) over `notFound()` or `/no-access` (which is workspace-scoped and untranslated); emit the same notice from the `<PaperPreview>` branch (`page.tsx:57–136`) where artifacts are absent. Add one symmetric en/zh key (`app/messages.test.ts:23–35`) and preserve existing `?from=` navigation behavior.
8. Deep-link behavior is entirely frontend/T07: the API already supplies the URL; no backend, schema or new mutation change is required.

---

## 9. Consolidated blocker register

| # | Severity | Finding / evidence | Owner | Required action | Blocks T07? | Code change? | Verification |
|---|---|---|---|---|---|---|---|
| 1 | **HIGH (authorization)** | Roadmap `:172,327` T07 blocked; T06 report `:3,168` not complete; decisions `:225,516` out of scope | Product Owner | Formal decision to accept T06 complete with limitations and clarify §6 gate | **Yes** | Docs only | Consistent roadmap/decision status lines |
| 2 | **HIGH** | Product-decision gate conflict (§3) | Product Owner | Minimal §6 clarification decision | **Yes** | Docs only | Approved wording recorded in decisions doc |
| 3 | **HIGH** | Combined filter defect, reproduced in §6 | T06 | Intersection fix + 7 regression cases | Only if UI combines paper and topic | T06 code + tests | Unit + route + real-DB tests |
| 4 | **MEDIUM** | Member picker data gap (§7) | T07 | UI-derived author options; no endpoint change | No, with documented limitation | T07 UI only | Playwright member filter test |
| 5 | **HIGH** | Deep link not consumed (§8) | T07 | Parse params, select/focus, neutral unavailable notice | **Yes** for "history usable" | T07 UI only | Playwright deep-link test |
| 6 | MEDIUM | View-mode lens copy missing (`en.json:508–512`) | T07 | Add en/zh copy | No | T07 i18n only | `app/messages.test.ts` parity |
| 7 | MEDIUM | No snapshots; current name only (T06 §10.1) | T08 / T07 copy | Keep limitation; no historical claim | No | T07 copy only | UI review |
| 8 | MEDIUM | No production PERSONAL creation path (T05 §8.2) | T07 | Seed PERSONAL fixture in Playwright | No (test prerequisite) | T07 test fixture only | Playwright share flow |
| 9 | LOW | No `total`/`hasMore` | T07 | Derive from `items.length`/`nextCursor` | No | T07 UI only | UI tests |
| 10 | LOW | `replyCount` granularity; canonical cursor strictness | T07 | Precise labels; pass cursor verbatim | No | T07 UI only | Unit/UI tests |
| 11 | INFORMATIONAL | No T06 audit report; no T06 UI | — | None | No | None | — |

**Not genuine blockers:** R-06, D-11 details, D-15.5, G01–G03 (future dependencies only); member picker (UI-derived workaround); snapshot absence (documentation limitation); no `total` (UI design).

---

## 10. Recommended execution sequence

1. **Product Owner decisions (no code):** decide T06 completion with documented limitations (§2.4) and clarify the §6 gate (§3). Do **not** approve R-06/D-11/D-15.5/G01–G03 as part of this.
2. **T06 technical correction (before or alongside T07):** fix the combined-filter composition (§6.3) and add the regression cases (§6.4). This is T06 scope, not T07.
3. **Formal documentation updates:** apply only the proposed §2.4 edits after step 1; keep historical reports intact.
4. **T07 prerequisites:** UI-derived member options (§7), deep-link selection contract (§8), shield/lens copy, author-only share control, Playwright PERSONAL fixture.
5. **Defer safely:** T08/R-06 and T09/D-11 details remain open and do not block T07 once steps 1–4 are complete.

Do not change the approved P3 task sequence and do not broaden scope (no unshare, Notes/Findings, graph, SSE, backend endpoints, or schema changes).

---

## 11. Exact Product Owner decisions still required

- **A. T06 completion:** "Accept P3-T06 as `COMPLETE — WITH DOCUMENTED LIMITATIONS` on the basis of the implemented API, 48 targeted tests and the full regression evidence, with §10 limitations retained verbatim." — *required to satisfy T07's completed-T06 dependency.*
- **B. Authorization-gate clarification:** amend `P3-PRODUCT-DECISIONS.md` §6 line 516 so that T07 is authorized once T06 is complete and that R-06, D-11 technical/legal details, D-15.5 and G01–G03 remain open but owned by T08/T09/G-series and do not gate T07. Alternatively, explicitly confirm they do gate T07. — *required; no decision is inferred here.*
- **C. T06 correction authorization:** confirm the combined-filter fix is a T06-scope correction (recommended) rather than a T07 UI workaround. — *required before code changes.*
- **D. Optional, only if a complete member picker is desired:** authorize a separate minimal directory task returning `{id, name}` to active members. — *not required for T07 acceptance.*

**Explicitly not requested:** approval of R-06, D-11 technical/legal details, D-15.5, G01, G02, G03; do not mark any of these `APPROVED` without an explicit Product Owner instruction.

---

## 12. Confirmation

- This was an assessment and planning task. No application code, existing test, schema, migration, API behavior, authorization rule, UI, i18n key, or roadmap status was modified.
- The only file created is `docs/architecture/P3-T07-BLOCKER-RESOLUTION-REPORT.md`.
- The temporary diagnostic used to reproduce the filter defect was removed; the final working tree matches the recorded baseline apart from this report.
- Branch and HEAD are unchanged; no commit, push, reset, clean, stash, or branch switch was performed.
- **P3-T07 implementation has NOT started.** No decision was approved and no status line was changed.
