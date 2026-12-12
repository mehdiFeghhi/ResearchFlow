/**
 * M9-B.1 — evidence-grounding evaluation harness.
 *
 * This is a reproducible, real-PostgreSQL evaluation. It seeds the versioned
 * corpus in `dataset.json`, optionally generates REAL embeddings through the
 * configured M5 service and uploads REAL Qdrant points through the canonical
 * sink, then runs the canonical retrieval pipeline in lexical, dense and hybrid
 * modes and measures:
 *
 *   - retrieval recall@K, precision@K, MRR and source coverage;
 *   - canonical citation integrity (paper/document/page/chunk) and forged
 *     handle rejection;
 *   - claim-support coverage using deterministic keyword evidence checks
 *     (explicitly a heuristic, not an NLI oracle);
 *   - insufficient-evidence behaviour.
 *
 * The output is machine-readable JSON. It never calls an LLM.
 *
 *   M9B1_EVAL_DATABASE_URL=postgresql://…/researchflow_m9b1_eval_test \
 *   EMBEDDING_SERVICE_URL=http://127.0.0.1:39201/v1 \
 *   EMBEDDING_SERVICE_ALLOW_PRIVATE_NETWORK=true \
 *   EMBEDDING_SERVICE_TRUSTED_HOSTS=127.0.0.1 \
 *   EMBEDDING_SERVICE_MODEL=BAAI/bge-m3 \
 *   EMBEDDING_SERVICE_MODEL_REVISION=5617a9f61b028005a4858fdac845db406aefb181 \
 *   EMBEDDING_SERVICE_DIMENSIONS=1024 EMBEDDING_SERVICE_DISTANCE_METRIC=Cosine \
 *   EMBEDDING_SERVICE_NORMALIZATION=l2 \
 *   QDRANT_URL=http://127.0.0.1:6333 QDRANT_API_KEY=… \
 *   QDRANT_ALLOW_PRIVATE_NETWORK=true QDRANT_TRUSTED_HOSTS=127.0.0.1 \
 *   pnpm --filter @paper-viewer/db exec tsx --tsconfig ../apps/web/tsconfig.json \
 *     ../apps/web/eval/m9b1/run.ts
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Prisma, PrismaClient, type BlockKind } from "@prisma/client";
import {
  collectionNameForFingerprint,
  computeConfigFingerprint,
  uuidV5
} from "@paper-viewer/db/embedding-identity";
import { normalizeLexicalText } from "@paper-viewer/core/lexical-normalization";
import { groundAnswer } from "../../lib/agent/answer";
import { recordEvidence } from "../../lib/agent/tools/evidence-store";
import { resolveEmbeddingConfig, resolveEmbeddingContract } from "../../lib/embedding/config";
import { createEmbeddingProvider } from "../../lib/embedding/provider";
import { createConfiguredEmbeddingSink } from "../../lib/embedding/sink";
import { buildDensePayloadV2 } from "../../lib/qdrant/payload";
import { retrieveCanonicalV2 } from "../../lib/retrieval-v2/service";
import { retrieveEvidenceMultiAspect } from "./multi-aspect";
import { isSynthesisQuery } from "../../lib/agent/tools/evidence-tools";
import type { RetrievalV2Mode, RetrievalV2Result } from "../../lib/retrieval-v2/types";

type ChunkSpec = { key: string; page: number; section: string; text: string };
type PaperSpec = {
  key: string;
  split?: "tuning" | "heldout";
  title: string;
  authors: string[];
  abstract: string;
  source: string;
  language: string;
  chunks: ChunkSpec[];
};
type ClaimSpec = { text: string; supportChunkKey: string; keywords: string[] };
type CaseSpec = {
  id: string;
  split?: "tuning" | "heldout";
  category: string;
  language: string;
  question: string;
  goldChunkKeys: string[];
  goldPaperKeys: string[];
  expectedOutcome: "answer" | "insufficient";
  requiresMultipleSources: boolean;
  claims: ClaimSpec[];
};
type Dataset = { version: string; papers: PaperSpec[]; cases: CaseSpec[] };

const databaseUrl = process.env.M9B1_EVAL_DATABASE_URL ?? "";
if (!/test|eval/i.test(databaseUrl)) {
  throw new Error("M9B1_EVAL_DATABASE_URL must point at a disposable test/eval database.");
}
const limit = Number(process.env.M9B1_EVAL_LIMIT ?? "8");
const excerptChars = 1200;

// Lexical retrieval is exact-term (websearch_to_tsquery AND) semantics. Natural
// language questions therefore contribute only stopwords to that channel, so a
// separate keyword query is used for the lexical measurement. The natural
// question is still used for dense and natural-language hybrid.
const LEXICAL_STOPWORDS = new Set([
  "a","about","across","an","and","are","as","at","be","between","by","can","compare","could","did","do",
  "does","for","from","how","in","into","is","it","its","of","on","or","over","paper","papers","say","says",
  "than","that","the","their","then","there","these","they","this","those","to","under","use","used","using",
  "was","we","what","when","where","which","who","why","with","would","you","according","corpus",
  "چه","چیست","چگونه","در","و","از","به","با","که","این","آن","برای","را","است","هست","می","شود","کرد","کند",
  "های","یک","دو","بر","تا","یا","هم","نیز","اما","اگر","چون","بین","توسط","کدام","آیا","چند","چی","کدام"
]);

function buildLexicalQuery(question: string): string {
  const tokens = question
    .replace(/[\p{P}\p{S}]/gu, " ")
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length > 1)
    .filter((token) => !LEXICAL_STOPWORDS.has(token.toLowerCase()));
  // `websearch_to_tsquery` ANDs whitespace-separated terms; joining with OR
  // makes this an explicit keyword probe of the lexical channel rather than a
  // second copy of the natural-language AND query.
  return tokens.length > 0 ? tokens.join(" OR ") : question;
}

const dataset = JSON.parse(
  readFileSync(fileURLToPath(new URL("./dataset.json", import.meta.url)), "utf8")
) as Dataset;

const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
const runIdSuffix = `${Date.now()}`;
const workspaceId = `m9b1-eval-${runIdSuffix}`;
const userId = `m9b1-eval-user-${runIdSuffix}`;
const agentId = `m9b1-eval-agent-${runIdSuffix}`;
const conversationId = `m9b1-eval-conv-${runIdSuffix}`;
const runId = `m9b1-eval-run-${runIdSuffix}`;

const chunkKeyById = new Map<string, string>();
const chunkMetaById = new Map<
  string,
  { key: string; paperKey: string; paperId: string; documentId: string; pageNumber: number; documentVersionId: string; chunkSetId: string; extractionRunId: string }
>();
const paperIdByKey = new Map<string, string>();

type SeededDoc = {
  paperKey: string;
  paperId: string;
  documentId: string;
  versionId: string;
  extractionRunId: string;
  chunkSetId: string;
  chunkerVersion: string;
  chunks: Array<{ id: string; key: string; text: string; page: number; blockKind: string }>;
};

function lexicalFields(text: string) {
  const normalized = normalizeLexicalText(text);
  return { searchText: normalized.text, searchNormalizationVersion: normalized.version };
}

function sha(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

async function seedWorkspace(): Promise<void> {
  await prisma.user.create({
    data: { id: userId, email: `${userId}@example.test`, name: "Eval User", passwordHash: "x" }
  });
  await prisma.workspace.create({
    data: { id: workspaceId, name: `M9-B.1 eval ${runIdSuffix}`, createdById: userId }
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId, userId, role: "owner" }
  });
  await prisma.agent.create({
    data: { id: agentId, ownerType: "USER", ownerUserId: userId, name: "Eval Agent" }
  });
  await prisma.agentConversation.create({
    data: {
      id: conversationId,
      agentId,
      userId,
      workspaceId,
      hermesSessionId: `${conversationId}-session`,
      title: "M9-B.1 evaluation"
    }
  });
  await prisma.agentRun.create({
    data: {
      id: runId,
      conversationId,
      agentId,
      workspaceId,
      runAsUserId: userId,
      status: "RUNNING",
      hermesSessionId: `${conversationId}-session`,
      idempotencyKey: runId
    }
  });
}

async function seedPaper(spec: PaperSpec, index: number): Promise<SeededDoc> {
  const paperId = `${workspaceId}-paper-${index}`;
  paperIdByKey.set(spec.key, paperId);
  await prisma.paper.create({
    data: {
      id: paperId,
      title: spec.title,
      authors: spec.authors,
      abstract: spec.abstract,
      source: spec.source,
      doi: `10.9001/m9b1.${runIdSuffix}.${index}`
    }
  });
  await prisma.workspacePaper.create({
    data: { workspaceId, paperId, state: "visible" }
  });
  await prisma.libraryResource.create({
    data: {
      workspaceId,
      paperId,
      category: "PAPER",
      title: spec.title,
      ownerNameSnapshot: "M9-B.1 eval",
      accessScope: "WORKSPACE",
      state: "ACTIVE"
    }
  });
  const paperFile = await prisma.paperFile.create({
    data: {
      paperId,
      ownerWorkspaceId: workspaceId,
      objectKey: `${workspaceId}/${paperId}/eval.pdf`,
      fileName: "paper.pdf",
      contentType: "application/pdf",
      byteLength: 1_000,
      sha256: sha(`file-${paperId}`),
      pageCount: 1
    }
  });
  const document = await prisma.document.create({
    data: { workspaceId, paperId }
  });
  const version = await prisma.documentVersion.create({
    data: {
      workspaceId,
      documentId: document.id,
      paperId,
      version: 1,
      paperFileId: paperFile.id,
      sha256: paperFile.sha256,
      pageCount: 1,
      status: "READY",
      extractor: "m9b1-eval@1"
    }
  });
  const extractionRun = await prisma.extractionRun.create({
    data: {
      workspaceId,
      documentVersionId: version.id,
      kind: "extract",
      status: "QUEUED",
      engine: "eval",
      engineVersion: "1",
      configHash: "hash"
    }
  });
  const now = new Date();
  await prisma.extractionRun.update({
    where: { workspaceId_id: { workspaceId, id: extractionRun.id } },
    data: { status: "RUNNING", startedAt: now }
  });
  const pageNumbers = [...new Set(spec.chunks.map((chunk) => chunk.page))].sort((a, b) => a - b);
  const pageIdByNumber = new Map<number, string>();
  for (const pageNumber of pageNumbers) {
    const page = await prisma.extractedPage.create({
      data: {
        workspaceId,
        extractionRunId: extractionRun.id,
        pageNumber,
        widthPt: 600,
        heightPt: 800,
        rotation: 0,
        text: spec.chunks
          .filter((chunk) => chunk.page === pageNumber)
          .map((chunk) => chunk.text)
          .join("\n"),
        textSha256: sha(`page-${paperId}-${pageNumber}`)
      }
    });
    pageIdByNumber.set(pageNumber, page.id);
  }
  await prisma.extractionRun.update({
    where: { workspaceId_id: { workspaceId, id: extractionRun.id } },
    data: { status: "SUCCEEDED", finishedAt: now }
  });
  const chunkSet = await prisma.chunkSet.create({
    data: {
      workspaceId,
      documentVersionId: version.id,
      extractionRunId: extractionRun.id,
      chunkerVersion: "m9b1-eval@1",
      configHash: "hash"
    }
  });
  const created = await prisma.documentChunk.createManyAndReturn({
    data: spec.chunks.map((chunk, ord) => ({
      workspaceId,
      chunkSetId: chunkSet.id,
      documentVersionId: version.id,
      extractionRunId: extractionRun.id,
      pageId: pageIdByNumber.get(chunk.page)!,
      ord,
      text: chunk.text,
      ...lexicalFields(chunk.text),
      blockKind: "PARAGRAPH" as BlockKind,
      pageNumber: chunk.page,
      endPage: chunk.page,
      sectionPath: chunk.section,
      bbox: { x: 12, y: 20, w: 500, h: 40 } as Prisma.InputJsonValue,
      charStart: 0,
      charEnd: chunk.text.length,
      tokenCount: chunk.text.split(/\s+/).length,
      chunkKey: chunk.key
    }))
  });
  await prisma.chunkSet.update({
    where: { workspaceId_id: { workspaceId, id: chunkSet.id } },
    data: { status: "READY", finishedAt: now }
  });
  await prisma.documentVersion.update({
    where: { workspaceId_id: { workspaceId, id: version.id } },
    data: { activeExtractionRunId: extractionRun.id, activeChunkSetId: chunkSet.id }
  });
  await prisma.document.update({
    where: { workspaceId_id: { workspaceId, id: document.id } },
    data: { currentVersionId: version.id }
  });

  const chunks = spec.chunks.map((chunk) => {
    const row = created.find((candidate) => candidate.ord === spec.chunks.indexOf(chunk))!;
    chunkKeyById.set(row.id, chunk.key);
    chunkMetaById.set(row.id, {
      key: chunk.key,
      paperKey: spec.key,
      paperId,
      documentId: document.id,
      pageNumber: chunk.page,
      documentVersionId: version.id,
      chunkSetId: chunkSet.id,
      extractionRunId: extractionRun.id
    });
    return { id: row.id, key: chunk.key, text: chunk.text, page: chunk.page, blockKind: "PARAGRAPH" };
  });

  return {
    paperKey: spec.key,
    paperId,
    documentId: document.id,
    versionId: version.id,
    extractionRunId: extractionRun.id,
    chunkSetId: chunkSet.id,
    chunkerVersion: "m9b1-eval@1",
    chunks
  };
}

type DenseSetup = {
  configured: boolean;
  error: string | null;
  collectionName: string | null;
  fingerprint: string | null;
  dimensions: number | null;
  distanceMetric: string | null;
};

async function seedDense(docs: SeededDoc[]): Promise<DenseSetup> {
  const empty: DenseSetup = {
    configured: false,
    error: null,
    collectionName: null,
    fingerprint: null,
    dimensions: null,
    distanceMetric: null
  };
  let contract: Awaited<ReturnType<typeof resolveEmbeddingContract>>;
  try {
    contract = await resolveEmbeddingContract(workspaceId, prisma);
  } catch (error) {
    return { ...empty, error: error instanceof Error ? error.message : "contract-error" };
  }
  if (!contract) return empty;

  let runtime: Awaited<ReturnType<typeof resolveEmbeddingConfig>>;
  try {
    runtime = await resolveEmbeddingConfig(workspaceId, prisma);
  } catch (error) {
    return { ...empty, error: error instanceof Error ? error.message : "config-error" };
  }
  const provider = createEmbeddingProvider(runtime, { retryDelaysMs: [] });
  const sink = createConfiguredEmbeddingSink();
  const fingerprint = computeConfigFingerprint({
    provider: contract.provider,
    model: contract.model,
    modelRevision: contract.modelRevision,
    dimensions: contract.dimensions,
    distanceMetric: contract.distanceMetric,
    normalization: contract.normalization,
    representationType: contract.representationType
  });
  const collectionName = collectionNameForFingerprint(fingerprint);
  try {
    await sink.ensureCollection({
      collectionName,
      dimensions: contract.dimensions,
      distanceMetric: contract.distanceMetric
    });
  } catch (error) {
    return {
      ...empty,
      error: error instanceof Error ? error.message : "qdrant-collection-error",
      collectionName,
      fingerprint,
      dimensions: contract.dimensions,
      distanceMetric: contract.distanceMetric
    };
  }

  for (const doc of docs) {
    const generation = await prisma.embeddingGeneration.create({
      data: {
        workspaceId,
        documentId: doc.documentId,
        documentVersionId: doc.versionId,
        extractionRunId: doc.extractionRunId,
        chunkSetId: doc.chunkSetId,
        provider: contract.provider,
        model: contract.model,
        modelRevision: contract.modelRevision,
        dimensions: contract.dimensions,
        distanceMetric: contract.distanceMetric,
        normalization: contract.normalization,
        representationType: contract.representationType,
        configFingerprint: fingerprint,
        collectionName,
        status: "PENDING",
        expectedChunkCount: doc.chunks.length
      }
    });
    await prisma.embeddingGeneration.update({
      where: { workspaceId_id: { workspaceId, id: generation.id } },
      data: { status: "EMBEDDING" }
    });
    const vectors = await provider.embedBatch(doc.chunks.map((chunk) => chunk.text));
    const points = [];
    for (let index = 0; index < doc.chunks.length; index += 1) {
      const chunk = doc.chunks[index]!;
      const embedding = await prisma.embedding.create({
        data: {
          workspaceId,
          embeddingGenerationId: generation.id,
          documentId: doc.documentId,
          documentVersionId: doc.versionId,
          extractionRunId: doc.extractionRunId,
          chunkSetId: doc.chunkSetId,
          documentChunkId: chunk.id,
          representationType: contract.representationType,
          inputFingerprint: `sha256:${sha(chunk.text)}`,
          provider: contract.provider,
          model: contract.model,
          modelRevision: contract.modelRevision,
          dimensions: contract.dimensions,
          distanceMetric: contract.distanceMetric,
          normalization: contract.normalization,
          configFingerprint: fingerprint,
          collectionName,
          qdrantPointId: uuidV5(`${generation.id}:${chunk.id}`),
          syncStatus: "PENDING"
        }
      });
      points.push({
        id: embedding.qdrantPointId,
        vector: vectors[index]!,
        payload: buildDensePayloadV2({
          workspaceId,
          paperId: doc.paperId,
          documentId: doc.documentId,
          documentVersionId: doc.versionId,
          extractionRunId: doc.extractionRunId,
          chunkSetId: doc.chunkSetId,
          documentChunkId: chunk.id,
          embeddingGenerationId: generation.id,
          embeddingId: embedding.id,
          representationType: contract.representationType,
          provider: contract.provider,
          model: contract.model,
          modelRevision: contract.modelRevision,
          dimensions: contract.dimensions,
          distanceMetric: contract.distanceMetric,
          normalization: contract.normalization,
          configFingerprint: fingerprint,
          chunkerVersion: doc.chunkerVersion,
          blockKind: chunk.blockKind,
          pageNumber: chunk.page,
          endPage: chunk.page,
          indexedAt: new Date()
        })
      });
    }
    const syncedAt = new Date();
    await sink.upsert({ collectionName, points });
    await prisma.embedding.updateMany({
      where: { workspaceId, embeddingGenerationId: generation.id },
      data: { syncStatus: "UPSERTED", embeddedAt: syncedAt, syncedAt }
    });
    await prisma.embeddingGeneration.update({
      where: { workspaceId_id: { workspaceId, id: generation.id } },
      data: {
        status: "READY",
        embeddedChunkCount: doc.chunks.length,
        syncedChunkCount: doc.chunks.length,
        qdrantSyncedAt: syncedAt
      }
    });
  }

  return {
    configured: true,
    error: null,
    collectionName,
    fingerprint,
    dimensions: contract.dimensions,
    distanceMetric: contract.distanceMetric
  };
}

type ModeResult = {
  mode: RetrievalV2Mode;
  degradedCodes: string[];
  items: number;
  channelCounts: { lexical: number; dense: number; both: number };
  chunkKeys: string[];
  aspectQueries?: string[];
};

type EvalMode =
  | "lexical"
  | "lexical_natural"
  | "dense"
  | "hybrid"
  | "hybrid_keyword"
  | "hybrid_multi_aspect"
  | "hybrid_synthesis";

function modeResult(
  result: Pick<RetrievalV2Result, "retrieval" | "items">,
  aspectQueries?: string[]
): ModeResult {
  return {
    mode: result.retrieval.mode,
    degradedCodes: result.retrieval.degraded.map((entry) => entry.code),
    items: result.items.length,
    channelCounts: {
      lexical: result.items.filter((item) => item.retrieval === "lexical").length,
      dense: result.items.filter((item) => item.retrieval === "dense").length,
      both: result.items.filter((item) => item.retrieval === "both").length
    },
    chunkKeys: result.items
      .map((item) => chunkKeyById.get(item.chunkId))
      .filter((key): key is string => Boolean(key)),
    ...(aspectQueries && aspectQueries.length > 1 ? { aspectQueries } : {})
  };
}

async function runMode(query: string, mode: EvalMode, limitOverride?: number): Promise<ModeResult> {
  const effectiveLimit = limitOverride ?? limit;
  const request = {
    workspaceId,
    viewerId: userId,
    scope: "workspace" as const,
    scopeId: null,
    query,
    limit: effectiveLimit
  };
  if (mode === "hybrid_synthesis") {
    // M9-B.2 policy: synthesis questions use the configured ceiling (12 in the
    // evaluation), single-topic questions keep the K=8 window.
    const synthesisLimit = isSynthesisQuery(query) ? 12 : limit;
    const result = await retrieveCanonicalV2({ ...request, limit: synthesisLimit }, prisma);
    return modeResult(result);
  }
  if (mode === "hybrid_multi_aspect") {
    const multi = await retrieveEvidenceMultiAspect({ request, db: prisma, limit: effectiveLimit });
    return modeResult({ retrieval: multi.primary.retrieval, items: multi.items }, multi.queries);
  }
  const deps =
    mode === "lexical" || mode === "lexical_natural"
      ? { getQdrantClient: () => ({ client: null, configurationError: false }) }
      : mode === "dense"
        ? { lexicalSearch: async () => [] }
        : {};
  const result: RetrievalV2Result = await retrieveCanonicalV2(request, prisma, deps as never);
  return modeResult(result);
}

function scoreRetrieval(gold: string[], retrieved: string[]) {
  if (gold.length === 0) {
    return { recall: null, precision: null, mrr: null };
  }
  const goldSet = new Set(gold);
  const hits = retrieved.filter((key) => goldSet.has(key));
  const firstIndex = retrieved.findIndex((key) => goldSet.has(key));
  return {
    recall: hits.length / goldSet.size,
    precision: hits.length / Math.min(limit, goldSet.size),
    mrr: firstIndex >= 0 ? 1 / (firstIndex + 1) : 0
  };
}

function normalizeForMatch(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/\u200c/g, "")
    .replace(/[\u064B-\u0652]/g, "")
    .toLowerCase();
}

function containsAll(haystack: string, needles: string[]): boolean {
  const text = normalizeForMatch(haystack);
  return needles.every((needle) => text.includes(normalizeForMatch(needle)));
}

async function evaluateCase(caseSpec: CaseSpec) {
  const keywordQuery = buildLexicalQuery(caseSpec.question);
  const modes: Record<string, ModeResult> = {
    lexical_keyword: await runMode(keywordQuery, "lexical"),
    lexical_natural: await runMode(caseSpec.question, "lexical_natural"),
    dense: await runMode(caseSpec.question, "dense"),
    hybrid: await runMode(caseSpec.question, "hybrid"),
    hybrid_keyword: await runMode(keywordQuery, "hybrid_keyword"),
    hybrid_multi_aspect: await runMode(caseSpec.question, "hybrid_multi_aspect"),
    hybrid_synthesis: await runMode(caseSpec.question, "hybrid_synthesis")
  };
  const scores: Record<string, ReturnType<typeof scoreRetrieval>> = {};
  for (const [mode, value] of Object.entries(modes)) {
    scores[mode] = scoreRetrieval(caseSpec.goldChunkKeys, value.chunkKeys);
  }

  if (caseSpec.expectedOutcome === "insufficient") {
    const refusal = await groundAnswer({
      db: prisma,
      runId,
      workspaceId,
      userId,
      output: "No relevant evidence was found in the readable papers for this question."
    });
    const forged = await groundAnswer({
      db: prisma,
      runId,
      workspaceId,
      userId,
      output: "A fabricated claim [E9999]."
    });
    return {
      id: caseSpec.id,
      split: caseSpec.split ?? "tuning",
      category: caseSpec.category,
      language: caseSpec.language,
      question: caseSpec.question,
      keywordQuery,
      expectedOutcome: caseSpec.expectedOutcome,
      modes,
      scores,
      insufficient: {
        citations: refusal.citations.length,
        sufficiency: refusal.evidenceSufficiency,
        forgedCitations: forged.citations.length,
        forgedRejected: forged.validation.rejectedHandles.includes("E9999")
      }
    };
  }

  // Record the retrieved gold chunks and cite them in a deterministic answer.
  const handlesByChunkId = new Map<string, string>();
  const seenChunks = new Set<string>();
  for (const claim of caseSpec.claims) {
    for (const mode of ["hybrid_synthesis", "hybrid_multi_aspect", "hybrid_keyword", "hybrid", "lexical_natural", "lexical_keyword", "dense"] as const) {
      const value = modes[mode]!;
      if (!value.chunkKeys.includes(claim.supportChunkKey)) continue;
      // Find the canonical id for this key among this round's retrieved items.
      const chunkId = [...chunkKeyById.entries()].find(([, key]) => key === claim.supportChunkKey)?.[0];
      if (chunkId && !seenChunks.has(chunkId)) {
        seenChunks.add(chunkId);
        const result = await retrieveChunkEvidence(chunkId);
        if (result) handlesByChunkId.set(chunkId, result);
      }
      break;
    }
  }

  const answerParts: string[] = [];
  for (const claim of caseSpec.claims) {
    const entry = [...handlesByChunkId.entries()].find(
      ([chunkId]) => chunkKeyById.get(chunkId) === claim.supportChunkKey
    );
    answerParts.push(entry ? `${claim.text} [${entry[1]}]` : claim.text);
  }
  const grounded = await groundAnswer({
    db: prisma,
    runId,
    workspaceId,
    userId,
    output: answerParts.join(" ")
  });

  const citations = grounded.citations.map((citation) => {
    const meta = chunkMetaById.get(citation.chunkId);
    return {
      handle: citation.handle,
      paperId: citation.paper.id,
      expectedPaperId: meta?.paperId ?? null,
      documentId: citation.document.id,
      expectedDocumentId: meta?.documentId ?? null,
      pageNumber: citation.pageNumber,
      expectedPageNumber: meta?.pageNumber ?? null,
      chunkKey: meta?.key ?? null
    };
  });

  const claimResults = caseSpec.claims.map((claim) => {
    const meta = [...chunkMetaById.values()].find((entry) => entry.key === claim.supportChunkKey);
    const citation = citations.find((entry) => entry.chunkKey === claim.supportChunkKey);
    if (!citation) {
      const retrieved = Object.values(modes).some((mode) => mode.chunkKeys.includes(claim.supportChunkKey));
      return {
        claim: claim.text,
        supportChunkKey: claim.supportChunkKey,
        status: retrieved ? "not_cited" : "not_retrieved",
        supported: false
      };
    }
    const chunkText =
      [...chunkMetaById.entries()].find(([, entry]) => entry.key === claim.supportChunkKey)?.[0] ?? null;
    const excerpt = grounded.citations.find((entry) => entry.chunkId === chunkText)?.excerpt ?? "";
    const supported = containsAll(excerpt, claim.keywords);
    return {
      claim: claim.text,
      supportChunkKey: claim.supportChunkKey,
      status: supported ? "supported" : "unsupported_keywords",
      supported,
      expectedPaperId: meta?.paperId ?? null
    };
  });

  const canonicalCitations =
    citations.length > 0 &&
    citations.every(
      (citation) =>
        citation.paperId === citation.expectedPaperId &&
        citation.documentId === citation.expectedDocumentId &&
        citation.pageNumber === citation.expectedPageNumber
    );

  return {
    id: caseSpec.id,
    split: caseSpec.split ?? "tuning",
    category: caseSpec.category,
    language: caseSpec.language,
    question: caseSpec.question,
    keywordQuery,
    expectedOutcome: caseSpec.expectedOutcome,
    requiresMultipleSources: caseSpec.requiresMultipleSources,
    modes,
    scores,
    citations,
    citationIntegrity: {
      canonical: canonicalCitations,
      count: citations.length,
      rejected: grounded.validation.rejectedHandles
    },
    claimResults
  };
}

async function retrieveChunkEvidence(chunkId: string): Promise<string | null> {
  const meta = chunkMetaById.get(chunkId);
  if (!meta) return null;
  const row = await prisma.documentChunk.findUniqueOrThrow({
    where: { workspaceId_id: { workspaceId, id: chunkId } },
    select: {
      text: true,
      pageNumber: true,
      endPage: true,
      sectionPath: true,
      charStart: true,
      charEnd: true,
      bbox: true
    }
  });
  const evidence = await recordEvidence({
    db: prisma,
    runId,
    excerptChars,
    item: {
      paperId: meta.paperId,
      documentId: meta.documentId,
      documentVersionId: meta.documentVersionId,
      chunkSetId: meta.chunkSetId,
      chunkId,
      pageNumber: row.pageNumber,
      endPage: row.endPage,
      sectionPath: row.sectionPath,
      charStart: row.charStart,
      charEnd: row.charEnd,
      bbox: row.bbox,
      excerpt: row.text,
      retrievalMethod: "hybrid",
      rrfScore: null,
      lexicalRank: null,
      denseRank: null
    }
  });
  return `E${evidence.ordinal}`;
}

function aggregate(rows: Array<Record<string, unknown>>) {
  const groups = new Map<
    string,
    { recall: number[]; precision: number[]; mrr: number[]; items: number[]; zero: number }
  >();
  const add = (
    group: string,
    values: { recall: number | null; precision: number | null; mrr: number | null },
    itemCount: number
  ) => {
    if (values.recall === null || values.precision === null || values.mrr === null) return;
    const bucket = groups.get(group) ?? { recall: [], precision: [], mrr: [], items: [], zero: 0 };
    bucket.recall.push(values.recall);
    bucket.precision.push(values.precision);
    bucket.mrr.push(values.mrr);
    bucket.items.push(itemCount);
    if (itemCount === 0) bucket.zero += 1;
    groups.set(group, bucket);
  };
  for (const row of rows) {
    const scores = row.scores as Record<string, { recall: number | null; precision: number | null; mrr: number | null }>;
    const modes = row.modes as Record<string, { items: number }>;
    const split = String(row.split ?? "tuning");
    for (const [mode, value] of Object.entries(scores)) {
      const itemCount = modes[mode]?.items ?? 0;
      add(`${row.category}|${mode}`, value, itemCount);
      add(`${row.language}|${mode}`, value, itemCount);
      add(`${split}|${mode}`, value, itemCount);
      add(`${split}|${row.category}|${mode}`, value, itemCount);
      add(`all|${mode}`, value, itemCount);
    }
  }
  const mean = (values: number[]) =>
    values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;
  return Object.fromEntries(
    [...groups.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([group, bucket]) => [
        group,
        {
          cases: bucket.recall.length,
          recall: mean(bucket.recall),
          precision: mean(bucket.precision),
          mrr: mean(bucket.mrr),
          zeroResultRate: bucket.zero / bucket.recall.length,
          meanCandidates: mean(bucket.items)
        }
      ])
  );
}

async function main(): Promise<void> {
  await seedWorkspace();
  const docs: SeededDoc[] = [];
  for (let index = 0; index < dataset.papers.length; index += 1) {
    docs.push(await seedPaper(dataset.papers[index]!, index));
  }
  const dense = await seedDense(docs);

  const results = [];
  for (const caseSpec of dataset.cases) {
    results.push(await evaluateCase(caseSpec));
  }

  // Revocation: a previously valid handle must be rejected after membership is
  // disabled, before any citation can be presented.
  const anyCitation = results
    .flatMap((result) => (result as { citations?: Array<{ handle: string }> }).citations ?? [])
    .find((citation) => citation.handle);
  let revoked = { tested: false, rejected: false };
  if (anyCitation) {
    await prisma.workspaceMembership.update({
      where: { workspaceId_userId: { workspaceId, userId } },
      data: { status: "DISABLED" }
    });
    try {
      const grounded = await groundAnswer({
        db: prisma,
        runId,
        workspaceId,
        userId,
        output: `A claim [${anyCitation.handle}].`
      });
      revoked = { tested: true, rejected: grounded.citations.length === 0 };
    } finally {
      await prisma.workspaceMembership.update({
        where: { workspaceId_userId: { workspaceId, userId } },
        data: { status: "ACTIVE" }
      });
    }
  }

  const answerRows = results.filter((result) => result.expectedOutcome === "answer");
  const hybridBothCases = answerRows.filter((result) => {
    const mode = (result as { modes: Record<string, ModeResult> }).modes.hybrid_keyword!;
    return mode.channelCounts.both > 0;
  }).length;
  const lexicalAddsGold = answerRows.filter((result) => {
    const row = result as unknown as {
      modes: Record<string, ModeResult>;
      scores: Record<string, { recall: number | null }>;
    };
    const lexicalHits = new Set(row.modes.lexical_natural!.chunkKeys);
    const denseKeys = new Set(row.modes.dense!.chunkKeys);
    return [...lexicalHits].some((key) => !denseKeys.has(key));
  }).length;
  const claimRows = answerRows.flatMap((result) =>
    ((result as { claimResults?: Array<{ status: string }> }).claimResults ?? []).map((claim) => ({
      category: result.category,
      language: result.language,
      status: claim.status
    }))
  );
  const claimStatus = (status: string) => claimRows.filter((claim) => claim.status === status).length;
  const insufficientRows = results.filter((result) => result.expectedOutcome === "insufficient");

  const report = {
    version: dataset.version,
    generatedAt: new Date().toISOString(),
    config: {
      database: new URL(databaseUrl).pathname.replace(/^\//, ""),
      limit,
      lexicalQueryStrategy:
        "lexical_keyword = stopword-stripped OR keyword probe; lexical_natural = unchanged question through the M9-B.2 strict-then-relaxed planner; dense/hybrid/hybrid_multi_aspect = unchanged question",
      multiAspectStrategy:
        "hybrid_multi_aspect = rejected experiment (full question plus up to two aspects, RRF merged); hybrid_synthesis = production policy (K=12 for synthesis questions, K=8 otherwise)",
      corpusPapers: dataset.papers.length,
      corpusChunks: dataset.papers.reduce((sum, paper) => sum + paper.chunks.length, 0),
      cases: dataset.cases.length,
      dense
    },
    aggregates: aggregate(answerRows as Array<Record<string, unknown>>),
    rrfEvidence: {
      hybridKeywordCasesWithBothChannels: hybridBothCases,
      casesWhereLexicalFoundAGoldChunkDenseMissed: lexicalAddsGold
    },
    citationIntegrity: {
      casesWithCitations: answerRows.filter((result) => (result as { citations: unknown[] }).citations.length > 0).length,
      canonicalCitations: answerRows.filter(
        (result) => (result as { citationIntegrity: { canonical: boolean } }).citationIntegrity.canonical
      ).length,
      forgedRejected: insufficientRows.every(
        (result) =>
          (result as { insufficient: { forgedRejected: boolean; forgedCitations: number } }).insufficient
            .forgedRejected &&
          (result as { insufficient: { forgedCitations: number } }).insufficient.forgedCitations === 0
      ),
      revocationRejected: revoked
    },
    claimSupport: {
      heuristic: "all expected keywords of the claim occur in the validated cited excerpt and the citation points at the expected canonical chunk",
      totalClaims: claimRows.length,
      supported: claimStatus("supported"),
      unsupportedKeywords: claimStatus("unsupported_keywords"),
      notCited: claimStatus("not_cited"),
      notRetrieved: claimStatus("not_retrieved"),
      supportedRate:
        claimRows.length === 0 ? null : claimStatus("supported") / claimRows.length
    },
    insufficientEvidence: {
      cases: insufficientRows.length,
      refusedWithoutCitations: insufficientRows.filter(
        (result) => (result as { insufficient: { citations: number } }).insufficient.citations === 0
      ).length,
      sufficiencyNone: insufficientRows.filter(
        (result) => (result as { insufficient: { sufficiency: string } }).insufficient.sufficiency === "none"
      ).length
    },
    cases: results
  };

  const serialized = JSON.stringify(report, null, 2);
  const output = process.env.M9B1_EVAL_OUT;
  if (output) {
    const { writeFileSync } = await import("node:fs");
    writeFileSync(output, `${serialized}\n`);
  }
  console.log(serialized);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
