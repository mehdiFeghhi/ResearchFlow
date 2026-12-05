# P3 — Product Decisions

**Status:** Decision record. The four sub-decisions approved on 2026-11-28 are recorded in §0 and §2.7; P3-T06 is `COMPLETE WITH DOCUMENTED LIMITATIONS` (`P3-T06-IMPLEMENTATION-REPORT.md` §14). The 2026-11-28 Product Owner authorization for T06 completion and T07 dependencies is recorded in **§8**, which governs the T07 gate. This document itself changes no schema or configuration.
**Date:** 2026-11-26 (sub-decision approvals recorded 2026-11-28)
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`

> **This document records approvals; it does not create them.** The explicit Product Owner decisions of 2026-11-26 are recorded in §0. Everything else remains `PROPOSED`, `DEFERRED`, or `NEEDS PRODUCT OWNER APPROVAL`. Recommendations are labelled as recommendations and remain distinguishable from approvals. Historical analysis below is preserved; where an older line still says `PROPOSED` / `NEEDS PRODUCT OWNER APPROVAL` for a decision listed in §0, §0 governs.
>
> **Later delivery scope note (2026-12-03):** this P3 record predates Research Library L1a and does not govern its access scopes. L1a is **`PASS` for WORKSPACE-only**; `PRIVATE` is **not activated** and `TASK_PARTICIPANTS` is **not implemented** (L1b not ready/not authorized pending a finalized `TaskManager` representation). P4 is **`CLOSED WITH DOCUMENTED GATE`** (T06 decision-gated/not started). Roadmap Phase 5 (Reading Reports/Findings/Discussions) is **`PARTIAL`**: the citation/conversation substrate is absent and citation/AI-answer publishing is blocked. The Knowledge Graph (`P5`/`P6` vision, `D-12`–`D-19`) remains **`PROPOSED`** and unimplemented. See `SECURITY_DESIGN.md` §12, `P4-CLOSURE-REPORT.md` and `P5-CLOSURE-REPORT.md`.

Related: `P3-ARCHITECTURE-RECONCILIATION.md`, `P3-DOMAIN-MODEL.md`, `P3-ROADMAP.md`, `P3-DECISION-RATIFICATION-REPORT.md`.

---

## 0. P3 Product Owner approval record (2026-11-26)

> **Status: explicit Product Owner decisions recorded.** This section is authoritative for the decisions it lists. It does not promote any other decision. No approval is inferred from a recommendation.

| Decision | Recorded status | Scope / notes |
|---|---|---|
| **R-01 — P3 name and scope** | `APPROVED` | Official phase name: **P3 — Collaboration & Research Contributions**. Authoritative scope is the collaborative paper workspace and research contribution functionality in the reconciled P3 documentation. The capability roadmap remains a separate planning axis. |
| **R-05 — Knowledge architecture** | `APPROVED` | `Topic` is the authoritative knowledge organization substrate. Use the existing P2 `Topic`, `TopicRelation`, `WorkspacePaperTopic`, and hierarchy/classification integration. Do not reintroduce `KnowledgeNode`. Do not create a parallel knowledge hierarchy. |
| **D-15 — Contribution semantics** | `APPROVED` (hybrid model) | No independent `Contribution` database table. Attribution is stored on typed domain artifacts. `Activity` represents events, not authoritative ownership. A read-only API derives cross-artifact contribution views. The distinction between **historical attribution**, **artifact ownership**, and **current access permissions** must be preserved. |
| **D-15.1 — No stored `Contribution` entity** | `APPROVED` (direct consequence of D-15) | No `Contribution` table; contribute views are derived. |
| **D-15.2 — Contribution artifact types** | `APPROVED` (2026-11-28) | Initial canonical set: workspace-visible annotations and workspace-visible top-level comments only. Replies-as-rows, Notes, Findings, Reading Reports, reading and saved-paper interactions, and system/AI-derived artifacts are excluded. New artifact types require explicit approval and the relevant domain prerequisites. See §2.7. |
| **D-15.3 — Reading interactions** | `APPROVED` (2026-11-28) | Reading interactions remain personal. The Contribution View and its API expose no reading state, events, counts, filters, or metadata. Publishing requires an explicitly approved sharing mechanism. See §2.7. |
| **D-15.4 — Contribution retention horizon** | `APPROVED` (2026-11-28) | Contribution visibility follows the lifecycle of its canonical artifact. No independent contribution retention clock and no automatic 12-month cutoff; `Activity` pruning must not remove or invalidate contributions. Existing legal, privacy, deletion, and archival policies are not overridden. See §2.7. |
| **D-15.6 — Reply representation** | `APPROVED` (2026-11-28) | Replies are aggregated into their parent top-level comment through a visibility-filtered `replyCount`; they are not independent Contribution rows. See §2.7. |
| **R-04 / D-02d — Unshare** | `APPROVED: KEEP DEFERRED` | Do not implement unshare reversal or `WORKSPACE → PERSONAL` transitions in the initial P3 implementation. Do not introduce speculative visibility-transition behavior. |
| **D-11 / R-02 — Departed member content lifecycle (product policy)** | `APPROVED` (2026-11-26) | Retain personal content; archive it; do not transfer or reassign ownership; revoke Workspace access immediately; preserve historical attribution; never cascade-delete historical contributions. See §3.0. |

**Not covered by this approval (remain unresolved):**

- **D-11 / R-02 technical & legal details** — legal erasure/data protection; exact archival representation and retrieval; whether archived personal content is visible to Workspace administrators; anonymization; foreign-key/deletion strategy. The reassign-vs-archive question is **resolved in favor of archive**.
- **R-06 — Identity snapshot implementation policy** — whether the proposed snapshot changes correctly implement D-08/D-11; see `P3-DECISION-RATIFICATION-REPORT.md` §4 and `P3-D11-FINAL-DECISION-REPORT.md` §4.
- **D-15.5 — Direct topic contributions** — remains open. D-15.2, D-15.3, D-15.4, and D-15.6 were approved on 2026-11-28 (§0, §2.7).
- **G01/G02/G03** — `Note`, `Finding`, and direct topic-anchored contributions.
- **D-12–D-14, D-16–D-19** — P5/P6 vision decisions.

**Consequence (as of 2026-11-26; updated by §8):** P3 was not fully approved at that time. The implementation scope was P3-T01–P3-T06: T01–T05 depend only on the 2026-11-26 approvals, and T06 was authorized by the four sub-decisions approved on 2026-11-28. P3-T07 and later tasks were blocked then; **§8 (2026-11-28) authorizes T06 completion and T07 implementation and clarifies that R-06 / D-11 technical details / D-15.5 / G01–G03 do not independently gate T07** (T08/T09 remain gated by R-06 and D-11 details).

---

## 1. What is already approved and constrains P3

P3 inherits the following from `P0-product-decisions.md` §0A (Product Owner approval record, 2026-11-22). These are **not** reopened here:

| ID | Approved direction | P3 relevance |
|---|---|---|
| D-02 | Two visibility levels `PERSONAL` / `WORKSPACE` | P3 implements the physical model |
| D-02a | Personal content readable only by author; OWNER/ADMIN get no automatic access | P3 read enforcement |
| D-02b | New content defaults to `WORKSPACE`; existing content backfilled as `WORKSPACE` | P3-T01 backfill |
| D-02c | Sharing is explicit and auditable (`Activity` + `AuditEvent`) | P3-T05 |
| D-02e | Visibility applies per-resource, not indiscriminately | P3 domain model |
| D-07 | Workspace-scoped records + composite tenant FKs | P3 schema |
| D-08 / D-08a | Two-log model; append-only audit; actor snapshots | P3 activity/audit |
| D-09 / D-09a | Route-authoritative workspace context; 404 for non-members | P3 routes |
| D-11 (principle) | Retain author snapshot; do not cascade-delete contributions; reassign or archive personal content | P3-T08/T09 |
| D-11 (final lifecycle policy) | Retain + archive personal content; no reassignment; revoke access; preserve attribution | `APPROVED` 2026-11-26 (see §3.0) |
| D-03a (technical) | Generic self-referencing `KnowledgeNode` for P2 | **RATIFIED DEVIATION (R-05, 2026-11-26):** `Topic` is authoritative; no `KnowledgeNode` |
| R-01 | P3 = Collaboration & Research Contributions | `APPROVED` 2026-11-26 (see §0) |
| D-15 | Attribution + Activity hybrid; no `Contribution` table | `APPROVED` 2026-11-26 (see §0) |
| D-02d | Unshare reversal | `APPROVED: KEEP DEFERRED` 2026-11-26 (see §0) |

**Not approved:** D-12–D-14, D-16–D-19 (P5/P6 vision), D-03b, D-04b, D-05b, the D-11 technical/legal details (R-02 remainder), the R-06 snapshot policy, and D-15.5. D-15.2, D-15.3, D-15.4, and D-15.6 were **APPROVED on 2026-11-28** (§0, §2.7). D-02d is **APPROVED: KEEP DEFERRED** (it remains unimplemented by decision, not unresolved). **D-10b is no longer in this list:** the Product Owner approved embedding persistence Option C on 2026-11-30 (P0 §0D.3; `PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §0.1). It remains outside P3 scope and does not complete any P3 task.

