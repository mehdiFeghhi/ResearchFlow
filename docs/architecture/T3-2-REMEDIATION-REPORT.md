# T3-2 — Remediation Report

**Status:** **REMEDIATED — P1/P2 findings corrected; final `startedAt` write-once correction is documented in `T3-2-FINAL-REMEDIATION-REPORT.md` (2026-12-06).**
**Date:** 2026-12-05
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-2-extraction-persistence`
**HEAD / base:** `e57e61a60c4b43c482fa20095553d8c8db6cc5d9` (`origin/main`)
**Audit source:** `docs/architecture/T3-2-INDEPENDENT-AUDIT-REPORT.md` (preserved unchanged)
**Scope:** T3-2 only. No T3-3, chunking, Docling, OCR, worker, queue, embedding, Qdrant, retrieval, citation, UI or Agent work.

---

## 1. Root cause summary

The original T3-2 implementation enforced field-level `UPDATE` immutability but not row-level lifecycle immutability:

- `ExtractedPage` / `ExtractionBlock` triggers were `BEFORE UPDATE` only; INSERT and DELETE after success remained possible.
- `ExtractionRun` froze identity but not provenance/terminal metadata.
- `FAILED → RUNNING` reused one run while pages/blocks were already immutable.
- `currentVersionId` was checked only when assigned, not when the version status changed.
- `backgroundTaskId` was only application-scoped.
- Empty successful runs could be activated.
- The rollback test rejected before the pointer update.
- Lifecycle logging had no runtime boundary.

---

## 2. Finding-by-finding remediation

### P1-01 — Completed page/block snapshots were mutable

| Item | Detail |
|---|---|
| Root cause | Triggers only covered `UPDATE`; repository create functions checked only parent existence. |
| Corrective change | `ExtractedPage` and `ExtractionBlock` now have `BEFORE INSERT OR UPDATE OR DELETE` status guards. Writes require the parent run to be `RUNNING`; the parent run row is locked `FOR UPDATE`, so page/block mutation serializes with `RUNNING → SUCCEEDED`. `createExtractedPage` / `createExtractionBlock` reject non-`RUNNING` runs with `ExtractionSnapshotImmutableError`. |
| Migration | `20261205130000_t3_2_extraction_remediation` adds `t3_2_extracted_page_status_guard`, `t3_2_extraction_block_status_guard`, and their triggers. |
| Regression tests | `extraction-persistence.db.test.ts`: insert/update/delete after SUCCEEDED, after FAILED, active snapshot mutation, RUNNING mutations, late-insert-vs-success race, success-waits-for-insert race. |
| Verification | Real PostgreSQL rejects raw SQL INSERT/UPDATE/DELETE after success; repository inserts reject; concurrent insertion and success serialize in both directions. |
| Remaining limitation | Privileged `TRUNCATE` is outside row-level immutability. Explicit Document/Workspace lifecycle cascades remain possible. |

### P1-02 — SUCCEEDED run provenance was mutable

| Item | Detail |
|---|---|
| Root cause | Run trigger checked only id/workspace/documentVersion and status transitions. |
| Corrective change | Run trigger now freezes `id`, `workspaceId`, `documentVersionId`, `kind`, `backgroundTaskId`, `idempotencyKey`, `engine`, `engineVersion`, `configHash`, `createdAt`; terminal `SUCCEEDED`/`FAILED` rows reject status/timestamp/error changes. A final additive migration (`20261205140000_t3_2_started_at_integrity`) makes `startedAt` write-once across terminal transitions as well. |
| Migration | Replaced `t3_2_enforce_extraction_run_transition` in the remediation migration. |
| Regression tests | Provenance mutation attempts (`engine`, `configHash`, `error`, `kind`) and completed-run direct deletion are rejected. |
| Verification | Real PostgreSQL `UPDATE` probes fail; normal activation still succeeds. |
| Remaining limitation | `updatedAt` remains database-managed and may change; it is not provenance. |

#### P1-02a — Final `startedAt` write-once correction (2026-12-06)

The follow-up audit found that a `RUNNING → SUCCEEDED` or `RUNNING → FAILED` transition could still alter or clear `startedAt`. The prior trigger only froze terminal rows after the transition, not the start timestamp during it.

- **Invariant:** once `startedAt` becomes non-NULL it is write-once. `QUEUED → RUNNING` is the only transition that may initialize it. `QUEUED → FAILED` leaves it NULL. `RUNNING → SUCCEEDED/FAILED` must preserve it exactly. `SUCCEEDED` always has non-NULL `startedAt`.
- **Migration:** `packages/db/prisma/migrations/20261205140000_t3_2_started_at_integrity/migration.sql` replaces `t3_2_enforce_extraction_run_transition` and preflights invalid existing rows. It does not repair or rewrite timestamps.
- **Tests:** `packages/db/tests/extraction-started-at.db.test.ts` (11 real-PostgreSQL cases), plus migration static guards.
- **Verification:** valid initialization/preservation pass; forged/cleared timestamps on success and failure are rejected; terminal changes are rejected; pre-execution `QUEUED → FAILED` with NULL start is allowed; a pre-existing SUCCEEDED run with NULL `startedAt` aborts the migration. Full details: `T3-2-FINAL-REMEDIATION-REPORT.md`.

### P1-03 / audit P2-02 — Retry semantics

| Item | Detail |
|---|---|
| Root cause | `FAILED → RUNNING` reused the same run while pages/blocks were immutable and unique per run; retry cleared failure history. |
| Corrective change | `FAILED` is terminal. `createRetryExtractionRun` creates a new `QUEUED` run with a new ID/provenance/idempotency; the failed run, error and pages/blocks remain unchanged. Reusing the failed run's idempotency key is rejected. |
| Migration | Run transition trigger no longer permits `FAILED → RUNNING`; terminal provenance is frozen. |
| Regression tests | New ID, new `QUEUED` status, source still `FAILED`, source error/pages unchanged, previous active pointer unchanged, concurrent same-key retries produce one retry. |
| Verification | Real-PostgreSQL retry tests pass; two concurrent retries with one key resolve to one retry run. |

### P2-01 — Current version could be downgraded after assignment

| Item | Detail |
|---|---|
| Root cause | READY check only on `Document.currentVersionId` write. |
| Corrective change | `DocumentVersion_current_status_guard` rejects leaving `READY` while the version is referenced as current. The pointer trigger now locks the target version `FOR UPDATE`, serializing pointer changes against status changes. |
| Migration | Replaced `t3_2_enforce_current_version_ready`; added `t3_2_prevent_current_version_downgrade`. |
| Regression tests | Current READY → FAILED rejected; non-current version may change; switching between READY versions works; concurrent pointer/status changes leave a valid final state; direct SQL downgrade rejected. |
| Verification | Real-PostgreSQL tests pass, including the concurrent pointer/status race. |

### P2-03 — Empty successful runs could be activated

| Item | Detail |
|---|---|
| Root cause | No completeness check on `RUNNING → SUCCEEDED` or activation. |
| Corrective change | A `SUCCEEDED` run requires at least one `ExtractedPage`. The repository throws `ExtractionIncompleteError`; the database trigger enforces the same; activation re-checks inside its transaction. |
| Migration | Run transition trigger checks `EXISTS (ExtractedPage)` before allowing `SUCCEEDED`. Preflight aborts if an existing `SUCCEEDED` row has no page. |
| Regression tests | Empty RUNNING success rejected via repository and raw SQL; valid page-backed success/activation passes. |
| Product decision | Empty documents are not represented as empty successful runs. A blank page is represented by a normal `ExtractedPage` with empty text. |

### P2-04 — BackgroundTask correlation was not DB-tenant-scoped

| Item | Detail |
|---|---|
| Root cause | `backgroundTaskId` had no database relation. |
| Corrective change | Added `BackgroundTask @@unique([workspaceId, id])` and `ExtractionRun (workspaceId, backgroundTaskId) → BackgroundTask(workspaceId, id)` with `NO ACTION`; NULL remains valid. Repository pre-check remains defence in depth. |
| Migration | Creates the composite unique index and FK; preflight aborts on an existing cross-Workspace/missing reference. |
| Regression tests | Same-Workspace link succeeds; NULL succeeds; foreign task rejected via repository and direct Prisma; deleting a referenced task is rejected. |
| Verification | Existing BackgroundTask/worker tests remain green; Workspace cascade deletion with a linked run succeeds in a disposable DB probe. |

### P2-05 / audit rollback — Test quality

| Item | Detail |
|---|---|
| Root cause | The named rollback test rejected before the pointer update. |
| Corrective change | Added a real post-pointer-update rollback test using a temporary `DEFERRABLE INITIALLY DEFERRED` constraint trigger that deterministically raises at commit. The test drops the temporary trigger/function in `finally`. |
| Verification | Pointer remains the previous run; the new run remains `SUCCEEDED`; no partial activation state exists. |
| Other test gaps | Added insert/update/delete-after-success, failed-snapshot immutability, provenance mutation, empty success, current-version downgrade, cross-Workspace task, two concurrent retries, activation-vs-failure, and snapshot/success concurrency tests. |

### P3 findings

| Finding | Disposition |
|---|---|
| P3-01 optional idempotency | Documented. Retry requires/expects a new key; reusing the failed key is rejected; same-key concurrent retries dedupe. `createExtractionRun` remains intentionally usable without a key for non-queue domain creation. |
| P3-02 error/timestamp metadata | The final `startedAt` migration enforces write-once start timestamps and terminal timestamp/error consistency. Repository sanitizer remains the error-content boundary; direct SQL can still write arbitrary `error` text, documented as a privileged path. |
| P3-03 offsets/bbox validation | Not expanded beyond the original CHECK constraints. T3-4/T3-8 remain responsible for validating source offsets against pinned page text and bbox/table payload shape. This is a remaining limitation, not a T3-2 blocking issue. |
| P3-04 runtime logging call site | Added `apps/web/lib/documents/extraction-runtime.ts`, the runtime boundary binding lifecycle writes to the canonical observer. A real-PostgreSQL test proves all required events and that page text is not logged. No worker is added by T3-2. |
| P3-05 automated upgrade rehearsal | Fresh migration and upgrade rehearsals were independently executed against disposable PostgreSQL; the upgrade is documented and static-guarded, but not added to CI as a full pre-T3-2 replay. Remaining limitation. |
| P3-06 documentation accuracy | Updated `T3-2-IMPLEMENTATION-REPORT.md`, `DATA_MODEL.md`, roadmap, implementation plan, Phase 3 report and logging doc to match the corrected guarantees. |

---

## 3. Migration details

**Migrations:**
1. `packages/db/prisma/migrations/20261205130000_t3_2_extraction_remediation/migration.sql`
2. `packages/db/prisma/migrations/20261205140000_t3_2_started_at_integrity/migration.sql` (final `startedAt` correction)

Additive only. The first migration:

1. Preflights existing cross-Workspace/missing `backgroundTaskId`, incomplete `SUCCEEDED` runs, inconsistent lifecycle timestamps, non-READY current versions and non-SUCCEEDED active runs; aborts with an explicit exception instead of rewriting data.
2. Adds `BackgroundTask(workspaceId, id)` unique target and `ExtractionRun` composite FK.
3. Replaces initial-state and transition triggers:
   - new runs start `QUEUED` with no operational metadata;
   - provenance/identity immutable;
   - `FAILED` terminal;
   - terminal states frozen;
   - `SUCCEEDED` requires a page.
4. Adds page/block `INSERT/UPDATE/DELETE` status guards with parent-row `FOR UPDATE` locking.
5. Adds completed-run direct-delete guard (cascade-aware using trigger depth).
6. Replaces current-version READY trigger with a locking version check and adds the current-version status guard.

The final migration:

- preflights existing rows for `SUCCEEDED.startedAt IS NULL`, `RUNNING`/`QUEUED` metadata inconsistencies, missing terminal `finishedAt`, and `finishedAt < startedAt`;
- replaces `t3_2_enforce_extraction_run_transition` so `startedAt` is write-once, terminal transitions preserve it, and `QUEUED → FAILED` keeps it NULL;
- does not repair, backfill, or rewrite timestamps.

**No destructive operation, no backfill, no auto-activation.**

Verified:

- Fresh disposable DB: **58 migrations**, status up to date, drift **No difference detected**.
- Valid pre-remediation T3-2 upgrade: valid extraction rows/pointers preserved through both remediation migrations.
- Invalid preflight DB: remediation aborts with an explicit exception; offending row remains unchanged. **Prisma actually records the failed migration in `_prisma_migrations` with `finished_at = NULL` (and logs)**; data/schema changes are rolled back, but an operator must resolve the failed migration before retrying. The earlier “migration is not recorded” wording was inaccurate and is corrected here.

---

## 4. Test and verification evidence

All DB tests used isolated disposable PostgreSQL databases. No development or production database was touched.

| Check | Actual result |
|---|---|
| `pnpm -r lint` | **Passed** (core, storage, db, web) |
| Core | **125 passed**, 0 skipped |
| Storage | **2 passed**, 0 skipped |
| DB standard | **80 passed, 163 skipped** |
| Web standard | **1131 passed, 231 skipped** |
| Standard total | **1338 passed, 394 skipped** |
| DB-gated `packages/db` | **243 passed, 0 skipped** (25 files) |
| DB-gated `apps/web` | **1362 passed, 0 skipped** (164 files) |
| T3-2 PostgreSQL lifecycle suite | **33 passed** |
| T3-2 startedAt PostgreSQL suite | **11 passed** |
| T3-2 migration guards | **17 passed** |
| T3-2 core lifecycle | **9 passed** |
| T3-2 observer/runtime | **5 passed** (4 observer unit + 1 runtime PostgreSQL) |
| Prisma validate | **Valid** |
| Prisma generate | **Exit 0** |
| Migration status | **58 migrations; up to date** |
| Schema drift | **No difference detected** |
| Fresh migration | **Passed** |
| Valid upgrade rehearsal | **Passed; records/pointers preserved** |
| Invalid-data preflight | **Aborted; data unchanged; Prisma failed row documented** |
| Production build | **Passed** |
| Existing BackgroundTask tests | **Green** |
| Workspace isolation regressions | **None observed** |

The full DB-gated run includes the existing BackgroundTask, T3-1, project/library/topic/task/report/discussion and workspace-isolation suites.

---

## 5. Files changed by remediation

- `packages/db/prisma/schema.prisma`
- `packages/db/prisma/migrations/20261205130000_t3_2_extraction_remediation/migration.sql`
- `packages/db/prisma/migrations/20261205140000_t3_2_started_at_integrity/migration.sql`
- `packages/db/src/extraction.ts`
- `packages/core/src/extraction-lifecycle.ts`
- `packages/core/tests/extraction-lifecycle.test.ts`
- `packages/db/tests/extraction-persistence.db.test.ts`
- `packages/db/tests/extraction-started-at.db.test.ts`
- `packages/db/tests/extraction-persistence-migration.test.ts`
- `apps/web/lib/documents/extraction-runtime.ts`
- `apps/web/lib/documents/extraction-runtime.db.test.ts`
- `docs/architecture/T3-2-IMPLEMENTATION-REPORT.md`
- `docs/architecture/T3-2-REMEDIATION-REPORT.md`
- `docs/architecture/T3-2-FINAL-REMEDIATION-REPORT.md`
- `docs/architecture/DATA_MODEL.md`
- `docs/architecture/DEVELOPMENT_ROADMAP.md`
- `docs/architecture/IMPLEMENTATION_PLAN.md`
- `docs/architecture/PHASE-3-ARCHITECTURE-DECISION-REPORT.md`
- `docs/architecture/CENTRALIZED-LOGGING-AND-OBSERVABILITY.md`

The original independent audit report is preserved unchanged.

---

## 6. Remaining limitations

- `TRUNCATE` remains a privileged maintenance operation outside row-level immutability.
- Explicit Document/Workspace lifecycle deletion still cascades completed history; a separate dependency-based retention operation (D-26) is not implemented.
- Page/block character offsets and bbox/table JSON shape remain T3-4/T3-8 validation responsibilities; T3-2 stores them with basic non-negative/order CHECKs.
- Idempotency keys remain caller-supplied for non-retry domain creation; retries reject reusing the failed run key.
- A full pre-T3-2 upgrade replay is documented/manual rather than a dedicated CI job.
- No extraction worker/route exists, so the runtime logging boundary is ready for T3-4 but not exercised by a production worker yet.

---

## 7. Git state

| Check | Result |
|---|---|
| Branch | `feat/t3-2-extraction-persistence` |
| HEAD | `e57e61a60c4b43c482fa20095553d8c8db6cc5d9` |
| Base | `origin/main` at `e57e61a60c4b43c482fa20095553d8c8db6cc5d9` |
| Commit | **Not created** |
| Push | **Not performed** |
| Merge/rebase/reset/clean/stash/checkout/switch | **Not performed** |
| Original audit report | Preserved unchanged |
| Other unrelated work | Preserved |
