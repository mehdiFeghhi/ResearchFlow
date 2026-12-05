/**
 * Environment-aware logging configuration. Every value has a safe default and
 * is parsed defensively: a malformed observability variable must never prevent
 * the application from starting.
 */
import { resolve } from "node:path";
import { LOG_LEVELS, type LogLevel } from "./types";

export type LogConfig = {
  level: LogLevel;
  service: string;
  version: string;
  environment: string;
  includeStacks: boolean;
  /** Absolute directory for durable JSONL files, or null for stdout only. */
  directory: string | null;
  maxFileBytes: number;
  retentionDays: number;
  securityRetentionDays: number;
  maxFiles: number;
  slowRequestMs: number;
};

function integer(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) return fallback;
  return value;
}

function boolean(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined || raw.trim() === "") return fallback;
  return raw.toLowerCase() === "true" || raw === "1";
}

function defaultLevel(environment: string): LogLevel {
  if (environment === "test") return "ERROR";
  if (environment === "production") return "INFO";
  return "DEBUG";
}

export function readLogConfig(env: Record<string, string | undefined> = process.env): LogConfig {
  const environment = env.NODE_ENV ?? "development";
  const requestedLevel = (env.LOG_LEVEL ?? "").toUpperCase() as LogLevel;
  const level = LOG_LEVELS.includes(requestedLevel) ? requestedLevel : defaultLevel(environment);

  const persistence = (env.LOG_PERSISTENCE ?? "").toLowerCase();
  const configuredDirectory = env.LOG_DIR?.trim();
  const directory =
    persistence === "stdout" || persistence === "false"
      ? null
      : configuredDirectory
        ? resolve(configuredDirectory)
        : persistence === "file"
          ? resolve("./logs")
          : null;

  return {
    level,
    service: env.LOG_SERVICE_NAME?.trim() || "researchflow-web",
    version: env.APP_VERSION?.trim() || env.npm_package_version?.trim() || "dev",
    environment,
    includeStacks: boolean(env.LOG_INCLUDE_STACKS, environment !== "production"),
    directory,
    maxFileBytes: integer(env.LOG_MAX_FILE_BYTES, 50 * 1024 * 1024, 4 * 1024, 1024 * 1024 * 1024),
    retentionDays: integer(env.LOG_RETENTION_DAYS, 14, 1, 3650),
    securityRetentionDays: integer(env.LOG_SECURITY_RETENTION_DAYS, 90, 1, 3650),
    maxFiles: integer(env.LOG_MAX_FILES, 200, 5, 10_000),
    slowRequestMs: integer(env.SLOW_REQUEST_MS, 2_000, 100, 600_000)
  };
}

export function levelWeight(level: LogLevel): number {
  return LOG_LEVELS.indexOf(level);
}

export function shouldLog(configured: LogLevel, actual: LogLevel): boolean {
  return levelWeight(actual) >= levelWeight(configured);
}
