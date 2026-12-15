import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";

async function gotoStable(
  page: import("@playwright/test").Page,
  url: string
): Promise<void> {
  await page.goto(url);
  await page.waitForLoadState("networkidle").catch(() => undefined);
}


/**
 * Time tracking UX acceptance: Task-integrated timer, shell persistence,
 * duplicate prevention, pause/resume/stop, manual entry validation and
 * reporting overview.
 */
test.use({ locale: "en-US" });
test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

const password = "time-ux-password-123";
const run = randomUUID().slice(0, 8);
const email = `time-ux-${run}@example.com`;
const taskTitle = `Time UX Task ${run}`;

let userId = "";
let workspaceId = "";
let taskId = "";

test.beforeAll(async () => {
  const hash = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({
    data: {
      email,
      name: "Time UX Owner",
      passwordHash: hash,
      memberships: {
        create: { role: "owner", workspace: { create: { name: `Time UX ${run}` } } }
      }
    },
    include: { memberships: true }
  });
  userId = user.id;
  workspaceId = user.memberships[0]!.workspaceId;
  const task = await prisma.researchTask.create({
    data: {
      workspaceId,
      title: taskTitle,
      status: "IN_PROGRESS",
      createdById: userId,
      createdByNameSnapshot: "Time UX Owner",
      assignments: {
        create: {
          assigneeId: userId,
          assigneeMembershipId: user.memberships[0]!.id,
          assigneeNameSnapshot: "Time UX Owner",
          assignedById: userId,
          assignedByNameSnapshot: "Time UX Owner"
        }
      }
    }
  });
  taskId = task.id;
});

test.afterAll(async () => {
  if (workspaceId) {
    await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
  }
  if (userId) {
    await prisma.user.deleteMany({ where: { id: userId } }).catch(() => undefined);
  }
  await prisma.$disconnect();
});

async function signIn(page: Page) {
  await gotoStable(page, "/login");
  await page.getByPlaceholder(/email/i).fill(email);
  await page.getByPlaceholder(/password/i).fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });
  await page.waitForLoadState("networkidle").catch(() => undefined);
}

test("starts from a task, keeps one timer, and records canonical time", async ({ page }) => {
  await signIn(page);
  await gotoStable(page, `/w/${workspaceId}/work/tasks?task=${taskId}`);
  await expect(page.getByTestId("task-timer-control")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("task-start-timer").click();

  const timer = page.getByTestId("activity-timer");
  await expect(timer).toHaveAttribute("data-state", "RUNNING", { timeout: 15_000 });
  await expect(timer.getByTestId("activity-timer-elapsed")).toContainText(/\d{2}:\d{2}:\d{2}/);
  await expect(page.getByTestId("activity-start-trigger")).toHaveCount(0);
  await expect(page.getByTestId("task-timer-description")).toHaveValue(taskTitle, {
    timeout: 15_000
  });

  // A second timer cannot be started through the canonical API while one runs.
  const duplicate = await page.request.post(
    `/api/w/${workspaceId}/activity/timer/start`,
    { data: { description: "Duplicate timer attempt", taskId } }
  );
  expect([409, 400]).toContain(duplicate.status());

  // Server-authoritative timer survives a refresh.
  await page.reload();
  await expect(page.getByTestId("activity-timer")).toHaveAttribute("data-state", "RUNNING", {
    timeout: 20_000
  });

  await page.getByTestId("activity-timer").getByRole("button", { name: "Pause" }).click();
  await expect(page.getByTestId("activity-timer")).toHaveAttribute("data-state", "PAUSED", {
    timeout: 15_000
  });
  await page.getByTestId("activity-timer").getByRole("button", { name: "Resume" }).click();
  await expect(page.getByTestId("activity-timer")).toHaveAttribute("data-state", "RUNNING", {
    timeout: 15_000
  });
  await page.getByTestId("activity-timer").getByRole("button", { name: "Stop" }).click();
  await expect(page.getByTestId("activity-start-trigger")).toBeVisible({ timeout: 15_000 });

  const stopped = await prisma.activitySession.findFirst({
    where: { workspaceId, taskId, endedAt: { not: null } },
    orderBy: { startedAt: "desc" }
  });
  expect(stopped).not.toBeNull();
  expect(stopped!.source).toBe("TIMER");
  expect(stopped!.reviewStatus).toBe("PENDING_REVIEW");
  expect(stopped!.projectId).toBeNull();
});

test("manual entries validate input and appear in the journal and reports", async ({
  page
}) => {
  await signIn(page);
  await gotoStable(page, `/w/${workspaceId}/activity`);
  await expect(page.getByTestId("activity-workspace")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("activity-journal")).toBeVisible();

  // The task timer session from the previous test is listed.
  const timerRow = page.getByTestId("activity-row").filter({ hasText: taskTitle });
  await expect(timerRow.first()).toBeVisible({ timeout: 15_000 });
  await expect(timerRow.first()).toContainText("Timer");

  // Invalid duration is rejected with a clear message.
  const manual = page.getByTestId("manual-entry-form");
  await manual.getByLabel("Description").fill("Invalid zero duration");
  await manual.getByLabel("Hours").fill("0");
  await manual.getByLabel("Minutes").fill("0");
  await manual.getByRole("button", { name: "Add entry" }).click();
  await expect(
    page.locator('[role="alert"]').filter({ hasText: /duration/i }).first()
  ).toBeVisible({ timeout: 10_000 });

  // Valid manual entry is created and persisted after refresh.
  await manual.getByLabel("Description").fill("Manual UX entry");
  await manual.getByLabel("Hours").fill("0");
  await manual.getByLabel("Minutes").fill("30");
  await manual.getByLabel("Assigned task").selectOption(taskId);
  await manual.getByRole("button", { name: "Add entry" }).click();
  const manualRow = page.getByTestId("activity-row").filter({ hasText: "Manual UX entry" });
  await expect(manualRow).toBeVisible({ timeout: 15_000 });
  await expect(manualRow).toContainText("30m");
  await expect(manualRow).toContainText("Manual");
  await page.reload();
  await expect(
    page.getByTestId("activity-row").filter({ hasText: "Manual UX entry" }).first()
  ).toBeVisible({ timeout: 15_000 });

  // Reports overview exposes today, this week and total tracked time.
  await gotoStable(page, `/w/${workspaceId}/activity/reports`);
  const overview = page.getByTestId("report-overview");
  await expect(overview).toBeVisible({ timeout: 20_000 });
  await expect(overview).toContainText("Today");
  await expect(overview).toContainText("This week");
  await expect(overview).toContainText("Total tracked");
  await page.getByTestId("report-quick-presets").getByRole("button", { name: "All time" }).click();
  await expect(page.getByTestId("report-totals")).toContainText("Recorded", { timeout: 15_000 });
});

test("mobile shell keeps the active timer visible without overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await gotoStable(page, `/w/${workspaceId}/activity`);
  await page.getByTestId("activity-open-start").click();
  const dialog = page.getByTestId("activity-start-dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByTestId("activity-start-description").fill("Mobile timer session");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.getByTestId("activity-open-start").click();
  await dialog.getByTestId("activity-start-description").fill("Mobile timer session");
  await dialog.getByTestId("activity-start-submit").click();
  await expect(page.getByTestId("activity-timer")).toBeVisible({ timeout: 15_000 });
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
  await page.getByTestId("activity-timer").getByRole("button", { name: "Stop" }).click();
  await expect(page.getByTestId("activity-start-trigger")).toBeVisible({ timeout: 15_000 });
});
