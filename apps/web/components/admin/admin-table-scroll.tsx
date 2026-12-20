import type { ReactNode } from "react";

/**
 * Horizontally scrollable table wrapper that is reachable by keyboard and has
 * an accessible region name. The global :focus-visible style provides a
 * visible focus indicator when the wrapper receives keyboard focus.
 */
export function AdminTableScroll({
  label,
  children,
  className = "mt-3"
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`${className} min-w-0 overflow-x-auto`}
      role="region"
      aria-label={label}
      tabIndex={0}
    >
      {children}
    </div>
  );
}
