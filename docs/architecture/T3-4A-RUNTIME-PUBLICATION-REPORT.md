# T3-4a Runtime Publication Report

**Status:** `PUBLISHED — T3-4a RUNTIME COMPLETE`
**Date:** 2026-12-09
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**Published baseline:** `b71bf36aff1228b9d2ebc5ca0ebc1b5583e6ff1a`

---

## 1. Publication verdict

**`PUBLISHED — T3-4a RUNTIME COMPLETE`.**

The complete T3-4a Document Intelligence runtime dependency closure was published
as a coherent, independently buildable and testable change. No T3-5/T3-5a
integration-specific code, no `docs/product/`, no benchmarks, no `services/`, and
no shared decision-register edits were published.

This report and the T3-4a acceptance evidence are included in the documentation
commit.

## 2. Starting Git state

```
branch:     feat/t3-3-chunk-persistence
HEAD:       b71bf36aff1228b9d2ebc5ca0ebc1b5583e6ff1a
upstream:   origin/feat/t3-3-chunk-persistence @ b71bf36aff1228b9d2ebc5ca0ebc1b5583e6ff1a
divergence: 0 ahead / 0 behind
staged:     0
modified:   25 tracked files
untracked:  66 entries (including docs/product/)
```

Remote was re-fetched before the documentation commit and remained at
`b71bf36`; it had not advanced.

## 3. Final Git state

```
commits added: 3
```

| # | Commit | Message |
|---|---|---|
| 1 | `62c3de1` | `feat(documents): add T3-4a extraction and generation persistence` |
| 2 | `0db39b9` | `feat(documents): implement hybrid document intelligence runtime` |
| 3 | `cd06b0c` | `docs(architecture): publish T3-4a acceptance evidence` |
| 4 | verification update | `docs(architecture): record T3-4a runtime publication verification` |

After commit 3 the branch was pushed to `origin/feat/t3-3-chunk-persistence`
(`b71bf36..cd06b0c`, no force). HEAD and upstream were verified equal at
`cd06b0c` with `0 0` divergence. This verification update is pushed as a
follow-up documentation commit; the final HEAD is the top entry of `git log`.

## 4. Complete T3-4a dependency manifest

### Commit 1 — database and core extraction foundation

| Path | Status before | Role |
|---|---|---|
| `packages/core/src/page-extraction.ts` | untracked | Pure page/provenance primitives |
| `packages/core/tests/page-extraction.test.ts` | untracked | Pure provenance tests |
| `packages/core/package.json` | modified | `./page-extraction` export |
| `packages/db/src/extraction.ts` | modified | T3-4a extraction persistence helpers |
| `packages/db/src/generation.ts` | untracked (isolated) | Atomic generation activation (T3-4a-only) |
| `packages/db/tests/generation.db.test.ts` | untracked | Activation/invariant tests |
| `packages/db/tests/ocr-provenance.db.test.ts` | untracked | OCR provenance DB tests |
| `packages/db/prisma/schema.prisma` | modified | `NO_EXTRACTABLE_TEXT`, `PageTextSource`, OCR/heading fields |
| `packages/db/prisma/migrations/20261208130000_t3_4a_ocr_provenance` | untracked | OCR provenance migration |
| `packages/db/prisma/migrations/20261208140000_t3_4a_docling_structure` | untracked | Docling structural migration |
| `packages/db/prisma/migrations/20261208150000_t3_4a_run_engine_discovery` | untracked | Engine/discovery migration |
| `packages/db/package.json` | modified | `./generation` export + T3-4a test scripts |

### Commit 2 — document runtime and worker

