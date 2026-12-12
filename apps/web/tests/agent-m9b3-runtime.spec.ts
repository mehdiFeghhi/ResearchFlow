import { expect, test } from "@playwright/test";

/**
 * M9-B.3 — live Hermes + Qwen3 browser E2E (English and Persian).
 *
 * Opt-in: requires the app, the task worker, a provisioned process sandbox
 * running the pinned Hermes source and a workspace whose LLM entry points at
 * the local Ollama model through the ResearchFlow LLM Proxy.
 *
 *   M9B3_RUNTIME_E2E=1 M9B3_WORKSPACE_A=<id> M9B3_PAPER_A=<persian-paper-id> \
 *   M9B3_WORKSPACE_B=<id> M9B3_EMAIL_A=<email> M9B3_EMAIL_B=<email> \
 *   M9B3_PASSWORD=<password> \
 *   pnpm --filter @paper-viewer/web exec playwright test tests/agent-m9b3-runtime.spec.ts
 */
const enabled = process.env.M9B3_RUNTIME_E2E === "1";
const workspaceA = process.env.M9B3_WORKSPACE_A ?? "";
const workspaceB = process.env.M9B3_WORKSPACE_B ?? "";
const paperA = process.env.M9B3_PAPER_A ?? "";
const emailA = process.env.M9B3_EMAIL_A ?? "";
const emailB = process.env.M9B3_EMAIL_B ?? "";
const password = process.env.M9B3_PASSWORD ?? "";
const baseURL = process.env.M9B3_BASE ?? "http://127.0.0.1:3000";

test.use({ locale: "en-US" });
test.describe.configure({ timeout: 360_000 });
test.skip(!enabled || !workspaceA || !emailA, "live M9-B.3 runtime E2E is opt-in");

async function login(page: import("@playwright/test").Page, email: string) {
  await page.goto("/login");
  await page.getByPlaceholder("Email").fill(email);
  await page.getByPlaceholder("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

test("English: real Hermes run retrieves evidence and renders citations", async ({ page }) => {
  await login(page, emailA);
  await page.goto(`/w/${workspaceA}/agent`);
  await expect(page.getByRole("heading", { name: "Research Agent" })).toBeVisible();

  const input = page.locator("textarea");
  await expect(input).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "New conversation" }).first().click();
  await input.fill(
    "Use the research search tool to find evidence in my workspace about the limitations of BGE-M3, then answer with citations."
  );
  const send = page.getByRole("button", { name: "Send" });
  await expect(send).toBeEnabled({ timeout: 30_000 });
  await send.click();
  await expect(input).toHaveValue("", { timeout: 20_000 });

  await expect(page.getByTestId("agent-inline-citation").first()).toBeVisible({ timeout: 300_000 });
  await expect(page.getByText("SUCCEEDED").first()).toBeVisible({ timeout: 120_000 });

  // Canonical history survives a reload (persistence, not a fixture).
  await page.reload();
  await expect(page.getByTestId("agent-inline-citation").first()).toBeVisible({ timeout: 60_000 });
});

test("Persian: real Hermes run answers in Persian with RTL layout and citations", async ({ page }) => {
  test.skip(!paperA, "M9B3_PAPER_A (Persian paper id) is required");
  await login(page, emailA);

  // The conversation is created paper-scoped through the same authenticated
  // API the UI uses; the console auto-selects the newest conversation.
  const created = await page.request.post(`${baseURL}/api/w/${workspaceA}/agent/conversations`, {
    data: { title: "M9B3 Persian", context: { paperId: paperA } }
  });
  expect(created.ok()).toBe(true);

  await page.context().addCookies([{ name: "NEXT_LOCALE", value: "fa", url: baseURL }]);
  await page.goto(`/w/${workspaceA}/agent`);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl", { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "دستیار پژوهش" })).toBeVisible();

  const input = page.locator("textarea");
  await expect(input).toBeVisible({ timeout: 30_000 });
  await input.fill(
    "با استفاده از ابزار research.search_evidence شواهد متن این مقاله درباره روش بازیابی ترکیبی را بازیابی کن، سپس فقط به زبان فارسی و با استناد [E1] پاسخ بده."
  );
  const send = page.getByRole("button", { name: "ارسال" });
  await expect(send).toBeEnabled({ timeout: 30_000 });
  await send.click();
  await expect(input).toHaveValue("", { timeout: 20_000 });

  await expect(page.getByTestId("agent-inline-citation").first()).toBeVisible({ timeout: 300_000 });
  await expect(page.getByText("SUCCEEDED").first()).toBeVisible({ timeout: 120_000 });

  await page.reload();
  await expect(page.getByTestId("agent-inline-citation").first()).toBeVisible({ timeout: 60_000 });
});

test("insufficient evidence is stated, not fabricated", async ({ page }) => {
  await login(page, emailA);
  await page.goto(`/w/${workspaceA}/agent`);
  const input = page.locator("textarea");
  await expect(input).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "New conversation" }).first().click();
  await input.fill("What is the melting point of gallium nitride according to my workspace evidence?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("SUCCEEDED").first()).toBeVisible({ timeout: 300_000 });
  await expect(page.getByTestId("agent-inline-citation")).toHaveCount(0, { timeout: 30_000 });
});

test("another user cannot reach the first user's Agent workspace", async ({ browser }) => {
  test.skip(!workspaceB || !emailB, "second user is required");
  const context = await browser.newContext({ locale: "en-US" });
  const page = await context.newPage();
  await login(page, emailB);
  const response = await page.goto(`/w/${workspaceA}/agent`);
  expect(response?.status()).toBeLessThan(500);
  await expect(page).toHaveURL(/\/no-access/);
  await context.close();
});
