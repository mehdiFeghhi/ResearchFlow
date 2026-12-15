import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./stable-test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";

/**
 * L1a-07 browser acceptance: archive/restore lifecycle, catalog shelves,
 * archived read-only hand-off, authorization and responsive management UI.
 */

const password = "l1a07-browser-password";
const run = randomUUID().slice(0, 8);

const emailOwner = `l1a07-owner-${run}@example.com`;
const emailAdmin = `l1a07-admin-${run}@example.com`;
const emailMemberOwner = `l1a07-member-owner-${run}@example.com`;
const emailMember = `l1a07-member-${run}@example.com`;
const emailOutsider = `l1a07-outsider-${run}@example.com`;

let wsId: string;
let otherWsId: string;
let ownerUserId: string;
let adminUserId: string;
let memberOwnerUserId: string;
let memberUserId: string;
let outsiderUserId: string;

interface Fixture {
  resourceId: string;
  paperId: string;
  title: string;
}

const paperIds: string[] = [];
let cycle: Fixture;
let detailTarget: Fixture;
let adminTarget: Fixture;
let unauthorizedTarget: Fixture;
let outsiderResource: Fixture;

async function createResource(input: {
  workspaceId: string;
  ownerId: string | null;
  ownerName: string;
  title: string;
  importedById: string | null;
}): Promise<Fixture> {
  const paper = await prisma.paper.create({
    data: {
      title: input.title,
      abstract: `Archived lifecycle fixture ${input.title}`,
      authors: ["L1a-07 Browser Author"],
      source: "manual",
      sourceId: `${run}-${input.title}`,
      blobUrl: `l1a07/${run}/${input.title}.pdf`
    }
  });
  paperIds.push(paper.id);
  await prisma.workspacePaper.create({
    data: {
      workspaceId: input.workspaceId,
      paperId: paper.id,
      importedById: input.importedById,
      blobUrl: `l1a07/${run}/${input.title}.pdf`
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
      accessScope: "WORKSPACE"
    }
  });
  return { resourceId: resource.id, paperId: paper.id, title: paper.title };
}

