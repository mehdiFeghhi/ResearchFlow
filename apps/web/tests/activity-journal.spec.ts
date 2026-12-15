import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

async function gotoStable(
  page: import("@playwright/test").Page,
  url: string
): Promise<void> {
  await page.goto(url);
  await page.waitForLoadState("networkidle").catch(() => undefined);
}


/**
 * M8 — real browser acceptance for the context-aware Research Work Journal.
 *
 * Real PostgreSQL, real Next.js routes, no mocked session responses. The
 * assertions check the user-visible timer, journal, review state, project/task
 * summaries, reports, and cross-Workspace rejection.
 */
test.use({ locale: "en-US" });
test.describe.configure({ mode: "serial" });

const prisma = new PrismaClient();
const run = randomUUID().slice(0, 8);
const password = "m8-e2e-password";
const email = `m8-e2e-${run}@example.com`;
const outsiderEmail = `m8-e2e-out-${run}@example.com`;

let userId: string;
let workspaceId: string;
let projectId: string;
let taskId: string;
let paperId: string;
let outsiderId: string;
let outsiderWorkspaceId: string;
let sessionId = "";

test.beforeAll(async () => {
  const hash = await bcrypt.hash(password, 10);
  const owner = await prisma.user.create({
    data: {
      email,
      name: `M8 E2E ${run}`,
      passwordHash: hash,
      memberships: {
        create: { role: "owner", workspace: { create: { name: `M8 E2E ${run}` } } }
      }
    },
    include: { memberships: true }
  });
  userId = owner.id;
  workspaceId = owner.memberships[0]!.workspaceId;

  const project = await prisma.project.create({
    data: { workspaceId, name: `M8 Project ${run}`, createdById: userId }
  });
  projectId = project.id;
  const task = await prisma.researchTask.create({
    data: {
      workspaceId,
      projectId,
      title: `M8 Task ${run}`,
      status: "IN_PROGRESS",
      createdById: userId,
      createdByNameSnapshot: "M8 E2E"
    }
  });
  taskId = task.id;
  await prisma.taskAssignment.create({
    data: {
      workspaceId,
      taskId,
      assigneeId: userId,
      assigneeNameSnapshot: "M8 E2E",
      assignedById: userId,
      assignedByNameSnapshot: "M8 E2E"
    }
  });

  const paper = await prisma.paper.create({
    data: {
      title: `M8 Paper ${run}`,
      authors: ["M8 Author"],
      source: "manual"
    }
  });
  paperId = paper.id;
  await prisma.workspacePaper.create({
    data: { workspaceId, paperId, importedById: userId }
  });
  await prisma.libraryResource.create({
    data: {
      workspaceId,
      paperId,
      category: "PAPER",
      title: paper.title,
      ownerId: userId,
      ownerNameSnapshot: "M8 E2E",
      accessScope: "WORKSPACE",
      state: "ACTIVE"
    }
  });

  const outsider = await prisma.user.create({
    data: {
      email: outsiderEmail,
      name: `M8 Outsider ${run}`,
      passwordHash: hash,
      memberships: {
        create: { role: "owner", workspace: { create: { name: `M8 Outsider ${run}` } } }
      }
    },
    include: { memberships: true }
  });
  outsiderId = outsider.id;
  outsiderWorkspaceId = outsider.memberships[0]!.workspaceId;
});

test.afterAll(async () => {
  for (const workspace of [workspaceId, outsiderWorkspaceId]) {
    if (workspace) await prisma.workspace.delete({ where: { id: workspace } }).catch(() => undefined);
  }
  for (const user of [userId, outsiderId]) {
    if (user) await prisma.user.delete({ where: { id: user } }).catch(() => undefined);
  }
  await prisma.$disconnect();
});

