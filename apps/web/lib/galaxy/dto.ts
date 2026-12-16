import type { GalaxyRelationshipTypeValue } from "./relationships";
import type { PublicProviderStatus } from "./types";

export type GalaxyIdentityDto = {
  readonly provider: string;
  readonly externalId: string;
  readonly matchMethod: string;
  readonly confidence: number;
  readonly doi: string | null;
  readonly arxivId: string | null;
  readonly topics: readonly string[];
};

export type GalaxyPaperDto = {
  readonly id: string;
  readonly title: string;
  readonly authors: readonly string[];
  readonly year: number | null;
  readonly venue: string | null;
  readonly citationCount: number | null;
  readonly citationCountSource: string | null;
  readonly abstract: string | null;
  readonly doi: string | null;
  readonly arxivId: string | null;
  readonly source: string;
  readonly externalUrl: string | null;
  readonly pdfUrl: string | null;
  readonly inLibrary: boolean;
  readonly providers: readonly string[];
  readonly identities: readonly GalaxyIdentityDto[];
  readonly topics: readonly string[];
};

export type GalaxyEdgeDto = {
  readonly id: string;
  readonly sourcePaperId: string;
  readonly targetPaperId: string;
  readonly type: GalaxyRelationshipTypeValue;
  readonly score: number | null;
  readonly sourceProvider: string;
  readonly derivationMethod: string;
  readonly evidence: Record<string, unknown>;
  readonly lastUpdatedAt: string;
};

export type GalaxyTaskSummaryDto = {
  readonly id: string;
  readonly paperId: string;
  readonly modes: readonly string[];
  readonly status: string;
  readonly progress: number;
  readonly progressMessage: string | null;
  readonly error: string | null;
  readonly result: {
    readonly createdPapers?: number;
    readonly relationships?: number;
    readonly semanticMethod?: string;
    readonly providerErrors?: ReadonlyArray<{ provider: string; code: string }>;
  } | null;
  readonly createdAt: string;
  readonly finishedAt: string | null;
};

export type GalaxyNeighborhoodDto = {
  readonly workspaceId: string;
  readonly focalPaperId: string;
  readonly nodes: readonly GalaxyPaperDto[];
  readonly edges: readonly GalaxyEdgeDto[];
  readonly providers: readonly PublicProviderStatus[];
  readonly pendingTasks: readonly GalaxyTaskSummaryDto[];
  readonly recentTasks: readonly GalaxyTaskSummaryDto[];
  readonly derivedAt: string;
};

export type GalaxySearchScope = "library" | "scholarly";

export type GalaxySearchResultDto = {
  readonly provider: string;
  readonly externalId: string;
  readonly title: string;
  readonly authors: readonly string[];
  readonly year: number | null;
  readonly venue: string | null;
  readonly doi: string | null;
  readonly arxivId: string | null;
  readonly citationCount: number | null;
  readonly url: string | null;
  readonly isInLibrary: boolean;
  readonly paperId: string | null;
  readonly attribution: string;
};

export type GalaxySearchResponseDto = {
  readonly scope: GalaxySearchScope;
  readonly query: string;
  readonly results: readonly GalaxySearchResultDto[];
  readonly providerErrors: ReadonlyArray<{ provider: string; code: string }>;
};

export type GalaxyExplorationDto = {
  readonly id: string;
  readonly workspaceId: string;
  readonly name: string;
  readonly focalPaperId: string;
  readonly focalTitle: string | null;
  readonly expandedPaperIds: readonly string[];
  readonly filters: Record<string, unknown> | null;
  readonly lastAccessedAt: string;
  readonly createdAt: string;
  readonly updatedAt: string;
};
