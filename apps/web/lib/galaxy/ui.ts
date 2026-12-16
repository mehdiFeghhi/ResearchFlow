import { RELATIONSHIP_STYLE } from "./model";
import type { GalaxyRelationshipTypeValue } from "./relationships";

type Translate = (key: string, values?: Record<string, string | number>) => string;

const PROVIDER_NAME_KEYS: Record<string, string> = {
  internal: "providerInternal",
  openalex: "providerOpenAlex",
  crossref: "providerCrossref",
  arxiv: "providerArxiv",
  semantic_scholar: "providerSemanticScholar"
};

const KNOWN_PROVIDER_ERROR_CODES = new Set([
  "AUTH",
  "RATE_LIMITED",
  "TIMEOUT",
  "NETWORK",
  "UPSTREAM",
  "INVALID_RESPONSE",
  "DISABLED",
  "LICENSE_NOT_ACKNOWLEDGED",
  "NOT_FOUND",
  "CREDENTIAL_UNAVAILABLE"
]);

export function providerDisplayName(t: Translate, slug: string): string {
  const key = PROVIDER_NAME_KEYS[slug.toLowerCase()];
  return key ? t(key) : slug;
}

export function providerErrorLabel(t: Translate, code: string): string {
  const normalized = code.toUpperCase();
  return t(`providerError${KNOWN_PROVIDER_ERROR_CODES.has(normalized) ? normalized : "UNKNOWN"}`);
}

export function relationshipTypeLabel(t: Translate, type: GalaxyRelationshipTypeValue): string {
  return t(RELATIONSHIP_STYLE[type].labelKey);
}

export function normalizeProviderSlug(value: string): string {
  return value.trim().toLowerCase().replace(/-/g, "_");
}
