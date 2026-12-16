/**
 * Internal ResearchFlow Library adapter. It exposes canonical workspace Library
 * papers through the same provider contract, so internal exploration remains
 * available when every external provider is disabled or unavailable.
 */

import { PROVIDER_DESCRIPTORS } from "../config";
import type {
  ProviderHealth,
  ProviderNeighborOptions,
  ProviderPaperRef,
  ProviderSearchOptions,
  ScholarlyProvider,
  ScholarlyRecord
} from "../types";

export type InternalProviderCallbacks = {
  readonly search: (query: string, limit: number, signal?: AbortSignal) => Promise<ScholarlyRecord[]>;
  readonly lookup: (ref: ProviderPaperRef) => Promise<ScholarlyRecord | null>;
};

export class InternalProvider implements ScholarlyProvider {
  readonly id = "INTERNAL" as const;
  readonly descriptor = PROVIDER_DESCRIPTORS.INTERNAL;

  constructor(private readonly callbacks: InternalProviderCallbacks) {}

  async search(query: string, options: ProviderSearchOptions): Promise<ScholarlyRecord[]> {
    return this.callbacks.search(query, options.limit, options.signal);
  }

  async getPaper(ref: ProviderPaperRef): Promise<ScholarlyRecord | null> {
    return this.callbacks.lookup(ref);
  }

  async getReferences(
    _ref: ProviderPaperRef,
    _options: ProviderNeighborOptions
  ): Promise<ScholarlyRecord[]> {
    // ResearchFlow's internal Library does not contain citation lists unless
    // cached scholarly relationships already exist; those are read from
    // PaperRelationship, not invented here.
    return [];
  }

  async getCitations(): Promise<ScholarlyRecord[]> {
    return [];
  }

  async getRelated(): Promise<ScholarlyRecord[]> {
    return [];
  }

  async health(): Promise<ProviderHealth> {
    return { provider: this.id, ok: true, checkedAt: new Date().toISOString() };
  }
}

export function createInternalProvider(callbacks: InternalProviderCallbacks): InternalProvider {
  return new InternalProvider(callbacks);
}
