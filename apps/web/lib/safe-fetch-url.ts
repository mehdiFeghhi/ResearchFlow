/**
 * P1-T03 — centralized outbound HTTP security for ResearchFlow.
 *
 * Every server-side outbound request should go through `safeFetchUrl`. It:
 *   1. parses and canonicalizes the URL explicitly (no string-prefix checks);
 *   2. classifies IP literals and every DNS result against a blocklist of
 *      non-global IPv4/IPv6 ranges (including metadata and mapped addresses);
 *   3. rejects any hostname with a single blocked answer;
 *   4. pins the TCP/TLS connection to a *validated* IP via a custom agent while
 *      keeping the original hostname for SNI, certificate verification and the
 *      Host header — so no second, uncontrolled DNS lookup can occur;
 *   5. handles redirects manually, re-validating every hop and stripping
 *      sensitive headers on cross-origin redirects;
 *   6. applies connection/overall timeouts and optional response-size caps.
 *
 * This module is server-only (node:net/tls/dns/http/https). It deliberately
 * returns a standard `Response`, so existing callers keep their streaming and
 * error-handling semantics.
 */

import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import { Duplex, Readable } from "node:stream";
import { createLogger } from "./logging/logger";
import { LOG_EVENTS } from "./logging/types";

const log = createLogger({ category: "EXTERNAL_INTEGRATIONS", subsystem: "INTEGRATIONS" });

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export type SafeFetchErrorCode =
  | "invalid-url"
  | "disallowed-scheme"
  | "credentials-in-url"
  | "blocked-port"
  | "dns-error"
  | "no-address"
  | "blocked-address"
  | "redirect-blocked"
  | "redirect-limit"
  | "redirect-loop"
  | "timeout"
  | "response-too-large"
  | "request-failed";

export class SafeFetchError extends Error {
  readonly code: SafeFetchErrorCode;

