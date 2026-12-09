/**
 * Project Manager V1 — same-tab Project mutation notification.
 *
 * Project mutations are performed by client islands that call the canonical
 * Project API. The Project Activity feed is a separate client island, so it
 * needs a signal to re-read the server after a successful mutation. The event
 * carries no Activity payload: subscribers refetch the authoritative feed.
 */
export const PROJECT_CHANGED_EVENT = "researchflow:project-changed";

export type ProjectChangedDetail = {
  workspaceId: string;
  projectId: string;
};

export function emitProjectChanged(detail: ProjectChangedDetail): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(PROJECT_CHANGED_EVENT, { detail }));
}

export function subscribeProjectChanged(
  listener: (detail: ProjectChangedDetail) => void
): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<ProjectChangedDetail>).detail;
    if (detail) listener(detail);
  };
  window.addEventListener(PROJECT_CHANGED_EVENT, handler);
  return () => window.removeEventListener(PROJECT_CHANGED_EVENT, handler);
}
