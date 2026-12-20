import { withApiCorrelation } from "@/lib/logging/http";
import { z } from "zod";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { retrieveCanonicalV2 } from "@/lib/retrieval-v2/service";
import {
  RETRIEVAL_V2_BLOCK_KINDS,
  RETRIEVAL_V2_MAX_CURSOR_LENGTH,
  RETRIEVAL_V2_MAX_LIMIT,
  RETRIEVAL_V2_MAX_PAPER_FILTERS,
  RETRIEVAL_V2_MAX_QUERY_LENGTH,
  RETRIEVAL_V2_MAX_SCOPE_ID_LENGTH,
  RETRIEVAL_V2_SCOPES,
  retrievalErrorResponse
} from "@/lib/retrieval-v2/types";
import { bodyErrorResponse, readJsonBody } from "@/lib/http/request-body";

type Params = { params: Promise<{ workspaceId: string }> };

const filtersSchema = z
  .object({
    paperIds: z
      .array(z.string().trim().min(1).max(RETRIEVAL_V2_MAX_SCOPE_ID_LENGTH))
      .max(RETRIEVAL_V2_MAX_PAPER_FILTERS)
      .optional(),
    pageRange: z
      .object({
        from: z.number().int().positive(),
        to: z.number().int().positive()
      })
      .strict()
      .optional(),
    blockKinds: z.array(z.enum(RETRIEVAL_V2_BLOCK_KINDS)).max(RETRIEVAL_V2_BLOCK_KINDS.length).optional()
  })
  .strict()
  .superRefine((value, context) => {
    if (value.pageRange && value.pageRange.to < value.pageRange.from) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["pageRange", "to"],
        message: "pageRange.to must be greater than or equal to pageRange.from."
      });
    }
  });

const bodySchema = z
  .object({
    scope: z.enum(RETRIEVAL_V2_SCOPES),
    scopeId: z.string().trim().min(1).max(RETRIEVAL_V2_MAX_SCOPE_ID_LENGTH).nullish(),
    query: z.string().trim().min(1).max(RETRIEVAL_V2_MAX_QUERY_LENGTH),
    limit: z.number().int().min(1).max(RETRIEVAL_V2_MAX_LIMIT).optional(),
    cursor: z.string().trim().min(1).max(RETRIEVAL_V2_MAX_CURSOR_LENGTH).optional(),
    filters: filtersSchema.optional()
  })
  .strict()
  .superRefine((value, context) => {
    if (value.scope !== "workspace" && !value.scopeId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["scopeId"],
        message: `${value.scope} scope requires scopeId.`
      });
    }
    if (value.scope === "workspace" && value.scopeId) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["scopeId"],
        message: "workspace scope must not include scopeId."
      });
    }
  });

function withNoStore(response: Response): Response {
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  response.headers.set("Pragma", "no-cache");
  return response;
}

function invalidInputResponse(error: z.ZodError): Response {
  const queryIssue = error.issues.find((issue) => issue.path[0] === "query");
  if (queryIssue) {
    const code =
      queryIssue.code === "too_big"
        ? "QUERY_TOO_LONG"
        : "INVALID_QUERY";
    return withNoStore(Response.json({ error: "Invalid query.", code }, { status: 400 }));
  }
  const scopeIssue = error.issues.find((issue) => issue.path[0] === "scope" || issue.path[0] === "scopeId");
  if (scopeIssue) {
    return withNoStore(Response.json({ error: "Invalid scope.", code: "INVALID_SCOPE" }, { status: 400 }));
  }
  const cursorIssue = error.issues.find((issue) => issue.path[0] === "cursor");
  if (cursorIssue) {
    return withNoStore(Response.json({ error: "Invalid retrieval cursor.", code: "INVALID_CURSOR" }, { status: 400 }));
  }
  const filterIssue = error.issues.find((issue) => issue.path[0] === "filters");
  if (filterIssue) {
    return withNoStore(Response.json({ error: "Invalid filters.", code: "INVALID_FILTER" }, { status: 400 }));
  }
  return withNoStore(Response.json({ error: "Validation failed.", code: "INVALID_INPUT" }, { status: 400 }));
}

async function POSTHandler(request: Request, { params }: Params) {
  const { workspaceId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return withNoStore(resolved.error);

  const jsonBody = await readJsonBody(request);
  if (!jsonBody.ok) return bodyErrorResponse(jsonBody);
  const parsed = bodySchema.safeParse(jsonBody.value);
  if (!parsed.success) {
    return invalidInputResponse(parsed.error);
  }

  try {
    const parsedFilters = parsed.data.filters;
    const filters = parsedFilters
      ? {
          ...(parsedFilters.paperIds ? { paperIds: parsedFilters.paperIds } : {}),
          ...(parsedFilters.pageRange ? { pageRange: parsedFilters.pageRange } : {}),
          ...(parsedFilters.blockKinds ? { blockKinds: parsedFilters.blockKinds } : {})
        }
      : undefined;
    const result = await retrieveCanonicalV2({
      workspaceId,
      viewerId: resolved.context.user.id,
      scope: parsed.data.scope,
      scopeId: parsed.data.scopeId ?? null,
      query: parsed.data.query,
      ...(parsed.data.limit !== undefined ? { limit: parsed.data.limit } : {}),
      ...(parsed.data.cursor !== undefined ? { cursor: parsed.data.cursor } : {}),
      ...(filters ? { filters } : {}),
      signal: request.signal
    });
    return withNoStore(
      Response.json(result, {
        status: 200,
        headers: {
          "Cache-Control": "private, no-store, max-age=0",
          Pragma: "no-cache"
        }
      })
    );
  } catch (error) {
    return withNoStore(retrievalErrorResponse(error));
  }
}

export const POST = withApiCorrelation(POSTHandler);
