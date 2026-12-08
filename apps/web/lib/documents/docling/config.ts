import { createHash } from "node:crypto";
import { getEnv, type Env } from "@/lib/env";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import { EndpointPolicyError, resolveTrustedEndpoint } from "../endpoint-policy";
import type { DoclingRuntimeConfig } from "./types";

/**
 * T3-4a Docling extension — server-side configuration resolution.
 *
 * A missing or invalid Docling endpoint does not affect FAST_TEXT or unrelated
 * startup. When the operator explicitly selects a STRUCTURED strategy, the
 * handler fails the run with a configuration error rather than silently
 * changing parser.
 */

const log = createLogger({ category: "DOCUMENT_EXTRACTION", subsystem: "EXTRACTION" });

type DoclingEnv = Pick<
  Env,
  | "DOCLING_SERVICE_URL"
  | "DOCLING_API_KEY"
  | "DOCLING_TIMEOUT_MS"
  | "DOCLING_MAX_RETRIES"
  | "DOCLING_ALLOW_PRIVATE_NETWORK"
  | "DOCLING_TRUSTED_HOSTS"
>;

function fingerprint(
  serviceUrl: string,
  timeoutMs: number,
  maxRetries: number,
  allowPrivateNetwork: boolean
): string {
  return createHash("sha256")
    .update(JSON.stringify({ serviceUrl, timeoutMs, maxRetries, allowPrivateNetwork }), "utf8")
    .digest("hex");
}

export function resolveDoclingConfig(env: DoclingEnv = getEnv()): DoclingRuntimeConfig | null {
  const rawUrl = env.DOCLING_SERVICE_URL?.trim();
  if (!rawUrl) {
    log.info(LOG_EVENTS.DOCLING_DISABLED, {
      message: "Docling is not configured; FAST_TEXT remains available",
      metadata: { reason: "missing_url" }
    });
    return null;
  }

  try {
    const endpoint = resolveTrustedEndpoint({
      rawUrl,
      allowPrivateNetwork: env.DOCLING_ALLOW_PRIVATE_NETWORK === "true",
      trustedHosts: (env.DOCLING_TRUSTED_HOSTS ?? "").split(",")
    });
    return {
      serviceUrl: endpoint.url,
      apiKey: env.DOCLING_API_KEY ?? null,
      timeoutMs: env.DOCLING_TIMEOUT_MS,
      maxRetries: env.DOCLING_MAX_RETRIES,
      allowPrivateNetwork: endpoint.allowPrivateNetwork,
      trustedPrivateHosts: endpoint.trustedPrivateHosts,
      fingerprint: fingerprint(
        endpoint.url,
        env.DOCLING_TIMEOUT_MS,
        env.DOCLING_MAX_RETRIES,
        endpoint.allowPrivateNetwork
      )
    };
  } catch (error) {
    log.warn(LOG_EVENTS.DOCLING_CONFIGURATION_INVALID, {
      message: "DOCLING_SERVICE_URL is not usable; Docling is disabled",
      metadata: {
        reason: error instanceof EndpointPolicyError ? error.reason : "invalid_endpoint"
      }
    });
    return null;
  }
}
