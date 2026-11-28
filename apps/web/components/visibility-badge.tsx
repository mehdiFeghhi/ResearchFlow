"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { VisibilityValue } from "@paper-viewer/core/visibility";

/**
 * P3-T07 — a compact personal/workspace indicator. The value is already present
 * on objects the viewer is authorized to read; the badge exposes no email,
 * role, snapshot or existence information about hidden artifacts.
 */
export function VisibilityBadge({
  visibility,
  className = ""
}: {
  visibility: VisibilityValue;
  className?: string;
}) {
  const t = useTranslations("visibility");
  const personal = visibility === "PERSONAL";
  const label = t(personal ? "personal" : "workspace");
  return (
    <span
      data-testid="visibility-badge"
      data-visibility={visibility}
      aria-label={t("aria", { value: label })}
      title={t("aria", { value: label })}
      className={`inline-flex shrink-0 items-center gap-1 rounded-sm border px-1.5 py-0.5 text-[10px] font-medium ${
        personal
          ? "border-accent/40 bg-accent/5 text-accent"
          : "border-border bg-surface text-muted"
      } ${className}`}
    >
      <span aria-hidden>{personal ? "◈" : "◇"}</span>
      {label}
    </span>
  );
}
