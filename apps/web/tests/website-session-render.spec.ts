import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { expect, test, type Page } from "@playwright/test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";

const password = "website-session-e2e-password";
const run = randomUUID().slice(0, 8);
const email = `website-session-${run}@example.com`;

let userId = "";
let workspaceId = "";
let server: Server;
let siteUrl = "";

function startSite(): Promise<string> {
  return new Promise((resolve) => {
    server = createServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      if (url.pathname === "/js-app") {
        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        response.end(`<!doctype html><html lang="en"><head><title>JS Rendered Article</title></head><body>
          <div id="root">Loading static placeholder.</div>
          <script>
            document.getElementById('root').innerHTML = '<p>Rendered by JavaScript content for ResearchFlow browser capture.</p>';
            fetch('http://169.254.169.254/latest/meta-data/').then(function(r){ return r.text(); }).then(function(t){ document.body.setAttribute('data-metadata', t.slice(0,50)); }).catch(function(){ document.body.setAttribute('data-metadata', 'blocked'); });
          </script>
        </body></html>`);
        return;
      }
      if (url.pathname === "/private") {
        const cookie = request.headers.cookie ?? "";
        const auth = request.headers.authorization ?? "";
        if (cookie.includes("session=ok") || /^Bearer\s+private-token/.test(auth)) {
          response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          response.end(`<!doctype html><html lang="en"><head><title>Private Research Page</title></head><body><article><p>Authenticated research content visible only with the researcher's own session.</p></article></body></html>`);
          return;
        }
        response.writeHead(401, { "Content-Type": "text/html; charset=utf-8" });
        response.end(`<!doctype html><html lang="en"><head><title>Sign in required</title></head><body><p>Authentication required.</p></body></html>`);
        return;
      }
      response.writeHead(404, { "Content-Type": "text/html" });
      response.end("<html><body>Not found</body></html>");
    });
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      resolve(`http://127.0.0.1:${port}`);
    });
  });
}

test.use({ locale: "en-US" });
test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

test.beforeAll(async () => {
  siteUrl = await startSite();
  const user = await prisma.user.create({
    data: {
      email,
      name: "Website Session Owner",
      passwordHash: await bcrypt.hash(password, 10),
      memberships: { create: { role: "owner", workspace: { create: { name: `Website Session ${run}` } } } }
    },
    include: { memberships: true }
  });
  userId = user.id;
  workspaceId = user.memberships[0]!.workspaceId;
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.websiteResource.deleteMany({ where: { workspaceId } }).catch(() => undefined);
  if (workspaceId) await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
  if (userId) await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
  await prisma.$disconnect();
});

async function signIn(page: Page): Promise<void> {
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  await page.getByPlaceholder(/email/i).fill(email);
  await page.getByPlaceholder(/password/i).fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });
  await page.waitForLoadState("networkidle").catch(() => undefined);
}

