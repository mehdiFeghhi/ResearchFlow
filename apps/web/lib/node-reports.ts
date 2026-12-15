import { prisma } from "@paper-viewer/db";
import {
  isJourneyEntityType,
  type JourneyEntityTypeValue
} from "@paper-viewer/core/journey";
import type { WorkspaceRole } from "@paper-viewer/core/permissions";
import { canEditResearchOutput } from "@paper-viewer/core/research-outputs";
import {
  ResearchOutputError,
  buildResearchOutputVisibilityWhere,
  getReadingReport,
  listReadingReports,
  nodeReportSubjectAccessible,
  type ReadingReportDto
} from "./research-outputs";

/**
 * Per-Node report bundle over the canonical ReadingReport model.
 *
 * PAPER nodes reuse `paperId` and legacy paper-linked reports; other families
 * use the validated `subjectType` / `subjectId` anchor. REPORT nodes are the
 * canonical ReadingReport itself. Authorization reuses the existing D-02
 * visibility and ResearchOutput predicates — no parallel permission system.
 */
export type NodeReportBundleDto = {
  entityType: JourneyEntityTypeValue;
  entityId: string;
  reports: ReadingReportDto[];
  canCreate: boolean;
};

export type NodeReportReportDto = ReadingReportDto & {
  permissions: { canEdit: boolean; canPublish: boolean; canManage: boolean };
};

export async function getNodeReportBundle(input: {
  workspaceId: string;
  viewerId: string;
  role: WorkspaceRole;
  entityType: string;
  entityId: string;
  workspaceWritable: boolean;
}): Promise<NodeReportBundleDto> {
  if (!isJourneyEntityType(input.entityType)) {
    throw new ResearchOutputError("Unknown node type", 400, "INVALID_INPUT");
  }
  const entityType = input.entityType;
  const entityId = input.entityId.trim();
  if (entityId.length === 0 || entityId.length > 200) {
    throw new ResearchOutputError("Invalid node id", 400, "INVALID_INPUT");
  }
  await nodeReportSubjectAccessible(prisma, input.workspaceId, input.viewerId, entityType, entityId);

  if (entityType === "REPORT") {
    const report = await getReadingReport({
      workspaceId: input.workspaceId,
      viewerId: input.viewerId,
      reportId: entityId,
      includeArchived: true
    });
    return {
      entityType,
      entityId,
      reports: [report],
      canCreate: false
    };
  }

  const page = await listReadingReports({
    workspaceId: input.workspaceId,
    viewerId: input.viewerId,
    filters: {
      includeArchived: false,
      limit: 100,
      subjectType: entityType === "PAPER" ? "PAPER" : entityType,
      subjectId: entityId,
      // PAPER legacy rows without mirrored subject fields are merged below.
    }
  });
  let items = page.items;
  if (entityType === "PAPER") {
    const legacy = await prisma.readingReport.findMany({
      where: {
        workspaceId: input.workspaceId,
        paperId: entityId,
        archivedAt: null,
        ...buildResearchOutputVisibilityWhere(input.viewerId)
      },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: 100,
      select: { id: true }
    });
    const seen = new Set(items.map((item) => item.id));
    for (const row of legacy) {
      if (seen.has(row.id)) continue;
      const full = await getReadingReport({
        workspaceId: input.workspaceId,
        viewerId: input.viewerId,
        reportId: row.id
      });
      items.push(full);
    }
    items = items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  return {
    entityType,
    entityId,
    reports: items,
    canCreate: input.workspaceWritable
  };
}

export function withReportPermissions(
  reports: ReadingReportDto[],
  viewerId: string,
  role: WorkspaceRole
): NodeReportReportDto[] {
  return reports.map((report) => {
    const isAuthor = report.author.id === viewerId;
    const editable =
      report.archivedAt === null &&
      canEditResearchOutput(role, isAuthor, report.visibility);
    return {
      ...report,
      permissions: {
        canEdit: editable,
        canPublish: editable && report.status === "DRAFT",
        canManage: editable
      }
    };
  });
}
