# T3-6 Final Acceptance Report

**Final acceptance verdict:** `PASS WITH DOCUMENTED INFRASTRUCTURE LIMITATIONS`
**Date:** 2026-12-09
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**Approved baseline HEAD:** `ce7e81f5c754a0fd0f2e5264da269af8a8ecd0bc`
**Publication commit 1 (runtime/tests/remediation):** `b8489dd4a240a080b930293a99f2757ca89f0aaf`
**Publication commit 2 (acceptance documentation):** this documentation commit

---

## 1. Final Acceptance Decision

T3-6 is accepted and published for the approved S3/MinIO-only document
lifecycle scope.

The acceptance is **conditional only on documented infrastructure
verification boundaries**, not on unresolved code defects. All P2 findings
raised by the independent audits are resolved and independently verified. The
two remaining P3 items are documented and explicitly deferred. The final
verdict is therefore:

`PASS WITH DOCUMENTED INFRASTRUCTURE LIMITATIONS`

This report preserves the historical audit sequence without rewriting it:

1. The original T3-6 independent acceptance audit returned **CONDITIONAL PASS**
   with F-01 and F-02 open as P2 findings.
2. The F-01/F-02 remediation implementation and independent re-audit resolved
   both findings, but the re-audit returned **CONDITIONAL PASS** because R-01
   (forced-reprocess/backfill duplicate active work) remained open as a P2
   finding.
3. The R-01 remediation implementation and independent re-audit returned
   **PASS** with no new P0/P1/P2 finding.

Earlier verdicts are retained as historical evidence. They are not retroactively
upgraded.

---

## 2. Approved Scope

T3-6 implements the approved S3/MinIO-only canonical document lifecycle:

- canonical `Document` and immutable `DocumentVersion` creation;
- immutable `PaperFile` source handling with digest identity;
- advisory-locked, gap-free version allocation;
- idempotent `document.extract` `BackgroundTask` creation;
- integration with the existing T3-4a extraction and T3-3 chunk persistence;
- monotonic, success-only `Document.currentVersionId` activation;
- `POST /api/papers/:paperId/reprocess`;
- read-only `GET /api/w/:workspaceId/papers/:paperId/processing`;
- bounded, resumable lazy backfill through the existing task queue and daily
  cron route;
- WORKSPACE and PRIVATE resource authorization, including worker-time
  revalidation;
- a minimal processing-status UI;
- integration, concurrency and regression tests.

No schema change, migration, enum change, second queue or second extraction
engine was introduced. Vercel Blob Document Intelligence and the deferred D-31
retrieval bridge remain out of scope.

---

## 3. Findings and Resolution History

| Finding | Original severity | Final status |
|---|---|---|
| F-01: Incorrect processing-status precedence (`READY_CURRENT + QUEUED_LATEST => QUEUED`) | P2 | Resolved and independently verified |
| F-02: Orphan `PENDING` version excluded from backfill | P2 | Resolved and independently verified |
| R-01: Forced reprocess/backfill race creates duplicate active extraction tasks | P2 | Resolved and independently verified |
| R-02 | P3 | Documented, deferred |
| R-03 | P3 | Documented, deferred |

### F-01 resolution

A usable current `READY` version is authoritative. A newer queued, processing,
failed or no-extractable-text attempt remains independently visible through
`latestVersion`, `latestExtractionRun` and `latestTask`; the UI continues to
surface a newer failure/no-text hint, continues polling while a newer attempt is
active, and disables duplicate reprocess submission during active work.

### F-02 resolution

Backfill discovery now also selects a `PENDING` `DocumentVersion` for the latest
digest with no `document.extract` `BackgroundTask`. Recovery reuses the immutable
version and the base idempotency key through the canonical lifecycle service.
The original orphan window is recovered, repeated invocation does not duplicate
it, and versions that already have an active, retryable or terminal task keep
their existing queue/retry/reprocess semantics.

### R-01 resolution

The active-task lookup, exact-key lookup and insertion now execute inside one
transaction holding a transaction-scoped PostgreSQL advisory lock keyed on the
logical extraction operation:

```
t3-6:extract:<workspaceId>:<documentId>:<documentVersionId>
```

A forced reprocess, a non-forced reprocess and a backfill orphan recovery for the
same version contend on the same lock. The first caller commits a task; every
racing caller observes it as active and reuses it. The lock is
transaction-scoped, and an independent two-connection probe verified contention,
key isolation and release after commit. Bounded P2002 recovery and the backward
compatibility of the optional `throwOnConflict` task-store flag were also
independently verified.

---

## 4. Independent R-01 Evidence

