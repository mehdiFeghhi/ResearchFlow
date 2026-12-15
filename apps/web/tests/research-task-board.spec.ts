import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./stable-test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";

/**
 * P4-T08 — board, overdue filter, progress rollups and shareable URL state.
 *
 * The suite seeds one Workspace with four statuses and one overdue task, then
 * exercises the same server-authoritative list/progress endpoints the list
 * uses. It does not mock the database or the transition route.
 */
const password = "p4t08-e2e-password";
const run = randomUUID().slice(0, 8);
const email = `p4t08-owner-${run}@example.com`;
const ownerName = `P4 T08 Owner ${run}`;
const todoTitle = `P4 T08 overdue todo ${run}`;
const activeTitle = `P4 T08 active ${run}`;
const blockedTitle = `P4 T08 blocked ${run}`;
const doneTitle = `P4 T08 done ${run}`;

let workspaceId: string;
let ownerId: string;
let todoId: string;

test.beforeAll(async () => {
  const owner = await prisma.user.create({
    data: {
      email,
      name: ownerName,
      passwordHash: await bcrypt.hash(password, 10),
      memberships: {
        create: { role: "owner", workspace: { create: { name: `P4 T08 ${run}` } } }
      }
    },
    include: { memberships: true }
  });
  ownerId = owner.id;
  workspaceId = owner.memberships[0]!.workspaceId;
  const membershipId = owner.memberships[0]!.id;

  const todo = await prisma.researchTask.create({
    data: {
      workspaceId,
      title: todoTitle,
      status: "TODO",
      dueAt: new Date("2020-01-01T00:00:00.000Z"),
      createdById: ownerId,
      createdByNameSnapshot: ownerName
    }
  });
  todoId = todo.id;

  await prisma.researchTask.create({
    data: {
      workspaceId,
      title: activeTitle,
      status: "IN_PROGRESS",
      dueAt: new Date("2030-01-01T00:00:00.000Z"),
      createdById: ownerId,
      createdByNameSnapshot: ownerName
    }
  });

  const blocked = await prisma.researchTask.create({
    data: {
      workspaceId,
      title: blockedTitle,
      status: "BLOCKED",
      createdById: ownerId,
      createdByNameSnapshot: ownerName
    }
  });
  const done = await prisma.researchTask.create({
    data: {
      workspaceId,
      title: doneTitle,
      status: "DONE",
      completedAt: new Date(),
      createdById: ownerId,
      createdByNameSnapshot: ownerName
    }
  });

  for (const taskId of [blocked.id, done.id]) {
    await prisma.taskAssignment.create({
      data: {
        workspaceId,
        taskId,
        assigneeId: ownerId,
        assigneeMembershipId: membershipId,
        assigneeNameSnapshot: ownerName,
        assignedById: ownerId,
        assignedByNameSnapshot: ownerName
      }
    });
  }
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

test.describe.serial("P4-T08 research task board", () => {
  test("groups tasks into status columns and keeps the view in the URL", async ({ page }) => {
    await signIn(page);
    await page.goto("/tasks?view=board");

    await expect(page.getByTestId("research-task-board")).toBeVisible();
    await expect(page).toHaveURL(/view=board/);

    const column = (status: string) =>
      page.locator(`[data-testid="research-task-column"][data-status="${status}"]`);
    await expect(column("TODO")).toContainText(todoTitle);
    await expect(column("IN_PROGRESS")).toContainText(activeTitle);
    await expect(column("BLOCKED")).toContainText(blockedTitle);
    await expect(column("DONE")).toContainText(doneTitle);
    await expect(page.getByTestId("research-task-progress-total")).toContainText("4");
    await expect(page.getByTestId("research-task-progress-completed")).toContainText("1");
    await expect(page.getByTestId("research-task-progress-overdue")).toContainText("1");
    await expect(
      page.getByTestId("research-task-progress-assignee").filter({ hasText: ownerName })
    ).toBeVisible();

    await page.getByRole("button", { name: "列表" }).click();
    await expect(page.getByTestId("research-task-list")).toBeVisible();
    await expect(page).not.toHaveURL(/view=board/);
  });

  test("transitions an overdue board card through the server API", async ({ page }) => {
    await signIn(page);
    await page.goto("/tasks?view=board");

    const card = page.locator(`[data-testid="research-task"][data-task-id="${todoId}"]`);
    await expect(card).toContainText("已逾期");
    await card.getByRole("button", { name: "开始" }).click();

    const column = page.locator(
      '[data-testid="research-task-column"][data-status="IN_PROGRESS"]'
    );
    await expect(column.locator(`[data-testid="research-task"][data-task-id="${todoId}"]`)).toBeVisible();
    const stored = await prisma.researchTask.findUniqueOrThrow({ where: { id: todoId } });
    expect(stored.status).toBe("IN_PROGRESS");
  });

  test("composes the overdue and status filters with matching progress counts", async ({ page }) => {
    await signIn(page);
    await page.goto("/tasks");

    await expect(page.getByTestId("research-task-list")).toBeVisible();
    await page.getByLabel("仅已逾期").check();
    await expect(page.getByTestId("research-task-list")).toContainText(todoTitle);
    await expect(page.getByTestId("research-task-list")).not.toContainText(doneTitle);
    await expect(page.getByTestId("research-task-progress-total")).toContainText("1");
    await expect(page).toHaveURL(/overdue=true/);

    await page.getByLabel("仅已逾期").uncheck();
    await page.getByLabel("状态筛选").selectOption("DONE");
    await expect(page.getByTestId("research-task-list")).toContainText(doneTitle);
    await expect(page.getByTestId("research-task-list")).not.toContainText(blockedTitle);
    await expect(page.getByTestId("research-task-progress-total")).toContainText("1");
    await expect(page.getByTestId("research-task-progress-completed")).toContainText("1");

    await page.getByRole("button", { name: "看板" }).click();
    await expect(page.locator('[data-testid="research-task-column"]')).toHaveCount(1);
    await expect(
      page.locator('[data-testid="research-task-column"][data-status="DONE"]')
    ).toContainText(doneTitle);
  });

  test("keeps the previous board state when a transition request fails", async ({ page }) => {
    const failureTitle = `P4 T08 failure ${run}`;
    const failure = await prisma.researchTask.create({
      data: {
        workspaceId,
        title: failureTitle,
        status: "TODO",
        createdById: ownerId,
        createdByNameSnapshot: ownerName
      }
    });
    await page.route(
      `**/api/w/${workspaceId}/research-tasks/${failure.id}/transition`,
      (route) =>
        route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: "simulated failure" })
        })
    );

    await signIn(page);
    await page.goto("/tasks?view=board");
    const todoColumn = page.locator(
      '[data-testid="research-task-column"][data-status="TODO"]'
    );
    const card = page.locator(
      `[data-testid="research-task"][data-task-id="${failure.id}"]`
    );
    await expect(card).toBeVisible();
    await card.getByRole("button", { name: "开始" }).click();
    await expect(page.getByText("无法更新任务。")).toBeVisible();
    await expect(todoColumn.locator(`[data-task-id="${failure.id}"]`)).toBeVisible();

    const stored = await prisma.researchTask.findUniqueOrThrow({ where: { id: failure.id } });
    expect(stored.status).toBe("TODO");
  });
});
