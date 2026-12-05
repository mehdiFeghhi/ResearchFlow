import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runWithLogContext } from "./context";
import { buildLogRecord, createLogger } from "./logger";
import { setLogSinkForTests } from "./sink";
import type { LogRecord } from "./types";

const originalEnv = { ...process.env };
let records: LogRecord[] = [];

beforeEach(() => {
  records = [];
  setLogSinkForTests((record) => records.push(record));
  Object.assign(process.env, { NODE_ENV: "test" });
  process.env.LOG_LEVEL = "DEBUG";
  process.env.LOG_INCLUDE_STACKS = "false";
});

afterEach(() => {
  setLogSinkForTests(undefined);
  process.env = { ...originalEnv };
});

describe("canonical logger", () => {
  it("emits the canonical schema with correlation, duration and structured error", () => {
    const logger = createLogger({ category: "FILE_STORAGE", subsystem: "PDF_STORAGE", service: "researchflow-api" });
    runWithLogContext(
      {
        requestId: "req_1",
        traceId: "a".repeat(32),
        spanId: "b".repeat(16),
        userId: "u1",
        workspaceId: "w1",
        resourceType: "Paper",
        resourceId: "p1",
        operation: "storePrivatePdf"
      },
      () => {
        const error = Object.assign(new Error("Private storage verification failed"), {
          code: "STORAGE_BACKEND_UNAVAILABLE"
        });
        logger.error("PRIVATE_PDF_STORAGE_FAILED", {
          message: "Private PDF storage operation failed",
          durationMs: 1240.6,
          error,
          metadata: { backend: "s3", apiKey: "sk-secret" }
        });
      }
    );

    expect(records).toHaveLength(1);
    const record = records[0]!;
    expect(record).toMatchObject({
      level: "ERROR",
      category: "FILE_STORAGE",
      subsystem: "PDF_STORAGE",
      event: "PRIVATE_PDF_STORAGE_FAILED",
      message: "Private PDF storage operation failed",
      environment: "test",
      service: "researchflow-api",
      version: "dev",
      outcome: "FAILURE",
      requestId: "req_1",
      traceId: "a".repeat(32),
      spanId: "b".repeat(16),
      userId: "u1",
      workspaceId: "w1",
      resourceType: "Paper",
      resourceId: "p1",
      operation: "storePrivatePdf",
      durationMs: 1241,
      metadata: { backend: "s3", apiKey: "[REDACTED]" },
      error: {
        code: "STORAGE_BACKEND_UNAVAILABLE",
        type: "Error",
        category: "INFRASTRUCTURE",
        retryable: "UNKNOWN"
      }
    });
    expect(Date.parse(record.timestamp)).not.toBeNaN();
    expect(record.error?.stack).toBeUndefined();
  });

  it("includes stacks only when explicitly enabled, still redacted", () => {
    process.env.LOG_INCLUDE_STACKS = "true";
    const logger = createLogger({ service: "researchflow-api" });
    logger.error("APPLICATION_UNEXPECTED_EXCEPTION", {
      message: "boom",
      error: new Error("failed with Bearer sk-abcdef123456")
    });
    expect(records[0]?.error?.stack).toContain("Error");
    expect(records[0]?.error?.stack).not.toContain("sk-abcdef123456");
  });

  it("respects the configured minimum level", () => {
    process.env.LOG_LEVEL = "ERROR";
    const logger = createLogger({});
    logger.info("HTTP_REQUEST_STARTED", { message: "ignored" });
    logger.error("HTTP_REQUEST_FAILED", { message: "kept" });
    expect(records.map((record) => record.event)).toEqual(["HTTP_REQUEST_FAILED"]);
  });

  it("builds deterministic records when given a clock", () => {
    const record = buildLogRecord(
      { event: "HTTP_REQUEST_COMPLETED", message: "done", durationMs: 12, outcome: "SUCCESS" },
      {
        context: { requestId: "req_1", traceId: "t1" },
        now: new Date("2026-12-03T20:30:00.000Z"),
        env: { NODE_ENV: "production", LOG_SERVICE_NAME: "researchflow-api", APP_VERSION: "1.2.3" }
      }
    );
    expect(record.timestamp).toBe("2026-12-03T20:30:00.000Z");
    expect(record.environment).toBe("production");
    expect(record.service).toBe("researchflow-api");
    expect(record.version).toBe("1.2.3");
    expect(record.category).toBe("APPLICATION");
    expect(record.subsystem).toBe("SYSTEM");
  });
});
