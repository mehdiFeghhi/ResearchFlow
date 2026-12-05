import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLogSinkForTests } from "@/lib/logging/sink";
import type { LogRecord } from "@/lib/logging/types";
import { createExtractionLifecycleObserver } from "./extraction-observer";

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

describe("T3-2 extraction lifecycle logging", () => {
  it("logs created/started/succeeded events with structured identifiers", () => {
    const observe = createExtractionLifecycleObserver({ service: "researchflow-worker" });

    observe({
      action: "CREATED",
      workspaceId: "ws_1",
      documentId: "doc_1",
      documentVersionId: "ver_1",
      extractionRunId: "run_1",
      status: "QUEUED",
      outcome: "SUCCESS"
    });
    observe({
      action: "STARTED",
      workspaceId: "ws_1",
      documentId: "doc_1",
      documentVersionId: "ver_1",
      extractionRunId: "run_1",
      previousStatus: "QUEUED",
      status: "RUNNING",
      outcome: "SUCCESS"
    });
    observe({
      action: "SUCCEEDED",
      workspaceId: "ws_1",
      documentId: "doc_1",
      documentVersionId: "ver_1",
      extractionRunId: "run_1",
      previousStatus: "RUNNING",
      status: "SUCCEEDED",
      outcome: "SUCCESS"
    });

    expect(records.map((record) => record.event)).toEqual([
      "EXTRACTION_RUN_CREATED",
      "EXTRACTION_STARTED",
      "EXTRACTION_COMPLETED"
    ]);
    expect(records[1]).toMatchObject({
      level: "INFO",
      category: "DOCUMENT_EXTRACTION",
      subsystem: "EXTRACTION",
      service: "researchflow-worker",
      workspaceId: "ws_1",
      resourceType: "ExtractionRun",
      resourceId: "run_1",
      operation: "STARTED",
      metadata: {
        documentId: "doc_1",
        documentVersionId: "ver_1",
        extractionRunId: "run_1",
        previousStatus: "QUEUED",
        status: "RUNNING"
      }
    });
  });

  it("logs activation with previous and new pointers", () => {
    const observe = createExtractionLifecycleObserver();
    observe({
      action: "ACTIVATED",
      workspaceId: "ws_1",
      documentId: "doc_1",
      documentVersionId: "ver_1",
      extractionRunId: "run_2",
      status: "SUCCEEDED",
      previousActiveExtractionRunId: "run_1",
      activeExtractionRunId: "run_2",
      outcome: "SUCCESS"
    });

    expect(records[0]).toMatchObject({
      event: "EXTRACTION_ACTIVATED",
      outcome: "SUCCESS",
      metadata: {
        previousActiveExtractionRunId: "run_1",
        activeExtractionRunId: "run_2"
      }
    });
  });

  it("logs failure at ERROR level without a raw error payload", () => {
    const observe = createExtractionLifecycleObserver();
    observe({
      action: "FAILED",
      workspaceId: "ws_1",
      documentId: "doc_1",
      documentVersionId: "ver_1",
      extractionRunId: "run_1",
      previousStatus: "RUNNING",
      status: "FAILED",
      outcome: "FAILURE",
      errorCode: "EXTRACTION_RUN_FAILED"
    });

    expect(records[0]).toMatchObject({
      event: "EXTRACTION_FAILED",
      level: "ERROR",
      outcome: "FAILURE",
      metadata: {
        previousStatus: "RUNNING",
        status: "FAILED",
        errorCode: "EXTRACTION_RUN_FAILED"
      }
    });
    expect(JSON.stringify(records[0])).not.toContain("extracted text");
    expect(records[0]).not.toHaveProperty("error");
  });

  it("logs document-version activation as a separate event", () => {
    const observe = createExtractionLifecycleObserver();
    observe({
      action: "VERSION_ACTIVATED",
      workspaceId: "ws_1",
      documentId: "doc_1",
      documentVersionId: "ver_1",
      outcome: "SUCCESS"
    });

    expect(records[0]).toMatchObject({
      event: "DOCUMENT_VERSION_ACTIVATED",
      resourceType: "DocumentVersion",
      resourceId: "ver_1"
    });
  });
});
