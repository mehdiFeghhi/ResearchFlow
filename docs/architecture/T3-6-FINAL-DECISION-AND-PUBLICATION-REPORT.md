# T3-6 Final Decision and Publication Report

**Status:** `PUBLISHED` (documentation only)
**Date:** 2026-12-09
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**Pre-publication baseline:** `75921c412e3744433b5ff62f46f9aabf30518cd3`
**Decision record:** `docs/architecture/T3-6-PRODUCT-AND-ARCHITECTURE-DECISION-PROPOSAL.md` (approved)
**Readiness audit:** `docs/architecture/T3-6-READINESS-AUDIT.md`

> **No T3-6 runtime implementation occurred in this mission.** No application
> source, test, Prisma schema, migration, runtime configuration or dependency was
> changed. This report and the associated decision documents are documentation
> only.

---

## 1. Executive Summary

The ten T3-6 product and architecture decisions (`D-T36-01`–`D-T36-10`) are
finalized. Seven required explicit product/architecture approval
(`D-T36-01`, `-02`, `-03`, `-04`, `-06`, `-07`, `-08`) and three are accepted
engineering designs (`D-T36-05`, `-09`, `-10`). No decision remains blocked.

The approved T3-6 scope is **upload/reprocess/status integration + lazy backfill**,
including `Document`/`DocumentVersion` creation, current-version selection,
reprocessing semantics, bounded lazy backfill, a read-only status contract,
PRIVATE/WORKSPACE authorization, minimal UI, and historical retention.

The canonical decisions are recorded once in
`T3-6-PRODUCT-AND-ARCHITECTURE-DECISION-PROPOSAL.md`; other authoritative
documents carry concise references only. **No schema change and no migration are
required** under the approved S3/MinIO-only (Option A) scope. **D-31 is deferred to
T3-7.** T3-7 (retrieval), T3-8 (Citation), and T4-4 (Conversation) remain
downstream and out of scope.

## 2. Verified Git Baseline

Captured before any documentation change:

```
branch:            feat/t3-3-chunk-persistence
HEAD:              75921c412e3744433b5ff62f46f9aabf30518cd3
upstream:          origin/feat/t3-3-chunk-persistence @ 75921c412e...
divergence:        0 ahead / 0 behind
staged:            0
modified tracked:  10 (pre-existing concurrent work)
untracked:         25 entries (pre-existing; docs/product/, services/, benchmarks)
git diff --check:  clean
```

The expected baseline `75921c4` is an ancestor of `HEAD` and equals `HEAD`. The
pre-existing concurrent work (Qdrant/D-38 and T3-4a addendum edits plus untracked
`docs/product/`, `services/`, and benchmark files) was preserved. `docs/product/`
retains its four files and was not modified.

## 3. Final Decision Register

| ID | Decision | Final status | Authority |
|---|---|---|---|
| `D-T36-01` | Document/Version lifecycle ownership and current-version rule | `APPROVED` | Product + architecture |
| `D-T36-02` | Reprocessing semantics | `APPROVED` | Product + architecture |
| `D-T36-03` | Lazy backfill scope/strategy and D-31 disposition | `APPROVED` | Product + ops |
| `D-T36-04` | Storage backend compatibility (Option A: S3/MinIO) | `APPROVED` | Architecture + ops |
| `D-T36-05` | Processing status contract | `ENGINEERING DESIGN — ACCEPTED` | Engineering |
| `D-T36-06` | PRIVATE resource reprocessing authorization | `APPROVED` | Product + security |
| `D-T36-07` | UI scope | `APPROVED` | Product |
| `D-T36-08` | Historical version/citation acceptance wording | `APPROVED` | Architecture |
| `D-T36-09` | Reprocess/backfill safety limits | `ENGINEERING DESIGN — ACCEPTED` | Engineering |
| `D-T36-10` | `NO_EXTRACTABLE_TEXT` and current-version behavior | `ENGINEERING DESIGN — ACCEPTED` | Engineering |

