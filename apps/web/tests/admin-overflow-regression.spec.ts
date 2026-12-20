import { randomUUID } from "node:crypto";
import { expect, test, type Browser, type BrowserContext } from "./stable-test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";

/**
 * IV-01 regression suite: pathological long unbroken workspace identifiers,
 * audit tokens, and unbroken strings must not cause document-level horizontal
 * overflow on /admin or /admin/workspaces/[workspaceId] at desktop or narrow
 * mobile widths, in both LTR and RTL layouts. Tables remain horizontally
 * scrollable through focusable, named regions instead of being clipped.
 */

test.use({ locale: "en-US" });
test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

const baseURL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000";
const password = "admin-iv01-e2e-password-123";
const run = randomUUID().slice(0, 8);
const adminEmail = `admin-iv01-${run}@example.com`;
const ownerEmail = `owner-iv01-${run}-${"x".repeat(40)}@example.test`;
const ownerName = `Owner-${run}-${"M".repeat(90)}`;
const workspaceId = `ws-iv01-${run}-${"W".repeat(90)}`;
const workspaceName = `Workspace-${run}-${"N".repeat(90)}`;
const auditActor = `AuditActor-${run}-${"A".repeat(90)}`;
const auditEventToken = `AUDIT_EVENT_TOKEN_${"E".repeat(90)}`;
const auditTargetToken = `target-${run}-${"T".repeat(90)}`;

let adminId = "";
let ownerId = "";

async function signInContext(browser: Browser): Promise<BrowserContext> {
  const context = await browser.newContext({ locale: "en-US", viewport: { width: 1440, height: 1000 } });
  const response = await context.request.post("/api/auth/login", {
    form: { email: adminEmail, password },
    maxRedirects: 0,
    failOnStatusCode: false
  });
  expect(response.status()).toBe(303);
  return context;
}

test.beforeAll(async () => {
  const hash = await bcrypt.hash(password, 10);
  const admin = await prisma.user.create({
    data: {
      email: adminEmail,
      name: "IV-01 Platform Admin",
      passwordHash: hash,
      emailVerifiedAt: new Date(),
      platformRole: "PLATFORM_ADMIN"
    }
  });
  adminId = admin.id;
  const owner = await prisma.user.create({
    data: {
      email: ownerEmail,
      name: ownerName,
      passwordHash: hash,
      emailVerifiedAt: new Date()
    }
  });
  ownerId = owner.id;
  await prisma.workspace.create({
    data: {
      id: workspaceId,
      name: workspaceName,
      createdById: ownerId,
      memberships: { create: { userId: ownerId, role: "owner" } }
    }
  });
  await prisma.auditEvent.create({
    data: {
      workspaceId,
      workspaceName,
      actorId: ownerId,
      actorName: auditActor,
      action: "USER_REGISTERED",
      event: auditEventToken,
      targetType: "User",
      targetId: auditTargetToken,
      outcome: "SUCCESS"
    }
  });
});

test.afterAll(async () => {
  if (workspaceId) await prisma.workspace.deleteMany({ where: { id: workspaceId } }).catch(() => undefined);
  if (adminId) await prisma.user.deleteMany({ where: { id: adminId } }).catch(() => undefined);
  if (ownerId) await prisma.user.deleteMany({ where: { id: ownerId } }).catch(() => undefined);
  await prisma.$disconnect();
});

