import type { WorkspaceRole } from "./permissions";
import type { VisibilityValue } from "./visibility";

/**
 * P5-T01 — pure rules for reading reports, findings and finding relations.
 *
 * Prisma-free by design. The server owns tenancy and persistence; this module
 * owns lifecycle vocabulary, visibility-aware write authority and input bounds.
 * Review states, discussions, citations and graph traversal are deliberately
 * absent from this first Phase 5 slice.
 */

export const READING_REPORT_STATUSES = ["DRAFT", "PUBLISHED"] as const;
export type ReadingReportStatusValue = (typeof READING_REPORT_STATUSES)[number];

export const RESEARCH_FINDING_STATUSES = ["DRAFT", "PUBLISHED"] as const;
export type ResearchFindingStatusValue = (typeof RESEARCH_FINDING_STATUSES)[number];

export const RESEARCH_FINDING_PROVENANCES = ["HUMAN", "AI_ASSISTED"] as const;
export type ResearchFindingProvenanceValue =
  (typeof RESEARCH_FINDING_PROVENANCES)[number];

export const FINDING_RELATION_KINDS = [
  "SUPPORTS",
  "CONTRADICTS",
  "EXTENDS",
  "RELATED_TO",
  "DERIVED_FROM"
] as const;
export type FindingRelationKindValue = (typeof FINDING_RELATION_KINDS)[number];

export const FINDING_RELATION_PROVENANCES = ["HUMAN", "AI_SUGGESTED"] as const;
export type FindingRelationProvenanceValue =
  (typeof FINDING_RELATION_PROVENANCES)[number];

export const READING_REPORT_TITLE_MAX = 300;
export const READING_REPORT_BODY_MAX = 50_000;
export const RESEARCH_FINDING_STATEMENT_MAX = 2_000;
export const RESEARCH_FINDING_DETAIL_MAX = 20_000;
export const DEFAULT_RESEARCH_OUTPUT_LIMIT = 20;
export const MAX_RESEARCH_OUTPUT_LIMIT = 100;

export function canReadResearchOutputs(role: WorkspaceRole | null): boolean {
  return role !== null;
}

export function canCreateResearchOutput(role: WorkspaceRole | null): boolean {
  return role !== null;
}

/**
 * Authors manage their own output. OWNER/ADMIN may moderate WORKSPACE content,
 * but D-02a forbids automatic access to another member's PERSONAL content.
 */
export function canEditResearchOutput(
  role: WorkspaceRole | null,
  isAuthor: boolean,
  visibility: VisibilityValue
): boolean {
  if (role === null) return false;
  if (isAuthor) return true;
  return visibility === "WORKSPACE" && (role === "owner" || role === "admin");
}

/** Sharing is always the author's explicit action; moderation cannot publish. */
export function canShareResearchOutput(role: WorkspaceRole | null, isAuthor: boolean): boolean {
  return role !== null && isAuthor;
}

export function canPublishResearchOutput(
  role: WorkspaceRole | null,
  isAuthor: boolean,
  visibility: VisibilityValue
): boolean {
  return canEditResearchOutput(role, isAuthor, visibility);
}

export function canArchiveResearchOutput(
  role: WorkspaceRole | null,
  isAuthor: boolean,
  visibility: VisibilityValue
): boolean {
  return canEditResearchOutput(role, isAuthor, visibility);
}

/** `DRAFT → PUBLISHED` is one-way in the first slice; reopening is not approved. */
export function canPublishResearchOutputStatus(status: string): boolean {
  return status === "DRAFT";
}

export function isFindingRelationSelf(fromFindingId: string, toFindingId: string): boolean {
  return fromFindingId === toFindingId;
}

export function normalizeVisibility(
  value: VisibilityValue | null | undefined
): VisibilityValue {
  return value === "PERSONAL" ? "PERSONAL" : "WORKSPACE";
}
