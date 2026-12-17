import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "./stable-test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";
import { addJourneyNode, createJourneyPath } from "../lib/journey";

test.use({ locale: "en-US" });
test.describe.configure({ mode: "serial" });
test.setTimeout(150_000);

const password = "theme-system-e2e-password-123";
const run = randomUUID().slice(0, 8);
const ownerEmail = `theme-owner-${run}@example.com`;
const memberEmail = `theme-member-${run}@example.com`;
const sourcePrefix = `theme-system-${run}`;
const baseURL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000";

let workspaceId = "";
let ownerId = "";
let memberId = "";
let paper1Id = "";
let paper2Id = "";
let reportId = "";
let topicId = "";
let taskId = "";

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
        create: { role: "owner", workspace: { create: { name: `Theme System ${run}` } } }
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

  const makePaper = async (label: string) => {
    const paper = await prisma.paper.create({
      data: {
        title: `Theme System ${label} ${run}`,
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
  paper1Id = await makePaper("Focal Paper");
  paper2Id = await makePaper("Related Paper");
  await prisma.paperRelationship.create({
    data: {
      sourcePaperId: paper1Id,
      targetPaperId: paper2Id,
      type: "CITES",
      sourceProvider: "fixture",
      derivationMethod: "fixture_seed",
      evidence: { fixture: run }
    }
  });
  const topic = await prisma.topic.create({
    data: {
      workspaceId,
      name: `Theme System Topic ${run}`,
      slug: `theme-system-topic-${run}`,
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
      title: `Theme System Shared Report ${run}`,
      body: "A shared canonical report reached by two researcher paths.",
      status: "PUBLISHED",
      visibility: "WORKSPACE",
      publishedAt: new Date()
    }
  });
  reportId = report.id;
  const task = await prisma.researchTask.create({
    data: {
      workspaceId,
      title: `Theme System Task ${run}`,
      createdById: ownerId,
      createdByNameSnapshot: "Dr. Ava Kian"
    }
  });
  taskId = task.id;

  const ownerActor = actor(ownerId, ownerEmail, "Dr. Ava Kian");
  const memberActor = actor(memberId, memberEmail, "Dr. Lina Moradi");
  const pathA = await createJourneyPath(
    { workspaceId, actor: ownerActor, name: "Ava Path" },
    prisma
  );
  const pathB = await createJourneyPath(
    { workspaceId, actor: memberActor, name: "Lina Path" },
    prisma
  );
  for (const [entityType, entityId] of [
    ["TOPIC", topicId],
    ["PAPER", paper1Id],
    ["REPORT", reportId],
    ["TASK", taskId]
  ] as const) {
    await addJourneyNode({ workspaceId, actor: ownerActor, pathId: pathA.id, entityType, entityId }, prisma);
  }
  for (const [entityType, entityId] of [
    ["PAPER", paper1Id],
    ["REPORT", reportId],
    ["PAPER", paper2Id]
  ] as const) {
    await addJourneyNode({ workspaceId, actor: memberActor, pathId: pathB.id, entityType, entityId }, prisma);
  }
});

test.afterAll(async () => {
  if (workspaceId) {
    await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
  }
  await prisma.user
    .deleteMany({ where: { id: { in: [ownerId, memberId] } } })
    .catch(() => undefined);
  await prisma.paper.deleteMany({ where: { source: sourcePrefix } }).catch(() => undefined);
  await prisma.$disconnect();
});

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByPlaceholder("Email").fill(ownerEmail);
  await page.getByPlaceholder("Password").fill(password);
  await page.getByRole("button", { name: /^Sign in$/ }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });
  await page.waitForLoadState("networkidle").catch(() => undefined);
}

test("defaults to System, follows the OS preference and pre-renders the cookie theme", async ({
  page,
  context
}) => {
  await context.clearCookies();
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/login");
  await expect
    .poll(() => page.evaluate(() => document.documentElement.getAttribute("data-theme")))
    .toBe("light");
  expect(
    await page.evaluate(() => document.documentElement.getAttribute("data-theme-preference"))
  ).toBe("system");

  await page.emulateMedia({ colorScheme: "dark" });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.getAttribute("data-theme")))
    .toBe("dark");

  // Server-rendered HTML already carries the persisted cookie theme, so the
  // first paint is correct before hydration.
  const response = await context.request.get(`${baseURL}/login`, {
    headers: { cookie: "RF_THEME=light" }
  });
  expect(response.ok()).toBe(true);
  const html = await response.text();
  expect(html).toContain('data-theme="light"');
  expect(html).toContain('data-theme-preference="light"');
  expect(html).toContain("prefers-color-scheme: light");
});

