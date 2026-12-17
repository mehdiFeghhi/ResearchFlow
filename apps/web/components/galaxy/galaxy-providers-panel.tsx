"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import type { PublicProviderStatus } from "@/lib/galaxy/types";
import { providerErrorLabel } from "@/lib/galaxy/ui";

function reasonKey(reason: string | null): string {
  if (reason === "license_not_acknowledged") return "providersReasonLicense";
  if (reason === "disabled_by_environment") return "providersReasonEnvironment";
  if (reason === "disabled_by_workspace") return "providersReasonWorkspace";
  if (reason === "credential_unavailable") return "providersReasonCredential";
  return "providersReasonNone";
}

function ProviderCard({
  provider,
  workspaceId,
  canManage,
  onChanged
}: {
  provider: PublicProviderStatus;
  workspaceId: string;
  canManage: boolean;
  onChanged: () => void;
}) {
  const t = useTranslations("galaxy");
  const [enabled, setEnabled] = useState(provider.enabled);
  const [cacheEnabled, setCacheEnabled] = useState(provider.cache.persistentEnabled);
  const [cacheTtl, setCacheTtl] = useState(String(provider.cache.ttlHours));
  const [apiKey, setApiKey] = useState("");
  const [licenseAck, setLicenseAck] = useState(provider.licenseAcknowledged);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<"saved" | "error" | null>(null);
  const [healthMessage, setHealthMessage] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    setEnabled(provider.enabled);
    setCacheEnabled(provider.cache.persistentEnabled);
    setCacheTtl(String(provider.cache.ttlHours));
    setLicenseAck(provider.licenseAcknowledged);
  }, [provider]);

  const configurable = provider.id !== "INTERNAL";

  async function save() {
    if (!canManage || !configurable) return;
    setSaving(true);
    setMessage(null);
    try {
      const body: Record<string, unknown> = {
        enabled,
        cacheEnabled
      };
      const parsedTtl = Number.parseInt(cacheTtl, 10);
      body.cacheTtlHours = Number.isInteger(parsedTtl) ? parsedTtl : null;
      if (apiKey.trim()) body.apiKey = apiKey.trim();
      if (provider.licenseAcknowledgementRequired) body.licenseAcknowledged = licenseAck;
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/galaxy/providers/${provider.slug}`,
        {
          method: "PUT",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify(body)
        }
      );
      if (!response.ok) throw new Error("save failed");
      setApiKey("");
      setMessage("saved");
      onChanged();
    } catch {
      setMessage("error");
    } finally {
      setSaving(false);
    }
  }

  async function checkHealth() {
    setChecking(true);
    setHealthMessage(null);
    try {
      const response = await fetch(
        `/api/w/${encodeURIComponent(workspaceId)}/galaxy/providers/health`,
        {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ provider: provider.slug })
        }
      );
      const payload = (await response.json().catch(() => null)) as
        | { health?: { ok?: boolean; errorCode?: string }; code?: string }
        | null;
      if (payload?.health?.ok) setHealthMessage(t("providersHealthOk"));
      else {
        const code = payload?.health?.errorCode ?? payload?.code ?? "UNKNOWN";
        setHealthMessage(t("providersHealthFailed", { code: providerErrorLabel(t, code) }));
      }
    } catch {
      setHealthMessage(t("providersHealthFailed", { code: providerErrorLabel(t, "UNKNOWN") }));
    } finally {
      setChecking(false);
    }
  }

  return (
    <article
      className="rounded-lg border border-border/60 bg-surface/40 p-3"
      data-testid={`galaxy-provider-${provider.slug}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-xs font-semibold text-ink">{t(provider.nameKey)}</h3>
          <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
            {t(provider.descriptionKey)}
          </p>
        </div>
        <span
          className={`shrink-0 rounded border px-1.5 py-0.5 text-[11px] ${
            provider.available
              ? "border-success-border bg-success-surface text-success"
              : "border-border/70 bg-surface text-muted"
          }`}
        >
          {provider.available ? t("providersAvailable") : t("providersUnavailable")}
        </span>
      </div>

      <dl className="mt-2 space-y-1 text-[11px] text-muted">
        <div className="flex justify-between gap-2">
          <dt>{t("providersEnabled")}</dt>
          <dd className="text-end text-ink">
            {provider.enabled ? t("providersAvailable") : t(reasonKey(provider.reason))}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>{t("providerLabel")}</dt>
          <dd className="text-end">
            {t("providersConfiguredIn", {
              source: t(
                provider.configSource === "workspace"
                  ? "providersSourceWorkspace"
                  : provider.configSource === "environment"
                    ? "providersSourceEnvironment"
                    : "providersSourceDefault"
              )
            })}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>{t("providersCache")}</dt>
          <dd className="text-end">
            {!provider.cache.persistentAllowed
              ? t("providersCacheRestricted")
              : provider.cache.persistentEnabled
                ? t("providersCacheAllowed", { hours: provider.cache.ttlHours })
                : t("providersCacheDisabled")}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>{t("providersApiKey")}</dt>
          <dd className="text-end">
            {provider.hasWorkspaceCredential
              ? t("providersCredentialWorkspace")
              : provider.hasEnvironmentCredential
                ? t("providersCredentialEnv")
                : t("providersCredentialNone")}
          </dd>
        </div>
      </dl>

      <div className="mt-2 rounded-md border border-border/40 bg-canvas/40 p-2 text-[11px] leading-relaxed text-muted">
        <p className="font-medium text-ink/90">{t("providersLicense")}</p>
        <p className="mt-0.5">{provider.attribution}</p>
        <p className="mt-0.5 text-muted/85">{provider.license}</p>
        <div className="mt-1 flex flex-wrap gap-2 text-[11px]">
          <a
            className="text-accent hover:underline"
            href={provider.termsUrl}
            rel="noopener noreferrer"
            target="_blank"
          >
            {t("providersTerms")}
          </a>
          <a
            className="text-accent hover:underline"
            href={provider.homepage}
            rel="noopener noreferrer"
            target="_blank"
          >
            {t("providersHomepage")}
          </a>
        </div>
      </div>

      {canManage && configurable ? (
        <div className="mt-3 space-y-2 border-t border-border/50 pt-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
            {t("providersManage")}
          </p>
          <label className="flex items-center gap-2 text-[11px] text-ink">
            <input
              checked={enabled}
              className="h-3.5 w-3.5 accent-[#5eead4]"
              data-testid={`provider-${provider.slug}-enabled`}
              onChange={(event) => setEnabled(event.target.checked)}
              type="checkbox"
            />
            {t("providersEnable")}
          </label>
          {provider.licenseAcknowledgementRequired ? (
            <label className="flex items-start gap-2 text-[11px] leading-snug text-muted">
              <input
                checked={licenseAck}
                className="mt-0.5 h-3.5 w-3.5 accent-[#5eead4]"
                data-testid={`provider-${provider.slug}-license`}
                onChange={(event) => setLicenseAck(event.target.checked)}
                type="checkbox"
              />
              {t("providersLicenseAck")}
            </label>
          ) : null}
          <label className="flex items-center gap-2 text-[11px] text-muted">
            <input
              checked={cacheEnabled}
              className="h-3.5 w-3.5 accent-[#5eead4]"
              disabled={!provider.cache.persistentAllowed}
              onChange={(event) => setCacheEnabled(event.target.checked)}
              type="checkbox"
            />
            {t("providersCacheToggle")}
          </label>
          <label className="block text-[11px] text-muted">
            {t("providersCacheTtl")}
            <input
              className="mt-0.5 h-8 w-full rounded-md border border-border/70 bg-surface/70 px-2 text-xs text-ink focus:border-accent/50"
              inputMode="numeric"
              onChange={(event) => setCacheTtl(event.target.value)}
              value={cacheTtl}
            />
          </label>
          <label className="block text-[11px] text-muted">
            {t("providersApiKey")}
            <input
              autoComplete="off"
              className="mt-0.5 h-8 w-full rounded-md border border-border/70 bg-surface/70 px-2 text-xs text-ink placeholder:text-muted/60 focus:border-accent/50"
              onChange={(event) => setApiKey(event.target.value)}
              placeholder={t("providersApiKeyPlaceholder")}
              type="password"
              value={apiKey}
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button
              className="inline-flex min-h-8 items-center rounded-md bg-accent px-2.5 py-1.5 text-[11px] font-semibold text-[#04121a] disabled:opacity-50"
              data-testid={`provider-${provider.slug}-save`}
              disabled={saving}
              onClick={() => void save()}
              type="button"
            >
              {saving ? t("sessionsSaving") : t("providersSave")}
            </button>
            <button
              className="inline-flex min-h-8 items-center rounded-md border border-border/70 px-2.5 py-1.5 text-[11px] text-muted hover:border-accent/40 hover:text-ink disabled:opacity-50"
              disabled={checking || !provider.enabled}
              onClick={() => void checkHealth()}
              type="button"
            >
              {checking ? t("providersHealthChecking") : t("providersHealthCheck")}
            </button>
          </div>
          {message ? (
            <p
              className={`text-[11px] ${message === "saved" ? "text-accent" : "text-danger"}`}
              role="status"
            >
              {message === "saved" ? t("providersSaved") : t("providersSaveError")}
            </p>
          ) : null}
          {healthMessage ? (
            <p className="text-[11px] text-muted" role="status">
              {healthMessage}
            </p>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

export function GalaxyProvidersPanel({
  workspaceId,
  initialProviders,
  onProvidersChanged
}: {
  workspaceId: string;
  initialProviders: readonly PublicProviderStatus[];
  onProvidersChanged: () => void;
}) {
  const t = useTranslations("galaxy");
  const [providers, setProviders] = useState<PublicProviderStatus[]>([...initialProviders]);
  const [canManage, setCanManage] = useState(false);

  async function load() {
    try {
      const response = await fetch(`/api/w/${encodeURIComponent(workspaceId)}/galaxy/providers`, {
        headers: { accept: "application/json" }
      });
      if (!response.ok) return;
      const payload = (await response.json()) as {
        providers: PublicProviderStatus[];
        canManage: boolean;
      };
      setProviders(payload.providers);
      setCanManage(payload.canManage);
    } catch {
      // Keep the statuses already supplied by the neighborhood response.
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3" data-testid="galaxy-providers-panel">
      <div className="mb-2">
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
          {t("providersTitle")}
        </h2>
        <p className="mt-1 text-[11px] leading-relaxed text-muted/80">
          {t("providersDescription")}
        </p>
      </div>
      <div className="space-y-2">
        {providers.map((provider) => (
          <ProviderCard
            canManage={canManage}
            key={provider.id}
            onChanged={() => {
              void load();
              onProvidersChanged();
            }}
            provider={provider}
            workspaceId={workspaceId}
          />
        ))}
      </div>
    </div>
  );
}