  constructor(code: SafeFetchErrorCode) {
    super(`Outbound request rejected (${code}).`);
    this.name = "SafeFetchError";
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// Test-only policy seam (never available in production)
// ---------------------------------------------------------------------------

let allowedIpForTests: ((address: string) => boolean) | undefined;

/**
 * Test-only: let a local socket server be reached through the real transport
 * so pinning/redirect behaviour can be verified end-to-end. Production always
 * uses the full blocklist; this throws if someone tries to set it there.
 */
export function setAllowedIpAddressesForTests(predicate: ((address: string) => boolean) | undefined): void {
  if (process.env.NODE_ENV === "production" && predicate) {
    throw new Error("IP policy test override is not available in production");
  }
  allowedIpForTests = predicate;
}

// ---------------------------------------------------------------------------
// IP classification (BigInt-based; no dependency on an IP library)
// ---------------------------------------------------------------------------

const V4 = (a: number, b: number, c: number, d: number): bigint =>
  BigInt(((a * 256 + b) * 256 + c) * 256 + d);

function parseIpv4(address: string): bigint | null {
  if (net.isIP(address) !== 4) return null;
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return null;
  return V4(parts[0]!, parts[1]!, parts[2]!, parts[3]!);
}

/** Parse an IPv6 address into a 128-bit integer. Returns null for invalid/zoned forms. */
export function parseIpv6(address: string): bigint | null {
  let text = address;
  if (text.startsWith("[") && text.endsWith("]")) text = text.slice(1, -1);
  // Zone identifiers are ambiguous for policy purposes — reject them outright.
  if (text.includes("%")) return null;

  const halves = text.split("::");
  if (halves.length > 2) return null;

  const toGroups = (part: string): number[] | null => {
    if (!part) return [];
    const groups: number[] = [];
    for (const token of part.split(":")) {
      if (!token) return null;
      if (token.includes(".")) {
        // Embedded IPv4 (e.g. ::ffff:127.0.0.1) contributes two 16-bit groups.
        if (net.isIP(token) !== 4) return null;
        const n = parseIpv4(token);
        if (n === null) return null;
        groups.push(Number((n >> 16n) & 0xffffn), Number(n & 0xffffn));
      } else {
        if (!/^[0-9a-fA-F]{1,4}$/.test(token)) return null;
        groups.push(Number.parseInt(token, 16));
      }
    }
    return groups;
  };

  const left = toGroups(halves[0] ?? "");
  const right = toGroups(halves.length === 2 ? (halves[1] ?? "") : "");
  if (!left || !right) return null;
  const missing = halves.length === 2 ? 8 - left.length - right.length : 0;
  if (missing < 0) return null;
  const groups = [...left, ...Array<number>(missing).fill(0), ...right];
  if (groups.length !== 8) return null;

  let value = 0n;
  for (const group of groups) value = (value << 16n) | BigInt(group);
  return value;
}

type Cidr = { readonly base: bigint; readonly bits: bigint };

function cidr4(address: string, bits: number): Cidr {
  return { base: V4(...(address.split(".").map(Number) as [number, number, number, number])), bits: BigInt(bits) };
}

function ipv6Cidr(text: string, bits: number): Cidr {
  const value = parseIpv6(text);
  if (value === null) throw new Error(`Invalid IPv6 CIDR base: ${text}`);
  return { base: value, bits: BigInt(bits) };
}

function inCidr(value: bigint, { base, bits }: Cidr, width: bigint): boolean {
  const shift = width - bits;
  return (value >> shift) === (base >> shift);
}

/**
 * IANA special-purpose / non-global ranges. Deliberately conservative: when in
 * doubt, block. Documentation and benchmarking ranges are included because a
 * production deployment must never reach them.
 */
const BLOCKED_V4: readonly Cidr[] = [
  cidr4("0.0.0.0", 8), // "this network"
  cidr4("10.0.0.0", 8),
  cidr4("100.64.0.0", 10), // CGNAT
  cidr4("127.0.0.0", 8),
  cidr4("169.254.0.0", 16), // link-local + cloud metadata
  cidr4("172.16.0.0", 12),
  cidr4("192.0.0.0", 24), // IETF protocol assignments
  cidr4("192.0.2.0", 24), // documentation
  cidr4("192.31.196.0", 24), // AS112
  cidr4("192.52.193.0", 24), // AMT
  cidr4("192.88.99.0", 24), // deprecated 6to4 relay
  cidr4("192.168.0.0", 16),
  cidr4("192.175.48.0", 24), // direct delegation AS112
  cidr4("198.18.0.0", 15), // benchmarking
  cidr4("198.51.100.0", 24), // documentation
  cidr4("203.0.113.0", 24), // documentation
  cidr4("224.0.0.0", 4), // multicast
  cidr4("240.0.0.0", 4) // reserved (includes broadcast)
];

const BLOCKED_V6: readonly Cidr[] = [
  ipv6Cidr("::", 128), // unspecified
  ipv6Cidr("::1", 128), // loopback
  ipv6Cidr("::", 96), // IPv4-compatible / deprecated
  // NOTE: ::ffff:0:0/96 (IPv4-mapped) is intentionally NOT blanket-blocked —
  // only when the embedded IPv4 address is blocked (checked below).
  ipv6Cidr("64:ff9b::", 96), // NAT64 well-known prefix (can translate to any IPv4)
  ipv6Cidr("64:ff9b:1::", 48),
  ipv6Cidr("100::", 64), // discard-only
  ipv6Cidr("2001::", 23), // IETF protocol assignments
  ipv6Cidr("2001:db8::", 32), // documentation
  ipv6Cidr("2002::", 16), // 6to4 (embeds IPv4)
  ipv6Cidr("3fff::", 20), // documentation
  ipv6Cidr("5f00::", 16), // segment routing
  ipv6Cidr("2620:4f:8000::", 48), // discard-only service
  ipv6Cidr("fc00::", 7), // unique-local
  ipv6Cidr("fec0::", 10), // deprecated site-local
  ipv6Cidr("fe80::", 10), // link-local
  ipv6Cidr("ff00::", 8) // multicast
];

/** Classify a single address. `blocked` is true for every non-global destination. */
export function isBlockedIpAddress(address: string): { family: 4 | 6 | 0; blocked: boolean } {
  return classifyIpAddress(address, false);
}

/**
 * Ranges that remain forbidden even for an explicitly trusted internal host:
 * cloud metadata, link-local, documentation, benchmark, multicast, reserved
 * and translation prefixes. Private/loopback/ULA ranges are relaxed only when
 * `allowPrivate` is true (operator-trusted internal endpoint policy).
 */
const ALWAYS_BLOCKED_V4: readonly Cidr[] = [
  cidr4("0.0.0.0", 8),
  cidr4("169.254.0.0", 16), // link-local + cloud metadata
  cidr4("192.0.0.0", 24),
  cidr4("192.0.2.0", 24),
  cidr4("192.31.196.0", 24),
  cidr4("192.52.193.0", 24),
  cidr4("192.88.99.0", 24),
  cidr4("192.175.48.0", 24),
  cidr4("198.18.0.0", 15),
  cidr4("198.51.100.0", 24),
  cidr4("203.0.113.0", 24),
  cidr4("224.0.0.0", 4),
  cidr4("240.0.0.0", 4)
];

const TRUSTED_PRIVATE_V4: readonly Cidr[] = [
  cidr4("10.0.0.0", 8),
  cidr4("100.64.0.0", 10), // CGNAT / some private cluster networks
  cidr4("127.0.0.0", 8),
  cidr4("172.16.0.0", 12),
  cidr4("192.168.0.0", 16)
];

const ALWAYS_BLOCKED_V6: readonly Cidr[] = [
  ipv6Cidr("::", 128), // unspecified
  ipv6Cidr("::", 96), // IPv4-compatible / deprecated
  ipv6Cidr("64:ff9b::", 96), // NAT64 well-known prefix
  ipv6Cidr("64:ff9b:1::", 48),
  ipv6Cidr("100::", 64),
  ipv6Cidr("2001::", 23),
  ipv6Cidr("2001:db8::", 32),
  ipv6Cidr("2002::", 16),
  ipv6Cidr("3fff::", 20),
  ipv6Cidr("5f00::", 16),
  ipv6Cidr("2620:4f:8000::", 48),
  ipv6Cidr("fe80::", 10),
  ipv6Cidr("ff00::", 8)
];

const TRUSTED_PRIVATE_V6: readonly Cidr[] = [
  ipv6Cidr("::1", 128),
  ipv6Cidr("fc00::", 7),
  ipv6Cidr("fec0::", 10)
];

function classifyIpAddress(
  address: string,
  allowPrivate: boolean
): { family: 4 | 6 | 0; blocked: boolean } {
  // Test-only: allows a local test server to exercise the real socket path.
  // Guarded against production by setAllowedIpAddressesForTests itself.
  if (allowedIpForTests?.(address)) return { family: net.isIP(address) as 4 | 6 | 0, blocked: false };

  const v4 = parseIpv4(address);
  if (v4 !== null) {
    if (ALWAYS_BLOCKED_V4.some((cidr) => inCidr(v4, cidr, 32n))) return { family: 4, blocked: true };
    const isPrivate = BLOCKED_V4.some((cidr) => inCidr(v4, cidr, 32n));
    const trustedPrivate = TRUSTED_PRIVATE_V4.some((cidr) => inCidr(v4, cidr, 32n));
    return { family: 4, blocked: isPrivate && !(allowPrivate && trustedPrivate) };
  }

  let v6 = parseIpv6(address);
  if (v6 === null) return { family: 0, blocked: true }; // fail closed on anything unparseable

  // IPv4-mapped (::ffff:a.b.c.d), NAT64 (64:ff9b::a.b.c.d) and IPv4-compatible
  // forms embed an IPv4 address in the low 32 bits; classify that address too.
  const high = v6 >> 32n;
  const isMapped = high === 0xffffn;
  const isNat64 = high === (parseIpv6("64:ff9b::")! >> 32n);
  const isCompatible = high === 0n && v6 !== 0n && v6 !== 1n;
  if (isMapped || isNat64 || isCompatible) {
    const embedded = Number(v6 & 0xffffffffn);
    const embeddedV4 = V4((embedded >>> 24) & 255, (embedded >>> 16) & 255, (embedded >>> 8) & 255, embedded & 255);
    if (ALWAYS_BLOCKED_V4.some((cidr) => inCidr(embeddedV4, cidr, 32n))) return { family: 6, blocked: true };
    const isPrivate = BLOCKED_V4.some((cidr) => inCidr(embeddedV4, cidr, 32n));
    const trustedPrivate = TRUSTED_PRIVATE_V4.some((cidr) => inCidr(embeddedV4, cidr, 32n));
    if (isPrivate && !(allowPrivate && trustedPrivate)) return { family: 6, blocked: true };
  }

  if (ALWAYS_BLOCKED_V6.some((cidr) => inCidr(v6, cidr, 128n))) return { family: 6, blocked: true };
  const isPrivate = BLOCKED_V6.some((cidr) => inCidr(v6, cidr, 128n));
  const trustedPrivate = TRUSTED_PRIVATE_V6.some((cidr) => inCidr(v6, cidr, 128n));
  return { family: 6, blocked: isPrivate && !(allowPrivate && trustedPrivate) };
}

// ---------------------------------------------------------------------------
// URL parsing / normalization
// ---------------------------------------------------------------------------

/** Names that always refer to the local host, whatever DNS says. */
const LOCAL_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "localhost4",
  "localhost6",
  "ip6-localhost",
  "ip6-loopback",
  "ip6-localnet",
  "ip6-mcastprefix",
  "ip6-allnodes"
]);

