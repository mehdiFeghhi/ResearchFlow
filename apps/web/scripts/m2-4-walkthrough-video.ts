/**
 * M2-4 product walkthrough video recorder (development-only).
 *
 * Records a real browser session against the production build and the
 * disposable M2-4 demonstration Workspace, with burned-in captions injected
 * as a page overlay. The MP4 container/manifest conversion is performed by
 * the operator with ffmpeg after recording (see docs/media/README.md).
 *
 * Prerequisites:
 *   1. A disposable database seeded/augmented by `scripts/m2-4-visual-qa.ts`
 *      (or an equivalent demonstration Workspace named "Aurora Research
 *      Collective" with the demo owner account).
 *   2. Production server running at M2_WALKTHROUGH_BASE_URL (default
 *      http://127.0.0.1:3100) pointed at that database.
 *
 * Example:
 *
 *   M2_WALKTHROUGH_BASE_URL=http://127.0.0.1:3100 \
 *   M2_WALKTHROUGH_CHROMIUM_PATH=/snap/bin/chromium \
 *   M2_WALKTHROUGH_OUTPUT_DIR=/tmp/opencode/rf-walkthrough \
 *   corepack pnpm --filter @paper-viewer/web exec tsx scripts/m2-4-walkthrough-video.ts
 */
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium, type Page } from "@playwright/test";

const BASE_URL = (process.env.M2_WALKTHROUGH_BASE_URL ?? "http://127.0.0.1:3100").replace(/\/$/, "");
const CHROMIUM_PATH =
  process.env.M2_WALKTHROUGH_CHROMIUM_PATH ??
  process.env.M2_VISUAL_QA_CHROMIUM_PATH ??
  "/snap/bin/chromium";
const OUTPUT_DIR = process.env.M2_WALKTHROUGH_OUTPUT_DIR ?? "/tmp/opencode/rf-walkthrough";
const DEMO_EMAIL = process.env.M2_WALKTHROUGH_EMAIL ?? "ava@aurora.example";
const DEMO_PASSWORD = process.env.M2_WALKTHROUGH_PASSWORD ?? "researchflow-demo";

const OVERLAY_SCRIPT = `(() => {
  window.__rfCaptionText = window.__rfCaptionText || "";
  window.__rfTitleData = window.__rfTitleData || null;
  const ensureCaption = () => {
    let host = document.getElementById("rf-video-caption");
    if (!host) {
      host = document.createElement("div");
      host.id = "rf-video-caption";
      Object.assign(host.style, {
        position: "fixed", left: "28px", right: "28px", bottom: "28px",
        zIndex: "2147483647", pointerEvents: "none", display: "flex",
        justifyContent: "flex-start", fontFamily: "Inter, system-ui, -apple-system, sans-serif"
      });
      const box = document.createElement("div");
      box.id = "rf-video-caption-box";
      Object.assign(box.style, {
        background: "rgba(4,10,20,0.90)", color: "#f8fbff", padding: "14px 20px",
        borderRadius: "12px", fontSize: "19px", lineHeight: "1.45", fontWeight: "500",
        border: "1px solid rgba(94,234,212,0.55)", boxShadow: "0 10px 34px rgba(0,0,0,0.4)",
        maxWidth: "1040px", letterSpacing: "0.01em"
      });
      host.appendChild(box);
    }
    if (!document.body.contains(host)) document.body.appendChild(host);
    return host;
  };
  window.__rfSetCaption = (text) => {
    window.__rfCaptionText = text || "";
    const host = ensureCaption();
    const box = host.querySelector("#rf-video-caption-box");
    if (box) box.textContent = text || "";
  };
  window.__rfHideCaption = () => {
    window.__rfCaptionText = "";
    const host = document.getElementById("rf-video-caption");
    if (host) host.remove();
  };
  window.__rfSetTitle = (title, subtitle) => {
    window.__rfHideCaption();
    let overlay = document.getElementById("rf-video-title");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "rf-video-title";
      Object.assign(overlay.style, {
        position: "fixed", inset: "0", zIndex: "2147483646", pointerEvents: "none",
        display: "flex", alignItems: "center", justifyContent: "center",
        background: "radial-gradient(ellipse at 50% 40%, #10233e 0%, #070c15 62%, #040812 100%)",
        color: "#f8fbff", fontFamily: "Inter, system-ui, -apple-system, sans-serif"
      });
      const card = document.createElement("div");
      card.id = "rf-video-title-card";
      Object.assign(card.style, { textAlign: "center", padding: "40px 56px", maxWidth: "1080px" });
      const accent = document.createElement("div");
      accent.id = "rf-video-title-accent";
      Object.assign(accent.style, {
        width: "84px", height: "3px", margin: "0 auto 26px", borderRadius: "999px",
        background: "linear-gradient(90deg, #2dd4bf, #e6c98f)"
      });
      const heading = document.createElement("div");
      heading.id = "rf-video-title-heading";
      Object.assign(heading.style, { fontSize: "56px", fontWeight: "700", letterSpacing: "0.04em", lineHeight: "1.1" });
      const sub = document.createElement("div");
      sub.id = "rf-video-title-subtitle";
      Object.assign(sub.style, { marginTop: "18px", fontSize: "22px", lineHeight: "1.5", color: "#b9c7db" });
      card.appendChild(accent);
      card.appendChild(heading);
      card.appendChild(sub);
      overlay.appendChild(card);
    }
    if (!document.body.contains(overlay)) document.body.appendChild(overlay);
    const heading = overlay.querySelector("#rf-video-title-heading");
    const sub = overlay.querySelector("#rf-video-title-subtitle");
    if (heading) heading.textContent = title;
    if (sub) sub.textContent = subtitle;
  };
  window.__rfClearTitle = () => {
    const overlay = document.getElementById("rf-video-title");
    if (overlay) overlay.remove();
  };
  document.addEventListener("DOMContentLoaded", () => {
    if (window.__rfCaptionText) window.__rfSetCaption(window.__rfCaptionText);
  });
})();`;

