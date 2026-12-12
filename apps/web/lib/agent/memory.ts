/**
 * M9-C — native Hermes memory and skills service.
 *
 * Every operation is owner-scoped: the caller passes the authenticated
 * ResearchFlow user id, and the persistent home is resolved and verified from
 * that id. No Workspace id, sandbox id or model output can select a different
 * home. The native pending store and appliers do the actual work; this module
 * only authenticates, screens secrets, audits and shapes the response.
 */
import { recordAuditSafe } from "../audit";
import type { AgentConfig } from "./config";
import { AgentError } from "./errors";
import { createLogger } from "../logging/logger";
import { LOG_EVENTS } from "../logging/types";
import { viewMemoryEntry, redactSecrets } from "./memory-policy";
import { hasPersistentHome, runHermesAdmin, type AdminResult } from "./sandbox/admin";

const log = createLogger({ category: "AI_AND_LLM", subsystem: "SYSTEM" });

export type MemoryEntryDto = {
  text: string;
  secretDetected: boolean;
};

export type PendingWriteDto = {
  id: string;
  subsystem: "memory" | "skills";
  action: string;
  summary: string;
  origin: string;
  createdAt: number | null;
  secretDetected: boolean;
};

export type SkillDto = {
  name: string;
  description: string;
  category: string;
  origin: "researchflow-bundled" | "hermes-bundled" | "user";
  status: string;
};

export type AgentMemoryOverview = {
  enabled: boolean;
  available: boolean;
  reason?: string;
  memory?: {
    enabled: boolean;
    entries: MemoryEntryDto[];
    charLimit: number;
    charCount: number;
  };
  user?: {
    enabled: boolean;
    entries: MemoryEntryDto[];
    charLimit: number;
    charCount: number;
  };
  pending: PendingWriteDto[];
  skills: SkillDto[];
};

type AdminMemoryRead = {
  memory?: { enabled?: boolean; entries?: string[]; charLimit?: number; charCount?: number };
  user?: { enabled?: boolean; entries?: string[]; charLimit?: number; charCount?: number };
};

function fail(result: AdminResult): AgentError {
  if (!result.ok) {
    if (result.error?.code === "NOT_FOUND") {
      return new AgentError("NOT_FOUND", "No such pending write");
    }
    if (result.error?.code === "SECRET_BLOCKED") {
      return new AgentError("INVALID_ARGUMENT", "The pending write contains credential-shaped content and was refused");
    }
    if (result.error?.code === "APPLY_REJECTED" || result.error?.code === "APPLY_FAILED") {
      return new AgentError("CONFLICT", "Hermes refused the pending write");
    }
    if (result.error?.code === "DELETE_REFUSED") {
      return new AgentError("INVALID_ARGUMENT", "That memory entry could not be removed");
    }
    return new AgentError("UNAVAILABLE", "Native Hermes memory administration is unavailable");
  }
  return new AgentError("UNAVAILABLE", "Native Hermes memory administration is unavailable");
}

function asEntries(value: string[] | undefined): MemoryEntryDto[] {
  return (value ?? []).map((entry) => viewMemoryEntry(entry));
}

export async function getAgentMemoryOverview(input: {
  config: AgentConfig;
  userId: string;
}): Promise<AgentMemoryOverview> {
  const { config, userId } = input;
  if (!config.enabled) return { enabled: false, available: false, pending: [], skills: [] };
  if (!config.memoryEnabled && !config.skillsEnabled) {
    return { enabled: false, available: false, reason: "native-memory-and-skills-disabled", pending: [], skills: [] };
  }
  if (!(await hasPersistentHome(config, userId))) {
    return {
      enabled: true,
      available: false,
      reason: "persistent-home-not-provisioned",
      pending: [],
      skills: []
    };
  }

  try {
    const [memoryResult, pendingResult, skillsResult] = await Promise.all([
      config.memoryEnabled ? runHermesAdmin(config, userId, ["memory-read"]) : Promise.resolve({ ok: true } as AdminResult),
      runHermesAdmin(config, userId, ["pending-list"]),
      config.skillsEnabled ? runHermesAdmin(config, userId, ["skills-list"]) : Promise.resolve({ ok: true } as AdminResult)
    ]);
    if (!memoryResult.ok) throw fail(memoryResult);
    if (!pendingResult.ok) throw fail(pendingResult);
    if (!skillsResult.ok) throw fail(skillsResult);

    const memoryRead = memoryResult as AdminResult & AdminMemoryRead;
    const pendingRaw = (pendingResult as { pending?: Record<string, Array<Record<string, unknown>>> }).pending ?? {};
    const pending: PendingWriteDto[] = [];
    for (const subsystem of ["memory", "skills"] as const) {
      for (const record of pendingRaw[subsystem] ?? []) {
        const secretDetected = Boolean(record.secretDetected);
        const summary = String(record.summary ?? "");
        pending.push({
          id: String(record.id ?? ""),
          subsystem,
          action: String(record.action ?? ""),
          summary: secretDetected ? redactSecrets(summary) : summary,
          origin: String(record.origin ?? "foreground"),
          createdAt: typeof record.createdAt === "number" ? record.createdAt : null,
          secretDetected
        });
      }
    }
    pending.sort((left, right) => (right.createdAt ?? 0) - (left.createdAt ?? 0));

    const skills = ((skillsResult as { skills?: Array<Record<string, unknown>> }).skills ?? []).map((skill) => ({
      name: String(skill.name ?? ""),
      description: String(skill.description ?? ""),
      category: String(skill.category ?? "research"),
      origin: (skill.origin as SkillDto["origin"]) ?? "user",
      status: String(skill.status ?? "unique")
    }));

    return {
      enabled: true,
      available: true,
      ...(config.memoryEnabled
        ? {
            memory: {
              enabled: Boolean(memoryRead.memory?.enabled),
              entries: asEntries(memoryRead.memory?.entries),
              charLimit: Number(memoryRead.memory?.charLimit ?? 0),
              charCount: Number(memoryRead.memory?.charCount ?? 0)
            },
            user: {
              enabled: Boolean(memoryRead.user?.enabled),
              entries: asEntries(memoryRead.user?.entries),
              charLimit: Number(memoryRead.user?.charLimit ?? 0),
              charCount: Number(memoryRead.user?.charCount ?? 0)
            }
          }
        : {}),
      pending,
      skills
    };
  } catch (error) {
    log.error(LOG_EVENTS.AGENT_MEMORY_UNAVAILABLE, {
      message: "Native Hermes memory/skills could not be read",
      userId,
      error
    });
    return {
      enabled: true,
      available: false,
      reason: "native-memory-administration-unavailable",
      pending: [],
      skills: []
    };
  }
}

