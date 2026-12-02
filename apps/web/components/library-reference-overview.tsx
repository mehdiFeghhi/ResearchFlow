import Link from "next/link";
import { getTranslations } from "next-intl/server";
import {
  listWorkspaceProjectReferences,
  listWorkspaceTaskReferences
} from "@/lib/library-references";

/**
 * L1a-08 — read-only Library resources referenced by the Workspace's Tasks or
 * Projects. Every resource is filtered by the L1a-03 read predicate and the
 * L1a-05 WORKSPACE release gate inside the service, so inaccessible rows and
 * counts never reach this component.
 */
export async function LibraryReferenceOverview({
  workspaceId,
  viewerId,
  kind
}: {
  workspaceId: string;
  viewerId: string;
  kind: "task" | "project";
}) {
  const t = await getTranslations("library");
  const groups =
    kind === "task"
      ? await listWorkspaceTaskReferences({ workspaceId, viewerId })
      : await listWorkspaceProjectReferences({ workspaceId, viewerId });

  return (
    <section className="rounded border border-border bg-white p-4 shadow-card">
      <h2 className="text-sm font-semibold">
        {kind === "task" ? t("referenceOverviewTasksTitle") : t("referenceOverviewProjectsTitle")}
      </h2>
      {groups.length === 0 ? (
        <p className="mt-2 text-xs text-muted">{t("referenceOverviewEmpty")}</p>
      ) : (
        <div className="mt-2 space-y-3">
          {groups.map((group) => (
            <div key={group.id}>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                <span className="font-medium text-ink">{group.label}</span>
                {group.archived ? (
                  <span className="rounded bg-surface px-1.5 py-0.5">{t("archivedBadge")}</span>
                ) : null}
              </div>
              <ul className="mt-1 flex flex-wrap gap-2">
                {group.resources.map((resource) => (
                  <li key={resource.resourceId}>
                    <Link
                      className="inline-flex items-center gap-1.5 rounded border border-border px-2 py-1 text-xs text-accent hover:bg-surface"
                      href={`/library/${resource.resourceId}`}
                    >
                      <span className="max-w-[18rem] truncate">{resource.title}</span>
                      {resource.state === "ARCHIVED" ? (
                        <span className="rounded bg-surface px-1 py-0.5 text-[10px] text-muted">
                          {t("archivedBadge")}
                        </span>
                      ) : null}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
