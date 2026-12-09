# T3-6 Independent Acceptance Audit

**Verdict:** `CONDITIONAL PASS`
**Date:** 2026-12-09
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**HEAD:** `ce7e81f5c754a0fd0f2e5264da269af8a8ecd0bc`
**Audit mode:** Read-only. No source, test, schema, migration or configuration was changed. The only file added by this mission is this report.
**Implementation report under audit:** `docs/architecture/T3-6-IMPLEMENTATION-REPORT.md`
**Approved decision record:** `docs/architecture/T3-6-PRODUCT-AND-ARCHITECTURE-DECISION-PROPOSAL.md`

---

## 1. Executive Summary

The T3-6 implementation is substantially complete and the core lifecycle,
activation, authorization, storage-retention, status-read and backfill-scope
invariants were independently reproduced. All targeted and broad test suites
pass, TypeScript is clean, the production build succeeds, and the Prisma schema
and migration directory are unchanged.

The audit does **not** sustain an unconditional `PASS`. Two non-corrupting but
real defects were proven:

1. **`F-01` (P2):** The processing-status precedence deviates from approved
   `D-T36-05`. A document whose current version is `READY` but whose newer
   attempt is only `QUEUED` reports `state = QUEUED`, whereas the approved
   precedence places `READY` above `QUEUED`.
2. **`F-02` (P2):** Bounded lazy backfill does not recover a `DocumentVersion`
   that was created without an extraction task. If `createDocumentVersionForFile`
   commits and `enqueueExtractionTask` then fails, the version is discovered as
   "already represented" and is never re-enqueued by backfill. The
   implementation report's claim that backfill is the recovery path for an
   enqueue failure therefore does not hold for that window.

Neither defect corrupts canonical state, crosses a tenant boundary, or violates
PRIVATE/WORKSPACE authorization. No P0 or P1 finding exists. The two P2 findings
are acceptance-limiting only insofar as they are not explicitly accepted as
limitations; therefore the verdict is `CONDITIONAL PASS`.

| Severity | Count |
|---|---|
| P0 | 0 |
| P1 | 0 |
| P2 | 2 |
| P3 | 8 |

**Formal result:** T3-6 is not unconditionally acceptable as delivered. It is
acceptable for the approved deployment scope only if `F-01` and `F-02` are
either fixed or explicitly accepted as documented limitations. A small
remediation mission is recommended for `F-02`; `F-01` is a low-impact contract
alignment.

---

## 2. Verified Repository Baseline

Independently captured before any audit action:

| Item | Evidence | Result |
|---|---|---|
| Branch | `git branch --show-current` | `feat/t3-3-chunk-persistence` |
| HEAD | `git rev-parse HEAD` | `ce7e81f5c754a0fd0f2e5264da269af8a8ecd0bc` |
| Approved baseline ancestor | `git merge-base --is-ancestor ce7e81f... HEAD` | yes |
| Earlier decision baseline ancestor | `git merge-base --is-ancestor 75921c4... HEAD` | yes |
| Staged files | `git diff --cached --name-only` | 0 |
| `git diff --check` | command output | clean |
| Pre-existing modified tracked files | `git status` | preserved |
| Pre-existing untracked entries | `git status` | preserved (`docs/product/`, `services/`, benchmarks) |
| `docs/product/` | directory mtimes | four files, 2026-12-06, untouched |
| Schema diff | `git diff -- packages/db/prisma/schema.prisma` | 0 lines |
| Migration changes | `git status -- packages/db/prisma/migrations` | 0 |

The working tree remains uncommitted and unstaged. No reset, clean, stash,
branch switch, merge, commit or push was performed. The eight concurrently
modified architecture documents and the two concurrently modified `package.json`
files predate this implementation and were preserved.

**Verification:** Independently verified.

---

## 3. Scope and Audit Methodology

The audit traced the actual production call paths, transaction boundaries,
database triggers, worker behavior and authorization predicates. It did not
accept function names or comments as evidence.

Independent evidence used:

1. Source inspection of every T3-6 module and every modified integration point.
2. Database constraint and trigger inspection in `packages/db/prisma/schema.prisma`
   and the T3-1/T3-2/T3-3/T3-4a/T3-5 migrations.
3. The implementation-authored tests, reviewed for gaps and then executed.
4. Independent probes:
   - direct invocation of `deriveProcessingState` to test the approved
     precedence matrix;
   - a disposable-PostgreSQL probe that created a `PENDING` `DocumentVersion`
     with no `document.extract` task and evaluated the exact backfill discovery
     predicate;
   - SQL inspection of the disposable database.
5. Targeted and broad test execution against a disposable PostgreSQL database
   with the full 65-migration history.
6. TypeScript checks, production build and git integrity checks.

The probe database was `t3_6_test_1796814556` on local PostgreSQL. The probe
script lives outside the repository (`/tmp/opencode/probe-backfill.cjs`) and
seeded and removed its own rows.

**Verification:** Independently verified.

---

## 4. Approved Decision Compliance Matrix

