import type { Prisma, PrismaClient } from "@prisma/client";
import { findLibraryDuplicate, findWorkspacePaperDuplicate } from "./library-dedup";
import {
  canonicalizeArxivId,
  canonicalizeDoi,
  canonicalizePaperIdentity,
  type CanonicalPaperIdentity,
  type PaperIdentityInput
} from "./paper-identity";

/**
 * Central Paper identity resolution (F-01) and canonicalization (F-02).
 *
 * Every production path that creates a global `Paper` row must call
 * `resolveOrCreatePaper` (directly or through `publishPaperOnce` /
 * `withPaperForWorkspace`). No route or background workflow may call
 * `prisma.paper.create` on its own: the authoritative service owns
 * canonicalization, the advisory lock, the duplicate recheck under that lock and
 * the insert, so the same DOI/arXiv identity always maps to one Paper row.
 *
 * Workspace-owned rows are never created here. Callers attach the resolved
 * global Paper to their own Workspace and create their own files, catalog entry
 * and topics; the service returns explicit flags so a caller can tell a new
 * Paper from a reused one and a new association from an existing one.
 */

/**
 * All Paper identity locks share one namespace. The two-int form
 * `pg_advisory_xact_lock(namespace, key)` keeps independent subsystems from
 * colliding with Paper identity locks even when `hashtext` collides. A hash
 * collision inside the namespace can only serialize unrelated writers; the
 * duplicate recheck after lock acquisition still guarantees one Paper.
 */
export const PAPER_IDENTITY_LOCK_NAMESPACE = "researchflow:paper-identity:v1";

const PAPER_RESOLUTION_SELECT = {
  id: true,
  title: true,
  source: true,
  sourceId: true,
  doi: true,
  arxivId: true
} as const;

export type ResolvedPaper = {
  id: string;
  title: string;
  source: string;
  sourceId: string | null;
  doi: string | null;
  arxivId: string | null;
};

/**
 * Fields the service does not control. Identity fields are always derived from
 * the canonical identity, so a caller cannot accidentally persist a raw DOI,
 * arXiv id or title spelling that differs from the locked identity.
 */
export type PaperCreateMetadata = Omit<
  Prisma.PaperUncheckedCreateInput,
  "title" | "doi" | "arxivId" | "source" | "sourceId"
>;

export type PaperIdentityMatch = "doi" | "arxiv" | "source";

export type PaperResolution = {
  paper: ResolvedPaper;
  canonical: CanonicalPaperIdentity;
  /** True only when this call inserted the global Paper row. */
  created: boolean;
  /** Which canonical identifier matched an existing Paper; null when created. */
  matchedBy: PaperIdentityMatch | null;
  /** True when an identifier missing on the reused row was filled in. */
  reconciled: boolean;
};

export type WorkspacePaperResolution = {
  paper: ResolvedPaper;
  canonical: CanonicalPaperIdentity;
  paperCreated: boolean;
  matchedBy: PaperIdentityMatch | "workspace" | null;
  /** A Workspace-scoped duplicate existed before this call. */
  workspaceDuplicate: boolean;
  /** The WorkspacePaper association already existed. */
  associationExists: boolean;
};

export type PaperPublicationResult<T> =
  | {
      kind: "created";
      value: T;
      paperId: string;
      /** True when this call inserted the global Paper; false when it was reused. */
      paperCreated: boolean;
      matchedBy: PaperIdentityMatch | null;
    }
  | { kind: "duplicate"; paperId: string };

export type WorkspaceResolutionResult<T> =
  | { kind: "duplicate"; paperId: string }
  | { kind: "resolved"; resolution: WorkspacePaperResolution; value: T };

/**
 * Ambiguous identity: DOI and arXiv (or source id) resolve to different global
 * Papers, or the matched Paper already claims a different strong identifier.
 * The service never merges the rows; callers surface this deterministically.
 */
export class PaperIdentityConflictError extends Error {
  readonly code = "PAPER_IDENTITY_CONFLICT";

  constructor(
    message: string,
    readonly details: {
      doi?: string | null;
      arxivId?: string | null;
      paperIds: string[];
      reason: "different-papers" | "identifier-mismatch";
    }
  ) {
    super(message);
    this.name = "PaperIdentityConflictError";
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "P2002"
  );
}

