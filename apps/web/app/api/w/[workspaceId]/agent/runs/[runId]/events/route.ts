import { withApiCorrelation } from "@/lib/logging/http";
import { resolveApiWorkspace } from "@/lib/api-workspace";
import { getAgentConfig } from "@/lib/agent/config";
import { agentErrorResponse } from "@/lib/agent/errors";
import { getRun, listRunEvents } from "@/lib/agent/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ workspaceId: string; runId: string }> };

const POLL_MS = 1_000;
const MAX_STREAM_MS = 600_000;
const TERMINAL = new Set(["SUCCEEDED", "FAILED", "CANCELLED", "PAUSED"]);

async function GETHandler(request: Request, { params }: Params) {
  const { workspaceId, runId } = await params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (resolved.error) return resolved.error;
  if (!getAgentConfig().enabled) {
    return Response.json({ error: { code: "AGENT_DISABLED", message: "The Agent is not enabled" } }, { status: 404 });
  }
  const userId = resolved.context.user.id;
  try {
    await getRun({ runId, userId, workspaceId: resolved.context.workspaceId });
  } catch (error) {
    return agentErrorResponse(error);
  }

  const lastEventId = request.headers.get("last-event-id");
  let afterSeq = lastEventId && /^\d+$/.test(lastEventId) ? Number(lastEventId) : -1;
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let timer: NodeJS.Timeout | undefined;
      const startedAt = Date.now();
      const send = (frame: string): void => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(frame));
        } catch {
          closed = true;
        }
      };
      const close = (): void => {
        if (closed) return;
        closed = true;
        if (timer) clearTimeout(timer);
        try {
          controller.close();
        } catch {
          // already closed
        }
      };
      request.signal.addEventListener("abort", close, { once: true });

      const tick = async (): Promise<void> => {
        if (closed) return;
        try {
          const events = await listRunEvents({
            runId,
            userId,
            workspaceId: resolved.context.workspaceId,
            afterSeq,
            limit: 500
          });
          for (const event of events) {
            afterSeq = event.seq;
            send(
              `id: ${event.seq}\nevent: ${event.eventType}\ndata: ${JSON.stringify({
                seq: event.seq,
                eventType: event.eventType,
                source: event.source,
                payload: event.payload,
                createdAt: event.createdAt
              })}\n\n`
            );
          }
          const current = await getRun({ runId, userId, workspaceId: resolved.context.workspaceId });
          if (TERMINAL.has(current.run.status)) {
            send(`event: done\ndata: ${JSON.stringify({ status: current.run.status })}\n\n`);
            close();
            return;
          }
          if (Date.now() - startedAt > MAX_STREAM_MS) {
            send(`event: timeout\ndata: ${JSON.stringify({ status: current.run.status })}\n\n`);
            close();
            return;
          }
          send(": keepalive\n\n");
          timer = setTimeout(() => void tick(), POLL_MS);
        } catch {
          send(`event: error\ndata: {"code":"STREAM_FAILED"}\n\n`);
          close();
        }
      };
      void tick();
    }
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no"
    }
  });
}

export const GET = withApiCorrelation(GETHandler);
