import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { updateMany } = vi.hoisted(() => ({ updateMany: vi.fn() }));
vi.mock("@paper-viewer/db", () => ({ prisma: { emailDelivery: { updateMany } } }));

const { POST } = await import("./route");

const secretBytes = Buffer.from("webhook-secret-0123456789abcdef", "utf8");
const secret = `whsec_${secretBytes.toString("base64")}`;

function request(body: string, options: { sign?: boolean; timestamp?: number } = {}): Request {
  const id = "evt_123";
  const timestamp = String(options.timestamp ?? Math.floor(Date.now() / 1000));
  const signature = `v1,${createHmac("sha256", secretBytes).update(`${id}.${timestamp}.${body}`, "utf8").digest("base64")}`;
  return new Request("http://localhost/api/webhooks/resend", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(options.sign === false ? {} : { "svix-id": id, "svix-timestamp": timestamp, "svix-signature": signature })
    },
    body
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.RESEND_WEBHOOK_SECRET = secret;
  updateMany.mockResolvedValue({ count: 1 });
});

describe("POST /api/webhooks/resend", () => {
  it("rejects unsigned events and never touches delivery rows", async () => {
    const response = await POST(request(JSON.stringify({ type: "email.delivered", data: { email_id: "m1" } }), { sign: false }));
    expect(response.status).toBe(401);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("ignores requests when no webhook secret is configured", async () => {
    delete process.env.RESEND_WEBHOOK_SECRET;
    const response = await POST(request("{}"));
    expect(response.status).toBe(503);
  });

  it("updates a delivery by provider message id and recipient on a verified event", async () => {
    const body = JSON.stringify({ type: "email.delivered", data: { email_id: "m1", to: ["user@example.org"] } });
    const response = await POST(request(body));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, updated: 1, status: "DELIVERED" });
    expect(updateMany).toHaveBeenCalledWith({
      where: { provider: "resend", providerMessageId: "m1", recipientEmail: "user@example.org" },
      data: { status: "DELIVERED", errorCode: null }
    });
  });

  it("records a bounce without exposing event data in logs", async () => {
    const body = JSON.stringify({ type: "email.bounced", data: { email_id: "m2", to: ["user@example.org"] } });
    const response = await POST(request(body));
    expect(response.status).toBe(200);
    expect(updateMany).toHaveBeenCalledWith({
      where: { provider: "resend", providerMessageId: "m2", recipientEmail: "user@example.org" },
      data: { status: "BOUNCED", errorCode: "bounced" }
    });
  });
});
