import { getRecentLogRecords } from "./sink";
import { queryOperationalLogs } from "./query";
import type { LogRecord } from "./types";

export function logRecordKey(record: LogRecord): string {
  return [
    record.timestamp,
    record.event,
    record.requestId ?? "",
    record.jobId ?? "",
    record.userId ?? "",
    record.workspaceId ?? "",
    record.resourceId ?? "",
    record.message
  ].join("|");
}

function parseAfter(after: string | Date | undefined): Date {
  if (after instanceof Date && !Number.isNaN(after.getTime())) return after;
  if (typeof after === "string" && after.trim()) {
    const parsed = new Date(after);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date(Date.now() - 5 * 60 * 1000);
}

/**
 * Return records at or after the cursor timestamp from the in-process ring
 * and the durable file query, oldest first, deduplicated by a stable record
 * key. Inclusive comparison prevents dropping events that share the cursor
 * millisecond; callers deduplicate re-sent records by key. Scanning is bounded
 * and a caller reconnects using the last timestamp it saw.
 */
export async function readOperationalLogsAfter(input: {
  after?: string | Date;
  limit?: number;
}): Promise<{ records: LogRecord[]; cursor: string; source: "file" | "ring" | "none" }> {
  const after = parseAfter(input.after);
  const limit = Math.min(Math.max(input.limit ?? 200, 1), 1000);
  const ring = getRecentLogRecords({ after, limit: 1000 });
  const fileResult = await queryOperationalLogs({
    from: after,
    to: new Date(),
    limit: 500,
    offset: 0
  }).catch(() => null);
  const fileRecords = (fileResult?.records ?? []).filter((record) => {
    const timestamp = Date.parse(record.timestamp);
    return Number.isFinite(timestamp) && timestamp >= after.getTime();
  });
  const merged = new Map<string, LogRecord>();
  for (const record of [...ring, ...fileRecords]) {
    merged.set(logRecordKey(record), record);
  }
  const records = [...merged.values()]
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.event.localeCompare(b.event))
    .slice(0, limit);
  return {
    records,
    cursor: records.at(-1)?.timestamp ?? after.toISOString(),
    source: fileResult?.source === "file" ? "file" : ring.length > 0 ? "ring" : "none"
  };
}

/** Server-side sanitization before any record leaves the admin boundary. */
export function sanitizeLogRecord(record: LogRecord): LogRecord {
  // Logger already redacts before sink write; this is defense in depth for
  // records read from disk or older files.
  const clone: LogRecord = {
    timestamp: record.timestamp,
    level: record.level,
    category: record.category,
    subsystem: record.subsystem,
    event: record.event,
    message: String(record.message ?? "").slice(0, 1000),
    environment: record.environment,
    service: record.service,
    version: record.version
  };
  for (const key of ["outcome", "requestId", "traceId", "spanId", "jobId", "userId", "workspaceId", "resourceType", "resourceId", "operation", "durationMs"] as const) {
    if (record[key] !== undefined) (clone as Record<string, unknown>)[key] = record[key];
  }
  if (record.error) {
    clone.error = {
      code: record.error.code,
      type: record.error.type,
      category: record.error.category,
      message: String(record.error.message ?? "").slice(0, 600),
      retryable: record.error.retryable,
      ...(process.env.NODE_ENV !== "production" && record.error.stack ? { stack: record.error.stack.slice(0, 2000) } : {})
    };
  }
  if (record.metadata) {
    const allowed = new Set([
      "integration", "provider", "model", "status", "reason", "action", "event", "locale",
      "deliveryStatus", "role", "count", "totalModels", "kind", "streaming", "stream",
      "source", "cacheAvailable", "costSource", "durationMs", "toolCount", "toolNames"
    ]);
    const safe: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(record.metadata)) {
      if (!allowed.has(key)) continue;
      if (typeof value === "string") safe[key] = value.slice(0, 200);
      else if (typeof value === "number" || typeof value === "boolean" || value === null) safe[key] = value;
      else if (Array.isArray(value)) {
        safe[key] = value.filter((item): item is string => typeof item === "string").slice(0, 30).map((item) => item.slice(0, 100));
      }
    }
    if (Object.keys(safe).length > 0) clone.metadata = safe;
  }
  return clone;
}
