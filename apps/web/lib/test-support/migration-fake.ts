/**
 * P1-T12 test support: a tiny stateful Prisma fake for the migration modules.
 *
 * This is not a general Prisma emulator. It implements exactly the queries the
 * migration code uses, so provider behaviour can be deterministic without a
 * database or a real object store.
 */

export type FakeIssue = {
  id: string;
  entityType: string;
  entityId: string;
  reason: string;
  firstReason: string | null;
  detail: string | null;
  firstDetail: string | null;
  observationCount: number;
  lastObservedAt: Date;
  resolutionReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  resolvedAt: Date | null;
};

export type FakeEvent = {
  id: string;
  issueId: string;
  kind: string;
  reason: string | null;
  detail: string | null;
  createdAt: Date;
};

export type FakePaper = { id: string; blobUrl: string | null };
export type FakeWorkspacePaper = { paperId: string; workspaceId: string; active: boolean; blobUrl: string | null };
export type FakeFile = {
  paperId: string;
  ownerWorkspaceId: string | null;
  objectKey: string;
  fileName: string;
  contentType: string;
  byteLength: number;
  sha256: string;
  status: string;
};

export type FakeS3Config = {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  forcePathStyle: boolean;
};

export type PrivacyFailure = {
  keyIncludes?: string;
  reason: string;
  indeterminate?: boolean;
};

export type StoreFailure = { workspaceId?: string; error: Error };

