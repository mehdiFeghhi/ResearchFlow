"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { subscribeResearchTasksChanged } from "@/lib/research-task-events";

/**
 * WF-3A remediation — keeps the server-rendered task inspector current.
 *
 * Panel/board mutations reload their own list state and emit a `panel` event.
 * This boundary is the only client subscriber that refreshes the server-rendered
 * detail, so list → detail invalidation is explicit and does not create an
 * event loop. Detail-originated mutations already call `router.refresh()`
 * directly and emit a `detail` event for the list; they are ignored here.
 */
export function TaskDetailLive({ children }: { children: ReactNode }) {
  const router = useRouter();

  useEffect(() => {
    return subscribeResearchTasksChanged((detail) => {
      if (detail.source === "panel" || detail.source === "external") {
        router.refresh();
      }
    });
  }, [router]);

  return <>{children}</>;
}
