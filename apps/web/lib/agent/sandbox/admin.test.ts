import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readAgentConfig } from "../config";
import { runHermesAdmin } from "./admin";

const roots: string[] = [];

async function dirs() {
  const root = await mkdtemp(join(tmpdir(), "m9c-admin-"));
  roots.push(root);
  const fixtures = await mkdtemp(join(tmpdir(), "m9c-fixtures-"));
  roots.push(fixtures);
  const rootfs = join(fixtures, "rootfs");
  await mkdir(join(rootfs, "opt/hermes/.venv/bin"), { recursive: true });
  await writeFile(join(rootfs, "opt/hermes/.venv/bin/hermes"), "#!/bin/sh\n");
  const seccomp = join(fixtures, "seccomp.json");
  await writeFile(seccomp, JSON.stringify({ defaultAction: "SCMP_ACT_ERRNO", architectures: [], syscalls: [] }));
  const admin = join(fixtures, "admin");
  await mkdir(admin, { recursive: true });
  await writeFile(join(admin, "admin_cli.py"), "print('{}')\n");
  const skills = join(fixtures, "skills");
  await mkdir(skills, { recursive: true });
  return { root, fixtures, rootfs, seccomp, admin, skills };
}

function config(overrides: Record<string, string>) {
  return readAgentConfig({
    AGENT_ENABLED: "true",
    AGENT_INTERNAL_SECRET: "m9c-admin-secret-".padEnd(40, "x"),
    AGENT_SANDBOX_DRIVER: "oci",
    AGENT_SANDBOX_ROOT: "/tmp/m9c-sandbox-root",
    AGENT_OCI_RUNTIME: "/bin/true",
    AGENT_OCI_ROOTFS: "/tmp/m9c-rootfs",
    AGENT_OCI_SECCOMP: "/tmp/m9c-seccomp.json",
    ...overrides
  });
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("M9-C Hermes admin runner", () => {
  it("refuses a non-OCI driver", async () => {
    const { root } = await dirs();
    await expect(
      runHermesAdmin(config({ AGENT_SANDBOX_DRIVER: "process", AGENT_SANDBOX_ROOT: root }), "user-a", ["status"])
    ).rejects.toThrow(/OCI sandbox driver/i);
  });

  it("refuses a missing runtime rootfs", async () => {
    const { root, seccomp, admin, skills } = await dirs();
    await expect(
      runHermesAdmin(
        config({
          AGENT_SANDBOX_ROOT: root,
          AGENT_OCI_ROOTFS: "/definitely/missing",
          AGENT_OCI_SECCOMP: seccomp,
          AGENT_HERMES_ADMIN_PATH: admin,
          AGENT_BUNDLED_SKILLS_PATH: skills
        }),
        "user-a",
        ["status"]
      )
    ).rejects.toThrow(/runtime rootfs/i);
  });

  it("refuses a missing admin helper", async () => {
    const { root, rootfs, seccomp, skills } = await dirs();
    await expect(
      runHermesAdmin(
        config({
          AGENT_SANDBOX_ROOT: root,
          AGENT_OCI_ROOTFS: rootfs,
          AGENT_OCI_SECCOMP: seccomp,
          AGENT_HERMES_ADMIN_PATH: "/definitely/missing",
          AGENT_BUNDLED_SKILLS_PATH: skills
        }),
        "user-a",
        ["status"]
      )
    ).rejects.toThrow(/admin helper/i);
  });
});