| ID | Approved rule | Implementation evidence | Result |
|---|---|---|---|
| `D-T36-01` | One canonical lifecycle; idempotent Document; advisory-locked versions; monotonic READY-only current selection | `packages/db/src/document-lifecycle.ts`; `apps/web/lib/documents/document-lifecycle.ts` | Compliant |
| `D-T36-02` | Same bytes/config no-op unless forced; forced/changed config new run; new bytes new version; retain history | `reprocessDocument`; extract handler run identity | Compliant |
| `D-T36-03` | Bounded scheduled backfill; WORKSPACE visible only; PRIVATE/ARCHIVED excluded; D-31 deferred | `document-backfill.ts`; `document-backfill-handler.ts`; cron route | Compliant with `F-02` reliability caveat |
| `D-T36-04` | S3/MinIO source required; no Blob pipeline; no schema change | `enqueuePaperFileProcessing`; `readPinnedPaperFileBytes`; schema diff 0 | Compliant |
| `D-T36-05` | Read-only status; exact precedence; extraction/embedding separate; no-store | `document-processing-status.ts`; status route | **Deviation `F-01`** |
| `D-T36-06` | WORKSPACE member read, OWNER/ADMIN reprocess; PRIVATE owner-only; no admin override | `canProcessPaperForUser`; worker guard | Compliant |
| `D-T36-07` | Minimal badge, current-version indicator, authorized reprocess, sanitized errors | `paper-processing-status.tsx`; page/workspace integration | Compliant with `F-06` UX note |
| `D-T36-08` | Historical versions/runs/chunk sets/chunks retained and addressable | append-only writes; no deletes in T3-6 paths | Compliant |
| `D-T36-09` | Reuse BackgroundTask; advisory lock; duplicate → existing/409; no second queue; ≤25 backfill | `enqueueExtractionTask`; cron; worker | Compliant with `F-03`/`F-04` notes |
| `D-T36-10` | `NO_EXTRACTABLE_TEXT` retained, never current; previous usable stays; no new enum | handler no-text paths; activation gate | Compliant |

Vercel Blob document processing and the D-31 retrieval bridge remain deferred
exactly as approved.

**Verification:** Independently verified except the status-precedence deviation.

---

## 5. Canonical Lifecycle Audit

### 5.1 Entry-point convergence

All relevant ingestion paths call `enqueuePaperFileProcessing`:

- `POST /api/papers` — new paper, duplicate attach, existing bytes, concurrent
  publication race (`apps/web/app/api/papers/route.ts`).
- `POST /api/w/[workspaceId]/files` — S3 replacement
  (`apps/web/app/api/w/[workspaceId]/files/route.ts`).
- `POST /api/papers/[paperId]/download` — first arXiv download
  (`apps/web/app/api/papers/[paperId]/download/route.ts`).
- `ensurePdfSnapshot` — save and paper-open snapshot
  (`apps/web/lib/pdf-snapshot.ts`).
- Reprocess (`reprocessDocument`) and backfill
  (`apps/web/lib/documents/document-backfill.ts`) reuse the same primitives.

No separate production code creates a `Document` or `DocumentVersion` directly.
Direct `paperFile.create` calls exist only inside ingestion branches that
immediately hand the row to the lifecycle service. The operator legacy migration
tool still upserts `PaperFile` rows; that is documented as operator tooling and
those rows are discoverable by backfill.

### 5.2 Document identity and version allocation

`ensureDocument` (`packages/db/src/document-lifecycle.ts:73-113`) is an
idempotent read/create/read-after-`P2002` upsert keyed on the existing
`@@unique([workspaceId, paperId])`.

`createDocumentVersionForFile` (`:224-244`) opens a transaction and
`createDocumentVersionTx` (`:128-213`):

1. verifies the `Document` belongs to the Workspace and Paper (`:132-142`);
2. verifies the `PaperFile` belongs to the same Workspace and Paper (`:144-154`);
3. rejects a digest mismatch (`:155-159`);
4. reuses a version with the same immutable `sha256` (`:164-174`);
5. takes `pg_advisory_xact_lock(hashtext('t3-6:document-version:<documentId>'))`
   (`:178`);
6. re-checks the digest under the lock (`:182-192`);
7. computes `max(version)+1` (`:194-198`);
8. creates a `PENDING` row (`:200-210`).

The `@@unique([documentId, version])` constraint remains the hard backstop.
The outer function retries a `P2002` up to three times (`:231-244`).

### 5.3 Adversarial probes

| Probe | Evidence | Outcome |
|---|---|---|
| Two concurrent identical uploads | `t3-6-lifecycle.db.test.ts` "deduplicates concurrent uploads..." | one version |
| Two concurrent different-byte uploads | "keeps version numbers unique under concurrent allocation" | four distinct versions |
| Retry after transaction failure | advisory lock + transaction rollback + idempotent reads | safe by construction; not separately fault-injected |
| Retry after storage succeeds but enqueue fails | **see `F-02`** | version persists; backfill does not recover it |
| Worker after newer version created | "is monotonic: a delayed older activation..." | older cannot replace newer |
| Concurrent version allocation | advisory lock + unique constraint + retry | serialized |
| Duplicate task delivery | `t3-4a-t3-5-integration.audit.db.test.ts` "is idempotent when the document chunk task is delivered twice" | idempotent |

**Verification:** Independently verified, except the documented enqueue-failure
recovery gap (`F-02`).

---

## 6. DocumentVersion Activation and Concurrency

### 6.1 Separation of activation operations

- `activateGeneration` (`packages/db/src/generation.ts:133-310`) locks the
  version, run and chunk set in a stable order, requires `SUCCEEDED` run and
  `READY` chunk set, requires pages and chunks, and sets
  `status = READY`, `activeExtractionRunId`, `activeChunkSetId`, `pageCount` and
  `extractor` in one transaction. It never touches `Document.currentVersionId`.
- `activateDocumentVersionIfEligible`
  (`packages/db/src/document-lifecycle.ts:284-423`) locks the `Document` and the
  target version `FOR UPDATE`, then requires:
  - `status = READY` (`:333-335`);
  - a non-null active run that exists in the same Workspace/version and is
    `SUCCEEDED` (`:336-356`);
  - a non-null active chunk set that exists in the same Workspace/version and is
    `READY` (`:339-371`);
  - a version number greater than the current version, or no current version
    (`:373-386`).
  It then updates `currentVersionId` (`:388-396`). Embedding state is never
  read.

