import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { getAgentConfig } from "@/lib/agent/config";
import { agentErrorResponse } from "@/lib/agent/errors";
import { createMessageAndRun } from "@/lib/agent/service";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ workspaceId: string; conversationId: string }> };

const schema = z
  .object({
    content: z.string().trim().min(1).max(20_000),
    idempotencyKey: z.string().trim().min(1).max(200).optional()
  })
  .strict();

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId, conversationId } = await params;
  // A message creates a run and a durable background task, so an ARCHIVED
  // workspace must reject it.
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  if (!getAgentConfig().enabled) {
    return Response.json({ error: { code: "AGENT_DISABLED", message: "The Agent is not enabled" } }, { status: 404 });
  }
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = schema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json(
      { error: { code: "INVALID_ARGUMENT", message: "Message is invalid" } },
      { status: 400 }
    );
  }
  try {
    const result = await createMessageAndRun({
      conversationId,
      userId: resolved.context.user.id,
      workspaceId: resolved.context.workspaceId,
      content: parsed.data.content,
      idempotencyKey: parsed.data.idempotencyKey ?? null
    });
    return Response.json(result, { status: 202 });
  } catch (error) {
    return agentErrorResponse(error);
  }
}

export const POST = withApiCorrelation(POSTHandler);
