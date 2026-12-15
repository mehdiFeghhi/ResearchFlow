import { afterEach, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import {
  capBody,
  isBlockedIpAddress,
  parseIpv6,
  safeFetchUrl,
  SafeFetchError,
  setAllowedIpAddressesForTests,
  validateOutboundUrl,
  type DnsLookup,
  type SafeFetchOptions
} from "./safe-fetch-url";

const PUBLIC_IP = "93.184.216.34";
const OTHER_PUBLIC_IP = "8.8.8.8";

function dns(map: Record<string, string[]>): DnsLookup {
  return async (hostname) => {
    const addresses = map[hostname];
    if (!addresses) throw new Error(`NXDOMAIN ${hostname}`);
    return addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
  };
}

const publicDns = dns({
  "llm.example": [PUBLIC_IP],
  "provider-b.example": [OTHER_PUBLIC_IP],
  "example.com": [PUBLIC_IP],
  "bücher.example": [PUBLIC_IP],
  "xn--bcher-kva.example": [PUBLIC_IP]
});

type SeenRequest = {
  hostname: string;
  pinnedIp: string;
  url: string;
  headers: Record<string, string>;
};

function transport(handler: (seen: SeenRequest, hop: number) => Response, hops: { value: number[] } = { value: [] }) {
  const seen: SeenRequest[] = [];
  const impl: NonNullable<SafeFetchOptions["requestImpl"]> = async (target, pinnedIp, init) => {
    const headers = (init.headers ?? {}) as Record<string, string>;
    const record: SeenRequest = {
      hostname: target.hostname,
      pinnedIp,
      url: target.url.toString(),
      headers
    };
    seen.push(record);
    const response = handler(record, seen.length);
    return response;
  };
  return { impl, seen };
}

describe("IP classification", () => {
  it("allows public IPv4 addresses", () => {
    for (const address of ["8.8.8.8", "1.1.1.1", "93.184.216.34"]) {
      expect(isBlockedIpAddress(address)).toEqual({ family: 4, blocked: false });
    }
  });

  it.each([
    "0.0.0.0",
    "0.1.2.3",
    "10.0.0.1",
    "100.64.0.1",
    "127.0.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "192.0.0.1",
    "192.0.2.1",
    "192.168.1.1",
    "198.18.0.1",
    "198.51.100.1",
    "203.0.113.1",
    "224.0.0.1",
    "240.0.0.1",
    "255.255.255.255"
  ])("blocks IPv4 special-purpose address %s", (address) => {
    expect(isBlockedIpAddress(address).blocked).toBe(true);
  });

  it.each([
    "::",
    "::1",
    "fc00::1",
    "fd00::1",
    "fec0::1",
    "fe80::1",
    "ff02::1",
    "2001:db8::1",
    "100::1",
    "2620:4f:8000::1",
    "64:ff9b::127.0.0.1",
    "::ffff:127.0.0.1",
    "::ffff:169.254.169.254",
    "::192.168.1.1"
  ])("blocks IPv6 special-purpose address %s", (address) => {
    expect(isBlockedIpAddress(address).blocked).toBe(true);
  });

  it("allows public IPv6 addresses", () => {
    for (const address of ["2606:4700::1111", "2001:4860:4860::8888", "::ffff:8.8.8.8"]) {
      expect(isBlockedIpAddress(address).blocked).toBe(false);
    }
  });

  it("parses compressed, expanded and IPv4-embedded IPv6 forms consistently", () => {
    expect(parseIpv6("::1")).toBe(parseIpv6("0:0:0:0:0:0:0:1"));
    expect(parseIpv6("::ffff:127.0.0.1")).toBe(parseIpv6("::ffff:7f00:1"));
    expect(parseIpv6("fe80::1%eth0")).toBeNull();
    expect(parseIpv6("not-an-ip")).toBeNull();
  });
});

describe("URL validation", () => {
  it("accepts https URLs and requires https by default", () => {
    expect(validateOutboundUrl("https://llm.example/v1").hostname).toBe("llm.example");
    expect(() => validateOutboundUrl("http://llm.example/v1")).toThrow(SafeFetchError);
    expect(validateOutboundUrl("http://93.184.216.34/v1", { requireHttps: false }).hostname).toBe("93.184.216.34");
  });

  it.each(["file:///etc/passwd", "ftp://example.com/x", "gopher://x/", "data:text/plain,hi", "javascript:alert(1)"])(
    "rejects unsupported protocol %s",
    (url) => {
      expect(() => validateOutboundUrl(url, { requireHttps: false })).toThrow(SafeFetchError);
    }
  );

  it("rejects malformed URLs and embedded credentials", () => {
    expect(() => validateOutboundUrl("not a url")).toThrow(SafeFetchError);
    expect(() => validateOutboundUrl("https://user:pass@llm.example/v1")).toThrow(SafeFetchError);
  });

  it("blocks loopback aliases and alternate IPv4 representations in URLs", () => {
    for (const url of [
      "https://localhost/v1",
      "https://127.0.0.1/v1",
      "https://2130706433/v1",
      "https://0x7f000001/v1",
      "https://[::1]/v1",
      "https://169.254.169.254/latest/meta-data"
    ]) {
      expect(() => validateOutboundUrl(url)).toThrow(SafeFetchError);
    }
  });

  it("normalizes trailing dots and internationalized domains", () => {
    expect(validateOutboundUrl("https://example.com./v1").hostname).toBe("example.com");
    expect(validateOutboundUrl("https://bücher.example/v1").hostname).toBe("xn--bcher-kva.example");
  });

  it("permits an explicitly trusted internal host without weakening the global policy", () => {
    const trusted = validateOutboundUrl("http://docling:8080/convert", {
      requireHttps: false,
      allowPrivateNetwork: true,
      trustedPrivateHosts: ["docling"]
    });
    expect(trusted.hostname).toBe("docling");
    expect(trusted.trustedPrivate).toBe(true);

    const untrusted = validateOutboundUrl("http://docling:8080/convert", {
      requireHttps: false,
      allowPrivateNetwork: true,
      trustedPrivateHosts: ["other"]
    });
    expect(untrusted.trustedPrivate).toBe(false);

    const disabled = validateOutboundUrl("http://docling:8080/convert", {
      requireHttps: false,
      allowPrivateNetwork: false,
      trustedPrivateHosts: ["docling"]
    });
    expect(disabled.trustedPrivate).toBe(false);
  });

  it("still blocks cloud metadata when a private host is trusted", () => {
    expect(() =>
      validateOutboundUrl("http://169.254.169.254/latest/meta-data", {
        requireHttps: false,
        allowPrivateNetwork: true,
        trustedPrivateHosts: ["169.254.169.254"]
      })
    ).toThrow(SafeFetchError);
  });
});

describe("destination port policy", () => {
  it("rejects a destination outside an explicit port allowlist before any request", async () => {
    const { impl, seen } = transport(() => new Response("ok"));
    await expect(
      safeFetchUrl("https://llm.example:8443/v1", {}, {
        dnsLookup: publicDns,
        requestImpl: impl,
        allowedPorts: [80, 443]
      })
    ).rejects.toMatchObject({ code: "blocked-port" });
    expect(seen).toHaveLength(0);
  });

  it("allows the default HTTPS port and applies the allowlist on redirect hops", async () => {
    const { impl, seen } = transport((seenRequest) =>
      seenRequest.url.includes("/start")
        ? new Response(null, { status: 302, headers: { location: "https://provider-b.example:8443/next" } })
        : new Response("ok")
    );
    await expect(
      safeFetchUrl("https://llm.example/start", {}, {
        dnsLookup: publicDns,
        requestImpl: impl,
        allowedPorts: [80, 443]
      })
    ).rejects.toMatchObject({ code: "blocked-port" });
    expect(seen).toHaveLength(1);
  });
});

describe("redirect provenance", () => {
  it("reports only validated redirect hops", async () => {
    const hops: Array<{ from: string; to: string; status: number }> = [];
    const { impl } = transport((seenRequest) =>
      seenRequest.url.endsWith("/v1")
        ? new Response(null, { status: 301, headers: { location: "https://provider-b.example/v2" } })
        : new Response("done")
    );
    const response = await safeFetchUrl("https://llm.example/v1", {}, {
      dnsLookup: publicDns,
      requestImpl: impl,
      onRedirect: (hop) => hops.push(hop)
    });
    expect(await response.text()).toBe("done");
    expect(hops).toEqual([
      { from: "https://llm.example/v1", to: "https://provider-b.example/v2", status: 301 }
    ]);
  });

  it("does not report a redirect destination that fails validation", async () => {
    const hops: Array<{ from: string; to: string; status: number }> = [];
    const { impl } = transport(() =>
      new Response(null, { status: 302, headers: { location: "https://10.0.0.5/private" } })
    );
    await expect(
      safeFetchUrl("https://llm.example/v1", {}, {
        dnsLookup: publicDns,
        requestImpl: impl,
        onRedirect: (hop) => hops.push(hop)
      })
    ).rejects.toMatchObject({ code: "blocked-address" });
    expect(hops).toHaveLength(0);
  });
});

describe("DNS resolution and pinning", () => {
  it("allows a trusted host to resolve privately while pinning the validated IP", async () => {
    const { impl, seen } = transport(() => new Response("ok"));
    const trustedDns = dns({ "docling": ["10.1.2.3"] });
    const response = await safeFetchUrl("http://docling:8080/convert", {}, {
      requireHttps: false,
      allowPrivateNetwork: true,
      trustedPrivateHosts: ["docling"],
      dnsLookup: trustedDns,
      requestImpl: impl
    });
    expect(await response.text()).toBe("ok");
    expect(seen[0]!.pinnedIp).toBe("10.1.2.3");
    expect(seen[0]!.hostname).toBe("docling");
  });

  it("rejects a private DNS answer for a non-trusted host", async () => {
    const { impl } = transport(() => new Response("ok"));
    await expect(
      safeFetchUrl("https://llm.example/v1", {}, {
        dnsLookup: dns({ "llm.example": ["10.0.0.5"] }),
        requestImpl: impl
      })
    ).rejects.toMatchObject({ code: "blocked-address" });
  });

  it("pins the connection to a validated DNS answer while preserving the hostname", async () => {
    const { impl, seen } = transport(() => new Response("ok"));
    const response = await safeFetchUrl("https://llm.example/v1", {}, { dnsLookup: publicDns, requestImpl: impl });
    expect(await response.text()).toBe("ok");
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ hostname: "llm.example", pinnedIp: PUBLIC_IP });
  });

  it("rejects private-only, mixed, empty and failing DNS results", async () => {
    const { impl } = transport(() => new Response("ok"));
    const cases: Array<[DnsLookup, string]> = [
      [dns({ "llm.example": ["10.0.0.5"] }), "blocked-address"],
      [dns({ "llm.example": [PUBLIC_IP, "10.0.0.5"] }), "blocked-address"],
      [dns({ "llm.example": [] }), "no-address"],
      [async () => { throw new Error("resolver down"); }, "dns-error"]
    ];
    for (const [lookupFn, code] of cases) {
      await expect(
        safeFetchUrl("https://llm.example/v1", {}, { dnsLookup: lookupFn, requestImpl: impl })
      ).rejects.toMatchObject({ code });
    }
  });

  it("never issues a request when DNS resolution fails", async () => {
    const { impl, seen } = transport(() => new Response("ok"));
    await expect(
      safeFetchUrl("https://llm.example/v1", {}, { dnsLookup: dns({ "llm.example": ["127.0.0.1"] }), requestImpl: impl })
    ).rejects.toThrow(SafeFetchError);
    expect(seen).toHaveLength(0);
  });

  it("re-resolves and rejects a rebinding hostname on a redirect hop", async () => {
    let call = 0;
    const rebinding: DnsLookup = async () => {
      call += 1;
      return [{ address: call === 1 ? PUBLIC_IP : "127.0.0.1", family: 4 }];
    };
    const { impl, seen } = transport(
      () => new Response(null, { status: 302, headers: { location: "https://llm.example/v2" } })
    );
    await expect(
      safeFetchUrl("https://llm.example/v1", {}, { dnsLookup: rebinding, requestImpl: impl })
    ).rejects.toMatchObject({ code: "blocked-address" });
    expect(seen).toHaveLength(1);
  });
});

