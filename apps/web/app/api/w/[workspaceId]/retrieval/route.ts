import { z } from "zod";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import {
  MAX_RETRIEVAL_LIMIT,
  RETRIEVAL_SCOPES,
  retrieve,
  retrievalErrorResponse
} from "@/lib/retrieval";

type Params = { params: Promise<{ workspaceId: string }> };

const bodySchema = z
  .object({
    scope: z.enum(RETRIEVAL_SCOPES),
    scopeId: z.string().trim().min(1).max(200).optional(),
    query: z.string().trim().min(1).max(2_000),
    limit: z.number().int().min(1).max(MAX_RETRIEVAL_LIMIT).optional()
  })
  .strict()
  .superRefine((value, context) => {
    if ((value.scope === "paper" || value.scope === "project") && !value.scopeId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["scopeId"],
        message: `${value.scope === "paper" ? "Paper" : "Project"} scope requires scopeId.`
      });
    }
  });

export async function POST(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", code: "INVALID_INPUT" }, { status: 400 });
  }

  try {
    const result = await retrieve({
      workspaceId,
      viewerId: resolved.context.user.id,
      scope: parsed.data.scope,
      scopeId: parsed.data.scopeId ?? null,
      query: parsed.data.query,
      limit: parsed.data.limit
    });
    return Response.json(result);
  } catch (error) {
    return retrievalErrorResponse(error);
  }
}
