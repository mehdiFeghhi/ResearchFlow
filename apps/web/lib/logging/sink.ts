/**
 * Log sinks.
 *
 * Operational records always go to stdout/stderr (the 12-factor default that
 * container log drivers, Loki clients and OpenTelemetry collectors already
 * understand). When LOG_DIR is configured, each process additionally appends
 * to a durable, daily, size-rotated JSONL file. Per-process filenames avoid
 * interleaved lines when the web and worker processes share a volume.
 */
import {
  appendFileSync,
  mkdirSync,
  renameSync,
  statSync
} from "node:fs";
import { readdir, stat, unlink } from "node:fs/promises";
import { basename, join } from "node:path";
import { readLogConfig } from "./config";
import type { LogRecord } from "./types";

export type LogSinkStatus = {
  stdout: "ok";
  file: "ok" | "disabled" | "degraded";
  directoryConfigured: boolean;
  lastError?: string;
};

type TestWriter = (record: LogRecord, line: string) => void;
type LogListener = (record: LogRecord) => void;

const RECENT_LIMIT = 2_000;
const recentRecords: LogRecord[] = [];
const logListeners = new Set<LogListener>();

let testWriter: TestWriter | undefined;
let lastSinkError: string | undefined;
let lastPruneAt = 0;

/** Test seam: capture records without touching stdout or the filesystem. */
export function setLogSinkForTests(writer: TestWriter | undefined): void {
  testWriter = writer;
}

export function getLogSinkStatus(env: Record<string, string | undefined> = process.env): LogSinkStatus {
  const config = readLogConfig(env);
  return {
    stdout: "ok",
    file: config.directory ? (lastSinkError ? "degraded" : "ok") : "disabled",
    directoryConfigured: Boolean(config.directory),
    ...(lastSinkError ? { lastError: lastSinkError } : {})
  };
}

function safeServiceName(service: string): string {
  return service.replace(/[^A-Za-z0-9_-]+/g, "-").slice(0, 60) || "researchflow";
}

function streamPrefix(record: LogRecord): "researchflow" | "security" {
  return record.category === "AUTHORIZATION_SECURITY" ? "security" : "researchflow";
}

function filePathFor(record: LogRecord, directory: string, now: Date): string {
  const date = record.timestamp.slice(0, 10);
  const service = safeServiceName(record.service);
  return join(directory, `${streamPrefix(record)}-${service}-${date}-${process.pid}.jsonl`);
}

function rotateIfNeeded(path: string, incomingBytes: number, maxFileBytes: number): void {
  let size = 0;
  try {
    size = statSync(path).size;
  } catch {
    size = 0;
  }
  if (size === 0) return;
  if (size + incomingBytes <= maxFileBytes) return;
  const rotated = path.replace(/\.jsonl$/, `.${Date.now()}.jsonl`);
  try {
    renameSync(path, rotated);
  } catch {
    // If rotation is impossible, keep appending rather than losing the record.
  }
}

function writeToStream(record: LogRecord, line: string): void {
  const stream = record.level === "ERROR" || record.level === "CRITICAL" ? process.stderr : process.stdout;
  try {
    stream.write(`${line}\n`);
  } catch {
    // A closed stdout/stderr cannot be recovered; never let logging throw into
    // a business request.
  }
}

function recordSinkFailure(error: unknown): void {
  lastSinkError = error instanceof Error ? error.message.slice(0, 300) : "unknown sink failure";
  // Deliberately raw and minimal: a failing file sink must not recurse.
  try {
    process.stderr.write(
      `${JSON.stringify({
        timestamp: new Date().toISOString(),
        level: "ERROR",
        category: "APPLICATION",
        subsystem: "SYSTEM",
        event: "APPLICATION_LOGGING_SINK_DEGRADED",
        message: "Durable log sink write failed; stdout remains available",
        environment: process.env.NODE_ENV ?? "development",
        service: process.env.LOG_SERVICE_NAME ?? "researchflow-web",
        version: "dev",
        metadata: { reason: lastSinkError }
      })}\n`
    );
  } catch {
    // Nothing else is safe to attempt.
  }
}

