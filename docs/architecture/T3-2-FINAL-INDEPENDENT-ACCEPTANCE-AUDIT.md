# T3-2 Final Independent Acceptance Audit

**Verdict:** **PASS WITH NON-BLOCKING FINDINGS**
**Date:** 2026-12-06
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Audit type:** read-only independent acceptance audit. No source, schema, migration, test, CI, or existing documentation was modified. The only file added is this report.

---

## 1. Executive verdict

T3-2 is **ready for acceptance and a separate commit/push operation**, subject only to the non-blocking findings in §11.

All previously blocking P1/P2 invariants were independently reproduced against real, disposable PostgreSQL databases:

- page/block snapshot INSERT/UPDATE/DELETE immutability, including both concurrency orders;
- run identity/provenance and terminal immutability;
- new-run retry semantics with unchanged failed history and active pointer;
- current `DocumentVersion` READY integrity in both directions and under concurrency;
- database-enforced BackgroundTask tenant integrity;
- successful-run page completeness;
- activation rollback after the pointer update, including `extractor`;
- `startedAt` write-once semantics and migration preflight for every required invalid state.

No P0, P1, or P2 issue remains. The remaining findings are P3 test/observability/operational gaps and accepted architectural limitations.

---

## 2. Git baseline

| Item | Value |
|---|---|
| Branch | `feat/t3-2-extraction-persistence` |
| HEAD | `e57e61a60c4b43c482fa20095553d8c8db6cc5d9` |
| `origin/main` | `e57e61a60c4b43c482fa20095553d8c8db6cc5d9` |
| Merge-base | `e57e61a60c4b43c482fa20095553d8c8db6cc5d9` |
| Working tree | Pre-existing T3-2 implementation/remediation changes; no staged files |
| T3-2 migrations | `20261205120000_t3_2_extraction_persistence`, `20261205130000_t3_2_extraction_remediation`, `20261205140000_t3_2_started_at_integrity` |
| Previous reports | preserved unchanged |

No unexpected branch/base discrepancy was found.

---

## 3. Scope and methodology

- Inspected all three T3-2 migrations, the Prisma schema, repository/service code, triggers, tests, observability boundary, and prior reports.
- Ran direct SQL experiments against isolated disposable PostgreSQL databases.
- Ran true pre-new-migration upgrades for valid and five invalid historical-data variants.
- Ran two-transaction concurrency experiments with independent `psql` sessions.
- Ran the complete standard and DB-gated test suites, lint, Prisma validation/generation, migration status, schema drift, and production build.
- Did not infer behavior solely from source code where a direct database experiment was practical.

---

## 4. `startedAt` verification matrix

Migration inspected: `packages/db/prisma/migrations/20261205140000_t3_2_started_at_integrity/migration.sql`.

Trigger: `t3_2_enforce_extraction_run_transition`, lines 92–191. Preflight: lines 15–77.

| Invariant | Direct SQL result |
|---|---|
| `QUEUED → RUNNING` initializes `startedAt` | **PASS** — `UPDATE 1` |
| `QUEUED → RUNNING` cannot overwrite a pre-existing timestamp | **REJECTED** — “must initialize startedAt exactly once” |
| `QUEUED → FAILED` with `startedAt = NULL` | **PASS** |
| `QUEUED → FAILED` with forged start | **REJECTED** — “pre-execution failure and must keep startedAt NULL” |
| `RUNNING → SUCCEEDED` preserves exact start | **PASS** |
| `RUNNING → SUCCEEDED` with `startedAt = NULL` | **REJECTED** — write-once |
| `RUNNING → SUCCEEDED` with replacement timestamp | **REJECTED** — write-once |
| `RUNNING → FAILED` preserves exact start | **PASS** |
| `RUNNING → FAILED` with `startedAt = NULL` | **REJECTED** — write-once |
| `RUNNING → FAILED` with replacement timestamp | **REJECTED** — write-once |
| Terminal `SUCCEEDED` start mutation | **REJECTED** — terminal immutable |
| Terminal `FAILED` start mutation | **REJECTED** — terminal immutable |
| `SUCCEEDED` requires non-NULL start | Enforced; preflight rejects historical NULL |
| Terminal `finishedAt` required | Enforced by target-state checks |
| `finishedAt < startedAt` | **REJECTED** — trigger check |
| Identical `startedAt` on a legitimate transition | Allowed |
| `QUEUED`/`RUNNING` metadata consistency | Enforced by preflight and trigger |

The final guard also requires `OLD.startedAt IS NOT NULL` for `RUNNING → SUCCEEDED/FAILED`, so an invalid legacy RUNNING row cannot initialize a start timestamp during a terminal transition.

