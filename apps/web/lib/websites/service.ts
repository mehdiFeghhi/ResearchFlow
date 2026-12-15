import { prisma } from "@paper-viewer/db";
import type { Prisma, WebsiteChangeStatus, WebsiteResource, WebsiteResourceType, WebsiteSnapshot } from "@prisma/client";
import { normalizeWebsiteUrl, WebsiteUrlError } from "@paper-viewer/core/websites";
import { recordAuditSafe } from "@/lib/audit";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import { fetchWebsiteSnapshot } from "./extract";
import {
  getWebsiteSessionInfo,
  recordWebsiteSessionOutcome,
  resolveWebsiteSessionForFetch
} from "./sessions";
import {
  classifyWebsiteChange,
  compareWebsiteMetadata,
  diffParagraphs,
  failureChangeStatus,
  normalizeWebsiteText,
  type WebsiteComparableSnapshot
} from "./diff";

const log = createLogger({ category: "EXTERNAL_INTEGRATIONS", subsystem: "INTEGRATIONS" });

const REFRESH_LEASE_MS = 60_000;

export class WebsiteError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "WebsiteError";
  }
}

type Db = Prisma.TransactionClient | typeof prisma;

type FetchedSnapshot = Awaited<ReturnType<typeof fetchWebsiteSnapshot>>;

