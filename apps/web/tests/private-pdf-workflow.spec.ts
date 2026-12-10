import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import {
  createS3Client,
  deletePdfObject,
  headPdfObject
} from "@paper-viewer/storage/pdf-storage";

/**
 * M7 — real private-PDF browser acceptance.
 *
 * Unlike the M6 suite, this test uploads the actual fixture bytes through the
 * application, waits for the real extraction/chunking worker, then proves that
 * pdf.js rendered those bytes and that a citation lands on the cited page.
 *
 * Requirements:
 *   - a disposable PostgreSQL database (DATABASE_URL)
 *   - a running S3-compatible store (S3_ENDPOINT / S3_ACCESS_KEY_ID / ...)
 *   - the background task worker
 *
 * No request is mocked and no PDF response is intercepted.
 */
test.use({ locale: "en-US" });
test.describe.configure({ mode: "serial" });

const prisma = new PrismaClient();
const run = randomUUID().slice(0, 8);
const password = "m7-private-pdf-password";
const email = `m7-pdf-${run}@example.com`;
const outsiderEmail = `m7-pdf-outsider-${run}@example.com`;
const fixture = readFileSync(join(__dirname, "fixtures", "sample-paper.pdf"));
const fixtureSha = createHash("sha256").update(fixture).digest("hex");

let userId: string;
let workspaceId: string;
let outsiderUserId: string;
let outsiderWorkspaceId: string;
let paperId = "";
let objectKey = "";

const s3Config = {
  endpoint: process.env.S3_ENDPOINT ?? "",
  region: process.env.S3_REGION ?? "us-east-1",
  accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "",
  secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "",
  bucket: process.env.S3_BUCKET ?? "paper-pdfs",
  forcePathStyle: true
};

test.beforeAll(async () => {
  const hash = await bcrypt.hash(password, 10);
  const owner = await prisma.user.create({
    data: {
      email,
      name: `M7 PDF ${run}`,
      passwordHash: hash,
      memberships: {
        create: { role: "owner", workspace: { create: { name: `M7 PDF ${run}` } } }
      }
    },
    include: { memberships: true }
  });
  userId = owner.id;
  workspaceId = owner.memberships[0]!.workspaceId;

  const outsider = await prisma.user.create({
    data: {
      email: outsiderEmail,
      name: `M7 PDF outsider ${run}`,
      passwordHash: hash,
      memberships: {
        create: { role: "owner", workspace: { create: { name: `M7 PDF outsider ${run}` } } }
      }
    },
    include: { memberships: true }
  });
  outsiderUserId = outsider.id;
  outsiderWorkspaceId = outsider.memberships[0]!.workspaceId;
});

test.afterAll(async () => {
  if (objectKey && s3Config.endpoint) {
    await deletePdfObject({
      client: createS3Client(s3Config),
      bucket: s3Config.bucket,
      key: objectKey
    }).catch(() => undefined);
  }
  if (paperId) {
    await prisma.paper.delete({ where: { id: paperId } }).catch(() => undefined);
  }
  for (const id of [workspaceId, outsiderWorkspaceId]) {
    if (id) await prisma.workspace.delete({ where: { id } }).catch(() => undefined);
  }
  for (const id of [userId, outsiderUserId]) {
    if (id) await prisma.user.delete({ where: { id } }).catch(() => undefined);
  }
  await prisma.$disconnect();
});

