import { redirect } from "next/navigation";
import { ContributionPanel } from "@/components/contribution-panel";
import { getWorkspaceContext } from "@/lib/workspace-context";

/** P3-T07 — contribution history page. Tenancy is resolved server-side; the
 * client panel receives only the authoritative workspace id, never a value
 * chosen from the URL. */
export default async function ContributionsPage() {
  const context = await getWorkspaceContext({ allowSessionDefault: true });
  if (!context.ok) {
    if (context.reason === "UNAUTHENTICATED") redirect("/login");
    if (context.reason === "NO_WORKSPACE") redirect("/onboarding");
    redirect("/no-access");
  }

  return <ContributionPanel workspaceId={context.workspaceId} />;
}
