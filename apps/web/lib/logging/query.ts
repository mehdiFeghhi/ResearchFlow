/**
 * Bounded operational-log query API for the future admin dashboard.
 *
 * The file sink guarantees restart durability without adding a database table
 * or an external observability stack. Queries are deliberately bounded by a
 * time range, a file count, a scanned-line budget and a page size so a
 * dashboard request can never walk the entire retention history.
 */
import { readFile } from "node:fs/promises";
import { readLogConfig } from "./config";
import { listLogFiles } from "./sink";
import { LOG_LEVELS, type LogCategory, type LogLevel, type LogRecord, type LogSubsystem } from "./types";

const DEFAULT_RANGE_MS = 24 * 60 * 60 * 1000;
const MAX_RANGE_MS = 31 * 24 * 60 * 60 * 1000;
const MAX_LIMIT = 500;
const MAX_OFFSET = 10_000;
const MAX_SCANNED_LINES = 250_000;
const MAX_FILE_BYTES = 96 * 1024 * 1024;

export type LogQuery = {
  from?: Date | string;
  to?: Date | string;
  level?: LogLevel;
  minLevel?: LogLevel;
  category?: LogCategory;
  subsystem?: LogSubsystem;
  event?: string;
  userId?: string;
  workspaceId?: string;
  resourceType?: string;
  resourceId?: string;
  requestId?: string;
  traceId?: string;
  jobId?: string;
  outcome?: string;
  success?: boolean;
  errorCode?: string;
  search?: string;
  limit?: number;
  offset?: number;
};

export type LogQueryResult = {
  records: LogRecord[];
  source: "file" | "unavailable";
  directoryConfigured: boolean;
  scannedLines: number;
  filesScanned: number;
  truncated: boolean;
  limit: number;
  offset: number;
};

function parseDate(value: Date | string | undefined, fallback: Date): Date {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === "string") {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return fallback;
}

function normalizeRange(query: LogQuery): { from: Date; to: Date; truncatedRange: boolean } {
  const now = new Date();
  const defaultFrom = new Date(now.getTime() - DEFAULT_RANGE_MS);
  let from = parseDate(query.from, defaultFrom);
  let to = parseDate(query.to, now);
  if (from > to) [from, to] = [to, from];
  const truncatedRange = to.getTime() - from.getTime() > MAX_RANGE_MS;
  if (truncatedRange) from = new Date(to.getTime() - MAX_RANGE_MS);
  return { from, to, truncatedRange };
}

function levelAtLeast(recordLevel: LogLevel, minimum: LogLevel): boolean {
  return LOG_LEVELS.indexOf(recordLevel) >= LOG_LEVELS.indexOf(minimum);
}

function matches(record: LogRecord, query: LogQuery, from: Date, to: Date): boolean {
  const timestamp = Date.parse(record.timestamp);
  if (!Number.isFinite(timestamp) || timestamp < from.getTime() || timestamp > to.getTime()) return false;
  if (query.level && record.level !== query.level) return false;
  if (query.minLevel && !levelAtLeast(record.level, query.minLevel)) return false;
  if (query.category && record.category !== query.category) return false;
  if (query.subsystem && record.subsystem !== query.subsystem) return false;
  if (query.event && record.event !== query.event) return false;
  if (query.userId && record.userId !== query.userId) return false;
  if (query.workspaceId && record.workspaceId !== query.workspaceId) return false;
  if (query.resourceType && record.resourceType !== query.resourceType) return false;
  if (query.resourceId && record.resourceId !== query.resourceId) return false;
  if (query.requestId && record.requestId !== query.requestId) return false;
  if (query.traceId && record.traceId !== query.traceId) return false;
  if (query.jobId && record.jobId !== query.jobId) return false;
  if (query.outcome && record.outcome !== query.outcome) return false;
  if (query.errorCode && record.error?.code !== query.errorCode) return false;
  if (query.success !== undefined) {
    const succeeded = record.outcome ? record.outcome === "SUCCESS" || record.outcome === "PARTIAL" : !record.error;
    if (succeeded !== query.success) return false;
  }
  if (query.search) {
    const needle = query.search.toLowerCase();
    const haystack = `${record.message} ${record.event} ${JSON.stringify(record.metadata ?? {})}`.toLowerCase();
    if (!haystack.includes(needle)) return false;
  }
  return true;
}

function fileOverlaps(fileDate: string | undefined, from: Date, to: Date): boolean {
  if (!fileDate) return true;
  const fromDate = from.toISOString().slice(0, 10);
  const toDate = to.toISOString().slice(0, 10);
  return fileDate >= fromDate && fileDate <= toDate;
}

export async function queryOperationalLogs(
  query: LogQuery = {},
  options: { directory?: string | null } = {}
): Promise<LogQueryResult> {
  const config = readLogConfig();
  const directory = options.directory === undefined ? config.directory : options.directory;
  const limit = Math.min(Math.max(Math.trunc(query.limit ?? 100), 1), MAX_LIMIT);
  const offset = Math.min(Math.max(Math.trunc(query.offset ?? 0), 0), MAX_OFFSET);
  const { from, to, truncatedRange } = normalizeRange(query);

  if (!directory) {
    return {
      records: [],
      source: "unavailable",
      directoryConfigured: false,
      scannedLines: 0,
      filesScanned: 0,
      truncated: false,
      limit,
      offset
    };
  }

  const allFiles = await listLogFiles(directory);
  const files = allFiles
    .filter((file) => fileOverlaps(file.date, from, to))
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "") || b.mtimeMs - a.mtimeMs)
    .slice(0, 500);

  const collected: LogRecord[] = [];
  let scannedLines = 0;
  let truncated = truncatedRange;

  for (const file of files) {
    if (collected.length >= offset + limit) break;
    if (file.size > MAX_FILE_BYTES) {
      truncated = true;
      continue;
    }
    let content: string;
    try {
      content = await readFile(file.path, "utf8");
    } catch {
      truncated = true;
      continue;
    }
    const lines = content.split("\n");
    // Files are append-only; walk newest entries first so pagination is stable.
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      const line = lines[index];
      if (!line) continue;
      scannedLines += 1;
      if (scannedLines > MAX_SCANNED_LINES) {
        truncated = true;
        break;
      }
      let record: LogRecord;
      try {
        record = JSON.parse(line) as LogRecord;
      } catch {
        continue;
      }
      if (matches(record, query, from, to)) collected.push(record);
      if (collected.length >= offset + limit) break;
    }
    if (scannedLines > MAX_SCANNED_LINES) break;
  }

  return {
    records: collected.slice(offset, offset + limit),
    source: "file",
    directoryConfigured: true,
    scannedLines,
    filesScanned: files.length,
    truncated,
    limit,
    offset
  };
}
