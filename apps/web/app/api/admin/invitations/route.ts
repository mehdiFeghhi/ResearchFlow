import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { createAdminInvitation, listAdminInvitations } from "@/lib/admin/service";
import { readJsonBody } from "@/lib/http/request-body";
import { rejectCrossOriginRequest } from "@/lib/admin/csrf";
import { requirePlatformAdminApi } from "@/lib/platform-admin";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  workspaceId: z.string().min(1),
  email: z.string().trim().email().max(320),
  role: z.enum(["admin", "member"])
});

async function GETHandler(request: Request) {
  const auth = await requirePlatformAdminApi(request);
  if (!auth.ok) return auth.response;
  const params = new URL(request.url).searchParams;
  const result = await listAdminInvitations({
    ...(params.get("query") ? { query: params.get("query")! } : {}),
    ...(params.get("state") ? { state: params.get("state")! } : {}),
    page: Number(params.get("page") ?? "1"),
    pageSize: Number(params.get("pageSize") ?? "25")
  });
  return Response.json(result, { headers: { "cache-control": "no-store" } });
}

async function POSTHandler(request: Request) {
  const auth = await requirePlatformAdminApi(request);
  if (!auth.ok) return auth.response;
  const crossOrigin = rejectCrossOriginRequest(request);
  if (crossOrigin) return crossOrigin;
  const body = await readJsonBody(request);
  if (!body.ok) {
    return Response.json(
      { error: body.error },
      { status: body.status, headers: { "cache-control": "no-store" } }
    );
  }
  const parsed = createSchema.safeParse(body.value);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", details: parsed.error.issues }, { status: 400 });
  }
  const result = await createAdminInvitation({ actor: auth.user, ...parsed.data });
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ invitation: result.invitation }, { status: 201, headers: { "cache-control": "no-store" } });
}

export const GET = withApiCorrelation(GETHandler);
export const POST = withApiCorrelation(POSTHandler);