function assertSubsystemEnabled(config: AgentConfig, subsystem: "memory" | "skills"): void {
  if (subsystem === "memory" && !config.memoryEnabled) {
    throw new AgentError("NOT_FOUND", "Native memory is disabled for this deployment");
  }
  if (subsystem === "skills" && !config.skillsEnabled) {
    throw new AgentError("NOT_FOUND", "Native skills are disabled for this deployment");
  }
}

export async function getPendingDetail(input: {
  config: AgentConfig;
  userId: string;
  subsystem: "memory" | "skills";
  pendingId: string;
}): Promise<Record<string, unknown>> {
  assertSubsystemEnabled(input.config, input.subsystem);
  const result = await runHermesAdmin(input.config, input.userId, [
    "pending-detail",
    input.subsystem,
    input.pendingId
  ]);
  if (!result.ok) throw fail(result);
  const detail = (result as { detail?: Record<string, unknown> }).detail ?? {};
  return detail.secretDetected === true ? (redactDetail(detail) as Record<string, unknown>) : detail;
}

function redactDetail(value: unknown): unknown {
  if (typeof value === "string") return redactSecrets(value);
  if (Array.isArray(value)) return value.map((entry) => redactDetail(entry));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, key === "secretDetected" ? entry : redactDetail(entry)])
    );
  }
  return value;
}

export async function decidePendingWrite(input: {
  config: AgentConfig;
  userId: string;
  workspaceId: string;
  workspaceName: string;
  subsystem: "memory" | "skills";
  pendingId: string;
  decision: "approve" | "reject";
}): Promise<{ ok: true; decision: string }> {
  const { config, userId, subsystem, pendingId, decision } = input;
  assertSubsystemEnabled(config, subsystem);
  if (decision === "approve") {
    const detail = await getPendingDetail({ config, userId, subsystem, pendingId });
    if (detail.secretDetected === true) {
      await recordAuditSafe({
        workspaceId: input.workspaceId,
        workspaceName: input.workspaceName,
        actor: { id: userId, name: null },
        action: "AGENT_APPROVAL_DECIDED",
        targetType: subsystem === "memory" ? "AgentMemory" : "AgentSkill",
        targetId: pendingId,
        metadata: { reason: "secret_detected" }
      });
      throw new AgentError("INVALID_ARGUMENT", "The pending write contains credential-shaped content and was refused");
    }
  }
  const result = await runHermesAdmin(config, userId, [
    decision === "approve" ? "pending-approve" : "pending-reject",
    subsystem,
    pendingId
  ]);
  if (!result.ok) throw fail(result);
  await recordAuditSafe({
    workspaceId: input.workspaceId,
    workspaceName: input.workspaceName,
    actor: { id: userId, name: null },
    action: "AGENT_APPROVAL_DECIDED",
    targetType: subsystem === "memory" ? "AgentMemory" : "AgentSkill",
    targetId: pendingId,
    metadata: { subsystem, decision }
  });
  log.info(decision === "approve" ? LOG_EVENTS.AGENT_MEMORY_APPROVED : LOG_EVENTS.AGENT_MEMORY_REJECTED, {
    message: decision === "approve" ? "Native pending write approved" : "Native pending write rejected",
    userId,
    metadata: { subsystem, outcome: "SUCCESS" }
  });
  return { ok: true, decision };
}

export async function deleteMemoryEntry(input: {
  config: AgentConfig;
  userId: string;
  workspaceId: string;
  workspaceName: string;
  target: "memory" | "user";
  entry: string;
}): Promise<void> {
  const entry = input.entry.trim();
  if (entry.length === 0 || entry.length > 8_000) {
    throw new AgentError("INVALID_ARGUMENT", "A valid memory entry is required");
  }
  const result = await runHermesAdmin(input.config, input.userId, ["memory-delete", input.target, entry]);
  if (!result.ok) throw fail(result);
  await recordAuditSafe({
    workspaceId: input.workspaceId,
    workspaceName: input.workspaceName,
    actor: { id: input.userId, name: null },
    action: "AGENT_APPROVAL_DECIDED",
    targetType: "AgentMemory",
    targetId: input.target,
    metadata: { subsystem: input.target, decision: "delete" }
  });
}
