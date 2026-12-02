import { ProjectError } from "./projects";

/** Shared query/response helpers for the P2/T2-2 Project APIs. */

export function validationError(message = "Validation failed"): Response {
  return Response.json({ error: message, code: "INVALID_INPUT" }, { status: 400 });
}

export function forbiddenError(): Response {
  return Response.json({ error: "Forbidden" }, { status: 403 });
}

export function projectErrorResponse(error: unknown): Response {
  if (error instanceof ProjectError) {
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  }
  throw error;
}
