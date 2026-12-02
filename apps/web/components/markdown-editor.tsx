"use client";

import React, { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { MarkdownBody } from "./markdown-body";

/**
 * P5-T02 — reusable Markdown editor for reading reports and findings.
 *
 * The write tab is a plain textarea (the server stores Markdown); the preview
 * tab reuses the existing safe `MarkdownBody` renderer, so raw HTML remains
 * disabled. The component owns no persistence and never trusts its value as
 * safe HTML.
 */
export function MarkdownEditor({
  id,
  name,
  label,
  value,
  onChange,
  rows = 4,
  maxLength,
  disabled = false,
  placeholder
}: {
  id: string;
  name?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  maxLength?: number;
  disabled?: boolean;
  placeholder?: string;
}) {
  const t = useTranslations("markdownEditor");
  const generatedId = useId();
  const textareaId = `${id || generatedId}-textarea`;
  const previewId = `${id || generatedId}-preview`;
  const countId = `${id || generatedId}-count`;
  const labelId = `${id || generatedId}-label`;
  const writeTabId = `${id || generatedId}-write-tab`;
  const previewTabId = `${id || generatedId}-preview-tab`;
  const [mode, setMode] = useState<"write" | "preview">("write");

  function tabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    setMode((previous) => (previous === "write" ? "preview" : "write"));
  }

  return (
    <div data-testid="markdown-editor" className="space-y-1">
      <div className="flex items-end justify-between gap-2">
        <label id={labelId} htmlFor={textareaId} className="text-xs font-medium text-muted">
          {label}
        </label>
        <div role="tablist" aria-label={t("tabsLabel")} className="inline-flex overflow-hidden rounded border border-control">
          <button
            id={writeTabId}
            type="button"
            role="tab"
            aria-selected={mode === "write"}
            aria-controls={textareaId}
            tabIndex={mode === "write" ? 0 : -1}
            onClick={() => setMode("write")}
            onKeyDown={tabKeyDown}
            className={`px-2 py-0.5 text-[11px] ${
              mode === "write" ? "bg-surface text-ink" : "bg-white text-muted"
            }`}
          >
            {t("write")}
          </button>
          <button
            id={previewTabId}
            type="button"
            role="tab"
            aria-selected={mode === "preview"}
            aria-controls={previewId}
            tabIndex={mode === "preview" ? 0 : -1}
            onClick={() => setMode("preview")}
            onKeyDown={tabKeyDown}
            className={`border-l border-control px-2 py-0.5 text-[11px] ${
              mode === "preview" ? "bg-surface text-ink" : "bg-white text-muted"
            }`}
          >
            {t("preview")}
          </button>
        </div>
      </div>

      <textarea
        id={textareaId}
        name={name}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={rows}
        maxLength={maxLength}
        disabled={disabled}
        placeholder={placeholder}
        aria-describedby={countId}
        aria-labelledby={labelId}
        className={`w-full rounded border border-control px-2 py-1 text-sm text-ink ${
          mode === "write" ? "" : "hidden"
        }`}
      />
      <div
        id={previewId}
        role="tabpanel"
        aria-labelledby={previewTabId}
        data-testid="markdown-preview"
        className={`min-h-[4rem] rounded border border-border bg-surface px-2 py-1.5 text-sm text-ink ${
          mode === "preview" ? "" : "hidden"
        }`}
      >
        {value.trim() === "" ? (
          <p className="text-xs text-muted">{t("emptyPreview")}</p>
        ) : (
          <MarkdownBody className="text-sm">{value}</MarkdownBody>
        )}
      </div>

      <p id={countId} className="text-right text-[10px] text-muted">
        {maxLength === undefined
          ? t("characterCount", { count: value.length })
          : t("characterCountWithMax", { count: value.length, max: maxLength })}
      </p>
    </div>
  );
}
