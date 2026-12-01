import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakePrisma } from "./test-support/migration-fake";

const fake = createFakePrisma();

vi.mock("@paper-viewer/db", () => ({ prisma: fake.prisma }));

const {
  CUTOVER_ISSUE_ID,
  CUTOVER_COMPLETE,
  CUTOVER_INCOMPLETE,
  CUTOVER_IN_PROGRESS,
  migrationIssueId,
  observeMigrationIssue,
  resolveIssueWithEvidence,
  resolveMigrationIssue,
  resolveVerifiedIssue,
  startCutoverMarker,
  finishCutoverMarker
} = await import("./migration-issue");

function issue(id: string) {
  return fake.state.issues.get(id);
}

function eventsFor(id: string) {
  return fake.state.events.filter((event) => event.issueId === id);
}

beforeEach(() => {
  fake.reset();
  vi.clearAllMocks();
});

describe("MigrationIssue observation history (P1-T12)", () => {
  it("creates the first observation with an immutable firstReason and one event", async () => {
    const result = await observeMigrationIssue({
      entityType: "Paper",
      entityId: "p1",
      reason: "PRIVATE_DESTINATION_UNVERIFIED",
      detail: "ACL unreadable"
    });

    expect(result).toMatchObject({ created: true, reopened: false, eventRecorded: true });
    expect(issue("paper-p1")).toMatchObject({
      reason: "PRIVATE_DESTINATION_UNVERIFIED",
      firstReason: "PRIVATE_DESTINATION_UNVERIFIED",
      detail: "ACL unreadable",
      firstDetail: "ACL unreadable",
      observationCount: 1,
      resolvedAt: null
    });
    expect(eventsFor("paper-p1")).toHaveLength(1);
    expect(eventsFor("paper-p1")[0]).toMatchObject({
      kind: "OBSERVED",
      reason: "PRIVATE_DESTINATION_UNVERIFIED",
      detail: "ACL unreadable"
    });
  });

  it("is idempotent for an identical repeated observation", async () => {
    await observeMigrationIssue({ entityType: "Paper", entityId: "p1", reason: "LEGACY_BYTES_UNAVAILABLE" });
    await observeMigrationIssue({ entityType: "Paper", entityId: "p1", reason: "LEGACY_BYTES_UNAVAILABLE" });

    expect(issue("paper-p1")?.observationCount).toBe(2);
    expect(issue("paper-p1")?.reason).toBe("LEGACY_BYTES_UNAVAILABLE");
    expect(eventsFor("paper-p1")).toHaveLength(1);
  });

  it("never loses a more specific first reason when a later run reports a less specific one", async () => {
    await observeMigrationIssue({
      entityType: "Paper",
      entityId: "p1",
      reason: "PRIVATE_DESTINATION_UNVERIFIED",
      detail: "public ACL grant"
    });
    await observeMigrationIssue({
      entityType: "Paper",
      entityId: "p1",
      reason: "LEGACY_BYTES_UNAVAILABLE",
      detail: "source unreadable"
    });

    const row = issue("paper-p1");
    expect(row?.firstReason).toBe("PRIVATE_DESTINATION_UNVERIFIED");
    expect(row?.firstDetail).toBe("public ACL grant");
    expect(row?.reason).toBe("LEGACY_BYTES_UNAVAILABLE");
    expect(eventsFor("paper-p1").map((event) => event.reason)).toEqual([
      "PRIVATE_DESTINATION_UNVERIFIED",
      "LEGACY_BYTES_UNAVAILABLE"
    ]);
  });

  it("records a later, more specific observation without erasing the first", async () => {
    await observeMigrationIssue({ entityType: "Paper", entityId: "p1", reason: "LEGACY_BYTES_UNAVAILABLE" });
    await observeMigrationIssue({
      entityType: "Paper",
      entityId: "p1",
      reason: "PRIVATE_DESTINATION_UNVERIFIED",
      detail: "indeterminate ACL"
    });

    expect(issue("paper-p1")?.firstReason).toBe("LEGACY_BYTES_UNAVAILABLE");
    expect(issue("paper-p1")?.reason).toBe("PRIVATE_DESTINATION_UNVERIFIED");
    expect(eventsFor("paper-p1")).toHaveLength(2);
  });

  it("does not erase an existing detail when a later observation omits it", async () => {
    await observeMigrationIssue({
      entityType: "Paper",
      entityId: "p1",
      reason: "PRIVATE_DESTINATION_UNVERIFIED",
      detail: "ACL unreadable"
    });
    await observeMigrationIssue({ entityType: "Paper", entityId: "p1", reason: "PRIVATE_DESTINATION_UNVERIFIED" });

    expect(issue("paper-p1")?.detail).toBe("ACL unreadable");
  });

  it("derives the same id for the same entity type and id", () => {
    expect(migrationIssueId("Cutover", "legacy-file-migration")).toBe(CUTOVER_ISSUE_ID);
  });
});

