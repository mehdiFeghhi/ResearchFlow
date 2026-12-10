# M3 — Dense Payload v2 and Filter-Aware Retrieval — Execution Log

**Status:** COMPLETE
**Date started:** 2026-12-10
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Mission:** Implement, verify, document, commit, push and safely integrate M3 without disturbing concurrent work.

> This log is updated after each major phase. It records commands, evidence,
> decisions, deviations and limitations. It is not a substitute for the final
> verification report.

---

## 1. Mission scope and acceptance gates

### In scope

- Payload v2 with deterministic mapping to canonical PostgreSQL chunks.
- Filter-aware Qdrant retrieval for paper/workspace/project scopes and existing
  block/page filters.
- Canonical PostgreSQL authorization and currentness revalidation after Qdrant.
- Payload/index lifecycle, reconciliation, retry and rebuild behavior.
- Operational Qdrant contract and typed failure behavior.
- Embedding-model decision packet (verdict may be `BLOCKED`).
- Unit, PostgreSQL, Qdrant, authorization, lifecycle and evaluation evidence.
- Focused Git delivery to the real integration branch.

### Out of scope

- M4.
- OCR.
- Production embedding-model selection without evidence.
- UI/agent/infrastructure changes unrelated to retrieval.
- Historical data backfill.
- Collection dimension/metric changes or destructive collection recreation.

### Acceptance gates

- [ ] Payload v2 explicitly defined and implemented.
- [ ] Every dense point maps deterministically to a canonical chunk.
- [ ] Qdrant filters applied correctly.
- [ ] PostgreSQL remains authoritative.
- [ ] Forged payload metadata cannot bypass authorization.
- [ ] Scope/tenant isolation tests pass.
- [ ] Lifecycle/retry behavior tested.
- [ ] Qdrant operational behavior documented.
- [ ] Relevant integration tests pass.
- [ ] TypeScript checks pass.
- [ ] `git diff --check` passes.
- [ ] Execution log and final report complete.
- [ ] Commit, push, merge and remote verification complete.

---

## 2. Phase 0 — initial repository and Git state

Captured before any M3 file was modified:

```text
Repository: /home/mehd/Researcher_Lab/paper-viewer
Branch: feat/m2-multilingual-lexical
HEAD: ff0436b95911db46f3b6c2e5f255042c48f24dd4
Upstream: origin/feat/m2-multilingual-lexical (up to date)
Integration branch: main
main / origin/main HEAD: 0ee4f9b7df7fa9af1cf41119a838830255ad15d4
Staged changes: 0
Stashes: none
```

Working tree (unrelated concurrent work, preserved untouched):

```text
 M apps/web/package.json
 M docs/architecture/ARCHITECTURAL_DECISIONS.md
 M docs/architecture/DATA_MODEL.md
 M docs/architecture/DEVELOPMENT_ROADMAP.md
 M docs/architecture/IMPLEMENTATION_PLAN.md
 M docs/architecture/P0-product-decisions.md
 M docs/architecture/PHASE-3-ARCHITECTURE-DECISION-REPORT.md
 M docs/architecture/SYSTEM_ARCHITECTURE.md
 M docs/architecture/T3-7-PRODUCT-AND-TECHNICAL-CONTRACT-PROPOSAL.md
 M package.json
?? apps/web/scripts/benchmark-extraction.ts
?? docs/architecture/T3-4A-OCR-DOCLING-INTEGRATION-BENCHMARK.md
?? docs/product/
?? services/
```

Classification:

| Category | Handling |
|---|---|
| M3 retrieval implementation | New isolated worktree/branch |
| Docling/OCR benchmark, product docs, `services/docling`, package benchmark scripts | Unrelated pre-existing work; never staged or reverted |
| M1/M2 delivered code and audits | Present on `main`; M3 baseline |

### Safe isolation decision

The current branch is dirty with unrelated concurrent work. M3 was implemented in
a separate Git worktree created from `main`:

```text
git worktree add -b feat/m3-dense-payload-v2 \
  /home/mehd/Researcher_Lab/paper-viewer-m3 main
```

The original working tree remains untouched. No reset, clean, stash, restore,
rebase or force-push was used.

### Documents read

- `docs/architecture/audits/M1-FINAL-VERIFICATION.md`
- `docs/architecture/audits/M2-FINAL-VERIFICATION.md`
- `docs/architecture/audits/M2-EXECUTION-LOG.md`
- `docs/architecture/T3-7-PRODUCT-CONTRACT-FINAL.md`
- Qdrant/embedding implementation and tests under
  `apps/web/lib/{qdrant,embedding,retrieval-v2}` and `packages/db`.

