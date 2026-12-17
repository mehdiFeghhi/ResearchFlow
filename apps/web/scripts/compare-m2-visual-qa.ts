/**
 * M2 visual QA before/after comparison helper.
 *
 * Compares two capture directories produced by `m2-visual-qa.ts` using the
 * existing Playwright Chromium installation and browser canvas pixel access.
 * No image-processing dependency is added.
 *
 * Example:
 *
 *   M2_VISUAL_QA_CHROMIUM_PATH=/snap/bin/chromium \
 *   corepack pnpm --filter @paper-viewer/web exec tsx scripts/compare-m2-visual-qa.ts \
 *     docs/reports/m2-visual-qa/baseline \
 *     docs/reports/m2-visual-qa/m2-1-candidate
 *
 * Set M2_VISUAL_QA_WRITE_DIFFS=1 to write per-image diff PNGs under
 * `<candidate>/diffs/`. Set M2_VISUAL_QA_MAX_CHANGED_RATIO (0..1) to make the
 * command exit non-zero when any compared image exceeds the ratio.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, "../../..");

type Manifest = {
  schemaVersion: number;
  milestone: string;
  captures: Array<{ file: string; surface: string; state: string; dimensions: string[] }>;
};

type ComparisonEntry = {
  file: string;
  surface: string | null;
  state: string | null;
  status: "compared" | "dimension-mismatch" | "missing-in-baseline" | "missing-in-candidate";
  width?: number;
  height?: number;
  changedPixels?: number;
  totalPixels?: number;
  changedRatio?: number;
  meanAbsDiff?: number;
  diffFile?: string | null;
};

function fail(message: string): never {
  throw new Error(message);
}

function resolveInputDir(raw: string): string {
  return path.isAbsolute(raw) ? raw : path.resolve(REPO_ROOT, raw);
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

async function readManifest(dir: string, label: string): Promise<Manifest> {
  const manifestPath = path.join(dir, "manifest.json");
  if (!existsSync(manifestPath)) {
    fail(`${label} manifest not found: ${manifestPath}`);
  }
  const parsed = JSON.parse(await readFile(manifestPath, "utf8")) as Partial<Manifest>;
  if (!Array.isArray(parsed.captures)) {
    fail(`${label} manifest has no captures array: ${manifestPath}`);
  }
  return parsed as Manifest;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const baselineRaw =
    args[0] ?? process.env.M2_VISUAL_QA_BASELINE_DIR ?? "docs/reports/m2-visual-qa/baseline";
  const candidateRaw =
    args[1] ?? process.env.M2_VISUAL_QA_CANDIDATE_DIR;
  if (!candidateRaw) {
    fail(
      "Usage: tsx scripts/compare-m2-visual-qa.ts <baseline-dir> <candidate-dir> " +
        "(or set M2_VISUAL_QA_CANDIDATE_DIR)."
    );
  }
  const baselineDir = resolveInputDir(baselineRaw);
  const candidateDir = resolveInputDir(candidateRaw);
  if (baselineDir === candidateDir) {
    fail("Baseline and candidate directories must differ.");
  }

  const baselineManifest = await readManifest(baselineDir, "Baseline");
  const candidateManifest = await readManifest(candidateDir, "Candidate");
  const baselineFiles = new Set(baselineManifest.captures.map((capture) => capture.file));
  const candidateFiles = new Set(candidateManifest.captures.map((capture) => capture.file));
  const allFiles = [...new Set([...baselineFiles, ...candidateFiles])].sort();
  const candidateMeta = new Map(candidateManifest.captures.map((capture) => [capture.file, capture]));

  const writeDiffs = process.env.M2_VISUAL_QA_WRITE_DIFFS === "1";
  const diffDir = path.join(candidateDir, "diffs");
  if (writeDiffs) await mkdir(diffDir, { recursive: true });

  const maxChangedRatioRaw = process.env.M2_VISUAL_QA_MAX_CHANGED_RATIO;
  let maxChangedRatio: number | null = null;
  if (maxChangedRatioRaw !== undefined) {
    const parsed = Number.parseFloat(maxChangedRatioRaw);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
      fail("M2_VISUAL_QA_MAX_CHANGED_RATIO must be a number between 0 and 1.");
    }
    maxChangedRatio = parsed;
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
      const { baselineData, candidateData, writeDiff } = arg;
      const load = (data) => new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("image decode failed"));
        image.src = "data:image/png;base64," + data;
      });
      const [baselineImage, candidateImage] = await Promise.all([
        load(baselineData),
        load(candidateData)
      ]);
      const width = baselineImage.naturalWidth;
      const height = baselineImage.naturalHeight;
      if (candidateImage.naturalWidth !== width || candidateImage.naturalHeight !== height) {
        return { status: "dimension-mismatch", width, height };
      }
      const baselineCanvas = document.createElement("canvas");
      baselineCanvas.width = width;
      baselineCanvas.height = height;
      const baselineContext = baselineCanvas.getContext("2d");
      const candidateCanvas = document.createElement("canvas");
      candidateCanvas.width = width;
      candidateCanvas.height = height;
      const candidateContext = candidateCanvas.getContext("2d");
      const diffCanvas = document.createElement("canvas");
      diffCanvas.width = width;
      diffCanvas.height = height;
      const diffContext = diffCanvas.getContext("2d");
      if (!baselineContext || !candidateContext || !diffContext) {
        throw new Error("2D canvas unavailable for image comparison");
      }
      baselineContext.drawImage(baselineImage, 0, 0);
      candidateContext.drawImage(candidateImage, 0, 0);
      const baselinePixels = baselineContext.getImageData(0, 0, width, height).data;
      const candidatePixels = candidateContext.getImageData(0, 0, width, height).data;
      const diffImage = diffContext.createImageData(width, height);
      let changedPixels = 0;
      let absTotal = 0;
      const threshold = 8;
      for (let index = 0; index < baselinePixels.length; index += 4) {
        const dr = Math.abs(baselinePixels[index] - candidatePixels[index]);
        const dg = Math.abs(baselinePixels[index + 1] - candidatePixels[index + 1]);
        const db = Math.abs(baselinePixels[index + 2] - candidatePixels[index + 2]);
        const delta = (dr + dg + db) / 3;
        absTotal += delta;
        if (dr > threshold || dg > threshold || db > threshold) changedPixels += 1;
        if (writeDiff) {
          diffImage.data[index] = Math.min(255, dr * 3);
          diffImage.data[index + 1] = Math.min(255, dg * 3);
          diffImage.data[index + 2] = Math.min(255, db * 3);
          diffImage.data[index + 3] = 255;
        }
      }
      let diffDataUrl = null;
      if (writeDiff) {
        diffContext.putImageData(diffImage, 0, 0);
        diffDataUrl = diffCanvas.toDataURL("image/png");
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
        diffDataUrl
      };
    })();`
  ) as (arg: {
    baselineData: string;
    candidateData: string;
    writeDiff: boolean;
  }) => Promise<
    | { status: "dimension-mismatch"; width: number; height: number }
    | {
        status: "compared";
        width: number;
        height: number;
        changedPixels: number;
        totalPixels: number;
        changedRatio: number;
        meanAbsDiff: number;
        diffDataUrl: string | null;
      }
  >;

  const entries: ComparisonEntry[] = [];
  let thresholdExceeded = false;

  try {
    const page = await browser.newPage();
    for (const file of allFiles) {
      const meta = candidateMeta.get(file);
      const baseExists = baselineFiles.has(file);
      const candidateExists = candidateFiles.has(file);
      if (!baseExists || !candidateExists) {
        entries.push({
          file,
          surface: meta?.surface ?? null,
          state: meta?.state ?? null,
          status: baseExists ? "missing-in-candidate" : "missing-in-baseline"
        });
        continue;
      }

      const baselineBuffer = await readFile(path.join(baselineDir, file));
      const candidateBuffer = await readFile(path.join(candidateDir, file));
      const result = await page.evaluate(compareInBrowser, {
        baselineData: baselineBuffer.toString("base64"),
        candidateData: candidateBuffer.toString("base64"),
        writeDiff: writeDiffs
      });

      if (result.status === "dimension-mismatch") {
        entries.push({
          file,
          surface: meta?.surface ?? null,
          state: meta?.state ?? null,
          status: "dimension-mismatch",
          width: result.width,
          height: result.height
        });
        continue;
      }

      let diffFile: string | null = null;
      if (writeDiffs && result.diffDataUrl) {
        const diffRelative = path.join("diffs", file);
        const base64 = result.diffDataUrl.replace(/^data:image\/png;base64,/, "");
        await writeFile(path.join(candidateDir, diffRelative), Buffer.from(base64, "base64"));
        diffFile = diffRelative;
      }
      if (
        maxChangedRatio !== null &&
        result.changedRatio !== undefined &&
        result.changedRatio > maxChangedRatio
      ) {
        thresholdExceeded = true;
      }
      entries.push({
        file,
        surface: meta?.surface ?? null,
        state: meta?.state ?? null,
        status: "compared",
        width: result.width,
        height: result.height,
        changedPixels: result.changedPixels,
        totalPixels: result.totalPixels,
        changedRatio: result.changedRatio,
        meanAbsDiff: result.meanAbsDiff,
        diffFile
      });
    }
  } finally {
    await browser.close().catch(() => undefined);
  }

  const compared = entries.filter((entry) => entry.status === "compared");
  const changed = compared.filter((entry) => (entry.changedRatio ?? 0) > 0);
  const summary = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    commit: (() => {
      try {
        return execFileSync("git", ["rev-parse", "HEAD"], {
          cwd: REPO_ROOT,
          encoding: "utf8"
        }).trim();
      } catch {
        return "unknown";
      }
    })(),
    baselineDir: path.relative(REPO_ROOT, baselineDir) || ".",
    candidateDir: path.relative(REPO_ROOT, candidateDir) || ".",
    pixelThresholdPerChannel: 8,
    maxChangedRatio,
    summary: {
      totalFiles: entries.length,
      compared: compared.length,
      changed: changed.length,
      identical: compared.length - changed.length,
      missingInCandidate: entries.filter((entry) => entry.status === "missing-in-candidate").length,
      missingInBaseline: entries.filter((entry) => entry.status === "missing-in-baseline").length,
      dimensionMismatches: entries.filter((entry) => entry.status === "dimension-mismatch").length
    },
    entries
  };
  const outputPath = path.join(candidateDir, "comparison.json");
  await writeFile(outputPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  console.log(
    `compared ${summary.summary.compared}/${summary.summary.totalFiles} files; ` +
      `${summary.summary.changed} changed; wrote ${path.relative(REPO_ROOT, outputPath)}`
  );
  for (const entry of entries) {
    if (entry.status !== "compared") {
      console.log(`  ${entry.status}: ${entry.file}`);
    } else if ((entry.changedRatio ?? 0) > 0) {
      console.log(
        `  changed ${(100 * (entry.changedRatio ?? 0)).toFixed(2)}% ` +
          `(mean abs diff ${(entry.meanAbsDiff ?? 0).toFixed(2)}): ${entry.file}`
      );
    }
  }
  if (thresholdExceeded) {
    process.exitCode = 1;
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
