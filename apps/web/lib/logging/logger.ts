/**
 * Canonical structured logger. All application code should use this module
 * (directly or through a subsystem-specific child logger) instead of
 * console.log / console.error.
 */
import { getLogContext } from "./context";
import { readLogConfig, shouldLog } from "./config";
import { outcomeForError, serializeError } from "./errors";
import { redactMetadata } from "./redact";
import { writeLogRecord } from "./sink";
import type {
  LogCategory,
  LogContext,
  LogEvent,
  LogInput,
  LogLevel,
  LogMetadata,
  LogRecord,
  LogSubsystem
} from "./types";

export type LoggerDefaults = {
  service?: string;
  category?: LogCategory;
  subsystem?: LogSubsystem;
  metadata?: LogMetadata;
};

type EventInput = Omit<LogInput, "event" | "level">;

export type Logger = {
  log(input: LogInput): void;
  debug(event: LogEvent, input?: EventInput): void;
  info(event: LogEvent, input?: EventInput): void;
  warn(event: LogEvent, input?: EventInput): void;
  error(event: LogEvent, input?: EventInput): void;
  critical(event: LogEvent, input?: EventInput): void;
  child(defaults: LoggerDefaults): Logger;
};

function firstDefined<T>(...values: (T | undefined)[]): T | undefined {
  return values.find((value) => value !== undefined && value !== null && value !== "");
}

function humanize(event: string): string {
  if (!event) return "Unknown event";
  const text = event.toLowerCase().replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function cleanText(value: string, max: number): string {
  const trimmed = value.trim();
  return trimmed.length > max ? `${trimmed.slice(0, max)}…[truncated]` : trimmed;
}

/**
 * Pure record builder (exported for deterministic tests). Correlation fields
 * from AsyncLocalStorage are merged first; an explicit input field wins.
 */
export function buildLogRecord(
  input: LogInput,
  options: { defaults?: LoggerDefaults; context?: LogContext; now?: Date; env?: Record<string, string | undefined> } = {}
): LogRecord {
  const config = readLogConfig(options.env);
  const defaults = options.defaults ?? {};
  const context = options.context ?? getLogContext();
  const level: LogLevel = input.level ?? "INFO";
  const event = cleanText(input.event || "UNKNOWN_EVENT", 120);
  const error = input.error === undefined ? undefined : serializeError(input.error, { includeStack: config.includeStacks });
  const outcome = input.outcome ?? (error ? outcomeForError(input.error) : undefined);
  const durationMs =
    typeof input.durationMs === "number" && Number.isFinite(input.durationMs)
      ? Math.max(0, Math.round(input.durationMs))
      : undefined;
  const metadata = redactMetadata({ ...(defaults.metadata ?? {}), ...(input.metadata ?? {}) });

  const record: LogRecord = {
    timestamp: (options.now ?? new Date()).toISOString(),
    level,
    category: input.category ?? defaults.category ?? "APPLICATION",
    subsystem: input.subsystem ?? defaults.subsystem ?? "SYSTEM",
    event,
    message: cleanText(input.message ?? humanize(event), 1_000),
    environment: config.environment,
    service: firstDefined(input.service, defaults.service, config.service) ?? "researchflow-web",
    version: firstDefined(input.version, config.version) ?? "dev"
  };

  const contextFields: LogContext = {
    requestId: firstDefined(input.requestId, context.requestId),
    traceId: firstDefined(input.traceId, context.traceId),
    spanId: firstDefined(input.spanId, context.spanId),
    jobId: firstDefined(input.jobId, context.jobId),
    userId: firstDefined(input.userId, context.userId),
    workspaceId: firstDefined(input.workspaceId, context.workspaceId),
    resourceType: firstDefined(input.resourceType, context.resourceType),
    resourceId: firstDefined(input.resourceId, context.resourceId),
    operation: firstDefined(input.operation, context.operation)
  };

  for (const [key, value] of Object.entries(contextFields)) {
    if (value !== undefined) (record as Record<string, unknown>)[key] = value;
  }
  if (outcome) record.outcome = outcome;
  if (durationMs !== undefined) record.durationMs = durationMs;
  if (error) record.error = error;
  if (metadata) record.metadata = metadata;

  return record;
}

export function createLogger(defaults: LoggerDefaults = {}): Logger {
  const emit = (level: LogLevel, event: LogEvent, input: EventInput = {}): void => {
    const config = readLogConfig();
    if (!shouldLog(config.level, level)) return;
    const record = buildLogRecord({ ...input, event, level }, { defaults });
    writeLogRecord(record);
  };

  return {
    log(input) {
      const config = readLogConfig();
      if (!shouldLog(config.level, input.level ?? "INFO")) return;
      writeLogRecord(buildLogRecord(input, { defaults }));
    },
    debug: (event, input) => emit("DEBUG", event, input),
    info: (event, input) => emit("INFO", event, input),
    warn: (event, input) => emit("WARN", event, input),
    error: (event, input) => emit("ERROR", event, input),
    critical: (event, input) => emit("CRITICAL", event, input),
    child(childDefaults) {
      return createLogger({
        ...defaults,
        ...childDefaults,
        metadata: { ...(defaults.metadata ?? {}), ...(childDefaults.metadata ?? {}) }
      });
    }
  };
}

/** Default application logger. Subsystem modules should use child loggers. */
export const logger = createLogger();
