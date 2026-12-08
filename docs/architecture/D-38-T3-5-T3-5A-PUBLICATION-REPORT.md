# D-38 / T3-5 / T3-5a — Controlled Git Publication Report

**Date:** 2026-12-08
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Branch:** `feat/t3-3-chunk-persistence`
**Remote:** `origin` (`https://github.com/mehdiFeghhi/ResearchFlow`)
**Primary publication result:** `PUBLISHED — ALL INTENDED COMMITS PUSHED` (primary code/docs range `822ccbf..9c17a37`)

---

## 1. Initial Git baseline

| Item | Value |
|---|---|
| Branch | `feat/t3-3-chunk-persistence` |
| HEAD before publication | `822ccbfcbf9c8cc93a88032cae9bff05de67e13c` |
| Upstream before publication | `origin/feat/t3-3-chunk-persistence` at `822ccbf` |
| Divergence before publication | ahead 0 / behind 0 |
| Staged before publication | none |
| Tracked modifications | 36 |
| Untracked entries | 83 |
| `docs/product/` | 4 untracked files, untouched |
| Remote changes during mission | none (`git fetch` confirmed upstream unchanged) |

No reset, clean, stash, branch switch, history rewrite, force-push, merge, or unrelated deletion was performed.

## 2. Branch and upstream

- Current branch remained `feat/t3-3-chunk-persistence` throughout.
- Upstream remained `origin/feat/t3-3-chunk-persistence`.
- The push was a normal fast-forward: `822ccbf..9c17a37`.

## 3. File ownership classification

| Category | Ownership | Publication |
|---|---|---|
| D-38 architecture decisions and evidence | Mission-owned (D-38 proposal, Qdrant alignment, embedding architecture, pre-flight, readiness) | Included |
| T3-5 implementation | Mission-owned (schema, migration, identity, metadata service, provider, config, tests) | Included |
| T3-5a implementation | Mission-owned (Qdrant client/config, sink, index handler, reconcile, cron, worker registration) | Included unless it depended on pre-existing T3-4a code |
| Related tests | Mission-owned (identity, metadata, provider, Qdrant client, index e2e, safe-fetch policy) | Included |
| Related documentation and reports | Mission-owned (implementation reports, runbook, delivery report) | Included |
| Pre-existing T3-4a code/migrations/services | Pre-existing user work | Excluded |
| Pre-existing shared files containing both T3-5 and T3-4a changes | Mixed | Only the T3-5 portion was staged, using clean blobs built from `HEAD` |
| `docs/product/` | Pre-existing user work | Excluded |
| Uncertain ownership | None published | Excluded |

### Mixed-file method

For `.env.example`, `task-types.ts`, `logging/types.ts`, `task-worker.ts`, `schema.prisma`, `packages/db/package.json` and `apps/web/package.json`, the publication used a clean blob equal to `HEAD` plus only the T3-5 changes. The working tree was not modified; its remaining T3-4a changes are preserved.

`safe-fetch-url.ts` and its test were included because the Qdrant client requires the generic trusted-private-network outbound policy. This is shared SSRF infrastructure, not T3-4a OCR/Docling domain logic. Without it the published Qdrant transport cannot support the documented loopback V1 deployment.

## 4. Exact included file manifest (43 files)

### Commit A — `9e1802c` (D-38 architecture)

- `docs/EMBEDDING_ARCHITECTURE.md`
- `docs/architecture/D-38-QDRANT-EMBEDDING-ARCHITECTURE-DECISION-PROPOSAL.md`
- `docs/architecture/QDRANT_ALIGNMENT.md`
- `docs/architecture/T3-1A-QDRANT-INFRASTRUCTURE-PREFLIGHT-REPORT.md`
- `docs/architecture/T3-5-EMBEDDING-INFRASTRUCTURE-READINESS-REPORT.md`

### Commit B — `27602b1` (T3-5 embedding infrastructure)

- `apps/web/app/api/settings/embedding/route.test.ts`
- `apps/web/app/api/settings/embedding/route.ts`
- `apps/web/lib/embedding/client.test.ts`
- `apps/web/lib/embedding/client.ts`
- `apps/web/lib/embedding/config.test.ts`
- `apps/web/lib/embedding/config.ts`
- `apps/web/lib/embedding/provider.test.ts`
- `apps/web/lib/embedding/provider.ts`
- `apps/web/lib/embedding/task-handler.test.ts`
- `apps/web/lib/embedding/types.ts`
- `packages/db/package.json`
- `packages/db/prisma/migrations/20261208160000_t3_5_embedding_metadata/migration.sql`
- `packages/db/prisma/schema.prisma`
- `packages/db/src/embedding-identity.ts`
- `packages/db/src/embeddings.ts`
- `packages/db/tests/chunk-persistence-migration.test.ts`
- `packages/db/tests/embedding-identity.test.ts`
- `packages/db/tests/embedding-metadata.db.test.ts`

