import { z } from "zod";
import { ActivityError } from "./types";

export const ACTIVITY_CONTEXT_TYPES = [
  "WORKSPACE",
  "PROJECT",
  "TASK",
  "PAPER",
  "TOPIC",
  "LIBRARY_RESOURCE"
] as const;

export const ACTIVITY_SOURCE_VALUES = ["MANUAL", "TIMER", "CONTEXT_ASSISTED"] as const;
export const ACTIVITY_REVIEW_VALUES = ["PENDING_REVIEW", "CONFIRMED"] as const;
export const ACTIVITY_IDLE_VALUES = ["OFF", "ASK", "PAUSE"] as const;
export const ACTIVITY_SCOPES = ["personal", "project", "task", "workspace"] as const;
export const ACTIVITY_PRESETS = [
  "today",
  "yesterday",
  "this_week",
  "last_week",
  "this_month",
  "all_time",
  "custom"
] as const;

export const contextSchema = z
  .object({
    contextType: z.enum(ACTIVITY_CONTEXT_TYPES),
    contextId: z.string().trim().min(1).max(200),
    label: z.string().trim().max(200).nullable().optional(),
    source: z.enum(["EXPLICIT", "INFERRED"]).optional(),
    isPrimary: z.boolean().optional()
  })
  .strict();

export const startSchema = z
  .object({
    description: z.string().max(2_000).nullable().optional(),
    categoryId: z.string().trim().min(1).max(200).nullable().optional(),
    projectId: z.string().trim().min(1).max(200).nullable().optional(),
    taskId: z.string().trim().min(1).max(200).nullable().optional(),
    contexts: z.array(contextSchema).max(10).optional(),
    timezone: z.string().max(64).nullable().optional(),
    source: z.enum(["TIMER", "CONTEXT_ASSISTED"]).optional()
  })
  .strict();

export const manualSchema = z
  .object({
    mode: z.enum(["range", "duration"]),
    startedAt: z.string().datetime(),
    endedAt: z.string().datetime().nullable().optional(),
    durationSeconds: z.number().int().min(1).max(86_400).nullable().optional(),
    description: z.string().max(2_000).nullable().optional(),
    categoryId: z.string().trim().min(1).max(200).nullable().optional(),
    projectId: z.string().trim().min(1).max(200).nullable().optional(),
    taskId: z.string().trim().min(1).max(200).nullable().optional(),
    contexts: z.array(contextSchema).max(10).optional(),
    timezone: z.string().max(64).nullable().optional()
  })
  .strict();

export const updateSessionSchema = z
  .object({
    description: z.string().max(2_000).nullable().optional(),
    startedAt: z.string().datetime().optional(),
    endedAt: z.string().datetime().optional(),
    categoryId: z.string().trim().min(1).max(200).nullable().optional(),
    projectId: z.string().trim().min(1).max(200).nullable().optional(),
    taskId: z.string().trim().min(1).max(200).nullable().optional(),
    flaggedReason: z.string().max(500).nullable().optional(),
    version: z.number().int().min(1).optional()
  })
  .strict();

export const timerUpdateSchema = z
  .object({
    description: z.string().max(2_000).nullable().optional(),
    categoryId: z.string().trim().min(1).max(200).nullable().optional(),
    projectId: z.string().trim().min(1).max(200).nullable().optional(),
    taskId: z.string().trim().min(1).max(200).nullable().optional(),
    contexts: z.array(contextSchema).max(10).optional()
  })
  .strict();

export const splitSchema = z.object({ splitAt: z.string().datetime() }).strict();
export const mergeSchema = z.object({ otherId: z.string().trim().min(1).max(200) }).strict();
export const flagSchema = z.object({ reason: z.string().trim().min(1).max(500) }).strict();
export const bulkConfirmSchema = z
  .object({ sessionIds: z.array(z.string().trim().min(1).max(200)).min(1).max(100) })
  .strict();
export const removeContextSchema = z
  .object({
    contextType: z.enum(ACTIVITY_CONTEXT_TYPES),
    contextId: z.string().trim().min(1).max(200)
  })
  .strict();
export const presenceSchema = z
  .object({
    contextType: z.enum(ACTIVITY_CONTEXT_TYPES),
    contextId: z.string().trim().min(1).max(200),
    route: z.string().max(500).nullable().optional(),
    visible: z.boolean()
  })
  .strict();
export const preferenceSchema = z
  .object({
    idleAction: z.enum(ACTIVITY_IDLE_VALUES).optional(),
    idleThresholdSeconds: z.number().int().min(60).max(86_400).optional(),
    idleGraceSeconds: z.number().int().min(0).max(3_600).optional(),
    contextAssistEnabled: z.boolean().optional(),
    autoSwitchContext: z.boolean().optional()
  })
  .strict();
export const categorySchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    color: z.string().trim().max(32).nullable().optional()
  })
  .strict();

export function validationError(message = "Validation failed"): Response {
  return Response.json({ error: message, code: "INVALID_INPUT" }, { status: 400 });
}

export function forbiddenError(message = "Forbidden"): Response {
  return Response.json({ error: message, code: "FORBIDDEN" }, { status: 403 });
}

export function activityErrorResponse(error: unknown): Response {
  if (error instanceof ActivityError) {
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  }
  throw error;
}

export function parseDate(value: string | null | undefined): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export function parseNumber(value: string | null | undefined): number | undefined {
  if (!value) return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}
