/**
 * `galaxy.expand` background task handler.
 *
 * External provider fetches are bounded and executed only by the standalone
 * worker. Failures are isolated per provider and reported in the task result;
 * one unavailable provider never blocks nearby providers or internal data.
 * Identity conflicts are surfaced, never force-merged.
 */

import { prisma } from "@paper-viewer/db";
import type { PrismaClient } from "@prisma/client";
import type { TaskHandler, TaskHandlerContext } from "../background/handlers";
import { resolveScholarlyRecord } from "./identity";
import { PROVIDER_SLUGS,
  GalaxyEnv} from "./types";
import type { ScholarlyProviderId } from "./types";
import type { ProviderPaperRef } from "./types";
import type { GalaxyRelationshipTypeValue } from "./relationships";
import {
  deriveAndStoreSharedRelationships,
  deriveCitationRelationshipsForPaperSet,
  upsertPaperRelationship
} from "./relationships";
import { expandSemanticRelationships } from "./semantic";
import { createWorkspaceRegistry } from "./workspace-registry";
import { loadReadableLibraryPapers } from "./graph-service";
import type { WorkspaceRegistryInput } from "./workspace-registry";

export const GALAXY_EXPAND_TASK_TYPE = "galaxy.expand";
export const GALAXY_EXPAND_MODES = ["REFERENCES", "CITATIONS", "RELATED", "SIMILAR"] as const;
export type GalaxyExpandMode = (typeof GALAXY_EXPAND_MODES)[number];

const MAX_NEIGHBORS_PER_PROVIDER = 12;
const MAX_SEMANTIC_CANDIDATES = 60;

export type GalaxyExpandPayload = {
  readonly paperId: string;
  readonly modes: readonly GalaxyExpandMode[];
};

export type GalaxyExpandDependencies = {
  readonly db?: PrismaClient;
  readonly env?: GalaxyEnv;
  readonly adapters?: Pick<WorkspaceRegistryInput, "fetchImpl" | "sleep" | "now" | "random" | "cache">;
  readonly createRegistry?: (input: {
    db: PrismaClient;
    workspaceId: string;
    userId: string | null;
  }) => Promise<Awaited<ReturnType<typeof createWorkspaceRegistry>>>;
};

const SAFE_PAPER_ID = /^[A-Za-z0-9_.:-]{1,200}$/;

export function parseGalaxyExpandPayload(payload: Record<string, unknown>): GalaxyExpandPayload {
  const paperId = typeof payload.paperId === "string" ? payload.paperId.trim() : "";
  if (!SAFE_PAPER_ID.test(paperId)) {
    throw new Error("galaxy.expand requires a valid paperId");
  }
  const modesRaw = payload.modes;
  if (!Array.isArray(modesRaw) || modesRaw.length === 0) {
    throw new Error("galaxy.expand requires at least one relationship mode");
  }
  const modes: GalaxyExpandMode[] = [];
  for (const value of modesRaw) {
    if (typeof value === "string" && (GALAXY_EXPAND_MODES as readonly string[]).includes(value)) {
      const mode = value as GalaxyExpandMode;
      if (!modes.includes(mode)) modes.push(mode);
    }
  }
  if (modes.length === 0) {
    throw new Error("galaxy.expand has no supported relationship modes");
  }
  return { paperId, modes };
}

export function buildProviderRef(
  providerId: ScholarlyProviderId,
  paper: { doi: string | null; arxivId: string | null; title: string },
  identities: ReadonlyArray<{ provider: string; externalId: string }>
): ProviderPaperRef {
  const slug = PROVIDER_SLUGS[providerId];
  const linked = identities.find((identity) => identity.provider.toLowerCase() === slug);
  return {
    ...(linked ? { externalId: linked.externalId } : {}),
    doi: paper.doi,
    arxivId: paper.arxivId,
    title: paper.title
  };
}

function parseAuthors(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string");
}

