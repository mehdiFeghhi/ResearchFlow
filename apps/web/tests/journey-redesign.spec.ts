import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./stable-test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";
import { addJourneyNode, createJourneyPath } from "../lib/journey";

test.use({ locale: "en-US" });
test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

const password = "journey-redesign-e2e-password-123";
const run = randomUUID().slice(0, 8);
const ownerEmail = `jr-owner-${run}@example.com`;
const memberEmail = `jr-member-${run}@example.com`;
const thirdEmail = `jr-third-${run}@example.com`;
const sourcePrefix = `journey-redesign-${run}`;

let workspaceId = "";
let ownerId = "";
let memberId = "";
let thirdId = "";
let paper1Id = "";
let paper2Id = "";
let paper3Id = "";
let reportId = "";
let findingId = "";
let taskId = "";
let topicId = "";
let ownerPathId = "";

function actor(id: string, email: string, name: string) {
  return { id, email, name };
}

test.beforeAll(async () => {
  const hash = await bcrypt.hash(password, 10);
  const owner = await prisma.user.create({
    data: {
      email: ownerEmail,
      name: "Dr. Ava Kian",
      passwordHash: hash,
      memberships: {
        create: { role: "owner", workspace: { create: { name: `Journey Redesign ${run}` } } }
      }
    },
    include: { memberships: true }
  });
  ownerId = owner.id;
  workspaceId = owner.memberships[0]!.workspaceId;
  const member = await prisma.user.create({
    data: {
      email: memberEmail,
      name: "Dr. Lina Moradi",
      passwordHash: hash,
      memberships: { create: { workspaceId, role: "member" } }
    }
  });
  memberId = member.id;
  const third = await prisma.user.create({
    data: {
      email: thirdEmail,
      name: "Dr. Noah Kim",
      passwordHash: hash,
      memberships: { create: { workspaceId, role: "member" } }
    }
  });
  thirdId = third.id;

  const makePaper = async (label: string) => {
    const paper = await prisma.paper.create({
      data: {
        title: `Journey Redesign ${label} ${run}`,
        authors: ["Ava Kian", "Lina Moradi"],
        source: sourcePrefix,
        sourceId: `${run}-${label}`
      }
    });
    await prisma.workspacePaper.create({
      data: { workspaceId, paperId: paper.id, importedById: ownerId }
    });
    await prisma.libraryResource.create({
      data: {
        workspaceId,
        paperId: paper.id,
        category: "PAPER",
        title: paper.title,
        ownerId,
        ownerNameSnapshot: "Dr. Ava Kian",
        accessScope: "WORKSPACE"
      }
    });
    return paper.id;
  };
  paper1Id = await makePaper("Shared Paper");
  paper2Id = await makePaper("Diverging Evidence Paper");
  paper3Id = await makePaper("Workflow Paper");

  const topic = await prisma.topic.create({
    data: {
      workspaceId,
      name: `Journey Redesign Topic ${run}`,
      slug: `journey-redesign-topic-${run}`,
      createdById: ownerId
    }
  });
  topicId = topic.id;
  const report = await prisma.readingReport.create({
    data: {
      workspaceId,
      paperId: paper1Id,
      authorId: ownerId,
      authorNameSnapshot: "Dr. Ava Kian",
      title: `Shared Journey Report ${run}`,
      body: "A shared canonical report reached by three researcher paths.",
      status: "PUBLISHED",
      visibility: "WORKSPACE",
      publishedAt: new Date()
    }
  });
  reportId = report.id;
  const finding = await prisma.researchFinding.create({
    data: {
      workspaceId,
      paperId: paper2Id,
      authorId: ownerId,
      authorNameSnapshot: "Dr. Ava Kian",
      statement: `Diverging finding ${run}`,
      visibility: "WORKSPACE"
    }
  });
  findingId = finding.id;
  const task = await prisma.researchTask.create({
    data: {
      workspaceId,
      title: `Journey Redesign Task ${run}`,
      createdById: ownerId,
      createdByNameSnapshot: "Dr. Ava Kian"
    }
  });
  taskId = task.id;

  const ownerActor = actor(ownerId, ownerEmail, "Dr. Ava Kian");
  const memberActor = actor(memberId, memberEmail, "Dr. Lina Moradi");
  const thirdActor = actor(thirdId, thirdEmail, "Dr. Noah Kim");
  const pathA = await createJourneyPath(
    { workspaceId, actor: ownerActor, name: "Ava Retrieval" },
    prisma
  );
  ownerPathId = pathA.id;
  const pathB = await createJourneyPath(
    { workspaceId, actor: memberActor, name: "Lina Evidence" },
    prisma
  );
  const pathC = await createJourneyPath(
    { workspaceId, actor: thirdActor, name: "Noah Workflows" },
    prisma
  );

  for (const [entityType, entityId] of [
    ["TOPIC", topicId],
    ["PAPER", paper1Id],
    ["REPORT", reportId],
    ["FINDING", findingId],
    ["TASK", taskId]
  ] as const) {
    await addJourneyNode({ workspaceId, actor: ownerActor, pathId: pathA.id, entityType, entityId }, prisma);
  }
  for (const [entityType, entityId] of [
    ["PAPER", paper1Id],
    ["REPORT", reportId],
    ["PAPER", paper2Id],
    ["TASK", taskId]
  ] as const) {
    await addJourneyNode({ workspaceId, actor: memberActor, pathId: pathB.id, entityType, entityId }, prisma);
  }
  for (const [entityType, entityId] of [
    ["PAPER", paper1Id],
    ["REPORT", reportId],
    ["PAPER", paper3Id]
  ] as const) {
    await addJourneyNode({ workspaceId, actor: thirdActor, pathId: pathC.id, entityType, entityId }, prisma);
  }
});

