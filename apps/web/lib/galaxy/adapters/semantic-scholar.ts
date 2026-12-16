/**
 * Semantic Scholar Academic Graph API adapter.
 *
 * Disabled by default because of the Semantic Scholar API License Agreement;
 * see docs/architecture/GALAXY-PROVIDER-LICENSING.md. When explicitly enabled,
 * the operator's own optional API key is sent only in the `x-api-key` header
 * and never leaves the server.
 */

import { ScholarlyProviderError } from "../errors";
import { ProviderHttpClient, type ProviderFetch, type ProviderSleep } from "../http";
import {
  authorList,
  cleanText,
  cleanTitle,
  normalizeAuthorName,
  normalizeArxivOrNull,
  normalizeDoiOrNull,
  normalizeUrlOrNull,
  parseCitationCount,
  parseYear,
  uniqueLimited
} from "../normalize";
import { PROVIDER_DESCRIPTORS } from "../config";
import type {
  ProviderHealth,
  ProviderNeighborOptions,
  ProviderPaperRef,
  ProviderSearchOptions,
  ResolvedProviderConfig,
  ScholarlyProvider,
  ScholarlyRecord
} from "../types";

const API_ROOT = "/graph/v1";
const FIELDS =
  "title,abstract,authors,year,venue,externalIds,citationCount,url,openAccessPdf,fieldsOfStudy";

type S2Author = { name?: unknown };
type S2Paper = {
  paperId?: unknown;
  title?: unknown;
  abstract?: unknown;
  authors?: S2Author[];
  year?: unknown;
  venue?: unknown;
  externalIds?: { DOI?: unknown; ArXiv?: unknown; CorpusId?: unknown } | null;
  citationCount?: unknown;
  url?: unknown;
  openAccessPdf?: { url?: unknown } | null;
  fieldsOfStudy?: unknown;
};

export type SemanticScholarAdapterOptions = {
  readonly config: ResolvedProviderConfig;
  readonly fetchImpl?: ProviderFetch;
  readonly sleep?: ProviderSleep;
  readonly now?: () => number;
  readonly random?: () => number;
};

function normalizeS2Paper(raw: S2Paper): ScholarlyRecord | null {
  const externalId =
    typeof raw.paperId === "string" && raw.paperId.trim()
      ? raw.paperId.trim()
      : typeof raw.externalIds?.CorpusId === "string" || typeof raw.externalIds?.CorpusId === "number"
        ? `CorpusId:${String(raw.externalIds.CorpusId)}`
        : null;
  if (!externalId) return null;
  const title = cleanTitle(raw.title);
  const authors = authorList((raw.authors ?? []).map((author) => author?.name));
  const doi = normalizeDoiOrNull(raw.externalIds?.DOI);
  const arxivId = normalizeArxivOrNull(raw.externalIds?.ArXiv);
  const topics = Array.isArray(raw.fieldsOfStudy)
    ? uniqueLimited(
        raw.fieldsOfStudy
          .map((field) => cleanText(field, 120))
          .filter((field): field is string => Boolean(field)),
        12
      )
    : [];
  return {
    provider: "SEMANTIC_SCHOLAR",
    externalId,
    title,
    abstract: cleanText(raw.abstract, 8_000),
    authors,
    year: parseYear(raw.year),
    venue: cleanText(raw.venue, 300),
    doi,
    arxivId,
    citationCount: parseCitationCount(raw.citationCount),
    url: normalizeUrlOrNull(raw.url),
    pdfUrl: normalizeUrlOrNull(raw.openAccessPdf?.url),
    topics,
    provenance: "semanticscholar.graph"
  };
}

function canonicalRefId(ref: ProviderPaperRef): string | null {
  if (ref.externalId && /^(DOI:|ARXIV:|CorpusId:|[0-9a-f]{40})/i.test(ref.externalId.trim())) {
    return ref.externalId.trim();
  }
  if (ref.externalId && /^[0-9a-f]{40}$/i.test(ref.externalId.trim())) {
    return ref.externalId.trim();
  }
  if (ref.doi) return `DOI:${normalizeDoiOrNull(ref.doi) ?? ref.doi}`;
  if (ref.arxivId) return `ARXIV:${normalizeArxivOrNull(ref.arxivId) ?? ref.arxivId}`;
  if (ref.externalId && ref.externalId.trim()) return ref.externalId.trim();
  return null;
}

export class SemanticScholarProvider implements ScholarlyProvider {
  readonly id = "SEMANTIC_SCHOLAR" as const;
  readonly descriptor = PROVIDER_DESCRIPTORS.SEMANTIC_SCHOLAR;
  private readonly config: ResolvedProviderConfig;
  private readonly http: ProviderHttpClient;

