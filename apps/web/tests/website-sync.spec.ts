import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { expect, test, type Page } from "@playwright/test";
import { prisma } from "@paper-viewer/db";
import bcrypt from "bcryptjs";

const password = "website-sync-e2e-password";
const run = randomUUID().slice(0, 8);
const email = `website-sync-${run}@example.com`;
const outsiderEmail = `website-sync-outsider-${run}@example.com`;

let userId = "";
let workspaceId = "";
let outsiderId = "";
let outsiderWorkspaceId = "";
let server: Server;
let siteUrl = "";

type SiteState = {
  version: number;
  title: string;
  body: string[];
  status: number;
  etagMode: "match" | "stale";
  delayMs: number;
};

const state: SiteState = {
  version: 1,
  title: "Synchronization Article",
  body: ["Paragraph one: initial source content.", "Paragraph two: stable explanation.", "Conclusion: original ending."],
  status: 200,
  etagMode: "match",
  delayMs: 0
};

function renderHtml(): string {
  return `<!doctype html><html lang="en"><head><title>${state.title}</title><meta name="description" content="Sync fixture"></head><body><article>${state.body.map((p) => `<p>${p}</p>`).join("")}</article></body></html>`;
}

test.beforeAll(async () => {
  server = createServer((request, response) => {
    setTimeout(() => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      if (url.pathname === "/slow") state.delayMs = 1200;
      if (url.pathname === "/reset-delay") state.delayMs = 0;
      if (state.status !== 200) {
        response.writeHead(state.status, { "Content-Type": "text/html" });
        response.end("<html><body>fixture error</body></html>");
        return;
      }
      const etag = state.etagMode === "match" ? `"v${state.version}"` : '"stale-etag"';
      if (request.headers["if-none-match"] === etag) {
        response.writeHead(304, { ETag: etag, "Last-Modified": "Tue, 15 Dec 2026 10:00:00 GMT" });
        response.end();
        return;
      }
      response.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        ETag: etag,
        "Last-Modified": "Tue, 15 Dec 2026 10:00:00 GMT"
      });
      response.end(renderHtml());
    }, state.delayMs);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (typeof address !== "object" || !address) throw new Error("no fixture server address");
  siteUrl = `http://127.0.0.1:${address.port}`;

  const hash = await bcrypt.hash(password, 10);
  const owner = await prisma.user.create({
    data: {
      email,
      name: "Website Sync Owner",
      passwordHash: hash,
      memberships: { create: { role: "owner", workspace: { create: { name: `Website Sync ${run}` } } } }
    },
    include: { memberships: true }
  });
  userId = owner.id;
  workspaceId = owner.memberships[0]!.workspaceId;
  const outsider = await prisma.user.create({
    data: {
      email: outsiderEmail,
      name: "Website Sync Outsider",
      passwordHash: hash,
      memberships: { create: { role: "owner", workspace: { create: { name: `Website Sync Outsider ${run}` } } } }
    },
    include: { memberships: true }
  });
  outsiderId = outsider.id;
  outsiderWorkspaceId = outsider.memberships[0]!.workspaceId;
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.websiteResource.deleteMany({ where: { workspaceId } }).catch(() => undefined);
  if (workspaceId) await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
  if (outsiderWorkspaceId) await prisma.workspace.delete({ where: { id: outsiderWorkspaceId } }).catch(() => undefined);
  await prisma.user.deleteMany({ where: { id: { in: [userId, outsiderId].filter(Boolean) } } }).catch(() => undefined);
  await prisma.$disconnect();
});

async function signIn(page: Page, address: string): Promise<void> {
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  await page.getByPlaceholder(/email/i).fill(address);
  await page.getByPlaceholder(/password/i).fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 30_000 });
  await page.waitForLoadState("networkidle").catch(() => undefined);
}

test.use({ locale: "en-US" });
test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

