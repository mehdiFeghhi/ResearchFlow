import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./stable-test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";

/**
 * P3-T07-1 regression — deep-link synchronization under Next.js SPA
 * navigation and browser history. These tests drive the *real* App Router via
 * `window.next.router.push` (the dev-server router handle) and Playwright's
 * `goBack`/`goForward`; `history.pushState` alone is deliberately not used.
 */
const password = "t07-spa-e2e-password";
const run = randomUUID().slice(0, 8);
const email = `t07-spa-${run}@example.com`;
let workspaceId: string;
let paperId: string;
let annA: string;
let annB: string;
const position = { boundingRect: { x1: 0, y1: 0, x2: 1, y2: 1, width: 1, height: 1 }, rects: [], pageNumber: 1 };

const urlFor = (artifactId?: string) =>
  `/papers/${paperId}?workspaceId=${workspaceId}${artifactId ? `&artifact=annotation&artifactId=${artifactId}` : ""}`;

async function push(page: Page, artifactId?: string) {
  // The dev router handle only exists after hydration; waiting avoids a push
  // being dropped before the App Router is ready.
  await expect
    .poll(() => page.evaluate(() => typeof (window as unknown as { next?: { router?: { push?: unknown } } }).next?.router?.push))
    .toBe("function");
  await page.evaluate((target) => (window as unknown as { next: { router: { push: (to: string) => void } } }).next.router.push(target), urlFor(artifactId));
  await expect(page).toHaveURL(artifactId ? new RegExp(`artifactId=${artifactId}$`) : new RegExp(`workspaceId=${workspaceId}$`));
}

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByPlaceholder("邮箱").fill(email);
  await page.getByPlaceholder("密码").fill(password);
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page).toHaveURL(/\/(today)?$/);
  await page.waitForLoadState("networkidle").catch(() => undefined);
}

const selectedText = (page: Page) => page.locator('article[data-selected="true"]').allTextContents();

test.beforeAll(async () => {
  const user = await prisma.user.create({
    data: {
      email,
      name: `T07 SPA ${run}`,
      passwordHash: await bcrypt.hash(password, 10),
      memberships: { create: { role: "owner", workspace: { create: { name: `T07 SPA ${run}` } } } }
    },
    include: { memberships: true }
  });
  workspaceId = user.memberships[0]!.workspaceId;
  const paper = await prisma.paper.create({
    data: {
      title: `T07 SPA Paper ${run}`,
      authors: ["T07 Author"],
      source: "manual",
      workspacePapers: { create: { workspaceId, importedById: user.id } }
    }
  });
  paperId = paper.id;
  await prisma.libraryResource.create({
    data: {
      workspaceId,
      paperId,
      category: "PAPER",
      title: paper.title,
      ownerId: user.id,
      ownerNameSnapshot: `T07 SPA ${run}`,
      accessScope: "WORKSPACE"
    }
  });
  annA = `t07-spa-a-${run}`;
  annB = `t07-spa-b-${run}`;
  await prisma.annotation.createMany({
    data: [
      { id: annA, workspaceId, paperId, authorId: user.id, visibility: "WORKSPACE", type: "highlight", pageNumber: 1, position, quotedText: `QUOTE-A-${run}` },
      { id: annB, workspaceId, paperId, authorId: user.id, visibility: "WORKSPACE", type: "highlight", pageNumber: 1, position, quotedText: `QUOTE-B-${run}` }
    ]
  });
});

test.afterAll(async () => {
  if (workspaceId) {
    await prisma.annotation.deleteMany({ where: { workspaceId } });
    await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
  }
  if (paperId) await prisma.paper.delete({ where: { id: paperId } }).catch(() => undefined);
  await prisma.user.deleteMany({ where: { email } });
  await prisma.$disconnect();
});

