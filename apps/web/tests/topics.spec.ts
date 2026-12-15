import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./stable-test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";

/**
 * P2-T04 primary user flows. The suite is pinned to Chinese in
 * playwright.config.ts, so assertions use the shipped zh copy.
 */
const password = "p2t04-e2e-password";
const run = randomUUID().slice(0, 8);
const email = `p2t04-${run}@example.com`;
const memberEmail = `p2t04-member-${run}@example.com`;

let userId: string;
let memberId: string;
let workspaceId: string;
let rootA: string;
let childB: string;
let rootC: string;
let childD: string;
let relatedAC: string;

test.describe.serial("P2-T04 Topic hierarchy and semantic graph", () => {
  test.beforeAll(async () => {
    const user = await prisma.user.create({
      data: { email, passwordHash: await bcrypt.hash(password, 10) }
    });
    userId = user.id;
    const workspace = await prisma.workspace.create({
      data: { name: `P2T04 ${run}`, createdById: user.id }
    });
    workspaceId = workspace.id;
    await prisma.workspaceMembership.create({
      data: { workspaceId, userId, role: "owner" }
    });
    const member = await prisma.user.create({
      data: { email: memberEmail, passwordHash: await bcrypt.hash(password, 10) }
    });
    memberId = member.id;
    await prisma.workspaceMembership.create({
      data: { workspaceId, userId: member.id, role: "member" }
    });

    const a = await prisma.topic.create({
      data: { workspaceId, name: `Root ${run}`, slug: `root-${run}`, depth: 0 }
    });
    rootA = a.id;
    const b = await prisma.topic.create({
      data: {
        workspaceId,
        parentId: a.id,
        name: `Child ${run}`,
        slug: `child-${run}`,
        depth: 1
      }
    });
    childB = b.id;
    const c = await prisma.topic.create({
      data: { workspaceId, name: `Second ${run}`, slug: `second-${run}`, depth: 0 }
    });
    rootC = c.id;
    const d = await prisma.topic.create({
      data: {
        workspaceId,
        parentId: c.id,
        name: `Leaf ${run}`,
        slug: `leaf-${run}`,
        depth: 1
      }
    });
    childD = d.id;

    await prisma.topicRelation.create({
      data: {
        workspaceId,
        sourceTopicId: a.id,
        targetTopicId: b.id,
        type: "PREREQUISITE_OF",
        createdById: user.id
      }
    });
    const [source, target] = a.id < c.id ? [a.id, c.id] : [c.id, a.id];
    const related = await prisma.topicRelation.create({
      data: {
        workspaceId,
        sourceTopicId: source,
        targetTopicId: target,
        type: "RELATED_TO",
        createdById: user.id
      }
    });
    relatedAC = related.id;
  });

  test.afterAll(async () => {
    if (workspaceId) await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
    if (userId) await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
    if (memberId) await prisma.user.delete({ where: { id: memberId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  async function signIn(page: Page, asEmail = email) {
    await page.goto("/login");
    await page.getByPlaceholder("邮箱").fill(asEmail);
    await page.getByPlaceholder("密码").fill(password);
    await page.getByRole("button", { name: "登录" }).click();
    await expect(page).toHaveURL(/\/(today)?$/);
  await page.waitForLoadState("networkidle").catch(() => undefined);
  }

  test("browses, expands, creates, edits, moves, archives and restores a topic", async ({ page }) => {
    await signIn(page);
    await page.goto("/topics");
    await expect(page.getByRole("heading", { name: "主题", level: 1 })).toBeVisible();

    await page.locator(`[data-topic-id="${rootA}"]`).first().click();
    await expect(page.getByRole("heading", { name: `Root ${run}`, level: 1 })).toBeVisible();
    await expect(page.locator(`[data-topic-id="${childB}"]`).first()).toBeVisible();

    await page.getByRole("button", { name: `折叠 Root ${run}` }).click();
    await expect(page.locator(`[data-topic-id="${childB}"]`)).toHaveCount(0);
    await page.getByRole("button", { name: `展开 Root ${run}` }).click();
    await expect(page.locator(`[data-topic-id="${childB}"]`).first()).toBeVisible();

    const createdName = `Created ${run}`;
    await page.getByRole("button", { name: "新建主题" }).click();
    await page.getByLabel("名称").fill(createdName);
    await page.getByRole("button", { name: "创建", exact: true }).click();
    await expect(page.getByText("主题已创建。").first()).toBeVisible();
    await expect(page.getByRole("heading", { name: createdName, level: 1 })).toBeVisible();

    const editedName = `Edited ${run}`;
    await page.getByRole("button", { name: "编辑", exact: true }).click();
    await page.getByLabel("名称").fill(editedName);
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await expect(page.getByText("主题已更新。").first()).toBeVisible();
    await expect(page.getByRole("heading", { name: editedName, level: 1 })).toBeVisible();

    await page.getByRole("button", { name: "移动", exact: true }).click();
    await page.getByLabel("新父主题").selectOption({ label: `Second ${run}` });
    await page.getByTestId("topic-move-submit").click();
    await page.getByRole("alertdialog").getByRole("button", { name: "移动主题" }).click();
    await expect(page.getByText("主题已移动。").first()).toBeVisible();
    await expect(page.getByRole("link", { name: `Second ${run}` }).first()).toBeVisible();

    await page.getByRole("button", { name: "归档", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "归档主题" }).click();
    await expect(page.getByText("主题已归档。").first()).toBeVisible();

    await page.getByRole("link", { name: /显示已归档/ }).click();
    await page.getByRole("link", { name: new RegExp(editedName) }).first().click();
    await expect(page.getByRole("heading", { name: editedName, level: 1 })).toBeVisible();
    await page.getByRole("button", { name: "恢复", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "恢复主题" }).click();
    await expect(page.getByText("主题已恢复。").first()).toBeVisible();
  });

  test("explores the semantic graph and manages relationship direction and errors", async ({ page }) => {
    await signIn(page);
    await page.goto(`/topics/graph?root=${rootA}`);
    await expect(page.getByRole("heading", { name: "主题", level: 1 })).toBeVisible();
    await expect(page.locator('svg[aria-label="主题语义图谱"]')).toBeVisible();
    await expect(page.locator(`g[data-topic-id="${rootA}"]`)).toBeVisible();

    await page.locator(`g[data-topic-id="${rootC}"]`).click();
    await expect(page.getByTestId("graph-selected-name")).toHaveText(`Second ${run}`);

    const relationRow = page.locator(`[data-relation-id="${relatedAC}"]`);
    await expect(relationRow).toBeVisible();
    await relationRow.getByLabel("更改类型").selectOption("PREREQUISITE_OF");
    await expect(relationRow.getByTestId("relation-update")).toBeDisabled();
    await relationRow.getByRole("radio").first().check();
    await expect(relationRow.getByRole("radio").first()).toBeChecked();
    await expect(relationRow.getByTestId("relation-update")).toBeEnabled();
    await relationRow.getByTestId("relation-update").click();
    await expect(page.getByText("关系已更新。").first()).toBeVisible();

    await page.getByLabel("关系类型").selectOption("RELATED_TO");
    await page.getByLabel("目标主题").selectOption({ label: `Second ${run} / Leaf ${run}` });
    await page.getByLabel("源主题").selectOption({ label: `Second ${run}` });
    await page.getByTestId("relationship-create-submit").click();
    await expect(page.getByText("关系已添加。").first()).toBeVisible();
    const createdRow = page.locator("[data-relation-id]").filter({ hasText: `Leaf ${run}` });
    await expect(createdRow).toHaveCount(1);

    await page.getByLabel("关系类型").selectOption("PREREQUISITE_OF");
    await page.getByLabel("前置（在前）").selectOption({ label: `Root ${run}` });
    await page.getByLabel("依赖（在后）").selectOption({ label: `Second ${run}` });
    await page.getByTestId("relationship-create-submit").click();
    await expect(page.getByText("该关系已存在。").first()).toBeVisible();

    await page.getByLabel("关系类型").selectOption("PREREQUISITE_OF");
    await page.getByLabel("依赖（在后）").selectOption({ label: `Second ${run} / Leaf ${run}` });
    await page.getByLabel("前置（在前）").selectOption({ label: `Second ${run}` });
    await page.getByLabel("依赖（在后）").selectOption({ label: `Root ${run}` });
    await page.getByTestId("relationship-create-submit").click();
    await expect(page.getByText("该前置方向会形成循环。").first()).toBeVisible();

    await createdRow.getByTestId("relation-delete").click();
    await page.getByRole("alertdialog").getByRole("button", { name: "删除" }).click();
    await expect(page.getByText("关系已删除。").first()).toBeVisible();
  });

  test("shows members creation but not structural or moderation controls", async ({ page }) => {
    await signIn(page, memberEmail);
    await page.goto(`/topics?topic=${rootA}`);
    await expect(page.getByRole("heading", { name: `Root ${run}`, level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: "新建主题" })).toBeVisible();
    await expect(page.getByRole("button", { name: "编辑", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "移动", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "归档", exact: true })).toHaveCount(0);
    await expect(page.getByText("只有所有者或管理员可以修改主题结构。")).toBeVisible();

    await page.goto(`/topics/graph?root=${rootA}`);
    await page.locator(`g[data-topic-id="${rootC}"]`).click();
    const relationRow = page.locator(`[data-relation-id="${relatedAC}"]`);
    await expect(relationRow).toBeVisible();
    await expect(relationRow.getByTestId("relation-delete")).toHaveCount(0);
    await expect(relationRow.getByLabel("更改类型")).toHaveCount(0);
  });
});
