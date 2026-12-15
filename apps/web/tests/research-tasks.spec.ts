import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./stable-test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";

/**
 * P4-T02 — assignment UI.
 *
 * Pinned to Chinese by playwright.config.ts. The suite seeds a workspace with an
 * OWNER and a MEMBER, then verifies:
 *   - OWNER can assign through the member picker;
 *   - the MEMBER sees the task and the assignee label;
 *   - the MEMBER has no assignment control;
 *   - the current assignee can transition the task.
 */
const password = "p4t02-e2e-password";
const run = randomUUID().slice(0, 8);
const ownerEmail = `p4t02-owner-${run}@example.com`;
const memberEmail = `p4t02-member-${run}@example.com`;
const departedEmail = `p4t07-departed-${run}@example.com`;
const ownerName = `P4 Owner ${run}`;
const memberName = `P4 Member ${run}`;
const departedName = `P4 Departed ${run}`;
const taskTitle = `P4 assignment ${run}`;
const prerequisiteTitle = `P4 prerequisite ${run}`;
const departedTaskTitle = `P4 former member ${run}`;

let workspaceId: string;
let ownerId: string;
let memberId: string;
let departedId: string;
let taskId: string;
let prerequisiteId: string;
let departedTaskId: string;

test.beforeAll(async () => {
  const hash = await bcrypt.hash(password, 10);
  const owner = await prisma.user.create({
    data: {
      email: ownerEmail,
      name: ownerName,
      passwordHash: hash,
      memberships: { create: { role: "owner", workspace: { create: { name: `P4 T02 ${run}` } } } }
    },
    include: { memberships: true }
  });
  ownerId = owner.id;
  workspaceId = owner.memberships[0]!.workspaceId;

  const member = await prisma.user.create({
    data: { email: memberEmail, name: memberName, passwordHash: hash }
  });
  memberId = member.id;
  await prisma.workspaceMembership.create({
    data: { workspaceId, userId: memberId, role: "member" }
  });

  const task = await prisma.researchTask.create({
    data: {
      workspaceId,
      title: taskTitle,
      description: "Seeded for P4-T02/T03 E2E",
      createdById: ownerId,
      createdByNameSnapshot: ownerName
    }
  });
  taskId = task.id;

  const prerequisite = await prisma.researchTask.create({
    data: {
      workspaceId,
      title: prerequisiteTitle,
      createdById: ownerId,
      createdByNameSnapshot: ownerName
    }
  });
  prerequisiteId = prerequisite.id;

  const departed = await prisma.user.create({
    data: { email: departedEmail, name: departedName, passwordHash: hash }
  });
  departedId = departed.id;
  await prisma.workspaceMembership.create({
    data: { workspaceId, userId: departedId, role: "member" }
  });
  const departedTask = await prisma.researchTask.create({
    data: {
      workspaceId,
      title: departedTaskTitle,
      createdById: ownerId,
      createdByNameSnapshot: ownerName
    }
  });
  departedTaskId = departedTask.id;
  await prisma.taskDeliverable.create({
    data: {
      workspaceId,
      taskId: departedTaskId,
      kind: "TEXT",
      text: "Former member deliverable",
      submittedById: departedId,
      submittedByNameSnapshot: departedName
    }
  });
  await prisma.user.delete({ where: { id: departedId } });
});

test.afterAll(async () => {
  await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
  await prisma.user.deleteMany({ where: { id: { in: [ownerId, memberId, departedId] } } });
  await prisma.$disconnect();
});

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("/login");
  await page.getByPlaceholder("邮箱").fill(email);
  await page.getByPlaceholder("密码").fill(password);
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page).toHaveURL(/\/(today)?$/);
  await page.waitForLoadState("networkidle").catch(() => undefined);
}