### Commit C — `7499598` (T3-5a Qdrant integration)

- `.env.example`
- `apps/web/app/api/cron/embedding-reconcile/route.ts`
- `apps/web/lib/background/task-types.ts`
- `apps/web/lib/embedding/index-task-handler.db.test.ts`
- `apps/web/lib/embedding/index-task-handler.ts`
- `apps/web/lib/embedding/reconcile.ts`
- `apps/web/lib/embedding/sink.ts`
- `apps/web/lib/logging/types.ts`
- `apps/web/lib/qdrant/client.test.ts`
- `apps/web/lib/qdrant/client.ts`
- `apps/web/lib/qdrant/config.ts`
- `apps/web/package.json`
- `apps/web/scripts/task-worker.ts`
- `vercel.json`

### Commit D — `6c164ab` (delivery evidence)

- `docs/architecture/D-38-T3-5-T3-5A-END-TO-END-DELIVERY-REPORT.md`
- `docs/architecture/EMBEDDING-QDRANT-OPERATIONS-RUNBOOK.md`
- `docs/architecture/T3-5-EMBEDDING-INFRASTRUCTURE-IMPLEMENTATION-REPORT.md`
- `docs/architecture/T3-5A-QDRANT-INTEGRATION-IMPLEMENTATION-REPORT.md`

### Commit E — `9c17a37` (required shared security policy)

- `apps/web/lib/safe-fetch-url.test.ts`
- `apps/web/lib/safe-fetch-url.ts`

## 5. Exact excluded manifest (preserved in working tree)

### Pre-existing T3-4a code, migrations and services

- `.github/workflows/ci.yml`
- `apps/web/lib/env.ts`
- `apps/web/lib/private-storage.ts`
- `apps/web/lib/documents/docling/`
- `apps/web/lib/documents/document-task-handlers.ts`
- `apps/web/lib/documents/document-task-handlers.db.test.ts`
- `apps/web/lib/documents/endpoint-policy.ts`
- `apps/web/lib/documents/extraction-strategy.ts`
- `apps/web/lib/documents/extraction-strategy.test.ts`
- `apps/web/lib/documents/generation-observer.ts`
- `apps/web/lib/documents/generation-runtime.ts`
- `apps/web/lib/documents/ocr/`
- `apps/web/lib/documents/page-extraction.ts`
- `apps/web/lib/documents/page-extraction.test.ts`
- `apps/web/scripts/benchmark-extraction.ts`
- `packages/core/src/page-extraction.ts`
- `packages/core/tests/page-extraction.test.ts`
- `packages/db/prisma/migrations/20261208130000_t3_4a_ocr_provenance/`
- `packages/db/prisma/migrations/20261208140000_t3_4a_docling_structure/`
- `packages/db/prisma/migrations/20261208150000_t3_4a_run_engine_discovery/`
- `packages/db/src/extraction.ts`
- `packages/db/src/generation.ts`
- `packages/db/tests/generation.db.test.ts`
- `packages/db/tests/ocr-provenance.db.test.ts`
- `services/` (Docling sidecar, including `__pycache__`)
- `package.json`, `packages/core/package.json` (T3-4a script/dependency edits)

### Pre-existing documentation amendments not published

These files also contain T3-4a documentation amendments, so publishing them would describe uncommitted T3-4a code. They remain preserved locally:

- `docs/architecture/ARCHITECTURAL_DECISIONS.md`
- `docs/architecture/DATA_MODEL.md`
- `docs/architecture/DEVELOPMENT_ROADMAP.md`
- `docs/architecture/DOCUMENT_INTELLIGENCE.md`
- `docs/architecture/IMPLEMENTATION_PLAN.md`
- `docs/architecture/P0-product-decisions.md`
- `docs/architecture/PHASE-3-ARCHITECTURE-DECISION-REPORT.md`
- `docs/architecture/SYSTEM_ARCHITECTURE.md`
- `docs/architecture/T3-4A-SCOPE-AND-READINESS-REPORT.md`
- T3-4a implementation/audit/benchmark reports (`T3-4A-*`) and `OCR-INTEGRATION.md`

### User product work

