/**
 * M9-B — disposable runtime seed for live Hermes / browser validation.
 *
 * Creates two isolated users/workspaces, a readable paper with real extracted
 * chunks, a Project, a ResearchTask and a Topic in Workspace A, and a foreign
 * paper in Workspace B. Writes the sandbox tokens to a 0600 file outside the
 * repository. Never run against a production database.
 */
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import bcrypt from "bcryptjs";
import { Prisma, PrismaClient } from "@prisma/client";
import {
  collectionNameForFingerprint,
  computeConfigFingerprint,
  uuidV5
} from "@paper-viewer/db/embedding-identity";
import { normalizeLexicalText } from "@paper-viewer/core/lexical-normalization";
import { deriveSandboxToken } from "../lib/agent/security";
import { resolveEmbeddingConfig, resolveEmbeddingContract } from "../lib/embedding/config";
import { createEmbeddingProvider } from "../lib/embedding/provider";
import { createConfiguredEmbeddingSink } from "../lib/embedding/sink";
import { buildDensePayloadV2 } from "../lib/qdrant/payload";

const databaseUrl = process.env.DATABASE_URL ?? "";
if (!/m9|test/i.test(new URL(databaseUrl).pathname)) {
  throw new Error("Refusing to seed: database name must contain m9 or test");
}

const secretRaw = process.env.AGENT_INTERNAL_SECRET;
if (!secretRaw || secretRaw.length < 32) throw new Error("AGENT_INTERNAL_SECRET required");
const secret: string = secretRaw;
const providerUrl = process.env.M9B_PROVIDER_URL ?? "http://127.0.0.1:39001/v1";
const providerModel = process.env.M9B_PROVIDER_MODEL ?? "test-researchflow";
const password = "M9B-test-password!";
const prisma = new PrismaClient();

function lexicalFields(text: string) {
  const normalized = normalizeLexicalText(text);
  return { searchText: normalized.text, searchNormalizationVersion: normalized.version };
}

async function makeUser(label: string) {
  const email = `m9b-${label}@example.test`;
  await prisma.user.deleteMany({ where: { email } });
  const passwordHash = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({ data: { email, passwordHash, name: `M9B ${label}` } });
  const workspace = await prisma.workspace.create({
    data: { name: `M9B ${label} workspace`, createdById: user.id }
  });
  const membership = await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  const agent = await prisma.agent.create({
    data: { ownerType: "USER", ownerUserId: user.id, name: `M9B ${label} Agent` }
  });
  const sandbox = await prisma.agentSandbox.create({
    data: {
      agentId: agent.id,
      userId: user.id,
      driver: "EXTERNAL",
      status: "PROVISIONING",
      runtimeVersion: "1.0.0"
    }
  });
  await prisma.llmConfig.create({
    data: {
      workspaceId: workspace.id,
      baseUrl: providerUrl,
      model: providerModel,
      apiKey: "test-provider-key",
      apiKeyDestination: providerUrl
    }
  });
  return {
    email,
    userId: user.id,
    workspaceId: workspace.id,
    membershipId: membership.id,
    agentId: agent.id,
    sandboxId: sandbox.id,
    token: deriveSandboxToken(sandbox.id, secret)
  };
}

type SeededDoc = {
  paperId: string;
  documentId: string;
  versionId: string;
  extractionRunId: string;
  chunkSetId: string;
  chunkerVersion: string;
  chunks: Array<{ id: string; text: string; page: number; blockKind: string }>;
};

