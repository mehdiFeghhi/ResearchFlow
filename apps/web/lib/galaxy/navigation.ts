/**
 * Validated, workspace-scoped Galaxy navigation state.
 *
 * Origin context is encoded as allowlisted query parameters and rebuilt from
 * known route templates. No arbitrary return URL from a query parameter or
 * client payload is ever followed.
 */

import { GALAXY_RELATIONSHIP_TYPES } from "./relationships";
import type { GalaxyRelationshipTypeValue } from "./relationships";

export const GALAXY_ORIGIN_SOURCES = ["library", "paper", "journey", "direct"] as const;
export type GalaxyOriginSource = (typeof GALAXY_ORIGIN_SOURCES)[number];

export const PAPER_FROM_VALUES = [
  "library",
  "today",
  "conferences",
  "researchers",
  "search",
  "agent",
  "preview"
] as const;
export type PaperFromValue = (typeof PAPER_FROM_VALUES)[number];

export const JOURNEY_ENTITY_TYPES = [
  "TOPIC",
  "PAPER",
  "FINDING",
  "REPORT",
  "TASK",
  "WEBSITE"
] as const;

export const LIBRARY_QUERY_KEYS = [
  "time",
  "tag",
  "topic",
  "project",
  "q",
  "label",
  "state",
  "source",
  "savedBy",
  "category",
  "resourceState",
  "page"
] as const;

export type GalaxyOrigin =
  | { readonly source: "library"; readonly query?: string; readonly paperId?: string }
  | {
      readonly source: "paper";
      readonly paperId: string;
      readonly from?: PaperFromValue;
    }
  | {
      readonly source: "journey";
      readonly journeyId?: string;
      readonly layout?: "shared" | "personal";
      readonly entityType?: string;
      readonly entityId?: string;
      readonly path?: string;
      readonly node?: string;
    }
  | { readonly source: "direct" };

export type GalaxyRouteState = {
  readonly workspaceId: string;
  readonly focalPaperId: string | null;
  readonly origin: GalaxyOrigin;
  readonly autoExpand: boolean;
  readonly enteredFromPortal: boolean;
};

const SAFE_ID = /^[A-Za-z0-9_.:-]{1,200}$/;

export function isSafeGalaxyId(value: unknown): value is string {
  return typeof value === "string" && SAFE_ID.test(value);
}

export function sanitizeLibraryQuery(raw: string | null | undefined): string {
  if (!raw) return "";
  const params = new URLSearchParams(raw.startsWith("?") ? raw.slice(1) : raw);
  const out = new URLSearchParams();
  for (const key of LIBRARY_QUERY_KEYS) {
    const value = params.get(key);
    if (value === null) continue;
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > 200) continue;
    out.set(key, trimmed);
  }
  return out.toString();
}

export function isPaperFromValue(value: unknown): value is PaperFromValue {
  return typeof value === "string" && (PAPER_FROM_VALUES as readonly string[]).includes(value);
}

function validJourneyEntityType(value: unknown): value is string {
  return typeof value === "string" && (JOURNEY_ENTITY_TYPES as readonly string[]).includes(value);
}

export function buildGalaxyHref(input: {
  workspaceId: string;
  paperId?: string | null;
  origin?: GalaxyOrigin;
  expand?: boolean;
  portal?: boolean;
  relationship?: GalaxyRelationshipTypeValue | null;
}): string {
  const params = new URLSearchParams();
  if (input.paperId && isSafeGalaxyId(input.paperId)) params.set("paperId", input.paperId);
  if (input.expand) params.set("expand", "1");
  if (input.portal) params.set("portal", "1");
  if (input.relationship && GALAXY_RELATIONSHIP_TYPES.includes(input.relationship)) {
    params.set("relation", input.relationship);
  }
  const origin = input.origin ?? { source: "direct" };
  params.set("origin", origin.source);
  switch (origin.source) {
    case "library": {
      const query = sanitizeLibraryQuery(origin.query);
      if (query) params.set("returnQuery", query);
      if (origin.paperId && isSafeGalaxyId(origin.paperId)) params.set("originPaperId", origin.paperId);
      break;
    }
    case "paper": {
      if (isSafeGalaxyId(origin.paperId)) params.set("originPaperId", origin.paperId);
      if (isPaperFromValue(origin.from)) params.set("from", origin.from);
      break;
    }
    case "journey": {
      if (origin.journeyId && isSafeGalaxyId(origin.journeyId)) params.set("journeyId", origin.journeyId);
      if (origin.layout === "personal" || origin.layout === "shared") params.set("layout", origin.layout);
      if (validJourneyEntityType(origin.entityType)) params.set("entityType", origin.entityType);
      if (origin.entityId && isSafeGalaxyId(origin.entityId)) params.set("entityId", origin.entityId);
      if (origin.path && isSafeGalaxyId(origin.path)) params.set("path", origin.path);
      if (origin.node && isSafeGalaxyId(origin.node)) params.set("node", origin.node);
      break;
    }
    case "direct":
      break;
  }
  const qs = params.toString();
  return `/w/${encodeURIComponent(input.workspaceId)}/galaxy${qs ? `?${qs}` : ""}`;
}

type ParamSource = URLSearchParams | Record<string, string | string[] | undefined>;

function readParam(source: ParamSource, key: string): string | null {
  if (source instanceof URLSearchParams) {
    const value = source.get(key);
    return value !== null ? value : null;
  }
  const raw = source[key];
  if (Array.isArray(raw)) return raw[0] ?? null;
  return raw ?? null;
}

