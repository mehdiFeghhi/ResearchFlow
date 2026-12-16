/**
 * arXiv API adapter (Atom feed). Metadata only; arXiv does not expose citation
 * or reference lists. PDFs are linked, never mirrored or redistributed.
 */

import { canonicalizeArxivId } from "../../paper-identity";
import { ScholarlyProviderError } from "../errors";
import { ProviderHttpClient, type ProviderFetch, type ProviderSleep } from "../http";
import { PROVIDER_DESCRIPTORS } from "../config";
import { authorList, cleanText, cleanTitle, normalizeUrlOrNull, parseYear, uniqueLimited } from "../normalize";
import type {
  ProviderHealth,
  ProviderNeighborOptions,
  ProviderPaperRef,
  ProviderSearchOptions,
  ResolvedProviderConfig,
  ScholarlyProvider,
  ScholarlyRecord
} from "../types";

export type ArxivAdapterOptions = {
  readonly config: ResolvedProviderConfig;
  readonly fetchImpl?: ProviderFetch;
  readonly sleep?: ProviderSleep;
  readonly now?: () => number;
  readonly random?: () => number;
};

const XML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'"
};

/**
 * Single-pass XML entity decoding. Decoding each entity once in one regex
 * pass avoids turning an escaped literal such as `&amp;lt;` into `<`.
 */
function decodeXml(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, entity: string) => {
    const normalized = entity.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(XML_ENTITIES, normalized)) {
      return XML_ENTITIES[normalized]!;
    }
    const codePoint = normalized.startsWith("#x")
      ? Number.parseInt(normalized.slice(2), 16)
      : Number.parseInt(normalized.slice(1), 10);
    if (
      !Number.isFinite(codePoint) ||
      codePoint < 0 ||
      codePoint > 0x10ffff ||
      (codePoint >= 0xd800 && codePoint <= 0xdfff)
    ) {
      return match;
    }
    try {
      return String.fromCodePoint(codePoint);
    } catch {
      return match;
    }
  });
}

function tagValue(entry: string, tag: string): string | null {
  const match = entry.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i"));
  return match?.[1] ? decodeXml(match[1].replace(/\s+/g, " ").trim()) : null;
}

export function parseArxivFeed(xml: string): ScholarlyRecord[] {
  const entries = xml.split(/<entry\b[^>]*>/i).slice(1);
  const records: ScholarlyRecord[] = [];
  for (const rawEntry of entries) {
    const entry = rawEntry.split(/<\/entry>/i)[0] ?? rawEntry;
    const idUrl = tagValue(entry, "id");
    const arxivId = canonicalizeArxivId(idUrl);
    if (!arxivId) continue;
    const title = cleanTitle(tagValue(entry, "title"));
    const summary = cleanText(tagValue(entry, "summary"), 8_000);
    const authors: string[] = [];
    for (const match of entry.matchAll(/<author\b[^>]*>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/gi)) {
      if (match[1]) authors.push(decodeXml(match[1].trim()));
    }
    const categories = uniqueLimited(
      [...entry.matchAll(/<category\b[^>]*term="([^"]+)"/gi)]
        .map((match) => match[1]?.trim())
        .filter((value): value is string => Boolean(value)),
      12
    );
    const published = tagValue(entry, "published");
    const pdfLink =
      entry.match(/<link\b[^>]*title="pdf"[^>]*href="([^"]+)"/i)?.[1] ??
      entry.match(/<link\b[^>]*href="([^"]+)"[^>]*title="pdf"/i)?.[1] ??
      null;
    const doi = tagValue(entry, "arxiv:doi");
    records.push({
      provider: "ARXIV",
      externalId: arxivId,
      title,
      abstract: summary,
      authors: authorList(authors),
      year: parseYear(published),
      venue: "arXiv",
      doi: doi ? doi.toLowerCase() : null,
      arxivId,
      citationCount: null,
      url: `https://arxiv.org/abs/${arxivId}`,
      pdfUrl: normalizeUrlOrNull(pdfLink) ?? `https://arxiv.org/pdf/${arxivId}`,
      topics: categories,
      provenance: "arxiv.api"
    });
  }
  return records;
}

export class ArxivProvider implements ScholarlyProvider {
  readonly id = "ARXIV" as const;
  readonly descriptor = PROVIDER_DESCRIPTORS.ARXIV;
  private readonly http: ProviderHttpClient;

  constructor(options: ArxivAdapterOptions) {
    this.http = new ProviderHttpClient({
      provider: "arxiv",
      baseUrl: options.config.baseUrl,
      timeoutMs: options.config.timeoutMs,
      maxRetries: options.config.maxRetries,
      minIntervalMs: options.config.minIntervalMs,
      defaultHeaders: {
        "user-agent": "ResearchFlow/1.0 (Literature Discovery Galaxy)"
      },
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      ...(options.sleep ? { sleep: options.sleep } : {}),
      ...(options.now ? { now: options.now } : {}),
      ...(options.random ? { random: options.random } : {})
    });
  }

  async search(query: string, options: ProviderSearchOptions): Promise<ScholarlyRecord[]> {
    const xml = await this.http.getText("/api/query", {
      query: {
        search_query: `all:${query}`,
        start: 0,
        max_results: Math.max(1, Math.min(options.limit, 50)),
        sortBy: "relevance",
        sortOrder: "descending"
      },
      ...(options.signal ? { signal: options.signal } : {})
    });
    return xml ? parseArxivFeed(xml).slice(0, options.limit) : [];
  }

  async getPaper(
    ref: ProviderPaperRef,
    options: { signal?: AbortSignal } = {}
  ): Promise<ScholarlyRecord | null> {
    const arxivId = canonicalizeArxivId(ref.arxivId ?? ref.externalId ?? null);
    if (!arxivId) return null;
    const xml = await this.http.getText("/api/query", {
      query: { id_list: arxivId, max_results: 1 },
      ...(options.signal ? { signal: options.signal } : {})
    });
    return xml ? (parseArxivFeed(xml)[0] ?? null) : null;
  }

  async getReferences(
    _ref: ProviderPaperRef,
    _options: ProviderNeighborOptions
  ): Promise<ScholarlyRecord[]> {
    return [];
  }

  async getCitations(): Promise<ScholarlyRecord[]> {
    return [];
  }

  async getRelated(): Promise<ScholarlyRecord[]> {
    return [];
  }

  async health(signal?: AbortSignal): Promise<ProviderHealth> {
    const startedAt = Date.now();
    try {
      await this.http.getText("/api/query", {
        query: { id_list: "2307.08691", max_results: 1 },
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

export function createArxivProvider(options: ArxivAdapterOptions): ArxivProvider {
  return new ArxivProvider(options);
}
