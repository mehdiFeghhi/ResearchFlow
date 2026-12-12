/**
 * Normalize SearXNG JSON into the M10-B candidate contract.
 *
 * Rules:
 *   - only fields the upstream actually sent are returned;
 *   - no DOI, authors, venue, source type or credibility is inferred;
 *   - `answers`, `infoboxes` and `suggestions` are discarded because they are
 *     synthesized/structured content that M10-B must not treat as evidence;
 *   - every result is explicitly unverified.
 */

import { ExternalSearchError } from "./errors";
import type { ExternalSearchResult } from "./types";

const MAX_TITLE = 500;
const MAX_SNIPPET = 2_000;
const MAX_LABEL = 80;
const MAX_DEGRADED = 20;

function invalid(detail: string): never {
  throw new ExternalSearchError("invalid_upstream_response", detail);
}

function clean(value: string, max: number): string {
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

function optionalString(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const cleaned = clean(value, max);
  return cleaned.length > 0 ? cleaned : null;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== "string") continue;
    const cleaned = clean(entry, MAX_LABEL);
    if (cleaned) seen.add(cleaned);
    if (seen.size >= 10) break;
  }
  return [...seen];
}

function parseDate(value: unknown): string | null {
  if (typeof value !== "string" || value.trim().length === 0) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function normalizeUrl(raw: string): { url: string; displayUrl: string } | null {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  if (parsed.username || parsed.password) return null;
  parsed.hash = "";
  const path = parsed.pathname === "/" ? "" : parsed.pathname;
  const display = `${parsed.hostname}${path}`.slice(0, 300);
  return { url: parsed.toString(), displayUrl: display };
}

export type NormalizedSearxng = {
  results: ExternalSearchResult[];
  degradedEngines: string[];
  warnings: string[];
};

export function normalizeSearxngSearch(
  payload: unknown,
  options: { maxResults: number }
): NormalizedSearxng {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    invalid("upstream payload is not a JSON object");
  }
  const record = payload as Record<string, unknown>;
  if (!Array.isArray(record.results)) {
    invalid("upstream payload has no results array");
  }

  const results: ExternalSearchResult[] = [];
  const seen = new Set<string>();

  for (const entry of record.results) {
    if (results.length >= options.maxResults) break;
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const row = entry as Record<string, unknown>;
    if (typeof row.url !== "string") continue;
    const normalized = normalizeUrl(row.url);
    if (!normalized) continue;
    if (seen.has(normalized.url)) continue;
    seen.add(normalized.url);

    results.push({
      rank: results.length + 1,
      title: optionalString(row.title, MAX_TITLE),
      url: normalized.url,
      displayUrl: normalized.displayUrl,
      snippet: optionalString(row.content ?? row.snippet, MAX_SNIPPET),
      engine: optionalString(row.engine, MAX_LABEL),
      engines: stringArray(row.engines),
      category: optionalString(row.category, MAX_LABEL),
      publishedAt: parseDate(row.publishedDate ?? row.pubdate),
      sourceType: "UNKNOWN",
      unverified: true
    });
  }

  const degradedEngines = degradedFrom(record.unresponsive_engines);
  const warnings: string[] = [];
  if (results.length === 0) warnings.push("no_results");
  if (degradedEngines.length > 0) warnings.push("degraded_providers");

  return { results, degradedEngines, warnings };
}

function degradedFrom(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const names = new Set<string>();
  for (const entry of value) {
    const candidate = Array.isArray(entry) ? entry[0] : entry;
    if (typeof candidate !== "string") continue;
    const name = clean(candidate, MAX_LABEL);
    if (name) names.add(name);
    if (names.size >= MAX_DEGRADED) break;
  }
  return [...names];
}
