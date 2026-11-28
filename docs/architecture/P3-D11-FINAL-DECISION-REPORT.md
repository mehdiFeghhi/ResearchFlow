# P3 — D-11 Final Decision Report

**Status:** Documentation and readiness verification only. No P3-T01 implementation was started. No application code, schema, migration, test, or runtime configuration was changed.
**Date:** 2026-11-26
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / HEAD:** `feat/llm-api-key-encryption` / `81edda5c4f48be3d5400c121b81567d7051b6093`
**Phase:** P3 — Collaboration & Research Contributions

**Verdict: `READY TO START P3-T01`**

---

## 1. Final D-11 decision

The Product Owner has finalized the departed-Workspace-member content lifecycle policy:

> When a member leaves or is removed from a Workspace:
>
> 1. **Retain personal content.** Do not delete the member's personal notes or content merely because they left. Preserve existing content and its historical attribution.
> 2. **Archive personal content.** Personal content belonging to the departed member must be retained and archived. Do not transfer or reassign ownership to another Workspace member.
> 3. **Revoke Workspace access.** The departed member must lose access to the Workspace, must not access new content or future activity, and must not retain access through stale sessions or previously issued authorization.
> 4. **Preserve historical attribution.** Preserve the identity associated with historical contributions. Do not erase authorship as a side effect of membership removal. Do not cascade-delete historical contributions.
> 5. **No automatic reassignment.** Do not automatically transfer personal content to an administrator or another member.

**Status:** `APPROVED` (Product Owner, 2026-11-26).

This resolves the reassign-vs-archive product question in favor of **archive**. It refines the D-11 principle already recorded in `P0-product-decisions.md` §0A; it does not rewrite that historical record.

---

## 2. Approved versus unresolved

### 2.1 Approved product-level policy

| Item | Status |
|---|---|
| Retain personal content on departure | `APPROVED` |
| Archive personal content (not delete) | `APPROVED` |
| No transfer/reassignment of ownership | `APPROVED` |
| Immediate Workspace access revocation (incl. stale sessions) | `APPROVED` |
| Preserve historical attribution | `APPROVED` |
| No cascade-delete of historical contributions | `APPROVED` |

### 2.2 Explicitly unresolved — not approved, not inferred

| Detail | Status |
|---|---|
| Legal erasure and data-protection obligations | `NEEDS PRODUCT OWNER APPROVAL` / legal review |
| Exact archival representation and retrieval policy | `NEEDS PRODUCT OWNER APPROVAL` |
| Whether archived personal content remains visible to Workspace administrators | `NEEDS PRODUCT OWNER APPROVAL` |
| Historical identity snapshot schema and immutable attribution fields | `NEEDS PRODUCT OWNER APPROVAL` (R-06) |
| Anonymization requirements where legally required | `NEEDS PRODUCT OWNER APPROVAL` / legal review |
| Foreign-key behavior and database deletion strategy | `NEEDS PRODUCT OWNER APPROVAL` (R-06) |

The D-11 approval does **not** imply any of these. In particular, no `archivedAt` column, archive table, admin-read path, anonymization rule, or FK action is approved by this report.

---

## 3. Documents updated

| Document | Change |
|---|---|
| `P3-PRODUCT-DECISIONS.md` | Added §3.0 approved D-11 policy; updated §0 approval record; marked P-E2 archive approved; reassessed R-02; updated decision register, checklist, and traceability. |
| `P3-ARCHITECTURE-RECONCILIATION.md` | Resolved C-04 at product-policy level; preserved technical/legal gaps; updated §8 R-02 row and header status. |
| `P3-DOMAIN-MODEL.md` | Reflected approved retain-and-archive lifecycle; kept archive representation/schema unapproved; preserved the three-concept distinction; updated confirmed/proposed summary. |
| `P3-ROADMAP.md` | Updated T09 to the approved archive policy while keeping it blocked; added R-06/archival-detail gates; removed `sharedById` from T01/T05 to keep T01 independent of R-06; updated waves and exit criteria. |
| `P3-DECISION-RATIFICATION-REPORT.md` | Added dated §11 addendum recording the D-11 approval and updated statuses; earlier sections preserved as history. |
| `P3-D11-FINAL-DECISION-REPORT.md` | New: this report. |