| Path | Status before | Role |
|---|---|---|
| `apps/web/lib/documents/page-extraction.ts` (+ test) | untracked | Page-aware unpdf adapter |
| `apps/web/lib/documents/extraction-strategy.ts` (+ test) | untracked | FAST_TEXT / STRUCTURED / STRUCTURED_WITH_OCR selection |
| `apps/web/lib/documents/endpoint-policy.ts` | untracked | Outbound URL/SSRF policy |
| `apps/web/lib/documents/docling/*` | untracked | Docling client, config, normalization, provider, types (+ tests) |
| `apps/web/lib/documents/ocr/*` | untracked | OCR configuration and types (+ test) |
| `apps/web/lib/documents/generation-observer.ts` | untracked | Activation observability |
| `apps/web/lib/documents/generation-runtime.ts` | untracked (isolated) | Activation runtime binding (T3-4a-only) |
| `apps/web/lib/documents/document-task-handlers.ts` | untracked (isolated) | `document.extract` / `document.chunk` handlers (T3-4a-only) |
| `apps/web/lib/documents/document-task-handlers.db.test.ts` | untracked | Handler DB tests |
| `apps/web/lib/env.ts` | modified | Extraction/Docling/OCR configuration |
| `apps/web/lib/private-storage.ts` | modified | Pinned PaperFile byte reader |
| `apps/web/lib/background/task-types.ts` | modified | Document task registration |
| `apps/web/lib/logging/types.ts` | modified (isolated) | T3-4a events only |
| `apps/web/scripts/task-worker.ts` | modified | Handler registration |
| `apps/web/package.json` | modified (isolated) | `test:document-handlers-db` only |
| `.env.example` | modified | T3-4a deployment variables |
| `.github/workflows/ci.yml` | modified | `T3_4A_TEST_DATABASE_URL` |

### Commit 3 — documentation

- `docs/architecture/T3-4A-DOCUMENT-INTELLIGENCE-IMPLEMENTATION-REPORT.md`
- `docs/architecture/T3-4A-DOCUMENT-INTELLIGENCE-INDEPENDENT-ACCEPTANCE-AUDIT.md`
- `docs/architecture/T3-4A-FINAL-INDEPENDENT-ACCEPTANCE-AUDIT.md`
- `docs/architecture/T3-4A-P2-REMEDIATION-IMPLEMENTATION-REPORT.md`
- `docs/architecture/T3-4A-P2-REMEDIATION-INDEPENDENT-RE-AUDIT.md`
- `docs/architecture/T3-4A-SCOPE-AND-READINESS-REPORT.md`
- `docs/architecture/OCR-INTEGRATION.md`
- `docs/architecture/T3-4A-OCR-INTEGRATION-IMPLEMENTATION-REPORT.md`
- `docs/architecture/T3-4A-OCR-DOCLING-INTEGRATION-IMPLEMENTATION-REPORT.md`
- `docs/architecture/T3-4A-RUNTIME-PUBLICATION-REPORT.md` (this report)

## 5. Explicit T3-5 exclusions

| Excluded | Reason | Handling |
|---|---|---|
| `packages/db/src/embeddings.ts` | T3-5 transaction-aware planning, advisory lock, outbox backfill | Kept at published HEAD content (not staged) |
| `apps/web/lib/embedding/reconcile.ts` | T3-4a/T3-5 reconciliation backfill | Kept at published HEAD content (not staged) |
| `apps/web/lib/documents/document-task-handlers.ts` integration hook | Transactional embedding planning | Removed from staged version |
| `packages/db/src/generation.ts` `afterActivation` | T3-5 planning hook | Removed from staged version |
| `apps/web/lib/documents/generation-runtime.ts` options passthrough | T3-5 hook options | Removed from staged version |
| `apps/web/lib/logging/types.ts` `EMBEDDING_GENERATION_NOT_CONFIGURED` | Integration-only event | Omitted from staged version |
| `apps/web/lib/documents/t3-4a-t3-5-integration*.db.test.ts` | Integration tests | Not published |
| `docs/architecture/T3-4A-T3-5-INTEGRATION-*` | Integration acceptance/publication reports | Not published |
| `docs/architecture/D-38-T3-5-T3-5A-END-TO-END-DELIVERY-REPORT.md` local note | T3-5 integration note | Not published |
| `package.json` benchmark script | Benchmark | Excluded |
| `apps/web/package.json` `benchmark:extraction` | Benchmark | Removed from staged version |
| `apps/web/scripts/benchmark-extraction.ts`, `T3-4A-OCR-DOCLING-INTEGRATION-BENCHMARK.md` | Benchmark | Not published |
| `services/` | External Python sidecar, not a Node build/test dependency | Not published (documented limitation) |
| `docs/product/` | Out of scope | Untouched |
| Shared decision-register edits (`ARCHITECTURAL_DECISIONS.md`, `P0-product-decisions.md`, `PHASE-3-ARCHITECTURE-DECISION-REPORT.md`, `DATA_MODEL.md`, `DOCUMENT_INTELLIGENCE.md`, others) | Mixed T3-4a and T3-5/Qdrant amendments | Not published |