export type ValidatedOutboundUrl = {
  readonly url: URL;
  readonly hostname: string; // normalized for DNS + TLS (trailing dot removed)
  readonly port: number;
  readonly secure: boolean;
  /** Exact operator-allowlisted host permitted to resolve privately. */
  readonly trustedPrivate: boolean;
};

export type OutboundSecurityPolicy = {
  /** Must be explicitly true to permit private/loopback destinations at all. */
  allowPrivateNetwork?: boolean;
  /** Exact hostnames (no wildcards) allowed to resolve to private/loopback IPs. */
  trustedPrivateHosts?: readonly string[];
};

function trustedPrivateHostSet(options: OutboundSecurityPolicy): Set<string> {
  return new Set(
    (options.trustedPrivateHosts ?? [])
      .map((host) => host.trim().replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase())
      .filter((host) => host.length > 0)
  );
}

export function validateOutboundUrl(
  raw: string,
  options: { requireHttps?: boolean } & OutboundSecurityPolicy = {}
): ValidatedOutboundUrl {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new SafeFetchError("invalid-url");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new SafeFetchError("disallowed-scheme");
  if (options.requireHttps !== false && url.protocol !== "https:") throw new SafeFetchError("disallowed-scheme");
  if (url.username || url.password) throw new SafeFetchError("credentials-in-url");

  const hostname = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (!hostname) throw new SafeFetchError("invalid-url");

  const trustedPrivate =
    options.allowPrivateNetwork === true && trustedPrivateHostSet(options).has(hostname);

  // Localhost aliases are rejected outright unless the operator explicitly
  // trusted that exact hostname for a private internal endpoint.
  if (
    !trustedPrivate &&
    (LOCAL_HOSTNAMES.has(hostname) || hostname.endsWith(".localhost"))
  ) {
    throw new SafeFetchError("blocked-address");
  }

  // IP literals are checked now; hostnames are checked after DNS resolution.
  if (net.isIP(hostname) && classifyIpAddress(hostname, trustedPrivate).blocked) {
    throw new SafeFetchError("blocked-address");
  }

  const port = url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80;
  return { url, hostname, port, secure: url.protocol === "https:", trustedPrivate };
}

