import { writeFileSync } from "node:fs";
import bcrypt from "bcryptjs";
import { prisma } from "@paper-viewer/db";
import { deriveSandboxToken } from "../lib/agent/security";

const secretRaw = process.env.AGENT_INTERNAL_SECRET;
if (!secretRaw || secretRaw.length < 32) throw new Error("AGENT_INTERNAL_SECRET required");
const secret: string = secretRaw;
const providerUrl = process.env.M9A1_PROVIDER_URL ?? "http://127.0.0.1:39001/v1";
const password = "M9A1-test-password!";

async function makeUser(label: string) {
  const email = `m9a1-${label}@example.test`;
  await prisma.user.deleteMany({ where: { email } });
  const passwordHash = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({ data: { email, passwordHash, name: `M9A1 ${label}` } });
  const workspace = await prisma.workspace.create({
    data: { name: `M9A1 ${label} workspace`, createdById: user.id }
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  const agent = await prisma.agent.create({
    data: { ownerType: "USER", ownerUserId: user.id, name: `M9A1 ${label} Agent` }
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
    password,
    userId: user.id,
    workspaceId: workspace.id,
    agentId: agent.id,
    sandboxId: sandbox.id,
    token: deriveSandboxToken(sandbox.id, secret)
  };
}

async function main() {
  const a = await makeUser("a");
  const b = await makeUser("b");
  const out = { providerUrl, a, b, createdAt: new Date().toISOString() };
  writeFileSync("/tmp/opencode/m9a1-seed.json", JSON.stringify(out, null, 2), { mode: 0o600 });
  console.log(JSON.stringify({
    providerUrl,
    a: { userId: a.userId, workspaceId: a.workspaceId, sandboxId: a.sandboxId, email: a.email },
    b: { userId: b.userId, workspaceId: b.workspaceId, sandboxId: b.sandboxId, email: b.email }
  }, null, 2));
  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error(error instanceof Error ? error.message : "seed failed");
  await prisma.$disconnect();
  process.exit(1);
});