describe("MigrationIssue resolution semantics", () => {
  it("requires a non-empty resolution reason", async () => {
    await observeMigrationIssue({ entityType: "Paper", entityId: "p1", reason: "LEGACY_BYTES_UNAVAILABLE" });

    await expect(resolveMigrationIssue({ id: "paper-p1", resolutionReason: "  " })).rejects.toThrow(
      /resolutionReason/
    );
    expect(issue("paper-p1")?.resolvedAt).toBeNull();
  });

  it("records resolution reason, timestamp, and a RESOLVED event", async () => {
    await observeMigrationIssue({ entityType: "Paper", entityId: "p1", reason: "LEGACY_BYTES_UNAVAILABLE" });
    const result = await resolveMigrationIssue({
      id: "paper-p1",
      resolutionReason: "bytes recovered from backup and verified"
    });

    expect(result.changed).toBe(true);
    expect(issue("paper-p1")?.resolutionReason).toBe("bytes recovered from backup and verified");
    expect(issue("paper-p1")?.resolvedAt).toBeInstanceOf(Date);
    expect(eventsFor("paper-p1").at(-1)).toMatchObject({ kind: "RESOLVED" });
  });

  it("is idempotent on repeated resolution and does not create a second RESOLVED event", async () => {
    await observeMigrationIssue({ entityType: "Paper", entityId: "p1", reason: "LEGACY_BYTES_UNAVAILABLE" });
    await resolveMigrationIssue({ id: "paper-p1", resolutionReason: "verified" });
    const second = await resolveMigrationIssue({ id: "paper-p1", resolutionReason: "verified again" });

    expect(second.changed).toBe(false);
    expect(eventsFor("paper-p1").filter((event) => event.kind === "RESOLVED")).toHaveLength(1);
    expect(issue("paper-p1")?.resolutionReason).toBe("verified");
  });

  it("reopens a resolved issue when the condition is observed again", async () => {
    await observeMigrationIssue({ entityType: "Paper", entityId: "p1", reason: "LEGACY_BYTES_UNAVAILABLE" });
    await resolveMigrationIssue({ id: "paper-p1", resolutionReason: "verified" });
    await observeMigrationIssue({ entityType: "Paper", entityId: "p1", reason: "LEGACY_BYTES_UNAVAILABLE" });

    expect(issue("paper-p1")?.resolvedAt).toBeNull();
    expect(issue("paper-p1")?.resolutionReason).toBeNull();
    expect(eventsFor("paper-p1").map((event) => event.kind)).toEqual(["OBSERVED", "RESOLVED", "REOPENED"]);
  });

  it("re-reads and retries instead of overwriting a concurrent observation", async () => {
    await observeMigrationIssue({ entityType: "Paper", entityId: "p1", reason: "LEGACY_BYTES_UNAVAILABLE" });

    // Simulate another worker committing between this call's read and update.
    fake.state.beforeIssueUpdateMany = () => {
      const row = fake.state.issues.get("paper-p1")!;
      row.reason = "PRIVATE_DESTINATION_UNVERIFIED";
      row.detail = "concurrent writer";
      fake.state.events.push({
        id: "concurrent-event",
        issueId: "paper-p1",
        kind: "OBSERVED",
        reason: "PRIVATE_DESTINATION_UNVERIFIED",
        detail: "concurrent writer",
        createdAt: new Date()
      });
    };

    const result = await observeMigrationIssue({
      entityType: "Paper",
      entityId: "p1",
      reason: "MIGRATION_FAILED"
    });

    expect(result.eventRecorded).toBe(true);
    expect(issue("paper-p1")?.reason).toBe("MIGRATION_FAILED");
    expect(issue("paper-p1")?.firstReason).toBe("LEGACY_BYTES_UNAVAILABLE");
    expect(eventsFor("paper-p1").map((event) => event.reason)).toEqual([
      "LEGACY_BYTES_UNAVAILABLE",
      "PRIVATE_DESTINATION_UNVERIFIED",
      "MIGRATION_FAILED"
    ]);
  });

  it("does not create a second RESOLVED event when another writer resolves first", async () => {
    await observeMigrationIssue({ entityType: "Paper", entityId: "p1", reason: "LEGACY_BYTES_UNAVAILABLE" });

    fake.state.beforeIssueUpdateMany = () => {
      const row = fake.state.issues.get("paper-p1")!;
      row.resolvedAt = new Date();
      row.resolutionReason = "other writer";
      fake.state.events.push({
        id: "concurrent-resolve",
        issueId: "paper-p1",
        kind: "RESOLVED",
        reason: "LEGACY_BYTES_UNAVAILABLE",
        detail: "other writer",
        createdAt: new Date()
      });
    };

    const result = await resolveMigrationIssue({
      id: "paper-p1",
      resolutionReason: "this writer"
    });

    expect(result.changed).toBe(false);
    expect(issue("paper-p1")?.resolutionReason).toBe("other writer");
    expect(eventsFor("paper-p1").filter((event) => event.kind === "RESOLVED")).toHaveLength(1);
  });

  it("refuses evidence-based resolution for an ambiguous ownership reason", async () => {
    await observeMigrationIssue({
      entityType: "Paper",
      entityId: "p1",
      reason: "AMBIGUOUS_LEGACY_OWNER"
    });

    const resolved = await resolveVerifiedIssue({
      entityType: "Paper",
      entityId: "p1",
      resolutionReason: "a later run happened to find one owner"
    });

    expect(resolved).toBe(false);
    expect(issue("paper-p1")?.resolvedAt).toBeNull();
  });

  it("resolves a byte-level failure only when the caller supplies positive evidence", async () => {
    await observeMigrationIssue({ entityType: "Paper", entityId: "p1", reason: "LEGACY_BYTES_UNAVAILABLE" });

    const resolved = await resolveVerifiedIssue({
      entityType: "Paper",
      entityId: "p1",
      resolutionReason: "bytes read from the S3 source and every destination verified"
    });

    expect(resolved).toBe(true);
    expect(issue("paper-p1")?.resolvedAt).toBeInstanceOf(Date);
  });

  it("does not auto-resolve a byte-level issue whose first observation was ownership ambiguity", async () => {
    await observeMigrationIssue({
      entityType: "Paper",
      entityId: "p1",
      reason: "AMBIGUOUS_LEGACY_OWNER"
    });
    await observeMigrationIssue({
      entityType: "Paper",
      entityId: "p1",
      reason: "LEGACY_BYTES_UNAVAILABLE"
    });

    const resolved = await resolveVerifiedIssue({
      entityType: "Paper",
      entityId: "p1",
      resolutionReason: "a later run copied bytes"
    });

    expect(resolved).toBe(false);
    expect(issue("paper-p1")?.firstReason).toBe("AMBIGUOUS_LEGACY_OWNER");
    expect(issue("paper-p1")?.resolvedAt).toBeNull();
  });

  it("does not resolve an issue that does not exist", async () => {
    const resolved = await resolveIssueWithEvidence({
      id: "paper-missing",
      allowedReasons: ["LEGACY_BYTES_UNAVAILABLE"],
      resolutionReason: "evidence"
    });
    expect(resolved).toBe(false);
  });
});

