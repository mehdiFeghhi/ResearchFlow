# T3-6 F-01 / F-02 Independent Remediation Re-Audit

**Verdict:** `CONDITIONAL PASS`
**Date:** 2026-12-09
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**HEAD:** `ce7e81f5c754a0fd0f2e5264da269af8a8ecd0bc`
**Audit mode:** Strictly read-only. This re-audit changed no source, test, schema,
migration or configuration and produced no commit, push, stage or branch change.
The only file added is this report.
**Inputs:** `docs/architecture/T3-6-INDEPENDENT-ACCEPTANCE-AUDIT.md` and
`docs/architecture/T3-6-P2-REMEDIATION-IMPLEMENTATION-REPORT.md`.

---

## 1. Executive Verdict

Both original P2 findings are independently verified as resolved:

- **F-01 is resolved.** A usable current `READY` version is now authoritative.
  The status remains `READY` while a newer attempt is queued, processing, failed
  or no-text, and the newer attempt remains independently visible in
  `latestVersion`, `latestExtractionRun` and `latestTask`. The UI keeps the
  failure/no-text hints visible, keeps polling while the newer attempt is active
  and disables duplicate reprocess submission.
- **F-02's original defect is resolved.** A `PENDING` `DocumentVersion` that
  committed without an extraction task is now discovered and recovered. The
  original failure scenario was recreated and passed through the real backfill
  discovery/`enqueuePaperFileProcessing` path against real PostgreSQL; exactly
  one extraction task was persisted, and repeated recovery did not duplicate it.
  The non-forced user-reprocess race also converges on one task.

The verdict is not an unconditional `PASS`. The re-audit found one bounded new
concurrency limitation and two bounded status/UI limitations:

- **R-01 (P2, bounded):** A **forced** reprocess racing with orphan recovery
  creates two active extraction tasks for the same version. It was reproduced in
  **5 out of 5** concurrent probes (one `:force:<nonce>` task and one base task).
  The non-forced race converges to one task. This does not corrupt the current
  pointer or violate tenant isolation, but it is duplicate active work that the
  mission's concurrency checks require to be avoided.
- **R-02 (P3):** A task that fails before the extraction handler marks the
  version leaves a `PENDING` version whose aggregate state is `QUEUED`; the
  `latestTask` is `FAILED` and the UI shows the failure hint, but the UI
  reprocess button is disabled because the aggregate state is `QUEUED`. The API
  reprocess endpoint recovers it safely.
- **R-03 (P3):** The no-current aggregate keeps the existing
  `active > queued > FAILED/NO_TEXT` order, so a `PENDING` version with a
  terminal `FAILED` task, or a `NO_EXTRACTABLE_TEXT` version with a new `PENDING`
  task, summarizes as `QUEUED` rather than the terminal outcome. The detailed
  fields remain accurate and the mission's required single-signal F-01 scenarios
  all pass.

No P0 or P1 finding exists. The remediation core is safe; the remaining issues
are bounded and do not reproduce the original orphan-exclusion defect.

---

## 2. Audited Branch and HEAD

| Item | Value |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD | `ce7e81f5c754a0fd0f2e5264da269af8a8ecd0bc` |
| Expected baseline ancestor | yes |
| Upstream | `origin/feat/t3-3-chunk-persistence` |
| Staged files | 0 |
| Tracked modified files | 34 (the pre-existing set) |
| Untracked entries before this report | 45 |
| `git diff --check` | clean |
| Schema diff | 0 lines |
| Migration changes | 0 |

**Verification:** independently captured and re-checked after the audit.

---

## 3. Exact Remediation Commit / Base Relationship

The remediation was delivered as **uncommitted working-tree changes** on top of
`ce7e81f5c754a0fd0f2e5264da269af8a8ecd0bc`, not as a new commit. The branch and
HEAD are unchanged from the audit baseline.

