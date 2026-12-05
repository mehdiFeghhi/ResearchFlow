import { describe, expect, it } from "vitest";
import {
  EXTRACTION_RUN_STATUSES,
  ExtractionLifecycleError,
  assertExtractionRunActivatable,
  assertExtractionRunTransition,
  canActivateExtractionRun,
  canTransitionExtractionRun,
  isExtractionRunStatus,
  isExtractionRunTerminal,
  sanitizeExtractionError,
  type ExtractionRunStatus
} from "../src/extraction-lifecycle";

describe("T3-2 ExtractionRun state machine", () => {
  it("keeps the documented status vocabulary", () => {
    expect(EXTRACTION_RUN_STATUSES).toEqual(["QUEUED", "RUNNING", "SUCCEEDED", "FAILED"]);
  });

  it("allows only documented transitions", () => {
    expect(canTransitionExtractionRun("QUEUED", "RUNNING")).toBe(true);
    expect(canTransitionExtractionRun("QUEUED", "FAILED")).toBe(true);
    expect(canTransitionExtractionRun("RUNNING", "SUCCEEDED")).toBe(true);
    expect(canTransitionExtractionRun("RUNNING", "FAILED")).toBe(true);
    expect(canTransitionExtractionRun("FAILED", "RUNNING")).toBe(false);

    expect(canTransitionExtractionRun("QUEUED", "SUCCEEDED")).toBe(false);
    expect(canTransitionExtractionRun("FAILED", "SUCCEEDED")).toBe(false);
    expect(canTransitionExtractionRun("SUCCEEDED", "RUNNING")).toBe(false);
    expect(canTransitionExtractionRun("SUCCEEDED", "FAILED")).toBe(false);
    expect(canTransitionExtractionRun("RUNNING", "QUEUED")).toBe(false);
    expect(canTransitionExtractionRun("FAILED", "QUEUED")).toBe(false);
  });

  it("throws a typed error for an invalid transition", () => {
    expect(() => assertExtractionRunTransition("FAILED", "SUCCEEDED")).toThrow(ExtractionLifecycleError);
    expect(() => assertExtractionRunTransition("FAILED", "SUCCEEDED")).toThrow(
      /FAILED -> SUCCEEDED/
    );
    expect(() => assertExtractionRunTransition("FAILED", "RUNNING")).toThrow(
      /FAILED -> RUNNING/
    );
    expect(() => assertExtractionRunTransition("RUNNING", "SUCCEEDED")).not.toThrow();
  });

  it("treats SUCCEEDED and FAILED as terminal; retry is a new run", () => {
    expect(isExtractionRunTerminal("SUCCEEDED")).toBe(true);
    expect(isExtractionRunTerminal("FAILED")).toBe(true);
    expect(isExtractionRunTerminal("QUEUED")).toBe(false);
    expect(isExtractionRunTerminal("RUNNING")).toBe(false);
  });

  it("allows activation only for a SUCCEEDED run", () => {
    const statuses: ExtractionRunStatus[] = ["QUEUED", "RUNNING", "SUCCEEDED", "FAILED"];
    expect(statuses.filter(canActivateExtractionRun)).toEqual(["SUCCEEDED"]);
    expect(() => assertExtractionRunActivatable("SUCCEEDED")).not.toThrow();
    expect(() => assertExtractionRunActivatable("RUNNING")).toThrow(ExtractionLifecycleError);
    expect(() => assertExtractionRunActivatable("FAILED")).toThrow(ExtractionLifecycleError);
    expect(() => assertExtractionRunActivatable("QUEUED")).toThrow(ExtractionLifecycleError);
  });

  it("accepts only known status strings", () => {
    expect(isExtractionRunStatus("SUCCEEDED")).toBe(true);
    expect(isExtractionRunStatus("COMPLETED")).toBe(false);
    expect(isExtractionRunStatus("succeeded")).toBe(false);
  });
});

describe("T3-2 extraction error sanitizer", () => {
  it("bounds and flattens diagnostics", () => {
    const message = sanitizeExtractionError(new Error(`line one\nline two\t${"x".repeat(600)}`));
    expect(message).not.toBeNull();
    expect(message).not.toContain("\n");
    expect(message!.length).toBeLessThanOrEqual(501);
  });

  it("redacts obvious credentials", () => {
    const message = sanitizeExtractionError(
      "request failed: Authorization: Bearer abc.def.ghi apiKey=sk-secret12345678"
    );
    expect(message).not.toContain("abc.def.ghi");
    expect(message).not.toContain("sk-secret12345678");
    expect(message).toContain("[REDACTED]");
  });

  it("returns null for empty diagnostics", () => {
    expect(sanitizeExtractionError(null)).toBeNull();
    expect(sanitizeExtractionError("   ")).toBeNull();
  });
});
