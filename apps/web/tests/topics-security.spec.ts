import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./stable-test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";

/**
 * P2-T06 security closure for the Topic API: role matrix, cross-workspace
 * isolation and archived-workspace write rejection at the real route layer.
 */
const run = randomUUID().slice(0, 8);
const password = "p2t06-topics-password";
const ownerEmail = `p2t06-owner-${run}@example.com`;
const adminEmail = `p2t06-admin-${run}@example.com`;
const memberEmail = `p2t06-member-${run}@example.com`;
const outsiderEmail = `p2t06-outsider-${run}@example.com`;

let ownerId: string;
let adminId: string;
let memberId: string;
let outsiderId: string;
let workspaceA: string;
let workspaceB: string;
let archivedWorkspace: string;
let rootA: string;
let childA: string;
let manageTopic: string;
let memberTopic: string;
let foreignTopic: string;
let archivedTopic: string;
let relationA: string;

test.describe.serial("P2-T06 Topic API authorization and isolation", () => {
  test.beforeAll(async () => {
    const hash = await bcrypt.hash(password, 10);
    const owner = await prisma.user.create({ data: { email: ownerEmail, passwordHash: hash } });
    ownerId = owner.id;
    const admin = await prisma.user.create({ data: { email: adminEmail, passwordHash: hash } });
    adminId = admin.id;
    const member = await prisma.user.create({ data: { email: memberEmail, passwordHash: hash } });
    memberId = member.id;
    const outsider = await prisma.user.create({ data: { email: outsiderEmail, passwordHash: hash } });
    outsiderId = outsider.id;

    const a = await prisma.workspace.create({
      data: { name: `P2T06 A ${run}`, createdById: ownerId }
    });
    workspaceA = a.id;
    const b = await prisma.workspace.create({
      data: { name: `P2T06 B ${run}`, createdById: outsiderId }
    });
    workspaceB = b.id;
    const archive = await prisma.workspace.create({
      data: { name: `P2T06 Archive ${run}`, createdById: ownerId }
    });
    archivedWorkspace = archive.id;

    await prisma.workspaceMembership.createMany({
      data: [
        { workspaceId: workspaceA, userId: ownerId, role: "owner" },
        { workspaceId: workspaceA, userId: adminId, role: "admin" },
        { workspaceId: workspaceA, userId: memberId, role: "member" },
        { workspaceId: workspaceB, userId: outsiderId, role: "owner" },
        { workspaceId: archivedWorkspace, userId: ownerId, role: "owner" }
      ]
    });

    const root = await prisma.topic.create({
      data: { workspaceId: workspaceA, name: `Root ${run}`, slug: `root-${run}`, depth: 0 }
    });
    rootA = root.id;
    const child = await prisma.topic.create({
      data: {
        workspaceId: workspaceA,
        parentId: rootA,
        name: `Child ${run}`,
        slug: `child-${run}`,
        depth: 1
      }
    });
    childA = child.id;
    manageTopic = (
      await prisma.topic.create({
        data: { workspaceId: workspaceA, name: `Manage ${run}`, slug: `manage-${run}`, depth: 0 }
      })
    ).id;
    memberTopic = (
      await prisma.topic.create({
        data: { workspaceId: workspaceA, name: `Member ${run}`, slug: `member-${run}`, depth: 0 }
      })
    ).id;
    foreignTopic = (
      await prisma.topic.create({
        data: { workspaceId: workspaceB, name: `Foreign ${run}`, slug: `foreign-${run}`, depth: 0 }
      })
    ).id;
    archivedTopic = (
      await prisma.topic.create({
        data: { workspaceId: archivedWorkspace, name: `Archive ${run}`, slug: `archive-${run}`, depth: 0 }
      })
    ).id;
    relationA = (
      await prisma.topicRelation.create({
        data: {
          workspaceId: workspaceA,
          sourceTopicId: childA < memberTopic ? childA : memberTopic,
          targetTopicId: childA < memberTopic ? memberTopic : childA,
          type: "RELATED_TO",
          createdById: ownerId
        }
      })
    ).id;

    await prisma.workspace.update({
      where: { id: archivedWorkspace },
      data: { status: "ARCHIVED" }
    });
  });

  test.afterAll(async () => {
    for (const id of [workspaceA, workspaceB, archivedWorkspace]) {
      if (id) await prisma.workspace.delete({ where: { id } }).catch(() => undefined);
    }
    for (const id of [ownerId, adminId, memberId, outsiderId]) {
      if (id) await prisma.user.delete({ where: { id } }).catch(() => undefined);
    }
    await prisma.$disconnect();
  });

  async function signIn(page: Page, email: string) {
    await page.goto("/login");
    await page.getByPlaceholder("邮箱").fill(email);
    await page.getByPlaceholder("密码").fill(password);
    await page.getByRole("button", { name: "登录" }).click();
    await expect(page).toHaveURL(/\/(today)?$/);
  await page.waitForLoadState("networkidle").catch(() => undefined);
  }

  test("a member may read, create topics and create relations but not alter structure", async ({ page }) => {
    await signIn(page, memberEmail);

    const list = await page.request.get(`/api/w/${workspaceA}/topics`);
    expect(list.status()).toBe(200);
    expect((await list.json()).topics.length).toBeGreaterThanOrEqual(4);

    const created = await page.request.post(`/api/w/${workspaceA}/topics`, {
      data: { name: `Member Created ${run}`, parentId: rootA }
    });
    expect(created.status()).toBe(201);
    const createdId = (await created.json()).topic.id as string;

    const relation = await page.request.post(`/api/w/${workspaceA}/topic-relations`, {
      data: { sourceTopicId: createdId, targetTopicId: memberTopic, type: "RELATED_TO" }
    });
    expect(relation.status()).toBe(201);

    const rename = await page.request.patch(`/api/w/${workspaceA}/topics/${manageTopic}`, {
      data: { name: `Blocked ${run}` }
    });
    expect(rename.status()).toBe(403);
    const move = await page.request.patch(
      `/api/w/${workspaceA}/topics/${manageTopic}/hierarchy`,
      { data: { parentId: rootA } }
    );
    expect(move.status()).toBe(403);
    const archive = await page.request.patch(`/api/w/${workspaceA}/topics/${manageTopic}`, {
      data: { archived: true }
    });
    expect(archive.status()).toBe(403);

    const editRelation = await page.request.patch(`/api/w/${workspaceA}/topic-relations/${relationA}`, {
      data: { type: "RELATED_TO" }
    });
    expect(editRelation.status()).toBe(403);
  });

  test("an admin may manage structure and the owner may archive/restore", async ({ page }) => {
    await signIn(page, adminEmail);
    const rename = await page.request.patch(`/api/w/${workspaceA}/topics/${manageTopic}`, {
      data: { name: `Renamed ${run}` }
    });
    expect(rename.status()).toBe(200);
    const move = await page.request.patch(
      `/api/w/${workspaceA}/topics/${manageTopic}/hierarchy`,
      { data: { parentId: rootA } }
    );
    expect(move.status()).toBe(200);

    await signIn(page, ownerEmail);
    const archive = await page.request.patch(`/api/w/${workspaceA}/topics/${manageTopic}`, {
      data: { archived: true }
    });
    expect(archive.status()).toBe(200);
    expect((await archive.json()).archivedCount).toBe(1);
    const restore = await page.request.patch(`/api/w/${workspaceA}/topics/${manageTopic}`, {
      data: { archived: false }
    });
    expect(restore.status()).toBe(200);
    expect((await restore.json()).archivedCount).toBe(1);
  });

  test("outsiders and cross-workspace topic ids never cross the tenant boundary", async ({ page }) => {
    await signIn(page, outsiderEmail);
    const list = await page.request.get(`/api/w/${workspaceA}/topics`);
    expect(list.status()).toBe(404);
    const detail = await page.request.get(`/api/w/${workspaceA}/topics/${rootA}`);
    expect(detail.status()).toBe(404);
    const graph = await page.request.get(`/api/w/${workspaceA}/topics/${rootA}/graph`);
    expect(graph.status()).toBe(404);

    await signIn(page, ownerEmail);
    const foreignEndpoint = await page.request.post(`/api/w/${workspaceA}/topic-relations`, {
      data: { sourceTopicId: rootA, targetTopicId: foreignTopic, type: "RELATED_TO" }
    });
    expect(foreignEndpoint.status()).toBe(404);
    expect((await foreignEndpoint.json()).code).toBe("TOPIC_RELATION_ENDPOINT_NOT_FOUND");

    const foreignRelation = await page.request.patch(
      `/api/w/${workspaceA}/topic-relations/does-not-exist`,
      { data: { type: "RELATED_TO" } }
    );
    expect(foreignRelation.status()).toBe(404);
  });

  test("an archived workspace is readable but rejects Topic writes", async ({ page }) => {
    await signIn(page, ownerEmail);
    const read = await page.request.get(`/api/w/${archivedWorkspace}/topics`);
    expect(read.status()).toBe(200);
    expect((await read.json()).topics).toHaveLength(1);

    const create = await page.request.post(`/api/w/${archivedWorkspace}/topics`, {
      data: { name: `Blocked ${run}` }
    });
    expect(create.status()).toBe(403);
    const patch = await page.request.patch(`/api/w/${archivedWorkspace}/topics/${archivedTopic}`, {
      data: { name: `Blocked ${run}` }
    });
    expect(patch.status()).toBe(403);
    const relation = await page.request.post(`/api/w/${archivedWorkspace}/topic-relations`, {
      data: { sourceTopicId: archivedTopic, targetTopicId: archivedTopic, type: "RELATED_TO" }
    });
    expect(relation.status()).toBe(403);
  });
});
