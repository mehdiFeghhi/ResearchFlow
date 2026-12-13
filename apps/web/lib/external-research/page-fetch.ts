/**
 * Bounded page retrieval for external research.
 *
 * All destination policy is delegated to ResearchFlow's existing
 * `safeFetchUrl`: scheme, credentials, DNS, private/link-local/metadata ranges,
 * DNS pinning, per-hop redirect validation, redirect loops and byte caps.
 * This module adds the page-content policy:
 *
 *   - HTTPS (unless the deployment explicitly relaxes it);
 *   - ports 80/443 by default;
 *   - an explicit content-type allowlist;
 *   - no compressed bodies;
 *   - a total body deadline, not just a header deadline;
 *   - readable text only (no raw HTML, scripts, binaries or PDF bytes).
 */

import { createHash } from "node:crypto";
import { safeFetchUrl, type DnsLookup, type SafeFetchTransport } from "../safe-fetch-url";
import { ExternalSearchError } from "./errors";
import { decodeHtmlBytes, extractHtmlText } from "./html-text";
import { mapSafeFetchError } from "./safe-fetch-map";
import type {
  ExternalFetchRedirect,
  ExternalFetchResponse,
  ExternalFetchSnapshot
} from "./types";

export type PageFetchOptions = {
  readonly userAgent: string;
  readonly maxBytes: number;
  readonly timeoutMs: number;
  readonly maxTextChars: number;
  readonly requireHttps: boolean;
  readonly allowedPorts: readonly number[];
  readonly overrides?: {
    readonly dnsLookup?: DnsLookup;
    readonly requestImpl?: SafeFetchTransport;
  };
};

export type PageFetchResult = {
  readonly response: ExternalFetchResponse;
  readonly warnings: string[];
};

const EXTRACTOR_VERSION = "1";

type MediaKind = "HTML" | "TEXT" | "PDF";

function mediaKind(contentType: string | null): MediaKind | null {
  if (!contentType) return null;
  const media = contentType.split(";")[0]!.trim().toLowerCase();
  if (media === "text/html" || media === "application/xhtml+xml") return "HTML";
  if (media === "text/plain") return "TEXT";
  if (media === "application/pdf") return "PDF";
  return null;
}

function declaredLanguage(header: string | null, html: string | null): string | null {
  const fromHeader = header?.split(",")[0]?.trim();
  if (fromHeader && /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})?$/.test(fromHeader)) {
    return fromHeader;
  }
  if (html) {
    const match = /<html[^>]*\blang\s*=\s*["']([a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})?)["']/i.exec(html.slice(0, 8_192));
    if (match) return match[1]!;
  }
  return null;
}

function canonical(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return url;
  }
}

