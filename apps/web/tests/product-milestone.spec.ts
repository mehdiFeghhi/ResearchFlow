import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";
import { addJourneyNode, createJourney, createJourneyPath } from "../lib/journey";

const password = "milestone-e2e-password-123";
const run = randomUUID().slice(0, 8);
const baseEmail = `milestone-${run}@example.com`;
const adminEmail = `milestone-admin-${run}@example.com`;
const memberEmail = `milestone-member-${run}@example.com`;
const targetEmail = `milestone-target-${run}@example.com`;
const ownerEmail = `milestone-owner-${run}@example.com`;
const outboxDir = process.env.E2E_MAIL_OUTBOX_DIR ?? "/tmp/opencode/rf-mail-outbox";

async function gotoStable(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.waitForLoadState("networkidle").catch(() => undefined);
}

async function gotoFast(page: Page, url: string): Promise<void> {
  await page.goto(url, { waitUntil: "domcontentloaded" });
}

async function signIn(page: Page, email: string, userPassword = password): Promise<void> {
  await gotoStable(page, "/login");
  await page.getByPlaceholder(/email/i).fill(email);
  await page.getByPlaceholder(/password/i).fill(userPassword);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });
  await page.waitForLoadState("networkidle").catch(() => undefined);
}

type OutboxMessage = { to: string; subject: string; html: string; createdAt: string };

async function waitForOutboxEmail(to: string, sinceMs: number): Promise<OutboxMessage> {
  let found: OutboxMessage | null = null;
  await expect
    .poll(async () => {
      const files = await readdir(outboxDir).catch(() => [] as string[]);
      const candidates: OutboxMessage[] = [];
      for (const file of files.filter((name) => name.endsWith(".json"))) {
        try {
          const parsed = JSON.parse(await readFile(join(outboxDir, file), "utf8")) as OutboxMessage;
          if (parsed.to.toLowerCase() === to.toLowerCase() && Date.parse(parsed.createdAt) >= sinceMs - 2000) {
            candidates.push(parsed);
          }
        } catch {
          // ignore partially written file
        }
      }
      candidates.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      found = candidates[0] ?? null;
      return found ? 1 : 0;
    }, { timeout: 20_000, message: `expected a captured email for ${to} in ${outboxDir}` })
    .toBe(1);
  if (!found) throw new Error("email not found");
  return found;
}

async function cleanupEmails(emails: string[]) {
  await prisma.emailDelivery.deleteMany({ where: { recipientEmail: { in: emails.map((e) => e.toLowerCase()) } } }).catch(() => undefined);
}

test.use({ locale: "en-US" });
test.setTimeout(120_000);

