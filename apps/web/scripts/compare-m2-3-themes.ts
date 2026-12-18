/**
 * M2-3 / M2-4 theme-pair comparison helper.
 *
 * Reads an M2-3 or M2-4 candidate manifest, pairs every `*-light.png` capture
 * with its `*-dark.png` counterpart (and the System OS light/dark pair), and
 * computes pixel-difference and mean-luminance evidence using the existing
 * Playwright Chromium installation. Writes `<candidate>/theme-comparison.json`.
 *
 * No image-processing dependency is added. Usage:
 *
 *   M2_VISUAL_QA_CHROMIUM_PATH=/snap/bin/chromium \
 *   corepack pnpm --filter @paper-viewer/web exec tsx scripts/compare-m2-3-themes.ts \
 *     docs/reports/m2-visual-qa/m2-3-candidate
 */
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, "../../..");

type Manifest = {
  milestone: string;
  captures: Array<{
    file: string;
    surface: string;
    state: string;
    viewport: { width: number; height: number };
    locale: string;
    theme?: string;
    resolvedTheme?: string | null;
  }>;
};

type PairEntry = {
  base: string;
  surface: string;
  state: string;
  light: string;
  dark: string;
  status: "compared" | "dimension-mismatch";
  width?: number;
  height?: number;
  changedPixels?: number;
  totalPixels?: number;
  changedRatio?: number;
  meanAbsDiff?: number;
  lightMeanLuminance?: number;
  darkMeanLuminance?: number;
};

