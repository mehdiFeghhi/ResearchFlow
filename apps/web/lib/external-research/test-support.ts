/**
 * Test-only helpers for M10-B. Not imported by production code.
 */

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { ExternalSearchServiceConfig } from "./config";

export const TEST_TOKEN = "m10b-test-internal-token-".padEnd(48, "x");
export const PUBLIC_TEST_IP = "93.184.216.34";

export function serviceConfig(overrides: Partial<ExternalSearchServiceConfig> = {}): ExternalSearchServiceConfig {
  return {
    host: "127.0.0.1",
    port: 0,
    internalToken: TEST_TOKEN,
    searxngUrl: "http://127.0.0.1:1",
    searxngTrustedHosts: ["127.0.0.1"],
    searxngTimeoutMs: 2_000,
    searxngMaxResponseBytes: 256 * 1024,
    searchTimeoutMs: 2_000,
    fetchTimeoutMs: 2_000,
    fetchMaxBytes: 64 * 1024,
    fetchMaxTextChars: 20_000,
    fetchRequireHttps: true,
    fetchAllowedPorts: [80, 443],
    maxResults: 10,
    maxRequestBytes: 8 * 1024,
    rateLimitPerMinute: 120,
    maxConcurrency: 4,
    userAgent: "ResearchFlow-ExternalSearch-Test/1.0",
    readinessTimeoutMs: 1_000,
    serviceVersion: "1.0.0-test",
    serviceCommit: "test",
    ...overrides
  };
}

export type FakeServer = {
  readonly url: string;
  readonly server: Server;
  close(): Promise<void>;
};

export async function startFakeServer(
  handler: (req: IncomingMessage, res: ServerResponse, body: string) => void
): Promise<FakeServer> {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
    req.on("end", () => handler(req, res, Buffer.concat(chunks).toString("utf8")));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("fake server has no TCP address");
  return {
    url: `http://127.0.0.1:${address.port}`,
    server,
    async close(): Promise<void> {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    }
  };
}

export function searchBody(results: unknown[], extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ query: "ignored", results, answers: [], suggestions: [], unresponsive_engines: [], ...extra });
}

export function jsonResponse(body: string, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers }
  });
}

/** Keep a promise pending until the signal aborts, then reject like safeFetchUrl. */
export function stalledUntilAbort(signal: AbortSignal): Promise<Response> {
  return new Promise<Response>((_resolve, reject) => {
    const fail = (): void => reject(new Error("aborted"));
    if (signal.aborted) fail();
    else signal.addEventListener("abort", fail, { once: true });
  });
}

export function publicDns(): () => Promise<Array<{ address: string; family: number }>> {
  return async () => [{ address: PUBLIC_TEST_IP, family: 4 }];
}