test.describe.serial("identity, verification, onboarding and profile", () => {
  let workspaceName = "";
  let createdWorkspaceId = "";
  let userId = "";

  test.afterAll(async () => {
    if (createdWorkspaceId) await prisma.workspace.delete({ where: { id: createdWorkspaceId } }).catch(() => undefined);
    if (workspaceName) {
      const ws = await prisma.workspace.findFirst({ where: { name: workspaceName }, select: { id: true } }).catch(() => null);
      if (ws) await prisma.workspace.delete({ where: { id: ws.id } }).catch(() => undefined);
    }
    if (userId) await prisma.user.deleteMany({ where: { id: userId } }).catch(() => undefined);
    await cleanupEmails([baseEmail]);
    await prisma.$disconnect();
  });

  test("registers, verifies email, creates a workspace and edits profile with language switching", async ({ page }) => {
    const since = Date.now();
    workspaceName = `Milestone Lab ${run}`;
    await gotoStable(page, "/signup");
    await page.locator("#signup-name").fill("Milestone Researcher");
    await page.locator("#signup-email").fill(baseEmail);
    await page.locator("#signup-password").fill(password);
    await page.locator("#signup-locale").selectOption("en");
    await page.getByRole("button", { name: /create account/i }).click();
    await expect(page).toHaveURL(/\/verify-email$/, { timeout: 20_000 });
    await expect(page.getByRole("heading", { name: /verify your email/i })).toBeVisible();

    // Unverified accounts cannot reach core Workspace functionality.
    await gotoStable(page, "/today");
    await expect(page).toHaveURL(/\/verify-email$/);
    await expect(page.getByTestId("resend-verification")).toBeVisible();

    const user = await prisma.user.findUniqueOrThrow({ where: { email: baseEmail }, select: { id: true, emailVerifiedAt: true } });
    userId = user.id;
    expect(user.emailVerifiedAt).toBeNull();

    const mail = await waitForOutboxEmail(baseEmail, since);
    const match = /\/verify-email\?token=([^"&<\s]+)/.exec(mail.html);
    expect(match?.[1], "verification link in captured email").toBeTruthy();
    const token = decodeURIComponent(match![1]!);

    await gotoStable(page, `/verify-email?token=${encodeURIComponent(token)}`);
    await expect(page).toHaveURL(/\/onboarding$/, { timeout: 30_000 });
    await expect(page.getByRole("heading", { name: /create your workspace/i })).toBeVisible();

    // Single-use/idempotent verification: a second visit in a fresh context reports verified.
    const verified = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { emailVerifiedAt: true } });
    expect(verified.emailVerifiedAt).not.toBeNull();
    const replay = await page.request.post("/api/auth/verify-email", { data: { token } });
    expect(replay.status()).toBe(200);
    expect((await replay.json()).status).toBe("already_verified");

    await page.locator("#workspace-name").fill(workspaceName);
    await page.getByRole("button", { name: /create workspace/i }).click();
    await expect(page).toHaveURL(/\/w\/[^/]+\/journey/, { timeout: 30_000 });
    createdWorkspaceId = /\/w\/([^/]+)\//.exec(page.url())?.[1] ?? "";
    expect(createdWorkspaceId).toBeTruthy();
    const membership = await prisma.workspaceMembership.findUnique({
      where: { workspaceId_userId: { workspaceId: createdWorkspaceId, userId } },
      select: { role: true, status: true }
    });
    expect(membership).toEqual({ role: "owner", status: "ACTIVE" });

    await gotoStable(page, "/profile");
    await expect(page.getByTestId("profile-overview")).toBeVisible();
    await expect(page.getByTestId("profile-memberships")).toContainText(workspaceName);
    await page.locator("#profile-name").fill("Milestone Researcher Updated");
    await page.locator("#profile-bio").fill("Studying retrieval evaluation and cache-aware agents.");
    await page.locator("#profile-timezone").fill("Asia/Tehran");
    await page.getByTestId("profile-save").click();
    await expect(page.getByText("Profile saved")).toBeVisible({ timeout: 10_000 });
    await page.reload();
    await expect(page.locator("#profile-name")).toHaveValue("Milestone Researcher Updated");
    await expect(page.locator("#profile-bio")).toHaveValue("Studying retrieval evaluation and cache-aware agents.");
    await expect(page.locator("#profile-timezone")).toHaveValue("Asia/Tehran");

    // Language preference updates the visible application immediately (RTL for Persian).
    await page.locator("#profile-locale").selectOption("fa");
    await page.getByTestId("profile-save").click();
    await expect.poll(async () => page.evaluate(() => document.documentElement.dir), { timeout: 15_000 }).toBe("rtl");
    expect(await page.evaluate(() => document.documentElement.lang)).toBe("fa");
    await page.reload();
    expect(await page.evaluate(() => document.documentElement.dir)).toBe("rtl");
    const persisted = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { preferredLocale: true, bio: true } });
    expect(persisted.preferredLocale).toBe("fa");
    expect(persisted.bio).toContain("retrieval evaluation");
    // Return the test browser to English for the following assertions.
    const localeSelect = page.locator("#profile-locale");
    await localeSelect.selectOption("en");
    await page.getByTestId("profile-save").click();
    await expect.poll(async () => page.evaluate(() => document.documentElement.dir), { timeout: 15_000 }).toBe("ltr");
  });
});

