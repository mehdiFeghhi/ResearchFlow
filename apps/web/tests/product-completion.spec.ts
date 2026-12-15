import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { expect, test, type Page } from "@playwright/test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";
import { createJourney, createJourneyPath } from "../lib/journey";

/**
 * Product completion acceptance: the canonical workspace lifecycle, member
 * management, Journey edit/archive and path rename/recolor surfaces that were
 * previously reachable only through direct API calls, plus platform-admin
 * invitation resend and session revocation.
 */
test.use({ locale: "en-US" });
test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

const password = "completion-e2e-password-123";
const run = randomUUID().slice(0, 8);
const ownerEmail = `completion-owner-${run}@example.com`;
const memberEmail = `completion-member-${run}@example.com`;
const adminEmail = `completion-admin-${run}@example.com`;
const targetEmail = `completion-target-${run}@example.com`;
const inviteEmail = `completion-invite-${run}@example.com`;

let ownerId = "";
let memberId = "";
let adminId = "";
let targetId = "";
let workspaceId = "";
let journeyId = "";
let pathId = "";
let renamedWorkspace = "";
let paperId = "";
let paperTitle = "";
let siteServer: Server;
let siteUrl = "";

async function gotoStable(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.waitForLoadState("networkidle").catch(() => undefined);
}

async function signIn(page: Page, email: string): Promise<void> {
  await gotoStable(page, "/login");
  await page.getByPlaceholder(/email/i).fill(email);
  await page.getByPlaceholder(/password/i).fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });
  await page.waitForLoadState("networkidle").catch(() => undefined);
}

test.beforeAll(async () => {
  const hash = await bcrypt.hash(password, 10);
  const owner = await prisma.user.create({
    data: {
      email: ownerEmail,
      name: "Completion Owner",
      emailVerifiedAt: new Date(),
      passwordHash: hash,
      memberships: {
        create: { role: "owner", workspace: { create: { name: `Completion Workspace ${run}` } } }
      }
    },
    include: { memberships: true }
  });
  ownerId = owner.id;
  workspaceId = owner.memberships[0]!.workspaceId;

  const member = await prisma.user.create({
    data: {
      email: memberEmail,
      name: memberEmail,
      emailVerifiedAt: new Date(),
      passwordHash: hash,
      memberships: { create: { workspaceId, role: "member" } }
    }
  });
  memberId = member.id;

  const admin = await prisma.user.create({
    data: {
      email: adminEmail,
      name: "Completion Admin",
      emailVerifiedAt: new Date(),
      platformRole: "PLATFORM_ADMIN",
      passwordHash: hash,
      memberships: { create: { workspaceId, role: "member" } }
    }
  });
  adminId = admin.id;

  const target = await prisma.user.create({
    data: {
      email: targetEmail,
      name: "Completion Target",
      emailVerifiedAt: new Date(),
      passwordHash: hash,
      memberships: { create: { workspaceId, role: "member" } }
    }
  });
  targetId = target.id;

  const actor = { id: ownerId, email: ownerEmail, name: "Completion Owner" };
  const journey = await createJourney(
    {
      workspaceId,
      actor,
      name: `Initial Journey ${run}`,
      description: "Original journey description."
    },
    prisma
  );
  journeyId = journey.id;
  const path = await createJourneyPath(
    { workspaceId, actor, name: `Owner Path ${run}`, journeyId },
    prisma
  );
  pathId = path.id;

  paperTitle = `Completion Paper ${run}`;
  const paper = await prisma.paper.create({
    data: {
      title: paperTitle,
      authors: ["Completion Author"],
      source: "manual"
    }
  });
  paperId = paper.id;
  await prisma.workspacePaper.create({
    data: { workspaceId, paperId, importedById: ownerId }
  });
  await prisma.libraryResource.create({
    data: {
      workspaceId,
      paperId,
      category: "PAPER",
      title: paperTitle,
      ownerId,
      ownerNameSnapshot: "Completion Owner",
      accessScope: "WORKSPACE"
    }
  });

  siteServer = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/article") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end(
        `<!doctype html><html lang="en"><head><title>Completion Website Article</title><meta name="description" content="Website report provenance fixture"></head><body><article><h1>Completion Website Article</h1><p>This website article is studied alongside a PDF inside one Research Journey.</p><p>Second paragraph for annotation and report provenance checks.</p></article></body></html>`
      );
      return;
    }
    response.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
    response.end("not found");
  });
  await new Promise<void>((resolve) => siteServer.listen(0, "127.0.0.1", resolve));
  const address = siteServer.address();
  if (typeof address !== "object" || !address) throw new Error("no site address");
  siteUrl = `http://127.0.0.1:${address.port}`;
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => siteServer?.close(() => resolve()));
  await prisma.emailDelivery
    .deleteMany({ where: { recipientEmail: inviteEmail.toLowerCase() } })
    .catch(() => undefined);
  if (workspaceId) await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
  for (const id of [ownerId, memberId, adminId, targetId]) {
    if (id) await prisma.user.deleteMany({ where: { id } }).catch(() => undefined);
  }
  await prisma.$disconnect();
});

