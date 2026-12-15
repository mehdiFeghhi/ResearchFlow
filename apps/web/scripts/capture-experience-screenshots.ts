/**
 * Visual and performance evidence capture for the ResearchFlow experience
 * audit. Development-only; requires a running app and the demonstration
 * Workspace seeded by `seed-experience-demo.ts`.
 *
 *   BASE_URL=http://127.0.0.1:3100 \
 *   DEMO_EMAIL=ava@aurora.example DEMO_PASSWORD=researchflow-demo \
 *   CHROMIUM_PATH=/snap/bin/chromium \
 *   pnpm exec tsx scripts/capture-experience-screenshots.ts
 */
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const BASE_URL = process.env.BASE_URL ?? "http://127.0.0.1:3100";
const EMAIL = process.env.DEMO_EMAIL ?? "ava@aurora.example";
const PASSWORD = process.env.DEMO_PASSWORD ?? "researchflow-demo";
const CHROMIUM = process.env.CHROMIUM_PATH ?? "/snap/bin/chromium";
const OUT_DIR = process.env.OUT_DIR ?? path.resolve("../../docs/audits/screenshots");
const STATE_PATH = path.resolve("/tmp/researchflow-experience-state.json");
const PERF_PATH = path.resolve("/tmp/researchflow-performance.json");

const consoleErrors: Array<{ page: string; message: string }> = [];
const perfReport: Record<string, unknown> = {};

async function newPage(context: BrowserContext, label: string): Promise<Page> {
  const page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push({ page: label, message: message.text() });
    }
  });
  page.on("pageerror", (error) => {
    consoleErrors.push({ page: label, message: error.message });
  });
  return page;
}

async function shot(page: Page, name: string, fullPage = false) {
  await page.screenshot({ path: path.join(OUT_DIR, name), fullPage });
  console.log("captured", name);
}

async function settle(page: Page, delay = 800) {
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page.waitForTimeout(delay);
}

