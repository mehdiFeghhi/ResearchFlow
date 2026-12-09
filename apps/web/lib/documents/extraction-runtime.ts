import type { PrismaClient } from "@prisma/client";
import {
  activateDocumentVersion as activateDocumentVersionRepo,
  activateExtractionRun as activateExtractionRunRepo,
  createExtractedPage as createExtractedPageRepo,
  createExtractionBlock as createExtractionBlockRepo,
  createExtractionRun as createExtractionRunRepo,
  createRetryExtractionRun as createRetryExtractionRunRepo,
  failExtractionRun as failExtractionRunRepo,
  startExtractionRun as startExtractionRunRepo,
  succeedExtractionRun as succeedExtractionRunRepo,
  type CreateExtractedPageInput,
  type CreateExtractionBlockInput,
  type CreateExtractionRunInput,
  type RetryExtractionRunInput
} from "@paper-viewer/db/extraction";
import {
  activateDocumentVersionIfEligible as activateDocumentVersionIfEligibleRepo,
  type ActivateDocumentVersionEligibleResult
} from "@paper-viewer/db/document-lifecycle";
import { createExtractionLifecycleObserver } from "./extraction-observer";

/**
 * T3-2 remediation — runtime boundary for extraction lifecycle writes.
 *
 * The repository remains logging-agnostic. This module is the single place
 * that binds lifecycle writes to the canonical Observability v1 logger, so a
 * future T3-4 worker (still out of scope) uses the same correlation/event
 * contract as the rest of the application. No second logging system and no
 * document payloads are introduced.
 */
const lifecycleObserver = createExtractionLifecycleObserver({ service: "researchflow-worker" });

export const extractionRuntime = {
  createExtractionRun(db: PrismaClient, input: CreateExtractionRunInput) {
    return createExtractionRunRepo(db, input, lifecycleObserver);
  },
  createRetryExtractionRun(db: PrismaClient, input: RetryExtractionRunInput) {
    return createRetryExtractionRunRepo(db, input, lifecycleObserver);
  },
  startExtractionRun(db: PrismaClient, input: { workspaceId: string; extractionRunId: string; now?: Date }) {
    return startExtractionRunRepo(db, input, lifecycleObserver);
  },
  succeedExtractionRun(db: PrismaClient, input: { workspaceId: string; extractionRunId: string; now?: Date }) {
    return succeedExtractionRunRepo(db, input, lifecycleObserver);
  },
  failExtractionRun(
    db: PrismaClient,
    input: { workspaceId: string; extractionRunId: string; error?: unknown; now?: Date }
  ) {
    return failExtractionRunRepo(db, input, lifecycleObserver);
  },
  activateExtractionRun(
    db: PrismaClient,
    input: { workspaceId: string; documentVersionId: string; extractionRunId: string }
  ) {
    return activateExtractionRunRepo(db, input, lifecycleObserver);
  },
  activateDocumentVersion(
    db: PrismaClient,
    input: { workspaceId: string; documentId: string; documentVersionId: string }
  ) {
    return activateDocumentVersionRepo(db, input, lifecycleObserver);
  },
  activateDocumentVersionIfEligible(
    db: PrismaClient,
    input: { workspaceId: string; documentId: string; documentVersionId: string }
  ): Promise<ActivateDocumentVersionEligibleResult> {
    return activateDocumentVersionIfEligibleRepo(db, input, lifecycleObserver);
  },
  createExtractedPage(db: PrismaClient, input: CreateExtractedPageInput) {
    return createExtractedPageRepo(db, input);
  },
  createExtractionBlock(db: PrismaClient, input: CreateExtractionBlockInput) {
    return createExtractionBlockRepo(db, input);
  }
};