## 6. Mixed-file isolation procedure

Four tracked/untracked files mixed T3-4a with T3-5 integration or benchmark
content. Their working-tree versions were left untouched; staged blobs were
constructed separately and written with `git hash-object -w` +
`git update-index --cacheinfo`.

1. **`packages/db/src/generation.ts`** — removed `ActivateGenerationOptions`,
   the `afterActivation` callback, the extra `Prisma.TransactionClient` import
   usage, and the integration-only transaction options. The activation logic is
   unchanged.
2. **`apps/web/lib/documents/generation-runtime.ts`** — removed the options
   parameter and passthrough.
3. **`apps/web/lib/documents/document-task-handlers.ts`** — removed the
   embedding-planning imports, dependency fields, `EmbeddingPlanOutcome`,
   `planEmbeddingInActivation`, `embeddingPlanResult`,
   `logEmbeddingPlanOutcome`, the `afterActivation` block, and the embedding
   result fields. Extraction, Docling, OCR, chunking, activation, tenancy and
   retry behavior are unchanged.
4. **`apps/web/lib/logging/types.ts`** — removed only
   `EMBEDDING_GENERATION_NOT_CONFIGURED`.
5. **`apps/web/package.json`** — removed only `benchmark:extraction`.

Verification of the committed blobs:

- Staged `document-task-handlers.ts` contains **0** references to
  `planEmbedding`, `EmbeddingPlanOutcome`, or `embeddingOutcome`.
- Staged `generation.ts` contains **0** references to `afterActivation` or
  `ActivateGenerationOptions`.
- Staged `logging/types.ts` contains **0** references to
  `EMBEDDING_GENERATION_NOT_CONFIGURED`.
- Staged `apps/web/package.json` contains **0** references to `benchmark`.
- Each committed blob hash equals the independently validated reconstructed
  blob hash.

Because the working-tree files still contain the integration/benchmark content,
they remain modified relative to the new HEAD. This is intentional preservation.

## 7. Migration and schema evidence

- Published baseline has **62** migration directories; the proposed T3-4a
  addition has **65**.
- No existing migration was edited, renamed, reordered, or removed.
- No T3-5 migration was added; `20261208160000_t3_5_embedding_metadata` remains
  exactly as published.
- `prisma validate` succeeds on the proposed schema.
- Composite tenant constraints and foreign keys are preserved; T3-4a DB tests
  exercise them.

Two disposable PostgreSQL deployment scenarios were executed:

1. **Fresh full chain:** all 65 migrations applied in order; schema up to date.
2. **Published-then-T3-4a:** the 62 published migrations were applied first, then
   the three earlier-timestamped T3-4a migrations were added and
   `prisma migrate deploy` applied them successfully
   (`20261208130000`, `20261208140000`, `20261208150000`); final status
   `65 migrations found`, schema up to date.

Prisma Client was current for the exact schema under test; the schema is
byte-identical to the one used to generate it.

## 8. Staged diff summary

| Commit | Files | Insertions | Deletions |
|---|---|---|---|
| 1 | 12 | 1,887 | 1 |
| 2 | 28 | 4,425 | 3 |
| 3 | 10 | documentation | — |

`git diff --cached --check` was clean before each commit. No forbidden path was
present in any staged set.

## 9. Validation commands and results

Validation was performed on an isolated tree containing exactly the proposed
published code (reconstructed mixed files, published-HEAD versions of excluded
files, integration/benchmark artifacts removed). The committed blob hashes were
verified equal to the validated blobs.