describe("redirect policy", () => {
  it("follows a public-to-public redirect with a fresh validated IP", async () => {
    const { impl, seen } = transport((seenRequest) =>
      seenRequest.url.endsWith("/v1")
        ? new Response(null, { status: 301, headers: { location: "https://provider-b.example/v2" } })
        : new Response("done")
    );
    const response = await safeFetchUrl("https://llm.example/v1", {}, { dnsLookup: publicDns, requestImpl: impl });
    expect(await response.text()).toBe("done");
    expect(seen.map((s) => s.pinnedIp)).toEqual([PUBLIC_IP, OTHER_PUBLIC_IP]);
  });

  it.each([
    ["localhost", "https://localhost/v1", ["127.0.0.1"]],
    ["private IP", "https://10.0.0.5/v1", ["10.0.0.5"]],
    ["metadata", "https://169.254.169.254/latest/meta-data", ["169.254.169.254"]]
  ])("rejects a redirect to %s before any outbound request", async (_label, location, addresses) => {
    const lookupFn = dns({ "llm.example": [PUBLIC_IP], ...(location.includes("//") ? { [new URL(location).host]: addresses } : {}) });
    const { impl, seen } = transport(() => new Response(null, { status: 302, headers: { location } }));
    await expect(
      safeFetchUrl("https://llm.example/v1", {}, { dnsLookup: lookupFn, requestImpl: impl })
    ).rejects.toMatchObject({ code: "blocked-address" });
    expect(seen).toHaveLength(1); // only the first, legitimate hop
  });

  it("detects loops and enforces the redirect limit", async () => {
    const loop = transport(() => new Response(null, { status: 302, headers: { location: "https://llm.example/v1" } }));
    await expect(
      safeFetchUrl("https://llm.example/v1", {}, { dnsLookup: publicDns, requestImpl: loop.impl })
    ).rejects.toMatchObject({ code: "redirect-loop" });

    const chain = transport((_record, hop) =>
      new Response(null, { status: 302, headers: { location: `/next${hop}` } })
    );
    await expect(
      safeFetchUrl("https://llm.example/v1", {}, { dnsLookup: publicDns, requestImpl: chain.impl, maxRedirects: 2 })
    ).rejects.toMatchObject({ code: "redirect-limit" });
  });

  it("strips Authorization and other sensitive headers on cross-origin redirects", async () => {
    const { impl, seen } = transport((seenRequest) =>
      seenRequest.url.endsWith("/v1")
        ? new Response(null, { status: 302, headers: { location: "https://provider-b.example/v2" } })
        : new Response("ok")
    );
    const response = await safeFetchUrl(
      "https://llm.example/v1",
      { headers: { authorization: "Bearer sk-secret", cookie: "session=abc" } },
      { dnsLookup: publicDns, requestImpl: impl }
    );
    expect(await response.text()).toBe("ok");
    expect(seen[0]!.headers.authorization).toBe("Bearer sk-secret");
    expect(seen[1]!.headers.authorization).toBeUndefined();
    expect(seen[1]!.headers.cookie).toBeUndefined();
  });

  it("rejects every redirect for credentialed LLM requests (redirect: error)", async () => {
    const { impl, seen } = transport(() => new Response(null, { status: 302, headers: { location: "https://provider-b.example/v2" } }));
    await expect(
      safeFetchUrl("https://llm.example/v1", {}, { dnsLookup: publicDns, requestImpl: impl, redirect: "error" })
    ).rejects.toMatchObject({ code: "redirect-blocked" });
    expect(seen).toHaveLength(1);
  });

  it("rejects a 3xx without a Location for credentialed requests", async () => {
    const { impl } = transport(() => new Response("moved", { status: 301 }));
    await expect(
      safeFetchUrl("https://llm.example/v1", {}, { dnsLookup: publicDns, requestImpl: impl, redirect: "error" })
    ).rejects.toMatchObject({ code: "redirect-blocked" });
  });
});

