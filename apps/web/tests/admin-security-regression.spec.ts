import { randomUUID } from "node:crypto";
import { expect, test, type Browser, type BrowserContext } from "./stable-test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";

/**
 * Admin security and reliability regression suite (remediation milestone).
 *
 * Covers the original audit findings: unauthorized Admin page/API disclosure
 * (HTML and RSC), PlatformAdmin vs WorkspaceRole boundaries, session expiry,
 * suspension, revocation and role changes, audit filter validation, concurrent
 * invitation uniqueness, canonical user-detail payload, CSRF same-origin,
 * hydration/localization, responsive overflow, keyboard-accessible table
 * regions and audit-view/denied-operation recording.
 */

test.use({ locale: "en-US" });
test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

const baseURL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000";
const password = "admin-qa-e2e-password-123";
const run = randomUUID().slice(0, 8);
const adminEmail = `admin-qa-admin-${run}@example.com`;
const secondaryAdminEmail = `admin-qa-secondary-${run}@example.com`;
const ownerEmail = `admin-qa-owner-${run}@example.com`;
const canaryUserEmail = `canary-${run}-${"x".repeat(40)}@example.test`;
const canaryUserName = `CanaryUserName-${run}-${"L".repeat(80)}`;
const canaryWorkspaceName = `CanaryWorkspace-${run}-${"W".repeat(70)}`;
const invitationEmail = `canary-invite-${run}@example.test`;
const providerName = `CanaryProvider-${run}`;
const providerError = `CanaryProviderError-${run}`;
const auditActor = `CanaryAuditActor-${run}`;
const personalBaseUrl = `https://private-${run}.example.test/v1`;

let adminId = "";
let secondaryAdminId = "";
let ownerId = "";
let canaryUserId = "";
let workspaceId = "";

const canaryValues = [
  canaryUserEmail,
  canaryUserName,
  canaryWorkspaceName,
  invitationEmail,
  providerName,
  providerError,
  auditActor,
  personalBaseUrl,
  canaryUserId,
  workspaceId
].filter(Boolean);

const adminPages = () => [
  "/admin",
  "/admin/users",
  `/admin/users/${canaryUserId}`,
  "/admin/invitations",
  "/admin/workspaces",
  `/admin/workspaces/${workspaceId}`,
  "/admin/monitor",
  "/admin/logs",
  "/admin/audit",
  "/admin/health",
  "/admin/providers"
];

const adminReadApis = [
  "/api/admin/overview",
  "/api/admin/users",
  "/api/admin/workspaces",
  "/api/admin/invitations",
  "/api/admin/audit",
  "/api/admin/logs",
  "/api/admin/health",
  "/api/admin/providers"
];

function assertNoCanaryData(text: string, context: string): void {
  for (const value of canaryValues) {
    expect(text, `${context} leaked canary ${value.slice(0, 24)}`).not.toContain(value);
  }
  expect(text, `${context} returned Admin table markup`).not.toContain('data-testid="admin-');
}

