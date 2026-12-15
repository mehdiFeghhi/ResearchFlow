import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./stable-test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";

/**
 * L1a-09 adversarial browser suite: membership revocation, archived-resource
 * alternate routes, cross-Workspace IDOR and role/ownership boundaries.
 */

const password = "l1a09-browser-password";
const run = randomUUID().slice(0, 8);

const emailOwner = `l1a09-owner-${run}@example.com`;
const emailMember = `l1a09-member-${run}@example.com`;
const emailPlain = `l1a09-plain-${run}@example.com`;
const emailOutsider = `l1a09-outsider-${run}@example.com`;

let wsId: string;
let otherWsId: string;
let ownerUserId: string;
let memberUserId: string;
let plainUserId: string;
let outsiderUserId: string;
let resourceId: string;
let paperId: string;
let archivedResourceId: string;
let archivedPaperId: string;
let taskId: string;
let projectId: string;
const paperIds: string[] = [];

async function createResource(input: {
  title: string;
  ownerId: string;
  state?: "ACTIVE" | "ARCHIVED";
}) {
  const paper = await prisma.paper.create({
    data: {
      title: input.title,
      authors: ["L1a-09 Security"],
      source: "manual",
      sourceId: `${run}-${input.title}`
    }
  });
  paperIds.push(paper.id);
  await prisma.workspacePaper.create({
    data: {
      workspaceId: wsId,
      paperId: paper.id,
      importedById: input.ownerId,
      state: input.state === "ARCHIVED" ? "archived" : "visible"
    }
  });
  const resource = await prisma.libraryResource.create({
    data: {
      workspaceId: wsId,
      paperId: paper.id,
      category: "PAPER",
      title: paper.title,
      ownerId: input.ownerId,
      ownerNameSnapshot: "Owner",
      accessScope: "WORKSPACE",
      state: input.state ?? "ACTIVE",
      archivedAt: input.state === "ARCHIVED" ? new Date() : null
    }
  });
  return { resourceId: resource.id, paperId: paper.id, title: paper.title };
}

test.beforeAll(async () => {
  const hash = await bcrypt.hash(password, 10);
  const ws = await prisma.workspace.create({ data: { name: `L1a09 Security ${run}` } });
  wsId = ws.id;
  const other = await prisma.workspace.create({ data: { name: `L1a09 Other ${run}` } });
  otherWsId = other.id;

  const owner = await prisma.user.create({
    data: {
      email: emailOwner,
      name: "Workspace Owner",
      passwordHash: hash,
      memberships: { create: { workspaceId: wsId, role: "owner" } }
    }
  });
  ownerUserId = owner.id;
  const member = await prisma.user.create({
    data: {
      email: emailMember,
      name: "Member Owner",
      passwordHash: hash,
      memberships: { create: { workspaceId: wsId, role: "member" } }
    }
  });
  memberUserId = member.id;
  const plain = await prisma.user.create({
    data: {
      email: emailPlain,
      name: "Plain Member",
      passwordHash: hash,
      memberships: { create: { workspaceId: wsId, role: "member" } }
    }
  });
  plainUserId = plain.id;
  const outsider = await prisma.user.create({
    data: {
      email: emailOutsider,
      name: "Outsider",
      passwordHash: hash,
      memberships: { create: { workspaceId: otherWsId, role: "owner" } }
    }
  });
  outsiderUserId = outsider.id;

  const active = await createResource({
    title: `Security Active ${run}`,
    ownerId: memberUserId
  });
  resourceId = active.resourceId;
  paperId = active.paperId;
  const archived = await createResource({
    title: `Security Archived ${run}`,
    ownerId: memberUserId,
    state: "ARCHIVED"
  });
  archivedResourceId = archived.resourceId;
  archivedPaperId = archived.paperId;

  taskId = (
    await prisma.researchTask.create({
      data: {
        workspaceId: wsId,
        title: `Security Task ${run}`,
        createdById: memberUserId,
        createdByNameSnapshot: "Member Owner"
      }
    })
  ).id;
  projectId = (
    await prisma.project.create({
      data: { workspaceId: wsId, name: `Security Project ${run}`, createdById: ownerUserId }
    })
  ).id;
});

