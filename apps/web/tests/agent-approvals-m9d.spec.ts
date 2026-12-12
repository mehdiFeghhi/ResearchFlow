import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";
import { hashPayload } from "../lib/agent/security";

/**
 * M9-D — approval UI end to end.
 *
 * Seeds one canonical DRAFT report and one pending exact-payload approval, then
 * exercises the real Agent page and decision endpoint. No Hermes runtime is
 * required: the approval path is entirely server-authoritative.
 */
test.use({ locale: "en-US" });

const password = "m9d-e2e-password!";
const run = randomUUID().slice(0, 8);
const email = `m9d-approval-${run}@example.com`;
const reportTitle = `M9-D review ${run}`;

let workspaceId: string;
let userId: string;
let reportId: string;
let approvalId: string;
let payloadHash: string;

test.beforeAll(async () => {
  const hash = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({
    data: {
      email,
      name: `M9D Owner ${run}`,
      passwordHash: hash,
      memberships: {
        create: { role: "owner", workspace: { create: { name: `M9D ${run}` } } }
      }
    },
    include: { memberships: true }
  });
  userId = user.id;
  workspaceId = user.memberships[0]!.workspaceId;

  const agent = await prisma.agent.create({
    data: { ownerType: "USER", ownerUserId: userId, name: "Research Agent" }
  });
  const conversation = await prisma.agentConversation.create({
    data: {
      agentId: agent.id,
      userId,
      workspaceId,
      hermesSessionId: `m9d-e2e-${run}`,
      status: "ACTIVE"
    }
  });
  const agentRun = await prisma.agentRun.create({
    data: {
      conversationId: conversation.id,
      agentId: agent.id,
      workspaceId,
      runAsUserId: userId,
      status: "SUCCEEDED",
      hermesSessionId: conversation.hermesSessionId,
      idempotencyKey: `m9d-e2e-${run}`,
      startedAt: new Date(Date.now() - 60_000),
      finishedAt: new Date()
    }
  });
  const report = await prisma.readingReport.create({
    data: {
      workspaceId,
      title: reportTitle,
      body: "A cited DRAFT review.",
      status: "DRAFT",
      visibility: "WORKSPACE",
      authorId: userId,
      authorNameSnapshot: "M9D Owner"
    }
  });
  reportId = report.id;

  const args = { reportId };
  const tool = "research.propose_report_publication";
  const toolVersion = "1.0.0";
  payloadHash = hashPayload({ tool, toolVersion, args });
  approvalId = randomUUID();
  const artifact = await prisma.agentArtifact.create({
    data: {
      runId: agentRun.id,
      kind: tool,
      status: "PROPOSED",
      idempotencyKey: `agent-approval-artifact:${approvalId}`,
      payload: {
        target: { type: "report", id: reportId, label: reportTitle },
        consequences: ["Publishes the DRAFT report to the Workspace record."]
      }
    }
  });
  await prisma.agentApproval.create({
    data: {
      id: approvalId,
      runId: agentRun.id,
      status: "PENDING",
      payloadHash,
      idempotencyKey: `agent-approval:${agentRun.id}:e2e:${payloadHash}`,
      requestedByUserId: userId,
      expiresAt: new Date(Date.now() + 30 * 60_000),
      payload: {
        version: 1,
        tool,
        toolVersion,
        args,
        target: { type: "report", id: reportId, label: reportTitle },
        consequences: ["Publishes the DRAFT report to the Workspace record."],
        artifactId: artifact.id,
        runId: agentRun.id,
        workspaceId,
        requestedAt: new Date().toISOString()
      }
    }
  });
});

test.afterAll(async () => {
  await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
  await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
  await prisma.$disconnect();
});

async function signIn(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByPlaceholder("Email").fill(email);
  await page.getByPlaceholder("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

test("shows the exact pending action and publishes only after approval", async ({ page }) => {
  await signIn(page);
  await page.goto(`/w/${workspaceId}/agent`);

  const panel = page.getByTestId("agent-approvals");
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("Waiting for your approval");
  await expect(panel).toContainText(reportTitle);
  await expect(panel).toContainText("research.propose_report_publication");
  await expect(panel).toContainText("Publishes the DRAFT report");
  await expect(panel).toContainText(reportId);

  expect((await prisma.readingReport.findUniqueOrThrow({ where: { id: reportId } })).status).toBe(
    "DRAFT"
  );

  await panel.getByRole("button", { name: "Approve" }).click();
  await expect
    .poll(
      async () =>
        (await prisma.readingReport.findUniqueOrThrow({ where: { id: reportId } })).status,
      { timeout: 30_000 }
    )
    .toBe("PUBLISHED");

  await expect(panel).toContainText("Recent decisions");
  await expect(panel).toContainText("APPROVED");
  const approval = await prisma.agentApproval.findUniqueOrThrow({ where: { id: approvalId } });
  expect(approval.status).toBe("APPROVED");
  const artifact = await prisma.agentArtifact.findFirstOrThrow({
    where: { idempotencyKey: `agent-approval-artifact:${approvalId}` }
  });
  expect(artifact.status).toBe("EXECUTED");
  expect(artifact.canonicalType).toBe("reading_report");
  expect(artifact.canonicalId).toBe(reportId);
});
