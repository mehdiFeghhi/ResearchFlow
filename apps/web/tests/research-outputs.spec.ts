import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./stable-test";
import { prisma } from "@paper-viewer/db";
import { ensureLibraryResourceForWorkspacePaper } from "@paper-viewer/db/library-resources";
import bcrypt from "bcryptjs";

/**
 * P5-T01 — reading reports, findings, publication, archive and D-02 sharing.
 */
const password = "p5t01-e2e-password";
const run = randomUUID().slice(0, 8);
const ownerEmail = `p5t01-owner-${run}@example.com`;
const memberEmail = `p5t01-member-${run}@example.com`;
const ownerName = `P5 Owner ${run}`;
const reportTitle = `P5 report ${run}`;
const findingStatement = `P5 finding ${run}`;
const personalTitle = `P5 personal ${run}`;
const paperTitle = `P5 paper ${run}`;

let workspaceId: string;
let ownerId: string;
let memberId: string;

test.beforeAll(async () => {
  const hash = await bcrypt.hash(password, 10);
  const owner = await prisma.user.create({
    data: {
      email: ownerEmail,
      name: ownerName,
      passwordHash: hash,
      memberships: {
        create: { role: "owner", workspace: { create: { name: `P5 T01 ${run}` } } }
      }
    },
    include: { memberships: true }
  });
  ownerId = owner.id;
  workspaceId = owner.memberships[0]!.workspaceId;

  const member = await prisma.user.create({
    data: { email: memberEmail, name: `P5 Member ${run}`, passwordHash: hash }
  });
  memberId = member.id;
  await prisma.workspaceMembership.create({
    data: { workspaceId, userId: memberId, role: "member" }
  });

  const paper = await prisma.paper.create({
    data: { title: paperTitle, authors: [], source: "manual" }
  });
  await prisma.workspacePaper.create({
    data: { workspaceId, paperId: paper.id, importedById: ownerId }
  });
  // L1a-01: mirror the save/ingest transaction so the seeded paper is a valid
  // Library resource and appears in the L1a-authorized report/finding pickers.
  await ensureLibraryResourceForWorkspacePaper(prisma, {
    workspaceId,
    paperId: paper.id,
    syncState: true
  });
});