test.describe.serial("platform administration, live monitor, logs, health and providers", () => {
  let adminId = "";
  let memberId = "";
  let targetId = "";
  let workspaceId = "";
  const workspaceName = `Milestone Admin ${run}`;
  const inviteEmail = `milestone-invite-${run}@example.com`;

  test.beforeAll(async () => {
    const hash = await bcrypt.hash(password, 10);
    const workspace = await prisma.workspace.create({ data: { name: workspaceName } });
    workspaceId = workspace.id;
    const admin = await prisma.user.create({
      data: {
        email: adminEmail,
        name: "Milestone Platform Admin",
        passwordHash: hash,
        platformRole: "PLATFORM_ADMIN",
        emailVerifiedAt: new Date(),
        memberships: { create: { workspaceId, role: "owner" } }
      }
    });
    adminId = admin.id;
    const member = await prisma.user.create({
      data: {
        email: memberEmail,
        name: "Milestone Workspace Member",
        passwordHash: hash,
        memberships: { create: { workspaceId, role: "admin" } }
      }
    });
    memberId = member.id;
    const target = await prisma.user.create({
      data: {
        email: targetEmail,
        name: "Milestone Target",
        passwordHash: hash,
        memberships: { create: { workspaceId, role: "member" } }
      }
    });
    targetId = target.id;
  });

  test.afterAll(async () => {
    if (workspaceId) await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
    await prisma.user.deleteMany({ where: { id: { in: [adminId, memberId, targetId].filter(Boolean) } } }).catch(() => undefined);
    await cleanupEmails([inviteEmail]);
    await prisma.$disconnect();
  });

  test("denies non-admin access and lets platform admins manage users, invitations and observability", async ({ browser, page }) => {
    const memberContext = await browser.newContext({ locale: "en-US" });
    const memberPage = await memberContext.newPage();
    await signIn(memberPage, memberEmail);
    await gotoStable(memberPage, "/admin");
    await expect(memberPage).toHaveURL(/\/no-access$/);
    const denied = await memberPage.request.get("/api/admin/overview");
    expect(denied.status()).toBe(403);
    // A Workspace ADMIN role must not leak platform content through the API.
    const deniedUsers = await memberPage.request.get("/api/admin/users");
    expect(deniedUsers.status()).toBe(403);
    await memberContext.close();

    await signIn(page, adminEmail);
    await gotoStable(page, "/admin");
    await expect(page.getByTestId("admin-overview")).toBeVisible();
    await expect(page.getByTestId("admin-overview")).toContainText("Total users");

    await gotoStable(page, `/admin/users?query=${encodeURIComponent(targetEmail)}`);
    const table = page.getByTestId("admin-users-table");
    await expect(table).toContainText(targetEmail);
    await page.getByRole("link", { name: "Milestone Target" }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/users/${targetId}$`));
    await expect(page.getByRole("heading", { name: "Milestone Target" })).toBeVisible();
    await expect(page.getByText("Platform administration shows account, membership and audit metadata")).toBeVisible();

    page.once("dialog", (dialog) => void dialog.accept());
    await page.getByTestId("admin-suspend-user").click();
    await expect(page.getByTestId("admin-reactivate-user")).toBeVisible({ timeout: 15_000 });
    const suspended = await prisma.user.findUniqueOrThrow({ where: { id: targetId }, select: { disabledAt: true } });
    expect(suspended.disabledAt).not.toBeNull();

    const blockedContext = await browser.newContext({ locale: "en-US" });
    const blockedPage = await blockedContext.newPage();
    await gotoStable(blockedPage, "/login");
    await blockedPage.getByPlaceholder(/email/i).fill(targetEmail);
    await blockedPage.getByPlaceholder(/password/i).fill(password);
    await blockedPage.getByRole("button", { name: /sign in/i }).click();
    await expect(blockedPage).toHaveURL(/\/login\?error=invalid/, { timeout: 20_000 });
    await blockedContext.close();

    await page.getByTestId("admin-reactivate-user").click();
    await expect(page.getByTestId("admin-suspend-user")).toBeVisible({ timeout: 15_000 });

    await gotoStable(page, "/admin/audit?action=USER_SUSPENDED");
    await expect(page.getByTestId("admin-audit-table")).toContainText("USER_SUSPENDED");

    await gotoStable(page, "/admin/invitations");
    await page.locator("select").first().selectOption(workspaceId);
    await page.locator('input[type="email"]').fill(inviteEmail);
    await page.getByTestId("admin-create-invitation").click();
    const invitationsTable = page.getByTestId("admin-invitations-table");
    await expect(invitationsTable).toContainText(inviteEmail, { timeout: 15_000 });
    const row = invitationsTable.locator("tr").filter({ hasText: inviteEmail });
    page.once("dialog", (dialog) => void dialog.accept());
    await row.getByRole("button", { name: "Revoke" }).click();
    await expect(invitationsTable.locator("tr").filter({ hasText: inviteEmail })).toContainText(/Revoked/i, { timeout: 15_000 });

    await gotoFast(page, "/admin/monitor");
    await expect(page.getByTestId("monitor-status")).toContainText(/Connected/i, { timeout: 20_000 });
    await expect(page.getByTestId("monitor-events")).toContainText(/ADMIN_MONITOR_STREAM_OPENED|HTTP_REQUEST|APPLICATION_STARTED/, { timeout: 20_000 });
    await page.getByTestId("monitor-pause").click();
    await expect(page.getByTestId("monitor-pause")).toContainText(/Resume/i);
    await page.getByTestId("monitor-pause").click();
    await page.getByTestId("monitor-reconnect").click();
    await expect(page.getByTestId("monitor-status")).toContainText(/Connected/i, { timeout: 20_000 });

    await gotoFast(page, "/admin/logs");
    await expect(page.getByTestId("admin-logs-source")).toBeVisible({ timeout: 20_000 });
    await gotoFast(page, "/admin/health");
    await expect(page.getByTestId("admin-health")).toContainText("database");
    await expect(page.getByTestId("admin-health")).toContainText("Storage reports configuration only".slice(0, 20));
    await gotoFast(page, "/admin/providers");
    await expect(page.getByTestId("admin-providers")).toContainText("Provider matrix", { timeout: 20_000 });
  });
});

test.describe.serial("provider connections, usage, website research and journey integration", () => {
  let server: Server;
  let siteUrl = "";
  let ownerId = "";
  let workspaceId = "";
  const workspaceName = `Milestone Web ${run}`;

  test.beforeAll(async () => {
    const hash = await bcrypt.hash(password, 10);
    const owner = await prisma.user.create({
      data: {
        email: ownerEmail,
        name: "Milestone Website Owner",
        passwordHash: hash,
        memberships: { create: { role: "owner", workspace: { create: { name: workspaceName } } } }
      },
      include: { memberships: true }
    });
    ownerId = owner.id;
    workspaceId = owner.memberships[0]!.workspaceId;

    const longBody = Array.from({ length: 80 }, (_, index) => `<p>Paragraph ${index + 1}: canonical website research content for careful reading and annotation persistence checks.</p>`).join("");
    server = createServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      if (url.pathname === "/v1/models") {
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ data: [{ id: "mock-model" }, { id: "mock-model-mini" }] }));
        return;
      }
      if (url.pathname === "/article") {
        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        response.end(`<!doctype html><html lang="en"><head><title>Test Article for ResearchFlow</title><meta name="description" content="A canonical article snapshot"><meta name="author" content="Dr. Test"><meta property="article:published_time" content="2026-11-02T10:00:00Z"></head><body><article><h1>Test Article for ResearchFlow</h1><p>First article body text for ResearchFlow.</p><a href="/second">Second page link</a>${longBody}</article></body></html>`);
        return;
      }
      if (url.pathname === "/second") {
        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        response.end(`<!doctype html><html lang="en"><head><title>Second Page for ResearchFlow</title></head><body><article><h1>Second Page for ResearchFlow</h1><p>Second page body content linked from the first article.</p></article></body></html>`);
        return;
      }
      if (url.pathname === "/blocked") {
        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "X-Frame-Options": "DENY" });
        response.end(`<!doctype html><html lang="en"><head><title>Blocked Embed Article</title></head><body><article><p>Embed-blocked page body text still extracted safely.</p></article></body></html>`);
        return;
      }
      response.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
      response.end("<!doctype html><html><body><p>Not found page</p></body></html>");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (typeof address !== "object" || !address) throw new Error("no test site address");
    siteUrl = `http://127.0.0.1:${address.port}`;
  });

  test.afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (workspaceId) await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
    if (ownerId) await prisma.user.deleteMany({ where: { id: ownerId } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  test("adds and tests provider connections without exposing credentials", async ({ page }) => {
    await signIn(page, ownerEmail);
    await gotoStable(page, "/settings/providers");
    await expect(page.getByTestId("provider-add-form")).toBeVisible({ timeout: 20_000 });

    await page.getByTestId("provider-kind").selectOption("OLLAMA");
    await page.getByTestId("provider-name").fill("Local test provider");
    await page.getByTestId("provider-base-url").fill(`${siteUrl}/v1`);
    await page.getByTestId("provider-model").fill("mock-model");
    await page.getByTestId("provider-test-draft").click();
    await expect(page.getByTestId("provider-test-result")).toContainText(/accepted/i, { timeout: 15_000 });
    await page.getByTestId("provider-save").click();
    const localCard = page.locator('[data-testid^="provider-connection-"]').filter({ hasText: "Local test provider" });
    await expect(localCard).toBeVisible({ timeout: 15_000 });
    await expect(localCard).toContainText("Untested");
    await localCard.getByRole("button", { name: "Test" }).click();
    await expect(localCard).toContainText("Healthy", { timeout: 15_000 });

    const secret = `sk-milestone-secret-${run}`;
    await page.getByTestId("provider-kind").selectOption("OPENAI_COMPATIBLE");
    await page.getByTestId("provider-name").fill("Keyed test provider");
    await page.getByTestId("provider-base-url").fill(`${siteUrl}/v1`);
    await page.getByTestId("provider-api-key").fill(secret);
    await page.getByTestId("provider-model").fill("mock-model");
    await page.getByTestId("provider-test-draft").click();
    await expect(page.getByTestId("provider-test-result")).toContainText(/accepted/i, { timeout: 15_000 });
    await page.getByTestId("provider-save").click();
    const keyedCard = page.locator('[data-testid^="provider-connection-"]').filter({ hasText: "Keyed test provider" });
    await expect(keyedCard).toBeVisible({ timeout: 15_000 });
    await expect(keyedCard).not.toContainText(secret);
    const apiPayload = await (await page.request.get("/api/providers")).text();
    expect(apiPayload).not.toContain(secret);
    expect(apiPayload).toContain("sk-***");

    await page.getByTestId("inference-policy").selectOption("PERSONAL_ONLY");
    await expect(page.getByTestId("inference-policy")).toHaveValue("PERSONAL_ONLY");
    await page.getByTestId("inference-policy").selectOption("SHARED_ONLY");

    page.once("dialog", (dialog) => void dialog.accept());
    await keyedCard.getByRole("button", { name: "Revoke" }).click();
    await expect(keyedCard).toHaveCount(0, { timeout: 15_000 });

    await gotoStable(page, "/settings/usage");
    await expect(page.getByTestId("usage-personal")).toBeVisible();
    await expect(page.getByTestId("usage-workspace")).toBeVisible();
  });

  test("creates canonical website resources, reads snapshots, persists annotations/progress and handles failures", async ({ page }) => {
    await signIn(page, ownerEmail);
    await gotoStable(page, `/w/${workspaceId}/websites`);
    await page.getByTestId("website-url-input").fill(`${siteUrl}/article`);
    await page.getByTestId("website-add-submit").click();
    await expect(page).toHaveURL(new RegExp(`/w/${workspaceId}/websites/[^/?]+$`), { timeout: 30_000 });
    const articleId = page.url().split("/").pop()!;
    const reading = page.getByTestId("website-reading-view");
    await expect(reading).toContainText("First article body text for ResearchFlow");
    await expect(page.getByTestId("embed-blocked-note")).toHaveCount(0);

    await page.getByTestId("annotation-quote").fill("First article body text for ResearchFlow");
    await page.getByTestId("annotation-note").fill("Important definition to cite.");
    await page.getByTestId("annotation-save").click();
    await expect(page.getByTestId("website-annotation-item").filter({ hasText: "Important definition to cite." })).toBeVisible({ timeout: 15_000 });
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByTestId("website-reading-view")).toContainText("First article body text for ResearchFlow");
    await expect(page.getByTestId("website-annotation-item").filter({ hasText: "Important definition to cite." })).toBeVisible({ timeout: 15_000 });

    await page.getByTestId("website-reading-view").evaluate((element) => {
      element.scrollTop = element.scrollHeight;
      element.dispatchEvent(new Event("scroll", { bubbles: true }));
    });
    await expect(page.getByText("Progress saved")).toBeVisible({ timeout: 10_000 });
    const detail = await page.evaluate(async ({ ws, id }) => {
      const response = await fetch(`/api/w/${ws}/websites/${id}`);
      return response.json();
    }, { ws: workspaceId, id: articleId });
    expect(detail.website.readingState.progress).toBeGreaterThan(0);

    await page.getByText(/Links on this page/).click();
    await page.getByRole("button", { name: "Second page link" }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${workspaceId}/websites/(?!${articleId})[^/?]+$`), { timeout: 30_000 });
    await expect(page.getByTestId("website-reading-view")).toContainText("Second page body content");
    await page.getByTestId("browser-back").click();
    await expect(page).toHaveURL(new RegExp(`/w/${workspaceId}/websites/${articleId}$`), { timeout: 15_000 });
    await expect(page.getByTestId("browser-address")).toHaveValue(`${siteUrl}/article`);

    await page.getByTestId("browser-address").fill(`${siteUrl}/blocked`);
    await page.getByTestId("browser-go").click();
    await expect(page.getByTestId("embed-blocked-note")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("website-reading-view")).toContainText("Embed-blocked page body text");

    await page.getByTestId("browser-address").fill(`${siteUrl}/missing`);
    await page.getByTestId("browser-go").click();
    await expect(page.getByTestId("website-failure-state")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("website-failure-state")).toContainText("404");

    // The same canonical URL resolves to the already-created resource.
    await page.getByTestId("browser-address").fill(`${siteUrl}/article`);
    await page.getByTestId("browser-go").click();
    await expect(page).toHaveURL(new RegExp(`/w/${workspaceId}/websites/${articleId}$`), { timeout: 30_000 });
    await expect(page.getByTestId("website-reading-view")).toContainText("First article body text");

    // A Website resource is a canonical Journey node and supports per-node reports.
    const actor = { id: ownerId, email: ownerEmail, name: "Milestone Website Owner" };
    const journey = await createJourney({ workspaceId, actor, name: `Website Journey ${run}` });
    const path = await createJourneyPath({ workspaceId, actor, name: "Website path", journeyId: journey.id });
    const added = await addJourneyNode({ workspaceId, actor, pathId: path.id, entityType: "WEBSITE", entityId: articleId });
    expect(added.created).toBe(true);
    const snapshot = await page.evaluate(async ({ ws, journeyId }) => {
      const response = await fetch(`/api/w/${ws}/journey?includeArchived=true&journeyId=${journeyId}`);
      return response.json();
    }, { ws: workspaceId, journeyId: journey.id });
    const node = snapshot.paths.flatMap((item: { nodes: Array<{ entityType: string; entityId: string; target: { title: string; href: string } }> }) => item.nodes).find((item: { entityType: string; entityId: string }) => item.entityType === "WEBSITE" && item.entityId === articleId);
    expect(node).toBeTruthy();
    expect(node.target.title).toContain("Test Article");
    expect(node.target.href).toContain(`/websites/${articleId}`);
  });
});
