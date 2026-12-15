import { createServer, type Server } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./stable-test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";

/**
 * P3-T07 — contribution UI, author-only share and deep links.
 *
 * The suite is pinned to Chinese (`playwright.config.ts`). PERSONAL annotations
 * are seeded directly: there is deliberately no production path that creates
 * PERSONAL content (new annotations default to WORKSPACE under D-02b).
 */
const fixture = readFileSync(join(__dirname, "fixtures", "sample-paper.pdf"));
const password = "t07-e2e-password";
const run = randomUUID().slice(0, 8);
const ownerEmail = `t07-owner-${run}@example.com`;
const memberEmail = `t07-member-${run}@example.com`;

let pdfServer: Server;
let pdfUrl: string;
let workspaceId: string;
let ownerId: string;
let memberId: string;
let paperId: string;
let bulkPaperId: string;
let topicId: string;
let personalQuoteId: string;
let memberPersonalId: string;
let ownerSecretId: string;
let workspaceQuoteId: string;
let rootCommentId: string;
let hiddenThreadCommentId: string;

const position = { boundingRect: { x1: 0, y1: 0, x2: 1, y2: 1, width: 1, height: 1 }, rects: [], pageNumber: 1 };

function startPdfServer(): Promise<string> {
  return new Promise((resolve) => {
    pdfServer = createServer((_request, response) => {
      response.writeHead(200, { "Content-Type": "application/pdf", "Content-Length": fixture.length });
      response.end(fixture);
    });
    pdfServer.listen(0, "127.0.0.1", () => {
      const address = pdfServer.address();
      const port = typeof address === "object" && address ? address.port : 0;
      resolve(`http://127.0.0.1:${port}/sample-paper.pdf`);
    });
  });
}