test.beforeAll(async () => {
  const hash = await bcrypt.hash(password, 10);
  const workspace = await prisma.workspace.create({
    data: { name: `L1a07 Browser Workspace ${run}` }
  });
  wsId = workspace.id;
  const other = await prisma.workspace.create({
    data: { name: `L1a07 Other Workspace ${run}` }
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
  const memberOwner = await prisma.user.create({
    data: {
      email: emailMemberOwner,
      name: `Member Owner ${run}`,
      passwordHash: hash,
      memberships: { create: { workspaceId: wsId, role: "member" } }
    }
  });
  memberOwnerUserId = memberOwner.id;
  const member = await prisma.user.create({
    data: {
      email: emailMember,
      name: `Plain Member ${run}`,
      passwordHash: hash,
      memberships: { create: { workspaceId: wsId, role: "member" } }
    }
  });
  memberUserId = member.id;
  const outsider = await prisma.user.create({
    data: {
      email: emailOutsider,
      name: `Outsider ${run}`,
      passwordHash: hash,
      memberships: { create: { workspaceId: otherWsId, role: "owner" } }
    }
  });
  outsiderUserId = outsider.id;

  cycle = await createResource({
    workspaceId: wsId,
    ownerId: memberOwnerUserId,
    ownerName: `Member Owner ${run}`,
    title: `Lifecycle Cycle ${run}`,
    importedById: memberOwnerUserId
  });
  detailTarget = await createResource({
    workspaceId: wsId,
    ownerId: memberOwnerUserId,
    ownerName: `Member Owner ${run}`,
    title: `Archived Reader ${run}`,
    importedById: memberOwnerUserId
  });
  adminTarget = await createResource({
    workspaceId: wsId,
    ownerId: memberOwnerUserId,
    ownerName: `Member Owner ${run}`,
    title: `Admin Lifecycle ${run}`,
    importedById: memberOwnerUserId
  });
  unauthorizedTarget = await createResource({
    workspaceId: wsId,
    ownerId: ownerUserId,
    ownerName: `Workspace Owner ${run}`,
    title: `Unauthorized Target ${run}`,
    importedById: ownerUserId
  });
  outsiderResource = await createResource({
    workspaceId: otherWsId,
    ownerId: outsiderUserId,
    ownerName: `Outsider ${run}`,
    title: `Outsider Resource ${run}`,
    importedById: outsiderUserId
  });
});

test.afterAll(async () => {
  for (const id of [wsId, otherWsId]) {
    if (id) await prisma.workspace.delete({ where: { id } }).catch(() => undefined);
  }
  for (const id of paperIds) {
    await prisma.paper.delete({ where: { id } }).catch(() => undefined);
  }
  for (const id of [ownerUserId, adminUserId, memberOwnerUserId, memberUserId, outsiderUserId]) {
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

function managePath(fixture: Fixture) {
  return `/library/${fixture.resourceId}/manage`;
}

async function archiveViaApi(page: Page, fixture: Fixture, workspaceId = wsId) {
  return page.request.patch(`/api/w/${workspaceId}/library/${fixture.resourceId}`, {
    data: { action: "archive", confirm: true }
  });
}

test.describe("L1a-07 archive and restore", () => {
  test("owner archives and restores through confirmation, with catalog shelves updated", async ({
    page
  }) => {
    await signIn(page, emailMemberOwner);
    await page.goto("/library");
    await expect(page.locator("div.divide-y > div", { hasText: cycle.title }).filter({ visible: true }).first()).toBeVisible();

    await page
      .locator("div.divide-y > div", { hasText: cycle.title })
      .filter({ visible: true })
      .first()
      .getByRole("link", { name: `管理 ${cycle.title}` })
      .click();
    await expect(page.getByRole("button", { name: "归档资源" })).toBeVisible();
    await expect(page.getByRole("button", { name: "恢复资源" })).toHaveCount(0);

    await page.getByRole("button", { name: "归档资源" }).click();
    const archiveDialog = page.getByRole("alertdialog");
    await expect(archiveDialog).toContainText("文件、标注、评论和引用都会保留");
    await archiveDialog.getByRole("button", { name: "归档资源" }).click();
    await expect(page.getByRole("status").filter({ hasText: "资源已归档。" })).toBeVisible();
    await expect(page.getByRole("button", { name: "恢复资源" })).toBeVisible();

    let resource = await prisma.libraryResource.findUniqueOrThrow({
      where: { id: cycle.resourceId }
    });
    expect(resource.state).toBe("ARCHIVED");
    expect(resource.archivedAt).not.toBeNull();
    let workspacePaper = await prisma.workspacePaper.findUniqueOrThrow({
      where: { workspaceId_paperId: { workspaceId: wsId, paperId: cycle.paperId } }
    });
    expect(workspacePaper.state).toBe("archived");
    expect(
      await prisma.auditEvent.count({
        where: {
          workspaceId: wsId,
          action: "LIBRARY_RESOURCE_ARCHIVED",
          targetId: cycle.resourceId
        }
      })
    ).toBe(1);

    // Hidden from the default shelf, visible on the archived shelf.
    await page.goto("/library");
    await expect(page.locator("div.divide-y > div", { hasText: cycle.title }).filter({ visible: true })).toHaveCount(0);
    await page.goto("/library?resourceState=ARCHIVED");
    const archivedRow = page.locator("div.divide-y > div", { hasText: cycle.title }).filter({ visible: true }).first();
    await expect(archivedRow).toBeVisible();
    await expect(archivedRow).toContainText("已归档");

    await archivedRow.getByRole("link", { name: `管理 ${cycle.title}` }).click();
    await page.getByRole("button", { name: "恢复资源" }).click();
    const restoreDialog = page.getByRole("alertdialog");
    await expect(restoreDialog).toContainText("恢复到活动文库");
    await restoreDialog.getByRole("button", { name: "恢复资源" }).click();
    await expect(page.getByRole("status").filter({ hasText: "资源已恢复。" })).toBeVisible();

    resource = await prisma.libraryResource.findUniqueOrThrow({
      where: { id: cycle.resourceId }
    });
    expect(resource.state).toBe("ACTIVE");
    expect(resource.archivedAt).toBeNull();
    workspacePaper = await prisma.workspacePaper.findUniqueOrThrow({
      where: { workspaceId_paperId: { workspaceId: wsId, paperId: cycle.paperId } }
    });
    expect(workspacePaper.state).toBe("visible");
    expect(
      await prisma.auditEvent.count({
        where: {
          workspaceId: wsId,
          action: "LIBRARY_RESOURCE_RESTORED",
          targetId: cycle.resourceId
        }
      })
    ).toBe(1);

    await page.goto("/library");
    await expect(page.locator("div.divide-y > div", { hasText: cycle.title }).filter({ visible: true }).first()).toBeVisible();
  });

  test("a non-owner sees no archive control and the direct API denies it", async ({ page }) => {
    await signIn(page, emailMember);
    await page.goto(managePath(unauthorizedTarget));
    await expect(page.getByText("你可以查看该资源，但无法管理它。").filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "归档资源" })).toHaveCount(0);

    const response = await archiveViaApi(page, unauthorizedTarget);
    expect(response.status()).toBe(403);
    expect((await response.json()).code).toBe("FORBIDDEN");
    const row = await prisma.libraryResource.findUniqueOrThrow({
      where: { id: unauthorizedTarget.resourceId }
    });
    expect(row.state).toBe("ACTIVE");
    expect(
      await prisma.auditEvent.count({
        where: {
          workspaceId: wsId,
          action: "LIBRARY_RESOURCE_ARCHIVED",
          targetId: unauthorizedTarget.resourceId
        }
      })
    ).toBe(0);
  });

  test("WORKSPACE OWNER/ADMIN can archive and restore a member-owned resource", async ({
    page
  }) => {
    await signIn(page, emailAdmin);
    let response = await archiveViaApi(page, adminTarget);
    expect(response.status()).toBe(200);
    expect((await response.json()).state).toBe("ARCHIVED");

    response = await page.request.patch(`/api/w/${wsId}/library/${adminTarget.resourceId}`, {
      data: { action: "restore", confirm: true }
    });
    expect(response.status()).toBe(200);
    expect((await response.json()).state).toBe("ACTIVE");
  });

  test("an archived resource opens read-only in the existing reader and save cannot revive it", async ({
    page
  }) => {
    await signIn(page, emailMemberOwner);
    const archived = await archiveViaApi(page, detailTarget);
    expect(archived.status()).toBe(200);

    const response = await page.goto(`/library/${detailTarget.resourceId}`);
    expect(response?.status()).toBe(200);
    await expect(page).toHaveURL(
      new RegExp(`/papers/${detailTarget.paperId}\\?from=library$`)
    );
    await expect(page.getByText("已归档资源——只读")).toBeVisible();
    await expect(page.getByRole("link", { name: "管理或恢复" })).toBeVisible();
    await expect(page.getByRole("button", { name: "存入文库" })).toHaveCount(0);
    await expect(page.getByRole("document", { name: detailTarget.title })).toBeVisible();
    await expect(page.getByRole("button", { name: "放大" })).toHaveCount(1);

    const save = await page.request.post(`/api/papers/${detailTarget.paperId}/save`);
    expect(save.status()).toBe(409);
    expect((await save.json()).code).toBe("ARCHIVED_RESOURCE");
    const row = await prisma.libraryResource.findUniqueOrThrow({
      where: { id: detailTarget.resourceId }
    });
    expect(row.state).toBe("ARCHIVED");
  });

  test("cross-Workspace lifecycle requests cannot resolve the resource", async ({ page }) => {
    await signIn(page, emailOutsider);
    const response = await archiveViaApi(page, cycle, otherWsId);
    expect(response.status()).toBe(404);
    expect((await response.json()).error).toBe("Library resource not found");

    const own = await page.request.get(
      `/api/w/${otherWsId}/library/${outsiderResource.resourceId}`
    );
    expect(own.status()).toBe(200);
  });

  test("management lifecycle controls stay usable at 390px", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await signIn(page, emailMemberOwner);
    await page.goto(managePath(cycle));

    await expect(page.getByRole("heading", { name: "管理资源", level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: "归档资源" })).toBeVisible();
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
