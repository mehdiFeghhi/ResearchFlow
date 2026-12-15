import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./stable-test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";
import { addJourneyNode, createJourneyPath } from "../lib/journey";

async function gotoStable(
  page: import("@playwright/test").Page,
  url: string
): Promise<void> {
  await page.goto(url);
  await page.waitForLoadState("networkidle").catch(() => undefined);
}


/**
 * WF-2.1 — Journey bounded reads and stable selection.
 *
 * Seeds a 255-node path: 250 filler tasks followed by shared/private outputs
 * and papers. The first bounded page contains only filler tasks, so the shared
 * entity deep link exercises the focus query and "load more" exercises the
 * cursor endpoint.
 */
const password = "wf21-e2e-password";
const run = randomUUID().slice(0, 8);
const emailA = `wf21-owner-${run}@example.com`;
const emailB = `wf21-member-${run}@example.com`;
const privateReportTitle = `WF21 private report ${run}`;
const privateFindingTitle = `WF21 private finding ${run}`;
const privatePaperTitle = `WF21 private paper ${run}`;
const sharedReportTitle = `WF21 shared report ${run}`;
const sharedFindingTitle = `WF21 shared finding ${run}`;
const sharedPaperTitle = `WF21 shared paper ${run}`;
const laterFillerTitle = `WF21 filler 220 ${run}`;

let workspaceId: string;
let ownerId: string;
let memberId: string;
let pathId: string;
let privatePaperId: string;
let sharedPaperId: string;
let sharedReportId: string;
let privateReportId: string;
let privateFindingId: string;

async function seedPaper(label: string, scope: "WORKSPACE" | "PRIVATE") {
  const paper = await prisma.paper.create({
    data: {
      title: label,
      authors: ["WF21 Alice"],
      source: "wf21-e2e",
      sourceId: `${run}-${label}`
    }
  });
  await prisma.workspacePaper.create({
    data: { workspaceId, paperId: paper.id, importedById: ownerId }
  });
  const resource = await prisma.libraryResource.create({
    data: {
      workspaceId,
      paperId: paper.id,
      category: "PAPER",
      title: paper.title,
      ownerId,
      ownerNameSnapshot: "WF21 Alice",
      accessScope: scope
    }
  });
  return { paperId: paper.id, resourceId: resource.id };
}

test.beforeAll(async () => {
  const hash = await bcrypt.hash(password, 10);
  const owner = await prisma.user.create({
    data: {
      email: emailA,
      name: "WF21 Alice",
      passwordHash: hash,
      memberships: {
        create: { role: "owner", workspace: { create: { name: `WF21 ${run}` } } }
      }
    },
    include: { memberships: true }
  });
  ownerId = owner.id;
  workspaceId = owner.memberships[0]!.workspaceId;

  const member = await prisma.user.create({
    data: {
      email: emailB,
      name: "WF21 Bob",
      passwordHash: hash,
      memberships: { create: { workspaceId, role: "member" } }
    }
  });
  memberId = member.id;

  const privatePaper = await seedPaper(privatePaperTitle, "PRIVATE");
  const sharedPaper = await seedPaper(sharedPaperTitle, "WORKSPACE");
  privatePaperId = privatePaper.paperId;
  sharedPaperId = sharedPaper.paperId;

  const sharedReport = await prisma.readingReport.create({
    data: {
      workspaceId,
      paperId: sharedPaperId,
      authorId: ownerId,
      authorNameSnapshot: "WF21 Alice",
      title: sharedReportTitle,
      visibility: "WORKSPACE"
    }
  });
  sharedReportId = sharedReport.id;
  await prisma.researchFinding.create({
    data: {
      workspaceId,
      paperId: sharedPaperId,
      authorId: ownerId,
      authorNameSnapshot: "WF21 Alice",
      statement: sharedFindingTitle,
      visibility: "WORKSPACE"
    }
  });
  const privateReport = await prisma.readingReport.create({
    data: {
      workspaceId,
      paperId: privatePaperId,
      authorId: ownerId,
      authorNameSnapshot: "WF21 Alice",
      title: privateReportTitle,
      visibility: "WORKSPACE"
    }
  });
  privateReportId = privateReport.id;
  const privateFinding = await prisma.researchFinding.create({
    data: {
      workspaceId,
      paperId: privatePaperId,
      authorId: ownerId,
      authorNameSnapshot: "WF21 Alice",
      statement: privateFindingTitle,
      visibility: "WORKSPACE"
    }
  });
  privateFindingId = privateFinding.id;

  const path = await createJourneyPath(
    { workspaceId, actor: { id: ownerId, email: emailA, name: "WF21 Alice" }, name: "WF21 bounded path" },
    prisma
  );
  pathId = path.id;

  const taskTitles = Array.from({ length: 250 }, (_, index) => `WF21 filler ${index} ${run}`);
  await prisma.researchTask.createMany({
    data: taskTitles.map((title) => ({
      workspaceId,
      title,
      createdById: ownerId,
      createdByNameSnapshot: "WF21 Alice"
    }))
  });
  const taskRows = await prisma.researchTask.findMany({
    where: { workspaceId, title: { in: taskTitles } },
    select: { id: true, title: true }
  });
  const byTitle = new Map(taskRows.map((row) => [row.title, row.id]));
  await prisma.journeyPathNode.createMany({
    data: taskTitles.map((title, position) => ({
      workspaceId,
      pathId: path.id,
      entityType: "TASK" as const,
      entityId: byTitle.get(title)!,
      position
    }))
  });

  const actor = { id: ownerId, email: emailA, name: "WF21 Alice" };
  for (const [entityType, entityId] of [
    ["REPORT", sharedReportId],
    ["REPORT", privateReportId],
    ["FINDING", privateFindingId],
    ["PAPER", sharedPaperId],
    ["PAPER", privatePaperId]
  ] as const) {
    await addJourneyNode(
      { workspaceId, actor, pathId: path.id, entityType, entityId },
      prisma
    );
  }
});

