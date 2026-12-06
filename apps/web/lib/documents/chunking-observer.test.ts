import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLogSinkForTests } from "@/lib/logging/sink";
import type { LogRecord } from "@/lib/logging/types";
import { createChunkLifecycleObserver } from "./chunking-observer";

const originalEnv = { ...process.env };
let records: LogRecord[] = [];

beforeEach(() => {
  records = [];
  setLogSinkForTests((record) => records.push(record));
  Object.assign(process.env, { NODE_ENV: "test" });
  process.env.LOG_LEVEL = "DEBUG";
});

afterEach(() => {
  setLogSinkForTests(undefined);
  process.env = { ...originalEnv };
});

describe("T3-3 chunk lifecycle logging", () => {
  it("logs created/ready events with structured identifiers and counts", () => {
    const observe = createChunkLifecycleObserver({ service: "researchflow-worker" });

    observe({
      action: "CREATED",
      workspaceId: "ws_1",
      documentId: "doc_1",
      documentVersionId: "ver_1",
      chunkSetId: "set_1",
      extractionRunId: "run_1",
      status: "BUILDING",
      outcome: "SUCCESS"
    });
    observe({
      action: "READY",
      workspaceId: "ws_1",
      documentId: "doc_1",
      documentVersionId: "ver_1",
      chunkSetId: "set_1",
      extractionRunId: "run_1",
      previousStatus: "BUILDING",
      status: "READY",
      chunkCount: 12,
      outcome: "SUCCESS"
    });

    expect(records.map((record) => record.event)).toEqual([
      "CHUNK_SET_CREATED",
      "CHUNK_SET_READY"
    ]);
    expect(records[1]).toMatchObject({
      level: "INFO",
      category: "DOCUMENT_EXTRACTION",
      subsystem: "EXTRACTION",
      service: "researchflow-worker",
      workspaceId: "ws_1",
      resourceType: "ChunkSet",
      resourceId: "set_1",
      operation: "READY",
      metadata: {
        documentId: "doc_1",
        documentVersionId: "ver_1",
        chunkSetId: "set_1",
        extractionRunId: "run_1",
        previousStatus: "BUILDING",
        status: "READY",
        chunkCount: 12
      }
    });
  });

  it("logs activation with previous and new pointers", () => {
    const observe = createChunkLifecycleObserver();
    observe({
      action: "ACTIVATED",
      workspaceId: "ws_1",
      documentId: "doc_1",
      documentVersionId: "ver_1",
      chunkSetId: "set_2",
      extractionRunId: "run_1",
      status: "READY",
      previousActiveChunkSetId: "set_1",
      activeChunkSetId: "set_2",
      outcome: "SUCCESS"
    });

    expect(records[0]).toMatchObject({
      event: "CHUNK_SET_ACTIVATED",
      outcome: "SUCCESS",
      metadata: {
        previousActiveChunkSetId: "set_1",
        activeChunkSetId: "set_2"
      }
    });
  });

  it("logs failure at ERROR level without a raw error payload", () => {
    const observe = createChunkLifecycleObserver();
    observe({
      action: "FAILED",
      workspaceId: "ws_1",
      documentId: "doc_1",
      documentVersionId: "ver_1",
      chunkSetId: "set_1",
      extractionRunId: "run_1",
      previousStatus: "BUILDING",
      status: "FAILED",
      outcome: "FAILURE",
      errorCode: "CHUNK_SET_FAILED"
    });

    expect(records[0]).toMatchObject({
      event: "CHUNK_SET_FAILED",
      level: "ERROR",
      outcome: "FAILURE",
      metadata: {
        previousStatus: "BUILDING",
        status: "FAILED",
        errorCode: "CHUNK_SET_FAILED"
      }
    });
    expect(records[0]).not.toHaveProperty("error");
    expect(JSON.stringify(records[0])).not.toContain("chunk text");
  });
});
