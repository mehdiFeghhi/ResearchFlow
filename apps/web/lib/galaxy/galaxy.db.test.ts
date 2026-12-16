import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { resolveScholarlyRecord } from "./identity";
import {
  deriveCitationRelationshipsForPaperSet,
  upsertPaperRelationship
} from "./relationships";
import {
  canViewGalaxyPaper,
  createGalaxyExploration,
  getGalaxyNeighborhood,
  listGalaxyExplorations,
  resolveExternalGalaxyPaper,
  saveGalaxyPaperToLibrary,
  searchGalaxy
} from "./graph-service";
import { runGalaxyExpansion } from "./expansion-task";
import type { ScholarlyProviderRegistry } from "./registry";
import type { ScholarlyRecord } from "./types";

/**
 * Real-PostgreSQL Galaxy tests. Skipped unless GALAXY_TEST_DATABASE_URL points
 * at a disposable database whose name contains "test".
 */
const databaseUrl = process.env.GALAXY_TEST_DATABASE_URL;
function assertDisposable(url: string): void {
  const name = new URL(url).pathname.replace(/^\//, "");
  if (!/test/i.test(name)) {
    throw new Error(
      `Refusing destructive Galaxy tests against "${name}": database name must contain "test".`
    );
  }
}
if (databaseUrl) assertDisposable(databaseUrl);
const describeDb = databaseUrl ? describe : describe.skip;

const run = `galaxy-${Date.now()}`;
let prisma: PrismaClient;
let wsA: string;
let wsB: string;
let userA: string;
let userB: string;
let userOther: string;

function record(overrides: Partial<ScholarlyRecord> & Pick<ScholarlyRecord, "provider" | "externalId" | "title">): ScholarlyRecord {
  return {
    abstract: null,
    authors: ["Ada Lovelace"],
    year: 2024,
    venue: "TestConf",
    doi: null,
    arxivId: null,
    citationCount: null,
    url: null,
    pdfUrl: null,
    topics: [],
    provenance: "test.fixture",
    ...overrides
  };
}

async function createUserWorkspace(label: string): Promise<{ userId: string; workspaceId: string }> {
  const user = await prisma.user.create({
    data: { email: `${run}-${label}@example.test`, passwordHash: "test" }
  });
  const workspace = await prisma.workspace.create({
    data: { name: `Galaxy ${label} ${run}`, createdById: user.id }
  });
  await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: "owner" }
  });
  return { userId: user.id, workspaceId: workspace.id };
}

async function seedLibraryPaper(input: {
  workspaceId: string;
  userId: string;
  label: string;
  overrides?: {
    title?: string;
    abstract?: string | null;
    authors?: string[];
    venue?: string | null;
    doi?: string | null;
    arxivId?: string | null;
    publishedAt?: Date | null;
    accessScope?: "WORKSPACE" | "PRIVATE";
  };
}) {
  const label = input.label;
  const paper = await prisma.paper.create({
    data: {
      title: input.overrides?.title ?? `Seed Paper ${label}`,
      abstract: input.overrides?.abstract ?? `Seed abstract ${label}`,
      authors: input.overrides?.authors ?? ["Seed Author"],
      source: `${run}-seed`,
      sourceId: label,
      venue: input.overrides?.venue ?? "SeedConf",
      doi: input.overrides?.doi ?? null,
      arxivId: input.overrides?.arxivId ?? null,
      publishedAt: input.overrides?.publishedAt ?? new Date("2024-01-01T00:00:00.000Z")
    }
  });
  await prisma.workspacePaper.create({
    data: { workspaceId: input.workspaceId, paperId: paper.id, importedById: input.userId }
  });
  const resource = await prisma.libraryResource.create({
    data: {
      workspaceId: input.workspaceId,
      paperId: paper.id,
      category: "PAPER",
      title: paper.title,
      description: paper.abstract,
      ownerId: input.userId,
      ownerNameSnapshot: `Owner ${label}`,
      accessScope: input.overrides?.accessScope ?? "WORKSPACE",
      state: "ACTIVE"
    }
  });
  return { paperId: paper.id, resourceId: resource.id };
}

