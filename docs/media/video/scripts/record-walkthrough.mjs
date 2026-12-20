/**
 * Records the official ResearchFlow product walkthrough from a real,
 * production-built application running against an isolated, fictional demo
 * Workspace. This script records browser-only footage; narration, original
 * music and subtitles are added by build-audio.mjs / ffmpeg.
 *
 * Reproduce (from repository root):
 *   RF_BASE_URL=http://127.0.0.1:3100 \
 *   RF_OUTPUT_DIR=/tmp/opencode/rf-walkthrough-2026-12 \
 *   node docs/media/video/scripts/record-walkthrough.mjs
 *
 * The recording target must be a production Next.js build of the release code
 * with a dedicated demonstration workspace. No mockup or synthetic UI is used.
 */
import { createRequire } from "node:module";
import path from "node:path";
import { mkdir, writeFile, copyFile } from "node:fs/promises";

const require = createRequire(new URL("../../../../apps/web/package.json", import.meta.url));
const { chromium } = require("@playwright/test");

const BASE_URL = (process.env.RF_BASE_URL ?? "http://127.0.0.1:3100").replace(/\/$/, "");
const OUTPUT_DIR = process.env.RF_OUTPUT_DIR ?? "/tmp/opencode/rf-walkthrough-2026-12";
const CHROMIUM_PATH = process.env.RF_CHROMIUM_PATH ?? "/opt/google/chrome/chrome";
const EMAIL = process.env.RF_DEMO_EMAIL ?? "ava@aurora.example";
const PASSWORD = process.env.RF_DEMO_PASSWORD ?? "researchflow-demo";
const FOCAL_PAPER_ID = process.env.RF_FOCAL_PAPER_ID ?? "cmxwebc47000si04yvttvthhb";
const NEIGHBOR_PAPER_ID = process.env.RF_NEIGHBOR_PAPER_ID ?? "cmxwebc4z000zi04y03nqctxf";

const OVERLAY = `(() => {
  window.__rfTitle = (heading, subtitle, footer) => {
    let o = document.getElementById('rf-title');
    if (!o) {
      o = document.createElement('div');
      o.id = 'rf-title';
      Object.assign(o.style, {
        position: 'fixed', inset: '0', zIndex: '2147483646', pointerEvents: 'none',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'radial-gradient(ellipse 70% 60% at 50% 42%, #12304a 0%, #081626 46%, #040a14 100%)',
        color: '#f6fbff', fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
        transition: 'opacity 520ms ease'
      });
      const frame = document.createElement('div');
      Object.assign(frame.style, {
        position: 'absolute', inset: '64px', border: '1px solid rgba(45,212,191,0.16)',
        borderRadius: '10px', pointerEvents: 'none'
      });
      const inner = document.createElement('div');
      Object.assign(inner.style, {
        position: 'absolute', inset: '86px', border: '1px solid rgba(198,164,110,0.13)',
        borderRadius: '50%', pointerEvents: 'none'
      });
      const card = document.createElement('div');
      card.id = 'rf-title-card';
      Object.assign(card.style, { textAlign: 'center', padding: '48px 80px', position: 'relative' });
      const accent = document.createElement('div');
      Object.assign(accent.style, {
        width: '112px', height: '3px', margin: '0 auto 36px', borderRadius: '999px',
        background: 'linear-gradient(90deg, #2dd4bf, #6ea8d8 52%, #d6b878)'
      });
      const h = document.createElement('div');
      h.id = 'rf-title-heading';
      Object.assign(h.style, { fontSize: '86px', fontWeight: '650', letterSpacing: '0.035em', lineHeight: '1.06' });
      const s = document.createElement('div');
      s.id = 'rf-title-subtitle';
      Object.assign(s.style, { marginTop: '24px', fontSize: '32px', lineHeight: '1.45', color: '#c5d8e8', fontWeight: '400' });
      const f = document.createElement('div');
      f.id = 'rf-title-footer';
      Object.assign(f.style, { marginTop: '52px', fontSize: '20px', letterSpacing: '0.12em', color: '#8fb6c6', textTransform: 'uppercase' });
      card.append(accent, h, s, f);
      o.append(frame, inner, card);
      document.body.appendChild(o);
    }
    o.style.opacity = '1';
    o.querySelector('#rf-title-heading').textContent = heading;
    o.querySelector('#rf-title-subtitle').textContent = subtitle;
    o.querySelector('#rf-title-footer').textContent = footer || '';
  };
  window.__rfClearTitle = () => {
    const o = document.getElementById('rf-title');
    if (o) { o.style.opacity = '0'; setTimeout(() => o.remove(), 620); }
  };
})();`;

