/**
 * Dependency-direction-safe database observation hook.
 *
 * `packages/db` cannot import the web logger (web -> db). It exposes a tiny
 * observer interface instead; the application installs a canonical logger at
 * process startup. Query parameters are never passed to the observer.
 */
export type DatabaseObservation =
  | { kind: "error"; message: string; target?: string }
  | { kind: "slow_query"; durationMs: number; target?: string };

export type DatabaseObserver = (observation: DatabaseObservation) => void;

let observer: DatabaseObserver | undefined;

export function setDatabaseObserver(next: DatabaseObserver | undefined): void {
  observer = next;
}

export function observeDatabase(observation: DatabaseObservation): void {
  try {
    observer?.(observation);
  } catch {
    // Observability must never break a database operation.
  }
}
