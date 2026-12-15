import { randomUUID } from "node:crypto";
import { expect, test } from "./stable-test";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { seedM5Document } from "../lib/test-support/m5-embedding-fixtures";

/**
 * M6 — browser-level acceptance for the retrieval → source → evidence workflow.
 *
 * The suite is pinned to Chinese by the shared config; this spec asserts the
 * English copy, so it opts back into English for its own context.
 *
 * Lexical retrieval is sufficient here: it needs no Qdrant or embedding
 * service, and the point of the test is the user journey, not the dense channel
 * (already proven in M5). A broken/absent PDF object is tolerated; the
 * assertions are about the canonical page URL, the result contract and the
 * evidence note, none of which depend on PDF bytes.
 */
test.use({ locale: "en-US" });

const prisma = new PrismaClient();
const run = randomUUID().slice(0, 8);
const password = "m6-e2e-password";
const email = `m6-e2e-${run}@example.com`;

let workspaceId: string;
let paperId: string;
let userId: string;

test.beforeAll(async () => {
  const seeded = await seedM5Document({
    prisma,
    run,
    sequence: 1,
    identity: {
      model: "test-embed",
      modelRevision: "rev-1",
      dimensions: 4,
      distanceMetric: "Cosine",
      normalization: "l2"
    },
    texts: [
      "graph retrieval canonical evidence",
      "machine learning dense vectors",
      "citation page geometry and offsets"
    ]
  });
  workspaceId = seeded.workspaceId;
  paperId = seeded.paperId;
  userId = seeded.userId;
  await prisma.user.update({
    where: { id: userId },
    data: { email, passwordHash: await bcrypt.hash(password, 10) }
  });
});

test.afterAll(async () => {
  await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
  await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
  await prisma.$disconnect();
});

async function signIn(page: import("@playwright/test").Page) {
  await page.goto("/login");
  await page.getByPlaceholder("Email").fill(email);
  await page.getByPlaceholder("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

test("search finds canonical evidence and opens its source page", async ({ page }) => {
  await signIn(page);

  // M6 — search is discoverable from the Workspace navigation.
  await expect(
    page.getByRole("navigation").getByRole("link", { name: "Search", exact: true })
  ).toBeVisible();

  await page.goto("/search");
  await page.getByLabel("Query").fill("graph retrieval");
  await page.getByRole("button", { name: "Search", exact: true }).click();

  const results = page.getByTestId("search-results");
  await expect(results).toBeVisible();
  const first = page.getByTestId("search-result").first();
  await expect(first.getByTestId("result-paper-link")).toHaveText(/M5 paper/);
  await expect(first.getByTestId("result-text")).toContainText("graph retrieval canonical evidence");
  await expect(first.getByTestId("result-page")).toContainText("1");

  await first.getByTestId("result-open-source").click();
  await expect(page).toHaveURL(new RegExp(`/papers/${paperId}\\?from=search&page=1`));
  await expect(page.getByText(/M5 paper/).first()).toBeVisible();
});

test("saves a retrieval result as an evidence note in the paper discussion", async ({ page }) => {
  await signIn(page);

  await page.goto("/search");
  await page.getByLabel("Query").fill("graph retrieval");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByTestId("search-results")).toBeVisible();

  const first = page.getByTestId("search-result").first();
  await first.getByTestId("result-save-evidence").click();
  await first.getByLabel("Evidence note").fill("This passage is the key evidence.");
  await first.getByTestId("evidence-save").click();
  await expect(first.getByTestId("result-save-evidence")).toContainText("Evidence saved");

  await first.getByTestId("result-evidence-link").click();
  await expect(page).toHaveURL(/tab=comments/);
  await expect(page.getByText("This passage is the key evidence.")).toBeVisible();
  await expect(page.getByText("graph retrieval canonical evidence").first()).toBeVisible();
});test("does not expose another workspace through the retrieval API", async ({ page }) => {
  await signIn(page);
  const foreignWorkspace = await prisma.workspace.create({
    data: {
      name: `M6 foreign ${run}`,
      createdById: (
        await prisma.user.create({
          data: {
            email: `m6-foreign-${run}@example.com`,
            passwordHash: await bcrypt.hash(password, 10)
          }
        })
      ).id
    }
  });

  try {
    const response = await page.request.post(
      `/api/w/${foreignWorkspace.id}/retrieval/v2`,
      { data: { scope: "workspace", query: "graph" } }
    );
    expect(response.status()).toBe(404);
  } finally {
    await prisma.workspace.delete({ where: { id: foreignWorkspace.id } }).catch(() => undefined);
    await prisma.user
      .deleteMany({ where: { email: `m6-foreign-${run}@example.com` } })
      .catch(() => undefined);
  }
});
