/** P1-T05 — handler registry. Only harmless infrastructure handlers ship by default. */
export type TaskHandlerContext = {
  readonly taskId: string;
  readonly workspaceId: string;
  readonly type: string;
  readonly payload: Record<string, unknown>;
  /** Server-resolved task creator; never a payload field. */
  readonly createdById?: string;
  reportProgress(progress: number, message?: string): Promise<void>;
};

export type TaskHandler = (context: TaskHandlerContext) => Promise<Record<string, unknown>>;

/** A no-op used for smoke tests and worker validation — not an AI feature. */
export const BUILTIN_HANDLERS: Readonly<Record<string, TaskHandler>> = {
  "infrastructure.noop": async () => ({ ok: true })
};

export function findHandler(
  type: string,
  extra: Readonly<Record<string, TaskHandler>> = {}
): TaskHandler | undefined {
  return extra[type] ?? BUILTIN_HANDLERS[type];
}