export function parseGalaxyRouteState(
  source: ParamSource,
  workspaceId: string
): GalaxyRouteState {
  const rawPaperId = readParam(source, "paperId")?.trim() ?? null;
  const focalPaperId = rawPaperId && isSafeGalaxyId(rawPaperId) ? rawPaperId : null;
  const originParam = readParam(source, "origin");

  let origin: GalaxyOrigin = { source: "direct" };
  if (originParam === "library") {
    const query = sanitizeLibraryQuery(readParam(source, "returnQuery"));
    const originPaperId = readParam(source, "originPaperId");
    origin = {
      source: "library",
      ...(query ? { query } : {}),
      ...(originPaperId && isSafeGalaxyId(originPaperId) ? { paperId: originPaperId } : {})
    };
  } else if (originParam === "paper") {
    const originPaperId = readParam(source, "originPaperId") ?? focalPaperId;
    if (originPaperId && isSafeGalaxyId(originPaperId)) {
      const fromParam = readParam(source, "from");
      origin = {
        source: "paper",
        paperId: originPaperId,
        ...(isPaperFromValue(fromParam) ? { from: fromParam } : {})
      };
    }
  } else if (originParam === "journey") {
    const journeyId = readParam(source, "journeyId");
    const layout = readParam(source, "layout");
    const entityType = readParam(source, "entityType");
    const entityId = readParam(source, "entityId");
    const path = readParam(source, "path");
    const node = readParam(source, "node");
    origin = {
      source: "journey",
      ...(journeyId && isSafeGalaxyId(journeyId) ? { journeyId } : {}),
      ...(layout === "personal" || layout === "shared" ? { layout } : {}),
      ...(validJourneyEntityType(entityType) ? { entityType } : {}),
      ...(entityId && isSafeGalaxyId(entityId) ? { entityId } : {}),
      ...(path && isSafeGalaxyId(path) ? { path } : {}),
      ...(node && isSafeGalaxyId(node) ? { node } : {})
    };
  }

  return {
    workspaceId,
    focalPaperId,
    origin,
    autoExpand: readParam(source, "expand") === "1",
    enteredFromPortal: readParam(source, "portal") === "1"
  };
}

export function resolveGalaxyReturnHref(
  origin: GalaxyOrigin,
  workspaceId: string,
  options: { currentPaperId?: string | null } = {}
): string {
  switch (origin.source) {
    case "library": {
      const query = sanitizeLibraryQuery(origin.query);
      return `/library${query ? `?${query}` : ""}`;
    }
    case "paper": {
      if (!isSafeGalaxyId(origin.paperId)) return "/library";
      const params = new URLSearchParams();
      params.set("from", isPaperFromValue(origin.from) ? origin.from : "library");
      return `/papers/${encodeURIComponent(origin.paperId)}?${params.toString()}`;
    }
    case "journey": {
      const params = new URLSearchParams();
      if (origin.journeyId && isSafeGalaxyId(origin.journeyId)) params.set("journeyId", origin.journeyId);
      if (origin.layout === "personal" || origin.layout === "shared") params.set("layout", origin.layout);
      if (validJourneyEntityType(origin.entityType)) params.set("entityType", origin.entityType);
      if (origin.entityId && isSafeGalaxyId(origin.entityId)) params.set("entityId", origin.entityId);
      if (origin.path && isSafeGalaxyId(origin.path)) params.set("path", origin.path);
      if (origin.node && isSafeGalaxyId(origin.node)) params.set("node", origin.node);
      const qs = params.toString();
      return `/w/${encodeURIComponent(workspaceId)}/journey${qs ? `?${qs}` : ""}`;
    }
    case "direct":
    default: {
      if (options.currentPaperId && isSafeGalaxyId(options.currentPaperId)) {
        return `/papers/${encodeURIComponent(options.currentPaperId)}?from=library`;
      }
      return "/library";
    }
  }
}

export type GalaxyReturnLabelKey =
  | "returnToLibrary"
  | "returnToJourney"
  | "returnToPaper"
  | "returnToWorkstation";

export function galaxyReturnLabelKey(origin: GalaxyOrigin): GalaxyReturnLabelKey {
  if (origin.source === "journey") return "returnToJourney";
  if (origin.source === "paper") return "returnToPaper";
  if (origin.source === "direct") return "returnToWorkstation";
  return "returnToLibrary";
}

export function buildPaperGalaxyOrigin(input: {
  paperId: string;
  from?: string | null | undefined;
  libraryQuery?: string | null | undefined;
}): GalaxyOrigin {
  if (input.from === "library") {
    const query = sanitizeLibraryQuery(input.libraryQuery);
    return { source: "library", ...(query ? { query } : {}) };
  }
  if (isPaperFromValue(input.from)) {
    return { source: "paper", paperId: input.paperId, from: input.from };
  }
  return { source: "paper", paperId: input.paperId };
}

export function buildJourneyGalaxyOrigin(input: {
  journeyId?: string | null;
  layout?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  path?: string | null;
  node?: string | null;
}): GalaxyOrigin {
  return {
    source: "journey",
    ...(input.journeyId && isSafeGalaxyId(input.journeyId) ? { journeyId: input.journeyId } : {}),
    ...(input.layout === "personal" ? { layout: "personal" as const } : { layout: "shared" as const }),
    ...(validJourneyEntityType(input.entityType) ? { entityType: input.entityType! } : {}),
    ...(input.entityId && isSafeGalaxyId(input.entityId) ? { entityId: input.entityId } : {}),
    ...(input.path && isSafeGalaxyId(input.path) ? { path: input.path } : {}),
    ...(input.node && isSafeGalaxyId(input.node) ? { node: input.node } : {})
  };
}
