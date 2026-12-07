import { describe, expect, it } from "vitest";
import {
  PROJECT_LEAD_SNAPSHOT_MAX,
  canChangeTaskProject,
  canManageProjectLead,
  canReadProjects,
  normalizeProjectLeadSnapshot,
  projectAcceptsNewAssociation,
  projectLeadGrantsTaskAssignment,
  projectLeadState
} from "../src/projects";

describe("Project Manager V1 pure rules", () => {
  it("allows any active member to read Projects but only OWNER/ADMIN to manage a lead", () => {
    expect(canReadProjects("member")).toBe(true);
    expect(canReadProjects(null)).toBe(false);
    expect(canManageProjectLead("owner")).toBe(true);
    expect(canManageProjectLead("admin")).toBe(true);
    expect(canManageProjectLead("member")).toBe(false);
    expect(canManageProjectLead(null)).toBe(false);
  });

  it("never turns Project Lead into Task-assignment authority", () => {
    expect(projectLeadGrantsTaskAssignment("member")).toBe(false);
    expect(projectLeadGrantsTaskAssignment("owner")).toBe(false);
  });

  it("reuses the canonical Task detail predicate for Project changes", () => {
    expect(canChangeTaskProject("member", true)).toBe(true);
    expect(canChangeTaskProject("member", false)).toBe(false);
    expect(canChangeTaskProject("admin", false)).toBe(true);
    expect(canChangeTaskProject("owner", false)).toBe(true);
    expect(canChangeTaskProject(null, true)).toBe(false);
  });

  it("rejects new associations into an archived Project but keeps history readable", () => {
    expect(projectAcceptsNewAssociation(false)).toBe(true);
    expect(projectAcceptsNewAssociation(true)).toBe(false);
  });

  it("normalizes a durable non-blank lead snapshot", () => {
    expect(normalizeProjectLeadSnapshot("  Alice  ", "membership-1")).toBe("Alice");
    expect(normalizeProjectLeadSnapshot("   ", "membership-1")).toBe("membership-1");
    expect(normalizeProjectLeadSnapshot(null, "membership-1")).toBe("membership-1");
    expect(normalizeProjectLeadSnapshot("x".repeat(300), "membership-1")).toHaveLength(
      PROJECT_LEAD_SNAPSHOT_MAX
    );
  });

  it("resolves active, former and unassigned lead states", () => {
    expect(projectLeadState(null, null, null)).toBeNull();
    expect(projectLeadState("m-1", "Alice", "ACTIVE")).toBe("ACTIVE");
    expect(projectLeadState("m-1", "Alice", "DISABLED")).toBe("FORMER");
    expect(projectLeadState(null, "Alice", null)).toBe("FORMER");
    expect(projectLeadState(null, "   ", null)).toBeNull();
  });
});