async function signIn(page: import("@playwright/test").Page, address: string) {
  await gotoStable(page, "/login");
  await page.getByPlaceholder("Email").fill(address);
  await page.getByPlaceholder("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.waitForLoadState("networkidle").catch(() => undefined);
}

test("context-aware timer, journal, review, summaries and reports", async ({ page }) => {
  await signIn(page, email);

  // Context-aware start from a Project.
  await gotoStable(page, `/w/${workspaceId}/projects/${projectId}`);
  await page.getByRole("button", { name: "Start activity" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByTestId("activity-start-description").fill("Reading methodology");
  await expect(dialog.getByTestId("activity-start-project")).toHaveValue(projectId);
  await dialog.getByTestId("activity-start-submit").click();

  const timer = page.getByTestId("activity-timer");
  await expect(timer).toHaveAttribute("data-state", "RUNNING");
  await expect(timer.getByTestId("activity-timer-elapsed")).toContainText(/\d{2}:\d{2}:\d{2}/);

  // Opening the assigned Task produces a context suggestion; accepting it
  // switches the current activity (never silently).
  await gotoStable(page, `/w/${workspaceId}/work/tasks?task=${taskId}`);
  const suggestion = page.getByTestId("activity-context-suggestion");
  await expect(suggestion).toBeVisible({ timeout: 15_000 });
  await suggestion.getByRole("button", { name: "Switch activity" }).click();
  await expect(page.getByTestId("activity-timer")).toContainText(`M8 Task ${run}`, {
    timeout: 15_000
  });

  // Opening a Paper attaches it as related context instead of replacing the Task.
  await gotoStable(page, `/papers/${paperId}`);
  const paperSuggestion = page.getByTestId("activity-context-suggestion");
  await expect(paperSuggestion).toBeVisible({ timeout: 15_000 });
  await paperSuggestion.getByRole("button", { name: "Attach as context" }).click();
  await expect(page.getByTestId("activity-timer")).toBeVisible();

  // Refresh: the timer is server-authoritative and survives.
  await page.reload();
  await expect(page.getByTestId("activity-timer")).toHaveAttribute("data-state", "RUNNING");
  await expect(page.getByTestId("activity-timer-elapsed")).toContainText(/\d{2}:\d{2}:\d{2}/);

  // Pause and resume.
  await page.getByTestId("activity-timer").getByRole("button", { name: "Pause" }).click();
  await expect(page.getByTestId("activity-timer")).toHaveAttribute("data-state", "PAUSED");
  await page.getByTestId("activity-timer").getByRole("button", { name: "Resume" }).click();
  await expect(page.getByTestId("activity-timer")).toHaveAttribute("data-state", "RUNNING");

  // Stop and verify the canonical session + context rows.
  await page.getByTestId("activity-timer").getByRole("button", { name: "Stop" }).click();
  await expect(page.getByRole("button", { name: "Start activity" })).toBeVisible();

  const stopped = await prisma.activitySession.findFirst({
    where: { workspaceId, description: "Reading methodology" },
    include: { contexts: true }
  });
  expect(stopped).not.toBeNull();
  expect(stopped!.endedAt).not.toBeNull();
  expect(stopped!.taskId).toBe(taskId);
  expect(stopped!.source).toBe("CONTEXT_ASSISTED");
  expect(stopped!.reviewStatus).toBe("PENDING_REVIEW");
  expect(stopped!.contexts.some((context) => context.contextType === "PAPER" && context.contextId === paperId)).toBe(true);
  sessionId = stopped!.id;

  // Activity journal: the session is visible and can be confirmed.
  await gotoStable(page, `/w/${workspaceId}/activity`);
  await expect(page.getByTestId("activity-journal")).toBeVisible();
  const row = page.getByTestId("activity-row").filter({ hasText: "Reading methodology" });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Confirm" }).click();
  await expect(row.getByText("Confirmed")).toBeVisible({ timeout: 15_000 });

  // Manual entry through the duration mode.
  const manual = page.getByTestId("manual-entry-form");
  await manual.getByLabel("Description").fill("Manual literature review");
  await manual.getByLabel("Hours").fill("1");
  await manual.getByLabel("Minutes").fill("15");
  await manual.getByLabel("Assigned task").selectOption(taskId);
  await manual.getByRole("button", { name: "Add entry" }).click();
  const manualRow = page.getByTestId("activity-row").filter({ hasText: "Manual literature review" });
  await expect(manualRow).toBeVisible({ timeout: 15_000 });
  await expect(manualRow.getByText("1h 15m")).toBeVisible();

  // Correct the manual entry and verify the change persists.
  await manualRow.getByRole("button", { name: "Edit" }).click();
  const editDialog = page.getByRole("dialog");
  await editDialog.getByLabel("Description").fill("Manual literature review corrected");
  await editDialog.getByRole("button", { name: "Save changes" }).click();
  const corrected = page
    .getByTestId("activity-row")
    .filter({ hasText: "Manual literature review corrected" });
  await expect(corrected).toBeVisible({ timeout: 15_000 });

  // Delete the corrected entry and verify it leaves the journal.
  await corrected.getByRole("button", { name: "Delete" }).click();
  await expect(
    page.getByTestId("activity-row").filter({ hasText: "Manual literature review corrected" })
  ).toHaveCount(0, { timeout: 15_000 });

  // Project and Task summaries derive from canonical sessions.
  await gotoStable(page, `/w/${workspaceId}/projects/${projectId}`);
  const projectSummary = page.getByTestId("project-activity-summary");
  await expect(projectSummary).toBeVisible();
  await expect(projectSummary).toContainText("Recorded");
  await expect(projectSummary).toContainText(`M8 Task ${run}`);

  await gotoStable(page, `/w/${workspaceId}/work/tasks?task=${taskId}`);
  const taskSummary = page.getByTestId("task-activity-summary");
  await expect(taskSummary).toBeVisible();
  await expect(taskSummary).toContainText("Recorded");

  // Reports: project scope, totals, and CSV export link.
  await gotoStable(page, `/w/${workspaceId}/activity/reports`);
  await page.getByTestId("report-scope").selectOption("project");
  await page.getByTestId("report-project").selectOption(projectId);
  await expect(page.getByTestId("report-apply")).toBeEnabled({ timeout: 15_000 });
  await page.getByTestId("report-apply").click();
  await expect(page.getByTestId("report-totals")).toBeVisible();
  await expect(page.getByTestId("report-totals")).toContainText("Recorded");
  await expect(page.getByRole("link", { name: "Export CSV" })).toHaveAttribute(
    "href",
    /reports\/export/
  );
});

test("another Workspace cannot read the session or record time against it", async ({
  browser
}) => {
  expect(sessionId).not.toBe("");
  const context = await browser.newContext({ locale: "en-US" });
  const outsider = await context.newPage();
  try {
    await signIn(outsider, outsiderEmail);
    const direct = await outsider.request.get(
      `/api/w/${outsiderWorkspaceId}/activity/sessions/${sessionId}`
    );
    expect(direct.status()).toBe(404);

    const crossProject = await outsider.request.post(
      `/api/w/${outsiderWorkspaceId}/activity/timer/start`,
      { data: { projectId, description: "Cross workspace" } }
    );
    expect(crossProject.status()).toBe(404);

    const crossReport = await outsider.request.get(
      `/api/w/${outsiderWorkspaceId}/activity/reports?scope=project&projectId=${projectId}`
    );
    expect(crossReport.status()).toBe(404);
  } finally {
    await context.close();
  }
});