Vercel Blob document processing is `DEFERRED — OUTSIDE T3-6`. D-31 is
`DEFERRED — OUTSIDE T3-6 (to T3-7)`. No decision is `BLOCKED`.

## 4. Approved Decision Details

### D-T36-01 — Lifecycle ownership (`APPROVED`)

T3-6 owns one canonical lifecycle orchestration service for `Document` and
`DocumentVersion` creation, processing enqueue, current-version selection,
reprocess, and backfill. Version allocation is serialized by a
`pg_advisory_xact_lock` on the Document with `@@unique([documentId, version])` as
backstop. `activateGeneration` (generation pointer) and
`activateDocumentVersion` (current pointer) remain separate.

READY eligibility for current selection requires **all** of: `status = READY`;
non-null `activeExtractionRunId` referencing a `SUCCEEDED` run of the same
workspace/version; non-null `activeChunkSetId` referencing a `READY` `ChunkSet` of
the same workspace/version; and the version is newer than the current version (or
none is current). Selection is monotonic by version; an older late-finishing
attempt never displaces a newer current version. Embedding readiness never gates
selection.

### D-T36-02 — Reprocessing semantics (`APPROVED`)

Same bytes + same config + successful → idempotent no-op unless forced. Same bytes
forced or changed config → new `ExtractionRun`/`ChunkSet` on the same
`DocumentVersion`, activated only on success, prior generation retained. New bytes
→ new immutable `DocumentVersion`. Failed prior → new retry run on the same
version, failed run retained. `NO_EXTRACTABLE_TEXT` prior → reprocess permitted.
Idempotency key includes workspace, version, `sha256`, and `configHash`; forced
requests add an explicit nonce. Historical runs/chunk sets are never destroyed.

### D-T36-03 — Lazy backfill and D-31 (`APPROVED`)

Eligible = `WorkspacePaper.state = visible` AND `LibraryResource.state = ACTIVE`
AND `accessScope = WORKSPACE` AND a valid S3 `PaperFile` AND not already a `READY`
`DocumentVersion` with the same `sha256`. Excludes PRIVATE, ARCHIVED, missing
source, and legacy cache as canonical data. Bounded scheduled batches (≤25 per
Workspace per run) plus optional authorized on-demand; idempotent, resumable,
per-item failure-isolated; same activation rule; never replaces a valid current
version with incomplete output. **D-31 legacy `PaperFileExtract` bridge deferred to
T3-7.**

### D-T36-04 — Storage backend (`APPROVED`, Option A)

Every `DocumentVersion` references a canonical `PaperFile` whose immutable
content-addressed bytes are readable through the S3-compatible abstraction.
Referenced rows cannot be deleted (`onDelete: Restrict`). Blob-only ingestion does
not enter the pipeline silently; it returns a typed unsupported state. Document
Intelligence requires correctly configured S3-compatible storage (MinIO or
another provider). Vercel Blob support is deferred to a separate storage mission;
no partial Blob adapter and no `storageBackend` field. **No schema change.**

### D-T36-05 — Status contract (`ENGINEERING DESIGN — ACCEPTED`)

Read-only `GET /api/w/[workspaceId]/papers/[paperId]/processing`; tenant-safe
authorization; foreign/missing → 404; `no-store`; no writes. Distinguishes current
version, latest version, latest run, active run, active chunk set, latest task, and
embedding generation. Extraction and embedding readiness are separate; a delayed
embedding sync never marks the document failed.

### D-T36-06 — PRIVATE authorization (`APPROVED`)

WORKSPACE active: member read, OWNER/ADMIN reprocess. WORKSPACE archived: read,
no reprocess. PRIVATE: owner-only read and reprocess; no OWNER/ADMIN override;
non-owner → 404. Foreign → 404. Implemented through a dedicated
`canProcessPaperForUser` predicate reusing the L1a resolver.