async function signIn(page: Page, address: string): Promise<void> {
  await page.goto("/login");
  await page.getByPlaceholder("Email").fill(address);
  await page.getByPlaceholder("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

async function waitForReady(request: APIRequestContext): Promise<void> {
  const deadline = Date.now() + 120_000;
  let last: unknown = null;
  while (Date.now() < deadline) {
    const response = await request.get(`/api/w/${workspaceId}/papers/${paperId}/processing`);
    if (response.ok()) {
      last = await response.json();
      if ((last as { state?: string }).state === "READY") return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`Processing did not become READY: ${JSON.stringify(last)}`);
}

async function waitForPdf(page: Page): Promise<void> {
  await expect(page.locator(".pdfViewer .page canvas").first()).toBeVisible({
    timeout: 45_000
  });
}

/**
 * The cited page must actually be at the top of the scroll container, not just
 * present somewhere in the DOM. This is what a URL-only assertion misses.
 */
async function citationPosition(page: Page): Promise<{
  scrollTop: number;
  page2Offset: number;
  page1Bottom: number;
  containerTop: number;
} | null> {
  return page.evaluate(() => {
    const page1 = document.querySelector<HTMLElement>('.page[data-page-number="1"]');
    const page2 = document.querySelector<HTMLElement>('.page[data-page-number="2"]');
    const container = document.querySelector<HTMLElement>(".pdfViewer")?.parentElement;
    if (!page1 || !page2 || !container) return null;
    const c = container.getBoundingClientRect();
    const p1 = page1.getBoundingClientRect();
    const p2 = page2.getBoundingClientRect();
    return {
      scrollTop: container.scrollTop,
      page2Offset: Math.round(p2.top - c.top),
      page1Bottom: Math.round(p1.bottom - c.top),
      containerTop: Math.round(c.top)
    };
  });
}

async function expectCitedPage(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      const position = await citationPosition(page);
      return position ? position.scrollTop > 0 && Math.abs(position.page2Offset) < 250 : false;
    }, { timeout: 20_000 })
    .toBe(true);
  const position = await citationPosition(page);
  expect(position).not.toBeNull();
  // Page 1 must be scrolled out of the reading area, proving the viewer moved.
  expect(position!.page1Bottom).toBeLessThanOrEqual(150);
}

test("uploads a real PDF, renders it, and navigates a citation to page 2", async ({ page }) => {
  test.skip(!s3Config.endpoint, "requires a running S3-compatible endpoint");
  await signIn(page, email);

  // 1. Upload through the real ingestion route.
  const upload = await page.request.post("/api/papers", {
    multipart: {
      pdf: {
        name: "m7-sample-paper.pdf",
        mimeType: "application/pdf",
        buffer: fixture
      }
    }
  });
  expect(upload.status()).toBe(200);
  const uploaded = (await upload.json()) as { ok: boolean; paperId: string };
  expect(uploaded.ok).toBe(true);
  paperId = uploaded.paperId;

  // 2. Canonical linkage + real object persistence.
  const file = await prisma.paperFile.findFirst({
    where: { ownerWorkspaceId: workspaceId, paperId },
    select: { objectKey: true, sha256: true, byteLength: true }
  });
  expect(file).not.toBeNull();
  expect(file!.sha256).toBe(fixtureSha);
  expect(file!.byteLength).toBe(fixture.byteLength);
  objectKey = file!.objectKey;

  const head = await headPdfObject({
    client: createS3Client(s3Config),
    bucket: s3Config.bucket,
    key: objectKey
  });
  expect(head.ContentLength).toBe(fixture.byteLength);

  // 3. Wait for the real extraction/chunking worker.
  await waitForReady(page.request);
  const document = await prisma.document.findUnique({
    where: { workspaceId_paperId: { workspaceId, paperId } },
    select: { id: true }
  });
  const version = await prisma.documentVersion.findFirst({
    where: { workspaceId, documentId: document!.id },
    orderBy: { version: "desc" },
    select: { id: true, status: true, pageCount: true }
  });
  expect(version?.status).toBe("READY");
  expect(version?.pageCount).toBe(2);
  const chunks = await prisma.documentChunk.findMany({
    where: { workspaceId, documentVersionId: version!.id },
    select: { pageNumber: true, text: true }
  });
  expect(chunks.length).toBeGreaterThan(0);
  expect(chunks.some((chunk) => chunk.pageNumber === 2 && chunk.text.includes("second page proves"))).toBe(true);

  // 4. Full delivery equals the uploaded bytes; a range returns exactly 100 bytes.
  const full = await page.request.get(`/api/papers/${paperId}/file`);
  expect(full.status()).toBe(200);
  expect(full.headers()["content-type"]).toContain("application/pdf");
  expect(full.headers()["accept-ranges"]).toBe("bytes");
  const fullBytes = await full.body();
  expect(createHash("sha256").update(fullBytes).digest("hex")).toBe(fixtureSha);

  const ranged = await page.request.get(`/api/papers/${paperId}/file`, {
    headers: { Range: "bytes=0-99" }
  });
  expect(ranged.status()).toBe(206);
  expect(ranged.headers()["content-range"]).toBe(`bytes 0-99/${fixture.byteLength}`);
  const rangedBytes = await ranged.body();
  expect(rangedBytes.byteLength).toBe(100);
  expect(rangedBytes).toEqual(fixture.subarray(0, 100));

  // 5. The browser viewer renders real bytes and both pages.
  await page.goto(`/papers/${paperId}`);
  await waitForPdf(page);
  await expect(page.locator(".pdfViewer .page")).toHaveCount(2);
  await expect(
    page.locator(".textLayer span").filter({ hasText: "Annotation fixture page two" }).first()
  ).toBeVisible({ timeout: 30_000 });

  // Page navigation inside the viewer.
  await page.locator('.page[data-page-number="2"]').scrollIntoViewIfNeeded();
  await expect(page.locator('.page[data-page-number="2"]')).toBeVisible();

  // 6. Citation navigation: search finds the page-2 chunk, opens it, and the
  // viewer scrolls to page 2.
  await page.goto("/search");
  await page.getByLabel("Query").fill("second page proves");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByTestId("search-results")).toBeVisible();
  const result = page.getByTestId("search-result").first();
  await expect(result.getByTestId("result-page")).toContainText("2");
  await result.getByTestId("result-open-source").click();

  await expect(page).toHaveURL(new RegExp(`/papers/${paperId}\\?from=search&page=2`));
  await waitForPdf(page);
  await expectCitedPage(page);

  // 7. A refresh keeps the citation page selected.
  await page.reload();
  await waitForPdf(page);
  await expectCitedPage(page);

  // 8. Evidence capture into the existing Discussion activity.
  await page.goto("/search");
  await page.getByLabel("Query").fill("second page proves");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByTestId("search-results")).toBeVisible();
  const evidenceResult = page.getByTestId("search-result").first();
  await evidenceResult.getByTestId("result-save-evidence").click();
  await evidenceResult.getByLabel("Evidence note").fill("M7 evidence note from page 2.");
  await evidenceResult.getByTestId("evidence-save").click();
  await expect(evidenceResult.getByTestId("result-save-evidence")).toContainText("Evidence saved");

  await evidenceResult.getByTestId("result-evidence-link").click();
  await expect(page).toHaveURL(/tab=comments/);
  await expect(page.getByText("M7 evidence note from page 2.")).toBeVisible();
  await waitForPdf(page);
  await expectCitedPage(page);
});