test("owner manages members, workspace lifecycle and Journey/path editing; member sees read-only rules", async ({
  browser,
  page
}) => {
  await signIn(page, ownerEmail);

  // Member list is rendered once, localized, and role changes use the owner rule.
  await gotoStable(page, "/settings/members");
  const membersCard = page.locator("form[action='/api/members/invitations'] + section > div").first();
  await expect(membersCard.getByText(memberEmail)).toHaveCount(1);
  const memberRow = membersCard.locator("div").filter({ hasText: memberEmail }).last();
  await memberRow.locator("select").selectOption("admin");
  await expect
    .poll(async () =>
      (await prisma.workspaceMembership.findUnique({
        where: { workspaceId_userId: { workspaceId, userId: memberId } },
        select: { role: true }
      }))?.role
    )
    .toBe("admin");

  // Workspace rename, archive and restore are wired to the canonical API.
  await gotoStable(page, `/w/${workspaceId}/settings`);
  renamedWorkspace = `Renamed Workspace ${run}`;
  await page.getByTestId("workspace-name-input").fill(renamedWorkspace);
  await page.getByTestId("workspace-rename-submit").click();
  await expect(page.getByTestId("workspace-settings-message")).toContainText("updated");
  await expect
    .poll(async () =>
      (await prisma.workspace.findUnique({ where: { id: workspaceId }, select: { name: true } }))?.name
    )
    .toBe(renamedWorkspace);

  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByTestId("workspace-archive").click();
  await expect(page.getByText("This Workspace is archived", { exact: false }).first()).toBeVisible({
    timeout: 15_000
  });
  expect((await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId } })).status).toBe(
    "ARCHIVED"
  );
  await gotoStable(page, `/w/${workspaceId}/settings`);
  await expect(page.getByTestId("workspace-restore")).toBeVisible();
  await expect(page.getByText("Archived — read-only")).toBeVisible();

  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByTestId("workspace-restore").click();
  await expect(page.getByTestId("workspace-archive")).toBeVisible({ timeout: 15_000 });
  expect((await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId } })).status).toBe(
    "ACTIVE"
  );

  // Journey rename/description and archive/restore.
  await gotoStable(page, `/w/${workspaceId}/journey`);
  await page.getByTestId("journey-selector-trigger").click();
  await page.getByTestId("journey-edit-trigger").click();
  const updatedJourneyName = `Edited Journey ${run}`;
  await page.getByTestId("journey-edit-name").fill(updatedJourneyName);
  await page.getByTestId("journey-edit-description").fill("Updated journey description.");
  await page.getByTestId("journey-edit-submit").click();
  await expect(page.getByTestId("journey-edit-form")).toHaveCount(0, { timeout: 15_000 });
  await expect.poll(async () => (await prisma.journey.findUnique({ where: { id: journeyId } }))?.name).toBe(
    updatedJourneyName
  );

  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByTestId("journey-archive-toggle").click();
  await expect(page.getByText("This Journey is archived and read-only.")).toBeVisible({
    timeout: 15_000
  });
  expect((await prisma.journey.findUniqueOrThrow({ where: { id: journeyId } })).archivedAt).not.toBeNull();
  await page.getByTestId("journey-archive-toggle").click();
  await expect
    .poll(async () => (await prisma.journey.findUniqueOrThrow({ where: { id: journeyId } })).archivedAt)
    .toBeNull();
  await page.keyboard.press("Escape");

  // Path rename and thread color in the manage view.
  await gotoStable(page, `/w/${workspaceId}/journey`);
  await page.getByTestId("journey-manage").click();
  await page.getByRole("button", { name: new RegExp(`Owner Path ${run}`) }).first().click();
  await page.getByTestId("journey-path-edit-trigger").click();
  const updatedPathName = `Renamed Path ${run}`;
  await page.getByTestId("journey-path-edit-name").fill(updatedPathName);
  await page.getByTestId("journey-path-edit-color").selectOption("rose");
  await page.getByTestId("journey-path-edit-submit").click();
  await expect.poll(async () => {
    const row = await prisma.journeyPath.findUnique({
      where: { id: pathId },
      select: { name: true, colorKey: true }
    });
    return row ? `${row.name}:${row.colorKey}` : "";
  }).toBe(`${updatedPathName}:rose`);
  await gotoStable(page, `/w/${workspaceId}/journey`);
  await page.getByTestId("journey-manage").click();
  await expect(page.getByRole("heading", { name: updatedPathName })).toBeVisible();

  // A non-owner sees the Workspace settings read-only explanation and no owner controls.
  const memberContext = await browser.newContext({ locale: "en-US" });
  const memberPage = await memberContext.newPage();
  await signIn(memberPage, memberEmail);
  await gotoStable(memberPage, `/w/${workspaceId}/settings`);
  await expect(memberPage.getByText("Only the Workspace owner can rename", { exact: false })).toBeVisible();
  await expect(memberPage.getByTestId("workspace-name-input")).toHaveCount(0);
  const denied = await memberPage.request.patch(`/api/w/${workspaceId}`, {
    data: { name: "Should Not Apply" }
  });
  expect(denied.status()).toBe(403);
  await memberContext.close();
});

