/**
 * Optional JavaScript-rendered website capture via an isolated headless
 * Chromium process.
 *
 * The browser never talks to the network directly: every HTTP(S) request made
 * by the page is intercepted in the Node route handler and fetched through
 * ResearchFlow's canonical SSRF-safe `safeFetchUrl` (scheme, DNS, private
 * network, redirect and byte limits). The browser context is ephemeral per
 * capture, carries no shared cookie jar or profile, blocks downloads/service
 * workers/dialogs, and only attaches the user's scoped session header to the
 * exact website host.
 */
import { safeFetchUrl } from "@/lib/safe-fetch-url";

export type BrowserRenderSessionHeader = {
  name: "cookie" | "authorization";
  value: string;
};

export type BrowserRenderInput = {
  url: string;
  sessionHeader?: BrowserRenderSessionHeader | null | undefined;
  executablePath: string;
  timeoutMs?: number | undefined;
  etag?: string | null | undefined;
  lastModified?: string | null | undefined;
};

export type BrowserRenderResult = {
  html: string;
  finalUrl: string;
  httpStatus: number;
  contentType: string | null;
  contentLanguage: string | null;
  etag: string | null;
  lastModified: string | null;
  embedBlocked: boolean;
  notModified: boolean;
};

function headersBlockEmbedding(headers: Headers): boolean {
  if (headers.get("x-frame-options")) return true;
  const csp = headers.get("content-security-policy");
  return Boolean(csp && /frame-ancestors\s+('none'|'self')/i.test(csp));
}

