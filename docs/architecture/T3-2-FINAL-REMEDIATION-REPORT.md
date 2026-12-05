# T3-2 Final Provenance Remediation — `startedAt` Integrity

**Status:** **IMPLEMENTED AND VERIFIED — pending independent re-audit.**
**Date:** 2026-12-06
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-2-extraction-persistence`
**HEAD / base:** `e57e61a60c4b43c482fa20095553d8c8db6cc5d9` (`origin/main`)
**Scope:** T3-2 only. No T3-3, chunking, Docling, OCR, worker, queue, embedding, Qdrant, retrieval, citation, UI or Agent work.

> This is an implementation/remediation report, not an independent acceptance verdict. See `T3-2-FOLLOW-UP-INDEPENDENT-AUDIT-REPORT.md` for the blocking finding that this correction addresses.

---

## 1. Original defect

The follow-up audit proved that the existing transition trigger allowed:

```sql
UPDATE "ExtractionRun"
SET "status" = 'SUCCEEDED',
    "startedAt" = NULL,
    "finishedAt" = now()
WHERE "id" = 'run-t2';
-- UPDATE 1
```

and the equivalent forged-timestamp update. It also allowed clearing `startedAt` on `RUNNING → FAILED`.

The trigger in `20261205130000_t3_2_extraction_remediation/migration.sql` froze terminal rows only after they were terminal. During the terminal transition itself it validated `finishedAt`/`error` but never compared `NEW.startedAt` to `OLD.startedAt`, and the `SUCCEEDED`/`FAILED` targets did not require a start timestamp.

The prior migration preflight also accepted an existing `SUCCEEDED` row with `startedAt IS NULL`.

---

## 2. Required invariant

`ExtractionRun.startedAt` is **write-once**:

1. A new run starts `QUEUED` with `startedAt = NULL`.
2. `QUEUED → RUNNING` is the only transition that may initialize `startedAt`; it must set it exactly once.
3. `QUEUED → FAILED` is a pre-execution failure and must keep `startedAt = NULL`.
4. `RUNNING → SUCCEEDED` must preserve the exact existing `startedAt`; it must be non-NULL.
5. `RUNNING → FAILED` must preserve the exact existing `startedAt`.
6. `SUCCEEDED` and `FAILED` remain terminal and immutable.
7. `finishedAt` cannot precede `startedAt`.
8. Existing invalid data aborts the migration; it is never silently repaired.

---

## 3. Implementation

### New additive migration

`packages/db/prisma/migrations/20261205140000_t3_2_started_at_integrity/migration.sql`

It:

- preflights existing `ExtractionRun` rows:
  - rejects `SUCCEEDED` with `startedAt IS NULL`;
  - rejects inconsistent `RUNNING`/`QUEUED` operational metadata;
  - rejects missing terminal `finishedAt`;
  - rejects `finishedAt < startedAt`;
  - aborts with explicit messages and does not rewrite data;
- replaces `t3_2_enforce_extraction_run_transition`:
  - rejects any change to an already non-NULL `startedAt`;
  - permits initialization only on `QUEUED → RUNNING`;
  - requires `QUEUED → FAILED` to keep `startedAt` NULL;
  - requires `RUNNING → SUCCEEDED/FAILED` to preserve `startedAt`;
  - requires non-NULL `startedAt` for `SUCCEEDED`;
  - preserves the existing identity/provenance, terminal, page-completeness and status-transition rules;
  - rejects `finishedAt < startedAt`.

No Prisma schema change was needed. No existing migration was edited.

### PostgreSQL behavior

The new trigger is `BEFORE UPDATE` on `ExtractionRun`; the existing trigger `ExtractionRun_transition_guard` continues to call the replaced function. No parent-row locking behavior changed: the page/block and activation locking protocol from the prior remediation remains intact. The new checks are pure row-local timestamp/state validation.

---

## 4. Regression tests

New real-PostgreSQL file:

`packages/db/tests/extraction-started-at.db.test.ts` — **11 tests**:

| # | Case | Expected |
|---|---|---|
| 1 | `QUEUED → RUNNING` initializes `startedAt` | PASS |
| 2 | `RUNNING → SUCCEEDED` preserves `startedAt` | PASS |
| 3 | Forged `startedAt` during success | REJECTED |
| 4 | `startedAt = NULL` during success | REJECTED |
| 5 | `RUNNING → FAILED` preserves `startedAt` | PASS |
| 6 | `startedAt = NULL` during failure | REJECTED |
| 7 | Forged `startedAt` during failure | REJECTED |
| 8 | Pre-execution `QUEUED → FAILED` with NULL `startedAt` | PASS |
| 9 | Assigning `startedAt` on `QUEUED → FAILED` | REJECTED |
| 10 | Changing `startedAt` on terminal `SUCCEEDED`/`FAILED` | REJECTED |
| 11 | Migration preflight with existing `SUCCEEDED` and NULL `startedAt` | ABORTS; row unchanged |

The migration test executes the actual migration SQL through `psql -ON_ERROR_STOP=1`; it does not rely on a mocked failure. The invalid row is created by temporarily disabling only the transition trigger for fixture setup, then the trigger is re-enabled in `finally`.

Migration static guards were expanded to **17 tests**, including the new preflight/trigger assertions.

---

## 5. Verification evidence

All DB work used isolated disposable PostgreSQL databases.

### Test suites

| Check | Actual result |
|---|---|
| `pnpm -r lint` | **PASS** |
| Core | **125 passed**, 0 skipped |
| Storage | **2 passed**, 0 skipped |
| DB standard | **80 passed, 163 skipped** |
| Web standard | **1131 passed, 231 skipped** |
| Standard total | **1338 passed, 394 skipped** |
| DB-gated `packages/db` | **243 passed, 0 skipped** (25 files) |
| DB-gated `apps/web` | **1362 passed, 0 skipped** (164 files) |
| T3-2 lifecycle suite | **33 passed** |
| T3-2 `startedAt` suite | **11 passed** |
| T3-2 migration guards | **17 passed** |
| T3-2 core lifecycle | **9 passed** |
| T3-2 observer/runtime | **5 passed** (4 observer + 1 runtime PostgreSQL) |

Relevant T3-2 coverage is therefore **75 tests** (33 lifecycle + 11 startedAt + 17 migration guards + 9 core lifecycle + 4 observer + 1 runtime boundary).

### Prisma / migrations / build

| Check | Result |
|---|---|
| `prisma validate` | **Valid** |
| `prisma generate` | **PASS** |
| Fresh disposable migration | **PASS — 58 migrations** |
| `prisma migrate status` | **Database schema is up to date** |
| Schema drift | **No difference detected** |
| Valid pre-new-migration upgrade | **PASS — valid rows/pointers preserved** |
| Invalid preflight upgrade | **ABORTS; invalid row unchanged; no timestamp repair** |
| Production build | **PASS** |
| Existing BackgroundTask/workspace-isolation suites | **Green** |

### Real Prisma migration failure semantics

For the invalid preflight database, Prisma actually recorded:

```text
_prisma_migrations.migration_name = 20261205140000_t3_2_started_at_integrity
finished_at = NULL
rolled_back_at = NULL
logs = present
```

The migration’s schema/data changes roll back, but the failed migration metadata row remains. An operator must resolve the failed migration before retrying. This corrects the earlier remediation report’s “migration is not recorded” wording.

### Concurrency / locking

No locking path changed in this correction. The pre-existing parent-row locking and activation concurrency tests remain green, including:

- late page insert vs `RUNNING → SUCCEEDED`;
- success transition waiting for an in-flight page insert;
- concurrent activation serialization;
- current-version pointer/status races;
- post-pointer-update rollback.

The new `startedAt` checks are evaluated inside the existing `BEFORE UPDATE` row trigger and cannot be bypassed by a concurrent update to the same row because the row update itself is serialized by PostgreSQL.

---

## 6. Files changed

**New migration**
- `packages/db/prisma/migrations/20261205140000_t3_2_started_at_integrity/migration.sql`

**Tests**
- `packages/db/tests/extraction-started-at.db.test.ts` (new)
- `packages/db/tests/extraction-persistence-migration.test.ts` (expanded)
- `packages/db/package.json` (new `test:extraction-started-at-db` script)

**Documentation**
- `docs/architecture/T3-2-REMEDIATION-REPORT.md` (corrected timestamp claims and Prisma failure semantics)
- `docs/architecture/T3-2-FINAL-REMEDIATION-REPORT.md` (this report)
- `docs/architecture/T3-2-IMPLEMENTATION-REPORT.md` (migration/test counts)
- `docs/architecture/DATA_MODEL.md` (`startedAt` write-once invariant)

No application source, Prisma schema, existing migration, CI configuration, or audit report was modified by this final correction.

---

## 7. Remaining limitations

- The correction does not implement a retention operation or change the accepted `TRUNCATE`/parent-lifecycle cascade limitations.
- Character offsets, bbox/table JSON validation remain T3-4/T3-8 responsibilities.
- The failed-migration `_prisma_migrations` row is documented above; no attempt was made to change Prisma behavior.
- No T3-3 or later work was started.
- Independent re-audit is still required before declaring T3-2 accepted.

---

## 8. Git state

| Check | Result |
|---|---|
| Branch | `feat/t3-2-extraction-persistence` |
| HEAD | `e57e61a60c4b43c482fa20095553d8c8db6cc5d9` |
| Base | `origin/main` at the same commit |
| Commit | **Not created** |
| Push | **Not performed** |
| Merge/rebase/reset/clean/checkout/switch/stash | **Not performed** |
| Original independent audit reports | Preserved unchanged |
| Scope | T3-2 final provenance correction only |
