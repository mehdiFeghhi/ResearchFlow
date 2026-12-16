/**
 * Normalizers shared by scholarly provider adapters. They preserve only real
 * values returned by the provider; missing fields stay null/empty rather than
 * being estimated.
 */

import { canonicalizeArxivId, canonicalizeDoi, normalizeTitle } from "../paper-identity";

export function cleanText(value: unknown, maxLength = 2_000): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  if (!normalized) return null;
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength - 1)}…` : normalized;
}

export function cleanTitle(value: unknown): string {
  return cleanText(value, 1_000) ?? "Untitled scholarly record";
}

export function normalizeAuthorName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.replace(/\s+/g, " ").trim();
  if (!normalized) return null;
  return normalized.length > 200 ? normalized.slice(0, 200) : normalized;
}

export function authorList(values: readonly unknown[], limit = 100): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const name = normalizeAuthorName(value);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
    if (out.length >= limit) break;
  }
  return out;
}

export function parseYear(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value >= 1500 && value <= 2200) {
    return value;
  }
  if (typeof value === "string") {
    const match = value.match(/\b(1[5-9]\d{2}|20\d{2}|21\d{2})\b/);
    if (match) return Number.parseInt(match[1]!, 10);
  }
  return null;
}

export function normalizeDoiOrNull(value: unknown): string | null {
  return typeof value === "string" ? canonicalizeDoi(value) : null;
}

export function normalizeArxivOrNull(value: unknown): string | null {
  return typeof value === "string" ? canonicalizeArxivId(value) : null;
}

export function normalizeUrlOrNull(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function firstAuthorSurname(authors: readonly string[]): string | null {
  const first = authors[0];
  if (!first) return null;
  const parts = first.trim().split(/\s+/);
  return parts.length > 0 ? parts[parts.length - 1]!.toLowerCase() : null;
}

export function normalizedRecordTitle(title: string): string {
  return normalizeTitle(title);
}

export function parseCitationCount(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.trunc(value)
    : null;
}

export function uniqueLimited(values: readonly string[], limit: number): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
    if (out.length >= limit) break;
  }
  return out;
}
