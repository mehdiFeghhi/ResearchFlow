import { expect, test } from "@playwright/test";

/**
 * M9-B.1 — Persian/RTL browser UI acceptance.
 *
 * Opt-in and independent of the Hermes runtime: it seeds one canonical
 * conversation/message (see `scripts/m9b1-ui-seed.ts`) and exercises the real
 * Next.js app, real PostgreSQL data and the real message components.
 *
 *   M9B1_UI_E2E=1 M9B1_A_WORKSPACE=<id> \
 *   pnpm --filter @paper-viewer/web exec playwright test tests/agent-research-ui.spec.ts
 */
const enabled = process.env.M9B1_UI_E2E === "1";
const workspaceId = process.env.M9B1_A_WORKSPACE ?? "";
const email = process.env.M9B1_A_EMAIL ?? "m9b-a@example.test";
const password = process.env.M9B1_PASSWORD ?? "M9B-test-password!";

test.use({ locale: "en-US" });

async function login(page: import("@playwright/test").Page) {
  await page.goto("/login");
  await page.getByPlaceholder("Email").fill(email);
  await page.getByPlaceholder("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

test.describe("M9-B.1 Persian and RTL Agent UI", () => {
  test.describe.configure({ timeout: 120_000 });
  test.skip(!enabled || !workspaceId, "Persian UI E2E is opt-in");

  test("renders Persian RTL, mixed-direction citations and source navigation", async ({ page }) => {
    await login(page);
    await page.goto(`/w/${workspaceId}/agent`);
    await expect(page.getByRole("heading", { name: "Research Agent" })).toBeVisible();
    await expect(page.getByTestId("agent-assistant-message")).toHaveCount(1, { timeout: 30_000 });

    await page.getByTestId("agent-language-select").selectOption("fa");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { name: "دستیار پژوهش" })).toBeVisible();
    expect(await page.locator("html").evaluate((el) => getComputedStyle(el).direction)).toBe("rtl");

    const message = page.getByTestId("agent-assistant-message").first();
    await expect(message).toContainText("بازیابی ترکیبی");
    expect(
      await page.getByTestId("agent-message-content").first().evaluate((el) => getComputedStyle(el).direction)
    ).toBe("rtl");

    const inline = page.getByTestId("agent-inline-citation").first();
    await expect(inline).toHaveAttribute("dir", "ltr");
    const source = page.getByTestId("agent-source-link").first();
    await expect(source).toHaveAttribute("dir", "auto");
    const href = await source.getAttribute("href");
    expect(href).toMatch(/^\/papers\/[^?]+\?from=agent&page=\d+$/);

    // Persian labels on the research UI, not English fallbacks.
    await expect(page.getByText("منابع").first()).toBeVisible();
    await expect(page.getByText("یافته‌های کلیدی").first()).toBeVisible();
    await expect(page.getByText("محدودیت‌ها").first()).toBeVisible();

    // RTL mirrors the three-column layout: the conversation rail is to the
    // right of the chat panel.
    const rail = await page.locator("aside").first().boundingBox();
    const chat = await page.locator("section").first().boundingBox();
    expect(rail && chat && rail.x > chat.x).toBeTruthy();

    await source.click();
    await page.waitForURL(/\/papers\/.+\?from=agent&page=\d+/);

    // Refresh persistence and locale persistence.
    await page.goto(`/w/${workspaceId}/agent`);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByTestId("agent-assistant-message")).toHaveCount(1, { timeout: 30_000 });
    await expect(page.getByTestId("agent-source-link").first()).toBeVisible();

    // English and Chinese regression.
    await page.getByTestId("agent-language-select").selectOption("en");
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    await expect(page.getByRole("heading", { name: "Research Agent" })).toBeVisible();
    await page.getByTestId("agent-language-select").selectOption("zh");
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    await expect(page.getByRole("heading", { name: "研究智能体" })).toBeVisible();
  });
});