async function seedPaper(input: {
  workspaceId: string;
  paperId: string;
  title: string;
  authors: string[];
  abstract: string;
  chunks?: Array<{ key: string; ord: number; text: string; page?: number; section?: string }>;
}): Promise<SeededDoc | null> {
  await prisma.paper.create({
    data: {
      id: input.paperId,
      title: input.title,
      authors: input.authors,
      abstract: input.abstract,
      source: "manual",
      doi: `10.9999/${input.paperId}`
    }
  });
  await prisma.workspacePaper.create({
    data: { workspaceId: input.workspaceId, paperId: input.paperId, state: "visible" }
  });
  await prisma.libraryResource.create({
    data: {
      workspaceId: input.workspaceId,
      paperId: input.paperId,
      category: "PAPER",
      title: input.title,
      ownerNameSnapshot: "M9B",
      accessScope: "WORKSPACE",
      state: "ACTIVE"
    }
  });
  if (!input.chunks || input.chunks.length === 0) return null;

  const paperFile = await prisma.paperFile.create({
    data: {
      paperId: input.paperId,
      ownerWorkspaceId: input.workspaceId,
      objectKey: `${input.workspaceId}/${input.paperId}/m9b.pdf`,
      fileName: "paper.pdf",
      contentType: "application/pdf",
      byteLength: 1_000,
      sha256: `sha-${input.paperId}`,
      pageCount: 1
    }
  });
  const document = await prisma.document.create({
    data: { workspaceId: input.workspaceId, paperId: input.paperId }
  });
  const version = await prisma.documentVersion.create({
    data: {
      workspaceId: input.workspaceId,
      documentId: document.id,
      paperId: input.paperId,
      version: 1,
      paperFileId: paperFile.id,
      sha256: paperFile.sha256,
      pageCount: 1,
      status: "READY",
      extractor: "m9b-seed@1"
    }
  });
  const extractionRun = await prisma.extractionRun.create({
    data: {
      workspaceId: input.workspaceId,
      documentVersionId: version.id,
      kind: "extract",
      status: "QUEUED",
      engine: "seed",
      engineVersion: "1",
      configHash: "hash"
    }
  });
  const now = new Date();
  await prisma.extractionRun.update({
    where: { workspaceId_id: { workspaceId: input.workspaceId, id: extractionRun.id } },
    data: { status: "RUNNING", startedAt: now }
  });
  const pageNumbers = [...new Set(input.chunks.map((chunk) => chunk.page ?? 1))].sort((a, b) => a - b);
  const pageIdByNumber = new Map<number, string>();
  for (const pageNumber of pageNumbers) {
    const page = await prisma.extractedPage.create({
      data: {
        workspaceId: input.workspaceId,
        extractionRunId: extractionRun.id,
        pageNumber,
        widthPt: 600,
        heightPt: 800,
        rotation: 0,
        text: input.chunks
          .filter((chunk) => (chunk.page ?? 1) === pageNumber)
          .map((chunk) => chunk.text)
          .join("\n"),
        textSha256: `sha-page-${input.paperId}-${pageNumber}`
      }
    });
    pageIdByNumber.set(pageNumber, page.id);
  }
  await prisma.extractionRun.update({
    where: { workspaceId_id: { workspaceId: input.workspaceId, id: extractionRun.id } },
    data: { status: "SUCCEEDED", finishedAt: now }
  });
  const chunkSet = await prisma.chunkSet.create({
    data: {
      workspaceId: input.workspaceId,
      documentVersionId: version.id,
      extractionRunId: extractionRun.id,
      chunkerVersion: "m9b-seed",
      configHash: "hash"
    }
  });
  const created = await prisma.documentChunk.createManyAndReturn({
    data: input.chunks.map((chunk) => ({
      workspaceId: input.workspaceId,
      chunkSetId: chunkSet.id,
      documentVersionId: version.id,
      extractionRunId: extractionRun.id,
      pageId: pageIdByNumber.get(chunk.page ?? 1)!,
      ord: chunk.ord,
      text: chunk.text,
      ...lexicalFields(chunk.text),
      blockKind: "PARAGRAPH" as const,
      pageNumber: chunk.page ?? 1,
      endPage: chunk.page ?? 1,
      sectionPath: chunk.section ?? "1 Introduction",
      bbox: { x: 12, y: 24, w: 240, h: 48 } as Prisma.InputJsonValue,
      charStart: 0,
      charEnd: chunk.text.length,
      tokenCount: chunk.text.split(/\s+/).length,
      chunkKey: `${input.paperId}-${chunk.ord}`
    }))
  });
  await prisma.chunkSet.update({
    where: { workspaceId_id: { workspaceId: input.workspaceId, id: chunkSet.id } },
    data: { status: "READY", finishedAt: now }
  });
  await prisma.documentVersion.update({
    where: { workspaceId_id: { workspaceId: input.workspaceId, id: version.id } },
    data: { activeExtractionRunId: extractionRun.id, activeChunkSetId: chunkSet.id }
  });
  await prisma.document.update({
    where: { workspaceId_id: { workspaceId: input.workspaceId, id: document.id } },
    data: { currentVersionId: version.id }
  });
  return {
    paperId: input.paperId,
    documentId: document.id,
    versionId: version.id,
    extractionRunId: extractionRun.id,
    chunkSetId: chunkSet.id,
    chunkerVersion: "m9b-seed",
    chunks: created.map((row) => {
      const spec = input.chunks!.find((chunk) => chunk.ord === row.ord)!;
      return { id: row.id, text: row.text, page: spec.page ?? 1, blockKind: "PARAGRAPH" };
    })
  };
}

/**
 * M9-B.1 — real BGE-M3 embeddings + real Qdrant points for the live browser
 * scenario. Only runs when EMBEDDING_SERVICE_URL is configured; otherwise the
 * run stays honestly lexical-only.
 */
async function seedDense(workspaceId: string, docs: SeededDoc[]): Promise<string | null> {
  if (!(process.env.EMBEDDING_SERVICE_URL ?? "").trim()) return null;
  const contract = await resolveEmbeddingContract(workspaceId, prisma);
  if (!contract) return null;
  const runtime = await resolveEmbeddingConfig(workspaceId, prisma);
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
  await sink.ensureCollection({
    collectionName,
    dimensions: contract.dimensions,
    distanceMetric: contract.distanceMetric
  });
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
          inputFingerprint: `sha256:${"a".repeat(64)}`,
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
  return collectionName;
}

