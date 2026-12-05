# P5-T01 — Reading Reports and Findings Foundation

**Status:** `IMPLEMENTED — verified, not committed`.
**Date:** 2026-11-29
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch / verified HEAD:** `feat/llm-api-key-encryption` / `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd`
**Scope:** First Phase 5 slice only: `ReadingReport`, `ResearchFinding` and the `FindingRelation` schema, with report/finding CRUD, publication, archive, D-02 sharing, D-11 attribution and a localized `/reports` surface. No Citation, Discussion, AI-answer publishing, graph API, graph visualization or Knowledge Graph implementation.

Related: `DEVELOPMENT_ROADMAP.md` Phase 5, `IMPLEMENTATION_PLAN.md` T5-1, `DATA_MODEL.md` §11, `P4-CLOSURE-REPORT.md`.

---

## 1. Authoritative scope determination

The roadmap’s Phase 5 is **Reading Reports, Findings, and Discussions**. The repository’s less granular implementation plan names **T5-1 — ReadingReport / Finding / FindingRelation schema** as the first task. There is no separate P5 plan document and no P5 code existed before this change.

This task therefore implements the first bounded slice:

1. create the three first-slice tables and additive migration;
2. expose the two user-facing entities (`ReadingReport`, `ResearchFinding`) through Workspace-scoped APIs and UI;
3. prepare `FindingRelation` at the database level only;
4. leave `Discussion`, `Citation`, AI-answer publishing and all graph APIs to later tasks.

The Phase 5 kickoff is treated as authorization to start T5-1. It does **not** promote D-12–D-19 or approve later graph/AI decisions.

### Documentation conflicts resolved

| Conflict | Resolution |
|---|---|
| Historical `DATA_MODEL.md` §5 assumes `Project`/`ResearchArea`; neither exists. | No project/area FK was invented. Reports may be standalone or anchored to a `WorkspacePaper`. |
| Historical report status includes `in_review`; no review policy is approved. | First slice uses `DRAFT | PUBLISHED` only. |
| Historical `FindingRelation` is graph scope; Phase 5 first task asks only for its schema. | Table/constraints exist; no graph API, traversal or UI is implemented. |
| Historical reports/findings anchor global `Paper`; tenant isolation requires same-Workspace. | Composite FK to `WorkspacePaper(workspaceId,paperId)`. |
| Phase 5 roadmap depends on Phase 4 citations; no `Citation`/chunk model exists in this repository. | No speculative Citation table or fake citation attachment was created. Citation work remains a documented dependency. |
| P3-G01/G02 were recorded as “needs approval”. | The explicit Phase 5 kickoff is used as authorization to start the first slice; no reviewer, graph or AI decision is silently approved. |

---

## 2. Acceptance criteria and results

| Criterion | Result |
|---|---|
| Report/finding/relation schema is additive and tenant-safe | **PASS** |
| Same-Workspace paper/report anchors enforced by composite FKs | **PASS** |
| Report/finding CRUD works for active members | **PASS** |
| Explicit `DRAFT → PUBLISHED` publication | **PASS** |
| Soft archive, no application hard delete | **PASS** |
| D-02 `PERSONAL`/`WORKSPACE` reads | **PASS** |
| Explicit author-only share with Activity + Audit | **PASS** |
| D-11 attribution survives author deletion | **PASS** |
| `AI_ASSISTED` provenance is explicit, not inferred | **PASS** |
| Finding relations reject self-loops, duplicates and cross-Workspace endpoints | **PASS** |
| Cross-Workspace report/paper/report-anchor rejection | **PASS** |
| UI localized in en/zh; loading/error/empty states | **PASS** |
| No Knowledge Graph API/UI or generic node table | **PASS** |
| Full tests, lint, build, migration status/diff | **PASS** |

---

## 3. Data model and migration

New additive migration:

`packages/db/prisma/migrations/20261129180000_p5t01_reading_outputs/migration.sql`

Added enums:

- `ReadingReportStatus`: `DRAFT | PUBLISHED`
- `ResearchFindingStatus`: `DRAFT | PUBLISHED`
- `ResearchFindingProvenance`: `HUMAN | AI_ASSISTED`
- `FindingRelationKind`: `SUPPORTS | CONTRADICTS | EXTENDS | RELATED_TO | DERIVED_FROM`
- `FindingRelationProvenance`: `HUMAN | AI_SUGGESTED`

Added tables:

- `ReadingReport` — Workspace-scoped, optional `WorkspacePaper` anchor, title/body, status, visibility, snapshots, publication/archive timestamps.
- `ResearchFinding` — Workspace-scoped, optional report/paper anchors, statement/detail, status, provenance, confidence, visibility, snapshots.
- `FindingRelation` — typed directed edge with composite Workspace FKs and provenance.