describe("cutover marker lifecycle", () => {
  it("creates the marker in progress", async () => {
    await startCutoverMarker();

    expect(issue(CUTOVER_ISSUE_ID)).toMatchObject({
      reason: CUTOVER_IN_PROGRESS,
      firstReason: CUTOVER_IN_PROGRESS,
      resolvedAt: null
    });
  });

  it("resolves to MIGRATION_COMPLETE, never leaving a resolved marker as in progress", async () => {
    await startCutoverMarker();
    const complete = await finishCutoverMarker({
      ambiguous: 0,
      anonymousStillSucceeds: 0,
      unresolvedBlockingIssues: 0
    });

    expect(complete).toBe(true);
    expect(issue(CUTOVER_ISSUE_ID)?.reason).toBe(CUTOVER_COMPLETE);
    expect(issue(CUTOVER_ISSUE_ID)?.resolvedAt).toBeInstanceOf(Date);
    expect(issue(CUTOVER_ISSUE_ID)?.resolutionReason).toBeTruthy();
  });

  it("stays unresolved with MIGRATION_INCOMPLETE on a partial failure", async () => {
    await startCutoverMarker();
    const complete = await finishCutoverMarker({
      ambiguous: 2,
      anonymousStillSucceeds: 0,
      unresolvedBlockingIssues: 1
    });

    expect(complete).toBe(false);
    expect(issue(CUTOVER_ISSUE_ID)?.reason).toBe(CUTOVER_INCOMPLETE);
    expect(issue(CUTOVER_ISSUE_ID)?.resolvedAt).toBeNull();
  });

  it("does not complete while an unresolved blocking issue remains", async () => {
    await startCutoverMarker();
    const complete = await finishCutoverMarker({
      ambiguous: 0,
      anonymousStillSucceeds: 0,
      unresolvedBlockingIssues: 1
    });

    expect(complete).toBe(false);
    expect(issue(CUTOVER_ISSUE_ID)?.resolvedAt).toBeNull();
  });

  it("supports retry after failure and successful recovery", async () => {
    await startCutoverMarker();
    await finishCutoverMarker({ ambiguous: 1, anonymousStillSucceeds: 0, unresolvedBlockingIssues: 0 });

    await startCutoverMarker();
    expect(issue(CUTOVER_ISSUE_ID)?.reason).toBe(CUTOVER_IN_PROGRESS);
    expect(issue(CUTOVER_ISSUE_ID)?.resolvedAt).toBeNull();

    const complete = await finishCutoverMarker({
      ambiguous: 0,
      anonymousStillSucceeds: 0,
      unresolvedBlockingIssues: 0
    });
    expect(complete).toBe(true);
    expect(issue(CUTOVER_ISSUE_ID)?.reason).toBe(CUTOVER_COMPLETE);
  });

  it("reopens a completed marker on a new run and never reports a false completion", async () => {
    await startCutoverMarker();
    await finishCutoverMarker({ ambiguous: 0, anonymousStillSucceeds: 0, unresolvedBlockingIssues: 0 });
    expect(issue(CUTOVER_ISSUE_ID)?.resolvedAt).toBeInstanceOf(Date);

    await startCutoverMarker();
    expect(issue(CUTOVER_ISSUE_ID)?.resolvedAt).toBeNull();
    expect(issue(CUTOVER_ISSUE_ID)?.reason).toBe(CUTOVER_IN_PROGRESS);

    const complete = await finishCutoverMarker({
      ambiguous: 1,
      anonymousStillSucceeds: 0,
      unresolvedBlockingIssues: 0
    });
    expect(complete).toBe(false);
    expect(issue(CUTOVER_ISSUE_ID)?.resolvedAt).toBeNull();
  });
});