test("refresh captures immutable versions, detects changes, compares and preserves research artifacts", async ({ browser, page }) => {
  await signIn(page, email);
  await page.goto(`/w/${workspaceId}/websites`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("website-url-input").fill(`${siteUrl}/article`);
  await page.getByTestId("website-add-submit").click();
  await expect(page).toHaveURL(new RegExp(`/w/${workspaceId}/websites/[^/?]+$`), { timeout: 30_000 });
  const websiteId = page.url().split("/").pop()!;
  await expect(page.getByTestId("website-reading-view")).toContainText("Paragraph one: initial source content.");

  const v1 = await page.evaluate(async ({ ws, id }) => {
    const data = await (await fetch(`/api/w/${ws}/websites/${id}`)).json();
    return data.website;
  }, { ws: workspaceId, id: websiteId });
  const v1SnapshotId = v1.snapshot.id;
  expect(v1.resource.currentVersion).toBe(1);
  expect(v1.resource.lastChangeStatus).toBe("INITIAL");

  // Annotate v1 and create a report bound to the current immutable snapshot.
  await page.getByTestId("annotation-quote").fill("Paragraph one: initial source content.");
  await page.getByTestId("annotation-note").fill("Version-one reading note.");
  await page.getByTestId("annotation-save").click();
  await expect(page.getByTestId("website-annotation-item")).toContainText("Version-one reading note.");
  const reportCreate = await page.evaluate(async ({ ws, id }) => {
    const response = await fetch(`/api/w/${ws}/reports`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: "Website report from v1",
        subjectType: "WEBSITE",
        subjectId: id,
        sections: { summary: "Report drafted against snapshot v1." },
        visibility: "WORKSPACE"
      })
    });
    return { status: response.status, body: await response.json() };
  }, { ws: workspaceId, id: websiteId });
  expect(reportCreate.status).toBe(201);
  expect(reportCreate.body.report.subjectSnapshotId).toBe(v1SnapshotId);
  const reportId = reportCreate.body.report.id as string;

  // Change source content; refresh creates v2 and detects CONTENT_CHANGED.
  state.version = 2;
  state.body = ["Paragraph one: initial source content.", "Paragraph two: updated explanation with new detail.", "Conclusion: original ending."];
  await page.getByTestId("website-refresh-snapshot").click();
  await expect(page.getByTestId("website-notice")).toContainText(/Snapshot captured/i, { timeout: 20_000 });
  await expect(page.getByTestId("selected-snapshot-badge")).toContainText("v2");
  await expect(page.getByTestId("website-reading-view")).toContainText("updated explanation with new detail");
  const v2 = await page.evaluate(async ({ ws, id }) => (await (await fetch(`/api/w/${ws}/websites/${id}`)).json()).website, { ws: workspaceId, id: websiteId });
  expect(v2.resource.currentVersion).toBe(2);
  expect(v2.resource.lastChangeStatus).toBe("CONTENT_CHANGED");
  expect(v2.snapshot.changeStatus).toBe("CONTENT_CHANGED");
  expect(v2.snapshot.comparedToVersion).toBe(1);
  expect(v2.snapshots).toHaveLength(2);
  expect(v2.snapshots.find((s: { version: number }) => s.version === 1)?.isCurrent).toBe(false);

  // Old version remains immutable and viewable; annotation and report still reference v1.
  await expect(page.getByTestId("website-annotations")).toContainText("Snapshot v1");
  await expect(page.getByTestId("website-reports")).toContainText("Snapshot v1");
  await page.getByTestId("snapshot-view-1").click();
  await expect(page.getByTestId("historical-snapshot-note")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("website-reading-view")).toContainText("Paragraph two: stable explanation");
  await expect(page.getByTestId("website-reading-view")).not.toContainText("updated explanation");
  await page.getByRole("button", { name: /Return to current snapshot/i }).click();
  await expect(page.getByTestId("website-reading-view")).toContainText("updated explanation with new detail", { timeout: 15_000 });

  // Compare v1 → v2 through the API and UI.
  const compare = await page.evaluate(async ({ ws, id }) => (await (await fetch(`/api/w/${ws}/websites/${id}/compare?from=1&to=2`)).json()).comparison, { ws: workspaceId, id: websiteId });
  expect(compare.textComparable).toBe(true);
  expect(compare.contentSame).toBe(false);
  expect(compare.diff.stats.paragraphsAdded).toBeGreaterThanOrEqual(1);
  expect(compare.diff.stats.paragraphsRemoved).toBeGreaterThanOrEqual(1);
  await page.getByTestId("compare-run").click();
  await expect(page.getByTestId("compare-result")).toContainText("updated explanation", { timeout: 15_000 });
  await expect(page.getByTestId("compare-result")).toContainText("stable explanation");

  // Existing report still points at v1 after new snapshots; refresh does not rewrite it.
  const reportAfter = await page.evaluate(async ({ ws, rid }) => (await (await fetch(`/api/w/${ws}/reports/${rid}`)).json()).report, { ws: workspaceId, rid: reportId });
  expect(reportAfter.subjectSnapshotId).toBe(v1SnapshotId);

  // Metadata-only change creates v3 without content change.
  state.version = 3;
  state.title = "Synchronization Article (Revised Title)";
  await page.getByTestId("website-refresh-snapshot").click();
  await expect(page.getByTestId("selected-snapshot-badge")).toContainText("v3", { timeout: 20_000 });
  const v3 = await page.evaluate(async ({ ws, id }) => (await (await fetch(`/api/w/${ws}/websites/${id}`)).json()).website, { ws: workspaceId, id: websiteId });
  expect(v3.resource.lastChangeStatus).toBe("METADATA_ONLY");
  expect(v3.snapshot.changeStatus).toBe("METADATA_ONLY");
  expect(v3.snapshot.comparedToVersion).toBe(2);
  const compareMetadata = await page.evaluate(async ({ ws, id }) => (await (await fetch(`/api/w/${ws}/websites/${id}/compare?from=2&to=3`)).json()).comparison, { ws: workspaceId, id: websiteId });
  expect(compareMetadata.contentSame).toBe(true);
  expect(compareMetadata.metadataChanges.some((c: { field: string }) => c.field === "title")).toBe(true);

  // Unchanged refresh uses conditional headers and records an UNCHANGED snapshot.
  await page.getByTestId("website-refresh-snapshot").click();
  await expect(page.getByTestId("selected-snapshot-badge")).toContainText("v4", { timeout: 20_000 });
  const v4 = await page.evaluate(async ({ ws, id }) => (await (await fetch(`/api/w/${ws}/websites/${id}`)).json()).website, { ws: workspaceId, id: websiteId });
  expect(v4.resource.lastChangeStatus).toBe("UNCHANGED");
  expect(v4.snapshot.changeStatus).toBe("UNCHANGED");
  expect(v4.snapshot.comparedToVersion).toBe(3);
  expect(v4.snapshot.httpStatus).toBe(304);

  // Source failure creates a failed historical attempt but preserves current readable v4.
  state.status = 503;
  await page.getByTestId("website-refresh-snapshot").click();
  await expect(page.getByTestId("last-refresh-failure")).toBeVisible({ timeout: 20_000 });
  const afterFailure = await page.evaluate(async ({ ws, id }) => (await (await fetch(`/api/w/${ws}/websites/${id}`)).json()).website, { ws: workspaceId, id: websiteId });
  expect(afterFailure.resource.currentVersion).toBe(4);
  expect(afterFailure.resource.lastChangeStatus).toBe("UNAVAILABLE");
  expect(afterFailure.latestAttempt.version).toBe(5);
  expect(afterFailure.latestAttempt.extractionStatus).toBe("FAILED");
  expect(afterFailure.snapshot.version).toBe(4);
  expect(afterFailure.snapshot.textContent).toContain("updated explanation");
  await expect(page.getByTestId("website-reading-view")).toContainText("updated explanation with new detail");

  // Recovery captures v6 and keeps failed v5 in history; comparison with failed snapshot is honest.
  state.status = 200;
  await page.getByTestId("website-refresh-snapshot").click();
  await expect(page.getByTestId("selected-snapshot-badge")).toContainText("v6", { timeout: 20_000 });
  const recovered = await page.evaluate(async ({ ws, id }) => (await (await fetch(`/api/w/${ws}/websites/${id}`)).json()).website, { ws: workspaceId, id: websiteId });
  expect(recovered.resource.currentVersion).toBe(6);
  expect(recovered.resource.lastChangeStatus).toBe("UNCHANGED");
  expect(recovered.snapshots.find((s: { version: number }) => s.version === 5)?.extractionStatus).toBe("FAILED");
  const failedCompare = await page.evaluate(async ({ ws, id }) => (await (await fetch(`/api/w/${ws}/websites/${id}/compare?from=4&to=5`)).json()).comparison, { ws: workspaceId, id: websiteId });
  expect(failedCompare.textComparable).toBe(false);
  expect(failedCompare.contentSame).toBeNull();
  expect(failedCompare.unavailableReason).toBe("to_snapshot_unavailable");

  // Concurrent refresh is rejected while the lease is held.
  state.delayMs = 1200;
  const concurrent = await page.evaluate(async ({ ws, id }) => {
    const first = fetch(`/api/w/${ws}/websites/${id}/refresh`, { method: "POST" }).then(async (r) => ({ status: r.status, body: await r.json() }));
    await new Promise((resolve) => setTimeout(resolve, 150));
    const second = await fetch(`/api/w/${ws}/websites/${id}/refresh`, { method: "POST" });
    const secondBody = await second.json();
    const firstResult = await first;
    return { firstStatus: firstResult.status, secondStatus: second.status, secondBody };
  }, { ws: workspaceId, id: websiteId });
  expect(concurrent.firstStatus).toBe(200);
  expect(concurrent.secondStatus).toBe(409);
  expect(concurrent.secondBody.code).toBe("REFRESH_IN_PROGRESS");
  state.delayMs = 0;

  // Workspace isolation: another user cannot read, refresh or compare this website.
  const outsiderContext = await browser.newContext({ locale: "en-US" });
  const outsiderPage = await outsiderContext.newPage();
  await signIn(outsiderPage, outsiderEmail);
  const isolation = await outsiderPage.evaluate(async ({ ws, otherWs, id }) => {
    const wrongWsRead = await fetch(`/api/w/${otherWs}/websites/${id}`);
    const wrongWsRefresh = await fetch(`/api/w/${otherWs}/websites/${id}/refresh`, { method: "POST" });
    const wrongWsCompare = await fetch(`/api/w/${otherWs}/websites/${id}/compare?from=1&to=2`);
    const ownWsForeignWebsite = await fetch(`/api/w/${ws}/websites/${id}`);
    return {
      wrongWsRead: wrongWsRead.status,
      wrongWsRefresh: wrongWsRefresh.status,
      wrongWsCompare: wrongWsCompare.status,
      ownWsForeignWebsite: ownWsForeignWebsite.status
    };
  }, { ws: workspaceId, otherWs: outsiderWorkspaceId, id: websiteId });
  expect(isolation).toEqual({ wrongWsRead: 404, wrongWsRefresh: 404, wrongWsCompare: 404, ownWsForeignWebsite: 404 });
  await outsiderContext.close();
});
