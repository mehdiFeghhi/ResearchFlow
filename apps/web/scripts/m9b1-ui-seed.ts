/**
 * M9-B.1 — UI-only fixture for the Persian/RTL browser test.
 *
 * The full live Agent E2E needs the Hermes sandbox runtime. This fixture seeds
 * one canonical conversation with a real Persian paper/chunk citation so the
 * Persian UI can be exercised in a real browser without a model run. It is
 * test data, not a production path.
 *
 *   DATABASE_URL=… node …/tsx --tsconfig apps/web/tsconfig.json \
 *     apps/web/scripts/m9b1-ui-seed.ts
 */
import { writeFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const user = await prisma.user.findUniqueOrThrow({ where: { email: "m9b-a@example.test" } });
  const membership = await prisma.workspaceMembership.findFirstOrThrow({
    where: { userId: user.id, status: "ACTIVE" }
  });
  const workspaceId = membership.workspaceId;
  const agent = await prisma.agent.findFirstOrThrow({ where: { ownerUserId: user.id } });

  const paper = await prisma.paper.findFirstOrThrow({
    where: { title: { startsWith: "بازیابی ترکیبی" } },
    select: { id: true, title: true }
  });
  const document = await prisma.document.findFirstOrThrow({
    where: { workspaceId, paperId: paper.id },
    select: { id: true, currentVersionId: true }
  });
  const version = await prisma.documentVersion.findFirstOrThrow({
    where: { workspaceId, id: document.currentVersionId! },
    select: { id: true, activeChunkSetId: true }
  });
  const chunk = await prisma.documentChunk.findFirstOrThrow({
    where: { workspaceId, chunkSetId: version.activeChunkSetId! },
    orderBy: { ord: "asc" },
    select: {
      id: true,
      text: true,
      pageNumber: true,
      endPage: true,
      sectionPath: true,
      charStart: true,
      charEnd: true,
      bbox: true,
      chunkSetId: true
    }
  });

  const citation = {
    handle: "E1",
    index: 1,
    paper: { id: paper.id, title: paper.title },
    document: { id: document.id },
    documentVersionId: version.id,
    chunkSetId: chunk.chunkSetId,
    chunkId: chunk.id,
    pageNumber: chunk.pageNumber,
    endPage: chunk.endPage,
    sectionPath: chunk.sectionPath,
    excerpt: chunk.text,
    charStart: chunk.charStart,
    charEnd: chunk.charEnd,
    bbox: chunk.bbox,
    retrievalMethod: "lexical",
    rrfScore: null
  };

  const contentJson = {
    structured: {
      findings: [
        {
          text: "نتایج واژگانی و برداری با ادغام رتبه‌ای ترکیب می‌شوند.",
          evidence: ["E1"],
          unverified: false
        }
      ],
      limitations: ["ارزیابی فقط بر پرسش‌های فارسی انجام شده است."],
      confidence: "high",
      nextSteps: ["بخش روش مقاله را برای جزئیات ادغام بخوانید."]
    },
    citations: [citation],
    citationValidation: {
      requestedHandles: ["E1"],
      citedHandles: ["E1"],
      rejectedHandles: [],
      structuredValid: true,
      structuredError: null
    },
    evidenceSufficiency: "limited"
  };

  const conversation = await prisma.agentConversation.create({
    data: {
      agentId: agent.id,
      userId: user.id,
      workspaceId,
      hermesSessionId: `m9b1-ui-${Date.now()}`,
      title: "M9B1 Persian UI",
      lastMessageAt: new Date()
    }
  });
  await prisma.agentMessage.create({
    data: {
      conversationId: conversation.id,
      role: "USER",
      status: "COMPLETE",
      content: "روش بازیابی ترکیبی چگونه کار می‌کند؟",
      seq: 0
    }
  });
  await prisma.agentMessage.create({
    data: {
      conversationId: conversation.id,
      role: "ASSISTANT",
      status: "COMPLETE",
      content:
        "مقاله «بازیابی ترکیبی متون علمی فارسی» گزارش می‌کند که نتایج واژگانی و برداری با ادغام رتبه‌ای ترکیب می‌شوند [E1]. این ترکیب دقت بازیابی پرسش‌های فارسی را بهبود می‌دهد.",
      seq: 1,
      citations: [citation],
      contentJson
    }
  });

  writeFileSync(
    "/tmp/opencode/m9b1-ui.json",
    JSON.stringify({ conversationId: conversation.id, workspaceId, paperId: paper.id }, null, 2)
  );
  console.log(JSON.stringify({ conversationId: conversation.id, workspaceId, paperId: paper.id }));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
