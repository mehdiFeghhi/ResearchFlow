"use client";

import { sanitizeLibraryQuery } from "@/lib/galaxy/navigation";

const LIBRARY_QUERY_KEY = "rf:library-query:v1";
const LIBRARY_SCROLL_KEY = "rf:library-scroll:v1";
const LIBRARY_RESTORE_KEY = "rf:library-restore:v1";
const PORTAL_ENTER_KEY = "rf:galaxy-portal-enter:v1";
const JOURNEY_STATE_PREFIX = "rf:journey-return:v1:";

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function rememberLibraryQuery(rawSearch: string): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(LIBRARY_QUERY_KEY, sanitizeLibraryQuery(rawSearch));
  } catch {
    // Storage may be unavailable in private/restricted contexts.
  }
}

export function readLibraryQuery(): string {
  const store = storage();
  if (!store) return "";
  try {
    return sanitizeLibraryQuery(store.getItem(LIBRARY_QUERY_KEY) ?? "");
  } catch {
    return "";
  }
}

export function rememberLibraryScroll(y: number): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(LIBRARY_SCROLL_KEY, String(Math.max(0, Math.round(y))));
  } catch {
    // Ignore.
  }
}

export function markLibraryReturn(): void {
  const store = storage();
  if (!store) return;
  try {
    const saved = store.getItem(LIBRARY_SCROLL_KEY);
    if (saved) store.setItem(LIBRARY_RESTORE_KEY, saved);
  } catch {
    // Ignore.
  }
}

export function takeLibraryRestoreScroll(): number | null {
  const store = storage();
  if (!store) return null;
  try {
    const saved = store.getItem(LIBRARY_RESTORE_KEY);
    if (!saved) return null;
    store.removeItem(LIBRARY_RESTORE_KEY);
    const parsed = Number(saved);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function markPortalEntry(): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(PORTAL_ENTER_KEY, "1");
  } catch {
    // Ignore.
  }
}

export function consumePortalEntry(): boolean {
  const store = storage();
  if (!store) return false;
  try {
    const present = store.getItem(PORTAL_ENTER_KEY) === "1";
    if (present) store.removeItem(PORTAL_ENTER_KEY);
    return present;
  } catch {
    return false;
  }
}

export type JourneyReturnState = {
  view?: string;
  selectedKey?: string | null;
  query?: string;
  statusFilter?: string | null;
  typeFilter?: string | null;
  visiblePaths?: string[];
  showArchivedPaths?: boolean;
  focusedPathId?: string | null;
  layoutScope?: "shared" | "personal";
};

export function saveJourneyReturnState(workspaceId: string, state: JourneyReturnState): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(`${JOURNEY_STATE_PREFIX}${workspaceId}`, JSON.stringify(state));
  } catch {
    // Ignore.
  }
}

export function takeJourneyReturnState(workspaceId: string): JourneyReturnState | null {
  const store = storage();
  if (!store) return null;
  try {
    const key = `${JOURNEY_STATE_PREFIX}${workspaceId}`;
    const raw = store.getItem(key);
    if (!raw) return null;
    store.removeItem(key);
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as JourneyReturnState;
  } catch {
    return null;
  }
}
