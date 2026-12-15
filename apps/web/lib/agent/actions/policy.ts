/**
 * M9-D — server-defined Agent action authorization policy.
 *
 * This table is the only source of truth for whether a tool may run
 * automatically or must be staged for explicit human approval. It is compiled
 * into the server bundle and is never model-editable, user-editable or stored
 * in the database.
 *
 * Classification:
 *   READ        always authorized by the authenticated user's existing read
 *               permissions; never mutates canonical state.
 *   LOW_RISK    reversible, auditable, Workspace/Project-scoped mutation that
 *               may execute automatically under this policy.
 *   SENSITIVE   shared-record or lifecycle change that always requires an
 *               explicit, exact-payload human approval.
 */
import type { WorkspaceRole } from "@paper-viewer/core/permissions";

export type AgentActionCategory = "READ" | "LOW_RISK" | "SENSITIVE";
export type AgentApprovalMode = "NEVER" | "AUTO" | "REQUIRED";
export type AgentReversibility = "READ_ONLY" | "REVERSIBLE" | "SOFT_IRREVERSIBLE";
export type AgentPermissionGate =
  | "workspace_member"
  | "owner_admin"
  | "resource_creator_or_admin"
  | "resource_assignee_or_creator_or_admin"
  | "resource_author_or_admin"
  | "run_owner";

export type AgentActionPolicy = {
  tool: string;
  category: AgentActionCategory;
  /** Human-readable canonical service name for the approval matrix and UI. */
  canonicalService: string;
  permission: AgentPermissionGate;
  /** Workspace is always the outer scope; this is the narrower resource scope. */
  scope: "workspace" | "project" | "topic" | "paper" | "task" | "run";
  approval: AgentApprovalMode;
  reversibility: AgentReversibility;
  auditAction: string;
  idempotency: string;
  /** Short consequence text shown to the approver. */
  consequences: readonly string[];
};

const READ_POLICY = (
  tool: string,
  canonicalService: string,
  scope: AgentActionPolicy["scope"],
  idempotency = "not applicable (read-only)"
): AgentActionPolicy => ({
  tool,
  category: "READ",
  canonicalService,
  permission: "workspace_member",
  scope,
  approval: "NEVER",
  reversibility: "READ_ONLY",
  auditAction: "AGENT_TOOL_CALLED",
  idempotency,
  consequences: []
});