---

## 2. D-15 — Research Activity & Contribution Semantics

### 2.1 Current status and exact question

| Source | Status |
|---|---|
| `P0` §2 (line 292) | `PROPOSED` — "Research Activity & Contribution layer with distinct ReadingProgress / ReadingActivity / Annotation / Note / Finding / Contribution concepts" |
| `P0` §15.1 (line 944) | `NEEDS PRODUCT OWNER INPUT` — "whether `Contribution` is an entity or an attribution/Activity projection" |
| `ARCHITECTURAL_DECISIONS.md` ADR-019 | Proposed; "Contribution as attribution + Activity Feed entries — not a parallel copy" |
| `P1-T08` §18.2 | P3 must settle the "Contribution attribution approach" |
| **Product Owner, 2026-11-26** | **`APPROVED` — hybrid model (Option D): no independent `Contribution` table; attribution on typed artifacts; `Activity` is event history, not ownership; read-only cross-artifact API; preserve historical attribution vs artifact ownership vs current access.** Details D-15.2–D-15.6 remain open. |

**The real question is narrow:** when a member annotates, comments, writes a note, or records a finding, is that act represented by

- **(A)** a new independent `Contribution` domain entity,
- **(B)** a projection over the `Activity` event feed,
- **(C)** an attribution relationship on the underlying artifact, or
- **(D)** a hybrid?

The broader activity layer (ReadingProgress, ReadingActivity, Annotation, Note, Finding) is already conceptually defined in `P0` §0V.5; only the `Contribution` representation and the P3 artifact scope are open.

### 2.2 Definitions used in this analysis

- **Artifact** — the durable thing a member created (annotation, comment, note, finding).
- **Attribution** — the link between an artifact and the member who authored it, including historical identity.
- **Activity** — a timestamped event ("X created annotation Y"), a feed, not the artifact itself.
- **Contribution** — the product concept that a member added something to shared research knowledge. It may be a view, a relationship, or a stored entity.

### 2.3 Option analysis

#### Option A — Contribution as an independent domain entity

A `Contribution` table with `id`, `workspaceId`, `actorId`, `type`, `targetType`, `targetId`, `visibility`, `createdAt`, and optional metadata; every artifact write also writes a contribution row.

| Dimension | Assessment |
|---|---|
| Domain semantics | Treats "contributing" as a first-class act independent of the artifact. Clean product language, but duplicates the artifact's existence. |
| Data model implications | New table with polymorphic `targetType/targetId` (cannot be FK-enforced) or five nullable FKs. Must be kept in sync with every artifact write and delete. |
| Relationship with `WorkspacePaper` | Indirect: contribution → target → paper. A paper-scoped query needs a join through the polymorphic target. |
| Relationship with users/memberships | `actorId` FK plus snapshot. Membership departure must not delete contributions (D-11). |
| Topic integration | Indirect through the target's paper → `WorkspacePaperTopic`. Topic-level contribution would need additional links. |
| Auditability | Excellent: one stable id per contribution, easy to audit. But it duplicates `Activity`/`AuditEvent` and creates a third event-like log. |
| Historical preservation | Good if actor snapshot is stored. Risk: artifact deleted but contribution row remains, pointing at nothing. |
| Query/reporting | Easiest cross-artifact reporting ("all contributions by member X"). |
| Future extensibility | Flexible but invites a parallel artifact model; every new artifact type must be registered. |
| Migration complexity | High: backfill one row per existing annotation/comment with correct visibility and timestamps; dual-write forever. |
| Main risk | Two sources of truth for the same fact; sync drift; polymorphic target integrity; privacy leak if the contribution row outlives a personal artifact. |

