import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { Resend } from "resend";
import { prisma } from "@paper-viewer/db";
import type { EmailDeliveryKind, EmailDeliveryStatus } from "@prisma/client";
import { getEnv } from "@/lib/env";
import { sendSmtpMessage, SmtpError } from "@/lib/smtp-client";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";

const log = createLogger({ category: "EXTERNAL_INTEGRATIONS", subsystem: "INTEGRATIONS" });

/**
 * Transactional email boundary.
 *
 * A provider adapter returns an honest outcome: SENT only when the provider
 * accepted the message (or an explicit local capture adapter wrote it), never
 * DELIVERED without a trustworthy delivery confirmation. The database row is
 * the auditable delivery record; message bodies and action tokens are never
 * written to it or to logs.
 */
export type EmailMessage = {
  to: string;
  subject: string;
  html: string;
  text?: string;
};

export type EmailSendResult = {
  data?: { id?: string } | null;
  error?: unknown;
};

export type EmailSender = (message: EmailMessage & { from: string }) => Promise<EmailSendResult>;

export type EmailDeliveryOutcome = {
  status: EmailDeliveryStatus;
  provider: string;
  providerMessageId: string | null;
  errorCode: string | null;
};

export type EmailAdapter = {
  name: string;
  send(message: EmailMessage & { from: string }): Promise<EmailDeliveryOutcome>;
};

function safeErrorCode(error: unknown): string {
  if (error && typeof error === "object" && "name" in error) {
    const name = String((error as { name: unknown }).name).toLowerCase();
    if (/rate|limit/.test(name)) return "rate_limited";
    if (/validation|invalid/.test(name)) return "validation_error";
    if (/auth|key/.test(name)) return "authentication_error";
  }
  return "provider_error";
}

/** Sends a message and says whether it left the building (legacy boolean seam). */
export async function deliver(
  send: EmailSender,
  message: EmailMessage & { from: string }
): Promise<boolean> {
  let result: EmailSendResult;

  try {
    result = await send(message);
  } catch (error) {
    log.error(LOG_EVENTS.INTEGRATION_REQUEST_FAILED, {
      message: "Email send failed to complete",
      error,
      metadata: { integration: "email", subject: message.subject }
    });
    return false;
  }

  if (result.error) {
    log.error(LOG_EVENTS.INTEGRATION_REQUEST_FAILED, {
      message: "Email provider refused the send",
      error: result.error,
      metadata: { integration: "email", subject: message.subject }
    });
    return false;
  }

  return true;
}

async function sendViaResend(
  send: EmailSender,
  message: EmailMessage & { from: string }
): Promise<EmailDeliveryOutcome> {
  try {
    const result = await send(message);
    if (result.error) {
      log.error(LOG_EVENTS.INTEGRATION_REQUEST_FAILED, {
        message: "Email provider refused the send",
        error: result.error,
        metadata: { integration: "resend", subject: message.subject }
      });
      return { status: "FAILED", provider: "resend", providerMessageId: null, errorCode: safeErrorCode(result.error) };
    }
    return {
      status: "SENT",
      provider: "resend",
      providerMessageId: typeof result.data?.id === "string" ? result.data.id.slice(0, 200) : null,
      errorCode: null
    };
  } catch (error) {
    log.error(LOG_EVENTS.INTEGRATION_REQUEST_FAILED, {
      message: "Email send failed to complete",
      error,
      metadata: { integration: "resend", subject: message.subject }
    });
    return { status: "FAILED", provider: "resend", providerMessageId: null, errorCode: "provider_unreachable" };
  }
}

type EmailProviderName = "resend" | "smtp" | "file" | "none";

export function configuredEmailProvider(env: Record<string, string | undefined> = process.env): EmailProviderName {
  const requested = (env.EMAIL_PROVIDER ?? "").trim().toLowerCase();
  if (requested === "file") return "file";
  if (requested === "smtp") return env.SMTP_HOST ? "smtp" : "none";
  if (requested === "resend") return env.RESEND_API_KEY ? "resend" : "none";
  if (env.RESEND_API_KEY) return "resend";
  if (env.SMTP_HOST) return "smtp";
  if (env.EMAIL_OUTBOX_DIR && env.NODE_ENV !== "production") return "file";
  return "none";
}

/**
 * Local capture adapter for development/E2E. It writes the full message to a
 * mode-0600 JSON file under EMAIL_OUTBOX_DIR so a developer can open the link
 * without a mail provider; it never claims external delivery.
 */
async function sendViaFile(
  message: EmailMessage & { from: string },
  directory: string
): Promise<EmailDeliveryOutcome> {
  try {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const id = randomUUID();
    const file = join(directory, `${Date.now()}-${id}.json`);
    await writeFile(
      file,
      JSON.stringify({ id, from: message.from, to: message.to, subject: message.subject, html: message.html, text: message.text ?? null, createdAt: new Date().toISOString() }, null, 2),
      { encoding: "utf8", mode: 0o600 }
    );
    return { status: "SENT", provider: "file", providerMessageId: id, errorCode: null };
  } catch (error) {
    log.error(LOG_EVENTS.INTEGRATION_REQUEST_FAILED, {
      message: "Local email capture failed",
      error,
      metadata: { integration: "file", subject: message.subject }
    });
    return { status: "FAILED", provider: "file", providerMessageId: null, errorCode: "capture_failed" };
  }
}

