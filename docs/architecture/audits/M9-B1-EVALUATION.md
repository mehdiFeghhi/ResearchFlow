# M9-B.1 — Evidence-Grounding Evaluation Report

**Dataset:** `apps/web/eval/m9b1/dataset.json` v1.0.0
**Harness:** `apps/web/eval/m9b1/run.ts` (+ `lexical-natural.ts`)
**Raw result:** `M9-B1-EVALUATION.json`, `M9-B1-LEXICAL-NATURAL.json`
**Date:** 2026-12-12
**Retrieval:** real PostgreSQL + real BGE-M3 (1024-d, revision
`5617a9f61b028005a4858fdac845db406aefb181`) + real Qdrant 1.20.3
**Provider:** none — this evaluation never calls an LLM.

---

## 1. Dataset

| Dimension | Value |
|---|---|
| Papers | 12 (10 English, 2 Persian) |
| Chunks | 36 |
| Cases | 50 |
| Direct factual | 10 |
| Semantic / paraphrased | 10 |
| Multi-source synthesis | 10 |
| Conflicting evidence | 5 |
| Insufficient evidence | 5 |
| Persian | 5 |
| Mixed Persian/English technical | 5 |

Each case records the question, category, language, gold paper/chunk keys,
whether multiple sources are required, whether the correct outcome is
insufficient evidence, and claim-level expected support keywords. The corpus is
synthetic but realistic; it contains no private or production documents.

## 2. Procedure

1. Create a disposable database with the full migration history.
2. Seed canonical `Paper`/`WorkspacePaper`/`LibraryResource`/`Document`/
   `DocumentVersion`/`ExtractionRun`/`ExtractedPage`/`ChunkSet`/`DocumentChunk`
   rows, including M2 lexical normalization fields.
3. Generate real document embeddings through the M5 HTTP service, create
   canonical `Embedding` rows and upload payload-v2 points through
   `createConfiguredEmbeddingSink()`.
4. Run `retrieveCanonicalV2` in four modes:
   - `lexical_keyword`: stopword-stripped OR keyword query, Qdrant disabled;
   - `dense`: natural question, lexical channel disabled at the dependency seam;
   - `hybrid`: natural question, both channels;
   - `hybrid_keyword`: keyword query, both channels.
5. Record the top 8 items and map each canonical chunk id back to its dataset
   key.
6. Record evidence in the run ledger and run `groundAnswer` with deterministic
   claim/citation text; validate every citation against the canonical row.
7. Test forged handles, membership revocation, and insufficient-evidence
   refusal.
8. Compute claim support as: the validated cited excerpt contains every expected
   keyword of the claim **and** the citation points at the expected chunk. This
   is a deterministic heuristic, not an entailment model.

K=8 throughout.

## 3. Retrieval quality

### 3.1 Overall (45 answer cases)

| Mode | Recall@8 | Precision@8 | MRR |
|---|---|---|---|
| Lexical keyword probe | 0.815 | 0.815 | 0.667 |
| Dense | 0.907 | 0.907 | 0.772 |
| Hybrid (natural) | 0.907 | 0.907 | 0.772 |
| Hybrid (keyword) | 0.867 | 0.867 | 0.746 |

### 3.2 By category (hybrid keyword / dense)

| Category | Cases | Lexical R / MRR | Dense R / MRR | Hybrid-keyword R / MRR |
|---|---|---|---|---|
| Direct factual | 10 | 1.000 / 0.850 | 1.000 / 0.883 | 1.000 / 0.900 |
| Semantic | 10 | 0.900 / 0.717 | 1.000 / 0.775 | 1.000 / 0.864 |
| Multi-source | 10 | 0.450 / 0.333 | 0.733 / 0.628 | 0.583 / 0.517 |
| Conflicting | 5 | 0.833 / 0.690 | 0.900 / 0.740 | 0.833 / 0.600 |
| Persian | 5 | 1.000 / 0.717 | 1.000 / 0.833 | 1.000 / 0.750 |
| Mixed language | 5 | 0.800 / 0.800 | 0.800 / 0.800 | 0.800 / 0.800 |