test.afterAll(async () => {
  if (workspaceId) {
    await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
  }
  await prisma.user
    .deleteMany({ where: { id: { in: [ownerId, memberId, thirdId] } } })
    .catch(() => undefined);
  await prisma.paper.deleteMany({ where: { source: sourcePrefix } }).catch(() => undefined);
  await prisma.$disconnect();
});

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByPlaceholder("Email").fill(email);
  await page.getByPlaceholder("Password").fill(password);
  await page.getByRole("button", { name: /^Sign in$/ }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });
  await page.waitForLoadState("networkidle").catch(() => undefined);
}

async function waitForJourneyReady(page: Page) {
  await page.locator('[data-testid="journey-experience"]').first().waitFor({ state: "visible", timeout: 30_000 });
  await page.locator('[data-testid="journey-atlas-host"]').first().waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForFunction(
    () => {
      const host = document.querySelector('[data-testid="journey-atlas-host"]') as HTMLElement | null;
      return (
        host?.dataset.journeyState === "ready" &&
        Number(host.dataset.journeyDrawCalls ?? "0") > 0 &&
        host.dataset.journeyTransition === "idle"
      );
    },
    undefined,
    { timeout: 30_000 }
  );
}

async function openJourney(page: Page, query = "") {
  await page.goto(`/w/${workspaceId}/journey${query}`, { waitUntil: "domcontentloaded" });
  await waitForJourneyReady(page);
}

async function metrics(page: Page) {
  return page.evaluate(() => {
    const host = document.querySelector('[data-testid="journey-atlas-host"]') as HTMLElement | null;
    const data = host?.dataset ?? {};
    return {
      elevation: Number(data.journeyCameraElevation ?? 0),
      distance: Number(data.journeyCameraDistance ?? 0),
      visibleNodes: Number(data.journeyVisibleNodes ?? 0),
      nodeCount: Number(data.journeyNodeCount ?? 0),
      visibleRatio: Number(data.journeyVisibleRatio ?? 0),
      transition: data.journeyTransition ?? null,
      context: data.journeyContext ?? null,
      state: data.journeyState ?? null,
      drawCalls: Number(data.journeyDrawCalls ?? 0)
    };
  });
}

