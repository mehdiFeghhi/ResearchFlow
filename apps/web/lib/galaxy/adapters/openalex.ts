/**
 * OpenAlex adapter. OpenAlex data is CC0; anonymous and keyed requests are
 * subject to OpenAlex rate limits and guidance. Uses an operator-supplied key
 * when configured and sends `mailto` for polite-pool identification.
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

type InvertedIndex = Record<string, number[]>;

type OpenAlexWork = {
  id?: unknown;
  doi?: unknown;
  ids?: { openalex?: unknown; doi?: unknown } | null;
  title?: unknown;
  display_name?: unknown;
  abstract_inverted_index?: InvertedIndex | null;
  authorships?: Array<{ author?: { display_name?: unknown } }>;
  publication_year?: unknown;
  primary_location?: {
    source?: { display_name?: unknown } | null;
    landing_page_url?: unknown;
    pdf_url?: unknown;
  } | null;
  host_venue?: { display_name?: unknown } | null;
  cited_by_count?: unknown;
  referenced_works?: unknown;
  related_works?: unknown;
  concepts?: Array<{ display_name?: unknown }>;
  topics?: Array<{ display_name?: unknown }>;
};

export type OpenAlexAdapterOptions = {
  readonly config: ResolvedProviderConfig;
  readonly fetchImpl?: ProviderFetch;
  readonly sleep?: ProviderSleep;
  readonly now?: () => number;
  readonly random?: () => number;
};

export function reconstructOpenAlexAbstract(index: InvertedIndex | null | undefined): string | null {
  if (!index || typeof index !== "object") return null;
  const pairs: Array<[number, string]> = [];
  for (const [word, positions] of Object.entries(index)) {
    if (!Array.isArray(positions)) continue;
    for (const position of positions) {
      if (typeof position === "number" && Number.isInteger(position) && position >= 0) {
        pairs.push([position, word]);
      }
    }
  }
  if (pairs.length === 0) return null;
  pairs.sort((a, b) => a[0] - b[0]);
  const text = pairs
    .map(([, word]) => word)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > 0 ? cleanText(text, 8_000) : null;
}

function workOpenAlexId(raw: OpenAlexWork): string | null {
  const candidate =
    typeof raw.id === "string"
      ? raw.id
      : typeof raw.ids?.openalex === "string"
        ? raw.ids.openalex
        : null;
  if (!candidate) return null;
  const match = candidate.match(/(W\d+)\/?$/i);
  return match?.[1]?.toUpperCase() ?? (candidate.startsWith("W") ? candidate : null);
}

function normalizeWork(raw: OpenAlexWork): ScholarlyRecord | null {
  const externalId = workOpenAlexId(raw);
  if (!externalId) return null;
  const topics = uniqueLimited(
    [
      ...(Array.isArray(raw.topics) ? raw.topics.map((topic) => cleanText(topic?.display_name, 160)) : []),
      ...(Array.isArray(raw.concepts) ? raw.concepts.map((concept) => cleanText(concept?.display_name, 160)) : [])
    ].filter((value): value is string => Boolean(value)),
    12
  );
  const venue =
    cleanText(raw.primary_location?.source?.display_name, 300) ??
    cleanText(raw.host_venue?.display_name, 300);
  return {
    provider: "OPENALEX",
    externalId,
    title: cleanTitle(raw.title ?? raw.display_name),
    abstract: reconstructOpenAlexAbstract(raw.abstract_inverted_index),
    authors: authorList((raw.authorships ?? []).map((authorship) => authorship?.author?.display_name)),
    year: parseYear(raw.publication_year),
    venue,
    doi: normalizeDoiOrNull(raw.doi ?? raw.ids?.doi),
    arxivId: null,
    citationCount: parseCitationCount(raw.cited_by_count),
    url: normalizeUrlOrNull(raw.primary_location?.landing_page_url),
    pdfUrl: normalizeUrlOrNull(raw.primary_location?.pdf_url),
    topics,
    provenance: "openalex.works"
  };
}

function referencedIds(raw: OpenAlexWork): string[] {
  if (!Array.isArray(raw.referenced_works)) return [];
  const ids: string[] = [];
  for (const value of raw.referenced_works) {
    if (typeof value !== "string") continue;
    const match = value.match(/(W\d+)\/?$/i);
    if (match?.[1]) ids.push(match[1].toUpperCase());
  }
  return ids;
}

function relatedIds(raw: OpenAlexWork): string[] {
  if (!Array.isArray(raw.related_works)) return [];
  const ids: string[] = [];
  for (const value of raw.related_works) {
    if (typeof value !== "string") continue;
    const match = value.match(/(W\d+)\/?$/i);
    if (match?.[1]) ids.push(match[1].toUpperCase());
  }
  return ids;
}

export class OpenAlexProvider implements ScholarlyProvider {
  readonly id = "OPENALEX" as const;
  readonly descriptor = PROVIDER_DESCRIPTORS.OPENALEX;
  private readonly http: ProviderHttpClient;
  private readonly config: ResolvedProviderConfig;

  constructor(options: OpenAlexAdapterOptions) {
    this.config = options.config;
    this.http = new ProviderHttpClient({
      provider: "openalex",
      baseUrl: this.config.baseUrl,
      timeoutMs: this.config.timeoutMs,
      maxRetries: this.config.maxRetries,
      minIntervalMs: this.config.minIntervalMs,
      defaultHeaders: {
        "user-agent": "ResearchFlow/1.0 (Literature Discovery Galaxy)",
        ...(this.config.apiKey ? { authorization: `Bearer ${this.config.apiKey}` } : {})
      },
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      ...(options.sleep ? { sleep: options.sleep } : {}),
      ...(options.now ? { now: options.now } : {}),
      ...(options.random ? { random: options.random } : {})
    });
  }

  private politeQuery(extra: Record<string, string | number | undefined>): Record<string, string | number | undefined> {
    return {
      ...extra,
      ...(this.config.mailto ? { mailto: this.config.mailto } : {}),
      ...(this.config.apiKey ? { api_key: this.config.apiKey } : {})
    };
  }

  private async getWork(
    ref: ProviderPaperRef,
    signal?: AbortSignal
  ): Promise<{ record: ScholarlyRecord; raw: OpenAlexWork } | null> {
    const externalId = ref.externalId?.match(/^(W\d+)$/i)?.[1]?.toUpperCase();
    if (externalId) {
      const raw = await this.http.getJson<OpenAlexWork>(`/works/${externalId}`, {
        query: this.politeQuery({}),
        notFoundAsNull: true,
        ...(signal ? { signal } : {})
      });
      if (!raw) return null;
      const record = normalizeWork(raw);
      return record ? { record, raw } : null;
    }
    if (ref.doi) {
      const doi = normalizeDoiOrNull(ref.doi) ?? ref.doi;
      const response = await this.http.getJson<{ results?: OpenAlexWork[] }>("/works", {
        query: this.politeQuery({ filter: `doi:${doi}`, "per-page": 1 }),
        ...(signal ? { signal } : {})
      });
      const raw = response?.results?.[0];
      if (!raw) return null;
      const record = normalizeWork(raw);
      return record ? { record, raw } : null;
    }
    if (ref.title) {
      const response = await this.http.getJson<{ results?: OpenAlexWork[] }>("/works", {
        query: this.politeQuery({ search: ref.title, "per-page": 5 }),
        ...(signal ? { signal } : {})
      });
      const wanted = ref.title.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ");
      for (const raw of response?.results ?? []) {
        const record = normalizeWork(raw);
        if (!record) continue;
        const normalized = record.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
        if (normalized === wanted) return { record, raw };
      }
    }
    return null;
  }

  private async fetchByIds(ids: readonly string[], limit: number, signal?: AbortSignal): Promise<ScholarlyRecord[]> {
    const wanted = ids.slice(0, limit);
    if (wanted.length === 0) return [];
    const response = await this.http.getJson<{ results?: OpenAlexWork[] }>("/works", {
      query: this.politeQuery({
        filter: `openalex_id:${wanted.join("|")}`,
        "per-page": wanted.length
      }),
      ...(signal ? { signal } : {})
    });
    const byId = new Map<string, ScholarlyRecord>();
    for (const raw of response?.results ?? []) {
      const record = normalizeWork(raw);
      if (record) byId.set(record.externalId.toUpperCase(), record);
    }
    return wanted
      .map((id) => byId.get(id.toUpperCase()))
      .filter((record): record is ScholarlyRecord => Boolean(record));
  }

  async search(query: string, options: ProviderSearchOptions): Promise<ScholarlyRecord[]> {
    const response = await this.http.getJson<{ results?: OpenAlexWork[] }>("/works", {
      query: this.politeQuery({ search: query, "per-page": Math.max(1, Math.min(options.limit, 50)) }),
      ...(options.signal ? { signal: options.signal } : {})
    });
    return (response?.results ?? [])
      .map(normalizeWork)
      .filter((record): record is ScholarlyRecord => record !== null);
  }

  async getPaper(
    ref: ProviderPaperRef,
    options: { signal?: AbortSignal } = {}
  ): Promise<ScholarlyRecord | null> {
    const work = await this.getWork(ref, options.signal);
    return work?.record ?? null;
  }

  async getReferences(
    ref: ProviderPaperRef,
    options: ProviderNeighborOptions
  ): Promise<ScholarlyRecord[]> {
    const work = await this.getWork(ref, options.signal);
    if (!work) return [];
    return this.fetchByIds(referencedIds(work.raw), options.limit, options.signal);
  }

  async getCitations(
    ref: ProviderPaperRef,
    options: ProviderNeighborOptions
  ): Promise<ScholarlyRecord[]> {
    const work = await this.getWork(ref, options.signal);
    if (!work) return [];
    const response = await this.http.getJson<{ results?: OpenAlexWork[] }>("/works", {
      query: this.politeQuery({
        filter: `cites:${work.record.externalId}`,
        "per-page": Math.max(1, Math.min(options.limit, 50))
      }),
      ...(options.signal ? { signal: options.signal } : {})
    });
    return (response?.results ?? [])
      .map(normalizeWork)
      .filter((record): record is ScholarlyRecord => record !== null)
      .slice(0, options.limit);
  }

  async getRelated(
    ref: ProviderPaperRef,
    options: ProviderNeighborOptions
  ): Promise<ScholarlyRecord[]> {
    const work = await this.getWork(ref, options.signal);
    if (!work) return [];
    return this.fetchByIds(relatedIds(work.raw), options.limit, options.signal);
  }

  async health(signal?: AbortSignal): Promise<ProviderHealth> {
    const startedAt = Date.now();
    try {
      await this.http.getJson<{ results?: OpenAlexWork[] }>("/works", {
        query: this.politeQuery({ "per-page": 1 }),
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

export function createOpenAlexProvider(options: OpenAlexAdapterOptions): OpenAlexProvider {
  return new OpenAlexProvider(options);
}

export const __test = { normalizeWork, referencedIds, relatedIds };
