"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
  INFERENCE_POLICIES,
  PROVIDER_CATALOG,
  PROVIDER_KIND_LIST,
  type InferencePolicyValue,
  type ProviderKindValue
} from "@paper-viewer/core/providers";
import { toast } from "@/components/toast";

type ConnectionView = {
  id: string;
  ownerType: "USER" | "WORKSPACE";
  provider: ProviderKindValue;
  providerLabel: string;
  name: string;
  baseUrl: string;
  defaultModel: string | null;
  models: string[];
  isDefault: boolean;
  status: string;
  lastTestedAt: string | null;
  lastTestError: string | null;
  apiKeyMasked: string | null;
  executable: boolean;
  capabilities: {
    supportsStreaming: boolean;
    supportsTools: boolean;
    supportsModelDiscovery: boolean;
    promptCaching: string;
    cacheReadMetrics: boolean;
    cacheWriteMetrics: boolean;
    stickyRouting: boolean;
    subscriptionEligible: boolean;
  };
  restrictions: string[];
};

type ProvidersResponse = {
  inferencePolicy: InferencePolicyValue;
  personal: ConnectionView[];
  workspace: {
    id: string;
    name: string;
    role: string;
    writable: boolean;
    canManage: boolean;
    connections: ConnectionView[];
  };
  legacyWorkspaceDefault: { available: boolean };
};

type TestResult = { ok: boolean; status: number; models: string[]; total: number; message: string };

function statusClass(status: string): string {
  if (status === "HEALTHY") return "border-success-border bg-success-surface text-success-deep";
  if (status === "FAILED" || status === "REVOKED") return "border-danger-border bg-danger-surface text-danger-deep";
  return "border-border bg-surface text-muted";
}