export function createFakePrisma() {
  const state = {
    issues: new Map<string, FakeIssue>(),
    events: [] as FakeEvent[],
    papers: [] as FakePaper[],
    workspacePapers: [] as FakeWorkspacePaper[],
    files: [] as FakeFile[],
    extracts: [] as { paperId: string }[],
    workspaces: new Set<string>(),
    s3Objects: new Map<string, Uint8Array>(),
    privateBlobBytes: new Map<string, Uint8Array>(),
    s3Keys: [] as string[],
    blobObjects: [] as { url: string; pathname: string }[],
    fetchResponse: null as { ok: boolean; bytes?: Uint8Array } | null,
    sourceUnreadable: false,
    anonymousReads: false,
    s3Config: null as FakeS3Config | null,
    blobToken: undefined as string | undefined,
    privacyFailure: null as PrivacyFailure | null,
    storeFailure: null as StoreFailure | null,
    integrityOverride: null as
      | { ok: true; byteLength: number }
      | { ok: false; reason: string; indeterminate?: boolean }
      | null,
    beforeIssueUpdateMany: null as (() => void | Promise<void>) | null,
    calls: {
      storePrivatePdf: [] as { workspaceId: string; paperId: string; objectKey: string }[],
      deletePdfObject: [] as string[]
    }
  };

  let eventCounter = 0;

  function issueRecord(data: Record<string, unknown>): FakeIssue {
    const now = new Date();
    return {
      id: String(data.id),
      entityType: String(data.entityType),
      entityId: String(data.entityId),
      reason: String(data.reason),
      firstReason: (data.firstReason as string | undefined) ?? String(data.reason),
      detail: (data.detail as string | null | undefined) ?? null,
      firstDetail: (data.firstDetail as string | null | undefined) ?? (data.detail as string | null | undefined) ?? null,
      observationCount: (data.observationCount as number | undefined) ?? 1,
      lastObservedAt: (data.lastObservedAt as Date | undefined) ?? now,
      resolutionReason: (data.resolutionReason as string | null | undefined) ?? null,
      createdAt: (data.createdAt as Date | undefined) ?? now,
      updatedAt: now,
      resolvedAt: (data.resolvedAt as Date | null | undefined) ?? null
    };
  }

  const delegates = {
    migrationIssue: {
      async findUnique(args: { where: { id: string } }) {
        const issue = state.issues.get(args.where.id);
        return issue ? { ...issue } : null;
      },
      async create(args: { data: Record<string, unknown> }) {
        if (state.issues.has(String(args.data.id))) {
          throw Object.assign(new Error("unique"), { code: "P2002" });
        }
        const issue = issueRecord(args.data);
        state.issues.set(issue.id, issue);
        return { ...issue };
      },
      async updateMany(args: {
        where: {
          id: string;
          reason?: string;
          detail?: string | null;
          resolvedAt?: Date | null;
        };
        data: Record<string, unknown>;
      }) {
        const hook = state.beforeIssueUpdateMany;
        state.beforeIssueUpdateMany = null;
        if (hook) await hook();
        const issue = state.issues.get(args.where.id);
        if (!issue) return { count: 0 };
        if (args.where.reason !== undefined && issue.reason !== args.where.reason) return { count: 0 };
        if ("detail" in args.where && issue.detail !== (args.where.detail ?? null)) return { count: 0 };
        if ("resolvedAt" in args.where && issue.resolvedAt !== (args.where.resolvedAt ?? null)) {
          return { count: 0 };
        }
        const { observationCount, ...rest } = args.data;
        if (
          observationCount &&
          typeof observationCount === "object" &&
          observationCount !== null &&
          "increment" in observationCount
        ) {
          issue.observationCount += Number((observationCount as { increment: number }).increment);
        }
        Object.assign(issue, rest);
        issue.updatedAt = new Date();
        return { count: 1 };
      },
      async update(args: { where: { id: string }; data: Record<string, unknown> }) {
        const issue = state.issues.get(args.where.id);
        if (!issue) throw new Error(`fake: issue not found ${args.where.id}`);
        const { observationCount, ...rest } = args.data;
        if (
          observationCount &&
          typeof observationCount === "object" &&
          observationCount !== null &&
          "increment" in observationCount
        ) {
          issue.observationCount += Number((observationCount as { increment: number }).increment);
        }
        Object.assign(issue, rest);
        issue.updatedAt = new Date();
        return { ...issue };
      },
      async count(args: {
        where?: { resolvedAt?: null; id?: { not?: string }; reason?: { not?: string } };
      }) {
        const where = args.where ?? {};
        return [...state.issues.values()].filter((issue) => {
          if (where.resolvedAt === null && issue.resolvedAt !== null) return false;
          if (where.id?.not && issue.id === where.id.not) return false;
          if (where.reason?.not && issue.reason === where.reason.not) return false;
          return true;
        }).length;
      },
      async findMany(args: { where?: { resolvedAt?: null; id?: { not?: string } } }) {
        const where = args.where ?? {};
        return [...state.issues.values()]
          .filter((issue) => {
            if (where.resolvedAt === null && issue.resolvedAt !== null) return false;
            if (where.id?.not && issue.id === where.id.not) return false;
            return true;
          })
          .map((issue) => ({ reason: issue.reason, firstReason: issue.firstReason }));
      }
    },
    migrationIssueEvent: {
      async create(args: { data: { issueId: string; kind: string; reason?: string | null; detail?: string | null } }) {
        const event: FakeEvent = {
          id: `event-${++eventCounter}`,
          issueId: args.data.issueId,
          kind: args.data.kind,
          reason: args.data.reason ?? null,
          detail: args.data.detail ?? null,
          createdAt: new Date()
        };
        state.events.push(event);
        return event;
      }
    },
    paper: {
      async findMany(args: { where?: { blobUrl?: { not?: null } } }) {
        return state.papers.filter((paper) =>
          args.where?.blobUrl?.not === null ? paper.blobUrl !== null : true
        );
      },
      async findUnique(args: { where: { id: string } }) {
        return state.papers.find((paper) => paper.id === args.where.id) ?? null;
      },
      async updateMany(args: { where: { id: string; blobUrl?: string }; data: { blobUrl: null } }) {
        for (const paper of state.papers) {
          if (paper.id !== args.where.id) continue;
          if (args.where.blobUrl !== undefined && paper.blobUrl !== args.where.blobUrl) continue;
          paper.blobUrl = args.data.blobUrl;
        }
      }
    },
    workspacePaper: {
      async findMany(args: { where: { paperId: string } }) {
        return state.workspacePapers
          .filter((link) => link.paperId === args.where.paperId && link.active)
          .map((link) => ({ workspaceId: link.workspaceId }));
      },
      async update(args: { where: { workspaceId_paperId: { workspaceId: string; paperId: string } }; data: { blobUrl: string | null } }) {
        const { workspaceId, paperId } = args.where.workspaceId_paperId;
        const link = state.workspacePapers.find((row) => row.workspaceId === workspaceId && row.paperId === paperId);
        if (link) link.blobUrl = args.data.blobUrl;
      }
    },
    paperFile: {
      async findMany(args: {
        where: { paperId: string; ownerWorkspaceId: string; objectKey?: { startsWith?: string } };
      }) {
        return state.files.filter((file) => {
          if (file.paperId !== args.where.paperId) return false;
          if (file.ownerWorkspaceId !== args.where.ownerWorkspaceId) return false;
          if (args.where.objectKey?.startsWith && !file.objectKey.startsWith(args.where.objectKey.startsWith)) return false;
          return true;
        });
      },
      async upsert(args: {
        where: { objectKey: string };
        update: Record<string, unknown>;
        create: Record<string, unknown>;
      }) {
        const existing = state.files.find((file) => file.objectKey === args.where.objectKey);
        if (existing) {
          Object.assign(existing, args.update);
          return existing;
        }
        const created = { ...(args.create as unknown as FakeFile) };
        state.files.push(created);
        return created;
      }
    },
    paperFileExtract: {
      async deleteMany(args: { where: { paperId: string } }) {
        state.extracts = state.extracts.filter((row) => row.paperId !== args.where.paperId);
        return { count: 0 };
      }
    },
    workspace: {
      async findUnique(args: { where: { id: string } }) {
        return state.workspaces.has(args.where.id) ? { id: args.where.id } : null;
      }
    },
    async $disconnect() {}
  };

  function reset() {
    state.issues.clear();
    state.events.length = 0;
    state.papers.length = 0;
    state.workspacePapers.length = 0;
    state.files.length = 0;
    state.extracts.length = 0;
    state.workspaces.clear();
    state.s3Objects.clear();
    state.privateBlobBytes.clear();
    state.s3Keys.length = 0;
    state.blobObjects.length = 0;
    state.fetchResponse = null;
    state.sourceUnreadable = false;
    state.anonymousReads = false;
    state.s3Config = null;
    state.blobToken = undefined;
    state.privacyFailure = null;
    state.storeFailure = null;
    state.integrityOverride = null;
    state.beforeIssueUpdateMany = null;
    state.calls.storePrivatePdf.length = 0;
    state.calls.deletePdfObject.length = 0;
    eventCounter = 0;
  }

  const prisma = {
    ...delegates,
    async $transaction<T>(fn: (tx: typeof delegates) => Promise<T>) {
      return fn(delegates);
    }
  };

  return { state, prisma, reset };
}
