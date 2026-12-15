import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./stable-test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";

/**
 * L1a-08 browser acceptance: Task/Project references from the Library
 * management page, read-only Task/Project overviews, independent
 * authorization, archived behavior and cross-Workspace isolation.
 */

const password = "l1a08-browser-password";
const run = randomUUID().slice(0, 8);

const emailOwner = `l1a08-owner-${run}@example.com`;
const emailAdmin = `l1a08-admin-${run}@example.com`;
const emailA = `l1a08-member-a-${run}@example.com`;
const emailB = `l1a08-member-b-${run}@example.com`;
const emailOutsider = `l1a08-outsider-${run}@example.com`;

let wsId: string;
let otherWsId: string;
let ownerUserId: string;
let adminUserId: string;
let userAId: string;
let userBId: string;
let outsiderUserId: string;

interface Fixture {
  resourceId: string;
  paperId: string;
  title: string;
}

const paperIds: string[] = [];
let resourceA: Fixture;
let resourceArchived: Fixture;
let taskA: { id: string; title: string };
let taskB: { id: string; title: string };
let projectA: { id: string; name: string };
let outsiderResource: Fixture;

async function createResource(input: {
  workspaceId: string;
  ownerId: string;
  ownerName: string;
  title: string;
  state?: "ACTIVE" | "ARCHIVED";
}): Promise<Fixture> {
  const paper = await prisma.paper.create({
    data: {
      title: input.title,
      abstract: `Reference fixture ${input.title}`,
      authors: ["L1a-08 Author"],
      source: "manual",
      sourceId: `${run}-${input.title}`
    }
  });
  paperIds.push(paper.id);
  await prisma.workspacePaper.create({
    data: {
      workspaceId: input.workspaceId,
      paperId: paper.id,
      importedById: input.ownerId,
      state: input.state === "ARCHIVED" ? "archived" : "visible"
    }
  });
  const resource = await prisma.libraryResource.create({
    data: {
      workspaceId: input.workspaceId,
      paperId: paper.id,
      category: "PAPER",
      title: paper.title,
      description: `Description for ${input.title}`,
      ownerId: input.ownerId,
      ownerNameSnapshot: input.ownerName,
      accessScope: "WORKSPACE",
      state: input.state ?? "ACTIVE",
      archivedAt: input.state === "ARCHIVED" ? new Date() : null
    }
  });
  return { resourceId: resource.id, paperId: paper.id, title: paper.title };
}

test.beforeAll(async () => {
  const hash = await bcrypt.hash(password, 10);
  const workspace = await prisma.workspace.create({
    data: { name: `L1a08 Browser Workspace ${run}` }
  });
  wsId = workspace.id;
  const other = await prisma.workspace.create({
    data: { name: `L1a08 Other Workspace ${run}` }
  });
  otherWsId = other.id;

  const owner = await prisma.user.create({
    data: {
      email: emailOwner,
      name: `Workspace Owner ${run}`,
      passwordHash: hash,
      memberships: { create: { workspaceId: wsId, role: "owner" } }
    }
  });
  ownerUserId = owner.id;
  const admin = await prisma.user.create({
    data: {
      email: emailAdmin,
      name: `Workspace Admin ${run}`,
      passwordHash: hash,
      memberships: { create: { workspaceId: wsId, role: "admin" } }
    }
  });
  adminUserId = admin.id;
  const userA = await prisma.user.create({
    data: {
      email: emailA,
      name: `Member A ${run}`,
      passwordHash: hash,
      memberships: { create: { workspaceId: wsId, role: "member" } }
    }
  });
  userAId = userA.id;
  const userB = await prisma.user.create({
    data: {
      email: emailB,
      name: `Member B ${run}`,
      passwordHash: hash,
      memberships: { create: { workspaceId: wsId, role: "member" } }
    }
  });
  userBId = userB.id;
  const outsider = await prisma.user.create({
    data: {
      email: emailOutsider,
      name: `Outsider ${run}`,
      passwordHash: hash,
      memberships: { create: { workspaceId: otherWsId, role: "owner" } }
    }
  });
  outsiderUserId = outsider.id;

  resourceA = await createResource({
    workspaceId: wsId,
    ownerId: userAId,
    ownerName: `Member A ${run}`,
    title: `Reference Resource ${run}`
  });
  resourceArchived = await createResource({
    workspaceId: wsId,
    ownerId: userAId,
    ownerName: `Member A ${run}`,
    title: `Archived Reference Resource ${run}`,
    state: "ARCHIVED"
  });
  outsiderResource = await createResource({
    workspaceId: otherWsId,
    ownerId: outsiderUserId,
    ownerName: `Outsider ${run}`,
    title: `Outsider Resource ${run}`
  });

  taskA = await prisma.researchTask.create({
    data: {
      workspaceId: wsId,
      title: `Task A ${run}`,
      createdById: userAId,
      createdByNameSnapshot: "Member A"
    },
    select: { id: true, title: true }
  });
  taskB = await prisma.researchTask.create({
    data: {
      workspaceId: wsId,
      title: `Task B ${run}`,
      createdById: userBId,
      createdByNameSnapshot: "Member B"
    },
    select: { id: true, title: true }
  });
  projectA = await prisma.project.create({
    data: { workspaceId: wsId, name: `Project A ${run}`, createdById: ownerUserId },
    select: { id: true, name: true }
  });

  await prisma.libraryResourceTask.create({
    data: {
      workspaceId: wsId,
      resourceId: resourceArchived.resourceId,
      taskId: taskA.id,
      createdById: userAId,
      createdByNameSnapshot: "Member A"
    }
  });
});

