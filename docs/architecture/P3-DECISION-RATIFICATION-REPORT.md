# P3 — Decision Ratification Report

**Status:** Documentation only. No application code, schema, migration, API, test, or runtime configuration was changed. No P3 task was started.
**Date:** 2026-11-26
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`
**Phase:** P3 — Collaboration & Research Contributions (official name per R-01)

**Verdict: READY WITH RESTRICTED INITIAL SCOPE**

The approved decisions authorize **P3-T01–P3-T05 only**. P3-T06–P3-T11 and the gated entities remain blocked on unresolved Product Owner decisions. P3 is not fully implementation-ready.

---

## 1. Approved Product Owner decisions (2026-11-26)

These are recorded from the explicit Product Owner instruction. No approval is inferred from prior recommendations.

| ID | Approved decision | Consequence |
|---|---|---|
| **R-01** | Official phase name: **P3 — Collaboration & Research Contributions**. Scope is the collaborative paper workspace and research contribution functionality in the reconciled P3 documentation. The capability roadmap remains a separate planning axis. | Phase naming/scope is settled. `DEVELOPMENT_ROADMAP.md` Phase 3/8 labels are not execution P3. |
| **R-05** | `Topic` is the authoritative knowledge organization substrate. Use existing `Topic`, `TopicRelation`, `WorkspacePaperTopic`, and hierarchy/classification. Do not reintroduce `KnowledgeNode`. Do not create a parallel hierarchy. | The P2 deviation from D-03a is ratified. P3 uses the implemented Topic substrate only. |
| **D-15** | Approved **hybrid model**: no independent `Contribution` table; attribution stored on typed artifacts; `Activity` represents events rather than authoritative ownership; read-only API derives cross-artifact contribution views. Preserve the distinction between historical attribution, artifact ownership, and current access permissions. | No `Contribution` entity. Contribution history is a derived view. `Activity` is not ownership. |
| **D-15.1** | No stored `Contribution` entity (direct consequence of D-15). | Confirmed; no polymorphic contribution table. |
| **R-04 / D-02d** | **APPROVED: KEEP DEFERRED.** Do not implement unshare reversal or `WORKSPACE → PERSONAL` transitions in initial P3. Do not introduce speculative visibility-transition behavior. | One-way sharing only. G04 is explicitly prohibited, not merely unscheduled. |

**Consistency check:** the approvals do not contradict each other. `Topic` is the classification substrate; contributions attach to artifacts linked to `WorkspacePaper`; no generic node or contribution store is introduced. The approved D-15 distinction is now explicit in `P3-DOMAIN-MODEL.md` §1.1.

---

## 2. Remaining unresolved decisions (as of the original report; D-11 updated in §11)

| ID | Question | Status | Blocks |
|---|---|---|---|
| **R-02 / D-11 detail** | Departed member's `PERSONAL` content: product policy **approved as archive/no-reassignment (2026-11-26, §11)**. Remaining: attribution visibility, anonymization, legal erasure, archival representation, admin visibility. | `PRODUCT POLICY APPROVED`; technical/legal details `NEEDS PRODUCT OWNER APPROVAL` | P3-T09 |
| **R-06** | Identity snapshot implementation policy: exact fields, immutability/display rules, FK behavior, backfill fallback, membership-removal behavior. | `ANALYSIS COMPLETE — NEEDS PRODUCT OWNER APPROVAL` | P3-T08 |
| **D-15.2** | Which artifact types count as contributions in P3 (annotations/comments; `Note`/`Finding`?). | `NEEDS PRODUCT OWNER APPROVAL` | P3-T06, G01/G02 |
| **D-15.3** | Are reading interactions shared? | `NEEDS PRODUCT OWNER APPROVAL` | P3-T06 only; does **not** block T04 |
| **D-15.4** | Contribution-history retention horizon beyond Activity's 12 months. | `NEEDS PRODUCT OWNER APPROVAL` | P3-T06 |
| **D-15.5** | Direct topic-anchored contributions. | `NEEDS PRODUCT OWNER APPROVAL` | G03 only |
| **D-15.6** | Are replies separate contributions or aggregated? | `NEEDS PRODUCT OWNER APPROVAL` | P3-T06 |
| **G01** | Add `Note` entity in P3. | `NEEDS PRODUCT OWNER APPROVAL` | G01 |
| **G02** | Add `Finding` entity in P3. | `NEEDS PRODUCT OWNER APPROVAL` | G02 |
| **G03** | Direct topic-anchored contributions. | `NEEDS PRODUCT OWNER APPROVAL` | G03 |

The approved D-11 **principle** (retain attribution, no cascade delete) is not reopened. Only its implementation policy is unresolved.

---

## 3. Changes made to architecture documentation

| Document | Change |
|---|---|
| `P3-PRODUCT-DECISIONS.md` | Added §0 Product Owner approval record (R-01, R-05, D-15/D-15.1, R-04/D-02d). Updated D-15 status/recommendation, D-15 sub-decision table, D-02d status, decision register, and approval checklist. Added §3.9 R-02 focused analysis with data-lifecycle matrix. Unresolved items remain unresolved. |
| `P3-ARCHITECTURE-RECONCILIATION.md` | Updated C-03/C-05/C-06/C-07 resolution status with the 2026-11-26 approvals. Updated §5.3 P3 identity as ratified. Rewrote §8 decision-status table. |
| `P3-DOMAIN-MODEL.md` | Added §1.1 "three concepts" (historical attribution / artifact ownership / current access). Marked `ContributionView` approved hybrid. Marked snapshot mechanism as R-06-pending and departure policy as R-02-pending. Updated confirmed/proposed summary. |
| `P3-ROADMAP.md` | Marked T01–T05 `READY — INITIAL SCOPE`; T06–T11 `BLOCKED` with named decisions; G04 `APPROVED: KEEP DEFERRED`; updated waves, dependencies, and exit criteria. |
| `P3-DECISION-RATIFICATION-REPORT.md` | New: this report. |

No historical decision record (`P0-product-decisions.md`, `P1-*`, `P2-*`, `DEVELOPMENT_ROADMAP.md`, `ARCHITECTURE_AUDIT.md`) was edited. Original decision IDs are preserved. No approval was fabricated.

---

## 4. R-06 — Identity snapshot investigation

### 4.1 Question

Do the proposed identity-snapshot changes correctly implement the already-approved D-08 (actor retained as an immutable snapshot; no FK cascade that erases history) and D-11 (retain author snapshot; do not cascade-delete contributions)?

**Conclusion:** the direction is correct and necessary. The specific implementation policy is **not approved** and remains `NEEDS PRODUCT OWNER APPROVAL` because it changes schema, display semantics, and personal-data handling.

### 4.2 Which models require snapshots

| Model | Field(s) | Required in P3? | Reason |
|---|---|---|---|
| `Annotation` | `authorId`, `authorNameSnapshot` | **Yes** | Primary contribution; currently `authorId` cascades on user delete |
| `Comment` | `authorId`, `authorNameSnapshot` | **Yes** | Discussion contribution; currently cascades |
| `Activity` | `actorId`, `actorNameSnapshot` | **Yes** | D-08 explicitly requires an immutable actor snapshot; currently cascades |
| `AuditEvent` | `actorId?`, `actorName` | **No change** | Already compliant: nullable id + immutable name snapshot |
| `Note` (gated) | `authorId?`, `authorNameSnapshot` | If G01 approved | Must be designed with snapshots from day one |
| `Finding` (gated) | `authorId?`, `authorNameSnapshot` | If G02 approved | Same |
| `Topic` | `createdById` | **No** (P3) | Classification metadata, not a contribution; already `SetNull`, no snapshot |
| `TopicRelation` | `createdById` | **No** (P3) | Semantic edge metadata; P5 ownership |
| `WorkspacePaper` | `importedById` | **No** (P3) | Import attribution, not a research contribution; already `SetNull` |
| `WorkspacePaperTopic` | `createdById` | **No** (P3) | Classification action, not a contribution |
| `Workspace` | `createdById` | **No** (P3) | Audit log already covers workspace lifecycle |
| `BackgroundTask` | `createdById` | **No** (P3) | Machine-task creator, not a contribution |

### 4.3 Which fields must be immutable

| Field | Rule |
|---|---|
| `authorNameSnapshot` / `actorNameSnapshot` | Set once at creation; never updated by profile rename, membership change, or backfill after a value exists. Backfill only fills `NULL` rows. |
| `authorId` / `actorId` | Never reassigned; may become `NULL` only on user deletion (`SetNull`). |
| `createdAt` | Immutable. |
| `sharedAt` | Set once on explicit share; immutable after. The share actor is recorded by `AuditEvent`; no `sharedById` is required in initial P3. |
| `visibility` | Mutable only through the approved `PERSONAL → WORKSPACE` share; no unshare (D-02d keep-deferred). |

**Open display policy (approval required):** while the user exists, display the live profile name and retain the snapshot as fallback; after deletion, display the snapshot. The alternative — always display the creation-time snapshot — is historically accurate but can look stale. This choice affects UX, not the schema.

**PII recommendation:** store **name only**, not email, ORCID, or other identifiers. The audit log already stores `actorName`; adding email would expand personal data without a product need.

### 4.4 Referential integrity implications

1. `Annotation.authorId`, `Comment.authorId`, `Activity.actorId` become **nullable**.
2. Their foreign keys change from `ON DELETE CASCADE` to `ON DELETE SET NULL`.
3. Existing indexes on `authorId` / `actorId` remain (partial indexes optional).
4. The snapshot is a plain string with no FK; it is not a substitutable identity.
5. `Comment.parent` and `Annotation` FKs are unchanged; deleting a user must not touch thread structure.
6. `AuditEvent` needs no change: it has no FK and already stores nullable ids + names.
7. No composite `(workspaceId, userId)` FK is possible because `User` is global; workspace isolation remains enforced by `workspaceId` on the artifact.

### 4.5 Behavior after user deletion

| Aspect | Proposed behavior |
|---|---|
| Sole active OWNER | Deletion blocked (D-01c, unchanged) |
| Authored artifacts | Retained; `authorId = NULL`; snapshot displayed |
| Comments/threads | Retained; thread structure intact; author snapshot displayed |
| Activity | Retained; `actorId = NULL`; actor snapshot displayed |
| Audit | Retained (already append-only) |
| Author-only actions | Impossible for the deleted user; no impersonation |
| Moderation | Only `WORKSPACE` artifacts; `PERSONAL` per R-02 |
| `PERSONAL` content | Disposition governed by R-02 (archive recommended) |

### 4.6 Behavior after membership removal

Membership removal is **not** user deletion. The `User` row remains.

| Aspect | Proposed behavior |
|---|---|
| `authorId` | Remains populated; no snapshot change |
| Access | Immediately lost because the membership is gone |
| Artifacts | Retained; readable per visibility |
| `PERSONAL` content | Disposition per R-02 |
| Rejoining | Authorship link still exists; author controls return if the user rejoins. **Needs confirmation** as part of R-06 policy. |
| Audit | `MEMBER_REMOVED` / `MEMBER_LEFT` emitted |
| Other workspaces | Unaffected |

### 4.7 Migration and backfill requirements

1. Add nullable `authorNameSnapshot` / `actorNameSnapshot` columns.
2. Backfill from `User.name`; fallback to a neutral label (`"Former member"`). **Do not** use email as the fallback (PII minimization).
3. Make `authorId` / `actorId` nullable, drop and recreate the FKs with `ON DELETE SET NULL`.
4. Backfill must be idempotent and must never overwrite an existing snapshot.
5. After backfill, a contract step may set the snapshot columns `NOT NULL`; `authorId` stays nullable permanently.
6. Migration must be tested on a disposable DB with: named users, null-name users, users with existing contributions, and a simulated deletion.
7. No row is deleted; rollback is a forward fix, not a restore.
8. Batched backfill for large tables; no destructive rewrite.

### 4.8 R-06 policy decision required

**Status: `NEEDS PRODUCT OWNER APPROVAL`.**

Approve or amend:

- Store name-only snapshots (recommended).
- Backfill fallback label (`"Former member"` recommended).
- Display live name while active, snapshot after deletion (recommended).
- On membership rejoin, restore author controls (recommended) or treat as historical only.
- No cascade deletion of artifacts or Activity.
- Any anonymization/erasure workflow is separate and legal-reviewed.

Until approved, **P3-T08 must not start**. The approved D-08/D-11 principles are not in question; only this policy is.

---

## 5. R-02 — Member departure focused recommendation

> **Update (2026-11-26):** this recommendation was accepted in part and superseded by the final D-11 policy in §11. The approved outcome is **archive, no reassignment**. The text below is preserved as the pre-decision analysis.

Full analysis: `P3-PRODUCT-DECISIONS.md` §3.9.

**Original recommendation (not approved at the time):**

- Default: **archive** a departing member's `PERSONAL` artifacts; do **not** delete and do **not** auto-publish.
- `WORKSPACE` artifacts: retained and readable; attribution preserved.
- Archived `PERSONAL` content: not readable by members, including OWNER/ADMIN (D-02a); only an explicitly authorized legal/compliance process may access it.
- Reassign to workspace only as an explicit, disclosed per-workspace policy.
- Anonymization only on an approved legal request.
- Deletion only for legal erasure or workspace purge.

**Data lifecycle:**

| Stage | `WORKSPACE` artifact | `PERSONAL` artifact | Attribution | `Activity` | `AuditEvent` |
|---|---|---|---|---|---|
| Active member | Readable | Author-only | Live + snapshot | Workspace events | Membership events |
| Membership removed | Retained | Archive (APPROVED 2026-11-26) | Preserved; author cannot act | Retained | `MEMBER_REMOVED`/`MEMBER_LEFT` |
| Account deleted | Retained; `authorId` null | Archive + null | Snapshot | Retained | Retained |
| Legal erasure | Separate workflow | Separate workflow | Per legal policy | Redact | Retain redacted (D-08c) |
| Workspace purge | Deleted | Deleted | Deleted | Purged (D-08b) | Retained redacted |

**Status (updated):** product policy `APPROVED` (2026-11-26): archive, no reassignment. Remaining technical/legal details are unresolved. See §11.

---

## 6. Updated P3 roadmap status

| Task | Status | Reason |
|---|---|---|
| P3-T01 | `READY — INITIAL SCOPE` | Approved R-01/R-05/D-02 |
| P3-T02 | `READY — INITIAL SCOPE` | Approved D-02a/b/e |
| P3-T03 | `READY — INITIAL SCOPE` | Depends T02 |
| P3-T04 | `READY — INITIAL SCOPE` | Approved D-08; no reading activity emitted |
| P3-T05 | `READY — INITIAL SCOPE` | Approved D-02c; D-02d keep-deferred |
| P3-T06 | `BLOCKED` | D-15.2, D-15.4, D-15.6 pending |
| P3-T07 | `BLOCKED` | Depends T06 |
| P3-T08 | `BLOCKED` | R-06 policy pending |
| P3-T09 | `BLOCKED` | D-11 policy approved; R-06 + archival representation/admin visibility/legal details pending |
| P3-T10 | `BLOCKED` | Depends T06 |
| P3-T11 | `BLOCKED` | Closure after scope |
| G01 `Note` | `NEEDS PRODUCT OWNER APPROVAL` | D-15.2/G01 |
| G02 `Finding` | `NEEDS PRODUCT OWNER APPROVAL` | D-15.2/G02 |
| G03 topic-anchored | `NEEDS PRODUCT OWNER APPROVAL` | D-15.5 |
| G04 unshare | `APPROVED: KEEP DEFERRED` | Must not be implemented |

Dependency order remains valid: `T01 → T02 → T03/T04 → T05 → T06 → T07`, with `T08 → T09` and `T10 → T11`. No task reintroduces `KnowledgeNode`, a parallel hierarchy, or a `Contribution` table. No task implements unshare.

---

## 7. Remaining implementation blockers

1. **D-11 technical/legal details** — archival representation/retrieval, administrator visibility of archived personal content, legal erasure, anonymization. Blocks T09. (Product policy is already approved; see §11.)
2. **R-06** — identity snapshot policy. Blocks T08.
3. **D-15.2** — artifact types. Blocks T06/T07 and G01/G02.
4. **D-15.4** — contribution-retention horizon. Blocks T06/T07.
5. **D-15.6** — reply aggregation. Blocks T06/T07.
6. **D-15.3** — reading-activity visibility. Blocks the final T06 contribution view (not T04).
7. **D-15.5** — direct topic contributions. Blocks G03 only.
8. **G01/G02** — optional entities; not required for T01–T05, but they change T06's artifact types if approved.

No schema or authorization blocker exists for T01–T05.

---

## 8. Recommended next Product Owner decisions (in order)

1. **D-15.2** — artifact types: annotations + top-level comments; approve or reject `Note`/`Finding`.
2. **D-15.4** — contribution retention: artifact attribution persists; Activity follows 12 months.
3. **D-15.6** — replies aggregated, not separate contributions.
4. **R-06** — identity snapshot policy per §4.8.
5. **D-11 technical/legal details** — archival representation/retrieval, administrator visibility, legal-erasure boundary, anonymization (product policy already approved in §11).
6. **D-15.3** — reading activity remains personal.
7. **D-15.5 / G03** — direct topic contributions (optional).
8. **G01/G02** — `Note`/`Finding` entities (optional).

Completing 1–5 unblocks T06–T09. T01–T05 can begin immediately under the restricted scope.

---

## 9. Final Git state

Verified after all documentation writes:

| Item | Value |
|---|---|
| Branch | `feat/llm-api-key-encryption` |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` |
| Staged | 0 |
| Modified tracked | 64 |
| Deleted tracked | 3 |
| Untracked entries | 86 |
| Untracked files | 181 (180 + this report) |
| `git diff --check` | clean |
| Application code / schema / migrations | unchanged |
| Tests | unchanged |
| P3 implementation | not started |

