# P3-T06 — Product Decisions Review and Recommendations

**Status:** `ANALYSIS COMPLETE — RECOMMENDATIONS ONLY, NOT APPROVED`
**Date:** 2026-11-28
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093` (unchanged)
**Scope:** product analysis only. No implementation, schema, migration, test, API, UI, or authoritative decision document was changed. P3-T06 and P3-T07 were not started.

---

## 1. Executive summary

P3-T06 is blocked by four open sub-decisions under D-15 (`P3-ROADMAP.md` §2 lines 140–154; `P3-T06-READINESS-REPORT.md` §1). The approved D-15 hybrid model settles only the *representation*: no `Contribution` table, attribution on typed artifacts, `Activity` as event history, and a read-only derived API (`P3-PRODUCT-DECISIONS.md` §2.5 lines 180–184). It does **not** settle which artifacts count, how long they remain listed, how replies appear, or whether reading activity is shared.

This review recommends, **for Product Owner approval only**:

| Decision | Recommended option (not approved) |
|---|---|
| **D-15.2** | Initial canonical set: **annotations + top-level comments** that are visible under D-02. Defer replies-as-rows, Notes, Findings, Reading Reports, reading interactions, saved papers, topic/classification edges, and system/AI-derived artifacts. |
| **D-15.4** | **Artifact-lifetime retention**: no independent contribution clock and no 12-month Activity cutoff; `Activity` pruning does not remove contributions. Snapshot/attribution guarantees depend on T08; departed personal archival depends on T09. |
| **D-15.6** | **Replies aggregated**, not independent rows: one top-level comment row with a visibility-filtered `replyCount`. |
| **D-15.3** | **Reading interactions stay personal**: no reading state, event, count, filter, or metadata in the shared Contribution View or Activity Feed. |

The recommendations are mutually consistent and require no T06 schema change. Two caveats must accompany approval: (1) durable attribution after user deletion cannot be delivered until T08/R-06, and (2) there is no stable annotation/comment deep-link convention yet, so T06 must define one in its response contract without changing schema.

---

## 2. Decision analysis format and status legend

Each decision below follows the required ten-part format.

**Legend**
- **EXISTING APPROVED** — decisions/statuses recorded in authoritative documents; not changed here.
- **RECOMMENDATION** — analysis prepared for this review; explicitly **not approved**.
- **REQUIRES PRODUCT OWNER APPROVAL** — the decision remains open until a written Product Owner decision is recorded in `P3-PRODUCT-DECISIONS.md` (which this report does not modify).

---

## 3. D-15.2 — Contribution artifact types

### 3.1 Existing authoritative definition
- `P3-ROADMAP.md` §2 T06 line 143: artifact types come from D-15.2; "annotations and top-level comments are the working assumption, **not a decision**"; `Note`/`Finding` only if G01/G02 are approved.
- `P3-PRODUCT-DECISIONS.md` §2.6 line 203: question and recommendation, status `NEEDS PRODUCT OWNER APPROVAL`.
- `P3-DOMAIN-MODEL.md` §3.9 line 204: proposed shape `artifactType` = `annotation|comment|note|finding`.
- `P0-product-decisions.md` §0V.5 line 139: Contribution is an attribution concept, not a parallel copy; §5 line 370–372 lists annotations/notes/findings as contribution artifacts in the broader plan.

### 3.2 Current status
`NEEDS PRODUCT OWNER APPROVAL` (`P3-PRODUCT-DECISIONS.md` §2.6 line 203; §5 line 457; §6 line 482). **No artifact set is approved.**

### 3.3 Relevant domain model evidence
- `Annotation` has `visibility` (default `WORKSPACE`), `sharedAt`, `authorId`, composite workspace-paper FK (`schema.prisma:643–669`); T01–T05 implemented visibility, read scoping, moderation, activity emission and the one-way share.
- `Comment` has no visibility column; effective visibility inherits from the annotation, paper-level threads are `WORKSPACE` (`P3-DOMAIN-MODEL.md` §3.5 line 141, §6.2 lines 352–363; `packages/core/src/visibility.ts:31–68`). Sharing an annotation publishes its whole thread; comments cannot be shared independently.
- `Note`/`Finding` are proposed gated entities (G01/G02; `P3-DOMAIN-MODEL.md` §3.11–3.12, `P3-ROADMAP.md` §3 lines 252–282). No `Note` or `Finding` model exists in `schema.prisma`.
- `ReadingStateRecord` (schema 718–731) is a per-user reading state with no visibility or `sharedAt`; `ReadingActivity` is a distinct concept, not a knowledge node (`P0` §0V.5 lines 134–135).
- Reading Reports belong to the **proposed** Phase 5 (`DEVELOPMENT_ROADMAP.md` §Phase 5 lines 94–104; `P3-ARCHITECTURE-RECONCILIATION.md` line 67); no `ReadingReport` model exists.
- R-05 makes `Topic` the only hierarchy; no `KnowledgeNode` may be introduced (`P3-ARCHITECTURE-RECONCILIATION.md` C-07).

### 3.4 Alternatives considered

| Candidate | Meaningful research contribution? | Workspace-visible semantics | Reliable author attribution | Stable deep link | Safe filter/paginate | Depends on other tasks |
|---|---|---|---|---|---|---|
| **Annotations** | Yes — a member's annotation at a paper location (`P0` §0V.5 line 136). | Yes: D-02 visibility, default WORKSPACE, author-only PERSONAL, T05 explicit share. | `authorId` non-null today; durable snapshot only after T08/R-06. | Paper page exists; **no stable annotation anchor** — selection is client-side `scrollToId` (`pdf-annotator.tsx:801`). T06 response must define a link format. | Yes: workspace/paper/topic/author/createdAt/id; central predicates in SQL. | T01/T02/T04/T05 done; T08 for snapshots. |
| **Top-level comments** | Yes — research discussion; roadmap's working assumption. | Derived from thread; no independent column; cannot be shared separately. | `authorId` non-null; same T08 caveat. | Same anchor gap; deep link to thread root only. | Yes, if "top-level" is defined as `parentId IS NULL` and replies are aggregated (D-15.6). | T02/T04/T05 done; D-15.6 must be approved first. |
| **Comment replies** | Mixed — conversational, but may contain research signal. | Inherit thread visibility; a share publishes others' replies (`P3-DOMAIN-MODEL.md` §6.2 line 362). | `authorId` exists, but crediting a reply author with a row in another member's thread conflicts with thread ownership semantics. | No direct anchor; only via root thread. | Would require reply-specific filters and dedup; pagination noise. | D-15.6; recommend exclusion as rows. |
| **Notes** | Yes, but hypothetical in this codebase. | Proposed D-02 visibility; not implemented. | Proposed author + snapshot; not implemented. | None. | Not possible until entity exists. | **G01 + D-15.2** approval and tasks. |
| **Findings** | Yes, but hypothetical; provenance semantics unapproved. | Proposed visibility; not implemented. | Proposed; not implemented. | None. | Not possible until entity exists. | **G02 + D-15.2** approval and tasks. |
| **Reading Reports** | Potentially, but only a proposed Phase 5 concept with no implementation or publish flow. | None implemented; explicit publish flow is a Phase 5 proposal. | None. | None. | Not possible. | Separate future roadmap decisions. |
| **Reading interactions (`ReadingStateRecord`/`ReadingActivity`)** | Engagement signal, not a research artifact (`P0` §0V.5 lines 134–135). | No visibility model; personal by definition. | `userId` is personal state, not contribution attribution. | None. | Would expose private behavior. | D-15.3 (recommend exclusion). |
| **Saved papers (`WorkspacePaper`), topic/classification links, labels, tasks, digests, AI outputs** | Library/derived metadata, not member-authored research artifacts. | Shared by design or system-owned; no D-02 visibility. | `importedById` nullable `SetNull`; system rows have no author. | Paper/topic routes exist, but semantics differ. | Technically queryable but would change the product meaning of "contribution". | New product decision beyond D-15.2. |

### 3.5 Recommended option (not approved)
**Initial canonical set: annotations and top-level comments only**, limited to rows visible to the viewer under D-02 (WORKSPACE rows for all active members; PERSONAL rows only for their author). Everything else is deferred.

### 3.6 Rationale
These are the only existing artifact types with (a) implemented D-02 visibility semantics, (b) member attribution, (c) an anchor to `WorkspacePaper` and therefore to the P2 topic substrate, and (d) T04 activity semantics consistent with "shared contributions only". They match the roadmap's working assumption while leaving the decision to the Product Owner. Deferred types either do not exist, lack a visibility/publish model, are personal by design, or would silently expand scope into G01/G02/G03/Phase 5.

### 3.7 Implementation consequences
- UNION over exactly two artifact tables; `artifactType` values limited to `annotation` and `comment` (top-level comment).
- `paperId`, `topicIds` (via `WorkspacePaperTopic` and active subtree), `memberId` (top-level author), `type`, cursor, `limit <= 100`.
- Author attribution from current `User` row; **no snapshot field** until T08 — must not claim snapshot permanence.
- `deepLink` format must be defined by T06's response contract; no schema change.
- No `excerpt`/body/quoted text returned initially: the roadmap requires attribution, visibility, paper, topics, reply count and deep link, not content; omitting content minimizes leak risk.

### 3.8 Dependencies
Satisfied: T01, T02, T04, T05. Required decision: D-15.2. Related: D-15.6 (reply aggregation), T08/R-06 (snapshots), T09/D-11 details (archived personal content), T07 (UI), G01/G02 if scope later expands.

### 3.9 Risks
- Product under-counting: Notes/Findings would be absent until G01/G02 and a D-15.2 amendment.
- Reply authors receive no separate listing row (see D-15.6).
- Missing annotation/comment anchor risks a misleading `deepLink` if T06 invents one without product review.
- Saved papers and tasks may be expected by users; explicitly document exclusion as interim scope.

### 3.10 Exact proposed decision wording
> **D-15.2 (proposed):** "For the initial P3 Contribution View, the canonical artifact set is annotations and top-level comments (`parentId IS NULL`) that are visible to the viewer under D-02. Replies are represented only by an aggregated count. Notes, Findings, Reading Reports, reading interactions, saved papers, topic/classification edges, and system or AI-derived artifacts are not contributions in this release. Note/Finding inclusion requires separate G01/G02 and D-15.2 approval. No `Contribution` table is introduced."

---

## 4. D-15.4 — Contribution retention horizon

### 4.1 Existing authoritative definition
- `P3-PRODUCT-DECISIONS.md` §2.6 line 205: "Is contribution history retained beyond Activity's 12 months?" Recommendation: artifact attribution persists while the artifact exists; Activity follows approved D-08b.
- `P0-product-decisions.md` §0A line 42 (**EXISTING APPROVED** D-08b): 12 months Activity / 24 months Audit / 30-day workspace recovery; cleanup operational, no automatic purge.
- `P0` §3.4 line 467/472: Activity is not immutable, may be pruned; personal content emits nothing; only the share event is emitted.
- `P3-ROADMAP.md` T06 line 143: retention follows D-15.4 once approved; line 144 forbids Activity-only reconstruction.
- `P3-PRODUCT-DECISIONS.md` §3.0 lines 213–238 (**EXISTING APPROVED** D-11 policy): retain and archive departed members' personal content, no reassignment, preserve attribution; technical/legal details still open.

### 4.2 Current status
`NEEDS PRODUCT OWNER APPROVAL` for D-15.4; D-08b and the D-11 product policy are **approved**.

### 4.3 Relevant domain model evidence
- `ContributionView` is ephemeral: "never persisted as truth"; "must not be used to reconstruct content after it is hidden or deleted" (`P3-DOMAIN-MODEL.md` §3.9 lines 203–210).
- The hybrid model's historical-preservation rationale: Activity retention is only 12 months, so artifacts, not events, must hold durable attribution (`P3-PRODUCT-DECISIONS.md` lines 123–124, 160).
- Current `Annotation.author`/`Comment.author`/`Activity.actor` are non-null `onDelete: Cascade` (schema 662, 708, 796); no snapshots exist (C-16/C-17 in `P3-ARCHITECTURE-RECONCILIATION.md` lines 210–225). T08 (R-06) owns the fix.
- `WorkspacePaper.state = archived` preserves annotations/comments; `Topic.archivedAt` hides archived topics from navigation; the approved D-11 policy governs departed personal content, with representation unresolved.

### 4.4 Alternatives considered

| Alternative | Pros | Cons | Verdict |
|---|---|---|---|
| **A — Apply Activity's 12-month cutoff to contributions** | Bounded query size; simplest data-minimization story; aligns with feed retention. | Wrong source of truth: canonical artifacts still exist after Activity pruning; hides real research contributions after 12 months; conflicts with "no Activity-only reconstruction" and historical attribution; would require reading Activity, which is forbidden as the listing source. | Reject |
| **B — Artifact-lifetime retention (no independent clock)** | Canonical artifacts are authoritative; shared state updates immediately on T05 share; pruning of events does not erase research history; no schema change; visibility filtering at SQL level already bounds exposure. | List grows with workspace history; attribution still fragile until T08; archived personal-content behavior unresolved until T09; performance must be tested. | **Recommend** |
| **C — Persist a retention/snapshot table of contributions** | Could decouple display history from artifact deletion. | Introduces a `Contribution`-like store, forbidden by D-15.1 and T06 exclusions; requires schema changes and duplicate-truth reconciliation. | Reject |

### 4.5 Recommended option (not approved)
**Alternative B.** The Contribution View reflects the lifetime of the underlying canonical artifact, subject to current visibility and authorization. No independent retention period, no time-window cutoff, and no dependency on Activity retention.

### 4.6 Rationale
Activity is an event log with a prunable 12-month operational policy; artifacts are the canonical research record. Applying event retention to artifacts would erase valid contributions merely because their event rows were pruned. Historical attribution is an approved D-15/D-11 concern and is only durable once T08 supplies snapshots, but T06 must not preempt that work. Data minimization is achieved by SQL visibility scoping, field allowlisting and pagination, not by hiding still-existing artifacts.

### 4.7 Implementation consequences
- No `createdAt >= now() - 12 months` filter in T06; `createdAt` is used only for ordering/cursor.
- Deleted artifacts (or artifacts whose workspace is purged) cease to appear; hidden PERSONAL artifacts never appear to non-authors.
- No Activity reads in the query module; no new purge job; no schema change.
- Document current limitation: user deletion today cascades authored rows, so durable attribution awaits T08/R-06; archived personal content awaits T09/D-11 details.

### 4.8 Dependencies
Approved prerequisites: D-08b (12-month Activity), D-11 product policy, D-15/D-15.1. Required decision: D-15.4. Technical follow-ups: T08/R-06 (snapshots/FK), T09/D-11 details (archived personal content), operational Activity cleanup (existing policy, no T06 change).

### 4.9 Risks
- Unbounded growth of the listing over time; mitigation: cursor pagination cap 100 and performance sanity tests at target data size.
- Users may expect "deleted = still in history"; the approved hybrid model deliberately does not reconstruct deleted content.
- Departed members' personal content: until T09 defines archival representation/retrieval, the safe default is that no additional archived rows are listed.

### 4.10 Exact proposed decision wording
> **D-15.4 (proposed):** "The Contribution View has no independent retention clock. A contribution remains listed for the lifetime of its canonical artifact, subject to D-02 visibility and authorization. Pruning of `Activity` rows after 12 months (D-08b) does not remove contributions, and contributions are never reconstructed from `Activity`. Deleted artifacts are no longer listed. Durable attribution after user deletion and the treatment of archived personal content of departed members are governed by T08/R-06 and T09/D-11 respectively; until those are implemented, current limitations are documented. T06 introduces no retention table or purge behavior."

---

## 5. D-15.6 — Reply representation

### 5.1 Existing authoritative definition
- `P3-PRODUCT-DECISIONS.md` §2.6 line 207: "Are replies separate contributions?" Recommendation: no; aggregate `replyCount` on the thread's top-level contribution. Status open.
- `P3-ROADMAP.md` T06 line 143: response includes `reply count`; "reply aggregation and retention follow D-15.6/D-15.4 once approved".
- `P3-DOMAIN-MODEL.md` §3.9 line 204 lists `replyCount`; §6.2 lines 352–363 define thread inheritance and that a share publishes all replies.
- `packages/core/src/visibility.ts` `visibleCommentWhere` covers annotation threads and paper-level threads; `effectiveCommentVisibility` fails closed.

### 5.2 Current status
`NEEDS PRODUCT OWNER APPROVAL`. Neither "reply as row" nor "aggregate" is approved; the existing table entry is only a recommendation.

### 5.3 Relevant domain model evidence
- Comments have no visibility column; replies inherit `annotationId`, so a share publishes other members' replies together with the author's annotation (`P3-DOMAIN-MODEL.md` §3.5 line 148, §6.2 line 362).
- Existing filtered counts use `_count.replies: { where: visibleCommentWhere(viewerId) }` in comment detail routes; there is no whole-thread server-side aggregation helper (UI counts client-side).
- P3-T04's audit documents mutation-level emission: a nested first comment emits only `ANNOTATION_CREATED`, and cascaded comment deletions emit no `COMMENT_DELETED` — event counts do not map to rows.

### 5.4 Alternatives considered

| Dimension | **A — Replies as independent rows** | **B — Aggregate into parent (`replyCount`)** |
|---|---|---|
| Research signal vs noise | Captures every reply, including substantive follow-ups; also surfaces conversational noise. | Keeps the listing to discussion starts; research signal is clearer. |
| Contribution attribution | Gives reply authors direct credit, but in a thread whose visibility is controlled by another member's annotation. | Reply authors are credited on the `Comment` row inside the thread; T07 can display thread participants. Less discoverable in the listing. |
| Pagination | More rows, unstable under replies; requires dedup/thread grouping to avoid double-counting. | One row per thread; simple stable cursor. |
| Filtering | `memberId` could match repliers; complicates "who contributed" semantics. | `memberId` matches the top-level author only; explicit and predictable. |
| Deep linking | Needs a reply-level anchor that does not exist. | Link to the thread root; consistent with D-15.2's deep-link caveat. |
| Query complexity | Extra UNION branch or self-join; visibility-filtered reply counts still needed; duplicate-item risk. | Single top-level branch plus filtered `replyCount`; matches roadmap's "no duplicate items". |
| Future extensibility | Locks replies into row semantics early; harder to retract later. | Can be revisited with a later D-15.6 amendment if reply-level credit is wanted; no schema change now. |

### 5.5 Recommended option (not approved)
**Alternative B** — replies are not independent contribution rows. The listing contains the top-level comment with a `replyCount` computed from replies visible to the viewer.

### 5.6 Rationale
Research contribution history is best represented by discussion starts; replies are part of the thread and remain fully available there. Aggregation avoids duplicate rows, unstable pagination, privacy-sensitive counts of hidden replies, and a reply-level deep link that the codebase does not support. The trade-off — reply authors are not listed as separate contributors — is acceptable for the initial version and can be revisited without schema changes.

### 5.7 Implementation consequences
- `type` filter values limited to the D-15.2 set; no `reply` artifact type.
- Top-level defined as `parentId IS NULL` (thread root), spanning paper-level (`annotationId IS NULL`) and annotation-thread roots.
- `replyCount` must be computed in SQL using the central visibility predicate so hidden PERSONAL replies cannot inflate or leak counts; no body/quoted text in the response.
- Deep link targets the thread root; T07 renders replies in the thread UI.
- No schema change; no per-reply Activity or AuditEvent.

### 5.8 Dependencies
D-15.2 approval (canonical set), T02 visibility predicates, T05 share semantics (thread publish), T07 UI for thread display. No dependency on T08 for the count itself, but author display still depends on current `User` rows until T08.

### 5.9 Risks
- Reply authors lose direct listing discoverability; document explicitly.
- Ambiguity if "replyCount" is read as all replies vs visible replies: proposed wording fixes it as **visible** replies.
- Counting hidden replies would be an existence leak; must be caught by tests.

### 5.10 Exact proposed decision wording
> **D-15.6 (proposed):** "Replies are not independent contributions in the initial Contribution View. Each comment thread appears once, represented by its top-level comment (`parentId IS NULL`), with `replyCount` equal to the number of replies visible to the viewer under D-02. Replies remain in the thread with their own authors and no separate contribution rows, reply-only filters, or reply-level activity are introduced. This may be revisited by a later amendment to D-15.6."

---

## 6. D-15.3 — Reading interactions

### 6.1 Existing authoritative definition
- `P3-PRODUCT-DECISIONS.md` §2.6 line 204: "Are reading interactions shared?" Recommendation: no; `ReadingStateRecord` stays personal; only explicit shares enter the feed. Open.
- `P0-product-decisions.md` §0V.5 line 141 (**EXISTING APPROVED** product direction): "Opening a paper must not automatically mean the member has read or completed it… Personal reading interactions are not emitted to the shared Activity Feed; only explicitly shared contributions are."
- `P0` §0V.5 lines 134–135: `ReadingProgress` maps to existing `ReadingStateRecord`; `ReadingActivity` is a distinct activity concept, not a knowledge node.
- `P0` §3.4 line 472 (D-08): no Activity for PERSONAL content; the share event is the auditable transition.

### 6.2 Current status
`NEEDS PRODUCT OWNER APPROVAL`; documented as blocking the final T06 view (`P3-DECISION-RATIFICATION-REPORT.md` §7 line 228). T04 is unaffected because it emits no reading activity.

### 6.3 Relevant domain model evidence
- `ReadingStateRecord` schema 718–731: `userId`, `state`, workspace/paper FKs, unique `(workspaceId, paperId, userId)`, no `visibility`, no `sharedAt`, no author attribution semantics.
- No reading-state share endpoint exists; T05's share applies only to annotations (`P3-T05-IMPLEMENTATION-REPORT.md` §2).
- ADR-019 (`ARCHITECTURAL_DECISIONS.md` line 158) and `P1-T08` §18.2 line 702 both state personal interactions are not emitted to the shared feed.

### 6.4 Alternatives considered

| Alternative | Pros | Cons | Verdict |
|---|---|---|---|
| **A — Include reading state/events as contributions (rows or counts)** | Shows engagement; could help "who studied what". | Directly contradicts P0 §0V.5 and D-08; exposes private behavior; no visibility model, no explicit publish, no deep link, no contribution attribution; would require new Activity types and schema/visibility work. | Reject |
| **B — Exclude entirely; keep personal** | Honors privacy expectations and the D-02 boundary; no schema change; no leak via counts/filters/metadata; consistent with D-15.2 canonical set. | Engagement is not visible in the contribution view; future demand needs a new decision. | **Recommend** |
| **C — Include only explicitly published reading reports** | Could satisfy future collaboration needs. | No `ReadingReport` model or publish flow exists (Phase 5 is `PROPOSED`); would require G/roadmap decisions and new tasks. | Defer |

### 6.5 Recommended option (not approved)
**Alternative B** — reading interactions remain strictly personal and never enter the Contribution View, Activity Feed, filters, counts, or metadata. Publishing requires a separate Product Owner decision and a future implementation; none is part of T06.

### 6.6 Rationale
The existing visibility model applies to contribution artifacts, not to reading state. Reading a paper is a private act; P0 explicitly warns that opening a paper must not imply read/completed, and D-08 forbids emitting personal reading activity. An explicit share of an annotation already publishes the research artifact without disclosing reading state. Exclusion is the only option that preserves the personal/workspace boundary without new schema or new actions.

### 6.7 Implementation consequences
- T06 query module must not read `ReadingStateRecord` or any reading event; no `readBy`/`readingState` fields, filters, or aggregates.
- Static/unit tests should assert absence of reading tables/fields in the contributions path; feed behavior remains unchanged.
- T06 needs no new `ActivityType`; T07 copy must not imply reading is shared (UI work, later task).
- Future publishing would need a new visibility model, share action, decision, and task — not a silent T06 extension.

### 6.8 Dependencies
Required decision: D-15.3. Related: D-15.2 (canonical set), D-08 (no personal activity), T07 copy (later). No schema change in T06; T08/T09 do not affect this recommendation.

### 6.9 Risks
- Product may later want shared reading progress; that requires explicit approval, not inference.
- Accidental leakage via derived counts (e.g. "N members read this") must be guarded in tests.

### 6.10 Exact proposed decision wording
> **D-15.3 (proposed):** "Reading interactions, including `ReadingStateRecord` state and reading-activity events, are personal and must not appear in the Contribution View, Activity Feed, filters, counts, or metadata. Opening or reading a paper never implies a shared contribution. Only artifacts with approved D-02 visibility semantics and an explicit author action enter the shared contribution layer. Publishing reading interactions requires a separate Product Owner decision and implementation; none is part of P3-T06."

---

## 7. Cross-decision consistency review

| Interaction | Consistency check | Result |
|---|---|---|
| D-15.2 → D-15.4 | Artifact-lifetime retention applies to the canonical set defined by D-15.2; no second source of truth. | Consistent: annotations/comments live as long as their rows; no Activity cutoff. |
| D-15.2 → D-15.6 | Top-level comments are in the set; replies are represented by count, so no extra artifact type is created. | Consistent, provided "top-level" = `parentId IS NULL` (stated in both wordings). |
| D-15.3 → D-15.2 | Reading interactions are excluded from the canonical set; no visibility/share model exists for them. | Consistent. |
| D-15.3 → D-15.4 | Personal reading never ages into a shared set; retention applies only to canonical artifacts. | Consistent. |
| D-15.4 → "no Activity-only reconstruction" | Retention anchored on artifacts, not events; Activity pruning is irrelevant to listing. | Consistent with T06 exclusion (roadmap line 144). |
| D-15.6 → privacy | `replyCount` counts only visible replies, so sharing a personal thread cannot expose hidden replies. | Consistent with D-02a and T02. |
| D-02d (approved keep-deferred) → all four | Share is one-way; visibility is monotonic. No unshare behavior is implied by retention or aggregation. | Consistent. |
| D-11 product policy → D-15.4 | Departed members' personal content must be retained/archived, but T06 has no schema change and no approved archival representation. | **Hidden dependency:** default listing uses current visibility only; archived personal content is not listed until T09/D-11 details are approved. Must be documented as a limitation. |
| R-06 → `author {id, name, snapshot}` | Proposed domain-model shape includes a snapshot that does not exist in schema; T08 owns it. | **Hidden dependency:** T06 must render current `User.name` only and must not imply durable snapshots. |
| Topic filter → archived topics | `getTopicSubtreeIds` excludes archived topics by default; T06 must use active descendants. | Technically supported; no product contradiction. |
| Archived papers (`WorkspacePaper.state = archived`) → listing | Existing contribution routes do not filter by paper state; no P3 decision says whether archived-paper contributions should be listed. | **Open clarification:** recommended that T06 follow current visibility semantics (archived paper rows remain readable) and flag the behavior for Product Owner confirmation if different treatment is desired. Do not silently invent an exclusion rule. |
| Deep link → no stable annotation/comment anchor | D-15.2/D-15.6 require a `deepLink`, but no URL scheme exists. | **Technical gap:** T06 must define the response-contract format (paper page plus artifact id) without schema changes; product review of the format is advisable at contract time, not a product decision now. |

No contradiction among the four recommendations was found. The hidden dependencies are implementation/task dependencies (T08, T09, T07) or technical gaps (deep link, archived-paper semantics), not conflicting product rules.

---

## 8. Recommended initial Contribution View scope

| Aspect | Recommended scope |
|---|---|
| Artifact types | Annotations and top-level comments (`parentId IS NULL`) visible under D-02. |
| Fields | `id`, `artifactType`, `paperId`, `paperTitle`, `topicIds`, `author { id, name }`, `visibility`, `createdAt`, `deepLink`, `replyCount`. No excerpt/body/quoted text, no share actor, no reading data, no snapshot field. |
| Filters | `paperId`, `topicId` (topic + active descendants), `memberId` (top-level author), `type`, `cursor`, `limit` cap 100. |
| Authorization | Active member; `404` for non-members/cross-workspace; PERSONAL only for author; archived workspace read-only; SQL-level predicates only. |
| Retention | Artifact lifetime; no 12-month cutoff; no Activity reads; no purge. |
| Replies | Aggregated as visibility-filtered `replyCount`; no reply rows. |
| Schema/UI | None in T06; T07 owns UI. |
| Explicitly out | Replies-as-rows, Notes, Findings, Reading Reports, reading interactions, saved papers, topic edges, labels, tasks, digests, AI-derived artifacts, export, writes, graph relations, unshare. |

---

## 9. Product Owner approval checklist

- [ ] **D-15.2** — approve the proposed artifact-type wording in §3.10.
- [ ] **D-15.4** — approve the proposed retention wording in §4.10.
- [ ] **D-15.6** — approve the proposed reply-representation wording in §5.10.
- [ ] **D-15.3** — approve the proposed reading-interaction wording in §6.10.
- [ ] Optional clarification (not a T06 gate): confirm whether contributions on archived papers should remain listed under current visibility rules, or require a separate rule.
- [ ] Optional clarification (contract-level): review the `deepLink` format proposed in T06's response contract.

**Not requested for T06 approval (separate decisions/tasks):** R-06 identity snapshots (T08), D-11 technical/legal details (T09), G01 `Note`, G02 `Finding`, D-15.5/G03 direct topic contributions, D-02d unshare reversal (approved keep-deferred; not reopened).

P3-T06 remains `BLOCKED` until the first four items are approved. These recommendations are **not** decisions; `P3-PRODUCT-DECISIONS.md` was not modified.

---

## 10. Remaining technical dependencies

1. **T08 / R-06** — author and actor snapshots, nullable non-cascading FKs; required before durable attribution after deletion can be claimed. T06 must not add schema.
2. **T09 / D-11 technical details** — archival representation, retrieval and administrator visibility of departed members' personal content; default T06 behavior is current visibility only.
3. **T07** — badges, share control, contribution panel, filters, i18n and Playwright flows; no backend work moves into T07.
4. **Deep-link convention** — no stable annotation/comment URL anchor exists; T06 must define a response-contract format without schema changes.
5. **Cursor implementation** — no HTTP cursor encoder exists; T06 must build stable ordering/tie-breaks with `limit <= 100`.
6. **Static guard coupling** — `packages/db/tests/annotation-visibility.test.ts:259–329` requires central visibility predicates inside every annotation/comment read; the query module must comply.
7. **Topic filter** — reuse `packages/db/src/topic-graph.ts:403–430` `getTopicSubtreeIds` with active-only mode; do not use `listPapersForTopic` (exact topic only).
8. **Performance/leak tests** — visibility-filtered counts, no duplicate rows, no personal content in `replyCount`/`deepLink`/metadata; real disposable PostgreSQL tests.
9. **Archived papers/topics** — confirm behavior against the current read semantics and document it in the T06 contract.

---

## 11. Preservation and scope confirmation

- Only `docs/architecture/P3-T06-PRODUCT-DECISIONS-REVIEW.md` was created.
- No application code, Prisma schema, migration, test, API, UI, or authoritative decision document was modified.
- No commit or push; no branch switch, reset, clean, or stash.
- Branch and HEAD remain `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`.
- **P3-T06 implementation and P3-T07 implementation were not started.**
