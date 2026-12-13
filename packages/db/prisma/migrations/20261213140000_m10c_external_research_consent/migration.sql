-- M10-C — Workspace-level consent for Agent external research.
--
-- Absence of a row means "disabled"; the default is fail-closed for every
-- existing and future Workspace. The consent row is configuration, not an
-- external source or evidence record.

ALTER TYPE "AuditAction" ADD VALUE 'AGENT_EXTERNAL_RESEARCH_CONSENT_UPDATED';

CREATE TABLE "WorkspaceAgentSettings" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "externalResearchEnabled" BOOLEAN NOT NULL DEFAULT false,
    "externalResearchEnabledAt" TIMESTAMP(3),
    "externalResearchEnabledById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkspaceAgentSettings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WorkspaceAgentSettings_workspaceId_key" ON "WorkspaceAgentSettings"("workspaceId");
CREATE INDEX "WorkspaceAgentSettings_externalResearchEnabledById_idx" ON "WorkspaceAgentSettings"("externalResearchEnabledById");

ALTER TABLE "WorkspaceAgentSettings"
    ADD CONSTRAINT "WorkspaceAgentSettings_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "WorkspaceAgentSettings"
    ADD CONSTRAINT "WorkspaceAgentSettings_externalResearchEnabledById_fkey"
    FOREIGN KEY ("externalResearchEnabledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