async function signInContext(
  browser: Browser,
  email: string,
  options: { locale?: string; viewport?: { width: number; height: number } } = {}
): Promise<BrowserContext> {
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
    data: { name: canaryWorkspaceName }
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
  const secondary = await prisma.user.create({
    data: {
      email: secondaryAdminEmail,
      name: "Admin QA Secondary Admin",
      passwordHash: hash,
      emailVerifiedAt: new Date(),
      platformRole: "PLATFORM_ADMIN"
    }
  });
  secondaryAdminId = secondary.id;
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
  const canaryUser = await prisma.user.create({
    data: {
      email: canaryUserEmail,
      name: canaryUserName,
      passwordHash: hash,
      emailVerifiedAt: new Date(),
      timezone: "UTC",
      memberships: { create: { workspaceId, role: "member" } }
    }
  });
  canaryUserId = canaryUser.id;
  await prisma.invitation.create({
    data: {
      workspaceId,
      email: invitationEmail,
      role: "member",
      tokenHash: `admin-qa-invite-${run}-${randomUUID()}`,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      invitedById: adminId
    }
  });
  await prisma.providerConnection.createMany({
    data: Array.from({ length: 25 }, (_, index) => ({
      ownerType: "WORKSPACE" as const,
      workspaceId,
      provider: "OPENAI_COMPATIBLE" as const,
      name: `Paged Connection ${index + 1}`,
      baseUrl: `https://filler-${index + 1}.example.test/v1`,
      status: "HEALTHY" as const,
      createdById: adminId,
      createdByNameSnapshot: "Admin QA Platform Admin"
    }))
  });
  await prisma.providerConnection.create({
    data: {
      ownerType: "WORKSPACE",
      workspaceId,
      provider: "OPENAI_COMPATIBLE",
      name: providerName,
      baseUrl: "https://provider.example.test/v1",
      status: "FAILED",
      lastTestError: providerError,
      createdById: adminId,
      createdByNameSnapshot: "Admin QA Platform Admin"
    }
  });
  await prisma.providerConnection.create({
    data: {
      ownerType: "USER",
      userId: canaryUserId,
      provider: "OPENAI_COMPATIBLE",
      name: "Personal Private Connection",
      baseUrl: personalBaseUrl,
      status: "HEALTHY",
      createdById: canaryUserId,
      createdByNameSnapshot: canaryUserName
    }
  });
  await prisma.auditEvent.create({
    data: {
      workspaceId,
      workspaceName: canaryWorkspaceName,
      actorId: adminId,
      actorName: auditActor,
      action: "USER_REGISTERED",
      targetType: "User",
      targetId: canaryUserId,
      outcome: "SUCCESS"
    }
  });
});

test.afterAll(async () => {
  await prisma.emailDelivery
    .deleteMany({
      where: {
        recipientEmail: {
          in: [invitationEmail, canaryUserEmail, `race-${run}@example.test`]
        }
      }
    })
    .catch(() => undefined);
  if (workspaceId) await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
  for (const id of [adminId, secondaryAdminId, ownerId, canaryUserId]) {
    if (id) await prisma.user.deleteMany({ where: { id } }).catch(() => undefined);
  }
  await prisma.$disconnect();
});

test("unauthorized HTML and RSC requests to every Admin page never contain canary data", async ({ browser }) => {
  const anonymous = await browser.newContext();
  for (const path of adminPages()) {
    const html = await anonymous.request.get(path, { maxRedirects: 0 });
    expect(html.status(), `anonymous HTML ${path}`).toBe(307);
    expect(html.headers()["location"], `anonymous HTML ${path}`).toBe("/no-access");
    assertNoCanaryData(await html.text(), `anonymous HTML ${path}`);

    const rsc = await anonymous.request.get(path, {
      maxRedirects: 0,
      headers: { RSC: "1" }
    });
    expect(rsc.status(), `anonymous RSC ${path}`).toBe(307);
    const rscBody = await rsc.text();
    expect(rscBody, `anonymous RSC ${path} must not contain a payload`).toHaveLength(0);
  }
  await anonymous.close();
});

test("authenticated non-admin (workspace owner) receives redirects with no Admin data", async ({ browser }) => {
  const owner = await signInContext(browser, ownerEmail);
  for (const path of adminPages()) {
    const html = await owner.request.get(path, { maxRedirects: 0 });
    expect(html.status(), `non-admin HTML ${path}`).toBe(307);
    expect(html.headers()["location"], `non-admin HTML ${path}`).toBe("/no-access");
    assertNoCanaryData(await html.text(), `non-admin HTML ${path}`);

    const rsc = await owner.request.get(path, {
      maxRedirects: 0,
      headers: { RSC: "1" }
    });
    expect(rsc.status(), `non-admin RSC ${path}`).toBe(307);
    expect(await rsc.text(), `non-admin RSC ${path}`).toHaveLength(0);
  }
  await owner.close();
});

