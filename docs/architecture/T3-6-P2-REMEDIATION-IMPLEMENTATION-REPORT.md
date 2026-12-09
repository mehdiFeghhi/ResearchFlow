# T3-6 P2 Remediation Implementation Report

**Verdict:** `PASS`
**Date:** 2026-12-09
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**HEAD:** `ce7e81f5c754a0fd0f2e5264da269af8a8ecd0bc`
**Audit input:** `docs/architecture/T3-6-INDEPENDENT-ACCEPTANCE-AUDIT.md`
**Original implementation report:** `docs/architecture/T3-6-IMPLEMENTATION-REPORT.md`
**Approved decisions:** `docs/architecture/T3-6-PRODUCT-AND-ARCHITECTURE-DECISION-PROPOSAL.md`

> This mission remediates exactly `F-01` and `F-02` from the independent
> acceptance audit. It does not start T3-7/T3-8/T4-4, does not change the Prisma
> schema or migrations, does not commit, push, merge, stage or switch branches,
> and preserves every pre-existing modified and untracked file.

---

## 1. Executive Verdict

Both P2 findings are remediated and independently reproduced.

- **`F-01`** — A usable current `READY` version is now authoritative. The
  aggregate status stays `READY` while a newer attempt is queued, processing,
  failed or no-text. The newer attempt remains fully visible through
  `latestVersion`, `latestExtractionRun` and `latestTask`, and the UI keeps
  failure/no-text feedback visible and keeps polling while the newer attempt is
  active.
- **`F-02`** — Backfill discovery now includes the exact orphan window: a
  `PENDING` `DocumentVersion` for the latest immutable digest with **no**
  `document.extract` `BackgroundTask`. `enqueuePaperFileProcessing` reuses that
  version and enqueues the task idempotently. The first non-forced reprocess now
  uses the same base idempotency key, so a user reprocess racing with orphan
  recovery converges on one task.

No `P0` or `P1` issue was introduced. No schema or migration change was needed;
the approved schema-free design still satisfies both requirements. The
regression suites pass against real PostgreSQL, the full web suite passes, the
production build succeeds, and `git diff --check` is clean.

The implementation is ready for independent re-audit of the two corrected
behaviors.

---

## 2. Original F-01 and F-02 Descriptions

### F-01 — Processing status precedence

The independent audit reproduced:

```
READY_CURRENT + QUEUED_LATEST => QUEUED
```

A document with a usable `READY` current version was reported as `QUEUED`
because the aggregation evaluated queued/active work before current usability.
This contradicted the approved `D-T36-05` intent that the usable current version
remain authoritative.

### F-02 — Orphaned `PENDING` `DocumentVersion`

The audit proved this sequence:

1. `createDocumentVersionForFile` commits a `PENDING` `DocumentVersion`.
2. `enqueueExtractionTask` fails before a corresponding extraction task is
   committed.
3. Backfill's discovery `NOT EXISTS` filters the paper out because a
   `DocumentVersion` with the same digest already exists.
4. The version remains permanently unprocessed and undiscoverable by backfill.

The failure was independently reproduced with a disposable-PostgreSQL probe:
`gapPaperInDiscovery: false` for the orphan while a control paper returned
`true`.

---

## 3. Root Cause

### F-01 root cause

`deriveProcessingState` in
`apps/web/lib/documents/document-processing-status.ts` evaluated:

1. `active` (`RUNNING`/`PROCESSING`) first,
2. then `queued` (`PENDING`/`QUEUED`),
3. then `FAILED`/`NO_EXTRACTABLE_TEXT`,
4. only then `currentReady`.

A queued newer attempt therefore masked an already-usable current version. The
DTO already carried `currentVersion`, `latestVersion`, `latestExtractionRun` and
`latestTask`, so the aggregate `state` field was the only thing conflating
usability with latest-attempt progress.

### F-02 root cause

Two independent facts combined:

1. `enqueuePaperFileProcessing` performed version creation and task enqueue as
   two separate committed operations (version transaction, then task insert).
   There was no outbox or shared transaction.
2. `findBackfillCandidates` used `NOT EXISTS (same-sha DocumentVersion)` without
   checking whether a task existed. A committed `PENDING` version with no task
   therefore looked "already represented" to backfill.

