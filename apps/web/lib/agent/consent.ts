/**
 * M10-C — Workspace external-research consent.
 *
 * Consent is a canonical Workspace setting, not an Agent/LLM decision. It is
 * fail-closed when no row exists. Reading it is cheap and server-authoritative;
 * changing it is an OWNER/ADMIN action recorded in the append-only audit trail.
 *
 * This helper deliberately does not check the caller's role. Authorization is
 * enforced by the settings route before it calls `setExternalResearchConsent`.
 */

import type { PrismaClient } from "@prisma/client";
import { recordAuditSafe } from "../audit";

export type ExternalResearchConsent = {
  enabled: boolean;
  updatedAt: Date | null;
};

export async function getExternalResearchConsent(
  db: PrismaClient,
  workspaceId: string
): Promise<ExternalResearchConsent> {
  const row = await db.workspaceAgentSettings.findUnique({
    where: { workspaceId },
    select: { externalResearchEnabled: true, updatedAt: true }
  });
  return {
    enabled: row?.externalResearchEnabled === true,
    updatedAt: row?.updatedAt ?? null
  };
}

export async function setExternalResearchConsent(input: {
  db: PrismaClient;
  workspaceId: string;
  workspaceName: string;
  actorId: string;
  actorName: string | null;
  enabled: boolean;
}): Promise<ExternalResearchConsent> {
  const now = new Date();
  const row = await input.db.workspaceAgentSettings.upsert({
    where: { workspaceId: input.workspaceId },
    update: {
      externalResearchEnabled: input.enabled,
      externalResearchEnabledAt: input.enabled ? now : null,
      externalResearchEnabledById: input.actorId
    },
    create: {
      workspaceId: input.workspaceId,
      externalResearchEnabled: input.enabled,
      externalResearchEnabledAt: input.enabled ? now : null,
      externalResearchEnabledById: input.actorId
    }
  });

  await recordAuditSafe({
    workspaceId: input.workspaceId,
    workspaceName: input.workspaceName,
    actor: { id: input.actorId, name: input.actorName },
    action: "AGENT_EXTERNAL_RESEARCH_CONSENT_UPDATED",
    targetType: "WorkspaceAgentSettings",
    targetId: row.id,
    metadata: { externalResearchEnabled: input.enabled }
  });

  return { enabled: row.externalResearchEnabled, updatedAt: row.updatedAt };
}