test("all Admin APIs reject anonymous and non-admin callers while PlatformAdmin succeeds", async ({ browser }) => {
  const anonymous = await browser.newContext();
  const owner = await signInContext(browser, ownerEmail);
  const admin = await signInContext(browser, adminEmail);

  const readPaths = [
    ...adminReadApis,
    `/api/admin/users/${canaryUserId}`,
    "/api/admin/monitor/stream"
  ];
  for (const path of readPaths) {
    const anonResponse = await anonymous.request.get(path);
    expect(anonResponse.status(), `anonymous GET ${path}`).toBe(401);
    assertNoCanaryData(await anonResponse.text(), `anonymous GET ${path}`);
    const nonAdminResponse = await owner.request.get(path);
    expect(nonAdminResponse.status(), `non-admin GET ${path}`).toBe(403);
    assertNoCanaryData(await nonAdminResponse.text(), `non-admin GET ${path}`);
  }

  const mutations: Array<{ method: "post" | "patch" | "delete"; path: string; data?: unknown }> = [
    { method: "post", path: `/api/admin/users/${canaryUserId}/sessions/revoke` },
    { method: "patch", path: `/api/admin/users/${canaryUserId}`, data: { suspended: true } },
    { method: "post", path: "/api/admin/invitations", data: { workspaceId, email: "blocked@example.test", role: "member" } },
    { method: "delete", path: "/api/admin/invitations/not-a-real-id" },
    { method: "post", path: "/api/admin/invitations/not-a-real-id/resend" }
  ];
  for (const mutation of mutations) {
    const anonResponse = await anonymous.request.fetch(mutation.path, {
      method: mutation.method.toUpperCase(),
      ...(mutation.data === undefined ? {} : { data: mutation.data })
    });
    expect(anonResponse.status(), `anonymous ${mutation.method} ${mutation.path}`).toBe(401);
    const nonAdminResponse = await owner.request.fetch(mutation.path, {
      method: mutation.method.toUpperCase(),
      ...(mutation.data === undefined ? {} : { data: mutation.data })
    });
    expect(nonAdminResponse.status(), `non-admin ${mutation.method} ${mutation.path}`).toBe(403);
  }

  for (const path of adminReadApis) {
    expect((await admin.request.get(path)).status(), `admin GET ${path}`).toBe(200);
  }
  const detail = await admin.request.get(`/api/admin/users/${canaryUserId}`);
  expect(detail.status()).toBe(200);
  const detailBody = (await detail.json()) as { user?: { id?: string; user?: unknown } };
  expect(detailBody.user?.id).toBe(canaryUserId);
  expect(detailBody.user?.user).toBeUndefined();
  expect((await admin.request.get("/api/admin/users/missing-user-id")).status()).toBe(404);

  await anonymous.close();
  await owner.close();
  await admin.close();
});

test("valid PlatformAdmin can browse every Admin page and client-side RSC navigation works", async ({ browser }) => {
  const admin = await signInContext(browser, adminEmail);
  const page = await admin.newPage();
  const contentChecks: Array<[string, string]> = [
    ["/admin", canaryWorkspaceName],
    ["/admin/users", canaryUserEmail],
    [`/admin/users/${canaryUserId}`, canaryUserEmail],
    ["/admin/invitations", invitationEmail],
    ["/admin/workspaces", canaryWorkspaceName],
    [`/admin/workspaces/${workspaceId}`, canaryUserEmail],
    ["/admin/providers", providerName],
    [`/admin/audit?query=${canaryUserId}`, canaryUserId],
    ["/admin/logs", "Operational logs"],
    ["/admin/health", "database"],
    ["/admin/monitor", "Live system monitor"]
  ];
  for (const [path, expectedText] of contentChecks) {
    const response = await page.goto(path, {
      waitUntil: path === "/admin/monitor" ? "domcontentloaded" : "networkidle"
    });
    expect(response?.status(), `admin page ${path}`).toBe(200);
    expect(await page.locator("main").innerText(), `admin page ${path}`).toContain(expectedText);
  }
  // Client-side transition exercises the framework RSC navigation path.
  await page.goto("/admin", { waitUntil: "networkidle" });
  await page.getByRole("link", { name: "Users" }).first().click();
  await expect(page).toHaveURL(/\/admin\/users$/);
  await expect(page.getByTestId("admin-users-table")).toContainText(canaryUserEmail);
  await admin.close();
});

