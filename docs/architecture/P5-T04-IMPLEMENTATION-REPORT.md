# P5-T04 — Permissions & Audit

**Status:** `IMPLEMENTED — verified, not committed`.
**Date:** 2026-11-29
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / verified HEAD:** `feat/llm-api-key-encryption` / `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`
**Scope:** T5-4 only — permission hardening and audit completion for `ReadingReport`, `ResearchFinding`, `Discussion` and the schema-only `FindingRelation`, without changing approved D-02/D-11 semantics, publication/share distinctions, P3/P4 deletion policies, or adding graph/AI features.

Related: `IMPLEMENTATION_PLAN.md` Phase 5, `DEVELOPMENT_ROADMAP.md` Phase 5, `DATA_MODEL.md` §11.7, ADR-009, `P3-DOMAIN-MODEL.md`, `P4-ARCHITECTURE-ASSESSMENT.md`, `P5-T01-IMPLEMENTATION-REPORT.md`, `P5-T02-IMPLEMENTATION-REPORT.md`, `P5-T03-IMPLEMENTATION-REPORT.md`.

---

## 1. Authoritative T5-4 scope

The plan order is `T5-1 schema → T5-2 editor → T5-3 Discussion + publish → T5-4 permissions/audit`. T5-4 has no separate detailed spec; its authoritative meaning is assembled from:

- the Phase 5 requirement for “permissions” and explicit sharing/publication;
- D-02/D-02a–e visibility and author-only PERSONAL rules;
- D-08’s two-log model: `Activity` is the user-facing feed, `AuditEvent` is the append-only security log;
- P3’s approved contribution rule (WORKSPACE mutations emit Activity; PERSONAL mutations emit nothing; audit is reserved for security/administrative events);
- P4’s assessment that human task edits are product activity, not audit;
- ADR-009 for Discussion anchor inheritance;
- the existing P5 implementations and their documented gaps.

### Concrete gaps found and closed

1. **Report/finding create, update and archive emitted no Activity.** P3 requires contribution mutations to appear in the feed when WORKSPACE-visible; P5-T01/T02 had omitted them.
2. **Hidden PERSONAL rows returned `403` on update/archive/publish.** That leaked existence to non-authors. They now return `404`, matching P3’s hidden-row convention.
3. **A finding could anchor to another author’s PERSONAL report.** `assertReportInWorkspace` checked only tenant/archive state. It now applies the central visibility predicate.
4. **A finding linked to a PERSONAL report exposed that report’s title to other members.** The finding DTO now includes the report only when the viewer can read it.
5. **A report’s `findingCount` counted other authors’ PERSONAL findings.** The count is now visibility-filtered.
6. **Filtering findings by an inaccessible PERSONAL report could probe existence.** It now returns an empty page.
7. **An archived PERSONAL output could be shared.** Sharing now rejects archived rows with `409 OUTPUT_ARCHIVED` and writes no event.

No new role or permission was invented. Existing author/OWNER/ADMIN rules were preserved.

---

## 2. Permission matrix

Legend: `M` = active member; `A` = author; `O` = OWNER/ADMIN; `—` = denied. Every operation first requires active Workspace membership and resolves the route Workspace server-side.