// ---------------------------------------------------------------------------
// DNS resolution (injectable for tests)
// ---------------------------------------------------------------------------

export type DnsRecord = { readonly address: string; readonly family: number };
export type DnsLookup = (hostname: string) => Promise<readonly DnsRecord[]>;

const defaultDnsLookup: DnsLookup = (hostname) => lookup(hostname, { all: true, verbatim: true });
let dnsLookupOverride: DnsLookup | undefined;

/** Test-only seam: replace DNS resolution for the whole module. */
export function setSafeFetchDnsLookupForTests(lookupFn: DnsLookup | undefined): void {
  if (process.env.NODE_ENV === "production" && lookupFn) {
    throw new Error("DNS test override is not available in production");
  }
  dnsLookupOverride = lookupFn;
}

const MAX_DNS_RESULTS = 20;

async function resolveValidatedAddresses(
  hostname: string,
  dnsLookup?: DnsLookup,
  allowPrivate = false
): Promise<string[]> {
  if (net.isIP(hostname)) {
    if (classifyIpAddress(hostname, allowPrivate).blocked) throw new SafeFetchError("blocked-address");
    return [hostname];
  }

  let records: readonly DnsRecord[];
  try {
    records = await (dnsLookup ?? dnsLookupOverride ?? defaultDnsLookup)(hostname);
  } catch {
    throw new SafeFetchError("dns-error");
  }
  if (!records || records.length === 0) throw new SafeFetchError("no-address");
  if (records.length > MAX_DNS_RESULTS) throw new SafeFetchError("blocked-address");

  const addresses = records.map((record) => record.address);
  // Reject the whole hostname if ANY answer is unsafe: this closes the "mixed
  // public/private DNS" bypass and the common rebinding setup.
  if (addresses.some((address) => classifyIpAddress(address, allowPrivate).blocked)) {
    throw new SafeFetchError("blocked-address");
  }
  return addresses;
}

