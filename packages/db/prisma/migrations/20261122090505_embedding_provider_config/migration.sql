-- CreateTable
CREATE TABLE "EmbeddingConfig" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'openai-compatible',
    "baseUrl" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "dimensions" INTEGER NOT NULL,
    "apiKeyEnvelope" TEXT NOT NULL,
    "apiKeyDestination" TEXT NOT NULL,
    "batchSize" INTEGER NOT NULL DEFAULT 32,
    "timeoutMs" INTEGER NOT NULL DEFAULT 30000,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmbeddingConfig_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmbeddingConfig_workspaceId_key" ON "EmbeddingConfig"("workspaceId");

-- AddForeignKey
ALTER TABLE "EmbeddingConfig" ADD CONSTRAINT "EmbeddingConfig_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