### D-T36-07 — UI scope (`APPROVED`)

Status badge, current-version indicator, authorized reprocess action, sanitized
error/retry feedback, and polling on existing paper/document surfaces only. No
redesign of Research Journey, Project Manager, Task Manager, Library IA, Knowledge
Graph, chat, or retrieval UI.

### D-T36-08 — Historical retention (`APPROVED`)

Immutable versions; retained `ExtractionRun`/`ChunkSet`/`DocumentChunk`; stable
chunk IDs; success-only pointer flips; no deletion of referenced `PaperFile`.
Approved acceptance statement: *"Historical document versions, extraction runs,
chunk sets, and chunk identities remain retained and addressable after replacement
or reprocessing, preserving the canonical substrate required by future citation
resolution."* Citation resolution is T3-8.

### D-T36-09 — Safety limits (`ENGINEERING DESIGN — ACCEPTED`)

Reuse `BackgroundTask` (claim/lease/stale reclaim/backoff/`maxAttempts`),
`ExtractionRun` idempotency, Workspace isolation, and advisory locks. One logical
job per target; duplicate returns existing/`409`; backfill ≤25 per Workspace per
run; retries bounded; no second queue. Missing general HTTP rate limiting is a
documented operational limitation.

### D-T36-10 — `NO_EXTRACTABLE_TEXT` (`ENGINEERING DESIGN — ACCEPTED`)

The no-text version is retained but never becomes current; the previous usable
version stays; first-version no-text leaves `currentVersionId` null and
`usable = false`; reprocess is permitted; no fabricated chunks/READY; no new enum.

## 5. Canonical T3-6 Lifecycle Contract

`PaperFile (immutable S3 bytes)` → `Document` (one per workspace+paper) →
`DocumentVersion vN (PENDING)` → `PROCESSING` (`document.extract`) → `READY`
(`activateGeneration` sets `activeExtractionRunId` + `activeChunkSetId`, and plans
embeddings in the same transaction) → eligible current selection
(`activateDocumentVersion` only if `vN` is newer and READY). `FAILED` and
`NO_EXTRACTABLE_TEXT` are retained and never current. Embedding sync is
asynchronous and never blocks or reverses readiness. All ingestion entry points
converge on the single orchestration service.

## 6. Storage and Retention Contract

A `DocumentVersion` always references exactly one immutable `PaperFile` with a
content-addressed S3 object and matching `sha256`. `PaperFile.objectKey` is unique;
referenced rows are never deleted (`onDelete: Restrict`). New bytes create a new
`PaperFile` and version; identical bytes may reuse the row. Tenant isolation is
enforced by composite FKs and workspace-filtered reads. Vercel Blob is not a valid
T3-6 source under Option A.

## 7. Reprocessing and Backfill Contract

Reprocessing: same bytes → same version (new run/chunk set); new bytes → new
version; idempotent unless forced; failed attempts preserve the active generation;
historical runs/chunk sets retained. Backfill: bounded, scheduled (+ optional
on-demand), idempotent, resumable, workspace-isolated, visible WORKSPACE only,
per-item failure-isolated, and never destructive.

## 8. Authorization Matrix

| Action | WORKSPACE ACTIVE | WORKSPACE archived | PRIVATE owner | PRIVATE non-owner | Foreign |
|---|---|---|---|---|---|
| Read status | member | member | owner | 404 | 404 |
| Reprocess | owner/admin | denied | owner | denied | 404 |
| Backfill | system, visible only | excluded | excluded | excluded | excluded |

## 9. Status API Contract

Read-only paper-scoped `GET`; `no-store`; member read with PRIVATE-owner
restriction; `404` for foreign/missing; extraction and embedding readiness kept
separate; `usable` depends only on a `READY` current version; polling while
processing; never enqueues or activates.

## 10. Historical Data Guarantees

