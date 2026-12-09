-- CreateEnum
CREATE TYPE "EmbeddingGenerationStatus" AS ENUM ('PENDING', 'EMBEDDING', 'SYNC_PENDING', 'SYNCING', 'READY', 'FAILED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "EmbeddingSyncStatus" AS ENUM ('PENDING', 'UPSERTED', 'FAILED', 'DELETED');

-- AlterTable
ALTER TABLE "EmbeddingConfig" ADD COLUMN     "distanceMetric" TEXT NOT NULL DEFAULT 'Cosine',
ADD COLUMN     "modelRevision" TEXT NOT NULL DEFAULT 'unpinned',
ADD COLUMN     "normalization" TEXT NOT NULL DEFAULT 'provider';

-- CreateTable
CREATE TABLE "EmbeddingGeneration" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "documentVersionId" TEXT NOT NULL,
    "extractionRunId" TEXT NOT NULL,
    "chunkSetId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "modelRevision" TEXT NOT NULL,
    "dimensions" INTEGER NOT NULL,
    "distanceMetric" TEXT NOT NULL,
    "normalization" TEXT NOT NULL,
    "representationType" TEXT NOT NULL DEFAULT 'chunk',
    "configFingerprint" TEXT NOT NULL,
    "configHash" TEXT,
    "collectionName" TEXT NOT NULL,
    "status" "EmbeddingGenerationStatus" NOT NULL DEFAULT 'PENDING',
    "expectedChunkCount" INTEGER NOT NULL DEFAULT 0,
    "embeddedChunkCount" INTEGER NOT NULL DEFAULT 0,
    "syncedChunkCount" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "qdrantSyncedAt" TIMESTAMP(3),
    "supersededAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmbeddingGeneration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Embedding" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "embeddingGenerationId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "documentVersionId" TEXT NOT NULL,
    "extractionRunId" TEXT NOT NULL,
    "chunkSetId" TEXT NOT NULL,
    "documentChunkId" TEXT NOT NULL,
    "representationType" TEXT NOT NULL DEFAULT 'chunk',
    "inputFingerprint" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "modelRevision" TEXT NOT NULL,
    "dimensions" INTEGER NOT NULL,
    "distanceMetric" TEXT NOT NULL,
    "normalization" TEXT NOT NULL,
    "configFingerprint" TEXT NOT NULL,
    "collectionName" TEXT NOT NULL,
    "qdrantPointId" TEXT NOT NULL,
    "syncStatus" "EmbeddingSyncStatus" NOT NULL DEFAULT 'PENDING',
    "embeddedAt" TIMESTAMP(3),
    "syncedAt" TIMESTAMP(3),
    "supersededAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Embedding_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmbeddingGeneration_workspaceId_documentVersionId_status_idx" ON "EmbeddingGeneration"("workspaceId", "documentVersionId", "status");

-- CreateIndex
CREATE INDEX "EmbeddingGeneration_workspaceId_chunkSetId_idx" ON "EmbeddingGeneration"("workspaceId", "chunkSetId");

-- CreateIndex
CREATE INDEX "EmbeddingGeneration_workspaceId_configFingerprint_status_idx" ON "EmbeddingGeneration"("workspaceId", "configFingerprint", "status");

-- CreateIndex
CREATE UNIQUE INDEX "EmbeddingGeneration_workspaceId_id_key" ON "EmbeddingGeneration"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "EmbeddingGeneration_workspaceId_chunkSetId_configFingerprin_key" ON "EmbeddingGeneration"("workspaceId", "chunkSetId", "configFingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "EmbeddingGeneration_workspaceId_id_chunkSetId_configFingerp_key" ON "EmbeddingGeneration"("workspaceId", "id", "chunkSetId", "configFingerprint");

-- CreateIndex
CREATE INDEX "Embedding_workspaceId_embeddingGenerationId_syncStatus_idx" ON "Embedding"("workspaceId", "embeddingGenerationId", "syncStatus");

-- CreateIndex
CREATE INDEX "Embedding_workspaceId_documentChunkId_idx" ON "Embedding"("workspaceId", "documentChunkId");

-- CreateIndex
CREATE INDEX "Embedding_workspaceId_configFingerprint_idx" ON "Embedding"("workspaceId", "configFingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "Embedding_workspaceId_id_key" ON "Embedding"("workspaceId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Embedding_workspaceId_embeddingGenerationId_documentChunkId_key" ON "Embedding"("workspaceId", "embeddingGenerationId", "documentChunkId");

-- CreateIndex
CREATE UNIQUE INDEX "Embedding_workspaceId_qdrantPointId_key" ON "Embedding"("workspaceId", "qdrantPointId");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentChunk_workspaceId_chunkSetId_documentVersionId_id_key" ON "DocumentChunk"("workspaceId", "chunkSetId", "documentVersionId", "id");

-- AddForeignKey
ALTER TABLE "EmbeddingGeneration" ADD CONSTRAINT "EmbeddingGeneration_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmbeddingGeneration" ADD CONSTRAINT "EmbeddingGeneration_workspaceId_documentId_fkey" FOREIGN KEY ("workspaceId", "documentId") REFERENCES "Document"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmbeddingGeneration" ADD CONSTRAINT "EmbeddingGeneration_workspaceId_documentVersionId_fkey" FOREIGN KEY ("workspaceId", "documentVersionId") REFERENCES "DocumentVersion"("workspaceId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmbeddingGeneration" ADD CONSTRAINT "EmbeddingGeneration_workspaceId_documentVersionId_chunkSet_fkey" FOREIGN KEY ("workspaceId", "documentVersionId", "chunkSetId") REFERENCES "ChunkSet"("workspaceId", "documentVersionId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Embedding" ADD CONSTRAINT "Embedding_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Embedding" ADD CONSTRAINT "Embedding_workspaceId_embeddingGenerationId_chunkSetId_con_fkey" FOREIGN KEY ("workspaceId", "embeddingGenerationId", "chunkSetId", "configFingerprint") REFERENCES "EmbeddingGeneration"("workspaceId", "id", "chunkSetId", "configFingerprint") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Embedding" ADD CONSTRAINT "Embedding_workspaceId_chunkSetId_documentVersionId_documen_fkey" FOREIGN KEY ("workspaceId", "chunkSetId", "documentVersionId", "documentChunkId") REFERENCES "DocumentChunk"("workspaceId", "chunkSetId", "documentVersionId", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- T3-5/D-38 invariants. Prisma does not model CHECK constraints or triggers,
-- so the database is the source of truth for these rules.
-- ---------------------------------------------------------------------------

ALTER TABLE "EmbeddingConfig"
  ADD CONSTRAINT "EmbeddingConfig_dimensions_positive" CHECK ("dimensions" > 0),
  ADD CONSTRAINT "EmbeddingConfig_modelRevision_not_empty" CHECK (length("modelRevision") > 0),
  ADD CONSTRAINT "EmbeddingConfig_distanceMetric_valid" CHECK ("distanceMetric" IN ('Cosine', 'Dot', 'Euclid', 'Manhattan')),
  ADD CONSTRAINT "EmbeddingConfig_normalization_valid" CHECK ("normalization" IN ('provider', 'l2', 'none'));

ALTER TABLE "EmbeddingGeneration"
  ADD CONSTRAINT "EmbeddingGeneration_dimensions_positive" CHECK ("dimensions" > 0),
  ADD CONSTRAINT "EmbeddingGeneration_counts_nonnegative" CHECK (
    "expectedChunkCount" >= 0 AND "embeddedChunkCount" >= 0 AND "syncedChunkCount" >= 0
  ),
  ADD CONSTRAINT "EmbeddingGeneration_distanceMetric_valid" CHECK ("distanceMetric" IN ('Cosine', 'Dot', 'Euclid', 'Manhattan')),
  ADD CONSTRAINT "EmbeddingGeneration_normalization_valid" CHECK ("normalization" IN ('provider', 'l2', 'none')),
  ADD CONSTRAINT "EmbeddingGeneration_representation_nonempty" CHECK (length("representationType") > 0),
  ADD CONSTRAINT "EmbeddingGeneration_fingerprint_format" CHECK ("configFingerprint" ~ '^sha256:[0-9a-f]{32}$'),
  ADD CONSTRAINT "EmbeddingGeneration_collection_format" CHECK ("collectionName" ~ '^[a-z0-9_]+$');

ALTER TABLE "Embedding"
  ADD CONSTRAINT "Embedding_dimensions_positive" CHECK ("dimensions" > 0),
  ADD CONSTRAINT "Embedding_distanceMetric_valid" CHECK ("distanceMetric" IN ('Cosine', 'Dot', 'Euclid', 'Manhattan')),
  ADD CONSTRAINT "Embedding_normalization_valid" CHECK ("normalization" IN ('provider', 'l2', 'none')),
  ADD CONSTRAINT "Embedding_representation_nonempty" CHECK (length("representationType") > 0),
  ADD CONSTRAINT "Embedding_fingerprint_format" CHECK ("inputFingerprint" ~ '^sha256:[0-9a-f]{64}$'),
  ADD CONSTRAINT "Embedding_configFingerprint_format" CHECK ("configFingerprint" ~ '^sha256:[0-9a-f]{32}$'),
  ADD CONSTRAINT "Embedding_pointId_uuid" CHECK (
    "qdrantPointId" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
  );

-- A generation starts empty and PENDING. It may carry the expected count only.
CREATE OR REPLACE FUNCTION "t3_5_embedding_generation_initial_state"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."status" IS DISTINCT FROM 'PENDING' THEN
    RAISE EXCEPTION 'EmbeddingGeneration must be created in PENDING state, not %', NEW."status";
  END IF;
  IF NEW."embeddedChunkCount" <> 0 OR NEW."syncedChunkCount" <> 0 THEN
    RAISE EXCEPTION 'EmbeddingGeneration must be created with zero progress counters';
  END IF;
  IF NEW."error" IS NOT NULL OR NEW."qdrantSyncedAt" IS NOT NULL OR NEW."supersededAt" IS NOT NULL THEN
    RAISE EXCEPTION 'EmbeddingGeneration must be created without terminal metadata';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "EmbeddingGeneration_initial_state_guard"
  BEFORE INSERT ON "EmbeddingGeneration"
  FOR EACH ROW
  EXECUTE FUNCTION "t3_5_embedding_generation_initial_state"();

-- Generation identity and compatibility are immutable. Status may advance; the
-- READY transition requires complete synchronization.
CREATE OR REPLACE FUNCTION "t3_5_embedding_generation_transition"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."workspaceId" IS DISTINCT FROM OLD."workspaceId"
     OR NEW."documentId" IS DISTINCT FROM OLD."documentId"
     OR NEW."documentVersionId" IS DISTINCT FROM OLD."documentVersionId"
     OR NEW."extractionRunId" IS DISTINCT FROM OLD."extractionRunId"
     OR NEW."chunkSetId" IS DISTINCT FROM OLD."chunkSetId"
     OR NEW."provider" IS DISTINCT FROM OLD."provider"
     OR NEW."model" IS DISTINCT FROM OLD."model"
     OR NEW."modelRevision" IS DISTINCT FROM OLD."modelRevision"
     OR NEW."dimensions" IS DISTINCT FROM OLD."dimensions"
     OR NEW."distanceMetric" IS DISTINCT FROM OLD."distanceMetric"
     OR NEW."normalization" IS DISTINCT FROM OLD."normalization"
     OR NEW."representationType" IS DISTINCT FROM OLD."representationType"
     OR NEW."configFingerprint" IS DISTINCT FROM OLD."configFingerprint"
     OR NEW."collectionName" IS DISTINCT FROM OLD."collectionName"
     OR NEW."expectedChunkCount" IS DISTINCT FROM OLD."expectedChunkCount"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'EmbeddingGeneration identity and compatibility are immutable';
  END IF;

  IF NEW."status" IS DISTINCT FROM OLD."status" THEN
    IF NOT (
      (OLD."status" = 'PENDING'      AND NEW."status" IN ('EMBEDDING', 'SYNC_PENDING', 'FAILED'))
      OR (OLD."status" = 'EMBEDDING'    AND NEW."status" IN ('SYNC_PENDING', 'SYNCING', 'READY', 'FAILED'))
      OR (OLD."status" = 'SYNC_PENDING' AND NEW."status" IN ('SYNCING', 'EMBEDDING', 'READY', 'FAILED'))
      OR (OLD."status" = 'SYNCING'      AND NEW."status" IN ('READY', 'FAILED', 'SYNC_PENDING', 'EMBEDDING'))
      OR (OLD."status" = 'FAILED'       AND NEW."status" IN ('PENDING', 'EMBEDDING', 'SYNC_PENDING'))
      OR (OLD."status" = 'READY'        AND NEW."status" IN ('SUPERSEDED', 'SYNC_PENDING'))
    ) THEN
      RAISE EXCEPTION 'Invalid EmbeddingGeneration state transition % -> %', OLD."status", NEW."status";
    END IF;

    IF NEW."status" = 'READY' THEN
      IF NEW."expectedChunkCount" <= 0 THEN
        RAISE EXCEPTION 'READY EmbeddingGeneration requires a positive expectedChunkCount';
      END IF;
      IF NEW."syncedChunkCount" <> NEW."expectedChunkCount" THEN
        RAISE EXCEPTION 'READY EmbeddingGeneration requires syncedChunkCount = expectedChunkCount (% <> %)',
          NEW."syncedChunkCount", NEW."expectedChunkCount";
      END IF;
      IF NEW."error" IS NOT NULL THEN
        RAISE EXCEPTION 'READY EmbeddingGeneration must not carry an error';
      END IF;
    END IF;

  END IF;

  IF NEW."status" = 'SUPERSEDED' AND NEW."supersededAt" IS NULL THEN
    RAISE EXCEPTION 'SUPERSEDED EmbeddingGeneration requires supersededAt';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "EmbeddingGeneration_transition_guard"
  BEFORE UPDATE ON "EmbeddingGeneration"
  FOR EACH ROW
  EXECUTE FUNCTION "t3_5_embedding_generation_transition"();

-- An embedding row starts PENDING and must agree with its generation. The
-- composite FK proves set/fingerprint; this trigger proves the remaining
-- denormalized fields and the chunk's run.
CREATE OR REPLACE FUNCTION "t3_5_embedding_consistency"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  g "EmbeddingGeneration"%ROWTYPE;
  chunk_run text;
BEGIN
  SELECT * INTO g
    FROM "EmbeddingGeneration"
   WHERE "workspaceId" = NEW."workspaceId"
     AND "id" = NEW."embeddingGenerationId"
   FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Embedding generation was not found in this Workspace';
  END IF;

  IF NEW."documentId" IS DISTINCT FROM g."documentId"
     OR NEW."documentVersionId" IS DISTINCT FROM g."documentVersionId"
     OR NEW."extractionRunId" IS DISTINCT FROM g."extractionRunId"
     OR NEW."chunkSetId" IS DISTINCT FROM g."chunkSetId"
     OR NEW."representationType" IS DISTINCT FROM g."representationType"
     OR NEW."provider" IS DISTINCT FROM g."provider"
     OR NEW."model" IS DISTINCT FROM g."model"
     OR NEW."modelRevision" IS DISTINCT FROM g."modelRevision"
     OR NEW."dimensions" IS DISTINCT FROM g."dimensions"
     OR NEW."distanceMetric" IS DISTINCT FROM g."distanceMetric"
     OR NEW."normalization" IS DISTINCT FROM g."normalization"
     OR NEW."configFingerprint" IS DISTINCT FROM g."configFingerprint"
     OR NEW."collectionName" IS DISTINCT FROM g."collectionName" THEN
    RAISE EXCEPTION 'Embedding compatibility/source fields must match its generation';
  END IF;

  SELECT c."extractionRunId" INTO chunk_run
    FROM "DocumentChunk" c
   WHERE c."workspaceId" = NEW."workspaceId"
     AND c."chunkSetId" = NEW."chunkSetId"
     AND c."id" = NEW."documentChunkId";

  IF NOT FOUND OR chunk_run IS DISTINCT FROM NEW."extractionRunId" THEN
    RAISE EXCEPTION 'Embedding chunk must belong to the generation extraction run';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "Embedding_consistency_guard"
  BEFORE INSERT OR UPDATE ON "Embedding"
  FOR EACH ROW
  EXECUTE FUNCTION "t3_5_embedding_consistency"();

-- Embedding identity is immutable; only delivery state may advance.
CREATE OR REPLACE FUNCTION "t3_5_embedding_transition"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW."id" IS DISTINCT FROM OLD."id"
     OR NEW."workspaceId" IS DISTINCT FROM OLD."workspaceId"
     OR NEW."embeddingGenerationId" IS DISTINCT FROM OLD."embeddingGenerationId"
     OR NEW."documentId" IS DISTINCT FROM OLD."documentId"
     OR NEW."documentVersionId" IS DISTINCT FROM OLD."documentVersionId"
     OR NEW."extractionRunId" IS DISTINCT FROM OLD."extractionRunId"
     OR NEW."chunkSetId" IS DISTINCT FROM OLD."chunkSetId"
     OR NEW."documentChunkId" IS DISTINCT FROM OLD."documentChunkId"
     OR NEW."representationType" IS DISTINCT FROM OLD."representationType"
     OR NEW."inputFingerprint" IS DISTINCT FROM OLD."inputFingerprint"
     OR NEW."provider" IS DISTINCT FROM OLD."provider"
     OR NEW."model" IS DISTINCT FROM OLD."model"
     OR NEW."modelRevision" IS DISTINCT FROM OLD."modelRevision"
     OR NEW."dimensions" IS DISTINCT FROM OLD."dimensions"
     OR NEW."distanceMetric" IS DISTINCT FROM OLD."distanceMetric"
     OR NEW."normalization" IS DISTINCT FROM OLD."normalization"
     OR NEW."configFingerprint" IS DISTINCT FROM OLD."configFingerprint"
     OR NEW."collectionName" IS DISTINCT FROM OLD."collectionName"
     OR NEW."qdrantPointId" IS DISTINCT FROM OLD."qdrantPointId"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'Embedding identity is immutable';
  END IF;

  IF NEW."syncStatus" IS DISTINCT FROM OLD."syncStatus" THEN
    IF NOT (
      (OLD."syncStatus" = 'PENDING'  AND NEW."syncStatus" IN ('UPSERTED', 'FAILED', 'DELETED'))
      OR (OLD."syncStatus" = 'FAILED'   AND NEW."syncStatus" IN ('PENDING', 'UPSERTED', 'DELETED'))
      OR (OLD."syncStatus" = 'UPSERTED' AND NEW."syncStatus" IN ('PENDING', 'DELETED'))
    ) THEN
      RAISE EXCEPTION 'Invalid Embedding sync transition % -> %', OLD."syncStatus", NEW."syncStatus";
    END IF;
  END IF;

  IF NEW."syncStatus" = 'UPSERTED' AND (NEW."syncedAt" IS NULL OR NEW."embeddedAt" IS NULL) THEN
    RAISE EXCEPTION 'UPSERTED Embedding requires embeddedAt and syncedAt';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "Embedding_transition_guard"
  BEFORE UPDATE ON "Embedding"
  FOR EACH ROW
  EXECUTE FUNCTION "t3_5_embedding_transition"();
