import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { TOPIC_GRAPH_PATH, TOPIC_HIERARCHY_PATH } from "@/lib/topic-ui";

/** The two Topic experiences stay distinct routes; this is the shared switch. */
export async function TopicSubnav({ active }: { active: "hierarchy" | "graph" }) {
  const t = await getTranslations("topics");
  const items = [
    { key: "hierarchy" as const, href: TOPIC_HIERARCHY_PATH, label: t("hierarchyTab") },
    { key: "graph" as const, href: TOPIC_GRAPH_PATH, label: t("graphTab") }
  ];
  return (
    <nav aria-label={t("subnavAria")} className="flex flex-wrap gap-1 border-b border-border pb-2">
      {items.map((item) => {
        const isActive = item.key === active;
        return (
          <Link
            key={item.key}
            href={item.href}
            aria-current={isActive ? "page" : undefined}
            className={`rounded-md px-3 py-1.5 text-sm transition-colors duration-150 ${
              isActive
                ? "bg-accent/10 font-medium text-accent"
                : "text-muted hover:bg-surface hover:text-ink"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
