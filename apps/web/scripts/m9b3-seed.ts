/**
 * M9-B.3 — operational E2E seed.
 *
 * Reuses the M9-B.1 evaluation workspace (real papers/chunks/embeddings) for
 * user A and creates a second isolated user/workspace (B) for cross-user
 * sandbox and authorization checks. Configures the workspace LLM entry to the
 * local Ollama Qwen3 model through the ResearchFlow LLM Proxy (the proxy is
 * the only component that reads this row).
 *
 * Run:
 *   DATABASE_URL=... LLM_KEY_ENCRYPTION_SECRET=... \
 *   pnpm --filter @paper-viewer/db exec tsx ../../apps/web/scripts/m9b3-seed.ts
 */
import { writeFileSync } from "node:fs";
import bcrypt from "bcryptjs";
import { prisma } from "@paper-viewer/db";
import { createSecretKey, encryptSecret, serializeEnvelope } from "../lib/encryption";

const PASSWORD = process.env.M9B3_PASSWORD ?? "M9B3-test-password!";
const OLLAMA_URL = process.env.M9B3_OLLAMA_URL ?? "http://127.0.0.1:11434/v1";
const MODEL = process.env.M9B3_MODEL ?? "qwen3:8b";
const WORKSPACE_A = process.env.M9B3_WORKSPACE_A ?? "m9b1-eval-1797066459681";
const EMAIL_A = process.env.M9B3_EMAIL_A ?? "m9b1-eval-user-1797066459681@example.test";
const EMAIL_B = "m9b3-user-b@example.test";

const secret = process.env.LLM_KEY_ENCRYPTION_SECRET;
if (!secret || secret.length < 32) throw new Error("LLM_KEY_ENCRYPTION_SECRET (>=32 chars) required");
const key = createSecretKey(1, secret);

function llmData(workspaceId: string) {
  const plaintext = "ollama-local";
  return {
    workspaceId,
    baseUrl: OLLAMA_URL,
    model: MODEL,
    apiKey: "",
    apiKeyEnvelope: serializeEnvelope(encryptSecret(plaintext, key)),
    apiKeyDestination: OLLAMA_URL
  };
}

async function ensureUser(email: string, name: string) {
  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return prisma.user.update({ where: { id: existing.id }, data: { passwordHash } });
  }
  return prisma.user.create({ data: { email, passwordHash, name } });
}

async function ensureAgent(userId: string, name: string) {
  const existing = await prisma.agent.findUnique({ where: { ownerUserId: userId } });
  if (existing) return existing;
  return prisma.agent.create({ data: { ownerType: "USER", ownerUserId: userId, name } });
}

async function main() {
  // ---- user A: existing evaluation corpus ----
  const userA = await ensureUser(EMAIL_A, "M9B3 User A");
  const workspaceA = await prisma.workspace.findUnique({ where: { id: WORKSPACE_A } });
  if (!workspaceA) throw new Error(`Workspace A not found: ${WORKSPACE_A}`);
  const membershipA = await prisma.workspaceMembership.findFirst({
    where: { workspaceId: workspaceA.id, userId: userA.id }
  });
  if (!membershipA) {
    await prisma.workspaceMembership.create({
      data: { workspaceId: workspaceA.id, userId: userA.id, role: "owner" }
    });
  }
  await prisma.llmConfig.upsert({
    where: { workspaceId: workspaceA.id },
    create: llmData(workspaceA.id),
    update: llmData(workspaceA.id)
  });
  const agentA = await ensureAgent(userA.id, "M9B3 Agent A");

  // ---- user B: isolated workspace ----
  const userB = await ensureUser(EMAIL_B, "M9B3 User B");
  let workspaceB = await prisma.workspace.findFirst({
    where: { memberships: { some: { userId: userB.id } } }
  });
  if (!workspaceB) {
    workspaceB = await prisma.workspace.create({
      data: { name: "M9B3 User B workspace", createdById: userB.id }
    });
    await prisma.workspaceMembership.create({
      data: { workspaceId: workspaceB.id, userId: userB.id, role: "owner" }
    });
  }
  await prisma.llmConfig.upsert({
    where: { workspaceId: workspaceB.id },
    create: llmData(workspaceB.id),
    update: llmData(workspaceB.id)
  });
  const agentB = await ensureAgent(userB.id, "M9B3 Agent B");

  const out = {
    password: PASSWORD,
    provider: { baseUrl: OLLAMA_URL, model: MODEL },
    a: {
      email: userA.email,
      userId: userA.id,
      workspaceId: workspaceA.id,
      agentId: agentA.id
    },
    b: {
      email: userB.email,
      userId: userB.id,
      workspaceId: workspaceB.id,
      agentId: agentB.id
    }
  };
  writeFileSync("/tmp/opencode/m9b3-seed.json", JSON.stringify(out, null, 2), { mode: 0o600 });
  console.log(JSON.stringify(out, null, 2));
  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : "seed failed");
  await prisma.$disconnect();
  process.exit(1);
});
