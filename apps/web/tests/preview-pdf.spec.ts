import { readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "./stable-test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";

/**
 * A conference paper that nobody has saved yet opens as a preview, and its PDF
 * has to be readable end to end there.
 *
 * It used to be an `<iframe>` around the file, which handed the job to the
 * browser's built-in PDF plugin. On WebKit — every iOS browser — that plugin
 * renders one static page inside a frame, so a phone showed page 1 and offered
 * no way to reach page 2. The preview now runs pdf.js itself, so the assertions
 * below are about the whole document being there and a later page really
 * rasterising, not just something being visible.
 *
 * The suite only drives Chromium, which never had the bug; the narrow viewport
 * is the reported shape of the problem, and what the specs can pin is that the
 * preview no longer depends on a plugin at all.
 */
const fixture = readFileSync(join(__dirname, "fixtures", "multipage-paper.pdf"));

const FIXTURE_PAGES = 6;
const password = "preview-pdf-e2e-password";
const RENDER_TIMEOUT_MS = 30_000;

let workspaceId: string;
let userId: string;
let paperId: string;
let unreachableSnapshotPaperId: string;
let blockedProxyPaperId: string;
let email: string;
let venue: string;

/**
 * The PDF fixture is served to the browser through an explicit test-only
 * transport interception of the authenticated same-origin PDF routes. The
 * production proxy/gate still runs for the separate rejection test below; this
 * keeps the reader/zoom specs focused on PDF.js rendering without weakening
 * the outbound HTTP policy for real deployments.
 */
async function serveFixtureToReader(page: Page): Promise<void> {
  await page.route(/\/api\/papers\/[^/]+\/(?:proxy-pdf|file)$/, (route) =>
    route.fulfill({
      status: 200,
      headers: { "Content-Type": "application/pdf", "Cache-Control": "no-store" },
      body: fixture
    })
  );
}

test.beforeAll(async () => {
  const pdfUrl = "https://pdf-fixture.invalid/multipage-paper.pdf";
  const run = randomUUID().slice(0, 8);
  email = `preview-pdf-e2e-${run}@example.com`;
  venue = `PREVIEWPDF${run}`.toUpperCase();

  const user = await prisma.user.create({
    data: {
      email,
      name: `Preview PDF E2E ${run}`,
      passwordHash: await bcrypt.hash(password, 10),
      memberships: {
        create: { role: "owner", workspace: { create: { name: `Preview PDF E2E ${run}` } } }
      }
    },
    include: { memberships: true }
  });
  userId = user.id;
  workspaceId = user.memberships[0]!.workspaceId;

  // A conference entry, deliberately not saved into the workspace: that is what
  // makes the paper page render as a preview.
  const paper = await prisma.paper.create({
    data: {
      title: `Preview PDF Fixture ${run}`,
      authors: ["Preview Author"],
      source: "conference",
      sourceId: `${venue.toLowerCase()}-2025-${run}`,
      pdfUrl,
      conferenceEntries: { create: { venue, year: 2025 } }
    }
  });
  paperId = paper.id;

  const unreachable = await prisma.paper.create({
    data: {
      title: `Unreachable Snapshot Fixture ${run}`,
      authors: ["Preview Author"],
      source: "conference",
      sourceId: `${venue.toLowerCase()}-2025-${run}-snapshot`,
      pdfUrl,
      blobUrl: new URL("/blob/snapshot.pdf", pdfUrl).toString(),
      conferenceEntries: { create: { venue, year: 2025 } }
    }
  });
  unreachableSnapshotPaperId = unreachable.id;

  const blocked = await prisma.paper.create({
    data: {
      title: `Blocked Local PDF Fixture ${run}`,
      authors: ["Preview Author"],
      source: "conference",
      sourceId: `${venue.toLowerCase()}-2025-${run}-blocked`,
      pdfUrl: "http://127.0.0.1:9/private.pdf",
      conferenceEntries: { create: { venue, year: 2025 } }
    }
  });
  blockedProxyPaperId = blocked.id;
});

test.afterAll(async () => {
  for (const id of [paperId, unreachableSnapshotPaperId, blockedProxyPaperId]) {
    if (id) await prisma.paper.delete({ where: { id } }).catch(() => undefined);
  }
  if (workspaceId) await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
  if (userId) await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
  await prisma.$disconnect();
});

async function signIn(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByPlaceholder("邮箱").fill(email);
  await page.getByPlaceholder("密码").fill(password);
  await page.getByRole("button", { name: "登录" }).click();
  await expect(page).toHaveURL(/\/(today)?$/);
  await page.waitForLoadState("networkidle").catch(() => undefined);
}

/** The element the reader scrolls; `.pdfViewer` is the page stack inside it. */
function scrollContainer(page: Page): Locator {
  return page.locator(".pdfViewer").locator("..");
}

/** A page counts as rendered once pdf.js has put a canvas of real size in it. */
function renderedCanvas(page: Page, pageNumber: number): Locator {
  return page.locator(`.pdfViewer .page[data-page-number="${pageNumber}"] canvas`);
}

test("a preview renders the whole PDF, not just its first page", async ({ page }) => {
  // The width the problem was reported at.
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await serveFixtureToReader(page);
  await page.goto(`/papers/${paperId}`);

  // Unsaved, so this is the read-only preview and not the annotating workspace.
  await expect(page.getByText("预览模式", { exact: false })).toBeVisible();
  // No plugin in the loop any more — that dependency was the bug.
  await expect(page.locator("iframe")).toHaveCount(0);

  await expect(renderedCanvas(page, 1)).toBeVisible({ timeout: RENDER_TIMEOUT_MS });
  // Every page is laid out, so the document can be scrolled through.
  await expect(page.locator(".pdfViewer .page")).toHaveCount(FIXTURE_PAGES);

  // And a page well past the fold actually rasterises once scrolled to, which
  // is the part an iframed plugin could not do.
  await scrollContainer(page).evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await expect(renderedCanvas(page, FIXTURE_PAGES)).toBeVisible({ timeout: RENDER_TIMEOUT_MS });
});

test("a preview zooms the PDF on its own, and fits back to the page width", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await serveFixtureToReader(page);
  await page.goto(`/papers/${paperId}`);

  const firstPage = page.locator('.pdfViewer .page[data-page-number="1"]');
  await expect(renderedCanvas(page, 1)).toBeVisible({ timeout: RENDER_TIMEOUT_MS });
  const fitted = (await firstPage.boundingBox())!.width;

  await page.getByRole("button", { name: "放大" }).click();
  await expect.poll(async () => (await firstPage.boundingBox())!.width).toBeGreaterThan(fitted + 1);

  await page.getByRole("button", { name: "适应页宽" }).click();
  await expect
    .poll(async () => Math.abs((await firstPage.boundingBox())!.width - fitted))
    .toBeLessThan(2);
});

test("a snapshot that cannot be fetched gives way to the live copy", async ({ page }) => {
  await signIn(page);
  await serveFixtureToReader(page);
  await page.goto(`/papers/${unreachableSnapshotPaperId}`);

  await expect(renderedCanvas(page, 1)).toBeVisible({ timeout: RENDER_TIMEOUT_MS });
});

test("the production PDF proxy still rejects an insecure local destination", async ({ page }) => {
  await signIn(page);
  const response = await page.request.get(`/api/papers/${blockedProxyPaperId}/proxy-pdf`);
  expect(response.status()).toBe(502);
  expect(await response.text()).not.toContain("private.pdf");
});