---

## 5. Migration preflight results

Fresh, isolated pre-final-schema databases were created with the two prior T3-2 migrations, seeded, and upgraded with the final migration.

| Historical data case | Migration result | Row after failure |
|---|---|---|
| Valid QUEUED/RUNNING/SUCCEEDED/FAILED records | **PASSED** (exit 0) | 5 runs preserved; valid timestamps intact |
| `SUCCEEDED` with NULL `startedAt` | **ABORTED** — explicit message | `SUCCEEDED`, start NULL, finish set; unchanged |
| `QUEUED` with operational metadata | **ABORTED** | `QUEUED`, start non-NULL; unchanged |
| `RUNNING` with NULL start | **ABORTED** | `RUNNING`, start NULL; unchanged |
| `SUCCEEDED` with NULL `finishedAt` | **ABORTED** | `SUCCEEDED`, finish NULL; unchanged |
| `finishedAt < startedAt` | **ABORTED** | timestamps unchanged |

Additional verification:

- No timestamp was backfilled or rewritten.
- On failure, the corrected transition function was **not installed** (`pg_get_functiondef` does not contain `startedAt is write-once`), proving transaction rollback.
- Prisma records the failed migration in `_prisma_migrations` with `finished_at = NULL` and logs. `prisma migrate status` exits non-zero and instructs `prisma migrate resolve --rolled-back` before retry. This behavior is accurately documented in the remediation reports.
- A true pre-T3-2 baseline upgrade (only migrations before T3-2) preserved `Document=1`, `DocumentVersion=1`, `PaperFile=1`, created no extraction runs, left pointers NULL, and applied all **58** migrations.

---

## 6. Previously corrected P1/P2 verification

| Area | Verdict | Independent evidence |
|---|---|---|
| **P1-01** page/block immutability | **PASS** | Direct SQL INSERT/UPDATE/DELETE after SUCCEEDED rejected; after FAILED rejected; while RUNNING allowed; both concurrency orders correct |
| **P1-02** run provenance/terminal immutability | **PASS** | identity, workspace, documentVersion, kind, engine, engineVersion, configHash, createdAt changes rejected; terminal status/start changes rejected |
| **P1-03** retry semantics | **PASS** | new retry run ID/status QUEUED; source FAILED/error unchanged; active pointer unchanged; same-key retry deduped; failed retry left active pointer unchanged |
| **P2-01** current-version integrity | **PASS** | PENDING assignment rejected; current READY downgrade rejected; non-current downgrade allowed; both concurrent orders ended valid |
| **P2-02** BackgroundTask tenant integrity | **PASS** | NULL allowed; same-Workspace link accepted; cross-Workspace insert rejected by FK; referenced task deletion rejected |
| **P2-03** success completeness | **PASS** | zero-page success rejected by trigger; run+start+page+success in one transaction succeeded |
| **P2-04** activation rollback | **PASS** | real deferred-trigger transaction; pointer stayed previous; `extractor` stayed original; new run remained SUCCEEDED |

### Concurrency results

**Snapshot immutability**

- Success first, late page insert: insert blocked, final `SUCCEEDED` with 1 page.
- Insert first, success waits: success waited, final `SUCCEEDED` with 2 pages.

**Current version**

- Pointer first, downgrade: downgrade rejected; pointer remained READY version.
- Downgrade first, pointer: pointer assignment rejected; version stayed FAILED.

**Activation rollback**

A deferred constraint trigger forced a commit failure after `activeExtractionRunId` and `extractor` were updated. A fresh transaction showed the previous pointer and previous extractor restored.

---

## 7. Observability verification

- `apps/web/lib/documents/extraction-runtime.ts:28-66` binds lifecycle writes to the canonical observer.
- `apps/web/lib/documents/extraction-observer.ts:17-77` maps CREATED/STARTED/SUCCEEDED/FAILED/ACTIVATED/VERSION_ACTIVATED to canonical events.
- The real-PostgreSQL runtime test at `apps/web/lib/documents/extraction-runtime.db.test.ts:105` verifies CREATED, STARTED, COMPLETED, ACTIVATED and DOCUMENT_VERSION_ACTIVATED, and asserts page text is absent.
- Logging emits identifiers/state/outcome, not document content or raw errors.
- `emit` is after the database operation and catches observer failures; logging cannot falsely commit/fail the transaction.
- Non-blocking gap: activation-rejection paths throw before the success-only emit, so rejected activation attempts are not emitted as events (P3).

---

## 8. Test quality assessment

