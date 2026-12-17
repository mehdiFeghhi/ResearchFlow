/**
 * Reproducible authentication visual/interaction QA harness.
 *
 * Runs against a local production build and disposable PostgreSQL database.
 * Captures the required screenshot matrix, axe scans, six-locale layout
 * checks, keyboard order, reduced-motion behavior, performance metrics and a
 * real success-transition flow. Never targets a non-local database.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import {
  chromium,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Page
} from "@playwright/test";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, "../../..");
const BASE_URL = process.env.AUTH_QA_BASE_URL ?? "http://127.0.0.1:3100";
const CHROMIUM_PATH = process.env.AUTH_QA_CHROMIUM_PATH ?? "/snap/bin/chromium";
const SETTLE_MS = Number(process.env.AUTH_QA_SETTLE_MS ?? 1900);
const OUTPUT_DIR = path.resolve(
  REPO_ROOT,
  process.env.AUTH_QA_OUTPUT_DIR ?? "docs/reports/auth-visual-qa"
);
const DATABASE_URL = process.env.AUTH_QA_DATABASE_URL ?? "";

if (!DATABASE_URL) throw new Error("AUTH_QA_DATABASE_URL is required for the success-transition fixture");
const parsedDatabase = new URL(DATABASE_URL);
const databaseName = parsedDatabase.pathname.replace(/^\//, "");
if (
  !["127.0.0.1", "localhost"].includes(parsedDatabase.hostname) ||
  !/^m2_auth_[a-z0-9_]+$/.test(databaseName)
) {
  throw new Error(
    `Refusing to use non-disposable database '${DATABASE_URL}'. Expected local m2_auth_* database.`
  );
}

const LOCALE_CONTEXT: Record<
  string,
  { browserLocale: string; expectedDir: "ltr" | "rtl" }
> = {
  en: { browserLocale: "en-US", expectedDir: "ltr" },
  zh: { browserLocale: "zh-CN", expectedDir: "ltr" },
  fa: { browserLocale: "fa-IR", expectedDir: "rtl" },
  ar: { browserLocale: "ar-SA", expectedDir: "rtl" },
  fr: { browserLocale: "fr-FR", expectedDir: "ltr" },
  de: { browserLocale: "de-DE", expectedDir: "ltr" }
};

type ScreenshotRecord = {
  file: string;
  route: string;
  locale: string;
  viewport: { width: number; height: number };
  dir: string;
  overflowX: boolean;
  scrollWidth: number;
  innerWidth: number;
  pageHeight: number;
};

type AxeViolation = {
  id: string;
  impact: string | null;
  help: string;
  nodes: Array<{ target: string[]; summary?: string | undefined }>;
};

type ConsoleEntry = { label: string; type: string; text: string };

const screenshots: ScreenshotRecord[] = [];
const consoleErrors: ConsoleEntry[] = [];

function readAxeSource(): string {
  const candidates = [
    path.join(REPO_ROOT, "apps/web/node_modules/axe-core/axe.min.js"),
    path.join(REPO_ROOT, "node_modules/axe-core/axe.min.js")
  ];
  for (const candidate of candidates) {
    try {
      return readFileSync(candidate, "utf8");
    } catch {
      // Try the next resolved location.
    }
  }
  throw new Error("axe-core/axe.min.js was not found in node_modules");
}

async function openPage(
  browser: Browser,
  options: {
    viewport: { width: number; height: number };
    locale: string;
    reducedMotion?: "reduce" | "no-preference";
    label: string;
    initScript?: string;
  }
): Promise<{ context: BrowserContext; page: Page }> {
  const localeInfo = LOCALE_CONTEXT[options.locale] ?? LOCALE_CONTEXT.en!;
  const contextOptions: BrowserContextOptions = {
    viewport: options.viewport,
    locale: localeInfo.browserLocale
  };
  if (options.reducedMotion) contextOptions.reducedMotion = options.reducedMotion;
  const context = await browser.newContext(contextOptions);
  await context.addCookies([
    { name: "NEXT_LOCALE", value: options.locale, domain: "127.0.0.1", path: "/" }
  ]);
  const page = await context.newPage();
  await page.addInitScript("window.__name = window.__name || ((fn) => fn);");
  if (options.initScript) await page.addInitScript(options.initScript);
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push({ label: options.label, type: "console", text: message.text() });
    }
  });
  page.on("pageerror", (error) => {
    consoleErrors.push({ label: options.label, type: "pageerror", text: error.message });
  });
  return { context, page };
}

async function pageMetrics(page: Page): Promise<{
  dir: string;
  lang: string;
  overflowX: boolean;
  scrollWidth: number;
  innerWidth: number;
  pageHeight: number;
  title: string;
}> {
  return page.evaluate(() => {
    const heading = document.querySelector("h1");
    return {
      dir: document.documentElement.dir,
      lang: document.documentElement.lang,
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      pageHeight: document.documentElement.scrollHeight,
      title: heading?.textContent?.trim() ?? ""
    };
  });
}

async function capture(
  page: Page,
  name: string,
  route: string,
  locale: string,
  viewport: { width: number; height: number }
): Promise<ScreenshotRecord> {
  const file = `${name}.png`;
  await page.screenshot({ path: path.join(OUTPUT_DIR, file), fullPage: true });
  const metrics = await pageMetrics(page);
  const record: ScreenshotRecord = {
    file,
    route,
    locale,
    viewport,
    dir: metrics.dir,
    overflowX: metrics.overflowX,
    scrollWidth: metrics.scrollWidth,
    innerWidth: metrics.innerWidth,
    pageHeight: metrics.pageHeight
  };
  screenshots.push(record);
  console.log(
    `captured ${file} dir=${metrics.dir} overflowX=${metrics.overflowX} height=${metrics.pageHeight}`
  );
  return record;
}

async function runAxe(page: Page, label: string): Promise<AxeViolation[]> {
  await page.addScriptTag({ content: readAxeSource() });
  const violations = await page.evaluate(async () => {
    const axe = (
      window as unknown as {
        axe: {
          run: (
            context: Document,
            options: unknown
          ) => Promise<{
            violations: Array<{
              id: string;
              impact: string | null;
              help: string;
              nodes: Array<{ target: string[]; failureSummary?: string }>;
            }>;
          }>;
        };
      }
    ).axe;
    const report = await axe.run(document, {
      runOnly: {
        type: "tag",
        values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]
      }
    });
    return report.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      nodes: violation.nodes.slice(0, 6).map((node) => ({
        target: node.target,
        summary: node.failureSummary
      }))
    }));
  });
  console.log(`AXE ${label}: ${violations.length} violation type(s)`);
  for (const violation of violations) {
    console.log(`  - ${violation.id} [${violation.impact}] ${violation.help}`);
    for (const node of violation.nodes) console.log(`      ${node.target.join(" ")}`);
  }
  return violations;
}

async function main() {
  mkdirSync(OUTPUT_DIR, { recursive: true });
  const db = new PrismaClient({ datasourceUrl: DATABASE_URL });
  const run = randomUUID().slice(0, 8);
  const fixtureEmail = `auth-qa-${run}@example.test`;
  const fixturePassword = `auth-qa-password-${run}`;
  let fixtureUserId: string | null = null;
  let fixtureWorkspaceId: string | null = null;
  let browser: Browser | undefined;
  const manifest: Record<string, unknown> = {
    schemaVersion: 1,
    milestone: "M2-AUTH",
    purpose: "Authentication experience redesign — Persian turquoise tilework threshold",
    generatedAt: new Date().toISOString(),
    baseUrl: BASE_URL,
    settleMs: SETTLE_MS
  };

  try {
    const passwordHash = await bcrypt.hash(fixturePassword, 10);
    const owner = await db.user.create({
      data: {
        email: fixtureEmail,
        name: "Auth QA Researcher",
        passwordHash,
        emailVerifiedAt: new Date(),
        preferredLocale: "en"
      }
    });
    fixtureUserId = owner.id;
    const workspace = await db.workspace.create({
      data: {
        name: `Auth QA Workspace ${run}`,
        createdById: owner.id,
        memberships: { create: { userId: owner.id, role: "owner" } }
      }
    });
    fixtureWorkspaceId = workspace.id;

    browser = await chromium.launch({
      headless: true,
      executablePath: CHROMIUM_PATH,
      args: ["--no-sandbox", "--disable-dev-shm-usage"]
    });
    manifest.chromium = browser.version();
    console.log(`chromium ${browser.version()} | fixture ${run}`);

    // 1. Required desktop/mobile/tablet/RTL screenshots.
    const desktop = { width: 1440, height: 900 };
    const tablet = { width: 768, height: 1024 };
    const mobile = { width: 390, height: 844 };

    for (const route of ["/login", "/signup"] as const) {
      const name = route === "/login" ? "login" : "signup";
      const { context, page } = await openPage(browser, {
        viewport: desktop,
        locale: "en",
        label: `${name}-desktop-en`
      });
      await page.goto(`${BASE_URL}${route}`, { waitUntil: "networkidle" });
      await page.waitForTimeout(SETTLE_MS);
      await capture(page, `${name}-desktop-en`, route, "en", desktop);
      await context.close();
    }

    for (const route of ["/login", "/signup"] as const) {
      const name = route === "/login" ? "login" : "signup";
      const { context, page } = await openPage(browser, {
        viewport: desktop,
        locale: "fa",
        label: `${name}-desktop-fa`
      });
      await page.goto(`${BASE_URL}${route}`, { waitUntil: "networkidle" });
      await page.waitForTimeout(SETTLE_MS);
      await capture(page, `${name}-desktop-fa`, route, "fa", desktop);
      await context.close();
    }

    for (const route of ["/login", "/signup"] as const) {
      const name = route === "/login" ? "login" : "signup";
      const { context, page } = await openPage(browser, {
        viewport: tablet,
        locale: "en",
        label: `${name}-tablet-en`
      });
      await page.goto(`${BASE_URL}${route}`, { waitUntil: "networkidle" });
      await page.waitForTimeout(SETTLE_MS);
      await capture(page, `${name}-tablet-en`, route, "en", tablet);
      await context.close();
    }

    for (const route of ["/login", "/signup"] as const) {
      const name = route === "/login" ? "login" : "signup";
      const { context, page } = await openPage(browser, {
        viewport: mobile,
        locale: "en",
        label: `${name}-mobile-en`
      });
      await page.goto(`${BASE_URL}${route}`, { waitUntil: "networkidle" });
      await page.waitForTimeout(SETTLE_MS);
      await capture(page, `${name}-mobile-en`, route, "en", mobile);
      await context.close();
    }

    for (const route of ["/login", "/signup"] as const) {
      const name = route === "/login" ? "login" : "signup";
      const { context, page } = await openPage(browser, {
        viewport: mobile,
        locale: "fa",
        label: `${name}-mobile-fa`
      });
      await page.goto(`${BASE_URL}${route}`, { waitUntil: "networkidle" });
      await page.waitForTimeout(SETTLE_MS);
      await capture(page, `${name}-mobile-fa`, route, "fa", mobile);
      await context.close();
    }

    // 2. Entrance sequence frames.
    {
      const { context, page } = await openPage(browser, {
        viewport: desktop,
        locale: "en",
        label: "entrance-login"
      });
      await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(120);
      await page.screenshot({
        path: path.join(OUTPUT_DIR, "login-entrance-awakening-desktop-en.png"),
        fullPage: true
      });
      await page.waitForTimeout(420);
      await page.screenshot({
        path: path.join(OUTPUT_DIR, "login-entrance-arch-desktop-en.png"),
        fullPage: true
      });
      await context.close();
    }
    {
      const { context, page } = await openPage(browser, {
        viewport: desktop,
        locale: "en",
        label: "entrance-signup"
      });
      await page.goto(`${BASE_URL}/signup`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(920);
      await page.screenshot({
        path: path.join(OUTPUT_DIR, "signup-entrance-forming-desktop-en.png"),
        fullPage: true
      });
      await context.close();
    }

    // 3. Error state screenshots.
    {
      const { context, page } = await openPage(browser, {
        viewport: desktop,
        locale: "en",
        label: "login-error"
      });
      await page.goto(`${BASE_URL}/login?error=invalid`, { waitUntil: "networkidle" });
      await page.waitForTimeout(SETTLE_MS);
      await capture(page, "login-error-desktop-en", "/login?error=invalid", "en", desktop);
      await context.close();
    }
    {
      const { context, page } = await openPage(browser, {
        viewport: desktop,
        locale: "en",
        label: "signup-error"
      });
      await page.route("**/api/auth/signup", async (route) => {
        await route.fulfill({
          status: 400,
          contentType: "application/json",
          body: JSON.stringify({ error: "Invalid registration details" })
        });
      });
      await page.goto(`${BASE_URL}/signup`, { waitUntil: "networkidle" });
      await page.waitForTimeout(SETTLE_MS);
      await page.locator("#signup-name").fill("Validation Researcher");
      await page.locator("#signup-email").fill("invalid@example.test");
      await page.locator("#signup-password").fill("valid-password-123");
      await page.getByRole("button", { name: /create account/i }).click();
      await page.locator("#signup-error").waitFor({ state: "visible" });
      await capture(page, "signup-error-desktop-en", "/signup", "en", desktop);
      await context.close();
    }

    // 4. Loading state (delayed login request).
    {
      const { context, page } = await openPage(browser, {
        viewport: desktop,
        locale: "en",
        label: "login-loading"
      });
      await page.route("**/api/auth/login", async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 2600));
        await route
          .fulfill({
            status: 429,
            contentType: "application/json",
            body: JSON.stringify({ error: "Too many authentication attempts. Try again later." })
          })
          .catch(() => undefined);
      });
      await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
      await page.waitForTimeout(SETTLE_MS);
      await page.getByPlaceholder("Email").fill("loading@example.test");
      await page.getByPlaceholder("Password").fill("loading-password");
      await page.getByRole("button", { name: /sign in/i }).click();
      await page.getByRole("button", { name: /signing in/i }).waitFor({ state: "visible" });
      await capture(page, "login-loading-desktop-en", "/login", "en", desktop);
      await context.close();
    }

    // 5. Reduced motion.
    {
      const { context, page } = await openPage(browser, {
        viewport: desktop,
        locale: "en",
        reducedMotion: "reduce",
        label: "login-reduced-motion"
      });
      await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
      await page.waitForTimeout(250);
      const motion = await page.evaluate(() => {
        const vein = document.querySelector(".rf-auth-vein");
        const petal = document.querySelector(".rf-auth-petal");
        const root = document.querySelector(".rf-auth-experience");
        return {
          animations: document.getAnimations().length,
          veinAnimationName: vein ? getComputedStyle(vein).animationName : null,
          veinOpacity: vein ? getComputedStyle(vein).opacity : null,
          petalAnimationName: petal ? getComputedStyle(petal).animationName : null,
          thresholdVisible: Boolean(root?.querySelector("svg[data-auth-threshold]")),
          formVisible: Boolean(document.querySelector("#login-email"))
        };
      });
      await page.locator("#login-email").fill("reduced@example.test");
      const immediateValue = await page.locator("#login-email").inputValue();
      manifest.reducedMotion = { ...motion, immediateFormInput: immediateValue };
      await capture(page, "login-reduced-motion-desktop-en", "/login", "en", desktop);
      await context.close();
    }

    // 6. Six-locale layout integrity (desktop + mobile, both routes).
    const localeResults: Array<Record<string, unknown>> = [];
    for (const locale of Object.keys(LOCALE_CONTEXT)) {
      const localeInfo = LOCALE_CONTEXT[locale]!;
      for (const route of ["/login", "/signup"] as const) {
        for (const viewport of [desktop, mobile]) {
          const { context, page } = await openPage(browser, {
            viewport,
            locale,
            label: `locale-${locale}-${route}`
          });
          await page.goto(`${BASE_URL}${route}`, { waitUntil: "domcontentloaded" });
          await page.waitForTimeout(350);
          const result = await page.evaluate(() => {
            const heading = document.querySelector("h1");
            const submit = document.querySelector('button[type="submit"]');
            const labels = [...document.querySelectorAll("label")];
            const bodyText = document.body.innerText;
            return {
              dir: document.documentElement.dir,
              lang: document.documentElement.lang,
              overflowX: document.documentElement.scrollWidth > window.innerWidth,
              titleClipped: heading ? heading.scrollWidth > heading.clientWidth + 1 : true,
              title: heading?.textContent?.trim() ?? "",
              submitText: submit?.textContent?.trim() ?? "",
              labelCount: labels.filter((label) => (label.textContent ?? "").trim().length > 0).length,
              thresholdPresent: Boolean(document.querySelector("svg[data-auth-threshold]")),
              rawKeyVisible: /(?:signInTitle|signupTitle|signInSubtitle|signupSubtitle)/.test(bodyText)
            };
          });
          localeResults.push({
            locale,
            route,
            viewport: `${viewport.width}x${viewport.height}`,
            expectedDir: localeInfo.expectedDir,
            ...result
          });
          await context.close();
        }
      }
    }
    manifest.locales = localeResults;
    const localeFailures = localeResults.filter(
      (result) =>
        result.overflowX === true ||
        result.titleClipped === true ||
        result.dir !== result.expectedDir ||
        result.rawKeyVisible === true ||
        result.thresholdPresent !== true ||
        !String(result.title ?? "").trim() ||
        !String(result.submitText ?? "").trim()
    );
    console.log(`LOCALES checked=${localeResults.length} failures=${localeFailures.length}`);

    // 7. Axe scans.
    const axeResults: Record<string, AxeViolation[]> = {};
    const axeCases: Array<{ key: string; route: string; locale: string; viewport: { width: number; height: number } }> = [
      { key: "login-desktop-en", route: "/login", locale: "en", viewport: desktop },
      { key: "signup-desktop-en", route: "/signup", locale: "en", viewport: desktop },
      { key: "login-desktop-fa-rtl", route: "/login", locale: "fa", viewport: desktop },
      { key: "signup-desktop-fa-rtl", route: "/signup", locale: "fa", viewport: desktop },
      { key: "login-mobile-en", route: "/login", locale: "en", viewport: mobile },
      { key: "signup-mobile-en", route: "/signup", locale: "en", viewport: mobile }
    ];
    for (const testCase of axeCases) {
      const { context, page } = await openPage(browser, {
        viewport: testCase.viewport,
        locale: testCase.locale,
        label: `axe-${testCase.key}`
      });
      await page.goto(`${BASE_URL}${testCase.route}`, { waitUntil: "networkidle" });
      await page.waitForTimeout(SETTLE_MS);
      axeResults[testCase.key] = await runAxe(page, testCase.key);
      await context.close();
    }
    manifest.axe = axeResults;

    // 8. Keyboard order and password toggle.
    {
      const { context, page } = await openPage(browser, {
        viewport: desktop,
        locale: "en",
        label: "keyboard"
      });
      await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
      await page.waitForTimeout(SETTLE_MS);
      const order: Array<{
        tag: string;
        id: string;
        name: string;
        text: string;
        ariaLabel: string;
        outline: string;
      }> = [];
      for (let index = 0; index < 6; index += 1) {
        await page.keyboard.press("Tab");
        const entry = await page.evaluate(() => {
          const active = document.activeElement as HTMLElement | null;
          if (!active) return { tag: "", id: "", name: "", text: "", ariaLabel: "", outline: "" };
          const style = getComputedStyle(active);
          return {
            tag: active.tagName,
            id: active.id,
            name: active.getAttribute("name") ?? "",
            text: (active.textContent ?? "").trim(),
            ariaLabel: active.getAttribute("aria-label") ?? "",
            outline: `${style.outlineStyle} ${style.outlineWidth}`
          };
        });
        order.push(entry);
      }
      // Focus the password input directly, tab to the visibility toggle and press Enter.
      await page.locator("#login-password").focus();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      const passwordTypeAfterToggle = await page.locator("#login-password").getAttribute("type");
      manifest.keyboard = { order, passwordTypeAfterToggle };
      console.log(`KEYBOARD order=${order.map((entry) => entry.id || entry.text).join(" -> ")}`);
      await context.close();
    }

    // 9. Performance and immediate interactivity.
    {
      const { context, page } = await openPage(browser, {
        viewport: desktop,
        locale: "en",
        label: "performance"
      });
      const started = Date.now();
      await page.goto(`${BASE_URL}/login`, { waitUntil: "commit" });
      await page.locator("#login-email").waitFor({ state: "visible", timeout: 15000 });
      const formReadyMs = Date.now() - started;
      await page.locator("#login-email").fill("early@example.test");
      const earlyValue = await page.locator("#login-email").inputValue();
      const duringEntrance = await page.evaluate(() => {
        const vein = document.querySelector(".rf-auth-vein");
        return vein ? getComputedStyle(vein).animationName !== "none" : false;
      });
      await page.waitForTimeout(SETTLE_MS);
      const perfMetrics = await page.evaluate(() => {
        const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
        const paints = performance.getEntriesByType("paint").map((entry) => ({
          name: entry.name,
          startTime: entry.startTime
        }));
        const resources = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
        const sum = (items: PerformanceResourceTiming[]) =>
          items.reduce((total, item) => total + (item.transferSize || 0), 0);
        return {
          domContentLoadedMs: nav?.domContentLoadedEventEnd ?? null,
          loadMs: nav?.loadEventEnd ?? null,
          paints,
          domNodes: document.querySelectorAll("*").length,
          svgNodes: document.querySelectorAll("svg *").length,
          resourceCount: resources.length,
          transferBytes: sum(resources),
          jsTransferBytes: sum(resources.filter((item) => item.name.includes(".js"))),
          cssTransferBytes: sum(resources.filter((item) => item.name.includes(".css"))),
          activeAnimations: document.getAnimations().length
        };
      });
      manifest.performance = {
        formReadyMs,
        interactiveDuringEntrance: duringEntrance && earlyValue === "early@example.test",
        ...perfMetrics
      };
      console.log(
        `PERF formReadyMs=${formReadyMs} domNodes=${perfMetrics.domNodes} svgNodes=${perfMetrics.svgNodes} transfer=${perfMetrics.transferBytes}`
      );
      await context.close();
    }

    // 10. Real success transition (normal timing) and held screenshot.
    {
      const { context, page } = await openPage(browser, {
        viewport: desktop,
        locale: "en",
        label: "success-transition"
      });
      await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
      await page.waitForTimeout(SETTLE_MS);
      await page.getByPlaceholder("Email").fill(fixtureEmail);
      await page.getByPlaceholder("Password").fill(fixturePassword);
      const clickStarted = Date.now();
      await page.getByRole("button", { name: /sign in/i }).click();
      await page.waitForFunction(
        () =>
          document
            .querySelector('[data-testid="auth-experience"]')
            ?.getAttribute("data-auth-phase") === "granted",
        undefined,
        { timeout: 15000 }
      );
      const phaseGrantedMs = Date.now() - clickStarted;
      await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 15000 });
      const successPhaseMs = Date.now() - clickStarted;
      const finalPath = new URL(page.url()).pathname;
      manifest.successTransition = {
        phaseGrantedMs,
        successPhaseMs,
        finalPath,
        expectedDestination: "/today"
      };
      console.log(`SUCCESS phaseGranted=${phaseGrantedMs}ms final=${finalPath}`);
      await context.close();

      const held = await openPage(browser, {
        viewport: desktop,
        locale: "en",
        label: "success-transition-screenshot",
        initScript: `(() => {
          const original = window.setTimeout;
          window.setTimeout = function(fn, ms, ...args) {
            return original(fn, ms === 520 ? 1800 : ms, ...args);
          };
        })();`
      });
      await held.page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
      await held.page.waitForTimeout(SETTLE_MS);
      await held.page.getByPlaceholder("Email").fill(fixtureEmail);
      await held.page.getByPlaceholder("Password").fill(fixturePassword);
      await held.page.getByRole("button", { name: /sign in/i }).click();
      await held.page.waitForFunction(
        () =>
          document
            .querySelector('[data-testid="auth-experience"]')
            ?.getAttribute("data-auth-phase") === "granted",
        undefined,
        { timeout: 15000 }
      );
      await held.page.waitForTimeout(260);
      await capture(
        held.page,
        "login-success-transition-desktop-en",
        "/login",
        "en",
        desktop
      );
      await held.context.close();
    }

    manifest.screenshots = screenshots;
    manifest.consoleErrors = consoleErrors;
    manifest.localeFailures = localeFailures;
    manifest.axeViolationCount = Object.values(axeResults).reduce(
      (total, violations) => total + violations.length,
      0
    );
    writeFileSync(path.join(OUTPUT_DIR, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`wrote ${path.join(OUTPUT_DIR, "manifest.json")}`);
  } finally {
    await browser?.close().catch(() => undefined);
    if (fixtureWorkspaceId) {
      await db.workspace.deleteMany({ where: { id: fixtureWorkspaceId } }).catch(() => undefined);
    }
    if (fixtureUserId) {
      await db.user.deleteMany({ where: { id: fixtureUserId } }).catch(() => undefined);
    }
    await db.$disconnect().catch(() => undefined);
  }
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
