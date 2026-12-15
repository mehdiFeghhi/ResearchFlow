import { prisma } from "@paper-viewer/db";
import { mapResendWebhookEvent, verifyResendWebhookSignature } from "@/lib/email-webhook";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const log = createLogger({ category: "EXTERNAL_INTEGRATIONS", subsystem: "INTEGRATIONS" });
const MAX_BODY_BYTES = 64 * 1024;

/**
 * Resend delivery/bounce webhook. The endpoint is unauthenticated at the HTTP
 * layer by design, but every event must pass Svix HMAC signature + timestamp
 * verification before it can update a delivery row. No raw body is logged.
 */
export async function POST(request: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) {
    return Response.json({ error: "Webhook not configured" }, { status: 503 });
  }
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return Response.json({ error: "Request body too large" }, { status: 413 });
  }
  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody, "utf8") > MAX_BODY_BYTES) {
    return Response.json({ error: "Request body too large" }, { status: 413 });
  }
  const verification = verifyResendWebhookSignature({
    rawBody,
    secret,
    headers: {
      id: request.headers.get("svix-id"),
      timestamp: request.headers.get("svix-timestamp"),
      signature: request.headers.get("svix-signature")
    }
  });
  if (!verification.ok) {
    log.warn(LOG_EVENTS.INTEGRATION_REQUEST_FAILED, {
      message: "Rejected email webhook with invalid signature",
      outcome: "DENIED",
      metadata: { integration: "resend_webhook", reason: verification.reason }
    });
    return Response.json({ error: "Invalid signature" }, { status: 401 });
  }
  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const update = mapResendWebhookEvent(payload);
  if (!update) {
    return Response.json({ ok: true, ignored: true }, { headers: { "cache-control": "no-store" } });
  }
  const where = {
    provider: "resend",
    providerMessageId: update.providerMessageId,
    ...(update.recipientEmail ? { recipientEmail: update.recipientEmail } : {})
  };
  const result = await prisma.emailDelivery.updateMany({
    where,
    data: {
      status: update.status,
      errorCode: update.errorCode
    }
  });
  log.info(LOG_EVENTS.EMAIL_DELIVERY_STATUS_UPDATED, {
    message: "Email delivery state updated by provider webhook",
    outcome: "SUCCESS",
    metadata: {
      integration: "resend_webhook",
      event: update.eventType,
      status: update.status,
      deliveredCount: result.count
    }
  });
  return Response.json(
    { ok: true, updated: result.count, status: update.status },
    { headers: { "cache-control": "no-store" } }
  );
}
