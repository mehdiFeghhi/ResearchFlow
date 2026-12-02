"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ConfirmDialog } from "./confirm-dialog";
import { toast } from "./toast";
import type { LibraryResourceManagementView } from "@/lib/library-resource-management";

/**
 * L1a-06 management surface for one Library resource.
 *
 * The server renders the authorized view and the API re-checks every action.
 * The component only decides what to show and whether a control is enabled; it
 * never infers a permission from the current user's role.
 */
export function LibraryResourceSettings({
  workspaceId,
  view
}: {
  workspaceId: string;
  view: LibraryResourceManagementView;
}) {
  const t = useTranslations("library");
  const router = useRouter();
  const [description, setDescription] = useState(view.description ?? "");
  const [descriptionBusy, setDescriptionBusy] = useState(false);
  const [ownerId, setOwnerId] = useState("");
  const [ownerBusy, setOwnerBusy] = useState(false);
  const [confirmingTransfer, setConfirmingTransfer] = useState(false);
  const [lifecycleBusy, setLifecycleBusy] = useState(false);
  const [confirmingLifecycle, setConfirmingLifecycle] = useState<"archive" | "restore" | null>(
    null
  );

  useEffect(() => {
    setDescription(view.description ?? "");
  }, [view.description]);

  const ownerOptions = view.eligibleOwners.filter((owner) => owner.id !== view.ownerId);
  const selectedOwner = ownerOptions.find((owner) => owner.id === ownerId);

  async function saveDescription() {
    if (!view.canEditDescription || descriptionBusy) return;
    setDescriptionBusy(true);
    try {
      const response = await fetch(`/api/w/${workspaceId}/library/${view.resourceId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "updateDescription", description })
      });
      if (!response.ok) {
        toast.error(t("manageSaveFailed"));
        return;
      }
      toast.success(t("manageDescriptionSaved"));
      router.refresh();
    } catch {
      toast.error(t("manageSaveFailed"));
    } finally {
      setDescriptionBusy(false);
    }
  }

  async function transferOwner() {
    if (!selectedOwner || ownerBusy) return;
    setOwnerBusy(true);
    try {
      const response = await fetch(`/api/w/${workspaceId}/library/${view.resourceId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "transferOwner", ownerId: selectedOwner.id })
      });
      if (!response.ok) {
        toast.error(t("manageTransferFailed"));
        return;
      }
      setOwnerId("");
      toast.success(t("manageTransferred"));
      router.refresh();
    } catch {
      toast.error(t("manageTransferFailed"));
    } finally {
      setOwnerBusy(false);
      setConfirmingTransfer(false);
    }
  }

  async function changeLifecycle(action: "archive" | "restore") {
    if (lifecycleBusy) return;
    setLifecycleBusy(true);
    try {
      const response = await fetch(`/api/w/${workspaceId}/library/${view.resourceId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, confirm: true })
      });
      if (!response.ok) {
        toast.error(t("manageLifecycleFailed"));
        return;
      }
      toast.success(action === "archive" ? t("manageArchived") : t("manageRestored"));
      router.refresh();
    } catch {
      toast.error(t("manageLifecycleFailed"));
    } finally {
      setLifecycleBusy(false);
      setConfirmingLifecycle(null);
    }
  }

  return (
    <div className="space-y-4">
      {!view.canEditDescription &&
      !view.canTransferOwner &&
      !view.canArchive &&
      !view.canRestore ? (
        <p className="rounded border border-border bg-surface px-3 py-2 text-xs text-muted">
          {t("manageReadOnly")}
        </p>
      ) : null}

      <section className="rounded border border-border bg-white p-4 shadow-card">
        <h2 className="text-sm font-semibold">{t("manageDescriptionHeading")}</h2>
        <p className="mt-1 text-xs text-muted">{t("manageDescriptionHint")}</p>
        <label className="mt-3 block text-xs font-medium text-muted" htmlFor="library-description">
          {t("manageDescriptionLabel")}
        </label>
        <textarea
          id="library-description"
          className="mt-1 min-h-28 w-full rounded border border-control bg-white px-2 py-1.5 text-sm disabled:opacity-60"
          value={description}
          maxLength={5000}
          disabled={!view.canEditDescription || descriptionBusy}
          onChange={(event) => setDescription(event.target.value)}
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="rounded border border-border bg-white px-3 py-1.5 text-sm text-muted transition-colors duration-150 hover:bg-surface hover:text-ink disabled:opacity-60"
            disabled={!view.canEditDescription || descriptionBusy}
            onClick={() => void saveDescription()}
          >
            {t("manageDescriptionSave")}
          </button>
          <span className="text-[11px] text-muted tabular-nums">
            {description.length}/5000
          </span>
        </div>
      </section>

      <section className="rounded border border-border bg-white p-4 shadow-card">
        <h2 className="text-sm font-semibold">{t("manageOwnershipHeading")}</h2>
        <p className="mt-1 text-sm">
          {t("manageOwner", { name: view.ownerName })}
          {!view.ownerIsActiveMember && view.ownerId ? (
            <span className="ml-2 rounded bg-surface px-1.5 py-0.5 text-[11px] text-muted">
              {t("manageOwnerInactive")}
            </span>
          ) : null}
        </p>
        {view.canTransferOwner ? (
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="text-xs font-medium text-muted" htmlFor="library-owner">
              {t("manageOwnerSelect")}
              <select
                id="library-owner"
                className="mt-1 block min-w-56 rounded border border-control bg-white px-2 py-1.5 text-sm disabled:opacity-60"
                value={ownerId}
                disabled={ownerBusy || ownerOptions.length === 0}
                onChange={(event) => setOwnerId(event.target.value)}
              >
                <option value="">{t("manageOwnerChoose")}</option>
                {ownerOptions.map((owner) => (
                  <option key={owner.id} value={owner.id}>
                    {owner.label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="rounded border border-border bg-white px-3 py-1.5 text-sm text-muted transition-colors duration-150 hover:bg-surface hover:text-ink disabled:opacity-60"
              disabled={!selectedOwner || ownerBusy}
              onClick={() => setConfirmingTransfer(true)}
            >
              {t("manageTransfer")}
            </button>
          </div>
        ) : null}
      </section>

      <section className="rounded border border-border bg-white p-4 shadow-card">
        <h2 className="text-sm font-semibold">{t("manageLifecycleHeading")}</h2>
        {view.state === "ARCHIVED" ? (
          <p className="mt-1 text-sm">
            <span className="rounded bg-surface px-1.5 py-0.5 text-[11px] text-muted">
              {t("archivedBadge")}
            </span>
            <span className="ml-2 text-xs text-muted">{t("manageArchivedHint")}</span>
          </p>
        ) : null}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {view.canArchive ? (
            <button
              type="button"
              className="rounded border border-border bg-white px-3 py-1.5 text-sm text-muted transition-colors duration-150 hover:bg-surface hover:text-ink disabled:opacity-60"
              disabled={lifecycleBusy}
              onClick={() => setConfirmingLifecycle("archive")}
            >
              {t("manageArchive")}
            </button>
          ) : null}
          {view.canRestore ? (
            <button
              type="button"
              className="rounded border border-border bg-white px-3 py-1.5 text-sm text-muted transition-colors duration-150 hover:bg-surface hover:text-ink disabled:opacity-60"
              disabled={lifecycleBusy}
              onClick={() => setConfirmingLifecycle("restore")}
            >
              {t("manageRestore")}
            </button>
          ) : null}
        </div>
      </section>

      <section className="rounded border border-border bg-white p-4 shadow-card">
        <fieldset className="mt-2 space-y-2" disabled={!view.canChangeScope}>
          <legend className="sr-only">{t("manageScopeLabel")}</legend>
          <label className="flex items-start gap-2 text-sm">
            <input type="radio" name="library-access-scope" value="WORKSPACE" checked readOnly />
            <span>
              <span className="font-medium">{t("manageScopeWorkspace")}</span>
              <span className="block text-xs text-muted">{t("manageScopeWorkspaceHint")}</span>
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm opacity-70">
            <input type="radio" name="library-access-scope" value="PRIVATE" disabled />
            <span>
              <span className="font-medium">{t("manageScopePrivate")}</span>
              <span className="block text-xs text-muted">{t("manageScopeReleaseGate")}</span>
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm opacity-70">
            <input type="radio" name="library-access-scope" value="TASK_PARTICIPANTS" disabled />
            <span className="font-medium">{t("manageScopeTask")}</span>
          </label>
        </fieldset>
        <button
          type="button"
          className="mt-3 rounded border border-border bg-white px-3 py-1.5 text-sm text-muted disabled:opacity-60"
          disabled={!view.canChangeScope}
        >
          {t("manageScopeSave")}
        </button>
        <p className="mt-2 text-xs text-muted" role="status">
          {view.scopeChangeBlockedBy === "OWNER_ONLY"
            ? t("manageScopeOwnerOnly")
            : t("manageScopeReleaseGate")}
        </p>
      </section>

      <section className="rounded border border-border bg-surface p-4">
        <h2 className="text-sm font-semibold">{t("manageImpactHeading")}</h2>
        <p className="mt-1 text-xs text-muted">
          {t("manageImpactReferences", {
            taskCount: view.impact.activeTaskReferences,
            projectCount: view.impact.activeProjectReferences
          })}
        </p>
        <p className="mt-1 text-xs text-muted">{t("manageImpactCopied")}</p>
      </section>

      <ConfirmDialog
        open={confirmingLifecycle !== null}
        message={
          confirmingLifecycle === "restore"
            ? t("manageRestoreConfirm", { title: view.title })
            : t("manageArchiveConfirm", { title: view.title })
        }
        confirmLabel={
          confirmingLifecycle === "restore" ? t("manageRestore") : t("manageArchive")
        }
        busy={lifecycleBusy}
        destructive={false}
        onConfirm={() => {
          if (confirmingLifecycle) void changeLifecycle(confirmingLifecycle);
        }}
        onCancel={() => {
          if (!lifecycleBusy) setConfirmingLifecycle(null);
        }}
      />

      <ConfirmDialog
        open={confirmingTransfer}
        message={
          selectedOwner
            ? t("manageTransferConfirm", { name: selectedOwner.label })
            : t("manageTransfer")
        }
        confirmLabel={t("manageTransfer")}
        busy={ownerBusy}
        destructive={false}
        onConfirm={() => void transferOwner()}
        onCancel={() => {
          if (!ownerBusy) setConfirmingTransfer(false);
        }}
      />
    </div>
  );
}