export async function runGalaxyExpansion(
  context: TaskHandlerContext,
  dependencies: GalaxyExpandDependencies = {}
): Promise<Record<string, unknown>> {
  const db = dependencies.db ?? prisma;
  const payload = parseGalaxyExpandPayload(context.payload);
  const paper = await db.paper.findUnique({
    where: { id: payload.paperId },
    select: {
      id: true,
      title: true,
      abstract: true,
      authors: true,
      doi: true,
      arxivId: true,
      venue: true,
      galaxyIdentities: {
        select: { provider: true, externalId: true, provenance: true },
        orderBy: { updatedAt: "desc" }
      },
      analyses: {
        where: { workspaceId: context.workspaceId },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { keywords: true }
      }
    }
  });
  if (!paper) {
    throw new Error("Paper not found for Galaxy expansion");
  }

  const registry = dependencies.createRegistry
    ? await dependencies.createRegistry({
        db,
        workspaceId: context.workspaceId,
        userId: context.createdById ?? null
      })
    : await createWorkspaceRegistry({
        db,
        workspaceId: context.workspaceId,
        ...(context.createdById ? { userId: context.createdById } : {}),
        ...(dependencies.env ? { env: dependencies.env } : {}),
        ...(dependencies.adapters ?? {})
      });

  const providerErrors: Array<{ provider: string; code: string }> = [];
  let createdPapers = 0;
  let relationships = 0;
  let semanticMethod: string | null = null;
  const resolvedNeighborIds = new Set<string>();

  const focusTopics = [
    ...(paper.analyses[0]?.keywords ?? []),
    ...paper.galaxyIdentities.flatMap((identity) => {
      const provenance = identity.provenance;
      if (!provenance || typeof provenance !== "object") return [];
      const topics = (provenance as { topics?: unknown }).topics;
      return Array.isArray(topics)
        ? topics.filter((topic): topic is string => typeof topic === "string")
        : [];
    })
  ];
  const focusAuthors = parseAuthors(paper.authors);

  for (let modeIndex = 0; modeIndex < payload.modes.length; modeIndex += 1) {
    const mode = payload.modes[modeIndex]!;
    await context.reportProgress(
      Math.round((modeIndex / payload.modes.length) * 90),
      `Expanding ${mode.toLowerCase()}`
    );

    if (mode === "SIMILAR") {
      const libraryPapers = await loadReadableLibraryPapers(
        db,
        context.workspaceId,
        context.createdById ?? "",
        MAX_SEMANTIC_CANDIDATES
      );
      const storedNeighborIds = resolvedNeighborIds.size > 0 ? [...resolvedNeighborIds] : [];
      const extraRows =
        storedNeighborIds.length > 0
          ? await db.paper.findMany({
              where: { id: { in: storedNeighborIds.slice(0, MAX_SEMANTIC_CANDIDATES) } },
              select: { id: true, title: true, abstract: true }
            })
          : [];
      const byId = new Map(
        [...libraryPapers, ...extraRows].map((candidate) => [candidate.id, candidate])
      );
      byId.delete(paper.id);
      const semantic = await expandSemanticRelationships(db, {
        workspaceId: context.workspaceId,
        focus: { id: paper.id, title: paper.title, abstract: paper.abstract },
        candidates: [...byId.values()]
      });
      semanticMethod = semantic.method;
      relationships += semantic.relationships;
      continue;
    }

    const capability =
      mode === "REFERENCES" ? "references" : mode === "CITATIONS" ? "citations" : "related";
    const providerIds = registry
      .enabledExternalIds()
      .filter((id) => registry.getProvider(id)?.descriptor.capabilities[capability]);

    const results = await Promise.allSettled(
      providerIds.map(async (providerId) => {
        const ref = buildProviderRef(providerId, paper, paper.galaxyIdentities);
        if (mode === "REFERENCES") {
          return {
            providerId,
            records: await registry.getReferences(providerId, ref, MAX_NEIGHBORS_PER_PROVIDER)
          };
        }
        if (mode === "CITATIONS") {
          return {
            providerId,
            records: await registry.getCitations(providerId, ref, MAX_NEIGHBORS_PER_PROVIDER)
          };
        }
        return {
          providerId,
          records: await registry.getRelated(providerId, ref, MAX_NEIGHBORS_PER_PROVIDER)
        };
      })
    );

    for (let index = 0; index < results.length; index += 1) {
      const providerId = providerIds[index]!;
      const result = results[index]!;
      const slug = PROVIDER_SLUGS[providerId];
      if (result.status === "rejected") {
        const code =
          result.reason && typeof result.reason === "object" && "code" in result.reason
            ? String((result.reason as { code: unknown }).code)
            : "UPSTREAM";
        providerErrors.push({ provider: slug, code });
        continue;
      }
      for (const record of result.value.records) {
        const resolved = await resolveScholarlyRecord({ record, db });
        if (resolved.status !== "resolved") {
          providerErrors.push({ provider: slug, code: resolved.reason.toUpperCase() });
          continue;
        }
        if (resolved.created) createdPapers += 1;
        const neighborId = resolved.paper.id === paper.id ? null : resolved.paper.id;
        if (neighborId) resolvedNeighborIds.add(neighborId);
        const evidence = {
          provider: slug,
          providerRecordId: record.externalId,
          recordProvenance: record.provenance,
          ...(record.url ? { sourceUrl: record.url } : {})
        };
        let type: GalaxyRelationshipTypeValue;
        let sourcePaperId: string;
        let targetPaperId: string;
        if (mode === "REFERENCES") {
          type = "CITES";
          sourcePaperId = paper.id;
          targetPaperId = resolved.paper.id;
        } else if (mode === "CITATIONS") {
          type = "CITES";
          sourcePaperId = resolved.paper.id;
          targetPaperId = paper.id;
        } else {
          type = "RELATED";
          sourcePaperId = paper.id;
          targetPaperId = resolved.paper.id;
        }
        if (sourcePaperId === targetPaperId) continue;
        const created = await upsertPaperRelationship(db, {
          sourcePaperId,
          targetPaperId,
          type,
          score: null,
          sourceProvider: slug,
          derivationMethod:
            mode === "REFERENCES"
              ? "provider_references"
              : mode === "CITATIONS"
                ? "provider_citations"
                : "provider_related",
          evidence: { ...evidence, relation: mode.toLowerCase() }
        });
        if (created) relationships += 1;

        // Shared metadata edges use only the actual provider metadata returned.
        const sharedCount = await deriveAndStoreSharedRelationships(db, {
          focus: {
            id: paper.id,
            authors: focusAuthors,
            venue: paper.venue,
            topics: focusTopics
          },
          candidates: [
            {
              id: resolved.paper.id,
              authors: record.authors,
              venue: record.venue,
              topics: record.topics
            }
          ]
        });
        relationships += sharedCount;
      }
    }
  }

  const neighborIds = [paper.id, ...resolvedNeighborIds].slice(0, 60);
  if (neighborIds.length > 1) {
    try {
      const derived = await deriveCitationRelationshipsForPaperSet(db, neighborIds);
      relationships += derived.bibliographicCoupling + derived.coCitation;
    } catch {
      providerErrors.push({ provider: "derived", code: "DERIVATION_SKIPPED" });
    }
  }

  await context.reportProgress(100, "Galaxy expansion complete");
  return {
    paperId: paper.id,
    modes: payload.modes,
    createdPapers,
    relationships,
    semanticMethod,
    providerErrors
  };
}

export function createGalaxyHandlers(dependencies: GalaxyExpandDependencies = {}): Readonly<Record<string, TaskHandler>> {
  return {
    [GALAXY_EXPAND_TASK_TYPE]: (context) => runGalaxyExpansion(context, dependencies)
  };
}

export const GALAXY_HANDLERS: Readonly<Record<string, TaskHandler>> = createGalaxyHandlers();