The recovery guarantee in the original report ("bounded backfill is the recovery
path") was therefore only true before the version row committed.

---

## 4. Exact Files and Symbols Changed

Remediation-owned files (all were already untracked T3-6 implementation files;
this mission edited only these and added the report):

| File | Symbol / area | Change |
|---|---|---|
| `apps/web/lib/documents/document-processing-status.ts` | `deriveProcessingState` | Current `READY` is authoritative; no-current precedence retained; `REPROCESSING` retained in the union for compatibility but no longer produced |
| `apps/web/lib/documents/document-processing-status.test.ts` | status precedence unit suite | 14 tests covering the corrected matrix |
| `apps/web/lib/documents/document-backfill.ts` | `findBackfillCandidates`, `runBackfillBatch` logging | Discovery includes the F-02 orphan; recovery logs now include `versionCreated`, `deduplicated`, `recoveryOutcome` |
| `apps/web/lib/documents/document-lifecycle.ts` | `reprocessDocument` token selection | First non-forced enqueue uses the base idempotency key; existing-task versions keep a retry token; forced requests keep the nonce |
| `apps/web/lib/documents/t3-6-lifecycle.db.test.ts` | DB integration suite | Updated the discovery test; added 8 F-01 and 12 F-02 DB regression tests plus helpers/imports |
| `apps/web/components/paper-processing-status.tsx` | status rendering and polling | Failure/no-text hints follow the latest attempt; polling and button disabling follow an active latest attempt |
| `apps/web/components/paper-processing-status.test.tsx` | component suite | Updated the reprocess test to the corrected contract; added READY + failed and READY + no-text cases |
| `docs/architecture/T3-6-P2-REMEDIATION-IMPLEMENTATION-REPORT.md` | this report | New documentation only |

No tracked file was modified by this mission. The 34 pre-existing tracked
modifications (concurrent D-38/T3-4a work and the T3-6 implementation) are
unchanged.

---

## 5. Corrected Status Precedence Contract

`deriveProcessingState` now follows:

```
NONE
  if no Document

READY
  if the current version is READY  (authoritative for a usable document)

PROCESSING
  otherwise, if the latest attempt is active
  (task RUNNING, run RUNNING, or version PROCESSING)

QUEUED
  otherwise, if the latest attempt is PENDING/QUEUED

FAILED
  otherwise, if the latest version or latest run is FAILED

NO_EXTRACTABLE_TEXT
  otherwise, if the latest version is NO_EXTRACTABLE_TEXT

NONE
  otherwise
```

The `ProcessingState` union still includes `REPROCESSING` so existing consumers
and message catalogs do not break; it is no longer emitted because a usable
current version now takes precedence over an active newer attempt.

The API response is unchanged in shape. `currentVersion`, `latestVersion`,
`latestExtractionRun`, `activeExtractionRun`, `activeChunkSet`, `latestTask` and
`embedding` remain independent fields, so a caller can always distinguish the
usable current generation from the latest attempt's progress, failure or
no-text outcome.

### UI consistency

`PaperProcessingStatus` now:

- shows the failed hint when the latest attempt failed, even while the badge is
  `READY`;
- shows the no-text hint when a newer latest version is `NO_EXTRACTABLE_TEXT`,
  even while the badge is `READY`;
- continues polling while the latest attempt is active
  (`PENDING`/`QUEUED`/`RUNNING` task or run, or a newer
  `PENDING`/`PROCESSING` version), so latest-attempt details do not go stale;
- disables the reprocess action while the latest attempt is active, preventing
  a duplicate submission that the API would reject with `409`.

No product area was redesigned.

---

## 6. Corrected Orphan-Recovery Lifecycle

The F-02 candidate predicate is now:

```sql
-- either a new source ...
NOT EXISTS (DocumentVersion with the latest PaperFile sha256)
-- ... or the F-02 orphan:
OR EXISTS (
  DocumentVersion with the latest PaperFile sha256
    AND status = 'PENDING'
    AND NOT EXISTS (
      BackgroundTask
        WHERE type = 'document.extract'
          AND payload->>'documentVersionId' = that version id
    )
)
```

The surrounding eligibility is unchanged: visible `WorkspacePaper`, `ACTIVE`
`LibraryResource`, `WORKSPACE` scope, a canonical `PaperFile`, and the per-batch
`LIMIT` (≤25).

Recovery uses the existing canonical primitive:

```
findBackfillCandidates
  -> enqueuePaperFileProcessing(existing paperFileId)
     -> ensureDocument           (existing)
     -> createDocumentVersionForFile
        (reuses the PENDING version by immutable sha256)
     -> enqueueExtractionTask    (base idempotency key)
```

This is a narrow reconciliation rather than a broad lifecycle rewrite. A single
transaction spanning version creation and task creation was deliberately not
introduced: `createTask` resolves a unique conflict with a read-back, and a
`P2002` inside an interactive transaction would abort that transaction. The
reconciliation is idempotent, concurrency-safe and exactly repairs the proven
failure without changing the existing transaction boundaries.

### Recovery matrix

| Version condition | Behavior |
|---|---|
| No matching version | Create version and enqueue extraction |
| `PENDING` with no extraction task | Discover and enqueue the base task (recovery) |
| `PENDING` with active task | Excluded; existing task/lease wins |
| `PENDING` with retryable task | Excluded; existing retry/backoff wins |
| `READY` with completed usable generation | Excluded; never re-enqueued |
| `FAILED`/terminal task | Excluded from automatic backfill; surfaced by status and recoverable through the existing reprocess endpoint (D-T36-09: no infinite automatic retry) |
| `NO_EXTRACTABLE_TEXT` | Excluded; no endless retry loop |
| Newer/equivalent lifecycle state | Preserved; the latest digest determines the candidate |

---

## 7. Transaction and Concurrency Design

- Version allocation remains the existing advisory-locked transaction in
  `packages/db/src/document-lifecycle.ts`; this mission does not change it.
- Task creation remains the existing `BackgroundTask` insert with the
  `(workspaceId, idempotencyKey)` unique constraint and the `createTask`
  `P2002` read-back.
- The F-02 recovery reuses the version by digest, then enqueues the existing
  base key (`t3-6:extract:<workspace>:<version>:<sha256>:<configHash>`).
  Two concurrent recoveries, or a recovery racing with a non-forced reprocess,
  therefore resolve to one task through the unique constraint.
- `activateGeneration` and `activateDocumentVersionIfEligible` are unchanged.
  Settlement remains monotonic and success-only.
- The worker's claim/lease/retry semantics are unchanged. Backfill never claims,
  cancels or rewrites a task; it only idempotently creates the missing base task.

### Adversarial probes verified

| Scenario | Result |
|---|---|
| Two concurrent recoveries of one orphan | one task, one version |
| Recovery + non-forced user reprocess | one task (base-key convergence; the active re-check in `enqueueExtractionTask` also converges the interleaved case) |
| Existing active task | excluded, no duplicate |
| Existing retryable task | excluded, no duplicate |
| Version becomes `READY` during discovery | excluded on the next batch because its status is no longer `PENDING` |
| Terminal failed task | no duplicate; existing reprocess path creates a distinct retry |
| Foreign Workspace | never discovered; no task created |

Deliberate forced reprocess still creates a distinct forced task by design; that
is the approved explicit-force semantics, not an accidental duplicate.

---

## 8. Idempotency and Retry Semantics

- **F-02 base key:** `t3-6:extract:<workspace>:<version>:<sha256>:<configHash>`.
- **First non-forced reprocess:** uses the same base key, aligning with
  ingestion and backfill.
- **Reprocess of a version that already has a task:** uses `retry:<n>` derived
  from the durable task count, preserving the existing distinct retry identity.
- **Explicit force:** appends `:force:<nonce>`.
- **Terminal failures:** are not automatically retried by backfill. They remain
  visible in the status response and follow the approved manual-reprocess
  recovery path (`D-T36-09`). This avoids an infinite automatic retry loop.
- **No second queue or scheduler** was introduced.

---

## 9. Tenant and Storage Guarantees

- Discovery is scoped to `wp."workspaceId" = <workspace>` and joins
  `LibraryResource` and `PaperFile` on the same Workspace/Paper.
- The `BackgroundTask` payload is scoped to the same Workspace.
- The worker guard re-validates the Workspace and resource before execution.
- PRIVATE and ARCHIVED resources remain excluded; no cross-Workspace
  `PaperFile`, `Document`, `DocumentVersion` or `BackgroundTask` association is
  possible.
- Document Intelligence still requires a canonical S3-compatible `PaperFile`.
  A missing/unreadable object fails closed in the extract handler; the version
  becomes `FAILED` and never `READY`, and the current pointer is not changed.
- No S3 object is deleted or rewritten by recovery.

---

## 10. Tests and Exact Results

### Focused remediation tests

| Suite | Command | Result |
|---|---|---|
| F-01 unit (status precedence) | `vitest run lib/documents/document-processing-status.test.ts` | **14 passed** |
| F-01 unit + UI | `vitest run lib/documents/document-processing-status.test.ts components/paper-processing-status.test.tsx` | **20 passed** (14 + 6) |
| T3-6 DB integration (F-01 + F-02) | `vitest run lib/documents/t3-6-lifecycle.db.test.ts --no-file-parallelism` | **42 passed** |

The T3-6 DB suite grew from 22 to 42 tests. New F-01 DB tests:

1. keeps `READY` while a newer attempt is queued, exposing current/latest;
2. keeps `READY` while a newer attempt is processing;
3. keeps `READY` while a newer attempt failed, with the failure visible;
4. keeps `READY` while a newer attempt found no extractable text;
5. reports `QUEUED` when nothing is current and the first attempt is pending;
6. reports `PROCESSING` when nothing is current and the first attempt is running;
7. reports `FAILED` when nothing is current and the first attempt failed;
8. reflects a newly completed eligible version as `READY` and current.

New F-02 DB tests:

1. recovers a `PENDING` version whose extraction task was never enqueued;
2. does not duplicate work on repeated orphan recovery;
3. converges concurrent orphan recovery on one task and one version;
4. does not duplicate an existing active extraction task;
5. leaves a retryable task to the existing queue/retry policy;
6. does not re-enqueue a completed usable version;
7. does not loop on a terminal failed task and keeps reprocess as the recovery path;
8. does not repeatedly enqueue a `NO_EXTRACTABLE_TEXT` version;
9. converges a user reprocess racing with orphan recovery on one task;
10. does not recover a foreign Workspace's orphan;
11. keeps the 25-candidate bound and makes progress across batches;
12. isolates a failed orphan recovery and retries it on the next batch.

The existing discovery test was updated so a `READY` version remains excluded and
a `PENDING` orphan is now included.

### Regression suites

| Suite | Result |
|---|---|
| Web DB handlers/integration/audit/paper-file (5 files) | **49 passed** |
| Package DB (generation, chunk, extraction, embedding, tenancy, OCR; 6 files) | **86 passed** |
| Full web suite | **156 files passed / 35 skipped; 1271 tests passed / 353 skipped** |

The 35 skipped files / 353 skipped tests are the pre-existing DB suites that
require explicit disposable-database environment variables; they were executed
separately above.

### Static, schema and build validation

| Check | Result |
|---|---|
| `tsc` for `@paper-viewer/db` | clean |
| `tsc` for `@paper-viewer/web` | clean |
| `pnpm -r lint` | 4 of 5 workspace projects, all clean |
| `prisma validate` | schema valid |
| `prisma migrate status` | 65 migrations, database schema up to date |
| Production `next build` | succeeded |
| `git diff --check` | clean |

### Independent reproduction of the original failures

The audit's exact probes were re-run against the remediated code:

```
READY_CURRENT+QUEUED_LATEST     => READY   (was QUEUED)
READY_CURRENT+PROCESSING_LATEST => READY
READY_CURRENT+FAILED_LATEST     => READY
NO_CURRENT+QUEUED               => QUEUED
```

The disposable-PostgreSQL orphan probe (same scenario as the audit: `PENDING`
version, zero `document.extract` tasks) now returns:

```
gapPaperInDiscovery: true     (was false)
controlPaperInDiscovery: true
```

### Test boundary distinctions

- Real PostgreSQL was used for all lifecycle, backfill, lock, uniqueness and
  concurrency tests.
- Storage and parser boundaries were injected in the handler tests; real S3,
  Docling/OCR, Qdrant and an embedding provider were not contacted.
- The UI tests use jsdom; no live browser E2E was run.

---

## 11. Migration / Schema Verification

```
git diff -- packages/db/prisma/schema.prisma   -> 0 lines
git status -- packages/db/prisma/migrations    -> 0 entries
```

No column, enum, index, constraint, trigger or migration was added. The
approved schema-free design satisfies both remediations:

- the existing `DocumentVersion` status (`PENDING`) and `BackgroundTask`
  payload/status/unique key represent the orphan and its recovery;
- the existing `(workspaceId, idempotencyKey)` uniqueness converges concurrent
  recovery and reprocess;
- the existing `DocumentVersion.paperFileId` `Restrict` FK and S3 read path keep
  storage safety unchanged.

---

## 12. Remaining P3 Limitations

These are the audit's non-blocking P3 items, intentionally out of scope:

- `F-03` — active-task dedupe still ignores configuration identity.
- `F-04` — stable backfill ordering can theoretically starve persistent
  failures. Orphan recovery creates a task on success, so recovered orphans leave
  the candidate set; the starvation risk remains for permanently failing
  candidates.
- `F-05` — Chinese catalog still shows English for the new `processing.*` labels.
- `F-06` — the UI reprocess action still sends `force: true`.
- `F-07` — settlement does not re-check chunk-set/run linkage (defense in depth).
- `F-08` — the legacy non-monotonic `activateDocumentVersion` remains exposed
  with no production caller.
- `F-09` — same-day backfill retry after terminal failure remains suppressed.
- `F-10` — PRIVATE initial ingestion has no dedicated path.
- `REPROCESSING` is retained in the public status union for compatibility but is
  no longer emitted; the UI badge remains harmless.
- Terminal failed tasks are not auto-retried by backfill; this is the approved
  no-infinite-retry policy and is documented in §6.

No unrelated feature work was started.

---

## 13. Infrastructure Boundaries

Not exercised in this mission:

- a real S3/MinIO endpoint and object lifecycle;
- a live worker process, lease recovery and graceful shutdown;
- real Qdrant and an embedding provider/model;
- Docling/OCR/VLM services;
- browser-level end-to-end flow.

The database, lifecycle, backfill, authorization and UI contracts were exercised
with real PostgreSQL and injected storage/parser boundaries. These are
verification boundaries, not unresolved remediation gaps.

---

## 14. Git Preservation Evidence

Verified at completion:

| Item | Result |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `ce7e81f5c754a0fd0f2e5264da269af8a8ecd0bc` (unchanged) |
| Staged files | 0 |
| Commit / push / merge / rebase / branch switch | none |
| Reset / clean / stash / discard | none |
| Tracked modified files | 34, the pre-existing set, unchanged |
| Pre-existing untracked files | preserved |
| `docs/product/` | four files, untouched |
| Schema diff | 0 lines |
| Migration changes | 0 |
| `git diff --check` | clean |

Files changed by this remediation are listed in §4. All are untracked T3-6
implementation files plus the new remediation report. No tracked file was
modified.

---

## 15. Re-Audit Readiness

The implementation is ready for an independent re-audit of `F-01` and `F-02`.

Evidence supporting that statement:

- the original F-01 probe now returns `READY` for `READY_CURRENT+QUEUED_LATEST`;
- the original F-02 probe now discovers the exact orphan it previously missed;
- the original orphan boundary is reproduced by a dedicated DB test that first
  asserts `PENDING` with zero tasks, then runs real backfill, then asserts
  exactly one task and one untouched version;
- repeated, concurrent, active-task, retryable-task, completed, terminal,
  no-text, reprocess-race, tenant, bound and failure-isolation cases are covered
  against real PostgreSQL;
- the full suite, TypeScript, lint, Prisma validation/status and the production
  build all pass.

No commit or push was performed. The working tree is preserved exactly as
described in §14.
