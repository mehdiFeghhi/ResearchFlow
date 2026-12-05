# T3-2 — Independent Implementation Audit Report

**Status:** **FAIL — BLOCKING ISSUES FOUND**
**Date:** 2026-12-05
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-2-extraction-persistence`
**HEAD:** `e57e61a60c4b43c482fa20095553d8c8db6cc5d9`
**Base:** `origin/main` at the same commit
**Audit type:** Read-only independent audit. No production code, schema, migration, CI, or documentation was modified. The only file added is this report.

---

## A. Executive verdict

# `FAIL — BLOCKING ISSUES FOUND`

The relational tenancy model, active-pointer design, state-machine transitions, migration safety, and activation-pointer transaction are substantially correct and were independently verified against a real disposable PostgreSQL database. The reported test counts, lint/build, Prisma validation/generation, fresh migration, upgrade rehearsal, and schema-drift checks are reproducible.

However, the implementation does **not** enforce the immutability guarantee it claims for completed extractions:

1. **P1 — Active/SUCCEEDED page and block snapshots can be extended or deleted after activation.** The database triggers only block `UPDATE`; they do not block `INSERT` or `DELETE`. The repository’s `createExtractedPage` / `createExtractionBlock` also accept a `SUCCEEDED` run. We proved both a normal repository insert and direct SQL inserts/deletes against an active run.
2. **P1 — SUCCEEDED/active `ExtractionRun` provenance remains mutable.** The run trigger freezes only `id` / `workspaceId` / `documentVersionId` and validates status transitions. It does not freeze `engine`, `engineVersion`, `configHash`, `error`, timestamps, `kind`, `backgroundTaskId`, or `idempotencyKey`. We proved a direct update changed an active run’s provenance.

Because the authoritative architecture states that `ExtractionRun` + `ExtractedPage` + `ExtractionBlock` are immutable (`PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §5.4, lines 419–420), these are blocking T3-2 immutability/lifecycle defects. The implementation report’s “immutable snapshots” / “write-once snapshot triggers” claims are therefore not fully true.

---

## B. Audit matrix

| Area | Verdict | Evidence | Findings |
|---|---|---|---|
| Data model | **PASS WITH FINDINGS** | Schema, composite FKs, unique/index review; real-DB insert/update probes | P2-01, P2-04, P3-01, P3-02, P3-03 |
| State machine | **FAIL** | Core transitions + DB trigger review; direct status/provenance probes; retry probe | **P1-02**, P2-02 |
| Transactional activation | **PASS WITH FINDINGS** | `SELECT … FOR UPDATE` review; concurrent activation test; forced post-update rollback probe | P2-03, P2-05 |
| Concurrency | **PASS WITH FINDINGS** | Two-activation test; activation-vs-failure probe; two-retry probe; lock-order inspection | **P1-01** (snapshot writes are not serialized with activation), P2-05 |
| Snapshot immutability | **FAIL** | UPDATE-only triggers; repository and SQL insert/delete probes | **P1-01**, **P1-02** |
| Tenant isolation | **PASS WITH FINDINGS** | Composite-FK review; cross-workspace negative tests; cross-task probe | P2-04 |
| Migration safety | **PASS WITH FINDINGS** | Full SQL review; fresh deploy; pre-T3-2 upgrade rehearsal; drift check | P3-05 |
| BackgroundTask / idempotency | **PASS WITH FINDINGS** | Queue reuse review; idempotency tests; cross-workspace task probe | P2-04, P3-01 |
| Observability | **PASS WITH FINDINGS** | Observer code/tests; event catalog; call-site search | P3-04 |
| CI / test quality | **PASS WITH FINDINGS** | Workflow diff; full standard and DB-gated runs; coverage inspection | P2-05, P3-05 |
| Roadmap / scope | **PASS** | Changed-file and terminology review; no forbidden subsystem | None |

---

## C. Detailed findings

### P1-01 — Active/SUCCEEDED page and block snapshots can be inserted, extended, or deleted after activation

**Severity:** P1 — High (immutability / lifecycle correctness)
**Blocking:** **Yes**

**Files / lines**

