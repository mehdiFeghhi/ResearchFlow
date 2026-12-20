import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { getAgentConfig } from "@/lib/agent/config";
import { agentErrorResponse } from "@/lib/agent/errors";
import { createConversation, listConversations } from "@/lib/agent/service";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ workspaceId: string }> };

const contextSchema = z
  .object({
    projectId: z.string().trim().min(1).max(200).nullable().optional(),
    taskId: z.string().trim().min(1).max(200).nullable().optional(),
    paperId: z.string().trim().min(1).max(200).nullable().optional(),
    topicId: z.string().trim().min(1).max(200).nullable().optional()
  })
  .strict();

const createSchema = z
  .object({
    title: z.string().trim().min(1).max(200).nullable().optional(),
    context: contextSchema.optional()
  })
  .strict();

async function GETHandler(_request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  if (!getAgentConfig().enabled) {
    return Response.json({ error: { code: "AGENT_DISABLED", message: "The Agent is not enabled" } }, { status: 404 });
  }
  try {
    const conversations = await listConversations({
      userId: resolved.context.user.id,
      workspaceId: resolved.context.workspaceId
    });
    return Response.json({ conversations });
  } catch (error) {
    return agentErrorResponse(error);
  }
}

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  // Creating a conversation starts durable Agent work; an ARCHIVED workspace
  // is read-only for every member.
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  if (!getAgentConfig().enabled) {
    return Response.json({ error: { code: "AGENT_DISABLED", message: "The Agent is not enabled" } }, { status: 404 });
  }
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = createSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json(
      { error: { code: "INVALID_ARGUMENT", message: "Invalid conversation payload" } },
      { status: 400 }
    );
  }
  try {
    const conversation = await createConversation({
      userId: resolved.context.user.id,
      workspaceId: resolved.context.workspaceId,
      title: parsed.data.title ?? null,
      context: parsed.data.context ?? {}
    });
    return Response.json({ conversation }, { status: 201 });
  } catch (error) {
    return agentErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
export const POST = withApiCorrelation(POSTHandler);