test("Settings General appearance control switches immediately, persists locally and on the account", async ({
  page,
  context
}) => {
  await signIn(page);
  await page.goto("/settings/general");
  const group = page.getByTestId("appearance-options");
  await expect(group).toBeVisible();
  await expect(group.getByRole("radio")).toHaveCount(3);
  await expect(page.getByTestId("appearance-current")).toContainText("Current appearance");

  await page.getByTestId("appearance-option-light").check();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.getAttribute("data-theme")))
    .toBe("light");
  await expect
    .poll(() => page.evaluate(() => document.cookie))
    .toContain("RF_THEME=light");
  await expect
    .poll(
      async () =>
        (
          await prisma.user.findUniqueOrThrow({
            where: { id: ownerId },
            select: { preferredTheme: true }
          })
        ).preferredTheme
    )
    .toBe("light");
  await expect(page.getByTestId("appearance-current")).toContainText("Light");

  await page.reload();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.getAttribute("data-theme")))
    .toBe("light");

  await page.getByTestId("appearance-option-dark").check();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.getAttribute("data-theme")))
    .toBe("dark");
  await expect
    .poll(() => page.evaluate(() => document.cookie))
    .toContain("RF_THEME=dark");

  // Explicit Dark is not overridden by an OS light preference.
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForTimeout(250);
  expect(await page.evaluate(() => document.documentElement.getAttribute("data-theme"))).toBe("dark");

  await page.getByTestId("appearance-option-system").check();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.getAttribute("data-theme")))
    .toBe("light");
  await expect
    .poll(
      async () =>
        (
          await prisma.user.findUniqueOrThrow({
            where: { id: ownerId },
            select: { preferredTheme: true }
          })
        ).preferredTheme
    )
    .toBeNull();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.getAttribute("data-theme")))
    .toBe("dark");

  // A fresh sign-in receives the persisted account appearance preference.
  await page.emulateMedia({ colorScheme: "dark" });
  await page.getByTestId("appearance-option-light").check();
  await expect
    .poll(
      async () =>
        (
          await prisma.user.findUniqueOrThrow({
            where: { id: ownerId },
            select: { preferredTheme: true }
          })
        ).preferredTheme
    )
    .toBe("light");
  await page.evaluate(() => {
    document.cookie = "RF_THEME=; path=/; max-age=0";
  });
  await context.clearCookies();
  await signIn(page);
  await expect
    .poll(() => page.evaluate(() => document.cookie))
    .toContain("RF_THEME=light");
});

test("System OS change updates Journey and Galaxy in place without losing state", async ({
  page,
  context
}) => {
  await prisma.user.update({ where: { id: ownerId }, data: { preferredTheme: null } });
  await page.emulateMedia({ colorScheme: "light" });
  await context.clearCookies();
  await signIn(page);
  await context.addCookies([
    { name: "RF_THEME", value: "system", url: baseURL },
    { name: "NEXT_LOCALE", value: "en", url: baseURL }
  ]);
  await page.goto(`/w/${workspaceId}/journey?entityType=REPORT&entityId=${reportId}`);
  await page.locator('[data-testid="journey-experience"]').first().waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForFunction(
    () => {
      const host = document.querySelector('[data-testid="journey-atlas-host"]') as HTMLElement | null;
      return host?.dataset.journeyState === "ready" && Number(host.dataset.journeyDrawCalls ?? "0") > 0;
    },
    undefined,
    { timeout: 30_000 }
  );
  await page.waitForTimeout(1400);
  const journeyBefore = await page.evaluate(() => {
    const host = document.querySelector('[data-testid="journey-atlas-host"]') as HTMLElement | null;
    return {
      theme: document.documentElement.getAttribute("data-theme"),
      distance: host?.dataset.journeyCameraDistance ?? null,
      label: document.querySelector('[data-testid="journey-selected-label"]')?.textContent?.trim() ?? ""
    };
  });
  expect(journeyBefore.theme).toBe("light");
  expect(journeyBefore.label).toContain(`Theme System Shared Report ${run}`);

  await page.emulateMedia({ colorScheme: "dark" });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.getAttribute("data-theme")))
    .toBe("dark");
  await page.waitForTimeout(1200);
  const journeyAfter = await page.evaluate(() => {
    const host = document.querySelector('[data-testid="journey-atlas-host"]') as HTMLElement | null;
    const label = document.querySelector('[data-testid="journey-selected-label"]') as HTMLElement | null;
    return {
      theme: document.documentElement.getAttribute("data-theme"),
      distance: host?.dataset.journeyCameraDistance ?? null,
      context: host?.dataset.journeyContext ?? null,
      labelOpacity: label?.style.opacity ?? null,
      label: label?.textContent?.trim() ?? ""
    };
  });
  expect(journeyAfter.theme).toBe("dark");
  expect(journeyAfter.context).toBe("ok");
  expect(journeyAfter.distance).toBe(journeyBefore.distance);
  expect(journeyAfter.labelOpacity).not.toBe("0");
  expect(journeyAfter.label).toContain(`Theme System Shared Report ${run}`);

  await page.goto(`/w/${workspaceId}/galaxy?paperId=${paper1Id}&origin=library`);
  await page.locator('[data-testid="galaxy-explorer"]').first().waitFor({ state: "visible", timeout: 30_000 });
  await page.locator('[data-testid="galaxy-stage"]').waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForTimeout(1500);
  await page.locator(`[data-testid="galaxy-list-node-${paper2Id}"]`).click();
  await expect(page.getByTestId("galaxy-inspector-title")).toContainText(`Theme System Related Paper ${run}`);
  const galaxyBefore = await page.evaluate(() => ({
    theme: document.documentElement.getAttribute("data-theme"),
    paperId: document.querySelector('[data-testid="galaxy-explorer"]')?.getAttribute("data-paper-id"),
    title: document.querySelector('[data-testid="galaxy-inspector-title"]')?.textContent?.trim()
  }));
  expect(galaxyBefore.theme).toBe("dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.getAttribute("data-theme")))
    .toBe("light");
  await page.waitForTimeout(900);
  const galaxyAfter = await page.evaluate(() => ({
    theme: document.documentElement.getAttribute("data-theme"),
    paperId: document.querySelector('[data-testid="galaxy-explorer"]')?.getAttribute("data-paper-id"),
    title: document.querySelector('[data-testid="galaxy-inspector-title"]')?.textContent?.trim(),
    canvas: Boolean(document.querySelector('[data-testid="galaxy-canvas"] canvas'))
  }));
  expect(galaxyAfter.theme).toBe("light");
  expect(galaxyAfter.paperId).toBe(galaxyBefore.paperId);
  expect(galaxyAfter.title).toBe(galaxyBefore.title);
  expect(galaxyAfter.canvas).toBe(true);
});