// ---------------------------------------------------------------------------
// Pinned connection agents
// ---------------------------------------------------------------------------

class PinnedHttpsAgent extends https.Agent {
  constructor(
    private readonly pinnedIp: string,
    private readonly tlsServername: string | undefined,
    private readonly connectTimeoutMs: number,
    options: https.AgentOptions
  ) {
    super(options);
  }

  override createConnection(
    options: http.ClientRequestArgs,
    callback?: (err: Error | null, stream: Duplex) => void
  ): Duplex {
    // Connect to the validated IP; keep the original hostname for SNI and for
    // Node's certificate identity check. No second DNS lookup happens here.
    const socket = tls.connect({
      ...(options as tls.ConnectionOptions),
      host: this.pinnedIp,
      servername: this.tlsServername,
      ALPNProtocols: ["http/1.1"]
    });
    // Connect-only timeout. Do NOT use the Agent's `timeout` option here: it
    // sets a socket inactivity timeout that would also kill long LLM streams.
    const connectTimer = setTimeout(() => socket.destroy(new SafeFetchError("timeout")), this.connectTimeoutMs);
    socket.once("secureConnect", () => clearTimeout(connectTimer));
    socket.once("error", () => clearTimeout(connectTimer));
    let done = false;
    const finish = (error: Error | null) => {
      if (done || !callback) return;
      done = true;
      callback(error, socket);
    };
    socket.once("secureConnect", () => finish(null));
    socket.once("error", finish);
    return socket;
  }
}

class PinnedHttpAgent extends http.Agent {
  constructor(private readonly pinnedIp: string, private readonly connectTimeoutMs: number, options: http.AgentOptions) {
    super(options);
  }

  override createConnection(
    options: http.ClientRequestArgs,
    callback?: (err: Error | null, stream: Duplex) => void
  ): Duplex {
    const socket = net.connect({ ...(options as net.NetConnectOpts), host: this.pinnedIp });
    const connectTimer = setTimeout(() => socket.destroy(new SafeFetchError("timeout")), this.connectTimeoutMs);
    socket.once("connect", () => clearTimeout(connectTimer));
    socket.once("error", () => clearTimeout(connectTimer));
    let done = false;
    const finish = (error: Error | null) => {
      if (done || !callback) return;
      done = true;
      callback(error, socket);
    };
    socket.once("connect", () => finish(null));
    socket.once("error", finish);
    return socket;
  }
}

// ---------------------------------------------------------------------------
// Request / response helpers
// ---------------------------------------------------------------------------

const SENSITIVE_HEADERS = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "api-key",
  "x-auth-token"
]);

/**
 * Normalize any HeadersInit into a plain record while PRESERVING the caller's
 * key casing: existing tests (and error messages) assert on `Authorization`
 * exactly as the caller wrote it. Case-insensitive handling happens where it
 * matters (sensitive-header stripping, host/content-length overrides).
 */
function toHeaderRecord(input: HeadersInit | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!input) return result;
  if (input instanceof Headers) {
    input.forEach((value, key) => {
      result[key] = value;
    });
  } else if (Array.isArray(input)) {
    for (const [key, value] of input as ReadonlyArray<readonly [string, string]>) result[key] = value;
  } else {
    for (const [key, value] of Object.entries(input)) {
      result[key] = value;
    }
  }
  return result;
}

function toResponseHeaders(source: http.IncomingHttpHeaders): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(source)) {
    if (value === undefined) continue;
    const values = Array.isArray(value) ? value : [value];
    for (const item of values) headers.append(name, item);
  }
  return headers;
}

function bodyBytes(body: BodyInit | null | undefined): Buffer | undefined {
  if (body == null) return undefined;
  if (typeof body === "string") return Buffer.from(body);
  if (body instanceof Uint8Array) return Buffer.from(body);
  if (body instanceof ArrayBuffer) return Buffer.from(body);
  throw new SafeFetchError("request-failed");
}

