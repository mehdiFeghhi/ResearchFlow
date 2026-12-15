import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";
import {
  addJourneyNode,
  createJourney,
  createJourneyPath
} from "../lib/journey";

async function gotoStable(
  page: import("@playwright/test").Page,
  url: string
): Promise<void> {
  await page.goto(url);
  await page.waitForLoadState("networkidle").catch(() => undefined);
}


/**
 * UX transformation acceptance: canonical multi-Journey containers, persisted
 * spatial layout (shared + personal), collision handling and per-Node reports
 * with author/moderation permissions.
 */
test.use({ locale: "en-US" });
test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

const password = "ux-e2e-password-123";
const run = randomUUID().slice(0, 8);
const ownerEmail = `ux-owner-${run}@example.com`;
const memberEmail = `ux-member-${run}@example.com`;
const paperTitle = `UX E2E Paper ${run}`;
const topicName = `UX E2E Topic ${run}`;
const taskTitle = `UX E2E Task ${run}`;

let workspaceId = "";
let ownerId = "";
let memberId = "";
let paperId = "";
let topicId = "";
let taskId = "";
let ownerPathId = "";
let memberPathId = "";
let secondJourneyId = "";
let secondPathId = "";

function ownerActor() {
  return { id: ownerId, email: ownerEmail, name: "UX Owner" };
}

test.beforeAll(async () => {
  const hash = await bcrypt.hash(password, 10);
  const owner = await prisma.user.create({
    data: {
      email: ownerEmail,
      name: "UX Owner",
      passwordHash: hash,
      memberships: {
        create: { role: "owner", workspace: { create: { name: `UX Audit ${run}` } } }
      }
    },
    include: { memberships: true }
  });
  ownerId = owner.id;
  workspaceId = owner.memberships[0]!.workspaceId;
  const member = await prisma.user.create({
    data: {
      email: memberEmail,
      name: "UX Member Lina",
      passwordHash: hash,
      memberships: { create: { workspaceId, role: "member" } }
    }
  });
  memberId = member.id;

  const paper = await prisma.paper.create({
    data: {
      title: paperTitle,
      authors: ["A. Researcher", "B. Collaborator"],
      source: "arXiv",
      sourceId: `ux-${run}`
    }
  });
  paperId = paper.id;
  await prisma.workspacePaper.create({
    data: { workspaceId, paperId, importedById: ownerId }
  });
  await prisma.libraryResource.create({
    data: {
      workspaceId,
      paperId,
      category: "PAPER",
      title: paperTitle,
      ownerId,
      ownerNameSnapshot: "UX Owner",
      accessScope: "WORKSPACE"
    }
  });
  const topic = await prisma.topic.create({
    data: {
      workspaceId,
      name: topicName,
      slug: `ux-topic-${run}`,
      createdById: ownerId
    }
  });
  topicId = topic.id;
  const task = await prisma.researchTask.create({
    data: {
      workspaceId,
      title: taskTitle,
      createdById: ownerId,
      createdByNameSnapshot: "UX Owner"
    }
  });
  taskId = task.id;

  const ownerPath = await createJourneyPath(
    { workspaceId, actor: ownerActor(), name: "Owner UX path" },
    prisma
  );
  ownerPathId = ownerPath.id;
  const memberPath = await createJourneyPath(
    {
      workspaceId,
      actor: { id: memberId, email: memberEmail, name: "UX Member Lina" },
      name: "Member UX path"
    },
    prisma
  );
  memberPathId = memberPath.id;
  for (const [pathId, actor, entityType, entityId] of [
    [ownerPathId, ownerActor(), "PAPER", paperId],
    [ownerPathId, ownerActor(), "TOPIC", topicId],
    [ownerPathId, ownerActor(), "TASK", taskId],
    [memberPathId, { id: memberId, email: memberEmail, name: "UX Member Lina" }, "PAPER", paperId],
    [memberPathId, { id: memberId, email: memberEmail, name: "UX Member Lina" }, "TASK", taskId]
  ] as const) {
    await addJourneyNode(
      { workspaceId, actor, pathId, entityType, entityId },
      prisma
    );
  }

  const secondJourney = await createJourney({
    workspaceId,
    actor: ownerActor(),
    name: "Second Sprint",
    description: "Independent Journey with its own paths and layout."
  });
  secondJourneyId = secondJourney.id;
  const secondPath = await createJourneyPath(
    {
      workspaceId,
      actor: ownerActor(),
      name: "Sprint path",
      journeyId: secondJourneyId
    },
    prisma
  );
  secondPathId = secondPath.id;
  await addJourneyNode(
    {
      workspaceId,
      actor: ownerActor(),
      pathId: secondPathId,
      entityType: "TOPIC",
      entityId: topicId
    },
    prisma
  );
});