test("invalid audit filters are rejected as 400 and page filtering never renders 500", async ({ browser }) => {
  const admin = await signInContext(browser, adminEmail);
  for (const query of ["action=NOT_A_REAL_ACTION", "outcome=NOPE"]) {
    const response = await admin.request.get(`/api/admin/audit?${query}`);
    expect(response.status(), query).toBe(400);
    expect(await response.json()).toMatchObject({ error: expect.any(String) });
  }
  expect((await admin.request.get("/api/admin/audit?action=USER_SUSPENDED&outcome=SUCCESS")).status()).toBe(200);
  const page = await admin.newPage();
  const invalidPage = await page.goto("/admin/audit?action=NOT_A_REAL_ACTION", { waitUntil: "networkidle" });
  expect(invalidPage?.status()).toBe(200);
  await expect(page.locator("h1")).toBeVisible();
  await admin.close();
});

test("CSRF same-origin validation rejects cross-origin Admin mutations", async ({ browser }) => {
  const admin = await signInContext(browser, adminEmail);
  const crossOrigin = await admin.request.post("/api/admin/invitations", {
    headers: { origin: "https://evil.example" },
    data: { workspaceId, email: "cross-origin@example.com", role: "member" }
  });
  expect(crossOrigin.status()).toBe(403);
  const crossSite = await admin.request.post("/api/admin/invitations", {
    headers: { "sec-fetch-site": "cross-site" },
    data: { workspaceId, email: "cross-site@example.com", role: "member" }
  });
  expect(crossSite.status()).toBe(403);
  expect(await prisma.invitation.count({ where: { workspaceId, email: { in: ["cross-origin@example.com", "cross-site@example.com"] } } })).toBe(0);
  await admin.close();
});

test("concurrent Admin invitation requests leave exactly one pending token", async ({ browser }) => {
  const admin = await signInContext(browser, adminEmail);
  const email = `race-${run}@example.test`;
  const payload = { workspaceId, email, role: "member" };
  const responses = await Promise.all([
    admin.request.post("/api/admin/invitations", { data: payload }),
    admin.request.post("/api/admin/invitations", { data: payload }),
    admin.request.post("/api/admin/invitations", { data: payload })
  ]);
  expect(responses.map((response) => response.status())).toEqual([201, 201, 201]);
  const pending = await prisma.invitation.count({
    where: { workspaceId, email, acceptedAt: null, revokedAt: null }
  });
  expect(pending).toBe(1);
  expect(await prisma.invitation.count({ where: { workspaceId, email } })).toBe(3);
  await admin.close();
});

