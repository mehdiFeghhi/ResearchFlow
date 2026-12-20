import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { z } from "zod";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { getAgentConfig } from "@/lib/agent/config";
import { agentErrorResponse } from "@/lib/agent/errors";
import {
  decideApproval,
  serializeApproval
} from "@/lib/agent/actions/approvals";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ workspaceId: string; approvalId: string }> };

const decisionSchema = z
  .object({
    decision: z.enum(["APPROVE", "REJECT"]),
    payloadHash: z.string().regex(/^[a-f0-9]{64}$/).optional()
  })
  .strict();

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId, approvalId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  const config = getAgentConfig();
  if (!config.enabled) {
    return Response.json(
      { enabled: false, error: { code: "AGENT_DISABLED", message: "The Agent is not enabled" } },
      { status: 404 }
    );
  }
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = decisionSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json(
      { error: { code: "INVALID_ARGUMENT", message: "Decision is invalid" } },
      { status: 400 }
    );
  }
  try {
    const result = await decideApproval({
      db: prisma,
      config,
      approvalId,
      workspaceId: resolved.context.workspaceId,
      userId: resolved.context.user.id,
      decision: parsed.data.decision,
      ...(parsed.data.payloadHash ? { expectedPayloadHash: parsed.data.payloadHash } : {})
    });
    return Response.json({
      approval: serializeApproval({
        approval: result.approval,
        artifact: result.artifact
      }),
      replayed: result.replayed,
      canonical: result.canonical
    });
  } catch (error) {
    return agentErrorResponse(error);
  }
}

export const POST = withApiCorrelation(POSTHandler);
