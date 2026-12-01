/**
 * Test-only helpers for code paths that go through `safeFetchUrl`.
 *
 * Replaces the real transport and DNS resolver with stubs so tests never open
 * a socket or touch the resolver. The returned mock records `(url, init)`
 * pairs — the same shape the older `vi.stubGlobal("fetch", ...)` assertions
 * used, so existing expectations translate directly.
 *
 * Never import this outside test files.
 */
import { vi, type Mock } from "vitest";
import {
  setSafeFetchDnsLookupForTests,
  setSafeFetchTransportForTests,
  type SafeFetchTransport,
  type ValidatedOutboundUrl
} from "./safe-fetch-url";

export type SafeFetchStubHandler = (url: string, init: RequestInit) => Response | Promise<Response>;

/** Any globally routable address: proves validation passed without being useful. */
const ANY_PUBLIC_IP = "93.184.216.34";

export function stubSafeFetch(handler: SafeFetchStubHandler): Mock {
  const mock = vi.fn(handler);
  const transport: SafeFetchTransport = async (target: ValidatedOutboundUrl, _pinnedIp, init) =>
    mock(target.url.toString(), init);
  setSafeFetchTransportForTests(transport);
  setSafeFetchDnsLookupForTests(async () => [{ address: ANY_PUBLIC_IP, family: 4 }]);
  return mock;
}

export function unstubSafeFetch(): void {
  setSafeFetchTransportForTests(undefined);
  setSafeFetchDnsLookupForTests(undefined);
}