#### Option B — Contribution as an Activity projection

No contribution table. A contribution is derived from `Activity` rows (`actorId`, `type`, `resourceType`, `resourceId`, `createdAt`).

| Dimension | Assessment |
|---|---|
| Domain semantics | "Contribution" = "an event happened". Simple, but conflates the act with the artifact and cannot represent attribution when the feed is pruned. |
| Data model implications | No new table. Depends entirely on `Activity` coverage and retention. |
| Relationship with `WorkspacePaper` | Activity stores `resourceType/resourceId` only; paper/topic joins are indirect and string-typed. |
| Relationship with users/memberships | Current `Activity.actor` cascades on user delete and has no snapshot — directly violates approved D-08/D-11 (see C-16). Must be fixed regardless. |
| Topic integration | Requires joining activity → resource → paper → `WorkspacePaperTopic`; fragile with polymorphic ids. |
| Auditability | Weak: `Activity` is explicitly not an audit log, is prunable (12-month approved retention), and stores no content. |
| Historical preservation | Weak: approved 12-month Activity retention means contribution history disappears; artifact attribution would be lost if only Activity is the source. |
| Query/reporting | Cheap for "recent activity"; poor for "all contributions to topic T" and for long-horizon reporting. |
| Future extensibility | Low: every new query needs to reinterpret string resource types. |
| Migration complexity | Low (no new table), but requires Activity emission backfill for existing artifacts — which cannot be reconstructed faithfully (timestamps/authorship can be approximated, but the event never happened). |
| Main risk | Contribution history is only as durable as a prunable feed; fails the approved D-11 "do not lose contribution history" intent. |

#### Option C — Contribution as an Attribution relationship

No contribution table, no new event type. Attribution is a property of the artifact: `authorId` / `ownerId`, plus an immutable author snapshot. A "contribution" is the artifact viewed through its attribution.

| Dimension | Assessment |
|---|---|
| Domain semantics | "A member contributed artifact X" is true by construction. No duplication. Matches D-15's original wording: "an attribution concept expressed through existing `authorId`/`ownerId` plus the Activity Feed". |
| Data model implications | Add snapshot columns and non-cascading author FKs to artifacts. No polymorphic table. |
| Relationship with `WorkspacePaper` | Direct: every artifact is already anchored to `WorkspacePaper` via composite FK. |
| Relationship with users/memberships | Direct and durable once snapshots exist; departed members remain attributed. |
| Topic integration | Natural: artifact → `WorkspacePaper` → `WorkspacePaperTopic` → `Topic`. |
| Auditability | Strong for attribution; event-level audit still comes from `Activity`/`AuditEvent`. |
| Historical preservation | Strong: the artifact and its snapshot survive user deletion and feed pruning. |
| Query/reporting | Cross-artifact reporting needs a UNION over artifact tables; manageable for 2–4 artifact types; becomes verbose as types grow. |
| Future extensibility | Good if artifact types stay few and typed; each new type adds a UNION branch, not a new parallel model. |
| Migration complexity | Medium: add columns, backfill snapshots, change FK actions; no new rows. |
| Main risk | No single stable "contribution id" for external references; cross-type pagination is more complex. |

#### Option D — Hybrid: attribution-first + Activity projection (recommended)

Use **C as the source of truth** and **B as the event/history projection**, with no first-class `Contribution` table. A read-only contribution API derives cross-artifact items from typed artifacts (visibility-filtered) and optionally attaches recent `Activity` events for the timeline.

| Dimension | Assessment |
|---|---|
| Domain semantics | The artifact is the contribution; the feed explains what happened. Matches D-15's stated direction and avoids a parallel copy. |
| Data model implications | Snapshot columns + non-cascading author FKs on artifacts; contribution `ActivityType` values; no polymorphic contribution table. |
| Relationship with `WorkspacePaper` | Direct and FK-enforced. |
| Relationship with users/memberships | Durable attribution with snapshots; membership departure handled explicitly. |
| Topic integration | Direct via `WorkspacePaperTopic`; topic-scoped contribution query uses descendant topic ids. |
| Auditability | Artifact attribution is durable; `Activity` gives the feed; `AuditEvent` covers sharing. Three distinct roles, no fourth log. |
| Historical preservation | Strong: artifact + snapshot outlive the user; feed retention is separate and approved (12 months). |
| Query/reporting | A dedicated read-model query (UNION over artifact tables) provides cross-type listing and filters; no stored duplication. |
| Future extensibility | Add a UNION branch per new artifact type; if scale demands, materialize a read model later as a derived index (not a second source of truth). |
| Migration complexity | Medium: same as C, plus a read API. No backfill of fake historical events. |
| Main risk | Cross-type query complexity and cursor stability; mitigated by a single query module and tests. |

### 2.4 Comparative summary

| Dimension | A entity | B Activity only | C attribution | D hybrid (C+B) |
|---|---|---|---|---|
| Source of truth | Contribution table | Activity feed | Artifact | Artifact + feed |
| Duplication risk | High | Low | None | None |
| Historical durability | Medium | Low (prunable) | High | High |
| Cross-type reporting | Easy | Medium | Medium | Medium |
| Polymorphic integrity | Weak | Weak (strings) | Strong (typed FKs) | Strong |
| Topic rollup | Indirect | Fragile | Direct | Direct |
| Migration cost | High | Low | Medium | Medium |
| Fits D-15 wording | No | Partly | Yes | Yes |
| Fits actual P2 schema | Poorly | Partly | Well | Well |

### 2.5 Recommendation — APPROVED as the hybrid model (2026-11-26)