The R-01 independent re-audit recorded:

- forced reprocess versus orphan recovery: exactly one task in **5/5**
  repetitions;
- two forced requests (different request IDs): one task, one `QUEUED` and one
  `IN_PROGRESS`;
- forced versus non-forced: one task;
- four concurrent backfill recoveries of one orphan: one task and one version;
- active base-key task versus forced request: one task reused;
- active forced task versus backfill: no duplicate enqueue;
- worker claim race: one task, `RUNNING`;
- lease recovery plus backfill and forced request: one task;
- different `DocumentVersion`s of the same `Document` remain independent;
- same request ID duplicates converge to one task with the existing response
  contract;
- retryable tasks are reused without losing `runAfter` or retry/lease semantics;
- terminal failure and successful prior completion retain the expected
  retry/reprocess behavior;
- database-wide checks found zero `DocumentVersion`s with more than one active
  extraction task in both tested databases.

The original forced-versus-backfill defect was **5/5 two tasks** before the
remediation and **5/5 one task** after it.

---

## 5. Test Evidence

Reported final results (exact, without upgrading skipped tests):

| Suite | Result |
|---|---|
| T3-6 lifecycle DB (`t3-6-lifecycle.db.test.ts`) | **55 passed** |
| F-01 unit / UI | **14 / 6 passed** |
| Task store / worker / reprocess route | **8 / 11 / 4 passed** |
| Web DB handlers/integration/audit/paper-file (5 files) | **49 passed** |
| Package DB suites (6 files) | **86 passed** |
| Full web suite | **156 files passed, 35 skipped; 1,271 tests passed, 366 skipped** |
| TypeScript checks (`@paper-viewer/db`, `@paper-viewer/web`) | clean |
| `pnpm -r lint` | 4/4 clean |
| Prisma validation | valid |
| Migration status | 65 migrations, up to date |
| Production build | succeeded |
| Diff check | clean |

The skipped files are the pre-existing database suites that require explicit
disposable-database environment variables. They were executed separately against
disposable PostgreSQL with the published migration history. Skipped tests are
not reported as passed.

F-01 and F-02 remained green throughout the R-01 work: READY-current precedence,
failed-newer-version non-displacement, orphan discovery/recovery, batch bounds
and per-candidate failure isolation all passed.

---

## 6. Infrastructure Verification Boundaries

The following were **not** verified against live infrastructure and are not
claimed as accepted:

- real S3/MinIO endpoint and object lifecycle;
- a live worker process with real lease expiry and graceful shutdown behavior;
- real Qdrant;
- live Docling/OCR/VLM services;
- a real embedding provider/model;
- browser end-to-end testing against live storage and worker infrastructure.

PostgreSQL-backed lifecycle, concurrency, transaction, authorization and
lease-recovery behavior was tested against disposable PostgreSQL. Those results
must not be generalized into live-infrastructure acceptance.

---

## 7. Deferred P3 Backlog

- **R-02 (P3):** a task that fails before the extraction handler marks the
  version leaves a `PENDING` version whose aggregate state is `QUEUED` while
  `latestTask` is `FAILED`; the UI shows the failure hint but the reprocess
  button is disabled. The API reprocess endpoint recovers it safely.
- **R-03 (P3):** no-current combined states (e.g. `PENDING` version plus a
  terminal failed task, or `NO_EXTRACTABLE_TEXT` version plus a new pending
  task) summarize as `QUEUED` because the queued check precedes terminal
  outcomes. Detailed fields remain accurate.

The implementation report's operational limitations also remain documented:
backfill trusts the canonical `PaperFile` row rather than performing an S3 HEAD
per candidate; there is no general HTTP rate limiter; the worker is optional in
deployment; backfill child-task attribution depends on the selected actor; and
embedding status can lag without changing extraction usability.

Deferred roadmap work remains deferred: D-31 retrieval bridge (T3-7), T3-7
retrieval v2, T3-8 citation schema/resolver, T4-4 conversation migration, Vercel
Blob Document Intelligence, and live-infrastructure verification.

---

## 8. Published Manifest

### Commit 1 — runtime, tests and remediation (43 files)

New runtime modules (8):

- `packages/db/src/document-lifecycle.ts`
- `apps/web/lib/documents/document-lifecycle.ts`
- `apps/web/lib/documents/document-processing-status.ts`
- `apps/web/lib/documents/document-backfill.ts`
- `apps/web/lib/documents/document-backfill-handler.ts`
- `apps/web/lib/documents/document-task-types.ts`
- `apps/web/lib/documents/extraction-config.ts`
- `apps/web/components/paper-processing-status.tsx`

