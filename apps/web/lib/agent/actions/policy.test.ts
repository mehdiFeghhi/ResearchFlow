import { describe, expect, it } from "vitest";
import {
  actionPermissionAllows,
  getAgentActionPolicy,
  listAgentActionPolicies,
  mayExecuteAutomatically,
  requiresApproval
} from "./policy";

describe("M9-D action authorization policy", () => {
  it("classifies every action into exactly one risk and approval mode", () => {
    for (const policy of listAgentActionPolicies()) {
      if (policy.category === "READ") {
        expect(policy.approval).toBe("NEVER");
        expect(mayExecuteAutomatically(policy)).toBe(false);
        expect(requiresApproval(policy)).toBe(false);
      } else if (policy.category === "LOW_RISK") {
        expect(policy.approval).toBe("AUTO");
        expect(mayExecuteAutomatically(policy)).toBe(true);
        expect(requiresApproval(policy)).toBe(false);
      } else {
        expect(policy.category).toBe("SENSITIVE");
        expect(policy.approval).toBe("REQUIRED");
        expect(mayExecuteAutomatically(policy)).toBe(false);
        expect(requiresApproval(policy)).toBe(true);
      }
    }
  });

  it("never auto-approves publication, assignment or completion", () => {
    for (const tool of [
      "research.propose_report_publication",
      "research.propose_finding_publication",
      "research.propose_task_assignment",
      "research.propose_task_completion"
    ]) {
      const policy = getAgentActionPolicy(tool)!;
      expect(policy.category).toBe("SENSITIVE");
      expect(policy.approval).toBe("REQUIRED");
    }
  });

  it("requires OWNER/ADMIN for task assignment and allows members elsewhere", () => {
    expect(actionPermissionAllows("owner_admin", "member")).toBe(false);
    expect(actionPermissionAllows("owner_admin", "admin")).toBe(true);
    expect(actionPermissionAllows("owner_admin", "owner")).toBe(true);
    expect(actionPermissionAllows("workspace_member", "member")).toBe(true);
    expect(actionPermissionAllows("resource_author_or_admin", "member")).toBe(true);
  });

  it("rejects unknown actions", () => {
    expect(getAgentActionPolicy("research.delete_everything")).toBeNull();
    expect(getAgentActionPolicy("shell.exec")).toBeNull();
  });
});