/** A redirect hop that was validated and followed. */
export type SafeFetchRedirect = {
  readonly from: string;
  readonly to: string;
  readonly status: number;
};

export type SafeFetchOptions = {
  /** Default: true. External requests must use HTTPS unless explicitly allowed. */
  requireHttps?: boolean;
  /** "error" rejects every redirect (used for credentialed LLM calls); "follow" validates each hop. Default: "follow". */
  redirect?: "error" | "follow";
  /** Default: 3. */
  maxRedirects?: number;
  /**
   * Optional exact port allowlist for the *destination* of every hop. Leave
   * unset for internal services that legitimately use a non-standard port;
   * general web retrieval should use `[80, 443]`.
   */
  allowedPorts?: readonly number[];
  /** Called after a redirect destination has been validated and before it is followed. */
  onRedirect?: (redirect: SafeFetchRedirect) => void;
  /** Header/connection timeout in ms (re-armed per redirect hop). Default: 15_000. */
  timeoutMs?: number;
  /** TCP connect timeout in ms. Default: 5_000. */
  connectTimeoutMs?: number;
  /** Optional response body cap. Streaming callers should leave it unset. */
  maxResponseBytes?: number;
  /**
   * Explicit operator policy for a trusted self-hosted internal endpoint.
   * Private/loopback destinations remain blocked unless this is true AND the
   * exact resolved hostname is listed in `trustedPrivateHosts`.
   */
  allowPrivateNetwork?: boolean;
  /** Exact hostnames permitted to resolve to private/loopback addresses. */
  trustedPrivateHosts?: readonly string[];
  /** Test seam: override DNS per call. */
  dnsLookup?: DnsLookup;
  /** Test seam: replace the transport while keeping all validation/pinning logic. */
  requestImpl?: SafeFetchTransport;
};

export type SafeFetchTransport = (
  target: ValidatedOutboundUrl,
  pinnedIp: string,
  init: RequestInit,
  options: SafeFetchOptions,
  signal: AbortSignal,
  onSettled: () => void
) => Promise<Response>;

let transportOverride: SafeFetchTransport | undefined;

/** Test-only seam: replace the HTTP transport for the whole module. */
export function setSafeFetchTransportForTests(impl: SafeFetchTransport | undefined): void {
  if (process.env.NODE_ENV === "production" && impl) {
    throw new Error("Transport test override is not available in production");
  }
  transportOverride = impl;
}

type RequestTarget = { readonly target: ValidatedOutboundUrl; readonly pinnedIp: string };

async function resolveTarget(rawUrl: string, options: SafeFetchOptions, dnsLookup?: DnsLookup): Promise<RequestTarget> {
  const policy: { requireHttps: boolean } & OutboundSecurityPolicy = {
    requireHttps: options.requireHttps ?? true,
    ...(options.allowPrivateNetwork !== undefined
      ? { allowPrivateNetwork: options.allowPrivateNetwork }
      : {}),
    ...(options.trustedPrivateHosts !== undefined
      ? { trustedPrivateHosts: options.trustedPrivateHosts }
      : {})
  };
  const target = validateOutboundUrl(rawUrl, policy);
  if (options.allowedPorts !== undefined && !options.allowedPorts.includes(target.port)) {
    throw new SafeFetchError("blocked-port");
  }
  const addresses = await resolveValidatedAddresses(
    target.hostname,
    dnsLookup,
    target.trustedPrivate
  );
  // All addresses were validated; pin to the first one for this connection.
  return { target, pinnedIp: addresses[0]! };
}

function agentFor(target: ValidatedOutboundUrl, pinnedIp: string, connectTimeoutMs: number) {
  // No Agent `timeout` option: it would become a socket-wide inactivity timer
  // and break long streaming responses. The agents enforce a connect-only
  // timeout themselves and clear it as soon as the socket is established.
  const options = { keepAlive: false };
  // SNI/certificate identity may only be a DNS name, never an IP literal.
  const servername = net.isIP(target.hostname) ? undefined : target.hostname;
  return target.secure
    ? new PinnedHttpsAgent(pinnedIp, servername, connectTimeoutMs, options)
    : new PinnedHttpAgent(pinnedIp, connectTimeoutMs, options);
}