test("expired, suspended, revoked and role-changed Admin sessions cannot access Admin data", async ({ browser }) => {
  // Expired session.
  const expiring = await signInContext(browser, adminEmail);
  expect((await expiring.request.get("/api/admin/overview")).status()).toBe(200);
  const latestSession = await prisma.session.findFirstOrThrow({
    where: { userId: adminId, revokedAt: null },
    orderBy: { createdAt: "desc" }
  });
  await prisma.session.update({
    where: { id: latestSession.id },
    data: { expiresAt: new Date(Date.now() - 60_000) }
  });
  expect((await expiring.request.get("/api/admin/overview")).status()).toBe(401);
  const expiredPage = await expiring.request.get(`/admin/users/${canaryUserId}`, { maxRedirects: 0 });
  expect(expiredPage.status()).toBe(307);
  assertNoCanaryData(await expiredPage.text(), "expired session page");
  const expiredRsc = await expiring.request.get(`/admin/users/${canaryUserId}`, {
    maxRedirects: 0,
    headers: { RSC: "1" }
  });
  expect(expiredRsc.status()).toBe(307);
  expect(await expiredRsc.text()).toHaveLength(0);
  await expiring.close();

  // Suspended account (existing session loses access immediately).
  const suspended = await signInContext(browser, secondaryAdminEmail);
  await prisma.user.update({ where: { id: secondaryAdminId }, data: { disabledAt: new Date() } });
  expect((await suspended.request.get("/api/admin/overview")).status()).toBe(401);
  const suspendedPage = await suspended.request.get("/admin/users", { maxRedirects: 0 });
  expect(suspendedPage.status()).toBe(307);
  assertNoCanaryData(await suspendedPage.text(), "suspended session page");
  await prisma.user.update({ where: { id: secondaryAdminId }, data: { disabledAt: null } });
  expect((await suspended.request.get("/api/admin/overview")).status()).toBe(200);
  await suspended.close();

  // Role change takes effect immediately and records a DENIED audit event.
  const changedRole = await signInContext(browser, secondaryAdminEmail);
  await prisma.user.update({ where: { id: secondaryAdminId }, data: { platformRole: "USER" } });
  expect((await changedRole.request.get("/api/admin/overview")).status()).toBe(403);
  const changedPage = await changedRole.request.get("/admin/users", { maxRedirects: 0 });
  expect(changedPage.status()).toBe(307);
  assertNoCanaryData(await changedPage.text(), "demoted admin page");
  const changedRsc = await changedRole.request.get("/admin/users", {
    maxRedirects: 0,
    headers: { RSC: "1" }
  });
  expect(changedRsc.status()).toBe(307);
  expect(await changedRsc.text()).toHaveLength(0);
  expect(
    await prisma.auditEvent.count({
      where: { actorId: secondaryAdminId, action: "PLATFORM_ADMIN_ACCESS_DENIED", outcome: "DENIED" }
    })
  ).toBeGreaterThanOrEqual(1);
  await prisma.user.update({ where: { id: secondaryAdminId }, data: { platformRole: "PLATFORM_ADMIN" } });
  expect((await changedRole.request.get("/api/admin/overview")).status()).toBe(200);
  await changedRole.close();

  // Revoked session.
  const revoked = await signInContext(browser, secondaryAdminEmail);
  await prisma.session.updateMany({
    where: { userId: secondaryAdminId, revokedAt: null },
    data: { revokedAt: new Date(), revokedReason: "regression-test-revocation" }
  });
  expect((await revoked.request.get("/api/admin/overview")).status()).toBe(401);
  const revokedPage = await revoked.request.get("/admin/users", { maxRedirects: 0 });
  expect(revokedPage.status()).toBe(307);
  assertNoCanaryData(await revokedPage.text(), "revoked session page");
  await revoked.close();
});

test("audit page views and denied admin operations are recorded as AuditEvents", async ({ browser }) => {
  const admin = await signInContext(browser, adminEmail);
  const page = await admin.newPage();
  const beforePlatformViews = await prisma.auditEvent.count({
    where: { action: "AUDIT_VIEWED", targetType: "PlatformAudit" }
  });
  await page.goto("/admin/audit", { waitUntil: "networkidle" });
  expect(await prisma.auditEvent.count({
    where: { action: "AUDIT_VIEWED", targetType: "PlatformAudit" }
  })).toBeGreaterThan(beforePlatformViews);

  const beforeUserViews = await prisma.auditEvent.count({
    where: { action: "AUDIT_VIEWED", targetType: "User", targetId: canaryUserId }
  });
  await page.goto(`/admin/users/${canaryUserId}`, { waitUntil: "networkidle" });
  expect(await prisma.auditEvent.count({
    where: { action: "AUDIT_VIEWED", targetType: "User", targetId: canaryUserId }
  })).toBeGreaterThan(beforeUserViews);

  const owner = await signInContext(browser, ownerEmail);
  const beforeDenied = await prisma.auditEvent.count({ where: { outcome: "DENIED" } });
  expect((await owner.request.get("/api/admin/users")).status()).toBe(403);
  expect(await prisma.auditEvent.count({ where: { outcome: "DENIED" } })).toBeGreaterThan(beforeDenied);
  await owner.close();
  await admin.close();
});