test.afterAll(async () => {
  if (workspaceId) {
    await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
  }
  if (ownerId || memberId) {
    await prisma.user
      .deleteMany({ where: { id: { in: [ownerId, memberId] } } })
      .catch(() => undefined);
  }
  await prisma.$disconnect();
});

async function signIn(page: Page, email: string) {
  await gotoStable(page, "/login");
  await page.getByPlaceholder(/email/i).fill(email);
  await page.getByPlaceholder(/password/i).fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });
  await page.waitForLoadState("networkidle").catch(() => undefined);
}

async function sharedLayout(page: Page, scope: "shared" | "personal" = "shared", journeyId?: string) {
  return page.evaluate(
    async ({ ws, scope, journeyId }) => {
      const params = new URLSearchParams({ includeArchived: "true", layout: scope });
      if (journeyId) params.set("journeyId", journeyId);
      const response = await fetch(`/api/w/${ws}/journey?${params.toString()}`);
      return (await response.json()).layout.positions as Array<{
        entityType: string;
        entityId: string;
        x: number;
        z: number;
        version: number;
      }>;
    },
    { ws: workspaceId, scope, journeyId }
  );
}

test("switches and creates independent Journeys without mixing paths", async ({ page }) => {
  await signIn(page, ownerEmail);
  await gotoStable(page, `/w/${workspaceId}/journey`);
  await expect(page.getByTestId("journey-selector-trigger")).toContainText("Research Journey");
  await expect(page.locator("[data-path-id]")).toHaveCount(2);

  await page.getByTestId("journey-selector-trigger").click();
  await page.locator("[data-journey-id]").filter({ hasText: "Second Sprint" }).click();
  await expect(page.getByTestId("journey-selector-trigger")).toContainText("Second Sprint", {
    timeout: 15_000
  });
  await expect(page.locator("[data-path-id]")).toHaveCount(1);
  await expect(page.locator("[data-path-id]")).toContainText("Sprint path");
  expect(page.url()).toContain(`journeyId=${secondJourneyId}`);

  await page.getByTestId("journey-selector-trigger").click();
  await page.getByTestId("journey-new-trigger").click();
  await page.getByTestId("journey-name-input").fill("Browser Created Journey");
  await page.getByTestId("journey-description-input").fill("Created in the E2E workflow.");
  await page.getByTestId("journey-create-submit").click();
  await expect(page.getByTestId("journey-selector-trigger")).toContainText(
    "Browser Created Journey",
    { timeout: 15_000 }
  );
  await expect(page.getByText("No research paths yet", { exact: false })).toBeVisible();
  await expect(page.getByTestId("journey-empty-manage")).toBeVisible();

  await page.getByTestId("journey-selector-trigger").click();
  await page.locator("[data-journey-id]").filter({ hasText: "Research Journey" }).click();
  await expect(page.getByTestId("journey-selector-trigger")).toContainText("Research Journey", {
    timeout: 15_000
  });
  await expect(page.locator("[data-path-id]")).toHaveCount(2);
});

