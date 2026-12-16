/**
 * P1-T10-A — explicit task authorization contract.
 *
 * Task `type` is a string persisted on BackgroundTask. This registry is the
 * single server-side source of truth for two independent questions:
 *
 *  1. `workspaceContext` — does executing this task require live Workspace
 *     authorization (existence, ACTIVE status, resource membership)? Every
 *     task in the system does. Unknown types are treated as REQUIRED (fail
 *     closed): an unregistered type can never execute without validation.
 *
 *  2. `ownership` — is the creator a human member whose current membership
 *     must be re-verified at execution time (`USER`), or a service-owned task
 *     (`SYSTEM`) that is allowed to run without a human creator present?
 *     The approved P1/D-09b contract permits SYSTEM tasks, but they must be
 *     declared here explicitly on the server. A client-controlled payload
 *     field is never consulted for this decision.
 *
 * Only the standalone worker (scripts/task-worker.ts) executes tasks. There is
 * no in-process worker entry point that omits the validator.
 */

export type TaskWorkspacePolicy = {
  readonly workspaceContext: "REQUIRED";
  readonly ownership: "USER" | "SYSTEM";
};

const REQUIRED_USER: TaskWorkspacePolicy = { workspaceContext: "REQUIRED", ownership: "USER" };

/**
 * Registered task types and their execution-time authorization policy.
 * Add a new type here (and only here) when registering its handler.
 */
export const TASK_WORKSPACE_POLICY: Readonly<Record<string, TaskWorkspacePolicy>> = {
  /** Harmless smoke handler: still workspace-scoped, still requires a live creator. */
  "infrastructure.noop": REQUIRED_USER,
  /** Spends workspace quota and reads workspace-owned bytes: strictest policy. */
  "embedding.generate": REQUIRED_USER,
  /** T3-4a — page-aware extraction over Workspace-owned pinned bytes. */
  "document.extract": REQUIRED_USER,
  /** T3-4a — chunk generation from a Workspace-owned extraction run. */
  "document.chunk": REQUIRED_USER,
  /** T3-6 — bounded, scheduled, Workspace-scoped lazy backfill. System-owned:
   *  discovering already-authorized resources must not depend on one member
   *  remaining active. The Workspace itself is still revalidated at execution. */
  "document.backfill": { workspaceContext: "REQUIRED", ownership: "SYSTEM" },
  /** T3-5/D-38 — deliver canonical embeddings for one generation to Qdrant.
   *  System-owned: index consistency must not depend on the creator remaining a
   *  member. The Workspace itself is still revalidated at execution time. */
  "embedding.index": { workspaceContext: "REQUIRED", ownership: "SYSTEM" },
  /** T3-5a/D-38 — reconcile PostgreSQL metadata against Qdrant. */
  "embedding.reconcile": { workspaceContext: "REQUIRED", ownership: "SYSTEM" },
  /** M9-A — durable Hermes run supervision. User-owned: the runAs user's
   *  membership is revalidated at execution; the run itself is re-checked in
   *  the handler. No research tool or domain write is involved. */
  "agent.run": REQUIRED_USER,
  /** Literature Discovery Galaxy — bounded external scholarly neighborhood expansion. */
  "galaxy.expand": REQUIRED_USER
};

/** Fail closed: unknown/unregistered types get the strictest policy. */
export function taskWorkspacePolicy(type: string): TaskWorkspacePolicy {
  return TASK_WORKSPACE_POLICY[type] ?? REQUIRED_USER;
}

export function requiresWorkspaceAuthorization(type: string): boolean {
  return taskWorkspacePolicy(type).workspaceContext === "REQUIRED";
}