| Operation | Required authority | Visibility / lifecycle rule | Activity | AuditEvent | Transaction |
|---|---|---|---|---|---|
| Report create | M | Any allowlisted `visibility`; paper anchor must be same-Workspace | `READING_REPORT_CREATED` only if WORKSPACE | — | create + activity |
| Report read/list | M | WORKSPACE or author’s PERSONAL; count excludes invisible findings | — | — | read only |
| Report update | A, or O on WORKSPACE | Hidden PERSONAL → 404; archived → 409 | `READING_REPORT_UPDATED` only if WORKSPACE | — | update + activity |
| Report archive | A, or O on WORKSPACE | Hidden PERSONAL → 404; idempotent | `READING_REPORT_ARCHIVED` once if WORKSPACE | — | update + activity |
| Report publish | A, or O on WORKSPACE | Archived → 409; repeat idempotent | `CONTENT_PUBLISHED` if WORKSPACE | `CONTENT_PUBLISHED` | update + both |
| Report share | A only | PERSONAL → WORKSPACE; archived → 409; repeat idempotent | `CONTENT_SHARED` | `CONTENT_SHARED` | update + both |
| Finding create | M | Same as report; `reportId` must be readable and unarchived | `RESEARCH_FINDING_CREATED` only if WORKSPACE | — | create + activity |
| Finding read/list | M | WORKSPACE or author’s PERSONAL; related PERSONAL report hidden | — | — | read only |
| Finding update | A, or O on WORKSPACE | Hidden PERSONAL → 404; archived → 409; new report anchor must be readable | `RESEARCH_FINDING_UPDATED` only if WORKSPACE | — | update + activity |
| Finding archive | A, or O on WORKSPACE | Hidden PERSONAL → 404; idempotent | `RESEARCH_FINDING_ARCHIVED` once if WORKSPACE | — | update + activity |
| Finding publish | A, or O on WORKSPACE | Archived → 409; repeat idempotent | `CONTENT_PUBLISHED` if WORKSPACE | `CONTENT_PUBLISHED` | update + both |
| Finding share | A only | PERSONAL → WORKSPACE; archived → 409; repeat idempotent | `CONTENT_SHARED` | `CONTENT_SHARED` | update + both |
| Discussion list/read | M + readable anchor | Inherits anchor; PERSONAL anchor author-only | — | — | read only |
| Discussion create/reply | M + readable anchor | Parent must be live and same anchor | `DISCUSSION_CREATED` only if WORKSPACE anchor | — | create + activity |
| Discussion update/delete | A, or O on WORKSPACE anchor | Hidden anchor → 404; archived anchor → 404; delete is tombstone | `DISCUSSION_UPDATED` / `DISCUSSION_DELETED` only if WORKSPACE anchor | — | update + activity |
| FindingRelation create/read | No user API | Schema-only; composite tenant FKs + unique edge key | — | — | deferred graph task |
| Activity read | M | Workspace-scoped; no PERSONAL contribution events exist | — | — | read only |
| Audit read | OWNER only | Workspace-scoped, bounded ≤ 200 | — | — | read only |

Former members are excluded by the live membership resolver on every route; historical ids/snapshots never authorize.

---

## 3. Audit event matrix

The two-log distinction is preserved: `Activity` is contribution/collaboration history; `AuditEvent` is security/administrative accountability.

| Event | Activity type | Audit action | Metadata | Notes |
|---|---|---|---|---|
| Report created | `READING_REPORT_CREATED` | — | `{reportId}` | WORKSPACE only |
| Report updated | `READING_REPORT_UPDATED` | — | `{reportId}` | WORKSPACE only |
| Report archived | `READING_REPORT_ARCHIVED` | — | `{reportId}` | WORKSPACE only; once |
| Report published | `CONTENT_PUBLISHED` | `CONTENT_PUBLISHED` | `{reportId}` | Activity only if WORKSPACE |
| Report shared | `CONTENT_SHARED` | `CONTENT_SHARED` | `{reportId}` | author-only visibility transition |
| Finding created | `RESEARCH_FINDING_CREATED` | — | `{findingId}` | WORKSPACE only |
| Finding updated | `RESEARCH_FINDING_UPDATED` | — | `{findingId}` | WORKSPACE only |
| Finding archived | `RESEARCH_FINDING_ARCHIVED` | — | `{findingId}` | WORKSPACE only; once |
| Finding published | `CONTENT_PUBLISHED` | `CONTENT_PUBLISHED` | `{findingId}` | Activity only if WORKSPACE |
| Finding shared | `CONTENT_SHARED` | `CONTENT_SHARED` | `{findingId}` | author-only visibility transition |
| Discussion created/updated/deleted | `DISCUSSION_*` | — | `{discussionId, anchorType, anchorId, parentId?}` | WORKSPACE anchor only |
| FindingRelation mutations | — | — | — | no user API; deferred |

Security properties:

- no body, detail, Discussion message, quote, title or path in metadata;
- actor/workspace snapshots are immutable;
- no success event on failed authorization, archived rows, no-op edits, repeat publication/share or lost conditional updates;
- PERSONAL contribution mutations emit no shared Activity;
- audit reads remain OWNER-only and bounded;
- no second event system was introduced.