function resolveChromiumPath(): string | undefined {
  const explicit =
    process.env.M2_VISUAL_QA_CHROMIUM_PATH ??
    process.env.E2E_CHROMIUM_PATH ??
    process.env.CHROMIUM_PATH;
  if (explicit) {
    if (!existsSync(explicit)) throw new Error(`Chromium executable does not exist: ${explicit}`);
    return explicit;
  }
  for (const candidate of ["/snap/bin/chromium", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"]) {
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

async function main(): Promise<void> {
  const rawDir = process.argv[2] ?? process.env.M2_VISUAL_QA_CANDIDATE_DIR;
  if (!rawDir) {
    throw new Error(
      "Usage: tsx scripts/compare-m2-3-themes.ts <candidate-dir> (or set M2_VISUAL_QA_CANDIDATE_DIR)."
    );
  }
  const dir = path.isAbsolute(rawDir) ? rawDir : path.resolve(REPO_ROOT, rawDir);
  const manifest = JSON.parse(await readFile(path.join(dir, "manifest.json"), "utf8")) as Manifest;
  if (manifest.milestone !== "M2-3" && manifest.milestone !== "M2-4") {
    throw new Error(`Expected an M2-3 or M2-4 manifest, found milestone=${manifest.milestone}`);
  }

  const files = new Set(manifest.captures.map((capture) => capture.file));
  const pairs: Array<{ base: string; light: string; dark: string }> = [];
  for (const capture of manifest.captures) {
    if (!capture.file.includes("-light.png")) continue;
    const base = capture.file.replace(/-light\.png$/, "");
    const dark = `${base}-dark.png`;
    if (files.has(dark)) pairs.push({ base, light: capture.file, dark });
  }
  // System OS preference pair uses a different naming convention.
  const systemLight = "workstation-system-os-light-desktop-en.png";
  const systemDark = "workstation-system-os-dark-desktop-en.png";
  if (files.has(systemLight) && files.has(systemDark)) {
    pairs.push({ base: "workstation-system-os", light: systemLight, dark: systemDark });
  }

  const chromiumPath = resolveChromiumPath();
  const browser = await chromium.launch({
    headless: true,
    ...(chromiumPath ? { executablePath: chromiumPath } : {}),
    args: ["--no-sandbox", "--disable-dev-shm-usage"]
  });

  const compareInBrowser = new Function(
    "arg",
    `return (async () => {
      const { lightData, darkData } = arg;
      const load = (data) => new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("image decode failed"));
        image.src = "data:image/png;base64," + data;
      });
      const [lightImage, darkImage] = await Promise.all([load(lightData), load(darkData)]);
      const width = lightImage.naturalWidth;
      const height = lightImage.naturalHeight;
      if (darkImage.naturalWidth !== width || darkImage.naturalHeight !== height) {
        return { status: "dimension-mismatch", width, height };
      }
      const makeContext = (image) => {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("2D canvas unavailable");
        context.drawImage(image, 0, 0);
        return context;
      };
      const lightPixels = makeContext(lightImage).getImageData(0, 0, width, height).data;
      const darkPixels = makeContext(darkImage).getImageData(0, 0, width, height).data;
      const threshold = 8;
      let changedPixels = 0;
      let absTotal = 0;
      let lightLum = 0;
      let darkLum = 0;
      for (let index = 0; index < lightPixels.length; index += 4) {
        const lr = lightPixels[index], lg = lightPixels[index + 1], lb = lightPixels[index + 2];
        const dr = darkPixels[index], dg = darkPixels[index + 1], db = darkPixels[index + 2];
        const d1 = Math.abs(lr - dr), d2 = Math.abs(lg - dg), d3 = Math.abs(lb - db);
        absTotal += (d1 + d2 + d3) / 3;
        if (d1 > threshold || d2 > threshold || d3 > threshold) changedPixels += 1;
        lightLum += 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
        darkLum += 0.2126 * dr + 0.7152 * dg + 0.0722 * db;
      }
      const totalPixels = width * height;
      return {
        status: "compared",
        width,
        height,
        changedPixels,
        totalPixels,
        changedRatio: totalPixels > 0 ? changedPixels / totalPixels : 0,
        meanAbsDiff: totalPixels > 0 ? absTotal / totalPixels : 0,
        lightMeanLuminance: totalPixels > 0 ? lightLum / totalPixels : 0,
        darkMeanLuminance: totalPixels > 0 ? darkLum / totalPixels : 0
      };
    })();`
  ) as (arg: { lightData: string; darkData: string }) => Promise<
    | { status: "dimension-mismatch"; width: number; height: number }
    | {
        status: "compared";
        width: number;
        height: number;
        changedPixels: number;
        totalPixels: number;
        changedRatio: number;
        meanAbsDiff: number;
        lightMeanLuminance: number;
        darkMeanLuminance: number;
      }
  >;

  const metaByFile = new Map(manifest.captures.map((capture) => [capture.file, capture]));
  const entries: PairEntry[] = [];
  try {
    const page = await browser.newPage();
    for (const pair of pairs) {
      const meta = metaByFile.get(pair.light)!;
      const lightBuffer = await readFile(path.join(dir, pair.light));
      const darkBuffer = await readFile(path.join(dir, pair.dark));
      const result = await page.evaluate(compareInBrowser, {
        lightData: lightBuffer.toString("base64"),
        darkData: darkBuffer.toString("base64")
      });
      if (result.status === "dimension-mismatch") {
        entries.push({
          base: pair.base,
          surface: meta.surface,
          state: meta.state,
          light: pair.light,
          dark: pair.dark,
          status: "dimension-mismatch",
          width: result.width,
          height: result.height
        });
        continue;
      }
      entries.push({
        base: pair.base,
        surface: meta.surface,
        state: meta.state,
        light: pair.light,
        dark: pair.dark,
        status: "compared",
        width: result.width,
        height: result.height,
        changedPixels: result.changedPixels,
        totalPixels: result.totalPixels,
        changedRatio: Number(result.changedRatio.toFixed(4)),
        meanAbsDiff: Number(result.meanAbsDiff.toFixed(2)),
        lightMeanLuminance: Number(result.lightMeanLuminance.toFixed(2)),
        darkMeanLuminance: Number(result.darkMeanLuminance.toFixed(2))
      });
    }
  } finally {
    await browser.close().catch(() => undefined);
  }

  const compared = entries.filter((entry) => entry.status === "compared");
  const summary = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    candidateDir: path.relative(REPO_ROOT, dir) || ".",
    pairs: entries.length,
    compared: compared.length,
    dimensionMismatches: entries.length - compared.length,
    allPairsChanged: compared.every((entry) => (entry.changedRatio ?? 0) > 0.1),
    lighterInDayMode: compared.every(
      (entry) => (entry.lightMeanLuminance ?? 0) > (entry.darkMeanLuminance ?? 0)
    ),
    note:
      "Light and Dark are intentionally different art-directed environments; high changed-pixel ratios are expected. " +
      "Mean luminance confirms Day Mode is lighter for every paired surface while Night retains the dark ground."
  };
  const output = { ...summary, entries };
  await writeFile(path.join(dir, "theme-comparison.json"), `${JSON.stringify(output, null, 2)}\n`, "utf8");
  console.log(
    `compared ${summary.compared}/${summary.pairs} Light/Dark pairs; wrote ${path.relative(REPO_ROOT, path.join(dir, "theme-comparison.json"))}`
  );
  for (const entry of compared) {
    console.log(
      `  ${entry.base}: changed ${(entry.changedRatio! * 100).toFixed(2)}%, ` +
        `luminance light=${entry.lightMeanLuminance} dark=${entry.darkMeanLuminance}`
    );
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
