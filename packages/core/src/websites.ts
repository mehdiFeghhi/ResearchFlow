/**
 * Pure Website Resource normalization and classification.
 * Server-side fetching and SSRF policy live in the web app; these helpers are
 * shared so the same canonical URL identity is used by every caller.
 */

export const WEBSITE_RESOURCE_TYPES = [
  "ARTICLE",
  "DOCUMENTATION",
  "REPOSITORY",
  "BLOG",
  "PORTAL",
  "DYNAMIC_APP",
  "OTHER"
] as const;
export type WebsiteResourceTypeValue = (typeof WEBSITE_RESOURCE_TYPES)[number];

const TRACKING_PARAMS = /^(utm_|gclid$|fbclid$|mc_cid$|mc_eid$|ref$)/i;

export class WebsiteUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebsiteUrlError";
  }
}

export function normalizeWebsiteUrl(raw: string): { url: string; normalizedUrl: string; domain: string } {
  let input = raw.trim();
  if (!input) throw new WebsiteUrlError("Enter a website URL");
  if (input.length > 2048) throw new WebsiteUrlError("URL is too long");
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(input)) input = `https://${input}`;
  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    throw new WebsiteUrlError("Enter a valid http or https URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new WebsiteUrlError("Only http and https URLs are supported");
  }
  if (parsed.username || parsed.password) {
    throw new WebsiteUrlError("URLs with embedded credentials are not allowed");
  }
  // Public reading defaults to HTTPS; an explicitly http URL is upgraded to
  // https unless it targets a local development host.
  const host = parsed.hostname.toLowerCase();
  const local = host === "localhost" || host === "127.0.0.1" || host === "::1";
  if (parsed.protocol === "http:" && !local) parsed.protocol = "https:";
  if (parsed.port === "80" || parsed.port === "443") parsed.port = "";
  parsed.hash = "";
  const kept: Array<[string, string]> = [];
  for (const [key, value] of parsed.searchParams.entries()) {
    if (!TRACKING_PARAMS.test(key)) kept.push([key, value]);
  }
  kept.sort(([a], [b]) => a.localeCompare(b));
  parsed.search = "";
  for (const [key, value] of kept) parsed.searchParams.append(key, value);
  if (parsed.pathname.length > 1) parsed.pathname = parsed.pathname.replace(/\/+$/, "");
  const normalizedUrl = parsed.toString();
  return { url: parsed.toString(), normalizedUrl, domain: host.replace(/^www\./, "") };
}

function isHostOrSubdomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

function hostHasLabel(host: string, label: string): boolean {
  return host.split(".").includes(label);
}

export function classifyWebsiteResourceType(url: string): WebsiteResourceTypeValue {
  let host = "";
  let path = "";
  try {
    const parsed = new URL(url);
    host = parsed.hostname.toLowerCase();
    path = parsed.pathname.toLowerCase();
  } catch {
    return "OTHER";
  }
  if (host === "github.com" || host === "gitlab.com" || host.endsWith(".github.io")) return "REPOSITORY";
  if (host.startsWith("docs.") || host.startsWith("developer.") || hostHasLabel(host, "readthedocs") || /\/docs(\/|$)/.test(path)) {
    return "DOCUMENTATION";
  }
  if (isHostOrSubdomain(host, "medium.com") || isHostOrSubdomain(host, "substack.com") || host.startsWith("blog.") || /\/blog(\/|$)/.test(path)) {
    return "BLOG";
  }
  if (isHostOrSubdomain(host, "arxiv.org") || hostHasLabel(host, "portal") || /\/wiki\//.test(path)) return "PORTAL";
  return "ARTICLE";
}

export function safePublishedDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  const year = parsed.getUTCFullYear();
  if (year < 1900 || parsed.getTime() > Date.now() + 86_400_000) return null;
  return parsed;
}
