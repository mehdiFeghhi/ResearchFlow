/**
 * Translate the shared outbound-fetch error vocabulary into the external
 * search service vocabulary. The original message is never forwarded: it may
 * contain resolver details or an internal host.
 */

import { SafeFetchError } from "../safe-fetch-url";
import { ExternalSearchError } from "./errors";

export function mapSafeFetchError(error: unknown): ExternalSearchError {
  if (error instanceof ExternalSearchError) return error;
  if (error instanceof SafeFetchError) {
    switch (error.code) {
      case "timeout":
        return new ExternalSearchError("provider_timeout", "outbound request timed out");
      case "response-too-large":
        return new ExternalSearchError("too_large", "outbound response exceeded the byte cap");
      case "blocked-address":
      case "blocked-port":
      case "disallowed-scheme":
      case "credentials-in-url":
      case "invalid-url":
        return new ExternalSearchError("blocked_url", `outbound URL rejected: ${error.code}`);
      case "redirect-blocked":
      case "redirect-limit":
      case "redirect-loop":
        return new ExternalSearchError("redirect_blocked", `redirect rejected: ${error.code}`);
      case "dns-error":
      case "no-address":
      case "request-failed":
        return new ExternalSearchError("provider_unavailable", `outbound request failed: ${error.code}`);
    }
  }
  if (error instanceof Error && error.name === "AbortError") {
    return new ExternalSearchError("cancelled", "outbound request cancelled");
  }
  return new ExternalSearchError("internal_error", "unexpected outbound failure");
}
