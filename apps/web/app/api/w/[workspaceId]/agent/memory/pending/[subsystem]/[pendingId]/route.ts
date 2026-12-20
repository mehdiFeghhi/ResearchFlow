import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { getAgentConfig } from "@/lib/agent/config";
import { agentErrorResponse, AgentError } from "@/lib/agent/errors";
import { decidePendingWrite, getPendingDetail } from "@/lib/agent/memory";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ workspaceId: string; subsystem: string; pendingId: string }> };

const decisionSchema = z.object({ decision: z.enum(["approve", "reject"]) }).strict();

function subsystemOf(value: string): "memory" | "skills" {
  if (value === "memory" || value === "skills") return value;
  throw new AgentError("INVALID_ARGUMENT", "Unknown pending-write subsystem");
}

/** Review one staged native Hermes write. The full diff is owner-only. */
async function GETHandler(_request: Request, { params }: Params) {
  const { workspaceId, subsystem, pendingId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  if (!getAgentConfig().enabled) {
    return Response.json({ error: { code: "AGENT_DISABLED", message: "The Agent is not enabled" } }, { status: 404 });
  }
  try {
    const detail = await getPendingDetail({
      config: getAgentConfig(),
      userId: resolved.context.user.id,
      subsystem: subsystemOf(subsystem),
      pendingId
    });
    return Response.json({ detail });
  } catch (error) {
    return agentErrorResponse(error);
  }
}

/** Approve or reject a staged write. Approval replays Hermes' native applier. */
async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId, subsystem, pendingId } = await params;
  // Approving a pending memory/skill write mutates the user's Hermes home; an
  // ARCHIVED workspace must not permit it.
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  if (!getAgentConfig().enabled) {
    return Response.json({ error: { code: "AGENT_DISABLED", message: "The Agent is not enabled" } }, { status: 404 });
  }
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = decisionSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json(
      { error: { code: "INVALID_ARGUMENT", message: "Expected { decision: 'approve' | 'reject' }" } },
      { status: 400 }
    );
  }
  try {
    const result = await decidePendingWrite({
      config: getAgentConfig(),
      userId: resolved.context.user.id,
      workspaceId: resolved.context.workspaceId,
      workspaceName: resolved.context.workspace.name,
      subsystem: subsystemOf(subsystem),
      pendingId,
      decision: parsed.data.decision
    });
    return Response.json(result);
  } catch (error) {
    return agentErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const POST = withApiCorrelation(POSTHandler);