---

## 4. Implemented changes

### Permission hardening

- Added the central visibility predicate to the pre-mutation loads for report/finding update, archive and publish, so hidden PERSONAL rows are indistinguishable from missing rows (`404`).
- Added the visibility predicate to `assertReportInWorkspace`; creating or moving a finding onto an inaccessible PERSONAL report is rejected.
- Made the finding `report` projection viewer-aware; an inaccessible PERSONAL report title is never serialized.
- Made the report `findingCount` viewer-aware.
- Made a `reportId` finding filter a protected read; inaccessible reports return an empty page.
- Rejected sharing an archived report/finding (`409 OUTPUT_ARCHIVED`) and added an archived predicate to the conditional share update.
- Discussion anchor-first authorization was re-tested; no semantic change was needed.

### Activity completion

Added `READING_REPORT_CREATED|UPDATED|ARCHIVED` and `RESEARCH_FINDING_CREATED|UPDATED|ARCHIVED` and wired them transactionally into the existing service. PERSONAL rows emit nothing; repeated archive emits once; failed/lost-race updates emit nothing.

### Audit

Existing `CONTENT_SHARED` and `CONTENT_PUBLISHED` behavior was preserved and re-verified. No new AuditEvent was added for ordinary content edits or Discussion messages because the approved two-log model places those in Activity, not the security audit log.

---

## 5. Data model and migration

Additive migration:

`packages/db/prisma/migrations/20261129200000_p5t04_permissions_audit/migration.sql`

Adds six `ActivityType` values only. No table, column, foreign key, index or deletion policy changed. `FindingRelation`, P3 annotation/comment retention and P4 task/deliverable policies are untouched.

Prisma schema and migration are consistent: `prisma migrate diff` reports no difference.

---

## 6. API and UI changes

No new endpoint and no UI change.

Existing endpoints keep their contracts but now:

- return `404` instead of `403` when a non-author probes another author’s PERSONAL report/finding;
- return `409 OUTPUT_ARCHIVED` for share of archived output;
- omit inaccessible PERSONAL report projections and counts;
- reject inaccessible report anchors with `404`;
- return an empty finding page for an inaccessible `reportId` filter;
- accept the six new Activity types through the existing Activity filter API.

The audit route remains OWNER-only and bounded at 200.

---

## 7. Transactionality guarantees

- Report/finding create + Activity: one transaction; Activity failure rolls back the row.
- Report/finding update + Activity: one transaction; conditional update loss rolls back and returns `409`.
- Report/finding archive + Activity: one transaction; only an actual first archive emits.
- Publication: status update + AuditEvent + optional Activity in one transaction; audit failure rolls back publication.
- Sharing: visibility update + AuditEvent + Activity in one transaction; archived rows are rejected before the transaction.
- Discussion create/update/delete + Activity: already transactional from P5-T03.

Tests inject Activity and Audit failures through a transactional Prisma proxy and verify rollback.

---

## 8. Security and tenant-isolation tests

New `apps/web/lib/research-outputs-permissions.db.test.ts` covers:

- viewer-filtered report finding counts;
- hidden PERSONAL report titles and finding filters;
- non-author PERSONAL update/archive/publish → `404` for reports and findings;
- non-author WORKSPACE mutations → `403`;
- report anchors from another Workspace and another author’s PERSONAL report → `404`;
- author moving a finding onto their own PERSONAL report;
- Discussion hidden-anchor update/delete → `404`, author edit and WORKSPACE moderation;
- WORKSPACE-only contribution Activity with id-only metadata and no AuditEvent;
- archived share rejection for reports and findings with zero events;
- Activity failure rollback for create/update/archive;
- Audit failure rollback for publication;
- audit actor snapshot survival after user deletion.

Existing P5-T01/T03 DB suites continue to cover cross-Workspace anchors, relation constraints, tombstone retention, publication idempotency, sharing, and author deletion.

---

## 9. Exact test results

### Full Vitest suite