test("another workspace cannot read the private PDF, even with a range request", async ({
  browser
}) => {
  test.skip(!paperId, "depends on the uploaded paper");
  const context = await browser.newContext();
  const outsider = await context.newPage();
  try {
    await signIn(outsider, outsiderEmail);

    const direct = await outsider.request.get(`/api/papers/${paperId}/file`, {
      maxRedirects: 0
    });
    expect(direct.status()).toBe(404);

    const ranged = await outsider.request.get(`/api/papers/${paperId}/file`, {
      headers: { Range: "bytes=0-99" },
      maxRedirects: 0
    });
    expect(ranged.status()).toBe(404);

    const guessed = await outsider.request.get(`/api/papers/${randomUUID()}/file`, {
      maxRedirects: 0
    });
    expect(guessed.status()).toBe(404);

    // Knowing the object key does not grant access to the private bucket.
    const objectUrl = `${s3Config.endpoint}/${s3Config.bucket}/${objectKey}`;
    const anonymous = await outsider.request.get(objectUrl, { maxRedirects: 0 });
    expect([403, 404]).toContain(anonymous.status());

    // Sanity: the outsider's own workspace is not the owner.
    expect(outsiderWorkspaceId).not.toBe(workspaceId);
    expect(userId).not.toBe(outsiderUserId);
  } finally {
    await context.close();
  }
});
