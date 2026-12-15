import { beforeEach, describe, expect, it, vi } from "vitest";

const { create } = vi.hoisted(() => ({ create: vi.fn() }));
const { update } = vi.hoisted(() => ({ update: vi.fn() }));
vi.mock("@paper-viewer/db", () => ({
  prisma: {
    emailDelivery: {
      create,
      update
    }
  }
}));

const { configuredEmailProvider, deliver, sendTrackedEmail } = await import("./email");

const message = {
  from: "Paper Viewer <noreply@example.org>",
  to: "someone@example.com",
  subject: "Reset your Paper Viewer password",
  html: "<p>link</p>"
};

describe("deliver", () => {
  it("hands the provider the whole message, sender included", async () => {
    const send = vi.fn().mockResolvedValue({ error: null });

    await deliver(send, message);

    expect(send).toHaveBeenCalledWith(message);
  });

  it("reports success when the provider accepts", async () => {
    const send = vi.fn().mockResolvedValue({ data: { id: "abc" }, error: null });

    await expect(deliver(send, message)).resolves.toBe(true);
  });

  it("reports failure when the provider resolves with an error", async () => {
    // The shape that matters. The Resend SDK rejects only when the request
    // never completed, and answers everything the API itself refused — bad
    // key, unverified sender, rate limit — with an error field on a resolved
    // promise. Watching only for a rejection is how a send that never
    // happened comes back looking like a success.
    const send = vi.fn().mockResolvedValue({
      data: null,
      error: { name: "validation_error", message: "The from address is not verified." }
    });

    await expect(deliver(send, message)).resolves.toBe(false);
  });

  it("reports failure, rather than raising, when the call rejects", async () => {
    // Every caller has already done the part that matters before reaching
    // here — the reset token is stored, the invitation row exists and its
    // link is about to be shown on screen. Throwing would lose exactly that.
    const send = vi.fn().mockRejectedValue(new Error("socket hang up"));

    await expect(deliver(send, message)).resolves.toBe(false);
  });
});

describe("email adapter selection", () => {
  it("infers Resend, SMTP, file capture or none in a deterministic order", () => {
    expect(configuredEmailProvider({ EMAIL_PROVIDER: "resend", RESEND_API_KEY: "re_test" })).toBe("resend");
    expect(configuredEmailProvider({ EMAIL_PROVIDER: "resend" })).toBe("none");
    expect(configuredEmailProvider({ EMAIL_PROVIDER: "smtp", SMTP_HOST: "smtp.example.org" })).toBe("smtp");
    expect(configuredEmailProvider({ EMAIL_PROVIDER: "smtp" })).toBe("none");
    expect(configuredEmailProvider({ SMTP_HOST: "smtp.example.org" })).toBe("smtp");
    expect(configuredEmailProvider({ RESEND_API_KEY: "re_test", SMTP_HOST: "smtp.example.org" })).toBe("resend");
    expect(configuredEmailProvider({ EMAIL_PROVIDER: "file" })).toBe("file");
    expect(configuredEmailProvider({ EMAIL_OUTBOX_DIR: "/tmp/outbox", NODE_ENV: "development" })).toBe("file");
    expect(configuredEmailProvider({ EMAIL_OUTBOX_DIR: "/tmp/outbox", NODE_ENV: "production" })).toBe("none");
    expect(configuredEmailProvider({})).toBe("none");
  });
});

describe("sendTrackedEmail bounded retry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.EMAIL_FROM = "ResearchFlow <no-reply@example.org>";
    process.env.DATABASE_URL = "postgresql://test:test@localhost:5432/test";
    process.env.AUTH_SECRET = "test-auth-secret-for-email-tests-0123456789";
    process.env.INGEST_API_KEY = "test-ingest-key-for-email-tests-0123456789";
    create.mockResolvedValue({ id: "delivery_1" });
    update.mockResolvedValue({});
  });

  const baseInput = {
    kind: "VERIFICATION" as const,
    to: "user@example.org",
    subject: "Verify",
    html: "<p>link</p>",
    text: "link"
  };

  it("retries one transient failure and persists the final SENT outcome", async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce({ status: "FAILED", provider: "smtp", providerMessageId: null, errorCode: "smtp_connect_failed" })
      .mockResolvedValueOnce({ status: "SENT", provider: "smtp", providerMessageId: "<id@example.org>", errorCode: null });
    const result = await sendTrackedEmail({ ...baseInput, adapter: { name: "smtp", send } });
    expect(send).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ status: "SENT", provider: "smtp", deliveryId: "delivery_1" });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "SENT" }) }));
  });

  it("does not retry permanent validation failures or NOT_CONFIGURED", async () => {
    const send = vi.fn().mockResolvedValue({ status: "FAILED", provider: "resend", providerMessageId: null, errorCode: "validation_error" });
    const result = await sendTrackedEmail({ ...baseInput, adapter: { name: "resend", send } });
    expect(send).toHaveBeenCalledTimes(1);
    expect(result.status).toBe("FAILED");

    const unconfigured = vi.fn().mockResolvedValue({ status: "NOT_CONFIGURED", provider: "none", providerMessageId: null, errorCode: "email_not_configured" });
    await sendTrackedEmail({ ...baseInput, adapter: { name: "none", send: unconfigured } });
    expect(unconfigured).toHaveBeenCalledTimes(1);
  });
});
