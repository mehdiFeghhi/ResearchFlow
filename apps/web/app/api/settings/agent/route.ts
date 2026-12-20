import { withApiCorrelation } from "@/lib/logging/http";
/**
 * M10-C — Workspace external-research consent settings.
 *
 * OWNER/ADMIN only. GET reports the canonical setting; PUT enables or revokes
 * it. The route resolves the Workspace from the signed session, never from a
 * body/query value. Revocation is immediate for new tool calls; active calls
 * are aborted by the Tool Gateway's run/consent watcher.
 */

import { z } from "zod";
import { prisma } from "@paper-viewer/db";
import { canManageWorkspaceSettings } from "@paper-viewer/core/permissions";
import {
  getWorkspaceContext,
  messageForContextFailure,
  statusForContextFailure
} from "@/lib/workspace-context";
import {
  getExternalResearchConsent,
  setExternalResearchConsent
} from "@/lib/agent/consent";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

const putSchema = z
  .object({
    externalResearchEnabled: z.boolean()
  })
  .strict();

async function resolve() {
  const context = await getWorkspaceContext({ allowSessionDefault: true });
  if (!context.ok) {
    return {
      error: Response.json(
        { error: messageForContextFailure(context.reason) },
        { status: statusForContextFailure(context.reason) }
      )
    } as const;
  }
  return { context } as const;
}

async function GETHandler() {
  const resolved = await resolve();
  if ("error" in resolved) return resolved.error;
  const { context } = resolved;
  if (!canManageWorkspaceSettings(context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const consent = await getExternalResearchConsent(prisma, context.workspaceId);
  return Response.json({
    externalResearchEnabled: consent.enabled,
    updatedAt: consent.updatedAt?.toISOString() ?? null
  });
}

async function PUTHandler(request: Request) {
  const resolved = await resolve();
  if ("error" in resolved) return resolved.error;
  const { context } = resolved;
  if (!canManageWorkspaceSettings(context.role)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!context.writable) {
    return Response.json({ error: "Workspace is archived and read-only" }, { status: 403 });
  }

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = putSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", details: parsed.error.issues }, { status: 400 });
  }

  const consent = await setExternalResearchConsent({
    db: prisma,
    workspaceId: context.workspaceId,
    workspaceName: context.workspace.name,
    actorId: context.user.id,
    actorName: context.user.name,
    enabled: parsed.data.externalResearchEnabled
  });

  return Response.json({
    externalResearchEnabled: consent.enabled,
    updatedAt: consent.updatedAt?.toISOString() ?? null
  });
}

export const GET = withApiCorrelation(GETHandler);
export const PUT = withApiCorrelation(PUTHandler);
