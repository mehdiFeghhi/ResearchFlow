/**
 * M9-B.6 — deterministic dense-index rebuild from canonical PostgreSQL rows.
 *
 * Qdrant is a derived index. When its volume is lost or a collection is
 * missing, this command recreates the collection from the canonical
 * `DocumentChunk` text and the immutable embedding-generation identity stored
 * in PostgreSQL. It never changes the model, revision, dimensions, metric or
 * normalization: a mismatch is a hard failure.
 *
 *   DATABASE_URL=... EMBEDDING_SERVICE_URL=... QDRANT_URL=... \
 *   pnpm --filter @paper-viewer/db exec tsx --tsconfig ../../apps/web/tsconfig.json \
 *     ../../apps/web/scripts/m9b6-reindex.ts [--workspace <id>] [--dry-run]
 *
 * Output is a machine-readable JSON summary on stdout.
 */
import { PrismaClient } from "@prisma/client";
import { collectionNameForFingerprint } from "@paper-viewer/db/embedding-identity";
import { resolveEmbeddingConfig } from "../lib/embedding/config";
import { createEmbeddingProvider } from "../lib/embedding/provider";
import { createConfiguredEmbeddingSink } from "../lib/embedding/sink";
import { buildDensePayloadV2 } from "../lib/qdrant/payload";

const prisma = new PrismaClient();

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function sameIdentity(
  generation: {
    provider: string;
    model: string;
    modelRevision: string;
    dimensions: number;
    distanceMetric: string;
    normalization: string;
    representationType: string;
  },
  runtime: {
    provider: string;
    model: string;
    modelRevision: string;
    dimensions: number;
    distanceMetric: string;
    normalization: string;
  }
): boolean {
  return (
    generation.provider === runtime.provider &&
    generation.model === runtime.model &&
    generation.modelRevision === runtime.modelRevision &&
    generation.dimensions === runtime.dimensions &&
    generation.distanceMetric === runtime.distanceMetric &&
    generation.normalization === runtime.normalization &&
    generation.representationType === "chunk"
  );
}

async function main(): Promise<void> {
  const workspaceFilter = arg("workspace");
  const dryRun = process.argv.includes("--dry-run");
  const sink = createConfiguredEmbeddingSink();
  const summaries: Array<Record<string, unknown>> = [];

  const generations = await prisma.embeddingGeneration.findMany({
    where: {
      status: "READY",
      ...(workspaceFilter ? { workspaceId: workspaceFilter } : {}),
      embeddings: { some: {} }
    },
    include: {
      embeddings: { include: { documentChunk: true } },
      chunkSet: true,
      document: true
    },
    orderBy: [{ workspaceId: "asc" }, { createdAt: "asc" }]
  });

  if (generations.length === 0) {
    console.log(JSON.stringify({ ok: false, error: "no READY embedding generations with embeddings" }));
    process.exitCode = 1;
    return;
  }

  const runtimeByWorkspace = new Map<string, Awaited<ReturnType<typeof resolveEmbeddingConfig>>>();
  let totalPoints = 0;

  for (const generation of generations) {
    let runtime = runtimeByWorkspace.get(generation.workspaceId);
    if (!runtime) {
      runtime = await resolveEmbeddingConfig(generation.workspaceId);
      runtimeByWorkspace.set(generation.workspaceId, runtime);
    }
    if (!sameIdentity(generation, runtime)) {
      summaries.push({
        generationId: generation.id,
        workspaceId: generation.workspaceId,
        ok: false,
        error: "generation identity does not match the active embedding configuration"
      });
      process.exitCode = 1;
      continue;
    }
    const expectedCollection = collectionNameForFingerprint(generation.configFingerprint);
    if (expectedCollection !== generation.collectionName) {
      summaries.push({
        generationId: generation.id,
        workspaceId: generation.workspaceId,
        ok: false,
        error: "collection name does not match the config fingerprint"
      });
      process.exitCode = 1;
      continue;
    }

    const ordered = [...generation.embeddings].sort(
      (left, right) => left.documentChunk.ord - right.documentChunk.ord
    );
    if (dryRun) {
      summaries.push({
        generationId: generation.id,
        workspaceId: generation.workspaceId,
        collectionName: generation.collectionName,
        points: ordered.length,
        dryRun: true
      });
      continue;
    }

    await sink.ensureCollection({
      collectionName: generation.collectionName,
      dimensions: generation.dimensions,
      distanceMetric: generation.distanceMetric
    });

    const provider = createEmbeddingProvider(runtime, { retryDelaysMs: [] });
    const vectors = await provider.embedBatch(ordered.map((embedding) => embedding.documentChunk.text));
    if (vectors.length !== ordered.length) {
      throw new Error(`embedding provider returned ${vectors.length} vectors for ${ordered.length} chunks`);
    }
    for (const vector of vectors) {
      if (vector.length !== generation.dimensions) {
        throw new Error(`provider returned ${vector.length} dimensions, expected ${generation.dimensions}`);
      }
    }

    const indexedAt = new Date();
    const points = ordered.map((embedding, index) => {
      const chunk = embedding.documentChunk;
      return {
        id: embedding.qdrantPointId,
        vector: vectors[index]!,
        payload: buildDensePayloadV2({
          workspaceId: generation.workspaceId,
          paperId: generation.document.paperId,
          documentId: generation.documentId,
          documentVersionId: generation.documentVersionId,
          extractionRunId: generation.extractionRunId,
          chunkSetId: generation.chunkSetId,
          documentChunkId: chunk.id,
          embeddingGenerationId: generation.id,
          embeddingId: embedding.id,
          representationType: generation.representationType,
          provider: generation.provider,
          model: generation.model,
          modelRevision: generation.modelRevision,
          dimensions: generation.dimensions,
          distanceMetric: generation.distanceMetric,
          normalization: generation.normalization,
          configFingerprint: generation.configFingerprint,
          chunkerVersion: generation.chunkSet.chunkerVersion,
          blockKind: chunk.blockKind,
          pageNumber: chunk.pageNumber,
          endPage: chunk.endPage,
          indexedAt
        })
      };
    });

    const batchSize = 128;
    for (let offset = 0; offset < points.length; offset += batchSize) {
      await sink.upsert({
        collectionName: generation.collectionName,
        points: points.slice(offset, offset + batchSize)
      });
    }

    await prisma.embedding.updateMany({
      where: { workspaceId: generation.workspaceId, embeddingGenerationId: generation.id },
      data: { syncStatus: "UPSERTED", embeddedAt: indexedAt, syncedAt: indexedAt }
    });
    await prisma.embeddingGeneration.update({
      where: { workspaceId_id: { workspaceId: generation.workspaceId, id: generation.id } },
      data: {
        embeddedChunkCount: ordered.length,
        syncedChunkCount: ordered.length,
        qdrantSyncedAt: indexedAt,
        error: null
      }
    });

    totalPoints += points.length;
    summaries.push({
      generationId: generation.id,
      workspaceId: generation.workspaceId,
      collectionName: generation.collectionName,
      points: points.length,
      dimensions: generation.dimensions,
      model: generation.model,
      modelRevision: generation.modelRevision,
      ok: true
    });
  }

  console.log(
    JSON.stringify({
      ok: process.exitCode !== 1,
      dryRun,
      generations: generations.length,
      totalPoints,
      collections: [...new Set(summaries.map((summary) => summary.collectionName).filter(Boolean))],
      summaries
    })
  );
}

main()
  .catch((error: unknown) => {
    console.log(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