async function main() {
  const a = await makeUser("a");
  const b = await makeUser("b");

  const paperA = `${randomUUID()}-paper-a`;
  const paperB = `${randomUUID()}-paper-b`;
  const paperFa = `${randomUUID()}-paper-fa`;
  const seededDocs: SeededDoc[] = [];
  const seededA = await seedPaper({
    workspaceId: a.workspaceId,
    paperId: paperA,
    title: "Graph Neural Networks for Citation Analysis",
    authors: ["Ada Lovelace", "Grace Hopper"],
    abstract: "We study citation graphs and graph neural networks.",
    chunks: [
      {
        key: "intro",
        ord: 0,
        text: "Citation graphs connect papers through references. Graph neural networks learn node embeddings from these citation edges and improve link prediction."
      },
      {
        key: "method",
        ord: 1,
        text: "We train a graph neural network on a citation graph and evaluate link prediction accuracy against strong baselines."
      }
    ]
  });
  if (seededA) seededDocs.push(seededA);
  const seededFa = await seedPaper({
    workspaceId: a.workspaceId,
    paperId: paperFa,
    title: "بازیابی ترکیبی متون علمی فارسی",
    authors: ["سارا محمدی", "علی رضایی"],
    abstract: "یک سامانه بازیابی ترکیبی واژگانی و برداری برای متون علمی فارسی.",
    chunks: [
      {
        key: "fa-method",
        ord: 0,
        page: 1,
        section: "۳ روش",
        text: "بازیابی ترکیبی نتایج واژگانی و برداری را با ادغام رتبه‌ای ترکیب می‌کند و دقت بازیابی پرسش‌های فارسی را بهبود می‌دهد."
      },
      {
        key: "fa-normalize",
        ord: 1,
        page: 2,
        section: "۳ روش",
        text: "نرمال‌سازی متن فارسی شامل حذف نیم‌فاصله، یکسان‌سازی ی و ک و نرمال‌سازی اعداد است تا شکل‌های املایی متفاوت یک واژه یکسان شوند."
      }
    ]
  });
  if (seededFa) seededDocs.push(seededFa);
  await seedPaper({
    workspaceId: b.workspaceId,
    paperId: paperB,
    title: "Foreign Workspace Paper",
    authors: ["Someone Else"],
    abstract: "This paper belongs to another workspace."
  });

  const project = await prisma.project.create({
    data: { workspaceId: a.workspaceId, name: "Citation Project", description: "Graph research", createdById: a.userId }
  });
  await prisma.workspacePaper.update({
    where: { workspaceId_paperId: { workspaceId: a.workspaceId, paperId: paperA } },
    data: { projectId: project.id }
  });
  const task = await prisma.researchTask.create({
    data: {
      workspaceId: a.workspaceId,
      title: "Survey citation encoders",
      description: "Read the graph papers",
      status: "IN_PROGRESS",
      priority: "HIGH",
      projectId: project.id,
      createdById: a.userId,
      createdByNameSnapshot: "Ada"
    }
  });
  await prisma.taskAssignment.create({
    data: {
      workspaceId: a.workspaceId,
      taskId: task.id,
      assigneeId: a.userId,
      assigneeNameSnapshot: "Ada",
      assignedByNameSnapshot: "Ada"
    }
  });
  await prisma.taskDeliverable.create({
    data: {
      workspaceId: a.workspaceId,
      taskId: task.id,
      kind: "TEXT",
      text: "Draft survey outline",
      submittedById: a.userId,
      submittedByNameSnapshot: "Ada"
    }
  });
  const topic = await prisma.topic.create({
    data: {
      workspaceId: a.workspaceId,
      name: "Graph Learning",
      slug: "graph-learning",
      description: "Graph neural networks and citation graphs",
      depth: 0,
      createdById: a.userId
    }
  });
  await prisma.workspacePaperTopic.create({
    data: { workspaceId: a.workspaceId, paperId: paperA, topicId: topic.id, createdById: a.userId }
  });

  const denseCollection = await seedDense(a.workspaceId, seededDocs);

  const output = {
    providerUrl,
    providerModel,
    password,
    denseCollection,
    a: { ...a, paperId: paperA, paperFaId: paperFa, projectId: project.id, taskId: task.id, topicId: topic.id },
    b: { ...b, paperId: paperB },
    createdAt: new Date().toISOString()
  };
  writeFileSync("/tmp/opencode/m9b-seed.json", JSON.stringify(output, null, 2), { mode: 0o600 });
  console.log(
    JSON.stringify({
      a: { workspaceId: a.workspaceId, sandboxId: a.sandboxId, paperId: paperA, projectId: project.id, taskId: task.id, topicId: topic.id },
      b: { workspaceId: b.workspaceId, sandboxId: b.sandboxId, paperId: paperB }
    }, null, 2)
  );
  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : "seed failed");
  await prisma.$disconnect();
  process.exit(1);
});
