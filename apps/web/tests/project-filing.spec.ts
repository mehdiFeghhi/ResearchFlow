import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./stable-test";
import { prisma } from "@paper-viewer/db";
import { ensureLibraryResourceForWorkspacePaper } from "@paper-viewer/db/library-resources";
import bcrypt from "bcryptjs";

/**
 * Phase 2 closure audit — T2-2 project filing, filtering and isolation.
 *
 * This spec exercises the real UI/API against a disposable database. It covers
 * the Phase 2 acceptance surface that the T2-2 report explicitly left to a
 * browser pass: create a project, file a paper, filter the library, reject a
 * cross-workspace project, keep archived projects readable while rejecting new
 * filings, and revoke access for a disabled former member.
 */
const password = "project-filing-e2e-password";
const run = randomUUID().slice(0, 8);

let ws1: string;
let ws2: string;
let ownerId: string;
let memberId: string;
let outsiderId: string;
let formerId: string;
let project1: string;
let archivedProject: string;
let foreignProject: string;
let paper1: string;
let paper2: string;
let archivedPaper: string;
let foreignPaper: string;

const ownerEmail = `p2project-owner-${run}@example.com`;
const memberEmail = `p2project-member-${run}@example.com`;
const outsiderEmail = `p2project-outsider-${run}@example.com`;
const formerEmail = `p2project-former-${run}@example.com`;
const createdProjectName = `Created Project ${run}`;

test.beforeAll(async () => {
  const hash = await bcrypt.hash(password, 10);
  const prefix = `P2PROJECT ${run}`;

  const owner = await prisma.user.create({
    data: {
      email: ownerEmail,
      name: `${prefix} owner`,
      passwordHash: hash,
      memberships: { create: { role: "owner", workspace: { create: { name: `${prefix} ws1` } } } }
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
    }
  });
  memberId = member.id;

  const outsider = await prisma.user.create({
    data: {
      email: outsiderEmail,
      name: `${prefix} outsider`,
      passwordHash: hash,
      memberships: { create: { role: "owner", workspace: { create: { name: `${prefix} ws2` } } } }
    },
    include: { memberships: true }
  });
  outsiderId = outsider.id;
  ws2 = outsider.memberships[0]!.workspaceId;

  const former = await prisma.user.create({
    data: {
      email: formerEmail,
      name: `${prefix} former`,
      passwordHash: hash,
      memberships: { create: { role: "member", workspaceId: ws1 } }
    }
  });
  formerId = former.id;

  project1 = (
    await prisma.project.create({
      data: { workspaceId: ws1, name: `Filing Project ${run}`, createdById: ownerId }
    })
  ).id;
  archivedProject = (
    await prisma.project.create({
      data: { workspaceId: ws1, name: `Archived Project ${run}`, createdById: ownerId }
    })
  ).id;
  foreignProject = (
    await prisma.project.create({
      data: { workspaceId: ws2, name: `Foreign Project ${run}`, createdById: outsiderId }
    })
  ).id;

  paper1 = (
    await prisma.paper.create({
      data: {
        title: `Filed Paper ${run}`,
        authors: ["P2 Project"],
        source: "manual",
        workspacePapers: {
          create: { workspaceId: ws1, importedById: ownerId, projectId: project1 }
        }
      }
    })
  ).id;
  paper2 = (
    await prisma.paper.create({
      data: {
        title: `Unfiled Paper ${run}`,
        authors: ["P2 Project"],
        source: "manual",
        workspacePapers: { create: { workspaceId: ws1, importedById: ownerId } }
      }
    })
  ).id;
  archivedPaper = (
    await prisma.paper.create({
      data: {
        title: `Archived Filing Paper ${run}`,
        authors: ["P2 Project"],
        source: "manual",
        workspacePapers: {
          create: { workspaceId: ws1, importedById: ownerId, projectId: archivedProject }
        }
      }
    })
  ).id;
  foreignPaper = (
    await prisma.paper.create({
      data: {
        title: `Foreign Paper ${run}`,
        authors: ["P2 Project"],
        source: "manual",
        workspacePapers: {
          create: { workspaceId: ws2, importedById: outsiderId, projectId: foreignProject }
        }
      }
    })
  ).id;

  // L1a-01: a saved WorkspacePaper must have its catalog row. The real save
  // route creates both in one transaction; tests that seed the join row
  // directly must do the same so the L1a read scope can resolve them.
  for (const [workspaceId, paperId] of [
    [ws1, paper1],
    [ws1, paper2],
    [ws1, archivedPaper],
    [ws2, foreignPaper]
  ] as const) {
    await ensureLibraryResourceForWorkspacePaper(prisma, {
      workspaceId,
      paperId,
      syncState: true
    });
  }
});