| Check | Result |
|---|---|
| Prisma `migrate deploy` (fresh, 65) | passed |
| `migrate deploy` (62 published, then 3 T3-4a) | passed; 65 up to date |
| `prisma validate` | valid |
| Core full suite | **185 passed** (19 files) |
| T3-4a web unit tests (page extraction, strategy, Docling, OCR config) | **45 passed** (6 files) |
| T3-4a handler DB tests | **19 passed** |
| DB generation activation tests | **11 passed** |
| DB OCR provenance tests | **6 passed** |
| Full web suite (DB suites skipped without URLs) | **1241 passed / 293 skipped / 0 failed** |
| Full DB suite (DB suites skipped without URL) | **106 passed / 205 skipped / 0 failed** |
| `pnpm -r lint` (core, storage, db, web) | passed |
| Production build (`@paper-viewer/web`) | passed |
| `git diff --cached --check` | clean |

The mission's historical reference numbers (DB 289, web 1510, Python 18/18,
provenance 16/16, Node probes 6/6) come from a different working-tree state and
from the excluded Python sidecar. They are **not** reproduced or claimed here.
The actual results above are for the exact published TypeScript/DB closure.

## 10. Commit hashes and messages

- `62c3de1` — `feat(documents): add T3-4a extraction and generation persistence`
- `0db39b9` — `feat(documents): implement hybrid document intelligence runtime`
- `cd06b0c` — `docs(architecture): publish T3-4a acceptance evidence`
- verification update — `docs(architecture): record T3-4a runtime publication verification`

## 11. Push result

Push succeeded without force:

```
b71bf36..cd06b0c  feat/t3-3-chunk-persistence -> feat/t3-3-chunk-persistence
```

A follow-up documentation verification commit is pushed immediately after this
report update.

## 12. Remote synchronization evidence

Verification command set executed after the push:

```
git fetch origin
git status -sb
git rev-parse HEAD
git rev-parse @{u}
git rev-list --left-right --count HEAD...@{u}
git log -n 6 --oneline --decorate
```

Expected and verified after the acceptance push:

```
HEAD      = cd06b0cc4643a538ede786261a405a005397ac1e
upstream  = cd06b0cc4643a538ede786261a405a005397ac1e
divergence = 0   0
log:
  cd06b0c (HEAD -> feat/t3-3-chunk-persistence, origin/feat/t3-3-chunk-persistence)
          docs(architecture): publish T3-4a acceptance evidence
  0db39b9 feat(documents): implement hybrid document intelligence runtime
  62c3de1 feat(documents): add T3-4a extraction and generation persistence
  b71bf36 docs(architecture): record controlled D-38 publication
```

## 13. Preserved local work

After publication the following remain local and unpublished, exactly as before
the mission (subject only to the new HEAD raising the comparison base):

- T3-5/T3-5a integration changes in `packages/db/src/embeddings.ts` and
  `apps/web/lib/embedding/reconcile.ts`.
- The integration hook still present in the working-tree
  `document-task-handlers.ts`, `generation.ts`, `generation-runtime.ts`, and the
  integration logging event.
- Integration DB tests and integration acceptance/publication reports.
- `services/`, benchmark script and benchmark report.
- `docs/product/` (4 files).
- Shared decision-register edits and the D-38 delivery-report note.
- All other untracked files.

After this documentation verification commit the working tree retains
**17 modified tracked files** and **30 untracked entries**, including the 4 files
under `docs/product/`. The working tree is intentionally not clean.

## 14. Infrastructure limitations

- Real Docling sidecar runtime, real Granite-Docling model, real vLLM/OpenAI
  compatible OCR endpoint, real MinIO/S3, and a production worker process were
  **not** exercised in this publication. Unit/DB tests use injected providers and
  test doubles; no real-infrastructure verification is claimed.
- The Python Docling sidecar (`services/`) is intentionally not published; it
  remains external infrastructure required only for `STRUCTURED` /
  `STRUCTURED_WITH_OCR` deployments.
- `FAST_TEXT` (local unpdf) is fully publishable and tested without external
  services.
- The T3-4a migrations carry timestamps earlier than the already-published
  T3-5 migration. Both fresh and published-then-T3-4a deployment orders were
  verified on disposable PostgreSQL; deployment tooling must apply pending
  migrations normally.
