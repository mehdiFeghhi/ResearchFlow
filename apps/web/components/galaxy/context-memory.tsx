"use client";

import { useEffect } from "react";
import {
  rememberLibraryQuery,
  rememberLibraryScroll,
  takeLibraryRestoreScroll
} from "./session-state";

/**
 * Lightweight Library context memory. It never renders UI; it records the
 * validated Library query and scroll position and restores scroll position
 * after a deliberate return from the Galaxy. The server passes the already
 * sanitized query string so no navigation hooks are required.
 */
export function LibraryContextMemory({ query }: { query: string }) {
  useEffect(() => {
    rememberLibraryQuery(query);
  }, [query]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        rememberLibraryScroll(window.scrollY);
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    const restore = takeLibraryRestoreScroll();
    if (restore !== null) {
      window.requestAnimationFrame(() => window.scrollTo(0, restore));
    }
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  return null;
}
