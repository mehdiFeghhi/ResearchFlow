import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./stable-test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";

/**
 * P2-T05 library integration: canonical topic filter (subtree-aware),
 * breadcrumb/chips, archived-topic exclusion and `?tag=` compatibility.
 */
const run = randomUUID().slice(0, 8);
const password = "p2t05-library-password";
const email = `p2t05-library-${run}@example.com`;

let userId: string;
let workspaceId: string;
let parentTopicId: string;
let childTopicId: string;
let siblingTopicId: string;

const parentName = `Topic Parent ${run}`;
const childName = `Topic Child ${run}`;
const siblingName = `Topic Sibling ${run}`;
const childPaperTitle = `Child Paper ${run}`;
const siblingPaperTitle = `Sibling Paper ${run}`;
const legacyPaperTitle = `Legacy Paper ${run}`;

test.describe.serial("P2-T05 library topic filtering", () => {
  test.beforeAll(async () => {
    const user = await prisma.user.create({
      data: { email, passwordHash: await bcrypt.hash(password, 10) }
    });
    userId = user.id;
    const workspace = await prisma.workspace.create({
      data: { name: `P2T05 Library ${run}`, createdById: user.id }
    });
    workspaceId = workspace.id;
    await prisma.workspaceMembership.create({
      data: { workspaceId, userId, role: "owner" }
    });

    const parent = await prisma.topic.create({
      data: { workspaceId, name: parentName, slug: `parent-${run}`, depth: 0 }
    });
    parentTopicId = parent.id;
    const child = await prisma.topic.create({
      data: {
        workspaceId,
        parentId: parent.id,
        name: childName,
        slug: `child-${run}`,
        depth: 1
      }
    });
    childTopicId = child.id;
    const sibling = await prisma.topic.create({
      data: { workspaceId, name: siblingName, slug: `sibling-${run}`, depth: 0 }
    });
    siblingTopicId = sibling.id;

    async function paper(title: string, topicId: string | null, tags: string[]) {
      const row = await prisma.paper.create({
        data: { title, authors: [], source: "manual", sourceId: `p2t05-${title}` }
      });
      await prisma.workspacePaper.create({
        data: { workspaceId, paperId: row.id, importedById: userId, tags }
      });
      await prisma.libraryResource.create({
        data: {
          workspaceId,
          paperId: row.id,
          category: "PAPER",
          title,
          ownerId: userId,
          ownerNameSnapshot: email,
          accessScope: "WORKSPACE"
        }
      });
      if (topicId) {
        await prisma.workspacePaperTopic.create({
          data: { workspaceId, paperId: row.id, topicId, createdById: userId }
        });
      }
      return row.id;
    }

    await paper(childPaperTitle, childTopicId, [childName]);
    await paper(siblingPaperTitle, siblingTopicId, [siblingName]);
    await paper(legacyPaperTitle, null, ["legacy-tag"]);
  });

  test.afterAll(async () => {
    if (workspaceId) await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
    if (userId) await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  async function signIn(page: Page) {
    await page.goto("/login");
    await page.getByPlaceholder("邮箱").fill(email);
    await page.getByPlaceholder("密码").fill(password);
    await page.getByRole("button", { name: "登录" }).click();
    await expect(page).toHaveURL(/\/(today)?$/);
  await page.waitForLoadState("networkidle").catch(() => undefined);
  }

  test("filters by a Topic and all descendants, with breadcrumb and chips", async ({ page }) => {
    await signIn(page);
    await page.goto(`/library?topic=${parentTopicId}`);

    await expect(page.getByText(childPaperTitle)).toBeVisible();
    await expect(page.getByText(siblingPaperTitle)).toHaveCount(0);
    await expect(page.getByText(legacyPaperTitle)).toHaveCount(0);
    await expect(page.getByText(parentName).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "打开主题层级" })).toHaveAttribute(
      "href",
      `/topics?topic=${parentTopicId}`
    );
    await expect(page.getByRole("link", { name: new RegExp(childName) }).first()).toBeVisible();
  });

  test("canonical chips filter the library and legacy ?tag= still works", async ({ page }) => {
    await signIn(page);
    await page.goto("/library");
    await page.getByRole("link", { name: new RegExp(childName) }).first().click();
    await expect(page).toHaveURL(new RegExp(`topic=${childTopicId}`));
    await expect(page.getByText(childPaperTitle)).toBeVisible();

    await page.goto("/library?tag=legacy-tag");
    await expect(page.getByText(legacyPaperTitle)).toBeVisible();
    await expect(page.getByText(childPaperTitle)).toHaveCount(0);
  });

  test("rejects an unknown topic id without leaking another workspace", async ({ page }) => {
    await signIn(page);
    const foreignWorkspace = await prisma.workspace.create({
      data: { name: `P2T05 Foreign ${run}`, createdById: userId }
    });
    const foreignTopic = await prisma.topic.create({
      data: { workspaceId: foreignWorkspace.id, name: "Foreign Topic", slug: `foreign-${run}`, depth: 0 }
    });
    try {
      await page.goto(`/library?topic=${foreignTopic.id}`);
      await expect(page.getByText("该主题在当前工作区不可用。")).toBeVisible();
      await expect(page.getByText(childPaperTitle)).toHaveCount(0);
    } finally {
      await prisma.workspace.delete({ where: { id: foreignWorkspace.id } }).catch(() => undefined);
    }
  });
});
