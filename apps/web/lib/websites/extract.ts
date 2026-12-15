import { createHash } from "node:crypto";
import {
  classifyWebsiteResourceType,
  normalizeWebsiteUrl,
  safePublishedDate,
  type WebsiteResourceTypeValue
} from "@paper-viewer/core/websites";
import { safeFetchUrl, SafeFetchError } from "@/lib/safe-fetch-url";
import { decodeHtmlBytes, decodeEntities, extractHtmlText } from "@/lib/external-research/html-text";
import { renderWebsiteInBrowser, type BrowserRenderSessionHeader } from "./browser-render";

export const WEBSITE_MAX_BYTES = 1_500_000;
export const WEBSITE_MAX_TEXT_CHARS = 160_000;
export const WEBSITE_MAX_LINKS = 80;
export const WEBSITE_EXTRACTOR = "researchflow-website-reader";
export const WEBSITE_EXTRACTOR_VERSION = "1";
export const WEBSITE_BROWSER_EXTRACTOR = "researchflow-website-browser";

export type FetchedWebsiteSnapshot = {
  requestedUrl: string;
  finalUrl: string;
  httpStatus: number | null;
  contentType: string | null;
  title: string;
  description: string | null;
  author: string | null;
  publishedAt: Date | null;
  language: string | null;
  siteName: string | null;
  textContent: string | null;
  contentHash: string | null;
  byteLength: number;
  truncated: boolean;
  extractor: string;
  extractorVersion: string;
  links: Array<{ url: string; text: string }>;
  embedBlocked: boolean;
  extractionStatus: "READY" | "FAILED";
  accessStatus: "PUBLIC" | "EMBED_BLOCKED" | "ACCESS_RESTRICTED" | "UNAVAILABLE";
  errorCode: string | null;
  resourceType: WebsiteResourceTypeValue;
  domain: string;
  etag: string | null;
  lastModified: string | null;
  notModified: boolean;
  fetchedAt: Date;
};

export type WebsiteFetchOptions = {
  signal?: AbortSignal | undefined;
  etag?: string | null | undefined;
  lastModified?: string | null | undefined;
  sessionHeader?: BrowserRenderSessionHeader | null | undefined;
};

function metaContent(html: string, patterns: RegExp[]): string | null {
  for (const pattern of patterns) {
    const match = pattern.exec(html);
    if (match?.[1]) {
      const clean = decodeEntities(match[1]).replace(/\s+/g, " ").trim();
      if (clean) return clean.slice(0, 500);
    }
  }
  return null;
}

function extractLinks(html: string, baseUrl: string): Array<{ url: string; text: string }> {
  const links: Array<{ url: string; text: string }> = [];
  const seen = new Set<string>();
  const anchorPattern = /<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  let scanned = 0;
  while ((match = anchorPattern.exec(html)) && scanned < 600 && links.length < WEBSITE_MAX_LINKS) {
    scanned += 1;
    const href = decodeEntities(match[1] ?? "").trim();
    if (!href || href.startsWith("#") || /^(javascript|mailto|tel|data):/i.test(href)) continue;
    let resolved: URL;
    try {
      resolved = new URL(href, baseUrl);
    } catch {
      continue;
    }
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") continue;
    resolved.hash = "";
    const url = resolved.toString().slice(0, 2048);
    if (seen.has(url)) continue;
    seen.add(url);
    const text = extractHtmlText(match[2] ?? "", 200).text.replace(/\s+/g, " ").trim().slice(0, 200);
    links.push({ url, text: text || resolved.hostname });
  }
  return links;
}

function headersBlockEmbedding(headers: Headers): boolean {
  const xfo = headers.get("x-frame-options");
  if (xfo) return true;
  const csp = headers.get("content-security-policy");
  if (csp && /frame-ancestors\s+('none'|'self')/i.test(csp)) return true;
  return false;
}

function declaredLanguageFromHeader(header: string | null): string | null {
  const first = header?.split(",")[0]?.trim();
  return first && /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})?$/.test(first) ? first : null;
}

