import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { getAgentConfig } from "@/lib/agent/config";
import { agentErrorResponse } from "@/lib/agent/errors";
import { listApprovals } from "@/lib/agent/actions/approvals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ workspaceId: string }> };

const STATUSES = ["PENDING", "APPROVED", "REJECTED", "EXPIRED", "CANCELLED"] as const;
type ApprovalStatus = (typeof STATUSES)[number];

async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  if (!getAgentConfig().enabled) {
    return Response.json(
      { enabled: false, error: { code: "AGENT_DISABLED", message: "The Agent is not enabled" } },
      { status: 404 }
    );
  }
  const rawStatus = new URL(request.url).searchParams.get("status");
  const status =
    rawStatus && (STATUSES as readonly string[]).includes(rawStatus)
      ? (rawStatus as ApprovalStatus)
      : undefined;
  try {
    const approvals = await listApprovals({
      db: prisma,
      workspaceId: resolved.context.workspaceId,
      userId: resolved.context.user.id,
      ...(status ? { status } : {})
    });
    return Response.json({ approvals });
  } catch (error) {
    return agentErrorResponse(error);
  }
}

export const GET = withApiCorrelation(GETHandler);
