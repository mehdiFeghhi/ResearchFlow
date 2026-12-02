import { describe, expect, it } from "vitest";
import {
  canAssignTasks,
  canAssociatePaperTopic,
  canArchiveTopic,
  canCreateTopic,
  canCreateTopicRelation,
  canDeleteAnnotation,
  canFilePaperToProject,
  canManageProjects,
  canModifyComment,
  canManageTopicStructure,
  canManageWorkspaceSettings,
  canModifyTopicRelation,
  canReadTopicGraph,
  canReadTopics,
  canRemovePaper,
  canViewProjects
} from "../src/permissions";

describe("permissions", () => {
  it("allows owner and admin to manage workspace settings, not members", () => {
    expect(canManageWorkspaceSettings("owner")).toBe(true);
    expect(canManageWorkspaceSettings("admin")).toBe(true);
    expect(canManageWorkspaceSettings("member")).toBe(false);
    expect(canManageWorkspaceSettings(null)).toBe(false);
  });

  it("reuses the DATA_MODEL canAssignTasks policy: only OWNER/ADMIN assign", () => {
    expect(canAssignTasks("owner")).toBe(true);
    expect(canAssignTasks("admin")).toBe(true);
    expect(canAssignTasks("member")).toBe(false);
    expect(canAssignTasks(null)).toBe(false);
  });

  it("applies the P2/T2-2 Project matrix: members read and file, owner/admin manage", () => {
    for (const role of ["owner", "admin", "member"] as const) {
      expect(canViewProjects(role)).toBe(true);
      expect(canFilePaperToProject(role)).toBe(true);
    }
    expect(canViewProjects(null)).toBe(false);
    expect(canFilePaperToProject(null)).toBe(false);

    expect(canManageProjects("owner")).toBe(true);
    expect(canManageProjects("admin")).toBe(true);
    expect(canManageProjects("member")).toBe(false);
    expect(canManageProjects(null)).toBe(false);
  });

  it("lets any member remove a paper from the shared library, but no outsider", () => {
    expect(canRemovePaper("owner")).toBe(true);
    expect(canRemovePaper("admin")).toBe(true);
    expect(canRemovePaper("member")).toBe(true);
    expect(canRemovePaper(null)).toBe(false);
  });

  it("lets the author delete their own annotation at either visibility", () => {
    expect(canDeleteAnnotation("member", true, "PERSONAL")).toBe(true);
    expect(canDeleteAnnotation("member", true, "WORKSPACE")).toBe(true);
    expect(canDeleteAnnotation("admin", true, "PERSONAL")).toBe(true);
    expect(canDeleteAnnotation("owner", true, "WORKSPACE")).toBe(true);
  });

  it("keeps WORKSPACE annotation moderation unchanged for admins and owners", () => {
    expect(canDeleteAnnotation("admin", false, "WORKSPACE")).toBe(true);
    expect(canDeleteAnnotation("owner", false, "WORKSPACE")).toBe(true);
    expect(canDeleteAnnotation("member", false, "WORKSPACE")).toBe(false);
  });

  it("denies every non-author PERSONAL annotation moderation, including admins and owners", () => {
    // P0 §5 row 2 / D-02a: role and visibility are orthogonal.
    expect(canDeleteAnnotation("member", false, "PERSONAL")).toBe(false);
    expect(canDeleteAnnotation("admin", false, "PERSONAL")).toBe(false);
    expect(canDeleteAnnotation("owner", false, "PERSONAL")).toBe(false);
    expect(canDeleteAnnotation(null, false, "PERSONAL")).toBe(false);
  });

  it("rejects an author who is no longer a workspace member", () => {
    expect(canDeleteAnnotation(null, true, "PERSONAL")).toBe(false);
    expect(canDeleteAnnotation(null, true, "WORKSPACE")).toBe(false);
    expect(canModifyComment(null, true, "PERSONAL")).toBe(false);
    expect(canModifyComment(null, true, "WORKSPACE")).toBe(false);
  });

  it("lets comment authors modify their own comments at either visibility", () => {
    expect(canModifyComment("member", true, "PERSONAL")).toBe(true);
    expect(canModifyComment("member", true, "WORKSPACE")).toBe(true);
    expect(canModifyComment("admin", true, "PERSONAL")).toBe(true);
    expect(canModifyComment("owner", true, "WORKSPACE")).toBe(true);
  });

  it("keeps WORKSPACE comment moderation unchanged and denies PERSONAL moderation", () => {
    expect(canModifyComment("admin", false, "WORKSPACE")).toBe(true);
    expect(canModifyComment("owner", false, "WORKSPACE")).toBe(true);
    expect(canModifyComment("member", false, "WORKSPACE")).toBe(false);

    expect(canModifyComment("member", false, "PERSONAL")).toBe(false);
    expect(canModifyComment("admin", false, "PERSONAL")).toBe(false);
    expect(canModifyComment("owner", false, "PERSONAL")).toBe(false);
    expect(canModifyComment(null, false, "PERSONAL")).toBe(false);
  });

  it("applies the P2-T03 topic matrix", () => {
    for (const role of ["owner", "admin", "member"] as const) {
      expect(canReadTopics(role)).toBe(true);
      expect(canCreateTopic(role)).toBe(true);
      expect(canCreateTopicRelation(role)).toBe(true);
      expect(canAssociatePaperTopic(role)).toBe(true);
      expect(canReadTopicGraph(role)).toBe(true);
    }
    for (const role of [null] as const) {
      expect(canReadTopics(role)).toBe(false);
      expect(canCreateTopic(role)).toBe(false);
      expect(canCreateTopicRelation(role)).toBe(false);
      expect(canAssociatePaperTopic(role)).toBe(false);
      expect(canReadTopicGraph(role)).toBe(false);
    }

    expect(canManageTopicStructure("owner")).toBe(true);
    expect(canManageTopicStructure("admin")).toBe(true);
    expect(canManageTopicStructure("member")).toBe(false);
    expect(canManageTopicStructure(null)).toBe(false);
    expect(canArchiveTopic("admin")).toBe(true);
    expect(canArchiveTopic("member")).toBe(false);

    // Semantic edge update/delete follows the comment moderation convention.
    expect(canModifyTopicRelation("member", true)).toBe(true);
    expect(canModifyTopicRelation("member", false)).toBe(false);
    expect(canModifyTopicRelation("admin", false)).toBe(true);
    expect(canModifyTopicRelation("owner", false)).toBe(true);
    expect(canModifyTopicRelation(null, true)).toBe(false);
  });
});