test.describe.serial("P3-T07-1 deep-link URL synchronization", () => {
  test("URL is authoritative across SPA transitions, removal and invalid ids", async ({ page }) => {
    await signIn(page);
    await page.goto(urlFor(annA));
    await page.getByRole("button", { name: "标注" }).click();
    await expect(page.locator('article[data-selected="true"]', { hasText: `QUOTE-A-${run}` })).toBeVisible();

    // A -> B -> A, all via Next's router on the same route.
    await push(page, annB);
    await expect(page.locator('article[data-selected="true"]', { hasText: `QUOTE-B-${run}` })).toBeVisible();
    expect((await selectedText(page)).join(" ")).not.toContain(`QUOTE-A-${run}`);
    await push(page, annA);
    await expect(page.locator('article[data-selected="true"]', { hasText: `QUOTE-A-${run}` })).toBeVisible();

    // Removing the deep link clears stale selection and notice.
    await push(page);
    await expect(page.locator('article[data-selected="true"]')).toHaveCount(0);
    await expect(page.getByTestId("deep-link-unavailable")).toHaveCount(0);

    // An unresolved id shows the one neutral notice without selecting anything.
    await push(page, "missing-id");
    await expect(page.getByTestId("deep-link-unavailable")).toBeVisible();
    await expect(page.getByTestId("deep-link-unavailable")).toHaveText("该内容在此工作区中已不可用。");
    await expect(page.locator('article[data-selected="true"]')).toHaveCount(0);

    // Recovering with a valid id clears the notice and selects it.
    await push(page, annB);
    await expect(page.getByTestId("deep-link-unavailable")).toHaveCount(0);
    await expect(page.locator('article[data-selected="true"]', { hasText: `QUOTE-B-${run}` })).toBeVisible();
  });

  test("browser back and forward restore the matching selection", async ({ page }) => {
    await signIn(page);
    await page.goto(urlFor(annA));
    await page.getByRole("button", { name: "标注" }).click();
    await expect(page.locator('article[data-selected="true"]', { hasText: `QUOTE-A-${run}` })).toBeVisible();

    await push(page, annB);
    await expect(page.locator('article[data-selected="true"]', { hasText: `QUOTE-B-${run}` })).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`artifactId=${annA}$`));
    await expect(page.locator('article[data-selected="true"]', { hasText: `QUOTE-A-${run}` })).toBeVisible();

    await page.goForward();
    await expect(page).toHaveURL(new RegExp(`artifactId=${annB}$`));
    await expect(page.locator('article[data-selected="true"]', { hasText: `QUOTE-B-${run}` })).toBeVisible();
  });

  test("manual selection survives no-deep-link navigation and adds no annotation fetches", async ({ page }) => {
    await signIn(page);
    await page.goto(urlFor());
    await page.getByRole("button", { name: "标注" }).click();
    await page.locator("article", { hasText: `QUOTE-A-${run}` }).click();
    await expect(page.locator('article[data-selected="true"]', { hasText: `QUOTE-A-${run}` })).toBeVisible();

    let annotationFetches = 0;
    page.on("request", (request) => {
      if (request.url().includes(`/api/papers/${paperId}/annotations`)) annotationFetches += 1;
    });
    const before = annotationFetches;
    await push(page);
    await push(page);
    expect(annotationFetches - before).toBe(0);
    await expect(page.locator('article[data-selected="true"]', { hasText: `QUOTE-A-${run}` })).toBeVisible();
  });

  test("a delayed annotation response cannot overwrite the latest URL state", async ({ page }) => {
    await signIn(page);
    let first = true;
    await page.route(`**/api/papers/${paperId}/annotations`, async (route) => {
      if (first) {
        first = false;
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
      await route.continue();
    });
    const annotationsRequest = page.waitForRequest((request) =>
      request.url().includes(`/api/papers/${paperId}/annotations`)
    );
    await page.goto(urlFor(annA));
    await annotationsRequest; // initial response is now deliberately in flight
    await push(page, annB); // navigate before that response lands
    await page.getByRole("button", { name: "标注" }).click();
    await expect(page.locator('article[data-selected="true"]', { hasText: `QUOTE-B-${run}` })).toBeVisible({ timeout: 15_000 });
    await page.unroute(`**/api/papers/${paperId}/annotations`);
  });
});
