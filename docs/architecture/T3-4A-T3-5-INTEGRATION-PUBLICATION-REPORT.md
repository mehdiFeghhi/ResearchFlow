# T3-4a / T3-5 Integration Publication Report

**Status:** `PUBLISHED — T3-4a / T3-5 INTEGRATION COMPLETE`
**Date:** 2026-12-09
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**New published baseline:** `d130a17e1b200be520f7695b482b49d41350ddd2`
**Pre-T3-4a baseline (historical):** `b71bf36aff1228b9d2ebc5ca0ebc1b5583e6ff1a`

---

## 1. Publication history and the earlier blocked attempt

An earlier mission attempted to publish the same integration directly on top of
`b71bf36` (the T3-5/T3-5a publication). It was correctly stopped with the verdict
**`BLOCKED — NO PUBLICATION PERFORMED`** and made no commit or push.

Reason: the approved integration file list included
`packages/db/src/generation.ts`, `apps/web/lib/documents/generation-runtime.ts`,
and `apps/web/lib/documents/document-task-handlers.ts`. At `b71bf36` those files
did not exist; they were the entire unpublished T3-4a runtime (including OCR and
Docling), and their transitive closure required unpublished T3-4a/OCR/Docling
source, schema, and migrations. Publishing the approved list would therefore have
published explicitly excluded work, while publishing only the clean T3-5 deltas
would have produced a non-compiling, evidence-free partial integration. The
mission's safety rule required stopping rather than risk unrelated publication.

Resolution: publish the T3-4a runtime first. That was completed as:

- `62c3de1` — `feat(documents): add T3-4a extraction and generation persistence`
- `0db39b9` — `feat(documents): implement hybrid document intelligence runtime`
- `cd06b0c` — `docs(architecture): publish T3-4a acceptance evidence`
- `d130a17` — `docs(architecture): record T3-4a runtime publication verification`

This mission starts at `d130a17` and publishes only the remaining T3-5
integration delta. The blocked-attempt evidence is preserved here as publication
history.

## 2. New published baseline

```
branch:     feat/t3-3-chunk-persistence
HEAD:       d130a17e1b200be520f7695b482b49d41350ddd2
upstream:   origin/feat/t3-3-chunk-persistence @ d130a17e1b200be520f7695b482b49d41350ddd2
divergence: 0 ahead / 0 behind
staged:     0
modified:   17 tracked files
untracked:  30 entries
migrations: 65 applied; schema at the T3-4a state
```

The integration was not present in the published T3-4a runtime.

## 3. Integration dependency closure

Only the accepted integration delta was published. No T3-4a runtime was
republished.

| Path | Role |
|---|---|
| `packages/db/src/generation.ts` | `ActivateGenerationOptions.afterActivation` executed inside the activation transaction |
| `apps/web/lib/documents/generation-runtime.ts` | Passes activation options through |
| `apps/web/lib/documents/document-task-handlers.ts` | Resolves config in-transaction, calls transaction-aware planning, logs after commit |
| `packages/db/src/embeddings.ts` | `planEmbeddingGenerationInTransaction`, advisory lock, idempotent outbox backfill, terminal-task reset |
| `apps/web/lib/embedding/reconcile.ts` | Backfill for missing canonical outbox rows |
| `apps/web/lib/logging/types.ts` | `EMBEDDING_GENERATION_NOT_CONFIGURED` only |
| `apps/web/lib/documents/t3-4a-t3-5-integration.db.test.ts` | Integration lifecycle tests |
| `apps/web/lib/documents/t3-4a-t3-5-integration.audit.db.test.ts` | Independent adversarial audit tests |

## 4. Exact staged manifest

### Commit 1 — integration implementation and tests