---

## 3. Existing architecture audit

### 3.1 Dense path before M3

- `apps/web/lib/qdrant/{config,client}.ts` is a typed, SSRF-safe, API-key
  authenticated REST transport. Search requires a `workspaceId` filter.
- `apps/web/lib/embedding/{sink,index-task-handler,reconcile}.ts` implements the
  transactional-outbox delivery, deterministic UUIDv5 point identity,
  generation lifecycle, idempotent upsert and reconciliation.
- `apps/web/lib/retrieval-v2/{scope,canonical,dense,service}.ts` resolves
  authorized scope, searches Qdrant, validates hits against `Embedding` and
  `DocumentChunk`, fuses with RRF and materializes canonical text.
- Before M3, the Qdrant payload was schema v1 and lacked `paperId`, `blockKind`,
  `endPage`, `chunkerVersion`, `extractionRunId`, `indexedAt` and an explicit
  schema version. Qdrant filters were workspace/generation/fingerprint only;
  page/block/paper filters were applied after dense validation.

### 3.2 Canonical chunk model

`DocumentChunk` is immutable and unique within a `ChunkSet`. Each chunk belongs
to a `DocumentVersion`, an `ExtractionRun`, a `ChunkSet`, a page and a
Workspace. Currentness is derived from explicit pointers
(`Document.currentVersionId`, `DocumentVersion.activeChunkSetId`,
`activeExtractionRunId`) and READY/SUCCEEDED states, never from Qdrant.

`EmbeddingGeneration` is scoped to a Workspace, DocumentVersion and ChunkSet
under a compatibility fingerprint. `Embedding` is the durable outbox row and
stores the deterministic `qdrantPointId`. PostgreSQL never stores a vector.

### 3.3 Authorization and scope

- Workspace is server-derived from the authenticated route.
- Paper visibility uses the canonical Library read resolver.
- PRIVATE is owner-only; TASK_PARTICIPANTS fails closed; archived resources and
  archived Workspaces follow the existing canonical policy.
- Final membership/workspace/paper revalidation occurs before materialization.

---

## 4. Phase 1 — canonical payload contract

The full contract is in
`docs/architecture/M3-DENSE-RETRIEVAL-CONTRACT.md`.

Key decisions:

1. **`schemaVersion = 2` is explicit and mandatory.** Legacy v1 points are not
   accepted by retrieval.
2. **`paperId` is copied from `DocumentVersion.paperId`.** Paper is an immutable
   global bibliographic identity; Workspace filing/project is mutable and is not
   stored in Qdrant.
3. **`blockKind`, `pageNumber`, `endPage`, `chunkerVersion` and
   `extractionRunId` are required** because they are immutable canonical chunk
   properties needed for pre-similarity filtering and stale detection.
4. **Text, offsets, bbox, section path, owner/access scope and project id are not
   stored.** They are either retrieved from PostgreSQL or are mutable
   authorization/filing state.
5. **No vector or credential is stored in the payload.**
6. **Point identity remains UUIDv5 over Workspace + generation + chunk.** It is
   deterministic and retry-safe.
7. **No schema migration is required.** All v2 fields are derived from existing
   canonical tables.

---

## 5. Phase 2 — filter-aware retrieval

Implemented in `buildDenseFilter`:

Always present:

- `workspaceId` exact;
- `paperId ∈ authorized papers`;
- `embeddingGenerationId ∈ active generations`;
- `configFingerprint` exact;
- `schemaVersion = 2`.

Optional:

- `blockKind ∈ requested kinds`;
- `pageNumber <= range.to`;
- `endPage >= range.from`.

Scope mapping uses `eligibility.eligibleDocuments` with a compatible generation
for the Qdrant paper set. A paper/project/workspace request can only narrow that
set. Empty workspace/paper/generation sets fail closed; no global search is
possible.

Authorization remains PostgreSQL-only:

1. resolve canonical scope;
2. build Qdrant filter;
3. search Qdrant;
4. drop forged/cross-Workspace/malformed payloads;
5. validate the `Embedding` row by point id;
6. validate current `DocumentChunk` and exact payload metadata;
7. revalidate readable papers/scope;
8. materialize only canonical chunks.

---

## 6. Implementation changes