`packages/db/tests/extraction-started-at.db.test.ts` (11 tests) is meaningful:

- forged tests use a different timestamp (`2000-01-01`);
- NULL tests clear an existing non-NULL value;
- terminal tests cover both SUCCEEDED and FAILED;
- pre-execution QUEUED → FAILED NULL is covered;
- migration preflight invokes real `psql` against real PostgreSQL and asserts the abort message and unchanged row.

Migration guards expanded to 17 static tests. Real PostgreSQL coverage remains in the lifecycle/migration suites.

Non-blocking test gaps:

- The automated preflight test runs against a full current schema with the transition trigger temporarily disabled, rather than a true pre-final-schema database. The acceptance audit independently performed the true pre-final upgrade for valid and all five invalid variants.
- The automated rollback test asserts pointer and next-run state but not `extractor`; the acceptance audit independently verified extractor rollback.
- No automated test directly covers `finishedAt < startedAt` at trigger level or a pre-existing QUEUED `startedAt` overwrite; both were independently verified by direct SQL.

---

## 9. Migration chain and schema consistency

| Check | Result |
|---|---|
| Migration directories | 58 |
| Fresh migration | **PASS** |
| Pre-T3-2 baseline upgrade | **PASS** |
| Pre-final T3-2 valid upgrade | **PASS** |
| Invalid preflight variants | **All aborted; no data/schema rewrite** |
| `prisma migrate status` | **58 migrations; up to date** |
| Schema drift | **No difference detected** |
| Triggers | All expected triggers installed and enabled (`tgenabled = O`) |
| Constraints/indexes | BackgroundTask composite unique, same-Workspace FK, page/block composite FKs present |

---

## 10. Regression results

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
| T3-2 observer/runtime | **5 passed** |
| Prisma validate | **PASS** |
| Prisma generate | **PASS** |
| Production build | **PASS** |
| BackgroundTask / workspace isolation | **Green** |

Relevant T3-2 coverage: **75 tests** (33 lifecycle + 11 startedAt + 17 migration guards + 9 core lifecycle + 4 observer + 1 runtime).

---

## 11. Remaining limitations and classification

| Limitation | Classification |
|---|---|
| Privileged `TRUNCATE` bypasses row triggers | **Accepted limitation** — privileged maintenance, not ordinary application DML. |
| Document/Workspace lifecycle cascade deletes completed history | **Accepted architectural limitation** — pre-existing lifecycle deletion; D-26 retention remains deferred. Not reclassified as immutability. |
| Nested-trigger/cascade depth bypass | **Non-blocking risk / accepted privileged-DDL limitation** — direct DML is blocked; lifecycle cascades are intentionally allowed. |
| Offset/bbox/table JSON validation | **Deferred responsibility** — T3-4/T3-8. |
| Upgrade replay not a dedicated CI job | **Non-blocking risk** — migration safety was independently rehearsed manually for valid/invalid cases. |
| Activation-rejection events not logged | **Non-blocking observability gap** — success/failure extraction events are covered; rejected activation has no separate event. |
| Failed migration requires Prisma `migrate resolve` | **Accepted Prisma behavior** — data/schema roll back; failed metadata row documented. |
| Automated preflight/rollback test gaps | **P3 test-robustness findings** — behavior independently verified by direct PostgreSQL experiments. |

No blocking integrity defect remains.

---

## 12. Final acceptance recommendation

**Accept T3-2** for a separate commit/push operation.

Suggested non-blocking follow-ups only:

1. Add a true pre-final-schema automated upgrade/preflight test if desired (manual audit already covers every variant).
2. Assert `extractor` rollback in the automated rollback test.
3. Add explicit trigger-level tests for `finishedAt < startedAt` and pre-existing QUEUED `startedAt` overwrite.
4. Consider activation-rejection observability events in a later observability pass.

No T3-3 or later work was started. No source, schema, migration, test, CI, or existing documentation file was modified by this audit.

---

## 13. Final Git safety check

At the end of this audit:

- **Branch:** `feat/t3-2-extraction-persistence`
- **HEAD:** `e57e61a60c4b43c482fa20095553d8c8db6cc5d9`
- **Base:** `origin/main` at the same commit
- **Commit:** not created
- **Push:** not performed
- **Merge/rebase/reset/clean/checkout/switch/stash:** not performed
- **Existing reports:** preserved unchanged
- **Only new file from this audit:** `docs/architecture/T3-2-FINAL-INDEPENDENT-ACCEPTANCE-AUDIT.md`
- **Source/schema/migration/test/CI/existing documentation modified by this audit:** none
- **Git history/remote state:** unchanged