function performRequest(
  target: ValidatedOutboundUrl,
  pinnedIp: string,
  init: RequestInit,
  options: SafeFetchOptions,
  signal: AbortSignal,
  onSettled: () => void
): Promise<Response> {
  const headers = toHeaderRecord(init.headers);
  const payload = bodyBytes(init.body);

  return new Promise<Response>((resolve, reject) => {
    const transport = target.secure ? https : http;
    // Strip any caller-supplied Host/Content-Length (any casing) so the ones we
    // derive from the validated target always win.
    const finalHeaders: Record<string, string> = {};
    for (const [name, value] of Object.entries(headers)) {
      const lower = name.toLowerCase();
      if (lower === "host" || lower === "content-length") continue;
      finalHeaders[name] = value;
    }
    finalHeaders.host = target.url.host;
    if (payload) finalHeaders["content-length"] = String(payload.length);
    const request = transport.request(
      {
        protocol: target.url.protocol,
        hostname: target.hostname,
        port: target.port,
        method: init.method ?? "GET",
        path: `${target.url.pathname}${target.url.search}`,
        headers: finalHeaders,
        agent: agentFor(target, pinnedIp, options.connectTimeoutMs ?? 5_000)
      },
      (response) => {
        // Headers arrived: stop this hop's header timeout so long-lived
        // streaming responses are not killed mid-stream. The abort listener
        // STAYS attached until the message closes — a caller signal must still
        // be able to tear down an in-flight body (that is how fetch behaves).
        onSettled();
        response.once("close", () => signal.removeEventListener("abort", abort));
        const status = response.statusCode ?? 502;
        const responseHeaders = toResponseHeaders(response.headers);
        // Fetch's Response constructor forbids a body for 204/205/304; upstream
        // 304 responses still carry headers (ETag/Last-Modified) for callers.
        if (status === 204 || status === 205 || status === 304) {
          response.resume();
          resolve(new Response(null, { status, headers: responseHeaders }));
          return;
        }
        resolve(
          new Response(Readable.toWeb(response) as ReadableStream<Uint8Array>, {
            status,
            headers: responseHeaders
          })
        );
      }
    );

    const abort = () => request.destroy(new SafeFetchError("timeout"));
    if (signal.aborted) {
      abort();
    } else {
      signal.addEventListener("abort", abort, { once: true });
    }
    request.once("error", (error) => {
      signal.removeEventListener("abort", abort);
      onSettled();
      reject(error instanceof SafeFetchError ? error : new SafeFetchError("request-failed"));
    });
    request.once("timeout", () => {
      request.destroy(new SafeFetchError("timeout"));
    });
    if (payload) request.write(payload);
    request.end();
  });
}

export function capBody(
  body: ReadableStream<Uint8Array> | null,
  max: number,
  onExceed?: () => void
): ReadableStream<Uint8Array> | null {
  if (!body) return null;
  const reader = body.getReader();
  let total = 0;
  // Pull-based: the source is not read or locked until the consumer asks for a
  // chunk, and a consumer that cancels can still cancel the source. An eager
  // pump would lock the source before the caller could discard an unwanted
  // response (for example an unsupported content type).
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      let result: ReadableStreamReadResult<Uint8Array>;
      try {
        result = await reader.read();
      } catch (error) {
        controller.error(error);
        return;
      }
      if (result.done) {
        controller.close();
        return;
      }
      total += result.value.byteLength;
      if (total > max) {
        onExceed?.();
        controller.error(new SafeFetchError("response-too-large"));
        try {
          await reader.cancel();
        } catch {
          // The cap failure is already reported; cancellation is best effort.
        }
        return;
      }
      controller.enqueue(result.value);
    },
    cancel(reason) {
      onExceed?.();
      return reader.cancel(reason);
    }
  });
}

/**
 * Perform an SSRF-safe outbound request. Returns a standard Response; the body
 * is streamed unless `maxResponseBytes` is set.
 */