test("platform admin resends invitations, revokes sessions and reports email health", async ({
  browser,
  page,
  request
}) => {
  const unauthenticated = await request.post("/api/admin/invitations/any/resend");
  expect(unauthenticated.status()).toBe(401);

  // A signed-in target session is established before revocation.
  const targetContext = await browser.newContext({ locale: "en-US" });
  const targetPage = await targetContext.newPage();
  await signIn(targetPage, targetEmail);
  await expect(targetPage).toHaveURL(/\/today/);
  const targetSessionsBefore = await prisma.session.count({
    where: { userId: targetId, revokedAt: null }
  });
  expect(targetSessionsBefore).toBeGreaterThan(0);

  await signIn(page, adminEmail);
  await gotoStable(page, `/admin/users?query=${encodeURIComponent(targetEmail)}`);
  await page.getByRole("link", { name: "Completion Target" }).click();
  await expect(page.getByTestId("admin-revoke-sessions")).toBeEnabled();
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByTestId("admin-revoke-sessions").click();
  await expect(page.getByText("All active sessions were revoked.")).toBeVisible({ timeout: 15_000 });
  await expect
    .poll(async () =>
      prisma.session.count({ where: { userId: targetId, revokedAt: null } })
    )
    .toBe(0);
  await gotoStable(targetPage, "/today");
  await expect(targetPage).toHaveURL(/\/login/);
  await targetContext.close();

  // Invitation resend issues a new token and invalidates the previous link.
  await gotoStable(page, "/admin/invitations");
  await page.locator("select").first().selectOption(workspaceId);
  await page.locator('input[type="email"]').fill(inviteEmail);
  await page.getByTestId("admin-create-invitation").click();
  const table = page.getByTestId("admin-invitations-table");
  await expect(table).toContainText(inviteEmail, { timeout: 15_000 });
  const firstInvitation = await prisma.invitation.findFirstOrThrow({
    where: { email: inviteEmail.toLowerCase() },
    orderBy: { createdAt: "desc" }
  });
  const pendingRow = table
    .locator("tr")
    .filter({ hasText: inviteEmail })
    .filter({ hasText: "Pending" })
    .first();
  page.once("dialog", (dialog) => void dialog.accept());
  await pendingRow.getByTestId("admin-resend-invitation").click();
  await expect(page.getByText("Invitation resent", { exact: false })).toBeVisible({
    timeout: 15_000
  });
  await expect
    .poll(async () =>
      prisma.invitation.count({
        where: { email: inviteEmail.toLowerCase(), acceptedAt: null, revokedAt: null }
      })
    )
    .toBe(1);
  const oldRow = await prisma.invitation.findUniqueOrThrow({ where: { id: firstInvitation.id } });
  expect(oldRow.revokedAt).not.toBeNull();
  const deliveries = await prisma.emailDelivery.count({
    where: { recipientEmail: inviteEmail.toLowerCase(), kind: "INVITATION" }
  });
  expect(deliveries).toBeGreaterThanOrEqual(2);

  // Admin health reports email adapter configuration honestly.
  await gotoStable(page, "/admin/health");
  const health = page.getByTestId("admin-health");
  await expect(health).toContainText("email");
  await expect(health).toContainText("configured");
  await expect(health).toContainText("file");

  // Workspace administration exposes membership and counts without research content.
  await gotoStable(page, `/admin/workspaces?query=${encodeURIComponent(renamedWorkspace || `Completion Workspace ${run}`)}`);
  await page.getByRole("link", { name: renamedWorkspace || `Completion Workspace ${run}` }).click();
  const workspaceDetail = page.getByTestId("admin-workspace-detail");
  await expect(workspaceDetail).toBeVisible();
  await expect(workspaceDetail).toContainText("Completion Owner");
  await expect(workspaceDetail).toContainText("private research content is never loaded");
  await expect(workspaceDetail).toContainText("Membership and ownership");
});

