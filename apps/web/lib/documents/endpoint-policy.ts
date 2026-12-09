/**
 * T3-4a — shared, server-only endpoint policy for self-hosted infrastructure.
 *
 * Public endpoints must use HTTPS. A private/loopback endpoint is permitted
 * only when the operator explicitly enables private-network access AND lists
 * the exact hostname in a trusted-host allowlist. The allowlist never comes
 * from request data, a Workspace setting or an ordinary member.
 *
 * This module performs syntactic validation and produces the policy that the
 * final SSRF-safe transport re-validates after DNS resolution.
 */

export type TrustedEndpointConfig = {
  url: string;
  hostname: string;
  requireHttps: boolean;
  allowPrivateNetwork: boolean;
  trustedPrivateHosts: string[];
};

export type EndpointPolicyInput = {
  rawUrl: string;
  allowPrivateNetwork: boolean;
  trustedHosts: readonly string[];
};

export class EndpointPolicyError extends Error {
  readonly code = "ENDPOINT_POLICY_INVALID";

  constructor(readonly reason: string) {
    super(`Endpoint is not usable: ${reason}`);
    this.name = "EndpointPolicyError";
  }
}

export function parseTrustedHosts(value: string | undefined | null): string[] {
  if (typeof value !== "string") return [];
  return [
    ...new Set(
      value
        .split(",")
        .map((host) => host.trim().replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase())
        .filter((host) => host.length > 0)
    )
  ];
}

export function resolveTrustedEndpoint(input: EndpointPolicyInput): TrustedEndpointConfig {
  const raw = input.rawUrl.trim();
  if (raw.length === 0 || raw.length > 2_048) {
    throw new EndpointPolicyError("invalid_length");
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new EndpointPolicyError("invalid_url");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new EndpointPolicyError("unsupported_scheme");
  }
  if (url.username || url.password) {
    throw new EndpointPolicyError("credentials_in_url");
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (!hostname) throw new EndpointPolicyError("missing_hostname");

  const trustedPrivateHosts = parseTrustedHosts(input.trustedHosts.join(","));
  const trusted = input.allowPrivateNetwork && trustedPrivateHosts.includes(hostname);

  if (url.protocol === "http:" && !trusted) {
    throw new EndpointPolicyError("https_required");
  }
  if (
    !trusted &&
    (hostname === "localhost" ||
      hostname.endsWith(".localhost") ||
      hostname === "0.0.0.0" ||
      hostname === "::1")
  ) {
    throw new EndpointPolicyError("private_host_not_trusted");
  }

  return {
    url: url.toString(),
    hostname,
    requireHttps: !trusted,
    allowPrivateNetwork: trusted,
    trustedPrivateHosts: trusted ? trustedPrivateHosts : []
  };
}