async function measureJourney(page: Page) {
  const result = await page.evaluate(`(async () => {
    const canvas = document.querySelector("canvas");
    const started = performance.now();
    let frames = 0;
    await new Promise((resolve) => {
      const tick = () => {
        frames += 1;
        if (performance.now() - started >= 2000) resolve();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const nav = performance.getEntriesByType("navigation")[0];
    return {
      canvas: canvas ? { width: canvas.width, height: canvas.height } : null,
      fps: Math.round((frames / (performance.now() - started)) * 1000),
      domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
      loadMs: nav ? Math.round(nav.loadEventEnd) : null
    };
  })()`);
  return result as {
    canvas: { width: number; height: number } | null;
    fps: number;
    domContentLoadedMs: number | null;
    loadMs: number | null;
  };
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  const browser: Browser = await chromium.launch({
    executablePath: CHROMIUM,
    args: [
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--use-gl=swiftshader",
      "--enable-webgl",
      "--ignore-gpu-blocklist"
    ]
  });

  const context = await browser.newContext({
    viewport: { width: 1600, height: 1000 },
    deviceScaleFactor: 1,
    locale: "en-US",
    colorScheme: "dark"
  });
  const page = await newPage(context, "login");
  await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" });
  await page.getByPlaceholder(/email|邮箱/i).first().fill(EMAIL);
  await page.getByPlaceholder(/password|密码/i).first().fill(PASSWORD);
  await page.getByRole("button").filter({ hasText: /sign in|登录|anmelden|se connecter|ورود|تسجيل/i }).first().click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
  await context.storageState({ path: STATE_PATH });

  const workspaceId = await page.evaluate(async () => {
    const response = await fetch("/api/workspaces");
    const data = (await response.json()) as { workspaces?: Array<{ id: string }> };
    return data.workspaces?.[0]?.id ?? null;
  });
  if (!workspaceId) throw new Error("No Workspace resolved after login");
  console.log("workspace", workspaceId);

  await page.goto(`${BASE_URL}/today`, { waitUntil: "networkidle" });
  await settle(page);
  await shot(page, "01-workstation-today.png");
  perfReport.today = await page.evaluate(`(() => {
    const nav = performance.getEntriesByType("navigation")[0];
    return { domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null, loadMs: nav ? Math.round(nav.loadEventEnd) : null };
  })()`);

  await page.goto(`${BASE_URL}/library`, { waitUntil: "networkidle" });
  await settle(page);
  await shot(page, "02-workstation-library.png");

  await page.goto(`${BASE_URL}/w/${workspaceId}/projects`, { waitUntil: "networkidle" });
  await settle(page);
  await shot(page, "03-workstation-projects.png");

  await page.goto(`${BASE_URL}/w/${workspaceId}/work/tasks`, { waitUntil: "networkidle" });
  await settle(page);
  await shot(page, "04-workstation-tasks.png");

  await page.goto(`${BASE_URL}/reports?workspaceId=${workspaceId}`, { waitUntil: "networkidle" });
  await settle(page);
  await shot(page, "05-workstation-reports.png");

  await page.goto(`${BASE_URL}/w/${workspaceId}/agent`, { waitUntil: "networkidle" });
  await settle(page);
  await shot(page, "06-workstation-agent.png");

  await page.goto(`${BASE_URL}/settings/embedding`, { waitUntil: "networkidle" });
  await settle(page);
  await shot(page, "07-settings-embedding.png", true);

  await page.goto(`${BASE_URL}/w/${workspaceId}/journey`, { waitUntil: "networkidle" });
  await page.waitForSelector("canvas", { timeout: 30_000 });
  await page.waitForTimeout(2500);
  await shot(page, "08-journey-atlas.png");
  perfReport.journeyAtlas = await measureJourney(page);

  const graphTab = page.getByRole("tab", { name: /graph|图谱|گراف|رسم|graphe/i }).first();
  await graphTab.click();
  await page.waitForTimeout(700);
  await shot(page, "09-journey-graph.png");

  // Select a canonical resource in the graph, then open the shared inspector.
  const graphNode = page.locator('svg [role="button"][aria-label^="Paper"]').first();
  await graphNode.evaluate((element) => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await page.waitForTimeout(900);
  await shot(page, "10-journey-graph-selected.png");
  const inspectButton = page.getByRole("button", { name: /^Inspect$|检查|بررسی|فحص|inspecter|prüfen/i }).first();
  if (await inspectButton.count()) {
    await inspectButton.click();
    await page.waitForTimeout(1200);
    await shot(page, "11-contextual-inspector.png");
    await page.keyboard.press("Escape");
  } else {
    console.warn("Inspector trigger not found");
  }

  await page.getByRole("tab", { name: /timeline|时间线|زمان‌نما|الزمن|chronologie|zeitleiste/i }).first().click();
  await page.waitForTimeout(500);
  await shot(page, "12-journey-timeline.png");

  await page.getByRole("tab", { name: /outline|大纲|طرح کلی|المخطط|plan|gliederung/i }).first().click();
  await page.waitForTimeout(500);
  await shot(page, "13-journey-outline.png");

  await page.getByRole("tab", { name: /tree|树状|درخت|الشجرة|arbre|baum/i }).first().click();
  await page.waitForTimeout(500);
  await shot(page, "14-journey-tree.png");

  await page.goto(`${BASE_URL}/today`, { waitUntil: "networkidle" });
  await page.keyboard.press("Control+k");
  await page.waitForTimeout(300);
  const commandInput = page.getByRole("combobox");
  await commandInput.fill("retrieval");
  await page.waitForTimeout(2800);
  await shot(page, "15-command-search.png");
  await page.keyboard.press("Escape");

  // Localization and directionality checks on the same authenticated surface.
  for (const [locale, name] of [
    ["fa-IR", "16-locale-fa-rtl.png"],
    ["ar-SA", "17-locale-ar-rtl.png"],
    ["zh-CN", "18-locale-zh.png"],
    ["fr-FR", "19-locale-fr.png"],
    ["de-DE", "20-locale-de.png"]
  ] as const) {
    const localized = await browser.newContext({
      viewport: { width: 1600, height: 1000 },
      locale,
      storageState: STATE_PATH,
      colorScheme: "dark"
    });
    const localizedPage = await newPage(localized, name);
    await localizedPage.goto(`${BASE_URL}/w/${workspaceId}/journey`, { waitUntil: "networkidle" });
    await localizedPage.waitForSelector("canvas", { timeout: 30_000 }).catch(() => undefined);
    await localizedPage.waitForTimeout(1600);
    await shot(localizedPage, name);
    const direction = await localizedPage.evaluate(() => document.documentElement.dir);
    perfReport[`direction:${locale}`] = direction;
    await localized.close();
  }

  // Narrow viewport: the Workstation must remain usable, and the Journey must
  // fall back to a 2D view rather than trapping the page in a canvas.
  const narrow = await browser.newContext({
    viewport: { width: 820, height: 1000 },
    locale: "en-US",
    storageState: STATE_PATH,
    colorScheme: "dark"
  });
  const narrowPage = await newPage(narrow, "narrow");
  await narrowPage.goto(`${BASE_URL}/w/${workspaceId}/journey`, { waitUntil: "networkidle" });
  await narrowPage.waitForTimeout(1800);
  await shot(narrowPage, "21-narrow-journey.png");
  await narrowPage.goto(`${BASE_URL}/today`, { waitUntil: "networkidle" });
  await settle(narrowPage);
  await shot(narrowPage, "22-narrow-today.png");
  await narrow.close();

  await writeFile(PERF_PATH, `${JSON.stringify(perfReport, null, 2)}\n`);
  await writeFile(
    path.join(OUT_DIR, "console-errors.json"),
    `${JSON.stringify(consoleErrors, null, 2)}\n`
  );
  console.log("performance", perfReport);
  console.log("console errors", consoleErrors.length);
  await context.close();
  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