function hashBytes(bytes: Uint8Array): string {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

function hashText(text: string): string {
  return `sha256:${createHash("sha256").update(text, "utf8").digest("hex")}`;
}

function statusError(status: number): ExternalSearchError {
  return status >= 500
    ? new ExternalSearchError("provider_unavailable", `page returned ${status}`)
    : new ExternalSearchError("invalid_upstream_response", `page returned ${status}`);
}

export async function fetchPageContent(
  requestedUrl: string,
  options: PageFetchOptions,
  signal: AbortSignal
): Promise<PageFetchResult> {
  const redirects: ExternalFetchRedirect[] = [];

  // The header timeout inside safeFetchUrl stops as soon as headers arrive.
  // This controller bounds the whole operation, including a slow response body.
  const bodyController = new AbortController();
  const bodyTimer = setTimeout(() => bodyController.abort(), options.timeoutMs);
  const combined = AbortSignal.any([signal, bodyController.signal]);

  try {
    const response = await safeFetchUrl(
      requestedUrl,
      {
        method: "GET",
        headers: {
          accept: "text/html,application/xhtml+xml,text/plain,application/pdf;q=0.9",
          "user-agent": options.userAgent,
          // Refuse compressed bodies: ResearchFlow never decompresses arbitrary
          // page content, so a compression bomb cannot reach the parser.
          "accept-encoding": "identity"
        },
        signal: combined
      },
      {
        requireHttps: options.requireHttps,
        redirect: "follow",
        maxRedirects: 3,
        timeoutMs: options.timeoutMs,
        connectTimeoutMs: Math.min(5_000, options.timeoutMs),
        maxResponseBytes: options.maxBytes,
        allowedPorts: options.allowedPorts,
        onRedirect: (hop) => redirects.push({ from: hop.from, to: hop.to, status: hop.status }),
        ...(options.overrides?.dnsLookup ? { dnsLookup: options.overrides.dnsLookup } : {}),
        ...(options.overrides?.requestImpl ? { requestImpl: options.overrides.requestImpl } : {})
      }
    );

    const fetchedAt = new Date().toISOString();
    // Normalize the final URL even when no redirect occurred, so provenance is
    // stable for the same destination regardless of the caller's spelling.
    const finalUrl = canonical(redirects.at(-1)?.to ?? requestedUrl);
    const status = response.status;
    if (status < 200 || status >= 300) {
      await response.body?.cancel();
      throw statusError(status);
    }

    const encoding = response.headers.get("content-encoding");
    if (encoding && encoding.trim().toLowerCase() !== "identity") {
      await response.body?.cancel();
      throw new ExternalSearchError("unsupported_content", "compressed response bodies are not accepted");
    }

    const contentType = response.headers.get("content-type");
    const kind = mediaKind(contentType);
    if (!kind) {
      await response.body?.cancel();
      throw new ExternalSearchError("unsupported_content", "page content type is not allowed");
    }

    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await response.arrayBuffer());
    } catch (error) {
      if (signal.aborted) throw new ExternalSearchError("cancelled", "page fetch cancelled");
      if (bodyController.signal.aborted) {
        throw new ExternalSearchError("provider_timeout", "page body deadline exceeded");
      }
      throw mapSafeFetchError(error);
    }

    const warnings: string[] = [];
    let snapshot: ExternalFetchSnapshot;
    let title: string | null = null;
    let language: string | null = null;
    const html = kind === "HTML" ? decodeHtmlBytes(bytes, contentType) : null;

    if (kind === "HTML") {
      const extracted = extractHtmlText(html ?? "", options.maxTextChars);
      title = extracted.title;
      language = declaredLanguage(response.headers.get("content-language"), html);
      snapshot = {
        contentHash: hashText(extracted.text),
        fetchedAt,
        text: extracted.text.length > 0 ? extracted.text : null,
        textFormat: "text/plain",
        truncated: extracted.truncated,
        extractor: "basic-html-text-v1",
        extractorVersion: EXTRACTOR_VERSION,
        byteLength: bytes.byteLength,
        documentKind: "HTML"
      };
      if (extracted.text.length === 0) warnings.push("no_readable_text");
    } else if (kind === "TEXT") {
      const decoded = decodeHtmlBytes(bytes, contentType);
      const truncated = decoded.length > options.maxTextChars;
      const text = truncated ? decoded.slice(0, options.maxTextChars) : decoded;
      language = declaredLanguage(response.headers.get("content-language"), null);
      snapshot = {
        contentHash: hashText(text),
        fetchedAt,
        text,
        textFormat: "text/plain",
        truncated,
        extractor: "plain-text-v1",
        extractorVersion: EXTRACTOR_VERSION,
        byteLength: bytes.byteLength,
        documentKind: "TEXT"
      };
    } else {
      // PDF handling is deliberately metadata-only in M10-B. ResearchFlow's
      // Document Intelligence pipeline is the only PDF text extractor; this
      // service must not create a second one.
      language = declaredLanguage(response.headers.get("content-language"), null);
      snapshot = {
        contentHash: hashBytes(bytes),
        fetchedAt,
        text: null,
        textFormat: "none",
        truncated: false,
        extractor: "none",
        extractorVersion: EXTRACTOR_VERSION,
        byteLength: bytes.byteLength,
        documentKind: "PDF"
      };
      warnings.push("pdf_text_extraction_deferred");
    }

    return {
      response: {
        requestId: "",
        provider: "direct",
        source: {
          requestedUrl,
          finalUrl,
          canonicalUrl: canonical(finalUrl),
          redirects,
          httpStatus: status,
          contentType: contentType!,
          title,
          language,
          fetchedAt
        },
        snapshot,
        untrusted: true,
        warnings
      },
      warnings
    };
  } catch (error) {
    if (signal.aborted) throw new ExternalSearchError("cancelled", "page fetch cancelled");
    throw mapSafeFetchError(error);
  } finally {
    clearTimeout(bodyTimer);
  }
}
