import type { PrismaClient } from "@prisma/client";
import {
  activateGeneration as activateGenerationRepo,
  type ActivateGenerationInput,
  type ActivateGenerationOptions
} from "@paper-viewer/db/generation";
import { createGenerationLifecycleObserver } from "./generation-observer";

/**
 * T3-4a — runtime boundary for combined generation activation.
 *
 * The repository stays logging-agnostic; this module binds it to the canonical
 * Observability v1 logger. No new logging framework or queue is introduced.
 */
const lifecycleObserver = createGenerationLifecycleObserver({ service: "researchflow-worker" });

export const generationRuntime = {
  activateGeneration(
    db: PrismaClient,
    input: ActivateGenerationInput,
    options?: ActivateGenerationOptions
  ) {
    return activateGenerationRepo(db, input, lifecycleObserver, options);
  }
};
