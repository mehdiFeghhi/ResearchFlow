import type { PrismaClient } from "@prisma/client";
import {
  activateChunkSet as activateChunkSetRepo,
  buildChunkSetFromExtractionRun as buildChunkSetFromExtractionRunRepo,
  createChunkSet as createChunkSetRepo,
  failChunkSet as failChunkSetRepo,
  insertDocumentChunks as insertDocumentChunksRepo,
  markChunkSetReady as markChunkSetReadyRepo,
  type BuildChunkSetInput,
  type CreateChunkSetInput,
  type InsertDocumentChunksInput
} from "@paper-viewer/db/chunking";
import { createChunkLifecycleObserver } from "./chunking-observer";

/**
 * T3-3 — runtime boundary for chunk-set lifecycle writes.
 *
 * The repository remains logging-agnostic. This module is the single place that
 * binds chunk-set writes to the canonical Observability v1 logger, so a future
 * T3-4 worker uses the same correlation/event contract as the rest of the
 * application. No second logging system, queue, worker or document payload is
 * introduced.
 */
const lifecycleObserver = createChunkLifecycleObserver({ service: "researchflow-worker" });

export const chunkingRuntime = {
  createChunkSet(db: PrismaClient, input: CreateChunkSetInput) {
    return createChunkSetRepo(db, input, lifecycleObserver);
  },
  insertDocumentChunks(db: PrismaClient, input: InsertDocumentChunksInput) {
    return insertDocumentChunksRepo(db, input);
  },
  markChunkSetReady(
    db: PrismaClient,
    input: { workspaceId: string; chunkSetId: string; now?: Date }
  ) {
    return markChunkSetReadyRepo(db, input, lifecycleObserver);
  },
  failChunkSet(
    db: PrismaClient,
    input: { workspaceId: string; chunkSetId: string; error?: unknown; now?: Date }
  ) {
    return failChunkSetRepo(db, input, lifecycleObserver);
  },
  activateChunkSet(
    db: PrismaClient,
    input: { workspaceId: string; documentVersionId: string; chunkSetId: string }
  ) {
    return activateChunkSetRepo(db, input, lifecycleObserver);
  },
  buildChunkSetFromExtractionRun(db: PrismaClient, input: BuildChunkSetInput) {
    return buildChunkSetFromExtractionRunRepo(db, input, lifecycleObserver);
  }
};