type Scene = { name: string; startMs: number; caption: string };

async function setCaption(page: Page, text: string): Promise<void> {
  await page.evaluate((value) => {
    (window as unknown as { __rfSetCaption?: (text: string) => void }).__rfSetCaption?.(value);
  }, text);
}

async function showTitle(page: Page, title: string, subtitle: string): Promise<void> {
  await page.evaluate(
    ({ heading, subtitle: sub }) => {
      (
        window as unknown as {
          __rfSetTitle?: (heading: string, subtitle: string) => void;
        }
      ).__rfSetTitle?.(heading, sub);
    },
    { heading: title, subtitle }
  );
}

async function clearTitle(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as { __rfClearTitle?: () => void }).__rfClearTitle?.();
  });
}

async function main(): Promise<void> {
  await mkdir(OUTPUT_DIR, { recursive: true });
  const browser = await chromium.launch({
    headless: true,
    executablePath: CHROMIUM_PATH,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"]
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    locale: "en-US",
    colorScheme: "dark",
    recordVideo: { dir: OUTPUT_DIR, size: { width: 1440, height: 900 } }
  });
  await context.addCookies([
    { name: "NEXT_LOCALE", value: "en", domain: new URL(BASE_URL).hostname, path: "/" }
  ]);
  const page = await context.newPage();
  const video = page.video();
  if (!video) throw new Error("Playwright video recording is unavailable.");
  const scenes: Scene[] = [];
  const startedAt = Date.now();
  const mark = (name: string, caption: string) => {
    scenes.push({ name, startMs: Date.now() - startedAt, caption });
  };
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().includes("WebGL")) {
      console.log(`[browser console] ${message.text()}`);
    }
  });

  await page.addInitScript(OVERLAY_SCRIPT);
  await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" });
  await page.locator('[data-testid="auth-experience"]').waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForTimeout(1600);
  await showTitle(page, "ResearchFlow", "Collaborative Research Workstation — final integrated product walkthrough");
  await page.waitForTimeout(3000);
  await clearTitle(page);
  await setCaption(page, "Persianate authentication threshold — secure, accessible sign-in");
  mark("Auth", "Persianate authentication threshold — secure, accessible sign-in");
  await page.waitForTimeout(2200);
  await page.locator('input[name="email"]').fill(DEMO_EMAIL);
  await page.locator('input[name="password"]').fill(DEMO_PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => url.pathname !== "/login", { timeout: 30_000 });
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page.waitForTimeout(1400);

  const workspaceId = await page.evaluate(async () => {
    const response = await fetch("/api/workspaces", { headers: { accept: "application/json" } });
    const payload = (await response.json()) as { workspaces?: Array<{ id: string }> };
    return payload.workspaces?.[0]?.id ?? null;
  });
  if (!workspaceId) throw new Error("No Workspace resolved after login.");

  const caption = async (text: string) => setCaption(page, text);

  await page.goto(`${BASE_URL}/today`, { waitUntil: "domcontentloaded" });
  await page.locator("h1").first().waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForTimeout(900);
  await caption("Research Workstation — Today: workspace briefing, summary and quick access");
  mark("Today", "Research Workstation — Today: workspace briefing, summary and quick access");
  await page.waitForTimeout(3000);

  await page.goto(`${BASE_URL}/library`, { waitUntil: "domcontentloaded" });
  await page.locator("h1").first().waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForTimeout(900);
  await caption("Library — canonical papers, filters, topics and project context");
  mark("Library", "Library — canonical papers, filters, topics and project context");
  await page.waitForTimeout(2600);
  const resourceLink = page.locator('a[href^="/library/"]').first();
  if (await resourceLink.count()) {
    await resourceLink.click();
    await page.waitForLoadState("domcontentloaded").catch(() => undefined);
    await page.waitForTimeout(1300);
    await caption("Canonical paper page — metadata, evidence and a live Literature Galaxy Portal");
    mark("Library resource", "Canonical paper page — metadata, evidence and a live Literature Galaxy Portal");
    await page.waitForTimeout(2600);
    const portalEnter = page.getByTestId("portal-enter").first();
    if (await portalEnter.count()) {
      await portalEnter.click();
      await page.waitForURL((url) => url.pathname.endsWith("/galaxy"), { timeout: 20_000 });
    } else {
      await page.goto(`${BASE_URL}/w/${workspaceId}/galaxy`, { waitUntil: "domcontentloaded" });
    }
  } else {
    await page.goto(`${BASE_URL}/w/${workspaceId}/galaxy`, { waitUntil: "domcontentloaded" });
  }
  await page.locator('[data-testid="galaxy-explorer"]').first().waitFor({ state: "visible", timeout: 30_000 });
  await page.locator('[data-testid="galaxy-stage"]').waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForTimeout(2600);
  await caption("Literature Discovery Galaxy — recognizable classical documents in a deep interstellar atlas");
  mark("Galaxy", "Literature Discovery Galaxy — recognizable classical documents in a deep interstellar atlas");
  await page.waitForTimeout(2600);
  const galaxyZoomIn = page.getByTestId("galaxy-zoom-in").first();
  if (await galaxyZoomIn.count()) {
    await galaxyZoomIn.click();
    await page.waitForTimeout(900);
    await galaxyZoomIn.click();
    await page.waitForTimeout(1100);
    await caption("Smooth camera zoom and approach across the classical-document atlas");
    mark("Galaxy zoom", "Smooth camera zoom and approach across the classical-document atlas");
    await page.waitForTimeout(2000);
  }
  const galaxyNodes = page.locator('[data-testid^="galaxy-list-node-"]');
  if ((await galaxyNodes.count()) > 1) {
    await galaxyNodes.nth(1).click();
    await page.waitForTimeout(1700);
    await caption("Inspect relationships, provenance and evidence in the Galaxy inspector");
    mark("Galaxy inspect", "Inspect relationships, provenance and evidence in the Galaxy inspector");
    await page.waitForTimeout(2800);
  }

  await page.goto(`${BASE_URL}/w/${workspaceId}/journey`, { waitUntil: "domcontentloaded" });
  await page.locator('[data-testid="journey-experience"]').first().waitFor({ state: "visible", timeout: 30_000 });
  await page.locator('[data-testid="journey-atlas"] canvas').first().waitFor({ state: "attached", timeout: 30_000 });
  await page.waitForTimeout(3000);
  await caption("Research Journey — a living Persian carpet of researcher paths and shared canonical resources");
  mark("Journey", "Research Journey — a living Persian carpet of researcher paths and shared canonical resources");
  await page.waitForTimeout(3200);
  const journeyNode = page.locator('button[data-node-key^="PAPER:"]').first();
  if (await journeyNode.count()) {
    await journeyNode.evaluate((element) => (element as HTMLElement).click());
    await page.waitForTimeout(1900);
    await caption("Shared papers expose participant paths, details and an embedded Galaxy Portal");
    mark("Journey focused", "Shared papers expose participant paths, details and an embedded Galaxy Portal");
    await page.waitForTimeout(3000);
  }
  const graphTab = page.getByRole("tab", { name: /^Graph$/ }).first();
  if (await graphTab.count()) {
    await graphTab.click();
    await page.waitForTimeout(1200);
    await caption("Accessible 2D Graph, Tree, Timeline and Outline views complement the spatial atlas");
    mark("Journey 2D", "Accessible 2D Graph, Tree, Timeline and Outline views complement the spatial atlas");
    await page.waitForTimeout(2600);
  }

  await page.goto(`${BASE_URL}/reports?workspaceId=${encodeURIComponent(workspaceId)}`, {
    waitUntil: "domcontentloaded"
  });
  await page.locator("h1").first().waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForTimeout(900);
  await caption("Reports, findings and deliverables — publication status with provenance");
  mark("Reports", "Reports, findings and deliverables — publication status with provenance");
  await page.waitForTimeout(2900);

  await page.goto(`${BASE_URL}/w/${encodeURIComponent(workspaceId)}/work/tasks`, {
    waitUntil: "domcontentloaded"
  });
  await page.locator('[data-testid="research-task-panel"]').first().waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForTimeout(1000);
  await caption("Research tasks — table, board and detail with dependencies and deliverables");
  mark("Tasks", "Research tasks — table, board and detail with dependencies and deliverables");
  await page.waitForTimeout(2200);
  const taskLink = page.locator('[data-testid="research-task-table"] a').first();
  if (await taskLink.count()) {
    await taskLink.click();
    await page.waitForTimeout(1500);
    await caption("Task detail links ownership, dependencies, deliverables, activity and time tracking");
    mark("Task detail", "Task detail links ownership, dependencies, deliverables, activity and time tracking");
    await page.waitForTimeout(2800);
  }

  await page.goto(`${BASE_URL}/w/${encodeURIComponent(workspaceId)}/activity`, {
    waitUntil: "domcontentloaded"
  });
  await page.locator("h1").first().waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForTimeout(900);
  await caption("Research Work Journal — confirmed time, research contexts and reports");
  mark("Activity", "Research Work Journal — confirmed time, research contexts and reports");
  await page.waitForTimeout(2800);

  await page.goto(`${BASE_URL}/w/${encodeURIComponent(workspaceId)}/websites`, {
    waitUntil: "domcontentloaded"
  });
  await page.locator("h1").first().waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForTimeout(900);
  await caption("Website Research — versioned snapshots, annotations and authenticated access");
  mark("Websites", "Website Research — versioned snapshots, annotations and authenticated access");
  await page.waitForTimeout(2200);
  const websiteLink = page.locator('a[href*="/websites/"]').first();
  if (await websiteLink.count()) {
    await websiteLink.click();
    await page.waitForTimeout(1600);
    await caption("Snapshot browser with change history and evidence annotations");
    mark("Website detail", "Snapshot browser with change history and evidence annotations");
    await page.waitForTimeout(2700);
  }

  await page.goto(`${BASE_URL}/settings/general`, { waitUntil: "domcontentloaded" });
  await page.locator('[data-testid="appearance-settings"]').waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForTimeout(900);
  await caption("Settings — profile, language, appearance and password controls");
  mark("Settings", "Settings — profile, language, appearance and password controls");
  await page.waitForTimeout(1800);
  const appearance = page.locator('[data-testid="appearance-settings"]');
  await appearance.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await page.locator('[data-testid="appearance-option-light"]').check();
  await page.waitForTimeout(1000);
  await caption("Day Mode — Light, Dark and System switch in place with no reload or state loss");
  mark("Theme", "Day Mode — Light, Dark and System switch in place with no reload or state loss");
  await page.waitForTimeout(3000);

  await showTitle(page, "ResearchFlow", "Collaborative Research Workstation • Self-hosted • Workspace-authoritative");
  mark("Closing", "ResearchFlow — Collaborative Research Workstation");
  await page.waitForTimeout(3000);

  await context.close();
  await browser.close();
  const rawVideoPath = await video.path();
  const destination = path.join(OUTPUT_DIR, "walkthrough-raw.webm");
  await copyFile(rawVideoPath, destination);
  await writeFile(
    path.join(OUTPUT_DIR, "scenes.json"),
    `${JSON.stringify({ baseUrl: BASE_URL, recordedAt: new Date().toISOString(), durationMs: Date.now() - startedAt, scenes }, null, 2)}\n`,
    "utf8"
  );
  console.log(`recorded ${destination} (${Math.round((Date.now() - startedAt) / 1000)}s)`);
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