Command used with all P4/P5 database gates pointed at `paper_viewer_p4t08_test`, including `P5_T04_TEST_DATABASE_URL`:

| Package | Result |
|---|---|
| `packages/core` | **14 files, 105 passed** |
| `packages/storage` | **2 files, 2 passed** |
| `packages/db` | **9 files, 37 passed; 7 files / 87 skipped** |
| `apps/web` | **111 files, 1001 passed; 3 files / 38 skipped** |
| **Full suite** | **1145 passed, 125 skipped, 0 failed** |

### P5-T04 targeted

| Suite | Result |
|---|---|
| `apps/web/lib/research-outputs-permissions.db.test.ts` (new, real PostgreSQL) | **10 passed** |
| `apps/web/app/api/activities/route.test.ts` (new accepted-type case) | **5 passed** |

### Playwright

| Spec | Result |
|---|---|
| `tests/research-outputs.spec.ts` | **4 passed** |
| `tests/research-tasks.spec.ts` (P4 regression) | **4 passed** |
| `tests/research-task-board.spec.ts` (P4 regression) | **4 passed** |
| **Total** | **12 passed, 0 failed, 0 skipped** |

The full Playwright suite was not executed; only these relevant specs ran.

### Static / database checks

| Check | Result |
|---|---|
| `pnpm -r lint` | **4 packages, 0 errors** |
| `pnpm -r build` | **succeeded**, 50 static pages |
| `prisma migrate status` | **46 migrations, database up to date** |
| `prisma migrate diff` | **No difference detected** |
| `git diff --check` | **clean** |

---

## 10. Deferred requirements

- **FindingRelation API/graph traversal/relation audit** — still schema-only; belongs to the graph task.
- **Citation attachment and AI-answer publishing** — blocked on the absent Phase 4 Conversation/Citation/embedding substrate.
- **Unshare (D-02d)** — remains deferred by approved decision.
- **Reviewer workflow (P4-T06 / D-05b)** — unchanged and gated.
- **D-11 legal/erasure and archived-personal retrieval details** — not part of T5-4.
- **Audit UI** — not added; the existing OWNER-only API is unchanged.
- **Full Playwright suite** — not run; targeted specs only.

---

## 11. Known limitations

- The audit read endpoint uses a bounded `limit` but no cursor; it is unchanged from P1 and is not a T5-4 authorization gap.
- PERSONAL publication still writes an id-only AuditEvent (established in P5-T03); it contains no content and is visible only to OWNERs.
- Discussion UI is wired to reports/findings; task-anchored Discussion remains API/schema only.
- No hard delete, restore, unshare, reactions, mentions, notifications or graph APIs.

---

## 12. Files changed

Created:

```text
packages/db/prisma/migrations/20261129200000_p5t04_permissions_audit/migration.sql
apps/web/lib/research-outputs-permissions.db.test.ts
docs/architecture/P5-T04-IMPLEMENTATION-REPORT.md
```

Modified:

```text
packages/db/prisma/schema.prisma
apps/web/lib/research-outputs.ts
apps/web/lib/background/activities.ts
apps/web/app/api/activities/route.ts
apps/web/app/api/activities/route.test.ts
docs/architecture/DATA_MODEL.md
docs/architecture/IMPLEMENTATION_PLAN.md
docs/architecture/DEVELOPMENT_ROADMAP.md
docs/architecture/P4-ARCHITECTURE-ASSESSMENT.md
```

No historical implementation report was modified.

---

## 13. Git state

- Branch: `feat/llm-api-key-encryption`
- HEAD: `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd` (unchanged; no commit)
- Staged files: **none**
- All P3-T07-2, P4, P5-T01, P5-T02, P5-T03 and P5-T04 work remains in the working tree.
- No `git add`, commit, push, reset, clean, stash, rebase or destructive checkout was performed.

---

## 14. Verdict

**PASS.**

All mandatory T5-4 permission and audit gaps identified from the authoritative documents and actual implementation are closed. D-02/D-11 semantics, publication/share separation, P3/P4 deletion policies and prior P5 behavior remain intact. Relevant unit, PostgreSQL integration, API and Playwright tests pass; lint, build, migration status/diff and whitespace checks are clean.