> **Recorded approval.** The Product Owner approved **Option D** on 2026-11-26: no independent `Contribution` table; attribution on typed artifacts; `Activity` as event history; a read-only cross-artifact API; and an explicit distinction between historical attribution, artifact ownership, and current access. The analysis below is preserved as the rationale.
>
> **Subsequent decision record (2026-11-28):** D-15.2, D-15.3, D-15.4, and D-15.6 were approved by the Product Owner and are recorded in §0 and §2.7. D-15.5 (direct topic contributions) remains `NEEDS PRODUCT OWNER APPROVAL`. The 2026-11-26 record above did not itself approve any of these sub-decisions.

**Original recommendation:** Option D. Contribution is **not** a first-class domain entity in P3. It is (1) the durable attribution of a typed artifact (`Annotation`, `Comment`, and — if approved — `Note`, `Finding`) plus (2) an `Activity` projection for the event timeline. A read-only contribution API derives the cross-artifact view. No `Contribution` table, no polymorphic `targetType/targetId`.

Supporting reasons:

1. It matches the only already-written direction (`P0` §0V.5, ADR-019) instead of inventing a new aggregate.
2. It preserves the approved D-11 requirement without a parallel table.
3. It reuses the actual P2 tenancy/classification substrate (`WorkspacePaper`, `WorkspacePaperTopic`, `Topic`).
4. It avoids a third event log beside `Activity` and `AuditEvent`.
5. It keeps P5 graph work independent: a future `KnowledgeRelation` can reference artifacts, not a `Contribution` row.

### 2.6 Sub-decisions under D-15

The hybrid model is approved; these details remain open and must stay consistent with it:

| ID | Question | Recommendation | Status |
|---|---|---|---|
| D-15.1 | Is `Contribution` a stored entity? | No — attribution + Activity projection | `APPROVED` (direct consequence of D-15, 2026-11-26) |
| D-15.2 | Which artifact types count as contributions in P3? | Workspace-visible annotations + workspace-visible top-level comments only | `APPROVED` (2026-11-28; §2.7) |
| D-15.3 | Are reading interactions shared? | No; strictly personal; explicit publishing mechanism required | `APPROVED` (2026-11-28; §2.7) |
| D-15.4 | Is contribution history retained beyond Activity's 12 months? | Follows canonical artifact lifecycle; no independent clock or 12-month cutoff | `APPROVED` (2026-11-28; §2.7) |
| D-15.5 | Can a contribution attach directly to a `Topic`? | Not in core P3; derive via the paper's topics. Direct topic contributions are gated (G03) | `NEEDS PRODUCT OWNER APPROVAL` |
| D-15.6 | Are replies separate contributions? | No; visibility-filtered `replyCount` on the thread's top-level contribution | `APPROVED` (2026-11-28; §2.7) |

### 2.7 Approved sub-decisions (Product Owner, 2026-11-28)

> **Status: `APPROVED`.** The following decisions are recorded in substance and govern P3-T06. They do not promote D-15.5, G01, G02, G03, R-06, or any D-11 technical/legal detail.

- **D-15.2 — Contribution artifact types.** The initial canonical artifact set for the Workspace Contribution View is **workspace-visible annotations** and **workspace-visible top-level comments**. Explicitly excluded as Contribution rows: individual comment replies; Notes; Findings; Reading Reports; reading interactions; saved-paper interactions; and system-generated or AI-derived artifacts. Future artifact types require explicit Product Owner approval and the relevant domain prerequisites (`Note`/`Finding`: G01/G02; direct topic anchoring: D-15.5/G03). No `Contribution` table is introduced.

- **D-15.3 — Reading interactions.** Reading interactions remain personal. The Contribution View and its API must not expose personal reading states, events, counts, filters, or metadata. Reading interactions must not become workspace contributions without an explicitly approved publishing/sharing mechanism. Opening or reading a paper never implies a shared contribution.

- **D-15.4 — Contribution retention horizon.** Contribution visibility follows the lifecycle of its canonical artifact. There is no independent Contribution retention clock and no automatic 12-month cutoff. Pruning of `Activity` events must not remove or invalidate canonical contributions, and contributions are never reconstructed from `Activity`. The distinctions between artifact lifecycle, `Activity` retention, historical attribution, and workspace membership/archival semantics remain intact. This decision does not override existing legal, privacy, deletion, or archival policies.

- **D-15.6 — Reply representation.** Replies are aggregated into their parent top-level comment through a visibility-filtered `replyCount`. Replies do not appear as independent Contribution rows; no reply-only filter, artifact type, or reply-level deep link is introduced. Reply authors remain attributed inside the thread.

**Scope consequence (of these four sub-decisions):** these approvals authorize P3-T06 only. P3-T07 and subsequent tasks remained out of scope under *these* decisions; the separate 2026-11-28 Product Owner authorization in §8 now authorizes T07 and clarifies its dependencies. Author snapshot display remains dependent on T08/R-06 and is not created by these decisions or by §8.

---

## 3. D-11 — Member Departure and Attribution

### 3.0 Approved content lifecycle policy (Product Owner, 2026-11-26)

> **Status: `APPROVED`.** This is the final product-level policy for departed Workspace members. It resolves the earlier reassign-vs-archive ambiguity **in favor of archive**. It does not resolve the technical/legal details listed below.

When a member leaves or is removed from a Workspace:

1. **Retain personal content.** Do not delete the member's personal notes or content merely because they left the Workspace. Preserve existing content and its historical attribution.
2. **Archive personal content.** Personal content belonging to the departed member must be retained and archived. Do not transfer or reassign ownership to another Workspace member.
3. **Revoke Workspace access.** The departed member must lose access to the Workspace. They must not be able to access new Workspace content or future Workspace activity, and must not retain access through stale sessions or previously issued authorization.
4. **Preserve historical attribution.** Preserve the identity associated with historical contributions. Do not erase historical authorship as a side effect of membership removal. Do not cascade-delete historical contributions when membership is removed.
5. **No automatic reassignment.** Do not automatically transfer personal content to an administrator or another member.

**What this resolves:** the product-level content lifecycle — retain, archive, revoke access, preserve attribution, no reassignment.

**What remains explicitly unresolved (do not infer):**