- `packages/db/src/embeddings.ts`
- `packages/db/src/generation.ts`
- `apps/web/lib/documents/generation-runtime.ts`
- `apps/web/lib/documents/document-task-handlers.ts`
- `apps/web/lib/logging/types.ts`
- `apps/web/lib/embedding/reconcile.ts`
- `apps/web/lib/documents/t3-4a-t3-5-integration.db.test.ts`
- `apps/web/lib/documents/t3-4a-t3-5-integration.audit.db.test.ts`

### Commit 2 — integration acceptance documentation

- `docs/architecture/T3-4A-T3-5-INTEGRATION-IMPLEMENTATION-REPORT.md`
- `docs/architecture/T3-4A-T3-5-INTEGRATION-INDEPENDENT-ACCEPTANCE-AUDIT.md`
- `docs/architecture/T3-4A-T3-5-INTEGRATION-PUBLICATION-REPORT.md` (this report)
- `docs/architecture/D-38-T3-5-T3-5A-END-TO-END-DELIVERY-REPORT.md` (integration follow-up note only)

### Excluded (preserved locally)

- `apps/web/package.json` and `package.json` — benchmark script only.
- `apps/web/scripts/benchmark-extraction.ts`,
  `docs/architecture/T3-4A-OCR-DOCLING-INTEGRATION-BENCHMARK.md` — benchmarks.
- `services/` — external sidecar; not part of the Node runtime.
- `docs/product/` — out of scope.
- Shared decision-register edits (`ARCHITECTURAL_DECISIONS.md`,
  `P0-product-decisions.md`, `PHASE-3-ARCHITECTURE-DECISION-REPORT.md`,
  `DATA_MODEL.md`, `DOCUMENT_INTELLIGENCE.md`, `DEVELOPMENT_ROADMAP.md`,
  `IMPLEMENTATION_PLAN.md`, `SYSTEM_ARCHITECTURE.md`) — mixed T3-4a/T3-5/Qdrant
  amendments.
- T3-4a runtime files — already published at the baseline and intentionally not
  touched.

## 5. Mixed-file isolation procedure

The published T3-4a runtime is now the immutable base.

- For `generation.ts`, `generation-runtime.ts`, `document-task-handlers.ts`, and
  `logging/types.ts`, the published HEAD blobs were verified byte-identical to
  the independently validated T3-4a-only blobs. The working tree is therefore
  exactly `HEAD + integration delta`, and each file's diff against `HEAD`
  contains only integration hunks. They were staged directly after diff review.
- For `embeddings.ts` and `reconcile.ts`, HEAD is the published T3-5 baseline;
  the diffs contain only the accepted integration changes.
- No mixed-file reconstruction was required this time, and no T3-4a code was
  duplicated or reverted.
- Working-tree files were not modified; benchmark-only package changes were
  simply not staged.

Verified: the staged integration commit contains no schema, migration, T3-4a
runtime, benchmark, `services/`, `docs/product/`, or decision-register path.

## 6. T3-4a was not republished

The published T3-4a commits `62c3de1`, `0db39b9`, `cd06b0c`, `d130a17` were not
amended, reverted, or re-committed. The integration commit changes only the eight
files listed in section 4.

## 7. No schema or migration changes

- `git diff HEAD -- packages/db/prisma` is empty.
- No migration was added, removed, or edited; the chain remains 65 migrations.
- `prisma validate` succeeds.
- `prisma migrate status` reports the database up to date.
- The integration is metadata/transactional only; it stores no vectors.

## 8. Validation commands and actual results

Validation was performed against an isolated tree representing the exact staged
content: the working tree with the benchmark-only `package.json` changes restored
to published HEAD. Prisma Client was regenerated from the exact schema under
test. A disposable PostgreSQL database (`rf_t35_final_test`) with all 65
migrations was used; a separate scratch database held `DATABASE_URL`.