The old non-monotonic `activateDocumentVersion`
(`packages/db/src/extraction.ts:777-838`) remains exposed through
`extraction-runtime.ts` but has **no production caller**. This is a latent
footgun, recorded as `F-08`, not an active defect.

### 6.2 Race scenarios

| Scenario | Result |
|---|---|
| v2 processing while v3 completes | v2 settles later; `v2.version <= current.version` → `NOT_NEWER` |
| v3 current, then v2 completes | v2 cannot replace v3 |
| Two workers activate the same version | `Document` row lock serializes settlement |
| Two versions become READY concurrently | settlement serializes on `Document`; monotonic comparison decides |
| Extraction succeeds but chunk activation fails | version remains non-READY / fails; current unchanged |
| Chunk set READY but settlement transaction fails | chunk task retries; generation already committed; settlement re-runs |
| Stale worker after reprocess | version-number monotonicity prevents displacement |

`activateGeneration` commits before `settleDocumentVersion` runs, so the
`Document` lock order cannot invert against the generation lock order. A
not-yet-newer or not-yet-eligible version is a normal skip
(`document-lifecycle.ts:535-555`).

### 6.3 Defense-in-depth observation

`activateDocumentVersionIfEligible` verifies the active chunk set belongs to the
same version and is `READY`, but does not re-assert
`chunkSet.extractionRunId === version.activeExtractionRunId`. Production only
sets both pointers atomically in `activateGeneration`, which does enforce the
run linkage (`generation.ts:202-204`), so this is not exploitable. Recorded as
`F-07`.

**Verification:** Independently verified.

---

## 7. Reprocessing Audit

`reprocessDocument` (`apps/web/lib/documents/document-lifecycle.ts:318-528`):

- resolves the newest canonical `PaperFile` (`:343-350`);
- reuses the version for the same `sha256`, or creates a new version for new
  bytes (`:371-388`);
- returns `STORAGE_UNSUPPORTED` when no S3 source exists (`:328-364`);
- returns `IN_PROGRESS` when any active extraction task exists for the version
  (`:420-448`);
- returns `NOOP` when not forced, the version is `READY`, and a `SUCCEEDED` run
  with the current `configHash` exists (`:450-485`);
- otherwise enqueues a task with a forced nonce or a deterministic retry token
  (`:492-514`).

Idempotency key shape: `t3-6:extract:<workspace>:<version>:<sha256>:<configHash>`
plus `:force:<nonce>` or `:retry:<n>` (`:74-81`, `:145-151`). The
`(workspaceId, idempotencyKey)` unique constraint and `createTask`'s `P2002`
read-back (`apps/web/lib/background/store.ts:48-73`) make concurrent duplicates
converge.

| Approved scenario | Result |
|---|---|
| Same bytes/config, successful, not forced | `NOOP`, no task (test verified) |
| Same bytes, forced | new task/run on same version (test verified) |
| Same bytes, changed config | new task carrying new `configHash` (test verified) |
| New bytes | new immutable version (test verified) |
| Failed prior | new retry task/run; prior generation untouched (test verified) |
| `NO_EXTRACTABLE_TEXT` prior | reprocess permitted; cannot become current until READY (test verified) |
| Concurrent identical explicit request | same `requestId` converges on one task (test verified) |
| Historical runs/chunk sets/chunks | retained (test verified) |

Two non-blocking observations:

- `findActiveExtractionTask` (`:88-101`) filters only by version and active
  status, not by `configHash`. A changed-config request that arrives while an
  older-config task is active returns `IN_PROGRESS` and the new configuration is
  deferred until the next request. This is safe serialization but a semantic
  nuance (`F-03`).
- The UI always sends `force: true` (`paper-processing-status.tsx:110`), so a
  click always creates a new run even when the endpoint would have returned
  `NOOP`. This is a cost/UX choice, not a correctness defect (`F-06`).

**Verification:** Independently verified.

---

## 8. Storage Integrity and PaperFile Retention

- `DocumentVersion.paperFileId` is required and references
  `PaperFile(ownerWorkspaceId, paperId, id)` with `onDelete: Restrict`
  (`packages/db/prisma/schema.prisma:1078`). A version cannot exist without a
  same-Workspace, same-Paper source row.
- `createDocumentVersionTx` re-verifies the Workspace/Paper scope and the digest
  (`document-lifecycle.ts:144-159`).
- `readPinnedPaperFileBytes` reads exactly the pinned `paperFileId`, filtered by
  Workspace/Paper, and re-checks the object key scope
  (`apps/web/lib/private-storage.ts:393-424`). There is no Blob branch.
- `deletePaperFileMetadata` deletes metadata in a transaction and never deletes
  the physical object (`apps/web/lib/paper-file-deletion.ts:40-83`); a retained
  reference yields `P2003` → `in_use`.
- The S3 replacement path reuses content-addressed rows and never deletes the
  object (`apps/web/lib/paper-file-replacement.ts:160-224`).
- The Blob replacement branch rejects replacement when retained versions
  reference an S3 source (`apps/web/app/api/w/[workspaceId]/files/route.ts:87-106`).
- `enqueuePaperFileProcessing` returns `STORAGE_UNSUPPORTED` without S3
  configuration and `NO_SOURCE` without a canonical `PaperFile`
  (`document-lifecycle.ts:215-249`).

Independent tests confirmed: missing pinned object fails the run and leaves the
version `FAILED` with null current pointer
(`t3-6-lifecycle.db.test.ts` "fails closed without a READY version...");
referenced `PaperFile` deletion returns `in_use`; the T3-1 tenancy suite rejects
legacy null-owner references and enforces the `Restrict` FK.

No production path deletes an S3 object before or after the metadata
transaction.

**Verification:** Independently verified.

---

## 9. BackgroundTask and Worker Safety