/**
 * A unique violation aborts a PostgreSQL transaction, so the post-lock recheck
 * cannot run inside the failed transaction. Retry the whole transaction once:
 * the next attempt takes the lock and its duplicate lookup sees the
 * non-cooperating winner. Workspace association races likewise settle on the
 * retry (duplicate result or the existing-link guard).
 */
async function withUniqueRetry<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (!isUniqueConstraintError(error)) throw error;
    return operation();
  }
}

/**
 * Deterministic lock keys. All keys are sorted before acquisition so two writers
 * touching the same set never take them in opposite order (no new deadlock
 * cycle). The Workspace title key is only added for Workspace-aware publication;
 * it is a serialization hint for the Workspace-scoped title duplicate check, not
 * a global identity.
 */
export function paperIdentityLockKeys(
  identity: CanonicalPaperIdentity,
  workspaceId?: string
): string[] {
  const keys: string[] = [];
  if (identity.doi) keys.push(`paper-doi:${identity.doi}`);
  if (identity.arxivId) keys.push(`paper-arxiv:${identity.arxivId}`);
  if (identity.source && identity.sourceId) {
    keys.push(`paper-source:${identity.source}:${identity.sourceId}`);
  }
  if (workspaceId && identity.normalizedTitle) {
    keys.push(`paper-title:${workspaceId}:${identity.normalizedTitle}`);
  }
  return [...new Set(keys)].sort();
}

