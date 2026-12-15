import { prisma } from "@paper-viewer/db";
import type { Prisma, WebsiteResource, WebsiteResourceType } from "@prisma/client";
import { normalizeWebsiteUrl, WebsiteUrlError } from "@paper-viewer/core/websites";
import { recordAuditSafe } from "@/lib/audit";
import { createLogger } from "@/lib/logging/logger";
import { LOG_EVENTS } from "@/lib/logging/types";
import { fetchWebsiteSnapshot } from "./extract";

const log = createLogger({ category: "EXTERNAL_INTEGRATIONS", subsystem: "INTEGRATIONS" });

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

function snapshotCreateData(snapshot: Awaited<ReturnType<typeof fetchWebsiteSnapshot>>, websiteId: string, workspaceId: string, version: number) {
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
    extractionStatus: snapshot.extractionStatus,
    errorCode: snapshot.errorCode,
    fetchedAt: snapshot.fetchedAt
  };
}

function resourceUpdateData(snapshot: Awaited<ReturnType<typeof fetchWebsiteSnapshot>>) {
  return {
    title: snapshot.extractionStatus === "READY" ? snapshot.title : snapshot.domain,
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

function detailSelect() {
  return {
    resource: true,
    latestSnapshot: null as never,
    snapshots: [] as never[],
    annotations: [] as never[],
    readingState: null as never
  };
}
void detailSelect;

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
      updatedAt: true
    }
  });
}

export async function getWebsiteDetail(input: { workspaceId: string; userId: string; websiteId: string }) {
  const resource = await prisma.websiteResource.findFirst({
    where: { id: input.websiteId, workspaceId: input.workspaceId }
  });
  if (!resource) return null;
  const [snapshot, snapshots, annotations, readingState] = await Promise.all([
    prisma.websiteSnapshot.findFirst({
      where: { websiteId: resource.id, version: resource.currentVersion },
      orderBy: { version: "desc" }
    }) ?? prisma.websiteSnapshot.findFirst({ where: { websiteId: resource.id }, orderBy: { version: "desc" } }),
    prisma.websiteSnapshot.findMany({
      where: { websiteId: resource.id },
      orderBy: { version: "desc" },
      take: 10,
      select: { id: true, version: true, fetchedAt: true, extractionStatus: true, httpStatus: true, errorCode: true }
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
    })
  ]);
  const links = Array.isArray(snapshot?.links)
    ? (snapshot.links as unknown as Array<{ url?: unknown; text?: unknown }>)
        .filter((item) => item && typeof item.url === "string" && /^https?:\/\//i.test(item.url))
        .map((item) => ({ url: item.url as string, text: typeof item.text === "string" ? item.text : item.url as string }))
    : [];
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
      createdByName: resource.createdByNameSnapshot,
      createdAt: resource.createdAt.toISOString(),
      updatedAt: resource.updatedAt.toISOString()
    },
    snapshot: snapshot
      ? {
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
          links,
          embedBlocked: snapshot.embedBlocked,
          extractionStatus: snapshot.extractionStatus,
          errorCode: snapshot.errorCode,
          fetchedAt: snapshot.fetchedAt.toISOString()
        }
      : null,
    snapshots: snapshots.map((item) => ({
      id: item.id,
      version: item.version,
      fetchedAt: item.fetchedAt.toISOString(),
      extractionStatus: item.extractionStatus,
      httpStatus: item.httpStatus,
      errorCode: item.errorCode
    })),
    annotations: annotations.map((annotation) => ({
      id: annotation.id,
      quote: annotation.quote,
      note: annotation.note,
      visibility: annotation.visibility,
      snapshotId: annotation.snapshotId,
      userName: annotation.userNameSnapshot,
      createdAt: annotation.createdAt.toISOString(),
      isOwner: annotation.userId === input.userId
    })),
    readingState: readingState
      ? {
          progress: readingState.progress,
          scrollOffset: readingState.scrollOffset,
          lastSnapshotId: readingState.lastSnapshotId,
          updatedAt: readingState.updatedAt.toISOString()
        }
      : null
  };
}

