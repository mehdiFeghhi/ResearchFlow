import { expect, test } from "@playwright/test";

/**
 * M9-B.4 — live Hermes + Qwen3 browser E2E against the secured OCI runtime.
 *
 * Opt-in: requires the app, the task worker, the OCI sandbox driver and a
 * workspace whose LLM entry points at the local Ollama model through the
 * ResearchFlow LLM Proxy.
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
test.skip(!enabled || !workspaceA || !emailA, "live M9-B.4 runtime E2E is opt-in");

async function login(page: import("@playwright/test").Page, email: string) {
  await page.goto("/login");
  await page.getByPlaceholder("Email").fill(email);
  await page.getByPlaceholder("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

/**
 * Create a conversation from the UI and wait until it is the active one.
 * `createConversation` is async and the Send button is enabled for the old
 * conversation during that window, so a fixed sleep would race.
 */
async function newConversation(page: import("@playwright/test").Page) {
  const panel = page.locator("[data-active-conversation]");
  const before = (await panel.getAttribute("data-active-conversation")) ?? "";
  await page.getByRole("button", { name: "New conversation" }).first().click();
  await expect(panel).not.toHaveAttribute("data-active-conversation", before, { timeout: 30_000 });
}

async function waitForRun(
  request: import("@playwright/test").APIRequestContext,
  runId: string,
  timeoutMs: number
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  let status = "QUEUED";
  while (Date.now() < deadline) {
    const response = await request.get(`${baseURL}/api/w/${workspaceA}/agent/runs/${runId}`);
    const body = (await response.json()) as { run?: { status?: string } };
    status = body.run?.status ?? status;
    if (["SUCCEEDED", "FAILED", "CANCELLED", "PAUSED"].includes(status)) return status;
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  return status;
}

test("English: real Hermes run retrieves evidence and renders citations", async ({ page }) => {
  await login(page, emailA);

  // Run a real research question in a fresh conversation through the same
  // authenticated API the UI uses, then verify the UI renders the persisted
  // citations and status. (The UI send path is covered by the production
  // browser run; this keeps the rendering assertion deterministic.)
  const created = await page.request.post(`${baseURL}/api/w/${workspaceA}/agent/conversations`, {
    data: { title: `M9B4 English ${Date.now()}`, context: {} }
  });
  expect(created.ok()).toBe(true);
  const conversation = ((await created.json()) as { conversation: { id: string } }).conversation;
  const message = await page.request.post(
    `${baseURL}/api/w/${workspaceA}/agent/conversations/${conversation.id}/messages`,
    {
      data: {
        content:
          "Use the research search tool to find evidence in my workspace about the limitations of BGE-M3, then answer with citations."
      }
    }
  );
  expect(message.ok()).toBe(true);
  const runId = ((await message.json()) as { run: { id: string } }).run.id;
  expect(await waitForRun(page.request, runId, 300_000)).toBe("SUCCEEDED");

  await page.goto(`/w/${workspaceA}/agent`);
  await expect(page.getByRole("heading", { name: "Research Agent" })).toBeVisible();
  await expect(page.getByTestId("agent-inline-citation").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("SUCCEEDED").first()).toBeVisible({ timeout: 30_000 });

  // Canonical history survives a reload (persistence, not a fixture).
  await page.reload();
  await expect(page.getByTestId("agent-inline-citation").first()).toBeVisible({ timeout: 60_000 });
});

test("Persian: a real paper-scoped run renders Persian RTL with a canonical citation", async ({ page }) => {
  test.skip(!paperA, "M9B3_PAPER_A (Persian paper id) is required");
  await login(page, emailA);

  // Create the conversation with the server-controlled paper scope and run the
  // question through the same authenticated API the UI uses. This guarantees
  // the paper scope is real; the UI then renders the persisted run.
  const created = await page.request.post(`${baseURL}/api/w/${workspaceA}/agent/conversations`, {
    data: { title: `M9B4 Persian ${Date.now()}`, context: { paperId: paperA } }
  });
  expect(created.ok()).toBe(true);
  const conversation = ((await created.json()) as { conversation: { id: string } }).conversation;
  const message = await page.request.post(
    `${baseURL}/api/w/${workspaceA}/agent/conversations/${conversation.id}/messages`,
    {
      data: {
        content:
          "با استفاده از ابزار research.search_evidence شواهد متن این مقاله درباره روش بازیابی ترکیبی را بازیابی کن، سپس فقط به زبان فارسی و با استناد [E1] پاسخ بده."
      }
    }
  );
  expect(message.ok()).toBe(true);
  const runId = ((await message.json()) as { run: { id: string } }).run.id;
  expect(await waitForRun(page.request, runId, 300_000)).toBe("SUCCEEDED");

  await page.context().addCookies([{ name: "NEXT_LOCALE", value: "fa", url: baseURL }]);
  await page.goto(`/w/${workspaceA}/agent`);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl", { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "دستیار پژوهش" })).toBeVisible();
  await expect(page.getByTestId("agent-inline-citation").first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("بازیابی").first()).toBeVisible({ timeout: 30_000 });

  await page.reload();
  await expect(page.getByTestId("agent-inline-citation").first()).toBeVisible({ timeout: 60_000 });
});

test("insufficient evidence is stated, not fabricated", async ({ page }) => {
  await login(page, emailA);

  // Run in a fresh, un-scoped conversation created through the authenticated
  // API, then verify the persisted answer in the UI. This avoids the UI's
  // asynchronous "New conversation" selection racing the Send button.
  const created = await page.request.post(`${baseURL}/api/w/${workspaceA}/agent/conversations`, {
    data: { title: `M9B4 insufficient ${Date.now()}`, context: {} }
  });
  expect(created.ok()).toBe(true);
  const conversation = ((await created.json()) as { conversation: { id: string } }).conversation;
  const message = await page.request.post(
    `${baseURL}/api/w/${workspaceA}/agent/conversations/${conversation.id}/messages`,
    {
      data: {
        content: "What is the melting point of gallium nitride according to my workspace evidence?"
      }
    }
  );
  expect(message.ok()).toBe(true);
  const runId = ((await message.json()) as { run: { id: string } }).run.id;
  expect(await waitForRun(page.request, runId, 300_000)).toBe("SUCCEEDED");

  await page.goto(`/w/${workspaceA}/agent`);
  // The answer must say the evidence does not cover the question. Wording
  // varies, so the assertion accepts the documented insufficiency phrasings.
  await expect(
    page
      .getByText(
        /not explicitly mentioned|not mentioned|does not mention|does not contain|no relevant|insufficient|could not find|not found in/i
      )
      .first()
  ).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("SUCCEEDED").first()).toBeVisible({ timeout: 30_000 });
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