- The 34 tracked modified files are the pre-existing concurrent D-38/T3-4a work
  and the T3-6 implementation; the remediation did not modify any tracked file.
- The remediation edited seven already-untracked T3-6 files and added
  `docs/architecture/T3-6-P2-REMEDIATION-IMPLEMENTATION-REPORT.md`.
- This re-audit added only
  `docs/architecture/T3-6-P2-REMEDIATION-INDEPENDENT-RE-AUDIT.md`.

The remediation and the re-audit are separate artifacts; no history was rewritten.

---

## 4. F-01 — Original Finding and Independent Result

### Original finding

The prior audit reproduced:

```
READY_CURRENT + QUEUED_LATEST => QUEUED
```

The usable current version was masked by a queued newer attempt.

### Independent result: **resolved**

`deriveProcessingState`
(`apps/web/lib/documents/document-processing-status.ts:106-130`) now begins with:

```ts
if (!input.hasDocument) return "NONE";
if (input.currentStatus === "READY") return "READY";
```

It then retains the no-current precedence: active → `PROCESSING`, queued →
`QUEUED`, terminal failure → `FAILED`, no-text → `NO_EXTRACTABLE_TEXT`, else
`NONE`.

Independent direct invocation of the pure function:

```
READY+QUEUED      => READY
READY+PROCESSING  => READY
READY+FAILED      => READY
READY+NO_TEXT     => READY
NO_CURRENT+QUEUED     => QUEUED
NO_CURRENT+PROCESSING => PROCESSING
NO_CURRENT+FAILED     => FAILED
NO_CURRENT+NO_TEXT    => NO_EXTRACTABLE_TEXT
```

The status DTO is unchanged. `currentVersion`, `latestVersion`,
`latestExtractionRun`, `activeExtractionRun`, `activeChunkSet`, `latestTask` and
`embedding` remain independent. `usable` is still
`current?.status === "READY"` (`:341`), so an unusable or non-READY current
pointer cannot be reported as usable.

The DB integration suite exercises the real aggregation
(`getPaperProcessingStatus`) for:

1. READY current + queued latest → `READY`, current v1, latest v2 `PENDING`,
   latest task `PENDING`;
2. READY current + processing latest → `READY`, latest `PROCESSING`, task
   `RUNNING`;
3. READY current + failed latest → `READY`, latest `FAILED`, run/task `FAILED`;
4. READY current + no-text latest → `READY`, latest `NO_EXTRACTABLE_TEXT`;
5. no current + queued → `QUEUED`;
6. no current + processing → `PROCESSING`;
7. no current + failed → `FAILED`;
8. a newly completed eligible version becomes current and `READY`.

The UI component independently shows the failed/no-text hints even while the
badge is `READY`, continues polling while a newer attempt is active and disables
the reprocess control during an active attempt
(`apps/web/components/paper-processing-status.tsx:57-91,133-135,195-248`).

**F-01 status: resolved.** The D-T36-05 aggregate is now intentionally the
current-usability state, with the latest attempt carried by the separate fields.
That is the behavior the remediation mission required.

---

## 5. F-02 — Original Finding and Independent Result

### Original finding

A `PENDING` `DocumentVersion` committed without an extraction task; backfill's
`NOT EXISTS` treated it as already represented and never recovered it.

### Independent result: **original defect resolved; bounded forced-race limitation remains**

Discovery (`apps/web/lib/documents/document-backfill.ts:48-127`) now selects a
paper when either:

- there is no `DocumentVersion` for the latest `PaperFile` digest, or
- there is a `PENDING` `DocumentVersion` for that digest with **no**
  `document.extract` `BackgroundTask` whose payload `documentVersionId` matches.

The task subquery is correctly scoped by Workspace, type and the exact
`DocumentVersion.id` JSON field, so a task for another version or Workspace
cannot suppress recovery. `PROCESSING`, `READY`, `FAILED` and
`NO_EXTRACTABLE_TEXT` versions are not eligible because the orphan branch
requires `status = 'PENDING'`.

