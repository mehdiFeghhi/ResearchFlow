import { randomUUID } from "node:crypto";
import { expect, test, type Browser } from "./stable-test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";

/**
 * Admin QA regression coverage added by the 2026-12 Admin audit.
 *
 * Passing tests lock the existing authorization/header contract. Tests marked
 * test.fail() reproduce confirmed defects documented in
 * docs/reports/admin-qa/ADMIN-DEFECT-REGISTER.md. Once a defect is fixed the
 * corresponding test will start passing and Playwright will flag the stale
 * test.fail() marker so it can be removed.
 */

test.use({ locale: "en-US" });
test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

const baseURL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000";
const password = "admin-qa-e2e-password-123";
const run = randomUUID().slice(0, 8);
const adminEmail = `admin-qa-admin-${run}@example.com`;
const ownerEmail = `admin-qa-owner-${run}@example.com`;
const raceInviteEmail = `admin-qa-race-${run}@example.com`;
const hydrationInviteEmail = `admin-qa-hydration-${run}@example.com`;

let adminId = "";
let ownerId = "";
let workspaceId = "";

async function signInContext(
  browser: Browser,
  email: string,
  options: { locale?: string; viewport?: { width: number; height: number } } = {}
) {
  const context = await browser.newContext({
    locale: options.locale ?? "en-US",
    viewport: options.viewport ?? { width: 1440, height: 1000 }
  });
  const response = await context.request.post("/api/auth/login", {
    form: { email, password },
    maxRedirects: 0,
    failOnStatusCode: false
  });
  expect(response.status()).toBe(303);
  return context;
}

test.beforeAll(async () => {
  const hash = await bcrypt.hash(password, 10);
  const workspace = await prisma.workspace.create({
    data: { name: `Admin QA Workspace ${run}` }
  });
  workspaceId = workspace.id;
  const admin = await prisma.user.create({
    data: {
      email: adminEmail,
      name: "Admin QA Platform Admin",
      passwordHash: hash,
      emailVerifiedAt: new Date(),
      platformRole: "PLATFORM_ADMIN"
    }
  });
  adminId = admin.id;
  const owner = await prisma.user.create({
    data: {
      email: ownerEmail,
      name: "Admin QA Workspace Owner",
      passwordHash: hash,
      emailVerifiedAt: new Date(),
      memberships: { create: { workspaceId, role: "owner" } }
    }
  });
  ownerId = owner.id;
  await prisma.invitation.create({
    data: {
      workspaceId,
      email: hydrationInviteEmail,
      role: "member",
      tokenHash: `admin-qa-hydration-${run}-${randomUUID()}`,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      invitedById: adminId
    }
  });
});

test.afterAll(async () => {
  await prisma.emailDelivery
    .deleteMany({ where: { recipientEmail: { in: [raceInviteEmail, hydrationInviteEmail] } } })
    .catch(() => undefined);
  if (workspaceId) await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
  for (const id of [adminId, ownerId]) {
    if (id) await prisma.user.deleteMany({ where: { id } }).catch(() => undefined);
  }
  await prisma.$disconnect();
});

