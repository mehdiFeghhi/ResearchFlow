import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Regression guard for the Next.js instrumentation runtime boundary.
 *
 * Next.js 15 calls `instrumentation.ts` for both Node.js and Edge. Node-only
 * imports (including the filesystem log sink) must live in a separate module
 * loaded only inside the compile-time `NEXT_RUNTIME === "nodejs"` branch, or
 * webpack tries to bundle `node:*` modules into the Edge instrumentation chunk.
 */
const here = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(here, "..");

async function source(relativePath: string): Promise<string> {
  return readFile(resolve(webRoot, relativePath), "utf8");
}

const { registerNodeInstrumentation } = vi.hoisted(() => ({
  registerNodeInstrumentation: vi.fn(async () => undefined)
}));

vi.mock("../instrumentation.node", () => ({ registerNodeInstrumentation }));

const { register } = await import("../instrumentation");

const originalRuntime = process.env.NEXT_RUNTIME;

afterEach(() => {
  registerNodeInstrumentation.mockClear();
  if (originalRuntime === undefined) {
    delete process.env.NEXT_RUNTIME;
  } else {
    process.env.NEXT_RUNTIME = originalRuntime;
  }
});

describe("instrumentation runtime guard", () => {
  it("does not load Node-only instrumentation in the Edge runtime", async () => {
    process.env.NEXT_RUNTIME = "edge";
    await register();
    expect(registerNodeInstrumentation).not.toHaveBeenCalled();
  });

  it("does not load Node-only instrumentation for an unknown runtime", async () => {
    process.env.NEXT_RUNTIME = "browser";
    await register();
    expect(registerNodeInstrumentation).not.toHaveBeenCalled();
  });

  it("loads Node-only instrumentation in the Node.js runtime", async () => {
    process.env.NEXT_RUNTIME = "nodejs";
    await register();
    expect(registerNodeInstrumentation).toHaveBeenCalledTimes(1);
  });
});

describe("instrumentation module boundary", () => {
  it("keeps the runtime entry free of Node and filesystem logging imports", async () => {
    const entry = await source("instrumentation.ts");
    expect(entry).toContain('process.env.NEXT_RUNTIME === "nodejs"');
    expect(entry).toContain('await import("./instrumentation.node")');
    expect(entry).not.toMatch(/from\s+["']node:/);
    expect(entry).not.toMatch(/require\(\s*["']node:/);
    expect(entry).not.toContain("lib/logging/sink");
    expect(entry).not.toContain("lib/logging/logger");
  });

  it("keeps filesystem-dependent logging in the Node-only module", async () => {
    const node = await source("instrumentation.node.ts");
    expect(node).toContain('from "./lib/logging/logger"');
    expect(node).toContain('from "./lib/logging/sink"');
    expect(node).toContain("registerNodeInstrumentation");
  });

  it("keeps Edge middleware off the filesystem-backed logging modules", async () => {
    const middleware = await source("middleware.ts");
    expect(middleware).toContain("@/lib/logging/ids");
    expect(middleware).not.toMatch(
      /logging\/(sink|logger|config|query|audit-spool|context)/
    );
  });
});