New API routes (3):

- `apps/web/app/api/papers/[paperId]/reprocess/route.ts`
- `apps/web/app/api/w/[workspaceId]/papers/[paperId]/processing/route.ts`
- `apps/web/app/api/cron/document-backfill/route.ts`

New tests (6):

- `apps/web/lib/documents/t3-6-lifecycle.db.test.ts`
- `apps/web/lib/documents/document-processing-status.test.ts`
- `apps/web/components/paper-processing-status.test.tsx`
- `apps/web/app/api/papers/[paperId]/reprocess/route.test.ts`
- `apps/web/app/api/w/[workspaceId]/papers/[paperId]/processing/route.test.ts`
- `apps/web/app/api/cron/document-backfill/route.test.ts`

Modified runtime and integration (19):

- `apps/web/app/(dashboard)/papers/[paperId]/page.tsx`
- `apps/web/app/api/papers/[paperId]/download/route.ts`
- `apps/web/app/api/papers/[paperId]/save/route.ts`
- `apps/web/app/api/papers/route.ts`
- `apps/web/app/api/w/[workspaceId]/files/route.ts`
- `apps/web/components/paper-workspace.tsx`
- `apps/web/lib/background/handlers.ts`
- `apps/web/lib/background/store.ts`
- `apps/web/lib/background/task-types.ts`
- `apps/web/lib/background/worker.ts`
- `apps/web/lib/background/workspace-guard.ts`
- `apps/web/lib/documents/document-task-handlers.ts`
- `apps/web/lib/documents/extraction-runtime.ts`
- `apps/web/lib/logging/types.ts`
- `apps/web/lib/paper-access.ts`
- `apps/web/lib/pdf-snapshot.ts`
- `apps/web/messages/en.json`
- `apps/web/messages/zh.json`
- `apps/web/scripts/task-worker.ts`

Modified tests (4):

- `apps/web/app/api/papers/[paperId]/save/route.test.ts`
- `apps/web/app/api/papers/route.test.ts`
- `apps/web/app/api/w/[workspaceId]/files/route.test.ts`
- `apps/web/lib/background/workspace-guard.test.ts`

Configuration (3):

- `apps/web/package.json` (only the two T3-6 test scripts; the unrelated
  benchmark script remains unstaged in the working tree)
- `packages/db/package.json`
- `vercel.json`

### Commit 2 — acceptance and audit documentation (7 files)

- `docs/architecture/T3-6-IMPLEMENTATION-REPORT.md`
- `docs/architecture/T3-6-INDEPENDENT-ACCEPTANCE-AUDIT.md`
- `docs/architecture/T3-6-P2-REMEDIATION-IMPLEMENTATION-REPORT.md`
- `docs/architecture/T3-6-P2-REMEDIATION-INDEPENDENT-RE-AUDIT.md`
- `docs/architecture/T3-6-R01-REMEDIATION-IMPLEMENTATION-REPORT.md`
- `docs/architecture/T3-6-R01-REMEDIATION-INDEPENDENT-RE-AUDIT.md`
- `docs/architecture/T3-6-FINAL-ACCEPTANCE-REPORT.md`

### Explicitly excluded

The four pre-existing `docs/product/` files, the Docling service and benchmark
work, the eight shared architecture documents and root `package.json` benchmark
script, and all T3-7/T3-8/T4-4 or other concurrent work remain uncommitted and
preserved in the working tree.

---

## 9. Validation of Published Content

The exact staged publication set was applied to an isolated worktree based on
the approved baseline and validated there, so validation was not performed only
against the mixed working tree. The staged set contained no excluded file; the
mixed `apps/web/package.json` published only its two T3-6 test scripts, while the
unrelated benchmark script was preserved in the working tree.

Validation results are the test evidence in §5. `git diff --cached --check`
passed for the staged content. No schema or migration file is part of the
publication.

---

## 10. Preservation

The publication preserved every unrelated modification and untracked file. The
four `docs/product/` files, Docling service files, benchmark script/report, the
eight shared architecture documents and the root `package.json` benchmark change
remain in the working tree exactly as found. No unintended deletion occurred. The
working tree is intentionally not clean.

---

## Final Acceptance

`PASS WITH DOCUMENTED INFRASTRUCTURE LIMITATIONS`

T3-6 is accepted for the approved S3/MinIO-only scope. All P2 findings are
resolved and independently verified; R-02 and R-03 are documented, deferred P3
items; live S3/MinIO, worker, Qdrant, Docling/OCR/VLM, embedding-provider and
browser verification remain explicit infrastructure boundaries.