test("overview establishes an elevated woven carpet with canonical nodes and researcher paths", async ({
  page
}) => {
  await signIn(page, ownerEmail);
  await openJourney(page);
  const m = await metrics(page);
  expect(m.elevation).toBeGreaterThanOrEqual(45);
  expect(m.nodeCount).toBeGreaterThanOrEqual(7);
  expect(m.visibleNodes).toBeGreaterThanOrEqual(6);
  expect(m.visibleRatio).toBeGreaterThanOrEqual(0.65);
  expect(m.context).toBe("ok");
  await expect(page.locator('[data-testid="journey-atlas-host"] canvas')).toBeVisible();
  await expect(page.locator("[data-path-id]")).toHaveCount(3);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth
  );
  expect(overflow).toBe(false);
});

test("path focus eases the camera, and Escape returns to the elevated overview", async ({ page }) => {
  await signIn(page, ownerEmail);
  await openJourney(page);
  const before = await metrics(page);
  await page.locator("[data-path-id] button[aria-pressed]").first().click();
  await page.waitForFunction(
    () => {
      const host = document.querySelector('[data-testid="journey-atlas-host"]') as HTMLElement | null;
      return host?.dataset.journeyTransition === "active";
    },
    undefined,
    { timeout: 1500 }
  );
  await page.waitForFunction(
    () => {
      const host = document.querySelector('[data-testid="journey-atlas-host"]') as HTMLElement | null;
      return host?.dataset.journeyTransition === "idle";
    },
    undefined,
    { timeout: 10_000 }
  );
  await expect(page.locator('[data-path-id][data-focused="true"]')).toHaveCount(1);
  await expect(page.getByTestId("path-scope-pill")).toBeVisible();
  const focused = await metrics(page);
  expect(focused.distance).toBeLessThan(before.distance);
  expect(focused.elevation).toBeGreaterThanOrEqual(45);

  // Select a canonical resource, then Escape back to the overview.
  await page
    .locator(`button[data-node-key="PAPER:${paper1Id}"]`)
    .first()
    .evaluate((element) => (element as HTMLElement).click());
  await page.waitForFunction(
    () => {
      const host = document.querySelector('[data-testid="journey-atlas-host"]') as HTMLElement | null;
      return host?.dataset.journeyTransition === "idle";
    },
    undefined,
    { timeout: 10_000 }
  );
  await page.keyboard.press("Escape");
  await page.waitForFunction(
    () => {
      const host = document.querySelector('[data-testid="journey-atlas-host"]') as HTMLElement | null;
      return host?.dataset.journeyTransition === "idle";
    },
    undefined,
    { timeout: 10_000 }
  );
  const returned = await metrics(page);
  expect(returned.elevation).toBeGreaterThanOrEqual(45);
  expect(returned.visibleRatio).toBeGreaterThanOrEqual(0.65);
  expect(returned.distance).toBeGreaterThan(focused.distance);
});

test("shared canonical resources appear once and list every participating path", async ({ page }) => {
  await signIn(page, ownerEmail);
  await openJourney(page, `?entityType=REPORT&entityId=${reportId}`);
  await page.waitForTimeout(1100);
  await expect(page.locator('[data-testid="node-participants"]:visible li')).toHaveCount(3);
  const details = page.locator('[data-testid="node-details"]:visible');
  await expect(details).toContainText("On 3 researcher paths");
  await expect(details).toContainText("Ava Retrieval");
  await expect(details).toContainText("Lina Evidence");
  await expect(details).toContainText("Noah Workflows");
  await expect(page.getByTestId("journey-selected-label")).toContainText("3×");
  await expect(
    page.locator(`button[data-entity-type="REPORT"][data-entity-id="${reportId}"]`)
  ).toHaveCount(1);
});