  constructor(options: SemanticScholarAdapterOptions) {
    this.config = options.config;
    this.http = new ProviderHttpClient({
      provider: "semantic_scholar",
      baseUrl: this.config.baseUrl,
      timeoutMs: this.config.timeoutMs,
      maxRetries: this.config.maxRetries,
      minIntervalMs: this.config.minIntervalMs,
      defaultHeaders: {
        "user-agent": "ResearchFlow/1.0 (Literature Discovery Galaxy)",
        ...(this.config.apiKey ? { "x-api-key": this.config.apiKey } : {})
      },
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      ...(options.sleep ? { sleep: options.sleep } : {}),
      ...(options.now ? { now: options.now } : {}),
      ...(options.random ? { random: options.random } : {})
    });
  }

  private async resolveExternalId(ref: ProviderPaperRef, signal?: AbortSignal): Promise<string | null> {
    const direct = canonicalRefId(ref);
    if (direct) return direct;
    if (ref.title) {
      const results = await this.search(ref.title, { limit: 5, ...(signal ? { signal } : {}) });
      const normalized = ref.title.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ");
      const match = results.find(
        (record) => record.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() === normalized
      );
      return match?.externalId ?? null;
    }
    return null;
  }

  async search(query: string, options: ProviderSearchOptions): Promise<ScholarlyRecord[]> {
    const response = await this.http.getJson<{ data?: S2Paper[] }>(
      `${API_ROOT}/paper/search`,
      {
        query: { query, limit: Math.max(1, Math.min(options.limit, 20)), fields: FIELDS },
        ...(options.signal ? { signal: options.signal } : {})
      }
    );
    return (response?.data ?? [])
      .map(normalizeS2Paper)
      .filter((record): record is ScholarlyRecord => record !== null);
  }

  async getPaper(
    ref: ProviderPaperRef,
    options: { signal?: AbortSignal } = {}
  ): Promise<ScholarlyRecord | null> {
    const id = await this.resolveExternalId(ref, options.signal);
    if (!id) return null;
    const paper = await this.http.getJson<S2Paper>(`${API_ROOT}/paper/${encodeURIComponent(id)}`, {
      query: { fields: FIELDS },
      notFoundAsNull: true,
      ...(options.signal ? { signal: options.signal } : {})
    });
    return paper ? normalizeS2Paper(paper) : null;
  }

  async getReferences(
    ref: ProviderPaperRef,
    options: ProviderNeighborOptions
  ): Promise<ScholarlyRecord[]> {
    const id = await this.resolveExternalId(ref, options.signal);
    if (!id) return [];
    const response = await this.http.getJson<{ data?: Array<{ citedPaper?: S2Paper }> }>(
      `${API_ROOT}/paper/${encodeURIComponent(id)}/references`,
      {
        query: { limit: Math.max(1, Math.min(options.limit, 100)), fields: FIELDS },
        ...(options.signal ? { signal: options.signal } : {})
      }
    );
    return (response?.data ?? [])
      .map((item) => (item.citedPaper ? normalizeS2Paper(item.citedPaper) : null))
      .filter((record): record is ScholarlyRecord => record !== null)
      .slice(0, options.limit);
  }

  async getCitations(
    ref: ProviderPaperRef,
    options: ProviderNeighborOptions
  ): Promise<ScholarlyRecord[]> {
    const id = await this.resolveExternalId(ref, options.signal);
    if (!id) return [];
    const response = await this.http.getJson<{ data?: Array<{ citingPaper?: S2Paper }> }>(
      `${API_ROOT}/paper/${encodeURIComponent(id)}/citations`,
      {
        query: { limit: Math.max(1, Math.min(options.limit, 100)), fields: FIELDS },
        ...(options.signal ? { signal: options.signal } : {})
      }
    );
    return (response?.data ?? [])
      .map((item) => (item.citingPaper ? normalizeS2Paper(item.citingPaper) : null))
      .filter((record): record is ScholarlyRecord => record !== null)
      .slice(0, options.limit);
  }

  async getRelated(
    ref: ProviderPaperRef,
    options: ProviderNeighborOptions
  ): Promise<ScholarlyRecord[]> {
    const id = await this.resolveExternalId(ref, options.signal);
    if (!id) return [];
    const response = await this.http.getJson<{ recommendedPapers?: S2Paper[] }>(
      `/recommendations/v1/papers/forpaper/${encodeURIComponent(id)}`,
      {
        query: { limit: Math.max(1, Math.min(options.limit, 50)), fields: FIELDS },
        ...(options.signal ? { signal: options.signal } : {})
      }
    );
    return (response?.recommendedPapers ?? [])
      .map(normalizeS2Paper)
      .filter((record): record is ScholarlyRecord => record !== null)
      .slice(0, options.limit);
  }

  async health(signal?: AbortSignal): Promise<ProviderHealth> {
    const startedAt = Date.now();
    try {
      await this.http.getJson<{ data?: S2Paper[] }>(`${API_ROOT}/paper/search`, {
        query: { query: "graph neural network", limit: 1, fields: "paperId" },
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

export function createSemanticScholarProvider(
  options: SemanticScholarAdapterOptions
): SemanticScholarProvider {
  return new SemanticScholarProvider(options);
}

// Exported for tests that want to assert normalization without network.
export const __test = { normalizeS2Paper, normalizeAuthorName };
