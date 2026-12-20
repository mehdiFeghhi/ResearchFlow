import { withApiCorrelation } from "@/lib/logging/http";
import { accountFlowLimiter } from "@/lib/abuse-rate-limit";
import { clientIp } from "@/lib/auth/rate-limit";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import { logRecordKey, readOperationalLogsAfter, sanitizeLogRecord } from "@/lib/logging/tail";
import { requirePlatformAdminApi } from "@/lib/platform-admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const log = createLogger({ category: "USER_ACTIVITY_AUDIT", subsystem: "AUDIT" });

/** Server-Sent Events stream of genuine operational log records with cursor recovery. */
async function GETHandler(request: Request) {
  const auth = await requirePlatformAdminApi(request);
  if (!auth.ok) return auth.response;
  const limit = accountFlowLimiter.consume("admin:stream:ip", clientIp(request), 30, 60_000);
  if (!limit.allowed) {
    return Response.json({ error: "Too many monitor connections" }, { status: 429, headers: { "retry-after": String(limit.retryAfterSeconds) } });
  }
  const params = new URL(request.url).searchParams;
  const afterParam = params.get("after") ?? undefined;
  const encoder = new TextEncoder();
  let closed = false;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown, id?: string) => {
        if (closed) return;
        const lines = [`event: ${event}`];
        if (id) lines.push(`id: ${id}`);
        lines.push(`data: ${JSON.stringify(data)}`);
        controller.enqueue(encoder.encode(`${lines.join("\n")}\n\n`));
      };
      const abort = () => {
        closed = true;
      };
      request.signal.addEventListener("abort", abort);
      log.info(LOG_EVENTS.ADMIN_MONITOR_STREAM_OPENED, {
        message: "Admin live monitor stream opened",
        userId: auth.user.id,
        outcome: "SUCCESS"
      });
      try {
        send("connected", { connectedAt: new Date().toISOString(), cursor: afterParam ?? null });
        let cursor = afterParam;
        const sentKeys = new Set<string>();
        let tick = 0;
        const startedAt = Date.now();
        while (!closed && Date.now() - startedAt < 30 * 60 * 1000) {
          const batch = await readOperationalLogsAfter({
            ...(cursor ? { after: cursor } : {}),
            limit: 200
          }).catch(() => null);
          if (batch) {
            let advanced = false;
            for (const record of batch.records) {
              if (cursor && Date.parse(record.timestamp) < Date.parse(cursor)) continue;
              // Records at the cursor timestamp are returned inclusively so
              // same-millisecond events are never lost at a batch/reconnect
              // boundary. Track sent keys per connection to avoid re-sending.
              const safe = sanitizeLogRecord(record);
              const key = logRecordKey(safe);
              if (sentKeys.has(key)) continue;
              sentKeys.add(key);
              if (sentKeys.size > 4000) {
                const trimmed = [...sentKeys].slice(-2000);
                sentKeys.clear();
                for (const item of trimmed) sentKeys.add(item);
              }
              send("log", safe, key);
              if (!cursor || Date.parse(record.timestamp) > Date.parse(cursor)) {
                cursor = record.timestamp;
                advanced = true;
              }
            }
            if (!cursor && batch.cursor) cursor = batch.cursor;
            tick += 1;
            if (advanced || tick % 10 === 1) {
              send("heartbeat", { at: new Date().toISOString(), cursor, source: batch.source });
            }
          }
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
      } catch {
        // Client disconnected or stream was cancelled.
      } finally {
        closed = true;
        request.signal.removeEventListener("abort", abort);
        try {
          controller.close();
        } catch {
          // already closed
        }
        log.info(LOG_EVENTS.ADMIN_MONITOR_STREAM_CLOSED, {
          message: "Admin live monitor stream closed",
          userId: auth.user.id
        });
      }
    },
    cancel() {
      closed = true;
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