No `P0`, `P1`, `P2`, roadmap, or audit historical decision record was modified.

### 3.1 Documentation consistency check

All updated P3 documents agree on the following:

| Invariant | Status |
|---|---|
| Official phase name is **P3 — Collaboration & Research Contributions** | Consistent |
| `Topic` is the authoritative hierarchy/classification substrate; no `KnowledgeNode` | Consistent |
| D-15 contribution model is the approved hybrid: attribution on artifacts + `Activity` events + read-only API; no `Contribution` table | Consistent |
| D-02d unshare remains deferred/prohibited in initial P3 | Consistent |
| D-11 retain-and-archive policy is approved; no reassignment | Consistent |
| R-06 identity-snapshot/FK policy remains separate and unresolved | Consistent |
| Initial implementation scope is restricted to P3-T01–P3-T05 | Consistent |

`git diff --check` passes. The complete documentation diff consists only of the six P3 documentation files; no unrelated source, schema, migration, or test file was touched.

---

## 4. P3 task readiness table

| Task | Status | Reason |
|---|---|---|
| P3-T01 | `READY` | Approved D-02/R-01/R-05; no R-06 or D-15 dependency |
| P3-T02 | `READY` | Depends T01; approved D-02a/b/e |
| P3-T03 | `READY` | Depends T02 |
| P3-T04 | `READY` | Approved D-08; emits no reading activity |
| P3-T05 | `READY` | Approved D-02c; one-way share; D-02d keep-deferred |
| P3-T06 | `BLOCKED` | D-15.2 / D-15.4 / D-15.6 pending |
| P3-T07 | `BLOCKED` | Depends T06 |
| P3-T08 | `BLOCKED` | R-06 snapshot/FK policy pending |
| P3-T09 | `BLOCKED` | D-11 policy approved; R-06 + archival representation/admin visibility/legal details pending |
| P3-T10 | `BLOCKED` | Depends T06 |
| P3-T11 | `BLOCKED` | Closure after the approved scope |
| G01 `Note` | `NEEDS PRODUCT OWNER APPROVAL` | D-15.2/G01 |
| G02 `Finding` | `NEEDS PRODUCT OWNER APPROVAL` | D-15.2/G02 |
| G03 topic-anchored | `NEEDS PRODUCT OWNER APPROVAL` | D-15.5 |
| G04 unshare | `PROHIBITED` | D-02d approved keep-deferred |

The approved initial scope remains **P3-T01–P3-T05**. The D-11 approval does not expand it and does not unblock T08/T09.

---

## 5. P3-T01 readiness assessment

P3-T01 is **"Visibility and sharing schema foundation"**. Its current scope:

- Add `Visibility` enum (`PERSONAL`, `WORKSPACE`).
- Add `Annotation.visibility` defaulting to `WORKSPACE`.
- Add nullable `Annotation.sharedAt`.
- Add visibility indexes.
- Backfill existing annotations as `WORKSPACE` with `sharedAt = NULL`.
- No route or behavior change.

### 5.1 Condition-by-condition verification

