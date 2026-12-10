# M3 Final Verification — Dense Payload v2 and Filter-Aware Retrieval

**Status:** `PASS WITH DOCUMENTED LIMITATIONS`
**Date:** 2026-12-10
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`
**Feature branch:** `feat/m3-dense-payload-v2`
**Integration branch:** `main`
**Baseline:** `0ee4f9b` (M1 + M2 delivered)
**Canonical source of truth:** PostgreSQL
**Derived index:** Qdrant

> Implementation correctness, security, integration and operational readiness are
> reported separately. A successful payload implementation is not a production
> embedding-model approval.

---

## 1. Verdict

### Implementation correctness: PASS

- Payload v2 is explicitly defined, versioned and implemented.
- Every dense point maps deterministically to one canonical `DocumentChunk`.
- Qdrant filters include Workspace, authorized papers, active generations,
  compatibility fingerprint, payload schema version, and requested block/page
  predicates.
- PostgreSQL remains the sole authorization and currentness authority.
- Canonical validation checks the outbox row, generation, chunk, chunk set,
  version, extraction run and exact payload metadata.
- Legacy v1 points are ignored and repaired by reconciliation.

### Security verification: PASS

- Cross-Workspace, forged-paper, TASK_PARTICIPANTS, PRIVATE, stale, deleted and
  non-current candidates were rejected in tests.
- A simulated Qdrant point with forged ownership metadata could not bypass
  PostgreSQL validation.
- Missing workspace/paper/generation identity fails closed; no global fallback
  exists.

### Integration verification: PASS (local disposable resources)

- Isolated PostgreSQL database `t3_7_m3_test`, migrated for this mission.
- Real Qdrant `1.20.3` on a disposable local instance.
- Real filtered search returned a canonically validated dense item.
- Real Qdrant filter, upsert, delete, scroll, count and index behavior passed.

### Operational readiness: PARTIAL

- Local Qdrant 1.20.3 behavior is verified.
- Production deployment topology, monitoring, backup/restore and a production
  embedding endpoint remain operational follow-up.
- No distributed transaction is claimed; the transactional outbox is the
  reliability model.

### Retrieval quality evidence: LIMITED / BLOCKED FOR DENSE

- Lexical multilingual fixture: Recall@3 = 1.00, Precision@3 = 0.33,
  MRR = 1.00, nDCG@3 = 1.00.
- Dense and hybrid relevance quality is `BLOCKED` on a production embedding
  model. The real-Qdrant test proves plumbing, not semantic quality.
- No production quality threshold is claimed.

### Embedding model decision: `BLOCKED`

No provider/model/revision/dimension/metric packet with Persian/Arabic and CJK
quality, latency, memory, licensing and cost evidence was approved. M3 did not
select a model by popularity or intuition.

**Final M3 verdict: `PASS WITH DOCUMENTED LIMITATIONS`.**
**Embedding model verdict: `BLOCKED`.**

---

## 2. Payload v2 summary

`schemaVersion = 2`. Required fields:

- `workspaceId`, `paperId`, `documentId`, `documentVersionId`;
- `extractionRunId`, `chunkSetId`, `documentChunkId`;
- `embeddingGenerationId`, `embeddingId`;
- `representationType`, `provider`, `model`, `modelRevision`;
- `dimensions`, `distanceMetric`, `normalization`, `configFingerprint`;
- `chunkerVersion`, `blockKind`, `pageNumber`, `endPage`;
- `indexedAt`.

Not stored: chunk text, offsets, bbox, section path, owner/access scope,
project filing, vectors or credentials. See
`docs/architecture/M3-DENSE-RETRIEVAL-CONTRACT.md`.

Point identity remains
`UUIDv5(workspaceId:embeddingGenerationId:documentChunkId)`, so retries and
reprocessing are idempotent and a new chunk gets a new point.

---

## 3. Filter and authorization results

Mandatory Qdrant filter:

- `workspaceId` exact;
- `paperId ∈ server-resolved authorized papers`;
- `embeddingGenerationId ∈ active compatible generations`;
- `configFingerprint` exact;
- `schemaVersion = 2`.

Optional:

- `blockKind ∈ requested kinds`;
- `pageNumber <= range.to`;
- `endPage >= range.from`.

Scope mapping: paper = one authorized paper; project = authorized papers filed
in the project; workspace = authorized papers after caller filters. Empty scope
sets fail closed.

Post-search canonical validation:

1. reject malformed/cross-Workspace/forged-paper payloads;
2. load the `Embedding` outbox row by point id;
3. verify generation, document, version, chunk set, extraction run, chunk,
   fingerprint, dimensions, metric, normalization and `UPSERTED` state;
4. load the current `DocumentChunk`;
5. verify exact payload paper/block/page/endPage/chunker/extraction/version
   metadata;
6. revalidate readable papers and scope;
7. return only canonical chunks.

---

## 4. Lifecycle and reliability results

| Scenario | Verified behavior |
|---|---|
| Idempotent upsert | Same deterministic point id; no duplicate count increase. |
| Second worker run on READY generation | Skips without duplicating points. |
| Qdrant upsert failure | Rows `FAILED`, generation `FAILED`, canonical data intact, retry recovers. |
| Missing point | Reconciliation resets the outbox row and re-delivers. |
| Orphan point | Reconciliation deletes it in a bounded batch. |
| Lost collection | Reconciliation requeues rows; worker recreates and rebuilds. |
| Legacy v1 payload | Detected as a mismatch; row requeued and rewritten as v2. |
| Chunk replacement/deletion | New chunk id or cascaded outbox row; old point becomes an orphan and is removed. |
| Nonexistent canonical chunk | Rejected by canonical validation; orphan cleanup covers the derived point. |
| Stale generation/run/version | Rejected by canonical validation. |

No cross-store atomicity is claimed. PostgreSQL commit and Qdrant delivery are
linked by the durable outbox and idempotent retry.

---

## 5. Test evidence

| Check | Result |
|---|---|
| Payload/dense/service/client unit tests | **52 passed** (4 files) |
| Full web suite (includes real Qdrant integration) | **1339 passed / 399 skipped**, 163 files passed / 36 skipped |
| PostgreSQL retrieval suite | **31 passed** (includes real-Qdrant combined test) |
| PostgreSQL embedding lifecycle suite | **11 passed** |
| PostgreSQL embedding metadata suite | **9 passed** |
| Real Qdrant 1.20.3 integration | **6 passed** |
| Core suite | **195 passed** |
| DB unit/migration suite | **110 passed / 205 skipped** |
| Storage suite | **2 passed** |
| `pnpm -r lint` | **PASS** (4 workspace projects, `tsc --noEmit`) |
| `git diff --check` | **PASS** |

Skipped DB files require separate disposable-database environment variables and
were run explicitly where relevant.

---

## 6. Evaluation results

Lexical multilingual fixture (English, Persian, Arabic, CJK, mixed):

```text
Recall@3=1.00 Precision@3=0.33 MRR=1.00 nDCG@3=1.00
```

This is fixture-level lexical evidence. Precision@3 is 1/3 because the fixture
labels one relevant chunk per query.

Dense and hybrid quality evaluation is **BLOCKED** on the production embedding
model. A synthetic vector smoke test is not reported as relevance evidence.

---

## 7. Known limitations

1. **Production embedding model is BLOCKED.** Provider, model, revision,
   dimensions, metric, normalization, truncation and query/document semantics
   are not approved.
2. **Dense/hybrid quality is unmeasured.** No production corpus or model.
3. **Legacy v1 points are not read.** Reconciliation/redelivery is the upgrade
   path; no mandatory historical backfill was introduced.
4. **Production Qdrant topology is not verified.** Local 1.20.3 is verified.
5. **No cross-store transaction.** The outbox model is the guarantee.
6. **Rate limiting remains outside M3.**
7. **Evaluation is fixture-level.** No production relevance threshold is
   claimed.

---

## 8. Git delivery record

- Feature branch: `feat/m3-dense-payload-v2`
- Feature commit: `e25c6f14a33e6c285908d544f00d6fba02beae6c`
- Feature push verification: `git ls-remote origin refs/heads/feat/m3-dense-payload-v2`
  returned `e25c6f14a33e6c285908d544f00d6fba02beae6c`.
- Integration branch before merge: `main` = `0ee4f9b7df7fa9af1cf41119a838830255ad15d4`
  (unchanged; feature branch was one commit ahead and zero behind).
- Merge strategy: `git merge --no-ff` (repository merge-commit convention).
- Merge commit: `75dba6c7fd40781b5b5f96dece71e115c9564190`
  (`Merge branch 'feat/m3-dense-payload-v2' into main`).
- Post-merge tree equality: feature tree and `main` tree are both
  `2b9c045d1764f1822ada6e94abcb95b88f8e316c`.
- Post-merge checks: `pnpm -r lint` passed; focused 52-test retrieval suite
  passed.
- Remote `main` verification: `git ls-remote origin refs/heads/main` returned
  `75dba6c7fd40781b5b5f96dece71e115c9564190`.
- No force-push, reset, clean, stash or destructive restore was used.
- The original dirty working tree at `/home/mehd/Researcher_Lab/paper-viewer`
  remains on `feat/m2-multilingual-lexical` at `ff0436b` with its unrelated
  Docling/OCR work preserved.
