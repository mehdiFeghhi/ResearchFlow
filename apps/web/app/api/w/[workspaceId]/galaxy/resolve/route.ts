import { resolveApiWorkspace } from "@/lib/api-workspace";
import { resolveExternalGalaxyPaper } from "@/lib/galaxy/graph-service";

type Params = { params: Promise<{ workspaceId: string }> };

const NO_STORE = { "cache-control": "no-store" };

export async function POST(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId, { writable: true });
  if (resolved.error) return resolved.error;

  const body = (await request.json().catch(() => null)) as {
    provider?: unknown;
    externalId?: unknown;
  } | null;
  const provider = typeof body?.provider === "string" ? body.provider.trim() : "";
  const externalId = typeof body?.externalId === "string" ? body.externalId.trim() : "";
  if (!provider || provider.length > 64 || !externalId || externalId.length > 500) {
    return Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 });
  }

  const result = await resolveExternalGalaxyPaper({
    workspaceId,
    userId: resolved.context.user.id,
    provider,
    externalId
  });
  if (!result.ok) {
    return Response.json(
      { error: result.error, code: result.code },
      { status: result.status, headers: NO_STORE }
    );
  }
  return Response.json(result, { headers: NO_STORE });
}
