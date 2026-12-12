import { describe, expect, it } from "vitest";
import { AGENT_TOOLS, AGENT_TOOL_NAMES } from "./registry";
import { getAgentActionPolicy, listAgentActionPolicies } from "../actions/policy";

const IDENTITY_FIELDS = [
  "userId",
  "workspaceId",
  "membershipId",
  "ownerId",
  "role",
  "permission",
  "agentId",
  "runId"
];

describe("M9-B/M9-D research tool catalog", () => {
  it("registers bounded domain tools with an explicit server policy", () => {
    expect(AGENT_TOOL_NAMES.length).toBeGreaterThanOrEqual(28);
    const policies = listAgentActionPolicies();
    expect(policies).toHaveLength(AGENT_TOOL_NAMES.length);
    for (const name of AGENT_TOOL_NAMES) {
      const tool = AGENT_TOOLS[name]!;
      const policy = getAgentActionPolicy(name);
      expect(policy, name).not.toBeNull();
      expect(name.startsWith("research."), name).toBe(true);
      expect(name).not.toMatch(/delete|shell|terminal|browser|exec/);
      expect(tool.timeoutMs, name).toBeGreaterThan(0);
      expect(tool.maxResultBytes, name).toBeGreaterThan(0);
      expect(tool.activityLabel.length, name).toBeGreaterThan(0);
      expect(name).toBe(tool.name);
      expect(tool.version).toMatch(/^\d+\.\d+\.\d+$/);
      if (tool.sideEffect === "READ") {
        expect(policy!.category, name).toBe("READ");
        expect(policy!.approval, name).toBe("NEVER");
      } else if (tool.sideEffect === "WRITE") {
        expect(policy!.category, name).toBe("LOW_RISK");
        expect(policy!.approval, name).toBe("AUTO");
      } else {
        expect(tool.sideEffect, name).toBe("SENSITIVE");
        expect(policy!.category, name).toBe("SENSITIVE");
        expect(policy!.approval, name).toBe("REQUIRED");
      }
    }
  });

  it("rejects every identity/authorization field in every tool schema", () => {
    for (const name of AGENT_TOOL_NAMES) {
      const tool = AGENT_TOOLS[name]!;
      for (const field of IDENTITY_FIELDS) {
        expect(tool.inputSchema.safeParse({ [field]: "attacker" }).success, `${name}.${field}`).toBe(false);
      }
    }
  });

  it("exposes exactly the required capability groups", () => {
    expect(AGENT_TOOL_NAMES).toContain("research.search_papers");
    expect(AGENT_TOOL_NAMES).toContain("research.get_paper");
    expect(AGENT_TOOL_NAMES).toContain("research.search_evidence");
    expect(AGENT_TOOL_NAMES).toContain("research.read_evidence");
    expect(AGENT_TOOL_NAMES).toContain("research.list_topics");
    expect(AGENT_TOOL_NAMES).toContain("research.get_topic");
    expect(AGENT_TOOL_NAMES).toContain("research.list_projects");
    expect(AGENT_TOOL_NAMES).toContain("research.get_project_context");
    expect(AGENT_TOOL_NAMES).toContain("research.list_research_tasks");
    expect(AGENT_TOOL_NAMES).toContain("research.get_task_context");
    expect(AGENT_TOOL_NAMES).toContain("research.list_library");
    expect(AGENT_TOOL_NAMES).toContain("research.create_note");
    expect(AGENT_TOOL_NAMES).toContain("research.create_finding");
    expect(AGENT_TOOL_NAMES).toContain("research.create_report_draft");
    expect(AGENT_TOOL_NAMES).toContain("research.add_task_progress_note");
    expect(AGENT_TOOL_NAMES).toContain("research.record_task_work");
  });

  it("keeps the sensitive surface small and approval-gated", () => {
    const sensitive = AGENT_TOOL_NAMES.filter(
      (name) => AGENT_TOOLS[name]!.sideEffect === "SENSITIVE"
    );
    expect(sensitive.sort()).toEqual(
      [
        "research.propose_finding_publication",
        "research.propose_report_publication",
        "research.propose_task_assignment",
        "research.propose_task_completion"
      ].sort()
    );
    for (const name of sensitive) {
      expect(getAgentActionPolicy(name)!.approval).toBe("REQUIRED");
    }
  });

  it("requires a query for evidence search and bounds it", () => {
    const tool = AGENT_TOOLS["research.search_evidence"]!;
    expect(tool.inputSchema.safeParse({}).success).toBe(false);
    expect(tool.inputSchema.safeParse({ query: "" }).success).toBe(false);
    expect(tool.inputSchema.safeParse({ query: "x".repeat(2_001) }).success).toBe(false);
    // M9-B.2 widens the ceiling to 12 so synthesis questions can request the
    // full evidence window; anything above that is still rejected.
    expect(tool.inputSchema.safeParse({ query: "evidence", limit: 9 }).success).toBe(true);
    expect(tool.inputSchema.safeParse({ query: "evidence", limit: 12 }).success).toBe(true);
    expect(tool.inputSchema.safeParse({ query: "evidence", limit: 13 }).success).toBe(false);
    expect(tool.inputSchema.safeParse({ query: "evidence", pageFrom: 5 }).success).toBe(false);
    expect(tool.inputSchema.safeParse({ query: "evidence", pageFrom: 9, pageTo: 3 }).success).toBe(false);
    expect(tool.inputSchema.safeParse({ query: "evidence", limit: 5 }).success).toBe(true);
  });

  it("requires an evidence handle or chunk id for read_evidence", () => {
    const tool = AGENT_TOOLS["research.read_evidence"]!;
    expect(tool.inputSchema.safeParse({}).success).toBe(false);
    expect(tool.inputSchema.safeParse({ evidenceId: "E12" }).success).toBe(true);
    expect(tool.inputSchema.safeParse({ chunkId: "chunk-1" }).success).toBe(true);
    expect(tool.inputSchema.safeParse({ evidenceId: "12" }).success).toBe(false);
    expect(tool.inputSchema.safeParse({ evidenceId: "E1", userId: "x" }).success).toBe(false);
  });

  it("does not accept arbitrary raw identifiers on metadata tools", () => {
    const paper = AGENT_TOOLS["research.get_paper"]!;
    expect(paper.inputSchema.safeParse({ paperId: "p1", select: "*" }).success).toBe(false);
    const task = AGENT_TOOLS["research.get_task_context"]!;
    expect(task.inputSchema.safeParse({ taskId: "t1", includeAll: true }).success).toBe(false);
  });
});

describe("M9-B.2 synthesis-aware evidence window", () => {
  it("accepts the widened evidence limit and rejects an unbounded one", async () => {
    const { getAgentTool } = await import("./registry");
    const schema = getAgentTool("research.search_evidence")!.inputSchema;
    expect(schema.safeParse({ query: "x", limit: 12 }).success).toBe(true);
    expect(schema.safeParse({ query: "x", limit: 13 }).success).toBe(false);
    expect(schema.safeParse({ query: "x", limit: 0 }).success).toBe(false);
  });

  it("recognises synthesis questions but not single-topic questions", async () => {
    const { isSynthesisQuery } = await import("./evidence-tools");
    expect(isSynthesisQuery("Compare how RAG and DPR obtain evidence.")).toBe(true);
    expect(isSynthesisQuery("What retrieval limitations are reported across RAG and DPR?")).toBe(true);
    expect(isSynthesisQuery("مقایسه روش بازیابی ترکیبی و برداری")).toBe(true);
    expect(isSynthesisQuery("What does the Transformer use instead of recurrence?")).toBe(false);
    expect(isSynthesisQuery("How does BERT pre-train?")).toBe(false);
  });
});