- `BackgroundTask` remains the only queue. No second queue or scheduler was
  introduced. The worker claim is a status-conditional update with lease,
  stale reclaim, capped backoff and `maxAttempts`
  (`apps/web/lib/background/store.ts:118-232`).
- New task types are registered in `TASK_WORKSPACE_POLICY`
  (`apps/web/lib/background/task-types.ts:34-53`):
  `document.extract` and `document.chunk` are `USER`; `document.backfill` is
  `SYSTEM`. Unknown types fail closed as `USER`.
- The worker re-validates the Workspace and, for `USER` tasks, the creator's
  active membership (`apps/web/lib/background/worker.ts:143-160`).
- The workspace guard allows `document.extract`/`document.chunk` for a PRIVATE
  resource only when `resource.ownerId === task.createdById`
  (`apps/web/lib/background/workspace-guard.ts:77-93`). WORKSPACE behavior is
  unchanged.
- `createdById` is added to `TaskHandlerContext`
  (`apps/web/lib/background/handlers.ts:2-10`) and passed from the claimed task,
  never from a payload field (`worker.ts:171-180`).
- `document.backfill` is registered in the worker
  (`apps/web/scripts/task-worker.ts`).

Crash-window analysis:

| Window | Consequence |
|---|---|
| Version created, task insert fails | untasked `PENDING` version; backfill does not recover it (`F-02`) |
| Task created, not yet claimed | honest `QUEUED`/`PENDING`; no false READY |
| Task claimed, worker dies | stale lease requeued; version state honest |
| Run created, worker dies | new attempt creates a new run; old run orphaned but harmless |
| Generation activated, settlement fails | chunk task retries; generation already committed |
| Task terminal failure | version `FAILED` or prior generation retained; observable |

**Verification:** Independently verified, with `F-02` and `F-04` caveats.

---

## 10. PRIVATE and WORKSPACE Authorization

`canProcessPaperForUser` (`apps/web/lib/paper-access.ts:143-208`) reuses the L1a
resolver and keeps scopes distinct:

- WORKSPACE ACTIVE: any active member reads; `owner`/`admin` reprocess.
- WORKSPACE archived: read allowed; reprocess denied.
- PRIVATE: only the owner reads or reprocesses; no OWNER/ADMIN override.
- Missing, foreign, or PRIVATE non-owner: `NOT_FOUND` → 404.

