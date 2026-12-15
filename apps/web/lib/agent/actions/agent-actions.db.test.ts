import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@paper-viewer/db";
import type { BlockKind } from "@prisma/client";
import { readAgentConfig } from "../config";
import { deriveSandboxToken } from "../security";
import { authenticateSandboxRequest, executeToolCall } from "../tool-gateway";
import { getAgentTool } from "../tools/registry";
import type { ToolExecutionContext } from "../tools/types";
import { cancelRun, createConversation, createMessageAndRun, getOrCreateAgent } from "../service";
import { decideApproval } from "./approvals";

/**
 * M9-D canonical action + approval integration. Requires a disposable database:
 *
 *   createdb m9d_test
 *   DATABASE_URL=… pnpm --filter @paper-viewer/db exec prisma migrate deploy --schema prisma/schema.prisma
 *   DATABASE_URL=… M9D_TEST_DATABASE_URL=… pnpm --filter @paper-viewer/web exec vitest run lib/agent/actions/agent-actions.db.test.ts
 */
const databaseUrl = process.env.M9D_TEST_DATABASE_URL;
const describeDb = databaseUrl ? describe : describe.skip;

if (databaseUrl) {
  const name = new URL(databaseUrl).pathname.replace(/^\//, "");
  if (!/test|m9d/i.test(name)) {
    throw new Error(`Refusing to run M9-D DB tests against "${name}".`);
  }
}

const config = readAgentConfig({
  AGENT_ENABLED: "true",
  AGENT_INTERNAL_SECRET: "m9d-test-secret-".padEnd(48, "x"),
  AGENT_SANDBOX_DRIVER: "external",
  AGENT_HERMES_BASE_URL: "http://127.0.0.1:9",
  AGENT_EGRESS_ALLOWLIST: "127.0.0.1",
  AGENT_MAX_TOOL_CALLS: "64",
  AGENT_APPROVAL_TTL_MS: "900000"
});

const run = `m9d-${Date.now()}`;
let sequence = 0;

type Seeded = {
  userId: string;
  email: string;
  workspaceId: string;
  agentId: string;
  conversationId: string;
  runId: string;
  sandboxToken: string;
  membershipId: string;
};

async function seedWorkspace(role: "owner" | "admin" | "member" = "owner"): Promise<Seeded> {
  sequence += 1;
  const email = `${run}-user-${sequence}@example.com`;
  const user = await prisma.user.create({
    data: { email, passwordHash: "test", name: `User ${sequence}` }
  });
  const workspace = await prisma.workspace.create({
    data: { name: `${run} workspace ${sequence}`, createdById: user.id }
  });
  const membership = await prisma.workspaceMembership.create({
    data: { workspaceId: workspace.id, userId: user.id, role }
  });
  const agent = await getOrCreateAgent(prisma, user.id);
  const sandbox = await prisma.agentSandbox.create({
    data: {
      agentId: agent.id,
      userId: user.id,
      driver: "EXTERNAL",
      status: "READY",
      endpoint: "http://127.0.0.1:9",
      runtimeVersion: "1.0.0"
    }
  });
  const conversation = await createConversation({
    userId: user.id,
    workspaceId: workspace.id,
    title: `${run} conversation`
  });
  const created = await createMessageAndRun({
    conversationId: conversation.id,
    userId: user.id,
    workspaceId: workspace.id,
    content: "Run the authorized action test"
  });
  await prisma.agentRun.update({
    where: { id: created.run.id },
    data: { status: "RUNNING", startedAt: new Date(Date.now() - 120_000) }
  });
  return {
    userId: user.id,
    email,
    workspaceId: workspace.id,
    agentId: agent.id,
    conversationId: conversation.id,
    runId: created.run.id,
    sandboxToken: deriveSandboxToken(sandbox.id, config.internalSecret),
    membershipId: membership.id
  };
}

async function seedPaperWithEvidence(workspaceId: string, userId: string): Promise<{
  paperId: string;
  chunkId: string;
  documentId: string;
  versionId: string;
  chunkSetId: string;
}> {
  const paper = await prisma.paper.create({
    data: {
      title: `${run} citation evidence paper`,
      authors: ["Ada Lovelace"],
      abstract: "Citation graph evidence",
      source: "manual"
    }
  });
  await prisma.workspacePaper.create({
    data: { workspaceId, paperId: paper.id, state: "visible" }
  });
  await prisma.libraryResource.create({
    data: {
      workspaceId,
      paperId: paper.id,
      category: "PAPER",
      title: paper.title,
      ownerId: userId,
      ownerNameSnapshot: "Owner",
      accessScope: "WORKSPACE",
      state: "ACTIVE"
    }
  });
  const paperFile = await prisma.paperFile.create({
    data: {
      paperId: paper.id,
      ownerWorkspaceId: workspaceId,
      objectKey: `${workspaceId}/${paper.id}/${run}.pdf`,
      fileName: "paper.pdf",
      contentType: "application/pdf",
      byteLength: 100,
      sha256: `sha-${paper.id}`,
      pageCount: 1
    }
  });
  const document = await prisma.document.create({
    data: { workspaceId, paperId: paper.id }
  });
  const version = await prisma.documentVersion.create({
    data: {
      workspaceId,
      documentId: document.id,
      paperId: paper.id,
      version: 1,
      paperFileId: paperFile.id,
      sha256: paperFile.sha256,
      pageCount: 1,
      status: "READY",
      extractor: "test@1"
    }
  });
  const extractionRun = await prisma.extractionRun.create({
    data: {
      workspaceId,
      documentVersionId: version.id,
      kind: "extract",
      status: "QUEUED",
      engine: "test",
      engineVersion: "1",
      configHash: "hash"
    }
  });
  await prisma.extractionRun.update({
    where: { workspaceId_id: { workspaceId, id: extractionRun.id } },
    data: { status: "RUNNING", startedAt: new Date() }
  });
  const page = await prisma.extractedPage.create({
    data: {
      workspaceId,
      extractionRunId: extractionRun.id,
      pageNumber: 1,
      widthPt: 600,
      heightPt: 800,
      rotation: 0,
      text: "Citation graphs connect papers through references.",
      textSha256: `sha-${paper.id}`
    }
  });
  await prisma.extractionRun.update({
    where: { workspaceId_id: { workspaceId, id: extractionRun.id } },
    data: { status: "SUCCEEDED", finishedAt: new Date() }
  });
  const chunkSet = await prisma.chunkSet.create({
    data: {
      workspaceId,
      documentVersionId: version.id,
      extractionRunId: extractionRun.id,
      chunkerVersion: "m9d",
      configHash: "hash"
    }
  });
  const chunk = await prisma.documentChunk.create({
    data: {
      workspaceId,
      chunkSetId: chunkSet.id,
      documentVersionId: version.id,
      extractionRunId: extractionRun.id,
      pageId: page.id,
      ord: 0,
      text: "Citation graphs connect papers through references.",
      blockKind: "PARAGRAPH" as BlockKind,
      pageNumber: 1,
      endPage: 1,
      sectionPath: "1 Introduction",
      charStart: 0,
      charEnd: 50,
      tokenCount: 6,
      chunkKey: `${paper.id}-0`
    }
  });
  await prisma.chunkSet.update({
    where: { workspaceId_id: { workspaceId, id: chunkSet.id } },
    data: { status: "READY", finishedAt: new Date() }
  });
  await prisma.documentVersion.update({
    where: { workspaceId_id: { workspaceId, id: version.id } },
    data: { activeExtractionRunId: extractionRun.id, activeChunkSetId: chunkSet.id }
  });
  await prisma.document.update({
    where: { workspaceId_id: { workspaceId, id: document.id } },
    data: { currentVersionId: version.id }
  });
  return {
    paperId: paper.id,
    chunkId: chunk.id,
    documentId: document.id,
    versionId: version.id,
    chunkSetId: chunkSet.id
  };
}

async function seedEvidence(input: {
  seeded: Seeded;
  paperId: string;
  chunkId: string;
  documentId: string;
  versionId: string;
  chunkSetId: string;
  ordinal: number;
}) {
  return prisma.agentEvidence.create({
    data: {
      runId: input.seeded.runId,
      ordinal: input.ordinal,
      paperId: input.paperId,
      documentId: input.documentId,
      documentVersionId: input.versionId,
      chunkSetId: input.chunkSetId,
      chunkId: input.chunkId,
      pageNumber: 1,
      endPage: 1,
      sectionPath: "1 Introduction",
      charStart: 0,
      charEnd: 50,
      excerpt: "Citation graphs connect papers through references.",
      retrievalMethod: "lexical"
    }
  });
}

function context(seeded: Seeded, overrides: Partial<ToolExecutionContext> = {}): ToolExecutionContext {
  return {
    run: {
      id: seeded.runId,
      conversationId: seeded.conversationId,
      agentId: seeded.agentId,
      workspaceId: seeded.workspaceId,
      runAsUserId: seeded.userId,
      status: "RUNNING",
      startedAt: new Date(Date.now() - 120_000),
      createdAt: new Date(Date.now() - 120_000),
      finishedAt: null
    } as never,
    conversation: {
      id: seeded.conversationId,
      agentId: seeded.agentId,
      userId: seeded.userId,
      workspaceId: seeded.workspaceId,
      hermesSessionId: `${run}-session-${seeded.runId}`,
      projectId: null,
      taskId: null,
      paperId: null,
      topicId: null,
      status: "ACTIVE"
    } as never,
    db: prisma,
    workspaceId: seeded.workspaceId,
    workspaceName: `${run} workspace`,
    userId: seeded.userId,
    userRole: "owner",
    membershipId: seeded.membershipId,
    remainingToolCalls: 64,
    research: {
      maxEvidence: 40,
      maxEvidencePerSearch: 6,
      maxContextChunks: 2,
      excerptChars: 1200,
      maxRetrievalOps: 8
    },
    externalResearch: {
      maxSearchCalls: 6,
      maxFetchCalls: 4,
      maxResultsPerSearch: 6,
      maxTotalBytes: 262_144,
      pageMaxBytes: 262_144,
      maxFetchTextChars: 12_000,
      searchTimeoutMs: 15_000,
      fetchTimeoutMs: 20_000,
      totalTimeoutMs: 60_000,
      maxConcurrency: 2
    },
    signal: new AbortController().signal,
    ...overrides
  };
}

async function callTool(
  contextValue: ToolExecutionContext,
  name: string,
  args: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const tool = getAgentTool(name);
  if (!tool) throw new Error(`Unknown tool ${name}`);
  const parsed = tool.inputSchema.safeParse(args);
  if (!parsed.success) throw new Error(`Invalid args for ${name}: ${parsed.error.message}`);
  return (await tool.execute(contextValue, parsed.data)) as Record<string, unknown>;
}

async function gateway(
  seeded: Seeded,
  toolName: string,
  args: Record<string, unknown>
) {
  const conversation = await prisma.agentConversation.findUniqueOrThrow({
    where: { id: seeded.conversationId }
  });
  const identity = await authenticateSandboxRequest({
    token: seeded.sandboxToken,
    db: prisma,
    config
  });
  return executeToolCall({
    db: prisma,
    config,
    identity,
    sessionId: conversation.hermesSessionId,
    toolName,
    args
  });
}

describeDb("M9-D authorized actions and approvals", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("creates a canonical note, persists an artifact, and replays without duplication", async () => {
    const seeded = await seedWorkspace();
    const ctx = context(seeded);
    const first = await callTool(ctx, "research.create_note", {
      title: `${run} note`,
      body: "A first draft note."
    });
    expect(first.executed).toBe(true);
    expect(first.replayed).toBe(false);
    const noteId = first.noteId as string;
    const report = await prisma.readingReport.findUniqueOrThrow({ where: { id: noteId } });
    expect(report.workspaceId).toBe(seeded.workspaceId);
    expect(report.status).toBe("DRAFT");
    expect(report.authorId).toBe(seeded.userId);

    const replay = await callTool(ctx, "research.create_note", {
      title: `${run} note`,
      body: "A first draft note."
    });
    expect(replay.replayed).toBe(true);
    expect(replay.noteId).toBe(noteId);
    expect(await prisma.readingReport.count({ where: { title: `${run} note` } })).toBe(1);
  });

  it("requires validated evidence for an EVIDENCE finding and stores citations", async () => {
    const seeded = await seedWorkspace();
    const evidence = await seedPaperWithEvidence(seeded.workspaceId, seeded.userId);
    await seedEvidence({ seeded, ...evidence, ordinal: 1 });
    const ctx = context(seeded);

    await expect(
      callTool(ctx, "research.create_finding", {
        statement: "Citation graphs connect papers.",
        claimKind: "EVIDENCE"
      })
    ).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });

    const created = await callTool(ctx, "research.create_finding", {
      statement: "Citation graphs connect papers.",
      claimKind: "EVIDENCE",
      paperId: evidence.paperId,
      evidenceIds: ["E1"]
    });
    const findingId = created.findingId as string;
    const finding = await prisma.researchFinding.findUniqueOrThrow({ where: { id: findingId } });
    expect(finding.provenance).toBe("AI_ASSISTED");
    expect(finding.claimKind).toBe("EVIDENCE");
    expect(finding.status).toBe("DRAFT");
    const citations = finding.citations as Array<{ chunkId: string; handle: string }>;
    expect(citations).toHaveLength(1);
    expect(citations[0]!.chunkId).toBe(evidence.chunkId);
    expect(citations[0]!.handle).toBe("E1");
    const ledger = await prisma.agentEvidence.findUniqueOrThrow({
      where: { runId_ordinal: { runId: seeded.runId, ordinal: 1 } }
    });
    expect(ledger.cited).toBe(true);
  });

  it("rejects an invented evidence handle and a foreign-workspace paper", async () => {
    const seeded = await seedWorkspace();
    const foreign = await seedWorkspace();
    const foreignPaper = await seedPaperWithEvidence(foreign.workspaceId, foreign.userId);
    const ctx = context(seeded);
    await expect(
      callTool(ctx, "research.create_finding", {
        statement: "Unsupported claim",
        claimKind: "EVIDENCE",
        evidenceIds: ["E9"]
      })
    ).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
    await expect(
      callTool(ctx, "research.create_note", {
        title: "Foreign note",
        paperId: foreignPaper.paperId
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("only edits Agent-created drafts, never human drafts", async () => {
    const seeded = await seedWorkspace();
    const ctx = context(seeded);
    const human = await prisma.readingReport.create({
      data: {
        workspaceId: seeded.workspaceId,
        title: "Human note",
        body: "Human content",
        authorId: seeded.userId,
        authorNameSnapshot: "Human"
      }
    });
    await expect(
      callTool(ctx, "research.update_note", { noteId: human.id, body: "Agent overwrite" })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const created = await callTool(ctx, "research.create_note", { title: "Agent note" });
    const noteId = created.noteId as string;
    const updated = await callTool(ctx, "research.update_note", {
      noteId,
      body: "Updated by the Agent"
    });
    expect(updated.noteId).toBe(noteId);
    const report = await prisma.readingReport.findUniqueOrThrow({ where: { id: noteId } });
    expect(report.body).toBe("Updated by the Agent");
  });

  it("adds a task progress note and records only the real Agent interval", async () => {
    const seeded = await seedWorkspace();
    const project = await prisma.project.create({
      data: { workspaceId: seeded.workspaceId, name: "M9-D project", createdById: seeded.userId }
    });
    const task = await prisma.researchTask.create({
      data: {
        workspaceId: seeded.workspaceId,
        title: "Assigned task",
        status: "IN_PROGRESS",
        priority: "HIGH",
        projectId: project.id,
        createdById: seeded.userId,
        createdByNameSnapshot: "Owner"
      }
    });
    await prisma.taskAssignment.create({
      data: {
        workspaceId: seeded.workspaceId,
        taskId: task.id,
        assigneeId: seeded.userId,
        assigneeMembershipId: seeded.membershipId,
        assigneeNameSnapshot: "Owner",
        assignedByNameSnapshot: "Owner"
      }
    });
    const ctx = context(seeded);
    const note = await callTool(ctx, "research.add_task_progress_note", {
      taskId: task.id,
      body: "Read the paper and drafted a finding."
    });
    const discussion = await prisma.discussion.findUniqueOrThrow({
      where: { id: note.discussionId as string }
    });
    expect(discussion.anchorTaskId).toBe(task.id);
    expect(discussion.body).toContain("drafted a finding");

    const work = await callTool(ctx, "research.record_task_work", {
      taskId: task.id,
      description: "Literature review and finding draft"
    });
    const session = await prisma.activitySession.findUniqueOrThrow({
      where: { id: work.sessionId as string }
    });
    expect(session.actorType).toBe("AGENT");
    expect(session.actorKey).toBe(`agent:${seeded.agentId}`);
    expect(session.taskId).toBe(task.id);
    expect(session.projectId).toBe(project.id);
    expect(session.reviewStatus).toBe("PENDING_REVIEW");
    expect(session.endedAt).not.toBeNull();
    expect(session.accumulatedSeconds).toBeGreaterThanOrEqual(1);
    const again = await callTool(ctx, "research.record_task_work", {
      taskId: task.id,
      description: "Literature review and finding draft"
    });
    expect(again.replayed).toBe(true);
    expect(
      await prisma.activitySession.count({
        where: { workspaceId: seeded.workspaceId, actorType: "AGENT", taskId: task.id }
      })
    ).toBe(1);
  });

  it("runs a multi-step literature-review workflow with citations and approval", async () => {
    const seeded = await seedWorkspace();
    const evidence = await seedPaperWithEvidence(seeded.workspaceId, seeded.userId);
    await seedEvidence({ seeded, ...evidence, ordinal: 1 });
    const project = await prisma.project.create({
      data: { workspaceId: seeded.workspaceId, name: "Workflow project", createdById: seeded.userId }
    });
    const task = await prisma.researchTask.create({
      data: {
        workspaceId: seeded.workspaceId,
        title: "Review the citation-graph literature",
        status: "IN_PROGRESS",
        projectId: project.id,
        createdById: seeded.userId,
        createdByNameSnapshot: "Owner"
      }
    });
    await prisma.taskAssignment.create({
      data: {
        workspaceId: seeded.workspaceId,
        taskId: task.id,
        assigneeId: seeded.userId,
        assigneeMembershipId: seeded.membershipId,
        assigneeNameSnapshot: "Owner",
        assignedByNameSnapshot: "Owner"
      }
    });
    const ctx = context(seeded);

    const report = await callTool(ctx, "research.create_report_draft", {
      title: `${run} workflow review`,
      body: "## Synthesis\n\nCitation graphs connect papers through references [E1].",
      paperId: evidence.paperId,
      evidenceIds: ["E1"]
    });
    const reportId = report.reportId as string;
    const draft = await prisma.readingReport.findUniqueOrThrow({ where: { id: reportId } });
    const citations = draft.citations as Array<{ chunkId: string; paper: { id: string } }>;
    expect(draft.status).toBe("DRAFT");
    expect(citations).toHaveLength(1);
    expect(citations[0]!.chunkId).toBe(evidence.chunkId);
    expect(citations[0]!.paper.id).toBe(evidence.paperId);

    await callTool(ctx, "research.add_task_progress_note", {
      taskId: task.id,
      body: "Drafted a cited literature review from the Workspace evidence."
    });
    await callTool(ctx, "research.record_task_work", {
      taskId: task.id,
      description: "Literature review draft"
    });

    const staged = await gateway(seeded, "research.propose_report_publication", { reportId });
    const approvalId = (staged.data as { approvalId: string }).approvalId;
    await decideApproval({
      db: prisma,
      config,
      approvalId,
      workspaceId: seeded.workspaceId,
      userId: seeded.userId,
      decision: "APPROVE"
    });

    const published = await prisma.readingReport.findUniqueOrThrow({ where: { id: reportId } });
    expect(published.status).toBe("PUBLISHED");
    expect((published.citations as unknown[]).length).toBe(1);
    const artifact = await prisma.agentArtifact.findFirstOrThrow({
      where: { runId: seeded.runId, canonicalType: "reading_report", canonicalId: reportId }
    });
    expect(artifact.status).toBe("EXECUTED");
    const work = await prisma.activitySession.findFirst({
      where: { workspaceId: seeded.workspaceId, actorType: "AGENT", taskId: task.id }
    });
    expect(work?.reviewStatus).toBe("PENDING_REVIEW");
  });

  it("stages publication, refuses cross-user approval, and executes only after exact approval", async () => {
    const seeded = await seedWorkspace();
    const other = await seedWorkspace();
    const ctx = context(seeded);
    const created = await callTool(ctx, "research.create_report_draft", {
      title: `${run} literature review`,
      body: "Draft synthesis"
    });
    const reportId = created.reportId as string;

    const staged = await gateway(seeded, "research.propose_report_publication", { reportId });
    const data = staged.data as { status: string; approvalId: string };
    expect(data.status).toBe("approval_required");
    const before = await prisma.readingReport.findUniqueOrThrow({ where: { id: reportId } });
    expect(before.status).toBe("DRAFT");
    const approval = await prisma.agentApproval.findUniqueOrThrow({
      where: { id: data.approvalId }
    });
    expect(approval.status).toBe("PENDING");

    await expect(
      decideApproval({
        db: prisma,
        config,
        approvalId: approval.id,
        workspaceId: seeded.workspaceId,
        userId: other.userId,
        decision: "APPROVE"
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await expect(
      decideApproval({
        db: prisma,
        config,
        approvalId: approval.id,
        workspaceId: seeded.workspaceId,
        userId: seeded.userId,
        decision: "APPROVE",
        expectedPayloadHash: "0".repeat(64)
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await prisma.readingReport.findUniqueOrThrow({ where: { id: reportId } })).status).toBe(
      "DRAFT"
    );

    const approved = await decideApproval({
      db: prisma,
      config,
      approvalId: approval.id,
      workspaceId: seeded.workspaceId,
      userId: seeded.userId,
      decision: "APPROVE",
      expectedPayloadHash: approval.payloadHash
    });
    expect(approved.replayed).toBe(false);
    expect(approved.canonical).toEqual({ type: "reading_report", id: reportId });
    expect((await prisma.readingReport.findUniqueOrThrow({ where: { id: reportId } })).status).toBe(
      "PUBLISHED"
    );
    const events = await prisma.agentRunEvent.findMany({
      where: { runId: seeded.runId, source: "RESEARCHFLOW" },
      orderBy: { seq: "asc" },
      select: { eventType: true }
    });
    expect(events.map((event) => event.eventType)).toEqual(
      expect.arrayContaining(["approval.requested", "approval.executed"])
    );

    const replay = await decideApproval({
      db: prisma,
      config,
      approvalId: approval.id,
      workspaceId: seeded.workspaceId,
      userId: seeded.userId,
      decision: "APPROVE"
    });
    expect(replay.replayed).toBe(true);
    const published = await prisma.auditEvent.count({
      where: {
        workspaceId: seeded.workspaceId,
        action: "AGENT_APPROVAL_DECIDED"
      }
    });
    expect(published).toBeGreaterThanOrEqual(1);
  });

  it("rejects a pending approval, expires stale approvals, and cancels on run cancellation", async () => {
    const seeded = await seedWorkspace();
    const ctx = context(seeded);
    const first = await callTool(ctx, "research.create_report_draft", { title: "Rejected report" });
    const rejectedStage = await gateway(seeded, "research.propose_report_publication", {
      reportId: first.reportId
    });
    const rejectedId = (rejectedStage.data as { approvalId: string }).approvalId;
    await decideApproval({
      db: prisma,
      config,
      approvalId: rejectedId,
      workspaceId: seeded.workspaceId,
      userId: seeded.userId,
      decision: "REJECT"
    });
    expect((await prisma.readingReport.findUniqueOrThrow({ where: { id: first.reportId as string } })).status).toBe(
      "DRAFT"
    );
    expect((await prisma.agentApproval.findUniqueOrThrow({ where: { id: rejectedId } })).status).toBe(
      "REJECTED"
    );

    const second = await callTool(ctx, "research.create_report_draft", { title: "Expired report" });
    const expiredStage = await gateway(seeded, "research.propose_report_publication", {
      reportId: second.reportId
    });
    const expiredId = (expiredStage.data as { approvalId: string }).approvalId;
    await prisma.agentApproval.update({
      where: { id: expiredId },
      data: { expiresAt: new Date(Date.now() - 1_000) }
    });
    await expect(
      decideApproval({
        db: prisma,
        config,
        approvalId: expiredId,
        workspaceId: seeded.workspaceId,
        userId: seeded.userId,
        decision: "APPROVE"
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await prisma.agentApproval.findUniqueOrThrow({ where: { id: expiredId } })).status).toBe(
      "EXPIRED"
    );

    const third = await callTool(ctx, "research.create_report_draft", { title: "Cancelled report" });
    const cancelledStage = await gateway(seeded, "research.propose_report_publication", {
      reportId: third.reportId
    });
    const cancelledId = (cancelledStage.data as { approvalId: string }).approvalId;
    await cancelRun({
      runId: seeded.runId,
      userId: seeded.userId,
      workspaceId: seeded.workspaceId
    });
    expect(
      (await prisma.agentApproval.findUniqueOrThrow({ where: { id: cancelledId } })).status
    ).toBe("CANCELLED");
    expect(
      (await prisma.readingReport.findUniqueOrThrow({ where: { id: third.reportId as string } }))
        .status
    ).toBe("DRAFT");
  });

  it("invalidates an approval when the target body changes after staging", async () => {
    const seeded = await seedWorkspace();
    const ctx = context(seeded);
    const created = await callTool(ctx, "research.create_report_draft", {
      title: "Changed target report",
      body: "Reviewed body"
    });
    const staged = await gateway(seeded, "research.propose_report_publication", {
      reportId: created.reportId
    });
    const approvalId = (staged.data as { approvalId: string }).approvalId;

    // A low-risk update tool can edit the draft while the approval is pending.
    await prisma.readingReport.update({
      where: { id: created.reportId as string },
      data: { body: "A different body the reviewer never saw" }
    });

    await expect(
      decideApproval({
        db: prisma,
        config,
        approvalId,
        workspaceId: seeded.workspaceId,
        userId: seeded.userId,
        decision: "APPROVE"
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      (await prisma.readingReport.findUniqueOrThrow({ where: { id: created.reportId as string } }))
        .status
    ).toBe("DRAFT");
    expect(
      (
        await prisma.agentArtifact.findFirstOrThrow({
          where: { runId: seeded.runId, kind: "research.propose_report_publication" }
        })
      ).status
    ).toBe("PROPOSED");
  });

  it("invalidates an approval when the stored payload is modified", async () => {
    const seeded = await seedWorkspace();
    const ctx = context(seeded);
    const created = await callTool(ctx, "research.create_report_draft", { title: "Tamper report" });
    const staged = await gateway(seeded, "research.propose_report_publication", {
      reportId: created.reportId
    });
    const approvalId = (staged.data as { approvalId: string }).approvalId;
    const approval = await prisma.agentApproval.findUniqueOrThrow({ where: { id: approvalId } });
    const payload = approval.payload as Record<string, unknown>;
    await prisma.agentApproval.update({
      where: { id: approvalId },
      data: {
        // The payload no longer matches payloadHash; the server must refuse it.
        payload: { ...payload, args: { reportId: "attacker-report" } } as never
      }
    });
    await expect(
      decideApproval({
        db: prisma,
        config,
        approvalId,
        workspaceId: seeded.workspaceId,
        userId: seeded.userId,
        decision: "APPROVE"
      })
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      (await prisma.readingReport.findUniqueOrThrow({ where: { id: created.reportId as string } }))
        .status
    ).toBe("DRAFT");
  });

  it("gates task assignment and completion behind approval", async () => {
    const seeded = await seedWorkspace();
    const assignee = await seedWorkspace("member");
    await prisma.workspaceMembership.create({
      data: {
        workspaceId: seeded.workspaceId,
        userId: assignee.userId,
        role: "member"
      }
    });
    const task = await prisma.researchTask.create({
      data: {
        workspaceId: seeded.workspaceId,
        title: "Assign me",
        status: "IN_PROGRESS",
        createdById: seeded.userId,
        createdByNameSnapshot: "Owner"
      }
    });
    const ctx = context(seeded);
    const assignmentStage = await gateway(seeded, "research.propose_task_assignment", {
      taskId: task.id,
      assigneeEmail: assignee.email
    });
    const assignmentApprovalId = (assignmentStage.data as { approvalId: string }).approvalId;
    // Nothing changed while the approval is pending.
    expect(
      await prisma.taskAssignment.count({ where: { workspaceId: seeded.workspaceId, taskId: task.id } })
    ).toBe(0);
    await decideApproval({
      db: prisma,
      config,
      approvalId: assignmentApprovalId,
      workspaceId: seeded.workspaceId,
      userId: seeded.userId,
      decision: "APPROVE"
    });
    const assignment = await prisma.taskAssignment.findFirstOrThrow({
      where: { workspaceId: seeded.workspaceId, taskId: task.id, removedAt: null }
    });
    expect(assignment.assigneeId).toBe(assignee.userId);

    // The new assignee may stage completion; the owner approves.
    const assigneeRun = await seedWorkspaceForExistingUser(seeded, assignee);
    const completionStage = await gateway(assigneeRun, "research.propose_task_completion", {
      taskId: task.id
    });
    const completionApprovalId = (completionStage.data as { approvalId: string }).approvalId;
    expect((await prisma.researchTask.findUniqueOrThrow({ where: { id: task.id } })).status).toBe(
      "IN_PROGRESS"
    );
    await decideApproval({
      db: prisma,
      config,
      approvalId: completionApprovalId,
      workspaceId: seeded.workspaceId,
      userId: assignee.userId,
      decision: "APPROVE"
    });
    expect((await prisma.researchTask.findUniqueOrThrow({ where: { id: task.id } })).status).toBe(
      "DONE"
    );
    // The owner is not the requester and therefore cannot decide the
    // assignee's approval (covered by the publication cross-user test).
  });

  it("executes a pre-approved artifact exactly once under concurrent approvals", async () => {
    const seeded = await seedWorkspace();
    const ctx = context(seeded);
    const created = await callTool(ctx, "research.create_report_draft", {
      title: `${run} concurrent publication`,
      body: "Concurrent approval synthesis"
    });
    const reportId = created.reportId as string;
    const staged = await gateway(seeded, "research.propose_report_publication", { reportId });
    const approvalId = (staged.data as { approvalId: string }).approvalId;

    // Simulate a retry/queue that already marked the decision approved (the
    // exact state the old code executed twice). Both workers must now race for
    // the EXECUTING claim.
    await prisma.agentApproval.update({
      where: { id: approvalId },
      data: { status: "APPROVED", decidedByUserId: seeded.userId, decidedAt: new Date() }
    });

    const results = await Promise.allSettled([
      decideApproval({
        db: prisma,
        config,
        approvalId,
        workspaceId: seeded.workspaceId,
        userId: seeded.userId,
        decision: "APPROVE"
      }),
      decideApproval({
        db: prisma,
        config,
        approvalId,
        workspaceId: seeded.workspaceId,
        userId: seeded.userId,
        decision: "APPROVE"
      })
    ]);

    const fulfilled = results.filter((item) => item.status === "fulfilled");
    const rejected = results.filter((item) => item.status === "rejected");
    // Exactly one request performs the canonical mutation. The other either
    // loses the claim while execution is in flight (CONFLICT) or observes the
    // completed artifact and returns the idempotent replay.
    expect(fulfilled.length).toBeGreaterThanOrEqual(1);
    const executions = fulfilled.filter(
      (item) => !(item as PromiseFulfilledResult<{ replayed: boolean }>).value.replayed
    );
    expect(executions).toHaveLength(1);
    for (const item of rejected) {
      expect((item as PromiseRejectedResult).reason).toMatchObject({ code: "CONFLICT" });
    }

    const report = await prisma.readingReport.findUniqueOrThrow({ where: { id: reportId } });
    expect(report.status).toBe("PUBLISHED");
    const artifacts = await prisma.agentArtifact.findMany({
      where: {
        runId: seeded.runId,
        canonicalType: "reading_report",
        canonicalId: reportId,
        idempotencyKey: { startsWith: "agent-approval-artifact:" }
      }
    });
    expect(artifacts).toHaveLength(1);
    expect(artifacts[0]!.status).toBe("EXECUTED");
    const executedEvents = await prisma.agentRunEvent.count({
      where: { runId: seeded.runId, eventType: "approval.executed" }
    });
    expect(executedEvents).toBe(1);
    const approval = await prisma.agentApproval.findUniqueOrThrow({ where: { id: approvalId } });
    expect(approval.status).toBe("APPROVED");
  });

  it("binds Agent website reports and notes to the canonical website and immutable snapshot", async () => {
    const seeded = await seedWorkspace();
    const website = await prisma.websiteResource.create({
      data: {
        workspaceId: seeded.workspaceId,
        url: "https://example.org/article",
        normalizedUrl: "https://example.org/article",
        title: "Agent Website Article",
        domain: "example.org",
        resourceType: "ARTICLE",
        currentVersion: 2,
        extractionStatus: "READY",
        accessStatus: "PUBLIC",
        lastChangeStatus: "CONTENT_CHANGED",
        createdById: seeded.userId,
        createdByNameSnapshot: "User"
      }
    });
    const snapshotV1 = await prisma.websiteSnapshot.create({
      data: {
        websiteId: website.id,
        workspaceId: seeded.workspaceId,
        version: 1,
        requestedUrl: website.url,
        finalUrl: website.url,
        textContent: "Version one website text.",
        extractionStatus: "READY",
        accessStatus: "PUBLIC",
        fetchedAt: new Date(Date.now() - 86_400_000)
      }
    });
    await prisma.websiteSnapshot.create({
      data: {
        websiteId: website.id,
        workspaceId: seeded.workspaceId,
        version: 2,
        requestedUrl: website.url,
        finalUrl: website.url,
        textContent: "Version two website text.",
        extractionStatus: "READY",
        accessStatus: "PUBLIC",
        changeStatus: "CONTENT_CHANGED",
        comparedToVersion: 1
      }
    });

    const report = await callTool(context(seeded), "research.create_report_draft", {
      title: `${run} website report`,
      body: "Website report body bound to snapshot v1.",
      websiteId: website.id,
      websiteSnapshotVersion: 1
    });
    expect(report.executed).toBe(true);
    expect(report.subjectType).toBe("WEBSITE");
    expect(report.subjectId).toBe(website.id);
    expect(report.subjectSnapshotId).toBe(snapshotV1.id);
    const stored = await prisma.readingReport.findUniqueOrThrow({
      where: { id: report.reportId as string }
    });
    expect(stored.subjectType).toBe("WEBSITE");
    expect(stored.subjectId).toBe(website.id);
    expect(stored.subjectSnapshotId).toBe(snapshotV1.id);

    const note = await callTool(context(seeded), "research.create_note", {
      title: `${run} website note`,
      body: "Website note body.",
      websiteId: website.id,
      websiteSnapshotVersion: 2
    });
    const storedNote = await prisma.readingReport.findUniqueOrThrow({
      where: { id: note.noteId as string }
    });
    expect(storedNote.subjectType).toBe("WEBSITE");
    expect(storedNote.subjectSnapshotId).not.toBe(snapshotV1.id);

    const foreign = await seedWorkspace();
    await expect(
      callTool(context(seeded), "research.create_report_draft", {
        title: "Foreign website report",
        websiteId: website.id,
        websiteSnapshotVersion: 99
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      callTool(context(foreign), "research.create_report_draft", {
        title: "Cross-workspace website report",
        websiteId: website.id
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("denies a non-admin member from staging a task assignment", async () => {
    const seeded = await seedWorkspace("member");
    const task = await prisma.researchTask.create({
      data: {
        workspaceId: seeded.workspaceId,
        title: "Member cannot assign",
        status: "IN_PROGRESS",
        createdById: seeded.userId,
        createdByNameSnapshot: "Member"
      }
    });
    await expect(
      gateway(seeded, "research.propose_task_assignment", {
        taskId: task.id,
        assigneeEmail: `${run}-nobody@example.com`
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

async function seedWorkspaceForExistingUser(
  owner: Seeded,
  member: Seeded
): Promise<Seeded> {
  // One Agent may have only one live run. Close the member's earlier run in
  // their own workspace before starting a run in the owner workspace.
  await prisma.agentRun.updateMany({
    where: { agentId: member.agentId, status: { in: ["QUEUED", "RUNNING", "WAITING_APPROVAL"] } },
    data: { status: "SUCCEEDED", finishedAt: new Date() }
  });
  const conversation = await createConversation({
    userId: member.userId,
    workspaceId: owner.workspaceId,
    title: `${run} member conversation`
  });
  const created = await createMessageAndRun({
    conversationId: conversation.id,
    userId: member.userId,
    workspaceId: owner.workspaceId,
    content: "Member run"
  });
  await prisma.agentRun.update({
    where: { id: created.run.id },
    data: { status: "RUNNING", startedAt: new Date(Date.now() - 60_000) }
  });
  const sandbox = await prisma.agentSandbox.findUnique({
    where: { userId: member.userId }
  });
  if (!sandbox) throw new Error("Missing member sandbox");
  return {
    userId: member.userId,
    email: member.email,
    workspaceId: owner.workspaceId,
    agentId: member.agentId,
    conversationId: conversation.id,
    runId: created.run.id,
    sandboxToken: deriveSandboxToken(sandbox.id, config.internalSecret),
    membershipId: member.membershipId
  };
}