test("one Journey holds a PDF and a Website; website annotations and reports keep snapshot provenance", async ({
  page
}) => {
  await signIn(page, ownerEmail);
  await gotoStable(page, `/w/${workspaceId}/websites`);
  await page.getByTestId("website-url-input").fill(`${siteUrl}/article`);
  await page.getByTestId("website-add-submit").click();
  await expect(page).toHaveURL(new RegExp(`/w/${workspaceId}/websites/[^/?]+$`), {
    timeout: 30_000
  });
  const websiteId = page.url().split("/").pop()!;
  const reading = page.getByTestId("website-reading-view");
  await expect(reading).toContainText("studied alongside a PDF");

  await page.getByTestId("annotation-quote").fill("studied alongside a PDF");
  await page.getByTestId("annotation-note").fill("Website evidence for the combined Journey.");
  await page.getByTestId("annotation-save").click();
  await expect(
    page.getByTestId("website-annotation-item").filter({ hasText: "combined Journey" })
  ).toBeVisible({ timeout: 15_000 });

  const reportTitle = `Website Report ${run}`;
  await page.getByTestId("website-report-title").fill(reportTitle);
  await page.getByTestId("website-report-body").fill("Report body citing the website snapshot.");
  await page.getByTestId("website-report-save").click();
  await expect(
    page.getByTestId("website-report-item").filter({ hasText: reportTitle })
  ).toBeVisible({ timeout: 15_000 });
  const report = await prisma.readingReport.findFirstOrThrow({
    where: { workspaceId, title: reportTitle },
    select: { subjectType: true, subjectId: true, subjectSnapshotId: true, status: true }
  });
  const currentSnapshot = await prisma.websiteSnapshot.findFirstOrThrow({
    where: { websiteId, workspaceId },
    orderBy: { version: "desc" }
  });
  expect(report.subjectType).toBe("WEBSITE");
  expect(report.subjectId).toBe(websiteId);
  expect(report.subjectSnapshotId).toBe(currentSnapshot.id);

  // The Reports page links the website-bound report back to its canonical source.
  await gotoStable(page, `/reports?workspaceId=${workspaceId}`);
  const reportItem = page.getByTestId("reading-report").filter({ hasText: reportTitle });
  await expect(reportItem).toBeVisible({ timeout: 15_000 });
  const downloadPromise = page.waitForEvent("download");
  await reportItem.getByTestId("report-download-markdown").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.md$/);
  await reportItem.getByRole("link", { name: "Website" }).click();
  await expect(page).toHaveURL(new RegExp(`/w/${workspaceId}/websites/${websiteId}$`));

  // Add the PDF and the Website to the same Journey path through the manage UI.
  await gotoStable(page, `/w/${workspaceId}/journey`);
  await page.getByTestId("journey-manage").click();
  const managePanel = page.locator("section").filter({ has: page.locator("#journey-node-type") }).first();
  await managePanel.locator("#journey-node-type").selectOption("PAPER");
  await expect
    .poll(async () => managePanel.locator("#journey-node-candidate option").allTextContents(), {
      timeout: 15_000
    })
    .toEqual(expect.arrayContaining([expect.stringContaining(paperTitle)]));
  const paperOption = await managePanel
    .locator("#journey-node-candidate option")
    .filter({ hasText: paperTitle })
    .first()
    .getAttribute("value");
  await managePanel.locator("#journey-node-candidate").selectOption(paperOption!);
  await managePanel.getByRole("button", { name: "Add to path" }).click();
  await expect
    .poll(async () =>
      prisma.journeyPathNode.count({
        where: { pathId, workspaceId, entityType: "PAPER", entityId: paperId }
      })
    )
    .toBe(1);

  await page.locator("#journey-node-type").selectOption("WEBSITE");
  await expect
    .poll(async () => page.locator("#journey-node-candidate option").allTextContents(), {
      timeout: 15_000
    })
    .toEqual(expect.arrayContaining([expect.stringContaining("Completion Website Article")]));
  const websiteOption = await page
    .locator("#journey-node-candidate option")
    .filter({ hasText: "Completion Website Article" })
    .first()
    .getAttribute("value");
  await page.locator("#journey-node-candidate").selectOption(websiteOption!);
  await page.getByRole("button", { name: "Add to path" }).click();
  await expect
    .poll(async () =>
      prisma.journeyPathNode.count({
        where: { pathId, workspaceId, entityType: "WEBSITE", entityId: websiteId }
      })
    )
    .toBe(1);

  const snapshot = await page.evaluate(async ({ ws, journeyId }) => {
    const response = await fetch(`/api/w/${ws}/journey?journeyId=${journeyId}`);
    return response.json();
  }, { ws: workspaceId, journeyId });
  const nodes = snapshot.paths.flatMap(
    (item: { nodes: Array<{ entityType: string; entityId: string }> }) => item.nodes
  );
  expect(nodes).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ entityType: "PAPER", entityId: paperId }),
      expect.objectContaining({ entityType: "WEBSITE", entityId: websiteId })
    ])
  );
});