async function pruneDirectory(directory: string, maxFiles: number): Promise<void> {
  const now = Date.now();
  if (now - lastPruneAt < 60 * 60 * 1000) return;
  lastPruneAt = now;

  try {
    const config = readLogConfig();
    const entries = await readdir(directory, { withFileTypes: true });
    const files = await Promise.all(
      entries
        .filter((entry) => entry.isFile() && /^(researchflow|security)-.+\.jsonl$/.test(entry.name))
        .map(async (entry) => {
          const path = join(directory, entry.name);
          const info = await stat(path).catch(() => null);
          return info ? { path, mtimeMs: info.mtimeMs, size: info.size } : null;
        })
    );

    const valid = files.filter((file): file is { path: string; mtimeMs: number; size: number } => file !== null);
    const security = valid.filter((file) => basename(file.path).startsWith("security-"));
    const operational = valid.filter((file) => !basename(file.path).startsWith("security-"));

    for (const [group, retentionDays] of [
      [operational, config.retentionDays],
      [security, config.securityRetentionDays]
    ] as const) {
      const cutoff = now - retentionDays * 24 * 60 * 60 * 1000;
      const sorted = [...group].sort((a, b) => b.mtimeMs - a.mtimeMs);
      for (const [index, file] of sorted.entries()) {
        if (file.mtimeMs < cutoff || index >= maxFiles) {
          await unlink(file.path).catch(() => undefined);
        }
      }
    }
  } catch {
    // Retention is best-effort; a read-only or mounted volume may reject it.
  }
}

function writeToFile(record: LogRecord, line: string): void {
  const config = readLogConfig();
  if (!config.directory) return;

  try {
    mkdirSync(config.directory, { recursive: true, mode: 0o700 });
    const path = filePathFor(record, config.directory, new Date());
    rotateIfNeeded(path, Buffer.byteLength(line) + 1, config.maxFileBytes);
    appendFileSync(path, `${line}\n`, { encoding: "utf8", mode: 0o600 });
    lastSinkError = undefined;
    void pruneDirectory(config.directory, config.maxFiles);
  } catch (error) {
    recordSinkFailure(error);
  }
}

function rememberRecord(record: LogRecord): void {
  recentRecords.push(record);
  if (recentRecords.length > RECENT_LIMIT) recentRecords.splice(0, recentRecords.length - RECENT_LIMIT);
  for (const listener of logListeners) {
    try {
      listener(record);
    } catch {
      // A monitor subscriber must never break logging.
    }
  }
}

/** Bounded in-process recent records for the live Admin Monitor. */
export function getRecentLogRecords(options: { limit?: number; after?: Date } = {}): LogRecord[] {
  const limit = Math.min(Math.max(options.limit ?? 100, 1), RECENT_LIMIT);
  const afterMs = options.after?.getTime();
  const filtered =
    afterMs === undefined
      ? recentRecords
      : recentRecords.filter((record) => Date.parse(record.timestamp) >= afterMs);
  return filtered.slice(-limit);
}

export function subscribeToLogRecords(listener: LogListener): () => void {
  logListeners.add(listener);
  return () => {
    logListeners.delete(listener);
  };
}

/** Test seam to clear the bounded in-process ring between suites. */
export function clearRecentLogRecordsForTests(): void {
  recentRecords.length = 0;
}

export function writeLogRecord(record: LogRecord): void {
  const line = JSON.stringify(record);
  rememberRecord(record);
  if (testWriter) {
    try {
      testWriter(record, line);
    } catch {
      // Test capture is not a production concern.
    }
    return;
  }

  writeToStream(record, line);
  writeToFile(record, line);
}

export function flushLogsSync(): void {
  // File writes are synchronous, so there is no in-memory queue to flush.
}

/** Test/operator entry point for retention; normal writes prune hourly. */
export async function pruneLogFiles(directory = readLogConfig().directory): Promise<void> {
  if (!directory) return;
  lastPruneAt = 0;
  await pruneDirectory(directory, readLogConfig().maxFiles);
}

export type LogFileInfo = {
  path: string;
  name: string;
  stream: "researchflow" | "security";
  date?: string;
  size: number;
  mtimeMs: number;
};

/** Enumerate durable log files for the bounded query API. */
export async function listLogFiles(directory: string): Promise<LogFileInfo[]> {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  const files = await Promise.all(
    entries
      .filter((entry) => entry.isFile() && /\.jsonl$/.test(entry.name))
      .map(async (entry) => {
        const path = join(directory, entry.name);
        const info = await stat(path).catch(() => null);
        if (!info) return null;
        const dateMatch = /-(\d{4}-\d{2}-\d{2})-\d+(?:\.\d+)?\.jsonl$/.exec(entry.name);
        return {
          path,
          name: entry.name,
          stream: entry.name.startsWith("security-") ? ("security" as const) : ("researchflow" as const),
          ...(dateMatch?.[1] ? { date: dateMatch[1] } : {}),
          size: info.size,
          mtimeMs: info.mtimeMs
        };
      })
  );
  return files.filter((file): file is LogFileInfo => file !== null);
}
