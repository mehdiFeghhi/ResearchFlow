# P3-T06 — Readiness Assessment (Planning and Architecture Review Only)

**Status:** `DECISIONS APPROVED — IMPLEMENTATION AUTHORIZED` (2026-11-28 update). The historical readiness assessment below remains verbatim; its `BLOCKED` verdict applied before the approval recorded here.
**Date:** 2026-11-28 (post-assessment approval update 2026-11-28)
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093` (unchanged)
**Scope of this document:** documentation only — one new report file; no application code, schema, migration, test, or product decision was changed.

---

## 0. Post-assessment approval update (2026-11-28)

> **The four blocking product decisions are now `APPROVED`.** This section is authoritative over the historical `BLOCKED` status recorded below. It does **not** mark P3-T06 complete and does **not** authorize P3-T07.

| Decision | Status now | Approved policy |
|---|---|---|
| **D-15.2** | `APPROVED` | Canonical set: workspace-visible annotations and workspace-visible top-level comments. Replies-as-rows, Notes, Findings, Reading Reports, reading/saved-paper interactions, and system/AI-derived artifacts excluded; future types need explicit approval and domain prerequisites. |
| **D-15.4** | `APPROVED` | Visibility follows the canonical artifact lifecycle; no independent retention clock and no automatic 12-month cutoff; `Activity` pruning must not remove or invalidate contributions; legal/privacy/deletion/archival policies are not overridden. |
| **D-15.6** | `APPROVED` | Replies aggregated into the parent top-level comment via a visibility-filtered `replyCount`; no independent reply rows. |
| **D-15.3** | `APPROVED` | Reading interactions remain personal; the Contribution View and its API expose no reading state, events, counts, filters, or metadata; publishing requires explicit approval. |

Recorded in `P3-PRODUCT-DECISIONS.md` §0 and §2.7; roadmap gate updated in `P3-ROADMAP.md` §2 T06/§4. Implementation is tracked in `P3-T06-IMPLEMENTATION-REPORT.md`. Sections 1–10 below are retained as the original assessment and their status wording is historical.

---

## 1. Executive summary

The authoritative definition of **P3-T06 — Contribution read model and API** is unambiguous: a new read-only, visibility-filtered `GET /api/w/[workspaceId]/contributions` listing derived from typed artifacts, with filters, cursor pagination, and no stored `Contribution` table (`P3-ROADMAP.md` §2, lines 140–154). The task's own status line is **`BLOCKED — D-15.2 / D-15.4 / D-15.6 pending Product Owner approval`**, with the explicit instruction **"Do not start"** (line 154). The roadmap repeats this in §4 (Wave 3 blocked, lines 322–331) and §5 exit criterion 6 (line 348).

The approved portion of D-15 is only the **hybrid shape**: no `Contribution` table; attribution on typed artifacts; `Activity` as event history; read-only cross-artifact API (`P3-PRODUCT-DECISIONS.md` §2.5 lines 180–184; §2.6 line 202). The sub-decisions that define the *shape of the response and the query* — which artifact types count (D-15.2), the retention horizon (D-15.4), and whether replies are separate or aggregated (D-15.6) — are all recorded as `NEEDS PRODUCT OWNER APPROVAL`. D-15.3 (reading-interaction visibility) is likewise open and is documented as blocking the **final T06 contribution view** (`P3-DECISION-RATIFICATION-REPORT.md` §7 line 228).

Technical prerequisites are largely satisfied: T01–T04 are implemented and audited, T05 is implemented and verified, the central visibility predicates, workspace resolver, activity helpers, topic-subtree resolver, and gated real-DB test conventions all exist. No schema change is expected for T06. However, technical feasibility does **not** override the decision gate: implementing D-15.2/D-15.4/D-15.6 by assumption would violate the roadmap's "never infer Product Owner decisions" rule (§4, line 331).

**Verdict: `BLOCKED`.** There are no technical blockers that prevent *planning*, but there are four unresolved product decisions and several documented attribution gaps that must be settled before implementation can be authorized.

**Documentation observation:** `P3-T05-IMPLEMENTATION-REPORT.md` exists, but **no `P3-T05-AUDIT-REPORT.md` exists** in `docs/architecture/`. This is informational (T05's completion definition does not require an independent audit, and no downstream task is conditioned on one); it is not itself a readiness blocker.

---

## 2. Authoritative P3-T06 definition

Source: `docs/architecture/P3-ROADMAP.md` §2 "P3-T06 — Contribution read model and API", lines 140–154. Paraphrased with every clause retained:

| # | Roadmap clause | Requirement |
|---|---|---|
| 1 | Objective (line 142) | Read-only, visibility-filtered listing of member contributions across artifacts, with paper/topic/member/type filters and cursor pagination. |
| 2 | Functional scope (line 143) | New `GET /api/w/[workspaceId]/contributions`; artifact types from D-15.2 (annotations + top-level comments are a **working assumption, not a decision**); `Note`/`Finding` only if G01/G02 approved; returns author attribution, visibility, paper, topic ids, reply count, deep link; filters `paperId`, `topicId` (topic + active descendants), `memberId`, `type`, `cursor`, `limit` (cap 100); `PERSONAL` only for author; **no stored table**; reply aggregation and retention follow D-15.6/D-15.4 **once approved**. |
| 3 | Exclusions (line 144) | No writes; no materialized `Contribution` table; no graph relations; no direct topic-anchored contributions (G03); no Activity-only reconstruction; no export. |
| 4 | Dependencies (line 145) | P3-T02, P3-T04; D-15/D-15.1 approved; **D-15.2 / D-15.4 / D-15.6 still `NEEDS PRODUCT OWNER APPROVAL`** (`DECISION-GATED`). |
| 5 | Schema (line 146) | None expected. |
| 6 | Backend (line 147) | Query module (UNION over artifact tables), visibility predicate reuse, topic-subtree resolution, cursor encoding, stable ordering, counts. |
| 7 | UI (line 148) | None; T07 consumes the API. |
| 8 | Authorization (line 149) | Active member; cross-workspace `404`; personal only for author; no existence leak; archived workspace read-only; topic filter respects archived topics. |
| 9 | Testing (line 150) | Visibility matrix; topic subtree; member filter; type filter; pagination/cursor stability; empty states; cross-workspace; personal author vs other member; no duplicate items; performance sanity at target data size. |
| 10 | Acceptance (line 151) | Listing matches visible artifacts and never leaks personal content; topic filtering uses the P2 subtree; pagination stable; no contribution table exists. |
| 11 | Completion (line 152) | API + query module + tests; documented response contract; D-15 acceptance evidence. |

### Source references

| Source | Section / lines | Role |
|---|---|---|
| `docs/architecture/P3-ROADMAP.md` | §1 rules 15–25; §1.1 graph 27–44; §2 T06 140–154; §2 T07 158–172; §4 318–335; §5 339–354; traceability line 367 | Authoritative task definition, dependency gate, scope boundary. |
| `docs/architecture/P0-product-decisions.md` | §0A 39–45 (D-08b approved); §0V.5 126–145; §3.4 454–474 (D-08 two-log); §2 line 292; §15 line 944 | Product semantics: contribution as attribution + Activity, reading interactions personal, retention defaults. |
| `docs/architecture/P3-PRODUCT-DECISIONS.md` | §2.5 180–184; §2.6 196–207; §5 439–461; §6 475–495 | Approval record and open sub-decisions. |
| `docs/architecture/P3-DECISION-RATIFICATION-REPORT.md` | §2 31–44; §6 200–217; §7 221–230; §8 236–247 | Decision statuses, task gating, recommended approval order. |
| `docs/architecture/P3-DOMAIN-MODEL.md` | §3.9 198–210; §5 295–328; §9 446–474; §3.5–3.7 | Proposed `ContributionView` shape, authorization matrix, confirmed vs proposed. |
| `docs/architecture/P3-ARCHITECTURE-RECONCILIATION.md` | C-05 130–136; C-06 138–144; C-12 185–190; C-16 210–218; C-17 220–225 | Resolution of status conflicts and known attribution gaps. |
| `docs/architecture/P3-T05-IMPLEMENTATION-REPORT.md` | 1–82, 151–163 | Prior-task context (share endpoint, visibility semantics, deferred T06). No T05 audit report exists. |

---

## 3. Product decision dependency matrix

| Decision ID | Authoritative source | Current status | Decision content (exact intent) | P3-T06 dependency | Implementation impact |
|---|---|---|---|---|---|
| **D-15.2** | `P3-PRODUCT-DECISIONS.md` §2.6 line 203; §6 line 482; `P3-DECISION-RATIFICATION-REPORT.md` §2 line 37; `P3-ROADMAP.md` T06 line 143 | `NEEDS PRODUCT OWNER APPROVAL` (recommendation only) | "Which artifact types count as contributions in P3?" Recommendation: annotations + top-level comments; `Note`/`Finding` only if separately approved. | **Required** — blocks T06 (and G01/G02). | Determines UNION branches, the `type` filter enum, `artifactType` response values, and whether `Note`/`Finding` sources exist at all. The roadmap explicitly forbids treating annotations + top-level comments as an approved decision. |
| **D-15.4** | `P3-PRODUCT-DECISIONS.md` §2.6 line 205; §6 line 484; `P3-DECISION-RATIFICATION-REPORT.md` §2 line 39; `P0-product-decisions.md` §0A line 42 (D-08b) | `NEEDS PRODUCT OWNER APPROVAL`; D-08b itself **approved** (12-month Activity retention) | "Is contribution history retained beyond Activity's 12 months?" Recommendation: artifact attribution persists while the artifact exists; Activity follows approved D-08b. | **Required** — blocks T06. | Decides whether the listing is artifact-authoritative (persistent) or constrained to the prunable Activity window; affects time-window filters, handling of pruned/deleted artifacts, and explicitly forbids Activity-only reconstruction if artifacts are authoritative. |
| **D-15.6** | `P3-PRODUCT-DECISIONS.md` §2.6 line 207; §6 line 486; `P3-DECISION-RATIFICATION-REPORT.md` §2 line 41 | `NEEDS PRODUCT OWNER APPROVAL` (recommendation only) | "Are replies separate contributions?" Recommendation: **no** — aggregate `replyCount` on the thread's top-level contribution. | **Required** — blocks T06. | Determines whether replies appear as rows or only as `replyCount`, how "top-level" is defined (`parentId` null and/or `annotationId` null), and how to avoid duplicate/overlapping items in the UNION. |
| **D-15.3** | `P3-PRODUCT-DECISIONS.md` §2.6 line 204; §6 line 483; `P3-DECISION-RATIFICATION-REPORT.md` §2 line 38 and §7 line 228 | `NEEDS PRODUCT OWNER APPROVAL` | "Are reading interactions shared?" Recommendation: no; `ReadingStateRecord` stays personal; only explicit shares enter the feed. | **Required for the final T06 view** (not for T04, which emits no reading activity). | Determines whether reading-state data may appear in the contribution response at all; implementing it as shared before approval would leak personal reading interactions. |
| **D-15.5** | `P3-PRODUCT-DECISIONS.md` §2.6 line 206; `P3-DECISION-RATIFICATION-REPORT.md` §2 line 40 | `NEEDS PRODUCT OWNER APPROVAL` | "Can a contribution attach directly to a `Topic`?" Recommendation: not in core P3; derive via the paper's topics. | **Not relevant to core T06** — blocks G03 only. | T06 must derive `topicIds` via `WorkspacePaperTopic`; no direct topic anchor and no contribution-topic table. |
| **G01 / G02** | `P3-ROADMAP.md` §3 lines 252–282; `P3-DECISION-RATIFICATION-REPORT.md` §2 lines 42–43 | `NEEDS PRODUCT OWNER APPROVAL` | Optional `Note` / `Finding` entities. | **Optional**, coupled to D-15.2. | If approved, T06 must add UNION branches over new tables; those entities are separate tasks and are not part of T06 itself. |
| **R-06 (snapshot policy)** | `P3-DECISION-RATIFICATION-REPORT.md` §2 line 36; `P3-ARCHITECTURE-RECONCILIATION.md` C-16/C-17 lines 210–225 | `ANALYSIS COMPLETE — NEEDS PRODUCT OWNER APPROVAL` | Exact actor/author snapshot fields, immutability, FK behavior and backfill fallback. | **Not a formal T06 gate** (blocks T08), but affects the proposed `author {id, name, snapshot}` shape (`P3-DOMAIN-MODEL.md` §3.9 line 204). | T06 has no schema changes; without snapshots it can only render current `User.name`, and current cascades erase departed authors' artifacts (`Annotation.author`/`Comment.author` `onDelete: Cascade`). Must not invent a snapshot representation. |
| **D-11 technical/legal details** | `P3-PRODUCT-DECISIONS.md` §5 line 454; §6 line 487 | Technical/legal details `NEEDS PRODUCT OWNER APPROVAL` (product policy approved) | Archival representation/retrieval, admin visibility of archived personal content, legal erasure, anonymization. | **Not a formal T06 gate** (blocks T09). | Relevant only if T06 is expected to list archived personal content of departed members; no such display rule is approved, so the safe default is current visibility semantics only. |

**Documentation inconsistency (non-blocking):** `P0-product-decisions.md` §2 line 274 and §0A line 42 record D-08b as **approved** (12 months Activity / 24 months Audit / 30-day workspace recovery), while §15 line 926 still shows `NEEDS PRODUCT OWNER INPUT`. The explicit Product Owner acceptance record in §0A is the operative approval; D-15.4 remains open regardless. No decision was reinterpreted in this assessment.

---

## 4. Existing architecture and reusable components

Verified from `docs/architecture/P3-T05-IMPLEMENTATION-REPORT.md` (lines 28–95) and the current source tree. No component was modified.

| Component | Reusable capability | Evidence / boundary |
|---|---|---|
| Workspace tenancy | `resolveApiWorkspace(workspaceId, { writable?: boolean })` from `apps/web/lib/api-workspace.ts:9–24`, backed by `apps/web/lib/workspace-context.ts:93–235`. Route id authoritative; non-member 404; archived 403 only for writes (reads allowed). | T06 is a read endpoint: resolve with read context, not `writable: true`. |
| Visibility predicates | `visibleAnnotationWhere(userId)` and `visibleCommentWhere(userId)` (`packages/core/src/visibility.ts:25–48`); `effectiveCommentVisibility` (lines 60–68); role predicates `canDeleteAnnotation`/`canModifyComment` (`packages/core/src/permissions.ts:85–117`, visibility argument required). | P3-T02-R1 static guard requires a central helper call *inside every annotation/comment read call*. A UNION query module must satisfy this or the guard will fail. |
| Annotation / Comment models | `packages/db/prisma/schema.prisma` `Annotation` 643–669 (`visibility`, `sharedAt`, author/workspace/paper FKs, indexes) and `Comment` 695–716 (`parentId`, `annotationId`, no visibility column). Comment visibility is inherited from the annotation (D-02e). | `authorId` is non-null with `onDelete: Cascade`; no author snapshot exists (C-16/C-17). |
| Share transition | T05 `POST /api/w/[workspaceId]/papers/[paperId]/annotations/[annotationId]/share/route.ts`: author-only, transactional `visibility = WORKSPACE` + `sharedAt`, audit + activity emission, idempotent. | Proves the source of truth for "shared" state is the **artifact**, not Activity. No unshare route exists. |
| Activity feed | `apps/web/lib/background/activities.ts:16–102` (`ActivityType`, including `CONTENT_SHARED`; `recordActivity`; `recordContributionActivity` allowlist `paperId`, `annotationId`, `parentId`, `annotationType`, `labelCount`); `apps/web/app/api/activities/route.ts:7–16` accepts the new types; `Activity` model at schema 786–801. | Activity is event history (D-08), prunable (D-08b), content-free and **not an audit log**. T06 explicitly forbids Activity-only reconstruction; metadata lacks author name, visibility, body and deep link. |
| AuditEvent | `apps/web/lib/audit.ts:15–52` sanitizer/writer; transactional `writeAudit` in `apps/web/lib/workspace-management.ts:31–56`; append-only DB triggers (`20261123120000_audit_append_only/migration.sql`); `AuditAction.CONTENT_SHARED` (schema 30–47). | OWNER-only read, append-only. Not a contribution source; no listing should read it. |
| Topic substrate | `packages/core/src/topic-tree.ts` (ordering/cycle rules); `packages/db/src/topic-graph.ts:403–430` `getTopicSubtreeIds` — "selected Topic plus descendants", archived descendants excluded by default, archived root returns empty set; `getTopicHierarchy`, `listTopicsForPaper`, `listPapersForTopic` (lines 432, 1158, 1183). `Topic` + `WorkspacePaperTopic` are the P2 substrate (R-05). | Exact reusable resolver for T06's `topicId` filter; satisfies "topic + active descendants" and "respect archived topics" without new code. Re-exported through `apps/web/lib/topic-service.ts`. |
| API/test patterns | `/api/w/[workspaceId]/**` routes use Zod `safeParse`, uniform `{ error, code }` responses; gated real-DB tests (`*.db.test.ts`) with `*_TEST_DATABASE_URL` and real Prisma clients; static guard in `packages/db/tests/annotation-visibility.test.ts:113–383` scans `apps/web/app`, `apps/web/lib`, `apps/web/components`, `packages/db/src`. | Directly applicable to the new GET route and query module. The guard is a concrete constraint on implementation structure. |
| Serialization / attribution | `apps/web/lib/annotation-view.ts` (serializes annotation visibility; no `sharedAt`); `User` has `id`/`name`; `Activity.actorId` non-null cascading. | Proposed `ContributionView` fields (`author.snapshot`, `excerpt`, `paperTitle`) have no current helper; excerpt/paperTitle are optional in the domain model (line 204) and would need explicit decisions to include. |

**Confirmed absent by direct search:** no `Contribution`, `Note`, or `Finding` Prisma model; no `CONTENT_UNSHARED`; no `/api/w/[workspaceId]/contributions` route; no generic `KnowledgeNode` table. Only the T05 share directory and its tests contain the word `unshare` (in guard assertions/comments).

---

## 5. Missing capabilities and technical risks

These are **risks to be resolved when T06 is authorized**, not reasons to implement it now. None required a code change during this assessment.

1. **Undecided response shape.** The domain model's `ContributionView` is explicitly "Shape (proposed)" (`P3-DOMAIN-MODEL.md` §3.9 line 204) with `artifactType`, `paperTitle`, `topicIds`, `author {id, name, snapshot}`, `visibility`, `createdAt`, `deepLink`, `replyCount`, optional `excerpt`. Because D-15.2/D-15.6 are open, neither the set of rows nor the meaning of `replyCount` can be fixed without inventing a decision.
2. **Retention source-of-truth risk.** Activity is prunable at 12 months (D-08b) and stores only allowlisted ids/scalars. Deriving the listing from Activity would both contradict T06's "no Activity-only reconstruction" exclusion and lose history; deriving from artifacts requires the approved D-15.4 stance.
3. **Leak risk via derived fields.** `excerpt`/`body`, `quotedText`, author names of hidden replies, and `replyCount` can leak another member's `PERSONAL` content even when the parent artifact is hidden. All derived counts and metadata must use the central visibility predicates in SQL, not post-fetch filtering (D-02a, T02 acceptance criterion).
4. **Static-guard conflict.** The P3-T02-R1 guard fails any annotation/comment read call lacking `visibleAnnotationWhere`/`visibleCommentWhere` in that call's argument span. A UNION query module in `apps/web/lib` or `apps/web/app` must either reuse the predicates inline or be structured so the guard sees them; post-fetch filtering is insufficient.
5. **Author attribution gaps (C-16/C-17).** `Annotation` and `Comment` authors cascade on user deletion and `Activity` has no actor snapshot, contradicting approved D-08/D-11 principles. T06 is forbidden to change schema, so it cannot fix this; T08 (blocked on R-06) owns the fix. Until then, attribution must come from current rows and must not claim snapshot permanence.
6. **Duplicate rows / unstable pagination.** A UNION across annotations and top-level comments, or across thread replies, can produce duplicates without a stable discriminator and ordering. Cursor encoding must be deterministic (e.g. `(createdAt, id, artifactType)` tuple) with `limit <= 100`; the roadmap requires cursor stability and "no duplicate items".
7. **Topic filter semantics.** `getTopicSubtreeIds` excludes archived topics by default, but the mapping from an artifact to topics runs through `WorkspacePaperTopic`; paper-level comments and annotation threads must not double-count when `topicId` is combined with `paperId`. This mapping is available but untested for the new UNION shape.
8. **Archived workspace / paper state.** Reads are allowed in an archived workspace, but `WorkspacePaper.state = archived` and topic archival must be respected; an unguarded query could surface contributions from archived papers unexpectedly. The domain model explicitly leaves "soft-delete/archive of artifacts as a general feature" as proposed (`P3-DOMAIN-MODEL.md` §9.2 line 474).
9. **No production PERSONAL creation path.** T05's report notes (line 154) that new annotations default to `WORKSPACE`; `PERSONAL` visibility is currently reachable only via seeded fixtures/tests or future work. The visibility matrix for T06 will likewise need seeded rows, so tests must prove SQL-level scoping against real data.
10. **No ready-made cursor or member-filter helper.** No HTTP cursor encoder exists (only storage/backfill loops in `apps/web/lib/pdf-snapshot.ts:190–195`, `apps/web/lib/legacy-migration.ts:129–136`, `packages/db/src/topic-backfill.ts:670–719`); the feed/audit list endpoints clamp `limit` but order only by `createdAt` with no tie-break (`activities.ts:104–119`, `app/api/w/[workspaceId]/audit/route.ts:15–23`). No existing endpoint implements a `memberId` filter. T06 must build these itself under the cap-100 contract.
11. **No shared author-display or deep-link helper.** Author names are resolved ad hoc (`author.name ?? author.email` in `apps/web/components/comment-panel.tsx:47–52`, library/library page serializers); no `{id, name, snapshot}` serializer exists. Existing URL patterns cover papers, topic filters and graph roots, but there is no annotation/comment anchor or hash scheme (selection is client-side `scrollToId` in `apps/web/components/pdf-annotator.tsx:801–809`). A `deepLink` field therefore needs an approved, new URL convention.
12. **Activity event count ≠ artifact set.** P3-T04's audit documents that a nested `firstComment` emits only `ANNOTATION_CREATED` and cascaded deletions emit no `COMMENT_DELETED` (`P3-T04-AUDIT-REPORT.md` §6). This is additional evidence that Activity cannot be used to enumerate contributions.
13. **T05 audit report absent.** No independent P3-T05 audit report exists; only the implementation report. This does not change T06's definition, but an auditor may want T05 evidence reviewed before T06 work is authorized.

---

## 6. P3-T06 implementation boundary

### 6.1 What T06 must implement (when authorized)
- `GET /api/w/[workspaceId]/contributions`, read-only, active-member only, with `404` for non-members/cross-workspace.
- Query module deriving rows from approved artifact tables (D-15.2), reusing central visibility predicates in SQL; artifact is authoritative (no Activity-only reconstruction); no stored table.
- Filters: `paperId`, `topicId` (active topic subtree), `memberId`, `type`; cursor pagination with explicit `limit` cap 100 and stable ordering.
- Response fields per approved D-15.2/D-15.4/D-15.6 outcome: author attribution, visibility, paper, topic ids, reply count, deep link.
- Documented response contract and D-15 acceptance evidence.

### 6.2 What T06 must NOT implement
- No writes, no mutation endpoints, no share/unshare behavior (unshare is `APPROVED: KEEP DEFERRED`, G04 prohibited).
- No `Contribution` table or materialized projection; no `KnowledgeNode`, `Project`, `ResearchArea`, `Discussion`, `KnowledgeRelation`.
- No graph relations or graph traversal; no direct topic-anchored contributions (G03).
- No `Note`/`Finding` support unless separately approved (G01/G02 + D-15.2).
- No export, no notification, no UI, no feed redesign, no Activity-based reconstruction.
- No schema/migration change (expected: none).

### 6.3 Expected API changes
One new GET endpoint; no existing route contract changes. Feed API (`/api/activities`) already accepts `CONTENT_SHARED` and needs no T06 change.

### 6.4 Expected database changes
None. Any need for snapshots, nullable FKs, archive columns, or stored contributions would be a different task (T08/T09/G01/G02) and requires its own decision.

### 6.5 Expected UI changes
None. **T06/T07 boundary:** T06 owns the endpoint, query module, response contract and tests only. T07 owns badges, the author share control, contribution panel/page, filters in the UI, deep-link rendering, empty/loading/error states, en/zh copy, and Playwright UI flows. T07 is `BLOCKED` on T06 (`P3-ROADMAP.md` lines 158–172). Do not move UI work into T06 or backend query work into T07.

### 6.6 Dependencies
- **Earlier (technical, satisfied):** T01 visibility columns, T02 SQL-scoped reads, T03 visibility-aware moderation (read model must not loosen this), T04 contribution activity metadata, T05 the share transition that establishes artifact-authoritative visibility.
- **Product (unsatisfied):** D-15.2, D-15.4, D-15.6; plus D-15.3 for the final view.
- **Later:** T07 consumes the API; T10 audits visibility propagation across the new endpoint; T11 closes P3. T08/T09 are on a separate branch of the dependency graph and remain blocked by R-06/D-11 details.

---

## 7. Proposed test strategy (for the authorized implementation, not executed here)

1. **Unit:** query-module tests for predicate reuse, filter translation, cursor encode/decode, `limit` cap 100, stable ordering, reply aggregation rule once D-15.6 is approved, and topic-subtree invocation with `includeArchived: false`.
2. **Route:** `GET /api/w/[workspaceId]/contributions` with mocked `resolveApiWorkspace` and Prisma — member/owner/admin reads, non-member 404, archived workspace read allowed, cross-workspace 404, malformed `cursor`/`limit` 400; response contract (no body/quotedText/paths/credentials).
3. **Visibility matrix (SQL-level, gated real DB):** author sees own `PERSONAL`; other members, OWNER and ADMIN do not; WORKSPACE rows visible to all active members; comment thread inherits; counts/excerpts/deep links cannot leak hidden content; no existence leak via `total`/errors.
4. **Filters & pagination:** `paperId`, `topicId` (active descendants, archived root/topic behavior), `memberId`, `type`, combined filters; cursor stability across inserts; empty states; no duplicate rows; performance sanity at target data size.
5. **Static guards:** re-run `packages/db/tests/annotation-visibility.test.ts` (must remain green with the new query module), P2 migration guard, append-only guard, and add a guard that the new endpoint has no write methods and no `Contribution` table.
6. **Regression:** full `pnpm -r test`, `pnpm -r lint`, Prisma validate/status/diff, `git diff --check`; targeted Playwright only if T07 UI ships (not for T06). All DB tests must use a fresh disposable database.

---

## 8. Readiness verdict

**`BLOCKED`.**

The task is unambiguous, technically well-supported by existing components, and requires no schema change — but the authoritative documents explicitly mark it `BLOCKED` with "Do not start" and condition it on product decisions that remain `NEEDS PRODUCT OWNER APPROVAL`. Technical feasibility cannot substitute for those decisions.

### Unresolved conditions

| # | Condition | Type | Why it matters | Exact prerequisite |
|---|---|---|---|---|
| 1 | D-15.2 unresolved | **Product decision** | Determines which artifacts appear; annotations + top-level comments are a working assumption, not an approval. | Written Product Owner approval of the artifact-type set; G01/G02 decisions if `Note`/`Finding` are to count. |
| 2 | D-15.4 unresolved | **Product decision** | Determines whether attribution outlives Activity's 12-month pruning and what time window the listing covers. | Written Product Owner approval of the retention stance. |
| 3 | D-15.6 unresolved | **Product decision** | Determines whether replies are rows or only `replyCount`. | Written Product Owner approval of reply aggregation semantics. |
| 4 | D-15.3 unresolved | **Product decision** | Blocks the final contribution view; without it, reading interactions could be exposed or invented. | Written Product Owner confirmation that reading interactions remain personal. |
| 5 | Attribution snapshots absent (C-16/C-17) | **Technical prerequisite owned by T08** | Proposed `author.snapshot` shape cannot be honestly produced; current cascades erase departed authors' contributions. | R-06 approval + T08 implementation, **or** explicit acceptance that T06 renders current `User.name` only and defers snapshot display. Not a formal T06 gate in the roadmap. |
| 6 | T05 independent audit report absent | **Documentation/assurance gap** | No audit artifact accompanies the implemented prior task. | Optional: produce an audit or rely on the implementation report; not a formal gate. |

Conditions 1–4 are product decisions and are **hard blockers**. Conditions 5–6 are technical/assurance items to resolve at implementation time; they do not change the BLOCKED verdict.

---

## 9. Decisions requiring Product Owner approval (explicit list)

Required before P3-T06 may start:

1. **D-15.2** — artifact types: confirm annotations + top-level comments; decide `Note`/`Finding` inclusion (with G01/G02).
2. **D-15.4** — contribution-history retention horizon (artifact attribution persistence vs Activity's approved 12-month retention).
3. **D-15.6** — replies aggregated as `replyCount` on the top-level contribution, or separate contributions.
4. **D-15.3** — reading interactions remain personal and are not part of the shared contribution view.

Related but not T06 blockers (listed for completeness):

5. **G01 / G02** — `Note` / `Finding` entities (only if D-15.2 includes them).
6. **D-15.5 / G03** — direct topic-anchored contributions (out of core T06).
7. **R-06** — identity snapshot policy (blocks T08; affects author shape if T06 is asked to display snapshots).
8. **D-11 technical/legal details** — archival representation, admin visibility of archived personal content, legal erasure (blocks T09).

No decision status was changed, inferred, or promoted by this assessment.

---

## 10. Preservation and scope confirmation

- Only `docs/architecture/P3-T06-READINESS-REPORT.md` was created.
- No application code, Prisma schema, migration, test, configuration, or product decision document was modified.
- No commit, push, branch switch, reset, clean, or stash was performed.
- Branch and HEAD remain `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`.
- **P3-T06 implementation was NOT started. P3-T07 was NOT started.**