describe("resource and streaming limits", () => {
  it("caps oversized responses", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(8));
        controller.enqueue(new Uint8Array(8));
        controller.close();
      }
    });
    const limited = capBody(stream, 10);
    await expect(new Response(limited).text()).rejects.toMatchObject({ code: "response-too-large" });
  });

  it("preserves streaming responses", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("first"));
        controller.enqueue(new TextEncoder().encode("second"));
        controller.close();
      }
    });
    const { impl } = transport(() => new Response(stream));
    const response = await safeFetchUrl("https://llm.example/v1", {}, { dnsLookup: publicDns, requestImpl: impl });
    const reader = response.body!.getReader();
    const chunks: string[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(new TextDecoder().decode(value));
    }
    expect(chunks).toEqual(["first", "second"]);
  });

  it("aborts a stalled request after the timeout", async () => {
    const stalled: NonNullable<SafeFetchOptions["requestImpl"]> = (_target, _ip, _init, _options, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new SafeFetchError("timeout")));
      });
    await expect(
      safeFetchUrl("https://llm.example/v1", {}, { dnsLookup: publicDns, requestImpl: stalled, timeoutMs: 10 })
    ).rejects.toMatchObject({ code: "timeout" });
  });

  it("propagates caller aborts", async () => {
    const controller = new AbortController();
    const stalled: NonNullable<SafeFetchOptions["requestImpl"]> = (_target, _ip, _init, _options, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new SafeFetchError("timeout")));
      });
    const pending = safeFetchUrl(
      "https://llm.example/v1",
      { signal: controller.signal },
      { dnsLookup: publicDns, requestImpl: stalled, timeoutMs: 1000 }
    );
    controller.abort();
    await expect(pending).rejects.toBeInstanceOf(SafeFetchError);
  });
});