| Condition | Result | Evidence / reasoning |
|---|---|---|
| **Dependencies are satisfied** | ✅ | Requires only approved D-02a/b/e, R-01, R-05. No R-06, no D-15 detail. |
| **Does not require unresolved R-06** | ✅ | T01 adds no author snapshot, no author/actor FK change, no nullable-author handling, and no `sharedById`. Share actor is recorded later by `AuditEvent`. |
| **Does not require unresolved D-15 decisions** | ✅ | T01 creates storage only; it does not build the contribution read model, choose artifact types, define reply aggregation, or set retention. |
| **No unapproved ownership/attribution semantics** | ✅ | The workspace already owns the row; `visibility` changes read access only; `sharedAt` records a share transition. No ownership transfer, no author snapshot, no reassignment, no attribution rewrite. |
| **Compatible with actual P2 Topic architecture** | ✅ | `Annotation` already has a composite FK to `WorkspacePaper(workspaceId, paperId)`. T01 adds columns/indexes on `Annotation` only. It does not touch `Topic`, `TopicRelation`, `WorkspacePaperTopic`, and does not introduce `KnowledgeNode`, `Project`, or `ResearchArea`. |
| **No unapproved unsharing behavior** | ✅ | T01 adds no transition endpoint and no unshare state. `sharedAt` is one-way metadata; D-02d remains keep-deferred. No `WORKSPACE → PERSONAL` path exists. |
| **Implementable independently of T02–T05** | ✅ | T01 is a schema + backfill task with no route/UI dependency. It deliberately leaves the columns unread until T02; a static test asserts no route consults `visibility` yet. T02–T05 add enforcement, moderation, activity, and share on top. |
| **Preserves existing behavior** | ✅ | Default/backfill `WORKSPACE` preserves the current all-shared behavior (D-02b). No existing query changes. |
| **Safe migration** | ✅ | Additive enum/columns/indexes; backfill is deterministic; no destructive change; no user FK; no cross-workspace default. |

### 5.2 Specific safeguards required during implementation

These are implementation guardrails, not new decisions:

1. Do not add `sharedById`, `archivedAt`, `archivedById`, author snapshots, or any user FK in T01.
2. Do not change `Annotation.author` / `Comment.author` FK behavior in T01.
3. Do not add any read filter, share endpoint, or unshare endpoint.
4. Do not touch Topic or add a knowledge hierarchy.
5. Keep the migration additive and backfill-only; verify zero drift on a disposable DB.
6. Add a static guard that no route reads `visibility` until T02.

### 5.3 Conclusion

**P3-T01 can safely begin.** It is independent, approved, behavior-preserving, and does not prejudge D-11 archival mechanics, R-06 snapshots, note/finding scope, contribution reporting, or unshare.

---

## 6. Remaining blockers

1. **D-15.2** — artifact types in the contribution model. Blocks T06/T07.
2. **D-15.4** — contribution retention horizon. Blocks T06/T07.
3. **D-15.6** — reply aggregation. Blocks T06/T07.
4. **D-15.3** — reading-activity visibility. Blocks the final T06 view (not T04).
5. **R-06** — identity snapshot schema, immutable fields, FK behavior, backfill/display policy. Blocks T08 and contributes to T09.
6. **D-11 technical/legal details** — exact archival representation/retrieval, administrator visibility of archived personal content, legal erasure/data protection, anonymization. Blocks T09.
7. **G01/G02/G03** — optional entities/features; not required for T01–T05.
8. **D-15.5** — direct topic contributions. Blocks G03 only.

No blocker affects P3-T01–P3-T05.

---

## 7. Git preservation verification

Verified before and after the documentation writes:

| Item | Value |
|---|---|
| Branch | `feat/llm-api-key-encryption` |
| HEAD | `81edda5c4f48be3d5400c121b81567d7051b6093` |
| Staged | 0 |
| Modified tracked | 64 |
| Deleted tracked | 3 |
| Untracked entries | 86 |
| Untracked files | 182 (181 + this report) |
| `git diff --check` | clean |
| Application code / schema / migrations | unchanged |
| Tests | unchanged |
| P3 implementation | not started |

No reset, clean, stash, branch switch, staging, commit, or push was performed. All pre-existing user changes are preserved. Only P3 documentation files were written.

---

## 8. Final verdict

**`READY TO START P3-T01`**

- D-11 retain-and-archive policy is approved and accurately documented.
- Approved policy is clearly separated from unresolved technical/legal details.
- Historical decision records are untouched.
- No unresolved decision is falsely marked approved.
- P3-T01 readiness is explicitly verified against every required condition.
- No application code, schema, migration, or test changed.
- No user changes were lost; nothing was staged, committed, or pushed.

**P3-T01 was not started in this execution.** The restricted initial scope remains P3-T01–P3-T05; full P3 remains blocked on R-06, the D-11 technical/legal details, and D-15.2–D-15.6.