function createConfiguredAdapter(): EmailAdapter {
  const env = getEnv();
  const provider = configuredEmailProvider();
  if (provider === "resend" && env.RESEND_API_KEY) {
    return {
      name: "resend",
      send: async (message) => {
        const resend = new Resend(env.RESEND_API_KEY);
        return sendViaResend((payload) => resend.emails.send(payload), message);
      }
    };
  }
  if (provider === "smtp" && env.SMTP_HOST) {
    const secureEnv = env.SMTP_SECURE;
    const port = env.SMTP_PORT ?? (secureEnv === "false" ? 587 : 465);
    const secure = secureEnv === undefined ? port === 465 : secureEnv === "true";
    return {
      name: "smtp",
      send: async (message) => {
        try {
          const result = await sendSmtpMessage(
            {
              host: env.SMTP_HOST!,
              port,
              secure,
              ...(env.SMTP_USER ? { user: env.SMTP_USER } : {}),
              ...(env.SMTP_PASSWORD ? { password: env.SMTP_PASSWORD } : {}),
              allowInsecure: env.SMTP_ALLOW_INSECURE === "true"
            },
            {
              from: message.from,
              to: message.to,
              subject: message.subject,
              html: message.html,
              ...(message.text ? { text: message.text } : {})
            }
          );
          return {
            status: "SENT" as const,
            provider: "smtp",
            providerMessageId: result.messageId.slice(0, 200),
            errorCode: null
          };
        } catch (error) {
          const errorCode = error instanceof SmtpError ? error.code : "smtp_failed";
          log.error(LOG_EVENTS.INTEGRATION_REQUEST_FAILED, {
            message: "SMTP submission failed",
            error,
            metadata: { integration: "smtp", subject: message.subject, errorCode }
          });
          return { status: "FAILED", provider: "smtp", providerMessageId: null, errorCode };
        }
      }
    };
  }
  if (provider === "file" && process.env.EMAIL_OUTBOX_DIR) {
    const directory = process.env.EMAIL_OUTBOX_DIR;
    return { name: "file", send: async (message) => sendViaFile(message, directory) };
  }
  return {
    name: "none",
    send: async () => ({ status: "NOT_CONFIGURED", provider: "none", providerMessageId: null, errorCode: "email_not_configured" })
  };
}

/** Whether this deployment can actually send email through an adapter. */
export function isEmailConfigured(): boolean {
  return configuredEmailProvider() !== "none";
}

/** Legacy boolean send used by simple callers. */
export async function sendEmail(message: EmailMessage): Promise<boolean> {
  const env = getEnv();
  const adapter = createConfiguredAdapter();
  if (adapter.name === "none") return false;
  const outcome = await adapter.send({ ...message, from: env.EMAIL_FROM });
  return outcome.status === "SENT";
}

export type SendTrackedEmailInput = EmailMessage & {
  kind: EmailDeliveryKind;
  locale?: string;
  recipientUserId?: string | null;
  workspaceId?: string | null;
  invitationId?: string | null;
  /** Test seam; production uses the configured adapter. */
  adapter?: EmailAdapter;
};

export type TrackedEmailResult = EmailDeliveryOutcome & { deliveryId: string };

/**
 * Send through the configured adapter and persist the real outcome. Never
 * throws: account flows must still show the same generic result if mail is
 * misconfigured, while the delivery row records NOT_CONFIGURED/FAILED.
 */
export async function sendTrackedEmail(input: SendTrackedEmailInput): Promise<TrackedEmailResult> {
  const env = getEnv();
  const adapter = input.adapter ?? createConfiguredAdapter();
  const locale = input.locale ?? "en";
  let deliveryId = "";
  try {
    const row = await prisma.emailDelivery.create({
      data: {
        kind: input.kind,
        recipientEmail: input.to.toLowerCase(),
        recipientUserId: input.recipientUserId ?? null,
        workspaceId: input.workspaceId ?? null,
        invitationId: input.invitationId ?? null,
        provider: adapter.name,
        status: "PENDING",
        subject: input.subject.slice(0, 300),
        locale
      },
      select: { id: true }
    });
    deliveryId = row.id;
  } catch (error) {
    log.error(LOG_EVENTS.INTEGRATION_REQUEST_FAILED, {
      message: "Email delivery record could not be created",
      error,
      metadata: { integration: adapter.name, kind: input.kind }
    });
  }

  const retryableCodes = new Set([
    "provider_unreachable",
    "provider_error",
    "rate_limited",
    "smtp_connect_failed",
    "smtp_timeout"
  ]);
  let outcome: EmailDeliveryOutcome = {
    status: "FAILED",
    provider: adapter.name,
    providerMessageId: null,
    errorCode: "not_attempted"
  };
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    outcome = await adapter.send({
      to: input.to,
      subject: input.subject,
      html: input.html,
      ...(input.text ? { text: input.text } : {}),
      from: env.EMAIL_FROM
    });
    const transient = outcome.status === "FAILED" && outcome.errorCode !== null && retryableCodes.has(outcome.errorCode);
    if (!transient || attempt === 2) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  if (deliveryId) {
    await prisma.emailDelivery
      .update({
        where: { id: deliveryId },
        data: {
          provider: outcome.provider,
          providerMessageId: outcome.providerMessageId,
          status: outcome.status,
          errorCode: outcome.errorCode,
          sentAt: outcome.status === "SENT" ? new Date() : null
        }
      })
      .catch((error) => {
        log.error(LOG_EVENTS.INTEGRATION_REQUEST_FAILED, {
          message: "Email delivery outcome could not be persisted",
          error,
          metadata: { integration: outcome.provider, status: outcome.status }
        });
      });
  }

  return { ...outcome, deliveryId };
}