test("drags, nudges, persists, undoes and resets shared and personal layouts", async ({
  page
}) => {
  await signIn(page, ownerEmail);
  await gotoStable(page, 
    `/w/${workspaceId}/journey?journeyId=${encodeURIComponent(secondJourneyId)}`
  );
  // Switch back to the default Journey where the paper node lives.
  await page.getByTestId("journey-selector-trigger").click();
  await page.locator("[data-journey-id]").filter({ hasText: "Research Journey" }).click();
  await expect(page.locator("[data-path-id]")).toHaveCount(2, { timeout: 15_000 });

  await gotoStable(page, 
    `/w/${workspaceId}/journey?entityType=PAPER&entityId=${paperId}`
  );
  await page.waitForTimeout(2500);
  const handle = page.locator('[data-testid="journey-node-drag-handle"]:visible');
  await expect(handle).toBeVisible({ timeout: 15_000 });
  const before = await handle.boundingBox();
  expect(before).not.toBeNull();
  expect(await sharedLayout(page)).toHaveLength(0);

  // Real pointer drag on the selected-node drag affordance.
  const cx = before!.x + before!.width / 2;
  const cy = before!.y + before!.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 90, cy + 45, { steps: 12 });
  await page.mouse.up();
  await expect(page.locator('[data-testid="layout-status"]:visible')).toContainText(
    "Position saved",
    { timeout: 15_000 }
  );
  await expect
    .poll(async () => {
      const positions = await sharedLayout(page);
      return positions.some(
        (position) => position.entityType === "PAPER" && position.entityId === paperId
      );
    }, { timeout: 15_000 })
    .toBe(true);
  const saved = (await sharedLayout(page)).find((p) => p.entityId === paperId)!;
  const afterDrag = await handle.boundingBox();
  expect(afterDrag!.x).not.toBeCloseTo(before!.x, 0);
  expect(await page.locator('[data-testid="node-details"]:visible').innerText()).toContain(
    "Custom"
  );

  // Refresh proves the position is server-persisted.
  await page.reload();
  await page.waitForTimeout(2500);
  const afterReload = (await sharedLayout(page)).find((p) => p.entityId === paperId)!;
  expect(afterReload.x).toBeCloseTo(saved.x, 2);
  expect(afterReload.z).toBeCloseTo(saved.z, 2);

  // Keyboard alternative: focus the drag handle and nudge with ArrowRight.
  const handleAfterReload = page.locator('[data-testid="journey-node-drag-handle"]:visible');
  await expect(handleAfterReload).toBeVisible({ timeout: 15_000 });
  await handleAfterReload.focus();
  await page.keyboard.press("ArrowRight");
  await expect
    .poll(async () => {
      const positions = await sharedLayout(page);
      return positions.find((p) => p.entityId === paperId)?.version ?? 0;
    }, { timeout: 15_000 })
    .toBeGreaterThanOrEqual(2);
  const nudged = (await sharedLayout(page)).find((p) => p.entityId === paperId)!;
  expect(nudged.x).toBeGreaterThan(saved.x);

  // Undo restores the previously saved position.
  await page.getByTestId("layout-undo").click();
  await expect
    .poll(async () => {
      const positions = await sharedLayout(page);
      return positions.find((p) => p.entityId === paperId)?.x ?? null;
    }, { timeout: 15_000 })
    .toBeCloseTo(saved.x, 2);

  // Reset returns the node to the deterministic automatic layout.
  await page.getByTestId("layout-reset").click();
  await expect.poll(async () => (await sharedLayout(page)).length, { timeout: 15_000 }).toBe(0);

  // Personal layout is isolated from the shared collaborative layout.
  await page.getByTestId("layout-scope").selectOption("personal");
  await expect(page.locator('[data-testid="layout-status"]:visible')).toHaveCount(0);
  await page.locator('[data-testid="node-nudge-right"]:visible').click();
  await expect.poll(async () => (await sharedLayout(page, "personal")).length, { timeout: 15_000 }).toBe(1);
  expect(await sharedLayout(page, "shared")).toHaveLength(0);
  await page.getByTestId("layout-reset").click();
  await expect.poll(async () => (await sharedLayout(page, "personal")).length, { timeout: 15_000 }).toBe(0);
  expect(await sharedLayout(page, "shared")).toHaveLength(0);
});