test.afterAll(async () => {
  await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
  await prisma.user.deleteMany({ where: { id: { in: [ownerId, memberId] } } });
  await prisma.paper.deleteMany({ where: { source: "wf21-e2e" } });
  await prisma.$disconnect();
});

async function signIn(page: Page, email: string): Promise<void> {
  await gotoStable(page, "/login");
  await page.getByPlaceholder("邮箱").fill(email);
  await page.getByPlaceholder("密码").fill(password);
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page).toHaveURL(/\/(today)?$/);
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page.waitForLoadState("networkidle").catch(() => undefined);
}

async function openJourney(page: Page, query = ""): Promise<void> {
  await gotoStable(page, `/w/${workspaceId}/journey${query}`);
  // The Journey opens in the immersive Atlas. The bounded-read and deep-link
  // contract is exercised through the canonical path editor, which remains the
  // management surface and keeps the same server routes.
  await page.getByRole("button", { name: /管理路径|Manage paths/ }).click();
  await expect(page.getByTestId("journey-path").first()).toBeVisible();
}

test.describe.serial("WF-2.1 Journey bounded selection", () => {
  test("deep-links a shared entity beyond the first bounded page without leaking private titles", async ({ page }) => {
    await signIn(page, emailB);
    await openJourney(
      page,
      `?path=${pathId}&entityType=REPORT&entityId=${sharedReportId}`
    );

    const inspector = page.getByTestId("journey-inspector");
    await expect(inspector).toContainText(sharedReportTitle);
    await expect(page).toHaveURL(new RegExp(`path=${pathId}`));
    await expect(page).toHaveURL(new RegExp(`entityId=${sharedReportId}`));

    const body = await page.locator("body").innerText();
    expect(body).not.toContain(privateReportTitle);
    expect(body).not.toContain(privateFindingTitle);
    expect(body).not.toContain(privatePaperTitle);
  });

  test("loads the next bounded page and keeps private nodes absent for a non-owner", async ({ page }) => {
    await signIn(page, emailB);
    await openJourney(page, `?path=${pathId}`);

    await expect(page.getByTestId("journey-load-more")).toBeVisible();
    await page.getByTestId("journey-load-more").click();
    await expect(page.getByTestId("journey-load-more")).toHaveCount(0);

    await expect(page.getByTestId("journey-node").filter({ hasText: laterFillerTitle })).toBeVisible();
    const body = await page.locator("body").innerText();
    expect(body).not.toContain(privateReportTitle);
    expect(body).not.toContain(privateFindingTitle);
    expect(body).not.toContain(privatePaperTitle);

    const sharedNode = page.locator(
      `[data-testid="journey-node"][data-entity-id="${sharedReportId}"]`
    );
    await expect(sharedNode).toBeVisible();
    await sharedNode.click();
    await expect(page).toHaveURL(new RegExp(`entityType=REPORT`));
    await expect(page).toHaveURL(new RegExp(`entityId=${sharedReportId}`));
  });

  test("shows owner-only controls and private nodes to the path owner", async ({ page }) => {
    await signIn(page, emailA);
    await openJourney(page, `?path=${pathId}`);

    await expect(page.getByRole("button", { name: "归档路径", exact: true })).toBeVisible();
    await expect(page.locator("#journey-node-candidate")).toBeVisible();

    await page.getByTestId("journey-load-more").click();
    await expect(page.getByTestId("journey-load-more")).toHaveCount(0);
    const body = await page.locator("body").innerText();
    expect(body).toContain(privateReportTitle);
    expect(body).toContain(privateFindingTitle);
    expect(body).toContain(privatePaperTitle);
  });

  test("explores the same canonical data across Atlas, Graph, Tree, Timeline, and Outline", async ({ page }) => {
    await signIn(page, emailA);
    await openJourney(page, `?path=${pathId}`);

    await page.getByRole("tab", { name: /地图|Atlas/ }).click();
    await expect(page.getByTestId("journey-atlas")).toBeVisible();

    await page.getByRole("tab", { name: /图谱|Graph/ }).click();
    await expect(page.locator('svg[role="img"]')).toBeVisible();

    const loadMore = page.getByTestId("journey-atlas-load-more");
    if (await loadMore.count()) {
      await loadMore.click();
      await expect(page.getByTestId("journey-atlas-load-more")).toHaveCount(0);
    }

    await page.getByRole("tab", { name: /树状|Tree/ }).click();
    await expect(page.getByRole("heading", { name: /论文|Paper/ }).first()).toBeVisible();

    await page.getByRole("tab", { name: /时间线|Timeline/ }).click();
    await expect(page.getByText(/研究时间线|Research timeline/)).toBeVisible();

    await page.getByRole("tab", { name: /大纲|Outline/ }).click();
    await expect(page.getByRole("table")).toBeVisible();

    const body = await page.locator("body").innerText();
    expect(body).toContain(sharedPaperTitle);
  });

  test("is responsive at 390 px and keeps the Journey usable", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await signIn(page, emailB);
    await openJourney(page, `?path=${pathId}`);

    const overflow = await page.evaluate(() => ({
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(390);
    expect(overflow.bodyScrollWidth).toBeLessThanOrEqual(390);
    await expect(page.getByTestId("journey-path").first()).toBeVisible();
  });
});
