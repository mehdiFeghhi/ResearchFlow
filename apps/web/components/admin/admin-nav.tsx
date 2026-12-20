"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function AdminNav({
  links,
  label
}: {
  links: Array<{ href: string; label: string }>;
  label: string;
}) {
  const pathname = usePathname();
  return (
    <nav
      aria-label={label}
      className="flex min-w-0 flex-1 gap-1 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0"
    >
      {links.map((link) => {
        const active =
          pathname === link.href ||
          (link.href !== "/admin" && pathname.startsWith(`${link.href}/`));
        return (
          <Link
            aria-current={active ? "page" : undefined}
            className={`shrink-0 rounded px-2.5 py-1.5 text-xs transition-colors hover:bg-raised hover:text-ink ${
              active ? "bg-raised text-ink" : "text-muted"
            }`}
            href={link.href}
            key={link.href}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