| Check | Result |
|---|---|
| Integration DB suite | **9 passed** |
| Independent audit DB suite | **9 passed** |
| T3-4a handler DB tests | **19 passed** |
| T3-5 worker end-to-end | **9 passed** |
| DB generation activation | **11 passed** |
| Embedding metadata | **9 passed** |
| Embedding identity | **13 passed** |
| Core full suite | **185 passed** |
| Full web suite (DB URLs absent) | **1241 passed / 311 skipped / 0 failed** |
| Full DB suite (DB URL absent) | **106 passed / 205 skipped / 0 failed** |
| `pnpm -r lint` | passed |
| Production build (`@paper-viewer/web`) | passed |
| `prisma validate` | valid |
| Migration status | 65 migrations, up to date |
| `git diff --cached --check` | clean |

These match the previously reported acceptance results for the integration
(integration 9, audit 9, handlers 19, e2e 9, generation 11, metadata 9,
identity 13, core 185, web 1241/311, DB 106/205).

## 9. Commit hashes and messages

- `f5a6a83528039f65aa3f856da24a32e00ff8eee3` —
  `feat(embeddings): atomically plan generations on document activation`
- `5341814fb761d28b1b96f4323a465a4b2f5ccc43` —
  `docs(architecture): publish T3-4a and T3-5 integration acceptance`
- Verification commit — `docs(architecture): record T3-4a / T3-5 integration publication verification`
  (hash is the top entry of `git log` for the branch)

## 10. Push result

Push succeeded without force:

```
d130a17..5341814  feat/t3-3-chunk-persistence -> feat/t3-3-chunk-persistence
```

Immediately after the acceptance push:

```
HEAD       = 5341814fb761d28b1b96f4323a465a4b2f5ccc43
upstream   = 5341814fb761d28b1b96f4323a465a4b2f5ccc43
divergence = 0 0
```

The verification commit that records this evidence is pushed immediately after.

## 11. Final local/upstream synchronization evidence

After the acceptance push and after the verification commit, the branch
satisfies:

```
git status -sb                    -> ## feat/t3-3-chunk-persistence...origin/feat/t3-3-chunk-persistence
git rev-parse HEAD                -> final HEAD (verification commit)
git rev-parse @{u}                -> same hash
git rev-list --left-right --count HEAD...@{u} -> 0  0
```

Verified immediately after the acceptance push:

```
HEAD       = 5341814fb761d28b1b96f4323a465a4b2f5ccc43
upstream   = 5341814fb761d28b1b96f4323a465a4b2f5ccc43
divergence = 0   0
log:
  5341814 (HEAD -> feat/t3-3-chunk-persistence, origin/feat/t3-3-chunk-persistence)
          docs(architecture): publish T3-4a and T3-5 integration acceptance
  f5a6a83 feat(embeddings): atomically plan generations on document activation
  d130a17 docs(architecture): record T3-4a runtime publication verification
  cd06b0c docs(architecture): publish T3-4a acceptance evidence
  0db39b9 feat(documents): implement hybrid document intelligence runtime
  62c3de1 feat(documents): add T3-4a extraction and generation persistence
```

## 12. Preserved local work

Still local and unpublished after this mission:

- Benchmark script and benchmark report.
- `services/` (external Docling sidecar).
- `docs/product/` (4 files).
- Shared decision-register edits and unrelated architecture documentation.
- Any remaining unpublished T3-4a historical material not required by the
  integration.
- The benchmark entries in the root and web `package.json`.

The working tree is intentionally not clean.

After the acceptance and verification commits the working tree retains
**10 modified tracked files** and **25 untracked entries**, including the 4 files
under `docs/product/`.

## 13. Real infrastructure limitations

- Real Qdrant is not verified.
- A real production embedding provider/model/revision/dimensions/metric/
  normalization is not verified; model selection remains a pending product
  decision.
- Integration tests use a deterministic provider and an in-memory sink over real
  PostgreSQL. No production vector indexing is claimed.
- Snapshot/restore, live OCR/Docling infrastructure, and a production worker
  process were not exercised.