const ACTION_POLICIES: readonly AgentActionPolicy[] = Object.freeze([
  READ_POLICY("research.get_run_context", "Agent run context", "run"),
  READ_POLICY("research.list_allowed_tools", "Agent tool catalog", "run"),
  READ_POLICY("research.search_papers", "Library/Paper read service", "workspace"),
  READ_POLICY("research.get_paper", "Library/Paper read service", "paper"),
  READ_POLICY("research.search_evidence", "Canonical hybrid retrieval", "workspace"),
  READ_POLICY("research.read_evidence", "Canonical evidence ledger", "paper"),
  READ_POLICY("research.list_topics", "Topic read service", "topic"),
  READ_POLICY("research.get_topic", "Topic read service", "topic"),
  READ_POLICY("research.list_projects", "Project read service", "project"),
  READ_POLICY("research.get_project_context", "Project read service", "project"),
  READ_POLICY("research.list_research_tasks", "ResearchTask read service", "task"),
  READ_POLICY("research.get_task_context", "ResearchTask read service", "task"),
  READ_POLICY("research.list_library", "Library read service", "workspace"),
  // M10-C — external egress is still a READ: no canonical mutation. Consent,
  // budgets and the internal service are enforced by the Tool Gateway before
  // the handler runs. Results never become evidence in this milestone.
  READ_POLICY("research.external_search", "External search service (SearXNG)", "workspace"),
  READ_POLICY("research.external_fetch", "External page retrieval (safeFetchUrl)", "workspace"),
  // Website research tools operate on canonical Workspace WebsiteResources and
  // return untrusted page text with immutable snapshot provenance.
  READ_POLICY("research.list_websites", "Website resource read service", "workspace"),
  READ_POLICY("research.read_website", "Website snapshot read service", "workspace"),
  READ_POLICY("research.search_website", "Website snapshot search", "workspace"),
  READ_POLICY("research.compare_website_versions", "Website snapshot comparison", "workspace"),

  {
    tool: "research.refresh_website_snapshot",
    category: "LOW_RISK",
    canonicalService: "websites.refreshWebsite",
    permission: "workspace_member",
    scope: "workspace",
    approval: "AUTO",
    reversibility: "SOFT_IRREVERSIBLE",
    auditAction: "AGENT_TOOL_CALLED",
    idempotency: "AgentToolCall idempotency key; snapshots are immutable and versioned",
    consequences: [
      "Fetches the saved Website URL through the SSRF-safe retrieval path.",
      "Appends a new immutable WebsiteSnapshot version; previous snapshots, annotations and reports are preserved."
    ]
  },
  {
    tool: "research.annotate_website",
    category: "LOW_RISK",
    canonicalService: "websites.createWebsiteAnnotation",
    permission: "workspace_member",
    scope: "workspace",
    approval: "AUTO",
    reversibility: "REVERSIBLE",
    auditAction: "AGENT_TOOL_CALLED",
    idempotency: "AgentToolCall idempotency key; private annotation row",
    consequences: ["Creates a PERSONAL annotation attached to the selected immutable snapshot."]
  },
  {
    tool: "research.create_note",
    category: "LOW_RISK",
    canonicalService: "research-outputs.createReadingReport",
    permission: "workspace_member",
    scope: "workspace",
    approval: "AUTO",
    reversibility: "REVERSIBLE",
    auditAction: "AGENT_ARTIFACT_CREATED",
    idempotency: "AgentArtifact unique idempotencyKey (run + tool + args hash)",
    consequences: ["Creates a DRAFT Workspace reading note.", "No publication or external side effect."]
  },
  {
    tool: "research.update_note",
    category: "LOW_RISK",
    canonicalService: "research-outputs.updateReadingReport",
    permission: "resource_author_or_admin",
    scope: "paper",
    approval: "AUTO",
    reversibility: "REVERSIBLE",
    auditAction: "AGENT_ARTIFACT_CREATED",
    idempotency: "AgentArtifact unique idempotencyKey; DRAFT-only precondition",
    consequences: ["Updates an Agent-created DRAFT note.", "Publication remains a separate approval."]
  },
  {
    tool: "research.create_finding",
    category: "LOW_RISK",
    canonicalService: "research-outputs.createResearchFinding",
    permission: "workspace_member",
    scope: "paper",
    approval: "AUTO",
    reversibility: "REVERSIBLE",
    auditAction: "AGENT_ARTIFACT_CREATED",
    idempotency: "AgentArtifact unique idempotencyKey; validated evidence handles",
    consequences: [
      "Creates a DRAFT finding with AI_ASSISTED provenance.",
      "Evidence claims require validated canonical citations."
    ]
  },
  {
    tool: "research.update_finding",
    category: "LOW_RISK",
    canonicalService: "research-outputs.updateResearchFinding",
    permission: "resource_author_or_admin",
    scope: "paper",
    approval: "AUTO",
    reversibility: "REVERSIBLE",
    auditAction: "AGENT_ARTIFACT_CREATED",
    idempotency: "AgentArtifact unique idempotencyKey; DRAFT-only precondition",
    consequences: ["Updates an Agent-created DRAFT finding."]
  },
  {
    tool: "research.create_report_draft",
    category: "LOW_RISK",
    canonicalService: "research-outputs.createReadingReport",
    permission: "workspace_member",
    scope: "workspace",
    approval: "AUTO",
    reversibility: "REVERSIBLE",
    auditAction: "AGENT_ARTIFACT_CREATED",
    idempotency: "AgentArtifact unique idempotencyKey; validated evidence handles",
    consequences: ["Creates a DRAFT report.", "No publication occurs automatically."]
  },
  {
    tool: "research.update_report_draft",
    category: "LOW_RISK",
    canonicalService: "research-outputs.updateReadingReport",
    permission: "resource_author_or_admin",
    scope: "workspace",
    approval: "AUTO",
    reversibility: "REVERSIBLE",
    auditAction: "AGENT_ARTIFACT_CREATED",
    idempotency: "AgentArtifact unique idempotencyKey; DRAFT-only precondition",
    consequences: ["Updates an Agent-created DRAFT report and appends validated citations."]
  },
  {
    tool: "research.add_task_progress_note",
    category: "LOW_RISK",
    canonicalService: "discussions.createDiscussion (TASK anchor)",
    permission: "workspace_member",
    scope: "task",
    approval: "AUTO",
    reversibility: "REVERSIBLE",
    auditAction: "AGENT_ARTIFACT_CREATED",
    idempotency: "AgentArtifact unique idempotencyKey",
    consequences: ["Adds a Workspace-visible progress comment to the task thread."]
  },
  {
    tool: "research.update_task",
    category: "LOW_RISK",
    canonicalService: "research-tasks.updateResearchTask",
    permission: "resource_creator_or_admin",
    scope: "task",
    approval: "AUTO",
    reversibility: "REVERSIBLE",
    auditAction: "AGENT_ARTIFACT_CREATED",
    idempotency: "AgentArtifact unique idempotencyKey",
    consequences: ["Edits task title, description, priority or due date."]
  },
  {
    tool: "research.update_task_status",
    category: "LOW_RISK",
    canonicalService: "research-tasks.transitionResearchTask",
    permission: "resource_assignee_or_creator_or_admin",
    scope: "task",
    approval: "AUTO",
    reversibility: "REVERSIBLE",
    auditAction: "AGENT_ARTIFACT_CREATED",
    idempotency: "AgentArtifact unique idempotencyKey; lifecycle precondition",
    consequences: ["Moves a task between TODO, IN_PROGRESS and BLOCKED.", "DONE and CANCELLED are not automatic."]
  },
  {
    tool: "research.create_task",
    category: "LOW_RISK",
    canonicalService: "research-tasks.createResearchTask",
    permission: "workspace_member",
    scope: "project",
    approval: "AUTO",
    reversibility: "REVERSIBLE",
    auditAction: "AGENT_ARTIFACT_CREATED",
    idempotency: "AgentArtifact unique idempotencyKey",
    consequences: ["Creates a Workspace research task.", "No assignment is made."]
  },
  {
    tool: "research.record_task_work",
    category: "LOW_RISK",
    canonicalService: "activity.recordAgentWork",
    permission: "resource_assignee_or_creator_or_admin",
    scope: "task",
    approval: "AUTO",
    reversibility: "REVERSIBLE",
    auditAction: "AGENT_ARTIFACT_CREATED",
    idempotency: "Deterministic Agent activity session id (run + task); real run interval only",
    consequences: [
      "Records actual Agent execution time against the task.",
      "The entry is attributed to the Agent actor and remains PENDING_REVIEW."
    ]
  },

  {
    tool: "research.propose_report_publication",
    category: "SENSITIVE",
    canonicalService: "research-outputs.publishReadingReport",
    permission: "resource_author_or_admin",
    scope: "workspace",
    approval: "REQUIRED",
    reversibility: "SOFT_IRREVERSIBLE",
    auditAction: "AGENT_APPROVAL_REQUESTED",
    idempotency: "AgentApproval unique idempotencyKey; publish is state-idempotent",
    consequences: [
      "Publishes the DRAFT report to the Workspace record.",
      "Publication is one-way in the current product lifecycle."
    ]
  },
  {
    tool: "research.propose_finding_publication",
    category: "SENSITIVE",
    canonicalService: "research-outputs.publishResearchFinding",
    permission: "resource_author_or_admin",
    scope: "paper",
    approval: "REQUIRED",
    reversibility: "SOFT_IRREVERSIBLE",
    auditAction: "AGENT_APPROVAL_REQUESTED",
    idempotency: "AgentApproval unique idempotencyKey; publish is state-idempotent",
    consequences: [
      "Publishes the DRAFT finding to the Workspace record.",
      "Publication is one-way in the current product lifecycle."
    ]
  },
  {
    tool: "research.propose_task_assignment",
    category: "SENSITIVE",
    canonicalService: "research-tasks.assignResearchTask",
    permission: "owner_admin",
    scope: "task",
    approval: "REQUIRED",
    reversibility: "REVERSIBLE",
    auditAction: "AGENT_APPROVAL_REQUESTED",
    idempotency: "AgentApproval unique idempotencyKey; no-op when already assigned",
    consequences: [
      "Changes the task's single active assignee and closes the previous assignment.",
      "Only OWNER/ADMIN members may request or approve this action."
    ]
  },
  {
    tool: "research.propose_task_completion",
    category: "SENSITIVE",
    canonicalService: "research-tasks.transitionResearchTask",
    permission: "resource_assignee_or_creator_or_admin",
    scope: "task",
    approval: "REQUIRED",
    reversibility: "SOFT_IRREVERSIBLE",
    auditAction: "AGENT_APPROVAL_REQUESTED",
    idempotency: "AgentApproval unique idempotencyKey; status transition is conditional",
    consequences: [
      "Marks the task DONE and records completion time.",
      "DONE is terminal in the current product lifecycle."
    ]
  }
]);