| File | Change |
|---|---|
| `apps/web/lib/qdrant/payload.ts` | New v2 payload builder/parser, version, block/metric enums. |
| `apps/web/lib/qdrant/payload.test.ts` | Payload schema, round-trip, required/typed/rejected-field tests. |
| `apps/web/lib/qdrant/client.ts` | Filter range support, v2 payload indexes, idempotent collection deletion. |
| `apps/web/lib/qdrant/client.test.ts` | Range filter, v2 index, deletion tests. |
| `apps/web/lib/qdrant/client.integration.test.ts` | Real Qdrant 1.20.3 integration (gated by `QDRANT_TEST_URL`). |
| `apps/web/lib/embedding/sink.ts` | Payload builder switched to v2. |
| `apps/web/lib/embedding/index-task-handler.ts` | Writes paper/block/page/chunker/extraction/indexed metadata. |
| `apps/web/lib/embedding/reconcile.ts` | Detects v1 or metadata-drifted points and requeues them. |
| `apps/web/lib/retrieval-v2/dense.ts` | Paper/block/page filters, v2 parsing, forged-scope rejection, candidate metadata. |
| `apps/web/lib/retrieval-v2/canonical.ts` | Exact payload-to-canonical chunk metadata validation. |
| `apps/web/lib/retrieval-v2/service.ts` | Scope-derived paper filters, v2 candidates, forged-payload observability. |
| `apps/web/lib/retrieval-v2/*.test.ts` | Updated and expanded unit/DB/security/lifecycle coverage. |
| `packages/db/src/embeddings.ts` | Pending/reconcile projections include v2 canonical metadata. |
| `docs/architecture/M3-DENSE-RETRIEVAL-CONTRACT.md` | Payload/filter/auth/lifecycle/Qdrant/model contract. |

No API request/response shape, schema, migration, dependency, OCR, UI or agent
change was introduced.

---

## 7. Phase 4 — embedding model decision

**Verdict: `BLOCKED`.**

Existing implementation is provider-neutral and parameterized. No production
provider/model/revision/dimension/metric packet exists with the required
Persian/Arabic and CJK quality, latency, memory, licensing and cost evidence.
M3 did not select a model from popularity or intuition and did not change any
collection dimension or metric.

The payload/filter architecture is implemented and tested independently of a
particular model. A later approved model packet must still satisfy the existing
compatibility-fingerprint and collection-consistency rules.

---

## 8. Phase 5 — Qdrant operational contract

- Tested version: Qdrant `1.20.3` (x86_64 Linux).
- API: collection create/inspect/delete, payload-index create, upsert/delete
  with `wait=true`, scroll, count, `/points/search`.
- Filter syntax includes `match` and `range` conditions.
- Typed errors: network, timeout, HTTP, invalid response, invalid request,
  collection incompatible, collection missing.
- Retries are bounded and only for transient failures.
- Missing collection, incompatible vector config, embedding failure, canonical
  validation failure and timeout remain distinguishable degradations.
- No internal host, key, vector or payload is returned to the caller.

---

## 9. Tests and evaluation

### 9.1 Unit / route / transport

Command:

```bash
pnpm --filter @paper-viewer/web exec vitest run \
  lib/qdrant/payload.test.ts \
  lib/retrieval-v2/dense.test.ts \
  lib/retrieval-v2/service.test.ts \
  lib/qdrant/client.test.ts
```

Result:

```text
Test Files  4 passed (4)
Tests       52 passed (52)
```

### 9.2 Full web suite (includes real-Qdrant integration)

Command:

```bash
QDRANT_TEST_URL=http://127.0.0.1:16333 \
QDRANT_TEST_API_KEY=<disposable-test-key> \
pnpm --filter @paper-viewer/web exec vitest run
```

Result:

```text
Test Files  163 passed | 36 skipped (199)
Tests       1339 passed | 399 skipped (1738)
```

Skipped files are the disposable-database suites, run separately below.

### 9.3 Isolated PostgreSQL retrieval suite

Database: `t3_7_m3_test` (created for this mission, migrated with `prisma
migrate deploy`).

```text
✓ lib/retrieval-v2/retrieval-v2.db.test.ts (31 tests)
Test Files  1 passed (1)
Tests       31 passed (31)
```

Includes the real-Qdrant combined test when `QDRANT_TEST_URL` is set.

### 9.4 Isolated PostgreSQL embedding lifecycle suite

```text
✓ lib/embedding/index-task-handler.db.test.ts (11 tests)
Test Files  1 passed (1)
Tests       11 passed (11)
```

