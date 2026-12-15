import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";

const fixture = readFileSync(join(__dirname, "fixtures", "multipage-paper.pdf"));
const password = "pdf-reader-completion-password";
const email = `pdf-reader-completion-${randomUUID().slice(0, 8)}@example.com`;

let userId = "";
let workspaceId = "";
let paperId = "";

async function serveFixtureToReader(page: Page): Promise<void> {
  await page.route(/\/api\/papers\/[^/]+\/(?:proxy-pdf|file)$/, (route) =>
    route.fulfill({
      status: 200,
      headers: { "Content-Type": "application/pdf", "Cache-Control": "no-store" },
      body: fixture
    })
  );
}

async function signIn(page: Page): Promise<void> {
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  await page.getByPlaceholder(/email/i).fill(email);
  await page.getByPlaceholder(/password/i).fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });
  await page.waitForLoadState("networkidle").catch(() => undefined);
}

test.use({ locale: "en-US" });
test.setTimeout(120_000);

test.beforeAll(async () => {
  const run = randomUUID().slice(0, 8);
  const user = await prisma.user.create({
    data: {
      email,
      name: `PDF Reader Completion ${run}`,
      passwordHash: await bcrypt.hash(password, 10),
      memberships: { create: { role: "owner", workspace: { create: { name: `PDF Reader Completion ${run}` } } } }
    },
    include: { memberships: true }
  });
  userId = user.id;
  workspaceId = user.memberships[0]!.workspaceId;
  const paper = await prisma.paper.create({
    data: {
      title: `PDF Reader Completion ${run}`,
      authors: ["Reader QA"],
      source: "manual",
      pdfUrl: "https://pdf-fixture.invalid/multipage-paper.pdf",
      workspacePapers: { create: { workspaceId, importedById: userId } }
    }
  });
  paperId = paper.id;
  await prisma.libraryResource.create({
    data: {
      workspaceId,
      paperId,
      category: "PAPER",
      title: paper.title,
      ownerId: userId,
      ownerNameSnapshot: "Reader QA",
      accessScope: "WORKSPACE",
      state: "ACTIVE"
    }
  });
});

test.afterAll(async () => {
  if (paperId) await prisma.paper.delete({ where: { id: paperId } }).catch(() => undefined);
  if (workspaceId) await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
  if (userId) await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
  await prisma.$disconnect();
});

test("annotating reader supports search, thumbnails, page jump, fit page, download and position persistence", async ({ page }) => {
  await signIn(page);
  await serveFixtureToReader(page);
  await page.goto(`/papers/${paperId}`, { waitUntil: "domcontentloaded" });
  await expect(page.locator(".pdfViewer .page[data-page-number='1'] canvas")).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole("button", { name: "Select an area" })).toBeVisible();
  const download = page.getByRole("link", { name: "Download PDF" });
  await expect(download).toHaveAttribute("href", `/api/papers/${paperId}/proxy-pdf`);

  // In-document search with result count and jump to the matched page.
  await page.getByTestId("pdf-search-toggle").click();
  await page.getByTestId("pdf-annotator-search-input").fill("P3X");
  await page.getByTestId("pdf-annotator-search-run").click();
  await expect(page.getByTestId("pdf-annotator-search-count")).toContainText("1 of 1", { timeout: 30_000 });
  await expect(page.getByTestId("pdf-annotator-page")).toHaveValue("3");
  await page.getByTestId("pdf-annotator-search-input").fill("P4X");
  await page.getByTestId("pdf-annotator-search-run").click();
  await expect(page.getByTestId("pdf-annotator-search-count")).toContainText("1 of 1", { timeout: 30_000 });
  await expect(page.getByTestId("pdf-annotator-page")).toHaveValue("4");

  // Thumbnails panel lists pages, renders thumbnails, and navigates.
  await page.getByTestId("pdf-thumbnails-toggle").click();
  await expect(page.getByTestId("pdf-thumbnails")).toBeVisible();
  await expect(page.getByTestId("pdf-thumbnail-2")).toBeVisible();
  await expect(page.locator('[data-testid="pdf-thumbnail-2"] img')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("pdf-thumbnail-2").click();
  await expect(page.getByTestId("pdf-annotator-page")).toHaveValue("2");
  await page.getByTestId("pdf-thumbnails-toggle").click();
  await expect(page.getByTestId("pdf-thumbnails")).toHaveCount(0);

  // Manual page jump.
  await page.getByTestId("pdf-annotator-page").fill("5");
  await page.getByTestId("pdf-annotator-page").press("Enter");
  await expect(page.getByTestId("pdf-annotator-page")).toHaveValue("5");

  // Fit page control.
  await page.getByRole("button", { name: "Fit page", exact: true }).click();
  await expect
    .poll(async () => {
      return page.evaluate(() => {
        const first = document.querySelector<HTMLElement>('.pdfViewer .page[data-page-number="1"]');
        const container = document.querySelector<HTMLElement>(".pdfViewer")?.parentElement;
        if (!first || !container) return false;
        const pageBox = first.getBoundingClientRect();
        const containerBox = container.getBoundingClientRect();
        return pageBox.width <= containerBox.width + 2 && pageBox.height <= containerBox.height + 4;
      });
    }, { timeout: 15_000 })
    .toBe(true);

  // Reading position persists across refresh for this browser.
  await expect(page.getByTestId("pdf-annotator-page")).toHaveValue("5");
  await page.waitForTimeout(500);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator(".pdfViewer .page[data-page-number='1'] canvas")).toBeVisible({ timeout: 45_000 });
  await expect(page.getByTestId("pdf-annotator-page")).toHaveValue("5", { timeout: 15_000 });
});
