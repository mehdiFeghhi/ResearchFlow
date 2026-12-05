"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ConfirmDialog } from "./confirm-dialog";
import { toast } from "./toast";

/**
 * Row-level "Remove from Library" action.
 *
 * This is a scoped removal, not a hard delete: the server maps it to the
 * reversible LibraryResource archive transition. The confirmation copy says so
 * explicitly, and the component never infers permission — the row is rendered
 * only when the server already authorized management.
 */
export function LibraryRemoveButton({
  workspaceId,
  resourceId,
  title
}: {
  workspaceId: string;
  resourceId: string;
  title: string;
}) {
  const t = useTranslations("library");
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  async function remove() {
    if (busy) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/w/${workspaceId}/library/${resourceId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "remove", confirm: true })
      });
      if (!response.ok) {
        toast.error(t("removeFailed"));
        return;
      }
      toast.success(t("removed"));
      router.refresh();
    } catch {
      toast.error(t("removeFailed"));
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <>
      <button
        type="button"
        data-testid="library-remove-button"
        aria-label={t("removeFromLibraryLabel", { title })}
        className="rounded border border-border px-2 py-1 text-xs text-muted transition-colors duration-150 hover:bg-surface hover:text-ink disabled:opacity-60"
        disabled={busy}
        onClick={() => setConfirming(true)}
      >
        {t("removeFromLibrary")}
      </button>

      <ConfirmDialog
        open={confirming}
        message={t("removeConfirm", { title })}
        confirmLabel={t("removeFromLibrary")}
        busy={busy}
        destructive={false}
        onConfirm={() => void remove()}
        onCancel={() => {
          if (!busy) setConfirming(false);
        }}
      />
    </>
  );
}
