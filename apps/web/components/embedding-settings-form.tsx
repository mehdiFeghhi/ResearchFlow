"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  EMBEDDING_PROVIDERS,
  MAX_EMBEDDING_BATCH_SIZE,
  MAX_EMBEDDING_DIMENSIONS,
  MAX_EMBEDDING_TIMEOUT_MS,
  MIN_EMBEDDING_TIMEOUT_MS
} from "@/lib/embedding/types";

type ConfigView = {
  configured: boolean;
  provider: string;
  baseUrl: string;
  model: string;
  modelRevision: string;
  dimensions: number;
  distanceMetric: string;
  normalization: string;
  batchSize: number;
  timeoutMs: number;
  apiKeyMasked: string;
};

type TestResult =
  | { ok: true; model: string; dimensions: number }
  | { ok: false; message: string };

/**
 * Embedding provider configuration.
 *
 * The worker owns retrieval; this form only edits the Workspace's independent
 * embedding endpoint through the existing settings API. The API key is never
 * prefilled and is only ever returned masked. "Test" and "Save" are distinct
 * operations so a successful save is never presented as a successful probe.
 */
export function EmbeddingSettingsForm() {
  const t = useTranslations("settingsEmbedding");
  const [config, setConfig] = useState<ConfigView | null>(null);
  const [provider, setProvider] = useState(EMBEDDING_PROVIDERS[0]);
  const [baseUrl, setBaseUrl] = useState("");
  const [model, setModel] = useState("");
  const [modelRevision, setModelRevision] = useState("unpinned");
  const [dimensions, setDimensions] = useState("");
  const [distanceMetric, setDistanceMetric] = useState("Cosine");
  const [normalization, setNormalization] = useState("provider");
  const [batchSize, setBatchSize] = useState("32");
  const [timeoutMs, setTimeoutMs] = useState("30000");
  const [apiKey, setApiKey] = useState("");
  const [loadError, setLoadError] = useState("");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [saveError, setSaveError] = useState("");

  function applyConfig(next: ConfigView) {
    setConfig(next);
    setProvider(
      (EMBEDDING_PROVIDERS as readonly string[]).includes(next.provider)
        ? (next.provider as (typeof EMBEDDING_PROVIDERS)[number])
        : EMBEDDING_PROVIDERS[0]
    );
    setBaseUrl(next.baseUrl);
    setModel(next.model);
    setModelRevision(next.modelRevision || "unpinned");
    setDimensions(next.dimensions > 0 ? String(next.dimensions) : "");
    setDistanceMetric(next.distanceMetric || "Cosine");
    setNormalization(next.normalization || "provider");
    setBatchSize(String(next.batchSize || 32));
    setTimeoutMs(String(next.timeoutMs || 30000));
  }

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const response = await fetch("/api/settings/embedding", {
          headers: { accept: "application/json" }
        });
        if (!response.ok) {
          if (!cancelled) setLoadError(t("loadFailed"));
          return;
        }
        const data = (await response.json()) as ConfigView;
        if (!cancelled) applyConfig(data);
      } catch {
        if (!cancelled) setLoadError(t("loadFailed"));
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [t]);

  function payload() {
    const body: Record<string, unknown> = {
      provider,
      baseUrl: baseUrl.trim(),
      model: model.trim(),
      modelRevision: modelRevision.trim() || "unpinned",
      dimensions: Number(dimensions),
      distanceMetric,
      normalization,
      batchSize: Number(batchSize),
      timeoutMs: Number(timeoutMs)
    };
    if (apiKey.trim()) body.apiKey = apiKey.trim();
    return body;
  }

  async function handleTest() {
    if (testing) return;
    setTesting(true);
    setTestResult(null);
    setSaveMessage("");
    setSaveError("");
    try {
      const res = await fetch("/api/settings/embedding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baseUrl: baseUrl.trim(),
          model: model.trim(),
          timeoutMs: Number(timeoutMs),
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {})
        })
      });
      const data = (await res.json().catch(() => null)) as
        | { ok?: boolean; model?: string; dimensions?: number; message?: string }
        | null;
      if (!res.ok || !data?.ok) {
        setTestResult({ ok: false, message: data?.message ?? t("testFailed") });
        return;
      }
      setTestResult({
        ok: true,
        model: data.model ?? model,
        dimensions: data.dimensions ?? Number(dimensions)
      });
    } catch {
      setTestResult({ ok: false, message: t("testFailed") });
    } finally {
      setTesting(false);
    }
  }

  async function handleSave() {
    if (saving) return;
    if (
      !baseUrl.trim() ||
      !model.trim() ||
      !Number.isFinite(Number(dimensions)) ||
      Number(dimensions) < 1
    ) {
      setSaveError(t("validationRequired"));
      return;
    }
    setSaving(true);
    setSaveMessage("");
    setSaveError("");
    setTestResult(null);
    try {
      const res = await fetch("/api/settings/embedding", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload())
      });
      const data = (await res.json().catch(() => null)) as
        | (ConfigView & { error?: string })
        | null;
      if (!res.ok) {
        setSaveError(data?.error ?? t("saveFailed"));
        return;
      }
      if (data) applyConfig(data);
      setApiKey("");
      setSaveMessage(t("saved"));
    } catch {
      setSaveError(t("saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  if (loadError) {
    return (
      <p className="mt-6 rounded-lg border border-danger-border bg-danger-surface px-4 py-3 text-sm text-danger" role="alert">
        {loadError}
      </p>
    );
  }

  if (!config) {
    return <p className="mt-6 text-sm text-muted">{t("loading")}</p>;
  }

  const busy = testing || saving;
  const apiKeyPlaceholder = config.apiKeyMasked
    ? t("apiKeyPlaceholderMasked", { masked: config.apiKeyMasked })
    : t("apiKeyPlaceholder");

  return (
    <div className="mt-6 space-y-5">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border/70 bg-surface/50 px-3 py-2.5">
        <span className="text-xs text-muted">{t("sourceLabel")}</span>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
            config.configured
              ? "border-success/30 bg-success-surface text-success"
              : "border-border bg-raised text-muted"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              config.configured ? "bg-success" : "bg-muted"
            }`}
          />
          {config.configured ? t("configured") : t("notConfigured")}
        </span>
        <span className="ms-auto max-w-md text-[11px] leading-relaxed text-muted">
          {t("independenceNote")}
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("provider")} htmlFor="embedding-provider">
          <select
            className="w-full rounded-md border border-control bg-surface px-3 py-2 text-sm"
            id="embedding-provider"
            onChange={(event) =>
              setProvider(event.target.value as (typeof EMBEDDING_PROVIDERS)[number])
            }
            value={provider}
          >
            {EMBEDDING_PROVIDERS.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </Field>

        <Field label={t("model")} hint={t("modelHint")} htmlFor="embedding-model">
          <input
            className="w-full rounded-md border border-control bg-surface px-3 py-2 text-sm"
            id="embedding-model"
            onChange={(event) => setModel(event.target.value)}
            placeholder="text-embedding-3-small"
            value={model}
          />
        </Field>
      </div>

      <Field label={t("baseUrl")} hint={t("baseUrlHint")} htmlFor="embedding-base-url">
        <input
          className="w-full rounded-md border border-control bg-surface px-3 py-2 text-sm"
          id="embedding-base-url"
          onChange={(event) => setBaseUrl(event.target.value)}
          placeholder="https://api.openai.com/v1"
          value={baseUrl}
        />
      </Field>

      <Field label={t("apiKey")} hint={t("apiKeyHint")} htmlFor="embedding-api-key">
        <input
          autoComplete="off"
          className="w-full rounded-md border border-control bg-surface px-3 py-2 text-sm"
          id="embedding-api-key"
          onChange={(event) => setApiKey(event.target.value)}
          placeholder={apiKeyPlaceholder}
          type="password"
          value={apiKey}
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label={t("dimensions")} hint={t("dimensionsHint")} htmlFor="embedding-dimensions">
          <input
            className="w-full rounded-md border border-control bg-surface px-3 py-2 text-sm rf-tabular"
            id="embedding-dimensions"
            inputMode="numeric"
            max={MAX_EMBEDDING_DIMENSIONS}
            min={1}
            onChange={(event) => setDimensions(event.target.value)}
            placeholder="1536"
            type="number"
            value={dimensions}
          />
        </Field>

        <Field label={t("modelRevision")} hint={t("modelRevisionHint")} htmlFor="embedding-revision">
          <input
            className="w-full rounded-md border border-control bg-surface px-3 py-2 text-sm"
            id="embedding-revision"
            onChange={(event) => setModelRevision(event.target.value)}
            value={modelRevision}
          />
        </Field>

        <Field label={t("distanceMetric")} htmlFor="embedding-metric">
          <select
            className="w-full rounded-md border border-control bg-surface px-3 py-2 text-sm"
            id="embedding-metric"
            onChange={(event) => setDistanceMetric(event.target.value)}
            value={distanceMetric}
          >
            {["Cosine", "Dot", "Euclid", "Manhattan"].map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
        </Field>

        <Field label={t("normalization")} htmlFor="embedding-normalization">
          <select
            className="w-full rounded-md border border-control bg-surface px-3 py-2 text-sm"
            id="embedding-normalization"
            onChange={(event) => setNormalization(event.target.value)}
            value={normalization}
          >
            {["provider", "l2", "none"].map((item) => (
              <option key={item} value={item}>{item}</option>
            ))}
          </select>
        </Field>

        <Field label={t("batchSize")} htmlFor="embedding-batch">
          <input
            className="w-full rounded-md border border-control bg-surface px-3 py-2 text-sm rf-tabular"
            id="embedding-batch"
            max={MAX_EMBEDDING_BATCH_SIZE}
            min={1}
            onChange={(event) => setBatchSize(event.target.value)}
            type="number"
            value={batchSize}
          />
        </Field>

        <Field label={t("timeoutMs")} hint={t("timeoutHint")} htmlFor="embedding-timeout">
          <input
            className="w-full rounded-md border border-control bg-surface px-3 py-2 text-sm rf-tabular"
            id="embedding-timeout"
            max={MAX_EMBEDDING_TIMEOUT_MS}
            min={MIN_EMBEDDING_TIMEOUT_MS}
            onChange={(event) => setTimeoutMs(event.target.value)}
            type="number"
            value={timeoutMs}
          />
        </Field>
      </div>

      <p className="rounded-md border border-border/60 bg-surface/40 px-3 py-2 text-[11px] leading-relaxed text-muted">
        {t("secretNote")}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <button
          className="rounded-md border border-border px-3.5 py-2 text-sm font-medium text-ink transition-colors hover:border-accent/40 hover:text-accent disabled:opacity-50"
          disabled={busy}
          onClick={() => void handleTest()}
          type="button"
        >
          {testing ? t("testing") : t("test")}
        </button>
        <button
          className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-accent-contrast transition-opacity hover:opacity-90 disabled:opacity-50"
          disabled={busy}
          onClick={() => void handleSave()}
          type="button"
        >
          {saving ? t("saving") : t("save")}
        </button>
        {saveMessage ? (
          <span className="text-sm text-success" role="status">{saveMessage}</span>
        ) : null}
        {saveError ? (
          <span className="text-sm text-danger" role="alert">{saveError}</span>
        ) : null}
      </div>

      {testResult ? (
        <p
          className={`rounded-lg border px-3 py-2.5 text-sm ${
            testResult.ok
              ? "border-success/30 bg-success-surface text-success"
              : "border-danger-border bg-danger-surface text-danger"
          }`}
          role="status"
        >
          {testResult.ok
            ? t("testSuccess", { dimensions: testResult.dimensions })
            : testResult.message}
        </p>
      ) : null}
    </div>
  );
}

function Field({
  label,
  hint,
  htmlFor,
  children
}: {
  label: string;
  hint?: string;
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label className="text-sm font-medium text-ink" htmlFor={htmlFor}>{label}</label>
      {hint ? <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{hint}</p> : null}
      <div className="mt-1">{children}</div>
    </div>
  );
}