test.describe.serial("P4-T02/T03/T04 research tasks", () => {
  test("owner adds and removes a dependency and a cycle is reported", async ({ page }) => {
    await signIn(page, ownerEmail);
    await page.goto("/tasks");

    const dependent = page.locator(`[data-testid="research-task"][data-task-id="${taskId}"]`);
    const prerequisite = page.locator(
      `[data-testid="research-task"][data-task-id="${prerequisiteId}"]`
    );
    await expect(dependent).toContainText("无依赖");
    await expect(prerequisite).toContainText("无依赖");

    await dependent.getByLabel("依赖任务").selectOption({ label: prerequisiteTitle });
    await expect(dependent).toContainText("依赖于");
    await expect(dependent).toContainText(prerequisiteTitle);

    const stored = await prisma.taskDependency.findFirst({
      where: { workspaceId, taskId, dependsOnTaskId: prerequisiteId }
    });
    expect(stored?.createdByNameSnapshot).toBe(ownerName);

    // Adding the reverse edge is a cycle and is reported, not persisted.
    await prerequisite.getByLabel("依赖任务").selectOption({ label: taskTitle });
    await expect(page.getByText("该依赖会形成循环。")).toBeVisible();
    expect(
      await prisma.taskDependency.count({
        where: { workspaceId, taskId: prerequisiteId, dependsOnTaskId: taskId }
      })
    ).toBe(0);

    await dependent
      .getByRole("button", { name: `移除对 ${prerequisiteTitle} 的依赖` })
      .click();
    await expect(dependent).toContainText("无依赖");
    expect(
      await prisma.taskDependency.count({ where: { workspaceId, taskId } })
    ).toBe(0);
  });

  test("owner submits a text deliverable and withdraws it", async ({ page }) => {
    await signIn(page, ownerEmail);
    await page.goto("/tasks");

    const task = page.locator(`[data-testid="research-task"][data-task-id="${taskId}"]`);
    await expect(task).toContainText("暂无交付成果。");

    await task.getByLabel("文本").fill("E2E deliverable summary");
    await task.getByRole("button", { name: "提交成果" }).click();
    await expect(task).toContainText("成果已提交。");
    await expect(task).toContainText("E2E deliverable summary");
    await expect(task).toContainText(`提交者：${ownerName}`);

    const stored = await prisma.taskDeliverable.findFirst({
      where: { workspaceId, taskId, kind: "TEXT", status: "ACTIVE" }
    });
    expect(stored?.text).toBe("E2E deliverable summary");
    expect(stored?.submittedByNameSnapshot).toBe(ownerName);

    await task.getByRole("button", { name: "撤回" }).click();
    await expect(task).toContainText("已撤回");
    const withdrawn = await prisma.taskDeliverable.findUniqueOrThrow({ where: { id: stored!.id } });
    expect(withdrawn.status).toBe("WITHDRAWN");
    expect(withdrawn.withdrawnByNameSnapshot).toBe(ownerName);
  });

  test("former-member deliverables keep attribution without a live user", async ({ page }) => {
    await signIn(page, ownerEmail);
    await page.goto("/tasks");

    const task = page.locator(
      `[data-testid="research-task"][data-task-id="${departedTaskId}"]`
    );
    await expect(task).toContainText("Former member deliverable");
    await expect(task).toContainText(`提交者：${departedName} (已离开成员)`);
    await expect(task.getByText("暂无交付成果。")).toHaveCount(0);
  });

  test("owner assigns; member sees the assignee but no picker and can start the task", async ({
    page
  }) => {
    await signIn(page, ownerEmail);
    await page.goto("/tasks");
    await expect(page.getByRole("heading", { name: "研究任务" })).toBeVisible();

    const task = page.locator(`[data-testid="research-task"][data-task-id="${taskId}"]`);
    await expect(task).toBeVisible();
    await expect(task).toContainText("未分配");

    const picker = task.getByLabel("负责人");
    await expect(picker).toBeVisible();
    await picker.selectOption({ label: memberName });
    await expect(task).toContainText(`负责人：${memberName}`);

    const stored = await prisma.taskAssignment.findFirst({
      where: { workspaceId, taskId, removedAt: null }
    });
    expect(stored?.assigneeId).toBe(memberId);
    expect(stored?.assigneeMembershipId).not.toBeNull();
    expect(stored?.assignedByNameSnapshot).toBe(ownerName);

    // The assignee can work the task, but cannot reassign it.
    await page.context().clearCookies();
    await signIn(page, memberEmail);
    await page.goto("/tasks");

    const activity = page.getByTestId("task-activity");
    await expect(activity).toContainText(ownerName);
    await expect(activity).toContainText("给你分配了任务");

    const memberTask = page.locator(`[data-testid="research-task"][data-task-id="${taskId}"]`);
    await expect(memberTask).toBeVisible();
    await expect(memberTask).toContainText(`负责人：${memberName}`);
    await expect(memberTask.getByLabel("负责人")).toHaveCount(0);
    await expect(memberTask.getByRole("button", { name: "归档" })).toHaveCount(0);

    await memberTask.getByRole("button", { name: "开始" }).click();
    await expect(memberTask).toContainText("进行中");
    const started = await prisma.researchTask.findUniqueOrThrow({ where: { id: taskId } });
    expect(started.status).toBe("IN_PROGRESS");
  });
});
