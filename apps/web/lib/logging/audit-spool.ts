/**
 * Durable audit spool: the failure path that keeps critical audit events from
 * silently disappearing.
 *
 * Normal delivery is the append-only PostgreSQL AuditEvent row. If that insert
 * fails (database outage, pool exhaustion, network partition), the complete
 * event payload is fsynced to a local JSONL spool before the caller sees an
 * error. A drain operation replays the spool once the database is healthy.
 *
 * M1 durability guarantees:
 * - Each new spool entry carries a UUID `spoolId`. Drain writes it as the
 *   AuditEvent primary key, so an ambiguous commit (create succeeded but the
 *   process died before the rewrite) is recognized as a duplicate on retry
 *   instead of creating a second copy. Legacy entries without `spoolId` keep
 *   the documented at-least-once behavior.
 * - Writers and the drainer coordinate with short per-file lock directories,
 *   and only one drainer can run at a time (stale locks expire).
 * - Rewrites are fsynced before rename; corrupt lines and failed/undelivered
 *   entries are preserved verbatim rather than dropped.
 */
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
  writeSync
} from "node:fs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { Prisma } from "@prisma/client";
import { createLogger } from "./logger";
import { LOG_EVENTS } from "./types";

const log = createLogger({ category: "USER_ACTIVITY_AUDIT", subsystem: "AUDIT" });

const FILE_LOCK_STALE_MS = 30_000;
const DRAIN_LOCK_STALE_MS = 120_000;
const LOCK_WAIT_MS = 2_000;
const sleeper = new Int32Array(new SharedArrayBuffer(4));

export type SpooledAuditEvent = {
  spooledAt: string;
  spoolId?: string;
  data: Prisma.AuditEventUncheckedCreateInput;
};

export type AuditSpoolClient = {
  auditEvent: {
    create(args: { data: Prisma.AuditEventUncheckedCreateInput }): Promise<unknown>;
  };
};

function sleepSync(ms: number): void {
  if (ms > 0) Atomics.wait(sleeper, 0, 0, ms);
}

function lockDirectory(target: string): string {
  return `${target}.lock`;
}

/**
 * Acquire an atomic mkdir lock. Returns a release callback, or null when the
 * lock is still held by another process after waitMs. A lock older than
 * staleMs is presumed abandoned (e.g. crashed writer/drainer) and removed.
 */
function acquireLock(target: string, waitMs: number, staleMs: number): (() => void) | null {
  const lock = lockDirectory(target);
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      mkdirSync(lock, { mode: 0o700 });
      return () => rmSync(lock, { recursive: true, force: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      try {
        if (Date.now() - statSync(lock).mtimeMs > staleMs) {
          rmSync(lock, { recursive: true, force: true });
          continue;
        }
      } catch {
        // Lock disappeared between mkdir and stat; retry.
        continue;
      }
      if (Date.now() >= deadline) return null;
      sleepSync(20);
    }
  }
}


/** Periodic worker drain interval: default 60s, 0 disables, min enabled 5s. */
export function readAuditSpoolDrainIntervalMs(
  env: Record<string, string | undefined> = process.env
): number {
  const raw = env.AUDIT_SPOOL_DRAIN_INTERVAL_MS;
  if (raw === undefined || raw.trim() === "") return 60_000;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0 || value > 3_600_000) {
    throw new Error("AUDIT_SPOOL_DRAIN_INTERVAL_MS must be an integer between 0 and 3600000");
  }
  return value === 0 ? 0 : Math.max(value, 5_000);
}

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
  const entry: SpooledAuditEvent = {
    spooledAt: now.toISOString(),
    spoolId: randomUUID(),
    data
  };
  const line = Buffer.from(`${JSON.stringify(entry)}\n`, "utf8");

  const release = acquireLock(path, LOCK_WAIT_MS, FILE_LOCK_STALE_MS);
  if (!release) {
    throw new Error("Audit spool file is locked by another process");
  }
  try {
    const descriptor = openSync(path, "a", 0o600);
    try {
      writeSync(descriptor, line, 0, line.length, null);
      fsyncSync(descriptor);
    } finally {
      closeSync(descriptor);
    }
  } finally {
    release();
  }
  return path;
}

type SpoolFileEntry = {
  file: string;
  entry: SpooledAuditEvent;
};

