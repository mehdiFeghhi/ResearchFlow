/**
 * M2-4 final product walkthrough and visual QA harness.
 *
 * Seeds a disposable demonstration Workspace into an explicitly named
 * disposable database (the name must match `m2_visual_qa_*` and contain
 * `experience_demo`), captures the final integrated product across themes,
 * locales, responsive breakpoints and representative states, and writes
 * manifest.json, coverage-matrix.json, accessibility-results.json and
 * responsive-results.json into the chosen evidence directory.
 *
 * Example (from the repository root):
 *
 *   M2_VISUAL_QA_DATABASE_URL=postgresql://mehd@127.0.0.1:5432/m2_visual_qa_m2_4_experience_demo \
 *   M2_VISUAL_QA_BASE_URL=http://127.0.0.1:3100 \
 *   M2_VISUAL_QA_CHROMIUM_PATH=/snap/bin/chromium \
 *   corepack pnpm --filter @paper-viewer/web exec tsx scripts/m2-4-visual-qa.ts
 *
 * Development-only: no application behaviour, schema, dependency or production
 * data is modified. The disposable database must be dropped after capture.
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient, type Prisma } from "@prisma/client";
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, "../../..");
const DESKTOP = { width: 1440, height: 900 } as const;
const TABLET = { width: 768, height: 1024 } as const;
const MOBILE = { width: 390, height: 844 } as const;
const DEMO_EMAIL = "ava@aurora.example";
const DEMO_PASSWORD = "researchflow-demo";
const DEMO_SOURCE_IDS = [
  "demo-2401.00001",
  "demo-2024.acl.101",
  "demo-2402.00003",
  "demo-2024.chi.204",
  "demo-2024.sigir.55",
  "demo-2403.00006",
  "demo-2024.emnlp.77",
  "demo-2024.neurips.88",
  "demo-2024.cscw.19",
  "demo-2024.acl.210",
  "demo-2024.chiea.41",
  "demo-2024.cs.301"
] as const;

const LOCALES = ["en", "zh", "fa", "ar", "fr", "de"] as const;
type LocaleCode = (typeof LOCALES)[number];
const LOCALE_MAP: Record<LocaleCode, string> = {
  en: "en-US",
  zh: "zh-CN",
  fa: "fa-IR",
  ar: "ar-SA",
  fr: "fr-FR",
  de: "de-DE"
};
const RTL_LOCALES: readonly LocaleCode[] = ["fa", "ar"];

type ViewportName = "desktop" | "tablet" | "mobile";
type Viewport = { readonly width: number; readonly height: number };
type Theme = "light" | "dark";

const DISABLE_WEBGL_SCRIPT = `(() => {
  const original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...args) {
    if (type === "webgl" || type === "webgl2" || type === "experimental-webgl") return null;
    return original.call(this, type, ...args);
  };
})();`;

type CaptureMeta = {
  surface: string;
  state: string;
  dimensions: string[];
  viewportName: ViewportName;
  viewport: Viewport;
  locale: LocaleCode;
  theme?: Theme | "system" | undefined;
  description: string;
  notes?: string | undefined;
};

type CaptureRecord = Omit<CaptureMeta, "theme"> & {
  file: string;
  theme?: Theme | "system" | undefined;
  dir: string;
  lang: string;
  url: string;
  resolvedTheme: string | null;
  overflow: { scrollWidth: number; innerWidth: number };
  timing: {
    domContentLoadedMs: number;
    loadMs: number;
    heapUsedMb: number | null;
  };
};

type StoredAuth = Awaited<ReturnType<BrowserContext["storageState"]>>;

type Fixture = {
  workspaceId: string;
  emptyWorkspaceId: string;
  ownerId: string;
  papers: Array<{ id: string; title: string; sourceId: string }>;
  focalPaperId: string;
  neighborPaperId: string;
  resourceId: string;
  projectId: string;
  taskId: string;
  reportId: string;
  websiteId: string;
  primaryJourneyId: string;
  secondJourneyId: string;
  sharedPaperId: string;
};

type PageOptions = {
  viewport: Viewport;
  viewportName: ViewportName;
  locale: LocaleCode;
  scenario: string;
  theme?: Theme | "system" | undefined;
  colorScheme?: Theme | undefined;
  authenticated?: boolean | undefined;
  reducedMotion?: "reduce" | "no-preference" | undefined;
  forcedColors?: "active" | "none" | undefined;
  initScript?: string | undefined;
  allowErrors?: boolean | undefined;
};

type PageSession = { context: BrowserContext; page: Page; errors: string[] };

function fail(message: string): never {
  throw new Error(message);
}

function assertSafeDatabaseUrl(raw: string): void {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    fail("M2_VISUAL_QA_DATABASE_URL must be a valid PostgreSQL URL.");
  }
  if (!["postgresql:", "postgres:"].includes(parsed.protocol)) {
    fail("M2_VISUAL_QA_DATABASE_URL must use the postgresql:// scheme.");
  }
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(parsed.hostname)) {
    fail("Refusing to seed a non-local database; M2-4 walkthrough QA is local-only.");
  }
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  if (!/^m2_visual_qa_[a-z0-9_]+$/.test(databaseName) || !databaseName.includes("experience_demo")) {
    fail(
      "Refusing to seed: the disposable database name must match m2_visual_qa_[a-z0-9_]+ " +
        "and contain experience_demo (for example m2_visual_qa_m2_4_experience_demo)."
    );
  }
}

function resolveOutputDir(): string {
  const configured = process.env.M2_VISUAL_QA_OUTPUT_DIR;
  if (!configured) return path.join(REPO_ROOT, "docs/reports/m2-visual-qa/m2-4-candidate");
  return path.isAbsolute(configured) ? configured : path.resolve(REPO_ROOT, configured);
}

function resolveChromiumPath(): string | undefined {
  const explicit =
    process.env.M2_VISUAL_QA_CHROMIUM_PATH ??
    process.env.E2E_CHROMIUM_PATH ??
    process.env.CHROMIUM_PATH;
  if (explicit) {
    if (!existsSync(explicit)) fail(`Chromium executable does not exist: ${explicit}`);
    return explicit;
  }
  for (const candidate of [
    "/snap/bin/chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser"
  ]) {
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

function currentCommit(): string {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: REPO_ROOT, encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

function runDemoSeed(databaseUrl: string): void {
  try {
    execFileSync(
      "corepack",
      [
        "pnpm",
        "--filter",
        "@paper-viewer/db",
        "exec",
        "tsx",
        "../../apps/web/scripts/seed-experience-demo.ts"
      ],
      {
        cwd: REPO_ROOT,
        env: {
          ...process.env,
          DATABASE_URL: databaseUrl,
          ALLOW_EXPERIENCE_DEMO_SEED: "1"
        },
        stdio: "pipe"
      }
    );
  } catch (error) {
    const stderr =
      error && typeof error === "object" && "stderr" in error
        ? String((error as { stderr?: unknown }).stderr ?? "")
        : "";
    fail(`Demo seed failed: ${stderr.slice(-2000)}`);
  }
}

async function ensureDemoFixture(db: PrismaClient, databaseUrl: string): Promise<Fixture> {
  let workspace = await db.workspace.findFirst({ where: { name: "Aurora Research Collective" } });
  if (!workspace) {
    console.log("Seeding disposable demonstration Workspace...");
    runDemoSeed(databaseUrl);
    workspace = await db.workspace.findFirst({ where: { name: "Aurora Research Collective" } });
  }
  if (!workspace) fail("Demo Workspace was not created.");
  const workspaceId = workspace.id;

  const owner = await db.user.findUnique({ where: { email: DEMO_EMAIL } });
  if (!owner) fail("Demo owner account is missing.");

  const allPapers = await db.paper.findMany({
    where: { sourceId: { in: [...DEMO_SOURCE_IDS] } }
  });
  const bySource = new Map(allPapers.map((paper) => [paper.sourceId ?? "", paper]));
  const papers = DEMO_SOURCE_IDS.map((sourceId) => {
    const row = bySource.get(sourceId);
    if (!row) fail(`Demo paper missing: ${sourceId}`);
    return { id: row.id, title: row.title, sourceId };
  });
  const focalPaperId = papers[0]!.id;
  const neighborPaperId = papers[1]!.id;

  // Relationships across all eight Galaxy families, anchored on the focal paper.
  const existingRelationships = await db.paperRelationship.count({
    where: { sourcePaperId: { in: papers.map((paper) => paper.id) } }
  });
  if (existingRelationships === 0) {
    const relationTypes = [
      "CITES",
      "RELATED",
      "BIBLIOGRAPHIC_COUPLING",
      "CO_CITATION",
      "SEMANTIC_SIMILARITY",
      "SHARED_AUTHOR",
      "SHARED_TOPIC",
      "SHARED_VENUE"
    ] as const;
    const rows: Array<{
      sourcePaperId: string;
      targetPaperId: string;
      type: (typeof relationTypes)[number];
      score: number;
      sourceProvider: string;
      derivationMethod: string;
      evidence: Prisma.InputJsonObject;
    }> = [];
    relationTypes.forEach((type, index) => {
      const target = papers[(index + 1) % papers.length]!;
      rows.push({
        sourcePaperId: focalPaperId,
        targetPaperId: target.id,
        type,
        score: Number((0.92 - index * 0.04).toFixed(2)),
        sourceProvider: "fixture",
        derivationMethod: "fixture_seed",
        evidence: { fixture: "m2-4-walkthrough", type }
      });
      const secondarySource = papers[(index + 2) % papers.length]!;
      const secondaryTarget = papers[(index + 5) % papers.length]!;
      if (secondarySource.id !== secondaryTarget.id) {
        rows.push({
          sourcePaperId: secondarySource.id,
          targetPaperId: secondaryTarget.id,
          type,
          score: 0.66,
          sourceProvider: "fixture",
          derivationMethod: "fixture_seed",
          evidence: { fixture: "m2-4-walkthrough", type, secondary: true }
        });
      }
    });
    await db.paperRelationship.createMany({ data: rows, skipDuplicates: true });
  }

  // Conference catalog rows so the Conferences surface renders a programme.
  const existingConferences = await db.conferenceEntry.count({
    where: { paperId: { in: papers.slice(0, 8).map((paper) => paper.id) } }
  });
  if (existingConferences === 0) {
    const venues = ["SIGIR", "ACL", "CHI", "NeurIPS", "CSCW", "EMNLP", "SIGIR", "ACL"];
    await db.conferenceEntry.createMany({
      data: papers.slice(0, 8).map((paper, index) => ({
        venue: venues[index] ?? "ACL",
        year: 2026,
        paperId: paper.id
      })),
      skipDuplicates: true
    });
  }

  // Tracked researchers for the Researchers surface.
  for (const [slug, name, affiliation, knownFor, authorToken] of [
    ["m2-4-ava-kian", "Dr. Ava Kian", "Aurora Research Institute", "Hybrid retrieval", "A. Kian"],
    ["m2-4-lina-moradi", "Dr. Lina Moradi", "Aurora Research Institute", "Cross-lingual retrieval", "L. Moradi"]
  ] as const) {
    await db.researcher.upsert({
      where: { slug },
      create: { slug, name, affiliation, knownFor },
      update: { name, affiliation, knownFor, active: true }
    });
    const authored = allPapers
      .map((paper) => {
        const authors = Array.isArray(paper.authors)
          ? paper.authors.filter((author): author is string => typeof author === "string")
          : [];
        return {
          paper,
          position: authors.findIndex((author) => author === authorToken)
        };
      })
      .filter((entry) => entry.position >= 0);
    if (authored.length > 0) {
      await db.researcherPaper.createMany({
        data: authored.map((entry) => ({
          researcherSlug: slug,
          paperId: entry.paper.id,
          position: entry.position + 1
        })),
        skipDuplicates: true
      });
    }
  }

  // Website resource with an immutable snapshot and one shared annotation.
  let website = await db.websiteResource.findFirst({
    where: { workspaceId, normalizedUrl: "https://example.org/aurora/retrieval-methods" }
  });
  if (!website) {
    const now = new Date();
    const textContent = [
      "Aurora research methods note: evaluating hybrid retrieval",
      "",
      "Reciprocal rank fusion of BM25 and dense candidates improved recall@20 by 8.4 points across 1,200 scientific queries.",
      "The gain was concentrated in queries with long technical noun phrases; short exact-term queries remained dominated by sparse signals.",
      "",
      "Citation precision remained governed by the claim verifier rather than the retriever.",
      "The next step is to replicate the evaluation with Persian and Arabic queries and freeze a shared evaluation set."
    ].join("\n");
    const publishedAt = new Date("2026-11-15T09:00:00Z");
    website = await db.websiteResource.create({
      data: {
        workspaceId,
        url: "https://example.org/aurora/retrieval-methods",
        normalizedUrl: "https://example.org/aurora/retrieval-methods",
        title: "Aurora methods note: evaluating hybrid retrieval",
        domain: "example.org",
        resourceType: "ARTICLE",
        description: "Disposable M2-4 walkthrough fixture website snapshot.",
        author: "Aurora Research Collective",
        publishedAt,
        language: "en",
        siteName: "Aurora Research Notes",
        currentVersion: 1,
        extractionStatus: "READY",
        accessStatus: "PUBLIC",
        lastFetchedAt: now,
        lastCheckedAt: now,
        lastChangeStatus: "INITIAL",
        createdById: owner.id,
        createdByNameSnapshot: owner.name ?? owner.email
      }
    });
    const snapshot = await db.websiteSnapshot.create({
      data: {
        websiteId: website.id,
        workspaceId,
        version: 1,
        requestedUrl: website.url,
        finalUrl: website.url,
        httpStatus: 200,
        contentType: "text/html; charset=utf-8",
        title: website.title,
        description: website.description,
        author: website.author,
        publishedAt,
        language: "en",
        siteName: website.siteName,
        textContent,
        contentHash: createHash("sha256").update(textContent).digest("hex"),
        byteLength: Buffer.byteLength(textContent),
        truncated: false,
        extractor: "fixture",
        extractorVersion: "m2-4",
        links: [],
        embedBlocked: false,
        accessStatus: "PUBLIC",
        extractionStatus: "READY",
        changeStatus: "INITIAL",
        fetchedAt: now
      }
    });
    await db.websiteAnnotation.create({
      data: {
        workspaceId,
        websiteId: website.id,
        snapshotId: snapshot.id,
        userId: owner.id,
        userNameSnapshot: owner.name ?? owner.email,
        quote: "Reciprocal rank fusion of BM25 and dense candidates improved recall@20 by 8.4 points.",
        note: "Use this result in the methods critique.",
        visibility: "WORKSPACE"
      }
    });
  }

  // Seed one completed paper analysis so the Document workspace shows real
  // scholarly intelligence instead of auto-triggering an unconfigured LLM call.
  const existingAnalysis = await db.paperAnalysis.findFirst({
    where: { paperId: focalPaperId, workspaceId }
  });
  if (!existingAnalysis) {
    await db.paperAnalysis.create({
      data: {
        paperId: focalPaperId,
        workspaceId,
        summary:
          "This paper studies retrieval-augmented generation for scientific literature, focusing on evidence selection, citation fidelity, and the cost of long-context reading.",
        motivation:
          "Scientific discovery assistants need grounded evidence rather than fluent unsupported summaries.",
        problem:
          "Long-context reading is expensive and citation fidelity degrades as retrieval noise grows.",
        method:
          "The authors compare hybrid lexical/dense retrieval with evidence selection and verify claims against retrieved passages.",
        keyFindings:
          "Hybrid retrieval improves recall on long technical queries, while a claim verifier is required to preserve citation precision.",
        whyItMatters:
          "Separating retrieval quality from citation verification gives teams a clearer path to trustworthy research agents.",
        keywords: ["retrieval-augmented generation", "scientific discovery", "citation fidelity"],
        model: "fixture"
      }
    });
  }

  let emptyWorkspace = await db.workspace.findFirst({ where: { name: "M2-4 Empty Workspace" } });
  if (!emptyWorkspace) {
    emptyWorkspace = await db.workspace.create({
      data: {
        name: "M2-4 Empty Workspace",
        createdById: owner.id,
        memberships: { create: { userId: owner.id, role: "owner" } }
      }
    });
  }

  const resource = await db.libraryResource.findFirst({
    where: { workspaceId, paperId: focalPaperId },
    orderBy: { createdAt: "asc" }
  });
  if (!resource) fail("Demo library resource is missing.");
  const project = await db.project.findFirst({
    where: { workspaceId, name: "Adaptive Retrieval Systems" }
  });
  if (!project) fail("Demo project is missing.");
  const task = await db.researchTask.findFirst({
    where: { workspaceId, title: "Calibrate hybrid ranker on the 2024 query set" }
  });
  if (!task) fail("Demo task is missing.");
  const report = await db.readingReport.findFirst({
    where: { workspaceId, title: "Retrieval quality after hybrid fusion" }
  });
  if (!report) fail("Demo report is missing.");
  const primaryJourney = await db.journey.findFirst({
    where: { workspaceId, name: "Evidence & Retrieval Atlas" }
  });
  if (!primaryJourney) fail("Demo Journey is missing.");
  const secondJourney = await db.journey.findFirst({
    where: { workspaceId, name: "Citation Integrity Sprint" }
  });
  if (!secondJourney) fail("Second demo Journey is missing.");

  return {
    workspaceId,
    emptyWorkspaceId: emptyWorkspace.id,
    ownerId: owner.id,
    papers,
    focalPaperId,
    neighborPaperId,
    resourceId: resource.id,
    projectId: project.id,
    taskId: task.id,
    reportId: report.id,
    websiteId: website.id,
    primaryJourneyId: primaryJourney.id,
    secondJourneyId: secondJourney.id,
    sharedPaperId: focalPaperId
  };
}

async function login(
  browser: Browser,
  baseUrl: string,
  fixture: Fixture,
  cookieDomain: string
): Promise<StoredAuth> {
  const context = await browser.newContext({
    viewport: DESKTOP,
    locale: "en-US",
    colorScheme: "dark"
  });
  try {
    await context.addCookies([
      { name: "NEXT_LOCALE", value: "en", domain: cookieDomain, path: "/" }
    ]);
    const page = await context.newPage();
    await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded" });
    await page.locator('input[name="email"]').fill(DEMO_EMAIL);
    await page.locator('input[name="password"]').fill(DEMO_PASSWORD);
    await Promise.all([
      page.waitForURL((url) => url.pathname !== "/login", { timeout: 30_000 }),
      page.locator('button[type="submit"]').click()
    ]);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    const workspaceIds = await page.evaluate(async () => {
      const response = await fetch("/api/workspaces", { headers: { accept: "application/json" } });
      if (!response.ok) return [] as string[];
      const payload = (await response.json()) as { workspaces?: Array<{ id: string }> };
      return (payload.workspaces ?? []).map((workspace) => workspace.id);
    });
    if (!workspaceIds.includes(fixture.workspaceId)) {
      throw new Error(
        "Demo Workspace is not visible from the running server. " +
          "Confirm the server DATABASE_URL targets M2_VISUAL_QA_DATABASE_URL."
      );
    }
    const state = await context.storageState();
    return {
      ...state,
      cookies: state.cookies.filter((cookie) => cookie.name !== "RF_THEME")
    };
  } finally {
    await context.close();
  }
}

async function withPage(
  browser: Browser,
  baseUrl: string,
  storageState: StoredAuth,
  cookieDomain: string,
  options: PageOptions,
  fn: (session: PageSession) => Promise<void>,
  allErrors: Array<{ scenario: string; message: string; expected: boolean }>
): Promise<void> {
  const context = await browser.newContext({
    viewport: options.viewport,
    locale: LOCALE_MAP[options.locale],
    colorScheme: options.colorScheme ?? "dark",
    storageState:
      options.authenticated === false ? { cookies: [], origins: [] } : storageState,
    ...(options.reducedMotion ? { reducedMotion: options.reducedMotion } : {}),
    ...(options.forcedColors ? { forcedColors: options.forcedColors } : {})
  });
  const errors: string[] = [];
  try {
    const cookies: Array<{ name: string; value: string; domain: string; path: string }> = [
      { name: "NEXT_LOCALE", value: options.locale, domain: cookieDomain, path: "/" }
    ];
    if (options.theme) {
      cookies.push({ name: "RF_THEME", value: options.theme, domain: cookieDomain, path: "/" });
    }
    await context.addCookies(cookies);
    const page = await context.newPage();
    await page.addInitScript("window.__name = window.__name || ((fn) => fn);");
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(`console: ${message.text()}`);
    });
    page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
    if (options.initScript) await page.addInitScript(options.initScript);
    await fn({ context, page, errors });
  } finally {
    for (const message of errors) {
      allErrors.push({
        scenario: options.scenario,
        message,
        expected: Boolean(options.allowErrors)
      });
    }
    await context.close().catch(() => undefined);
  }
}

async function waitForGalaxy(page: Page): Promise<void> {
  await page.locator('[data-testid="galaxy-explorer"]').first().waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForFunction(() => {
    const explorer = document.querySelector('[data-testid="galaxy-explorer"]');
    return Boolean(explorer && explorer.getAttribute("data-paper-id"));
  });
  await page.locator('[data-testid="galaxy-stage"]').waitFor({ state: "visible", timeout: 30_000 });
  await page
    .locator('[data-testid="galaxy-canvas"] canvas, [data-testid="galaxy-fallback"] svg')
    .first()
    .waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForTimeout(2200);
}

async function waitForJourney(page: Page): Promise<void> {
  await page.locator('[data-testid="journey-experience"]').first().waitFor({ state: "visible", timeout: 30_000 });
  await page.locator('[data-testid="journey-atlas"]').first().waitFor({ state: "visible", timeout: 30_000 });
  const canvas = page.locator('[data-testid="journey-atlas"] canvas').first();
  const fallback = page.locator('[data-testid="journey-fallback"]').first();
  await Promise.race([
    canvas.waitFor({ state: "attached", timeout: 30_000 }),
    fallback.waitFor({ state: "visible", timeout: 30_000 })
  ]);
  await page.waitForTimeout(2600);
}

async function openRoute(
  page: Page,
  url: string,
  options: {
    waitFor?: "h1" | "galaxy" | "journey" | "journey-fallback" | "selectors" | "none";
    selectors?: string[];
    delayMs?: number;
  } = {}
): Promise<void> {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
  const mode = options.waitFor ?? "h1";
  if (mode === "galaxy") {
    await waitForGalaxy(page);
  } else if (mode === "journey") {
    await waitForJourney(page);
  } else if (mode === "journey-fallback") {
    await page.locator('[data-testid="journey-experience"]').first().waitFor({ state: "visible", timeout: 30_000 });
    await page.locator('[data-testid="journey-fallback"]').waitFor({ state: "visible", timeout: 30_000 });
    await page.waitForTimeout(700);
  } else if (mode === "selectors") {
    for (const selector of options.selectors ?? []) {
      await page.locator(selector).first().waitFor({ state: "visible", timeout: 30_000 });
    }
  } else if (mode === "h1") {
    await page.locator("h1").first().waitFor({ state: "visible", timeout: 30_000 });
  }
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page.waitForTimeout(options.delayMs ?? 500);
}

async function capture(
  page: Page,
  outputDir: string,
  file: string,
  meta: CaptureMeta,
  records: CaptureRecord[]
): Promise<CaptureRecord> {
  await page.waitForTimeout(200);
  const destination = path.join(outputDir, file);
  await page.screenshot({ path: destination, fullPage: false });
  const info = await page.evaluate(() => {
    const navigation = performance.getEntriesByType("navigation")[0] as
      | PerformanceNavigationTiming
      | undefined;
    const memory = (
      performance as Performance & { memory?: { usedJSHeapSize: number } }
    ).memory;
    return {
      dir: document.documentElement.dir || "ltr",
      lang: document.documentElement.lang || "",
      url: `${window.location.pathname}${window.location.search}`,
      resolvedTheme: document.documentElement.getAttribute("data-theme"),
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      domContentLoadedMs: Math.round(navigation?.domContentLoadedEventEnd ?? 0),
      loadMs: Math.round(navigation?.loadEventEnd ?? 0),
      heapUsedMb: memory ? Number((memory.usedJSHeapSize / (1024 * 1024)).toFixed(2)) : null
    };
  });
  const record: CaptureRecord = {
    ...meta,
    file,
    dir: info.dir,
    lang: info.lang,
    url: info.url,
    resolvedTheme: info.resolvedTheme,
    overflow: { scrollWidth: info.scrollWidth, innerWidth: info.innerWidth },
    timing: {
      domContentLoadedMs: info.domContentLoadedMs,
      loadMs: info.loadMs,
      heapUsedMb: info.heapUsedMb
    }
  };
  records.push(record);
  console.log(`captured ${file}`);
  return record;
}

async function readJourneyMetrics(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(() => {
    const host = document.querySelector('[data-testid="journey-atlas-host"]') as HTMLElement | null;
    const data = host?.dataset ?? {};
    const canvas = host?.querySelector("canvas");
    const rect = canvas?.getBoundingClientRect();
    return {
      state: data.journeyState ?? null,
      quality: data.journeyQuality ?? null,
      renderer: data.journeyRenderer ?? null,
      drawCalls: Number(data.journeyDrawCalls ?? 0),
      triangles: Number(data.journeyTriangles ?? 0),
      geometries: Number(data.journeyGeometries ?? 0),
      textures: Number(data.journeyTextures ?? 0),
      initMs: Number(data.journeyInitMs ?? 0),
      cameraElevation: Number(data.journeyCameraElevation ?? 0),
      cameraDistance: Number(data.journeyCameraDistance ?? 0),
      nodeCount: Number(data.journeyNodeCount ?? 0),
      visibleNodes: Number(data.journeyVisibleNodes ?? 0),
      visibleRatio: Number(data.journeyVisibleRatio ?? 0),
      transition: data.journeyTransition ?? null,
      context: data.journeyContext ?? null,
      canvas: rect ? { width: Math.round(rect.width), height: Math.round(rect.height) } : null
    };
  });
}

async function measureFrames(
  page: Page,
  durationMs = 3000
): Promise<{ frames: number; durationMs: number; avgFrameMs: number; fps: number; p95FrameMs: number }> {
  return page.evaluate(
    (duration) =>
      new Promise((resolve) => {
        const samples: number[] = [];
        let last = performance.now();
        const start = last;
        const tick = (now: number) => {
          const delta = now - last;
          last = now;
          if (now - start > 40) samples.push(delta);
          if (now - start < duration) {
            requestAnimationFrame(tick);
            return;
          }
          samples.sort((a, b) => a - b);
          const average =
            samples.reduce((total, value) => total + value, 0) / Math.max(samples.length, 1);
          resolve({
            frames: samples.length,
            durationMs: Math.round(now - start),
            avgFrameMs: Number(average.toFixed(2)),
            fps: Number((1000 / Math.max(average, 0.001)).toFixed(2)),
            p95FrameMs: Number(
              (samples[Math.floor(samples.length * 0.95)] ?? average).toFixed(2)
            )
          });
        };
        requestAnimationFrame(tick);
      }),
    durationMs
  );
}

async function probeWebGLRenderer(page: Page): Promise<string> {
  try {
    return await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      const gl = (canvas.getContext("webgl2") ?? canvas.getContext("webgl")) as
        | WebGLRenderingContext
        | null;
      if (!gl) return "unavailable";
      const extension = gl.getExtension("WEBGL_debug_renderer_info");
      const renderer = extension
        ? String(gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) ?? "")
        : String(gl.getParameter(gl.RENDERER) ?? "");
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      return renderer || "unknown";
    });
  } catch {
    return "unknown";
  }
}

async function runAxe(
  page: Page,
  label: string,
  axeSource: string
): Promise<{
  label: string;
  violations: Array<{ id: string; impact: string | null; help: string; nodes: string[] }>;
  passes: number;
  incomplete: number;
}> {
  await page.addScriptTag({ content: axeSource });
  const result = await page.evaluate(async () => {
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
              nodes: Array<{ target: string[] }>;
            }>;
            passes: unknown[];
            incomplete: unknown[];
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
    return {
      violations: report.violations.map((violation) => ({
        id: violation.id,
        impact: violation.impact,
        help: violation.help,
        nodes: violation.nodes.slice(0, 5).map((node) => node.target.join(" "))
      })),
      passes: report.passes.length,
      incomplete: report.incomplete.length
    };
  });
  console.log(`AXE ${label}: ${result.violations.length} violation type(s)`);
  for (const violation of result.violations) {
    console.log(`  - ${violation.id} [${violation.impact}] ${violation.help}`);
    for (const node of violation.nodes) console.log(`      ${node}`);
  }
  return { label, ...result };
}

const CORE_PAGES: Array<{
  surface: string;
  state: string;
  baseFile: string;
  description: string;
  url: (fixture: Fixture) => string;
  waitFor?: "h1" | "selectors";
  selectors?: string[];
  delayMs?: number;
}> = [
  {
    surface: "workstation",
    state: "overview",
    baseFile: "workstation-overview-desktop-en",
    description: "Today / Research Workstation overview with workspace briefing and navigation.",
    url: () => "/today"
  },
  {
    surface: "library",
    state: "catalogue",
    baseFile: "library-catalogue-desktop-en",
    description: "Library catalogue with seeded canonical papers, filters and Galaxy entry.",
    url: () => "/library"
  },
  {
    surface: "library",
    state: "resource-detail",
    baseFile: "library-resource-desktop-en",
    description: "Library resource detail page with metadata and Galaxy portal.",
    url: (fixture) => `/library/${fixture.resourceId}`
  },
  {
    surface: "document",
    state: "paper-workspace",
    baseFile: "paper-workspace-desktop-en",
    description: "Paper workspace/document surface with metadata/preview (no stored PDF in local fixture).",
    url: (fixture) => `/papers/${fixture.focalPaperId}`,
    delayMs: 1200
  },
  {
    surface: "search",
    state: "document-intelligence",
    baseFile: "search-desktop-en",
    description: "Document Intelligence / evidence search surface.",
    url: () => "/search"
  },
  {
    surface: "projects",
    state: "list",
    baseFile: "projects-list-desktop-en",
    description: "Workspace research projects list.",
    url: (fixture) => `/w/${fixture.workspaceId}/projects`
  },
  {
    surface: "projects",
    state: "detail",
    baseFile: "project-detail-desktop-en",
    description: "Research project detail with leadership and linked work.",
    url: (fixture) => `/w/${fixture.workspaceId}/projects/${fixture.projectId}`
  },
  {
    surface: "tasks",
    state: "workspace",
    baseFile: "tasks-workspace-desktop-en",
    description: "Workspace task manager with seeded tasks, progress and creation form.",
    url: (fixture) => `/w/${fixture.workspaceId}/work/tasks`,
    waitFor: "selectors",
    selectors: ['[data-testid="research-task-panel"]']
  },
  {
    surface: "tasks",
    state: "selected",
    baseFile: "tasks-selected-desktop-en",
    description: "Selected research task with dependencies, deliverables and timer controls.",
    url: (fixture) => `/w/${fixture.workspaceId}/work/tasks?view=list&task=${fixture.taskId}`,
    waitFor: "selectors",
    selectors: ['[data-testid="research-task-panel"]', '[data-testid="task-dependencies"]'],
    delayMs: 800
  },
  {
    surface: "activity",
    state: "journal",
    baseFile: "activity-journal-desktop-en",
    description: "Research Work Journal and time tracking surface.",
    url: (fixture) => `/w/${fixture.workspaceId}/activity`
  },
  {
    surface: "activity",
    state: "reports",
    baseFile: "activity-reports-desktop-en",
    description: "Activity and time reporting surface.",
    url: (fixture) => `/w/${fixture.workspaceId}/activity/reports`
  },
  {
    surface: "reports",
    state: "deliverables",
    baseFile: "reports-deliverables-desktop-en",
    description: "Reading reports and research findings/deliverables surface.",
    url: (fixture) => `/reports?workspaceId=${fixture.workspaceId}`
  },
  {
    surface: "websites",
    state: "library",
    baseFile: "websites-library-desktop-en",
    description: "Website research resource library.",
    url: (fixture) => `/w/${fixture.workspaceId}/websites`
  },
  {
    surface: "websites",
    state: "browser-detail",
    baseFile: "website-browser-desktop-en",
    description: "Versioned website snapshot browser with annotation and access panel.",
    url: (fixture) => `/w/${fixture.workspaceId}/websites/${fixture.websiteId}`,
    delayMs: 900
  },
  {
    surface: "topics",
    state: "catalogue",
    baseFile: "topics-desktop-en",
    description: "Topic catalogue and hierarchy surface.",
    url: () => "/topics"
  },
  {
    surface: "topics",
    state: "graph",
    baseFile: "topics-graph-desktop-en",
    description: "Topic relationship graph surface.",
    url: () => "/topics/graph",
    delayMs: 900
  },
  {
    surface: "conferences",
    state: "programme",
    baseFile: "conferences-desktop-en",
    description: "Conference proceedings catalogue with seeded venue/year programme.",
    url: () => "/conferences"
  },
  {
    surface: "researchers",
    state: "list",
    baseFile: "researchers-desktop-en",
    description: "Tracked researchers surface with seeded researchers.",
    url: () => "/researchers"
  },
  {
    surface: "contributions",
    state: "overview",
    baseFile: "contributions-desktop-en",
    description: "Contributions surface.",
    url: () => "/contributions"
  },
  {
    surface: "agent",
    state: "disabled-runtime",
    baseFile: "agent-disabled-desktop-en",
    description: "Agent surface with disabled-by-default production runtime notice and seeded history context.",
    url: (fixture) => `/w/${fixture.workspaceId}/agent`,
    delayMs: 800
  },
  {
    surface: "settings",
    state: "general-appearance",
    baseFile: "settings-general-desktop-en",
    description: "Settings General with profile, language, appearance control and password forms.",
    url: () => "/settings/general",
    waitFor: "selectors",
    selectors: ['[data-testid="appearance-settings"]']
  },
  {
    surface: "settings",
    state: "members",
    baseFile: "settings-members-desktop-en",
    description: "Workspace membership management surface.",
    url: () => "/settings/members"
  },
  {
    surface: "settings",
    state: "providers",
    baseFile: "settings-providers-desktop-en",
    description: "Provider connection configuration surface.",
    url: () => "/settings/providers"
  },
  {
    surface: "profile",
    state: "profile",
    baseFile: "profile-desktop-en",
    description: "User profile surface.",
    url: () => "/profile"
  },
  {
    surface: "admin",
    state: "overview",
    baseFile: "admin-overview-desktop-en",
    description: "Platform administration overview with seeded operational metrics.",
    url: () => "/admin",
    waitFor: "selectors",
    selectors: ['[data-testid="admin-overview"]']
  },
  {
    surface: "admin",
    state: "users",
    baseFile: "admin-users-desktop-en",
    description: "Platform administration users surface.",
    url: () => "/admin/users"
  }
];

async function main(): Promise<void> {
  const databaseUrl = process.env.M2_VISUAL_QA_DATABASE_URL;
  if (!databaseUrl) {
    fail(
      "Set M2_VISUAL_QA_DATABASE_URL to a disposable local database matching m2_visual_qa_* " +
        "and containing experience_demo (for example m2_visual_qa_m2_4_experience_demo)."
    );
  }
  assertSafeDatabaseUrl(databaseUrl);

  const baseUrl = (
    process.env.M2_VISUAL_QA_BASE_URL ??
    process.env.E2E_BASE_URL ??
    "http://127.0.0.1:3100"
  ).replace(/\/$/, "");
  const cookieDomain = new URL(baseUrl).hostname;
  const outputDir = resolveOutputDir();
  const chromiumPath = resolveChromiumPath();

  const db = new PrismaClient({ datasourceUrl: databaseUrl });
  let browser: Browser | undefined;

  const records: CaptureRecord[] = [];
  const allErrors: Array<{ scenario: string; message: string; expected: boolean }> = [];
  const axeResults: Array<{
    label: string;
    violations: Array<{ id: string; impact: string | null; help: string; nodes: string[] }>;
    passes: number;
    incomplete: number;
  }> = [];
  const localeChecks: Record<string, unknown> = {};
  const keyboardChecks: Record<string, unknown> = {};
  const reducedMotionEvidence: Record<string, unknown> = {};
  const forcedColorsEvidence: Record<string, unknown> = {};
  const themeEvidence: Record<string, unknown> = { themeSwitch: {}, osThemeSwitch: {} };
  const performanceEvidence: Record<string, unknown> = { galaxy: {}, journey: {} };
  const journeyEvidence: Record<string, unknown> = {};
  const contextReturnEvidence: Record<string, unknown> = {};
  let rendererInfo = "unknown";

  try {
    const fixture = await ensureDemoFixture(db, databaseUrl);
    console.log(
      `fixture workspace=${fixture.workspaceId} empty=${fixture.emptyWorkspaceId} ` +
        `papers=${fixture.papers.length}`
    );
    await mkdir(outputDir, { recursive: true });

    browser = await chromium.launch({
      headless: true,
      ...(chromiumPath ? { executablePath: chromiumPath } : {}),
      args: [
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--use-gl=swiftshader",
        "--enable-webgl",
        "--ignore-gpu-blocklist"
      ]
    });
    const storageState = await login(browser, baseUrl, fixture, cookieDomain);
    const axeSource = await readFile(
      path.join(REPO_ROOT, "apps/web/node_modules/axe-core/axe.min.js"),
      "utf8"
    );

    const ws = encodeURIComponent(fixture.workspaceId);
    const emptyWs = encodeURIComponent(fixture.emptyWorkspaceId);
    const galaxyUrl =
      `/w/${ws}/galaxy?paperId=${encodeURIComponent(fixture.focalPaperId)}&origin=library`;
    const emptyGalaxyUrl = `/w/${emptyWs}/galaxy`;
    const journeyUrl =
      `/w/${ws}/journey?journeyId=${encodeURIComponent(fixture.primaryJourneyId)}&layout=shared`;
    const journeyFocusedUrl =
      `${journeyUrl}&entityType=PAPER&entityId=${encodeURIComponent(fixture.sharedPaperId)}`;
    const emptyJourneyUrl = `/w/${emptyWs}/journey`;
    const errorJourneyUrl = `/w/${ws}/journey?journeyId=missing-m2-4`;

    // ---------------------------------------------------------------------
    // Authentication (unauthenticated; Light/Dark, EN + Persian RTL, mobile).
    // ---------------------------------------------------------------------
    for (const theme of ["light", "dark"] as const) {
      await withPage(
        browser,
        baseUrl,
        storageState,
        cookieDomain,
        {
          viewport: DESKTOP,
          viewportName: "desktop",
          locale: "en",
          scenario: `auth-${theme}`,
          theme,
          colorScheme: theme,
          authenticated: false
        },
        async ({ page }) => {
          await openRoute(page, `${baseUrl}/login`, {
            waitFor: "selectors",
            selectors: ['[data-testid="auth-experience"]'],
            delayMs: 1700
          });
          await capture(
            page,
            outputDir,
            `auth-signin-desktop-en-${theme}.png`,
            {
              surface: "auth",
              state: "signin",
              dimensions: ["auth", "signin", "desktop", "ltr-en", `theme-${theme}`],
              viewportName: "desktop",
              viewport: DESKTOP,
              locale: "en",
              theme,
              description: `Persianate authentication sign-in threshold and form in ${theme} mode.`
            },
            records
          );
          await openRoute(page, `${baseUrl}/signup`, {
            waitFor: "selectors",
            selectors: ['[data-testid="auth-experience"]'],
            delayMs: 1700
          });
          await capture(
            page,
            outputDir,
            `auth-signup-desktop-en-${theme}.png`,
            {
              surface: "auth",
              state: "signup",
              dimensions: ["auth", "signup", "desktop", "ltr-en", `theme-${theme}`],
              viewportName: "desktop",
              viewport: DESKTOP,
              locale: "en",
              theme,
              description: `Persianate authentication sign-up threshold and form in ${theme} mode.`
            },
            records
          );
          await openRoute(page, `${baseUrl}/forgot-password`, { delayMs: 500 });
          await capture(
            page,
            outputDir,
            `auth-forgot-password-desktop-en-${theme}.png`,
            {
              surface: "auth",
              state: "forgot-password",
              dimensions: ["auth", "password-reset", "desktop", "ltr-en", `theme-${theme}`],
              viewportName: "desktop",
              viewport: DESKTOP,
              locale: "en",
              theme,
              description: `Password reset request surface in ${theme} mode.`
            },
            records
          );
        },
        allErrors
      );

      for (const [locale, viewportName, viewport, label] of [
        ["fa", "desktop", DESKTOP, "fa"],
        ["en", "mobile", MOBILE, "mobile"]
      ] as const) {
        await withPage(
          browser,
          baseUrl,
          storageState,
          cookieDomain,
          {
            viewport,
            viewportName,
            locale,
            scenario: `auth-${label}-${theme}`,
            theme,
            colorScheme: theme,
            authenticated: false
          },
          async ({ page }) => {
            await openRoute(page, `${baseUrl}/login`, {
              waitFor: "selectors",
              selectors: ['[data-testid="auth-experience"]'],
              delayMs: 1700
            });
            await capture(
              page,
              outputDir,
              `auth-signin-${viewportName}-${locale}-${theme}.png`,
              {
                surface: "auth",
                state: "signin",
                dimensions: [
                  "auth",
                  "signin",
                  viewportName,
                  locale === "fa" ? "rtl-fa" : "ltr-en",
                  `theme-${theme}`
                ],
                viewportName,
                viewport,
                locale,
                theme,
                description: `Authentication sign-in in ${theme} mode (${viewportName}, ${locale}).`
              },
              records
            );
          },
          allErrors
        );
      }

      await withPage(
        browser,
        baseUrl,
        storageState,
        cookieDomain,
        {
          viewport: MOBILE,
          viewportName: "mobile",
          locale: "en",
          scenario: `auth-signup-mobile-${theme}`,
          theme,
          colorScheme: theme,
          authenticated: false
        },
        async ({ page }) => {
          await openRoute(page, `${baseUrl}/signup`, {
            waitFor: "selectors",
            selectors: ['[data-testid="auth-experience"]'],
            delayMs: 1700
          });
          await capture(
            page,
            outputDir,
            `auth-signup-mobile-en-${theme}.png`,
            {
              surface: "auth",
              state: "signup",
              dimensions: ["auth", "signup", "mobile", "ltr-en", `theme-${theme}`],
              viewportName: "mobile",
              viewport: MOBILE,
              locale: "en",
              theme,
              description: `Authentication sign-up in ${theme} mode on mobile.`
            },
            records
          );
        },
        allErrors
      );
    }

    // ---------------------------------------------------------------------
    // Product-wide authenticated surfaces (desktop English, Light + Dark).
    // ---------------------------------------------------------------------
    for (const theme of ["light", "dark"] as const) {
      await withPage(
        browser,
        baseUrl,
        storageState,
        cookieDomain,
        {
          viewport: DESKTOP,
          viewportName: "desktop",
          locale: "en",
          scenario: `core-${theme}`,
          theme,
          colorScheme: theme
        },
        async ({ page }) => {
          for (const pageSpec of CORE_PAGES) {
            const target = pageSpec.url(fixture);
            const url = target.startsWith("http") ? target : `${baseUrl}${target}`;
            await openRoute(page, url, {
              ...(pageSpec.waitFor ? { waitFor: pageSpec.waitFor } : {}),
              ...(pageSpec.selectors ? { selectors: pageSpec.selectors } : {}),
              ...(pageSpec.delayMs !== undefined ? { delayMs: pageSpec.delayMs } : {})
            });
            await capture(
              page,
              outputDir,
              `${pageSpec.baseFile}-${theme}.png`,
              {
                surface: pageSpec.surface,
                state: pageSpec.state,
                dimensions: [
                  pageSpec.surface,
                  pageSpec.state,
                  "desktop",
                  "ltr-en",
                  `theme-${theme}`
                ],
                viewportName: "desktop",
                viewport: DESKTOP,
                locale: "en",
                theme,
                description: pageSpec.description
              },
              records
            );
          }

          // Workspace switcher menu (workspace selection is shell-authoritative).
          await openRoute(page, `${baseUrl}/today`, { delayMs: 600 });
          const switcher = page.locator('button[aria-haspopup="menu"]').first();
          await switcher.waitFor({ state: "visible", timeout: 15_000 });
          await switcher.click();
          await page.locator('[role="menu"]').first().waitFor({ state: "visible", timeout: 10_000 });
          await page.waitForTimeout(400);
          const workspaceMenuCount = await page.locator('[role="menu"] [role="menuitem"]').count();
          await capture(
            page,
            outputDir,
            `workspaces-switcher-desktop-en-${theme}.png`,
            {
              surface: "workspace",
              state: "switcher",
              dimensions: ["workspace", "switcher", "desktop", "ltr-en", `theme-${theme}`],
              viewportName: "desktop",
              viewport: DESKTOP,
              locale: "en",
              theme,
              description: `Workspace switcher menu with active workspace selection and management actions (${theme}).`
            },
            records
          );
          keyboardChecks[`workspace-switcher-${theme}`] = { menuItemCount: workspaceMenuCount };
          await page.keyboard.press("Escape");

          // Command dialog (Ctrl+K) with keyboard focus/escape evidence.
          await openRoute(page, `${baseUrl}/today`, { delayMs: 600 });
          const trigger = page.locator('header button[type="button"]').filter({ has: page.locator("kbd") }).first();
          if (await trigger.count()) {
            await trigger.focus();
          }
          await page.keyboard.press("Control+k");
          await page.locator('[role="dialog"]').first().waitFor({ state: "visible", timeout: 10_000 });
          await page.waitForTimeout(300);
          const dialogFocus = await page.evaluate(() => {
            const dialog = document.querySelector('[role="dialog"]');
            const active = document.activeElement as HTMLElement | null;
            return {
              dialogVisible: Boolean(dialog),
              activeInsideDialog: Boolean(dialog && active && dialog.contains(active)),
              activeTag: active?.tagName ?? null,
              activePlaceholder: active?.getAttribute("placeholder") ?? null
            };
          });
          await capture(
            page,
            outputDir,
            `workstation-command-dialog-desktop-en-${theme}.png`,
            {
              surface: "workstation",
              state: "command-dialog",
              dimensions: ["workstation", "dialog", "keyboard", "desktop", "ltr-en", `theme-${theme}`],
              viewportName: "desktop",
              viewport: DESKTOP,
              locale: "en",
              theme,
              description: `Global command dialog and form controls in ${theme} mode.`
            },
            records
          );
          await page.keyboard.press("Escape");
          await page.waitForTimeout(250);
          const afterEscape = await page.evaluate(() => {
            const active = document.activeElement as HTMLElement | null;
            return {
              dialogCount: document.querySelectorAll('[role="dialog"]').length,
              activeTag: active?.tagName ?? null,
              activeLabel:
                active?.getAttribute("aria-label") ??
                active?.getAttribute("title") ??
                active?.textContent?.trim().slice(0, 60) ??
                null
            };
          });
          keyboardChecks[`command-dialog-${theme}`] = { ...dialogFocus, afterEscape };
        },
        allErrors
      );
    }

    // ---------------------------------------------------------------------
    // Galaxy and Research Journey (Light/Dark, selected, 2D views, fallback).
    // ---------------------------------------------------------------------
    for (const theme of ["light", "dark"] as const) {
      await withPage(
        browser,
        baseUrl,
        storageState,
        cookieDomain,
        {
          viewport: DESKTOP,
          viewportName: "desktop",
          locale: "en",
          scenario: `immersion-${theme}`,
          theme,
          colorScheme: theme
        },
        async ({ page }) => {
          await openRoute(page, `${baseUrl}${galaxyUrl}`, { waitFor: "galaxy" });
          rendererInfo = await probeWebGLRenderer(page);
          await capture(
            page,
            outputDir,
            `galaxy-overview-desktop-en-${theme}.png`,
            {
              surface: "galaxy",
              state: "overview",
              dimensions: ["galaxy", "overview", "desktop", "ltr-en", `theme-${theme}`],
              viewportName: "desktop",
              viewport: DESKTOP,
              locale: "en",
              theme,
              description: `Literature Discovery Galaxy overview with seeded papers and relationships in ${theme} mode.`
            },
            records
          );
          if (theme === "light") {
            performanceEvidence.galaxyFrameStats = await measureFrames(page, 3000);
          }

          await openRoute(page, `${baseUrl}${journeyUrl}`, { waitFor: "journey" });
          await capture(
            page,
            outputDir,
            `journey-overview-desktop-en-${theme}.png`,
            {
              surface: "journey",
              state: "overview",
              dimensions: ["journey", "overview", "desktop", "ltr-en", `theme-${theme}`],
              viewportName: "desktop",
              viewport: DESKTOP,
              locale: "en",
              theme,
              description: `Research Journey elevated Persian carpet overview in ${theme} mode.`
            },
            records
          );
          journeyEvidence[`overview-${theme}`] = await readJourneyMetrics(page);
          if (theme === "light") {
            performanceEvidence.journeyFrameStats = await measureFrames(page, 3000);
          }

          await openRoute(page, `${baseUrl}${journeyFocusedUrl}`, { waitFor: "journey" });
          await page.waitForTimeout(1200);
          await capture(
            page,
            outputDir,
            `journey-focused-selected-desktop-en-${theme}.png`,
            {
              surface: "journey",
              state: "focused-selected",
              dimensions: [
                "journey",
                "focused-selected",
                "desktop",
                "ltr-en",
                `theme-${theme}`
              ],
              viewportName: "desktop",
              viewport: DESKTOP,
              locale: "en",
              theme,
              description: `Focused shared paper in Research Journey (${theme} mode) with details panel and Galaxy portal.`
            },
            records
          );
          journeyEvidence[`focused-${theme}`] = await readJourneyMetrics(page);

          // 2D Graph view remains available alongside the spatial atlas.
          const graphTab = page.getByRole("tab", { name: /^Graph$/ }).first();
          if (await graphTab.count()) {
            await graphTab.click();
            await page.waitForTimeout(800);
            await capture(
              page,
              outputDir,
              `journey-graph-desktop-en-${theme}.png`,
              {
                surface: "journey",
                state: "graph-2d",
                dimensions: ["journey", "2d-view", "desktop", "ltr-en", `theme-${theme}`],
                viewportName: "desktop",
                viewport: DESKTOP,
                locale: "en",
                theme,
                description: `Research Journey accessible 2D graph view in ${theme} mode.`
              },
              records
            );
          }
        },
        allErrors
      );

      // Fallback states with WebGL unavailable.
      await withPage(
        browser,
        baseUrl,
        storageState,
        cookieDomain,
        {
          viewport: DESKTOP,
          viewportName: "desktop",
          locale: "en",
          scenario: `fallback-${theme}`,
          theme,
          colorScheme: theme,
          initScript: DISABLE_WEBGL_SCRIPT,
          allowErrors: true
        },
        async ({ page }) => {
          await openRoute(page, `${baseUrl}${galaxyUrl}`, { waitFor: "galaxy" });
          await page.locator('[data-testid="galaxy-fallback"]').waitFor({ state: "visible", timeout: 30_000 });
          await page.locator('[data-testid="galaxy-fallback-notice"]').waitFor({ state: "visible", timeout: 30_000 });
          await capture(
            page,
            outputDir,
            `galaxy-fallback-2d-desktop-en-${theme}.png`,
            {
              surface: "galaxy",
              state: "fallback-2d",
              dimensions: ["galaxy", "fallback", "desktop", "ltr-en", `theme-${theme}`],
              viewportName: "desktop",
              viewport: DESKTOP,
              locale: "en",
              theme,
              description: `Accessible 2D SVG Galaxy fallback when WebGL is unavailable (${theme}).`,
              notes: "WebGL context creation is deliberately disabled by this harness."
            },
            records
          );
          await openRoute(page, `${baseUrl}${journeyUrl}`, { waitFor: "journey-fallback" });
          await capture(
            page,
            outputDir,
            `journey-fallback-desktop-en-${theme}.png`,
            {
              surface: "journey",
              state: "fallback-2d",
              dimensions: ["journey", "fallback", "desktop", "ltr-en", `theme-${theme}`],
              viewportName: "desktop",
              viewport: DESKTOP,
              locale: "en",
              theme,
              description: `Research Journey interactive 2D SVG carpet fallback when WebGL is unavailable (${theme}).`,
              notes: "WebGL context creation is deliberately disabled by this harness."
            },
            records
          );
        },
        allErrors
      );
    }

    // Empty and error states for Journey/Galaxy (Light and Dark).
    for (const theme of ["light", "dark"] as const) {
      await withPage(
        browser,
        baseUrl,
        storageState,
        cookieDomain,
        {
          viewport: DESKTOP,
          viewportName: "desktop",
          locale: "en",
          scenario: `states-${theme}`,
          theme,
          colorScheme: theme,
          allowErrors: theme === "dark"
        },
        async ({ page }) => {
          await openRoute(page, `${baseUrl}${emptyJourneyUrl}`, { waitFor: "journey", delayMs: 1400 });
          await capture(
            page,
            outputDir,
            `journey-empty-desktop-en-${theme}.png`,
            {
              surface: "journey",
              state: "empty",
              dimensions: ["journey", "empty", "desktop", "ltr-en", `theme-${theme}`],
              viewportName: "desktop",
              viewport: DESKTOP,
              locale: "en",
              theme,
              description: `Research Journey empty Workspace state in ${theme} mode.`
            },
            records
          );
          await openRoute(page, `${baseUrl}${emptyGalaxyUrl}`, {
            waitFor: "selectors",
            selectors: ['[data-testid="galaxy-explorer"]', '[data-testid="galaxy-search-panel"]'],
            delayMs: 600
          });
          await capture(
            page,
            outputDir,
            `galaxy-empty-desktop-en-${theme}.png`,
            {
              surface: "galaxy",
              state: "empty",
              dimensions: ["galaxy", "empty", "desktop", "ltr-en", `theme-${theme}`],
              viewportName: "desktop",
              viewport: DESKTOP,
              locale: "en",
              theme,
              description: `Galaxy direct-entry empty Workspace state in ${theme} mode.`
            },
            records
          );
        },
        allErrors
      );
    }

    // Journey route error boundary (deliberate invalid Journey id, Light).
    await withPage(
      browser,
      baseUrl,
      storageState,
      cookieDomain,
      {
        viewport: DESKTOP,
        viewportName: "desktop",
        locale: "en",
        scenario: "journey-error",
        theme: "light",
        colorScheme: "light",
        allowErrors: true
      },
      async ({ page }) => {
        await page.goto(`${baseUrl}${errorJourneyUrl}`, { waitUntil: "domcontentloaded", timeout: 45_000 });
        await page.locator('[role="alert"]').first().waitFor({ state: "visible", timeout: 30_000 });
        await page.getByText("The Journey could not be loaded").first().waitFor({ state: "visible", timeout: 10_000 });
        await page.waitForTimeout(400);
        await capture(
          page,
          outputDir,
          "journey-error-desktop-en-light.png",
          {
            surface: "journey",
            state: "error",
            dimensions: ["journey", "error", "desktop", "ltr-en", "theme-light"],
            viewportName: "desktop",
            viewport: DESKTOP,
            locale: "en",
            theme: "light",
            description: "Journey route error boundary with retry after a deliberately invalid Journey id.",
            notes: "The invalid Journey id is deliberately supplied by this harness."
          },
          records
        );
      },
      allErrors
    );

    // ---------------------------------------------------------------------
    // Six supported locales: Today Light/Dark for every locale; extra RTL
    // Library/Journey/Galaxy checks for Persian and Arabic.
    // ---------------------------------------------------------------------
    const messagesByLocale = new Map<LocaleCode, Record<string, unknown>>();
    for (const locale of LOCALES) {
      messagesByLocale.set(
        locale,
        JSON.parse(
          await readFile(path.join(REPO_ROOT, `apps/web/messages/${locale}.json`), "utf8")
        ) as Record<string, unknown>
      );
    }
    for (const locale of LOCALES) {
      const expectedDir = RTL_LOCALES.includes(locale) ? "rtl" : "ltr";
      for (const theme of ["light", "dark"] as const) {
        await withPage(
          browser,
          baseUrl,
          storageState,
          cookieDomain,
          {
            viewport: DESKTOP,
            viewportName: "desktop",
            locale,
            scenario: `locale-${locale}-${theme}`,
            theme,
            colorScheme: theme
          },
          async ({ page }) => {
            await openRoute(page, `${baseUrl}/today`, { delayMs: 700 });
            const check = await page.evaluate((expected) => {
              const html = document.documentElement;
              return {
                lang: html.lang,
                dir: html.dir || "ltr",
                expectedDir: expected,
                overflow: html.scrollWidth > window.innerWidth
              };
            }, expectedDir);
            const messages = messagesByLocale.get(locale) as
              | { nav?: { today?: string } }
              | undefined;
            const localizedToday = messages?.nav?.today ?? "";
            const bodyText = await page.locator("body").innerText();
            const containsLocalizedLabel = localizedToday
              ? bodyText.includes(localizedToday)
              : false;
            localeChecks[`${locale}-${theme}`] = {
              ...check,
              expectedLang: locale,
              containsLocalizedLabel,
              resolvedTheme: await page.evaluate(() =>
                document.documentElement.getAttribute("data-theme")
              )
            };
            if (locale !== "en") {
              await capture(
                page,
                outputDir,
                `workstation-overview-desktop-${locale}-${theme}.png`,
                {
                  surface: "workstation",
                  state: "overview",
                  dimensions: [
                    "workstation",
                    "overview",
                    "desktop",
                    expectedDir === "rtl" ? `rtl-${locale}` : `ltr-${locale}`,
                    `locale-${locale}`,
                    `theme-${theme}`
                  ],
                  viewportName: "desktop",
                  viewport: DESKTOP,
                  locale,
                  theme,
                  description: `Today / Research Workstation overview in locale ${locale} (${theme}).`
                },
                records
              );
            }
          },
          allErrors
        );
      }

      if (RTL_LOCALES.includes(locale)) {
        for (const theme of ["light", "dark"] as const) {
          await withPage(
            browser,
            baseUrl,
            storageState,
            cookieDomain,
            {
              viewport: DESKTOP,
              viewportName: "desktop",
              locale,
              scenario: `rtl-${locale}-${theme}`,
              theme,
              colorScheme: theme
            },
            async ({ page }) => {
              await openRoute(page, `${baseUrl}/library`, { delayMs: 700 });
              await capture(
                page,
                outputDir,
                `library-catalogue-desktop-${locale}-${theme}.png`,
                {
                  surface: "library",
                  state: "catalogue-rtl",
                  dimensions: ["library", "desktop", `rtl-${locale}`, `theme-${theme}`],
                  viewportName: "desktop",
                  viewport: DESKTOP,
                  locale,
                  theme,
                  description: `Library catalogue in ${locale} RTL (${theme}).`
                },
                records
              );
              await openRoute(page, `${baseUrl}${journeyUrl}`, { waitFor: "journey" });
              await page.locator('html[dir="rtl"]').waitFor({ state: "attached", timeout: 10_000 });
              await capture(
                page,
                outputDir,
                `journey-overview-desktop-${locale}-${theme}.png`,
                {
                  surface: "journey",
                  state: "overview-rtl",
                  dimensions: [
                    "journey",
                    "overview",
                    "desktop",
                    `rtl-${locale}`,
                    `theme-${theme}`
                  ],
                  viewportName: "desktop",
                  viewport: DESKTOP,
                  locale,
                  theme,
                  description: `Research Journey overview in ${locale} RTL (${theme}).`
                },
                records
              );
              if (theme === "light") {
                await openRoute(page, `${baseUrl}${galaxyUrl}`, { waitFor: "galaxy" });
                await capture(
                  page,
                  outputDir,
                  `galaxy-overview-desktop-${locale}-light.png`,
                  {
                    surface: "galaxy",
                    state: "overview-rtl",
                    dimensions: ["galaxy", "overview", "desktop", `rtl-${locale}`, "theme-light"],
                    viewportName: "desktop",
                    viewport: DESKTOP,
                    locale,
                    theme,
                    description: `Literature Discovery Galaxy overview in ${locale} RTL (Light).`
                  },
                  records
                );
              }
            },
            allErrors
          );
        }
      }
    }

    // ---------------------------------------------------------------------
    // Responsive matrix: mobile and tablet representative surfaces.
    // ---------------------------------------------------------------------
    for (const theme of ["light", "dark"] as const) {
      await withPage(
        browser,
        baseUrl,
        storageState,
        cookieDomain,
        {
          viewport: MOBILE,
          viewportName: "mobile",
          locale: "en",
          scenario: `mobile-${theme}`,
          theme,
          colorScheme: theme
        },
        async ({ page }) => {
          await openRoute(page, `${baseUrl}/today`, { delayMs: 700 });
          await capture(
            page,
            outputDir,
            `workstation-overview-mobile-en-${theme}.png`,
            {
              surface: "workstation",
              state: "overview",
              dimensions: ["workstation", "overview", "mobile", "ltr-en", `theme-${theme}`],
              viewportName: "mobile",
              viewport: MOBILE,
              locale: "en",
              theme,
              description: `Today overview on mobile 390×844 (${theme}).`
            },
            records
          );
          const menuButton = page.locator('button[aria-label="Navigation"]:visible').first();
          if (await menuButton.count()) {
            await menuButton.click();
            await page.waitForTimeout(400);
            await capture(
              page,
              outputDir,
              `workstation-mobile-navigation-mobile-en-${theme}.png`,
              {
                surface: "workstation",
                state: "mobile-navigation",
                dimensions: ["workstation", "navigation", "mobile", "ltr-en", `theme-${theme}`],
                viewportName: "mobile",
                viewport: MOBILE,
                locale: "en",
                theme,
                description: `Mobile slide-over navigation on 390×844 (${theme}).`
              },
              records
            );
            await page.keyboard.press("Escape").catch(() => undefined);
          }
          await openRoute(page, `${baseUrl}/library`, { delayMs: 700 });
          await capture(
            page,
            outputDir,
            `library-catalogue-mobile-en-${theme}.png`,
            {
              surface: "library",
              state: "catalogue",
              dimensions: ["library", "mobile", "ltr-en", `theme-${theme}`],
              viewportName: "mobile",
              viewport: MOBILE,
              locale: "en",
              theme,
              description: `Library catalogue on mobile 390×844 (${theme}).`
            },
            records
          );
          await openRoute(page, `${baseUrl}/w/${ws}/work/tasks`, {
            waitFor: "selectors",
            selectors: ['[data-testid="research-task-panel"]'],
            delayMs: 600
          });
          await capture(
            page,
            outputDir,
            `tasks-workspace-mobile-en-${theme}.png`,
            {
              surface: "tasks",
              state: "workspace",
              dimensions: ["tasks", "mobile", "ltr-en", `theme-${theme}`],
              viewportName: "mobile",
              viewport: MOBILE,
              locale: "en",
              theme,
              description: `Workspace task manager on mobile 390×844 (${theme}).`
            },
            records
          );
          await openRoute(page, `${baseUrl}/reports?workspaceId=${ws}`, { delayMs: 700 });
          await capture(
            page,
            outputDir,
            `reports-deliverables-mobile-en-${theme}.png`,
            {
              surface: "reports",
              state: "deliverables",
              dimensions: ["reports", "mobile", "ltr-en", `theme-${theme}`],
              viewportName: "mobile",
              viewport: MOBILE,
              locale: "en",
              theme,
              description: `Reports and deliverables on mobile 390×844 (${theme}).`
            },
            records
          );
          await openRoute(page, `${baseUrl}${galaxyUrl}`, { waitFor: "galaxy" });
          await capture(
            page,
            outputDir,
            `galaxy-overview-mobile-en-${theme}.png`,
            {
              surface: "galaxy",
              state: "overview",
              dimensions: ["galaxy", "overview", "mobile", "ltr-en", `theme-${theme}`],
              viewportName: "mobile",
              viewport: MOBILE,
              locale: "en",
              theme,
              description: `Literature Discovery Galaxy on mobile 390×844 (${theme}).`
            },
            records
          );
          await openRoute(page, `${baseUrl}${journeyUrl}`, { waitFor: "journey" });
          await capture(
            page,
            outputDir,
            `journey-overview-mobile-en-${theme}.png`,
            {
              surface: "journey",
              state: "overview",
              dimensions: ["journey", "overview", "mobile", "ltr-en", `theme-${theme}`],
              viewportName: "mobile",
              viewport: MOBILE,
              locale: "en",
              theme,
              description: `Research Journey overview on mobile 390×844 (${theme}).`
            },
            records
          );
        },
        allErrors
      );
    }

    for (const theme of ["light", "dark"] as const) {
      await withPage(
        browser,
        baseUrl,
        storageState,
        cookieDomain,
        {
          viewport: TABLET,
          viewportName: "tablet",
          locale: "en",
          scenario: `tablet-${theme}`,
          theme,
          colorScheme: theme
        },
        async ({ page }) => {
          await openRoute(page, `${baseUrl}/today`, { delayMs: 700 });
          await capture(
            page,
            outputDir,
            `workstation-overview-tablet-en-${theme}.png`,
            {
              surface: "workstation",
              state: "overview",
              dimensions: ["workstation", "overview", "tablet", "ltr-en", `theme-${theme}`],
              viewportName: "tablet",
              viewport: TABLET,
              locale: "en",
              theme,
              description: `Today overview on tablet 768×1024 (${theme}).`
            },
            records
          );
          await openRoute(page, `${baseUrl}${journeyUrl}`, { waitFor: "journey" });
          await capture(
            page,
            outputDir,
            `journey-overview-tablet-en-${theme}.png`,
            {
              surface: "journey",
              state: "overview",
              dimensions: ["journey", "overview", "tablet", "ltr-en", `theme-${theme}`],
              viewportName: "tablet",
              viewport: TABLET,
              locale: "en",
              theme,
              description: `Research Journey overview on tablet 768×1024 (${theme}).`
            },
            records
          );
          if (theme === "light") {
            await openRoute(page, `${baseUrl}/library`, { delayMs: 700 });
            await capture(
              page,
              outputDir,
              "library-catalogue-tablet-en-light.png",
              {
                surface: "library",
                state: "catalogue",
                dimensions: ["library", "tablet", "ltr-en", "theme-light"],
                viewportName: "tablet",
                viewport: TABLET,
                locale: "en",
                theme,
                description: "Library catalogue on tablet 768×1024 (Light)."
              },
              records
            );
            await openRoute(page, `${baseUrl}/w/${ws}/work/tasks`, {
              waitFor: "selectors",
              selectors: ['[data-testid="research-task-panel"]'],
              delayMs: 600
            });
            await capture(
              page,
              outputDir,
              "tasks-workspace-tablet-en-light.png",
              {
                surface: "tasks",
                state: "workspace",
                dimensions: ["tasks", "tablet", "ltr-en", "theme-light"],
                viewportName: "tablet",
                viewport: TABLET,
                locale: "en",
                theme,
                description: "Workspace task manager on tablet 768×1024 (Light)."
              },
              records
            );
            await openRoute(page, `${baseUrl}${galaxyUrl}`, { waitFor: "galaxy" });
            await capture(
              page,
              outputDir,
              "galaxy-overview-tablet-en-light.png",
              {
                surface: "galaxy",
                state: "overview",
                dimensions: ["galaxy", "overview", "tablet", "ltr-en", "theme-light"],
                viewportName: "tablet",
                viewport: TABLET,
                locale: "en",
                theme,
                description: "Literature Discovery Galaxy on tablet 768×1024 (Light)."
              },
              records
            );
          }
        },
        allErrors
      );
    }

    // ---------------------------------------------------------------------
    // System appearance, OS-change state preservation, theme switching.
    // ---------------------------------------------------------------------
    for (const osTheme of ["light", "dark"] as const) {
      await withPage(
        browser,
        baseUrl,
        storageState,
        cookieDomain,
        {
          viewport: DESKTOP,
          viewportName: "desktop",
          locale: "en",
          scenario: `system-os-${osTheme}`,
          theme: "system",
          colorScheme: osTheme
        },
        async ({ page }) => {
          await openRoute(page, `${baseUrl}/today`, { delayMs: 700 });
          await capture(
            page,
            outputDir,
            `workstation-system-os-${osTheme}-desktop-en.png`,
            {
              surface: "workstation",
              state: `system-os-${osTheme}`,
              dimensions: ["workstation", "system", "desktop", "ltr-en", `theme-${osTheme}`],
              viewportName: "desktop",
              viewport: DESKTOP,
              locale: "en",
              theme: "system",
              description: `System appearance preference resolving from ${osTheme} OS preference.`
            },
            records
          );
        },
        allErrors
      );
    }

    await withPage(
      browser,
      baseUrl,
      storageState,
      cookieDomain,
      {
        viewport: DESKTOP,
        viewportName: "desktop",
        locale: "en",
        scenario: "system-os-change",
        theme: "system",
        colorScheme: "light"
      },
      async ({ page }) => {
        await openRoute(page, `${baseUrl}${journeyFocusedUrl}`, { waitFor: "journey", delayMs: 1400 });
        const readJourneyState = () =>
          page.evaluate(() => {
            const host = document.querySelector('[data-testid="journey-atlas-host"]') as HTMLElement | null;
            const label = document.querySelector('[data-testid="journey-selected-label"]') as HTMLElement | null;
            return {
              theme: document.documentElement.getAttribute("data-theme"),
              preference: document.documentElement.getAttribute("data-theme-preference"),
              cameraDistance: host?.dataset.journeyCameraDistance ?? null,
              context: host?.dataset.journeyContext ?? null,
              state: host?.dataset.journeyState ?? null,
              selectedLabelOpacity: label?.style.opacity ?? null,
              selectedLabelText: label?.textContent?.trim() ?? "",
              url: window.location.href
            };
          });
        const journeyBefore = await readJourneyState();
        await page.emulateMedia({ colorScheme: "dark" });
        await page.waitForFunction(
          () => document.documentElement.getAttribute("data-theme") === "dark",
          undefined,
          { timeout: 10_000 }
        );
        await page.waitForTimeout(1400);
        const journeyAfter = await readJourneyState();
        await capture(
          page,
          outputDir,
          "journey-os-switch-dark-desktop-en.png",
          {
            surface: "journey",
            state: "system-os-switch",
            dimensions: ["journey", "system", "desktop", "ltr-en", "theme-dark"],
            viewportName: "desktop",
            viewport: DESKTOP,
            locale: "en",
            theme: "system",
            description:
              "Journey after System mode followed an OS light→dark change without reload, preserving selection/camera."
          },
          records
        );

        await openRoute(page, `${baseUrl}${galaxyUrl}`, { waitFor: "galaxy" });
        const neighborSelector = `[data-testid="galaxy-list-node-${fixture.neighborPaperId}"]`;
        if (await page.locator(neighborSelector).count()) {
          await page.locator(neighborSelector).first().click();
          await page.waitForTimeout(500);
          const center = page.locator('[data-testid="galaxy-inspector-center"]');
          if (await center.count()) {
            await center.click();
            await page.waitForTimeout(900);
          }
        }
        const readGalaxyState = () =>
          page.evaluate(() => ({
            theme: document.documentElement.getAttribute("data-theme"),
            preference: document.documentElement.getAttribute("data-theme-preference"),
            paperId:
              document.querySelector('[data-testid="galaxy-explorer"]')?.getAttribute("data-paper-id") ?? null,
            inspectorTitle:
              document.querySelector('[data-testid="galaxy-inspector-title"]')?.textContent?.trim() ?? "",
            canvasVisible: Boolean(document.querySelector('[data-testid="galaxy-canvas"] canvas')),
            url: window.location.href
          }));
        const galaxyBefore = await readGalaxyState();
        await page.emulateMedia({ colorScheme: "light" });
        await page.waitForFunction(
          () => document.documentElement.getAttribute("data-theme") === "light",
          undefined,
          { timeout: 10_000 }
        );
        await page.waitForTimeout(1100);
        const galaxyAfter = await readGalaxyState();
        (themeEvidence.osThemeSwitch as Record<string, unknown>) = {
          journeyBefore,
          journeyAfter,
          galaxyBefore,
          galaxyAfter
        };
      },
      allErrors
    );

    await withPage(
      browser,
      baseUrl,
      storageState,
      cookieDomain,
      {
        viewport: DESKTOP,
        viewportName: "desktop",
        locale: "en",
        scenario: "theme-switch",
        theme: "light",
        colorScheme: "light"
      },
      async ({ page }) => {
        await openRoute(page, `${baseUrl}/settings/general`, {
          waitFor: "selectors",
          selectors: ['[data-testid="appearance-settings"]'],
          delayMs: 500
        });
        const navigationBefore = await page.evaluate(
          () => performance.getEntriesByType("navigation").length
        );
        const measure = async (target: Theme) => {
          const start = Date.now();
          await page.locator(`[data-testid="appearance-option-${target}"]`).check();
          await page.waitForFunction(
            (value) => document.documentElement.getAttribute("data-theme") === value,
            target,
            { timeout: 5_000 }
          );
          const elapsedMs = Date.now() - start;
          const state = await page.evaluate(() => ({
            theme: document.documentElement.getAttribute("data-theme"),
            preference: document.documentElement.getAttribute("data-theme-preference"),
            navigationEntries: performance.getEntriesByType("navigation").length,
            cookie: document.cookie
              .split(";")
              .map((part) => part.trim())
              .find((part) => part.startsWith("RF_THEME=")) ?? null,
            currentText:
              document.querySelector('[data-testid="appearance-current"]')?.textContent?.trim() ?? ""
          }));
          return { target, elapsedMs, ...state, reloaded: state.navigationEntries !== navigationBefore };
        };
        const lightToDark = await measure("dark");
        const darkToLight = await measure("light");
        // Reload persistence check.
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.locator('[data-testid="appearance-settings"]').waitFor({ state: "visible", timeout: 30_000 });
        await page.waitForTimeout(400);
        const afterReload = await page.evaluate(() => ({
          theme: document.documentElement.getAttribute("data-theme"),
          preference: document.documentElement.getAttribute("data-theme-preference"),
          cookie: document.cookie
            .split(";")
            .map((part) => part.trim())
            .find((part) => part.startsWith("RF_THEME=")) ?? null
        }));
        // Restore System preference for the disposable demo account.
        await page.locator('[data-testid="appearance-option-system"]').check();
        await page.waitForTimeout(300);
        (themeEvidence.themeSwitch as Record<string, unknown>) = {
          lightToDark,
          darkToLight,
          afterReload
        };
      },
      allErrors
    );

    // ---------------------------------------------------------------------
    // Cross-surface context preservation: Journey → Galaxy → return.
    // ---------------------------------------------------------------------
    await withPage(
      browser,
      baseUrl,
      storageState,
      cookieDomain,
      {
        viewport: DESKTOP,
        viewportName: "desktop",
        locale: "en",
        scenario: "context-return",
        theme: "light",
        colorScheme: "light"
      },
      async ({ page }) => {
        await openRoute(page, `${baseUrl}${journeyFocusedUrl}`, { waitFor: "journey", delayMs: 1300 });
        const portalEnter = page.locator('[data-testid="journey-galaxy-portal"] [data-testid="portal-enter"]').first();
        await portalEnter.waitFor({ state: "visible", timeout: 30_000 });
        await portalEnter.click();
        await page.waitForURL((url) => url.pathname.endsWith("/galaxy"), { timeout: 30_000 });
        await waitForGalaxy(page);
        const galaxyUrlAfterEnter = page.url();
        await page.locator('[data-testid="galaxy-return"]').click();
        await page.waitForURL((url) => url.pathname.endsWith("/journey"), { timeout: 30_000 });
        await waitForJourney(page);
        await page.waitForTimeout(1200);
        const returnUrl = page.url();
        const selectedLabel = await page
          .locator('[data-testid="journey-selected-label"]')
          .first()
          .textContent()
          .catch(() => null);
        await capture(
          page,
          outputDir,
          "journey-return-from-galaxy-desktop-en-light.png",
          {
            surface: "journey",
            state: "return-from-galaxy",
            dimensions: ["journey", "context-return", "desktop", "ltr-en", "theme-light"],
            viewportName: "desktop",
            viewport: DESKTOP,
            locale: "en",
            theme: "light",
            description:
              "Research Journey restored with the selected shared paper after entering Galaxy and returning."
          },
          records
        );
        contextReturnEvidence.journeyToGalaxy = {
          enteredUrl: galaxyUrlAfterEnter,
          returnUrl,
          selectedLabel: selectedLabel?.trim() ?? null,
          preservedJourneyId: returnUrl.includes(`journeyId=${encodeURIComponent(fixture.primaryJourneyId)}`),
          preservedLayout: returnUrl.includes("layout=shared"),
          preservedEntity:
            returnUrl.includes("entityType=PAPER") &&
            returnUrl.includes(`entityId=${encodeURIComponent(fixture.sharedPaperId)}`)
        };
      },
      allErrors
    );

    // ---------------------------------------------------------------------
    // Keyboard/accessibility interactions: auth focus order, reduced motion,
    // forced colors.
    // ---------------------------------------------------------------------
    await withPage(
      browser,
      baseUrl,
      storageState,
      cookieDomain,
      {
        viewport: DESKTOP,
        viewportName: "desktop",
        locale: "en",
        scenario: "keyboard-auth",
        theme: "light",
        colorScheme: "light",
        authenticated: false
      },
      async ({ page }) => {
        await openRoute(page, `${baseUrl}/login`, {
          waitFor: "selectors",
          selectors: ['[data-testid="auth-experience"]'],
          delayMs: 1500
        });
        await page.keyboard.press("Tab");
        const first = await page.evaluate(() => {
          const active = document.activeElement as HTMLElement | null;
          const style = active ? getComputedStyle(active) : null;
          return {
            tag: active?.tagName ?? null,
            text: active?.textContent?.trim().slice(0, 80) ?? null,
            outlineStyle: style?.outlineStyle ?? null,
            outlineWidth: style?.outlineWidth ?? null
          };
        });
        await page.keyboard.press("Tab");
        const second = await page.evaluate(() => {
          const active = document.activeElement as HTMLElement | null;
          return {
            tag: active?.tagName ?? null,
            label: active?.getAttribute("aria-label") ?? active?.textContent?.trim().slice(0, 80) ?? null
          };
        });
        keyboardChecks.authTabOrder = { first, second };
      },
      allErrors
    );

    await withPage(
      browser,
      baseUrl,
      storageState,
      cookieDomain,
      {
        viewport: DESKTOP,
        viewportName: "desktop",
        locale: "en",
        scenario: "reduced-motion",
        theme: "light",
        colorScheme: "light",
        reducedMotion: "reduce",
        authenticated: false
      },
      async ({ page }) => {
        await openRoute(page, `${baseUrl}/login`, {
          waitFor: "selectors",
          selectors: ['[data-testid="auth-experience"]'],
          delayMs: 800
        });
        await capture(
          page,
          outputDir,
          "auth-signin-reduced-motion-desktop-en-light.png",
          {
            surface: "auth",
            state: "reduced-motion",
            dimensions: ["auth", "reduced-motion", "desktop", "ltr-en", "theme-light"],
            viewportName: "desktop",
            viewport: DESKTOP,
            locale: "en",
            theme: "light",
            description: "Authentication sign-in under prefers-reduced-motion: reduce.",
            notes: "Reduced motion context option enabled by this harness."
          },
          records
        );
      },
      allErrors
    );

    await withPage(
      browser,
      baseUrl,
      storageState,
      cookieDomain,
      {
        viewport: DESKTOP,
        viewportName: "desktop",
        locale: "en",
        scenario: "reduced-motion-immersive",
        theme: "light",
        colorScheme: "light",
        reducedMotion: "reduce"
      },
      async ({ page }) => {
        await openRoute(page, `${baseUrl}${galaxyUrl}`, { waitFor: "galaxy" });
        await capture(
          page,
          outputDir,
          "galaxy-reduced-motion-desktop-en-light.png",
          {
            surface: "galaxy",
            state: "reduced-motion",
            dimensions: ["galaxy", "reduced-motion", "desktop", "ltr-en", "theme-light"],
            viewportName: "desktop",
            viewport: DESKTOP,
            locale: "en",
            theme: "light",
            description: "Literature Discovery Galaxy under prefers-reduced-motion: reduce.",
            notes: "Reduced motion context option enabled by this harness."
          },
          records
        );
        await openRoute(page, `${baseUrl}${journeyUrl}`, { waitFor: "journey" });
        await capture(
          page,
          outputDir,
          "journey-reduced-motion-desktop-en-light.png",
          {
            surface: "journey",
            state: "reduced-motion",
            dimensions: ["journey", "reduced-motion", "desktop", "ltr-en", "theme-light"],
            viewportName: "desktop",
            viewport: DESKTOP,
            locale: "en",
            theme: "light",
            description: "Research Journey under prefers-reduced-motion: reduce landing on the establishing overview.",
            notes: "Reduced motion context option enabled by this harness."
          },
          records
        );
        const metrics = await readJourneyMetrics(page);
        reducedMotionEvidence.journey = metrics;
      },
      allErrors
    );

    await withPage(
      browser,
      baseUrl,
      storageState,
      cookieDomain,
      {
        viewport: DESKTOP,
        viewportName: "desktop",
        locale: "en",
        scenario: "forced-colors",
        theme: "light",
        colorScheme: "light",
        forcedColors: "active"
      },
      async ({ page }) => {
        await openRoute(page, `${baseUrl}/today`, { delayMs: 700 });
        const info = await page.evaluate(() => ({
          forcedColors: window.matchMedia("(forced-colors: active)").matches,
          overflow: document.documentElement.scrollWidth > window.innerWidth
        }));
        forcedColorsEvidence.today = info;
        await capture(
          page,
          outputDir,
          "workstation-forced-colors-desktop-en-light.png",
          {
            surface: "workstation",
            state: "forced-colors",
            dimensions: ["workstation", "forced-colors", "desktop", "ltr-en"],
            viewportName: "desktop",
            viewport: DESKTOP,
            locale: "en",
            theme: "light",
            description: "Today overview under forced-colors: active emulation.",
            notes: "Chromium forced-colors media emulation enabled by this harness."
          },
          records
        );
      },
      allErrors
    );

    // ---------------------------------------------------------------------
    // Accessibility: axe-core scans across representative states and themes.
    // ---------------------------------------------------------------------
    const axeCases: Array<{
      key: string;
      url: string;
      theme: Theme;
      locale?: LocaleCode;
      viewportName?: ViewportName;
      viewport?: Viewport;
      authenticated?: boolean;
      disableWebGL?: boolean;
      prepare?: (page: Page) => Promise<void>;
      allowErrors?: boolean;
    }> = [];
    for (const theme of ["light", "dark"] as const) {
      axeCases.push(
        {
          key: `auth-signin-${theme}`,
          url: `${baseUrl}/login`,
          theme,
          authenticated: false,
          prepare: async (page) => {
            await page.locator('[data-testid="auth-experience"]').waitFor({ state: "visible", timeout: 30_000 });
            await page.waitForTimeout(1700);
          }
        },
        {
          key: `workstation-${theme}`,
          url: `${baseUrl}/today`,
          theme,
          prepare: async (page) => {
            await page.locator("h1").first().waitFor({ state: "visible", timeout: 30_000 });
            await page.waitForTimeout(500);
          }
        },
        {
          key: `library-${theme}`,
          url: `${baseUrl}/library`,
          theme,
          prepare: async (page) => {
            await page.locator("h1").first().waitFor({ state: "visible", timeout: 30_000 });
            await page.waitForTimeout(500);
          }
        },
        {
          key: `paper-${theme}`,
          url: `${baseUrl}/papers/${fixture.focalPaperId}`,
          theme,
          allowErrors: true,
          prepare: async (page) => {
            await page.locator("h1").first().waitFor({ state: "visible", timeout: 30_000 });
            await page.waitForTimeout(800);
          }
        },
        {
          key: `tasks-${theme}`,
          url: `${baseUrl}/w/${ws}/work/tasks`,
          theme,
          prepare: async (page) => {
            await page.locator('[data-testid="research-task-panel"]').first().waitFor({ state: "visible", timeout: 30_000 });
            await page.waitForTimeout(500);
          }
        },
        {
          key: `reports-${theme}`,
          url: `${baseUrl}/reports?workspaceId=${ws}`,
          theme,
          prepare: async (page) => {
            await page.locator("h1").first().waitFor({ state: "visible", timeout: 30_000 });
            await page.waitForTimeout(500);
          }
        },
        {
          key: `websites-${theme}`,
          url: `${baseUrl}/w/${ws}/websites`,
          theme,
          prepare: async (page) => {
            await page.locator("h1").first().waitFor({ state: "visible", timeout: 30_000 });
            await page.waitForTimeout(500);
          }
        },
        {
          key: `settings-${theme}`,
          url: `${baseUrl}/settings/general`,
          theme,
          prepare: async (page) => {
            await page.locator('[data-testid="appearance-settings"]').waitFor({ state: "visible", timeout: 30_000 });
            await page.waitForTimeout(400);
          }
        },
        {
          key: `admin-${theme}`,
          url: `${baseUrl}/admin`,
          theme,
          prepare: async (page) => {
            await page.locator('[data-testid="admin-overview"]').waitFor({ state: "visible", timeout: 30_000 });
            await page.waitForTimeout(400);
          }
        },
        {
          key: `galaxy-${theme}`,
          url: `${baseUrl}${galaxyUrl}`,
          theme,
          prepare: async (page) => waitForGalaxy(page)
        },
        {
          key: `journey-${theme}`,
          url: `${baseUrl}${journeyUrl}`,
          theme,
          prepare: async (page) => waitForJourney(page)
        },
        {
          key: `journey-fallback-${theme}`,
          url: `${baseUrl}${journeyUrl}`,
          theme,
          disableWebGL: true,
          allowErrors: true,
          prepare: async (page) => {
            await page.locator('[data-testid="journey-experience"]').first().waitFor({ state: "visible", timeout: 30_000 });
            await page.locator('[data-testid="journey-fallback"]').waitFor({ state: "visible", timeout: 30_000 });
            await page.waitForTimeout(500);
          }
        }
      );
    }
    axeCases.push(
      {
        key: "mobile-workstation-light",
        url: `${baseUrl}/today`,
        theme: "light",
        viewportName: "mobile",
        viewport: MOBILE,
        prepare: async (page) => {
          await page.locator("h1").first().waitFor({ state: "visible", timeout: 30_000 });
          await page.waitForTimeout(500);
        }
      },
      {
        key: "fa-workstation-light",
        url: `${baseUrl}/today`,
        theme: "light",
        locale: "fa",
        prepare: async (page) => {
          await page.locator('html[dir="rtl"]').waitFor({ state: "attached", timeout: 30_000 });
          await page.locator("h1").first().waitFor({ state: "visible", timeout: 30_000 });
          await page.waitForTimeout(500);
        }
      },
      {
        key: "ar-journey-light",
        url: `${baseUrl}${journeyUrl}`,
        theme: "light",
        locale: "ar",
        prepare: async (page) => {
          await page.locator('html[dir="rtl"]').waitFor({ state: "attached", timeout: 30_000 });
          await waitForJourney(page);
        }
      }
    );

    for (const testCase of axeCases) {
      const theme = testCase.theme;
      const locale = testCase.locale ?? "en";
      const viewport = testCase.viewport ?? DESKTOP;
      const viewportName = testCase.viewportName ?? "desktop";
      await withPage(
        browser,
        baseUrl,
        storageState,
        cookieDomain,
        {
          viewport,
          viewportName,
          locale,
          scenario: `axe-${testCase.key}`,
          theme,
          colorScheme: theme,
          ...(testCase.authenticated === false ? { authenticated: false } : {}),
          ...(testCase.disableWebGL ? { initScript: DISABLE_WEBGL_SCRIPT } : {}),
          ...(testCase.allowErrors ? { allowErrors: true } : {})
        },
        async ({ page }) => {
          await page.goto(testCase.url, { waitUntil: "domcontentloaded", timeout: 45_000 });
          if (testCase.prepare) {
            await testCase.prepare(page);
          } else {
            await page.locator("h1").first().waitFor({ state: "visible", timeout: 30_000 });
          }
          const result = await runAxe(page, `M2-4 ${testCase.key}`, axeSource);
          axeResults.push(result);
        },
        allErrors
      );
    }

    // ---------------------------------------------------------------------
    // Assertions and evidence output.
    // ---------------------------------------------------------------------
    const unexpectedErrors = allErrors.filter((entry) => !entry.expected);
    if (unexpectedErrors.length > 0) {
      console.log(`Unexpected console/page errors: ${unexpectedErrors.length}`);
      for (const entry of unexpectedErrors) {
        console.log(`  [${entry.scenario}] ${entry.message}`);
      }
    }

    const overflowing = records.filter(
      (record) => record.overflow.scrollWidth > record.overflow.innerWidth + 1
    );
    if (overflowing.length > 0) {
      console.log(`Horizontal overflow detected in ${overflowing.length} capture(s):`);
      for (const record of overflowing) {
        console.log(
          `  ${record.file}: scrollWidth=${record.overflow.scrollWidth} innerWidth=${record.overflow.innerWidth}`
        );
      }
    }

    for (const record of records) {
      if (record.theme === "light" || record.theme === "dark") {
        if (record.resolvedTheme !== record.theme) {
          fail(
            `Capture ${record.file} expected data-theme="${record.theme}" but resolved "${record.resolvedTheme}".`
          );
        }
      }
    }
    for (const [key, value] of Object.entries(localeChecks)) {
      const check = value as {
        lang?: string;
        dir?: string;
        expectedDir?: string;
        expectedLang?: string;
        containsLocalizedLabel?: boolean;
      };
      const locale = key.split("-")[0] ?? "";
      if (check.lang !== locale) {
        fail(`Locale check ${key} resolved html lang="${check.lang}" instead of "${locale}".`);
      }
      if (check.dir !== check.expectedDir) {
        fail(
          `Locale check ${key} resolved dir="${check.dir}" instead of "${check.expectedDir}".`
        );
      }
      if (!check.containsLocalizedLabel) {
        fail(`Locale check ${key} did not render the localized navigation label.`);
      }
    }
    const osSwitch = themeEvidence.osThemeSwitch as
      | {
          journeyBefore?: { cameraDistance?: string | null; selectedLabelOpacity?: string | null };
          journeyAfter?: {
            theme?: string | null;
            cameraDistance?: string | null;
            selectedLabelOpacity?: string | null;
          };
          galaxyBefore?: { paperId?: string | null; inspectorTitle?: string };
          galaxyAfter?: { theme?: string | null; paperId?: string | null; inspectorTitle?: string };
        }
      | undefined;
    if (
      osSwitch?.journeyAfter?.theme !== "dark" ||
      osSwitch.journeyAfter.selectedLabelOpacity === "0" ||
      osSwitch.journeyBefore?.cameraDistance !== osSwitch.journeyAfter?.cameraDistance
    ) {
      fail("System OS theme change did not preserve Journey selection/camera state.");
    }
    if (
      osSwitch?.galaxyAfter?.theme !== "light" ||
      osSwitch.galaxyBefore?.paperId !== osSwitch.galaxyAfter?.paperId ||
      osSwitch.galaxyBefore?.inspectorTitle !== osSwitch.galaxyAfter?.inspectorTitle
    ) {
      fail("System OS theme change did not preserve Galaxy selected paper/inspector state.");
    }
    const switchEvidence = themeEvidence.themeSwitch as
      | {
          lightToDark?: { reloaded?: boolean; theme?: string | null };
          darkToLight?: { reloaded?: boolean; theme?: string | null };
          afterReload?: { theme?: string | null; preference?: string | null };
        }
      | undefined;
    if (!switchEvidence) {
      fail("Theme switching/persistence assertions failed (missing evidence).");
    }
    if (
      switchEvidence.lightToDark?.reloaded ||
      switchEvidence.darkToLight?.reloaded ||
      switchEvidence.lightToDark?.theme !== "dark" ||
      switchEvidence.darkToLight?.theme !== "light" ||
      switchEvidence.afterReload?.theme !== "light"
    ) {
      fail("Theme switching/persistence assertions failed.");
    }
    const returnEvidence = contextReturnEvidence.journeyToGalaxy as
      | {
          preservedJourneyId?: boolean;
          preservedLayout?: boolean;
          preservedEntity?: boolean;
        }
      | undefined;
    if (
      !returnEvidence?.preservedJourneyId ||
      !returnEvidence.preservedLayout ||
      !returnEvidence.preservedEntity
    ) {
      fail("Journey → Galaxy → return did not preserve journey/layout/entity context.");
    }
    const axeViolations = axeResults.flatMap((result) =>
      result.violations.map((violation) => ({ label: result.label, ...violation }))
    );
    if (axeViolations.length > 0) {
      console.log(`Axe reported ${axeViolations.length} violation type(s).`);
    }

    const coverageMatrix = {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      commit: currentCommit(),
      walkthroughSteps: [
        {
          step: "1. Authenticate",
          status: "covered",
          evidence: [
            "auth-signin-desktop-en-light/dark.png",
            "auth-signup-desktop-en-light/dark.png",
            "auth-signin-desktop-fa-light/dark.png",
            "auth-signin-mobile-en-light/dark.png",
            "auth-forgot-password-desktop-en-light/dark.png",
            "keyboard-auth tab order evidence",
            "axe auth-signin light/dark"
          ]
        },
        {
          step: "2. Enter a workspace",
          status: "covered",
          evidence: [
            "workspaces-switcher-desktop-en-light/dark.png",
            "workstation overview captures",
            "workspace switcher menu item evidence"
          ]
        },
        {
          step: "3. Navigate to research work",
          status: "covered",
          evidence: [
            "workstation-overview-desktop-en-light/dark.png",
            "command dialog + keyboard evidence",
            "projects/tasks/activity/reports/library/search/websites captures"
          ]
        },
        {
          step: "4. Open projects and tasks",
          status: "covered",
          evidence: [
            "projects-list-desktop-en-light/dark.png",
            "project-detail-desktop-en-light/dark.png",
            "tasks-workspace-desktop-en-light/dark.png",
            "tasks-selected-desktop-en-light/dark.png"
          ]
        },
        {
          step: "5. Explore research resources",
          status: "covered",
          evidence: [
            "library-catalogue-desktop-en-light/dark.png",
            "library-resource-desktop-en-light/dark.png",
            "search-desktop-en-light/dark.png",
            "websites-library/website-browser captures",
            "topics/topics-graph/conferences/researchers/contributions captures"
          ]
        },
        {
          step: "6. Open Galaxy",
          status: "covered",
          evidence: [
            "galaxy-overview-desktop-en-light/dark.png",
            "galaxy-fallback-2d-desktop-en-light/dark.png",
            "galaxy-empty-desktop-en-light/dark.png",
            "galaxy mobile/tablet/RTL captures",
            "axe galaxy light/dark"
          ]
        },
        {
          step: "7. Navigate the Research Journey",
          status: "covered",
          evidence: [
            "journey-overview-desktop-en-light/dark.png",
            "journey-focused-selected-desktop-en-light/dark.png",
            "journey-graph-desktop-en-light/dark.png",
            "journey-fallback/empty/error captures",
            "reduced-motion/forced-colors captures"
          ]
        },
        {
          step: "8. Inspect shared resources and researcher paths",
          status: "covered",
          evidence: [
            "journey-focused-selected-desktop-en-light/dark.png (shared canonical paper across two researcher paths)",
            "journey-return-from-galaxy-desktop-en-light.png",
            "seeded fixture: 2 Journeys, 4 primary paths, shared canonical resources"
          ]
        },
        {
          step: "9. Open a document",
          status: "covered_with_limitation",
          evidence: [
            "paper-workspace-desktop-en-light/dark.png (metadata/preview surface; local fixture has no stored PDF)"
          ],
          limitation:
            "Local validation host has no MinIO/S3; stored PDF rendering is covered by canonical Playwright PDF specs and CI rather than a stored-PDF capture here."
        },
        {
          step: "10. Interact with Agent capabilities",
          status: "covered_with_limitation",
          evidence: [
            "agent-disabled-desktop-en-light/dark.png (disabled-by-default production posture)",
            "seeded historical conversation/run in disposable fixture"
          ],
          limitation:
            "Live Hermes runtime/OCI sandbox was not exercised locally in M2-4; M1 host-native OCI acceptance evidence and opt-in runtime tests remain the runtime source of truth."
        },
        {
          step: "11. Review reports and deliverables",
          status: "covered",
          evidence: [
            "reports-deliverables-desktop-en-light/dark.png",
            "activity-reports-desktop-en-light/dark.png",
            "journey focused shared report/paper details"
          ]
        },
        {
          step: "12. Review time tracking",
          status: "covered",
          evidence: [
            "activity-journal-desktop-en-light/dark.png",
            "activity-reports-desktop-en-light/dark.png"
          ]
        },
        {
          step: "13. Change preferences",
          status: "covered",
          evidence: [
            "settings-general-desktop-en-light/dark.png",
            "settings-members/providers captures",
            "theme-switch latency/persistence evidence"
          ]
        },
        {
          step: "14. Switch themes",
          status: "covered",
          evidence: [
            "Light/Dark paired captures for every core surface",
            "System OS light/dark captures",
            "OS-change state preservation evidence",
            "theme-comparison.json"
          ]
        },
        {
          step: "15. Verify navigation and persistence after reload",
          status: "covered",
          evidence: [
            "Journey → Galaxy → return context evidence",
            "theme cookie reload persistence evidence",
            "locale cookie captures across six locales",
            "existing Playwright navigation/persistence suites"
          ]
        }
      ],
      locales: LOCALES,
      themes: ["light", "dark", "system"],
      viewports: {
        desktop: DESKTOP,
        tablet: TABLET,
        mobile: MOBILE
      },
      knownCoverageLimits: [
        "Local validation host has no MinIO/S3 or Docker; stored PDF rendering and container/Compose behavior are verified by canonical Playwright specs and required CI.",
        "Agent runtime is disabled by default in this production build; live Hermes OCI execution is not part of M2-4 local capture.",
        "Loaded PDF source pages are intentionally not re-themed; the Paper workspace capture shows metadata/preview chrome.",
        "No manual screen-reader, physical touch-device, Firefox or WebKit session was performed; automated axe/keyboard/reduced-motion/forced-colors emulation and Chromium captures are recorded.",
        "Visual captures cover all six locales on Today; RTL Persian/Arabic additionally cover Library/Journey/Galaxy; other locales on those immersive surfaces rely on catalog parity and layout direction tests.",
        "Software WebGL (SwiftShader) only; no hardware-GPU performance claim."
      ]
    };

    const responsiveResults = {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      viewports: {
        desktop: { ...DESKTOP, deviceScaleFactor: 1 },
        tablet: { ...TABLET, deviceScaleFactor: 1 },
        mobile: { ...MOBILE, deviceScaleFactor: 1 }
      },
      captures: records.map((record) => ({
        file: record.file,
        surface: record.surface,
        state: record.state,
        viewportName: record.viewportName,
        viewport: record.viewport,
        locale: record.locale,
        theme: record.theme ?? null,
        dir: record.dir,
        overflow: record.overflow,
        overflowed: record.overflow.scrollWidth > record.overflow.innerWidth + 1
      })),
      overflowCount: overflowing.length,
      localeChecks,
      forcedColors: forcedColorsEvidence,
      reducedMotion: reducedMotionEvidence
    };

    const manifest = {
      schemaVersion: 1,
      milestone: "M2-4",
      purpose:
        process.env.M2_VISUAL_QA_PURPOSE ??
        "Final integrated product walkthrough and visual QA candidate evidence",
      commit: currentCommit(),
      capturedAt: new Date().toISOString(),
      baseUrl,
      outputDir: path.relative(REPO_ROOT, outputDir) || ".",
      chromium: {
        version: browser.version(),
        executablePath: chromiumPath ?? "playwright-default",
        webglRenderer: rendererInfo,
        headless: true
      },
      viewports: { desktop: DESKTOP, tablet: TABLET, mobile: MOBILE, deviceScaleFactor: 1 },
      fixture: {
        workspace: "Aurora Research Collective (disposable M2-4 walkthrough fixture)",
        emptyWorkspace: "M2-4 Empty Workspace (disposable)",
        passwordPolicy: "synthetic fixture password; disposable database dropped after capture",
        counts: {
          papers: fixture.papers.length,
          journeys: 2,
          primaryPaths: 4,
          researchers: 2,
          websites: 1,
          projects: 3,
          tasks: 12,
          reports: 4
        }
      },
      totals: {
        captures: records.length,
        themes: {
          light: records.filter((record) => record.theme === "light").length,
          dark: records.filter((record) => record.theme === "dark").length,
          system: records.filter((record) => record.theme === "system").length
        },
        axes: axeResults.length,
        axeViolations: axeViolations.length,
        horizontalOverflowCaptures: overflowing.length,
        unexpectedConsoleErrors: unexpectedErrors.length,
        expectedInjectedConsoleErrors: allErrors.length - unexpectedErrors.length
      },
      captures: records,
      consoleErrors: allErrors,
      axeResults,
      accessibility: {
        axeViolations: axeViolations,
        checks: axeResults.length,
        manualChecksNotPerformed: [
          "manual screen-reader session (NVDA/VoiceOver)",
          "physical touch-device testing",
          "Firefox/WebKit browser sessions"
        ]
      },
      keyboardChecks,
      themeEvidence,
      performance: performanceEvidence,
      journeyEvidence,
      contextReturn: contextReturnEvidence,
      localeChecks,
      reducedMotion: reducedMotionEvidence,
      forcedColors: forcedColorsEvidence,
      coverageMatrix,
      responsiveResults
    };

    await writeFile(
      path.join(outputDir, "manifest.json"),
      `${JSON.stringify(manifest, null, 2)}\n`,
      "utf8"
    );
    await writeFile(
      path.join(outputDir, "coverage-matrix.json"),
      `${JSON.stringify(coverageMatrix, null, 2)}\n`,
      "utf8"
    );
    await writeFile(
      path.join(outputDir, "responsive-results.json"),
      `${JSON.stringify(responsiveResults, null, 2)}\n`,
      "utf8"
    );
    await writeFile(
      path.join(outputDir, "accessibility-results.json"),
      `${JSON.stringify(
        {
          schemaVersion: 1,
          generatedAt: manifest.capturedAt,
          axes: axeResults.length,
          violations: axeViolations,
          results: axeResults,
          keyboardChecks,
          reducedMotion: reducedMotionEvidence,
          forcedColors: forcedColorsEvidence,
          note:
            "Automated axe-core WCAG 2 A/AA + 2.1/2.2 AA scans in Chromium; manual screen-reader/touch/Firefox/WebKit sessions were not performed."
        },
        null,
        2
      )}\n`,
      "utf8"
    );

    console.log(
      `wrote ${path.join(path.relative(REPO_ROOT, outputDir), "manifest.json")}; ` +
        `${records.length} captures; ${axeResults.length} axe scans; ` +
        `${axeViolations.length} violation types; ${overflowing.length} overflowing; ` +
        `${unexpectedErrors.length} unexpected / ${allErrors.length - unexpectedErrors.length} expected console errors`
    );
    if (overlapping(axeViolations.length, overflowing.length, unexpectedErrors.length)) {
      process.exitCode = 2;
    }
  } finally {
    await browser?.close().catch(() => undefined);
    await db.$disconnect().catch(() => undefined);
  }
}

function overlapping(axe: number, overflow: number, unexpected: number): boolean {
  return axe > 0 || overflow > 0 || unexpected > 0;
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