test.afterAll(async () => {
  for (const id of [wsId, otherWsId]) {
    if (id) await prisma.workspace.delete({ where: { id } }).catch(() => undefined);
  }
  for (const id of paperIds) {
    await prisma.paper.delete({ where: { id } }).catch(() => undefined);
  }
  for (const id of [ownerUserId, memberUserId, plainUserId, outsiderUserId]) {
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

test.describe("L1a-09 adversarial browser checks", () => {
  test("membership revocation immediately removes Library, management and reference access", async ({
    page
  }) => {
    await signIn(page, emailMember);
    await page.goto("/library");
    await expect(page.getByText(`Security Active ${run}`)).toBeVisible();
    let response = await page.request.get(`/api/w/${wsId}/library/${resourceId}`);
    expect(response.status()).toBe(200);

    await prisma.workspaceMembership.update({
      where: { workspaceId_userId: { workspaceId: wsId, userId: memberUserId } },
      data: { status: "DISABLED" }
    });

    await page.goto("/library");
    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(page.getByText(`Security Active ${run}`)).toHaveCount(0);

    response = await page.request.get(`/api/w/${wsId}/library/${resourceId}`);
    expect(response.status()).toBe(404);
    response = await page.request.get(`/api/w/${wsId}/library/${resourceId}/references`);
    expect(response.status()).toBe(404);

    // Restore for the following scenarios.
    await prisma.workspaceMembership.update({
      where: { workspaceId_userId: { workspaceId: wsId, userId: memberUserId } },
      data: { status: "ACTIVE" }
    });
  });

  test("archived resources reject save, references and metadata through alternate APIs", async ({
    page
  }) => {
    await signIn(page, emailMember);

    let response = await page.request.post(`/api/papers/${archivedPaperId}/save`);
    expect(response.status()).toBe(409);
    expect((await response.json()).code).toBe("ARCHIVED_RESOURCE");

    response = await page.request.patch(`/api/w/${wsId}/library/${archivedResourceId}`, {
      data: { action: "updateDescription", description: "unauthorized" }
    });
    expect(response.status()).toBe(403);

    response = await page.request.post(
      `/api/w/${wsId}/library/${archivedResourceId}/references/projects`,
      { data: { projectId } }
    );
    expect(response.status()).toBe(409);
    expect((await response.json()).code).toBe("RESOURCE_ARCHIVED");

    response = await page.request.delete(
      `/api/w/${wsId}/library/${archivedResourceId}/references/tasks/${taskId}`
    );
    expect(response.status()).toBe(409);

    // L1a-09: archived resources are read-only across the content mutation
    // routes, not only lifecycle/reference routes.
    const mutations: Array<[string, { method: string; data?: unknown }]> = [
      [`/api/papers/${archivedPaperId}/reading-state`, {
        method: "POST",
        data: { state: "reading" }
      }],
      [`/api/papers/${archivedPaperId}/comments`, {
        method: "POST",
        data: { body: "archived comment" }
      }],
      [`/api/papers/${archivedPaperId}/annotations`, {
        method: "POST",
        data: {}
      }],
      [`/api/papers/${archivedPaperId}/labels`, {
        method: "PUT",
        data: { labelIds: [] }
      }],
      [`/api/papers/${archivedPaperId}/analyze`, {
        method: "POST",
        data: {}
      }],
      [`/api/papers/${archivedPaperId}/download`, {
        method: "POST",
        data: { arxivId: "0000.00000" }
      }],
      [`/api/papers/${archivedPaperId}/chat`, {
        method: "POST",
        data: { message: "archived chat" }
      }],
      [`/api/w/${wsId}/papers/${archivedPaperId}/project`, {
        method: "PATCH",
        data: { projectId: null }
      }],
      [`/api/w/${wsId}/papers/${archivedPaperId}/topics`, {
        method: "POST",
        data: { topicId: "not-a-topic" }
      }]
    ];
    for (const [url, init] of mutations) {
      const denied = await page.request.fetch(url, init);
      expect(denied.status(), `${init.method} ${url}`).toBe(404);
    }
  });

  test("cross-Workspace and non-owner requests expose no metadata and deny owner-only mutations", async ({
    page
  }) => {
    await signIn(page, emailOutsider);
    let response = await page.request.get(`/api/w/${wsId}/library/${resourceId}/references`);
    expect(response.status()).toBe(404);
    expect(await response.text()).not.toContain(`Security Active ${run}`);

    response = await page.request.patch(`/api/w/${wsId}/library/${resourceId}`, {
      data: { action: "archive", confirm: true }
    });
    expect(response.status()).toBe(404);

    await signIn(page, emailPlain);
    response = await page.request.patch(`/api/w/${wsId}/library/${resourceId}`, {
      data: { action: "updateDescription", description: "plain member" }
    });
    expect(response.status()).toBe(403);

    response = await page.request.patch(`/api/w/${wsId}/library/${resourceId}`, {
      data: { action: "archive", confirm: true }
    });
    expect(response.status()).toBe(403);

    response = await page.request.post(
      `/api/w/${wsId}/library/${resourceId}/references/tasks`,
      { data: { taskId } }
    );
    // Plain member is not the task creator/assignee and not OWNER/ADMIN.
    expect(response.status()).toBe(403);
  });
});
