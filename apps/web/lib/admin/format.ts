/**
 * Deterministic Admin date formatting.
 *
 * Admin pages render dates in Server Components; the client invitation manager
 * receives preformatted labels. Supplying the resolved locale and the
 * administrator's IANA timezone explicitly prevents server/browser locale
 * mismatches (React hydration errors) and browser-dependent initial output.
 */
function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone }).format(0);
    return true;
  } catch {
    return false;
  }
}

function normalizeLocale(locale: string): string {
  try {
    new Intl.DateTimeFormat(locale).format(0);
    return locale;
  } catch {
    return "en";
  }
}

function parseDate(value: string | Date): Date | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatAdminDateTime(value: string | Date, locale: string, timeZone: string): string {
  const date = parseDate(value);
  if (!date) return "—";
  return new Intl.DateTimeFormat(normalizeLocale(locale), {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: isValidTimeZone(timeZone) ? timeZone : "UTC"
  }).format(date);
}

export function formatAdminDate(value: string | Date, locale: string, timeZone: string): string {
  const date = parseDate(value);
  if (!date) return "—";
  return new Intl.DateTimeFormat(normalizeLocale(locale), {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: isValidTimeZone(timeZone) ? timeZone : "UTC"
  }).format(date);
}

export function formatAdminTime(value: string | Date, locale: string, timeZone: string): string {
  const date = parseDate(value);
  if (!date) return "—";
  return new Intl.DateTimeFormat(normalizeLocale(locale), {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: isValidTimeZone(timeZone) ? timeZone : "UTC"
  }).format(date);
}
