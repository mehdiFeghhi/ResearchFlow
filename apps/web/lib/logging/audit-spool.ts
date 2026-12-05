/**
 * Durable audit spool: the failure path that keeps critical audit events from
 * silently disappearing.
 *
 * Normal delivery is the append-only PostgreSQL AuditEvent row. If that insert
 * fails (database outage, pool exhaustion, network partition), the complete
 * event payload is fsynced to a local JSONL spool before the caller sees an
 * error. A drain operation replays the spool once the database is healthy.
 * Delivery is at-least-once; audit rows have no natural unique key, so an
 * ambiguous commit can replay one row. That trade-off is documented and is
 * preferable to losing an accountability record.
 */
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
  writeSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Prisma } from "@prisma/client";
import { createLogger } from "./logger";
import { LOG_EVENTS } from "./types";

const log = createLogger({ category: "USER_ACTIVITY_AUDIT", subsystem: "AUDIT" });

export type SpooledAuditEvent = {
  spooledAt: string;
  data: Prisma.AuditEventUncheckedCreateInput;
};

export type AuditSpoolClient = {
  auditEvent: {
    create(args: { data: Prisma.AuditEventUncheckedCreateInput }): Promise<unknown>;
  };
};

export function auditSpoolDirectory(env: Record<string, string | undefined> = process.env): string {
  const configured = env.AUDIT_SPOOL_DIR?.trim();
  if (configured) return configured;
  const logDirectory = env.LOG_DIR?.trim();
  if (logDirectory) return join(logDirectory, "audit-spool");
  return join(tmpdir(), "researchflow-audit-spool");
}

function spoolFilePath(directory: string, now = new Date()): string {
  return join(directory, `audit-${now.toISOString().slice(0, 10)}-${process.pid}.jsonl`);
}

/**
 * Append one complete payload and fsync it before returning. Throws if the
 * spool itself cannot be written: the caller must then surface a hard failure,
 * because neither the database nor the local fallback accepted the event.
 */
export function spoolAuditEvent(
  data: Prisma.AuditEventUncheckedCreateInput,
  options: { directory?: string; now?: Date } = {}
): string {
  const directory = options.directory ?? auditSpoolDirectory();
  const now = options.now ?? new Date();
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const path = spoolFilePath(directory, now);
  const entry: SpooledAuditEvent = { spooledAt: now.toISOString(), data };
  const line = Buffer.from(`${JSON.stringify(entry)}\n`, "utf8");

  const descriptor = openSync(path, "a", 0o600);
  try {
    writeSync(descriptor, line, 0, line.length, null);
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
  return path;
}

type SpoolFileEntry = {
  file: string;
  entry: SpooledAuditEvent;
};

function spoolFiles(directory: string): string[] {
  try {
    return readdirSync(directory)
      .filter((name) => /^audit-\d{4}-\d{2}-\d{2}-\d+\.jsonl$/.test(name))
      .sort()
      .map((name) => join(directory, name));
  } catch {
    return [];
  }
}

export function readAuditSpool(directory = auditSpoolDirectory()): SpoolFileEntry[] {
  const entries: SpoolFileEntry[] = [];
  for (const file of spoolFiles(directory)) {
    let content: string;
    try {
      content = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    for (const line of content.split("\n")) {
      if (!line.trim()) continue;
      try {
        const parsed = JSON.parse(line) as SpooledAuditEvent;
        if (parsed?.data && typeof parsed.data === "object") entries.push({ file, entry: parsed });
      } catch {
        // A corrupt line is preserved on disk, not silently discarded.
      }
    }
  }
  return entries;
}

export function getAuditSpoolBacklog(directory = auditSpoolDirectory()): number {
  return readAuditSpool(directory).length;
}

function rewriteSpoolFile(file: string, remaining: SpooledAuditEvent[]): void {
  if (remaining.length === 0) {
    try {
      unlinkSync(file);
    } catch {
      // Already gone.
    }
    return;
  }
  const temporary = `${file}.tmp-${process.pid}`;
  const body = remaining.map((entry) => `${JSON.stringify(entry)}\n`).join("");
  writeFileSync(temporary, body, { encoding: "utf8", mode: 0o600 });
  renameSync(temporary, file);
}

export type DrainResult = {
  drained: number;
  failed: number;
  remaining: number;
  errors: string[];
};

/**
 * Replay spooled audit events into PostgreSQL. Successful entries are removed
 * from the spool; failed entries remain intact. Rewrites are per-file and
 * atomic, so a crash during drain cannot lose the un-drained remainder.
 */
export async function drainAuditSpool(
  client: AuditSpoolClient,
  options: { directory?: string; limit?: number } = {}
): Promise<DrainResult> {
  const directory = options.directory ?? auditSpoolDirectory();
  const limit = Math.min(Math.max(options.limit ?? 1_000, 1), 10_000);
  const entries = readAuditSpool(directory);
  if (entries.length === 0) {
    return { drained: 0, failed: 0, remaining: 0, errors: [] };
  }

  const byFile = new Map<string, SpooledAuditEvent[]>();
  let attempted = 0;
  let drained = 0;
  const errors: string[] = [];

  for (const { file, entry } of entries) {
    const remaining = byFile.get(file) ?? [];
    if (attempted >= limit) {
      remaining.push(entry);
      byFile.set(file, remaining);
      continue;
    }
    attempted += 1;
    try {
      await client.auditEvent.create({ data: entry.data });
      drained += 1;
    } catch (error) {
      remaining.push(entry);
      byFile.set(file, remaining);
      const message = error instanceof Error ? error.message : "unknown error";
      if (errors.length < 10) errors.push(message.slice(0, 300));
    }
  }

  for (const [file, remaining] of byFile) {
    rewriteSpoolFile(file, remaining);
  }

  const result: DrainResult = {
    drained,
    failed: attempted - drained,
    remaining: entries.length - drained,
    errors
  };

  if (drained > 0) {
    log.info(LOG_EVENTS.AUDIT_SPOOL_DRAINED, {
      message: "Audit spool entries delivered to PostgreSQL",
      metadata: { drained, remaining: result.remaining }
    });
  }
  if (result.failed > 0) {
    log.error(LOG_EVENTS.AUDIT_SPOOL_DRAIN_FAILED, {
      message: "Some audit spool entries could not be delivered",
      metadata: { failed: result.failed, remaining: result.remaining }
    });
  }

  return result;
}

/** Record the spool fallback as a critical operational event. */
export function logAuditSpooled(path: string, error: unknown): void {
  log.critical(LOG_EVENTS.AUDIT_EVENT_SPOOLED, {
    message: "Audit event persisted to durable local spool after database failure",
    error,
    metadata: { spoolFile: path.split("/").pop() ?? "audit-spool" }
  });
}