function linksOf(snapshot: { links: unknown } | null | undefined): Array<{ url: string; text: string }> {
  return Array.isArray(snapshot?.links)
    ? (snapshot.links as unknown as Array<{ url?: unknown; text?: unknown }>)
        .filter((item) => item && typeof item.url === "string" && /^https?:\/\//i.test(item.url))
        .map((item) => ({ url: item.url as string, text: typeof item.text === "string" ? item.text : (item.url as string) }))
    : [];
}

function snapshotCreateData(
  snapshot: FetchedSnapshot,
  websiteId: string,
  workspaceId: string,
  version: number,
  changeStatus: WebsiteChangeStatus,
  comparedToVersion: number | null
): Prisma.WebsiteSnapshotUncheckedCreateInput {
  return {
    websiteId,
    workspaceId,
    version,
    requestedUrl: snapshot.requestedUrl,
    finalUrl: snapshot.finalUrl,
    httpStatus: snapshot.httpStatus,
    contentType: snapshot.contentType,
    title: snapshot.title,
    description: snapshot.description,
    author: snapshot.author,
    publishedAt: snapshot.publishedAt,
    language: snapshot.language,
    siteName: snapshot.siteName,
    textContent: snapshot.textContent,
    contentHash: snapshot.contentHash,
    byteLength: snapshot.byteLength,
    truncated: snapshot.truncated,
    extractor: snapshot.extractor,
    extractorVersion: snapshot.extractorVersion,
    links: snapshot.links as unknown as Prisma.InputJsonValue,
    embedBlocked: snapshot.embedBlocked,
    accessStatus: snapshot.accessStatus as WebsiteSnapshot["accessStatus"],
    extractionStatus: snapshot.extractionStatus,
    errorCode: snapshot.errorCode,
    etag: snapshot.etag,
    lastModified: snapshot.lastModified,
    changeStatus,
    comparedToVersion,
    fetchedAt: snapshot.fetchedAt
  };
}

function resourceReadableUpdate(snapshot: FetchedSnapshot) {
  return {
    title: snapshot.title,
    description: snapshot.description,
    author: snapshot.author,
    publishedAt: snapshot.publishedAt,
    language: snapshot.language,
    siteName: snapshot.siteName,
    resourceType: snapshot.resourceType as WebsiteResourceType,
    extractionStatus: snapshot.extractionStatus,
    accessStatus: snapshot.accessStatus,
    lastFetchedAt: snapshot.fetchedAt
  };
}

function comparableOf(snapshot: {
  extractionStatus: string;
  accessStatus: string;
  errorCode: string | null;
  httpStatus: number | null;
  textContent: string | null;
  title: string | null;
  description: string | null;
  author: string | null;
  publishedAt: Date | null;
  language: string | null;
  siteName: string | null;
}): WebsiteComparableSnapshot {
  return {
    extractionStatus: snapshot.extractionStatus as "READY" | "FAILED",
    accessStatus: snapshot.accessStatus as WebsiteComparableSnapshot["accessStatus"],
    errorCode: snapshot.errorCode,
    httpStatus: snapshot.httpStatus,
    textContent: snapshot.textContent,
    title: snapshot.title,
    description: snapshot.description,
    author: snapshot.author,
    publishedAt: snapshot.publishedAt,
    language: snapshot.language,
    siteName: snapshot.siteName
  };
}

export async function listWebsites(workspaceId: string, query?: string) {
  const q = query?.trim().slice(0, 120);
  return prisma.websiteResource.findMany({
    where: {
      workspaceId,
      ...(q
        ? {
            OR: [
              { title: { contains: q, mode: "insensitive" } },
              { domain: { contains: q, mode: "insensitive" } },
              { normalizedUrl: { contains: q, mode: "insensitive" } }
            ]
          }
        : {})
    },
    orderBy: { updatedAt: "desc" },
    take: 100,
    select: {
      id: true,
      workspaceId: true,
      title: true,
      domain: true,
      normalizedUrl: true,
      resourceType: true,
      extractionStatus: true,
      accessStatus: true,
      currentVersion: true,
      lastFetchedAt: true,
      lastCheckedAt: true,
      lastChangeStatus: true,
      updatedAt: true
    }
  });
}

function serializeSnapshot(snapshot: WebsiteSnapshot) {
  return {
    id: snapshot.id,
    version: snapshot.version,
    requestedUrl: snapshot.requestedUrl,
    finalUrl: snapshot.finalUrl,
    httpStatus: snapshot.httpStatus,
    contentType: snapshot.contentType,
    title: snapshot.title,
    description: snapshot.description,
    author: snapshot.author,
    publishedAt: snapshot.publishedAt?.toISOString() ?? null,
    language: snapshot.language,
    siteName: snapshot.siteName,
    textContent: snapshot.textContent,
    contentHash: snapshot.contentHash,
    byteLength: snapshot.byteLength,
    truncated: snapshot.truncated,
    extractor: snapshot.extractor,
    extractorVersion: snapshot.extractorVersion,
    links: linksOf(snapshot),
    embedBlocked: snapshot.embedBlocked,
    accessStatus: snapshot.accessStatus,
    extractionStatus: snapshot.extractionStatus,
    errorCode: snapshot.errorCode,
    etag: snapshot.etag,
    lastModified: snapshot.lastModified,
    changeStatus: snapshot.changeStatus,
    comparedToVersion: snapshot.comparedToVersion,
    fetchedAt: snapshot.fetchedAt.toISOString()
  };
}

export async function getWebsiteDetail(input: {
  workspaceId: string;
  userId: string;
  websiteId: string;
  snapshotId?: string | null;
}) {
  const resource = await prisma.websiteResource.findFirst({
    where: { id: input.websiteId, workspaceId: input.workspaceId }
  });
  if (!resource) return null;

  const [snapshotRows, annotations, readingState, reports, session] = await Promise.all([
    prisma.websiteSnapshot.findMany({
      where: { websiteId: resource.id, workspaceId: input.workspaceId },
      orderBy: { version: "desc" },
      take: 100
    }),
    prisma.websiteAnnotation.findMany({
      where: {
        websiteId: resource.id,
        workspaceId: input.workspaceId,
        OR: [{ visibility: "WORKSPACE" }, { userId: input.userId }]
      },
      orderBy: { createdAt: "desc" },
      take: 100
    }),
    prisma.websiteReadingState.findUnique({
      where: { websiteId_userId: { websiteId: resource.id, userId: input.userId } }
    }),
    prisma.readingReport.findMany({
      where: {
        workspaceId: input.workspaceId,
        subjectType: "WEBSITE",
        subjectId: resource.id,
        archivedAt: null
      },
      orderBy: { updatedAt: "desc" },
      take: 30,
      select: {
        id: true,
        title: true,
        status: true,
        visibility: true,
        authorNameSnapshot: true,
        subjectSnapshotId: true,
        updatedAt: true
      }
    }),
    getWebsiteSessionInfo({
      workspaceId: input.workspaceId,
      userId: input.userId,
      normalizedUrl: resource.normalizedUrl
    })
  ]);

  const byVersion = new Map(snapshotRows.map((row) => [row.version, row] as const));
  const byId = new Map(snapshotRows.map((row) => [row.id, row] as const));
  const currentRow = byVersion.get(resource.currentVersion) ?? snapshotRows.find((row) => row.extractionStatus === "READY") ?? snapshotRows[0] ?? null;
  const latestAttemptRow = snapshotRows[0] ?? null;
  let selectedRow: WebsiteSnapshot | null = currentRow;
  if (input.snapshotId) {
    selectedRow = byId.get(input.snapshotId) ?? null;
    if (!selectedRow) {
      const extra = await prisma.websiteSnapshot.findFirst({
        where: { id: input.snapshotId, websiteId: resource.id, workspaceId: input.workspaceId }
      });
      selectedRow = extra;
      if (!selectedRow) throw new WebsiteError(404, "SNAPSHOT_NOT_FOUND", "Snapshot not found for this website");
    }
  }

  const snapshotVersionFor = (snapshotId: string | null): number | null => {
    if (!snapshotId) return null;
    return byId.get(snapshotId)?.version ?? null;
  };

  return {
    resource: {
      id: resource.id,
      workspaceId: resource.workspaceId,
      url: resource.url,
      normalizedUrl: resource.normalizedUrl,
      title: resource.title,
      domain: resource.domain,
      resourceType: resource.resourceType,
      description: resource.description,
      author: resource.author,
      publishedAt: resource.publishedAt?.toISOString() ?? null,
      language: resource.language,
      siteName: resource.siteName,
      currentVersion: resource.currentVersion,
      extractionStatus: resource.extractionStatus,
      accessStatus: resource.accessStatus,
      lastFetchedAt: resource.lastFetchedAt?.toISOString() ?? null,
      lastCheckedAt: resource.lastCheckedAt?.toISOString() ?? null,
      lastChangeStatus: resource.lastChangeStatus,
      lastRefreshError: resource.lastRefreshError,
      createdByName: resource.createdByNameSnapshot,
      createdAt: resource.createdAt.toISOString(),
      updatedAt: resource.updatedAt.toISOString()
    },
    selectedSnapshotId: selectedRow?.id ?? null,
    isHistorical: selectedRow !== null && selectedRow.version !== resource.currentVersion,
    snapshot: selectedRow ? serializeSnapshot(selectedRow) : null,
    latestAttempt: latestAttemptRow
      ? {
          id: latestAttemptRow.id,
          version: latestAttemptRow.version,
          fetchedAt: latestAttemptRow.fetchedAt.toISOString(),
          extractionStatus: latestAttemptRow.extractionStatus,
          httpStatus: latestAttemptRow.httpStatus,
          errorCode: latestAttemptRow.errorCode,
          changeStatus: latestAttemptRow.changeStatus,
          comparedToVersion: latestAttemptRow.comparedToVersion
        }
      : null,
    snapshots: snapshotRows.map((item) => ({
      id: item.id,
      version: item.version,
      fetchedAt: item.fetchedAt.toISOString(),
      extractionStatus: item.extractionStatus,
      httpStatus: item.httpStatus,
      errorCode: item.errorCode,
      changeStatus: item.changeStatus,
      comparedToVersion: item.comparedToVersion,
      contentHash: item.contentHash,
      title: item.title,
      byteLength: item.byteLength,
      isCurrent: item.version === resource.currentVersion,
      isSelected: selectedRow?.id === item.id
    })),
    annotations: annotations.map((annotation) => ({
      id: annotation.id,
      quote: annotation.quote,
      note: annotation.note,
      visibility: annotation.visibility,
      snapshotId: annotation.snapshotId,
      snapshotVersion: snapshotVersionFor(annotation.snapshotId),
      userName: annotation.userNameSnapshot,
      createdAt: annotation.createdAt.toISOString(),
      isOwner: annotation.userId === input.userId
    })),
    reports: reports.map((report) => ({
      id: report.id,
      title: report.title,
      status: report.status,
      visibility: report.visibility,
      authorName: report.authorNameSnapshot,
      snapshotId: report.subjectSnapshotId,
      snapshotVersion: snapshotVersionFor(report.subjectSnapshotId),
      updatedAt: report.updatedAt.toISOString()
    })),
    readingState: readingState
      ? {
          progress: readingState.progress,
          scrollOffset: readingState.scrollOffset,
          lastSnapshotId: readingState.lastSnapshotId,
          updatedAt: readingState.updatedAt.toISOString()
        }
      : null,
    session
  };
}

export type WebsiteDetail = NonNullable<Awaited<ReturnType<typeof getWebsiteDetail>>>;

export async function addWebsite(input: {
  workspaceId: string;
  actor: { id: string; name: string | null };
  url: string;
}): Promise<{ websiteId: string; created: boolean; detail: WebsiteDetail }> {
  let normalized: ReturnType<typeof normalizeWebsiteUrl>;
  try {
    normalized = normalizeWebsiteUrl(input.url);
  } catch (error) {
    throw new WebsiteError(400, "INVALID_URL", error instanceof WebsiteUrlError ? error.message : "Invalid URL");
  }
  const existing = await prisma.websiteResource.findUnique({
    where: { workspaceId_normalizedUrl: { workspaceId: input.workspaceId, normalizedUrl: normalized.normalizedUrl } }
  });
  if (existing) {
    const detail = await getWebsiteDetail({ workspaceId: input.workspaceId, userId: input.actor.id, websiteId: existing.id });
    if (!detail) throw new WebsiteError(404, "NOT_FOUND", "Website not found");
    return { websiteId: existing.id, created: false, detail };
  }

  const sessionHeader = await resolveWebsiteSessionForFetch({
    workspaceId: input.workspaceId,
    userId: input.actor.id,
    normalizedUrl: normalized.normalizedUrl
  });
  const snapshot = await fetchWebsiteSnapshot(normalized.normalizedUrl, { sessionHeader });
  await recordWebsiteSessionOutcome({
    workspaceId: input.workspaceId,
    userId: input.actor.id,
    normalizedUrl: normalized.normalizedUrl,
    used: sessionHeader !== null,
    accessStatus: snapshot.accessStatus,
    httpStatus: snapshot.httpStatus
  });
  const initialChangeStatus: WebsiteChangeStatus =
    snapshot.extractionStatus === "READY" ? "INITIAL" : failureChangeStatus(snapshot);
  const created = await prisma.$transaction(async (tx) => {
    const resource = await tx.websiteResource.create({
      data: {
        workspaceId: input.workspaceId,
        url: normalized.url,
        normalizedUrl: normalized.normalizedUrl,
        title: snapshot.extractionStatus === "READY" ? snapshot.title : normalized.domain,
        domain: normalized.domain,
        resourceType: snapshot.resourceType as WebsiteResourceType,
        description: snapshot.description,
        author: snapshot.author,
        publishedAt: snapshot.publishedAt,
        language: snapshot.language,
        siteName: snapshot.siteName,
        extractionStatus: snapshot.extractionStatus,
        accessStatus: snapshot.accessStatus,
        lastFetchedAt: snapshot.fetchedAt,
        lastCheckedAt: snapshot.fetchedAt,
        lastChangeStatus: initialChangeStatus,
        lastRefreshError: snapshot.errorCode,
        currentVersion: 1,
        createdById: input.actor.id,
        createdByNameSnapshot: (input.actor.name ?? input.actor.id).slice(0, 200)
      }
    });
    const snap = await tx.websiteSnapshot.create({
      data: snapshotCreateData(snapshot, resource.id, input.workspaceId, 1, initialChangeStatus, null)
    });
    return { resource, snap };
  });

  await recordAuditSafe({
    workspaceId: input.workspaceId,
    workspaceName: "Workspace website research",
    actor: input.actor,
    action: "WEBSITE_ADDED",
    targetType: "WebsiteResource",
    targetId: created.resource.id,
    metadata: {
      domain: normalized.domain,
      extractionStatus: snapshot.extractionStatus,
      accessStatus: snapshot.accessStatus,
      changeStatus: initialChangeStatus
    },
    outcome: snapshot.extractionStatus === "READY" ? "SUCCESS" : "FAILURE",
    errorCode: snapshot.errorCode,
    subsystem: "RESEARCH_RESOURCES"
  });
  log.info(LOG_EVENTS.WEBSITE_RESOURCE_CREATED, {
    message: "Website resource created",
    userId: input.actor.id,
    workspaceId: input.workspaceId,
    resourceType: "WebsiteResource",
    resourceId: created.resource.id,
    outcome: snapshot.extractionStatus === "READY" ? "SUCCESS" : "FAILURE",
    metadata: {
      domain: normalized.domain,
      extractionStatus: snapshot.extractionStatus,
      accessStatus: snapshot.accessStatus,
      changeStatus: initialChangeStatus,
      version: 1
    }
  });
  const detail = await getWebsiteDetail({ workspaceId: input.workspaceId, userId: input.actor.id, websiteId: created.resource.id });
  if (!detail) throw new WebsiteError(500, "CREATE_FAILED", "Website could not be loaded");
  return { websiteId: created.resource.id, created: true, detail };
}

function syntheticUnchangedSnapshot(stub: FetchedSnapshot, previous: WebsiteSnapshot): FetchedSnapshot {
  return {
    ...stub,
    title: previous.title ?? stub.title,
    description: previous.description,
    author: previous.author,
    publishedAt: previous.publishedAt,
    language: previous.language,
    siteName: previous.siteName,
    textContent: previous.textContent,
    contentHash: previous.contentHash,
    byteLength: previous.byteLength ?? stub.byteLength,
    truncated: previous.truncated,
    extractor: previous.extractor ?? stub.extractor,
    extractorVersion: previous.extractorVersion ?? stub.extractorVersion,
    links: linksOf(previous),
    embedBlocked: previous.embedBlocked,
    extractionStatus: previous.extractionStatus,
    accessStatus: previous.accessStatus,
    errorCode: null,
    resourceType: stub.resourceType,
    etag: stub.etag ?? previous.etag,
    lastModified: stub.lastModified ?? previous.lastModified,
    notModified: true
  };
}

export async function refreshWebsite(input: {
  workspaceId: string;
  actor: { id: string; name: string | null };
  websiteId: string;
  signal?: AbortSignal | undefined;
}): Promise<WebsiteDetail> {
  const initial = await prisma.websiteResource.findFirst({
    where: { id: input.websiteId, workspaceId: input.workspaceId }
  });
  if (!initial) throw new WebsiteError(404, "NOT_FOUND", "Website not found");

  const now = new Date();
  const leaseUntil = new Date(now.getTime() + REFRESH_LEASE_MS);
  const leased = await prisma.websiteResource.updateMany({
    where: {
      id: input.websiteId,
      workspaceId: input.workspaceId,
      OR: [{ refreshLeaseUntil: null }, { refreshLeaseUntil: { lt: now } }]
    },
    data: { refreshLeaseUntil: leaseUntil }
  });
  if (leased.count !== 1) {
    throw new WebsiteError(409, "REFRESH_IN_PROGRESS", "A refresh is already in progress for this website");
  }

  try {
    const resource = await prisma.websiteResource.findFirst({
      where: { id: input.websiteId, workspaceId: input.workspaceId }
    });
    if (!resource) throw new WebsiteError(404, "NOT_FOUND", "Website not found");

    const [previous, latestAny] = await Promise.all([
      prisma.websiteSnapshot.findFirst({
        where: { websiteId: resource.id, workspaceId: input.workspaceId, extractionStatus: "READY" },
        orderBy: { version: "desc" }
      }),
      prisma.websiteSnapshot.findFirst({
        where: { websiteId: resource.id, workspaceId: input.workspaceId },
        orderBy: { version: "desc" },
        select: { version: true }
      })
    ]);
    const newVersion = (latestAny?.version ?? 0) + 1;

    const sessionHeader = await resolveWebsiteSessionForFetch({
      workspaceId: input.workspaceId,
      userId: input.actor.id,
      normalizedUrl: resource.normalizedUrl
    });
    const rawSnapshot = await fetchWebsiteSnapshot(resource.normalizedUrl, {
      signal: input.signal,
      etag: previous?.etag,
      lastModified: previous?.lastModified,
      sessionHeader
    });
    await recordWebsiteSessionOutcome({
      workspaceId: input.workspaceId,
      userId: input.actor.id,
      normalizedUrl: resource.normalizedUrl,
      used: sessionHeader !== null,
      accessStatus: rawSnapshot.accessStatus,
      httpStatus: rawSnapshot.httpStatus
    });
    const effective =
      rawSnapshot.notModified && previous
        ? syntheticUnchangedSnapshot(rawSnapshot, previous)
        : rawSnapshot;
    const changeStatus: WebsiteChangeStatus = classifyWebsiteChange({
      previous: previous ? comparableOf(previous) : null,
      next: comparableOf(effective),
      notModified: effective.notModified
    });
    const comparedToVersion = previous?.version ?? null;
    const readable = effective.extractionStatus === "READY" && Boolean(effective.textContent && effective.textContent.trim().length > 0);

    await prisma.$transaction(async (tx) => {
      await tx.websiteSnapshot.create({
        data: snapshotCreateData(effective, resource.id, input.workspaceId, newVersion, changeStatus, comparedToVersion)
      });
      if (readable) {
        await tx.websiteResource.update({
          where: { id: resource.id },
          data: {
            ...resourceReadableUpdate(effective),
            currentVersion: newVersion,
            lastCheckedAt: effective.fetchedAt,
            lastChangeStatus: changeStatus,
            lastRefreshError: null,
            refreshLeaseUntil: null
          }
        });
      } else {
        // Preserve the last readable snapshot pointer and metadata. The failed
        // attempt remains in immutable snapshot history and on lastChangeStatus.
        await tx.websiteResource.update({
          where: { id: resource.id },
          data: {
            lastCheckedAt: effective.fetchedAt,
            lastChangeStatus: changeStatus,
            lastRefreshError: effective.errorCode ?? "extraction_failed",
            accessStatus: effective.accessStatus,
            refreshLeaseUntil: null
          }
        });
      }
    });

    await recordAuditSafe({
      workspaceId: input.workspaceId,
      workspaceName: "Workspace website research",
      actor: input.actor,
      action: "WEBSITE_REFRESHED",
      targetType: "WebsiteResource",
      targetId: resource.id,
      metadata: {
        version: newVersion,
        previousVersion: comparedToVersion,
        changeStatus,
        extractionStatus: effective.extractionStatus,
        accessStatus: effective.accessStatus
      },
      outcome: readable ? "SUCCESS" : "FAILURE",
      errorCode: effective.errorCode,
      subsystem: "RESEARCH_RESOURCES"
    });
    log.info(readable ? LOG_EVENTS.WEBSITE_SNAPSHOT_FETCHED : LOG_EVENTS.WEBSITE_FETCH_FAILED, {
      message: readable ? "Website snapshot refreshed" : "Website snapshot refresh failed",
      userId: input.actor.id,
      workspaceId: input.workspaceId,
      resourceType: "WebsiteResource",
      resourceId: resource.id,
      outcome: readable ? "SUCCESS" : "FAILURE",
      metadata: {
        version: newVersion,
        changeStatus,
        extractionStatus: effective.extractionStatus,
        accessStatus: effective.accessStatus
      }
    });
    const detail = await getWebsiteDetail({ workspaceId: input.workspaceId, userId: input.actor.id, websiteId: resource.id });
    if (!detail) throw new WebsiteError(500, "REFRESH_FAILED", "Website could not be loaded");
    return detail;
  } finally {
    await prisma.websiteResource
      .updateMany({
        where: { id: input.websiteId, workspaceId: input.workspaceId, refreshLeaseUntil: leaseUntil },
        data: { refreshLeaseUntil: null }
      })
      .catch(() => undefined);
  }
}

export async function compareWebsiteSnapshots(input: {
  workspaceId: string;
  websiteId: string;
  fromVersion?: number | null | undefined;
  toVersion?: number | null | undefined;
}) {
  const resource = await prisma.websiteResource.findFirst({
    where: { id: input.websiteId, workspaceId: input.workspaceId }
  });
  if (!resource) throw new WebsiteError(404, "NOT_FOUND", "Website not found");
  const snapshots = await prisma.websiteSnapshot.findMany({
    where: { websiteId: resource.id, workspaceId: input.workspaceId },
    orderBy: { version: "desc" },
    take: 200
  });
  if (snapshots.length < 2) {
    throw new WebsiteError(400, "COMPARISON_UNAVAILABLE", "At least two snapshots are required for comparison");
  }
  const toSnapshot = input.toVersion
    ? snapshots.find((row) => row.version === input.toVersion)
    : snapshots.find((row) => row.version === resource.currentVersion) ?? snapshots[0];
  if (!toSnapshot) throw new WebsiteError(404, "SNAPSHOT_NOT_FOUND", "Target snapshot not found");
  const older = snapshots.filter((row) => row.version < toSnapshot.version);
  const fromSnapshot = input.fromVersion
    ? snapshots.find((row) => row.version === input.fromVersion)
    : older.find((row) => row.extractionStatus === "READY" && toSnapshot.extractionStatus === "READY") ?? older[0];
  if (!fromSnapshot) throw new WebsiteError(404, "SNAPSHOT_NOT_FOUND", "Base snapshot not found");
  if (fromSnapshot.id === toSnapshot.id) {
    throw new WebsiteError(400, "COMPARISON_SAME_VERSION", "Choose two different snapshot versions");
  }

  const metadataChanges = compareWebsiteMetadata(comparableOf(fromSnapshot), comparableOf(toSnapshot));
  const textComparable =
    fromSnapshot.extractionStatus === "READY" &&
    toSnapshot.extractionStatus === "READY" &&
    fromSnapshot.textContent !== null &&
    toSnapshot.textContent !== null;
  const diff = textComparable
    ? diffParagraphs(fromSnapshot.textContent, toSnapshot.textContent)
    : {
        segments: [],
        stats: { paragraphsAdded: 0, paragraphsRemoved: 0, paragraphsUnchanged: 0, truncated: false }
      };
  const contentSame = textComparable
    ? normalizeWebsiteText(fromSnapshot.textContent) === normalizeWebsiteText(toSnapshot.textContent)
    : null;
  return {
    websiteId: resource.id,
    from: {
      id: fromSnapshot.id,
      version: fromSnapshot.version,
      fetchedAt: fromSnapshot.fetchedAt.toISOString(),
      extractionStatus: fromSnapshot.extractionStatus,
      accessStatus: fromSnapshot.accessStatus,
      httpStatus: fromSnapshot.httpStatus,
      errorCode: fromSnapshot.errorCode,
      contentHash: fromSnapshot.contentHash,
      title: fromSnapshot.title,
      changeStatus: fromSnapshot.changeStatus
    },
    to: {
      id: toSnapshot.id,
      version: toSnapshot.version,
      fetchedAt: toSnapshot.fetchedAt.toISOString(),
      extractionStatus: toSnapshot.extractionStatus,
      accessStatus: toSnapshot.accessStatus,
      httpStatus: toSnapshot.httpStatus,
      errorCode: toSnapshot.errorCode,
      contentHash: toSnapshot.contentHash,
      title: toSnapshot.title,
      changeStatus: toSnapshot.changeStatus
    },
    textComparable,
    contentSame,
    unavailableReason: textComparable
      ? null
      : fromSnapshot.extractionStatus !== "READY"
        ? "from_snapshot_unavailable"
        : toSnapshot.extractionStatus !== "READY"
          ? "to_snapshot_unavailable"
          : "text_unavailable",
    metadataChanges,
    diff
  };
}

export type WebsiteComparison = Awaited<ReturnType<typeof compareWebsiteSnapshots>>;

async function assertWebsiteInWorkspace(websiteId: string, workspaceId: string): Promise<WebsiteResource> {
  const resource = await prisma.websiteResource.findFirst({ where: { id: websiteId, workspaceId } });
  if (!resource) throw new WebsiteError(404, "NOT_FOUND", "Website not found");
  return resource;
}

export async function createWebsiteAnnotation(input: {
  workspaceId: string;
  websiteId: string;
  actor: { id: string; name: string | null; email: string };
  quote: string;
  note?: string;
  visibility?: "PERSONAL" | "WORKSPACE";
  snapshotId?: string | null;
}) {
  const resource = await assertWebsiteInWorkspace(input.websiteId, input.workspaceId);
  const quote = input.quote.trim();
  const note = (input.note ?? "").trim();
  if (quote.length < 1 || quote.length > 2000) throw new WebsiteError(400, "INVALID_QUOTE", "Quote must be 1-2000 characters");
  if (note.length > 4000) throw new WebsiteError(400, "INVALID_NOTE", "Note is too long");
  const visibility = input.visibility === "WORKSPACE" ? "WORKSPACE" : "PERSONAL";
  let snapshotId: string | null = null;
  if (input.snapshotId) {
    const snap = await prisma.websiteSnapshot.findFirst({
      where: { id: input.snapshotId, websiteId: resource.id, workspaceId: input.workspaceId },
      select: { id: true }
    });
    if (!snap) throw new WebsiteError(400, "INVALID_SNAPSHOT", "Snapshot does not belong to this website");
    snapshotId = snap.id;
  } else {
    const latest = await prisma.websiteSnapshot.findFirst({
      where: { websiteId: resource.id, extractionStatus: "READY" },
      orderBy: { version: "desc" },
      select: { id: true }
    });
    snapshotId = latest?.id ?? null;
  }
  const row = await prisma.websiteAnnotation.create({
    data: {
      workspaceId: input.workspaceId,
      websiteId: resource.id,
      snapshotId,
      userId: input.actor.id,
      userNameSnapshot: (input.actor.name ?? input.actor.email).slice(0, 200),
      quote,
      note,
      visibility
    }
  });
  log.info(LOG_EVENTS.WEBSITE_ANNOTATION_SAVED, {
    message: "Website annotation saved",
    userId: input.actor.id,
    workspaceId: input.workspaceId,
    resourceType: "WebsiteResource",
    resourceId: resource.id,
    metadata: { annotationId: row.id, visibility }
  });
  return {
    id: row.id,
    quote: row.quote,
    note: row.note,
    visibility: row.visibility,
    snapshotId: row.snapshotId,
    userName: row.userNameSnapshot,
    createdAt: row.createdAt.toISOString(),
    isOwner: true
  };
}

export async function deleteWebsiteAnnotation(input: {
  workspaceId: string;
  websiteId: string;
  annotationId: string;
  userId: string;
}) {
  const annotation = await prisma.websiteAnnotation.findFirst({
    where: { id: input.annotationId, websiteId: input.websiteId, workspaceId: input.workspaceId }
  });
  if (!annotation) throw new WebsiteError(404, "NOT_FOUND", "Annotation not found");
  if (annotation.userId !== input.userId) throw new WebsiteError(403, "FORBIDDEN", "Only the annotation owner can delete it");
  await prisma.websiteAnnotation.delete({ where: { id: annotation.id } });
  return { ok: true };
}

export async function saveWebsiteReadingProgress(input: {
  workspaceId: string;
  websiteId: string;
  userId: string;
  progress: number;
  scrollOffset: number;
  snapshotId?: string | null;
}) {
  const resource = await assertWebsiteInWorkspace(input.websiteId, input.workspaceId);
  if (!Number.isFinite(input.progress) || !Number.isFinite(input.scrollOffset)) {
    throw new WebsiteError(400, "INVALID_PROGRESS", "Progress values must be numeric");
  }
  const progress = Math.min(1, Math.max(0, input.progress));
  const scrollOffset = Math.min(50_000_000, Math.max(0, input.scrollOffset));
  let snapshotId: string | null = null;
  if (input.snapshotId) {
    const snap = await prisma.websiteSnapshot.findFirst({
      where: { id: input.snapshotId, websiteId: resource.id, workspaceId: input.workspaceId },
      select: { id: true }
    });
    if (!snap) throw new WebsiteError(400, "INVALID_SNAPSHOT", "Snapshot does not belong to this website");
    snapshotId = snap.id;
  }
  const row = await prisma.websiteReadingState.upsert({
    where: { websiteId_userId: { websiteId: resource.id, userId: input.userId } },
    update: { progress, scrollOffset, lastSnapshotId: snapshotId },
    create: {
      workspaceId: input.workspaceId,
      websiteId: resource.id,
      userId: input.userId,
      progress,
      scrollOffset,
      lastSnapshotId: snapshotId
    }
  });
  return { progress: row.progress, scrollOffset: row.scrollOffset, updatedAt: row.updatedAt.toISOString() };
}

export async function updateWebsiteResourceType(input: {
  workspaceId: string;
  websiteId: string;
  resourceType: string;
}) {
  const allowed = ["ARTICLE", "DOCUMENTATION", "REPOSITORY", "BLOG", "PORTAL", "DYNAMIC_APP", "OTHER"];
  if (!allowed.includes(input.resourceType)) throw new WebsiteError(400, "INVALID_TYPE", "Unsupported resource type");
  await assertWebsiteInWorkspace(input.websiteId, input.workspaceId);
  return prisma.websiteResource.update({
    where: { id: input.websiteId },
    data: { resourceType: input.resourceType as WebsiteResourceType }
  });
}

// Keep a local alias used by tests/type users that referred to WebsiteSnapshot.
export type { WebsiteSnapshot };
void (undefined as unknown as Db);
