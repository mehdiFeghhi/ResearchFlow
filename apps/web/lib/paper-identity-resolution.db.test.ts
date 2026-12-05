import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { ensureLibraryResourceForWorkspacePaper } from "@paper-viewer/db/library-resources";
import {
  PaperIdentityConflictError,
  publishPaperOnce,
  resolveOrCreatePaper,
  withPaperForWorkspace,
  type WorkspaceResolutionResult
} from "./paper-publication";

/**
 * F-01/F-02 — real-PostgreSQL identity resolution.
 *
 * These tests exercise the same service every production creation path uses.
 * Set PAPER_IDENTITY_TEST_DATABASE_URL (or PAPER_PUBLICATION_TEST_DATABASE_URL)
 * to a disposable database whose name contains "test". The suite is skipped
 * otherwise; it never touches DATABASE_URL.
 */
const databaseUrl =
  process.env.PAPER_IDENTITY_TEST_DATABASE_URL ??
  process.env.PAPER_PUBLICATION_TEST_DATABASE_URL;

function assertDisposableDatabase(url: string): void {
  const databaseName = new URL(url).pathname.replace(/^\//, "");
  if (!/test/i.test(databaseName)) {
    throw new Error(
      `Refusing to run identity tests against "${databaseName}": the database name must contain "test".`
    );
  }
  if (process.env.DATABASE_URL === url) {
    throw new Error("The identity test database must not be the same as DATABASE_URL.");
  }
}

if (databaseUrl) assertDisposableDatabase(databaseUrl);

const describeDb = databaseUrl ? describe : describe.skip;
const run = `paper-identity-${Date.now()}`;
const USER_ID = `${run}-user`;
const WS_A = `${run}-ws-a`;
const WS_B = `${run}-ws-b`;

let prisma: PrismaClient;
let arxivSequence = 1;
const nextArxivId = () => `2401.${String(10000 + arxivSequence++).padStart(5, "0")}`;

async function attachWorkspace(input: {
  workspaceId: string;
  title: string;
  doi?: string;
  arxivId?: string;
  onWorkspaceDuplicate?: "skip" | "reuse";
}): Promise<WorkspaceResolutionResult<string>> {
  return withPaperForWorkspace({
    db: prisma,
    userId: USER_ID,
    workspaceId: input.workspaceId,
    identity: {
      title: input.title,
      doi: input.doi ?? null,
      arxivId: input.arxivId ?? null,
      source: "manual"
    },
    metadata: { authors: ["Identity Tester"] },
    onWorkspaceDuplicate: input.onWorkspaceDuplicate ?? "reuse",
    onResolved: async (tx, resolution) => {
      if (!resolution.associationExists) {
        await tx.workspacePaper.create({
          data: {
            workspaceId: input.workspaceId,
            paperId: resolution.paper.id,
            importedById: USER_ID
          }
        });
      }
      await ensureLibraryResourceForWorkspacePaper(tx, {
        workspaceId: input.workspaceId,
        paperId: resolution.paper.id,
        syncState: true
      });
      return resolution.paper.id;
    }
  });
}

describeDb("F-01/F-02 Paper identity resolution (PostgreSQL)", () => {
  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: databaseUrl! } } });
    await prisma.user.create({
      data: {
        id: USER_ID,
        email: `${run}@example.test`,
        name: "Identity Tester",
        passwordHash: "not-used"
      }
    });
    for (const [workspaceId, name] of [
      [WS_A, "Identity A"],
      [WS_B, "Identity B"]
    ] as const) {
      await prisma.workspace.create({
        data: { id: workspaceId, name: `${name} ${run}`, createdById: USER_ID }
      });
      await prisma.workspaceMembership.create({
        data: { workspaceId, userId: USER_ID, role: "owner" }
      });
    }
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.workspace.deleteMany({ where: { id: { in: [WS_A, WS_B] } } });
    await prisma.paper.deleteMany({ where: { title: { startsWith: run } } });
    await prisma.user.deleteMany({ where: { id: USER_ID } });
    await prisma.$disconnect();
  });

  it("creates one Paper for two concurrent imports with equivalent DOI spellings", async () => {
    const title = `${run} concurrent doi`;
    const doi = `10.5555/${run}-doi`;
    const url = `https://doi.org/${doi}`;

    const [first, second] = await Promise.all([
      resolveOrCreatePaper({
        db: prisma,
        identity: { title, doi, source: "manual" },
        metadata: { authors: ["Identity Tester"] }
      }),
      resolveOrCreatePaper({
        db: prisma,
        identity: { title, doi: url, source: "manual" },
        metadata: { authors: ["Identity Tester"] }
      })
    ]);

    expect([first.created, second.created].filter(Boolean)).toHaveLength(1);
    expect(first.paper.id).toBe(second.paper.id);
    expect(await prisma.paper.count({ where: { doi } })).toBe(1);
  });

  it("creates one Paper for two concurrent imports with equivalent arXiv spellings", async () => {
    const title = `${run} concurrent arxiv`;
    const arxivId = nextArxivId();
    const prefixed = `arXiv:${arxivId}v2`;

    const [first, second] = await Promise.all([
      resolveOrCreatePaper({
        db: prisma,
        identity: { title, arxivId, source: "arxiv", sourceId: arxivId },
        metadata: { authors: ["Identity Tester"] }
      }),
      resolveOrCreatePaper({
        db: prisma,
        identity: {
          title,
          arxivId: `https://arxiv.org/abs/${prefixed}`,
          source: "arxiv",
          sourceId: arxivId
        },
        metadata: { authors: ["Identity Tester"] }
      })
    ]);

    expect([first.created, second.created].filter(Boolean)).toHaveLength(1);
    expect(first.paper.id).toBe(second.paper.id);
    expect(await prisma.paper.count({ where: { arxivId } })).toBe(1);
  });

  it("reuses one Paper when DOI and arXiv later refer to the same article", async () => {
    const title = `${run} doi and arxiv`;
    const doi = `10.5555/${run}-both`;
    const arxivId = nextArxivId();

    const created = await resolveOrCreatePaper({
      db: prisma,
      identity: { title, doi, arxivId, source: "manual" },
      metadata: { authors: ["Identity Tester"] }
    });
    const byDoi = await resolveOrCreatePaper({
      db: prisma,
      identity: { title: "Different wording", doi: `doi:${doi.toUpperCase()}`, source: "manual" },
      metadata: { authors: ["Identity Tester"] }
    });
    const byArxiv = await resolveOrCreatePaper({
      db: prisma,
      identity: { title: "Different wording", arxivId: `${arxivId}v3`, source: "arxiv" },
      metadata: { authors: ["Identity Tester"] }
    });

    expect(created.created).toBe(true);
    expect(byDoi.paper.id).toBe(created.paper.id);
    expect(byArxiv.paper.id).toBe(created.paper.id);
    expect(await prisma.paper.count({ where: { title } })).toBe(1);
  });

  it("refuses to merge two distinct Papers whose DOI and arXiv conflict", async () => {
    const doi = `10.5555/${run}-conflict-doi`;
    const arxivId = nextArxivId();
    const doiPaper = await resolveOrCreatePaper({
      db: prisma,
      identity: { title: `${run} conflict doi`, doi, source: "manual" },
      metadata: { authors: ["Identity Tester"] }
    });
    const arxivPaper = await resolveOrCreatePaper({
      db: prisma,
      identity: {
        title: `${run} conflict arxiv`,
        arxivId,
        source: "arxiv",
        sourceId: arxivId
      },
      metadata: { authors: ["Identity Tester"] }
    });

    await expect(
      resolveOrCreatePaper({
        db: prisma,
        identity: {
          title: `${run} conflict combined`,
          doi,
          arxivId,
          source: "manual"
        },
        metadata: { authors: ["Identity Tester"] }
      })
    ).rejects.toBeInstanceOf(PaperIdentityConflictError);

    expect(doiPaper.paper.id).not.toBe(arxivPaper.paper.id);
    expect(await prisma.paper.count({ where: { id: { in: [doiPaper.paper.id, arxivPaper.paper.id] } } })).toBe(2);
  });

  it("reuses the global Paper across Workspaces with separate associations", async () => {
    const title = `${run} shared workspace paper`;
    const doi = `10.5555/${run}-shared`;

    const first = await attachWorkspace({ workspaceId: WS_A, title, doi });
    const second = await attachWorkspace({ workspaceId: WS_B, title, doi });

    expect(first.kind).toBe("resolved");
    expect(second.kind).toBe("resolved");
    if (first.kind !== "resolved" || second.kind !== "resolved") return;
    expect(first.resolution.paperCreated).toBe(true);
    expect(second.resolution.paperCreated).toBe(false);
    expect(first.resolution.paper.id).toBe(second.resolution.paper.id);

    const paperId = first.resolution.paper.id;
    expect(await prisma.paper.count({ where: { doi } })).toBe(1);
    expect(await prisma.workspacePaper.count({ where: { paperId } })).toBe(2);
  });

  it("does not duplicate an existing WorkspacePaper association", async () => {
    const title = `${run} association idempotence`;
    const doi = `10.5555/${run}-association`;

    const first = await attachWorkspace({ workspaceId: WS_A, title, doi });
    const second = await attachWorkspace({ workspaceId: WS_A, title, doi });
    expect(first.kind).toBe("resolved");
    expect(second.kind).toBe("resolved");
    if (first.kind !== "resolved" || second.kind !== "resolved") return;

    expect(second.resolution.workspaceDuplicate).toBe(true);
    expect(second.resolution.associationExists).toBe(true);
    expect(
      await prisma.workspacePaper.count({
        where: { workspaceId: WS_A, paperId: first.resolution.paper.id }
      })
    ).toBe(1);
  });

  it("keeps title-only imports Workspace-scoped instead of globally unique", async () => {
    const title = `${run} common title`;

    const first = await attachWorkspace({ workspaceId: WS_A, title });
    const second = await attachWorkspace({ workspaceId: WS_B, title });
    expect(first.kind).toBe("resolved");
    expect(second.kind).toBe("resolved");
    if (first.kind !== "resolved" || second.kind !== "resolved") return;

    // Same title, no DOI/arXiv: two distinct global Papers are legitimate.
    expect(first.resolution.paper.id).not.toBe(second.resolution.paper.id);
    expect(await prisma.paper.count({ where: { title } })).toBe(2);
  });

  it("keeps title-only duplicates Workspace-scoped within one Workspace", async () => {
    const title = `${run} workspace local title`;
    const first = await attachWorkspace({
      workspaceId: WS_A,
      title,
      onWorkspaceDuplicate: "skip"
    });

    const second = await attachWorkspace({
      workspaceId: WS_A,
      title,
      onWorkspaceDuplicate: "skip"
    });
    expect(first.kind).toBe("resolved");
    expect(second.kind).toBe("duplicate");
  });

  it("does not make malformed or empty identifiers a shared identity", async () => {
    const title = `${run} malformed identifiers`;
    const first = await resolveOrCreatePaper({
      db: prisma,
      identity: { title, doi: "not-a-doi", arxivId: "not-an-arxiv", source: "manual" },
      metadata: { authors: ["Identity Tester"] }
    });
    const second = await resolveOrCreatePaper({
      db: prisma,
      identity: { title, doi: "", arxivId: " ", source: "manual" },
      metadata: { authors: ["Identity Tester"] }
    });

    expect(first.created).toBe(true);
    expect(second.created).toBe(true);
    expect(first.paper.id).not.toBe(second.paper.id);
    expect(first.paper.doi).toBeNull();
    expect(first.paper.arxivId).toBeNull();
  });

  it("reconciles a non-cooperating writer that inserts between lookup and create", async () => {
    const title = `${run} noncooperating request`;
    const doi = `10.5555/${run}-noncooperating`;
    let winnerId: string | null = null;
    let injected = false;

    // Simulate a writer outside the advisory-lock protocol: it inserts the same
    // DOI after the service's first lookup but before its create. The service
    // must catch P2002, retry the whole transaction and reuse the winner.
    const extended = prisma.$extends({
      query: {
        paper: {
          async findFirst({ args, query }) {
            const result = await query(args);
            if (!injected && JSON.stringify(args.where ?? {}).includes(doi)) {
              injected = true;
              const winner = await prisma.paper.create({
                data: {
                  title: `${run} noncooperating winner`,
                  authors: ["Noncooperating Writer"],
                  source: "manual",
                  doi
                },
                select: { id: true }
              });
              winnerId = winner.id;
            }
            return result;
          }
        }
      }
    });

    const resolution = await resolveOrCreatePaper({
      db: extended as unknown as PrismaClient,
      identity: { title, doi, source: "manual" },
      metadata: { authors: ["Identity Tester"] }
    });

    expect(injected).toBe(true);
    expect(winnerId).not.toBeNull();
    expect(resolution.created).toBe(false);
    expect(resolution.paper.id).toBe(winnerId);
    expect(await prisma.paper.count({ where: { doi } })).toBe(1);
  });

  it("publishes a Workspace paper through publishPaperOnce and reports explicit flags", async () => {
    const title = `${run} publish flags`;
    const doi = `10.5555/${run}-publish`;
    const result = await publishPaperOnce({
      db: prisma,
      userId: USER_ID,
      workspaceId: WS_A,
      identity: { title, doi, source: "manual" },
      metadata: { authors: ["Identity Tester"] },
      publish: async (tx, resolved) => {
        await tx.workspacePaper.create({
          data: { workspaceId: WS_A, paperId: resolved.paper.id, importedById: USER_ID }
        });
        return resolved.paper.id;
      }
    });

    expect(result.kind).toBe("created");
    if (result.kind !== "created") return;
    expect(result.paperCreated).toBe(true);
    expect(result.paperId).toBe(result.value);
  });
});