Key constraints:

- composite `(workspaceId, paperId) → WorkspacePaper(workspaceId,paperId)`;
- composite `(workspaceId, reportId) → ReadingReport(workspaceId,id)`;
- `@@unique([workspaceId,id])` on both report and finding;
- non-blank title/statement/author snapshot checks;
- `CHECK ((status='PUBLISHED') = (publishedAt IS NOT NULL))`;
- `CHECK ("visibility"='WORKSPACE' OR "sharedAt" IS NULL)`;
- confidence range `0..1`;
- `FindingRelation` self-loop rejection and unique `(workspaceId,from,to,kind,provenance)`.

No existing table, column or migration was modified.

---

## 4. APIs

New Workspace routes:

```text
GET  | POST /api/w/[workspaceId]/reports
GET  | PATCH /api/w/[workspaceId]/reports/[reportId]
POST /api/w/[workspaceId]/reports/[reportId]/publish
POST /api/w/[workspaceId]/reports/[reportId]/archive
POST /api/w/[workspaceId]/reports/[reportId]/share

GET  | POST /api/w/[workspaceId]/findings
GET  | PATCH /api/w/[workspaceId]/findings/[findingId]
POST /api/w/[workspaceId]/findings/[findingId]/publish
POST /api/w/[workspaceId]/findings/[findingId]/archive
POST /api/w/[workspaceId]/findings/[findingId]/share
```

- Every route resolves the route Workspace through `resolveApiWorkspace`.
- All bodies use Zod `safeParse`; unknown fields are rejected.
- Lists use cursor pagination with `(updatedAt desc, id desc)` and a `limit` cap of 100.
- No relation API exists; `FindingRelation` is schema-only in this slice.

---

## 5. Authorization, visibility and attribution

- Reads require an active Workspace membership; non-members receive `404`.
- `WORKSPACE` rows are readable by members; `PERSONAL` rows only by the author.
- OWNER/ADMIN may moderate WORKSPACE output, but get no automatic access to another author’s PERSONAL output.
- Sharing is author-only and one-way. A non-author receives `404`, consistent with the annotation share route.
- Share atomically sets `visibility=WORKSPACE`, writes `sharedAt`, emits `Activity(CONTENT_SHARED)` and `AuditEvent(CONTENT_SHARED)` with id-only metadata.
- Author FKs are nullable `SetNull`; immutable name snapshots drive display and `formerMember` flags.
- Publication is conditional `DRAFT → PUBLISHED`; repeated publication is an idempotent success.
- Archive is soft; no hard-delete route exists.
- All report/paper/report anchors are same-Workspace at the database boundary.

---

## 6. UI and localization

- New `/reports` route and nav item.
- Two creation forms: reading report and finding.
- Optional WorkspacePaper anchor; findings may also link a report.
- Visibility selector (`WORKSPACE` default, `PERSONAL`).
- Report/finding lists with status, provenance, visibility, author attribution, paper/report links, Markdown body/detail via the existing safe `MarkdownBody` renderer.
- Inline edit, publish, archive and author-only share controls.
- Status and include-archived filters; loading/error/empty states; cursor “load more”.
- en/zh copy for all new labels and enum values.
- `MarkdownBody` uses react-markdown without raw HTML, preserving the existing XSS posture.

---

## 7. Tests and exact results

### P5-T01 targeted tests

| Suite | Result |
|---|---|
| `packages/core/tests/research-outputs.test.ts` | **8 passed** |
| `apps/web/lib/research-outputs.db.test.ts` | **7 passed** (real PostgreSQL) |
| `apps/web/lib/research-output-ui.test.ts` | **2 passed** |
| `apps/web/components/research-outputs-ui.test.tsx` | **2 passed** |
| `apps/web/app/api/w/[workspaceId]/reports/route.test.ts` | **5 passed** |
| `apps/web/app/api/w/[workspaceId]/findings/route.test.ts` | **4 passed** |
| `apps/web/app/messages.test.ts` | **6 passed** (includes new status/provenance coverage) |

P5 DB coverage includes: Workspace/visibility list scoping, personal non-author 404, report/finding filters, cross-Workspace paper/report rejection, update/publish/archive, author-only share + Activity/Audit metadata, author deletion retention, relation self-loop/unique/cross-Workspace constraints.

### Full suite

Command used with all P4/P5 DB suites pointed at `paper_viewer_p4t08_test`:

```bash
P4_T01_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t08_test \
P4_T02_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t08_test \
P4_T03_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t08_test \
P4_T04_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t08_test \
P4_T05_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t08_test \
P4_T07_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t08_test \
P4_T08_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t08_test \
P5_T01_TEST_DATABASE_URL=postgresql://mehd@localhost:5432/paper_viewer_p4t08_test \
pnpm -r test
```

