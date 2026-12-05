# T3-2 Follow-up Independent Audit — Post-Remediation Verification

**Verdict:** **FAIL — BLOCKING ISSUES FOUND**
**Date:** 2026-12-05
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Audit type:** read-only independent verification. The original audit and remediation reports were preserved unchanged. The only file added is this report.

---

## 1. Executive verdict

The remediation fixes the major defect found by the first audit:

- completed page/block snapshots are no longer insertable/updatable/deletable by ordinary DML;
- completed-run provenance/identity is frozen;
- `FAILED` is terminal and retry creates a new run;
- current `DocumentVersion` READY integrity holds under direct and concurrent changes;
- `backgroundTaskId` is database-scoped;
- successful runs require a persisted page;
- activation rollback is tested after the pointer update.

One blocking provenance defect remains in `P1-02`:

> A `RUNNING → SUCCEEDED` or `RUNNING → FAILED` transition can change or clear `startedAt` in the same `UPDATE`. The database trigger does not reject a change to `startedAt` when a lifecycle transition is present, and the `SUCCEEDED` target does not require `startedAt` to be non-NULL. The migration preflight likewise accepts a `SUCCEEDED` run with `startedAt IS NULL`.

Direct SQL reproduction:

```sql
UPDATE "ExtractionRun"
SET "status" = 'SUCCEEDED',
    "startedAt" = NULL,
    "finishedAt" = now()
WHERE "id" = 'run-t2';
-- UPDATE 1
-- final row: SUCCEEDED | startedAt IS NULL = true | finishedAt IS NOT NULL = true
```

This means a terminal successful run can be finalized with null or forged start-time provenance. The first audit’s P1-02 explicitly included mutable `startedAt`/`finishedAt`; the remediation freezes already-terminal rows but leaves the transition write path open.

Because this is a core provenance/immutability correctness defect, the follow-up audit cannot return PASS.

---

## 2. Audit scope and constraints

- Audited the actual working tree, not the reports.
- Inspected the Prisma schema, original and remediation migrations, repository code, triggers, tests, runtime observability boundary, and documentation.
- Ran direct SQL experiments against isolated disposable PostgreSQL 16 databases.
- Ran the standard and DB-gated test suites independently.
- Did not modify source, schema, migrations, tests, CI, or existing documentation.
- Did not commit, push, merge, rebase, reset, checkout, switch, stash, or clean.
- The original `T3-2-INDEPENDENT-AUDIT-REPORT.md` and `T3-2-REMEDIATION-REPORT.md` are unchanged.

---

## 3. Git baseline

| Item | Value |
|---|---|
| Branch | `feat/t3-2-extraction-persistence` |
| HEAD | `e57e61a60c4b43c482fa20095553d8c8db6cc5d9` |
| Base branch | `origin/main` |
| Merge-base | `e57e61a60c4b43c482fa20095553d8c8db6cc5d9` |
| Working tree | T3-2 implementation/remediation changes; no staged files |
| Original audit | `docs/architecture/T3-2-INDEPENDENT-AUDIT-REPORT.md` |
| Remediation report | `docs/architecture/T3-2-REMEDIATION-REPORT.md` |
| Migrations | `20261205120000_t3_2_extraction_persistence`, `20261205130000_t3_2_extraction_remediation` |

The working tree contains only the T3-2 implementation/remediation and its reports. No unrelated user work was altered.

---

## 4. Verification matrix

