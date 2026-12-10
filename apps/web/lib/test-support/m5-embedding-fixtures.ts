/**
 * M5 test support — seed a complete canonical document with a Workspace
 * embedding identity. Used by the fake-service lifecycle suite and the real
 * BGE-M3 + Qdrant integration suite.
 *
 * Test-only: never imported by production code.
 */

import type { PrismaClient } from "@prisma/client";
import {
  createExtractedPage,
  createExtractionBlock,
  createExtractionRun,
  startExtractionRun,
  succeedExtractionRun
} from "@paper-viewer/db/extraction";
import { buildChunkSetFromExtractionRun } from "@paper-viewer/db/chunking";

export type M5EmbeddingIdentity = {
  model: string;
  modelRevision: string;
  dimensions: number;
  distanceMetric: string;
  normalization: string;
  batchSize?: number;
  timeoutMs?: number;
};

export type M5SeededDocument = {
  userId: string;
  workspaceId: string;
  paperId: string;
  documentId: string;
  documentVersionId: string;
  extractionRunId: string;
  chunkSetId: string;
  chunkCount: number;
  chunkIds: string[];
  texts: string[];
};

export async function seedM5Document(input: {
  prisma: PrismaClient;
  run: string;
  sequence: number;
  identity: M5EmbeddingIdentity;
  texts?: string[];
}): Promise<M5SeededDocument> {
  const { prisma, run, sequence, identity } = input;
  const texts = input.texts ?? [
    "graph retrieval canonical evidence",
    "machine learning dense vectors",
    "citation page geometry and offsets"
  ];

  const user = await prisma.user.create({
    data: { email: `m5-${run}-${sequence}@example.com`, passwordHash: "test" }
  });
  const workspace = await prisma.workspace.create({
    data: { name: `M5 ${run} ${sequence}`, createdById: user.id }
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  const paper = await prisma.paper.create({
    data: {
      title: `M5 paper ${sequence}`,
      authors: [],
      source: "test",
      sourceId: `m5-${run}-${sequence}`
    }
  });
  await prisma.workspacePaper.create({
    data: { workspaceId: workspace.id, paperId: paper.id, state: "visible" }
  });
  await prisma.libraryResource.create({
    data: {
      workspaceId: workspace.id,
      paperId: paper.id,
      category: "PAPER",
      title: paper.title,
      ownerId: user.id,
      ownerNameSnapshot: "Owner",
      accessScope: "WORKSPACE",
      state: "ACTIVE"
    }
  });
  const paperFile = await prisma.paperFile.create({
    data: {
      paperId: paper.id,
      ownerWorkspaceId: workspace.id,
      objectKey: `m5/${run}/${sequence}.pdf`,
      fileName: `paper-${sequence}.pdf`,
      contentType: "application/pdf",
      byteLength: 64,
      sha256: `m5-${run}-${sequence}`
    }
  });
  const document = await prisma.document.create({
    data: { workspaceId: workspace.id, paperId: paper.id }
  });
  const version = await prisma.documentVersion.create({
    data: {
      workspaceId: workspace.id,
      documentId: document.id,
      paperId: paper.id,
      paperFileId: paperFile.id,
      version: 1,
      sha256: `m5-${run}-${sequence}`,
      status: "READY"
    }
  });

  const extractionRun = await createExtractionRun(prisma, {
    workspaceId: workspace.id,
    documentVersionId: version.id,
    engine: "unpdf",
    engineVersion: "1.6.2"
  });
  await startExtractionRun(prisma, {
    workspaceId: workspace.id,
    extractionRunId: extractionRun.id
  });
  let ord = 0;
  for (const [index, text] of texts.entries()) {
    const page = await createExtractedPage(prisma, {
      workspaceId: workspace.id,
      extractionRunId: extractionRun.id,
      pageNumber: index + 1,
      widthPt: 612,
      heightPt: 792,
      text,
      textSha256: `m5-page-${run}-${sequence}-${index}`
    });
    await createExtractionBlock(prisma, {
      workspaceId: workspace.id,
      extractionRunId: extractionRun.id,
      pageId: page.id,
      ord: ord++,
      kind: "PARAGRAPH",
      text,
      charStart: 0,
      charEnd: Array.from(text).length
    });
  }
  await succeedExtractionRun(prisma, {
    workspaceId: workspace.id,
    extractionRunId: extractionRun.id
  });
  const built = await buildChunkSetFromExtractionRun(prisma, {
    workspaceId: workspace.id,
    documentVersionId: version.id,
    extractionRunId: extractionRun.id,
    activate: false
  });

  await prisma.documentVersion.update({
    where: { workspaceId_id: { workspaceId: workspace.id, id: version.id } },
    data: {
      status: "READY",
      activeExtractionRunId: extractionRun.id,
      activeChunkSetId: built.chunkSet.id
    }
  });
  await prisma.document.update({
    where: { workspaceId_id: { workspaceId: workspace.id, id: document.id } },
    data: { currentVersionId: version.id }
  });

  await prisma.embeddingConfig.create({
    data: {
      workspaceId: workspace.id,
      provider: "openai-compatible",
      // The deployment-level EMBEDDING_SERVICE_URL overrides this endpoint.
      // The row remains the model/vector identity anchor.
      baseUrl: "https://workspace.example/v1",
      model: identity.model,
      modelRevision: identity.modelRevision,
      dimensions: identity.dimensions,
      distanceMetric: identity.distanceMetric,
      normalization: identity.normalization,
      apiKeyEnvelope: "unused-when-embedding-service-url-is-set",
      apiKeyDestination: "https://workspace.example/v1",
      batchSize: identity.batchSize ?? 2,
      timeoutMs: identity.timeoutMs ?? 5_000
    }
  });

  const chunks = await prisma.documentChunk.findMany({
    where: { workspaceId: workspace.id, chunkSetId: built.chunkSet.id },
    select: { id: true, text: true },
    orderBy: { ord: "asc" }
  });

  return {
    userId: user.id,
    workspaceId: workspace.id,
    paperId: paper.id,
    documentId: document.id,
    documentVersionId: version.id,
    extractionRunId: extractionRun.id,
    chunkSetId: built.chunkSet.id,
    chunkCount: built.chunkCount,
    chunkIds: chunks.map((chunk) => chunk.id),
    texts: chunks.map((chunk) => chunk.text)
  };
}
