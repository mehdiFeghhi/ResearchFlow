import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { LibraryResourceSettings } from "@/components/library-resource-settings";
import { LibraryReferenceManager } from "@/components/library-reference-manager";
import {
  getLibraryResourceManagementView,
  LibraryManagementError
} from "@/lib/library-resource-management";
import { getLibraryReferenceManagementData } from "@/lib/library-references";
import { getWorkspaceContext } from "@/lib/workspace-context";

/**
 * L1a-06 — authorized management page for one WORKSPACE Library resource.
 *
 * The page itself performs no mutation. It resolves the L1a-03 access policy
 * and renders the controls the server says are allowed; every action is
 * re-authorized by the API before it changes data or writes an audit row.
 */
export default async function LibraryResourceManagePage({
  params
}: {
  params: Promise<{ resourceId: string }>;
}) {
  const context = await getWorkspaceContext({ allowSessionDefault: true });
  if (!context.ok) notFound();

  const { resourceId } = await params;
  if (!resourceId) notFound();

  let view;
  try {
    view = await getLibraryResourceManagementView({
      userId: context.user.id,
      workspaceId: context.workspaceId,
      resourceId
    });
  } catch (error) {
    if (error instanceof LibraryManagementError && error.status < 500) {
      notFound();
    }
    throw error;
  }

  const t = await getTranslations("library");
  const referenceData = await getLibraryReferenceManagementData({
    userId: context.user.id,
    workspaceId: context.workspaceId,
    resourceId
  });

  return (
    <section className="rounded border border-border bg-white shadow-card">
      <div className="border-b border-border px-4 py-3">
        <Link className="text-xs text-accent hover:underline" href="/library">
          {t("manageBack")}
        </Link>
        <h1 className="mt-1 text-lg font-semibold">{t("manageTitle")}</h1>
        <p className="mt-1 text-sm text-muted">{view.title}</p>
      </div>
      <div className="px-4 py-4">
        <LibraryResourceSettings workspaceId={context.workspaceId} view={view} />
        <div className="mt-4">
          <LibraryReferenceManager
            workspaceId={context.workspaceId}
            resourceId={resourceId}
            initial={referenceData}
          />
        </div>
      </div>
    </section>
  );
}