No reset, clean, stash, branch switch, staging, commit, or push was performed. All pre-existing user changes are preserved.

---

## 10. Verdict

**READY WITH RESTRICTED INITIAL SCOPE**

- **P3-T01 can safely begin** under the approved decisions, together with T02–T05 as the restricted initial scope.
- **Full P3 is not ready.** T06–T11 and G01–G03 remain blocked on explicit Product Owner decisions.
- **Unshare is not merely missing; it is approved to remain deferred.** G04 must not be implemented.
- **No implementation was started by this report.**

The project now has a reliable, approved architecture baseline for the initial collaboration/visibility work, and a precise decision queue for the contribution, attribution, and departure work that follows.

---

## 11. Addendum — D-11 final decision (2026-11-26, later same day)

> **Status:** explicit Product Owner decision recorded. This addendum supersedes the pre-addendum status of R-02/D-11 only. Sections 1–10 above are preserved as the earlier record; where they conflict with this addendum on D-11, this addendum governs.

### 11.1 Approved D-11 content lifecycle policy

When a member leaves or is removed from a Workspace:

1. **Retain personal content** — do not delete it merely because the member left.
2. **Archive personal content** — retain and archive it; do not transfer or reassign ownership to another member.
3. **Revoke Workspace access** — no access to new content or future activity; no stale-session or previously issued authorization may preserve access.
4. **Preserve historical attribution** — do not erase authorship as a side effect of removal; do not cascade-delete historical contributions.
5. **No automatic reassignment** — do not transfer personal content to an administrator or another member.