export type WebsiteDetail = NonNullable<Awaited<ReturnType<typeof getWebsiteDetail>>>;

async function insertSnapshotAndUpdate(
  db: Db,
  workspaceId: string,
  resource: WebsiteResource,
  snapshot: Awaited<ReturnType<typeof fetchWebsiteSnapshot>>,
  version: number
) {
  const snap = await db.websiteSnapshot.create({
    data: snapshotCreateData(snapshot, resource.id, workspaceId, version)
  });
  const updated = await db.websiteResource.update({
    where: { id: resource.id },
    data: { ...resourceUpdateData(snapshot), currentVersion: version }
  });
  return { snap, updated };
}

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

  const snapshot = await fetchWebsiteSnapshot(normalized.normalizedUrl);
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
        currentVersion: 1,
        createdById: input.actor.id,
        createdByNameSnapshot: (input.actor.name ?? input.actor.id).slice(0, 200)
      }
    });
    const snap = await tx.websiteSnapshot.create({
      data: snapshotCreateData(snapshot, resource.id, input.workspaceId, 1)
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
    metadata: { domain: normalized.domain, extractionStatus: snapshot.extractionStatus, accessStatus: snapshot.accessStatus },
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
    metadata: { domain: normalized.domain, extractionStatus: snapshot.extractionStatus, accessStatus: snapshot.accessStatus, version: 1 }
  });
  const detail = await getWebsiteDetail({ workspaceId: input.workspaceId, userId: input.actor.id, websiteId: created.resource.id });
  if (!detail) throw new WebsiteError(500, "CREATE_FAILED", "Website could not be loaded");
  return { websiteId: created.resource.id, created: true, detail };
}

export async function refreshWebsite(input: {
  workspaceId: string;
  actor: { id: string; name: string | null };
  websiteId: string;
}): Promise<WebsiteDetail> {
  const resource = await prisma.websiteResource.findFirst({
    where: { id: input.websiteId, workspaceId: input.workspaceId }
  });
  if (!resource) throw new WebsiteError(404, "NOT_FOUND", "Website not found");
  const snapshot = await fetchWebsiteSnapshot(resource.normalizedUrl);
  const version = resource.currentVersion + 1;
  await prisma.$transaction(async (tx) => {
    await insertSnapshotAndUpdate(tx, input.workspaceId, resource, snapshot, version);
  });
  await recordAuditSafe({
    workspaceId: input.workspaceId,
    workspaceName: "Workspace website research",
    actor: input.actor,
    action: "WEBSITE_REFRESHED",
    targetType: "WebsiteResource",
    targetId: resource.id,
    metadata: { version, extractionStatus: snapshot.extractionStatus, accessStatus: snapshot.accessStatus },
    outcome: snapshot.extractionStatus === "READY" ? "SUCCESS" : "FAILURE",
    errorCode: snapshot.errorCode,
    subsystem: "RESEARCH_RESOURCES"
  });
  log.info(LOG_EVENTS.WEBSITE_SNAPSHOT_FETCHED, {
    message: "Website snapshot refreshed",
    userId: input.actor.id,
    workspaceId: input.workspaceId,
    resourceType: "WebsiteResource",
    resourceId: resource.id,
    outcome: snapshot.extractionStatus === "READY" ? "SUCCESS" : "FAILURE",
    metadata: { version, extractionStatus: snapshot.extractionStatus, accessStatus: snapshot.accessStatus }
  });
  const detail = await getWebsiteDetail({ workspaceId: input.workspaceId, userId: input.actor.id, websiteId: resource.id });
  if (!detail) throw new WebsiteError(500, "REFRESH_FAILED", "Website could not be loaded");
  return detail;
}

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
      where: { websiteId: resource.id },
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
