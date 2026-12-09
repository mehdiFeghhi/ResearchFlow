import { createHash } from "node:crypto";
import { getEnv, type Env } from "@/lib/env";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import { EndpointPolicyError, resolveTrustedEndpoint } from "../endpoint-policy";
import type { OcrBackendConfig } from "./types";

/**
 * T3-4a Docling extension — OCR backend resolution.
 *
 * OCR is enabled only when OCR_ENABLED is exactly "true", a model is named and
 * the endpoint passes the operator endpoint policy. Invalid configuration logs
 * and disables OCR; it never breaks FAST_TEXT or STRUCTURED parsing and never
 * throws into unrelated app startup.
 */

const log = createLogger({ category: "DOCUMENT_EXTRACTION", subsystem: "EXTRACTION" });

type OcrEnv = Pick<
  Env,
  | "OCR_ENABLED"
  | "OCR_SERVICE_URL"
  | "OCR_API_KEY"
  | "OCR_TIMEOUT_MS"
  | "OCR_MAX_RETRIES"
  | "OCR_PROVIDER"
  | "OCR_PRESET"
  | "OCR_MODEL"
  | "OCR_MODEL_REVISION"
  | "OCR_ALLOW_PRIVATE_NETWORK"
  | "OCR_TRUSTED_HOSTS"
>;

function chatCompletionsUrl(base: string): string {
  const url = new URL(base);
  const path = url.pathname.replace(/\/+$/, "");
  if (path.endsWith("/chat/completions")) {
    // Already a full endpoint.
  } else if (path.endsWith("/v1")) {
    url.pathname = `${path}/chat/completions`;
  } else {
    url.pathname = `${path}/v1/chat/completions`.replace(/\/{2,}/g, "/");
  }
  return url.toString();
}

function fingerprint(config: Omit<OcrBackendConfig, "fingerprint">): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        serviceUrl: config.serviceUrl,
        provider: config.provider,
        model: config.model,
        modelRevision: config.modelRevision,
        preset: config.preset,
        timeoutMs: config.timeoutMs,
        maxRetries: config.maxRetries,
        allowPrivateNetwork: config.allowPrivateNetwork
      }),
      "utf8"
    )
    .digest("hex");
}

export function resolveOcrConfig(env: OcrEnv = getEnv()): OcrBackendConfig | null {
  if (env.OCR_ENABLED !== "true") return null;

  const rawUrl = env.OCR_SERVICE_URL?.trim();
  if (!rawUrl) {
    log.info(LOG_EVENTS.OCR_DISABLED, {
      message: "OCR is enabled but OCR_SERVICE_URL is absent; OCR remains disabled",
      metadata: { reason: "missing_url" }
    });
    return null;
  }

  const model = env.OCR_MODEL?.trim();
  if (!model) {
    log.warn(LOG_EVENTS.OCR_CONFIGURATION_INVALID, {
      message: "OCR_MODEL is required when OCR is enabled; OCR is disabled",
      metadata: { reason: "missing_model" }
    });
    return null;
  }

  try {
    const endpoint = resolveTrustedEndpoint({
      rawUrl,
      allowPrivateNetwork: env.OCR_ALLOW_PRIVATE_NETWORK === "true",
      trustedHosts: (env.OCR_TRUSTED_HOSTS ?? "").split(",")
    });
    const config: Omit<OcrBackendConfig, "fingerprint"> = {
      serviceUrl: chatCompletionsUrl(endpoint.url),
      apiKey: env.OCR_API_KEY ?? null,
      provider: env.OCR_PROVIDER,
      model,
      modelRevision: env.OCR_MODEL_REVISION ?? null,
      preset: env.OCR_PRESET,
      timeoutMs: env.OCR_TIMEOUT_MS,
      maxRetries: env.OCR_MAX_RETRIES,
      allowPrivateNetwork: endpoint.allowPrivateNetwork,
      trustedHosts: endpoint.trustedPrivateHosts
    };
    return { ...config, fingerprint: fingerprint(config) };
  } catch (error) {
    log.warn(LOG_EVENTS.OCR_CONFIGURATION_INVALID, {
      message: "OCR_SERVICE_URL is not usable; OCR is disabled",
      metadata: {
        reason: error instanceof EndpointPolicyError ? error.reason : "invalid_endpoint"
      }
    });
    return null;
  }
}
