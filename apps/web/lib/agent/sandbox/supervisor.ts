/**
 * M9-A — per-user Hermes sandbox supervisor.
 *
 * One sandbox per user, ever. Provisioning is idempotent, health-checked and
 * fail-closed: if the configured driver cannot produce an isolated endpoint,
 * the supervisor reports `UNAVAILABLE` instead of falling back to a shared
 * runtime. The supervisor never touches another user's sandbox.
 */
import type { AgentSandbox, PrismaClient } from "@prisma/client";
import { recordAuditSafe } from "../../audit";
import { sanitizeError } from "../../background/sanitize";
import { AgentError } from "../errors";
import type { AgentConfig } from "../config";
import { HermesClient } from "../hermes/client";
import { deriveSandboxToken } from "../security";
import { createSandboxDriver, type SandboxDriver } from "./factory";
import { assertSandboxDescriptor, type SandboxDescriptor } from "./policy";

export type SandboxSupervisor = ReturnType<typeof createSandboxSupervisor>;

type Db = PrismaClient;

function descriptorFromRow(row: AgentSandbox, token: string): SandboxDescriptor {
  return {
    id: row.id,
    agentId: row.agentId,
    userId: row.userId,
    driver: row.driver === "PROCESS" ? "process" : row.driver === "OCI" ? "oci" : "external",
    endpoint: row.endpoint ?? "",
    homePath: row.homePath,
    runtimeVersion: row.runtimeVersion ?? "unknown",
    token,
    pid: row.pid
  };
}

export function createSandboxSupervisor(options: {
  db?: Db;
  config: AgentConfig;
  driver?: SandboxDriver;
  prisma?: Db;
}) {
  const config = options.config;
  const db = (options.db ?? options.prisma) as Db;
  if (!db) throw new Error("Sandbox supervisor requires a database client");
  const driver = options.driver ?? createSandboxDriver(config);

  const driverValue =
    config.sandboxDriver === "process" ? "PROCESS" : config.sandboxDriver === "oci" ? "OCI" : "EXTERNAL";

  function tokenFor(sandboxId: string): string {
    return deriveSandboxToken(sandboxId, config.internalSecret);
  }

  async function ensureSandbox(input: { userId: string; agentId: string }): Promise<{
    row: AgentSandbox;
    descriptor: SandboxDescriptor;
  }> {
    if (!config.enabled) {
      throw new AgentError("AGENT_DISABLED", "The Agent is not enabled");
    }
    const agent = await db.agent.findUnique({
      where: { id: input.agentId },
      select: { id: true, ownerUserId: true, status: true }
    });
    if (!agent || agent.ownerUserId !== input.userId) {
      throw new AgentError("FORBIDDEN", "Agent does not belong to this user");
    }
    if (agent.status !== "ACTIVE") {
      throw new AgentError("FORBIDDEN", "Agent is not active");
    }

    let row = await db.agentSandbox.findUnique({ where: { userId: input.userId } });
    if (row && row.agentId !== input.agentId) {
      throw new AgentError("CONFLICT", "A sandbox is already bound to another agent for this user");
    }

    if (row?.status === "READY" && row.endpoint) {
      const descriptor = descriptorFromRow(row, tokenFor(row.id));
      try {
        assertSandboxDescriptor(descriptor, config);
        if (await driver.health(descriptor)) {
          return { row, descriptor };
        }
      } catch {
        // fall through to re-provision
      }
      await db.agentSandbox.update({
        where: { id: row.id },
        data: { status: "FAILED", lastError: "Sandbox health check failed" }
      });
    }

    if (!row) {
      try {
        row = await db.agentSandbox.create({
          data: {
            agentId: input.agentId,
            userId: input.userId,
            driver: driverValue,
            status: "PROVISIONING",
            runtimeVersion: config.hermesVersion
          }
        });
      } catch (error) {
        if (typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002") {
          row = await db.agentSandbox.findUnique({ where: { userId: input.userId } });
        }
        if (!row) throw error;
      }
    } else {
      row = await db.agentSandbox.update({
        where: { id: row.id },
        data: {
          status: "PROVISIONING",
          lastError: null,
          runtimeVersion: config.hermesVersion,
          driver: driverValue
        }
      });
    }

    const token = tokenFor(row.id);
    try {
      const result = await driver.provision({
        sandboxId: row.id,
        agentId: input.agentId,
        userId: input.userId,
        token,
        existingEndpoint: row.endpoint
      });
      const descriptor: SandboxDescriptor = {
        id: row.id,
        agentId: input.agentId,
        userId: input.userId,
        driver: config.sandboxDriver,
        endpoint: result.endpoint,
        homePath: result.homePath,
        runtimeVersion: result.runtimeVersion,
        token,
        pid: result.pid
      };
      assertSandboxDescriptor(descriptor, config);
      const updated = await db.agentSandbox.update({
        where: { id: row.id },
        data: {
          status: "READY",
          driver: driverValue,
          endpoint: result.endpoint,
          homePath: result.homePath,
          pid: result.pid,
          runtimeVersion: result.runtimeVersion,
          lastHealthyAt: new Date(),
          lastError: null
        }
      });
      await recordAuditSafe({
        workspaceId: null,
        workspaceName: "ResearchFlow Agent",
        actor: { id: input.userId, name: null },
        action: "AGENT_SANDBOX_PROVISIONED",
        targetType: "AgentSandbox",
        targetId: updated.id,
        metadata: { driver: updated.driver, runtimeVersion: result.runtimeVersion }
      });
      return { row: updated, descriptor };
    } catch (error) {
      const message = sanitizeError(error);
      await db.agentSandbox.update({
        where: { id: row.id },
        data: { status: "FAILED", lastError: message }
      });
      throw error instanceof AgentError
        ? error
        : new AgentError("UNAVAILABLE", `Sandbox provisioning failed: ${message}`);
    }
  }

  async function getReadySandbox(userId: string): Promise<{
    row: AgentSandbox;
    descriptor: SandboxDescriptor;
  } | null> {
    const row = await db.agentSandbox.findUnique({ where: { userId } });
    if (!row || row.status !== "READY" || !row.endpoint) return null;
    const descriptor = descriptorFromRow(row, tokenFor(row.id));
    assertSandboxDescriptor(descriptor, config);
    return { row, descriptor };
  }

  async function stopSandbox(userId: string): Promise<void> {
    const row = await db.agentSandbox.findUnique({ where: { userId } });
    if (!row || row.status === "STOPPED") return;
    const descriptor = descriptorFromRow(row, tokenFor(row.id));
    try {
      await driver.stop(descriptor, config.sandboxStopGraceMs);
    } finally {
      await db.agentSandbox.update({
        where: { id: row.id },
        data: { status: "STOPPED", pid: null }
      });
    }
  }

  function clientFor(descriptor: SandboxDescriptor): HermesClient {
    return new HermesClient({
      baseUrl: descriptor.endpoint,
      token: descriptor.token,
      timeoutMs: 30_000
    });
  }

  return { ensureSandbox, getReadySandbox, stopSandbox, clientFor, tokenFor, driver, config };
}