function parsePublished(html: string): Date | null {
  const raw = metaContent(html, [
    /<meta[^>]+property=["']article:published_time["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']article:published_time["']/i,
    /<meta[^>]+name=["'](?:date|pubdate|publish-date)["'][^>]+content=["']([^"']+)["']/i,
    /<time[^>]+datetime=["']([^"']+)["']/i
  ]);
  return safePublishedDate(raw);
}

function failedSnapshot(input: {
  requestedUrl: string;
  normalizedUrl: string;
  domain: string;
  errorCode: string;
  httpStatus?: number | null;
  contentType?: string | null;
  embedBlocked?: boolean;
  etag?: string | null;
  lastModified?: string | null;
}): FetchedWebsiteSnapshot {
  const host = (() => {
    try {
      return new URL(input.normalizedUrl).hostname;
    } catch {
      return input.domain;
    }
  })();
  const accessStatus =
    input.httpStatus === 401 || input.httpStatus === 403 || input.httpStatus === 402
      ? "ACCESS_RESTRICTED"
      : input.embedBlocked
        ? "EMBED_BLOCKED"
        : "UNAVAILABLE";
  return {
    requestedUrl: input.requestedUrl,
    finalUrl: input.normalizedUrl,
    httpStatus: input.httpStatus ?? null,
    contentType: input.contentType ?? null,
    title: input.domain || host,
    description: null,
    author: null,
    publishedAt: null,
    language: null,
    siteName: null,
    textContent: null,
    contentHash: null,
    byteLength: 0,
    truncated: false,
    extractor: WEBSITE_EXTRACTOR,
    extractorVersion: WEBSITE_EXTRACTOR_VERSION,
    links: [],
    embedBlocked: Boolean(input.embedBlocked),
    extractionStatus: "FAILED",
    accessStatus,
    errorCode: input.errorCode,
    resourceType: classifyWebsiteResourceType(input.normalizedUrl),
    domain: input.domain,
    etag: input.etag ?? null,
    lastModified: input.lastModified ?? null,
    notModified: false,
    fetchedAt: new Date()
  };
}

function snapshotFromHtml(input: {
  html: string;
  requestedUrl: string;
  finalUrl: string;
  normalizedUrl: string;
  domain: string;
  httpStatus: number;
  contentType: string | null;
  contentLanguageHeader: string | null;
  etag: string | null;
  lastModified: string | null;
  embedBlocked: boolean;
  extractor: string;
  extractorVersion: string;
  byteLength?: number;
  fetchedAt: Date;
}): FetchedWebsiteSnapshot {
  const { html, normalizedUrl, domain } = input;
  const extracted = extractHtmlText(html, WEBSITE_MAX_TEXT_CHARS);
  const title =
    metaContent(html, [
      /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i
    ]) ??
    extracted.title ??
    domain;
  const description = metaContent(html, [
    /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:description["']/i,
    /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i
  ]);
  const author = metaContent(html, [
    /<meta[^>]+name=["']author["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+property=["']article:author["'][^>]+content=["']([^"']+)["']/i
  ]);
  const siteName = metaContent(html, [
    /<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i
  ]);
  const language =
    /<html[^>]*\blang\s*=\s*["']([a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})?)["']/i.exec(html.slice(0, 8_192))?.[1]?.toLowerCase() ??
    declaredLanguageFromHeader(input.contentLanguageHeader);
  const links = extractLinks(html, input.finalUrl || normalizedUrl);
  const text = extracted.text.trim();
  const contentHash = `sha256:${createHash("sha256").update(text, "utf8").digest("hex")}`;
  return {
    requestedUrl: input.requestedUrl,
    finalUrl: input.finalUrl,
    httpStatus: input.httpStatus,
    contentType: input.contentType,
    title: title.slice(0, 500),
    description,
    author,
    publishedAt: parsePublished(html),
    language,
    siteName,
    textContent: text.length > 0 ? text.slice(0, WEBSITE_MAX_TEXT_CHARS) : null,
    contentHash,
    byteLength: input.byteLength ?? Buffer.byteLength(html, "utf8"),
    truncated: extracted.truncated,
    extractor: input.extractor,
    extractorVersion: input.extractorVersion,
    links,
    embedBlocked: input.embedBlocked,
    extractionStatus: text.length > 0 ? "READY" : "FAILED",
    accessStatus: input.embedBlocked ? "EMBED_BLOCKED" : text.length > 0 ? "PUBLIC" : "UNAVAILABLE",
    errorCode: text.length > 0 ? null : "no_readable_text",
    resourceType: classifyWebsiteResourceType(normalizedUrl),
    domain,
    etag: input.etag,
    lastModified: input.lastModified,
    notModified: false,
    fetchedAt: input.fetchedAt
  };
}

export function websiteBrowserRenderConfig(): {
  mode: "off" | "auto" | "require";
  executablePath: string | null;
  timeoutMs: number;
} {
  const rawMode = (process.env.WEBSITE_BROWSER_RENDERING ?? "off").trim().toLowerCase();
  const mode = rawMode === "auto" || rawMode === "require" ? rawMode : "off";
  const executablePath = process.env.WEBSITE_BROWSER_EXECUTABLE_PATH?.trim() || null;
  const timeoutRaw = Number(process.env.WEBSITE_BROWSER_TIMEOUT_MS ?? "20000");
  const timeoutMs = Number.isFinite(timeoutRaw) && timeoutRaw >= 1_000 && timeoutRaw <= 120_000 ? timeoutRaw : 20_000;
  return { mode, executablePath, timeoutMs };
}

/**
 * Fetch a canonical website snapshot through the centralized SSRF-safe HTTP
 * layer. When JS rendering is enabled, the optional isolated headless browser
 * renders the page (with all requests still fetched through safeFetchUrl) and
 * the same non-executing extractor builds the snapshot. Failures still return
 * a structured snapshot with an honest status.
 */
export async function fetchWebsiteSnapshot(
  rawUrl: string,
  options: WebsiteFetchOptions = {}
): Promise<FetchedWebsiteSnapshot> {
  const { normalizedUrl, domain } = normalizeWebsiteUrl(rawUrl);
  let url: URL;
  try {
    url = new URL(normalizedUrl);
  } catch {
    return failedSnapshot({ requestedUrl: rawUrl, normalizedUrl, domain, errorCode: "invalid_url" });
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "::1";
  if (url.protocol === "http:" && !local) {
    return failedSnapshot({ requestedUrl: rawUrl, normalizedUrl, domain, errorCode: "https_required" });
  }

  const renderConfig = websiteBrowserRenderConfig();
  if (renderConfig.mode !== "off") {
    try {
      if (!renderConfig.executablePath) throw new Error("browser executable is not configured");
      const rendered = await renderWebsiteInBrowser({
        url: normalizedUrl,
        sessionHeader: options.sessionHeader,
        executablePath: renderConfig.executablePath,
        timeoutMs: renderConfig.timeoutMs,
        etag: options.etag,
        lastModified: options.lastModified
      });
      if (rendered.notModified || rendered.httpStatus === 304) {
        return {
          requestedUrl: normalizedUrl,
          finalUrl: rendered.finalUrl,
          httpStatus: 304,
          contentType: rendered.contentType ?? "text/html",
          title: domain,
          description: null,
          author: null,
          publishedAt: null,
          language: null,
          siteName: domain,
          textContent: null,
          contentHash: null,
          byteLength: 0,
          truncated: false,
          extractor: WEBSITE_BROWSER_EXTRACTOR,
          extractorVersion: WEBSITE_EXTRACTOR_VERSION,
          links: [],
          embedBlocked: rendered.embedBlocked,
          extractionStatus: "READY",
          accessStatus: rendered.embedBlocked ? "EMBED_BLOCKED" : "PUBLIC",
          errorCode: null,
          resourceType: classifyWebsiteResourceType(normalizedUrl),
          domain,
          etag: rendered.etag ?? options.etag ?? null,
          lastModified: rendered.lastModified ?? options.lastModified ?? null,
          notModified: true,
          fetchedAt: new Date()
        };
      }
      if (rendered.httpStatus >= 400) {
        return failedSnapshot({
          requestedUrl: normalizedUrl,
          normalizedUrl,
          domain,
          errorCode: `http_${rendered.httpStatus}`,
          httpStatus: rendered.httpStatus,
          contentType: rendered.contentType ?? "text/html",
          embedBlocked: rendered.embedBlocked,
          etag: rendered.etag,
          lastModified: rendered.lastModified
        });
      }
      return snapshotFromHtml({
        html: rendered.html,
        requestedUrl: normalizedUrl,
        finalUrl: rendered.finalUrl,
        normalizedUrl,
        domain,
        httpStatus: rendered.httpStatus,
        contentType: rendered.contentType ?? "text/html; charset=utf-8",
        contentLanguageHeader: rendered.contentLanguage,
        etag: rendered.etag,
        lastModified: rendered.lastModified,
        embedBlocked: rendered.embedBlocked,
        extractor: WEBSITE_BROWSER_EXTRACTOR,
        extractorVersion: WEBSITE_EXTRACTOR_VERSION,
        fetchedAt: new Date()
      });
    } catch {
      if (renderConfig.mode === "require") {
        return failedSnapshot({
          requestedUrl: normalizedUrl,
          normalizedUrl,
          domain,
          errorCode: "browser_render_failed"
        });
      }
      // auto mode falls back to the static SSRF-safe fetch below.
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  const forwardAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener("abort", forwardAbort, { once: true });
  }
  try {
    const requestHeaders: Record<string, string> = {
      Accept: "text/html,application/xhtml+xml,text/plain;q=0.9",
      "Accept-Encoding": "identity",
      "User-Agent": "ResearchFlow-ResearchBrowser/1.0"
    };
    if (options.etag) requestHeaders["If-None-Match"] = options.etag;
    if (options.lastModified) requestHeaders["If-Modified-Since"] = options.lastModified;
    if (options.sessionHeader) {
      requestHeaders[options.sessionHeader.name === "cookie" ? "Cookie" : "Authorization"] =
        options.sessionHeader.value;
    }
    const response = await safeFetchUrl(
      normalizedUrl,
      {
        method: "GET",
        headers: requestHeaders,
        signal: controller.signal
      },
      {
        redirect: "follow",
        maxRedirects: 5,
        timeoutMs: 20_000,
        maxResponseBytes: WEBSITE_MAX_BYTES,
        requireHttps: !local,
        allowPrivateNetwork: local,
        trustedPrivateHosts: local ? [url.hostname] : []
      }
    );
    const contentType = response.headers.get("content-type");
    const embedBlocked = headersBlockEmbedding(response.headers);
    const etag = response.headers.get("etag")?.slice(0, 500) ?? null;
    const lastModified = response.headers.get("last-modified")?.slice(0, 200) ?? null;
    if (response.status === 304) {
      await response.body?.cancel().catch(() => undefined);
      return {
        requestedUrl: normalizedUrl,
        finalUrl: normalizedUrl,
        httpStatus: 304,
        contentType: contentType ?? "text/html",
        title: domain,
        description: null,
        author: null,
        publishedAt: null,
        language: null,
        siteName: domain,
        textContent: null,
        contentHash: null,
        byteLength: 0,
        truncated: false,
        extractor: WEBSITE_EXTRACTOR,
        extractorVersion: WEBSITE_EXTRACTOR_VERSION,
        links: [],
        embedBlocked,
        extractionStatus: "READY",
        accessStatus: embedBlocked ? "EMBED_BLOCKED" : "PUBLIC",
        errorCode: null,
        resourceType: classifyWebsiteResourceType(normalizedUrl),
        domain,
        etag: etag ?? options.etag ?? null,
        lastModified: lastModified ?? options.lastModified ?? null,
        notModified: true,
        fetchedAt: new Date()
      };
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return failedSnapshot({
        requestedUrl: normalizedUrl,
        normalizedUrl,
        domain,
        errorCode: `http_${response.status}`,
        httpStatus: response.status,
        contentType,
        embedBlocked,
        etag,
        lastModified
      });
    }
    const media = (contentType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
    if (media !== "text/html" && media !== "application/xhtml+xml" && media !== "text/plain") {
      await response.body?.cancel().catch(() => undefined);
      return failedSnapshot({
        requestedUrl: normalizedUrl,
        normalizedUrl,
        domain,
        errorCode: media === "application/pdf" ? "pdf_belongs_to_document_reader" : "unsupported_content_type",
        httpStatus: response.status,
        contentType,
        embedBlocked,
        etag,
        lastModified
      });
    }
    const encoding = response.headers.get("content-encoding");
    if (encoding && encoding.trim().toLowerCase() !== "identity") {
      await response.body?.cancel().catch(() => undefined);
      return failedSnapshot({
        requestedUrl: normalizedUrl,
        normalizedUrl,
        domain,
        errorCode: "compressed_body_rejected",
        httpStatus: response.status,
        contentType,
        embedBlocked,
        etag,
        lastModified
      });
    }
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await response.arrayBuffer());
    } catch {
      return failedSnapshot({
        requestedUrl: normalizedUrl,
        normalizedUrl,
        domain,
        errorCode: controller.signal.aborted ? "timeout" : "body_read_failed",
        httpStatus: response.status,
        contentType,
        embedBlocked,
        etag,
        lastModified
      });
    }
    const fetchedAt = new Date();
    if (media === "text/plain") {
      const decoded = decodeHtmlBytes(bytes, contentType).slice(0, WEBSITE_MAX_TEXT_CHARS);
      const hash = `sha256:${createHash("sha256").update(decoded, "utf8").digest("hex")}`;
      return {
        requestedUrl: normalizedUrl,
        finalUrl: normalizedUrl,
        httpStatus: response.status,
        contentType,
        title: domain,
        description: null,
        author: null,
        publishedAt: null,
        language: declaredLanguageFromHeader(response.headers.get("content-language")),
        siteName: domain,
        textContent: decoded.trim(),
        contentHash: hash,
        byteLength: bytes.byteLength,
        truncated: decoded.length >= WEBSITE_MAX_TEXT_CHARS,
        extractor: "plain-text-v1",
        extractorVersion: WEBSITE_EXTRACTOR_VERSION,
        links: [],
        embedBlocked,
        extractionStatus: decoded.trim().length > 0 ? "READY" : "FAILED",
        accessStatus: embedBlocked ? "EMBED_BLOCKED" : decoded.trim().length > 0 ? "PUBLIC" : "UNAVAILABLE",
        errorCode: decoded.trim().length > 0 ? null : "no_readable_text",
        resourceType: classifyWebsiteResourceType(normalizedUrl),
        domain,
        etag,
        lastModified,
        notModified: false,
        fetchedAt
      };
    }
    const html = decodeHtmlBytes(bytes, contentType);
    return snapshotFromHtml({
      html,
      requestedUrl: normalizedUrl,
      finalUrl: normalizedUrl,
      normalizedUrl,
      domain,
      httpStatus: response.status,
      contentType,
      contentLanguageHeader: response.headers.get("content-language"),
      etag,
      lastModified,
      embedBlocked,
      extractor: WEBSITE_EXTRACTOR,
      extractorVersion: WEBSITE_EXTRACTOR_VERSION,
      byteLength: bytes.byteLength,
      fetchedAt
    });
  } catch (error) {
    const code = error instanceof SafeFetchError ? error.code.replaceAll("-", "_") : controller.signal.aborted ? "timeout" : "fetch_failed";
    return failedSnapshot({ requestedUrl: normalizedUrl, normalizedUrl, domain, errorCode: code });
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", forwardAbort);
  }
}
