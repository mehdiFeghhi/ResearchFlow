/**
 * WF-3A — same-tab task change notification.
 *
 * Mutations from the list panel and the selected detail inspector must refresh
 * each other without a second client store. The event carries its source so a
 * panel-originated mutation does not force the panel to reload itself twice,
 * while the detail boundary still refreshes after a panel mutation.
 */
export const RESEARCH_TASKS_CHANGED_EVENT = "researchflow:research-tasks-changed";

export type ResearchTasksChangedSource = "panel" | "detail" | "external";

export type ResearchTasksChangedDetail = {
  source: ResearchTasksChangedSource;
  taskId?: string;
};

export function emitResearchTasksChanged(
  detail: ResearchTasksChangedDetail = { source: "external" }
): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(RESEARCH_TASKS_CHANGED_EVENT, { detail }));
}

export function subscribeResearchTasksChanged(
  listener: (detail: ResearchTasksChangedDetail) => void
): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<ResearchTasksChangedDetail>).detail;
    listener(detail ?? { source: "external" });
  };
  window.addEventListener(RESEARCH_TASKS_CHANGED_EVENT, handler);
  return () => window.removeEventListener(RESEARCH_TASKS_CHANGED_EVENT, handler);
}
