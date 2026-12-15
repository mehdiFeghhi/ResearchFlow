import { WebsiteError } from "./service";

export function websiteErrorResponse(error: unknown): Response {
  if (error instanceof WebsiteError) {
    return Response.json({ error: error.message, code: error.code }, { status: error.status, headers: { "cache-control": "no-store" } });
  }
  throw error;
}