Recovery reuses the existing canonical path:
`enqueuePaperFileProcessing` → `ensureDocument` →
`createDocumentVersionForFile` (reuses the PENDING version by immutable
`sha256`) → `enqueueExtractionTask` (base key
`t3-6:extract:<workspace>:<version>:<sha256>:<configHash>`). `createTask`
(`apps/web/lib/background/store.ts:48-73`) resolves a P2002 by reading back the
committed row.

Independent reproduction of the original failure:

- seeded a valid `PaperFile`, `Document` and `PENDING` `DocumentVersion` with
  **zero** `document.extract` tasks;
- ran the real `findBackfillCandidates` / `runBackfillBatch`;
- the orphan was discovered (`enqueued: 1`), exactly one `PENDING` task was
  persisted with the orphan's `documentVersionId`, the version stayed `PENDING`
  and the Document current pointer stayed `null`;
- repeated invocation enqueued `0` and kept one task and one version.

The dedicated DB regression test
`T3-6 F-02 orphaned PENDING version recovery > recovers a PENDING version whose
extraction task was never enqueued` (`t3-6-lifecycle.db.test.ts:1766`) encodes
this exact boundary and passes.

The mission's candidate-classification table was checked against the SQL and
tests:

| State | Observed behavior |
|---|---|
| No version for current digest | candidate; version created + task enqueued |
| `PENDING`, no task | candidate; recovered |
| `PENDING`, active task | excluded; no duplicate |
| `PENDING`, retryable task | excluded; existing retry/lease preserved |
| `READY` | excluded; no re-enqueue |
| `PROCESSING` | excluded by `status = 'PENDING'` |
| terminal `FAILED` task | excluded from automatic backfill; reprocess recovers |
| `NO_EXTRACTABLE_TEXT` | excluded; no loop |
| stale version for an older digest | latest `PaperFile` digest is authoritative; the old digest is not recovered |
| newer version already allocated | latest digest's version/task state governs; monotonic numbering unchanged |

### Bounded limitation: forced reprocess vs. backfill

The non-forced user-reprocess race converges on one task (verified 5/5 with the
real functions). The **forced** race does not:

| Probe (5 iterations each) | Result |
|---|---|
| Backfill + non-forced reprocess, same orphan | **1 task**, `base=1` in all 5 runs |
| Backfill + forced reprocess, same orphan | **2 tasks**, `forced=1`, `base=1` in all 5 runs |

Both operations pass the active-task check before either commits; the base and
`:force:<nonce>` keys differ, so the unique constraint cannot converge them. The
second task is a redundant orphan recovery alongside the deliberate forced run.
The current pointer is not corrupted (the version is the same and activation is
monotonic), but two active extraction tasks and two potential generations are
created. This is `R-01` below.

---

## 6. Original Failure Reproduction Evidence

| Original failure | Independent evidence | Result |
|---|---|---|
| F-01 `READY+QUEUED => QUEUED` | direct `deriveProcessingState` invocation | now `READY` |
| F-02 orphan invisible to backfill | disposable-PostgreSQL probe with a `PENDING` version and zero tasks, running the real discovery path | now discovered and recovered |
| F-02 repeated recovery duplicate | DB test + real batch rerun | one task, one version |

The F-02 probe used real PostgreSQL row creation, the real `$queryRaw`
discovery, the real advisory-locked version transaction and the real
`(workspaceId, idempotencyKey)` uniqueness. No mock substituted for those
boundaries.

---

## 7. Corrected Behavior Evidence

- **Status:** the 14-test unit suite and the 8 F-01 DB tests assert the aggregate
  and the current/latest fields; the 6 UI tests assert the badge, current/latest
  labels, failure/no-text hints, duplicate-submission prevention and the
  permission-aware action.