- `docs/product/` (4 files) — untouched and excluded.

## 6. Validation results

### Working-tree validation (before publication)

- `pnpm -r lint` (core, storage, db, web): passed.
- Web suite: 151 files passed / 32 skipped; 1241 passed / 293 skipped / 0 failed.
- Core suite: 185 passed.
- DB suite: 106 passed / 205 skipped / 0 failed.
- Targeted T3-5/T3-5a: identity 13, metadata DB 9, provider 7, Qdrant client 8, index end-to-end 9.
- Prisma validate and migration status: passed.

### Published-tree validation (after commits, before push)

An isolated detached worktree at the published HEAD was used:

- `prisma migrate deploy` applied **only the published migration chain** to a fresh disposable database (`rf_publish_verify_test`) — passed.
- Prisma client regenerated from the published schema.
- `packages/db` and `apps/web` TypeScript checks — passed.
- `packages/db`: embedding identity 13 + metadata DB 9 = **22 passed**.
- `apps/web`: index end-to-end 9 + provider 7 + Qdrant client 8 + outbound policy tests = **90 passed**.
- No real Qdrant instance, real embedding endpoint, or snapshot/restore drill was available; these remain unverified as documented.

## 7. Commit SHAs and messages

| Commit | SHA | Message |
|---|---|---|
| A | `9e1802c41d275f17eec0b7188460975cd4ea7d05` | `docs(architecture): finalize D-38 embedding and Qdrant decisions` |
| B | `27602b12626160f40a82cf5c3d55ccbbdd25db00` | `feat(embeddings): implement generation and synchronization infrastructure` |
| C | `749959813525f2731fc1f9b1b9d559758a3371a0` | `feat(qdrant): implement vector storage and reconciliation` |
| D | `6c164abaf4da8bd89f69d43f57893900d384b3ef` | `docs(architecture): publish T3-5 and T3-5a delivery evidence` |
| E | `9c17a376267d5a9f0f7523286efd8813d4ffb7c9` | `feat(security): add trusted private-network outbound policy` |

Commit E is a follow-up required because the published Qdrant transport depends on the generic trusted-private-network outbound policy. It was discovered during published-tree verification; it was not amended into a prior commit.

## 8. Push result

```
To https://github.com/mehdiFeghhi/ResearchFlow.git
   822ccbf..9c17a37  feat/t3-3-chunk-persistence -> feat/t3-3-chunk-persistence
```

Normal fast-forward push; no force, no lease override, no rebase.

## 9. Final HEAD (primary publication)

`9c17a376267d5a9f0f7523286efd8813d4ffb7c9`

## 10. Final upstream HEAD (primary publication)

`9c17a376267d5a9f0f7523286efd8813d4ffb7c9`

## 11. Ahead/behind count (primary publication)

`0 0` — local and upstream identical.

## 12. Remaining unrelated modifications

After the primary publication, the working tree still contains:

- 22 modified tracked files (T3-4a-only files plus the remaining T3-4a portions of shared files).
- 61 untracked entries (T3-4a code/tests/migrations/services, T3-4a docs, and `docs/product/`).

A dirty working tree is intentional: it preserves all excluded pre-existing work. No attempt was made to clean, stage, or delete it.

## 13. `docs/product/` preservation

`docs/product/` remains present with its 4 files, untracked and untouched. No file under `docs/product/` was staged or committed.

## 14. Publication limitations

1. **Activation-time hook not published.** The T3-4a `document-task-handlers.ts` file contains the post-activation call to `planEmbeddingGeneration`. It was excluded with T3-4a. The published subset therefore plans embedding generations through reconciliation for activated chunk sets; immediate enqueue at activation is not part of this publication.
2. **Shared decision registers not published.** `P0-product-decisions.md`, `PHASE-3-ARCHITECTURE-DECISION-REPORT.md`, `DATA_MODEL.md` and `ARCHITECTURAL_DECISIONS.md` remain locally updated but unpublished because they also carry T3-4a documentation amendments. The published D-38 proposal, `QDRANT_ALIGNMENT.md`, `EMBEDDING_ARCHITECTURE.md` and the delivery report record the resolution and D-27 supersession.
3. **No real infrastructure verification.** Real Qdrant v1.20.x, a real embedding endpoint, and snapshot/restore were not available. The published-tree verification used a fresh PostgreSQL database, the deterministic provider and an in-memory sink plus mocked Qdrant transport.
4. **Follow-up publication.** The publication report itself is committed and pushed as a separate documentation commit after the primary push; synchronization is re-verified after that push.
