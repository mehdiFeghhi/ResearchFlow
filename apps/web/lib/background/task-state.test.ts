import { describe, expect, it } from "vitest";
import { assertTransition, canTransition, isCancellable, isTerminal, TaskStateError } from "./task-state";

describe("task state machine", () => {
  it("allows the documented forward transitions", () => {
    expect(canTransition("PENDING", "QUEUED")).toBe(true);
    expect(canTransition("PENDING", "RUNNING")).toBe(true);
    expect(canTransition("QUEUED", "RUNNING")).toBe(true);
    expect(canTransition("RUNNING", "COMPLETED")).toBe(true);
    expect(canTransition("RUNNING", "FAILED")).toBe(true);
    expect(canTransition("FAILED", "PENDING")).toBe(true);
    expect(canTransition("PENDING", "CANCELLED")).toBe(true);
    expect(canTransition("QUEUED", "CANCELLED")).toBe(true);
    expect(canTransition("FAILED", "CANCELLED")).toBe(true);
    expect(canTransition("RUNNING", "PENDING")).toBe(true); // crash recovery only
  });

  it.each([
    ["PENDING", "COMPLETED"], ["QUEUED", "COMPLETED"], ["RUNNING", "CANCELLED"],
    ["COMPLETED", "PENDING"], ["CANCELLED", "RUNNING"], ["FAILED", "COMPLETED"],
    ["COMPLETED", "FAILED"]
  ] as const)("rejects %s -> %s", (from, to) => {
    expect(canTransition(from, to)).toBe(false);
    expect(() => assertTransition(from, to)).toThrow(TaskStateError);
  });

  it("identifies terminal and cancellable states", () => {
    expect(isTerminal("COMPLETED")).toBe(true);
    expect(isTerminal("CANCELLED")).toBe(true);
    expect(isTerminal("RUNNING")).toBe(false);
    expect(isCancellable("PENDING")).toBe(true);
    expect(isCancellable("RUNNING")).toBe(false);
    expect(isCancellable("COMPLETED")).toBe(false);
  });
});
