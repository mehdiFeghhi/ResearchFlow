/**
 * Crossref REST API adapter. Provides metadata, DOI lookup and reference lists
 * (bibliographic metadata only; full text is never fetched or redistributed).
 */

import { ScholarlyProviderError } from "../errors";
import { ProviderHttpClient, type ProviderFetch, type ProviderSleep } from "../http";
import { PROVIDER_DESCRIPTORS } from "../config";
import {
  authorList,
  cleanText,
  cleanTitle,
  normalizeDoiOrNull,
  normalizeUrlOrNull,
  parseCitationCount,
  parseYear,
  uniqueLimited
} from "../normalize";
import type {
  ProviderHealth,
  ProviderNeighborOptions,
  ProviderPaperRef,
  ProviderSearchOptions,
  ResolvedProviderConfig,
  ScholarlyProvider,
  ScholarlyRecord
} from "../types";

type CrossrefAuthor = { given?: unknown; family?: unknown; name?: unknown };
type CrossrefReference = {
  DOI?: unknown;
  key?: unknown;
  "article-title"?: unknown;
  "unstructured"?: unknown;
  author?: unknown;
  year?: unknown;
  "journal-title"?: unknown;
};
type CrossrefWork = {
  DOI?: unknown;
  title?: unknown[] | unknown;
  abstract?: unknown;
  author?: CrossrefAuthor[];
  issued?: { "date-parts"?: unknown[][] } | null;
  published?: { "date-parts"?: unknown[][] } | null;
  "container-title"?: unknown[] | unknown;
  "is-referenced-by-count"?: unknown;
  URL?: unknown;
  link?: Array<{ URL?: unknown; "content-type"?: unknown }>;
  subject?: unknown[];
  reference?: CrossrefReference[];
};

export type CrossrefAdapterOptions = {
  readonly config: ResolvedProviderConfig;
  readonly fetchImpl?: ProviderFetch;
  readonly sleep?: ProviderSleep;
  readonly now?: () => number;
  readonly random?: () => number;
};

function firstString(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return typeof value[0] === "string" ? value[0] : null;
  return null;
}

function crossrefYear(work: CrossrefWork): number | null {
  for (const candidate of [work.issued, work.published]) {
    const parts = candidate?.["date-parts"];
    if (Array.isArray(parts) && Array.isArray(parts[0]) && parts[0][0] !== undefined) {
      const year = parseYear(parts[0][0]);
      if (year) return year;
    }
  }
  return null;
}

function crossrefAuthors(author: CrossrefAuthor[] | undefined): string[] {
  if (!Array.isArray(author)) return [];
  return authorList(
    author.map((entry) => {
      if (typeof entry?.name === "string") return entry.name;
      const given = typeof entry?.given === "string" ? entry.given : "";
      const family = typeof entry?.family === "string" ? entry.family : "";
      return `${given} ${family}`.trim();
    })
  );
}

function normalizeWork(raw: CrossrefWork): ScholarlyRecord | null {
  const doi = normalizeDoiOrNull(raw.DOI);
  if (!doi) return null;
  const pdf = Array.isArray(raw.link)
    ? raw.link.find((entry) => entry?.["content-type"] === "application/pdf")?.URL
    : null;
  const topics = Array.isArray(raw.subject)
    ? uniqueLimited(
        raw.subject.map((subject) => cleanText(subject, 120)).filter((s): s is string => Boolean(s)),
        12
      )
    : [];
  return {
    provider: "CROSSREF",
    externalId: doi,
    title: cleanTitle(firstString(raw.title)),
    abstract: cleanText(raw.abstract, 8_000),
    authors: crossrefAuthors(raw.author),
    year: crossrefYear(raw),
    venue: cleanText(firstString(raw["container-title"]), 300),
    doi,
    arxivId: null,
    citationCount: parseCitationCount(raw["is-referenced-by-count"]),
    url: normalizeUrlOrNull(raw.URL) ?? `https://doi.org/${doi}`,
    pdfUrl: normalizeUrlOrNull(pdf),
    topics,
    provenance: "crossref.works"
  };
}

function normalizeReference(raw: CrossrefReference, index: number, sourceDoi: string): ScholarlyRecord | null {
  const title = cleanText(raw["article-title"] ?? raw.unstructured, 1_000);
  const doi = normalizeDoiOrNull(raw.DOI);
  if (!title && !doi) return null;
  const authors: string[] = [];
  if (typeof raw.author === "string" && raw.author.trim()) authors.push(raw.author.trim());
  else if (typeof raw.author === "string" && raw.author.includes(";")) {
    for (const part of raw.author.split(";")) if (part.trim()) authors.push(part.trim());
  }
  const externalId = doi ?? `ref:${sourceDoi}:${index}:${cleanText(raw.key, 80) ?? "n"}`;
  return {
    provider: "CROSSREF",
    externalId,
    title: cleanTitle(title ?? `Reference ${index + 1}`),
    abstract: null,
    authors: authorList(authors),
    year: parseYear(raw.year),
    venue: cleanText(raw["journal-title"], 300),
    doi,
    arxivId: null,
    citationCount: null,
    url: doi ? `https://doi.org/${doi}` : null,
    pdfUrl: null,
    topics: [],
    provenance: "crossref.reference"
  };
}

