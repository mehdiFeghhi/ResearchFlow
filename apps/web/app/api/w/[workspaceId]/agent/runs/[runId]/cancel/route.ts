import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { getAgentConfig } from "@/lib/agent/config";
import { agentErrorResponse } from "@/lib/agent/errors";
import { createSandboxSupervisor } from "@/lib/agent/sandbox/supervisor";
import { createSandboxDriver } from "@/lib/agent/sandbox/factory";
import { cancelRun } from "@/lib/agent/service";
import type { AgentRun } from "@prisma/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ workspaceId: string; runId: string }> };

async function POSTHandler(_request: Request, { params }: Params) {
  const { workspaceId, runId } = await params;
  // Cancellation is a safety control, not a content mutation: allow a
  // workspace member to stop an in-flight run even if the workspace was
  // archived after the run started.
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  const config = getAgentConfig();
  if (!config.enabled) {
    return Response.json({ error: { code: "AGENT_DISABLED", message: "The Agent is not enabled" } }, { status: 404 });
  }
  const supervisor = createSandboxSupervisor({
    db: prisma,
    config,
    driver: createSandboxDriver(config)
  });
  try {
    const run = await cancelRun({
      runId,
      userId: resolved.context.user.id,
      workspaceId: resolved.context.workspaceId,
      stopHermes: async (target: AgentRun) => {
        if (!target.hermesRunId) return;
        const sandbox = await supervisor.getReadySandbox(target.runAsUserId);
        if (!sandbox) return;
        await supervisor.clientFor(sandbox.descriptor).stopRun(target.hermesRunId);
      }
    });
    return Response.json({ run });
  } catch (error) {
    return agentErrorResponse(error);
  }
}

export const POST = withApiCorrelation(POSTHandler);