const ALLOWED_RESPONSE_HEADERS = new Set([
  "content-type",
  "content-language",
  "cache-control",
  "etag",
  "last-modified",
  "location"
]);

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export async function renderWebsiteInBrowser(input: BrowserRenderInput): Promise<BrowserRenderResult> {
  const { chromium } = await import("playwright-core");
  const target = new URL(input.url);
  const loopback = LOOPBACK_HOSTS.has(target.hostname.toLowerCase());
  const timeoutMs = input.timeoutMs ?? 20_000;
  const browser = await chromium.launch({
    executablePath: input.executablePath,
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu",
      "--disable-extensions",
      "--disable-background-networking",
      "--disable-sync",
      "--metrics-recording-only",
      "--no-first-run",
      "--safebrowsing-disable-auto-update",
      "--disable-component-update",
      "--disable-default-apps",
      "--mute-audio"
    ]
  });
  try {
    const context = await browser.newContext({
      javaScriptEnabled: true,
      acceptDownloads: false,
      ignoreHTTPSErrors: false,
      serviceWorkers: "block",
      viewport: { width: 1280, height: 900 },
      locale: "en-US",
      userAgent: "Mozilla/5.0 (compatible; ResearchFlow-ResearchBrowser/1.0)",
      extraHTTPHeaders: {}
    });
    let finalUrl = input.url;
    const state: {
      main: {
        status: number;
        contentType: string | null;
        contentLanguage: string | null;
        etag: string | null;
        lastModified: string | null;
        embedBlocked: boolean;
        notModified: boolean;
        finalUrl: string;
      } | null;
    } = { main: null };
    await context.route("**/*", async (route) => {
      const request = route.request();
      try {
        const rawUrl = request.url();
        const method = request.method().toUpperCase();
        if (method !== "GET" && method !== "HEAD") {
          await route.abort("blockedbyclient");
          return;
        }
        const requestUrl = new URL(rawUrl);
        if (requestUrl.protocol !== "http:" && requestUrl.protocol !== "https:") {
          await route.abort("blockedbyclient");
          return;
        }
        const isLocalHost = LOOPBACK_HOSTS.has(requestUrl.hostname.toLowerCase());
        // Private/loopback network access is only allowed when the canonical
        // page itself is an explicit local-development loopback URL. A public
        // page can never use the browser renderer to reach localhost/metadata.
        const localAllowed = loopback && isLocalHost;
        if (requestUrl.protocol === "http:" && !localAllowed) {
          await route.abort("blockedbyclient");
          return;
        }
        const incoming = request.headers();
        const isMainDocument = rawUrl === input.url;
        const headers: Record<string, string> = {
          Accept: typeof incoming.accept === "string" ? incoming.accept : "*/*",
          "Accept-Encoding": "identity",
          "User-Agent": "Mozilla/5.0 (compatible; ResearchFlow-ResearchBrowser/1.0)"
        };
        if (typeof incoming["accept-language"] === "string") headers["Accept-Language"] = incoming["accept-language"];
        if (isMainDocument && input.etag) headers["If-None-Match"] = input.etag;
        if (isMainDocument && input.lastModified) headers["If-Modified-Since"] = input.lastModified;
        if (input.sessionHeader && requestUrl.host === target.host) {
          headers[input.sessionHeader.name === "cookie" ? "Cookie" : "Authorization"] = input.sessionHeader.value;
        }
        let redirectTarget: string | null = null;
        const response = await safeFetchUrl(
          requestUrl.toString(),
          { method, headers },
          {
            redirect: "follow",
            maxRedirects: 5,
            timeoutMs: 10_000,
            maxResponseBytes: 2_000_000,
            requireHttps: !localAllowed,
            allowPrivateNetwork: localAllowed,
            trustedPrivateHosts: localAllowed ? [requestUrl.hostname] : [],
            onRedirect: (redirect) => {
              redirectTarget = redirect.to;
            }
          }
        );
        if (isMainDocument) {
          finalUrl = redirectTarget ?? rawUrl;
          state.main = {
            status: response.status,
            contentType: response.headers.get("content-type"),
            contentLanguage: response.headers.get("content-language"),
            etag: response.headers.get("etag")?.slice(0, 500) ?? null,
            lastModified: response.headers.get("last-modified")?.slice(0, 200) ?? null,
            embedBlocked: headersBlockEmbedding(response.headers),
            notModified: response.status === 304,
            finalUrl
          };
        }
        const nullBody = response.status === 204 || response.status === 205 || response.status === 304;
        const body = nullBody ? undefined : Buffer.from(await response.arrayBuffer());
        const responseHeaders: Record<string, string> = {};
        for (const name of ALLOWED_RESPONSE_HEADERS) {
          const value = response.headers.get(name);
          if (value) responseHeaders[name] = value;
        }
        await route.fulfill({
          status: response.status,
          headers: responseHeaders,
          ...(body ? { body } : {})
        });
      } catch {
        await route.abort("failed").catch(() => undefined);
      }
    });
    // WebSockets are not needed for static research capture and must not
    // bypass the safeFetchUrl boundary.
    const routeWebSocket = (context as unknown as { routeWebSocket?: (pattern: string, handler: (ws: { close: () => void }) => void) => Promise<void> }).routeWebSocket;
    if (typeof routeWebSocket === "function") {
      await routeWebSocket.call(context, "**/*", (ws) => ws.close()).catch(() => undefined);
    }
    const page = await context.newPage();
    page.on("dialog", (dialog) => void dialog.dismiss().catch(() => undefined));
    let response = null;
    try {
      response = await page.goto(input.url, { waitUntil: "domcontentloaded", timeout: timeoutMs });
    } catch (error) {
      if (!state.main?.notModified) throw error;
    }
    if (state.main?.notModified) {
      return {
        html: "",
        finalUrl: state.main.finalUrl,
        httpStatus: 304,
        contentType: state.main.contentType,
        contentLanguage: state.main.contentLanguage,
        etag: state.main.etag,
        lastModified: state.main.lastModified,
        embedBlocked: state.main.embedBlocked,
        notModified: true
      };
    }
    if (!response && !state.main) throw new Error("browser navigation returned no response");
    const httpStatus = state.main?.status ?? response?.status() ?? 0;
    if (httpStatus < 400) {
      await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => undefined);
      await page.waitForTimeout(250);
    }
    const html = await page.content();
    return {
      html,
      finalUrl: state.main?.finalUrl ?? finalUrl,
      httpStatus,
      contentType: state.main?.contentType ?? null,
      contentLanguage: state.main?.contentLanguage ?? null,
      etag: state.main?.etag ?? null,
      lastModified: state.main?.lastModified ?? null,
      embedBlocked: state.main?.embedBlocked ?? false,
      notModified: false
    };
  } finally {
    await browser.close().catch(() => undefined);
  }
}
