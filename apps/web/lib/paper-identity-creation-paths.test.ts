import { readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * F-01 path guard: every production Paper creation path must go through the
 * authoritative identity service. Behavioural proof lives in
 * `paper-identity-resolution.db.test.ts` and `paper-publication.db.test.ts`;
 * this guard fails if a new route reintroduces a direct insert.
 */
const here = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(here, "..");

async function productionSources(root: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    // Test-support modules are not production creation paths.
    if (entry.name === "node_modules" || entry.name === "test-support") continue;
    const full = join(root, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await productionSources(full)));
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry.name)) continue;
    if (/\.(test|spec)\.(ts|tsx)$/.test(entry.name)) continue;
    out.push(full);
  }
  return out;
}

async function source(relativePath: string): Promise<string> {
  return readFile(resolve(webRoot, relativePath), "utf8");
}

const DIRECT_CREATE = /\.paper\.create(?:Many)?\s*\(/;

describe("Paper creation path coverage", () => {
  it("has no direct global Paper creation outside the identity service", async () => {
    const service = resolve(webRoot, "lib/paper-publication.ts");
    const sources = [
      ...(await productionSources(resolve(webRoot, "app"))),
      ...(await productionSources(resolve(webRoot, "lib")))
    ].filter((path) => path !== service);

    const offenders = [];
    for (const path of sources) {
      const text = await readFile(path, "utf8");
      if (DIRECT_CREATE.test(text)) offenders.push(path.replace(`${webRoot}/`, ""));
    }
    expect(offenders).toEqual([]);
  });

  it("routes the upload, machine ingest, digest, researcher and conference paths through the service", async () => {
    const expectations: [string, string[]][] = [
      ["app/api/papers/route.ts", ["@/lib/paper-publication", "publishPaperOnce"]],
      ["app/api/papers/ingest/route.ts", ["@/lib/paper-publication", "withPaperForWorkspace"]],
      ["lib/daily-digest.ts", ["@/lib/paper-publication", "resolveOrCreatePaper"]],
      ["lib/researcher-sync.ts", ["@/lib/paper-publication", "resolveOrCreatePaper"]],
      ["lib/conference-sync.ts", ["@/lib/paper-publication", "resolveOrCreatePaper"]]
    ];
    for (const [file, needles] of expectations) {
      const text = await source(file);
      for (const needle of needles) expect(text, `${file} should contain ${needle}`).toContain(needle);
    }
  });

  it("does not use createMany({ skipDuplicates }) as a substitute for identity resolution", async () => {
    for (const file of ["lib/researcher-sync.ts", "lib/conference-sync.ts"]) {
      const text = await source(file);
      expect(text, file).not.toContain("paper.createMany");
    }
  });
});
