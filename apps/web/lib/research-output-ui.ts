import type {
  ReadingReportStatusValue,
  ResearchFindingProvenanceValue,
  ResearchFindingStatusValue
} from "@paper-viewer/core/research-outputs";

/**
 * P5-T01 — React-free helpers for the report/finding client contract. All
 * authorization and tenancy decisions remain server-side.
 */

export type ResearchOutputAuthor = {
  id: string | null;
  name: string;
  formerMember: boolean;
};

export type ResearchOutputPaper = { id: string; title: string };

export type ReadingReportItem = {
  id: string;
  title: string;
  body: string;
  status: ReadingReportStatusValue;
  visibility: "PERSONAL" | "WORKSPACE";
  subjectType: "PAPER" | "TASK" | "TOPIC" | "REPORT" | "FINDING" | "WEBSITE" | null;
  subjectId: string | null;
  subjectSnapshotId: string | null;
  sharedAt: string | null;
  publishedAt: string | null;
  archivedAt: string | null;
  author: ResearchOutputAuthor;
  paper: ResearchOutputPaper | null;
  findingCount: number;
  createdAt: string;
  updatedAt: string;
};

export type ResearchFindingItem = {
  id: string;
  statement: string;
  detail: string | null;
  status: ResearchFindingStatusValue;
  provenance: ResearchFindingProvenanceValue;
  confidence: number | null;
  visibility: "PERSONAL" | "WORKSPACE";
  sharedAt: string | null;
  publishedAt: string | null;
  archivedAt: string | null;
  author: ResearchOutputAuthor;
  paper: ResearchOutputPaper | null;
  report: { id: string; title: string } | null;
  createdAt: string;
  updatedAt: string;
};

export type ResearchOutputPage<T> = {
  items: T[];
  nextCursor: string | null;
  limit: number;
};

export type ResearchOutputListFilters = {
  status?: ReadingReportStatusValue | ResearchFindingStatusValue;
  includeArchived?: boolean;
  paperId?: string;
  reportId?: string;
};

export type ResearchOutputAnchorOptions = {
  papers: Array<{ id: string; title: string }>;
  reports: Array<{ id: string; title: string }>;
};

function appendFilters(
  params: URLSearchParams,
  filters: ResearchOutputListFilters
): void {
  if (filters.status) params.set("status", filters.status);
  if (filters.includeArchived) params.set("includeArchived", "true");
  if (filters.paperId) params.set("paperId", filters.paperId);
  if (filters.reportId) params.set("reportId", filters.reportId);
}

export function buildReadingReportQuery(
  filters: ResearchOutputListFilters,
  cursor?: string | null
): string {
  const params = new URLSearchParams();
  appendFilters(params, filters);
  if (cursor) params.set("cursor", cursor);
  const query = params.toString();
  return query === "" ? "" : `?${query}`;
}

export function buildResearchFindingQuery(
  filters: ResearchOutputListFilters,
  cursor?: string | null
): string {
  const params = new URLSearchParams();
  appendFilters(params, filters);
  if (cursor) params.set("cursor", cursor);
  const query = params.toString();
  return query === "" ? "" : `?${query}`;
}

export function mergeResearchOutputPages<T extends { id: string }>(
  existing: readonly T[],
  incoming: readonly T[]
): T[] {
  const seen = new Set(existing.map((item) => item.id));
  const merged = [...existing];
  for (const item of incoming) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
  }
  return merged;
}