test.afterAll(async () => {
  await prisma.workspace.deleteMany({ where: { id: { in: [ws1, ws2] } } }).catch(() => undefined);
  await prisma.paper
    .deleteMany({ where: { id: { in: [paper1, paper2, archivedPaper, foreignPaper] } } })
    .catch(() => undefined);
  await prisma.user
    .deleteMany({ where: { id: { in: [ownerId, memberId, outsiderId, formerId] } } })
    .catch(() => undefined);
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

function listedTitles(page: Page) {
  return page.locator("div.divide-y > div h2");
}

async function api(page: Page, method: string, path: string, data?: unknown) {
  return page.request.fetch(path, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(data === undefined ? {} : { data })
  });
}

test("owner creates a project, files a paper, and filters the library", async ({ page }) => {
  await signIn(page, ownerEmail);
  await page.goto("/projects");

  await page.getByLabel("名称").first().fill(createdProjectName);
  const createResponse = page.waitForResponse(
    (response) =>
      response.url().includes(`/api/w/${ws1}/projects`) &&
      response.request().method() === "POST"
  );
  await page.getByRole("button", { name: "创建项目" }).click();
  expect((await createResponse).status()).toBe(201);

  const created = await prisma.project.findFirstOrThrow({
    where: { workspaceId: ws1, name: createdProjectName },
    select: { id: true }
  });
  await expect(page.getByRole("link", { name: createdProjectName })).toBeVisible();

  await page.goto(`/papers/${paper2}`);
  const picker = page.getByRole("combobox", { name: "项目：" });
  const fileResponse = page.waitForResponse(
    (response) =>
      response.url().includes(`/papers/${paper2}/project`) &&
      response.request().method() === "PATCH"
  );
  await picker.selectOption(created.id);
  expect((await fileResponse).status()).toBe(200);
  await expect(picker).toHaveValue(created.id);

  await page.goto(`/library?project=${created.id}`);
  await expect(listedTitles(page)).toHaveText([`Unfiled Paper ${run}`]);
});

test("ordinary member cannot manage projects or call the management API", async ({ page }) => {
  await signIn(page, memberEmail);
  await page.goto("/projects");
  await expect(page.getByRole("heading", { name: "创建项目" })).toHaveCount(0);

  expect((await api(page, "POST", `/api/w/${ws1}/projects`, { name: "Member Project" })).status()).toBe(403);
  expect((await api(page, "PATCH", `/api/w/${ws1}/projects/${project1}`, { archived: true })).status()).toBe(403);
  expect((await api(page, "DELETE", `/api/w/${ws1}/projects/${project1}`)).status()).toBe(403);
});

test("cross-workspace project ids are 404 and never enumerated or rendered", async ({ page }) => {
  await signIn(page, ownerEmail);

  const single = await api(page, "GET", `/api/w/${ws1}/projects/${foreignProject}`);
  expect(single.status()).toBe(404);
  expect(await single.text()).not.toContain("Foreign Project");

  const list = await api(page, "GET", `/api/w/${ws1}/projects?includeArchived=1`);
  expect(list.status()).toBe(200);
  const listBody = (await list.json()) as { projects: { id: string; name: string }[] };
  expect(listBody.projects.some((project) => project.id === foreignProject)).toBe(false);
  expect(JSON.stringify(listBody)).not.toContain("Foreign Project");

  await page.goto(`/library?project=${foreignProject}`);
  await expect(page.getByText("项目不可用")).toBeVisible();
  await expect(listedTitles(page)).toHaveCount(0);
});

test("invalid project scope is rejected rather than falling back to workspace scope", async ({ page }) => {
  await signIn(page, ownerEmail);
  const response = await api(page, "POST", `/api/w/${ws1}/retrieval/v2`, {
    scope: "project",
    scopeId: `missing-${run}`,
    query: "paper"
  });
  expect(response.status()).toBe(404);
  expect(await response.json()).toMatchObject({ code: "PROJECT_NOT_FOUND" });
});

test("archived project stays readable, rejects new filings, and is visible in the library", async ({ page }) => {
  await signIn(page, ownerEmail);

  const archive = await api(page, "PATCH", `/api/w/${ws1}/projects/${archivedProject}`, {
    archived: true
  });
  expect(archive.status()).toBe(200);
  expect((await archive.json()).project.archived).toBe(true);

  const read = await api(page, "GET", `/api/w/${ws1}/projects/${archivedProject}`);
  expect(read.status()).toBe(200);
  expect((await read.json()).project.archived).toBe(true);

  const retrieval = await api(page, "POST", `/api/w/${ws1}/retrieval/v2`, {
    scope: "project",
    scopeId: archivedProject,
    query: "archived"
  });
  expect(retrieval.status()).toBe(200);
  expect(await retrieval.json()).toMatchObject({
    scope: { kind: "project", id: archivedProject }
  });

  const file = await api(page, "PATCH", `/api/w/${ws1}/papers/${paper2}/project`, {
    projectId: archivedProject
  });
  expect(file.status()).toBe(409);
  expect(await file.json()).toMatchObject({ code: "PROJECT_ARCHIVED" });

  await page.goto(`/library?project=${archivedProject}`);
  await expect(listedTitles(page)).toHaveText([`Archived Filing Paper ${run}`]);
  await expect(page.getByText("已归档")).toBeVisible();

  const restore = await api(page, "PATCH", `/api/w/${ws1}/projects/${archivedProject}`, {
    archived: false
  });
  expect(restore.status()).toBe(200);
});

test("a disabled former member loses project access through an existing session", async ({ page }) => {
  await signIn(page, formerEmail);
  expect((await api(page, "GET", `/api/w/${ws1}/projects`)).status()).toBe(200);

  await prisma.workspaceMembership.update({
    where: { workspaceId_userId: { workspaceId: ws1, userId: formerId } },
    data: { status: "DISABLED" }
  });

  expect((await api(page, "GET", `/api/w/${ws1}/projects`)).status()).toBe(404);
  expect((await api(page, "GET", `/api/w/${ws1}/projects/${project1}`)).status()).toBe(404);
  expect((await api(page, "GET", `/api/w/${ws1}/papers/${paper1}/project`)).status()).toBe(404);
});