test("reduced motion lands focused framing immediately and keeps the form usable", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signIn(page, ownerEmail);
  await openJourney(page, `?entityType=PAPER&entityId=${paper1Id}`);
  const m = await metrics(page);
  expect(m.transition).toBe("idle");
  expect(m.elevation).toBeGreaterThanOrEqual(45);
  await expect(page.getByTestId("journey-selected-label")).toBeVisible();
  await page
    .locator(`button[data-node-key="FINDING:${findingId}"]`)
    .first()
    .evaluate((element) => (element as HTMLElement).click());
  await page.waitForTimeout(150);
  const focused = await metrics(page);
  expect(focused.transition).toBe("idle");
  await expect(page.getByTestId("journey-selected-label")).toContainText("Diverging finding");
});

test("mobile layout keeps the carpet, nodes, and path access usable without overflow", async ({
  page
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, ownerEmail);
  await openJourney(page);
  const m = await metrics(page);
  expect(m.visibleNodes).toBeGreaterThanOrEqual(4);
  expect(m.elevation).toBeGreaterThanOrEqual(45);
  const overflow = await page.evaluate(() => ({
    inner: window.innerWidth,
    doc: document.documentElement.scrollWidth,
    body: document.body.scrollWidth
  }));
  expect(overflow.doc).toBeLessThanOrEqual(overflow.inner);
  expect(overflow.body).toBeLessThanOrEqual(overflow.inner);
  await page.getByRole("button", { name: "Filters" }).click();
  await expect(page.locator("[data-path-id]").first()).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.locator("[data-path-id]").first()).toBeHidden();
});

test("context loss shows the interactive 2D carpet fallback and restores the scene", async ({ page }) => {
  await signIn(page, ownerEmail);
  await openJourney(page);
  const supported = await page.evaluate(() => {
    const canvas = document.querySelector('[data-testid="journey-atlas-host"] canvas') as HTMLCanvasElement | null;
    const gl = (canvas?.getContext("webgl2") ?? canvas?.getContext("webgl")) as WebGLRenderingContext | null;
    const extension = gl?.getExtension("WEBGL_lose_context");
    if (!extension) return false;
    (window as unknown as { __jrLose?: WEBGL_lose_context }).__jrLose = extension;
    extension.loseContext();
    return true;
  });
  expect(supported).toBe(true);
  const fallback = page.getByTestId("journey-fallback");
  await expect(fallback).toBeVisible({ timeout: 10_000 });
  await expect(fallback).toContainText("3D rendering is unavailable on this device");
  await expect(fallback.locator("[data-node-key]")).toHaveCount(7);
  await fallback.locator(`[data-node-key="REPORT:${reportId}"]`).click();
  await expect(page.locator('[data-testid="node-details"]:visible')).toContainText(
    `Shared Journey Report ${run}`
  );

  await page.evaluate(() => {
    (window as unknown as { __jrLose?: WEBGL_lose_context }).__jrLose?.restoreContext();
  });
  await expect(fallback).toHaveCount(0, { timeout: 20_000 });
  await waitForJourneyReady(page);
  const restored = await metrics(page);
  expect(restored.context).toBe("ok");
  expect(restored.drawCalls).toBeGreaterThan(0);
});

