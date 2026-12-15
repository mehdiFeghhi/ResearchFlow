/**
 * Resend (Svix) webhook signature verification and event mapping.
 *
 * Only a correctly signed, recent event can move an EmailDelivery row. The
 * route updates by provider message id, so a forged event cannot target a
 * different recipient by email address.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { EmailDeliveryStatus } from "@prisma/client";

const MAX_SKEW_SECONDS = 5 * 60;

function decodeSecret(secret: string): Buffer | null {
  const raw = secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret;
  try {
    const decoded = Buffer.from(raw, "base64");
    return decoded.length >= 16 ? decoded : null;
  } catch {
    return null;
  }
}

export function verifyResendWebhookSignature(input: {
  rawBody: string;
  headers: { id: string | null; timestamp: string | null; signature: string | null };
  secret: string;
  nowMs?: number;
}): { ok: true } | { ok: false; reason: "missing_headers" | "bad_timestamp" | "invalid_signature" | "bad_secret" } {
  const id = input.headers.id;
  const timestamp = input.headers.timestamp;
  const signatureHeader = input.headers.signature;
  if (!id || !timestamp || !signatureHeader) return { ok: false, reason: "missing_headers" };
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs((input.nowMs ?? Date.now()) / 1000 - ts) > MAX_SKEW_SECONDS) {
    return { ok: false, reason: "bad_timestamp" };
  }
  const key = decodeSecret(input.secret);
  if (!key) return { ok: false, reason: "bad_secret" };
  const signed = `${id}.${timestamp}.${input.rawBody}`;
  const expected = createHmac("sha256", key).update(signed, "utf8").digest();
  for (const part of signatureHeader.trim().split(/\s+/)) {
    const [version, value] = part.split(",", 2);
    if (version !== "v1" || !value) continue;
    let candidate: Buffer;
    try {
      candidate = Buffer.from(value, "base64");
    } catch {
      continue;
    }
    if (candidate.length === expected.length && timingSafeEqual(candidate, expected)) {
      return { ok: true };
    }
  }
  return { ok: false, reason: "invalid_signature" };
}

export type ResendWebhookUpdate = {
  providerMessageId: string;
  status: EmailDeliveryStatus;
  errorCode: string | null;
  eventType: string;
};

function firstRecipient(data: Record<string, unknown>): string | null {
  const value = data.to;
  const first = Array.isArray(value) ? value[0] : value;
  return typeof first === "string" && first.length > 0 && first.length <= 320 ? first.toLowerCase() : null;
}

export function mapResendWebhookEvent(payload: unknown): (ResendWebhookUpdate & { recipientEmail: string | null }) | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const event = payload as { type?: unknown; data?: unknown };
  const type = typeof event.type === "string" ? event.type : "";
  if (!event.data || typeof event.data !== "object" || Array.isArray(event.data)) return null;
  const data = event.data as Record<string, unknown>;
  const emailId = typeof data.email_id === "string" ? data.email_id.slice(0, 200) : "";
  if (!emailId) return null;
  const recipientEmail = firstRecipient(data);
  switch (type) {
    case "email.delivered":
      return { providerMessageId: emailId, status: "DELIVERED", errorCode: null, eventType: type, recipientEmail };
    case "email.bounced":
      return { providerMessageId: emailId, status: "BOUNCED", errorCode: "bounced", eventType: type, recipientEmail };
    case "email.complained":
      return { providerMessageId: emailId, status: "FAILED", errorCode: "complained", eventType: type, recipientEmail };
    case "email.failed":
      return { providerMessageId: emailId, status: "FAILED", errorCode: "provider_failed", eventType: type, recipientEmail };
    default:
      return null;
  }
}