- `packages/db/prisma/migrations/20261205120000_t3_2_extraction_persistence/migration.sql:276-302` — `ExtractedPage` trigger is `BEFORE UPDATE` only; comment at 276–278 explicitly permits deletes.
- `packages/db/prisma/migrations/20261205120000_t3_2_extraction_persistence/migration.sql:304-330` — `ExtractionBlock` trigger is `BEFORE UPDATE` only.
- `packages/db/src/extraction.ts:707-731` — `createExtractedPage` checks only that the run exists; it does not check `status`.
- `packages/db/src/extraction.ts:753-788` — `createExtractionBlock` checks only that the page belongs to the run; it does not check run status.
- `packages/db/prisma/schema.prisma:1017-1085` — model comments label pages and blocks “immutable”.
- `packages/db/src/extraction.ts:396-443` — activation locks only `DocumentVersion` and `ExtractionRun`; it does not lock pages or blocks.

**Violated invariant / architecture decision**

`PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §5.4 (lines 419–420):

> “Yes. `ExtractionRun` + `ExtractedPage` + `ExtractionBlock` are immutable. Coexistence is required for citations and for rollback.”

The T3-2 implementation report also claims “immutable snapshots” and “write-once snapshot triggers” (`T3-2-IMPLEMENTATION-REPORT.md:6`, `:22`, `:208-212`).

**Concrete failure scenario**

1. A run reaches `SUCCEEDED` and is activated (`DocumentVersion.activeExtractionRunId` points to it).
2. A delayed/duplicate worker call or any caller invokes `createExtractedPage()` / `createExtractionBlock()` for that run. It succeeds because there is no status check.
3. Alternatively, direct SQL inserts page 2 or deletes page 1 / block 1 from the active run.
4. The active pointer still points to the `SUCCEEDED` run, but the extraction snapshot now has extra, missing, or empty data.
5. A concurrent activation and page insert/delete are not serialized: activation locks the version/run, not pages/blocks, so the two transactions can interleave and both commit.

This is not merely a superuser-only path: `createExtractedPage` is the repository API T3-4 is expected to use, and it accepts a `SUCCEEDED` run.

**Evidence (executed against disposable PostgreSQL)**

- Direct SQL on an active `SUCCEEDED` run:
  - `INSERT INTO "ExtractedPage" ...` → `INSERT 0 1`.
  - `INSERT INTO "ExtractionBlock" ...` → `INSERT 0 1`.
  - `DELETE FROM "ExtractionBlock" ...` → `DELETE 1`.
  - `DELETE FROM "ExtractedPage" ...` → `DELETE 1`; afterward the active run had `0` pages and `0` blocks while the pointer still referenced it.
- Repository path:
  - `createExtractedPage(prisma, { workspaceId:'ws-audit', extractionRunId:'run-audit', pageNumber:3, ... })` returned a new page even though `run-audit.status = 'SUCCEEDED'`.
- The only tested mutation protection is `UPDATE` (`extraction-persistence.db.test.ts:367-412`); no test covers insert/delete after success.

**Smallest corrective action**

Add `BEFORE INSERT`, `BEFORE UPDATE`, and `BEFORE DELETE` guards on `ExtractedPage` and `ExtractionBlock` that inspect the parent `ExtractionRun.status`:

- permit writes only while the run is `RUNNING` (or while an explicit retry-cleanup transaction is authorized);
- reject all snapshot inserts/updates/deletes for `SUCCEEDED` runs, and reject deletes for any run referenced by an active pointer or a future citation dependency;
- mirror the status check in `createExtractedPage` / `createExtractionBlock` so the repository cannot bypass the invariant;
- make activation lock/validate the snapshot boundary (or rely on the status trigger plus a serializable transaction) so activation cannot commit against a concurrently mutated snapshot.

---

### P1-02 — SUCCEEDED/active `ExtractionRun` provenance and terminal metadata remain mutable

**Severity:** P1 — High (provenance / immutability correctness)
**Blocking:** **Yes**

**Files / lines**

- `packages/db/prisma/migrations/20261205120000_t3_2_extraction_persistence/migration.sql:184-212` — the run trigger checks only `id`, `workspaceId`, `documentVersionId` and status transitions. It does not freeze `engine`, `engineVersion`, `configHash`, `error`, `startedAt`, `finishedAt`, `kind`, `backgroundTaskId`, or `idempotencyKey`.
- `packages/db/prisma/schema.prisma:980-1014` — these provenance fields are ordinary nullable columns.

**Violated invariant / architecture decision**

`PHASE-3-ARCHITECTURE-DECISION-REPORT.md` §5.4 (lines 419–420) requires `ExtractionRun` to be immutable. `§5.4.8` (line 427) makes engine/version/config provenance the basis for citation and rollback identity.

The implementation report narrows this to “immutable `ExtractionRun` identity” (`T3-2-IMPLEMENTATION-REPORT.md:208`), but the authoritative architecture says the run itself is immutable.

**Concrete failure scenario**

After a run is `SUCCEEDED` and active, any direct update can silently change how the extraction is attributed:

```sql
UPDATE "ExtractionRun"
SET "engine" = 'evil-engine',
    "configHash" = 'tampered',
    "error" = 'injected'
