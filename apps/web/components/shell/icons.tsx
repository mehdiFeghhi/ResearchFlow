import type { ReactNode, SVGProps } from "react";

export type ShellIconName =
  | "today"
  | "journey"
  | "library"
  | "projects"
  | "topics"
  | "tasks"
  | "agent"
  | "reports"
  | "activity"
  | "conferences"
  | "researchers"
  | "search"
  | "settings"
  | "command"
  | "close"
  | "menu"
  | "chevron"
  | "inspect"
  | "arrow"
  | "clock"
  | "layers"
  | "graph"
  | "tree"
  | "timeline"
  | "outline"
  | "cube"
  | "filter"
  | "plus"
  | "external"
  | "spark"
  | "galaxy";

/**
 * One stroke-consistent icon family for the Workstation and Journey. Icons are
 * decorative; every control that uses one also carries a visible label or an
 * aria-label.
 */
export function ShellIcon({
  name,
  size = 18,
  ...props
}: { name: ShellIconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      height={size}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.65}
      viewBox="0 0 24 24"
      width={size}
      {...props}
    >
      {PATHS[name]}
    </svg>
  );
}

const PATHS: Record<ShellIconName, ReactNode> = {
  today: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" />
    </>
  ),
  journey: (
    <>
      <circle cx="12" cy="12" r="2.5" />
      <ellipse cx="12" cy="12" rx="9" ry="4.2" transform="rotate(-28 12 12)" />
      <ellipse cx="12" cy="12" rx="9" ry="4.2" transform="rotate(32 12 12)" />
      <circle cx="19.4" cy="7.6" r="1.1" fill="currentColor" />
    </>
  ),
  library: (
    <>
      <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H9v16H5.5A1.5 1.5 0 0 1 4 18.5z" />
      <path d="M9 4h5.5A1.5 1.5 0 0 1 16 5.5v13a1.5 1.5 0 0 1-1.5 1.5H9" />
      <path d="M16 6h3.5A1.5 1.5 0 0 1 21 7.5v11a1.5 1.5 0 0 1-1.5 1.5H16" />
      <path d="M6 8h1.5M6 11h1.5M11.5 8H14M11.5 11H14" />
    </>
  ),
  projects: (
    <>
      <circle cx="6" cy="6" r="2.2" />
      <circle cx="18" cy="7" r="2.2" />
      <circle cx="12" cy="18" r="2.2" />
      <path d="M8 7l2 7M16 8.5l-3 7M8 6h8" />
    </>
  ),
  topics: (
    <>
      <path d="M9 4 7 20M17 4l-2 16M4 9h16M3 15h16" />
    </>
  ),
  tasks: (
    <>
      <rect x="3.5" y="4" width="17" height="16" rx="2" />
      <path d="m8 12 2.5 2.5L16 9" />
    </>
  ),
  agent: (
    <>
      <path d="M12 3.5 13.8 9l5.5 1.8-5.5 1.8L12 18l-1.8-5.4L4.7 10.8 10.2 9z" />
      <path d="M18.5 16.5 19.2 19l2.3.8-2.3.9-.7 2.3" />
    </>
  ),
  reports: (
    <>
      <path d="M6 3.5h8l4 4V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1z" />
      <path d="M14 3.5v4h4M8.5 12h7M8.5 15.5h7M8.5 8.5h2" />
    </>
  ),
  activity: (
    <>
      <path d="M3 12h4l2-6 3.5 12 2.5-7 1.5 3H21" />
    </>
  ),
  conferences: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.4 2.3 3.6 5.2 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.2-3.6-8.5S9.6 5.8 12 3.5z" />
    </>
  ),
  researchers: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3.5 20c0-3.2 2.5-5.5 5.5-5.5s5.5 2.3 5.5 5.5" />
      <circle cx="17" cy="9" r="2.3" />
      <path d="M15.6 14.7c2.8-.4 4.9 1.7 4.9 4.3" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 5 5" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.6v-.2h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1z" />
    </>
  ),
  command: (
    <>
      <path d="M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z" />
    </>
  ),
  close: <path d="m6 6 12 12M18 6 6 18" />,
  menu: <path d="M3.5 6h17M3.5 12h17M3.5 18h17" />,
  chevron: <path d="m8 10 4 4 4-4" />,
  inspect: (
    <>
      <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  layers: (
    <>
      <path d="m12 3 8.5 4.5L12 12 3.5 7.5z" />
      <path d="m3.5 12 8.5 4.5 8.5-4.5M3.5 16.5 12 21l8.5-4.5" />
    </>
  ),
  graph: (
    <>
      <circle cx="6" cy="17" r="2.5" />
      <circle cx="17.5" cy="6" r="2.5" />
      <circle cx="18" cy="17.5" r="2.5" />
      <path d="m8 15.3 7.6-7.6M8.4 17.2l7.2.2" />
    </>
  ),
  tree: (
    <>
      <path d="M12 3v5M6 13V9h12v4M6 9V7M18 9V7M12 13v4M8 21h8" />
      <rect x="9.5" y="15" width="5" height="4" rx="1" />
      <rect x="3.5" y="17" width="4" height="3" rx="1" />
      <rect x="16.5" y="17" width="4" height="3" rx="1" />
    </>
  ),
  timeline: (
    <>
      <path d="M4 12h16M7 7v10M12 5v14M17 8v8" />
      <circle cx="7" cy="12" r="1.4" fill="currentColor" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" />
      <circle cx="17" cy="12" r="1.4" fill="currentColor" />
    </>
  ),
  outline: (
    <>
      <path d="M4 6h16M4 10h12M4 14h16M4 18h9" />
    </>
  ),
  cube: (
    <>
      <path d="m12 2.7 8 4.5v9.6l-8 4.5-8-4.5V7.2z" />
      <path d="m4 7.2 8 4.5 8-4.5M12 11.7v9.6" />
    </>
  ),
  filter: <path d="M4 5h16l-6 7.2V20l-4-2v-5.8z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  external: <path d="M14 4h6v6M20 4l-9 9M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10" />,
  galaxy: (
    <>
      <circle cx="12" cy="12" r="2.2" />
      <ellipse cx="12" cy="12" rx="9.2" ry="4.2" transform="rotate(-28 12 12)" />
      <path d="M18.5 4.6v2.2M17.4 5.7h2.2M5.6 17.4v1.8M4.7 18.3h1.8" />
    </>
  ),
  spark: (
    <>
      <path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8" />
      <circle cx="12" cy="12" r="2.2" />
    </>
  )
};
