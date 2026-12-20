/** M9-A — stable Agent error codes shared by routes, services and the worker. */
export type AgentErrorCode =
  | "AGENT_DISABLED"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "INVALID_ARGUMENT"
  | "PAYLOAD_TOO_LARGE"
  | "CONFLICT"
  | "BUDGET_EXCEEDED"
  | "UNAVAILABLE"
  | "RUNTIME_UNKNOWN"
  | "INTERNAL";

const STATUS: Record<AgentErrorCode, number> = {
  AGENT_DISABLED: 404,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  INVALID_ARGUMENT: 400,
  PAYLOAD_TOO_LARGE: 413,
  CONFLICT: 409,
  BUDGET_EXCEEDED: 429,
  UNAVAILABLE: 503,
  RUNTIME_UNKNOWN: 409,
  INTERNAL: 500
};

export class AgentError extends Error {
  readonly code: AgentErrorCode;
  readonly status: number;
  readonly details: unknown;

  constructor(code: AgentErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = "AgentError";
    this.code = code;
    this.status = STATUS[code];
    this.details = details;
  }
}

export function isAgentError(error: unknown): error is AgentError {
  return error instanceof AgentError;
}

/** A safe response body: no stack, no upstream body, no credentials. */
export function agentErrorResponse(error: unknown): Response {
  if (isAgentError(error)) {
    return Response.json(
      { error: { code: error.code, message: error.message } },
      { status: error.status }
    );
  }
  return Response.json(
    { error: { code: "INTERNAL", message: "Agent request failed" } },
    { status: 500 }
  );
}