function ConnectionCard({
  connection,
  onChanged,
  editable
}: {
  connection: ConnectionView;
  onChanged: () => void;
  editable: boolean;
}) {
  const t = useTranslations("providers");
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(connection.name);
  const [baseUrl, setBaseUrl] = useState(connection.baseUrl);
  const [defaultModel, setDefaultModel] = useState(connection.defaultModel ?? "");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [testMessage, setTestMessage] = useState<string | null>(null);

  async function call(url: string, method: string, body?: unknown) {
    setBusy(true);
    setTestMessage(null);
    try {
      const response = await fetch(url, {
        method,
        ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      });
      const data = (await response.json().catch(() => null)) as
        | { error?: string; result?: TestResult; ok?: boolean }
        | null;
      if (!response.ok) {
        toast.error(data?.error ?? t("actionFailed"));
        return false;
      }
      if (method === "POST") {
        const result = data?.result;
        setTestMessage(result ? `${result.ok ? "✓" : "✗"} ${result.message}` : t("testDone"));
      }
      onChanged();
      return true;
    } catch {
      toast.error(t("actionFailed"));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit() {
    const payload: Record<string, unknown> = {
      name: name.trim(),
      baseUrl: baseUrl.trim(),
      defaultModel: defaultModel.trim()
    };
    if (apiKey.trim()) payload.apiKey = apiKey.trim();
    const ok = await call(`/api/providers/${connection.id}`, "PATCH", payload);
    if (ok) {
      setApiKey("");
      setEditing(false);
      toast.success(t("saved"));
    }
  }

  async function revoke() {
    if (!window.confirm(t("revokeConfirm", { name: connection.name }))) return;
    const ok = await call(`/api/providers/${connection.id}`, "DELETE");
    if (ok) toast.success(t("revoked"));
  }

  return (
    <article className="min-w-0 rounded-lg border border-border bg-surface/40 p-3" data-testid={`provider-connection-${connection.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-medium">{connection.name}</h3>
            <span className="rounded border border-border bg-canvas/50 px-1.5 py-0.5 text-[11px] text-muted">{connection.providerLabel}</span>
            {connection.isDefault ? (
              <span className="rounded border border-accent/40 bg-accent/10 px-1.5 py-0.5 text-[11px] text-accent">{t("defaultBadge")}</span>
            ) : null}
            <span className={`rounded border px-1.5 py-0.5 text-[11px] ${statusClass(connection.status)}`}>
              {t(`status${connection.status}` as "statusHEALTHY" | "statusFAILED" | "statusUNTESTED" | "statusREVOKED")}
            </span>
          </div>
          <p className="mt-1 break-all font-mono text-xs text-muted" dir="ltr">{connection.baseUrl}</p>
          <p className="mt-1 text-xs text-muted">
            {t("modelLabel")}: <span dir="ltr">{connection.defaultModel ?? t("noModel")}</span>
            {connection.apiKeyMasked ? <> · {t("keyLabel")}: <span dir="ltr">{connection.apiKeyMasked}</span></> : null}
            {connection.lastTestedAt ? <> · {t("lastTested", { date: new Date(connection.lastTestedAt).toLocaleString() })}</> : null}
          </p>
        </div>
        {editable ? (
          <div className="flex flex-wrap gap-1.5">
            <button className="rounded border border-border px-2.5 py-1 text-xs hover:bg-raised disabled:opacity-50" disabled={busy} onClick={() => void call(`/api/providers/${connection.id}/test`, "POST")} type="button">
              {t("test")}
            </button>
            {!connection.isDefault ? (
              <button className="rounded border border-border px-2.5 py-1 text-xs hover:bg-raised disabled:opacity-50" disabled={busy} onClick={() => void call(`/api/providers/${connection.id}`, "PATCH", { isDefault: true })} type="button">
                {t("setDefault")}
              </button>
            ) : null}
            <button className="rounded border border-border px-2.5 py-1 text-xs hover:bg-raised disabled:opacity-50" disabled={busy} onClick={() => setEditing((value) => !value)} type="button">
              {editing ? t("cancel") : t("edit")}
            </button>
            <button className="rounded border border-danger-border px-2.5 py-1 text-xs text-danger hover:bg-danger-surface disabled:opacity-50" disabled={busy} onClick={() => void revoke()} type="button">
              {t("revoke")}
            </button>
          </div>
        ) : null}
      </div>

      {testMessage ? <p className="mt-2 text-xs text-muted" role="status">{testMessage}</p> : null}
      {connection.lastTestError ? <p className="mt-2 text-xs text-danger" role="alert">{connection.lastTestError}</p> : null}

      {editing ? (
        <div className="mt-3 grid min-w-0 gap-2 border-t border-border pt-3 sm:grid-cols-2">
          <label className="grid min-w-0 gap-1 text-xs">
            <span className="font-medium">{t("connectionName")}</span>
            <input className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm" maxLength={100} onChange={(event) => setName(event.target.value)} value={name} />
          </label>
          <label className="grid min-w-0 gap-1 text-xs">
            <span className="font-medium">{t("baseUrl")}</span>
            <input className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 font-mono text-sm" dir="ltr" onChange={(event) => setBaseUrl(event.target.value)} value={baseUrl} />
          </label>
          <label className="grid min-w-0 gap-1 text-xs">
            <span className="font-medium">{t("defaultModel")}</span>
            <input className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm" dir="ltr" onChange={(event) => setDefaultModel(event.target.value)} value={defaultModel} />
          </label>
          <label className="grid min-w-0 gap-1 text-xs">
            <span className="font-medium">{t("replaceKey")}</span>
            <input autoComplete="off" className="w-full min-w-0 rounded border border-control bg-canvas/60 px-2.5 py-1.5 text-sm" onChange={(event) => setApiKey(event.target.value)} placeholder={connection.apiKeyMasked ?? t("apiKeyPlaceholder")} type="password" value={apiKey} />
          </label>
          <div className="sm:col-span-2">
            <button className="rounded bg-accent px-3 py-1.5 text-xs font-medium text-accent-contrast disabled:opacity-50" disabled={busy} onClick={() => void saveEdit()} type="button">
              {t("saveChanges")}
            </button>
          </div>
        </div>
      ) : null}

      <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-muted">
        <span className="rounded bg-canvas/50 px-1.5 py-0.5">{t("cachingLabel")}: {connection.capabilities.promptCaching}</span>
        {connection.capabilities.cacheReadMetrics ? <span className="rounded bg-canvas/50 px-1.5 py-0.5">{t("cacheReadMetrics")}</span> : null}
        {connection.capabilities.cacheWriteMetrics ? <span className="rounded bg-canvas/50 px-1.5 py-0.5">{t("cacheWriteMetrics")}</span> : null}
        {connection.capabilities.supportsTools ? <span className="rounded bg-canvas/50 px-1.5 py-0.5">{t("supportsTools")}</span> : null}
        {connection.capabilities.stickyRouting ? <span className="rounded bg-canvas/50 px-1.5 py-0.5">{t("stickyRouting")}</span> : null}
      </div>
      {connection.restrictions.length > 0 && editing ? (
        <ul className="mt-2 list-disc space-y-1 ps-4 text-[11px] text-muted">
          {connection.restrictions.map((restriction) => <li key={restriction}>{restriction}</li>)}
        </ul>
      ) : null}
    </article>
  );
}

const POLICY_KEYS: Record<InferencePolicyValue, string> = {
  SHARED_ONLY: "policySharedOnly",
  PERSONAL_ONLY: "policyPersonalOnly",
  LOCAL_ONLY: "policyLocalOnly",
  EXPLICIT_FALLBACK: "policyExplicitFallback"
};

const POLICY_HINT_KEYS: Record<InferencePolicyValue, string> = {
  SHARED_ONLY: "policySharedOnlyHint",
  PERSONAL_ONLY: "policyPersonalOnlyHint",
  LOCAL_ONLY: "policyLocalOnlyHint",
  EXPLICIT_FALLBACK: "policyExplicitFallbackHint"
};

export function ProvidersPanel() {
  const t = useTranslations("providers");
  const [data, setData] = useState<ProvidersResponse | null>(null);
  const [loadError, setLoadError] = useState("");
  const [scope, setScope] = useState<"personal" | "workspace">("personal");
  // Default to the provider-neutral OpenAI-compatible endpoint; specific vendors are explicit choices.
  const [provider, setProvider] = useState<ProviderKindValue>("OPENAI_COMPATIBLE");
  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState(PROVIDER_CATALOG.OPENAI_COMPATIBLE.defaultBaseUrl);
  const [apiKey, setApiKey] = useState("");
  const [defaultModel, setDefaultModel] = useState(PROVIDER_CATALOG.OPENAI_COMPATIBLE.defaultModel ?? "");
  const [isDefault, setIsDefault] = useState(true);
  const [busy, setBusy] = useState(false);
  const [draftTest, setDraftTest] = useState<TestResult | null>(null);
  const [formError, setFormError] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/providers", { cache: "no-store" });
      const body = (await response.json().catch(() => null)) as ProvidersResponse & { error?: string } | null;
      if (!response.ok || !body) {
        setLoadError(body?.error ?? t("loadFailed"));
        return;
      }
      setData(body);
      setLoadError("");
    } catch {
      setLoadError(t("loadFailed"));
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const catalog = PROVIDER_CATALOG[provider];
  const executableProviders = useMemo(() => PROVIDER_KIND_LIST.filter((entry) => entry.executable), []);

  function selectProvider(next: ProviderKindValue) {
    setProvider(next);
    const entry = PROVIDER_CATALOG[next];
    setBaseUrl(entry.defaultBaseUrl);
    setDefaultModel(entry.defaultModel ?? "");
    setDraftTest(null);
  }

  async function changePolicy(next: InferencePolicyValue) {
    setData((current) => (current ? { ...current, inferencePolicy: next } : current));
    try {
      const response = await fetch("/api/providers/policy", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ inferencePolicy: next })
      });
      if (!response.ok) throw new Error("failed");
      toast.success(t("policySaved"));
    } catch {
      toast.error(t("actionFailed"));
      void load();
    }
  }

  async function testDraft() {
    if (busy) return;
    setBusy(true);
    setDraftTest(null);
    setFormError("");
    try {
      const response = await fetch("/api/providers/test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ provider, baseUrl: baseUrl.trim(), apiKey: apiKey.trim(), model: defaultModel.trim() })
      });
      const body = (await response.json().catch(() => null)) as (TestResult & { error?: string }) | null;
      if (!response.ok) {
        setFormError(body?.error ?? t("testFailed"));
        return;
      }
      if (body) setDraftTest(body);
    } catch {
      setFormError(t("testFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function addConnection() {
    if (busy || !data) return;
    if (scope === "workspace" && !data.workspace.canManage) return;
    setBusy(true);
    setFormError("");
    try {
      const endpoint = scope === "workspace" ? `/api/w/${data.workspace.id}/providers` : "/api/providers";
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          provider,
          name: name.trim() || catalog.label,
          baseUrl: baseUrl.trim(),
          apiKey: apiKey.trim(),
          defaultModel: defaultModel.trim(),
          isDefault
        })
      });
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        setFormError(body?.error ?? t("saveFailed"));
        return;
      }
      setApiKey("");
      setName("");
      setDraftTest(null);
      toast.success(t("saved"));
      await load();
    } catch {
      setFormError(t("saveFailed"));
    } finally {
      setBusy(false);
    }
  }

  if (loadError && !data) return <p className="text-sm text-danger" role="alert">{loadError}</p>;
  if (!data) return <p className="text-sm text-muted">{t("loading")}</p>;

  return (
    <div className="grid min-w-0 gap-5">
      <section className="min-w-0 rounded-lg border border-border bg-surface/40 p-4">
        <h2 className="text-sm font-semibold">{t("policyTitle")}</h2>
        <p className="mt-1 text-xs text-muted">{t("policySubtitle")}</p>
        <label className="mt-3 block max-w-md text-xs font-medium" htmlFor="inference-policy">
          {t("policyLabel")}
        </label>
        <select
          className="mt-1 w-full min-w-0 max-w-md rounded border border-control bg-canvas/60 px-3 py-2 text-sm"
          data-testid="inference-policy"
          id="inference-policy"
          onChange={(event) => void changePolicy(event.target.value as InferencePolicyValue)}
          value={data.inferencePolicy}
        >
          {INFERENCE_POLICIES.map((policy) => (
            <option key={policy} value={policy}>{t(POLICY_KEYS[policy])}</option>
          ))}
        </select>
        <p className="mt-2 text-xs text-muted">{t(POLICY_HINT_KEYS[data.inferencePolicy])}</p>
      </section>

      <section className="min-w-0 rounded-lg border border-border bg-surface/40 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">{t("personalTitle")}</h2>
            <p className="mt-1 text-xs text-muted">{t("personalSubtitle")}</p>
          </div>
        </div>
        <div className="mt-3 grid min-w-0 gap-2">
          {data.personal.length === 0 ? (
            <p className="rounded border border-dashed border-border p-3 text-xs text-muted">{t("noPersonal")}</p>
          ) : (
            data.personal.map((connection) => (
              <ConnectionCard connection={connection} editable key={connection.id} onChanged={() => void load()} />
            ))
          )}
        </div>
      </section>

      <section className="min-w-0 rounded-lg border border-border bg-surface/40 p-4">
        <h2 className="text-sm font-semibold">{t("workspaceTitle", { workspace: data.workspace.name })}</h2>
        <p className="mt-1 text-xs text-muted">
          {data.workspace.canManage ? t("workspaceSubtitle") : t("workspaceReadOnly")}
          {data.legacyWorkspaceDefault.available ? ` ${t("legacyDefaultNote")}` : ""}
        </p>
        <div className="mt-3 grid min-w-0 gap-2">
          {data.workspace.connections.length === 0 ? (
            <p className="rounded border border-dashed border-border p-3 text-xs text-muted">{t("noWorkspace")}</p>
          ) : (
            data.workspace.connections.map((connection) => (
              <ConnectionCard connection={connection} editable={data.workspace.canManage} key={connection.id} onChanged={() => void load()} />
            ))
          )}
        </div>
      </section>

      <section className="min-w-0 rounded-lg border border-border bg-surface/40 p-4" data-testid="provider-add-form">
        <h2 className="text-sm font-semibold">{t("addTitle")}</h2>
        <p className="mt-1 text-xs text-muted">{t("addSubtitle")}</p>
        <div className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2">
          <label className="grid min-w-0 gap-1 text-xs">
            <span className="font-medium">{t("scopeLabel")}</span>
            <select className="w-full min-w-0 rounded border border-control bg-canvas/60 px-3 py-2 text-sm" onChange={(event) => setScope(event.target.value as "personal" | "workspace")} value={scope}>
              <option value="personal">{t("scopePersonal")}</option>
              <option disabled={!data.workspace.canManage} value="workspace">{t("scopeWorkspace")}</option>
            </select>
          </label>
          <label className="grid min-w-0 gap-1 text-xs">
            <span className="font-medium">{t("providerLabel")}</span>
            <select
              className="w-full min-w-0 rounded border border-control bg-canvas/60 px-3 py-2 text-sm"
              data-testid="provider-kind"
              onChange={(event) => selectProvider(event.target.value as ProviderKindValue)}
              value={provider}
            >
              {executableProviders.map((entry) => (
                <option key={entry.kind} value={entry.kind}>{entry.label}</option>
              ))}
            </select>
          </label>
          <label className="grid min-w-0 gap-1 text-xs">
            <span className="font-medium">{t("connectionName")}</span>
            <input className="w-full min-w-0 rounded border border-control bg-canvas/60 px-3 py-2 text-sm" data-testid="provider-name" maxLength={100} onChange={(event) => setName(event.target.value)} placeholder={catalog.label} value={name} />
          </label>
          <label className="grid min-w-0 gap-1 text-xs">
            <span className="font-medium">{t("apiKey")}</span>
            <input autoComplete="off" className="w-full min-w-0 rounded border border-control bg-canvas/60 px-3 py-2 text-sm" data-testid="provider-api-key" onChange={(event) => setApiKey(event.target.value)} placeholder={catalog.requiresApiKey ? t("apiKeyPlaceholder") : t("apiKeyOptional")} type="password" value={apiKey} />
          </label>
          <label className="grid min-w-0 gap-1 text-xs sm:col-span-2">
            <span className="font-medium">{t("baseUrl")}</span>
            <input className="w-full min-w-0 rounded border border-control bg-canvas/60 px-3 py-2 font-mono text-sm" data-testid="provider-base-url" dir="ltr" onChange={(event) => setBaseUrl(event.target.value)} placeholder={catalog.defaultBaseUrl || "https://…"} value={baseUrl} />
            <span className="text-[11px] text-muted">{t("baseUrlHint")}</span>
          </label>
          <label className="grid min-w-0 gap-1 text-xs">
            <span className="font-medium">{t("defaultModel")}</span>
            <input className="w-full min-w-0 rounded border border-control bg-canvas/60 px-3 py-2 text-sm" data-testid="provider-model" dir="ltr" onChange={(event) => setDefaultModel(event.target.value)} placeholder={catalog.defaultModel ?? "model-id"} value={defaultModel} />
          </label>
          <label className="flex items-start gap-2 pt-5 text-xs">
            <input checked={isDefault} className="mt-0.5" onChange={(event) => setIsDefault(event.target.checked)} type="checkbox" />
            <span className="text-muted">{t("isDefaultHint")}</span>
          </label>
        </div>

        <div className="mt-3 rounded border border-border/70 bg-canvas/30 p-2.5 text-[11px] text-muted">
          <p>{t("capabilitySummary", {
            caching: catalog.promptCaching,
            session: catalog.requiresSessionHeader ?? "—"
          })}</p>
          <ul className="mt-1 list-disc space-y-0.5 ps-4">
            {catalog.restrictions.map((restriction) => <li key={restriction}>{restriction}</li>)}
          </ul>
        </div>

        {formError ? <p className="mt-3 text-xs text-danger" role="alert">{formError}</p> : null}
        {draftTest ? (
          <p className={`mt-3 text-xs ${draftTest.ok ? "text-success" : "text-danger"}`} data-testid="provider-test-result" role="status">
            {draftTest.ok ? "✓" : "✗"} {draftTest.message}
            {draftTest.models.length > 0 ? <span className="block font-mono text-[11px] text-muted" dir="ltr">{draftTest.models.slice(0, 8).join(", ")}</span> : null}
          </p>
        ) : null}

        <div className="mt-4 flex flex-wrap gap-2">
          <button className="rounded border border-border px-3 py-1.5 text-sm hover:bg-raised disabled:opacity-50" data-testid="provider-test-draft" disabled={busy} onClick={() => void testDraft()} type="button">
            {busy ? t("working") : t("testConnection")}
          </button>
          <button className="rounded bg-accent px-3 py-1.5 text-sm font-medium text-accent-contrast disabled:opacity-50" data-testid="provider-save" disabled={busy} onClick={() => void addConnection()} type="button">
            {t("saveConnection")}
          </button>
        </div>
      </section>
    </div>
  );
}
