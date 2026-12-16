import type { PrismaClient } from "@prisma/client";
import { lookupInternalLibraryPaper, searchInternalLibrary } from "./internal-library";
import type { GalaxyEnv } from "./types";
import {
  loadWorkspaceProviderRows,
  ScholarlyProviderRegistry,
  type ProviderRegistryOptions
} from "./registry";

export type WorkspaceRegistryInput = {
  readonly db: PrismaClient;
  readonly workspaceId: string;
  readonly userId?: string | null;
  readonly env?: GalaxyEnv;
  readonly fetchImpl?: ProviderRegistryOptions["fetchImpl"];
  readonly sleep?: ProviderRegistryOptions["sleep"];
  readonly now?: ProviderRegistryOptions["now"];
  readonly random?: ProviderRegistryOptions["random"];
  readonly cache?: ProviderRegistryOptions["cache"];
};

/** Build the provider registry for one workspace + viewer context. */
export async function createWorkspaceRegistry(
  input: WorkspaceRegistryInput
): Promise<ScholarlyProviderRegistry> {
  const workspaceRows = await loadWorkspaceProviderRows(input.workspaceId, input.db);
  const userId = input.userId ?? null;
  return new ScholarlyProviderRegistry({
    ...(input.env ? { env: input.env } : {}),
    workspaceRows,
    cacheDb: input.db,
    ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
    ...(input.sleep ? { sleep: input.sleep } : {}),
    ...(input.now ? { now: input.now } : {}),
    ...(input.random ? { random: input.random } : {}),
    ...(input.cache ? { cache: input.cache } : {}),
    internal: {
      search: (query, limit, signal) =>
        searchInternalLibrary({
          workspaceId: input.workspaceId,
          userId: userId ?? "",
          query,
          limit,
          db: input.db
        }).catch(() => []),
      lookup: (ref) =>
        userId
          ? lookupInternalLibraryPaper({
              workspaceId: input.workspaceId,
              userId,
              ref,
              db: input.db
            })
          : Promise.resolve(null)
    }
  });
}