- **Backfill:** the 12 F-02 DB tests cover the original orphan, repeated
  recovery, concurrent recovery, active task, retryable task, completed version,
  terminal failure + reprocess recovery, no-text, non-forced reprocess race,
  foreign Workspace, 25-candidate bound with cross-batch progress, and per-item
  failure isolation.
- **Cross-finding:** an independent probe created a `READY` current v1 and a
  newer `PENDING` v2 with no task. Status before recovery was
  `READY / current READY / latest PENDING / latestTask null`; backfill recovered
  v2; status stayed `READY / latest PENDING / latestTask PENDING`; after marking
  the newer task failed, status stayed `READY / current READY / latest PENDING /
  latestTask FAILED`. The cross-finding invariant holds.

---

## 8. Database Concurrency Evidence

| Scenario | Evidence | Result |
|---|---|---|
| Two concurrent recoveries of one orphan | real DB test + probe | one task, one version |
| Backfill + non-forced reprocess | real DB test + 5-run probe | one task |
| Backfill + forced reprocess | 5-run real-function probe | **two tasks (R-01)** |
| Existing active task | DB test | excluded, no duplicate |
| Retryable task | DB test | excluded, no duplicate |
| Repeated recovery | DB test | no duplicate |
| Version becomes READY / completed | DB test | no re-enqueue |
| Terminal failed task | DB test | no automatic loop; reprocess recovers |
| Foreign Workspace | DB test | never discovered, no task |
| Concurrent new-byte version allocation | pre-existing T3-6 DB test | distinct versions, unique numbers |

The non-forced convergence relies on the base key plus the active-task re-check
in `enqueueExtractionTask` (`document-lifecycle.ts:135-143`). The forced race is
the one scenario where the differing key defeats the unique constraint and the
active-check/create are not atomic.

---

## 9. Cross-Finding End-to-End Evidence

Independent real-function probe:

```
before recovery:        state READY, current READY, latest PENDING, task null
backfill:               discovered 1, enqueued 1 (reused version)
after recovery:         state READY, latest PENDING, latestTask PENDING
after newer task fail:  state READY, current READY, latest PENDING, task FAILED
```

This satisfies:

