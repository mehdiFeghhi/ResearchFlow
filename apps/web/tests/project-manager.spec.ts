import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";

/**
 * Project Manager V1 — browser acceptance for the Workspace-authoritative list,
 * detail, Project Lead and Task Manager integration.
 *
 * The spec proves the UI and API agree: a MEMBER can be a Project Lead without
 * gaining management authority, derived Task progress is visible, Task rows link
 * to the canonical Task Manager, and an archived Project stays readable while
 * rejecting lead changes.
 */
const password = "project-manager-e2e-password";
const run = randomUUID().slice(0, 8);

let ws1: string;
let ownerId: string;
let memberId: string;
let memberMembershipId: string;
let projectId: string;
let archivedProjectId: string;

const ownerEmail = `pm-owner-${run}@example.com`;
const memberEmail = `pm-member-${run}@example.com`;

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByPlaceholder("邮箱").fill(email);
  await page.getByPlaceholder("密码").fill(password);
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page).toHaveURL(/\/(today)?$/);
}

async function api(page: Page, method: string, path: string, data?: unknown) {
  return page.request.fetch(path, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(data === undefined ? {} : { data })
  });
}

test.beforeAll(async () => {
  const hash = await bcrypt.hash(password, 10);
  const prefix = `PM ${run}`;

  const owner = await prisma.user.create({
    data: {
      email: ownerEmail,
      name: `${prefix} owner`,
      passwordHash: hash,
      memberships: { create: { role: "owner", workspace: { create: { name: `${prefix} ws` } } } }
    },
    include: { memberships: true }
  });
  ownerId = owner.id;
  ws1 = owner.memberships[0]!.workspaceId;

  const member = await prisma.user.create({
    data: {
      email: memberEmail,
      name: `${prefix} member`,
      passwordHash: hash,
      memberships: { create: { role: "member", workspaceId: ws1 } }
    },
    include: { memberships: true }
  });
  memberId = member.id;
  memberMembershipId = member.memberships[0]!.id;

  const project = await prisma.project.create({
    data: {
      workspaceId: ws1,
      name: `${prefix} active project`,
      createdById: ownerId
    }
  });
  projectId = project.id;

  const archived = await prisma.project.create({
    data: {
      workspaceId: ws1,
      name: `${prefix} archived project`,
      archived: true,
      createdById: ownerId
    }
  });
  archivedProjectId = archived.id;

  await prisma.researchTask.create({
    data: {
      workspaceId: ws1,
      title: `${prefix} project task`,
      projectId,
      createdById: ownerId,
      createdByNameSnapshot: `${prefix} owner`
    }
  });
});

test.afterAll(async () => {
  await prisma.workspace.deleteMany({ where: { id: ws1 } });
  await prisma.user.deleteMany({ where: { id: { in: [ownerId, memberId] } } });
});

test("owner creates a project, assigns a MEMBER lead and sees derived progress", async ({ page }) => {
  await signIn(page, ownerEmail);
  await page.goto(`/w/${ws1}/projects`);
  await expect(page.getByRole("heading", { name: "项目", level: 1 })).toBeVisible();

  await page.getByLabel("名称").first().fill(`Created ${run}`);
  const created = page.waitForResponse(
    (response) =>
      response.url().includes(`/api/w/${ws1}/projects`) &&
      response.request().method() === "POST"
  );
  await page.getByRole("button", { name: "创建项目" }).click();
  expect((await created).status()).toBe(201);
  const row = await prisma.project.findFirstOrThrow({
    where: { workspaceId: ws1, name: `Created ${run}` }
  });
  await page.goto(`/w/${ws1}/projects/${row.id}`);

  const leadSelect = page.getByLabel("指定项目负责人");
  const patch = page.waitForResponse(
    (response) =>
      response.url().includes(`/api/w/${ws1}/projects/${row.id}`) &&
      response.request().method() === "PATCH"
  );
  await leadSelect.selectOption(memberMembershipId);
  expect((await patch).status()).toBe(200);
  await expect(page.getByRole("heading", { name: "项目负责人" })).toBeVisible();
  const stored = await prisma.project.findUniqueOrThrow({ where: { id: row.id } });
  expect(stored.leadMembershipId).toBe(memberMembershipId);
  expect(stored.leadNameSnapshot).toContain("member");
  expect(
    (await prisma.workspaceMembership.findUniqueOrThrow({ where: { id: memberMembershipId } })).role
  ).toBe("member");

  await page.goto(`/w/${ws1}/projects/${projectId}`);
  await expect(page.getByRole("heading", { name: /active project/ })).toBeVisible();
  await expect(page.getByText(/project task/)).toBeVisible();
  await expect(page.getByText("任务推导进度")).toBeVisible();
});

test("a MEMBER Project Lead cannot manage the Project or assign leadership", async ({ page }) => {
  await prisma.project.update({
    where: { id: projectId },
    data: { leadMembershipId: memberMembershipId, leadNameSnapshot: "PM member" }
  });
  await signIn(page, memberEmail);

  await page.goto(`/w/${ws1}/projects/${projectId}`);
  await expect(page.getByRole("heading", { name: /active project/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "项目管理" })).toHaveCount(0);
  await expect(page.getByLabel("指定项目负责人")).toHaveCount(0);

  expect(
    (await api(page, "PATCH", `/api/w/${ws1}/projects/${projectId}`, { name: "Hijacked" })).status()
  ).toBe(403);
  expect(
    (
      await api(page, "PATCH", `/api/w/${ws1}/projects/${projectId}`, {
        leadMembershipId: memberMembershipId
      })
    ).status()
  ).toBe(403);
});

test("archived Project stays readable but rejects lead changes", async ({ page }) => {
  await signIn(page, ownerEmail);
  await page.goto(`/w/${ws1}/projects/${archivedProjectId}`);
  await expect(page.getByRole("heading", { name: /archived project/ })).toBeVisible();
  await expect(page.getByText("已归档")).toBeVisible();
  await expect(page.getByLabel("指定项目负责人")).toHaveCount(0);

  const response = await api(page, "PATCH", `/api/w/${ws1}/projects/${archivedProjectId}`, {
    leadMembershipId: memberMembershipId
  });
  expect(response.status()).toBe(409);
  expect(await response.json()).toMatchObject({ code: "PROJECT_ARCHIVED" });
});

test("Task Manager links every task back to its Project", async ({ page }) => {
  await signIn(page, ownerEmail);
  await page.goto(`/w/${ws1}/work/tasks?project=${projectId}`);
  await expect(page.getByText(/project task/)).toBeVisible();
  // The Project filter select is present and selected.
  await expect(page.getByLabel("按项目筛选")).toHaveValue(projectId);
});