const POLICY_BY_TOOL: ReadonlyMap<string, AgentActionPolicy> = new Map(
  ACTION_POLICIES.map((policy) => [policy.tool, policy])
);

export function listAgentActionPolicies(): readonly AgentActionPolicy[] {
  return ACTION_POLICIES;
}

export function getAgentActionPolicy(tool: string): AgentActionPolicy | null {
  return POLICY_BY_TOOL.get(tool) ?? null;
}

/** Coarse gate evaluated before a tool executes or an approval is staged. */
export function actionPermissionAllows(
  gate: AgentPermissionGate,
  role: WorkspaceRole
): boolean {
  switch (gate) {
    case "owner_admin":
      return role === "owner" || role === "admin";
    case "run_owner":
    case "workspace_member":
    case "resource_creator_or_admin":
    case "resource_assignee_or_creator_or_admin":
    case "resource_author_or_admin":
      // Resource-level authority is resolved by the canonical service after
      // the resource has been loaded; every active member passes the coarse gate.
      return role === "owner" || role === "admin" || role === "member";
  }
}

export function isWriteAction(policy: AgentActionPolicy): boolean {
  return policy.category !== "READ";
}

export function requiresApproval(policy: AgentActionPolicy): boolean {
  return policy.approval === "REQUIRED";
}

export function mayExecuteAutomatically(policy: AgentActionPolicy): boolean {
  return policy.approval === "AUTO" && policy.category === "LOW_RISK";
}