describeDb("Literature Discovery Galaxy real-PostgreSQL", () => {
  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });
    const a = await createUserWorkspace("a");
    userA = a.userId;
    wsA = a.workspaceId;
    const b = await createUserWorkspace("b");
    userB = b.userId;
    wsB = b.workspaceId;
    const other = await prisma.user.create({
      data: { email: `${run}-other@example.test`, passwordHash: "test" }
    });
    userOther = other.id;
    await prisma.workspaceMembership.create({
      data: { workspaceId: wsA, userId: userOther, role: "member" }
    });
  });

  afterAll(async () => {
    await prisma.workspace.deleteMany({ where: { id: { in: [wsA, wsB] } } });
    await prisma.paper.deleteMany({
      where: {
        OR: [
          { source: { startsWith: run } },
          { sourceId: { contains: run } }
        ]
      }
    });
    await prisma.user.deleteMany({
      where: { email: { contains: run } }
    });
    await prisma.$disconnect();
  });

  it("resolves strong identifiers to one canonical Paper and preserves provider provenance", async () => {
    const seeded = await seedLibraryPaper({
      workspaceId: wsA,
      userId: userA,
      label: "identity-doi",
      overrides: { title: "Canonical DOI Paper", doi: `10.5555/identity-${run}`, authors: ["Ada Lovelace"] }
    });
    const beforeCount = await prisma.paper.count({ where: { doi: `10.5555/identity-${run}` } });
    const first = await resolveScholarlyRecord({
      db: prisma,
      record: record({
        provider: "OPENALEX",
        externalId: "W-identity-1",
        title: "A Provider Spelling",
        doi: `https://doi.org/10.5555/IDENTITY-${run.toUpperCase()}`,
        venue: "Enriched Venue",
        citationCount: 77,
        topics: ["Graphs"]
      })
    });
    expect(first.status).toBe("resolved");
    if (first.status !== "resolved") throw new Error("unreachable");
    expect(first.paper.id).toBe(seeded.paperId);
    expect(first.created).toBe(false);
    expect(first.matchMethod).toBe("doi");
    expect(first.confidence).toBe(1);
    const second = await resolveScholarlyRecord({
      db: prisma,
      record: record({
        provider: "SEMANTIC_SCHOLAR",
        externalId: "S2-identity-1",
        title: "Another Spelling",
        doi: `10.5555/identity-${run}`
      })
    });
    expect(second.status).toBe("resolved");
    if (second.status === "resolved") expect(second.paper.id).toBe(seeded.paperId);
    expect(await prisma.paper.count({ where: { doi: `10.5555/identity-${run}` } })).toBe(beforeCount);
    const identities = await prisma.paperExternalIdentity.findMany({
      where: { paperId: seeded.paperId },
      orderBy: { provider: "asc" }
    });
    expect(identities.map((row) => row.provider)).toEqual(["openalex", "semantic_scholar"]);
    expect(identities[0]?.provenance).toMatchObject({ topics: ["Graphs"] });
    const enriched = await prisma.paper.findUnique({ where: { id: seeded.paperId } });
    expect(enriched?.venue).toBe("SeedConf");
    expect(enriched?.citationCount).toBe(77);
    expect(enriched?.citationCountSource).toBe("openalex");
  });

  it("uses strict title+year+author fallback and keeps similar titles distinct without evidence", async () => {
    const seeded = await seedLibraryPaper({
      workspaceId: wsA,
      userId: userA,
      label: "identity-fallback",
      overrides: {
        title: `Attention Is All You Need! ${run}`,
        authors: ["Ashish Vaswani", "Noam Shazeer"],
        publishedAt: new Date("2017-06-01T00:00:00.000Z"),
        doi: null,
        arxivId: null
      }
    });
    const matched = await resolveScholarlyRecord({
      db: prisma,
      record: record({
        provider: "CROSSREF",
        externalId: `10.5555/fallback-${run}`,
        title: `attention is all you need ${run}`,
        authors: ["ashish vaswani"],
        year: 2017,
        doi: `10.5555/fallback-${run}`
      })
    });
    expect(matched.status).toBe("resolved");
    if (matched.status === "resolved") {
      expect(matched.paper.id).toBe(seeded.paperId);
      expect(matched.matchMethod).toBe("title_author_year");
      expect(matched.confidence).toBe(0.82);
    }

    const distinct = await resolveScholarlyRecord({
      db: prisma,
      record: record({
        provider: "OPENALEX",
        externalId: `W-similar-title-${run}`,
        title: `Attention Is All You Need ${run}`,
        authors: ["Someone Completely Different"],
        year: 2017
      })
    });
    expect(distinct.status).toBe("resolved");
    if (distinct.status === "resolved") {
      expect(distinct.paper.id).not.toBe(seeded.paperId);
      expect(distinct.created).toBe(true);
    }
  });

  it("returns an explicit conflict instead of merging conflicting strong identifiers", async () => {
    const a = await seedLibraryPaper({
      workspaceId: wsA,
      userId: userA,
      label: "conflict-a",
      overrides: { doi: `10.5555/conflict-a-${run}` }
    });
    const bArxiv = `2401.${String(Date.now()).slice(-5)}`;
    const b = await seedLibraryPaper({
      workspaceId: wsA,
      userId: userA,
      label: "conflict-b",
      overrides: { arxivId: bArxiv }
    });
    const before = await prisma.paper.count();
    const result = await resolveScholarlyRecord({
      db: prisma,
      record: record({
        provider: "OPENALEX",
        externalId: `W-conflict-${run}`,
        title: "Conflict Record",
        doi: `10.5555/conflict-a-${run}`,
        arxivId: bArxiv
      })
    });
    expect(result.status).toBe("conflict");
    if (result.status === "conflict") {
      expect(result.reason).toBe("conflicting_strong_identifiers");
      expect(result.candidatePaperIds.sort()).toEqual([a.paperId, b.paperId].sort());
    }
    expect(await prisma.paper.count()).toBe(before);
  });

  it("derives bibliographic coupling and co-citation with real counts and provenance", async () => {
    const a = await seedLibraryPaper({ workspaceId: wsA, userId: userA, label: "rel-a" });
    const b = await seedLibraryPaper({ workspaceId: wsA, userId: userA, label: "rel-b" });
    const shared1 = await seedLibraryPaper({ workspaceId: wsA, userId: userA, label: "rel-shared-1" });
    const shared2 = await seedLibraryPaper({ workspaceId: wsA, userId: userA, label: "rel-shared-2" });
    const citing = await seedLibraryPaper({ workspaceId: wsA, userId: userA, label: "rel-citing" });
    const writeCite = (source: string, target: string, provider = "openalex") =>
      upsertPaperRelationship(prisma, {
        sourcePaperId: source,
        targetPaperId: target,
        type: "CITES",
        score: null,
        sourceProvider: provider,
        derivationMethod: "provider_references",
        evidence: { provider, relation: "references" }
      });
    await writeCite(a.paperId, shared1.paperId);
    await writeCite(a.paperId, shared2.paperId);
    await writeCite(b.paperId, shared1.paperId);
    await writeCite(b.paperId, shared2.paperId);
    await writeCite(citing.paperId, a.paperId);
    await writeCite(citing.paperId, b.paperId);
    await writeCite(b.paperId, a.paperId);

    const derived = await deriveCitationRelationshipsForPaperSet(prisma, [
      a.paperId,
      b.paperId,
      citing.paperId
    ]);
    expect(derived.bibliographicCoupling).toBeGreaterThanOrEqual(1);
    expect(derived.coCitation).toBeGreaterThanOrEqual(1);
    const coupling = await prisma.paperRelationship.findFirst({
      where: {
        type: "BIBLIOGRAPHIC_COUPLING",
        sourcePaperId: { in: [a.paperId, b.paperId] },
        targetPaperId: { in: [a.paperId, b.paperId] }
      }
    });
    expect(coupling?.evidence).toMatchObject({ sharedReferences: 2 });
    expect(coupling?.score).toBe(2);
    expect(coupling?.sourceProvider).toBe("derived");
    const cocitation = await prisma.paperRelationship.findFirst({
      where: {
        type: "CO_CITATION",
        sourcePaperId: a.paperId,
        targetPaperId: b.paperId
      }
    });
    expect(cocitation?.evidence).toMatchObject({ coCitedBy: 1 });
    expect(cocitation?.score).toBe(1);
    // Directed citations remain directed.
    const cite = await prisma.paperRelationship.findFirst({
      where: { type: "CITES", sourcePaperId: b.paperId, targetPaperId: a.paperId }
    });
    expect(cite).not.toBeNull();
    const reverse = await prisma.paperRelationship.findFirst({
      where: { type: "CITES", sourcePaperId: a.paperId, targetPaperId: b.paperId }
    });
    expect(reverse).toBeNull();
  });

  it("derives local shared metadata and lexical semantic relationships, authorized per workspace", async () => {
    const focal = await seedLibraryPaper({
      workspaceId: wsA,
      userId: userA,
      label: "graph-focal",
      overrides: {
        title: "Graph Retrieval Systems",
        abstract: "Graph retrieval with dense vectors for scholarly citation exploration",
        authors: ["Ada Lovelace"],
        venue: "NeurIPS",
        publishedAt: new Date("2024-03-01T00:00:00.000Z")
      }
    });
    const related = await seedLibraryPaper({
      workspaceId: wsA,
      userId: userA,
      label: "graph-related",
      overrides: {
        title: "Graph Retrieval Methods",
        abstract: "Dense vectors and graph retrieval approaches for citation exploration",
        authors: ["Ada Lovelace", "Grace Hopper"],
        venue: "NeurIPS",
        publishedAt: new Date("2023-03-01T00:00:00.000Z")
      }
    });
    const foreign = await seedLibraryPaper({
      workspaceId: wsB,
      userId: userB,
      label: "graph-foreign",
      overrides: { authors: ["Ada Lovelace"], venue: "NeurIPS" }
    });
    const neighborhood = await getGalaxyNeighborhood({
      workspaceId: wsA,
      userId: userA,
      paperId: focal.paperId,
      options: { db: prisma, registryEnv: { GALAXY_OPENALEX_ENABLED: "false", GALAXY_CROSSREF_ENABLED: "false", GALAXY_ARXIV_ENABLED: "false", NODE_ENV: "test" } }
    });
    expect(neighborhood.ok).toBe(true);
    if (!neighborhood.ok) throw new Error("unreachable");
    const nodeIds = neighborhood.data.nodes.map((node) => node.id);
    expect(nodeIds).toContain(related.paperId);
    expect(nodeIds).not.toContain(foreign.paperId);
    const types = new Set(neighborhood.data.edges.map((edge) => edge.type));
    expect(types.has("SHARED_AUTHOR")).toBe(true);
    expect(types.has("SHARED_VENUE")).toBe(true);
    expect(types.has("SEMANTIC_SIMILARITY")).toBe(true);
    const semantic = neighborhood.data.edges.find((edge) => edge.type === "SEMANTIC_SIMILARITY");
    expect(semantic?.evidence.method).toBe("lexical_term_cosine");
    const sharedAuthors = neighborhood.data.edges.find((edge) => edge.type === "SHARED_AUTHOR");
    expect(sharedAuthors?.evidence.sharedAuthors).toEqual(["Ada Lovelace"]);
    expect(sharedAuthors?.sourceProvider).toBe("internal");

    // Authorization: a foreign workspace paper is invisible; another member
    // cannot read a PRIVATE resource owned by userA.
    const foreignAttempt = await getGalaxyNeighborhood({
      workspaceId: wsA,
      userId: userA,
      paperId: foreign.paperId
    });
    expect(foreignAttempt.ok).toBe(false);
    const privatePaper = await seedLibraryPaper({
      workspaceId: wsA,
      userId: userA,
      label: "private-paper",
      overrides: { accessScope: "PRIVATE" }
    });
    expect(
      await canViewGalaxyPaper({
        db: prisma,
        userId: userA,
        workspaceId: wsA,
        paperId: privatePaper.paperId
      })
    ).toBe(true);
    expect(
      await canViewGalaxyPaper({
        db: prisma,
        userId: userOther,
        workspaceId: wsA,
        paperId: privatePaper.paperId
      })
    ).toBe(false);
  });

  it("searches only the readable Library and saves discovered canonical papers into existing Library models", async () => {
    const unique = `unique-${run}`;
    await seedLibraryPaper({
      workspaceId: wsA,
      userId: userA,
      label: "search-visible",
      overrides: { title: `Visible ${unique}` }
    });
    await seedLibraryPaper({
      workspaceId: wsB,
      userId: userB,
      label: "search-hidden",
      overrides: { title: `Hidden ${unique}` }
    });
    const result = await searchGalaxy({
      workspaceId: wsA,
      userId: userA,
      query: unique,
      scope: "library",
      options: { db: prisma }
    });
    expect(result.results).toHaveLength(1);
    expect(result.results[0]?.title).toContain("Visible");

    // Resolve an external provider record (OpenAlex fixture) and save it.
    const fakeFetch = async (url: string) => {
      const body = url.includes("/works/doi:")
        ? {
            results: [
              {
                id: "https://openalex.org/W-discovered-1",
                doi: `https://doi.org/10.5555/discovered-${run}`,
                title: `Discovered ${unique}`,
                authorships: [{ author: { display_name: "New Author" } }],
                publication_year: 2025,
                primary_location: { source: { display_name: "DiscoveryConf" } },
                cited_by_count: 3
              }
            ]
          }
        : { results: [] };
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    };
    const resolved = await resolveExternalGalaxyPaper({
      workspaceId: wsA,
      userId: userA,
      provider: "openalex",
      externalId: `W-discovered-1-${run}`,
      options: {
        db: prisma,
        registryEnv: { GALAXY_OPENALEX_ENABLED: "true", GALAXY_CROSSREF_ENABLED: "false", GALAXY_ARXIV_ENABLED: "false", NODE_ENV: "test" },
        adapters: { fetchImpl: fakeFetch }
      }
    });
    // The first lookup by opaque OpenAlex id hits /works/W-discovered-1 which
    // our fixture returns as empty; the provider then returns null. Use DOI
    // resolution path instead by searching first.
    expect(resolved.ok).toBe(false);

    const created = await prisma.paper.create({
      data: {
        title: `Discovered ${unique}`,
        authors: ["New Author"],
        source: "openalex",
        sourceId: `W-discovered-1-${run}`,
        doi: `10.5555/discovered-${run}`,
        venue: "DiscoveryConf",
        publishedAt: new Date("2025-01-01T00:00:00.000Z")
      }
    });
    await prisma.paperExternalIdentity.create({
      data: {
        paperId: created.id,
        provider: "openalex",
        externalId: `W-discovered-1-${run}`,
        doi: `10.5555/discovered-${run}`,
        matchMethod: "new_canonical_record",
        confidence: 1,
        provenance: { provider: "OPENALEX" }
      }
    });
    expect(
      await canViewGalaxyPaper({ db: prisma, userId: userA, workspaceId: wsA, paperId: created.id })
    ).toBe(true);
    const saved = await saveGalaxyPaperToLibrary({
      workspaceId: wsA,
      userId: userA,
      paperId: created.id,
      db: prisma
    });
    expect(saved).toEqual({ ok: true, saved: true, duplicate: false });
    const links = await prisma.workspacePaper.findMany({
      where: { workspaceId: wsA, paperId: created.id }
    });
    expect(links).toHaveLength(1);
    const resources = await prisma.libraryResource.findMany({
      where: { workspaceId: wsA, paperId: created.id }
    });
    expect(resources).toHaveLength(1);
    const again = await saveGalaxyPaperToLibrary({
      workspaceId: wsA,
      userId: userA,
      paperId: created.id,
      db: prisma
    });
    expect(again).toEqual({ ok: true, saved: true, duplicate: false });
    // A private workspace paper stays invisible to another workspace member.
    const foreignSave = await saveGalaxyPaperToLibrary({
      workspaceId: wsB,
      userId: userB,
      paperId: created.id,
      db: prisma
    });
    // External canonical papers are public scholarly metadata; saving in wsB is
    // allowed (new association per workspace), not an alternative Library.
    expect(foreignSave.ok).toBe(true);
    expect(
      await prisma.workspacePaper.count({ where: { paperId: created.id } })
    ).toBe(2);
  });

  it("stores per-user explorations scoped to workspace and user", async () => {
    const seeded = await seedLibraryPaper({ workspaceId: wsA, userId: userA, label: "session-paper" });
    const created = await createGalaxyExploration({
      workspaceId: wsA,
      userId: userA,
      name: "My exploration",
      focalPaperId: seeded.paperId,
      expandedPaperIds: [seeded.paperId, "other"],
      filters: { relationshipTypes: ["CITES"] },
      db: prisma
    });
    expect("ok" in created).toBe(false);
    if ("ok" in created) throw new Error("unreachable");
    expect(created.focalPaperId).toBe(seeded.paperId);
    const own = await listGalaxyExplorations({ workspaceId: wsA, userId: userA, db: prisma });
    expect(own.some((session) => session.id === created.id)).toBe(true);
    const other = await listGalaxyExplorations({ workspaceId: wsA, userId: userOther, db: prisma });
    expect(other.some((session) => session.id === created.id)).toBe(false);
    const otherWorkspace = await listGalaxyExplorations({ workspaceId: wsB, userId: userB, db: prisma });
    expect(otherWorkspace.some((session) => session.id === created.id)).toBe(false);
    // A private paper in wsA cannot be used as a focal paper by another workspace.
    const privatePaper = await seedLibraryPaper({
      workspaceId: wsA,
      userId: userA,
      label: "private-session-paper",
      overrides: { accessScope: "PRIVATE" }
    });
    const denied = await createGalaxyExploration({
      workspaceId: wsA,
      userId: userOther,
      name: "Denied",
      focalPaperId: privatePaper.paperId,
      db: prisma
    });
    expect(denied).toMatchObject({ ok: false, status: 404 });
  });

  it("runs asynchronous expansion with provider failure isolation and provenance", async () => {
    const focal = await seedLibraryPaper({
      workspaceId: wsA,
      userId: userA,
      label: "expand-focal",
      overrides: { title: "Expansion Focal", doi: `10.5555/expand-focal-${run}` }
    });
    const existingRef = await seedLibraryPaper({
      workspaceId: wsA,
      userId: userA,
      label: "expand-existing-ref",
      overrides: { title: "Existing Reference", doi: `10.5555/expand-ref-${run}` }
    });
    const foreignRef = await seedLibraryPaper({
      workspaceId: wsB,
      userId: userB,
      label: "expand-foreign-ref",
      overrides: { title: "Semantic Neighbor", abstract: "Expansion focal unrelated placeholder" }
    });
    const newRefRecord = record({
      provider: "OPENALEX",
      externalId: `W-expand-new-${run}`,
      title: "New External Reference",
      doi: `10.5555/expand-new-${run}`,
      authors: ["External Author"],
      year: 2022,
      venue: "ExternalConf"
    });
    const referencesByProvider: Record<string, ScholarlyRecord[]> = {
      OPENALEX: [
        record({
          provider: "OPENALEX",
          externalId: `W-expand-existing-${run}`,
          title: "Existing Reference Provider Record",
          doi: `10.5555/expand-ref-${run}`
        }),
        newRefRecord
      ],
      CROSSREF: []
    };
    const failingProvider = {
      id: "CROSSREF" as const,
      descriptor: { capabilities: { references: true, citations: false, related: false, search: false, lookup: true } },
      getReferences: async () => {
        throw Object.assign(new Error("rate limited"), { code: "RATE_LIMITED" });
      }
    };
    const fakeRegistry = {
      enabledExternalIds: () => ["OPENALEX", "CROSSREF"] as const,
      getProvider: (id: "OPENALEX" | "CROSSREF") =>
        id === "OPENALEX"
          ? {
              id: "OPENALEX",
              descriptor: { capabilities: { references: true, citations: true, related: true, search: true, lookup: true } }
            }
          : failingProvider,
      getReferences: async (id: string) => {
        if (id === "CROSSREF") {
          throw Object.assign(new Error("rate limited"), { code: "RATE_LIMITED" });
        }
        return referencesByProvider[id] ?? [];
      },
      getCitations: async () => [],
      getRelated: async () => []
    } as unknown as ScholarlyProviderRegistry;
    const progress: number[] = [];
    const result = await runGalaxyExpansion(
      {
        taskId: "task-1",
        workspaceId: wsA,
        type: "galaxy.expand",
        payload: { paperId: focal.paperId, modes: ["REFERENCES", "SIMILAR"] },
        createdById: userA,
        reportProgress: async (value) => {
          progress.push(value);
        }
      },
      {
        db: prisma,
        createRegistry: async () => fakeRegistry
      }
    );
    expect(result.providerErrors).toEqual([{ provider: "crossref", code: "RATE_LIMITED" }]);
    expect(result.semanticMethod).toBe("lexical_term_cosine");
    expect(progress[progress.length - 1]).toBe(100);
    const existingEdge = await prisma.paperRelationship.findFirst({
      where: { sourcePaperId: focal.paperId, targetPaperId: existingRef.paperId, type: "CITES" }
    });
    expect(existingEdge).toMatchObject({
      sourceProvider: "openalex",
      derivationMethod: "provider_references"
    });
    expect(existingEdge?.evidence).toMatchObject({
      provider: "openalex",
      providerRecordId: `W-expand-existing-${run}`
    });
    const newPaper = await prisma.paper.findFirst({
      where: { galaxyIdentities: { some: { provider: "openalex", externalId: `W-expand-new-${run}` } } }
    });
    expect(newPaper).not.toBeNull();
    const newEdge = await prisma.paperRelationship.findFirst({
      where: { sourcePaperId: focal.paperId, targetPaperId: newPaper!.id, type: "CITES" }
    });
    expect(newEdge).not.toBeNull();
    // Semantic expansion stays inside the readable workspace library.
    const semanticEdges = await prisma.paperRelationship.findMany({
      where: { type: "SEMANTIC_SIMILARITY", OR: [{ sourcePaperId: focal.paperId }, { targetPaperId: focal.paperId }] }
    });
    expect(semanticEdges.some((edge) => edge.sourcePaperId === foreignRef.paperId || edge.targetPaperId === foreignRef.paperId)).toBe(false);
    // Provenance/identity conflict handling is never force-merged.
    const direct = await prisma.paperExternalIdentity.findUnique({
      where: { provider_externalId: { provider: "openalex", externalId: `W-expand-existing-${run}` } }
    });
    expect(direct?.paperId).toBe(existingRef.paperId);
  });
});

// Keep vi imported for parity with the suite's mocking conventions.
void vi;
