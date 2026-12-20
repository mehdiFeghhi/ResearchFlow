import { withApiCorrelation } from "@/lib/logging/http";
import { prisma } from "@paper-viewer/db";
import { getAgentConfig } from "@/lib/agent/config";
import { agentErrorResponse, AgentError } from "@/lib/agent/errors";
import { authenticateSandboxRequest, executeToolCall } from "@/lib/agent/tool-gateway";
import { readJsonBody } from "@/lib/http/request-body";
import { AGENT_TOOL_MAX_BYTES } from "@/lib/http/body-limits";
import { getLogContext } from "@/lib/logging/context";
import { normalizeRequestId } from "@/lib/logging/ids";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ toolName: string }> };

function bearer(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match?.[1] ?? null;
}

async function POSTHandler(request: Request, { params }: Params) {
  const config = getAgentConfig();
  if (!config.enabled) {
    return Response.json({ ok: false, error: { code: "AGENT_DISABLED", message: "The Agent is not enabled" } }, { status: 404 });
  }
  const token = bearer(request);
  if (!token) {
    return Response.json({ ok: false, error: { code: "UNAUTHENTICATED", message: "Missing sandbox credential" } }, { status: 401 });
  }
  const { toolName } = await params;
  const body = await readJsonBody(request, { maxBytes: AGENT_TOOL_MAX_BYTES });
  if (!body.ok) {
    if (body.status === 413) {
      return Response.json(
        { ok: false, error: { code: "PAYLOAD_TOO_LARGE", message: "Request body too large" } },
        { status: 413, headers: { "cache-control": "no-store" } }
      );
    }
    return Response.json(
      { ok: false, error: { code: "INVALID_ARGUMENT", message: "Invalid body" } },
      { status: 400 }
    );
  }
  const raw = body.value as Record<string, unknown> | null;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return Response.json({ ok: false, error: { code: "INVALID_ARGUMENT", message: "Invalid body" } }, { status: 400 });
  }
  const sessionId = typeof raw.session_id === "string" ? raw.session_id : "";
  const args =
    raw.args && typeof raw.args === "object" && !Array.isArray(raw.args)
      ? (raw.args as Record<string, unknown>)
      : {};
  if (!sessionId) {
    return Response.json({ ok: false, error: { code: "INVALID_ARGUMENT", message: "session_id is required" } }, { status: 400 });
  }
  // Use the normalized/generated correlation id from the centralized API
  // wrapper context; never trust a raw client header or body value. A valid
  // body requestId is normalized before use.
  const bodyRequestId =
    typeof raw.requestId === "string" ? normalizeRequestId(raw.requestId) : undefined;
  const requestId = bodyRequestId ?? getLogContext().requestId;
  const hermesToolCallId =
    typeof raw.hermes_tool_call_id === "string" && raw.hermes_tool_call_id.length <= 200
      ? raw.hermes_tool_call_id
      : undefined;

  try {
    const identity = await authenticateSandboxRequest({ token, db: prisma, config });
    const result = await executeToolCall({
      db: prisma,
      config,
      identity,
      sessionId,
      toolName,
      args,
      requestId,
      hermesToolCallId,
      signal: request.signal
    });
    return Response.json({
      ok: true,
      data: result.data,
      citations: [],
      truncated: result.truncated,
      usage: result.usage
    });
  } catch (error) {
    if (error instanceof AgentError) {
      return Response.json(
        { ok: false, error: { code: error.code, message: error.message } },
        { status: error.status }
      );
    }
    return agentErrorResponse(error);
  }
}

export const POST = withApiCorrelation(POSTHandler);