test("renders JavaScript pages in an isolated browser boundary that still blocks internal networks", async ({ page }) => {
  await signIn(page);
  await page.goto(`/w/${workspaceId}/websites`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("website-url-input").fill(`${siteUrl}/js-app`);
  await page.getByTestId("website-add-submit").click();
  await expect(page).toHaveURL(new RegExp(`/w/${workspaceId}/websites/[^/?]+$`), { timeout: 40_000 });
  const reading = page.getByTestId("website-reading-view");
  await expect(reading).toContainText("Rendered by JavaScript content for ResearchFlow browser capture.", { timeout: 30_000 });
  await expect(reading).not.toContainText("Loading static placeholder");
  const detail = await page.evaluate(async ({ ws }) => {
    const list = await (await fetch(`/api/w/${ws}/websites`)).json();
    const id = list.websites.find((item: { normalizedUrl: string }) => item.normalizedUrl.endsWith("/js-app")).id;
    const data = await (await fetch(`/api/w/${ws}/websites/${id}`)).json();
    return data.website;
  }, { ws: workspaceId });
  expect(detail.snapshot.extractor).toBe("researchflow-website-browser");
  expect(detail.snapshot.textContent).not.toContain("ami-id");
  expect(detail.snapshot.textContent).not.toContain("169.254.169.254");
});

test("uses an explicit user-owned session header, masks it, and reports revocation honestly", async ({ page }) => {
  await signIn(page);
  await page.goto(`/w/${workspaceId}/websites`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("website-url-input").fill(`${siteUrl}/private`);
  await page.getByTestId("website-add-submit").click();
  await expect(page).toHaveURL(new RegExp(`/w/${workspaceId}/websites/[^/?]+$`), { timeout: 40_000 });
  const websiteId = page.url().split("/").pop()!;
  await expect(page.getByTestId("website-failure-state")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("website-session-status")).toContainText("No session configured");

  const secretHeader = "session=ok; private=super-secret-value";
  await page.getByTestId("website-session-value").fill(secretHeader);
  await page.getByTestId("website-session-save").click();
  await expect(page.getByTestId("website-session-message")).toContainText("Session saved", { timeout: 15_000 });
  await expect(page.getByTestId("website-session-status")).toContainText("Untested");
  await expect(page.getByTestId("website-session")).not.toContainText("super-secret-value");

  // The credential is encrypted at rest and never returned by APIs.
  const stored = await prisma.websiteAccessSession.findUniqueOrThrow({
    where: { workspaceId_userId_domain: { workspaceId, userId, domain: new URL(siteUrl).host } }
  });
  expect(stored.credentialEnvelope).toBeTruthy();
  expect(stored.credentialEnvelope).not.toContain("super-secret-value");
  const apiDetail = await page.evaluate(async ({ ws, id }) => (await (await fetch(`/api/w/${ws}/websites/${id}`)).text()), { ws: workspaceId, id: websiteId });
  expect(apiDetail).not.toContain("super-secret-value");
  expect(apiDetail).toContain('"configured":true');

  await page.getByTestId("website-refresh-snapshot").click();
  await expect(page.getByTestId("website-reading-view")).toContainText("Authenticated research content visible only", { timeout: 30_000 });
  await expect(page.getByTestId("website-session-status")).toContainText("Accepted on last fetch");
  const afterFetch = await prisma.websiteAccessSession.findUniqueOrThrow({
    where: { workspaceId_userId_domain: { workspaceId, userId, domain: new URL(siteUrl).host } },
    select: { status: true, lastUsedAt: true }
  });
  expect(afterFetch.status).toBe("WORKING");
  expect(afterFetch.lastUsedAt).not.toBeNull();

  await page.getByTestId("website-session-revoke").click();
  await expect(page.getByTestId("website-session-message")).toContainText("Session revoked", { timeout: 15_000 });
  await expect(page.getByTestId("website-session-status")).toContainText("No session configured");
  await expect(prisma.websiteAccessSession.count({ where: { workspaceId, userId } })).resolves.toBe(0);

  // A failed refresh after revocation preserves the last readable snapshot.
  await page.getByTestId("website-refresh-snapshot").click();
  await expect(page.getByTestId("last-refresh-failure")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("website-reading-view")).toContainText("Authenticated research content visible only");
  const finalDetail = await page.evaluate(async ({ ws, id }) => (await (await fetch(`/api/w/${ws}/websites/${id}`)).json()).website, { ws: workspaceId, id: websiteId });
  expect(finalDetail.resource.accessStatus).toBe("ACCESS_RESTRICTED");
  expect(finalDetail.resource.lastChangeStatus).toBe("ACCESS_RESTRICTED");
  expect(finalDetail.resource.lastRefreshError).toBe("http_401");
});

test("rejects malformed session headers and authorization for archived workspaces", async ({ page, request }) => {
  await signIn(page);
  await page.goto(`/w/${workspaceId}/websites`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("website-url-input").fill(`${siteUrl}/js-app`);
  await page.getByTestId("website-add-submit").click();
  await expect(page).toHaveURL(/\/websites\/[^/?]+$/, { timeout: 40_000 });
  const websiteId = page.url().split("/").pop()!;
  const invalid = await page.request.put(`/api/w/${workspaceId}/websites/${websiteId}/session`, {
    data: { headerName: "COOKIE", value: "not-a-cookie" }
  });
  expect(invalid.status()).toBe(400);
  const headerInjection = await page.request.put(`/api/w/${workspaceId}/websites/${websiteId}/session`, {
    data: { headerName: "COOKIE", value: "session=ok\r\nX-Evil: 1" }
  });
  expect(headerInjection.status()).toBe(400);
  const unauthenticated = await request.get(`/api/w/${workspaceId}/websites/${websiteId}/session`);
  expect(unauthenticated.status()).toBe(401);

  await prisma.workspace.update({ where: { id: workspaceId }, data: { status: "ARCHIVED" } });
  try {
    const archived = await page.request.put(`/api/w/${workspaceId}/websites/${websiteId}/session`, {
      data: { headerName: "COOKIE", value: "session=ok" }
    });
    expect(archived.status()).toBe(403);
  } finally {
    await prisma.workspace.update({ where: { id: workspaceId }, data: { status: "ACTIVE" } });
  }
});