WHERE "id" = 'run-audit';
```

The update succeeds (`UPDATE 1`), so citations/audit records that rely on the run’s provenance no longer describe the result that was produced.

**Evidence (executed against disposable PostgreSQL)**

- The active `SUCCEEDED` run was updated successfully; a follow-up read returned
  `SUCCEEDED | evil-engine | tampered | injected`.
- The test suite has no provenance-mutation test.

**Smallest corrective action**

Add a run immutability trigger that rejects updates to all non-retry provenance fields after `SUCCEEDED` (and define exactly which fields may change during an allowed `FAILED → RUNNING` retry). Alternatively, make the run row append-only and create a new run for each attempt. Add a negative test.

---

### P2-01 — `currentVersionId` can outlive the target version’s `READY` status

**Severity:** P2 — Medium (integrity gap; no current production status-transition path)
**Blocking:** No

**Files / lines**

- `packages/db/prisma/migrations/20261205120000_t3_2_extraction_persistence/migration.sql:248-274` — the READY check exists only on `Document.currentVersionId` INSERT/UPDATE.
- There is no corresponding trigger on `DocumentVersion.status`.
- `T3-2-IMPLEMENTATION-REPORT.md:344` says T3-2 “only enforces that `currentVersionId` cannot point at a non-READY version.”

**Concrete failure scenario**

1. Set a `Document.currentVersionId` to a `READY` version (allowed).
2. Update that `DocumentVersion.status` to `FAILED` (allowed; no trigger).
3. The Document still points at a `FAILED` version, violating the claimed current-version → READY invariant.

**Evidence**

Executed in disposable PostgreSQL:

```text
UPDATE DocumentVersion SET status='FAILED' WHERE id='dv-audit';  -> UPDATE 1
Document.currentVersionId                                         -> dv-audit
DocumentVersion.status                                            -> FAILED
```

**Smallest corrective action**

Add a `BEFORE UPDATE OF status ON "DocumentVersion"` guard that rejects leaving `READY` while the version is the `Document.currentVersionId`, or clear the pointer in the same transaction. Add a regression test.

---

### P2-02 — `FAILED → RUNNING` retry cannot safely replace partial immutable pages/blocks; failure history is cleared

**Severity:** P2 — Medium (lifecycle ambiguity; will block T3-4 if the same run is reused after partial writes)
**Blocking:** No for this task alone, but it must be resolved before T3-4 extraction implementation.

**Files / lines**

- `packages/core/src/extraction-lifecycle.ts:23-28` — explicitly allows `FAILED → RUNNING`.
- `packages/db/src/extraction.ts:281-287` — retry clears `startedAt`, `finishedAt` and `error`.
- `packages/db/prisma/migrations/20261205120000_t3_2_extraction_persistence/migration.sql:98-99` — unique `(workspaceId, extractionRunId, pageNumber)`.
- `packages/db/prisma/migrations/20261205120000_t3_2_extraction_persistence/migration.sql:276-302` — page updates are blocked.

**Concrete failure scenario**

A worker writes page 1, then fails. The state machine allows the same run to return to `RUNNING`, but:

- re-inserting page 1 hits the unique page-number constraint;
- updating the existing page text hits the immutability trigger;
- only raw SQL delete-then-reinsert works, and no repository cleanup helper exists;
- `startExtractionRun` clears the previous `error`/`finishedAt`, so the failed attempt’s diagnostic is not preserved in the run row.

**Evidence**

- Re-inserting page 1 after retry: `duplicate key value violates unique constraint "ExtractedPage_workspaceId_extractionRunId_pageNumber_key"`.
- Updating the partial page: `ExtractedPage text, geometry and identity are immutable`.
- `DELETE` + re-`INSERT` succeeded, but that is an undocumented raw-SQL path.
- The run row after retry: `RUNNING`, `error = NULL`, `finishedAt = NULL`.

**Smallest corrective action**

Reconcile the retry contract with the architecture:

- either create a new `ExtractionRun` for each domain attempt (the architecture’s `DocumentVersion` section says “retryable: new `ExtractionRun`” at `PHASE-3-ARCHITECTURE-DECISION-REPORT.md:389`), keeping the failed run immutable; or
- add an explicit transactional retry-cleanup step that deletes partial pages/blocks before `RUNNING` and preserves failure history in a separate field/table.

Add tests for partial-write retry.

---

### P2-03 — Activation permits an empty/incomplete `SUCCEEDED` run

**Severity:** P2 — Medium (completeness gap; scope boundary with T3-4)
**Blocking:** No

**Files / lines**

- `packages/db/src/extraction.ts:306-335` — `succeedExtractionRun` has no page/block completeness check.
- `packages/db/src/extraction.ts:391-478` — `activateExtractionRun` checks only run status, Workspace and version.
- `packages/db/tests/extraction-persistence.db.test.ts:138-154` — the test helper creates a successful run with **zero** pages, then tests activate it.

**Concrete failure scenario**

A caller marks a `RUNNING` run `SUCCEEDED` before any page is persisted, then activates it. The active pointer references an extraction with no pages/blocks. The pointer is technically valid (`SUCCEEDED`) but the result is not a complete extraction.

**Smallest corrective action**

Require at least one persisted `ExtractedPage` (and, if applicable, one block) before allowing `SUCCEEDED`/activation, or explicitly define that completeness is verified by T3-4 and add a guard/contract test there. Add a negative test for an empty run.

---

### P2-04 — `backgroundTaskId` is not database-scoped to the same Workspace

**Severity:** P2 — Medium (tenant-isolation defense-in-depth; correlation field only)
**Blocking:** No

**Files / lines**

- `packages/db/prisma/schema.prisma:987-988` — `backgroundTaskId String?` with no FK.
- `packages/db/prisma/migrations/20261205120000_t3_2_extraction_persistence/migration.sql:21`, `:78` — column and non-unique index only.
- `packages/db/src/extraction.ts:176-184` — application-level same-Workspace check only.

**Concrete failure scenario**

With direct SQL/Prisma, a run in Workspace A can reference a `BackgroundTask` in Workspace B:

```sql
INSERT INTO "ExtractionRun"
  ("id","workspaceId","documentVersionId","backgroundTaskId","status",...)
