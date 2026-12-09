import { describe, expect, it } from "vitest";
import { deriveProcessingState } from "./document-processing-status";

/**
 * F-01 — the aggregate state is the current-version usability state.
 *
 * A READY current version stays READY while a newer attempt is queued,
 * processing, failed or no-text. The newer attempt remains visible through the
 * separate latest-version/latest-run/latest-task fields in the API response.
 * Without a usable current version, the existing precedence is preserved.
 */
describe("T3-6 processing state precedence", () => {
  const base = {
    hasDocument: true,
    currentStatus: null as string | null,
    latestStatus: null as string | null,
    latestRunStatus: null as string | null,
    latestTaskStatus: null as string | null
  };

  it("reports NONE without a Document", () => {
    expect(deriveProcessingState({ ...base, hasDocument: false })).toBe("NONE");
  });

  it("reports QUEUED while a first attempt is pending", () => {
    expect(deriveProcessingState({ ...base, latestTaskStatus: "PENDING" })).toBe("QUEUED");
  });

  it("reports QUEUED when the latest version itself is still PENDING", () => {
    expect(deriveProcessingState({ ...base, latestStatus: "PENDING" })).toBe("QUEUED");
  });

  it("reports PROCESSING for a running first attempt", () => {
    expect(deriveProcessingState({ ...base, latestRunStatus: "RUNNING" })).toBe("PROCESSING");
  });

  it("reports PROCESSING when the latest version is processing", () => {
    expect(deriveProcessingState({ ...base, latestStatus: "PROCESSING" })).toBe("PROCESSING");
  });

  it("reports PROCESSING when an active attempt supersedes a queued signal", () => {
    expect(
      deriveProcessingState({
        ...base,
        latestTaskStatus: "RUNNING",
        latestStatus: "PENDING"
      })
    ).toBe("PROCESSING");
  });

  it("reports FAILED for a failed first attempt", () => {
    expect(
      deriveProcessingState({ ...base, latestStatus: "FAILED", latestRunStatus: "FAILED" })
    ).toBe("FAILED");
  });

  it("reports NO_EXTRACTABLE_TEXT distinctly when nothing is current", () => {
    expect(
      deriveProcessingState({ ...base, latestStatus: "NO_EXTRACTABLE_TEXT", latestRunStatus: "SUCCEEDED" })
    ).toBe("NO_EXTRACTABLE_TEXT");
  });

  it("reports READY for a usable current version with nothing newer", () => {
    expect(
      deriveProcessingState({
        ...base,
        currentStatus: "READY",
        latestStatus: "READY",
        latestRunStatus: "SUCCEEDED"
      })
    ).toBe("READY");
  });

  it("keeps READY when a newer attempt is queued", () => {
    expect(
      deriveProcessingState({
        ...base,
        currentStatus: "READY",
        latestStatus: "PENDING",
        latestTaskStatus: "PENDING"
      })
    ).toBe("READY");
  });

  it("keeps READY when a newer attempt is processing", () => {
    expect(
      deriveProcessingState({
        ...base,
        currentStatus: "READY",
        latestStatus: "PROCESSING",
        latestRunStatus: "RUNNING",
        latestTaskStatus: "RUNNING"
      })
    ).toBe("READY");
  });

  it("keeps READY when a newer attempt failed", () => {
    expect(
      deriveProcessingState({
        ...base,
        currentStatus: "READY",
        latestStatus: "FAILED",
        latestRunStatus: "FAILED",
        latestTaskStatus: "FAILED"
      })
    ).toBe("READY");
  });

  it("keeps READY when a newer attempt found no extractable text", () => {
    expect(
      deriveProcessingState({
        ...base,
        currentStatus: "READY",
        latestStatus: "NO_EXTRACTABLE_TEXT",
        latestRunStatus: "SUCCEEDED",
        latestTaskStatus: "COMPLETED"
      })
    ).toBe("READY");
  });

  it("keeps READY while the same version is being reprocessed", () => {
    expect(
      deriveProcessingState({
        ...base,
        currentStatus: "READY",
        latestStatus: "READY",
        latestRunStatus: "RUNNING",
        latestTaskStatus: "RUNNING"
      })
    ).toBe("READY");
  });
});