test.afterAll(async () => {
  for (const id of [wsId, otherWsId]) {
    if (id) await prisma.workspace.delete({ where: { id } }).catch(() => undefined);
  }
  for (const id of paperIds) {
    await prisma.paper.delete({ where: { id } }).catch(() => undefined);
  }
  for (const id of [ownerUserId, adminUserId, userAId, userBId, outsiderUserId]) {
    if (id) await prisma.user.delete({ where: { id } }).catch(() => undefined);
  }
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

function managePath(resource: Fixture) {
  return `/library/${resource.resourceId}/manage`;
}

test.describe("L1a-08 Task/Project references", () => {
  test("resource owner adds/removes Task and Project references and Task/Project pages show the resource", async ({
    page
  }) => {
    await signIn(page, emailA);
    await page.goto(managePath(resourceA));
    await expect(page.getByRole("heading", { name: "被任务引用" })).toBeVisible();
    await expect(page.getByText("暂无任务引用。")).toBeVisible();

    await page.getByLabel("任务", { exact: true }).selectOption({ label: taskA.title });
    await page.getByRole("button", { name: "添加任务引用" }).click();
    await expect(page.getByRole("status").filter({ hasText: "已添加任务引用。" })).toBeVisible();
    await expect(page.getByRole("link", { name: taskA.title })).toBeVisible();

    await page.getByLabel("项目", { exact: true }).selectOption({ label: projectA.name });
    await page.getByRole("button", { name: "添加项目引用" }).click();
    await expect(page.getByRole("status").filter({ hasText: "已添加项目引用。" })).toBeVisible();
    await expect(page.getByRole("link", { name: projectA.name })).toBeVisible();

    const taskRows = await prisma.libraryResourceTask.findMany({
      where: { workspaceId: wsId, resourceId: resourceA.resourceId, removedAt: null }
    });
    expect(taskRows).toHaveLength(1);
    const projectRows = await prisma.libraryResourceProject.findMany({
      where: { workspaceId: wsId, resourceId: resourceA.resourceId, removedAt: null }
    });
    expect(projectRows).toHaveLength(1);
    expect(
      await prisma.auditEvent.count({
        where: { workspaceId: wsId, action: "LIBRARY_REFERENCE_CREATED", targetId: taskRows[0]!.id }
      })
    ).toBe(1);

    await page.goto("/tasks");
    await expect(page.getByRole("heading", { name: "被引用的文库资源" })).toBeVisible();
    await expect(page.getByRole("link", { name: resourceA.title, exact: true })).toBeVisible();

    await page.goto("/projects");
    await expect(page.getByRole("heading", { name: "被引用的文库资源" })).toBeVisible();
    await expect(page.getByRole("link", { name: resourceA.title, exact: true })).toBeVisible();

    // Remove the task reference, then the task overview no longer lists it.
    await page.goto(managePath(resourceA));
    await page.getByRole("button", { name: "移除" }).first().click();
    await expect(page.getByRole("status").filter({ hasText: "引用已移除。" })).toBeVisible();
    const removed = await prisma.libraryResourceTask.findFirstOrThrow({
      where: { workspaceId: wsId, resourceId: resourceA.resourceId, taskId: taskA.id }
    });
    expect(removed.removedAt).not.toBeNull();
    expect(removed.removedByNameSnapshot).toBe(`Member A ${run}`);
    await page.goto("/tasks");
    await expect(page.getByRole("link", { name: resourceA.title, exact: true })).toHaveCount(0);
  });

  test("a non-task-editor can curate Project references but cannot add Task references", async ({
    page
  }) => {
    await signIn(page, emailB);
    await page.goto(managePath(resourceA));

    // Task A is created by Member A; Member B is not its creator/assignee, so
    // the Task selector must not offer it.
    const taskOptions = await page.getByLabel("任务", { exact: true }).locator("option").allTextContents();
    expect(taskOptions).not.toContain(taskA.title);
    expect(taskOptions).toContain(taskB.title);

    const denied = await page.request.post(
      `/api/w/${wsId}/library/${resourceA.resourceId}/references/tasks`,
      { data: { taskId: taskA.id } }
    );
    expect(denied.status()).toBe(403);
    expect((await denied.json()).code).toBe("FORBIDDEN");

    const project = await page.request.post(
      `/api/w/${wsId}/library/${resourceA.resourceId}/references/projects`,
      { data: { projectId: projectA.id } }
    );
    expect([200, 201]).toContain(project.status());
  });

  test("archived resources expose references read-only and reject mutations", async ({ page }) => {
    await signIn(page, emailA);
    await page.goto(managePath(resourceArchived));
    await expect(page.getByText("该资源已归档，引用为只读。恢复后方可修改。")).toBeVisible();
    await expect(page.getByRole("link", { name: taskA.title })).toBeVisible();
    await expect(page.getByRole("button", { name: "移除" })).toHaveCount(0);
    await expect(page.getByLabel("任务", { exact: true })).toHaveCount(0);

    const create = await page.request.post(
      `/api/w/${wsId}/library/${resourceArchived.resourceId}/references/projects`,
      { data: { projectId: projectA.id } }
    );
    expect(create.status()).toBe(409);
    expect((await create.json()).code).toBe("RESOURCE_ARCHIVED");

    const remove = await page.request.delete(
      `/api/w/${wsId}/library/${resourceArchived.resourceId}/references/tasks/${taskA.id}`
    );
    expect(remove.status()).toBe(409);
    expect((await remove.json()).code).toBe("RESOURCE_ARCHIVED");
  });

  test("cross-Workspace endpoints and callers cannot resolve or leak metadata", async ({ page }) => {
    await signIn(page, emailOutsider);
    const read = await page.request.get(`/api/w/${wsId}/library/${resourceA.resourceId}/references`);
    expect(read.status()).toBe(404);
    expect(await read.text()).not.toContain(resourceA.title);

    const foreignResourceInOwnWorkspace = await page.request.get(
      `/api/w/${otherWsId}/library/${resourceA.resourceId}/references`
    );
    expect(foreignResourceInOwnWorkspace.status()).toBe(404);

    const crossCreate = await page.request.post(
      `/api/w/${wsId}/library/${resourceA.resourceId}/references/tasks`,
      { data: { taskId: taskA.id } }
    );
    expect(crossCreate.status()).toBe(404);

    const own = await page.request.get(
      `/api/w/${otherWsId}/library/${outsiderResource.resourceId}/references`
    );
    expect(own.status()).toBe(200);
  });

  test("reference management stays usable at 390px without horizontal overflow", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await signIn(page, emailA);
    await page.goto(managePath(resourceA));

    await expect(page.getByRole("heading", { name: "被任务引用" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "被项目引用" })).toBeVisible();
    const overflow = await page.evaluate(() => {
      const main = document.querySelector("main");
      return {
        mainScrollWidth: main?.scrollWidth ?? 0,
        mainClientWidth: main?.clientWidth ?? 0
      };
    });
    expect(overflow.mainScrollWidth).toBeLessThanOrEqual(overflow.mainClientWidth + 1);
  });
});