test.beforeAll(async () => {
  pdfUrl = await startPdfServer();
  const hash = await bcrypt.hash(password, 10);
  const owner = await prisma.user.create({
    data: {
      email: ownerEmail,
      name: `T07 Owner ${run}`,
      passwordHash: hash,
      memberships: { create: { role: "owner", workspace: { create: { name: `T07 ${run}` } } } }
    },
    include: { memberships: true }
  });
  ownerId = owner.id;
  workspaceId = owner.memberships[0]!.workspaceId;
  const member = await prisma.user.create({
    data: { email: memberEmail, name: `T07 Member ${run}`, passwordHash: hash }
  });
  memberId = member.id;
  await prisma.workspaceMembership.create({ data: { workspaceId, userId: memberId, role: "member" } });

  const paper = await prisma.paper.create({
    data: {
      title: `T07 Contribution Paper ${run}`,
      authors: ["T07 Author"],
      source: "manual",
      pdfUrl,
      workspacePapers: { create: { workspaceId, importedById: ownerId } }
    }
  });
  paperId = paper.id;

  const bulkPaper = await prisma.paper.create({
    data: {
      title: `T07 Pagination Paper ${run}`,
      authors: ["T07 Author"],
      source: "manual",
      pdfUrl,
      workspacePapers: { create: { workspaceId, importedById: ownerId } }
    }
  });
  bulkPaperId = bulkPaper.id;
  await prisma.libraryResource.createMany({
    data: [
      {
        workspaceId,
        paperId,
        category: "PAPER",
        title: paper.title,
        ownerId,
        ownerNameSnapshot: `T07 Owner ${run}`,
        accessScope: "WORKSPACE"
      },
      {
        workspaceId,
        paperId: bulkPaperId,
        category: "PAPER",
        title: bulkPaper.title,
        ownerId,
        ownerNameSnapshot: `T07 Owner ${run}`,
        accessScope: "WORKSPACE"
      }
    ]
  });

  const topic = await prisma.topic.create({
    data: { workspaceId, name: `T07 Topic ${run}`, slug: `t07-topic-${run}`, depth: 0 }
  });
  topicId = topic.id;
  await prisma.workspacePaperTopic.create({ data: { workspaceId, paperId, topicId } });
  await prisma.workspacePaperTopic.create({ data: { workspaceId, paperId: bulkPaperId, topicId } });

  personalQuoteId = `t07-personal-${run}`;
  await prisma.annotation.create({
    data: {
      id: personalQuoteId,
      workspaceId,
      paperId,
      authorId: ownerId,
      visibility: "PERSONAL",
      type: "highlight",
      pageNumber: 1,
      position,
      quotedText: `SECRET-PERSONAL-${run}`,
      createdAt: new Date("2025-01-01T12:00:00.000Z")
    }
  });
  // Stays PERSONAL for the whole suite: from the member's perspective this is
  // an inaccessible artifact, so its deep link must reveal nothing.
  ownerSecretId = `t07-owner-secret-${run}`;
  await prisma.annotation.create({
    data: {
      id: ownerSecretId,
      workspaceId,
      paperId,
      authorId: ownerId,
      visibility: "PERSONAL",
      type: "highlight",
      pageNumber: 1,
      position,
      quotedText: `OWNER-SECRET-${run}`,
      createdAt: new Date("2025-01-04T12:00:00.000Z")
    }
  });
  memberPersonalId = `t07-member-personal-${run}`;
  await prisma.annotation.create({
    data: {
      id: memberPersonalId,
      workspaceId,
      paperId,
      authorId: memberId,
      visibility: "PERSONAL",
      type: "highlight",
      pageNumber: 1,
      position,
      quotedText: `MEMBER-SECRET-${run}`,
      createdAt: new Date("2025-01-02T12:00:00.000Z")
    }
  });
  workspaceQuoteId = `t07-workspace-${run}`;
  await prisma.annotation.create({
    data: {
      id: workspaceQuoteId,
      workspaceId,
      paperId,
      authorId: memberId,
      visibility: "WORKSPACE",
      type: "highlight",
      pageNumber: 1,
      position,
      quotedText: `PUBLIC-QUOTE-${run}`,
      createdAt: new Date("2025-01-03T12:00:00.000Z")
    }
  });

  rootCommentId = `t07-root-comment-${run}`;
  await prisma.comment.create({
    data: {
      id: rootCommentId,
      workspaceId,
      paperId,
      authorId: memberId,
      body: `PAPER-LEVEL-COMMENT-${run}`,
      createdAt: new Date("2025-02-01T12:00:00.000Z")
    }
  });
  // Four replies on a WORKSPACE annotation: the sidebar collapses after two, so
  // a deep link to the last one must expand the thread before focusing it.
  for (let index = 0; index < 4; index += 1) {
    await prisma.comment.create({
      data: {
        id: `t07-thread-${run}-${index}`,
        workspaceId,
        paperId,
        annotationId: workspaceQuoteId,
        authorId: index % 2 === 0 ? ownerId : memberId,
        body: `THREAD-REPLY-${run}-${index}`,
        createdAt: new Date(Date.UTC(2025, 2, 1, 12, 0, index))
      }
    });
    if (index === 3) hiddenThreadCommentId = `t07-thread-${run}-${index}`;
  }
  // A personal thread the owner may read but the member may not.
  await prisma.comment.create({
    data: {
      id: `t07-private-thread-${run}`,
      workspaceId,
      paperId,
      annotationId: personalQuoteId,
      authorId: ownerId,
      body: `PRIVATE-THREAD-${run}`,
      createdAt: new Date("2025-03-01T12:00:00.000Z")
    }
  });

  await prisma.annotation.createMany({
    data: Array.from({ length: 60 }, (_, index) => ({
      id: `t07-bulk-${run}-${index}`,
      workspaceId,
      paperId: bulkPaperId,
      authorId: ownerId,
      visibility: "WORKSPACE" as const,
      type: "highlight" as const,
      pageNumber: 1,
      position,
      quotedText: `BULK-${run}-${index}`,
      createdAt: new Date(Date.UTC(2024, 0, 1, 0, 0, index))
    }))
  });
});

test.afterAll(async () => {
  if (workspaceId) {
    await prisma.comment.deleteMany({ where: { workspaceId } });
    await prisma.annotation.deleteMany({ where: { workspaceId } });
    await prisma.workspacePaperTopic.deleteMany({ where: { workspaceId } });
    await prisma.topic.deleteMany({ where: { workspaceId } });
    await prisma.workspacePaper.deleteMany({ where: { workspaceId } });
    await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
  }
  for (const id of [paperId, bulkPaperId]) {
    if (id) await prisma.paper.delete({ where: { id } }).catch(() => undefined);
  }
  await prisma.user.deleteMany({ where: { id: { in: [ownerId, memberId] } } });
  await prisma.$disconnect();
  await new Promise<void>((resolve) => pdfServer.close(() => resolve()));
});

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("/login");
  await page.getByPlaceholder("邮箱").fill(email);
  await page.getByPlaceholder("密码").fill(password);
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page).toHaveURL(/\/(today)?$/);
  await page.waitForLoadState("networkidle").catch(() => undefined);
}

