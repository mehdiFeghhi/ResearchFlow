"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmDialog } from "./confirm-dialog";
import { toast } from "./toast";

/**
 * Archives a paper out of the library, from the paper's own page — the action
 * lives next to the paper you are actually reading rather than on a dense list
 * row, where a mis-aimed click used to archive the wrong article. Rendering is
 * admin-gated by the caller and the API enforces the same rule.
 */
export function RemovePaperButton({ paperId, paperTitle }: { paperId: string; paperTitle: string }) {
  const t = useTranslations("workspace");
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  async function handleRemove() {
    if (busy) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/papers/${paperId}/remove`, { method: "POST" });
      if (!response.ok) {
        toast.error(t("archiveFailed"));
        return;
      }
      toast.success(t("archiveDone"));
      // The resource still exists, so show the archived shelf rather than
      // pretending it was destroyed.
      router.push("/library?resourceState=ARCHIVED");
      router.refresh();
    } catch {
      toast.error(t("archiveFailed"));
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <>
      <button
        className="rounded border border-border px-2 py-1 text-xs text-muted transition-colors duration-150 hover:border-danger-border hover:text-danger"
        onClick={() => setConfirming(true)}
        type="button"
      >
        {t("archive")}
      </button>
      <ConfirmDialog
        open={confirming}
        message={t("archiveDialogMessage", { title: paperTitle })}
        confirmLabel={t("archive")}
        destructive={false}
        busy={busy}
        onConfirm={() => void handleRemove()}
        onCancel={() => {
          if (!busy) setConfirming(false);
        }}
      />
    </>
  );
}