The DB integration test
(`t3-6-lifecycle.db.test.ts` "keeps WORKSPACE member read, OWNER/ADMIN reprocess
and PRIVATE owner-only distinct") and the worker-guard unit test
("allows a document task for a PRIVATE resource only when the creator is the
owner") cover the matrix. The status route uses `read`; the reprocess route uses
`reprocess`; the worker guard enforces PRIVATE ownership at execution time.

Denials do not leak existence, title, version identifiers, processing state or
file metadata: non-owner/foreign cases return an indistinguishable 404, and the
status route returns `{ error: "Paper not found" }` before any aggregation.

One limitation was observed: PRIVATE resources that never had a canonical S3
source cannot be initial-processed through the current upload/download/snapshot
routes, because those routes still require `canMutatePaperForUser`
(WORKSPACE-only) or the WORKSPACE-only deferred guard. The owner can restore the
scope, ingest, and re-privatize, or the resource was processed before becoming
PRIVATE. `reprocessDocument` correctly returns `STORAGE_UNSUPPORTED` when no
source exists. This is a pre-existing L1a ingestion constraint, not an
authorization bypass (`F-10`).

**Verification:** Independently verified.

---

## 11. Processing Status API

`GET /api/w/[workspaceId]/papers/[paperId]/processing`
(`apps/web/app/api/w/[workspaceId]/papers/[paperId]/processing/route.ts`):

- resolves the path Workspace (`resolveApiWorkspace`);
- authorizes with `canProcessPaperForUser(..., "read")`;
- returns 404 before aggregation for inaccessible papers;
- returns `Cache-Control: no-store, max-age=0` and `Pragma: no-cache`.

`getPaperProcessingStatus`
(`apps/web/lib/documents/document-processing-status.ts:168-370`) performs reads
only. The DB test issues the aggregation twice and asserts the row counts and
`updatedAt` values are unchanged.

The response separates `currentVersion`, `latestVersion`, `latestExtractionRun`,
`activeExtractionRun`, `activeChunkSet`, `latestTask` and `embedding`.
`usable` depends only on `current.status === "READY"` (`:331`). A delayed or
failed embedding generation does not change `usable` or the extraction state
(test verified).

### Status precedence finding

Approved `D-T36-05` states:

> `FAILED` latest attempt > `PROCESSING` > `REPROCESSING` > `NO_EXTRACTABLE_TEXT`
> (latest, no current) > `READY` (current `READY`) > `QUEUED` > `NONE`.

`deriveProcessingState` (`:96-120`) evaluates `active`, then `queued`
(`:109-115`), then `FAILED`/`NO_TEXT`/`READY` (`:116-119`). Therefore a `READY`
current version with a `QUEUED` newer attempt returns `QUEUED`, not `READY`.

Independent probe:

```
READY_CURRENT+QUEUED_LATEST => QUEUED
READY_CURRENT+FAILED_LATEST => FAILED
READY_CURRENT+NO_TEXT_LATEST => NO_EXTRACTABLE_TEXT
```

The API still reports `usable: true` and the current version. The deviation is
presentation/summary semantics, not usability. Recorded as `F-01`.

**Verification:** Independently verified; `F-01` proven.

---

## 12. Lazy Backfill Audit

`findBackfillCandidates` (`apps/web/lib/documents/document-backfill.ts:38-91`)
is one tenant-scoped query:

- `WorkspacePaper.state = visible`;
- `LibraryResource.state = ACTIVE`;
- `LibraryResource.accessScope = WORKSPACE`;
- a latest `PaperFile` exists for the Workspace/Paper;
- `NOT EXISTS` a `DocumentVersion` with the same `sha256`
  (`:72-81`).

`runBackfillBatch` (`:102-210`) caps at 25 (`:31-36`), isolates each candidate
in a `try/catch` (`:130-185`), logs started/skipped/enqueued/completed, and
continues after a failure. The cron route
(`apps/web/app/api/cron/document-backfill/route.ts`) enqueues one
`document.backfill` task per active Workspace per day, skips an in-flight
Workspace, and uses the same Bearer-secret / 404-without-secret behavior as the
other cron routes.

Tests verified: eligible discovery; PRIVATE/ARCHIVED/no-source exclusion;
already-represented exclusion; batch limit; per-candidate failure isolation;
repeated-batch idempotency; Blob-only exclusion; cron enqueue/deduplication.

### Progress and recovery finding

Because a successful enqueue creates a `DocumentVersion`, processed candidates
disappear from the next query; progress resumes without a cursor table. This
part of the claim is verified.

However, the `NOT EXISTS` predicate excludes **any** version with the same
digest, regardless of whether a task exists. Independent probe:

- seeded a paper with `WorkspacePaper` visible, `LibraryResource` ACTIVE
  WORKSPACE, a `PaperFile`, and a `PENDING` `DocumentVersion`, with **zero**
  `document.extract` tasks;
- ran the exact discovery predicate;
- result: `gapPaperInDiscovery: false`, while a control paper with no version
  returned `controlPaperInDiscovery: true`.

The existing test "discovers only visible ACTIVE WORKSPACE resources..." also
asserts that a PENDING version is excluded. Consequently, if
`createDocumentVersionForFile` commits and `enqueueExtractionTask` then fails,
backfill will never re-enqueue that paper. The implementation report's statement
that bounded backfill is the recovery path for an enqueue failure
(`apps/web/app/api/papers/route.ts:318-323`; report §8/§11) is therefore only
true before the version row commits.

Also, ordering is stable (`ORDER BY wp."id" ASC LIMIT`), so if 25 candidates
fail permanently at enqueue they would occupy every batch and starve later
candidates. Permanent enqueue failure is unlikely (a DB outage fails the whole
task; missing S3 config is handled at the route), so this is recorded as a
resilience risk (`F-04`), not a proven failure.

**Verification:** Scope/idempotency/isolation independently verified; recovery
claim **failed** (`F-02`).

---

## 13. UI and Localization

`PaperProcessingStatus` (`apps/web/components/paper-processing-status.tsx`)
renders:

- a badge for `Not processed`, `Queued`, `Processing`, `Ready`, `No text`,
  `Failed`, `Reprocessing`;
- `Current vN` and, when different, `Latest vN`;
- distinct failed and no-text hints;
- a permission-aware reprocess button;
- a pending state that disables duplicate clicks;
- a 4-second poll only while `QUEUED`/`PROCESSING`/`REPROCESSING`;
- sanitized errors.

It is mounted beside the paper title
(`apps/web/app/(dashboard)/papers/[paperId]/page.tsx:230-235,376`;
`apps/web/components/paper-workspace.tsx:424-428`). Server-side
`canReprocessProcessing` matches the API predicate.

No other product area was redesigned. The minimal UI scope is respected.

Localization: the new `processing.*` keys are English in both
`apps/web/messages/en.json` and `apps/web/messages/zh.json`. The Chinese UI will
show English for this new surface. The implementation report documents this as a
limitation; the audit agrees it is non-blocking (`F-05`). This is a localization
gap, not a correctness issue.

**Verification:** Independently verified; localization limitation confirmed.

---

## 14. Observability and Privacy

New structured events are defined in `apps/web/lib/logging/types.ts:239-251` and
used by the lifecycle, handlers, reprocess route and backfill. They carry
Workspace, Document, DocumentVersion, ExtractionRun, ChunkSet, BackgroundTask
identifiers, states, counts, hashes and durations.

Error text persisted for runs/tasks is produced by
`sanitizeExtractionError`/`sanitizeError`
(`apps/web/lib/background/sanitize.ts`), which redacts bearer tokens, URLs with
credentials, token-shaped strings and `key=value` secrets, and bounds length.

No page text, block text, chunk text, PDF bytes, credentials or provider URLs are
logged. The backfill failure log passes the raw error object to the logger while
also logging a sanitized `reason`; the logger may include a database error
message but not document content. No cross-Workspace event query surface exists.

**Verification:** Independently verified (content inspection; no live logging
backend).

---

## 15. Schema and Migration Verification

```
git diff -- packages/db/prisma/schema.prisma   -> 0 lines
git status -- packages/db/prisma/migrations    -> 0 entries
git diff --cached --name-only                  -> 0 files
```

No enum value, column, index, constraint or trigger was added. The existing
`Document`, `DocumentVersion`, `PaperFile`, pointer, status, `BackgroundTask`,
`ExtractionRun`, `ChunkSet` and `EmbeddingGeneration` models support the
contract, including:

- `Document.@@unique([workspaceId, paperId])`;
- `DocumentVersion.@@unique([documentId, version])` and
  `@@unique([workspaceId, documentId, id])`;
- `DocumentVersion.paperFileId` required with `onDelete: Restrict`;
- `Document.currentVersionId` composite FK with `onDelete: NoAction`;
- `Document_current_version_guard` (target must be READY) and
  `DocumentVersion_current_status_guard` (current cannot leave READY);
- `DocumentVersion_active_extraction_guard` (run must be SUCCEEDED) and
  `DocumentVersion_active_chunk_set_guard` (chunk set must be READY);
- `BackgroundTask.@@unique([workspaceId, idempotencyKey])`.

**Verification:** Independently verified.

---

## 16. Test Execution Results

All commands were run against the disposable PostgreSQL database
`t3_6_test_1796814556` (65 applied migrations) or the monorepo test runner.

| Suite | Command (abbreviated) | Result |
|---|---|---|
| T3-6 lifecycle DB | `vitest run lib/documents/t3-6-lifecycle.db.test.ts --no-file-parallelism` | **22 passed** (1 file) |
| T3-6 unit | `pnpm --filter @paper-viewer/web test:t3-6-unit` | **20 passed** (5 files) |
| Document handlers + integration + audit + paper-file DB | `vitest run document-task-handlers.db.test.ts t3-4a-t3-5-integration.db.test.ts t3-4a-t3-5-integration.audit.db.test.ts paper-file-deletion.db.test.ts paper-file-replacement.db.test.ts` | **49 passed** (5 files) |
| Package DB suites | `vitest run generation chunk-persistence extraction-persistence embedding-metadata document-tenancy ocr-provenance` | **86 passed** (6 files) |
| Full web suite | `pnpm --filter @paper-viewer/web test` | **156 files passed, 35 skipped; 1262 tests passed, 333 skipped** |
| TypeScript (`@paper-viewer/db`) | `tsc -p tsconfig.json --noEmit` | clean |
| TypeScript (`@paper-viewer/web`) | `tsc -p tsconfig.json --noEmit` | clean |
| Production build | `dotenv -e .env -- pnpm --filter @paper-viewer/web build` | succeeded |
| Git whitespace | `git diff --check` | clean |

The 35 skipped test files / 333 skipped tests in the full web run are the
pre-existing database suites that require explicit disposable-database
environment variables; they were executed separately above.

Skipped tests are reported separately from passed tests. No test was modified to
make it pass.

**Verification:** Independently executed.

---

## 17. Findings by Severity

### P0 — Critical

None.

### P1 — High

None.

### P2 — Medium

#### F-01 — Status precedence contradicts approved `D-T36-05`

- **Severity:** P2
- **Affected:** `apps/web/lib/documents/document-processing-status.ts`,
  `deriveProcessingState` lines 96-120.
- **Scenario:** The current version is `READY` and a newer version's task is
  `PENDING`/`QUEUED`. The function returns `QUEUED`.
- **Evidence:** Independent invocation returned
  `READY_CURRENT+QUEUED_LATEST => QUEUED`. The approved record
  (`T3-6-PRODUCT-AND-ARCHITECTURE-DECISION-PROPOSAL.md` §5.5, lines 409-411)
  ranks `READY` above `QUEUED`. The implementation report §10 restates a
  different order without an approval record.
- **Impact:** The UI badge shows "Queued" for a usable document. `usable` and
  `currentVersion` remain correct; no data or security impact.
- **Reproduction:** `deriveProcessingState({hasDocument:true,
  currentStatus:"READY", latestStatus:"PENDING", latestRunStatus:null,
  latestTaskStatus:"PENDING"})`.
- **Recommended remediation:** Evaluate `currentReady` before `queued` (keeping
  `active` → `REPROCESSING`), or formally amend `D-T36-05` to the implemented
  order.
- **Blocks acceptance:** No, if accepted as a documented limitation; otherwise it
  is a contract deviation.

#### F-02 — Backfill does not recover a version created without a task

- **Severity:** P2
- **Affected:** `apps/web/lib/documents/document-lifecycle.ts`
  (`enqueuePaperFileProcessing` lines 265-294),
  `apps/web/lib/documents/document-backfill.ts` (`NOT EXISTS` lines 72-81),
  `apps/web/app/api/papers/route.ts` (`startDocumentProcessing` lines 318-345).
- **Scenario:** `createDocumentVersionForFile` commits, then
  `enqueueExtractionTask` fails (database error/connection loss). The version is
  `PENDING` with no task. The paper has a `DocumentVersion` with the same digest,
  so the discovery `NOT EXISTS` excludes it forever. Backfill never enqueues it.
- **Evidence:** Independent DB probe: `gapVersions` one `PENDING`,
  `gapExtractTasksForWorkspace: 0`, `gapPaperInDiscovery: false`; control paper
  `controlPaperInDiscovery: true`. The existing test
  "discovers only visible ACTIVE WORKSPACE resources..." also excludes a
  `PENDING` version.
- **Impact:** The document stays `NONE`/unusable until a manual reprocess or a
  re-upload. This contradicts the report's stated "bounded backfill is the
  recovery path" guarantee. No corruption or cross-tenant exposure.
- **Reproduction:** See the probe above; or create the same state and run
  `findBackfillCandidates`.
- **Recommended remediation:** Make version and task creation atomic (outbox or
  single transaction), or exclude only `READY` versions and exclude versions
  that already have an active/completed task, or add a reconciliation pass for
  untasked versions.
- **Blocks acceptance:** No, with an explicit limitation; a small remediation is
  recommended.

### P3 — Low

#### F-03 — Active-task dedupe ignores configuration identity

- **Affected:** `findActiveExtractionTask`
  (`document-lifecycle.ts:88-101`), `enqueueExtractionTask` (`:130-143`),
  `reprocessDocument` (`:420-448`).
- **Scenario:** A changed-configuration reprocess arrives while an older-config
  task is active; it returns `IN_PROGRESS` and does not enqueue the new config.
- **Impact:** The configuration change is deferred until the next request. Safe
  serialization; no corruption.
- **Remediation:** Include `configHash` in the active lookup or document the
  serialization.
- **Blocks acceptance:** No.

#### F-04 — Stable ordering can starve later candidates on persistent enqueue failure

- **Affected:** `document-backfill.ts:82-84` (`ORDER BY wp."id" ASC LIMIT`).
- **Scenario:** 25 candidates that fail permanently at enqueue occupy every
  batch, so later candidates are never reached.
- **Impact:** Theoretical; permanent enqueue failure is unlikely (DB outage fails
  the whole task; missing S3 config is handled by the route).
- **Remediation:** Cursor/round-robin selection or a failed-attempt backoff.
- **Blocks acceptance:** No.

#### F-05 — Chinese catalog shows English for the new processing surface

- **Affected:** `apps/web/messages/zh.json` (`processing.*`).
- **Impact:** Chinese users see English labels on the new component only.
- **Remediation:** Localization pass.
- **Blocks acceptance:** No; documented limitation.

#### F-06 — UI reprocess always forces a new run

- **Affected:** `apps/web/components/paper-processing-status.tsx:110`
  (`body: JSON.stringify({ force: true })`).
- **Impact:** Every click re-extracts even when unchanged, bypassing the
  endpoint's `NOOP` semantics. Cost/UX, not correctness.
- **Remediation:** Default to non-forced reprocess and expose force separately,
  or accept.
- **Blocks acceptance:** No.

#### F-07 — Settlement does not re-check chunk-set/run linkage

- **Affected:** `packages/db/src/document-lifecycle.ts:358-371`.
- **Scenario:** A hypothetical writer that sets the two pointers separately could
  leave a READY chunk set from a different run. Production only sets them
  atomically in `activateGeneration`.
- **Impact:** Defense-in-depth gap, not exploitable.
- **Remediation:** Assert `chunkSet.extractionRunId ===
  version.activeExtractionRunId`.
- **Blocks acceptance:** No.

#### F-08 — Non-monotonic `activateDocumentVersion` remains exposed

- **Affected:** `packages/db/src/extraction.ts:777-838`;
  `apps/web/lib/documents/extraction-runtime.ts:59-64`.
- **Impact:** No production caller; a future caller could move the pointer
  backwards. Latent footgun.
- **Remediation:** Remove, deprecate, or guard with the monotonic rule.
- **Blocks acceptance:** No.

#### F-09 — Same-day backfill retry after terminal failure is suppressed

- **Affected:** `apps/web/app/api/cron/document-backfill/route.ts:77-89`
  (`t3-6:backfill:<workspace>:<day>`).
- **Impact:** A terminally failed daily batch is not re-triggered the same day;
  the next day uses a new key. Operational, not correctness.
- **Remediation:** Include an attempt/run token or allow a manual re-trigger.
- **Blocks acceptance:** No.

#### F-10 — PRIVATE initial ingestion has no dedicated path

- **Affected:** `apps/web/lib/paper-access.ts:85-105`
  (`canMutatePaperForUser` is WORKSPACE-only);
  `apps/web/lib/background/workspace-guard.ts:111-148` (deferred guard is
  WORKSPACE-only); `download/route.ts` and `files/route.ts`.
- **Impact:** A PRIVATE resource that never had an S3 source cannot be
  initial-processed through the current ingest routes; `reprocessDocument`
  returns `STORAGE_UNSUPPORTED`. The owner can restore the scope, ingest, and
  re-privatize. Pre-existing L1a behavior; not an authorization bypass.
- **Remediation:** Add a PRIVATE-owner-aware ingestion path or document the
  limitation.
- **Blocks acceptance:** No.

---

## 18. Deferred Infrastructure Verification

The following were **not** exercised and remain infrastructure-dependent:

- Real S3/MinIO endpoint and object lifecycle.
- Live worker process, lease recovery and graceful shutdown in a deployed
  environment.
- Real Qdrant and embedding provider/model.
- Docling/OCR/VLM services.
- Browser-level end-to-end flow with real storage and worker.

All database, lifecycle, authorization, status, backfill and UI contracts were
exercised with real PostgreSQL and injected storage/parser boundaries. These
boundaries are verification limitations, not unresolved code gaps.

**Verification status:** Not verified (infrastructure).

---

## 19. Acceptance Decision

**Verdict: `CONDITIONAL PASS`.**

Rationale:

- No P0 or P1 finding exists. Cross-tenant access, PRIVATE authorization, source
  integrity, current-pointer corruption and historical retention were all
  independently verified.
- Two P2 findings exist. `F-02` is a genuine reliability gap in the stated
  backfill recovery guarantee; `F-01` is a status-contract deviation. Neither
  corrupts data or bypasses authorization, but neither is covered by the
  approved decisions as delivered.
- The remaining P3 findings are non-blocking and can be accepted as documented
  limitations.

### Invariant verification summary

| # | Invariant | Status |
|---|---|---|
| 1 | Branch/HEAD/baseline correct; working tree preserved | Independently verified |
| 2 | No schema/migration/enum change | Independently verified |
| 3 | All ingestion paths converge on the canonical service | Independently verified |
| 4 | Document identity idempotent by `(workspace, paper)` | Independently verified |
| 5 | Version allocation serialized and unique | Independently verified |
| 6 | Same bytes reuse; new bytes new version | Independently verified |
| 7 | No current version without READY + SUCCEEDED run + READY chunk set | Independently verified |
| 8 | Current selection monotonic | Independently verified |
| 9 | Failed/no-text never displace a usable current version | Independently verified |
| 10 | Embedding readiness does not gate | Independently verified |
| 11 | Generation activation and current selection separate | Independently verified |
| 12 | Reprocess no-op unless forced; force/config/new-bytes semantics | Independently verified |
| 13 | Failed reprocess preserves active generation; history retained | Independently verified |
| 14 | Source `PaperFile` required; referenced rows/objects retained; Blob typed unsupported | Independently verified |
| 15 | Single BackgroundTask queue; duplicate/lease/retry safe | Independently verified |
| 16 | WORKSPACE/PRIVATE authorization matrix and worker guard | Independently verified |
| 17 | Status GET read-only, no-store, tenant-safe, extraction/embedding separate | Independently verified, with `F-01` precedence deviation |
| 18 | Backfill bounded, WORKSPACE-visible only, excludes PRIVATE/ARCHIVED/source-less, idempotent, failure-isolated | Independently verified |
| 19 | Backfill recovers every enqueue failure / resumes after an untasked version | **Failed (`F-02`)** |
| 20 | No cross-Workspace access | Independently verified |

**18 of 20 invariants fully pass; invariant 17 passes the read-only, tenant-safe
and extraction/embedding separation requirements but carries the `F-01`
precedence deviation; invariant 19 fails for the untasked-version window.**

### Formal acceptability

T3-6 is **not** formally acceptable on an unconditional `PASS`. It is acceptable
for the approved S3/MinIO-only scope only if `F-01` and `F-02` are explicitly
accepted as limitations or remediated. A remediation mission is recommended; it
is small and does not require a schema change.

---

## 20. Recommended Next Actions

1. **Remediate `F-02` (recommended).** Either make version and extraction-task
   creation atomic, or change backfill discovery to exclude only `READY`
   versions plus versions with an active/completed task, or add a reconciliation
   for `PENDING` versions with no task. Add a regression test for the
   enqueue-failure-after-version-creation window.
2. **Resolve `F-01`.** Either align `deriveProcessingState` with the approved
   precedence (`READY` above `QUEUED`) or formally amend `D-T36-05` to the
   implemented order. Add a unit test for `READY current + QUEUED latest`.
3. **Decide `F-03` and `F-06`.** Document the active-task configuration
   serialization, and decide whether the UI should offer a non-forced reprocess.
4. **Accept or schedule `F-04`, `F-05`, `F-07`, `F-08`, `F-09`, `F-10`** as
   documented low-severity limitations. None blocks the approved scope.
5. **Record the infrastructure boundaries** (S3/MinIO, worker, Qdrant, Docling,
   embedding, browser E2E) in the deployment notes.
6. **Re-audit** only the changed behavior after remediation; the rest of the
   implementation is independently accepted.

No source, test, schema, migration or configuration change was made by this
audit. No commit, push, merge or stage occurred. The branch and HEAD are
unchanged, and this report is the only new file.

---

## Appendix A — Commands and evidence index

Key commands executed (abridged):

```
git branch --show-current
git rev-parse HEAD
git merge-base --is-ancestor ce7e81f... HEAD
git status --porcelain=v1
git diff --check
T3_6_TEST_DATABASE_URL=... vitest run lib/documents/t3-6-lifecycle.db.test.ts --no-file-parallelism
pnpm --filter @paper-viewer/web test:t3-6-unit
vitest run document-task-handlers.db.test.ts t3-4a-t3-5-integration.db.test.ts \
  t3-4a-t3-5-integration.audit.db.test.ts paper-file-deletion.db.test.ts \
  paper-file-replacement.db.test.ts
vitest run generation.db.test.ts chunk-persistence.db.test.ts \
  extraction-persistence.db.test.ts embedding-metadata.db.test.ts \
  document-tenancy.db.test.ts ocr-provenance.db.test.ts
pnpm --filter @paper-viewer/web test
pnpm --filter @paper-viewer/db exec tsc -p tsconfig.json --noEmit
pnpm --filter @paper-viewer/web exec tsc -p tsconfig.json --noEmit
dotenv -e .env -- pnpm --filter @paper-viewer/web build
```

Independent probes:

- `deriveProcessingState` invocation (status precedence).
- `/tmp/opencode/probe-backfill.cjs` against the disposable database
  (untasked-version backfill exclusion).

## Appendix B — Files inspected

Core: `packages/db/src/document-lifecycle.ts`,
`packages/db/src/generation.ts`, `packages/db/src/extraction.ts`,
`packages/db/src/chunking.ts`, `packages/db/prisma/schema.prisma`,
`packages/db/prisma/migrations/20261205120000_t3_2_extraction_persistence`,
`20261205130000_t3_2_extraction_remediation`,
`20261206120000_t3_3_chunk_persistence`.

Web: `apps/web/lib/documents/document-lifecycle.ts`,
`document-processing-status.ts`, `document-backfill.ts`,
`document-backfill-handler.ts`, `document-task-handlers.ts`,
`document-task-types.ts`, `extraction-config.ts`,
`apps/web/lib/background/{store,worker,handlers,task-types,workspace-guard,sanitize}.ts`,
`apps/web/lib/paper-access.ts`, `apps/web/lib/private-storage.ts`,
`apps/web/lib/paper-file-deletion.ts`, `apps/web/lib/paper-file-replacement.ts`,
`apps/web/lib/pdf-snapshot.ts`,
`apps/web/app/api/papers/route.ts`,
`apps/web/app/api/papers/[paperId]/{download,reprocess}/route.ts`,
`apps/web/app/api/w/[workspaceId]/files/route.ts`,
`apps/web/app/api/w/[workspaceId]/papers/[paperId]/processing/route.ts`,
`apps/web/app/api/cron/document-backfill/route.ts`,
`apps/web/components/paper-processing-status.tsx`,
`apps/web/components/paper-workspace.tsx`,
`apps/web/app/(dashboard)/papers/[paperId]/page.tsx`,
`apps/web/scripts/task-worker.ts`, `apps/web/messages/{en,zh}.json`,
`vercel.json`.

Tests: `t3-6-lifecycle.db.test.ts`, `document-processing-status.test.ts`,
`paper-processing-status.test.tsx`, reprocess/status/backfill route tests,
`workspace-guard.test.ts`, `document-task-handlers.db.test.ts`,
`t3-4a-t3-5-integration*.db.test.ts`, `paper-file-*.db.test.ts`,
package DB suites.