export async function safeFetchUrl(url: string, init: RequestInit = {}, options: SafeFetchOptions = {}): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? 15_000;
  const timeoutController = new AbortController();
  const signal = init.signal ? AbortSignal.any([init.signal, timeoutController.signal]) : timeoutController.signal;
  const transport = options.requestImpl ?? transportOverride ?? performRequest;

  let clearHopTimer: (() => void) | undefined;
  let currentUrl = url;
  const headers = toHeaderRecord(init.headers);
  const visited = new Set<string>();
  const maxRedirects = options.maxRedirects ?? 3;
  const startedAt = Date.now();
  const host = (() => {
    try {
      return new URL(url).hostname;
    } catch {
      return "invalid-url";
    }
  })();
  const base = {
    operation: "safeFetchUrl",
    metadata: { host, method: init.method ?? "GET", timeoutMs }
  };

  let validatedRedirect: SafeFetchRedirect | undefined;

  try {
    for (let hops = 0; ; hops += 1) {
      const { target, pinnedIp } = await resolveTarget(currentUrl, options, options.dnsLookup);
      // Only report a redirect once its destination has passed URL, port and
      // DNS validation. Provenance never includes an unvalidated destination.
      if (validatedRedirect) {
        options.onRedirect?.(validatedRedirect);
        validatedRedirect = undefined;
      }
      const key = `${target.url.origin}${target.url.pathname}`;
      if (visited.has(key)) throw new SafeFetchError("redirect-loop");
      visited.add(key);
      // The caller may have aborted while DNS was resolving.
      if (signal.aborted) throw new SafeFetchError("timeout");

      // One header timeout per hop: every redirect hop re-arms it, and it stops
      // the moment this hop's headers arrive so streaming bodies survive.
      clearHopTimer?.();
      const hopTimer = setTimeout(() => timeoutController.abort(), timeoutMs);
      clearHopTimer = () => clearTimeout(hopTimer);

      // Each hop gets its own header copy: cross-origin stripping must not
      // retroactively mutate what an earlier hop sent (nor what callers observe).
      const response = await transport(
        target,
        pinnedIp,
        { ...init, headers: { ...headers } },
        options,
        signal,
        clearHopTimer
      );

      const isRedirect = response.status >= 300 && response.status <= 399;
      // For credentialed requests reject every 3xx outright — even one without
      // a Location header — so no redirect status can ever carry the key onward.
      if (options.redirect === "error" && isRedirect) {
        await response.body?.cancel();
        throw new SafeFetchError("redirect-blocked");
      }

      if (!isRedirect || !response.headers.has("location")) {
        const noBodyStatus = response.status === 204 || response.status === 205 || response.status === 304;
        const completed = noBodyStatus
          ? (await response.body?.cancel().catch(() => undefined),
            new Response(null, { status: response.status, statusText: response.statusText, headers: response.headers }))
          : options.maxResponseBytes === undefined
            ? response
            : new Response(capBody(response.body, options.maxResponseBytes, () => timeoutController.abort()), {
                status: response.status,
                statusText: response.statusText,
                headers: response.headers
              });
        log.debug(LOG_EVENTS.INTEGRATION_REQUEST_COMPLETED, {
          ...base,
          message: "Outbound request completed",
          durationMs: Date.now() - startedAt,
          outcome: completed.ok ? "SUCCESS" : "FAILURE",
          metadata: { ...base.metadata, status: completed.status, redirects: hops }
        });
        return completed;
      }

      if (hops >= maxRedirects) {
        await response.body?.cancel();
        throw new SafeFetchError("redirect-limit");
      }

      const location = response.headers.get("location")!;
      const next = new URL(location, target.url).toString();
      await response.body?.cancel();

      validatedRedirect = { from: currentUrl, to: next, status: response.status };

      const nextHost = new URL(next).host;
      if (nextHost !== target.url.host) {
        for (const name of Object.keys(headers)) {
          if (SENSITIVE_HEADERS.has(name.toLowerCase())) delete headers[name];
        }
      }
      currentUrl = next;
    }
  } catch (error) {
    const timeout = error instanceof SafeFetchError && error.code === "timeout";
    const event = timeout
      ? LOG_EVENTS.INTEGRATION_TIMEOUT
      : error instanceof SafeFetchError && error.code === "blocked-address"
        ? LOG_EVENTS.INTEGRATION_BLOCKED_REQUEST
        : LOG_EVENTS.INTEGRATION_REQUEST_FAILED;
    log.warn(event, {
      ...base,
      message: timeout ? "Outbound request timed out" : "Outbound request failed",
      durationMs: Date.now() - startedAt,
      error
    });
    throw error;
  } finally {
    clearHopTimer?.();
  }
}
