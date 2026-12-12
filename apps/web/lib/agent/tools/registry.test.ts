import { describe, expect, it } from "vitest";
import { AGENT_TOOLS, AGENT_TOOL_NAMES } from "./registry";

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

describe("M9-B research tool catalog", () => {
  it("registers only read-only, bounded, domain tools", () => {
    expect(AGENT_TOOL_NAMES.length).toBeGreaterThanOrEqual(13);
    for (const name of AGENT_TOOL_NAMES) {
      const tool = AGENT_TOOLS[name]!;
      expect(tool.sideEffect, name).toBe("READ");
      expect(name.startsWith("research."), name).toBe(true);
      expect(name).not.toMatch(/write|delete|create|update|execute|shell|terminal|browser/);
      expect(tool.timeoutMs, name).toBeGreaterThan(0);
      expect(tool.maxResultBytes, name).toBeGreaterThan(0);
      expect(tool.activityLabel.length, name).toBeGreaterThan(0);
      expect(name).toBe(tool.name);
      expect(tool.version).toMatch(/^\d+\.\d+\.\d+$/);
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
