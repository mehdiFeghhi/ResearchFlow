import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@paper-viewer/db";
import type { AgentConversation, AgentRun } from "@prisma/client";
import { addWebsite } from "../../websites/service";
import { websiteTools } from "./website-tools";
import type { ToolExecutionContext } from "./types";

const describeDb = process.env.WEBSITE_TOOLS_TEST_DATABASE_URL ? describe : describe.skip;

describeDb("Agent website tools (database-backed)", () => {
  const runId = randomUUID().slice(0, 8);
  let server: Server;
  let siteUrl = "";
  let state = {
    version: 1,
    heading: "Tool Website Article",
    body: "Initial paragraph for agent website tools."
  };
  let userId = "";
  let workspaceId = "";
  let otherUserId = "";
  let otherWorkspaceId = "";
  let websiteId = "";

  beforeAll(async () => {
    server = createServer((_request, response) => {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", ETag: `"tool-v${state.version}"` });
      response.end(`<!doctype html><html lang="en"><head><title>${state.heading}</title></head><body><article><p>${state.body}</p></article></body></html>`);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (typeof address !== "object" || !address) throw new Error("no fixture address");
    siteUrl = `http://127.0.0.1:${address.port}/article`;
    const owner = await prisma.user.create({
      data: {
        email: `website-tools-${runId}@example.com`,
        name: "Website Tools Owner",
        passwordHash: "not-used-in-this-db-test",
        memberships: { create: { role: "owner", workspace: { create: { name: `Website Tools ${runId}` } } } }
      },
      include: { memberships: true }
    });
    userId = owner.id;
    workspaceId = owner.memberships[0]!.workspaceId;
    const other = await prisma.user.create({
      data: {
        email: `website-tools-other-${runId}@example.com`,
        name: "Website Tools Other",
        passwordHash: "not-used-in-this-db-test",
        memberships: { create: { role: "owner", workspace: { create: { name: `Website Tools Other ${runId}` } } } }
      },
      include: { memberships: true }
    });
    otherUserId = other.id;
    otherWorkspaceId = other.memberships[0]!.workspaceId;
    const added = await addWebsite({
      workspaceId,
      actor: { id: userId, name: "Website Tools Owner" },
      url: siteUrl
    });
    websiteId = added.websiteId;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.websiteResource.deleteMany({ where: { workspaceId: { in: [workspaceId, otherWorkspaceId].filter(Boolean) } } }).catch(() => undefined);
    await prisma.workspace.deleteMany({ where: { id: { in: [workspaceId, otherWorkspaceId].filter(Boolean) } } }).catch(() => undefined);
    await prisma.user.deleteMany({ where: { id: { in: [userId, otherUserId].filter(Boolean) } } }).catch(() => undefined);
    await prisma.$disconnect();
  });

  function context(overrides: Partial<ToolExecutionContext> = {}): ToolExecutionContext {
    return {
      run: { id: `run_${runId}` } as AgentRun,
      conversation: { id: `conv_${runId}` } as AgentConversation,
      db: prisma,
      workspaceId,
      workspaceName: `Website Tools ${runId}`,
      userId,
      userRole: "owner",
      membershipId: "membership",
      remainingToolCalls: 10,
      research: { maxEvidence: 10, maxEvidencePerSearch: 5, maxContextChunks: 2, excerptChars: 400, maxRetrievalOps: 10 },
      externalResearch: {
        maxSearchCalls: 2,
        maxFetchCalls: 2,
        maxResultsPerSearch: 5,
        maxTotalBytes: 1000,
        pageMaxBytes: 500,
        maxFetchTextChars: 500,
        searchTimeoutMs: 1000,
        fetchTimeoutMs: 1000,
        totalTimeoutMs: 1000,
        maxConcurrency: 1
      },
      signal: new AbortController().signal,
      ...overrides
    };
  }

  it("lists, reads, searches, refreshes, compares and annotates canonical website snapshots", async () => {
    const ctx = context();
    const listed = (await websiteTools["research.list_websites"]!.execute(ctx, {})) as { websites: Array<{ websiteId: string; canonicalUrl: string }> };
    expect(listed.websites.some((site) => site.websiteId === websiteId)).toBe(true);

    const read1 = (await websiteTools["research.read_website"]!.execute(ctx, { websiteId })) as {
      source: { snapshotId: string; snapshotVersion: number; contentHash: string };
      snapshot: { text: string; readable: boolean };
    };
    expect(read1.snapshot.readable).toBe(true);
    expect(read1.snapshot.text).toContain("Initial paragraph for agent website tools.");
    expect(read1.source.snapshotVersion).toBe(1);
    const v1SnapshotId = read1.source.snapshotId;

    const search = (await websiteTools["research.search_website"]!.execute(ctx, { websiteId, query: "agent website" })) as {
      totalMatches: number;
      matches: Array<{ snippet: string }>;
      source: { snapshotVersion: number };
    };
    expect(search.totalMatches).toBeGreaterThanOrEqual(1);
    expect(search.matches[0]!.snippet).toContain("BEGIN_UNTRUSTED_WEBSITE_DATA");

    const annotated = (await websiteTools["research.annotate_website"]!.execute(ctx, {
      websiteId,
      quote: "Initial paragraph",
      note: "Agent note attached to v1",
      snapshotVersion: 1
    })) as { annotationId: string; source: { snapshotId: string; snapshotVersion: number } };
    expect(annotated.source).toMatchObject({ snapshotId: v1SnapshotId, snapshotVersion: 1 });
    const annotation = await prisma.websiteAnnotation.findUniqueOrThrow({ where: { id: annotated.annotationId } });
    expect(annotation.snapshotId).toBe(v1SnapshotId);
    expect(annotation.visibility).toBe("PERSONAL");

    state = { version: 2, heading: "Tool Website Article Updated", body: "Updated paragraph captured by the agent refresh tool." };
    const refreshed = (await websiteTools["research.refresh_website_snapshot"]!.execute(ctx, { websiteId })) as {
      refreshed: boolean;
      changeStatus: string;
      currentReadableVersion: number;
      currentReadableSnapshotId: string;
    };
    expect(refreshed.refreshed).toBe(true);
    expect(refreshed.changeStatus).toBe("CONTENT_CHANGED");
    expect(refreshed.currentReadableVersion).toBe(2);
    expect(refreshed.currentReadableSnapshotId).not.toBe(v1SnapshotId);

    const readV1 = (await websiteTools["research.read_website"]!.execute(ctx, { websiteId, snapshotVersion: 1 })) as { snapshot: { text: string } };
    expect(readV1.snapshot.text).toContain("Initial paragraph");
    const readCurrent = (await websiteTools["research.read_website"]!.execute(ctx, { websiteId })) as { snapshot: { text: string; truncated: boolean } };
    expect(readCurrent.snapshot.text).toContain("Updated paragraph");

    const comparison = (await websiteTools["research.compare_website_versions"]!.execute(ctx, {
      websiteId,
      fromVersion: 1,
      toVersion: 2
    })) as {
      textComparable: boolean;
      contentSame: boolean;
      diff: { segments: Array<{ type: string; text: string }>; stats: { paragraphsAdded: number; paragraphsRemoved: number } };
    };
    expect(comparison.textComparable).toBe(true);
    expect(comparison.contentSame).toBe(false);
    expect(comparison.diff.stats.paragraphsAdded).toBeGreaterThanOrEqual(1);
    expect(comparison.diff.stats.paragraphsRemoved).toBeGreaterThanOrEqual(1);
    expect(comparison.diff.segments.every((segment) => segment.text.includes("BEGIN_UNTRUSTED_WEBSITE_DATA"))).toBe(true);
  });

  it("isolates websites by Workspace and user", async () => {
    const otherCtx = context({ workspaceId: otherWorkspaceId, userId: otherUserId });
    const listed = (await websiteTools["research.list_websites"]!.execute(otherCtx, {})) as { websites: unknown[] };
    expect(listed.websites).toHaveLength(0);
    await expect(websiteTools["research.read_website"]!.execute(otherCtx, { websiteId })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(websiteTools["research.refresh_website_snapshot"]!.execute(otherCtx, { websiteId })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await prisma.websiteAccessSession.count({ where: { workspaceId: otherWorkspaceId } })).toBe(0);
  });
});