type SpoolLine = {
  raw: string;
  entry: SpooledAuditEvent | null;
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

function parseSpoolLine(raw: string): SpoolLine {
  try {
    const parsed = JSON.parse(raw) as SpooledAuditEvent;
    if (parsed?.data && typeof parsed.data === "object") {
      return { raw, entry: parsed };
    }
  } catch {
    // Preserve corrupt lines verbatim.
  }
  return { raw, entry: null };
}

function readSpoolFileLines(file: string): SpoolLine[] {
  let content: string;
  try {
    content = readFileSync(file, "utf8");
  } catch {
    return [];
  }
  return content
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map(parseSpoolLine);
}

export function readAuditSpool(directory = auditSpoolDirectory()): SpoolFileEntry[] {
  const entries: SpoolFileEntry[] = [];
  for (const file of spoolFiles(directory)) {
    for (const line of readSpoolFileLines(file)) {
      if (line.entry) entries.push({ file, entry: line.entry });
    }
  }
  return entries;
}

export function getAuditSpoolBacklog(directory = auditSpoolDirectory()): number {
  return readAuditSpool(directory).length;
}

function rewriteSpoolLines(file: string, remainingRawLines: string[]): void {
  if (remainingRawLines.length === 0) {
    try {
      unlinkSync(file);
    } catch {
      // Already gone.
    }
    return;
  }
  const temporary = `${file}.tmp-${process.pid}`;
  const body = `${remainingRawLines.join("\n")}\n`;
  const descriptor = openSync(temporary, "w", 0o600);
  try {
    const buffer = Buffer.from(body, "utf8");
    writeSync(descriptor, buffer, 0, buffer.length, null);
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
  renameSync(temporary, file);
}

export type DrainResult = {
  drained: number;
  deduplicated: number;
  failed: number;
  remaining: number;
  errors: string[];
};

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: string }).code === "P2002"
  );
}

/**
 * Replay spooled audit events into PostgreSQL. Successful and already-committed
 * (duplicate primary key) entries are removed from the spool; failed, corrupt
 * and unattempted lines remain intact. Only one drainer runs at a time; each
 * file is locked against concurrent writers while it is processed and rewritten.
 */
export async function drainAuditSpool(
  client: AuditSpoolClient,
  options: { directory?: string; limit?: number } = {}
): Promise<DrainResult> {
  const directory = options.directory ?? auditSpoolDirectory();
  const limit = Math.min(Math.max(options.limit ?? 1_000, 1), 10_000);
  const files = spoolFiles(directory);
  const empty: DrainResult = {
    drained: 0,
    deduplicated: 0,
    failed: 0,
    remaining: 0,
    errors: []
  };
  if (files.length === 0) return empty;

  const releaseDrain = acquireLock(join(directory, "audit-spool-drain"), 0, DRAIN_LOCK_STALE_MS);
  if (!releaseDrain) {
    return {
      ...empty,
      remaining: getAuditSpoolBacklog(directory),
      errors: ["audit spool drain already in progress"]
    };
  }

  try {
    let totalEntries = 0;
    let attempted = 0;
    let drained = 0;
    let deduplicated = 0;
    const errors: string[] = [];

    for (const file of files) {
      const releaseFile = acquireLock(file, LOCK_WAIT_MS, FILE_LOCK_STALE_MS);
      if (!releaseFile) {
        if (errors.length < 10) errors.push(`spool file is locked by another process: ${basename(file)}`);
        for (const line of readSpoolFileLines(file)) {
          if (line.entry) totalEntries += 1;
        }
        continue;
      }
      try {
        const lines = readSpoolFileLines(file);
        const remaining: string[] = [];
        for (const line of lines) {
          if (!line.entry) {
            // Corrupt line: keep it verbatim so no raw data disappears.
            remaining.push(line.raw);
            continue;
          }
          totalEntries += 1;
          if (attempted >= limit) {
            remaining.push(line.raw);
            continue;
          }
          attempted += 1;
          const entry = line.entry;
          try {
            const data: Prisma.AuditEventUncheckedCreateInput = entry.spoolId
              ? { ...entry.data, id: entry.spoolId }
              : entry.data;
            await client.auditEvent.create({ data });
            drained += 1;
          } catch (error) {
            if (entry.spoolId && isUniqueViolation(error)) {
              // Ambiguous previous commit: the deterministic id is already
              // present, so deliver exactly once instead of duplicating.
              deduplicated += 1;
            } else {
              remaining.push(line.raw);
              const message = error instanceof Error ? error.message : "unknown error";
              if (errors.length < 10) errors.push(message.slice(0, 300));
            }
          }
        }
        rewriteSpoolLines(file, remaining);
      } finally {
        releaseFile();
      }
    }

    const failed = attempted - drained - deduplicated;
    const result: DrainResult = {
      drained,
      deduplicated,
      failed,
      remaining: totalEntries - drained - deduplicated,
      errors
    };

    if (drained > 0 || deduplicated > 0) {
      log.info(LOG_EVENTS.AUDIT_SPOOL_DRAINED, {
        message: "Audit spool entries delivered to PostgreSQL",
        metadata: {
          drained,
          deduplicated,
          remaining: result.remaining
        }
      });
    }
    if (failed > 0 || errors.length > 0) {
      log.error(LOG_EVENTS.AUDIT_SPOOL_DRAIN_FAILED, {
        message: "Some audit spool entries could not be delivered",
        metadata: { failed, remaining: result.remaining, errors: errors.slice(0, 3) }
      });
    }
    return result;
  } finally {
    releaseDrain();
  }
}

/** Record the spool fallback as a critical operational event. */
export function logAuditSpooled(path: string, error: unknown): void {
  log.critical(LOG_EVENTS.AUDIT_EVENT_SPOOLED, {
    message: "Audit event persisted to durable local spool after database failure",
    error,
    metadata: { spoolFile: path.split("/").pop() ?? "audit-spool" }
  });
}