test("admin APIs reject unauthenticated and non-admin callers", async ({ browser }) => {
  const readPaths = [
    "/api/admin/overview",
    "/api/admin/users",
    `/api/admin/users/${ownerId}`,
    "/api/admin/workspaces",
    "/api/admin/invitations",
    "/api/admin/audit",
    "/api/admin/logs",
    "/api/admin/health",
    "/api/admin/providers",
    "/api/admin/monitor/stream"
  ];
  const mutations: Array<{ method: "post" | "patch" | "delete"; path: string; data?: unknown }> = [
    { method: "post", path: `/api/admin/users/${ownerId}/sessions/revoke` },
    { method: "patch", path: `/api/admin/users/${ownerId}`, data: { suspended: true } },
    { method: "post", path: "/api/admin/invitations", data: { workspaceId, email: "blocked@example.com", role: "member" } },
    { method: "delete", path: "/api/admin/invitations/not-a-real-id" },
    { method: "post", path: "/api/admin/invitations/not-a-real-id/resend" }
  ];

  const anonymous = await browser.newContext();
  const regular = await signInContext(browser, ownerEmail);

  for (const path of readPaths) {
    expect((await anonymous.request.get(path)).status(), `anonymous GET ${path}`).toBe(401);
    expect((await regular.request.get(path)).status(), `non-admin GET ${path}`).toBe(403);
  }
  for (const mutation of mutations) {
    const anonResponse = await anonymous.request.fetch(mutation.path, {
      method: mutation.method.toUpperCase(),
      ...(mutation.data === undefined ? {} : { data: mutation.data })
    });
    expect(anonResponse.status(), `anonymous ${mutation.method} ${mutation.path}`).toBe(401);
    const regularResponse = await regular.request.fetch(mutation.path, {
      method: mutation.method.toUpperCase(),
      ...(mutation.data === undefined ? {} : { data: mutation.data })
    });
    expect(regularResponse.status(), `non-admin ${mutation.method} ${mutation.path}`).toBe(403);
  }

  await anonymous.close();
  await regular.close();
});

test("admin API responses carry CSP, frame denial and no-store cache headers", async ({ browser }) => {
  const admin = await signInContext(browser, adminEmail);
  const response = await admin.request.get("/api/admin/overview");
  expect(response.status()).toBe(200);
  const headers = response.headers();
  expect(headers["content-security-policy"]).toContain("default-src 'self'");
  expect(headers["content-security-policy"]).toContain("'nonce-");
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["cache-control"]).toContain("no-store");
  await admin.close();
});

test("invalid audit enum filter returns a client error instead of HTTP 500", async ({ browser }) => {
  test.fail();
  const admin = await signInContext(browser, adminEmail);
  const response = await admin.request.get("/api/admin/audit?action=NOT_A_REAL_ACTION");
  expect(response.status()).toBe(400);
  await admin.close();
});

test("unauthorized admin page redirect body does not contain admin data", async ({ browser }) => {
  test.fail();
  const anonymous = await browser.newContext();
  const response = await anonymous.request.get("/admin/users", { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  expect(await response.text()).not.toContain(adminEmail);
  await anonymous.close();
});

test("user detail API returns one user object rather than double nesting", async ({ browser }) => {
  test.fail();
  const admin = await signInContext(browser, adminEmail);
  const response = await admin.request.get(`/api/admin/users/${ownerId}`);
  expect(response.status()).toBe(200);
  const body = (await response.json()) as { user?: { id?: string } };
  expect(body.user?.id).toBe(ownerId);
  await admin.close();
});

test("concurrent invitations for one address leave a single pending token", async ({ browser }) => {
  test.fail();
  const admin = await signInContext(browser, adminEmail);
  const payload = { workspaceId, email: raceInviteEmail, role: "member" };
  const responses = await Promise.all([
    admin.request.post("/api/admin/invitations", { data: payload }),
    admin.request.post("/api/admin/invitations", { data: payload })
  ]);
  expect(responses.map((response) => response.status())).toEqual([201, 201]);
  const pending = await prisma.invitation.count({
    where: { workspaceId, email: raceInviteEmail, acceptedAt: null, revokedAt: null }
  });
  expect(pending).toBe(1);
  await admin.close();
});

test("non-English invitations page hydrates without a React error", async ({ browser }) => {
  test.fail();
  const context = await signInContext(browser, adminEmail, { locale: "fa-IR" });
  await context.addCookies([{ name: "NEXT_LOCALE", value: "fa", url: baseURL }]);
  const page = await context.newPage();
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(String(error)));
  await page.goto("/admin/invitations", { waitUntil: "networkidle" });
  expect(pageErrors).toEqual([]);
  await context.close();
});

test("user detail page does not overflow horizontally at desktop width", async ({ browser }) => {
  test.fail();
  const admin = await signInContext(browser, adminEmail);
  const page = await admin.newPage();
  await page.goto(`/admin/users/${ownerId}`, { waitUntil: "networkidle" });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
  );
  expect(overflow).toBe(false);
  await admin.close();
});
