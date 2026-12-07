/**
 * WF-3A — same-tab task change notification.
 *
 * The Workspace Task surface renders the interactive list panel and the
 * server-rendered detail inspector from one page. A mutation in either half
 * emits this event so the other half refreshes without introducing a second
 * client store or a full navigation.
 */
export const RESEARCH_TASKS_CHANGED_EVENT = "researchflow:research-tasks-changed";

export function emitResearchTasksChanged(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(RESEARCH_TASKS_CHANGED_EVENT));
}

export function subscribeResearchTasksChanged(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(RESEARCH_TASKS_CHANGED_EVENT, listener);
  return () => window.removeEventListener(RESEARCH_TASKS_CHANGED_EVENT, listener);
}
