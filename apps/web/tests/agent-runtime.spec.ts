import { expect, test } from "@playwright/test";

/**
 * M9-A.1 live runtime browser E2E.
 *
 * Opt-in: this requires the built Hermes image, two running sandboxes and a
 * configured provider. It is skipped in ordinary local/CI runs.
 *
 *   M9A1_RUNTIME_E2E=1 \
 *   M9A1_A_WORKSPACE=<id> M9A1_B_WORKSPACE=<id> \
 *   pnpm --filter @paper-viewer/web exec playwright test tests/agent-runtime.spec.ts
 */
const enabled = process.env.M9A1_RUNTIME_E2E === "1";
const aWorkspace = process.env.M9A1_A_WORKSPACE ?? "";
const bWorkspace = process.env.M9A1_B_WORKSPACE ?? "";
const aEmail = process.env.M9A1_A_EMAIL ?? "m9a1-a@example.test";
const bEmail = process.env.M9A1_B_EMAIL ?? "m9a1-b@example.test";
const password = process.env.M9A1_PASSWORD ?? "M9A1-test-password!";

test.use({ locale: "en-US" });

async function login(page: import("@playwright/test").Page, email: string) {
  await page.goto("/login");
  await page.getByPlaceholder("Email").fill(email);
  await page.getByPlaceholder("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

test.describe("M9-A.1 live Agent runtime", () => {
  test.describe.configure({ timeout: 180_000 });
  test.skip(!enabled || !aWorkspace || !bWorkspace, "live runtime E2E is opt-in");

  test("streams, persists, reconnects and cancels a real Hermes run", async ({ page }) => {
    await login(page, aEmail);
    await page.goto(`/w/${aWorkspace}/agent`);
    await expect(page.getByRole("heading", { name: "Research Agent" })).toBeVisible();

    const input = page.getByPlaceholder("Ask the Agent…");
    await expect(input).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "New conversation" }).first().click();
    const send = page.getByRole("button", { name: "Send" });
    await input.fill("Use the research tool and report this workspace.");
    await expect(send).toBeEnabled({ timeout: 30_000 });
    await send.click();
    await expect(input).toHaveValue("", { timeout: 15_000 });

    // The response arrives only after a real Hermes tool call through the
    // ResearchFlow Tool Gateway; the provider echoes the authorized context.
    await expect(page.getByText(/M9A1-PROVIDER-OK/).first()).toBeVisible({ timeout: 120_000 });
    await expect(page.getByText(/workspaceId/).first()).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Cancel run" }).waitFor({ state: "detached", timeout: 60_000 });

    await page.reload();
    await expect(page.getByText(/M9A1-PROVIDER-OK/)).toHaveCount(1, { timeout: 30_000 });
    await expect(page.getByText("SUCCEEDED").first()).toBeVisible({ timeout: 30_000 });

    // A slow run lets the browser reconnect and then cancel through the public
    // ResearchFlow API, not the Hermes API.
    await input.fill("slow cancel this run");
    await expect(send).toBeEnabled({ timeout: 30_000 });
    await send.click();
    await expect(input).toHaveValue("", { timeout: 15_000 });
    await expect(page.getByText(/streaming-progress/).first()).toBeVisible({ timeout: 120_000 });
    await page.getByRole("button", { name: "Cancel run" }).click();
    await expect(page.getByText("CANCELLED").first()).toBeVisible({ timeout: 60_000 });
  });

  test("another user cannot reach the first user's workspace or run", async ({ browser }) => {
    const context = await browser.newContext({ locale: "en-US" });
    const page = await context.newPage();
    await login(page, bEmail);
    const response = await page.goto(`/w/${aWorkspace}/agent`);
    expect(response?.status()).toBeLessThan(500);
    await expect(page).toHaveURL(/\/no-access/);
    await context.close();
  });
});