test("long unbroken workspace and audit tokens do not overflow overview or workspace detail", async ({ browser }) => {
  const admin = await signInContext(browser);
  const page = await admin.newPage();
  const routes = ["/admin", `/admin/workspaces/${workspaceId}`];
  const locales = [
    ["en", "ltr"],
    ["fa", "rtl"]
  ] as const;
  const viewports = [
    { width: 1440, height: 1000 },
    { width: 375, height: 812 },
    { width: 320, height: 640 }
  ];

  for (const [locale, dir] of locales) {
    await admin.addCookies([{ name: "NEXT_LOCALE", value: locale, url: baseURL }]);
    for (const viewport of viewports) {
      await page.setViewportSize(viewport);
      for (const path of routes) {
        const response = await page.goto(path, { waitUntil: "networkidle" });
        expect(response?.status(), `${locale} ${viewport.width}px ${path}`).toBe(200);
        expect(await page.evaluate(() => document.documentElement.dir), `${locale} ${path}`).toBe(dir);

        // Document-level overflow must be fixed at the source, not hidden globally.
        const documentMetrics = await page.evaluate(() => {
          const html = document.documentElement;
          const body = document.body;
          return {
            htmlScrollWidth: html.scrollWidth,
            htmlClientWidth: html.clientWidth,
            bodyScrollWidth: body.scrollWidth,
            bodyClientWidth: body.clientWidth,
            htmlOverflowX: getComputedStyle(html).overflowX,
            bodyOverflowX: getComputedStyle(body).overflowX
          };
        });
        expect(documentMetrics.htmlScrollWidth, `${locale} ${viewport.width}px ${path} document overflow`).toBeLessThanOrEqual(
          documentMetrics.htmlClientWidth + 1
        );
        expect(documentMetrics.bodyScrollWidth, `${locale} ${viewport.width}px ${path} body overflow`).toBeLessThanOrEqual(
          documentMetrics.bodyClientWidth + 1
        );
        expect(["hidden", "clip"]).not.toContain(documentMetrics.htmlOverflowX);
        expect(["hidden", "clip"]).not.toContain(documentMetrics.bodyOverflowX);

        const main = page.locator("main");
        await expect(main).toBeVisible();
        const mainText = await main.innerText();
        if (path === "/admin") {
          await expect(page.getByTestId("admin-overview")).toBeVisible();
          expect(mainText, `${locale} overview long audit actor`).toContain(auditActor);
          expect(mainText, `${locale} overview long workspace name`).toContain(workspaceName);
        } else {
          await expect(page.getByTestId("admin-workspace-detail")).toBeVisible();
          expect(mainText, `${locale} workspace name`).toContain(workspaceName);
          expect(mainText, `${locale} workspace id`).toContain(workspaceId);
          expect(mainText, `${locale} long audit event token`).toContain(auditEventToken);
          expect(mainText, `${locale} long audit actor`).toContain(auditActor);
          expect(mainText, `${locale} long audit target token`).toContain(auditTargetToken);

          const heading = await page.locator("h1").evaluate((element) => {
            const rect = element.getBoundingClientRect();
            return { scrollWidth: element.scrollWidth, clientWidth: element.clientWidth, left: rect.left, right: rect.right };
          });
          expect(heading.scrollWidth, `${locale} ${viewport.width}px workspace heading overflow`).toBeLessThanOrEqual(heading.clientWidth + 1);
          expect(heading.left, `${locale} ${viewport.width}px workspace heading left clip`).toBeGreaterThanOrEqual(-1);
          expect(heading.right, `${locale} ${viewport.width}px workspace heading right clip`).toBeLessThanOrEqual(viewport.width + 1);
        }

        // Non-table text blocks wrap instead of clipping or stretching the page.
        const paragraphs = page.locator("main p");
        const paragraphCount = await paragraphs.count();
        for (let index = 0; index < paragraphCount; index += 1) {
          const paragraph = paragraphs.nth(index);
          const metrics = await paragraph.evaluate((element) => ({
            scrollWidth: element.scrollWidth,
            clientWidth: element.clientWidth,
            text: (element.textContent ?? "").slice(0, 60)
          }));
          expect(metrics.scrollWidth, `${locale} ${viewport.width}px ${path} paragraph "${metrics.text}" overflow`).toBeLessThanOrEqual(
            metrics.clientWidth + 1
          );
        }

        // Tables remain usable via focusable, named horizontal scroll regions.
        const regions = page.locator('[role="region"][aria-label]');
        const regionCount = await regions.count();
        expect(regionCount, `${locale} ${viewport.width}px ${path} table regions`).toBeGreaterThan(0);
        for (let index = 0; index < regionCount; index += 1) {
          const region = regions.nth(index);
          expect(await region.getAttribute("tabindex"), `${path} region tabindex`).toBe("0");
          expect((await region.getAttribute("aria-label"))?.length, `${path} region label`).toBeGreaterThan(0);
          await region.focus();
          expect(await region.evaluate((element) => document.activeElement === element), `${path} region keyboard focus`).toBe(true);
          const rect = await region.evaluate((element) => {
            const bounds = element.getBoundingClientRect();
            return { left: bounds.left, right: bounds.right };
          });
          expect(rect.left, `${locale} ${viewport.width}px ${path} region left clip`).toBeGreaterThanOrEqual(-1);
          expect(rect.right, `${locale} ${viewport.width}px ${path} region right clip`).toBeLessThanOrEqual(viewport.width + 1);
        }
      }
    }
  }
  await admin.close();
});
