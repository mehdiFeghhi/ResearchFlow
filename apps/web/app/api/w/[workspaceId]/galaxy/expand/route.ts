import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { createTask } from "@/lib/background/store";
import { GALAXY_EXPAND_MODES, GALAXY_EXPAND_TASK_TYPE } from "@/lib/galaxy/expansion-task";
import { canViewGalaxyPaper } from "@/lib/galaxy/graph-service";
import { isSafeGalaxyId } from "@/lib/galaxy/navigation";
import { PROVIDER_DESCRIPTORS } from "@/lib/galaxy/config";
import { createWorkspaceRegistry } from "@/lib/galaxy/workspace-registry";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string }> };

const NO_STORE = { "cache-control": "no-store" };
const MAX_MODES = GALAXY_EXPAND_MODES.length;

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const body = jsonBody.value as {
    paperId?: unknown;
    modes?: unknown;
  } | null;
  const paperId = typeof body?.paperId === "string" ? body.paperId.trim() : "";
  if (!isSafeGalaxyId(paperId)) {
    return Response.json({ error: "Validation failed", code: "INVALID_PAPER_ID" }, { status: 400 });
  }
  const modesRaw = Array.isArray(body?.modes) ? body.modes : [];
  const modes = [...new Set(modesRaw)]
    .filter(
      (mode): mode is (typeof GALAXY_EXPAND_MODES)[number] =>
        typeof mode === "string" && (GALAXY_EXPAND_MODES as readonly string[]).includes(mode)
    )
    .slice(0, MAX_MODES);
  if (modes.length === 0) {
    return Response.json({ error: "Validation failed", code: "INVALID_MODES" }, { status: 400 });
  }

  const allowed = await canViewGalaxyPaper({
    db: prisma,
    userId: resolved.context.user.id,
    workspaceId,
    paperId
  });
  if (!allowed) return Response.json({ error: "Paper not found" }, { status: 404 });

  const registry = await createWorkspaceRegistry({
    db: prisma,
    workspaceId,
    userId: resolved.context.user.id
  });
  const enabledExternal = registry
    .listConfigs()
    .filter((config) => config.id !== "INTERNAL" && config.enabled)
    .map((config) => config.id);
  const capabilityFor = (mode: string) =>
    mode === "REFERENCES" ? "references" : mode === "CITATIONS" ? "citations" : "related";
  const needsWorker = modes.some((mode) => {
    if (mode === "SIMILAR") return true;
    const capability = capabilityFor(mode);
    return enabledExternal.some(
      (providerId) => PROVIDER_DESCRIPTORS[providerId].capabilities[capability]
    );
  });
  if (!needsWorker) {
    // No enabled scholarly source can satisfy these modes; local verified
    // relationships are already derived by the neighborhood read path.
    return Response.json(
      {
        queued: false,
        reason: "no_external_sources",
        paperId,
        modes
      },
      { status: 200, headers: NO_STORE }
    );
  }

  const hourBucket = Math.floor(Date.now() / 3_600_000);
  const task = await createTask(prisma, {
    workspaceId,
    createdById: resolved.context.user.id,
    type: GALAXY_EXPAND_TASK_TYPE,
    payload: { paperId, modes },
    idempotencyKey: `galaxy-expand:${paperId}:${[...modes].sort().join(",")}:${hourBucket}`,
    maxAttempts: 2
  });

  return Response.json(
    {
      queued: true,
      task: {
        id: task.id,
        status: task.status,
        paperId,
        modes
      }
    },
    { status: 202, headers: NO_STORE }
  );
}

export const POST = withApiCorrelation(POSTHandler);
