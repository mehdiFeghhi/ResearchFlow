/**
 * M9-C — personal-memory content policy.
 *
 * Hermes already blocks prompt-injection and exfiltration patterns from
 * entering the system prompt (its `memory` tool scans on write). This module
 * adds the ResearchFlow secret policy at the approval boundary: a staged memory
 * or skill write that contains credential-shaped material is refused, and
 * displayed entries are redacted so a secret never reaches the browser.
 *
 * The patterns are deliberately narrow. They match credential shapes, not
 * ordinary prose that merely mentions an API key or a password field.
 */

const SECRET_PATTERNS: ReadonlyArray<{ kind: string; pattern: RegExp }> = [
  { kind: "private-key", pattern: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { kind: "openai-key", pattern: /\bsk-[A-Za-z0-9_-]{20,}\b/ },
  { kind: "aws-access-key", pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { kind: "github-token", pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { kind: "slack-token", pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { kind: "jwt", pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
  {
    kind: "credential-assignment",
    pattern: /\b(?:password|passwd|secret|api[_-]?key|access[_-]?token)\s*[:=]\s*['"]?[A-Za-z0-9/+_.=-]{12,}/i
  }
];

export function findSecretKinds(text: string): string[] {
  const kinds: string[] = [];
  for (const { kind, pattern } of SECRET_PATTERNS) {
    if (pattern.test(text)) kinds.push(kind);
  }
  return kinds;
}

export function containsSecret(text: string): boolean {
  return findSecretKinds(text).length > 0;
}

export function redactSecrets(text: string): string {
  let output = text;
  for (const { pattern } of SECRET_PATTERNS) {
    output = output.replace(pattern, "[REDACTED]");
  }
  return output;
}

export type MemoryEntryView = {
  text: string;
  secretDetected: boolean;
};

export function viewMemoryEntry(text: string): MemoryEntryView {
  const kinds = findSecretKinds(text);
  return {
    text: kinds.length > 0 ? redactSecrets(text) : text,
    secretDetected: kinds.length > 0
  };
}
