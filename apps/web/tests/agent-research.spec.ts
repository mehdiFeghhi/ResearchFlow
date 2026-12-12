import { expect, test } from "@playwright/test";

/**
 * M9-B live research-copilot browser E2E.
 *
 * Opt-in: requires the built Hermes image, two running sandboxes, the seeded
 * paper/evidence, and the local provider. It is skipped in ordinary runs.
 *
 *   M9B_RUNTIME_E2E=1 \
 *   M9B_A_WORKSPACE=<id> M9B_B_WORKSPACE=<id> \
 *   pnpm --filter @paper-viewer/web exec playwright test tests/agent-research.spec.ts
 */
const enabled = process.env.M9B_RUNTIME_E2E === "1";
const aWorkspace = process.env.M9B_A_WORKSPACE ?? "";
const bWorkspace = process.env.M9B_B_WORKSPACE ?? "";
const aEmail = process.env.M9B_A_EMAIL ?? "m9b-a@example.test";
const bEmail = process.env.M9B_B_EMAIL ?? "m9b-b@example.test";
const password = process.env.M9B_PASSWORD ?? "M9B-test-password!";

test.use({ locale: "en-US" });

async function login(page: import("@playwright/test").Page, email: string) {
  await page.goto("/login");
  await page.getByPlaceholder("Email").fill(email);
  await page.getByPlaceholder("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

async function openFreshConversation(page: import("@playwright/test").Page, workspaceId: string) {
  await page.goto(`/w/${workspaceId}/agent`);
  await expect(page.getByRole("heading", { name: "Research Agent" })).toBeVisible();
  const created = page.waitForResponse(
    (response) =>
      response.url().endsWith("/agent/conversations") &&
      response.request().method() === "POST" &&
      response.status() === 201
  );
  await page.getByRole("button", { name: "New conversation" }).first().click();
  const createdBody = (await (await created).json()) as { conversation: { id: string } };
  const conversationId = createdBody.conversation.id;
  const input = page.getByPlaceholder("Ask the Agent…");
  await expect(input).toBeVisible({ timeout: 30_000 });
  // The UI must switch to the exact conversation it just created before a send
  // can target it; otherwise a fast send would land in the previous chat.
  await expect(page.locator("[data-active-conversation]")).toHaveAttribute(
    "data-active-conversation",
    conversationId,
    { timeout: 30_000 }
  );
  await expect(page.getByText(/Ask a research question/)).toBeVisible({ timeout: 30_000 });
  return input;
}

test.describe("M9-B live research copilot", () => {
  test.describe.configure({ timeout: 240_000 });
  test.skip(!enabled || !aWorkspace || !bWorkspace, "live research E2E is opt-in");

  test("retrieves evidence, cites it, links to the source and survives refresh", async ({ page }) => {
    await login(page, aEmail);
    const input = await openFreshConversation(page, aWorkspace);

    await input.fill("What do the papers say about citation graph neural networks?");
    const send = page.getByRole("button", { name: "Send" });
    await expect(send).toBeEnabled({ timeout: 30_000 });
    await send.click();
    await expect(input).toHaveValue("", { timeout: 15_000 });

    // The marker only appears after a real Hermes tool call through the Tool
    // Gateway and the canonical retrieval pipeline.
    await expect(page.getByText(/M9B-HERMES-OK/).first()).toBeVisible({ timeout: 150_000 });
    await expect(page.getByTestId("agent-sources").first()).toBeVisible({ timeout: 30_000 });
    const sourceLink = page.getByTestId("agent-source-link").first();
    await expect(sourceLink).toBeVisible();
    const href = await sourceLink.getAttribute("href");
    expect(href).toMatch(/^\/papers\/[^?]+\?from=agent&page=\d+$/);
    await expect(page.getByTestId("agent-evidence-status").first()).toBeVisible();

    // Navigate to the canonical source page at the cited page.
    await sourceLink.click();
    await page.waitForURL(/\/papers\/.+\?from=agent&page=\d+/);
    const citedUrl = page.url();

    // Refresh the conversation: canonical history and citations must persist.
    await page.goto(`/w/${aWorkspace}/agent`);
    await expect(page.getByTestId("agent-assistant-message")).toHaveCount(1, { timeout: 30_000 });
    await expect(page.getByText(/M9B-HERMES-OK/).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("agent-sources").first()).toBeVisible({ timeout: 30_000 });

    // Follow-up: conversation continuity and a second grounded answer.
    const followUp = page.getByPlaceholder("Ask the Agent…");
    await expect(followUp).toBeVisible({ timeout: 30_000 });
    await followUp.fill("Can you compare that with the method section?");
    const sendAgain = page.getByRole("button", { name: "Send" });
    await expect(sendAgain).toBeEnabled({ timeout: 30_000 });
    await sendAgain.click();
    await expect(page.getByTestId("agent-assistant-message")).toHaveCount(2, { timeout: 150_000 });
    await expect(page.getByTestId("agent-sources")).toHaveCount(2, { timeout: 30_000 });

    // Every rendered citation points at a canonical paper URL, never a
    // fabricated identifier or free-form link.
    for (const link of await page.getByTestId("agent-source-link").all()) {
      const value = await link.getAttribute("href");
      expect(value).toMatch(/^\/papers\/[^?]+\?from=agent&page=\d+$/);
    }
    expect(citedUrl).toContain("/papers/");
  });

  test("reports insufficient evidence instead of inventing a citation", async ({ page }) => {
    await login(page, aEmail);
    const input = await openFreshConversation(page, aWorkspace);
    await input.fill("zzz no evidence please");
    const send = page.getByRole("button", { name: "Send" });
    await expect(send).toBeEnabled({ timeout: 30_000 });
    await send.click();
    await expect(page.getByText(/No relevant evidence was found/).first()).toBeVisible({ timeout: 150_000 });
    await expect(page.getByTestId("agent-assistant-message")).toHaveCount(1, { timeout: 30_000 });
    await expect(page.getByTestId("agent-no-sources").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("agent-evidence-status").first()).toHaveText(/No evidence cited/);
  });

  test("another user cannot reach the first user's workspace or conversation", async ({ browser }) => {
    const context = await browser.newContext({ locale: "en-US" });
    const page = await context.newPage();
    await login(page, bEmail);
    const response = await page.goto(`/w/${aWorkspace}/agent`);
    expect(response?.status()).toBeLessThan(500);
    await expect(page).toHaveURL(/\/no-access/);
    await context.close();
  });
});

test.describe("M9-B.1 Persian and RTL research copilot", () => {
  test.describe.configure({ timeout: 300_000 });
  test.skip(!enabled || !aWorkspace, "live research E2E is opt-in");

  test("Persian locale renders RTL, answers, cites, persists and switches back", async ({ page }) => {
    await login(page, aEmail);
    await page.goto(`/w/${aWorkspace}/agent`);
    await expect(page.getByRole("heading", { name: "Research Agent" })).toBeVisible();

    await page.getByTestId("agent-language-select").selectOption("fa");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { name: "دستیار پژوهش" })).toBeVisible();
    expect(await page.locator("html").evaluate((el) => getComputedStyle(el).direction)).toBe("rtl");

    const created = page.waitForResponse(
      (response) =>
        response.url().endsWith("/agent/conversations") &&
        response.request().method() === "POST" &&
        response.status() === 201
    );
    await page.getByRole("button", { name: "گفتگوی جدید" }).first().click();
    const createdBody = (await (await created).json()) as { conversation: { id: string } };
    await expect(page.locator("[data-active-conversation]")).toHaveAttribute(
      "data-active-conversation",
      createdBody.conversation.id,
      { timeout: 30_000 }
    );

    const input = page.getByPlaceholder("از دستیار بپرسید…");
    await expect(input).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/یک پرسش پژوهشی بپرسید/)).toBeVisible({ timeout: 30_000 });

    await input.fill("روش بازیابی ترکیبی چگونه کار می‌کند؟");
    const send = page.getByRole("button", { name: "ارسال" });
    await expect(send).toBeEnabled({ timeout: 30_000 });
    await send.click();
    await expect(input).toHaveValue("", { timeout: 15_000 });

    await expect(page.getByText(/M9B-HERMES-OK/).first()).toBeVisible({ timeout: 180_000 });
    await expect(page.getByTestId("agent-assistant-message")).toHaveCount(1, { timeout: 30_000 });
    await expect(page.getByTestId("agent-sources").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("agent-evidence-status").first()).toHaveText(/شواهد|منبع/);

    // The Persian answer must actually be RTL, while citation handles stay LTR
    // and the source title is bidi-isolated rather than reversed.
    expect(
      await page.getByTestId("agent-message-content").first().evaluate((el) => getComputedStyle(el).direction)
    ).toBe("rtl");
    const inlineCitation = page.getByTestId("agent-inline-citation").first();
    await expect(inlineCitation).toHaveAttribute("dir", "ltr");
    const sourceLink = page.getByTestId("agent-source-link").first();
    await expect(sourceLink).toHaveAttribute("dir", "auto");
    const href = await sourceLink.getAttribute("href");
    expect(href).toMatch(/^\/papers\/[^?]+\?from=agent&page=\d+$/);

    // The document grid must mirror: the conversation rail is on the right of
    // the chat panel when the document direction is RTL.
    const railBox = await page.locator("aside").first().boundingBox();
    const chatBox = await page.locator("section").first().boundingBox();
    expect(railBox && chatBox && railBox.x > chatBox.x).toBeTruthy();

    await sourceLink.click();
    await page.waitForURL(/\/papers\/.+\?from=agent&page=\d+/);
    await page.goBack();
    await page.goto(`/w/${aWorkspace}/agent`);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByTestId("agent-assistant-message")).toHaveCount(1, { timeout: 30_000 });

    // Persian follow-up: conversation continuity.
    const followUp = page.getByPlaceholder("از دستیار بپرسید…");
    await expect(followUp).toBeVisible({ timeout: 30_000 });
    await followUp.fill("نرمال‌سازی متن فارسی شامل چه چیزی است؟");
    const sendAgain = page.getByRole("button", { name: "ارسال" });
    await expect(sendAgain).toBeEnabled({ timeout: 30_000 });
    await sendAgain.click();
    await expect(page.getByTestId("agent-assistant-message")).toHaveCount(2, { timeout: 180_000 });
    await expect(page.getByTestId("agent-sources")).toHaveCount(2, { timeout: 30_000 });

    // Switch back to English and then Chinese: the root direction and the
    // Agent copy must change together.
    await page.getByTestId("agent-language-select").selectOption("en");
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    await expect(page.getByRole("heading", { name: "Research Agent" })).toBeVisible();
    await page.getByTestId("agent-language-select").selectOption("zh");
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    await expect(page.getByRole("heading", { name: "研究智能体" })).toBeVisible();
  });
});
