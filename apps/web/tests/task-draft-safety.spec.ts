import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./stable-test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";

/**
 * WF-3A remediation — entity-bound draft safety.
 *
 * These tests reproduce the two audited P1 defects and verify both UI state and
 * persisted database state. Each task switch must discard the originating
 * draft; async completions must never retarget the newly selected task.
 */
const password = "wf3a-draft-e2e-password";
const run = randomUUID().slice(0, 8);
const email = `wf3a-draft-${run}@example.com`;
const ownerName = `WF3A Draft Owner ${run}`;
const sourceTitle = `WF3A draft source ${run}`;
const targetTitle = `WF3A draft target ${run}`;
const editedSourceTitle = `WF3A edited source ${run}`;
const pendingSourceTitle = `WF3A pending source ${run}`;
const sourceDraftText = `WF3A source deliverable ${run}`;
const targetDraftText = `WF3A target deliverable ${run}`;
const volumeTitle = `WF3A volume task ${run}`;

let workspaceId: string;
let ownerId: string;
let sourceId: string;
let targetId: string;
let volumeId: string;

test.beforeAll(async () => {
  const hash = await bcrypt.hash(password, 10);
  const owner = await prisma.user.create({
    data: {
      email,
      name: ownerName,
      passwordHash: hash,
      memberships: {
        create: { role: "owner", workspace: { create: { name: `WF3A draft ${run}` } } }
      }
    },
    include: { memberships: true }
  });
  ownerId = owner.id;
  workspaceId = owner.memberships[0]!.workspaceId;
  const source = await prisma.researchTask.create({
    data: {
      workspaceId,
      title: sourceTitle,
      description: "Source description",
      createdById: ownerId,
      createdByNameSnapshot: ownerName
    }
  });
  sourceId = source.id;
  const target = await prisma.researchTask.create({
    data: {
      workspaceId,
      title: targetTitle,
      description: "Target description",
      createdById: ownerId,
      createdByNameSnapshot: ownerName
    }
  });
  targetId = target.id;
  await prisma.taskDependency.create({
    data: {
      workspaceId,
      taskId: sourceId,
      dependsOnTaskId: targetId,
      createdById: ownerId,
      createdByNameSnapshot: ownerName
    }
  });

  const volume = await prisma.researchTask.create({
    data: {
      workspaceId,
      title: volumeTitle,
      createdById: ownerId,
      createdByNameSnapshot: ownerName
    }
  });
  volumeId = volume.id;
  const prerequisiteTitles = Array.from(
    { length: 25 },
    (_, index) => `WF3A volume prerequisite ${run} ${index}`
  );
  await prisma.researchTask.createMany({
    data: prerequisiteTitles.map((title) => ({
      workspaceId,
      title,
      createdById: ownerId,
      createdByNameSnapshot: ownerName
    }))
  });
  const prerequisites = await prisma.researchTask.findMany({
    where: { workspaceId, title: { in: prerequisiteTitles } },
    select: { id: true }
  });
  await prisma.taskDependency.createMany({
    data: prerequisites.map((row) => ({
      workspaceId,
      taskId: volumeId,
      dependsOnTaskId: row.id,
      createdById: ownerId,
      createdByNameSnapshot: ownerName
    }))
  });
  await prisma.taskDeliverable.createMany({
    data: Array.from({ length: 25 }, (_, index) => ({
      workspaceId,
      taskId: volumeId,
      kind: "TEXT" as const,
      text: `WF3A volume deliverable ${index}`,
      submittedById: ownerId,
      submittedByNameSnapshot: ownerName
    }))
  });
});

test.afterAll(async () => {
  await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
  await prisma.user.deleteMany({ where: { id: ownerId } });
  await prisma.$disconnect();
});

async function signIn(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByPlaceholder("邮箱").fill(email);
  await page.getByPlaceholder("密码").fill(password);
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page).toHaveURL(/\/(today)?$/);
  await page.waitForLoadState("networkidle").catch(() => undefined);
}

async function openTask(page: Page, taskId: string, expectedTitle: string): Promise<void> {
  await page.goto(`/w/${workspaceId}/work/tasks?task=${taskId}`);
  await expect(page.getByTestId("task-detail")).toContainText(expectedTitle);
}

async function dependencyLink(page: Page, title: string) {
  return page.getByTestId("task-detail").getByRole("link", { name: title }).first();
}