VALUES ('run-cross-task','ws-audit','dv-audit','task-other','QUEUED',...);
```

This succeeded in the audit database. The repository path rejects it, but the database does not. A future worker resolving the task without a Workspace filter could cross the tenant boundary.

**Smallest corrective action**

Add `@@unique([workspaceId, id])` to `BackgroundTask` and a composite FK `(workspaceId, backgroundTaskId) → BackgroundTask(workspaceId, id)` on `ExtractionRun` (or an equivalent trigger), with a deliberate delete action. Add a negative DB test.

---

### P2-05 — Tests do not cover the failing immutability/concurrency paths, and the “rollback” test does not exercise post-update rollback

**Severity:** P2 — Medium (test quality / false confidence)
**Blocking:** No by itself, but the passing suite is insufficient to prove the blocking claims.

**Files / lines**

- `packages/db/tests/extraction-persistence.db.test.ts:946-979` — the test named “rolls back a rejected activation” activates a `RUNNING` run. Activation rejects at `extraction.ts:426-430`, before the pointer update at `432-443`; the test therefore does not exercise rollback after a pointer update.
- `packages/db/tests/extraction-persistence.db.test.ts:367-412` — only `UPDATE` mutations are tested; no insert/delete after `SUCCEEDED`.
- `packages/db/tests/extraction-persistence.db.test.ts:912-944` — concurrency test covers two activations only; no activation vs failure, activation vs page mutation, or two retries.
- `packages/db/tests/extraction-persistence-migration.test.ts:64-72` — static guards check trigger message strings only; they do not assert insert/delete trigger coverage.
- No test covers current-version status downgrade, cross-workspace `backgroundTaskId`, or retry after partial pages.

**Evidence**

- The full suite is green (see §D), but the SQL/repository probes above fail the untested paths.
- I independently verified the activation transaction’s rollback behavior with a temporary `DEFERRABLE INITIALLY DEFERRED` constraint trigger: the forced commit failure left `activeExtractionRunId = NULL`. The production code is likely correct for that path; the test does not prove it.

**Smallest corrective action**

Add tests for: page/block insert/update/delete after success; run provenance mutation after success; activation vs failure; two concurrent retries; current-version downgrade; cross-workspace `backgroundTaskId`; empty activation; retry after partial writes. Add a real post-pointer-update rollback test (temporary deferred trigger or controlled failure).

---

### P3-01 — Idempotency is optional, not the domain guarantee described in the architecture

**Severity:** P3 — Low/Medium (reliability ambiguity)
**Blocking:** No

**Files / lines**

- `packages/db/src/extraction.ts:150-159` — `idempotencyKey?: string`.
- `packages/db/prisma/schema.prisma:989-990`, `:1011` — nullable key, unique only per Workspace.
- `docs/architecture/DOCUMENT_INTELLIGENCE.md:102` — “The domain `ExtractionRun` insert is idempotent via its domain unique key.”

**Concrete scenario**

Two concurrent `createExtractionRun` calls for the same version without an idempotency key create two `QUEUED` runs; two calls with the same `backgroundTaskId` but no key also create two runs. Multiple attempts may be legitimate, but there is no mandatory dedupe contract and no unique `(workspaceId, backgroundTaskId)` constraint.

**Smallest corrective action**

Make the idempotency key mandatory for queue-driven creates or derive a deterministic default (e.g. Workspace + version + kind + config/task identity); document whether multiple runs per task are allowed. Add a concurrency test.

---

### P3-02 — Run metadata consistency and error bounding are application-only

**Severity:** P3 — Low
**Blocking:** No

**Files / lines**

- `packages/db/prisma/migrations/20261205120000_t3_2_extraction_persistence/migration.sql:184-212` — no checks for `startedAt`/`finishedAt`/`error` consistency or error length.
- `packages/core/src/extraction-lifecycle.ts:88-106` — sanitizer is application-level; direct SQL can write arbitrary `error` content, including secrets or extracted text.
- `packages/db/prisma/schema.prisma:984-996` — `kind` is free text; `error` is unbounded.

**Concrete scenario**

Direct SQL can set `status='SUCCEEDED', finishedAt=NULL, error='Bearer secret'`, or write a document excerpt into `error`. The repository sanitizes normal paths, but the database does not.

**Smallest corrective action**

Add a `CHECK (length(error) <= 500)` and, if feasible, consistency checks/triggers for terminal timestamps. Document that the sanitizer is a caller contract, not a DB guarantee.

---

### P3-03 — Page/block validation is incomplete relative to the documented coordinate contract

**Severity:** P3 — Low/Medium (future citation correctness; T3-4/T3-8 contract)
**Blocking:** No

**Files / lines**

- `packages/db/prisma/migrations/20261205120000_t3_2_extraction_persistence/migration.sql:148-159` — offsets only check non-negative/order; no upper bound against page text length.
- `packages/db/src/extraction.ts:707-731`, `:753-788` — no validation that `textSha256` matches `text`, that `charEnd` fits the page text, or that `bbox`/`tableMeta` has the expected shape.
- Audit probe: a block with `charStart=0`, `charEnd=999999` was accepted on a page whose text length was `9`.

**Smallest corrective action**

Validate offsets against the pinned page text and define/validate `bbox`/`tableMeta` JSON shape in T3-4 or the repository. Consider a database trigger for `charEnd <= char_length(page.text)` if page text is treated as canonical at write time.

---

### P3-04 — Observability adapter has no production call site yet

**Severity:** P3 — Low
**Blocking:** No

**Files / lines**

- `apps/web/lib/documents/extraction-observer.ts:39-77` — adapter exists.
- A repository-wide search found no production import/call of `createExtractionLifecycleObserver` or the extraction repository outside tests. T3-2 has no route/worker, so this is expected, but no lifecycle event is emitted by any running production path today.

**Smallest corrective action**

Wire the observer when T3-4 adds the worker/handler, or provide a default observer in the service boundary. Add an integration test that invokes a repository lifecycle operation through the adapter.

---

### P3-05 — T3-2 upgrade rehearsal is manual, not automated in CI

**Severity:** P3 — Low
**Blocking:** No

**Files / lines**

- `.github/workflows/ci.yml:126-147` — applies all migrations to fresh DBs and checks drift, but does not run a pre-T3-2 upgrade rehearsal.
- `docs/architecture/T3-2-IMPLEMENTATION-REPORT.md:215-219` reports an upgrade rehearsal.
- I independently reproduced it successfully (`1|1|1|0|t|t`), so the migration is safe; the gap is regression automation.

**Smallest corrective action**

Add a CI upgrade-rehearsal test that applies the full pre-T3-2 chain, seeds legacy `Document`/`DocumentVersion`/`PaperFile`, applies the T3-2 migration, and asserts preservation/NULL pointers.

---

### P3-06 — Documentation overstates immutability and the rollback test

**Severity:** P3 — Low (documentation accuracy)
**Blocking:** No

**Files / lines**

- `docs/architecture/T3-2-IMPLEMENTATION-REPORT.md:6`, `:22`, `:208-212` — “immutable snapshots” / “write-once snapshot triggers” / “only updates are blocked”.
- `docs/architecture/T3-2-IMPLEMENTATION-REPORT.md:25`, `:251`, `:391` — claims rollback tests.
- `docs/architecture/T3-2-IMPLEMENTATION-REPORT.md:387` — “Historical runs/pages/blocks are retained”.
- The report acknowledges deletes at `:212` and `:352`, but does not state that inserts after success are allowed or that run provenance can be changed.

**Smallest corrective action**

After fixing P1-01/P1-02, update the report to distinguish field-level write-once protection from row-level lifecycle immutability. Rename or strengthen the rollback test claim.

---

## D. Test evidence

All audit tests used isolated disposable PostgreSQL databases. No development or production database was used.

**Environment**

- Local PostgreSQL 16.14 (`/tmp:5432`), user `mehd`.
- Fresh audit DBs created for this audit:
  - probe DB: `paper_viewer_t3_2_audit_20261205214517_test`
  - standard DB-gated app/suite/upgrade DBs: `paper_viewer_audit_app_20261205214718_test`, `paper_viewer_audit_suite_20261205214718_test`, `paper_viewer_p3t01_upgrade_audit_20261205214718_test`
  - upgrade-preservation DB: `paper_viewer_audit_upgrade_preserve_20261205215908_test`
- Temporary audit artifacts were kept under `/tmp/opencode`; no repository source file was changed.

### D.1 Lint, standard tests, build, Prisma

| Check | Command | Actual result |
|---|---|---|
| Lint | `pnpm -r lint` | **Passed** (core, storage, db, web) |
| Core tests | part of `pnpm -r test` | **125 passed**, 0 skipped (15 files) |
| Storage tests | part of `pnpm -r test` | **2 passed**, 0 skipped (2 files) |
| DB standard | part of `pnpm -r test` | **71 passed, 140 skipped** (13 passed / 11 skipped files) |
| Web standard | part of `pnpm -r test` | **1131 passed, 230 skipped** (136 passed / 27 skipped files) |
| Standard total | — | **1329 passed, 370 skipped** |
| Prisma validate | `prisma validate --schema prisma/schema.prisma` | **Valid** |
| Prisma generate | `prisma generate --schema prisma/schema.prisma` | **Exit 0** |
| Migration status | `prisma migrate status` on fresh suite DB | **56 migrations; database schema up to date** |
| Schema drift | `prisma migrate diff --from-url <suite> --to-schema-datamodel prisma/schema.prisma --exit-code` | **No difference detected** |
| Production build | `pnpm --filter @paper-viewer/web build` | **Exit 0** |

### D.2 DB-gated suites

| Suite | Command | Actual result |
|---|---|---|
| T3-2 targeted | `T3_2_TEST_DATABASE_URL=<suite> pnpm --filter @paper-viewer/db test:extraction-db` | **21 passed, 0 skipped** |
| All `packages/db` DB tests | `pnpm --filter @paper-viewer/db exec vitest run --maxWorkers=1 --no-file-parallelism` with CI-equivalent `*_TEST_DATABASE_URL` vars | **211 passed, 0 skipped** (24 files) |
| All `apps/web` DB-gated tests | `pnpm --filter @paper-viewer/web exec vitest run --maxWorkers=1 --no-file-parallelism` with the same vars | **1361 passed, 0 skipped** (163 files) |

The reported baseline counts are therefore reproducible. Skipped tests in the standard DB/web runs are the DB-gated suites; they all ran in the gated runs above with zero skips.

### D.3 Fresh-install and upgrade rehearsal

- Fresh DB: all **56** migrations applied; `prisma migrate status` reports `Database schema is up to date`; drift check returns `No difference detected`.
- Pre-T3-2 upgrade DB: full pre-T3-2 migration chain + legacy `Document`/`DocumentVersion`/`PaperFile` rows, then T3-2 migration.
- Result: `Document=1, DocumentVersion=1, PaperFile=1, ExtractionRun=0, currentVersionId IS NULL = true, activeExtractionRunId IS NULL = true` → `1|1|1|0|t|t`.
- No historical run was auto-activated.

### D.4 Independent database probes (critical findings)

These probes were run against the isolated `paper_viewer_t3_2_audit_..._test` database after seeding a `SUCCEEDED` active run, page and block.

| Probe | Actual result | Assessment |
|---|---|---|
| `UPDATE ExtractionRun SET engine/configHash/error` after `SUCCEEDED` | `UPDATE 1`; values changed | **P1-02 violation** |
| `UPDATE DocumentVersion SET status='FAILED'` while `currentVersionId` points to it | `UPDATE 1`; pointer still points at `FAILED` version | **P2-01 violation** |
| Delete the active `ExtractionRun` | Rejected by `DocumentVersion_..._fkey` | Correct |
| Delete a block from the active `SUCCEEDED` run | `DELETE 1` | **P1-01 violation** |
| Delete a page from the active `SUCCEEDED` run | `DELETE 1`; active run then had 0 pages/0 blocks | **P1-01 violation** |
| Insert a page/block into the active `SUCCEEDED` run | `INSERT 0 1` | **P1-01 violation** |
| Call repository `createExtractedPage` on a `SUCCEEDED` run | Returned a new page (`status SUCCEEDED`) | **P1-01 violation (normal API path)** |
| Link a run in `ws-audit` to `task-other` in `ws-other` | `INSERT 0 1` | **P2-04 violation** |
| Retry a failed run with a partial page: re-insert page 1 | Unique violation | Retry design conflict (P2-02) |
| Retry a failed run: update partial page text | Immutability trigger error | Retry design conflict (P2-02) |
| Retry a failed run: delete page then re-insert | `DELETE 1`, `INSERT 0 1` | Only undocumented raw SQL path works |
| Two concurrent `startExtractionRun` retries | One `EXTRACTION_CONFLICT`, one `RUNNING`; final state `RUNNING` | Safe, but requires conflict handling; failure history cleared |
| `activateExtractionRun` vs `failExtractionRun` concurrently on `RUNNING` | Activation rejected (`ExtractionStateError`), failure succeeded; final `FAILED`, pointer `NULL` | Safe |
| Force commit failure after pointer update with a temporary deferred constraint trigger | Activation rejected; `activeExtractionRunId` remained `NULL` | Transaction rollback is correct; existing test does not prove it |
| Insert block with `charEnd=999999` on a 9-character page | `INSERT 0 1` | P3-03 validation gap |

---

## E. Claims verification

| Claim (T3-2 implementation report or architecture) | Verdict | Basis |
|---|---|---|
| `ExtractionRun`, `ExtractedPage`, `ExtractionBlock` are Workspace-owned with composite tenant FKs | **Verified** | Schema/migration review + DB tests |
| `Document.currentVersionId` and `DocumentVersion.activeExtractionRunId` are explicit pointers | **Verified** | Schema/migration/code; prompt’s `Document.activeExtractionRunId` is not the authoritative location; implementation correctly follows `PHASE-3`/`DATA_MODEL` |
| No active extraction selected by `MAX(createdAt)` / latest insert | **Verified** | `getActiveExtractionRun`/`getActiveExtractionForDocument`; `listExtractionRuns` ordering is history-only |
| New run starts `QUEUED` | **Verified** | Core state machine + DB initial-state trigger + test |
| RUNNING and FAILED runs cannot activate | **Verified** | Core predicate, DB activation trigger, tests, direct probe |
| SUCCEEDED is terminal and does not imply active | **Verified** | Status trigger + tests |
| Previous active run remains while a replacement runs/fails | **Verified** | Tests and pointer behavior |
| Activation is atomic and concurrent activations serialize | **Verified** | `SELECT … FOR UPDATE` review; two-activation test; concurrent probe |
| Activation rolls back on failure | **Verified for the transaction implementation** | Temporary deferred-trigger probe left pointer `NULL`; however, the named test only covers pre-update rejection (P2-05) |
| Historical runs/pages/blocks are retained | **Partially rejected** | App activation does not delete, but direct/repository insert and direct delete can alter/empty an active SUCCEEDED snapshot (P1-01) |
| “Immutable snapshots” / “write-once snapshot triggers” | **Rejected** | UPDATE-only triggers; inserts/deletes allowed; run provenance mutable (P1-01, P1-02) |
| `ExtractionRun` is immutable | **Rejected** | Engine/configHash/error/etc. mutable after SUCCEEDED (P1-02) |
| Current version must reference a READY version | **Partially verified** | Enforced on pointer update; not maintained if the version status later changes (P2-01) |
| Activation requires complete persisted extraction data | **Rejected** | Empty `SUCCEEDED` runs can activate; tests do it (P2-03) |
| Tenant isolation for document/run/page/block/pointers | **Verified** | Composite FKs + negative DB tests |
| `backgroundTaskId` is same-Workspace | **Partially verified** | Repository checks at create; DB allows cross-Workspace values (P2-04) |
| Domain idempotency via unique key | **Partially verified** | Works when `idempotencyKey` supplied; key is optional and no mandatory dedupe (P3-01) |
| `BackgroundTask` remains the only queue | **Verified** | No `ExtractionJob`, worker, scheduler, or new task infrastructure |
| Migration is additive and preserves existing data | **Verified** | SQL review; fresh deploy; upgrade rehearsal |
| No unsafe automatic activation of historical rows | **Verified** | Upgrade rehearsal: pointers `NULL` |
| No vector/Qdrant/chunking/embedding/RAG scope creep | **Verified** | Changed-file scan; no forbidden subsystem |
| Canonical logging with safe identifiers and no payloads | **Verified for the adapter/tests** | Observer test; no extracted text/error payload logged. No production call site yet (P3-04) |
| Exact reported test counts | **Verified** | Standard and DB-gated runs reproduced the counts |
| Lint / validate / generate / build | **Verified** | Commands above |
| Fresh migration / status / drift | **Verified** | Commands above |
| Upgrade rehearsal | **Verified manually** | `1|1|1|0|t|t`; not automated in CI (P3-05) |
| “Rollback tests added” | **Rejected as stated** | Existing test rejects before pointer update; actual rollback independently verified with a temporary deferred trigger (P2-05) |

---

## F. Acceptance decision

# NOT ACCEPTED

T3-2 is not accepted until the P1 defects are corrected and re-audited.

### Mandatory corrections before acceptance

1. **Enforce row-level immutability of completed extraction snapshots.**
   - Add `INSERT`/`UPDATE`/`DELETE` guards for `ExtractedPage` and `ExtractionBlock` based on parent run status.
   - Reject writes/deletes for `SUCCEEDED` runs; permit them only during `RUNNING` or an explicit retry-cleanup transaction.
   - Add the same status guard to `createExtractedPage` / `createExtractionBlock`.
   - Ensure activation cannot commit against a concurrently mutated snapshot.

2. **Freeze `ExtractionRun` provenance after `SUCCEEDED`.**
   - Reject updates to `engine`, `engineVersion`, `configHash`, `error`, timestamps, `kind`, `backgroundTaskId` and `idempotencyKey` after success, except for a defined retry contract.
   - Or make each domain attempt a separate immutable run.

3. **Resolve the retry contract.**
   - Either create a new `ExtractionRun` per attempt (matching `PHASE-3` line 389) or add a documented transactional cleanup of partial pages/blocks before `FAILED → RUNNING`.
   - Preserve historical failure information.
   - Reconcile the state-machine diagram with “new `ExtractionRun`” wording in the architecture.

4. **Protect the current-version READY invariant.**
   - Add a `DocumentVersion` status guard or transactional pointer clear when a current version leaves `READY`.

5. **Enforce the BackgroundTask correlation at the database boundary.**
   - Add a composite FK/trigger so `ExtractionRun.backgroundTaskId` cannot reference another Workspace’s task.

6. **Add regression tests for all corrected invariants**, including:
   - insert/update/delete after `SUCCEEDED`;
   - run provenance mutation after `SUCCEEDED`;
   - activation vs page/block mutation;
   - activation vs failure;
   - two concurrent retries;
   - post-pointer-update rollback;
   - current-version status downgrade;
   - cross-Workspace `backgroundTaskId`;
   - empty/incomplete activation.

7. **Update the T3-2 implementation report** to distinguish field-level write-once behavior from row-level lifecycle immutability, and to correct the rollback-test claim.

The P2/P3 findings do not independently block T3-2 if the P1 fixes are made, but the P2-02 retry contract must be resolved before T3-4.

---

## G. Git state

| Check | Result |
|---|---|
| Branch | `feat/t3-2-extraction-persistence` |
| HEAD | `e57e61a60c4b43c482fa20095553d8c8db6cc5d9` |
| Base | `origin/main` at `e57e61a60c4b43c482fa20095553d8c8db6cc5d9` |
| Working tree | Contains the pre-existing uncommitted T3-2 implementation changes and untracked T3-2 files |
| Audit report | New untracked file: `docs/architecture/T3-2-INDEPENDENT-AUDIT-REPORT.md` |
| Source/schema/migration/CI/docs changed by this audit | **None** |
| Commit | **Not created** |
| Push | **Not performed** |
| Merge/rebase/reset/clean/stash/checkout/switch | **Not executed** |

The audit did not modify the T3-2 implementation or any existing documentation. The only repository addition is this report.