| Open detail | Status |
|---|---|
| Legal erasure and data-protection obligations | `NEEDS PRODUCT OWNER APPROVAL` / legal review |
| Exact archival representation and retrieval policy | `NEEDS PRODUCT OWNER APPROVAL` |
| Whether archived personal content remains visible to Workspace administrators | `NEEDS PRODUCT OWNER APPROVAL` |
| Historical identity snapshot schema and immutable attribution fields | `NEEDS PRODUCT OWNER APPROVAL` (R-06) |
| Anonymization requirements where legally required | `NEEDS PRODUCT OWNER APPROVAL` / legal review |
| Foreign-key behavior and database deletion strategy | `NEEDS PRODUCT OWNER APPROVAL` (R-06) |

**Traceability:** Product Owner instruction dated 2026-11-26; refines the D-11 principle recorded in `P0` §0A. The original `P0`/`P1` records are not modified.

### 3.1 Exact conflicting statements

| Location | Text | Implied status |
|---|---|---|
| `P0` §0A (line 45) | "**D-11** (attribution/content fate on member departure): retain author snapshot; do not cascade-delete contributions; reassign or archive personal content (P3 implementation)." Listed under accepted open-item defaults | `APPROVED` |
| `P0` §2 (line 288) | "D-11 … `APPROVED` — recommended default accepted (2026-11-22) … P3 implementation" | `APPROVED` |
| `P0` §5 row 1 (line 516) | "Gap: orphaned PERSONAL content when an author is deleted (D-11 open). Resolve D-11 before P3." | Open |
| `P0` §15 (line 919) | "D-11 … `DEFERRED` (answer needed before P3)" | Deferred |
| `P0` §15 open items (line 930) | "D-11 … `NEEDS PRODUCT OWNER INPUT` … final policy needed before P3" | Needs input |
| `P1-T08` R12 (line 760) | "User deletion cascades authored contribution history away … Author snapshots / ownership transfer in P3" | Open recommendation |

### 3.2 Resolution of the status conflict

`P0` §0A declares itself authoritative over §§0–19 for any decision it lists. D-11 is listed and explicitly accepted. Therefore:

- **D-11 principle = `APPROVED`:** retain author snapshot; do not cascade-delete contributions; reassign or archive personal content.
- The §15 rows are stale historical text, not a later revocation. No document after 2026-11-22 revokes D-11.
- The approval is **principle-level**, not a complete implementation policy. It did not itself choose reassign vs archive; **the Product Owner resolved that on 2026-11-26 in favor of archive (§3.0)**. It still does not settle anonymization, legal erasure, or display of a departed member's name.

### 3.3 What D-11 must cover

Two distinct events are currently conflated:

1. **Membership departure** — a user leaves or is removed from a workspace. The `User` still exists.
2. **Account deletion** — the `User` row is deleted (already restricted by D-01c for sole owners).

D-11's wording ("member departure") primarily targets (1), but the cascade risk in the schema is triggered by (2). P3 must define both.

### 3.4 Policy options

#### P-A — Preserve content and original attribution

- Artifacts remain; author FK becomes nullable with an immutable name snapshot.
- Work is still attributed to the departed member.
- No reassignment of authorship.

#### P-B — Transfer ownership

- Artifacts are reassigned to the workspace, an admin, or a successor.
- Original author may be recorded in a secondary field.
- Changes who can edit/delete personal content; risks falsifying authorship.

#### P-C — Anonymize attribution

- Artifacts remain but author identity is replaced ("Former member").
- Preserves content while removing identity; conflicts with "retain author snapshot" unless the snapshot is retained internally and only display is anonymized.

#### P-D — Delete member-associated content

- Personal or all authored content is deleted on departure.
- Simplest privacy story; destroys contribution history and contradicts approved D-11.

#### P-E — Separate content ownership from historical attribution

- The workspace owns the tenant row (already true structurally); the member owns authorship.
- On departure, **ownership/control** may transfer or be restricted while **attribution** is preserved immutably.
- Personal content needs an explicit disposition because nobody else may read it.

### 3.5 Implications matrix

| Policy | Security | Legal / privacy | Auditability | Product |
|---|---|---|---|---|
| P-A preserve + attribute | Content remains readable per its visibility; no new access | Supports audit/history; may conflict with erasure requests unless a legal process exists | Strong: authorship provable | Members see departed colleagues' work; trust preserved |
| P-B transfer | New owner gains edit/delete rights; risk of impersonation | Ambiguous authorship; consent issues | Weaker unless original author retained | Can look like the team rewrote history |
| P-C anonymize | Content stays; identity hidden | Good for erasure-by-default; bad for accountability | Weak if snapshot discarded | "Who wrote this?" becomes unanswerable |
| P-D delete | Removes access risk | Strong erasure; destroys others' context and replies | Destroys history; audit may still reference deleted ids | Threads break; contribution history vanishes |
| P-E separate | Clear: workspace owns row, member owns attribution | Supports retention + a separate erasure workflow | Strongest: attribution + audit independent | Best fit for research collaboration |

### 3.6 Recommendation — superseded by the approved P-E2 policy (2026-11-26)

> **Approved outcome:** the Product Owner selected **P-E2 — Archive** and rejected P-E1 automatic reassignment. The text below is the original recommendation, preserved as rationale.
>
> **Recommend P-E, implemented through P-A:** the workspace owns the tenant row; authorship is preserved as an immutable snapshot; content is not cascade-deleted. For **PERSONAL** content of a departing member, choose one of two dispositions:
>
> - **P-E1 — Reassign to workspace:** promote personal content to `WORKSPACE` so the team retains it, with the original author snapshot.
> - **P-E2 — Archive:** keep the row for audit/history but hide it from normal reads; do not expose the departed member's private drafts.
>
> Recommend **P-E2 (archive)** as the safer default: it preserves history without silently publishing content the author never shared. P-E1 is defensible only with an explicit workspace policy and notice.

**Final disposition:** `P-E2 — Archive` is `APPROVED` (2026-11-26). Automatic reassignment is prohibited. The technical meaning of "archived" (representation, retrieval, admin visibility) remains unresolved.

### 3.7 Implementation consequences of the approved principle

Regardless of disposition, P3 must:

1. Stop cascade-deleting authored artifacts on user deletion (currently `Annotation.author`, `Comment.author`, `Activity.actor` cascade). The mechanism is R-06.
2. Add immutable author/actor snapshots (name at time of contribution). Schema/display details are R-06.
3. Make author/actor FKs nullable or non-cascading. FK behavior is R-06.
4. Keep authorization correct when the author is gone: no one may "act as" the departed author; moderation applies only to `WORKSPACE` content.
5. Preserve `AuditEvent` snapshots (already compliant).
6. Apply the approved D-11 policy to a departed member's `PERSONAL` content: retain and archive, no reassignment (§3.0). The archival representation/retrieval and admin-visibility details remain unresolved.

### 3.8 Legal note

Anonymization/erasure requests may conflict with audit-retention obligations. P3 must not invent a legal policy; if the Product Owner requires GDPR-style erasure, that is a separate, explicitly approved workflow. The default should be documented and reviewed by legal before production.

### 3.9 R-02 reassessment (2026-11-26) — product policy resolved; technical/legal details pending

The Product Owner has now resolved the **product-level** policy: **retain and archive personal content; no reassignment**. This section is updated accordingly; the recommendation below is no longer the deciding input for the product question.

**Approved product policy (see §3.0):**

- Default for a departing member's `PERSONAL` artifacts: **archive**, not delete, not automatic publication, not reassignment.
- `WORKSPACE` artifacts: untouched; readable by active members; attribution preserved.
- Revoke Workspace access immediately, including stale sessions and previously issued authorization.
- Preserve historical attribution; no cascade deletion.

**Still unresolved (do not infer):**

- Exact archival representation and retrieval policy.
- Whether archived `PERSONAL` content is visible to Workspace administrators.
- Legal erasure/data-protection handling and anonymization.
- Historical identity snapshot schema and immutable fields (R-06).
- Foreign-key behavior and database deletion strategy (R-06).

**Data lifecycle implications (technical details subject to the items above):**

| Stage | `WORKSPACE` artifact | `PERSONAL` artifact | Attribution | `Activity` | `AuditEvent` |
|---|---|---|---|---|---|
| Active member | Readable by members | Author-only | Live author + snapshot | Emitted for workspace events | Membership events |
| Membership removed | Retained, readable | **Archived (APPROVED)** | Preserved; author cannot act | Retained | `MEMBER_REMOVED`/`MEMBER_LEFT` |
| Account deleted (allowed) | Retained; `authorId` handling per R-06 | Archived; `authorId` handling per R-06 | Snapshot per R-06 | Retained per R-06 | Retained |
| Legal erasure request | Separate approved workflow | Separate approved workflow | Anonymize/delete per legal policy | Redact per legal policy | Retain redacted per D-08c |
| Workspace purge | Deleted with workspace | Deleted with workspace | Deleted with row | Purged per D-08b | Retained redacted per D-08c |

**Status:** product policy `APPROVED` (2026-11-26). Remaining R-02 technical/legal details are `NEEDS PRODUCT OWNER APPROVAL` / legal review. P3-T09 remains blocked because R-06 and the archival-representation/admin-visibility details are unresolved.

---

## 4. D-02d — Unshare Reversal

### 4.1 Current status

| Source | Status |
|---|---|
| `P0` §2 (line 266) | `DEFERRED` — reverse transition deferred until ownership, references, dependent artifacts, comments and audit implications are analyzed |
| `P0` §3.2 C-03 | P1: none; P2/P3: one-way sharing may ship; reverse deferred |
| `P0` §15 (line 914) | `DEFERRED`; trigger: Product Owner requests unshare |
| `P1-T08` §17 (line 854) | "P1 has no sharing; P2/P3 may ship one-way `PERSONAL → WORKSPACE`; unshare is `DEFERRED`" |
| **Product Owner, 2026-11-26** | **`APPROVED: KEEP DEFERRED`** — do not implement unshare or `WORKSPACE → PERSONAL` in initial P3; do not introduce speculative transitions |

### 4.2 What "unsharing" would mean in the current product model

Current model (approved semantics, not yet implemented):

- Visibility is an attribute of a contribution within a workspace: `PERSONAL` or `WORKSPACE`.
- `PERSONAL` = readable only by the author; OWNER/ADMIN have no automatic access.
- `WORKSPACE` = readable by every active member of that workspace.
- Sharing is an explicit `PERSONAL → WORKSPACE` transition, audited.
- There are no per-user access grants; access is role + visibility + membership.
- Ownership/authorship does not change when content is shared.

Therefore unsharing would be a `WORKSPACE → PERSONAL` visibility transition. It would:

| Aspect | Effect |
|---|---|
| Visibility | Yes — content becomes author-only again |
| Ownership | No — authorship/ownership does not change |
| Access grants | Effective revocation for all other members; there is no selective grant to restore |
| Attribution | No — author remains attributed |
| Comments/replies | **Critical:** comments inherit the thread's visibility. Unsharing an annotation would hide other members' replies and discussion, which they authored and may rely on |
| Task deliverables / links | References from tasks, findings, or (future) graph relations could dangle or leak existence |
| Activity / audit | Previously emitted events remain; the feed could reveal that content existed even if the artifact is now hidden |
| Notifications / caches | Any delivered notification or cached copy cannot be recalled |

### 4.3 Should reversal restore previous access?

There is no record of "previous access" beyond "all active members could read it." Re-sharing would restore access to **all current members**, not the specific people who saw it before. Any design that promises "restore previous access" would require per-user grant history that the product does not have and has not approved.

### 4.4 Interaction with D-11 and D-15

- **D-11:** if the author has departed, unshare cannot be performed by them. Personal content is retained and archived (approved 2026-11-26), so there may be no active personal state to return to. Unshare must define who (if anyone) may unshare on behalf of a departed author — likely nobody, which argues for keeping D-02d deferred or restricting unshare to the original, still-active author.
- **D-15:** a contribution read model must exclude unshared content and must not reconstruct it from Activity. If Activity rows remain, the projection must treat the artifact's current visibility as authoritative. D-15's recommendation (artifact as source of truth) makes this tractable; an Activity-only model would leak.

### 4.5 Options (none selected)

| Option | Description | Consequence |
|---|---|---|
| U-0 | Keep one-way sharing permanently; close D-02d | Simplest; authors cannot retract; may be unacceptable for privacy |
| U-1 | Allow author-only unshare when no dependent artifacts exist | Narrow, safe; requires dependency checks |
| U-2 | Allow unshare with reference invalidation (comments/relations/tasks) | Complex; needs a policy for others' replies |
| U-3 | Soft-hide/archive instead of unshare | Preserves references; content still exists for audit; not true retraction |
| U-4 | Admin/owner retraction | Contradicts author-only personal semantics; high risk |