test.describe.serial("P3-T07 contribution UI", () => {
  test("personal content stays hidden and the author-only share control publishes it", async ({ page }) => {
    // Non-author: neither the annotation nor its private thread is visible.
    await signIn(page, memberEmail);
    await page.goto(`/papers/${paperId}`);
    await page.getByRole("button", { name: "标注" }).click();
    await expect(page.getByText(`SECRET-PERSONAL-${run}`)).toHaveCount(0);
    await expect(page.getByText(`PRIVATE-THREAD-${run}`)).toHaveCount(0);

    // Author: a personal badge and an actionable control; another member's
    // personal annotation shows a badge but no shared control.
    await signIn(page, ownerEmail);
    await page.goto(`/papers/${paperId}`);
    await page.getByRole("button", { name: "标注" }).click();
    const personalCard = page.locator("article", { hasText: `SECRET-PERSONAL-${run}` });
    await expect(personalCard.getByTestId("visibility-badge").first()).toHaveAttribute("data-visibility", "PERSONAL");
    await expect(personalCard.getByRole("button", { name: "分享到团队" })).toBeVisible();
    const memberCard = page.locator("article", { hasText: `MEMBER-SECRET-${run}` });
    await expect(memberCard.getByRole("button", { name: "分享到团队" })).toHaveCount(0);

    await personalCard.getByRole("button", { name: "分享到团队" }).click();
    await expect(personalCard.getByTestId("visibility-badge").first()).toHaveAttribute("data-visibility", "WORKSPACE");
    const stored = await prisma.annotation.findUnique({ where: { id: personalQuoteId } });
    expect(stored?.visibility).toBe("WORKSPACE");
    expect(stored?.sharedAt).not.toBeNull();

    // After sharing, the teammate can see both the annotation and its thread.
    await signIn(page, memberEmail);
    await page.goto(`/papers/${paperId}`);
    await page.getByRole("button", { name: "标注" }).click();
    await expect(page.getByText(`SECRET-PERSONAL-${run}`)).toBeVisible();
    await expect(page.getByText(`PRIVATE-THREAD-${run}`)).toBeVisible();
  });

  test("contribution list renders both types with badges, links and combined filters", async ({ page }) => {
    await signIn(page, memberEmail);
    await page.goto("/contributions");
    await expect(page.getByRole("heading", { name: "贡献记录" })).toBeVisible();
    await expect(page.getByTestId("contribution-item").first()).toBeVisible();

    const annotationLinks = await page.locator('[data-artifact-type="annotation"]').count();
    const commentLinks = await page.locator('[data-artifact-type="comment"]').count();
    expect(annotationLinks).toBeGreaterThan(0);
    expect(commentLinks).toBeGreaterThan(0);
    const href = await page.getByTestId("contribution-deep-link").first().getAttribute("href");
    expect(href).toContain("artifact=");
    expect(href).toContain("artifactId=");

    // Contributor options are derived from visible results — a name, never an email.
    const contributor = page.getByLabel("贡献者筛选");
    await expect(contributor.locator("option", { hasText: `T07 Member ${run}` })).toHaveCount(1);
    expect((await contributor.locator("option").allTextContents()).join(" ")).not.toContain("@example.com");
    await contributor.selectOption({ label: `T07 Member ${run}` });
    await expect(page.getByTestId("contribution-item").first()).toBeVisible();
    const memberItems = page.getByTestId("contribution-item");
    const memberItemCount = await memberItems.count();
    expect(memberItemCount).toBeGreaterThan(0);
    for (let index = 0; index < memberItemCount; index += 1) {
      await expect(memberItems.nth(index)).toContainText(`T07 Member ${run}`);
    }
    await contributor.selectOption("");
    await expect(page.getByTestId("contribution-item").first()).toBeVisible();

    // Each filter independently, then two combined.
    await page.getByLabel("类型筛选").selectOption("comment");
    await expect(page.getByTestId("contribution-item").first()).toBeVisible();
    expect(await page.locator('[data-artifact-type="annotation"]').count()).toBe(0);
    expect(await page.locator('[data-artifact-type="comment"]').count()).toBeGreaterThan(0);

    await page.getByLabel("类型筛选").selectOption("");
    await expect(page.getByTestId("contribution-item").first()).toBeVisible();
    await page.getByLabel("论文筛选").selectOption(paperId);
    await expect(page.getByTestId("contribution-item").first()).toBeVisible();
    const onPaper = await page.getByTestId("contribution-deep-link").all();
    expect(onPaper.length).toBeGreaterThan(0);
    for (const link of onPaper) {
      expect(await link.getAttribute("href")).toContain(`/papers/${paperId}?`);
    }

    await page.getByLabel("主题筛选").selectOption(topicId);
    await expect(page.getByTestId("contribution-item").first()).toBeVisible();
  });

  test("cursor pagination preserves filters and never duplicates rows", async ({ page }) => {
    await signIn(page, memberEmail);
    await page.goto("/contributions");
    await page.getByLabel("论文筛选").selectOption(bulkPaperId);
    await expect(page.getByTestId("contribution-item")).toHaveCount(50, { timeout: 20_000 });
    const loadMore = page.getByTestId("contribution-load-more");
    await expect(loadMore).toBeVisible();
    await loadMore.click();
    await expect(page.getByTestId("contribution-item")).toHaveCount(60);
    const hrefs = await page.getByTestId("contribution-deep-link").evaluateAll((links) =>
      links.map((link) => link.getAttribute("href"))
    );
    expect(new Set(hrefs).size).toBe(60);
    // Filter state survived pagination.
    for (const href of hrefs) expect(href).toContain(`/papers/${bulkPaperId}?`);
  });

  test("deep links select annotations and focus comments, including collapsed threads", async ({ page }) => {
    await signIn(page, memberEmail);

    await page.goto(
      `/papers/${paperId}?workspaceId=${workspaceId}&artifact=annotation&artifactId=${workspaceQuoteId}`
    );
    await page.getByRole("button", { name: "标注" }).click();
    await expect(page.locator('article[data-selected="true"]', { hasText: `PUBLIC-QUOTE-${run}` })).toBeVisible();

    await page.goto(
      `/papers/${paperId}?workspaceId=${workspaceId}&artifact=comment&artifactId=${rootCommentId}`
    );
    await expect(page.getByText(`PAPER-LEVEL-COMMENT-${run}`)).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.getAttribute("data-comment-id")))
      .toBe(rootCommentId);

    await page.goto(
      `/papers/${paperId}?workspaceId=${workspaceId}&artifact=comment&artifactId=${hiddenThreadCommentId}`
    );
    await page.getByRole("button", { name: "标注" }).click();
    await expect(page.getByText(`THREAD-REPLY-${run}-3`)).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.getAttribute("data-comment-id")))
      .toBe(hiddenThreadCommentId);
  });

  test("missing, hidden and cross-workspace deep links show one neutral notice", async ({ page }) => {
    await signIn(page, memberEmail);
    for (const query of [
      `workspaceId=${workspaceId}&artifact=annotation&artifactId=deleted-artifact`,
      `workspaceId=${workspaceId}&artifact=annotation&artifactId=${ownerSecretId}`,
      `workspaceId=another-workspace&artifact=annotation&artifactId=${workspaceQuoteId}`,
      `workspaceId=${workspaceId}&artifact=reply&artifactId=whatever`
    ]) {
      await page.goto(`/papers/${paperId}?${query}`);
      // The last two are ignored entirely; the first two are unresolved targets.
      const notice = page.getByTestId("deep-link-unavailable");
      if (query.includes("deleted-artifact") || query.includes(ownerSecretId)) {
        await expect(notice).toBeVisible();
        await expect(notice).toHaveText("该内容在此工作区中已不可用。");
      } else {
        await expect(notice).toHaveCount(0);
      }
    }
  });

  test("loading, empty and error states are rendered and retry recovers", async ({ page }) => {
    await signIn(page, memberEmail);
    await page.goto("/contributions");

    await page.route("**/api/w/**/contributions**", (route) =>
      route.fulfill({ status: 500, contentType: "application/json", body: "{}" })
    );
    await page.reload();
    await expect(page.getByTestId("contribution-error")).toBeVisible();
    await expect(page.getByText("无法加载贡献记录。")).toBeVisible();
    await page.unroute("**/api/w/**/contributions**");
    await page.getByTestId("contribution-retry").click();
    await expect(page.getByTestId("contribution-item").first()).toBeVisible();

    await page.route("**/api/w/**/contributions**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [], nextCursor: null, limit: 50 })
      })
    );
    await page.getByLabel("类型筛选").selectOption("annotation");
    await expect(page.getByTestId("contribution-empty")).toBeVisible();
    await page.unroute("**/api/w/**/contributions**");
  });
});