Historical `DocumentVersion`, `ExtractionRun`, `ChunkSet`, and `DocumentChunk`
rows are retained and addressable by canonical ID after replacement or
reprocessing. T3-6 does not mutate or delete them. Current selection does not
invalidate historical identity. This preserves the substrate T3-8 will consume.

## 11. UI Scope

Minimal badge, current-version indicator, authorized reprocess action, sanitized
error/retry feedback, polling while processing. No broader redesign. API-only
delivery is acceptable if the UI slice is deferred.

## 12. Schema and Migration Impact

**None under the approved Option A.** The existing `Document`,
`DocumentVersion`, `PaperFile` (required `paperFileId`, `onDelete: Restrict`),
pointers, statuses (`PENDING|PROCESSING|READY|FAILED|NO_EXTRACTABLE_TEXT`),
`BackgroundTask` (unique `(workspaceId, idempotencyKey)`), and triggers support the
contract. No new enum is needed. Blob support (Option B) is deferred and would be a
separate storage mission (possibly an additive `storageBackend` column).

## 13. Cross-Decision Consistency Audit

All twelve invariants pass, except the explicit Option A limitation:

| # | Invariant | Result |
|---|---|---|
| 1 | Failed new version cannot displace a valid current version | PASS |
| 2 | Failed reprocess cannot destroy the active generation | PASS |
| 3 | Embedding failure cannot invalidate a valid extracted version | PASS |
| 4 | Every version has an immutable, retrievable source identity | PASS (S3) |
| 5 | A referenced `PaperFile` cannot be deleted prematurely | PASS (`Restrict`) |
| 6 | Cross-Workspace access remains impossible | PASS (composite FKs + filters) |
| 7 | Workspace administrators cannot bypass PRIVATE ownership | PASS |
| 8 | Backfill is bounded, resumable, and idempotent | PASS |
| 9 | Historical versions/chunks remain addressable | PASS |
| 10 | All ingestion entry points converge on one service | PASS (contract; implementation discipline required) |
| 11 | Status reads never enqueue work | PASS |
| 12 | OCR failure / no-text outcomes are represented honestly | PASS |
| 13 | No T3-7/T3-8/T4-4 scope leaked into T3-6 | PASS |
| 14 | Vercel Blob deployments process documents | **NO** — explicit, documented Option A limitation |

No critical invariant fails. The only unguaranteed invariant is Blob-based document
processing, which is deliberately deferred.

## 14. Updated Documentation Inventory

Mission-owned changes:

- `docs/architecture/T3-6-PRODUCT-AND-ARCHITECTURE-DECISION-PROPOSAL.md` — finalized
  into the approved canonical decision record (all ten decisions, contract,
  lifecycle, storage, auth, status, history, limits, schema, consistency, approval
  record, milestones).
- `docs/architecture/PHASE-3-ARCHITECTURE-DECISION-REPORT.md` — additive T3-6
  decision-finalization note before §10.3; supersedes the "old citations resolve"
  acceptance phrase with the approved wording; D-31 status marked deferred to
  T3-7.
- `docs/architecture/P0-product-decisions.md` — new §0G T3-6 approval record, a
  register pointer after the `D-47` row, and the approved scope boundaries.
- `docs/architecture/DEVELOPMENT_ROADMAP.md` — T3-6 decision-finalization status
  line (approved, scope, S3-only, no schema change, D-31 deferred, downstream
  boundaries).
- `docs/architecture/T3-6-READINESS-AUDIT.md` — finalized-decisions addendum;
  historical analysis preserved unchanged.
- `docs/architecture/PHASE-2-3-DEPENDENCY-RECOVERY-AUDIT.md` — historical
  numbering notice marking the old "T3-6 = embeddings" reference superseded by
  `PHASE-3` (embeddings = T3-5/T3-5a); historical conclusions preserved.