export class CrossrefProvider implements ScholarlyProvider {
  readonly id = "CROSSREF" as const;
  readonly descriptor = PROVIDER_DESCRIPTORS.CROSSREF;
  private readonly config: ResolvedProviderConfig;
  private readonly http: ProviderHttpClient;

  constructor(options: CrossrefAdapterOptions) {
    this.config = options.config;
    this.http = new ProviderHttpClient({
      provider: "crossref",
      baseUrl: this.config.baseUrl,
      timeoutMs: this.config.timeoutMs,
      maxRetries: this.config.maxRetries,
      minIntervalMs: this.config.minIntervalMs,
      defaultHeaders: {
        "user-agent": this.config.mailto
          ? `ResearchFlow/1.0 (mailto:${this.config.mailto})`
          : "ResearchFlow/1.0 (Literature Discovery Galaxy)"
      },
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      ...(options.sleep ? { sleep: options.sleep } : {}),
      ...(options.now ? { now: options.now } : {}),
      ...(options.random ? { random: options.random } : {})
    });
  }

  private query(extra: Record<string, string | number | undefined>): Record<string, string | number | undefined> {
    return { ...extra, ...(this.config.mailto ? { mailto: this.config.mailto } : {}) };
  }

  private async fetchWork(ref: ProviderPaperRef, signal?: AbortSignal): Promise<CrossrefWork | null> {
    const doi = normalizeDoiOrNull(ref.doi) ?? (ref.externalId?.startsWith("10.") ? normalizeDoiOrNull(ref.externalId) : null);
    if (doi) {
      const response = await this.http.getJson<{ message?: CrossrefWork }>(
        `/works/${encodeURIComponent(doi)}`,
        {
          query: this.query({}),
          notFoundAsNull: true,
          ...(signal ? { signal } : {})
        }
      );
      return response?.message ?? null;
    }
    if (ref.title) {
      const response = await this.http.getJson<{ message?: { items?: CrossrefWork[] } }>("/works", {
        query: this.query({ "query.bibliographic": ref.title, rows: 5 }),
        ...(signal ? { signal } : {})
      });
      const wanted = ref.title.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ");
      for (const raw of response?.message?.items ?? []) {
        const record = normalizeWork(raw);
        if (!record) continue;
        const normalized = record.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
        if (normalized === wanted) return raw;
      }
    }
    return null;
  }

  async search(query: string, options: ProviderSearchOptions): Promise<ScholarlyRecord[]> {
    const response = await this.http.getJson<{ message?: { items?: CrossrefWork[] } }>("/works", {
      query: this.query({
        "query.bibliographic": query,
        rows: Math.max(1, Math.min(options.limit, 20))
      }),
      ...(options.signal ? { signal: options.signal } : {})
    });
    return (response?.message?.items ?? [])
      .map(normalizeWork)
      .filter((record): record is ScholarlyRecord => record !== null);
  }

  async getPaper(
    ref: ProviderPaperRef,
    options: { signal?: AbortSignal } = {}
  ): Promise<ScholarlyRecord | null> {
    const raw = await this.fetchWork(ref, options.signal);
    return raw ? normalizeWork(raw) : null;
  }

  async getReferences(
    ref: ProviderPaperRef,
    options: ProviderNeighborOptions
  ): Promise<ScholarlyRecord[]> {
    const raw = await this.fetchWork(ref, options.signal);
    if (!raw) return [];
    const sourceDoi = normalizeDoiOrNull(raw.DOI) ?? "unknown";
    const references = Array.isArray(raw.reference) ? raw.reference : [];
    return references
      .map((entry, index) => normalizeReference(entry, index, sourceDoi))
      .filter((record): record is ScholarlyRecord => record !== null)
      .slice(0, options.limit);
  }

  async getCitations(): Promise<ScholarlyRecord[]> {
    // Crossref exposes a cited-by count, not a citation list.
    return [];
  }

  async getRelated(): Promise<ScholarlyRecord[]> {
    return [];
  }

  async health(signal?: AbortSignal): Promise<ProviderHealth> {
    const startedAt = Date.now();
    try {
      await this.http.getJson<{ message?: unknown }>("/works", {
        query: this.query({ rows: 1, "query.bibliographic": "graph" }),
        ...(signal ? { signal } : {})
      });
      return {
        provider: this.id,
        ok: true,
        checkedAt: new Date().toISOString(),
        latencyMs: Date.now() - startedAt
      };
    } catch (error) {
      return {
        provider: this.id,
        ok: false,
        checkedAt: new Date().toISOString(),
        latencyMs: Date.now() - startedAt,
        errorCode: error instanceof ScholarlyProviderError ? error.code : "UPSTREAM"
      };
    }
  }
}

export function createCrossrefProvider(options: CrossrefAdapterOptions): CrossrefProvider {
  return new CrossrefProvider(options);
}

export const __test = { normalizeWork, normalizeReference };