test("creates, persists and publishes a per-node report with author-only editing", async ({
  browser,
  page
}) => {
  await signIn(page, ownerEmail);
  await gotoStable(page, 
    `/w/${workspaceId}/journey?entityType=PAPER&entityId=${paperId}`
  );
  await page.waitForTimeout(2000);
  await page.locator('[data-testid="node-tab-report"]:visible').click();
  await expect(page.locator('[data-testid="node-report-panel"]:visible')).toBeVisible();

  const createButton = page.locator('[data-testid="node-report-create-empty"]:visible');
  if (await createButton.count()) await createButton.click();
  await page.locator('[data-testid="node-report-title"]:visible').fill("UX Paper Report");
  await page
    .locator('[data-testid="node-report-section-summary"]:visible')
    .fill("The paper investigates hybrid retrieval for scientific search.");
  await page
    .locator('[data-testid="node-report-section-methodology"]:visible')
    .fill("Pooled relevance judgments over 1,200 queries.");
  await page.locator('[data-testid="node-report-save"]:visible').click();
  await expect(page.locator('[data-testid="node-report-status"]:visible')).toContainText("Draft", {
    timeout: 15_000
  });

  // Reload and reopen the Node to prove durable persistence.
  await page.reload();
  await page.waitForTimeout(2500);
  await page.locator('[data-testid="node-tab-report"]:visible').click();
  await expect(page.locator('[data-testid="node-report-title"]:visible')).toHaveValue(
    "UX Paper Report",
    { timeout: 15_000 }
  );
  await expect(
    page.locator('[data-testid="node-report-section-summary"]:visible')
  ).toHaveValue(/hybrid retrieval/);

  await page.locator('[data-testid="node-report-publish"]:visible').click();
  await expect(page.locator('[data-testid="node-report-status"]:visible')).toContainText(
    "Published",
    { timeout: 15_000 }
  );

  const bundles = await page.evaluate(
    async ({ ws, entityId }) =>
      (await (await fetch(`/api/w/${ws}/node-reports?entityType=PAPER&entityId=${entityId}`)).json()) as {
        reports: Array<{ id: string; title: string; section?: unknown }>;
      },
    { ws: workspaceId, entityId: paperId }
  );
  const reportId = bundles.reports[0]!.id;

  // Another Workspace member can read the shared report but cannot edit it.
  const memberContext = await browser.newContext({ locale: "en-US" });
  const memberPage = await memberContext.newPage();
  try {
    await signIn(memberPage, memberEmail);
    await gotoStable(memberPage, 
      `/w/${workspaceId}/journey?entityType=PAPER&entityId=${paperId}`
    );
    await memberPage.waitForTimeout(2000);
    await memberPage.locator('[data-testid="node-tab-report"]:visible').click();
    await expect(memberPage.locator('[data-testid="node-report-title"]:visible')).toHaveValue(
      "UX Paper Report",
      { timeout: 15_000 }
    );
    await expect(
      memberPage.locator('[data-testid="node-report-panel"]:visible')
    ).toContainText("Read only");
    await expect(memberPage.locator('[data-testid="node-report-save"]:visible')).toHaveCount(0);
    const patch = await memberPage.request.patch(
      `/api/w/${workspaceId}/reports/${reportId}`,
      { data: { title: "Unauthorized edit" } }
    );
    expect(patch.status()).toBe(403);

    // A member can author their own report on another canonical node family.
    const create = await memberPage.request.post(`/api/w/${workspaceId}/reports`, {
      data: {
        title: "Member task report",
        subjectType: "TASK",
        subjectId: taskId,
        sections: { summary: "Time budget and blockers for the task." }
      }
    });
    expect(create.status()).toBe(201);
  } finally {
    await memberContext.close();
  }
});