| Package | Result |
|---|---|
| `packages/core` | **13 files, 101 passed** |
| `packages/storage` | **2 files, 2 passed** |
| `packages/db` | **9 files, 37 passed; 7 files / 87 tests skipped** |
| `apps/web` | **104 files, 968 passed; 3 files / 38 tests skipped** |
| **Full suite** | **1108 passed, 125 skipped, 0 failed** |

### Playwright

| Spec | Result |
|---|---|
| `tests/research-outputs.spec.ts` (new) | **3 passed** — report/finding creation, publication, personal share, archive |
| `tests/research-tasks.spec.ts` (regression) | **4 passed** |
| `tests/research-task-board.spec.ts` (regression) | **4 passed** |
| **Total** | **11 passed, 0 failed, 0 skipped** |

### Static / database checks

| Check | Result |
|---|---|
| `pnpm -r lint` | **4 packages, 0 errors** |
| `pnpm -r build` | **compiled successfully**, 50 static pages |
| `prisma migrate status` | **44 migrations, database up to date** |
| `prisma migrate diff` | **No difference detected** |
| `git diff --check` | **clean** |

---

## 8. Skipped tests and reasons

- **125 unit/integration tests skipped** because their P1/P3 database/environment gates were not enabled: P3 topic/visibility DB suites, contribution/annotation DB suites and environment-specific suites. They are not counted as passed.
- **Full Playwright suite not run.** Only the three research-output/task specs ran; unrelated PDF/annotation suites were excluded.
- P4 DB suites were **not** skipped in the full run above; they executed against the disposable database.

---

## 9. Known limitations

1. **No Citation model or citation attachment.** Phase 4 RAG/citation infrastructure is absent; this is a precondition for the roadmap’s citation acceptance criterion.
2. **No Discussion entity/threads** and no AI-answer publishing. Those are later T5-3 work.
3. **FindingRelation is schema-only.** No graph API, traversal, visualization, AI edge extraction or verification workflow.
4. **No reviewer/review state.** `IN_REVIEW` was not invented.
5. **No project/research-area anchor.** Those models do not exist.
6. **No hard delete**; archive is the application lifecycle.
7. **No unshare.** D-02d remains deferred.
8. **No full-text search** over reports/findings in this slice.
9. P4-T06 reviewer workflow remains decision-gated; P3 annotation/comment retention debt is unchanged.

---

## 10. Changed files (P5-T01 delta)

```text
packages/db/prisma/schema.prisma
packages/db/prisma/migrations/20261129180000_p5t01_reading_outputs/migration.sql
packages/core/package.json
packages/core/src/research-outputs.ts
packages/core/src/visibility.ts
packages/core/tests/research-outputs.test.ts

apps/web/lib/research-outputs.ts
apps/web/lib/research-outputs.db.test.ts
apps/web/lib/research-output-ui.ts
apps/web/lib/research-output-ui.test.ts
apps/web/components/research-outputs-panel.tsx
apps/web/components/research-outputs-ui.test.tsx
apps/web/app/(dashboard)/reports/page.tsx
apps/web/app/api/w/[workspaceId]/reports/**
apps/web/app/api/w/[workspaceId]/findings/**
apps/web/components/app-shell.tsx
apps/web/messages/en.json
apps/web/messages/zh.json
apps/web/app/messages.test.ts
apps/web/tests/research-outputs.spec.ts

docs/architecture/P5-T01-IMPLEMENTATION-REPORT.md
docs/architecture/P4-CLOSURE-REPORT.md
docs/architecture/P4-IMPLEMENTATION-PLAN.md
docs/architecture/P4-ARCHITECTURE-ASSESSMENT.md
docs/architecture/DATA_MODEL.md
docs/architecture/DEVELOPMENT_ROADMAP.md
docs/architecture/IMPLEMENTATION_PLAN.md
```

---

## 11. Git state at completion

- Branch: `feat/llm-api-key-encryption`
- HEAD: `8d209dba6e6878d1b69bb5a7bdfad4e6c8c8b7cd` (unchanged; no commit)
- Staged files: **none**
- All previous P3-T07-2, P4-T01–T09 and P5-T01 work remains unstaged/untracked in the working tree.
- No `git add`, commit, push, reset, clean, stash, rebase or destructive checkout was performed.

---

## 12. Recommended next task

**P5-T02 — Report/finding editor and citation attachment readiness** after the Phase 4 citation substrate exists, or **P5-T03 — Discussion threads** if the product owner prioritizes deliberation before citations. `FindingRelation` graph exposure must wait for the Phase 7 / P5 graph task and D-12–D-19 approval.
