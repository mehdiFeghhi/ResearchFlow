/**
 * Literature Discovery Galaxy — provider-independent scholarly data types.
 *
 * These types are safe to share with client DTOs where noted, but the provider
 * adapter interfaces themselves are server-only. Provider credentials never
 * appear in any type returned to a browser.
 */

export type GalaxyEnv = Readonly<Record<string, string | undefined>>;

export const SCHOLARLY_PROVIDER_IDS = [
  "INTERNAL",
  "OPENALEX",
  "CROSSREF",
  "ARXIV",
  "SEMANTIC_SCHOLAR"
] as const;

export type ScholarlyProviderId = (typeof SCHOLARLY_PROVIDER_IDS)[number];

/** Lowercase provider slug stored in PaperExternalIdentity/cache rows. */
export const PROVIDER_SLUGS: Record<ScholarlyProviderId, string> = {
  INTERNAL: "internal",
  OPENALEX: "openalex",
  CROSSREF: "crossref",
  ARXIV: "arxiv",
  SEMANTIC_SCHOLAR: "semantic_scholar"
};

export function isScholarlyProviderId(value: unknown): value is ScholarlyProviderId {
  return typeof value === "string" && (SCHOLARLY_PROVIDER_IDS as readonly string[]).includes(value);
}

export type ProviderCapabilities = {
  readonly search: boolean;
  readonly lookup: boolean;
  readonly references: boolean;
  readonly citations: boolean;
  readonly related: boolean;
};

export type ScholarlyProviderDescriptor = {
  readonly id: ScholarlyProviderId;
  readonly slug: string;
  readonly nameKey: string;
  readonly descriptionKey: string;
  readonly homepage: string;
  readonly termsUrl: string;
  readonly attribution: string;
  readonly license: string;
  readonly capabilities: ProviderCapabilities;
};

export type ScholarlyRecord = {
  readonly provider: ScholarlyProviderId;
  /** Provider-specific identifier (S2 paperId, OpenAlex W-id, DOI, arXiv id, ...). */
  readonly externalId: string;
  readonly title: string;
  readonly abstract: string | null;
  readonly authors: readonly string[];
  readonly year: number | null;
  readonly venue: string | null;
  readonly doi: string | null;
  readonly arxivId: string | null;
  readonly citationCount: number | null;
  readonly url: string | null;
  readonly pdfUrl: string | null;
  /** Provider concepts/topics/fields, used only as evidence for shared-topic links. */
  readonly topics: readonly string[];
  /** Human-readable provenance detail, e.g. the endpoint kind. */
  readonly provenance: string;
};

export type ProviderPaperRef = {
  readonly externalId?: string | null;
  readonly doi?: string | null;
  readonly arxivId?: string | null;
  readonly title?: string | null;
};

export type ProviderSearchOptions = {
  readonly limit: number;
  readonly signal?: AbortSignal;
};

export type ProviderNeighborOptions = {
  readonly limit: number;
  readonly signal?: AbortSignal;
};

export type ProviderHealth = {
  readonly provider: ScholarlyProviderId;
  readonly ok: boolean;
  readonly checkedAt: string;
  readonly latencyMs?: number;
  readonly errorCode?: string;
};

export interface ScholarlyProvider {
  readonly id: ScholarlyProviderId;
  readonly descriptor: ScholarlyProviderDescriptor;
  search(query: string, options: ProviderSearchOptions): Promise<ScholarlyRecord[]>;
  getPaper(ref: ProviderPaperRef, options?: { signal?: AbortSignal }): Promise<ScholarlyRecord | null>;
  getReferences(record: ProviderPaperRef, options: ProviderNeighborOptions): Promise<ScholarlyRecord[]>;
  getCitations(record: ProviderPaperRef, options: ProviderNeighborOptions): Promise<ScholarlyRecord[]>;
  getRelated(record: ProviderPaperRef, options: ProviderNeighborOptions): Promise<ScholarlyRecord[]>;
  health(signal?: AbortSignal): Promise<ProviderHealth>;
}

/** Resolved provider runtime configuration. `apiKey` is server-memory only. */
export type ResolvedProviderConfig = {
  readonly id: ScholarlyProviderId;
  readonly enabled: boolean;
  readonly reason: string | null;
  readonly baseUrl: string;
  readonly apiKey: string | null;
  readonly mailto: string | null;
  readonly timeoutMs: number;
  readonly maxRetries: number;
  readonly minIntervalMs: number;
  readonly cacheTtlHours: number;
  readonly persistentCacheAllowed: boolean;
  readonly persistentCacheEnabled: boolean;
  readonly licenseAcknowledged: boolean;
  readonly configSource: "default" | "environment" | "workspace";
};

/** Public provider status returned to authenticated workspace members. */
export type PublicProviderStatus = {
  readonly id: ScholarlyProviderId;
  readonly slug: string;
  readonly nameKey: string;
  readonly descriptionKey: string;
  readonly homepage: string;
  readonly termsUrl: string;
  readonly attribution: string;
  readonly license: string;
  readonly capabilities: ProviderCapabilities;
  readonly enabled: boolean;
  readonly available: boolean;
  readonly reason: string | null;
  readonly configSource: ResolvedProviderConfig["configSource"];
  readonly hasWorkspaceCredential: boolean;
  readonly hasEnvironmentCredential: boolean;
  readonly cache: {
    readonly persistentAllowed: boolean;
    readonly persistentEnabled: boolean;
    readonly ttlHours: number;
  };
  readonly licenseAcknowledgementRequired: boolean;
  readonly licenseAcknowledged: boolean;
};

/** Workspace override row shape consumed by config resolution. */
export type WorkspaceProviderConfigRow = {
  readonly provider: string;
  readonly enabled: boolean | null;
  readonly cacheEnabled: boolean | null;
  readonly cacheTtlHours: number | null;
  readonly apiKeyEnvelope: string | null;
  readonly apiKeyDestination: string | null;
  readonly licenseAcknowledgedAt: Date | null;
};
