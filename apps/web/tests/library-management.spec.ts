import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./stable-test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";

/**
 * L1a-06 browser acceptance: ownership, metadata and access-scope management.
 *
 * The fixtures are self-contained (LibraryResource rows created directly), so
 * this spec does not depend on the older e2e suites that predate L1a-04.
 */

const password = "l1a06-browser-password";
const run = randomUUID().slice(0, 8);

const emailOwner = `l1a06-owner-${run}@example.com`;
const emailAdmin = `l1a06-admin-${run}@example.com`;
const emailMemberOwner = `l1a06-member-owner-${run}@example.com`;
const emailMember = `l1a06-member-${run}@example.com`;
const emailOutsider = `l1a06-outsider-${run}@example.com`;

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
let owned: Fixture;
let adminTarget: Fixture;
let scopeTarget: Fixture;
let unownedTarget: Fixture;
let ownerTarget: Fixture;
let outsiderResource: Fixture;

async function createResource(input: {
  workspaceId: string;
  ownerId: string | null;
  ownerName: string;
  title: string;
  description?: string;
  importedById: string | null;
}): Promise<Fixture> {
  const paper = await prisma.paper.create({
    data: {
      title: input.title,
      abstract: input.description ?? null,
      authors: ["L1a-06 Browser Author"],
      source: "manual",
      sourceId: `${run}-${input.title}`
    }
  });
  paperIds.push(paper.id);
  await prisma.workspacePaper.create({
    data: {
      workspaceId: input.workspaceId,
      paperId: paper.id,
      importedById: input.importedById
    }
  });
  const resource = await prisma.libraryResource.create({
    data: {
      workspaceId: input.workspaceId,
      paperId: paper.id,
      category: "PAPER",
      title: paper.title,
      description: input.description ?? `Description for ${input.title}`,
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
    data: { name: `L1a06 Browser Workspace ${run}` }
  });
  wsId = workspace.id;
  const other = await prisma.workspace.create({
    data: { name: `L1a06 Other Workspace ${run}` }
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

  owned = await createResource({
    workspaceId: wsId,
    ownerId: memberOwnerUserId,
    ownerName: `Member Owner ${run}`,
    title: `Owned Resource ${run}`,
    importedById: memberOwnerUserId
  });
  adminTarget = await createResource({
    workspaceId: wsId,
    ownerId: memberOwnerUserId,
    ownerName: `Member Owner ${run}`,
    title: `Admin Target ${run}`,
    importedById: memberOwnerUserId
  });
  scopeTarget = await createResource({
    workspaceId: wsId,
    ownerId: memberOwnerUserId,
    ownerName: `Member Owner ${run}`,
    title: `Scope Target ${run}`,
    importedById: memberOwnerUserId
  });
  unownedTarget = await createResource({
    workspaceId: wsId,
    ownerId: null,
    ownerName: "Unassigned",
    title: `Unowned Target ${run}`,
    importedById: ownerUserId
  });
  ownerTarget = await createResource({
    workspaceId: wsId,
    ownerId: ownerUserId,
    ownerName: `Workspace Owner ${run}`,
    title: `Owner Target ${run}`,
    importedById: ownerUserId
  });
  outsiderResource = await createResource({
    workspaceId: otherWsId,
    ownerId: outsiderUserId,
    ownerName: `Outsider ${run}`,
    title: `Other Workspace Resource ${run}`,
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

test.describe("L1a-06 ownership and metadata UI", () => {
  test("owner edits the description, sees disabled scope controls and transfers ownership", async ({
    page
  }) => {
    await signIn(page, emailMemberOwner);
    await page.goto("/library");

    const row = page.locator("div.divide-y > div", { hasText: owned.title });
    await row.getByRole("link", { name: `管理 ${owned.title}` }).click();
    await expect(page).toHaveURL(new RegExp(`/library/${owned.resourceId}/manage$`));
    await expect(page.getByRole("heading", { name: "管理资源", level: 1 })).toBeVisible();
    await expect(page.getByText(`所有者：Member Owner ${run}`)).toBeVisible();

    // PRIVATE and TASK_PARTICIPANTS are visible but unavailable.
    await expect(page.locator('input[name="library-access-scope"][value="PRIVATE"]')).toBeDisabled();
    await expect(
      page.locator('input[name="library-access-scope"][value="TASK_PARTICIPANTS"]')
    ).toBeDisabled();
    await expect(page.getByRole("button", { name: "保存访问范围" })).toBeDisabled();
    await expect(
      page.getByText(/PRIVATE 在本版本不可用|本版本不提供私有范围/).first()
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "收窄访问范围前" })).toBeVisible();
    await expect(
      page.getByText("访问范围变更后，已复制的引用和报告文本无法撤回。")
    ).toBeVisible();

    // Description is editable by the owner.
    const description = page.getByLabel("目录描述");
    await expect(description).toBeEnabled();
    await description.fill(`Updated by owner ${run}`);
    await page.getByRole("button", { name: "保存描述" }).click();
    await expect(page.getByRole("status").filter({ hasText: "描述已保存。" })).toBeVisible();
    const stored = await prisma.libraryResource.findUniqueOrThrow({
      where: { id: owned.resourceId }
    });
    expect(stored.description).toBe(`Updated by owner ${run}`);

    // Ownership transfer requires a confirmation, then persists both the FK and
    // the attribution snapshot.
    await page.getByLabel("新所有者").selectOption({ label: `Workspace Admin ${run}` });
    await page.getByRole("button", { name: "转让所有权" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "转让所有权" }).click();
    await expect(page.getByRole("status").filter({ hasText: "所有权已转让。" })).toBeVisible();

    const transferred = await prisma.libraryResource.findUniqueOrThrow({
      where: { id: owned.resourceId }
    });
    expect(transferred.ownerId).toBe(adminUserId);
    expect(transferred.ownerNameSnapshot).toBe(`Workspace Admin ${run}`);
  });

  test("a plain non-owner sees no management link and cannot edit metadata through the API", async ({
    page
  }) => {
    await signIn(page, emailMember);
    await page.goto("/library");

    const row = page.locator("div.divide-y > div", { hasText: adminTarget.title });
    await expect(row).toBeVisible();
    await expect(row.getByRole("link", { name: `管理 ${adminTarget.title}` })).toHaveCount(0);

    // The page is readable (WORKSPACE) but read-only for a non-owner member.
    await page.goto(managePath(adminTarget));
    await expect(page.getByText("你可以查看该资源，但无法管理它。")).toBeVisible();
    await expect(page.getByLabel("目录描述")).toBeDisabled();

    const response = await page.request.patch(`/api/w/${wsId}/library/${adminTarget.resourceId}`, {
      data: { action: "updateDescription", description: "unauthorized" }
    });
    expect(response.status()).toBe(403);
    expect((await response.json()).code).toBe("FORBIDDEN");
    const stored = await prisma.libraryResource.findUniqueOrThrow({
      where: { id: adminTarget.resourceId }
    });
    expect(stored.description).not.toBe("unauthorized");
  });

  test("an admin may edit metadata and assign an unowned resource but cannot change an owned scope", async ({
    page
  }) => {
    await signIn(page, emailAdmin);
    await page.goto("/library");
    await expect(
      page.locator("div.divide-y > div", { hasText: adminTarget.title }).getByRole("link", {
        name: `管理 ${adminTarget.title}`
      })
    ).toBeVisible();

    let response = await page.request.patch(
      `/api/w/${wsId}/library/${adminTarget.resourceId}`,
      { data: { action: "updateDescription", description: `Admin edited ${run}` } }
    );
    expect(response.status()).toBe(200);

    response = await page.request.patch(`/api/w/${wsId}/library/${adminTarget.resourceId}`, {
      data: { action: "transferOwner", ownerId: adminUserId }
    });
    expect(response.status()).toBe(403);

    response = await page.request.patch(`/api/w/${wsId}/library/${adminTarget.resourceId}`, {
      data: { action: "changeAccessScope", accessScope: "PRIVATE", confirm: true }
    });
    expect(response.status()).toBe(403);

    // Unowned WORKSPACE governance: an admin can assign a steward.
    response = await page.request.patch(`/api/w/${wsId}/library/${unownedTarget.resourceId}`, {
      data: { action: "transferOwner", ownerId: memberUserId }
    });
    expect(response.status()).toBe(200);
    const assigned = await prisma.libraryResource.findUniqueOrThrow({
      where: { id: unownedTarget.resourceId }
    });
    expect(assigned.ownerId).toBe(memberUserId);
    expect(assigned.ownerNameSnapshot).toBe(`Plain Member ${run}`);
  });

  test("owner cannot activate PRIVATE or TASK_PARTICIPANTS and no scope value changes", async ({
    page
  }) => {
    await signIn(page, emailMemberOwner);
    const before = await prisma.libraryResource.findUniqueOrThrow({
      where: { id: scopeTarget.resourceId }
    });

    for (const accessScope of ["PRIVATE", "TASK_PARTICIPANTS"] as const) {
      const response = await page.request.patch(
        `/api/w/${wsId}/library/${scopeTarget.resourceId}`,
        { data: { action: "changeAccessScope", accessScope, confirm: true } }
      );
      expect(response.status()).toBe(409);
      expect((await response.json()).code).toBe("SCOPE_UNAVAILABLE");
    }

    const noChange = await page.request.patch(
      `/api/w/${wsId}/library/${scopeTarget.resourceId}`,
      { data: { action: "changeAccessScope", accessScope: "WORKSPACE", confirm: true } }
    );
    expect(noChange.status()).toBe(400);

    const after = await prisma.libraryResource.findUniqueOrThrow({
      where: { id: scopeTarget.resourceId }
    });
    expect(after.accessScope).toBe(before.accessScope);
    expect(after.updatedAt).toEqual(before.updatedAt);
  });

  test("a non-member cannot read or mutate the resource through the management API", async ({
    page
  }) => {
    await signIn(page, emailOutsider);

    const read = await page.request.get(`/api/w/${wsId}/library/${owned.resourceId}`);
    expect(read.status()).toBe(404);
    expect(await read.text()).not.toContain(owned.title);

    const write = await page.request.patch(`/api/w/${wsId}/library/${owned.resourceId}`, {
      data: { action: "updateDescription", description: "outsider" }
    });
    expect(write.status()).toBe(404);
    expect(await write.text()).not.toContain(owned.title);

    // The same user can manage their own Workspace resource.
    const own = await page.request.get(
      `/api/w/${otherWsId}/library/${outsiderResource.resourceId}`
    );
    expect(own.status()).toBe(200);

    // A foreign resource id presented inside the caller's own Workspace is
    // indistinguishable from a missing id.
    const cross = await page.request.get(`/api/w/${otherWsId}/library/${owned.resourceId}`);
    expect(cross.status()).toBe(404);
    expect((await cross.json()).error).toBe("Library resource not found");
  });

  test("the management page stays usable at 390px without horizontal overflow", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await signIn(page, emailMemberOwner);
    await page.goto(managePath(scopeTarget));

    await expect(page.getByRole("heading", { name: "管理资源", level: 1 })).toBeVisible();
    await expect(page.getByLabel("目录描述")).toBeVisible();
    await expect(page.getByRole("button", { name: "保存描述" })).toBeVisible();
    await expect(
      page.locator('input[name="library-access-scope"][value="PRIVATE"]')
    ).toBeDisabled();

    const overflow = await page.evaluate(() => {
      const main = document.querySelector("main");
      return {
        documentScrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        mainScrollWidth: main?.scrollWidth ?? 0,
        mainClientWidth: main?.clientWidth ?? 0
      };
    });
    expect(overflow.mainScrollWidth).toBeLessThanOrEqual(overflow.mainClientWidth + 1);
    // The only known page-level overflow is the pre-existing global tab row at
    // this width; it is outside L1a-06.
    expect(overflow.documentScrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);
  });
});