describe("real transport — local socket (no external requests)", () => {
  let server: Server | undefined;
  let port = 0;
  const received: { url: string; headers: Record<string, string | string[] | undefined> }[] = [];

  afterEach(async () => {
    setAllowedIpAddressesForTests(undefined);
    if (server) {
      await new Promise<void>((resolve, reject) =>
        server!.close((error) => (error ? reject(error) : resolve()))
      );
    }
    server = undefined;
  });

  async function startServer(): Promise<void> {
    received.length = 0;
    server = createServer((request, response) => {
      received.push({ url: request.url ?? "", headers: request.headers });
      if (request.url === "/redirect") {
        response.writeHead(302, { location: `http://pin-b.test:${port}/final` });
        response.end();
      } else if (request.url === "/slow") {
        // Deliberate idle gap longer than the connect timeout: a socket-wide
        // inactivity timer would kill this stream, a connect-only one will not.
        response.writeHead(200, { "content-type": "text/plain" });
        response.write("a");
        setTimeout(() => response.end("b"), 150);
      } else {
        response.writeHead(200, { "content-type": "text/plain" });
        response.end("ok");
      }
    });
    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("test server has no port");
    port = address.port;
  }

  function countingDns(): { lookup: DnsLookup; calls: () => number } {
    let calls = 0;
    return {
      lookup: async () => {
        calls += 1;
        return [{ address: "127.0.0.1", family: 4 }];
      },
      calls: () => calls
    };
  }

  it("pins the socket to the validated IP with one DNS lookup and preserves the Host header", async () => {
    await startServer();
    // The test-only IP override is the ONLY reason a loopback socket is legal
    // here; the DNS name is otherwise unresolvable, so a second lookup by the
    // transport would fail. Success therefore proves connection pinning.
    setAllowedIpAddressesForTests((address) => address === "127.0.0.1");
    const dns = countingDns();

    const response = await safeFetchUrl(
      `http://pin.test:${port}/hello`,
      {},
      { requireHttps: false, dnsLookup: dns.lookup }
    );

    expect(await response.text()).toBe("ok");
    expect(dns.calls()).toBe(1);
    expect(received).toHaveLength(1);
    expect(received[0]!.url).toBe("/hello");
    expect(received[0]!.headers.host).toBe(`pin.test:${port}`);
  });

  it("never opens a socket to a blocked destination", async () => {
    await startServer();
    await expect(
      safeFetchUrl(`http://127.0.0.1:${port}/admin`, {}, { requireHttps: false })
    ).rejects.toMatchObject({ code: "blocked-address" });
    expect(received).toHaveLength(0);
  });

  it("keeps a streaming body alive past the connect timeout", async () => {
    await startServer();
    setAllowedIpAddressesForTests((address) => address === "127.0.0.1");
    const dns = countingDns();

    const response = await safeFetchUrl(
      `http://pin.test:${port}/slow`,
      {},
      { requireHttps: false, dnsLookup: dns.lookup, connectTimeoutMs: 20, timeoutMs: 1_000 }
    );

    expect(await response.text()).toBe("ab");
  });

  it("re-validates redirect hops over real sockets and strips Authorization cross-origin", async () => {    await startServer();
    setAllowedIpAddressesForTests((address) => address === "127.0.0.1");
    const dns = countingDns();

    const response = await safeFetchUrl(
      `http://pin.test:${port}/redirect`,
      { headers: { Authorization: "Bearer sk-secret" } },
      { requireHttps: false, dnsLookup: dns.lookup }
    );

    expect(await response.text()).toBe("ok");
    expect(received.map((entry) => entry.url)).toEqual(["/redirect", "/final"]);
    expect(received[0]!.headers.authorization).toBe("Bearer sk-secret");
    expect(received[1]!.headers.authorization).toBeUndefined();
    expect(dns.calls()).toBe(2);
  });
});

describe("conditional 304 responses", () => {
  it("returns headers with a null body instead of constructing an invalid Response", async () => {
    const response = await safeFetchUrl(
      "https://example.com/article",
      {},
      {
        dnsLookup: publicDns,
        maxResponseBytes: 100,
        requestImpl: async () => new Response(null, { status: 304, headers: { ETag: '"v1"' } })
      }
    );
    expect(response.status).toBe(304);
    expect(response.headers.get("etag")).toBe('"v1"');
    expect(await response.text()).toBe("");
  });
});