test("ten client-side mount/unmount cycles release WebGL contexts without errors", async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    const stats: {
      created: number;
      lost: number;
      released: number;
      contexts: Array<{
        id: number;
        type: string;
        lost: boolean;
        released: boolean;
        stack: string;
      }>;
    } = { created: 0, lost: 0, released: 0, contexts: [] };
    (window as unknown as { __rfWebglStats?: typeof stats }).__rfWebglStats = stats;
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...args: unknown[]
    ) {
      const context = (original as unknown as (...input: unknown[]) => unknown).call(
        this,
        type,
        ...args
      ) as WebGLRenderingContext | null;
      if (
        context &&
        (type === "webgl" || type === "webgl2" || type === "experimental-webgl")
      ) {
        const record = {
          id: stats.created,
          type,
          lost: false,
          released: false,
          stack: (new Error().stack ?? "").split("\n").slice(1, 5).join(" | ")
        };
        stats.created += 1;
        stats.contexts.push(record);
        this.addEventListener("webglcontextlost", () => {
          if (!record.lost) {
            record.lost = true;
            stats.lost += 1;
          }
        });
        const originalGetExtension = context.getExtension.bind(context);
        context.getExtension = ((name: string) => {
          const extension = originalGetExtension(name);
          if (name === "WEBGL_lose_context" && extension) {
            const tagged = extension as WEBGL_lose_context & { __rfWrapped?: boolean };
            if (!tagged.__rfWrapped) {
              tagged.__rfWrapped = true;
              const originalLose = extension.loseContext.bind(extension);
              extension.loseContext = () => {
                if (!record.released) {
                  record.released = true;
                  stats.released += 1;
                }
                return originalLose();
              };
            }
          }
          return extension;
        }) as typeof context.getExtension;
      }
      return context;
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  const errors: string[] = [];
  const badResponses: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("response", (response) => {
    if (response.status() >= 400) badResponses.push(`${response.status()} ${response.url()}`);
  });
  await signIn(page, ownerEmail);
  await page.goto(`/w/${workspaceId}/journey`, { waitUntil: "domcontentloaded" });
  await waitForJourneyReady(page);
  for (let cycle = 0; cycle < 10; cycle += 1) {
    await page.locator('a[href="/today"]').first().click();
    await expect(page).toHaveURL(/\/today$/);
    await expect(page.locator('[data-testid="journey-atlas-host"]')).toHaveCount(0);
    await page.locator(`a[href="/w/${workspaceId}/journey"]`).first().click();
    await expect(page).toHaveURL(new RegExp(`/w/${workspaceId}/journey`));
    await waitForJourneyReady(page);
  }
  await page.locator('a[href="/today"]').first().click();
  await expect(page).toHaveURL(/\/today$/);
  await page.waitForTimeout(1500);
  const stats = await page.evaluate(
    () =>
      (window as unknown as {
        __rfWebglStats?: {
          created: number;
          lost: number;
          released: number;
          contexts: Array<{
            id: number;
            type: string;
            lost: boolean;
            released: boolean;
            stack: string;
          }>;
        };
      }).__rfWebglStats ?? { created: 0, lost: 0, released: 0, contexts: [] }
  );
  const leaked = stats.contexts.filter((context) => !context.released && !context.lost);
  expect(stats.created).toBeGreaterThanOrEqual(11);
  expect(stats.released, JSON.stringify(leaked, null, 2)).toBe(stats.created);
  expect(leaked, JSON.stringify(leaked, null, 2)).toEqual([]);
  expect(errors, badResponses.join("\n")).toEqual([]);
});

test("WebGL-unavailable fallback remains meaningful and 2D views stay available", async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...args: unknown[]
    ) {
      if (type === "webgl" || type === "webgl2" || type === "experimental-webgl") return null;
      return (original as unknown as (...input: unknown[]) => unknown).call(this, type, ...args);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  await signIn(page, ownerEmail);
  await page.goto(`/w/${workspaceId}/journey`, { waitUntil: "domcontentloaded" });
  const fallback = page.getByTestId("journey-fallback");
  await expect(fallback).toBeVisible({ timeout: 30_000 });
  await expect(fallback).toContainText("Woven overview");
  await expect(fallback.locator("[data-node-key]")).toHaveCount(7);
  await page.getByRole("tab", { name: "Graph" }).click();
  await expect(page.locator('svg[role="img"]')).toBeVisible();
  await page.getByRole("tab", { name: "Outline" }).click();
  await expect(page.getByRole("table")).toBeVisible();
});