test.describe.serial("WF-3A draft safety", () => {
  test("edit draft is discarded when selecting the dependent task", async ({ page }) => {
    await signIn(page);
    await openTask(page, sourceId, sourceTitle);
    const detail = page.getByTestId("task-detail");
    await detail.getByRole("button", { name: "编辑详情" }).click();
    await detail.getByLabel("任务标题").fill(pendingSourceTitle);
    await (await dependencyLink(page, targetTitle)).click();

    await expect(page).toHaveURL(new RegExp(`task=${targetId}`));
    const targetDetail = page.getByTestId("task-detail");
    await expect(targetDetail).toContainText(targetTitle);
    await expect(targetDetail.getByLabel("任务标题")).toHaveCount(0);
    await expect(targetDetail.getByText("上一个任务中未保存的草稿已丢弃。")).toBeVisible();

    const target = await prisma.researchTask.findUniqueOrThrow({ where: { id: targetId } });
    expect(target.title).toBe(targetTitle);
  });

  test("A -> B -> A does not carry the draft back", async ({ page }) => {
    await signIn(page);
    await openTask(page, sourceId, sourceTitle);
    const detail = page.getByTestId("task-detail");
    await detail.getByRole("button", { name: "编辑详情" }).click();
    await detail.getByLabel("任务标题").fill(editedSourceTitle);
    await (await dependencyLink(page, targetTitle)).click();
    await expect(page).toHaveURL(new RegExp(`task=${targetId}`));
    await expect(page.getByTestId("task-detail")).toHaveAttribute("data-task-id", targetId);
    await expect(page.getByTestId("task-detail")).toContainText(targetTitle);
    const sourceLink = page
      .getByTestId("task-detail")
      .getByRole("link", { name: sourceTitle })
      .first();
    await sourceLink.click();
    await expect(page.getByTestId("task-detail")).toContainText(sourceTitle);
    await expect(page.getByTestId("task-detail").getByLabel("任务标题")).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("task-detail")).toContainText(sourceTitle);
    await expect(page.getByTestId("task-detail").getByLabel("任务标题")).toHaveCount(0);
    const source = await prisma.researchTask.findUniqueOrThrow({ where: { id: sourceId } });
    expect(source.title).toBe(sourceTitle);
  });

  test("deliverable draft is cleared when selecting the dependent task", async ({ page }) => {
    await signIn(page);
    await openTask(page, sourceId, sourceTitle);
    const detail = page.getByTestId("task-detail");
    await detail.getByLabel("文本").fill(sourceDraftText);
    await (await dependencyLink(page, targetTitle)).click();
    await expect(page).toHaveURL(new RegExp(`task=${targetId}`));
    const targetDetail = page.getByTestId("task-detail");
    await expect(targetDetail).toContainText(targetTitle);
    await expect(targetDetail.getByLabel("文本")).toHaveValue("");

    await targetDetail.getByLabel("文本").fill(targetDraftText);
    await targetDetail.getByRole("button", { name: "提交成果" }).click();
    await expect
      .poll(async () =>
        prisma.taskDeliverable.count({
          where: { workspaceId, taskId: targetId, text: targetDraftText }
        })
      )
      .toBe(1);

    const sourceDeliverable = await prisma.taskDeliverable.findFirst({
      where: { workspaceId, taskId: sourceId, text: sourceDraftText }
    });
    expect(sourceDeliverable).toBeNull();
  });

  test("a list mutation refreshes the selected detail", async ({ page }) => {
    await signIn(page);
    await openTask(page, targetId, targetTitle);
    await page.getByRole("button", { name: "列表" }).click();
    const row = page.locator(`[data-testid="research-task"][data-task-id="${targetId}"]`);
    await expect(row).toBeVisible();
    await row.getByRole("button", { name: "开始" }).click();
    await expect(page.getByTestId("task-detail")).toContainText("进行中");
  });

  test("detail exposes and loads deliverables/dependencies beyond old limits", async ({ page }) => {
    await signIn(page);
    await openTask(page, volumeId, volumeTitle);
    const deliverables = page.getByTestId("task-deliverables");
    await expect(deliverables).toContainText("显示 20 / 25");
    await expect(deliverables.locator("li")).toHaveCount(20);
    await deliverables.getByRole("button", { name: "加载更多" }).click();
    await expect(deliverables.locator("li")).toHaveCount(25);
    await expect(deliverables).not.toContainText("显示 20 / 25");

    const dependencies = page.getByTestId("task-dependencies");
    await expect(dependencies).toContainText("显示 20 / 25");
    await expect(dependencies.locator("li")).toHaveCount(20);
    await dependencies.getByRole("button", { name: "加载更多" }).click();
    await expect(dependencies.locator("li")).toHaveCount(25);
    await expect(dependencies).not.toContainText("显示 20 / 25");

    await page.goto(
      `/w/${workspaceId}/work/tasks?q=${encodeURIComponent(volumeTitle)}`
    );
    const row = page.locator(
      `[data-testid="research-task-table-row"][data-task-id="${volumeId}"]`
    );
    await expect(row).toContainText("25 个前置");
    await expect(row).toContainText("25");
  });

  test("pending edit save targets the originating task, not the newly selected task", async ({ page }) => {
    await signIn(page);
    await openTask(page, sourceId, sourceTitle);
    const detail = page.getByTestId("task-detail");
    await detail.getByRole("button", { name: "编辑详情" }).click();
    await detail.getByLabel("任务标题").fill(pendingSourceTitle);

    await page.route(`**/api/w/${workspaceId}/research-tasks/${sourceId}`, async (route) => {
      if (route.request().method() === "PATCH") {
        await new Promise((resolve) => setTimeout(resolve, 900));
      }
      await route.continue();
    });
    const saveResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "PATCH" &&
        response.url().includes(`/research-tasks/${sourceId}`)
    );
    await detail.getByRole("button", { name: "保存" }).click();
    await page.waitForTimeout(100);
    await (await dependencyLink(page, targetTitle)).click();
    await expect(page.getByTestId("task-detail")).toContainText(targetTitle);
    expect((await saveResponse).status()).toBe(200);
    await page.waitForTimeout(300);

    const source = await prisma.researchTask.findUniqueOrThrow({ where: { id: sourceId } });
    const target = await prisma.researchTask.findUniqueOrThrow({ where: { id: targetId } });
    expect(source.title).toBe(pendingSourceTitle);
    expect(target.title).toBe(targetTitle);
  });

  test("failed edit save leaves the draft on its task and retry succeeds", async ({ page }) => {
    await signIn(page);
    await openTask(page, sourceId, pendingSourceTitle);
    const detail = page.getByTestId("task-detail");
    await detail.getByRole("button", { name: "编辑详情" }).click();
    await detail.getByLabel("任务标题").fill("WF3A retry source");
    let failOnce = true;
    await page.route(`**/api/w/${workspaceId}/research-tasks/${sourceId}`, async (route) => {
      if (route.request().method() === "PATCH" && failOnce) {
        failOnce = false;
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: "temporary" })
        });
        return;
      }
      await route.continue();
    });
    await detail.getByRole("button", { name: "保存" }).click();
    await expect(detail.getByText("无法保存任务详情。")).toBeVisible();
    await expect(detail.getByLabel("任务标题")).toHaveValue("WF3A retry source");
    let source = await prisma.researchTask.findUniqueOrThrow({ where: { id: sourceId } });
    expect(source.title).toBe(pendingSourceTitle);

    await detail.getByRole("button", { name: "保存" }).click();
    await expect(detail).toContainText("WF3A retry source");
    source = await prisma.researchTask.findUniqueOrThrow({ where: { id: sourceId } });
    expect(source.title).toBe("WF3A retry source");
    const target = await prisma.researchTask.findUniqueOrThrow({ where: { id: targetId } });
    expect(target.title).toBe(targetTitle);
  });

  test("pending deliverable submit stays on the originating task", async ({ page }) => {
    await signIn(page);
    await openTask(page, sourceId, "WF3A retry source");
    const detail = page.getByTestId("task-detail");
    const text = detail.getByLabel("文本");
    await text.fill(sourceDraftText);

    await page.route(`**/api/w/${workspaceId}/research-tasks/${sourceId}/deliverables`, async (route) => {
      if (route.request().method() === "POST") {
        await new Promise((resolve) => setTimeout(resolve, 900));
      }
      await route.continue();
    });
    const submitResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        response.url().includes(`/research-tasks/${sourceId}/deliverables`)
    );
    await detail.getByRole("button", { name: "提交成果" }).click();
    await page.waitForTimeout(100);
    await (await dependencyLink(page, targetTitle)).click();
    await expect(page.getByTestId("task-detail")).toContainText(targetTitle);
    expect((await submitResponse).status()).toBe(201);
    await expect
      .poll(async () =>
        prisma.taskDeliverable.count({
          where: { workspaceId, taskId: sourceId, text: sourceDraftText }
        })
      )
      .toBe(1);
    const targetDeliverable = await prisma.taskDeliverable.findFirst({
      where: { workspaceId, taskId: targetId, text: sourceDraftText }
    });
    expect(targetDeliverable).toBeNull();
  });
});