| Finding | Follow-up verdict | Evidence |
|---|---|---|
| **P1-01** page/block INSERT/UPDATE/DELETE immutability | **PASS** | Real PostgreSQL DML probes; repository `ExtractionSnapshotImmutableError`; two concurrency races |
| **P1-02** `ExtractionRun` provenance immutability | **FAIL — residual blocking defect** | Identity and key provenance fields are blocked, but `startedAt` can be changed/cleared during `RUNNING → SUCCEEDED` / `RUNNING → FAILED`; preflight accepts `SUCCEEDED` with null `startedAt` |
| **P1-03** retry semantics | **PASS** | Repository retry probe + DB suite: new run, source FAILED/error/page unchanged, active pointer unchanged, same-key dedupe |
| **P2-01** current-version READY integrity | **PASS** | Direct SQL both directions; two concurrent pointer/status races; locking trigger |
| **P2-02** BackgroundTask Workspace FK | **PASS** | NULL allowed, same-Workspace link allowed, cross-Workspace direct insert rejected, referenced task deletion blocked, cascaded task identity changes rejected |
| **P2-03** successful-run completeness | **PASS** | Zero-page success rejected by repository and trigger; page-backed multi-step transaction succeeds |
| **P2-04** rollback after pointer update | **PASS** | Real deferred-trigger PostgreSQL test; independently verified pointer and `extractor` rollback |
| Observability | **PASS WITH P3 GAP** | Runtime boundary emits required success-path events without page text; activation-rejection failure events are not emitted |
| Migration safety | **PASS WITH P3 GAP** | Fresh/valid upgrade pass; invalid preflight aborts data/schema changes, but Prisma records a failed `_prisma_migrations` row |

---

## 5. Concurrency experiment results

These were run as two independent `psql` sessions against an isolated disposable database, not inferred from test names.

### 5.1 Transition to SUCCEEDED first, then late child insertion

- Transaction A held the `ExtractionRun` row lock, updated it to `SUCCEEDED`, slept, then committed.
- Transaction B attempted a page INSERT during the sleep.

Result:

```text
A exit=0
B exit=1
ERROR: ExtractedPage may only be inserted, updated or deleted while its ExtractionRun is RUNNING (current SUCCEEDED)
final: run-c1 = SUCCEEDED, page count = 1
```

The child mutation could not occur after the run became immutable.

### 5.2 Child insertion first, then transition to SUCCEEDED

- Transaction A held the run lock, slept, inserted page 2, then committed.
- Transaction B attempted `RUNNING → SUCCEEDED`.

Result:

```text
A exit=0
B exit=0 (UPDATE 1 — waited for A)
final: run-c2 = SUCCEEDED, page count = 2
```

The success transition waited for the in-flight page insert and then saw both pages. No post-success mutation was accepted.

### 5.3 Current-version pointer first, then status downgrade

- Transaction A updated `Document.currentVersionId` to READY `dv-4`, held it, slept, committed.
- Transaction B attempted `dv-4.status = FAILED`.

Result:

```text
A exit=0
B exit=1
ERROR: The current DocumentVersion must remain READY
final: currentVersionId = dv-4, dv-4.status = READY
```

### 5.4 Status downgrade first, then pointer assignment

- Transaction A set non-current `dv-5.status = FAILED`, held it, slept, committed.
- Transaction B attempted `currentVersionId = dv-5`.

Result:

```text
A exit=0
B exit=1
ERROR: currentVersionId must reference a READY version of this Workspace and Document
final: currentVersionId = dv-4 (READY), dv-5.status = FAILED
```

Both P2-01 directions serialize correctly; no final state points at a non-READY version.

---

## 6. Direct PostgreSQL experiment results

All experiments used the isolated `paper_viewer_t3_2_followup_audit_..._test` database.

