# P3 — Proposed Domain Model

**Status:** Proposed design, updated 2026-11-26. Documentation only — no schema or migration was created. R-01, R-05, D-15 (hybrid), D-02d (keep deferred), and the D-11 retain-and-archive product policy are `APPROVED`; R-06, the D-11 technical/legal details, and D-15.2–D-15.6 remain unresolved.
**Date:** 2026-11-26
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`
**Scope:** P3 Collaboration & Research Contributions, built on the actual P1/P2 schema.

> Every item is marked **CONFIRMED** (derived from an `APPROVED` decision or an implemented constraint) or **PROPOSED** (design recommendation awaiting Product Owner approval). No proposed item is authorized for implementation.

Related: `P3-ARCHITECTURE-RECONCILIATION.md`, `P3-PRODUCT-DECISIONS.md`, `P3-ROADMAP.md`.

---

## 1. Design principles

1. **The artifact is the contribution.** No parallel `Contribution` table (approved under D-15, 2026-11-26).
2. **Tenant row + authorship are separate concepts.** The workspace owns the row; the member owns attribution. This is what makes D-11 implementable.
3. **Visibility is a read control, not ownership.** Sharing does not transfer authorship.
4. **Visibility is enforced in SQL**, never by cookie, post-fetch filter, or client state (D-02).
5. **Comments inherit thread visibility**; they do not carry an independent visibility column (D-02e).
6. **Use the actual P2 substrate** — `Topic`, `WorkspacePaperTopic`, `WorkspacePaper` — and do not introduce `KnowledgeNode`, `Project`, `ResearchArea`, `Discussion`, or `KnowledgeRelation`.
7. **Two logs, three roles:** `Activity` = feed; `AuditEvent` = security log; artifact = durable attribution. No fourth event store.
8. **Additive migrations only**; existing rows backfill to `WORKSPACE` so current behavior is preserved (D-02b).
9. **No implementation in this phase.**

### 1.1 Three concepts that must not be conflated (approved D-15)

| Concept | Meaning | Where it lives | Mutability |
|---|---|---|---|
| **Historical attribution** | Who created the artifact, at the time of creation | Author/actor snapshot on the artifact and activity | Immutable |
| **Artifact ownership** | Which workspace owns the tenant row | `workspaceId` + composite FKs | Changes only with tenancy, never with sharing |
| **Current access permission** | Who may read the artifact now | `visibility` + active membership | Changes on share; unshare is deferred |

Sharing changes **current access permission only**. It does not change historical attribution or artifact ownership. This is the approved D-15 distinction and the basis for D-11.

---

## 2. Entity overview

| Entity | Kind | Status | Responsibility |
|---|---|---|---|
| `Visibility` | enum | CONFIRMED (D-02) | Two-level visibility vocabulary |
| `WorkspacePaper` | existing model | CONFIRMED (P1/P2) | Per-workspace paper anchor and tenancy boundary |
| `Topic` | existing model | CONFIRMED (P2) | Canonical classification/hierarchy |
| `WorkspacePaperTopic` | existing model | CONFIRMED (P2) | Paper ↔ Topic classification |
| `TopicRelation` | existing model | CONFIRMED (P2) | Semantic topic edges; **not** a contribution relation |
| `Annotation` | extension | CONFIRMED (D-02/D-11) | Primary contribution artifact |
| `Comment` | extension | CONFIRMED (D-02/D-11) | Discussion artifact; inherits visibility |
| `Activity` | extension | CONFIRMED (D-08/D-11) | Contribution event feed |
| `AuditEvent` | existing model | CONFIRMED (D-08) | Security/administrative audit; share events |
| `WorkspaceMembership` | existing model | CONFIRMED (P1) | Membership/role/status; departure trigger |
| `ContributionView` | read model | `APPROVED` hybrid (D-15/D-15.1, 2026-11-26); detail filters pending D-15.2/D-15.4/D-15.6 | Cross-artifact, visibility-filtered listing; **not a table** |
| `Note` | new model | PROPOSED, gated (G01 / D-15.2) | Human-authored research note |
| `Finding` | new model | PROPOSED, gated (G02 / D-15.2) | Recorded research claim |

Explicitly excluded: `Contribution` (table), `KnowledgeNode`, `Project`, `ResearchArea`, `PaperResearchArea`, `Discussion`, `FindingRelation`, `KnowledgeRelation`, `Citation`, `ReadingReport`, `Document`, `Embedding`, `ResearchTask`.

---

## 3. Entities

### 3.1 `Visibility` — new enum

| Property | Value |
|---|---|
| Values | `PERSONAL`, `WORKSPACE` |
| Default | `WORKSPACE` (D-02b) |
| Responsibility | Vocabulary for per-resource visibility |
| Owner | Workspace (tenant), author (personal semantics) |
| Lifecycle | Immutable except explicit share transition |
| Status | CONFIRMED (D-02) |

Rules:

- `PERSONAL`: readable only by `authorId`/`ownerId`; OWNER/ADMIN have no automatic access (D-02a).
- `WORKSPACE`: readable by every ACTIVE member of the workspace.
- No third level, no per-user grants, no public level.
- Applied only to `Annotation`, `Note`, `Finding` (and future knowledge nodes); **not** to files, chat, reading state, tasks, or library rows (D-02e).

### 3.2 `WorkspacePaper` — existing anchor (no change)

| Property | Value |
|---|---|
| Responsibility | Proves a paper belongs to a workspace; parent of annotations, comments, reading state, topic links |
| Ownership | Workspace |
| Key | `@@unique([workspaceId, paperId])` |
| Lifecycle | `state = visible | archived`; archive preserves contributions |
| Status | CONFIRMED (P1/P2) |

P3 uses `WorkspacePaper` as the tenancy anchor for every contribution query. No P3 entity may reference a bare global `Paper` without a `WorkspacePaper` composite path.

### 3.3 `Topic` and `WorkspacePaperTopic` — existing classification (no change)

| Property | Value |
|---|---|
| Responsibility | Canonical workspace hierarchy and paper classification |
| Ownership | Workspace |
| Key | `Topic`: `(workspaceId, id)`, `(workspaceId, slug)`, parent self-FK; `WorkspacePaperTopic`: `(workspaceId, paperId, topicId)` |
| Lifecycle | `Topic.archivedAt` / `archiveBatchId`; links retained on archive |
| Status | CONFIRMED (P2) |

P3 uses these for **topic-scoped contribution rollups**:

```
Contribution → WorkspacePaper → WorkspacePaperTopic → Topic
```

- Topic filter includes the topic and its active descendants, using the P2 subtree resolution.
- No `ContributionTopic` table in core P3.
- `TopicRelation` is **not** used to relate contributions; it remains a topic-to-topic semantic edge (P2/P5 boundary).

### 3.4 `Annotation` — extension

| Property | Proposed value |
|---|---|
| Responsibility | Anchored contribution on a paper region/passage; primary P3 artifact |
| Ownership | Workspace owns the row; author owns authorship/attribution |
| Existing fields | `id`, `workspaceId`, `paperId`, `authorId`, `type`, `pageNumber`, `position`, `quotedText`, `areaImage`, timestamps |
| New fields | `visibility Visibility @default(WORKSPACE)`; `sharedAt DateTime?`; `authorNameSnapshot String?`; `authorId` becomes nullable on user deletion. **`sharedById` is not required**: the share actor is recorded in `AuditEvent`; any user FK/snapshot addition is an R-06 decision. |
| Relationships | Composite FK to `WorkspacePaper(workspaceId, paperId)`; author → `User`; comments; labels |
| Lifecycle | Created by an active member; `PERSONAL` by explicit author choice; `PERSONAL → WORKSPACE` on explicit share; retained after author departure; personal content archived per D-11; general soft-delete only if separately approved |
| Authorization boundary | Read: author for PERSONAL, any active member for WORKSPACE. Write/edit: author only. Delete: author always; OWNER/ADMIN only for WORKSPACE. Share: author only. |
| New or extension | **Extension** |
| Status | CONFIRMED direction (D-02/D-11); snapshot mechanism `ANALYSIS COMPLETE — NEEDS PRODUCT OWNER APPROVAL` (R-06) |

Important:

- `Annotation.authorId` is currently non-null with `onDelete: Cascade`. P3 must change this to preserve contributions (D-11). The exact mechanism (nullable + `SetNull` plus snapshot) is proposed.
- Existing rows backfill to `WORKSPACE` with `sharedAt = NULL` (they were never explicitly shared).
- `areaImage` remains out of scope; moving base64 PNGs to object storage is roadmap Phase 8 polish, not P3.

### 3.5 `Comment` — extension

| Property | Proposed value |
|---|---|
| Responsibility | Paper-level or annotation-thread discussion |
| Ownership | Workspace owns the row; author owns attribution |
| Existing fields | `id`, `workspaceId`, `paperId`, `authorId`, `parentId`, `annotationId`, `body`, `pageNumber`, `quotedText`, timestamps |
| New fields | `authorNameSnapshot String?`; `authorId` becomes nullable on user deletion |
| Visibility | **No independent column.** Effective visibility derived: (a) if `annotationId` is set, inherit that annotation's visibility; (b) otherwise `WORKSPACE`; (c) a reply to a `PERSONAL` annotation is author-only. |
| Relationships | `WorkspacePaper` composite FK; `Annotation`; self-thread `parentId` |
| Lifecycle | Created under a visible thread; retained on author departure; personal thread archived per D-11; cascades only with its parent artifact/workspace, never with the user |
| Authorization boundary | Read follows effective visibility. Edit: author. Delete: author; OWNER/ADMIN only for WORKSPACE threads. No comment may be shared independently of its thread. |
| New or extension | **Extension** |
| Status | CONFIRMED direction (D-02e); snapshot mechanism `ANALYSIS COMPLETE — NEEDS PRODUCT OWNER APPROVAL` (R-06) |

Consequence to document explicitly: **sharing a `PERSONAL` annotation also publishes its comment thread.** This is why unshare is dangerous (D-02d): reversing it would hide other members' replies.

### 3.6 `Activity` — extension

| Property | Proposed value |
|---|---|
| Responsibility | User-facing contribution/research event feed |
| Ownership | Workspace; actor attribution preserved |
| Existing fields | `id`, `workspaceId`, `actorId`, `type`, `resourceType`, `resourceId`, `metadata`, `createdAt` |
| New fields | `actorNameSnapshot String?`; `actorId` becomes nullable / non-cascading |
| New enum values (proposed) | `ANNOTATION_CREATED`, `ANNOTATION_UPDATED`, `ANNOTATION_DELETED`, `COMMENT_CREATED`, `COMMENT_UPDATED`, `COMMENT_DELETED`, `CONTENT_SHARED`; reserve `CONTENT_UNSHARED` for D-02d |
| Relationships | Workspace; actor; `resourceType/resourceId` (string registry, no FK) |
| Lifecycle | Append-only-in-practice feed; prunable per approved D-08b (12 months) |
| Authorization boundary | Read: all active workspace members. Personal content is **never** emitted; only the share event is. |
| New or extension | **Extension** |
| Status | CONFIRMED (D-08/D-11); enum/fields `ANALYSIS COMPLETE — NEEDS PRODUCT OWNER APPROVAL` for the snapshot mechanism (R-06) |

Metadata rule: ids and scalar labels only; never body, quoted text, file paths, credentials, or webhook URLs (existing `sanitizeMetadata`).

### 3.7 `AuditEvent` — existing, reuse

| Property | Value |
|---|---|
| Responsibility | Append-only security/administrative audit |
| Existing fields | `id`, `workspaceId?`, `workspaceName`, `actorId?`, `actorName`, `action`, `targetType`, `targetId`, `metadata`, `createdAt` |
| Relevant action | `CONTENT_SHARED` already exists in `AuditAction` and is currently unused |
| Lifecycle | Immutable; DB triggers block UPDATE/DELETE/TRUNCATE |
| Authorization boundary | OWNER-only read (D-08) |
| New or extension | **No schema change required** |
| Status | CONFIRMED (D-08) |

P3 uses `CONTENT_SHARED` for the share event. No unshare event is emitted; D-02d is explicitly approved to remain deferred (2026-11-26).

### 3.8 `WorkspaceMembership` — existing, departure trigger

| Property | Value |
|---|---|
| Responsibility | User's role/status in a workspace |
| Existing fields | `workspaceId`, `userId`, `role`, `status ACTIVE|DISABLED`, timestamps |
| Proposed optional fields | `leftAt DateTime?`, `departureReason String?` — only if needed for audit/UX; not approved |
| Lifecycle | ACTIVE → DISABLED/removed; last active OWNER protected (D-01a) |
| Authorization boundary | Removal/leave governed by P0 §7 |
| New or extension | **Existing**, semantics extended by P3-T09 |
| Status | CONFIRMED (P1) |

Departure is **not** user deletion. P3 must handle both:

- **Membership departure:** user remains; content retained; personal content **archived** (D-11 approved 2026-11-26); no reassignment; access revoked.
- **Account deletion:** governed by D-01c (blocked for sole active OWNER); authored content must not cascade-delete (D-11); exact FK/snapshot behavior is R-06.

### 3.9 `ContributionView` — approved read model (not a table)

| Property | Value |
|---|---|
| Responsibility | Cross-artifact, visibility-filtered listing of member contributions |
| Storage | **None** — derived query/API response; no `Contribution` table (D-15/D-15.1 `APPROVED`) |
| Shape (proposed) | `id`, `artifactType` (`annotation|comment|note|finding`), `paperId`, `paperTitle`, `topicIds`, `author {id, name, snapshot}`, `visibility`, `createdAt`, `deepLink`, `replyCount`, optional `excerpt` |
| Filters | `paperId`, `topicId` (incl. descendants), `memberId`, `artifactType`, cursor, limit |
| Authorization boundary | Active member only; `PERSONAL` items only for their author; no cross-workspace; archived workspace read-only |
| Lifecycle | Ephemeral; never persisted as truth |
| Status | **`APPROVED` hybrid (2026-11-26):** no stored entity; attribution + `Activity` + read-only API. Artifact-type and detail filters (D-15.2/D-15.4/D-15.6) remain `NEEDS PRODUCT OWNER APPROVAL`. |

Explicit non-goal: this is not a `Contribution` entity and must not be used to reconstruct content after it is hidden or deleted. It must preserve the approved distinction between historical attribution, artifact ownership, and current access.

### 3.10 Paper sharing and library semantics — no new entity

"Paper sharing" is **not** a P3 visibility feature. The existing model is:

| Concept | Implemented semantics | P3 treatment |
|---|---|---|
| Saving a paper to a workspace | `WorkspacePaper` row; visible to every active member | Unchanged |
| Removing a paper | `WorkspacePaper.state = archived`; annotations/comments/history survive | Unchanged |
| Personal paper library | Does **not** exist; the library is workspace-shared by design | Out of P3 scope |
| External/public sharing of a paper or PDF | Does **not** exist; file bytes are workspace-private (D-06) | Out of P3 scope |
| Sharing a member's contribution on a paper | `PERSONAL → WORKSPACE` annotation share | P3-T05 |

Therefore P3 does not add a `PaperShare`, per-member paper visibility, public link, or library-level access grant. A paper is shared by virtue of being in the workspace library; a *contribution* on that paper may independently be personal or shared. This distinction prevents "paper sharing" from being confused with D-02 contribution sharing.

**Status:** CONFIRMED (existing P1/P2 behavior; no new entity).

### 3.11 `Note` — proposed new entity (gated G01)

Only if the Product Owner authorizes it (D-15.2).

| Property | Proposed value |
|---|---|
| Responsibility | Human-authored research note anchored to a paper and/or topic |
| Ownership | Workspace owns row; author owns attribution |
| Fields | `id`, `workspaceId`, `paperId?`, `topicId?`, `authorId?`, `authorNameSnapshot`, `title`, `body` (Markdown), `visibility`, `sharedAt`, timestamps |
| Constraints | Exactly one anchor (`paperId` or `topicId`) or both? **Decision required.** Composite FKs to `WorkspacePaper`/`Topic`; visibility in SQL |
| Lifecycle | Create → optional share → retained after departure; personal content archived per D-11 |
| Authorization | Read per visibility; edit author-only; delete author/moderation for WORKSPACE |
| Status | PROPOSED, `NEEDS PRODUCT OWNER APPROVAL` (G01) |

If `Note` is not approved, P3 still works: contributions are annotations + comments only.

### 3.12 `Finding` — proposed new entity (gated G02)

Only if the Product Owner authorizes it (D-15.2).

| Property | Proposed value |
|---|---|
| Responsibility | A recorded research claim/result, citable and attributable |
| Ownership | Workspace; author attribution |
| Fields | `id`, `workspaceId`, `paperId?`, `topicId?`, `authorId?`, `authorNameSnapshot`, `statement`, `detail?`, `visibility`, `provenance` (`HUMAN|AI_ASSISTED`), `status` (`DRAFT|SHARED`), timestamps |
| Relationships | Paper/topic anchors; comments; future P5 relations (not in P3) |
| Lifecycle | Draft → shared; retained after departure; personal content archived per D-11 |
| Authorization | Read per visibility; edit author-only; delete author/moderation for WORKSPACE; AI-assisted findings visibly labelled |
| Status | PROPOSED, `NEEDS PRODUCT OWNER APPROVAL` (G02) |

`Finding` would not introduce `FindingRelation` or any graph edge in P3. Graph relations remain P5.

---

## 4. Relationship model

```mermaid
erDiagram
  WORKSPACE ||--o{ WORKSPACE_PAPER : owns
  PAPER ||--o{ WORKSPACE_PAPER : "canonical entry"
  WORKSPACE_PAPER ||--o{ ANNOTATION : anchors
  WORKSPACE_PAPER ||--o{ COMMENT : anchors
  WORKSPACE_PAPER ||--o{ WORKSPACE_PAPER_TOPIC : classified_by
  TOPIC ||--o{ WORKSPACE_PAPER_TOPIC : classifies
  TOPIC ||--o{ TOPIC : "parent (P2)"
  TOPIC ||--o{ TOPIC_RELATION : "semantic edge (P2)"
  USER ||--o{ ANNOTATION : authors
  USER ||--o{ COMMENT : authors
  ANNOTATION ||--o{ COMMENT : "thread (visibility inherited)"
  WORKSPACE ||--o{ ACTIVITY : records
  WORKSPACE ||--o{ AUDIT_EVENT : audits
  USER ||--o{ ACTIVITY : "actor (snapshot)"
  WORKSPACE_PAPER ||--o{ NOTE : "gated anchor"
  TOPIC ||--o{ NOTE : "gated anchor"
  WORKSPACE_PAPER ||--o{ FINDING : "gated anchor"
  TOPIC ||--o{ FINDING : "gated anchor"
```

**Reading the model:**

- Every artifact is anchored to `WorkspacePaper`; the topic path is `WorkspacePaper → WorkspacePaperTopic → Topic`.
- A contribution never points directly at a global `Paper`.
- `TopicRelation` is out of the contribution path.
- `Note`/`Finding` edges are dashed in intent: present only if G01/G02 are approved.

---

## 5. Authorization boundaries

### 5.1 Matrix

Legend: **O** owner, **A** admin, **M** member, **Au** artifact author, **N** non-member, **P** personal artifact. `✓` allowed, `–` denied, `404` concealed.

| Action | O | A | M | Au (own P) | Au (own W) | Other member (P) | N |
|---|---|---|---|---|---|---|---|
| Read WORKSPACE annotation/comment | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 404 |
| Read own PERSONAL annotation/comment | ✓ (as author) | ✓ (as author) | ✓ (as author) | ✓ | – | – | 404 |
| Read another's PERSONAL | – | – | – | – | – | – | 404 |
| Create annotation/comment | ✓ | ✓ | ✓ | – | – | – | 404 |
| Edit own annotation/comment | ✓ | ✓ | ✓ | ✓ | ✓ | – | 404 |
| Edit another's WORKSPACE artifact | – | – | – | – | – | – | 404 |
| Delete own artifact | ✓ | ✓ | ✓ | ✓ | ✓ | – | 404 |
| Moderate/delete another's WORKSPACE artifact | ✓ | ✓ | – | – | – | – | 404 |
| Moderate another's PERSONAL artifact | – | – | – | – | – | – | 404 |
| Share own PERSONAL → WORKSPACE | ✓ | ✓ | ✓ | ✓ | – | – | 404 |
| Share another's artifact | – | – | – | – | – | – | 404 |
| Unshare | – | – | – | – | – | – | — (deferred) |
| List contributions (paper/topic/member) | ✓ | ✓ | ✓ | ✓ | ✓ | visibility-filtered | 404 |
| Read archived workspace content | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | 404 |
| Write in archived workspace | – | – | – | – | – | – | 403 |

### 5.2 Rules

1. **Membership first:** every route resolves `getWorkspaceContext()`/`resolveApiWorkspace()`; non-members get `404`.
2. **Visibility second:** the Prisma `where` clause must include `(visibility = WORKSPACE OR authorId = ctx.userId)` for annotations; comments use the derived thread rule.
3. **Personal means personal within a workspace:** `PERSONAL` rows still carry `workspaceId`; they are not global.
4. **No admin override** for personal reads or writes (D-02a).
5. **Moderation only for WORKSPACE** (P0 §5 row 2; P3 acceptance criterion).
6. **Archived workspace:** reads allowed; writes `403`.
7. **Departed author:** cannot act; content remains readable per visibility; snapshot displayed; no impersonation.
8. **No existence leak:** another member's personal item returns `404`, not `403`.

---

## 6. Lifecycle and state

### 6.1 Annotation / Note / Finding

```
PERSONAL (author-only)
   │ explicit share (author)
   ▼
WORKSPACE (all active members)
   │
   ├── (no unshare — D-02d approved to remain deferred)
   ├── soft-delete/archive (proposed; not approved)
   └── author departure → retained; personal content archived (D-11 approved); no reassignment
```

- New artifacts default to `WORKSPACE` (D-02b) unless the author explicitly creates a personal draft.
- `sharedAt` is set only on an explicit `PERSONAL → WORKSPACE` transition; legacy/default WORKSPACE rows keep `NULL`.
- Deletion is author-controlled; OWNER/ADMIN moderation applies only to WORKSPACE artifacts.
- No state transition may be triggered by a background job.

### 6.2 Comment

```
effective visibility =
  annotation.visibility, if annotationId is set
  WORKSPACE, otherwise
```

- A comment cannot be shared/unshared independently.
- A reply in a personal thread is personal.
- When the thread is shared, all replies become visible together.
- Deleting a parent comment follows the existing thread cascade; deleting a user does not.

### 6.3 Activity

```
artifact mutation (WORKSPACE) → Activity row
artifact mutation (PERSONAL) → no Activity row
PERSONAL → WORKSPACE share → Activity(CONTENT_SHARED) + AuditEvent(CONTENT_SHARED)
```

- Feed retention follows approved D-08b.
- Artifact attribution outlives the feed.

### 6.4 Membership departure

```
ACTIVE membership
   │ leave / removal
   ▼
DISABLED or removed membership
   ├── access revoked immediately (including stale sessions / prior authorization)
   ├── WORKSPACE artifacts: retained, attribution preserved, no cascade
   ├── PERSONAL artifacts: retained and ARCHIVED; no transfer/reassignment (D-11 approved)
   └── AuditEvent(MEMBER_LEFT | MEMBER_REMOVED) emitted
```

**Policy status:** the product-level lifecycle is **`APPROVED`** (2026-11-26): retain, archive, revoke access, preserve attribution, no reassignment. The technical meaning of "archived" remains unresolved: exact representation/retrieval, whether administrators may read archived personal content, legal erasure, anonymization, and the snapshot/FK mechanism (R-06). No schema field for archival is approved by this document. See `P3-D11-FINAL-DECISION-REPORT.md`.

### 6.5 User deletion

- Blocked while the user is sole active OWNER of any workspace (D-01c).
- If allowed: authored artifacts retained with snapshot; `authorId` becomes `NULL`.
- Activity actor snapshot retained; no cascade erasure.
- Audit rows remain (append-only).

**Policy status:** the D-11 product policy (retain/archive/no cascade) is approved, but the snapshot mechanism is not (`ANALYSIS COMPLETE — NEEDS PRODUCT OWNER APPROVAL`, R-06). The exact fields, fallback display, backfill, FK behavior, and deletion strategy are in `P3-D11-FINAL-DECISION-REPORT.md` §4 and `P3-DECISION-RATIFICATION-REPORT.md` §4. Account deletion remains separate from membership departure.

---

## 7. Topic integration

### 7.1 Paper-level rollup (confirmed mechanism)

Every contribution is anchored to `WorkspacePaper`. The paper's topics are in `WorkspacePaperTopic`. Therefore:

- "Contributions to topic T" = contributions whose paper has an active link to T or any active descendant of T.
- "Contributions by member M in topic T" = intersection of the member filter and the topic subtree filter.
- Topic rename/move/archive does not rewrite contribution rows; only classification changes.

### 7.2 What P3 must not do

- Do not add `contribution.topicId` to every artifact; a paper may have many topics and classification can change.
- Do not reuse `TopicRelation` for contribution relationships.
- Do not create a `ContributionTopic` table in core P3.
- Do not assume `Project`/`ResearchArea` exists.

### 7.3 Gated extension

A direct `Topic`-anchored `Note`/`Finding` (no paper) is possible only if G01/G02 approve it. It needs a composite topic FK and a distinct rule: the contribution's topic is the anchor, not the paper classification. That is intentionally out of core P3 (D-15.5).

---

## 8. Migration implications (proposed, not executed)

| Change | Type | Risk / note |
|---|---|---|
| `Visibility` enum | Additive | None |
| `Annotation.visibility` default `WORKSPACE` | Additive + backfill | Existing rows preserve behavior |
| `Annotation.sharedAt` nullable | Additive | No backfill needed; share actor recorded in `AuditEvent` |
| `Annotation.authorNameSnapshot` | Additive + backfill | Backfill from `User.name`; fallback `"Former member"`; **do not use email** (R-06 recommendation) |
| `Annotation.authorId` nullable + FK `SetNull` | Constraint change | Must not delete rows; requires careful migration ordering |
| `Comment.authorNameSnapshot` | Additive + backfill | Same |
| `Comment.authorId` nullable + FK `SetNull` | Constraint change | Same |
| `Activity` new enum values | Additive | Enum values are additive in PostgreSQL |
| `Activity.actorNameSnapshot`; `actorId` nullable + `SetNull` | Additive + constraint change | Backfill from `User.name` |
| `AuditEvent` | No change | `CONTENT_SHARED` already exists |
| `WorkspaceMembership.leftAt` (optional) | Additive | Only if the archival workflow requires it; not approved |
| `Note` / `Finding` | New tables | Gated; not part of core migration |

**Rules:** additive only; never edit an applied migration; no destructive backfill; no cross-workspace default; every new tenant row carries `workspaceId`; composite FKs for paper/topic references.

---

## 9. Confirmed versus proposed (summary)

### 9.1 CONFIRMED (may be treated as requirements)

- Two visibility levels; author-only personal; no admin override; default WORKSPACE; sharing explicit/auditable.
- Comments inherit thread visibility; no independent field.
- Workspace tenancy and composite FKs.
- Topic is the authoritative classification substrate; paper-level rollup; no `KnowledgeNode` (R-05).
- Activity/Audit separation; no personal content in the feed.
- **No `Contribution` table**; attribution on artifacts + Activity + read-only API (D-15/D-15.1).
- Preserve historical attribution, artifact ownership, and current access as distinct concepts (D-15).
- **D-11 product policy:** retain departed members' personal content, archive it, do not reassign ownership, revoke Workspace access, preserve historical attribution, and never cascade-delete contributions (approved 2026-11-26).
- Author-snapshot principle and no cascade-delete (D-11 principle; exact mechanism pending R-06).
- One-way sharing only; unshare deferred by decision (D-02d).
- 404 for non-members; archived workspace read-only.
- P3 name and scope (R-01).

### 9.2 PROPOSED (requires approval)

- Snapshot field shapes, immutable-field rules, and FK conversion to nullable `SetNull` (R-06).
- Exact archival representation and retrieval policy for departed personal content.
- Whether archived personal content remains visible to Workspace administrators.
- Legal erasure/data-protection and anonymization policy.
- `ActivityType` additions.
- Contribution read-model filters: artifact types, retention horizon, reply aggregation (D-15.2/D-15.4/D-15.6).
- Direct topic-anchored contributions (D-15.5).
- `Note` and `Finding` entities (G01/G02).
- `WorkspaceMembership.leftAt` / departure metadata.
- Soft-delete/archive of artifacts as a general feature (distinct from the approved D-11 departure archive).

---

## 10. Traceability

| Claim | Source |
|---|---|
| Visibility semantics | `P0-product-decisions.md` §3.2, §9; §0A |
| Comment inheritance | `P0` §3.2 per-resource table |
| Activity/audit rules | `P0` §3.4 (D-08) |
| Author snapshot / no cascade | `P0` §0A line 45 (D-11); `P3-D11-FINAL-DECISION-REPORT.md` |
| D-11 final retain-and-archive policy | Product Owner instruction, 2026-11-26; `P3-PRODUCT-DECISIONS.md` §3.0 |
| Contribution projection | `P0` §0V.5; ADR-019; `P3-PRODUCT-DECISIONS.md` §2 |
| Topic substrate | `P2-TOPIC-HIERARCHY.md`; `schema.prisma` `Topic`, `WorkspacePaperTopic` |
| No KnowledgeNode | `DATA_MODEL.md:24`; `P2-knowledge-hierarchy-plan.md:47-53` |
| Actual cascades | `schema.prisma:636,680,768` |
| Audit snapshots | `schema.prisma:812-824` |
| D-02d deferral | `P0` §2 line 266; §3.2 C-03 |
| Actual P2 closure | `P2-T06-REPORT.md` |