Includes idempotent delivery, partial failure, missing-point repair, orphan
deletion, v1 payload detection/reprocessing and full derived-collection rebuild.

### 9.5 Isolated PostgreSQL embedding metadata suite

```text
✓ tests/embedding-metadata.db.test.ts (9 tests)
Test Files  1 passed (1)
Tests       9 passed (9)
```

### 9.6 Real Qdrant integration

Qdrant `1.20.3`, disposable local instance, unique collection per run.

```text
✓ lib/qdrant/client.integration.test.ts (6 tests)
Test Files  1 passed (1)
Tests       6 passed (6)
```

Covers collection config, v2 payload indexes, paper/block/page filters,
legacy-v1 exclusion, idempotent upsert and point deletion. The combined
PostgreSQL + Qdrant test returned a canonically validated dense item through
the real filtered search path.

### 9.7 Workspace suites and static checks

```text
@paper-viewer/core:    20 files, 195 tests passed
@paper-viewer/db:      17 passed | 16 skipped files; 110 passed | 205 skipped tests
@paper-viewer/storage: 2 files, 2 tests passed
pnpm -r lint:          all four workspace projects completed tsc --noEmit
git diff --check:      PASS (no output)
```

### 9.8 Evaluation

Lexical multilingual fixture (actual PostgreSQL lexical channel):

```text
M2/M3 multilingual lexical fixture:
Recall@3=1.00 Precision@3=0.33 MRR=1.00 nDCG@3=1.00
```

One relevant chunk per query; Precision@3 is therefore 1/3 when the relevant
chunk is in the top three. This is fixture-level evidence only.

Dense and hybrid relevance evaluation is **BLOCKED** with the production
embedding model. The real-Qdrant test proves filter/validation plumbing, not
semantic quality. No production threshold is invented.

---

## 10. Security evidence

The following were exercised:

- cross-workspace payload/point rejection;
- PRIVATE owner-only behavior (existing canonical suite plus M3 dense paper-set
  exclusion for a non-owner member);
- archived resource/Workspace behavior (existing canonical suite);
- project filing/ownership scope (existing canonical suite and project dense
  paper set);
- TASK_PARTICIPANTS fail-closed behavior (forged dense test uses a
  TASK_PARTICIPANTS chunk);
- deleted/nonexistent canonical chunk rejection;
- non-current version, inactive chunk set, failed run and superseded generation
  rejection;
- forged Qdrant payload ownership metadata rejection before and after
  PostgreSQL lookup;
- a simulated Qdrant point whose id belongs to a TASK_PARTICIPANTS chunk but
  whose payload claims an authorized paper/chunk/generation is rejected by
  canonical PostgreSQL validation;
- Qdrant payloads cannot authorize: `paperId` is only a pre-filter, and exact
  payload-to-canonical metadata matching is required.

No cross-tenant or PRIVATE content was returned in the tested paths.

---

## 11. Known limitations

- Production embedding model: `BLOCKED`.
- Dense/hybrid relevance quality cannot be claimed without that model.
- Legacy v1 points are not read; they require reconciliation/redelivery.
- Qdrant 1.20.3 is locally verified; deployed production version/topology remains
  an operational confirmation.
- No distributed transaction across PostgreSQL and Qdrant; the outbox model is
  used.
- Rate limiting remains outside M3.

---

## 12. Git delivery record

- Feature commit: `e25c6f14a33e6c285908d544f00d6fba02beae6c`
  (`feat(retrieval): implement dense payload v2 and filtered search`).
- Feature push verified remotely:
  `origin/feat/m3-dense-payload-v2 = e25c6f14a33e6c285908d544f00d6fba02beae6c`.
- Integration branch `main` was at
  `0ee4f9b7df7fa9af1cf41119a838830255ad15d4` before merge and had not advanced.
- Merge commit:
  `75dba6c7fd40781b5b5f96dece71e115c9564190`
  (`Merge branch 'feat/m3-dense-payload-v2' into main`, `--no-ff`).
- Post-merge tree equality confirmed
  (`2b9c045d1764f1822ada6e94abcb95b88f8e316c` on both refs).
- Remote `main` verified at
  `75dba6c7fd40781b5b5f96dece71e115c9564190`.
- Post-merge `pnpm -r lint` and the focused 52-test retrieval suite passed.
- No force-push, reset, clean, stash or destructive restore was used.
- Original working tree and unrelated concurrent work were preserved.