- `docs/architecture/T3-6-FINAL-DECISION-AND-PUBLICATION-REPORT.md` — this report.

Deliberately **not** modified: `ARCHITECTURAL_DECISIONS.md`, `DATA_MODEL.md`,
`DOCUMENT_INTELLIGENCE.md`, `IMPLEMENTATION_PLAN.md`, `SYSTEM_ARCHITECTURE.md`
(their concurrent D-38/T3-4a edits are pre-existing work, and their T3-6 sequence
was already consistent). No duplicate competing decision source was created.

## 15. Deferred Work

- **D-31** legacy `PaperFileExtract` retrieval bridge → **T3-7**.
- Vercel Blob document-processing compatibility → separate storage architecture
  mission.
- **T3-7** retrieval v2 (canonical chunks + Qdrant search + RRF).
- **T3-8** Citation schema + resolver.
- **T4-4** Conversation migration.
- Real Qdrant, production embedding model, Docling/OCR, live worker, and Vercel
  Blob extraction verification.

## 16. Risks and Limitations

- **P1:** Vercel Blob deployments cannot process documents until Option B is
  delivered; must be documented operationally.
- **P2:** backfill burst load and worker concurrency; mitigated by ≤25-item
  batches and lease/retry.
- **P2:** no general HTTP rate limiter; duplicate protection relies on idempotency
  and conflict handling.
- **P2:** worker is optional; status may stall without a worker; health does not
  report worker/Qdrant health.
- **P2:** embedding status may lag the daily reconciliation schedule.
- Real-infrastructure verification (Qdrant/model/Docling/OCR/worker/Blob) remains
  outstanding.

## 17. Test/Validation Evidence

This mission changed documentation only. Validation performed:

- `git diff --check` clean (staged and working tree).
- English-only check passed for every changed document (no Arabic/Persian/CJK
  script).
- All referenced architecture/source paths exist (spot-checked).
- Isolated staging verified: the three authoritative files with concurrent
  pre-existing edits were staged as `HEAD + T3-6 additions` only; the concurrent
  changes remain unstaged and preserved (their unstaged diff contains zero T3-6
  marker additions).
- Decision IDs (`D-T36-01`–`D-T36-10`) and cross-references checked; D-31 deferral
  and T3-7/T3-8/T4-4 boundaries confirmed.
- `docs/product/` confirmed untouched (four files).

No database, migration, application test suite, or runtime was executed, because
no code changed. Earlier readiness evidence (65 migrations, targeted/full suites,
lint) remains the last runtime evidence and is not re-claimed here.

## 18. Commit and Push Evidence

**Commit 1 — finalized decisions**

```
7dfca8a6ff1e4867b0fab7a6e5aabb9e34cda802
docs(architecture): finalize T3-6 product and architecture decisions
4 files changed, 820 insertions(+), 1 deletion(-)
  docs/architecture/DEVELOPMENT_ROADMAP.md
  docs/architecture/P0-product-decisions.md
  docs/architecture/PHASE-3-ARCHITECTURE-DECISION-REPORT.md
  docs/architecture/T3-6-PRODUCT-AND-ARCHITECTURE-DECISION-PROPOSAL.md
```

**Commit 2 — publication evidence (this report + audit updates)**

This report is introduced by the second commit together with the readiness-audit
addendum and the historical-numbering notice. Its hash, and the final
synchronization with `origin/feat/t3-3-chunk-persistence`, are recorded in the
mission's final response after the push (a commit cannot contain its own hash
without amending, and history rewriting is prohibited).

**Push target:** `origin/feat/t3-3-chunk-persistence` only. No force-push, no
merge to main, no history rewrite. If the remote advanced concurrently, the
publication would pause and report; otherwise the two documentation commits are
pushed and the local branch is synchronized with upstream.

**Preservation:** all pre-existing modified and untracked files remain; the
concurrent edits to the three authoritative files are unstaged and preserved.
