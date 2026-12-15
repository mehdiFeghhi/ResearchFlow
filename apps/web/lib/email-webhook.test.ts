import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { mapResendWebhookEvent, verifyResendWebhookSignature } from "./email-webhook";

const secretBytes = Buffer.from("0123456789abcdef0123456789abcdef", "utf8");
const secret = `whsec_${secretBytes.toString("base64")}`;

function sign(body: string, id: string, timestamp: string): string {
  const signature = createHmac("sha256", secretBytes).update(`${id}.${timestamp}.${body}`, "utf8").digest("base64");
  return `v1,${signature}`;
}

describe("Resend/Svix webhook verification", () => {
  const body = JSON.stringify({ type: "email.delivered", data: { email_id: "msg_1", to: ["user@example.org"] } });
  const id = "msg_evt_1";
  const now = 1_800_000_000_000;

  it("accepts a correctly signed, recent event", () => {
    const timestamp = String(Math.floor(now / 1000));
    expect(
      verifyResendWebhookSignature({
        rawBody: body,
        secret,
        nowMs: now,
        headers: { id, timestamp, signature: sign(body, id, timestamp) }
      })
    ).toEqual({ ok: true });
  });

  it("rejects tampered bodies, wrong secrets and stale timestamps", () => {
    const timestamp = String(Math.floor(now / 1000));
    const signature = sign(body, id, timestamp);
    expect(
      verifyResendWebhookSignature({
        rawBody: `${body} `,
        secret,
        nowMs: now,
        headers: { id, timestamp, signature }
      })
    ).toEqual({ ok: false, reason: "invalid_signature" });
    expect(
      verifyResendWebhookSignature({
        rawBody: body,
        secret: `whsec_${Buffer.from("another-secret-value-0123456789").toString("base64")}`,
        nowMs: now,
        headers: { id, timestamp, signature }
      })
    ).toEqual({ ok: false, reason: "invalid_signature" });
    expect(
      verifyResendWebhookSignature({
        rawBody: body,
        secret,
        nowMs: now + 10 * 60 * 1000,
        headers: { id, timestamp, signature }
      })
    ).toEqual({ ok: false, reason: "bad_timestamp" });
    expect(
      verifyResendWebhookSignature({
        rawBody: body,
        secret,
        nowMs: now,
        headers: { id: null, timestamp, signature }
      })
    ).toEqual({ ok: false, reason: "missing_headers" });
  });
});

describe("Resend event mapping", () => {
  it("maps delivered, bounced, complained and failed events", () => {
    expect(mapResendWebhookEvent({ type: "email.delivered", data: { email_id: "m1", to: ["A@Example.org"] } })).toEqual({
      providerMessageId: "m1",
      status: "DELIVERED",
      errorCode: null,
      eventType: "email.delivered",
      recipientEmail: "a@example.org"
    });
    expect(mapResendWebhookEvent({ type: "email.bounced", data: { email_id: "m2" } })?.status).toBe("BOUNCED");
    expect(mapResendWebhookEvent({ type: "email.complained", data: { email_id: "m3" } })?.errorCode).toBe("complained");
    expect(mapResendWebhookEvent({ type: "email.failed", data: { email_id: "m4" } })?.errorCode).toBe("provider_failed");
  });

  it("ignores unknown or malformed events safely", () => {
    expect(mapResendWebhookEvent({ type: "email.delivery_delayed", data: { email_id: "m1" } })).toBeNull();
    expect(mapResendWebhookEvent({ type: "email.delivered", data: {} })).toBeNull();
    expect(mapResendWebhookEvent(null)).toBeNull();
    expect(mapResendWebhookEvent("x")).toBeNull();
  });
});