export async function acquirePaperIdentityLocks(
  tx: Prisma.TransactionClient,
  identity: CanonicalPaperIdentity,
  workspaceId?: string
): Promise<void> {
  for (const key of paperIdentityLockKeys(identity, workspaceId)) {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${PAPER_IDENTITY_LOCK_NAMESPACE}), hashtext(${key}))::text AS "lock"`;
  }
}

async function findIdentityMatches(
  tx: Prisma.TransactionClient | PrismaClient,
  identity: CanonicalPaperIdentity
): Promise<{ kind: PaperIdentityMatch; paper: ResolvedPaper }[]> {
  const matches: { kind: PaperIdentityMatch; paper: ResolvedPaper }[] = [];

  if (identity.doi) {
    const paper = await tx.paper.findFirst({
      where: { doi: { equals: identity.doi, mode: "insensitive" } },
      select: PAPER_RESOLUTION_SELECT
    });
    if (paper) matches.push({ kind: "doi", paper });
  }
  if (identity.arxivId) {
    const paper = await tx.paper.findFirst({
      where: { arxivId: { equals: identity.arxivId, mode: "insensitive" } },
      select: PAPER_RESOLUTION_SELECT
    });
    if (paper) matches.push({ kind: "arxiv", paper });
  }
  if (identity.source && identity.sourceId) {
    const paper = await tx.paper.findFirst({
      where: { source: identity.source, sourceId: identity.sourceId },
      select: PAPER_RESOLUTION_SELECT
    });
    if (paper) matches.push({ kind: "source", paper });
  }

  return matches;
}

function assertSingleMatch(
  matches: { kind: PaperIdentityMatch; paper: ResolvedPaper }[],
  identity: CanonicalPaperIdentity
): ResolvedPaper | null {
  const distinct = new Map(matches.map((match) => [match.paper.id, match.paper]));
  if (distinct.size > 1) {
    throw new PaperIdentityConflictError(
      "The supplied identifiers resolve to different existing Papers; refusing to merge them.",
      {
        doi: identity.doi,
        arxivId: identity.arxivId,
        paperIds: [...distinct.keys()],
        reason: "different-papers"
      }
    );
  }
  return matches[0]?.paper ?? null;
}

function assertExistingIdentifiersCompatible(
  existing: ResolvedPaper,
  identity: CanonicalPaperIdentity
): void {
  // A row matched by one strong identifier must not silently acquire a second,
  // contradictory one. The missing field may be backfilled below; a different
  // non-null value is an ambiguous identity and is never overwritten.
  if (identity.doi && existing.doi && canonicalizeDoi(existing.doi) !== identity.doi) {
    throw new PaperIdentityConflictError(
      "The existing Paper has a different DOI; refusing to merge identities.",
      {
        doi: identity.doi,
        arxivId: identity.arxivId,
        paperIds: [existing.id],
        reason: "identifier-mismatch"
      }
    );
  }
  if (
    identity.arxivId &&
    existing.arxivId &&
    canonicalizeArxivId(existing.arxivId) !== identity.arxivId
  ) {
    throw new PaperIdentityConflictError(
      "The existing Paper has a different arXiv id; refusing to merge identities.",
      {
        doi: identity.doi,
        arxivId: identity.arxivId,
        paperIds: [existing.id],
        reason: "identifier-mismatch"
      }
    );
  }
}

/**
 * Resolve or create one global Paper inside an already-open transaction.
 *
 * Assumes the caller either holds the relevant advisory locks or passes no
 * `locksAcquired` option through `resolveOrCreatePaper`. The duplicate lookup is
 * always repeated here, after the lock, so a caller's earlier pre-check is only
 * an optimization.
 */
export async function resolveOrCreatePaperInTransaction(
  tx: Prisma.TransactionClient,
  identityInput: PaperIdentityInput,
  metadata: PaperCreateMetadata,
  options: { locksAcquired?: boolean } = {}
): Promise<PaperResolution> {
  const canonical = canonicalizePaperIdentity(identityInput);
  if (!canonical.source) {
    throw new Error("Paper identity resolution requires a source");
  }
  if (options.locksAcquired !== true) {
    await acquirePaperIdentityLocks(tx, canonical);
  }

  const resolve = async (): Promise<PaperResolution> => {
    const matches = await findIdentityMatches(tx, canonical);
    const existing = assertSingleMatch(matches, canonical);

    if (!existing) {
      const created = await tx.paper.create({
        data: {
          ...metadata,
          title: canonical.title,
          doi: canonical.doi,
          arxivId: canonical.arxivId,
          source: canonical.source!,
          sourceId: canonical.sourceId
        },
        select: PAPER_RESOLUTION_SELECT
      });
      return {
        paper: created,
        canonical,
        created: true,
        matchedBy: null,
        reconciled: false
      };
    }

    assertExistingIdentifiersCompatible(existing, canonical);

    const patch: { doi?: string; arxivId?: string } = {};
    if (canonical.doi && !existing.doi) patch.doi = canonical.doi;
    if (canonical.arxivId && !existing.arxivId) patch.arxivId = canonical.arxivId;

    let paper = existing;
    let reconciled = false;
    if (Object.keys(patch).length > 0) {
      paper = await tx.paper.update({
        where: { id: existing.id },
        data: patch,
        select: PAPER_RESOLUTION_SELECT
      });
      reconciled = true;
    }

    return {
      paper,
      canonical,
      created: false,
      matchedBy: matches[0]!.kind,
      reconciled
    };
  };

  return resolve();
}

/**
 * Authoritative standalone resolver for creation paths that only need the
 * global Paper row (daily digest, researcher sync, conference sync).
 */
export async function resolveOrCreatePaper(params: {
  db: PrismaClient;
  identity: PaperIdentityInput;
  metadata: PaperCreateMetadata;
}): Promise<PaperResolution> {
  return withUniqueRetry(() =>
    params.db.$transaction(async (tx) => {
      return resolveOrCreatePaperInTransaction(tx, params.identity, params.metadata);
    })
  );
}

/**
 * Workspace-aware publication used by the upload route.
 *
 * The initial duplicate check in the route is only an optimization. This
 * transaction takes the identity locks, repeats the Workspace-scoped duplicate
 * check, resolves the global Paper, and then lets the caller attach only its own
 * Workspace-owned rows. A Paper already visible in the Workspace is reported as
 * a duplicate instead of being silently attached twice; an archived or
 * out-of-scope association fails closed exactly as before.
 */
export async function publishPaperOnce<T>(params: {
  db: PrismaClient;
  userId: string;
  workspaceId: string;
  identity: PaperIdentityInput;
  metadata: PaperCreateMetadata;
  publish: (
    tx: Prisma.TransactionClient,
    resolved: { paper: ResolvedPaper; paperCreated: boolean; matchedBy: PaperIdentityMatch | null }
  ) => Promise<T>;
}): Promise<PaperPublicationResult<T>> {
  return withUniqueRetry(() =>
    params.db.$transaction(async (tx) => {
      const canonical = canonicalizePaperIdentity(params.identity);
    if (!canonical.source) {
      throw new Error("Paper publication requires a source");
    }
    await acquirePaperIdentityLocks(tx, canonical, params.workspaceId);

    const duplicateId = await findLibraryDuplicate(
      params.userId,
      params.workspaceId,
      canonical,
      tx
    );
    if (duplicateId) {
      return { kind: "duplicate", paperId: duplicateId };
    }

    const resolution = await resolveOrCreatePaperInTransaction(
      tx,
      params.identity,
      params.metadata,
      { locksAcquired: true }
    );

    const existingLink = await tx.workspacePaper.findUnique({
      where: {
        workspaceId_paperId: {
          workspaceId: params.workspaceId,
          paperId: resolution.paper.id
        }
      },
      select: { paperId: true }
    });
    if (existingLink) {
      // A readable visible association was handled by findLibraryDuplicate
      // above. Any other existing link is archived or outside this user's read
      // scope; fail closed instead of revealing its id or reviving it silently.
      throw new Error("Paper is already associated with this Workspace");
    }

    const value = await params.publish(tx, {
      paper: resolution.paper,
      paperCreated: resolution.created,
      matchedBy: resolution.matchedBy
    });

    return {
      kind: "created",
      value,
      paperId: resolution.paper.id,
      paperCreated: resolution.created,
      matchedBy: resolution.matchedBy
    };
    })
  );
}

/**
 * Resolve a Paper for a Workspace without requiring the caller to split its
 * association write out of the identity transaction.
 *
 * `onWorkspaceDuplicate: "skip"` is the upload policy (an existing library row
 * wins and no association is written). `"reuse"` is the machine-ingest policy:
 * the existing Workspace Paper is returned so the caller can still upsert its
 * association, catalog row and analysis. In both modes the callback runs inside
 * the same transaction as the identity resolution.
 */
export async function withPaperForWorkspace<T>(params: {
  db: PrismaClient;
  workspaceId: string;
  /** Authenticated user for visibility-scoped duplicate matching. Omit for machine ingest. */
  userId?: string | null;
  identity: PaperIdentityInput;
  metadata: PaperCreateMetadata;
  onWorkspaceDuplicate: "skip" | "reuse";
  onResolved: (tx: Prisma.TransactionClient, resolution: WorkspacePaperResolution) => Promise<T>;
}): Promise<WorkspaceResolutionResult<T>> {
  return withUniqueRetry(() =>
    params.db.$transaction(async (tx) => {
    const canonical = canonicalizePaperIdentity(params.identity);
    if (!canonical.source) {
      throw new Error("Paper resolution requires a source");
    }
    await acquirePaperIdentityLocks(tx, canonical, params.workspaceId);

    const duplicateId = params.userId
      ? await findLibraryDuplicate(params.userId, params.workspaceId, canonical, tx)
      : await findWorkspacePaperDuplicate(params.workspaceId, canonical, tx);

    if (duplicateId) {
      if (params.onWorkspaceDuplicate === "skip") {
        return { kind: "duplicate", paperId: duplicateId };
      }
      const paper = await tx.paper.findUnique({
        where: { id: duplicateId },
        select: PAPER_RESOLUTION_SELECT
      });
      if (!paper) {
        throw new Error("Workspace duplicate points at a missing Paper");
      }
      const link = await tx.workspacePaper.findUnique({
        where: {
          workspaceId_paperId: { workspaceId: params.workspaceId, paperId: duplicateId }
        },
        select: { paperId: true }
      });
      const resolution: WorkspacePaperResolution = {
        paper,
        canonical,
        paperCreated: false,
        matchedBy: "workspace",
        workspaceDuplicate: true,
        associationExists: Boolean(link)
      };
      const value = await params.onResolved(tx, resolution);
      return { kind: "resolved", resolution, value };
    }

    const resolved = await resolveOrCreatePaperInTransaction(
      tx,
      params.identity,
      params.metadata,
      { locksAcquired: true }
    );
    const link = await tx.workspacePaper.findUnique({
      where: {
        workspaceId_paperId: { workspaceId: params.workspaceId, paperId: resolved.paper.id }
      },
      select: { paperId: true }
    });
    if (link && params.userId) {
      throw new Error("Paper is already associated with this Workspace");
    }

    const resolution: WorkspacePaperResolution = {
      paper: resolved.paper,
      canonical,
      paperCreated: resolved.created,
      matchedBy: resolved.matchedBy,
      workspaceDuplicate: false,
      associationExists: Boolean(link)
    };
    const value = await params.onResolved(tx, resolution);
    return { kind: "resolved", resolution, value };
    })
  );
}