async function main() {
  await mkdir(OUTPUT_DIR, { recursive: true });
  const browser = await chromium.launch({
    headless: true,
    executablePath: CHROMIUM_PATH,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"]
  });
  const context = await browser.newContext({
    viewport: { width: 2560, height: 1440 },
    deviceScaleFactor: 1,
    locale: "en-US",
    colorScheme: "dark",
    recordVideo: { dir: OUTPUT_DIR, size: { width: 2560, height: 1440 } }
  });
  await context.addCookies([{ name: "NEXT_LOCALE", value: "en", domain: new URL(BASE_URL).hostname, path: "/" }]);
  const page = await context.newPage();
  const video = page.video();
  if (!video) throw new Error("Playwright recording is unavailable");
  await page.addInitScript(OVERLAY);

  const cues = [];
  const scenes = [];
  const started = Date.now();
  const now = () => (Date.now() - started) / 1000;
  const cue = (id, text) => cues.push({ id, text, start: Number(now().toFixed(3)) });
  const scene = (id) => scenes.push({ id, start: Number(now().toFixed(3)) });
  // Cinematic pacing: the film needs deliberate time on each real interaction.
  // RF_PACE scales every hold so the take lands in the 2:20-2:50 window.
  const pace = Number(process.env.RF_PACE ?? "1");
  const hold = (ms) => page.waitForTimeout(Math.round(ms * pace));
  const go = async (url, selector) => {
    await page.goto(`${BASE_URL}${url}`, { waitUntil: "domcontentloaded" });
    if (selector) await page.locator(selector).first().waitFor({ state: "visible", timeout: 30000 });
  };
  const title = (h, s, f) => page.evaluate(([a, b, c]) => window.__rfTitle(a, b, c), [h, s, f]);
  const clearTitle = () => page.evaluate(() => window.__rfClearTitle());
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 200)); });

  // Scene 1 — Opening: the research universe.
  scene("opening");
  await go("/login", '[data-testid="auth-experience"]');
  await title("ResearchFlow", "A Collaborative Research Workstation", "Open source · Self-hostable · v0.1.1");
  cue("opening-identity", "Research does not happen in a single document. It unfolds across papers, evidence, conversations, tasks and time.");
  await hold(6000);
  cue("opening-integrated", "ResearchFlow brings that work into one collaborative research workstation.");
  await hold(4500);
  await clearTitle();
  await hold(700);

  // Scene 2 — The research workstation (real authentication + Today).
  scene("workstation");
  cue("workstation-intro", "A shared workspace is the starting point. Every researcher enters the same connected environment, with their own role and their own view.");
  await page.locator('input[name="email"]').fill(EMAIL);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => url.pathname !== "/login", { timeout: 30000 });
  await page.waitForLoadState("networkidle").catch(() => undefined);
  const workspaceId = await page.evaluate(async () => {
    const r = await fetch("/api/workspaces", { headers: { accept: "application/json" } });
    const j = await r.json();
    return j.workspaces?.[0]?.id ?? null;
  });
  if (!workspaceId) throw new Error("No demonstration workspace resolved");
  await go("/today", "h1");
  await hold(1200);
  cue("workstation-today", "Today gives the team a daily briefing and immediate access to active research.");
  await page.mouse.move(1500, 560);
  await hold(1400);
  await page.mouse.move(1580, 940);
  await hold(2400);

  // Scene 3 — Library and document intelligence.
  scene("library");
  await go("/library", "h1");
  await hold(900);
  cue("library-catalog", "The Library holds canonical papers — one record per source, with topics, projects and reading state kept together.");
  await page.mouse.move(1400, 620);
  await page.mouse.wheel(0, 520);
  await hold(2600);
  const resource = page.locator('a[href^="/library/"]').first();
  if (await resource.count()) {
    await resource.click();
    await page.waitForLoadState("domcontentloaded").catch(() => undefined);
    await hold(1400);
    cue("library-intelligence", "A canonical paper page keeps metadata, reading state and a live Literature Galaxy portal together.");
    await page.mouse.move(1600, 700);
    await hold(2800);
    cue("library-linked", "Discovery, reading and evidence stay linked to the same source.");
    await hold(1600);
  }

  // Scene 4 — Literature Discovery Galaxy.
  scene("galaxy");
  await go(`/w/${workspaceId}/galaxy?paperId=${FOCAL_PAPER_ID}&origin=library`, '[data-testid="galaxy-stage"]');
  await hold(2200);
  cue("galaxy-atlas", "The Literature Discovery Galaxy maps scholarly relationships as classical folios in a celestial atlas — citations, shared authors and topics, each with explainable provenance.");
  await hold(4200);
  const zoomIn = page.getByTestId("galaxy-zoom-in").first();
  if (await zoomIn.count()) {
    await zoomIn.click();
    await hold(700);
    await zoomIn.click();
    cue("galaxy-navigate", "Zoom in, inspect a connection, and follow it across the collection.");
    await hold(2600);
  }
  const neighbor = page.locator(`[data-testid="galaxy-list-node-${NEIGHBOR_PAPER_ID}"]`).first();
  if (await neighbor.count()) {
    await neighbor.click();
    await hold(2600);
  }
  const returnButton = page.getByTestId("galaxy-return").first();
  if (await returnButton.count()) {
    cue("galaxy-return", "Return to origin, and the workstation remembers exactly where the exploration began.");
    await returnButton.click();
    await hold(2600);
  } else {
    await hold(2600);
  }

  // Scene 5 — Research Journey: the living Persian research carpet.
  scene("journey");
  await go(`/w/${workspaceId}/journey`, '[data-testid="journey-atlas"] canvas');
  await hold(3200);
  cue("journey-overview", "Research Journey gives the work spatial form: a living Persian carpet built from researcher-owned paths and shared canonical resources.");
  await hold(3600);
  cue("journey-paths", "Each path is one researcher's trajectory. Shared papers appear once, with coordinated, translucent colours showing who contributed what.");
  await page.mouse.move(1280, 760);
  await page.mouse.wheel(0, -560);
  const cameras = page.locator('[data-testid="camera-controls"] button');
  if (await cameras.count() > 1) await cameras.nth(1).click();
  await hold(3600);
  cue("journey-inspect", "Approach the carpet, inspect a node, and follow a path through the evidence.");
  const node = page.locator('button[data-node-key^="PAPER:"]').first();
  if (await node.count()) {
    await node.evaluate((el) => el.click());
    await hold(3400);
  }
  const pathFocus = page.locator("[data-path-id] button[aria-pressed]").first();
  if (await pathFocus.count()) {
    await pathFocus.click();
    await hold(3600);
  }
  cue("journey-return", "Step back to the overview, and the whole research process is visible at a glance.");
  if (await pathFocus.count()) await pathFocus.click();
  if (await cameras.count() > 2) await cameras.nth(2).click();
  await hold(4200);

  // Scene 6 — AI and research assistance (only the configured reality).
  scene("assistance");
  await go("/settings/providers", "h1");
  await hold(1800);
  cue("assistance-config", "AI assistance is deliberately configurable. Providers are connected explicitly, and the Agent runtime stays off by default in the supported self-hosted profile.");
  await hold(3600);
  await go(`/w/${workspaceId}/agent`, "h1");
  cue("assistance-honest", "No hidden model, no fabricated answer — the operator decides what research assistance is enabled.");
  await hold(3000);

  // Scene 7 — Research activity and collaboration.
  scene("activity");
  await go(`/w/${workspaceId}/activity`, "h1");
  await hold(1600);
  cue("activity-journal", "Activity and time tracking make ongoing research visible. Timers, confirmed entries and journals connect effort to tasks and projects.");
  await hold(3200);
  await go(`/w/${workspaceId}/work/tasks`, '[data-testid="research-task-panel"]');
  cue("activity-progress", "Researchers can see progress, ownership and deliverables without leaving the workstation.");
  const task = page.locator('[data-testid="research-task-table"] a').first();
  if (await task.count()) {
    await task.click();
    await hold(2600);
  }
  await hold(1600);

  // Scene 8 — Closing.
  scene("closing");
  await title("ResearchFlow", "A Collaborative Research Workstation", "github.com/mehdiFeghhi/ResearchFlow · Open source · Self-hostable");
  cue("closing", "ResearchFlow is open source and self-hostable. Discover, read, connect and advance research — on your own infrastructure.");
  await hold(6500);

  const rawPath = await video.path();
  const seconds = Number(now().toFixed(3));
  // The WebM is only finalised when the context closes. Copy afterwards or the
  // tail of the film (Activity and Closing) is silently truncated.
  await context.close();
  await browser.close();
  await copyFile(rawPath, path.join(OUTPUT_DIR, "walkthrough-raw.webm"));
  await writeFile(
    path.join(OUTPUT_DIR, "timeline.json"),
    `${JSON.stringify({ recordedAt: new Date().toISOString(), viewport: "2560x1440", wallSeconds: seconds, resolution: "2560x1440", scenes, cues, consoleErrors: errors }, null, 2)}\n`,
    "utf8"
  );
  console.log(`recorded ${seconds.toFixed(1)}s; ${cues.length} cues; ${errors.length} console errors`);
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
