import { HttpDoclingProvider } from "./client";
import { resolveDoclingConfig } from "./config";
import type { DoclingRuntimeConfig, ResolvedDoclingProvider } from "./types";

/**
 * T3-4a Docling extension — provider factory.
 *
 * The provider is constructed only when the deployment selected a STRUCTURED
 * strategy. A missing/invalid endpoint returns null; the handler fails the run
 * with an explicit configuration error instead of silently changing parsers.
 */
export function createDoclingProvider(
  config: DoclingRuntimeConfig,
  service = "researchflow-worker"
): ResolvedDoclingProvider {
  return {
    provider: new HttpDoclingProvider(config, { service }),
    fingerprint: config.fingerprint
  };
}

export function createConfiguredDoclingProvider(): ResolvedDoclingProvider | null {
  const config = resolveDoclingConfig();
  if (!config) return null;
  return createDoclingProvider(config);
}