1. READY current exists;
2. a newer PENDING version has no task;
3. backfill recovers it;
4. status stays `READY` while the new task is queued/processing;
5. a newer failure keeps the current version `READY` and the failure visible;
6. a successful newer version can become current and keep `READY` (covered by
   the DB test "reflects a newly completed eligible version as READY and
   current").

---

## 10. API / UI Compatibility Observations

- **DTO shape:** unchanged. No field was removed or renamed. `REPROCESSING`
  remains in the public union for compatibility but is no longer emitted; the
  UI badge for it remains harmless. This is intentional and safe.
- **Aggregate semantics:** `state` now means current-usability for a usable
  document. The latest attempt is carried by the existing separate fields. This
  is the intentional F-01 correction.
- **Failure/no-text visibility:** the UI shows the failed/no-text hint even when
  the badge is `READY`, so the newer attempt is not hidden.
- **Polling:** polling continues while a newer task/run is active or a newer
  version is `PENDING`/`PROCESSING`, and stops for settled terminal states. For
  the `PENDING` + terminal-failed-task edge, polling continues because the
  version is still `PENDING` (part of `R-02`).
- **Reprocess control:** disabled while the aggregate is `QUEUED`/`PROCESSING`
  or the latest attempt is active. For the `PENDING` + terminal-failed-task
  edge, the aggregate is `QUEUED`, so the control is disabled (`R-02`).
- No stale/out-of-order overwrite was observed: `load()` aborts the previous
  controller and clears the timer before each request, and the component guards
  on `mounted`.

---

## 11. Tenant, Storage and Backfill Boundedness Evidence

- Discovery is scoped to `wp."workspaceId" = <workspace>` and joins
  `LibraryResource` and the latest `PaperFile` on the same Workspace/Paper.
- The orphan task lookup is scoped by Workspace, `type = 'document.extract'` and
  the exact `documentVersionId`.
- The worker re-validates Workspace/resource authorization before execution.
- PRIVATE and ARCHIVED resources remain excluded; the foreign-Workspace DB test
  passed.
- S3/MinIO remains required: `enqueuePaperFileProcessing` checks
  `getS3Config()`; the handler reads the pinned `PaperFile` and fails closed on
  a missing object. The existing T3-6 storage test passed.
- The batch bound is 25 (`boundedLimit`), the DB test with 26 orphans enqueued
  25 then 1 on the next batch, and per-candidate failure isolation passed.
- The cron route/handler are unchanged: one `document.backfill` per active
  Workspace per day, skipping an in-flight Workspace; the Chinese/English
  localization and UI-force P3s remain out of scope.

---

## 12. Test Results (Exact Counts)

| Suite | Result |
|---|---|
| F-01 unit (`document-processing-status.test.ts`) | **14 passed** |
| F-01 UI (`paper-processing-status.test.tsx`) | **6 passed** |
| F-01 unit + UI combined | **20 passed** |
| T3-6 DB integration (`t3-6-lifecycle.db.test.ts`) | **42 passed** (22 original + 8 F-01 + 12 F-02) |
| Web DB handlers/integration/audit/paper-file (5 files) | **49 passed** |
| Package DB (generation, chunk, extraction, embedding, tenancy, OCR; 6 files) | **86 passed** |
| Full web suite | **156 files passed / 35 skipped; 1271 tests passed / 353 skipped** |
| `tsc` `@paper-viewer/db` | clean |
| `tsc` `@paper-viewer/web` | clean |
| `pnpm -r lint` | 4/4 workspace projects clean |
| `prisma validate` | valid |
| `prisma migrate status` | 65 migrations, up to date |
| Production `next build` | succeeded |
| `git diff --check` | clean |

The 35 skipped files / 353 skipped tests are the pre-existing database suites
that require explicit disposable-database environment variables; they were run
separately above against disposable PostgreSQL with the full migration history.

Independent probes (not part of the implementation test counts): the F-01 pure
matrix, the terminal-task aggregation, the cross-finding flow, the non-forced
race (1 task, 5/5) and the forced race (2 tasks, 5/5).

---

## 13. Findings and Remaining P3s

### R-01 — P2 (bounded): forced reprocess racing with backfill creates two active tasks

- **Files/symbols:** `apps/web/lib/documents/document-lifecycle.ts`
  (`reprocessDocument` 420-518, `enqueueExtractionTask` 130-199);
  `apps/web/lib/documents/document-backfill.ts` (`findBackfillCandidates`
  48-127, `runBackfillBatch` 138-253).
- **Scenario:** backfill discovers a `PENDING` orphan with no task while an
  authorized user issues a forced reprocess for the same version.
- **Observed:** two `document.extract` tasks are created, one
  `:force:<nonce>` and one base key; both are `PENDING`. Reproduced 5/5. The
  non-forced equivalent converges to one task.
- **Impact:** duplicate active extraction work and a redundant historical
  generation. The current pointer is the same version and activation remains
  monotonic; no data loss, tenant breach or corruption.
- **Reproduction:** run the real `runBackfillBatch` and the real
  `reprocessDocument({ force: true })` concurrently for a fresh orphan.
- **Classification:** bounded P2 (duplicate active work) rather than a
  corruption/security defect. A small follow-up could serialize the
  active-check/create per version (advisory lock) or re-check the version status
  and any active task at enqueue and skip the redundant recovery.
- **Resolved?** The original F-02 defect is resolved; this new forced-race
  limitation remains.

### R-02 — P3: terminal pre-handler failure aggregates as QUEUED and disables the UI reprocess

- **Files/symbols:** `deriveProcessingState`
  (`document-processing-status.ts:106-130`);
  `paper-processing-status.tsx` (`latestAttemptFailed`, button disabled
  condition 239-248).
- **Scenario:** a task fails before the handler marks the version (for example a
  workspace-guard failure or an invalid chain), leaving the version `PENDING`
  and the latest task `FAILED` with no run.
- **Observed:** independent seeded probe returns
  `state: QUEUED`, `latestVersion: PENDING`, `latestTask: FAILED`,
  `latestExtractionRun: null`. The UI shows the failed hint but the reprocess
  button is disabled because the aggregate is `QUEUED`.
- **Impact:** the failure is visible through `latestTask` and the UI hint, and
  the API reprocess endpoint recovers it safely, but the aggregate summary and
  the UI recovery control are inconsistent for this edge.
- **Reproduction:** seed the state and call `getPaperProcessingStatus`.
- **Resolved?** Not required by the original F-02 defect; a bounded P3.

### R-03 — P3: no-current combined precedence keeps queued above terminal outcomes

- **Files/symbols:** `deriveProcessingState:116-129`.
- **Scenario:** a `PENDING` version with a terminal `FAILED` task, or a
  `NO_EXTRACTABLE_TEXT` version with a new `PENDING` task, has both a queued and
  a terminal signal.
- **Observed:** `QUEUED` because `latestStatus === "PENDING"` / task pending is
  checked before `FAILED`/`NO_TEXT`. The detailed version/run/task fields remain
  accurate.
- **Impact:** a summary/seam issue for combined states; the mission's required
  single-signal F-01 scenarios (no current + QUEUED/PROCESSING/FAILED/NO_TEXT)
  all pass.
- **Resolved?** A bounded P3; not the original F-01 defect.

The pre-existing audit P3s (`F-03`–`F-10`: config-insensitive active dedupe,
stable-ordering starvation, localization, UI force, settlement linkage,
legacy non-monotonic activation, same-day retry suppression, PRIVATE initial
ingestion) remain out of scope and unchanged.

---

## 14. Infrastructure Verification Boundaries

Not exercised:

- real S3/MinIO object lifecycle;
- a live worker process, lease expiry and graceful shutdown;
- real Qdrant and an embedding provider/model;
- Docling/OCR/VLM services;
- browser-level end-to-end flow.

All lifecycle, backfill, uniqueness, lock and concurrency evidence used real
PostgreSQL. Storage/parser boundaries were injected in handler tests; the UI
tests use jsdom. The forced-race and cross-finding probes used the real
application functions against the disposable database, not mocks.

---

## 15. Git Preservation Evidence

| Item | Result |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` (unchanged) |
| HEAD | `ce7e81f5c754a0fd0f2e5264da269af8a8ecd0bc` (unchanged) |
| Staged files | 0 |
| Commit / push / merge / rebase / branch switch | none |
| Reset / clean / stash / discard | none |
| Tracked modified files | 34 (pre-existing set, unchanged) |
| Pre-existing untracked files | preserved |
| `docs/product/` | four files, untouched |
| Schema diff / migration changes | 0 / 0 |
| `git diff --check` | clean |
| Files added by this audit | only `docs/architecture/T3-6-P2-REMEDIATION-INDEPENDENT-RE-AUDIT.md` |

Temporary probe scripts used for the independent checks were created outside
the tracked tree (or under a dot-prefixed name) and removed; no probe artifact
remains in the working tree.

---

## Final Decision

**`CONDITIONAL PASS`**

- `F-01`: resolved and independently verified.
- `F-02`: the original orphan-exclusion defect is resolved and independently
  verified; non-forced recovery and reprocess races converge.
- Cross-finding: resolved.
- New findings: `R-01` (P2, bounded forced-reprocess duplicate active work);
  `R-02`/`R-03` (P3 status/UI combined-state limitations).
- No P0/P1. The remediation is safe for the approved scope, but the forced-race
  duplicate work should be addressed in a small follow-up before claiming an
  unconditional `PASS`.

No commit, push, merge, stage, reset, clean, stash or branch switch occurred.
No implementation change was made by this audit. The audit stops here.
