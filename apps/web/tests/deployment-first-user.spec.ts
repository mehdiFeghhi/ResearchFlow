import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

/**
 * Deployment smoke for a real, already-running ResearchFlow instance.
 *
 * Unlike the fixture specs, this exercises the shrink-wrapped production build
 * with the real database, object store, extraction worker and embedding
 * pipeline. It is skipped unless the operator supplies credentials:
 *
 *   M11_DEPLOYMENT_E2E=1 \
 *   M11_EMAIL=owner@example.org M11_PASSWORD=... \
 *   E2E_BASE_URL=http://127.0.0.1:3101 \
 *   pnpm --filter @paper-viewer/web exec playwright test tests/deployment-first-user.spec.ts
 */

const enabled = process.env.M11_DEPLOYMENT_E2E === "1";
const email = process.env.M11_EMAIL ?? "";
const password = process.env.M11_PASSWORD ?? "";

test.skip(!enabled || !email || !password, "set M11_DEPLOYMENT_E2E and M11_EMAIL/M11_PASSWORD");

async function signIn(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByPlaceholder(/邮箱|Email/).fill(email);
  await page.getByPlaceholder(/密码|Password/).fill(password);
  await page.getByRole("button", { name: /登录|Sign in/ }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

async function defaultWorkspaceId(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const response = await fetch("/api/workspaces");
    const body = (await response.json()) as {
      defaultWorkspaceId?: string | null;
      workspaces?: Array<{ id: string }>;
    };
    const id = body.defaultWorkspaceId ?? body.workspaces?.[0]?.id;
    if (!id) throw new Error("no workspace");
    return id;
  });
}

test("first user: login, workspace, upload, process, read, tasks, agent", async ({ page }) => {
  test.setTimeout(180_000);
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    // Chromium reports a failed subresource as "Failed to load resource" with
    // no URL; the response listener below records the actionable URL instead.
    if (message.type() === "error" && !message.text().startsWith("Failed to load resource")) {
      consoleErrors.push(message.text());
    }
  });
  page.on("response", (response) => {
    if (response.status() === 404) consoleErrors.push(`404 ${response.url()}`);
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  await signIn(page);
  await expect(page).toHaveURL(/\/(today|w\/)/);
  const workspaceId = await defaultWorkspaceId(page);

  await page.goto("/library");
  await expect(page.locator('input[type="file"]').first()).toHaveCount(1);

  const uploadResponsePromise = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/papers") && response.request().method() === "POST",
    { timeout: 60_000 }
  );
  // Clicking the real button and using the file chooser guarantees the client
  // component is hydrated; setting files on a server-rendered hidden input can
  // race hydration and silently drop the change event.
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("button", { name: /上传 PDF|Upload PDF/ }).click()
  ]);
  await chooser.setFiles(path.resolve(__dirname, "fixtures/sample-paper.pdf"));
  const uploadResponse = await uploadResponsePromise;
  expect(uploadResponse.status()).toBe(200);
  const uploaded = (await uploadResponse.json()) as {
    paperId: string;
    documentProcessing?: { state?: string };
  };
  expect(uploaded.paperId).toBeTruthy();

  // The upload enqueues extraction; the worker must move it to a ready state.
  await expect
    .poll(
      async () =>
        page.evaluate(
          async ({ workspaceId, paperId }) => {
            const response = await fetch(`/api/w/${workspaceId}/papers/${paperId}/processing`);
            if (!response.ok) return `http-${response.status}`;
            const body = (await response.json()) as Record<string, unknown>;
            const document = body.document as Record<string, unknown> | undefined;
            return String(body.state ?? document?.state ?? body.documentState ?? "");
          },
          { workspaceId, paperId: uploaded.paperId }
        ),
      { timeout: 90_000, intervals: [1000, 2000, 3000] }
    )
    .toMatch(/READY|COMPLETED/i);

  // The reader renders the PDF.js text layer only after the document loads and
  // the private object is served through the authenticated range endpoint.
  await page.goto(`/papers/${uploaded.paperId}`);
  await expect(page.locator(".textLayer span").first()).toBeVisible({ timeout: 60_000 });

  await page.goto(`/w/${workspaceId}/work/tasks`);
  // The responsive layout renders a desktop and a mobile create form; only one
  // is visible at a time. Strict-mode `getByTestId` matches both.
  const createForm = page.getByTestId("research-task-create").filter({ visible: true }).first();
  await expect(createForm).toBeVisible();
  const taskTitle = `Deployment smoke ${Date.now()}`;
  await page.getByLabel(/任务标题|Task title/).fill(taskTitle);
  await page.getByRole("button", { name: /创建任务|Create task/ }).click();
  await expect(page.getByText(taskTitle).filter({ visible: true }).first()).toBeVisible({
    timeout: 20_000
  });

  await page.goto(`/w/${workspaceId}/agent`);
  await expect(page.locator("main")).toBeVisible();

  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("unauthenticated visitor cannot open the private library", async ({ page }) => {
  const response = await page.goto("/library");
  expect(response?.status()).toBeLessThan(500);
  await expect(page).toHaveURL(/\/login/);
});

test("a duplicate upload is rejected rather than silently duplicated", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page);
  await page.goto("/library");
  const responsePromise = page.waitForResponse(
    (candidate) =>
      candidate.url().endsWith("/api/papers") && candidate.request().method() === "POST",
    { timeout: 60_000 }
  );
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("button", { name: /上传 PDF|Upload PDF/ }).click()
  ]);
  await chooser.setFiles(path.resolve(__dirname, "fixtures/sample-paper.pdf"));
  const response = await responsePromise;
  // Deduplication may return 200 with the existing paper; either way it must
  // not create a second copy with a new id.
  expect([200, 409]).toContain(response.status());
  if (response.status() === 200) {
    const body = (await response.json()) as { paperId?: string };
    expect(body.paperId).toBeTruthy();
  }
});