test("Admin pages hydrate cleanly in all six locales and remain responsive without overflow", async ({ browser }) => {
  const admin = await signInContext(browser, adminEmail);
  const locales = [
    ["en", "ltr"],
    ["zh", "ltr"],
    ["fa", "rtl"],
    ["ar", "rtl"],
    ["fr", "ltr"],
    ["de", "ltr"]
  ] as const;
  for (const [locale, dir] of locales) {
    await admin.addCookies([{ name: "NEXT_LOCALE", value: locale, url: baseURL }]);
    const page = await admin.newPage();
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(String(error)));
    await page.goto("/admin/invitations", { waitUntil: "networkidle" });
    expect(pageErrors, `locale ${locale} hydration`).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.dir)).toBe(dir);
    expect(await page.evaluate(() => document.documentElement.lang)).toBe(locale);
    await page.close();
  }

  await admin.addCookies([{ name: "NEXT_LOCALE", value: "en", url: baseURL }]);
  const page = await admin.newPage();
  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 375, height: 812 },
    { width: 320, height: 640 }
  ]) {
    await page.setViewportSize(viewport);
    await page.goto(`/admin/users/${canaryUserId}`, { waitUntil: "networkidle" });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
    );
    expect(overflow, `overflow at ${viewport.width}px`).toBe(false);
  }
  await admin.addCookies([{ name: "NEXT_LOCALE", value: "fa", url: baseURL }]);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/admin/users/${canaryUserId}`, { waitUntil: "networkidle" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)).toBe(false);
  await admin.close();
});

test("Admin tables are keyboard-focusable regions with scoped headers and named tables", async ({ browser }) => {
  const admin = await signInContext(browser, adminEmail, { viewport: { width: 375, height: 812 } });
  const page = await admin.newPage();
  for (const path of ["/admin/audit", "/admin/providers", "/admin/users", "/admin/workspaces"]) {
    await page.goto(path, { waitUntil: "networkidle" });
    const regions = page.locator('[role="region"][aria-label]');
    const regionCount = await regions.count();
    expect(regionCount, `focusable table regions on ${path}`).toBeGreaterThan(0);
    for (let index = 0; index < regionCount; index += 1) {
      const region = regions.nth(index);
      expect(await region.getAttribute("tabindex")).toBe("0");
      expect((await region.getAttribute("aria-label"))?.length).toBeGreaterThan(0);
    }
    const tables = page.locator("table[aria-label]");
    expect(await tables.count(), `named tables on ${path}`).toBeGreaterThan(0);
    const thCount = await page.locator("table th").count();
    const scopedCount = await page.locator('table th[scope="col"]').count();
    expect(scopedCount, `scoped headers on ${path}`).toBe(thCount);
  }
  await page.goto("/admin/users", { waitUntil: "networkidle" });
  await expect(page.locator('header nav a[aria-current="page"]')).toContainText("Users");
  await expect(page.locator('a[href="#admin-main"]')).toHaveCount(1);
  await admin.close();
});

test("provider operations paginate explicitly and minimize personal metadata", async ({ browser }) => {
  const admin = await signInContext(browser, adminEmail);
  const pageOneResponse = await admin.request.get("/api/admin/providers?page=1&pageSize=10");
  expect(pageOneResponse.status()).toBe(200);
  const pageOne = (await pageOneResponse.json()) as {
    connections: Array<{ ownerType: string; ownerLabel: string; baseUrl: string | null }>;
    connectionsTotal: number;
    connectionsPage: number;
    connectionsTotalPages: number;
    summary: Array<{ total: number }>;
  };
  expect(pageOne.connectionsTotal).toBeGreaterThanOrEqual(27);
  expect(pageOne.connectionsPage).toBe(1);
  expect(pageOne.connectionsTotalPages).toBe(Math.max(1, Math.ceil(pageOne.connectionsTotal / 10)));
  expect(pageOne.connections).toHaveLength(10);
  expect(pageOne.summary.reduce((sum, row) => sum + row.total, 0)).toBe(pageOne.connectionsTotal);
  const personal = pageOne.connections.find((row) => row.ownerType === "USER");
  if (personal) {
    expect(personal.ownerLabel).toBe("Personal");
    expect(personal.baseUrl).toBeNull();
  }
  const pageTwo = (await (await admin.request.get("/api/admin/providers?page=2&pageSize=10")).json()) as {
    connections: unknown[];
    connectionsPage: number;
  };
  expect(pageTwo.connections).toHaveLength(10);
  expect(pageTwo.connectionsPage).toBe(2);
  const page = await admin.newPage();
  await page.goto("/admin/providers", { waitUntil: "networkidle" });
  await expect(page.getByText(/\d+ results/)).toBeVisible();
  await expect(page.locator('a[href*="/admin/providers?page=2"]')).toBeVisible();
  const html = await page.content();
  expect(html).not.toContain(personalBaseUrl);
  await admin.close();
});

test("provider pagination clamps malformed, invalid and out-of-range page values", async ({ browser }) => {
  const admin = await signInContext(browser, adminEmail);
  const parse = async (query: string) => {
    const response = await admin.request.get(`/api/admin/providers?${query}`);
    expect(response.status(), `query ${query}`).toBe(200);
    return (await response.json()) as {
      connections: Array<{ id: string }>;
      connectionsTotal: number;
      connectionsPage: number;
      connectionsPageSize: number;
      connectionsTotalPages: number;
    };
  };
  const pageOne = await parse("page=1&pageSize=10");
  const lastPage = await parse(`page=${pageOne.connectionsTotalPages}&pageSize=10`);
  expect(pageOne.connectionsTotal).toBeGreaterThanOrEqual(27);
  expect(pageOne.connectionsTotalPages).toBeGreaterThanOrEqual(3);
  expect(pageOne.connections).toHaveLength(10);

  const fallbackQueries = [
    "page=abc&pageSize=10",
    "page=&pageSize=10",
    "page=0&pageSize=10",
    "page=-5&pageSize=10",
    "page=2.5&pageSize=10",
    "page=Infinity&pageSize=10",
    "page=1e309&pageSize=10"
  ];
  for (const query of fallbackQueries) {
    const body = await parse(query);
    expect(body.connectionsPage, `query ${query}`).toBe(1);
    expect(body.connectionsPageSize, `query ${query}`).toBe(10);
    expect(body.connectionsTotal, `query ${query}`).toBe(pageOne.connectionsTotal);
    expect(body.connectionsTotalPages, `query ${query}`).toBe(pageOne.connectionsTotalPages);
    expect(body.connections.map((row) => row.id), `query ${query}`).toEqual(pageOne.connections.map((row) => row.id));
  }

  const clampedQueries = [
    `page=${pageOne.connectionsTotalPages + 1}&pageSize=10`,
    "page=999999&pageSize=10",
    "page=2147483648&pageSize=10",
    "page=9007199254740991&pageSize=10"
  ];
  for (const query of clampedQueries) {
    const body = await parse(query);
    expect(body.connectionsPage, `query ${query}`).toBe(pageOne.connectionsTotalPages);
    expect(body.connectionsPageSize, `query ${query}`).toBe(10);
    expect(body.connectionsTotal, `query ${query}`).toBe(pageOne.connectionsTotal);
    expect(body.connectionsTotalPages, `query ${query}`).toBe(pageOne.connectionsTotalPages);
    expect(body.connections.map((row) => row.id), `query ${query}`).toEqual(lastPage.connections.map((row) => row.id));
  }
  await admin.close();
});

test("health reports measured storage, Qdrant, queue, worker and Redis architecture states", async ({ browser }) => {
  const admin = await signInContext(browser, adminEmail);
  const response = await admin.request.get("/api/admin/health");
  expect(response.status()).toBe(200);
  const body = (await response.json()) as {
    checks: Record<string, { status?: string; [key: string]: unknown }>;
    metricSources: string[];
  };
  for (const key of ["storage", "qdrant", "redis", "backgroundProcessing", "workers", "queue"]) {
    expect(body.checks[key], `health check ${key}`).toBeDefined();
  }
  expect(body.checks.redis?.status).toBe("not-used");
  expect(["ok", "error", "unconfigured"]).toContain(body.checks.storage?.status);
  expect(["ok", "error", "disabled"]).toContain(body.checks.qdrant?.status);
  expect(["ok", "degraded"]).toContain(body.checks.backgroundProcessing?.status);
  expect(["active", "idle", "degraded"]).toContain(body.checks.workers?.status);
  const serialized = JSON.stringify(body);
  expect(serialized).not.toContain(password);
  await admin.close();
});