### 4.6 What P3 may do without a decision

P3 may implement **one-way sharing only**. It must:

- store `sharedAt` so a future unshare has data; the share actor is already recorded by `AuditEvent`; do **not** add `sharedById` in initial P3 (it is a separate R-06 decision);
- emit `CONTENT_SHARED` to `Activity` and `AuditEvent`;
- ensure the contribution read model treats artifact visibility as authoritative (no Activity-based reconstruction);
- not expose an unshare control or endpoint.

### 4.7 Required decision

D-02d is **`APPROVED: KEEP DEFERRED`** (2026-11-26). The Product Owner has decided that unshare is **not** part of initial P3. If this decision is ever revisited, R-04 requires a new approval including the comment-thread and reference-invalidation policy. Until then, unshare is out of scope (G04) and no speculative transition may be implemented.

---

## 5. Consolidated P3 decision register

| ID | Decision | Current status | Blocks | Owner |
|---|---|---|---|---|
| R-01 | Ratify P3 name/scope as Collaboration & Research Contributions | `APPROVED` (2026-11-26) | — | Product Owner |
| D-02 | Two-level visibility | `APPROVED` (2026-11-22) | — | — |
| D-02a | Author-only personal reads | `APPROVED` (2026-11-22) | — | — |
| D-02b | Default `WORKSPACE`; backfill | `APPROVED` (2026-11-22) | — | — |
| D-02c | Explicit, auditable sharing | `APPROVED` (2026-11-22) | — | — |
| D-02e | Per-resource visibility | `APPROVED` (2026-11-22) | — | — |
| D-02d | Unshare reversal | `APPROVED: KEEP DEFERRED` (2026-11-26) | G04 (not implemented) | Product Owner |
| D-08 | Two-log model | `APPROVED` (2026-11-22) | — | — |
| D-08a–c | Append-only audit, retention, purge fate | `APPROVED` (2026-11-22) | — | — |
| D-11 principle | Snapshot, no cascade delete | `APPROVED` (2026-11-22) | — | — |
| D-11 product policy (R-02) | Retain + archive personal content; no reassignment; revoke access; preserve attribution | `APPROVED` (2026-11-26) | P3-T09 still blocked on R-06/details | Product Owner |
| D-11 technical/legal details (R-02 remainder) | Archival representation/retrieval; admin visibility; legal erasure; anonymization; FK/deletion strategy | `NEEDS PRODUCT OWNER APPROVAL` / legal review | P3-T09 | Product Owner + legal |
| D-15 layer | Contribution hybrid: attribution + Activity; no table | `APPROVED` (2026-11-26) | — | Product Owner |
| D-15.1 | No stored `Contribution` entity | `APPROVED` (2026-11-26) | — | Product Owner |
| D-15.2 | Workspace-visible annotations + top-level comments only | `APPROVED` (2026-11-28) | Future types: G01/G02/G03 + new approval | Product Owner |
| D-15.3 | Reading activity is personal; excluded from Contribution View | `APPROVED` (2026-11-28) | — | Product Owner |
| D-15.4 | Artifact-lifecycle retention; no independent clock/cutoff | `APPROVED` (2026-11-28) | — | Product Owner |
| D-15.5 | Direct topic contributions | `NEEDS PRODUCT OWNER APPROVAL` | G03 | Product Owner |
| D-15.6 | Replies aggregated as visibility-filtered `replyCount` | `APPROVED` (2026-11-28) | — | Product Owner |
| R-05 | Ratify Topic as the P2 substrate; no `KnowledgeNode` | `APPROVED` (2026-11-26) | — | Product Owner |
| R-06 | Identity snapshot implementation policy | `ANALYSIS COMPLETE — NEEDS PRODUCT OWNER APPROVAL` | P3-T08 | Product Owner + engineering |
| G01 | Add `Note` entity in P3 | `NEEDS PRODUCT OWNER APPROVAL` | G01 | Product Owner |
| G02 | Add `Finding` entity in P3 | `NEEDS PRODUCT OWNER APPROVAL` | G02 | Product Owner |
| — | Graph visualization library, predicates, Workspace AI | `PROPOSED` / `DEFERRED` (P5/P6) | Not P3 | Product Owner |

---

## 6. Product Owner approval checklist

**Approved by explicit Product Owner instruction dated 2026-11-26:**

- [x] **R-01** — P3 name/scope ratified as "P3 — Collaboration & Research Contributions"; roadmap remains a separate planning axis.
- [x] **R-05** — `Topic` is the authoritative knowledge substrate; `KnowledgeNode` is not reintroduced; no parallel hierarchy.
- [x] **D-15 / D-15.1** — Hybrid model approved: no `Contribution` table; attribution on typed artifacts; `Activity` as event history; read-only cross-artifact API.
- [x] **D-02d (R-04)** — Unshare remains deferred; no `WORKSPACE → PERSONAL` transitions in initial P3.
- [x] **D-11 product policy (R-02, 2026-11-26)** — Retain and archive departed members' personal content; no transfer/reassignment; revoke Workspace access; preserve historical attribution; no cascade deletion.

**Approved by explicit Product Owner instruction dated 2026-11-28 (recorded in §0, §2.7):**

- [x] **D-15.2** — Canonical set: workspace-visible annotations and top-level comments; all other types excluded pending explicit approval.
- [x] **D-15.3** — Reading interactions remain personal; no reading state/events/counts/filters/metadata in the Contribution View or its API.
- [x] **D-15.4** — Contribution visibility follows the canonical artifact lifecycle; no independent clock or 12-month cutoff; Activity pruning does not affect contributions.
- [x] **D-15.6** — Replies aggregated via a visibility-filtered `replyCount`; no independent reply rows.

**Still open — requires explicit Product Owner decision:**

