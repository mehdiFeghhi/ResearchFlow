import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./stable-test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";

/**
 * WF-3A — Workspace-authoritative Task surface.
 *
 * Pinned to Chinese by playwright.config.ts. Seeds one Workspace with an OWNER
 * and a MEMBER, then verifies the table, search, selection deep link, canonical
 * actions, discussion/activity composition, permission-aware controls, and
 * 390 px layout.
 */
const password = "wf3a-e2e-password";
const run = randomUUID().slice(0, 8);
const ownerEmail = `wf3a-owner-${run}@example.com`;
const memberEmail = `wf3a-member-${run}@example.com`;
const outsiderEmail = `wf3a-outsider-${run}@example.com`;
const ownerName = `WF3A Owner ${run}`;
const memberName = `WF3A Member ${run}`;
const ownerTaskTitle = `WF3A owner task ${run}`;
const memberTaskTitle = `WF3A member task ${run}`;
const editedTitle = `WF3A edited task ${run}`;

let workspaceId: string;
let ownerId: string;
let memberId: string;
let outsiderId: string;
let outsiderWorkspaceId: string;
let ownerTaskId: string;
let archivedTaskId: string;
let foreignTaskId: string;

test.beforeAll(async () => {
  const hash = await bcrypt.hash(password, 10);
  const owner = await prisma.user.create({
    data: {
      email: ownerEmail,
      name: ownerName,
      passwordHash: hash,
      memberships: {
        create: { role: "owner", workspace: { create: { name: `WF3A ${run}` } } }
      }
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

  const ownerTask = await prisma.researchTask.create({
    data: {
      workspaceId,
      title: ownerTaskTitle,
      description: "Seeded for WF-3A detail coverage",
      priority: "HIGH",
      createdById: ownerId,
      createdByNameSnapshot: ownerName
    }
  });
  ownerTaskId = ownerTask.id;

  await prisma.researchTask.create({
    data: {
      workspaceId,
      title: memberTaskTitle,
      createdById: memberId,
      createdByNameSnapshot: memberName
    }
  });

  const archivedTask = await prisma.researchTask.create({
    data: {
      workspaceId,
      title: `WF3A archived task ${run}`,
      status: "DONE",
      completedAt: new Date(),
      archivedAt: new Date(),
      createdById: ownerId,
      createdByNameSnapshot: ownerName
    }
  });
  archivedTaskId = archivedTask.id;

  const outsider = await prisma.user.create({
    data: {
      email: outsiderEmail,
      name: `WF3A Outsider ${run}`,
      passwordHash: hash,
      memberships: {
        create: { role: "owner", workspace: { create: { name: `WF3A other ${run}` } } }
      }
    },
    include: { memberships: true }
  });
  outsiderId = outsider.id;
  outsiderWorkspaceId = outsider.memberships[0]!.workspaceId;
  const foreignTask = await prisma.researchTask.create({
    data: {
      workspaceId: outsiderWorkspaceId,
      title: `WF3A foreign task ${run}`,
      createdById: outsiderId,
      createdByNameSnapshot: `WF3A Outsider ${run}`
    }
  });
  foreignTaskId = foreignTask.id;
});

test.afterAll(async () => {
  await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
  await prisma.workspace.delete({ where: { id: outsiderWorkspaceId } }).catch(() => undefined);
  await prisma.user.deleteMany({ where: { id: { in: [ownerId, memberId, outsiderId] } } });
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

async function openTasks(page: Page, query = ""): Promise<void> {
  await page.goto(`/w/${workspaceId}/work/tasks${query}`);
  await expect(page.getByTestId("research-task-table")).toBeVisible();
}

test.describe.serial("WF-3A Workspace Task surface", () => {
  test("renders a table, filters by search, and selects a task", async ({ page }) => {
    await signIn(page, ownerEmail);
    await openTasks(page);

    const rows = page.getByTestId("research-task-table-row");
    await expect(rows).toHaveCount(2);

    await page.getByLabel("搜索任务").fill(memberTaskTitle);
    await page.getByRole("button", { name: "搜索", exact: true }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(memberTaskTitle);

    await page.getByRole("button", { name: "清除" }).click();
    await expect(rows).toHaveCount(2);

    await page.getByRole("link", { name: ownerTaskTitle }).click();
    await expect(page).toHaveURL(new RegExp(`task=${ownerTaskId}`));
    const detail = page.getByTestId("task-detail");
    await expect(detail).toBeVisible();
    await expect(detail).toContainText(ownerTaskTitle);
    await expect(detail).toContainText("Seeded for WF-3A detail coverage");
  });

  test("owner transitions, assigns, edits, discusses, and sees activity", async ({ page }) => {
    await signIn(page, ownerEmail);
    await openTasks(page, `?task=${ownerTaskId}`);
    const detail = page.getByTestId("task-detail");

    await detail.getByTestId("task-detail-actions").getByRole("button", { name: "开始", exact: true }).click();
    await expect(detail).toContainText("进行中");

    await detail.getByLabel("负责人").selectOption({ label: memberName });
    await expect(detail).toContainText(memberName);

    await detail.getByRole("button", { name: "编辑详情" }).click();
    await detail.getByLabel("任务标题").fill(editedTitle);
    await detail.getByRole("button", { name: "保存" }).click();
    await expect(detail).toContainText(editedTitle);

    await detail.getByLabel("写一条评论（Markdown）").fill("WF3A task discussion");
    await detail.getByRole("button", { name: "发表评论" }).click();
    await expect(detail).toContainText("WF3A task discussion");

    await expect(detail).toContainText("更改了任务状态");
    await expect(detail).toContainText("分配了任务");
    await expect(detail).toContainText("更新了任务");
    await expect(detail.getByTestId("task-activity")).toContainText(ownerName);
    await expect(detail.getByTestId("task-activity")).not.toContainText("已离开的成员");

    const stored = await prisma.researchTask.findUniqueOrThrow({ where: { id: ownerTaskId } });
    expect(stored.status).toBe("IN_PROGRESS");
    expect(stored.title).toBe(editedTitle);
    const assignment = await prisma.taskAssignment.findFirst({
      where: { workspaceId, taskId: ownerTaskId, removedAt: null, assigneeId: memberId }
    });
    expect(assignment).not.toBeNull();
  });

  test("shows an archived task as readable history without mutation controls", async ({ page }) => {
    await signIn(page, ownerEmail);
    await openTasks(page, `?task=${archivedTaskId}&includeArchived=true`);
    const detail = page.getByTestId("task-detail");
    await expect(detail).toContainText(`WF3A archived task ${run}`);
    await expect(detail).toContainText("已归档");
    await expect(detail.getByRole("button", { name: "编辑详情" })).toHaveCount(0);
    await expect(detail.getByRole("button", { name: "归档" })).toHaveCount(0);
    await expect(detail).toContainText("已归档任务的讨论历史不可用。");
    await expect(detail).not.toContainText("无法加载讨论。");
  });

  test("a plain member can open the detail without owner controls", async ({ page }) => {
    await signIn(page, memberEmail);
    await openTasks(page, `?task=${ownerTaskId}`);
    const detail = page.getByTestId("task-detail");
    await expect(detail).toContainText(editedTitle);
    await expect(detail.getByRole("button", { name: "编辑详情" })).toHaveCount(0);
    await expect(detail.getByLabel("负责人")).toHaveCount(0);
    await expect(detail.getByRole("button", { name: "归档" })).toHaveCount(0);
  });

  test("does not resolve a foreign task id or a foreign Workspace", async ({ page }) => {
    await signIn(page, ownerEmail);
    await openTasks(page, `?task=${foreignTaskId}`);
    await expect(page.getByTestId("task-detail")).toHaveCount(0);
    await expect(page.getByText("任务不可用")).toBeVisible();

    await signIn(page, outsiderEmail);
    await page.goto(`/w/${workspaceId}/work/tasks`);
    await expect(page).toHaveURL(/\/no-access$/);
  });

  test("stays usable at 390 px without page-level horizontal overflow", async ({ page }) => {
    await signIn(page, ownerEmail);
    await page.setViewportSize({ width: 390, height: 844 });
    await openTasks(page, `?task=${ownerTaskId}`);
    await expect(page.getByTestId("task-detail")).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
