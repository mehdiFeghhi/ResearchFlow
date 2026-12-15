"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { toast } from "@/components/toast";

export function CreateWorkspaceForm() {
  const t = useTranslations("onboarding");
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!name.trim()) {
      toast.error(t("invalidName"));
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/workspaces", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name.trim() })
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        workspace?: { id: string };
      };
      if (!response.ok || !data.workspace?.id) {
        throw new Error(data.error ?? t("failed"));
      }
      router.push(`/w/${data.workspace.id}/journey`);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("failed"));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-4">
      <div>
        <label htmlFor="workspace-name" className="mb-1.5 block text-sm font-medium">
          {t("nameLabel")}
        </label>
        <input
          id="workspace-name"
          name="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={t("namePlaceholder")}
          maxLength={200}
          autoFocus
          className="w-full rounded border border-control px-3 py-2 outline-none transition-colors duration-150 focus:border-accent"
        />
      </div>
      <button
        type="submit"
        disabled={busy}
        className="w-full rounded bg-accent px-4 py-2.5 font-medium text-white transition-opacity duration-150 hover:opacity-90 disabled:opacity-60"
      >
        {busy ? t("creating") : t("create")}
      </button>
    </form>
  );
}
