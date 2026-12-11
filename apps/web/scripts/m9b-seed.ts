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
import { normalizeLexicalText } from "@paper-viewer/core/lexical-normalization";
import { deriveSandboxToken } from "../lib/agent/security";

const databaseUrl = process.env.DATABASE_URL ?? "";
if (!/m9|test/i.test(new URL(databaseUrl).pathname)) {
  throw new Error("Refusing to seed: database name must contain m9 or test");
}

const secretRaw = process.env.AGENT_INTERNAL_SECRET;
if (!secretRaw || secretRaw.length < 32) throw new Error("AGENT_INTERNAL_SECRET required");
const secret: string = secretRaw;
const providerUrl = process.env.M9B_PROVIDER_URL ?? "http://127.0.0.1:39001/v1";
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
      model: "test-researchflow",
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

async function seedPaper(input: {
  workspaceId: string;
  paperId: string;
  title: string;
  authors: string[];
  abstract: string;
  chunks?: Array<{ key: string; ord: number; text: string }>;
}) {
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
  const page = await prisma.extractedPage.create({
    data: {
      workspaceId: input.workspaceId,
      extractionRunId: extractionRun.id,
      pageNumber: 1,
      widthPt: 600,
      heightPt: 800,
      rotation: 0,
      text: input.chunks.map((chunk) => chunk.text).join("\n"),
      textSha256: `sha-page-${input.paperId}`
    }
  });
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
  await prisma.documentChunk.createMany({
    data: input.chunks.map((chunk) => ({
      workspaceId: input.workspaceId,
      chunkSetId: chunkSet.id,
      documentVersionId: version.id,
      extractionRunId: extractionRun.id,
      pageId: page.id,
      ord: chunk.ord,
      text: chunk.text,
      ...lexicalFields(chunk.text),
      blockKind: "PARAGRAPH" as const,
      pageNumber: 1,
      endPage: 1,
      sectionPath: "1 Introduction",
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
  return { documentId: document.id, chunkSetId: chunkSet.id };
}

async function main() {
  const a = await makeUser("a");
  const b = await makeUser("b");

  const paperA = `${randomUUID()}-paper-a`;
  const paperB = `${randomUUID()}-paper-b`;
  await seedPaper({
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

  const output = {
    providerUrl,
    password,
    a: { ...a, paperId: paperA, projectId: project.id, taskId: task.id, topicId: topic.id },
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
