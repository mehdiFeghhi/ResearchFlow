import { chmod, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ensureSandboxHome, HOME_BINDING_FILE } from "./driver";

const roots: string[] = [];

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "m9c-home-"));
  roots.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("M9-C persistent Hermes home binding", () => {
  it("creates a 0700 home with an ownership marker", async () => {
    const root = await tempRoot();
    const home = await ensureSandboxHome({ root, userId: "user-a" });
    expect(home).toBe(join(root, "user-a"));
    const marker = JSON.parse(await readFile(join(home, HOME_BINDING_FILE), "utf8"));
    expect(marker.version).toBe(1);
    expect(marker.userIdHash).toMatch(/^[a-f0-9]{64}$/);
    const stat = await import("node:fs/promises").then((fs) => fs.stat(home));
    expect(stat.mode & 0o777).toBe(0o700);
  });

  it("is idempotent for the same user", async () => {
    const root = await tempRoot();
    const first = await ensureSandboxHome({ root, userId: "user-a" });
    const second = await ensureSandboxHome({ root, userId: "user-a" });
    expect(second).toBe(first);
  });

  it("refuses a sanitized-name collision from a different user", async () => {
    const root = await tempRoot();
    await ensureSandboxHome({ root, userId: "a/b" });
    await expect(ensureSandboxHome({ root, userId: "a_b" })).rejects.toThrow(/different user/i);
  });

  it("refuses a symlinked home", async () => {
    const root = await tempRoot();
    const target = await tempRoot();
    await symlink(target, join(root, "user-a"));
    await expect(ensureSandboxHome({ root, userId: "user-a" })).rejects.toThrow(/real directory/i);
  });

  it("refuses group/world-accessible permissions", async () => {
    const root = await tempRoot();
    const home = await ensureSandboxHome({ root, userId: "user-a" });
    await chmod(home, 0o755);
    await expect(ensureSandboxHome({ root, userId: "user-a" })).rejects.toThrow(/group\/world/i);
  });

  it("refuses a tampered marker", async () => {
    const root = await tempRoot();
    const home = await ensureSandboxHome({ root, userId: "user-a" });
    await writeFile(join(home, HOME_BINDING_FILE), JSON.stringify({ version: 1, userIdHash: "0".repeat(64) }));
    await expect(ensureSandboxHome({ root, userId: "user-a" })).rejects.toThrow(/different user/i);
  });

  it("never creates a missing home for an admin read", async () => {
    const root = await tempRoot();
    await expect(ensureSandboxHome({ root, userId: "user-a", create: false })).rejects.toThrow(
      /not provisioned/i
    );
  });
});
