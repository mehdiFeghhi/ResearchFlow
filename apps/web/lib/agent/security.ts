/**
 * M9-A — Agent security primitives.
 *
 * The sandbox token is derived from a server secret and the sandbox id; it is
 * never stored in plaintext and never reaches the browser. Identity fields are
 * rejected from model/tool arguments. Every persisted preview is redacted and
 * bounded so prompts, document text and credentials cannot accumulate in the
 * canonical event log.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Prisma } from "@prisma/client";

const TOKEN_PREFIX = "rf1";
const SANDBOX_ID = /^[A-Za-z0-9_-]{1,64}$/;
const IDENTITY_FIELDS = new Set([
  "userId",
  "user_id",
  "workspaceId",
  "workspace_id",
  "role",
  "membershipId",
  "membership_id",
  "agentId",
  "agent_id",
  "runId",
  "run_id",
  "sessionId",
  "session_id",
  "runAsUserId",
  "run_as_user_id"
]);
const SENSITIVE_KEY = /(api[-_ ]?key|token|secret|password|authorization|cookie|bearer|credential|private[-_ ]?key)/i;
const SECRET_TEXT_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/Bearer\s+[^\s"']+/gi, "Bearer [redacted]"],
  [/\b(sk|ghp|gho|github_pat|xox[baprs])-[A-Za-z0-9_-]{6,}/g, "[redacted-token]"],
  [/(api[-_ ]?key|token|secret|password)\s*[=:]\s*[^\s,;"']+/gi, "$1=[redacted]"],
  [/:\/\/[^/@\s]+@/g, "://[redacted]@"]
];

export function deriveSandboxToken(sandboxId: string, secret: string): string {
  if (!SANDBOX_ID.test(sandboxId)) {
    throw new Error("Invalid sandbox id");
  }
  const mac = createHmac("sha256", secret).update(`agent-sandbox:v1:${sandboxId}`).digest("base64url");
  return `${TOKEN_PREFIX}.${sandboxId}.${mac}`;
}

/** Returns the sandbox id for a well-formed, correctly signed token, else null. */
export function verifySandboxToken(token: string, secret: string): string | null {
  if (secret.length < 32) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [prefix, sandboxId, mac] = parts;
  if (prefix !== TOKEN_PREFIX || !sandboxId || !mac || !SANDBOX_ID.test(sandboxId)) return null;
  const expected = createHmac("sha256", secret).update(`agent-sandbox:v1:${sandboxId}`).digest("base64url");
  const actualBuffer = Buffer.from(mac);
  const expectedBuffer = Buffer.from(expected);
  if (actualBuffer.length !== expectedBuffer.length) return null;
  return timingSafeEqual(actualBuffer, expectedBuffer) ? sandboxId : null;
}

/** Canonical, order-independent hash for tool input / approval payload binding. */
export function hashPayload(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export function redactText(input: string, maxLength = 2_000): string {
  let output = input;
  for (const [pattern, replacement] of SECRET_TEXT_PATTERNS) {
    output = output.replace(pattern, replacement);
  }
  return output.length <= maxLength ? output : `${output.slice(0, Math.max(0, maxLength - 3))}...`;
}

/**
 * Reject model-supplied identity/authorization fields. Tool schemas are also
 * strict, so this is a second, independent guard.
 */
export function assertNoIdentityFields(args: Record<string, unknown>): void {
  for (const key of Object.keys(args)) {
    if (IDENTITY_FIELDS.has(key)) {
      throw new Error(`Identity field "${key}" is not allowed in tool arguments`);
    }
  }
}

export type BoundedPreviewOptions = {
  maxBytes?: number;
  maxString?: number;
  maxDepth?: number;
  maxKeys?: number;
};

/**
 * Produce a JSON-safe, redacted, size-bounded preview. Nested objects are kept
 * only a few levels deep; sensitive keys are dropped entirely.
 */
export function boundedPreview(
  value: unknown,
  options: BoundedPreviewOptions = {}
): Prisma.InputJsonValue | null {
  const maxBytes = options.maxBytes ?? 8_192;
  const maxString = options.maxString ?? 2_000;
  const maxDepth = options.maxDepth ?? 5;
  const maxKeys = options.maxKeys ?? 50;

  const walk = (input: unknown, depth: number): unknown => {
    if (input === null) return null;
    if (typeof input === "string") return redactText(input, maxString);
    if (typeof input === "number") return Number.isFinite(input) ? input : null;
    if (typeof input === "boolean") return input;
    if (typeof input === "bigint") return input.toString();
    if (depth >= maxDepth) return "[truncated]";
    if (Array.isArray(input)) {
      return input.slice(0, maxKeys).map((entry) => walk(entry, depth + 1));
    }
    if (typeof input === "object") {
      const result: Record<string, unknown> = {};
      let count = 0;
      for (const [key, entry] of Object.entries(input as Record<string, unknown>)) {
        if (count >= maxKeys) break;
        if (SENSITIVE_KEY.test(key)) continue;
        result[key] = walk(entry, depth + 1);
        count += 1;
      }
      return result;
    }
    return String(input);
  };

  const preview = walk(value, 0);
  if (preview === null) return null;
  const json = JSON.stringify(preview);
  if (json.length <= maxBytes) return preview as Prisma.InputJsonValue;
  return { truncated: true, preview: redactText(json, Math.max(64, maxBytes - 32)) };
}

/** Bound a tool result to a byte budget, returning the JSON-safe value and size. */
export function boundToolResult(value: unknown, maxBytes: number): { value: Prisma.InputJsonValue; bytes: number } {
  const json = JSON.stringify(value ?? null) ?? "null";
  const bytes = Buffer.byteLength(json, "utf8");
  if (bytes <= maxBytes) {
    return { value: (value ?? null) as Prisma.InputJsonValue, bytes };
  }
  const truncated = { truncated: true, preview: redactText(json, Math.max(64, maxBytes - 64)) };
  const truncatedBytes = Buffer.byteLength(JSON.stringify(truncated), "utf8");
  return { value: truncated as Prisma.InputJsonValue, bytes: truncatedBytes };
}