- [ ] **D-15.5** — Confirm no direct topic-contribution table in core P3.
- [ ] **D-11 technical/legal details** — Exact archival representation/retrieval; whether archived personal content is visible to Workspace administrators; legal erasure/data-protection; anonymization; FK/deletion strategy.
- [ ] **R-06** — Approve the identity-snapshot implementation policy described in `P3-DECISION-RATIFICATION-REPORT.md` §4 and `P3-D11-FINAL-DECISION-REPORT.md` §4.
- [ ] **G01** — Authorize or reject the `Note` entity.
- [ ] **G02** — Authorize or reject the `Finding` entity.
- [ ] **G03** — Authorize or reject direct topic-anchored contributions.

**Recorded:** Product Owner instruction, 2026-11-26. **No signature is inferred for the open items.**

> **Authorization consequence (historical; superseded for T07 by §8):** the 2026-11-26 decisions authorized P3-T01–P3-T05. The 2026-11-28 approvals of D-15.2, D-15.3, D-15.4, and D-15.6 authorize **P3-T06 only** (see `P3-ROADMAP.md` §4). At that time P3-T07 and all later tasks remained unauthorized while R-06, the D-11 technical/legal details, and D-15.5 were unresolved. **§8 records the later Product Owner clarification: R-06, D-11 technical/legal details, D-15.5 and G01–G03 do not independently block T07; T07 is authorized, while T08/T09 remain gated.** The deferred decisions themselves are not approved.

---

## 7. Traceability

| Claim | Source |
|---|---|
| P3 approvals (R-01, R-05, D-15, D-15.1, D-02d, D-11 policy) | Product Owner instructions, 2026-11-26; this document §0 and §3.0 |
| D-15.2, D-15.3, D-15.4, D-15.6 approvals | Product Owner instruction, 2026-11-28; this document §0 and §2.7; review basis `P3-T06-PRODUCT-DECISIONS-REVIEW.md` |
| R-02 reassessment / R-06 analysis | `P3-D11-FINAL-DECISION-REPORT.md`; `P3-DECISION-RATIFICATION-REPORT.md` §4–§5; this document §3.9 |
| D-15 title/status | `P0-product-decisions.md` §2 line 292; §15.1 line 944 |
| Contribution as attribution + Activity | `P0` §0V.5; `ARCHITECTURAL_DECISIONS.md` ADR-019 |
| D-11 original approval | `P0` §0A line 45; §2 line 288 |
| D-11 final policy | Product Owner instruction, 2026-11-26; this document §3.0 |
| D-11 deferred/needs input | `P0` §15 lines 919, 930; §5 line 516 |
| D-02d deferred | `P0` §2 line 266; §3.2 C-03; §15 line 914 |
| Author cascades | `packages/db/prisma/schema.prisma:636,680,768` |
| Audit snapshots | `packages/db/prisma/schema.prisma:812-824` |
| Activity retention | `P0` §0A line 42 (D-08b) |
| Visibility semantics | `P0` §3.2; §9 |
| Actual P2 substrate | `schema.prisma` `Topic`, `TopicRelation`, `WorkspacePaperTopic` |

---

## 8. Product Owner authorization record (2026-11-28) — T06 completion and T07 dependency clarification

> **Status: explicit Product Owner decisions recorded.** This section is authoritative for the decisions it lists and for the T07 authorization gate. It does **not** approve R-06, the D-11 technical/legal details, D-15.5, G01, G02 or G03, and it does not change any decision status in §0–§7. Historical entries in those sections are preserved verbatim; where an older line still says T07 is blocked, §8 governs.

| Decision | Recorded status | Scope / notes |
|---|---|---|
| **A — P3-T06 completion** | `AUTHORIZED` | Accept P3-T06 as `COMPLETE WITH DOCUMENTED LIMITATIONS` provided the combined-filter defect is fixed, acceptance criteria pass, regression/integration evidence exists, limitations remain explicitly documented, and no unresolved T06-owned correctness/security defect remains. All conditions are satisfied (`P3-T06-IMPLEMENTATION-REPORT.md` §13–§14). The seven §10 limitations are retained verbatim. |
| **B — T07 dependency clarification** | `AUTHORIZED` | R-06 author snapshots/historical attribution, the D-11 technical/legal details for departed members and retained content, D-15.5, and G01–G03 are **future dependencies and do not independently block P3-T07**. T07 must respect existing behavior and must not invent solutions for these deferred concerns. These decisions are **not approved** by this clarification; they remain owned by T08/T09/G-series with their statuses unchanged. |
| **C — Combined-filter ownership** | `CONFIRMED` | The `paperId + topicId` intersection defect belongs to **P3-T06** and must be fixed before T06 is formally marked complete. Fixed under T06 (`P3-T06-COMBINED-FILTER-FIX-REPORT.md`); no contract/authorization/schema change. |
| **D — Member filter** | `AUTHORIZED` | Do **not** create a new member-directory endpoint. T07 may derive contributor filter options from the distinct `author.id` / `author.name` values already returned by the visibility-filtered Contribution API. Do not expose emails, roles, invitations or additional member information. |

### 8.1 Consequence

- P3-T06 is `COMPLETE WITH DOCUMENTED LIMITATIONS`; the authoritative status is recorded in `P3-ROADMAP.md` §2/§4 and `P3-T06-IMPLEMENTATION-REPORT.md` §14.
- **P3-T07 was authorized to begin** under its authoritative roadmap scope (`P3-ROADMAP.md` §2 P3-T07) and is now `COMPLETE WITH DOCUMENTED LIMITATIONS` after verified implementation (`P3-T07-IMPLEMENTATION-REPORT.md` §13). Its dependencies T05 and T06 are satisfied; the broader §6 line 516 gate is clarified by Decision B and no longer blocks T07.
- T08/T09 remain blocked by R-06 and the unresolved D-11 technical/legal details; G01–G03 remain `NEEDS PRODUCT OWNER APPROVAL`; G04 remains `APPROVED: KEEP DEFERRED` (do not implement).
- No deferred decision is marked `APPROVED` by §8. No unshare, Note/Finding, graph, SSE, schema, migration, or backend endpoint is authorized by §8.

### 8.2 Traceability

Product Owner authorization for this workflow (Decisions A–D), 2026-11-28. Implementation evidence: `P3-T06-COMBINED-FILTER-FIX-REPORT.md`, `P3-T06-IMPLEMENTATION-REPORT.md` §13–§14, `P3-T07-IMPLEMENTATION-REPORT.md`.
