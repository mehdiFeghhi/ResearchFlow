"use client";

export type ApiError = { error?: string; code?: string; message?: string };

export async function activityFetch<T>(
  path: string,
  init?: RequestInit
): Promise<T> {
  const response = await fetch(path, {
    cache: "no-store",
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {})
    }
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as ApiError;
    const message = body.message ?? body.error ?? `Request failed (${response.status})`;
    const error = new Error(message) as Error & { code?: string; status?: number };
    if (body.code) error.code = body.code;
    error.status = response.status;
    throw error;
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export function wsPath(workspaceId: string, suffix: string): string {
  return `/api/w/${encodeURIComponent(workspaceId)}/activity${suffix}`;
}

export function localInputValue(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export function dateInputValue(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function toIso(localValue: string): string {
  return new Date(localValue).toISOString();
}