test.afterAll(async () => {
  await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
  await prisma.user.deleteMany({ where: { id: { in: [ownerId, memberId] } } });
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

test.describe.serial("P5-T01 reading reports and findings", () => {
  test("owner creates a report and a finding, then publishes the report", async ({ page }) => {
    await signIn(page, ownerEmail);
    await page.goto("/reports");

    const reportForm = page.getByTestId("reading-report-create");
    await reportForm.getByLabel("报告标题").fill(reportTitle);
    await reportForm.getByLabel("报告正文（Markdown）").fill("**Report body**");
    await reportForm.getByRole("tab", { name: "预览" }).click();
    await expect(reportForm.getByTestId("markdown-preview")).toContainText("Report body");
    await reportForm.getByRole("tab", { name: "编写" }).click();
    await reportForm.getByLabel("论文").selectOption({ label: paperTitle });
    await reportForm.getByRole("button", { name: "创建报告" }).click();

    const reportCard = page.locator(`[data-testid="reading-report"]`, {
      hasText: reportTitle
    });
    await expect(reportCard).toBeVisible();
    await expect(reportCard).toContainText("草稿");
    await expect(reportCard).toContainText(ownerName);

    const findingForm = page.getByTestId("research-finding-create");
    await findingForm.getByLabel("发现陈述").fill(findingStatement);
    await findingForm.getByLabel("支持细节（Markdown）").fill("**Supporting** evidence");
    await findingForm.getByRole("tab", { name: "预览" }).click();
    await expect(findingForm.getByTestId("markdown-preview")).toContainText("Supporting evidence");
    await findingForm.getByRole("tab", { name: "编写" }).click();
    await findingForm.getByLabel("论文").selectOption({ label: paperTitle });
    await findingForm.getByLabel("所属报告").selectOption({ label: reportTitle });
    await findingForm.getByRole("button", { name: "创建发现" }).click();

    const findingCard = page.locator(`[data-testid="research-finding"]`, {
      hasText: findingStatement
    });
    await expect(findingCard).toBeVisible();
    await expect(findingCard).toContainText("人工");
    await expect(findingCard).toContainText(`属于 ${reportTitle}`);

    await reportCard.getByRole("button", { name: "发布" }).click();
    await expect(reportCard).toContainText("已发布");

    const cardForEdit = page.getByTestId("reading-report").first();
    await cardForEdit.getByRole("button", { name: "编辑" }).click();
    const editForm = cardForEdit.locator("form");
    await editForm.getByLabel("报告正文（Markdown）").fill("**Edited body**");
    await editForm.getByRole("tab", { name: "预览" }).click();
    await expect(editForm.getByTestId("markdown-preview")).toContainText("Edited body");
    await editForm.getByRole("button", { name: "保存" }).click();
    await expect(page.getByTestId("reading-report").first()).toContainText("Edited body");
  });

  test("owner and member discuss a published report and keep the reply", async ({ page }) => {
    await signIn(page, ownerEmail);
    await page.goto("/reports");

    const ownerCard = page.locator(`[data-testid="reading-report"]`, { hasText: reportTitle });
    await ownerCard.getByRole("button", { name: "讨论" }).click();
    const thread = ownerCard.getByTestId("discussion-thread");
    await expect(thread).toBeVisible();

    const form = thread.getByTestId("discussion-create");
    await form.getByLabel("写一条评论（Markdown）").fill("**First** discussion comment");
    await form.getByRole("button", { name: "发表评论" }).click();
    await expect(thread).toContainText("First discussion comment");

    const comment = thread
      .getByTestId("discussion-message")
      .filter({ hasText: "First discussion comment" });
    await comment.getByRole("button", { name: "回复" }).click();
    const replyForm = comment.getByTestId("discussion-reply-form");
    await replyForm.getByLabel("写一条回复（Markdown）").fill("A threaded reply");
    await replyForm.getByRole("button", { name: "回复" }).click();
    await expect(thread).toContainText("A threaded reply");

    // A second member reads the same Workspace-visible thread.
    await page.context().clearCookies();
    await signIn(page, memberEmail);
    await page.goto("/reports");
    const memberCard = page.locator(`[data-testid="reading-report"]`, { hasText: reportTitle });
    await memberCard.getByRole("button", { name: "讨论" }).click();
    const memberThread = memberCard.getByTestId("discussion-thread");
    await expect(memberThread).toContainText("First discussion comment");
    await expect(memberThread).toContainText("A threaded reply");

    // The member participates too.
    const memberForm = memberThread.getByTestId("discussion-create");
    await memberForm.getByLabel("写一条评论（Markdown）").fill("Member perspective");
    await memberForm.getByRole("button", { name: "发表评论" }).click();
    await expect(memberThread).toContainText("Member perspective");
  });

  test("PERSONAL output stays invisible until the author explicitly shares it", async ({
    page
  }) => {
    await signIn(page, ownerEmail);
    await page.goto("/reports");
    const form = page.getByTestId("reading-report-create");
    await form.getByLabel("报告标题").fill(personalTitle);
    await form.getByLabel("可见性").selectOption("PERSONAL");
    await form.getByRole("button", { name: "创建报告" }).click();

    const card = page.locator(`[data-testid="reading-report"]`, { hasText: personalTitle });
    await expect(card).toContainText("个人");
    await expect(card.getByRole("button", { name: "共享" })).toBeVisible();

    // The teammate cannot see the PERSONAL row before sharing.
    await page.context().clearCookies();
    await signIn(page, memberEmail);
    await page.goto("/reports");
    await expect(
      page.locator('[data-testid="reading-report"]', { hasText: personalTitle })
    ).toHaveCount(0);
    await expect(
      page.locator('[data-testid="reading-report"]', { hasText: reportTitle })
    ).toBeVisible();

    // Share as the author, then the teammate can see it.
    await page.context().clearCookies();
    await signIn(page, ownerEmail);
    await page.goto("/reports");
    const ownerCard = page.locator(`[data-testid="reading-report"]`, { hasText: personalTitle });
    await ownerCard.getByRole("button", { name: "共享" }).click();
    await expect(ownerCard).toContainText("团队共享");

    await page.context().clearCookies();
    await signIn(page, memberEmail);
    await page.goto("/reports");
    await expect(
      page.locator('[data-testid="reading-report"]', { hasText: personalTitle })
    ).toBeVisible();
  });

  test("archive removes an output from the default list until archived rows are shown", async ({
    page
  }) => {
    await signIn(page, ownerEmail);
    await page.goto("/reports");
    const card = page.locator(`[data-testid="reading-report"]`, { hasText: reportTitle });
    await card.getByRole("button", { name: "归档" }).click();
    await expect(
      page.locator('[data-testid="reading-report"]', { hasText: reportTitle })
    ).toHaveCount(0);

    await page.getByLabel("包含已归档").check();
    const archived = page.locator(`[data-testid="reading-report"]`, { hasText: reportTitle });
    await expect(archived).toBeVisible();
    await expect(archived).toContainText("已归档");
  });
});
