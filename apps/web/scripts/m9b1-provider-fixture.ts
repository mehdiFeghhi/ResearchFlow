/**
 * M9-B.1 — LLM Proxy real-provider validation fixture.
 *
 * Marks the seeded sandbox READY, points the Workspace LlmConfig at the local
 * Ollama OpenAI-compatible endpoint, creates one active run and writes the
 * derived sandbox token to a 0600 file. It contains no credential and is not a
 * product path.
 */
import { writeFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { deriveSandboxToken } from "../lib/agent/security";

const prisma = new PrismaClient();
const secretRaw = process.env.AGENT_INTERNAL_SECRET;
if (!secretRaw) throw new Error("AGENT_INTERNAL_SECRET required");
const secret: string = secretRaw;

async function main() {
  const user = await prisma.user.findUniqueOrThrow({ where: { email: "m9b-a@example.test" } });
  const agent = await prisma.agent.findFirstOrThrow({ where: { ownerUserId: user.id } });
  const sandbox = await prisma.agentSandbox.findFirstOrThrow({ where: { agentId: agent.id } });
  const conversation = await prisma.agentConversation.findFirstOrThrow({
    where: { agentId: agent.id, userId: user.id },
    orderBy: { lastMessageAt: "desc" }
  });
  const membership = await prisma.workspaceMembership.findFirstOrThrow({
    where: { userId: user.id, workspaceId: conversation.workspaceId, status: "ACTIVE" }
  });
  await prisma.agentSandbox.update({ where: { id: sandbox.id }, data: { status: "READY", lastHealthyAt: new Date() } });
  await prisma.llmConfig.upsert({
    where: { workspaceId: conversation.workspaceId },
    create: {
      workspaceId: conversation.workspaceId,
      baseUrl: "http://127.0.0.1:11434/v1",
      model: "qwen3:8b",
      apiKey: "ollama-local",
      apiKeyDestination: "http://127.0.0.1:11434/v1"
    },
    update: {
      baseUrl: "http://127.0.0.1:11434/v1",
      model: "qwen3:8b",
      apiKey: "ollama-local",
      apiKeyEnvelope: null,
      apiKeyDestination: "http://127.0.0.1:11434/v1"
    }
  });
  await prisma.agentRun.updateMany({
    where: { agentId: agent.id, status: { in: ["QUEUED", "RUNNING", "CANCELLING", "WAITING_APPROVAL"] } },
    data: { status: "CANCELLED", finishedAt: new Date(), errorCode: "RUNTIME_UNKNOWN" }
  });
  const run = await prisma.agentRun.create({
    data: {
      conversationId: conversation.id,
      agentId: agent.id,
      workspaceId: conversation.workspaceId,
      runAsUserId: user.id,
      status: "RUNNING",
      hermesSessionId: conversation.hermesSessionId,
      idempotencyKey: `m9b1-provider-${Date.now()}`
    }
  });
  const token = deriveSandboxToken(sandbox.id, secret);
  writeFileSync("/tmp/opencode/sandbox-token.txt", token, { mode: 0o600 });
  console.log(JSON.stringify({ runId: run.id, conversationId: conversation.id, workspaceId: conversation.workspaceId, membershipId: membership.id }));
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(async () => { await prisma.$disconnect(); });