This resolves the reassign-vs-archive product question in favor of **archive**.

### 11.2 Still unresolved after the D-11 approval

- Exact archival representation and retrieval policy.
- Whether archived personal content is visible to Workspace administrators.
- Legal erasure/data-protection obligations and anonymization.
- Historical identity snapshot schema and immutable attribution fields (**R-06**).
- Foreign-key behavior and database deletion strategy (**R-06**).

These are not approved by the D-11 policy. They remain blockers for P3-T08/P3-T09 where they affect schema or authorization.

### 11.3 Updated decision/roadmap status

| Item | Pre-addendum | Current |
|---|---|---|
| D-11 product policy (R-02) | Analysis complete / approval required | **APPROVED (2026-11-26): retain + archive, no reassignment** |
| D-11 technical/legal details | Part of R-02 | **Still unresolved** |
| R-06 identity snapshot policy | Unresolved | **Still unresolved** |
| P3-T09 | Blocked on R-02 | **Still blocked** on R-06 + archival representation/admin visibility/legal details |
| P3-T08 | Blocked on R-06 | **Still blocked** on R-06 |
| Initial scope | P3-T01–T05 | **Unchanged: P3-T01–T05** |

The restricted-scope verdict remains valid. See `P3-D11-FINAL-DECISION-REPORT.md` for the final readiness assessment and verdict.