| Experiment | Result |
|---|---|
| Page INSERT after SUCCEEDED | Rejected: run is SUCCEEDED |
| Page UPDATE after SUCCEEDED | Rejected: immutability guard |
| Page DELETE after SUCCEEDED | Rejected: run is SUCCEEDED |
| Block INSERT/UPDATE/DELETE after SUCCEEDED | Rejected (status/immutability guards) |
| Page INSERT after FAILED | Rejected: run is FAILED |
| Page/block INSERT and page DELETE while RUNNING | Allowed |
| Direct DELETE inside a `DO` block after SUCCEEDED | Rejected (trigger depth remains 1) |
| Change `id` / `workspaceId` / `documentVersionId` / `kind` / `idempotencyKey` / `backgroundTaskId` | Rejected: identity/provenance immutable |
| Change `engine` on QUEUED/RUNNING/SUCCEEDED/FAILED | Rejected: provenance immutable |
| Change `configHash` on RUNNING | Rejected: provenance immutable |
| Change `error` on SUCCEEDED | Rejected: terminal state immutable |
| Change terminal status | Rejected: terminal state immutable |
| Direct DELETE of completed run | Rejected: retention guard |
| **`RUNNING → SUCCEEDED` with `startedAt = NULL`** | **UPDATE 1 — accepted (defect)** |
| **`RUNNING → SUCCEEDED` with `startedAt = '2000-01-01'`** | **UPDATE 1 — accepted (defect)** |
| **`RUNNING → FAILED` with `startedAt = NULL`** | **UPDATE 1 — accepted (defect)** |
| Change `startedAt` on already SUCCEEDED | Rejected: terminal immutable |
| Change `startedAt` on RUNNING without status change | Rejected: metadata only with transition |
| `currentVersionId` assigned to PENDING version | Rejected |
| Current READY version downgraded to FAILED/PROCESSING | Rejected |
| Non-current version status changes | Allowed |
| Run with NULL `backgroundTaskId` | Allowed |
| Run linked to another Workspace’s task | Rejected by composite FK |
| Delete a referenced BackgroundTask | Rejected by FK |
| Move/change a referenced BackgroundTask identity | Rejected by run provenance trigger/FK |
| SUCCEEDED with zero pages | Rejected by trigger |
| Run + start + page + success in one transaction | Allowed; final SUCCEEDED with 1 page |
| Deferred-trigger rollback after pointer update | Pointer and `extractor` unchanged; transaction failed deterministically |

Repository-level probes:

```text
createExtractedPage on SUCCEEDED       -> ExtractionSnapshotImmutableError
createExtractionBlock on SUCCEEDED     -> ExtractionSnapshotImmutableError
succeedExtractionRun with no page      -> ExtractionIncompleteError
createRetryExtractionRun on FAILED     -> new QUEUED run
second same-key retry                  -> same retry ID (deduped)
source FAILED run error/pages          -> unchanged ("failed attempt", 1 page)
active extraction pointer              -> unchanged (run-s)
```

---

## 7. Rollback test assessment

Test: `packages/db/tests/extraction-persistence.db.test.ts:1229-1278`.

Verified:

1. It seeds a valid Document and DocumentVersion.
2. It activates a previous successful run.
3. It creates a second successful run.
4. It installs a real `DEFERRABLE INITIALLY DEFERRED` constraint trigger that raises at commit.
5. `activateExtractionRun` updates the pointer inside a real Prisma/PostgreSQL transaction.
6. The deferred trigger aborts the commit.
7. The test reads the pointer in a new transaction and asserts the previous run ID.
8. It asserts the new run remains SUCCEEDED.
9. It removes the temporary trigger in `finally`.

It would fail if the pointer update remained committed. The test therefore proves post-pointer-update rollback, not merely a pre-update validation rejection.

Independent extra check: a direct SQL transaction updated both `activeExtractionRunId` and `extractor`, then a deferred trigger forced rollback; after the failed commit the pointer was still `run-s` and `extractor` still `unpdf@1.6.2`.

**P3 test gap:** the automated rollback test checks pointer and next-run status, but not `extractor`. The implementation is correct in the independent probe; adding the extractor assertion would improve coverage.

---

## 8. Migration safety assessment

Remediation migration:

`packages/db/prisma/migrations/20261205130000_t3_2_extraction_remediation/migration.sql`

Verified:

- Additive table/index/FK changes; no destructive data operation.
- Replaces/adds triggers; all expected triggers are installed with `tgenabled = 'O'`.
- Fresh DB: 57 migrations applied; `prisma migrate status` up to date; drift **No difference detected**.
- Valid pre-remediation upgrade: existing `Document=1`, `DocumentVersion=1`, `PaperFile=1`, `ExtractionRun=1`, `ExtractedPage=1`, active pointer and current pointer preserved; post-upgrade late page insert rejected.
- Invalid preflight upgrade (existing SUCCEEDED run with no page): migration aborts with `SUCCEEDED ExtractionRun has no ExtractedPage`; data row unchanged; remediation triggers/index/FK are not installed because the migration transaction rolls back.

**P3 operational/documentation finding:** Prisma records the failed migration in `_prisma_migrations` with `finished_at = NULL` and logs. The remediation report says “migration is not recorded” (`T3-2-REMEDIATION-REPORT.md:138`), which is inaccurate. Data/schema remain unchanged, but a `prisma migrate resolve` step may be required before retrying. This is not a data-integrity blocker.

**P1-related migration gap:** the preflight’s lifecycle check (`migration.sql:54-68`) requires `finishedAt` and no `error` for `SUCCEEDED`, but does not require `startedAt IS NOT NULL`. A pre-remediation DB containing a SUCCEEDED run with null `startedAt` passed the remediation migration unchanged (`SUCCEEDED | startedAt NULL | finishedAt set`). This is part of the blocking P1-02 finding.

---

## 9. Regression test results

Independent runs:

| Suite | Result |
|---|---|
| `pnpm -r lint` | **PASS** |
| Core | **125 passed**, 0 skipped |
| Storage | **2 passed**, 0 skipped |
| DB standard | **77 passed, 152 skipped** |
| Web standard | **1131 passed, 231 skipped** |
| T3-2 targeted PostgreSQL lifecycle | **33 passed** |
| DB-gated `packages/db` | **229 passed, 0 skipped** (24 files) |
| DB-gated `apps/web` | **1362 passed, 0 skipped** (164 files) |
| Prisma validate | **PASS** |
| Prisma generate | **PASS** |
| Migration status | **57 migrations, up to date** |
| Schema drift | **No difference detected** |
| Production build | **PASS** |
| Existing BackgroundTask/workspace-isolation suites | **Green** |

Coverage assessment:

- P1-01: real PostgreSQL insert/update/delete tests plus two independent concurrency races.
- P1-02: tests cover post-terminal mutation and identity/provenance fields, but **do not cover `startedAt` mutation during a terminal transition** (the residual blocker).
- P1-03: real repo/DB retry tests and same-key dedupe.
- P2-01: real DB direct and concurrent pointer/status tests.
- P2-02: real DB FK/NULL/cross-workspace/delete tests.
- P2-03: repo and trigger zero-page rejection plus multi-step transaction probe.
- P2-04: real deferred-trigger rollback test.
- Observability: real runtime DB test for success events; no activation-failure event test.

---

## 10. Remaining limitations and classification

| Limitation | Classification |
|---|---|
| Privileged `TRUNCATE` bypasses row triggers | Accepted privileged-maintenance limitation; not ordinary application DML. |
| Explicit `Document`/`Workspace` cascade deletes completed history | Accepted architectural limitation for T3-2. It is pre-existing lifecycle deletion, not a retention policy; D-26 retention remains deferred. Not silently reclassified as immutability. |
| `pg_trigger_depth() > 1` allows nested-trigger/cascade deletion bypass | Accepted privileged/DDL limitation; direct DML is blocked, lifecycle cascades are intentionally allowed. |
| Character offsets, bbox/table JSON validation deferred | Deferred T3-4/T3-8 responsibility; correctly documented. |
| Upgrade replay not a dedicated CI job | P3 test/ops coverage gap; migration safety was verified manually. |
| Activation-rejection failures not logged as events | P3 observability gap; success-path lifecycle events are logged. |
| Runtime observer has no production worker call site yet | Known T3-4 scope limitation; runtime boundary exists and is tested. |
| `error` content/length remains application-sanitized, direct SQL can write arbitrary text | Known P3 privileged-path limitation. |
| `startedAt` transition mutation | **P1 blocker — not a deferred limitation.** |