### 3.3 By language (dense / hybrid)

| Language | Cases | Recall | MRR |
|---|---|---|---|
| English | 31 | 0.898 | 0.744 |
| Persian | 9 | 1.000 | 0.852 |
| Mixed | 5 | 0.800 | 0.800 |

### 3.4 Channel independence and RRF

- All 45 keyword-hybrid cases contained items from **both** channels
  (`retrieval: "both"`), proving independent lexical and dense execution and
  RRF fusion.
- Lexical found a gold chunk that dense did not in 33 cases at the set level,
  but dense had higher overall recall/MRR.
- **Natural-language lexical limitation:** with the unchanged question, the
  canonical lexical channel (`websearch_to_tsquery`, AND semantics) returned
  **zero candidates in 45/45 cases**. Dense therefore carries natural-language
  hybrid answers. This is an honest product finding, not hidden in an aggregate.
  The keyword probe is what demonstrates the lexical channel itself is healthy.

## 4. Citation integrity

| Check | Result |
|---|---|
| Answer cases with at least one citation | 44 |
| Citations canonical (paper + document + page + chunk) | 44/44 |
| Forged handle `E9999` | rejected, 0 citations |
| Membership revoked before citation | rejected, 0 citations |
| Insufficient-evidence cases with 0 citations | 5/5 |
| Insufficient-evidence `evidenceSufficiency=none` | 5/5 |

## 5. Claim support (heuristic)

| Measure | Count |
|---|---|
| Material claims | 65 |
| Supported (validated citation + expected keywords) | 56 |
| Citation exists but keywords absent | 0 |
| Uncited | 0 |
| Support chunk not retrieved | 9 |
| Supported rate | 86.2% |

The nine misses are retrieval misses, not fabricated citations. No answer
presented an unsupported claim as if it had a validated source. The heuristic
cannot detect subtle overstatement, numerical distortion or claims requiring
external knowledge; it is deliberately labelled as heuristic.

## 6. Conflicting and insufficient evidence

- Conflicting cases require both opposing sources. Dense recall is 0.900; the
  deterministic evaluator confirms both canonical citations are available and
  attributed. A real-model answer may still choose one side; that behaviour is
  evaluated qualitatively in the real-provider smoke, not asserted here.
- Insufficient cases: 5/5 refused without citations and reported
  `evidenceSufficiency=none`.

## 7. Limitations

1. The corpus is small and synthetic. Absolute scores are not a production
   benchmark.
2. Claim support is keyword-based, not NLI. It can over-credit a passage that
   mentions the right terms without entailing the exact claim.
3. The evaluation does not measure a hosted LLM's writing; it measures
   retrieval, canonical grounding and citation integrity.
4. Natural-language lexical AND semantics make the lexical channel weak for
   conversational questions. Improving that is a product decision outside
   M9-B.1.
5. Multi-source retrieval is the weakest category; RRF can dilute a strong
   dense result with weaker lexical candidates (hybrid-keyword recall 0.583 vs
   dense 0.733).

## 8. Reproduce

```bash
# disposable DB with migrations
M9B1_EVAL_DATABASE_URL=postgresql://…/researchflow_m9b1_eval_test \
  node node_modules/.pnpm/tsx@4.22.4/node_modules/tsx/dist/cli.mjs \
  --tsconfig apps/web/tsconfig.json apps/web/eval/m9b1/run.ts

M9B1_EVAL_DATABASE_URL=… M9B1_LEXICAL_OUT=… \
  node … apps/web/eval/m9b1/lexical-natural.ts
```

The embedding and Qdrant environment variables are listed at the top of
`run.ts`. The evaluation refuses a database whose name does not contain
`test`/`eval`.
