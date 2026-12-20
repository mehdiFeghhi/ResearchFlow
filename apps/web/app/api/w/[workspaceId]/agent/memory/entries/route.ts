import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { getAgentConfig } from "@/lib/agent/config";
import { agentErrorResponse } from "@/lib/agent/errors";
import { deleteMemoryEntry } from "@/lib/agent/memory";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ workspaceId: string }> };

const deleteSchema = z
  .object({
    target: z.enum(["memory", "user"]),
    entry: z.string().trim().min(1).max(8_000)
  })
  .strict();

/**
 * M9-C — remove one exact entry from the authenticated user's native memory.
 * This is an explicit user action, applied through Hermes' own MemoryStore
 * under its cross-process lock; it is not an agent write.
 */
async function DELETEHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  // Personal memory is edited through the Workspace surface; an ARCHIVED
  // workspace remains read-only.
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;
  if (!getAgentConfig().enabled) {
    return Response.json({ error: { code: "AGENT_DISABLED", message: "The Agent is not enabled" } }, { status: 404 });
  }
  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = deleteSchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return Response.json(
      { error: { code: "INVALID_ARGUMENT", message: "Expected { target, entry }" } },
      { status: 400 }
    );
  }
  try {
    await deleteMemoryEntry({
      config: getAgentConfig(),
      userId: resolved.context.user.id,
      workspaceId: resolved.context.workspaceId,
      workspaceName: resolved.context.workspace.name,
      target: parsed.data.target,
      entry: parsed.data.entry
    });
    return Response.json({ ok: true });
  } catch (error) {
    return agentErrorResponse(error);
  }
}

export const DELETE = withApiCorrelation(DELETEHandler);