---

## 11. Exact blockers

### P1 — Residual `ExtractionRun.startedAt` provenance mutation during terminal transition

**Severity:** P1 — High (lifecycle/provenance immutability)
**Blocking:** **Yes**

**Files/triggers**

- `packages/db/prisma/migrations/20261205130000_t3_2_extraction_remediation/migration.sql:160-196`
  - status-transition branch accepts a simultaneous `startedAt` change;
  - `SUCCEEDED` target checks only `finishedAt`/`error`, not `startedAt`;
  - `FAILED` target checks only `finishedAt`, not preservation of a prior `startedAt`.
- Preflight at `migration.sql:54-68` does not require `startedAt IS NOT NULL` for `SUCCEEDED`.
- Claims affected:
  - `T3-2-REMEDIATION-REPORT.md:46` (“terminal SUCCEEDED/FAILED rows reject status/timestamp/error changes”) — true only after terminal, not during transition.
  - `T3-2-REMEDIATION-REPORT.md:106` (“terminal timestamp/error consistency”) — incomplete for `startedAt`.
  - `T3-2-REMEDIATION-REPORT.md:120` (“inconsistent lifecycle timestamps” preflight) — misses `SUCCEEDED.startedAt`.
  - `T3-2-REMEDIATION-REPORT.md:124` (“provenance/identity immutable”) — `startedAt` can be changed in the transition.

**Reproduction**

```sql
UPDATE "ExtractionRun"
SET "status" = 'SUCCEEDED',
    "startedAt" = NULL,
    "finishedAt" = now()
WHERE "id" = 'run-t2';
-- UPDATE 1
-- final: SUCCEEDED | startedAt IS NULL = true | finishedAt IS NOT NULL = true
```

Also:

```sql
UPDATE "ExtractionRun"
SET "status" = 'SUCCEEDED',
    "startedAt" = '2000-01-01',
    "finishedAt" = now()
WHERE "id" = 'run-t2';
-- UPDATE 1
```

And `RUNNING → FAILED` with `startedAt = NULL` also succeeded. A pre-remediation DB with a SUCCEEDED run with null `startedAt` passed the remediation migration.

**Why it matters**

A successful extraction can be finalized with null or forged start-time provenance. This weakens the audit trail, lifecycle chronology and the claim that terminal extraction provenance is immutable. The first audit’s P1-02 explicitly included mutable timestamps.

**Smallest corrective action (not implemented by this audit)**

Add to the run transition trigger:

- reject any `startedAt` change when `OLD.startedAt IS NOT NULL` (and reject setting it to NULL on a terminal transition);
- require `NEW.startedAt IS NOT NULL` for `SUCCEEDED`;
- preserve `startedAt` on `RUNNING → FAILED`;
- add preflight `SUCCEEDED.startedAt IS NOT NULL`;
- add regression tests for all four cases (`QUEUED`, `RUNNING`, `SUCCEEDED`, `FAILED`) and the success/failure transition variants.

T3-2 must not be accepted until this is corrected and re-audited.

---

## 12. Recommendation for the next step

1. Add the `startedAt` preservation/validation guard and preflight check described above.
2. Add the missing transition-timestamp regression tests.
3. Correct the remediation report’s preflight-record claim and its timestamp-consistency wording.
4. Optionally strengthen the rollback test to assert `extractor` as well as the pointer, and add activation-failure observability if desired.
5. Re-run the T3-2 PostgreSQL lifecycle suite, full DB-gated suites, fresh/upgrade migrations, status/drift, lint and build.
6. Re-audit the corrected transition before committing or pushing.

All other P1/P2 invariants were independently reproduced and pass. The only blocker is the residual `startedAt` provenance mutation.
