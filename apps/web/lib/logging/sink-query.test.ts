import { mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildLogRecord } from "./logger";
import { queryOperationalLogs } from "./query";
import { listLogFiles, pruneLogFiles, setLogSinkForTests, writeLogRecord } from "./sink";
import type { LogInput, LogRecord } from "./types";

const originalEnv = { ...process.env };
let directory: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "researchflow-log-test-"));
  Object.assign(process.env, { NODE_ENV: "production" });
  process.env.LOG_DIR = directory;
  process.env.LOG_LEVEL = "DEBUG";
  process.env.LOG_MAX_FILE_BYTES = String(2 * 1024 * 1024);
  process.env.LOG_RETENTION_DAYS = "14";
  process.env.LOG_SECURITY_RETENTION_DAYS = "90";
  setLogSinkForTests(undefined);
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
  process.env = { ...originalEnv };
});

function record(input: LogInput, now = new Date()): LogRecord {
  return buildLogRecord(input, {
    now,
    env: { ...process.env, LOG_SERVICE_NAME: "researchflow-api" }
  });
}

describe("durable JSONL sink and bounded query API", () => {
  it("writes restart-durable records and queries them without scanning an external service", async () => {
    const now = new Date();
    writeLogRecord(
      record(
        {
          event: "PRIVATE_PDF_STORAGE_FAILED",
          level: "ERROR",
          category: "FILE_STORAGE",
          subsystem: "PDF_STORAGE",
          message: "Private PDF storage operation failed",
          traceId: "a".repeat(32),
          requestId: "req_1",
          userId: "u1",
          workspaceId: "w1",
          resourceType: "Paper",
          resourceId: "p1",
          operation: "storePrivatePdf",
          outcome: "FAILURE",
          error: Object.assign(new Error("storage missing"), { code: "STORAGE_BACKEND_UNAVAILABLE" }),
          metadata: { backend: "s3" }
        },
        now
      )
    );
    writeLogRecord(
      record(
        {
          event: "INGESTION_COMPLETED",
          level: "INFO",
          category: "DOCUMENT_INGESTION",
          subsystem: "INGESTION",
          message: "PDF ingestion completed",
          traceId: "a".repeat(32),
          requestId: "req_1",
          userId: "u1",
          workspaceId: "w1",
          resourceType: "Paper",
          resourceId: "p1",
          outcome: "SUCCESS"
        },
        new Date(now.getTime() + 1)
      )
    );

    const files = await listLogFiles(directory);
    expect(files).toHaveLength(1);
    expect(files[0]?.stream).toBe("researchflow");

    // A fresh query call only reads the files on disk: no in-memory state.
    const byTrace = await queryOperationalLogs(
      { traceId: "a".repeat(32), from: new Date(now.getTime() - 60_000), to: new Date(now.getTime() + 60_000) },
      { directory }
    );
    expect(byTrace.records).toHaveLength(2);
    expect(byTrace.records[0]?.event).toBe("INGESTION_COMPLETED");
    expect(byTrace.truncated).toBe(false);

    const failures = await queryOperationalLogs({ outcome: "FAILURE" }, { directory });
    expect(failures.records).toHaveLength(1);
    expect(failures.records[0]?.error?.code).toBe("STORAGE_BACKEND_UNAVAILABLE");

    const errorCode = await queryOperationalLogs({ errorCode: "STORAGE_BACKEND_UNAVAILABLE" }, { directory });
    expect(errorCode.records.map((entry) => entry.event)).toEqual(["PRIVATE_PDF_STORAGE_FAILED"]);
  });

  it("routes security events to a separate retention stream", async () => {
    writeLogRecord(
      record({
        event: "AUTHZ_ACCESS_DENIED",
        level: "WARN",
        category: "AUTHORIZATION_SECURITY",
        subsystem: "AUTHORIZATION",
        message: "Workspace access denied",
        outcome: "DENIED",
        workspaceId: "w1"
      })
    );
    const files = await listLogFiles(directory);
    expect(files.map((file) => file.stream)).toEqual(["security"]);
  });

  it("rotates files by size and applies retention per stream", async () => {
    process.env.LOG_MAX_FILE_BYTES = "4096";
    for (let index = 0; index < 12; index += 1) {
      writeLogRecord(
        record({
          event: "HTTP_REQUEST_COMPLETED",
          message: `request ${index} ${"x".repeat(800)}`,
          category: "HTTP_API",
          subsystem: "API"
        })
      );
    }
    const rotated = await listLogFiles(directory);
    expect(rotated.length).toBeGreaterThan(1);

    const oldFile = join(directory, "security-researchflow-api-2020-01-01-1.jsonl");
    writeFileSync(oldFile, "{}\n", "utf8");
    const old = new Date("2020-01-01T00:00:00.000Z");
    utimesSync(oldFile, old, old);
    await pruneLogFiles(directory);
    expect(readdirSync(directory)).not.toContain("security-researchflow-api-2020-01-01-1.jsonl");
  });

  it("returns an explicit unavailable source when no directory is configured", async () => {
    const result = await queryOperationalLogs({}, { directory: null });
    expect(result.source).toBe("unavailable");
    expect(result.directoryConfigured).toBe(false);
    expect(result.records).toEqual([]);
  });
});
