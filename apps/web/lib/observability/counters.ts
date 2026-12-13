/**
 * M12 — process-local operational counters.
 *
 * Deliberately tiny: a single-process self-hosted deployment needs useful
 * signals, not a metrics pipeline. Counters reset on restart, which is why the
 * metrics endpoint also exports authoritative database gauges (queue depth,
 * run states) and the backup freshness timestamp from disk.
 *
 * The global store survives Next.js hot reloads in development.
 */
export type CounterName =
  | "http_requests_total"
  | "http_4xx_total"
  | "http_5xx_total"
  | "auth_failures_total"
  | "auth_rate_limited_total";

type CounterStore = Record<CounterName, number>;

const globalKey = Symbol.for("researchflow.m12.counters");

function store(): CounterStore {
  const holder = globalThis as typeof globalThis & { [globalKey]?: CounterStore };
  if (!holder[globalKey]) {
    holder[globalKey] = {
      http_requests_total: 0,
      http_4xx_total: 0,
      http_5xx_total: 0,
      auth_failures_total: 0,
      auth_rate_limited_total: 0
    };
  }
  return holder[globalKey]!;
}

export function incrementCounter(name: CounterName, by = 1): void {
  if (!Number.isFinite(by) || by <= 0) return;
  store()[name] += by;
}

export function counterSnapshot(): Readonly<CounterStore> {
  return { ...store() };
}

export function resetCountersForTests(): void {
  const current = store();
  for (const key of Object.keys(current) as CounterName[]) {
    current[key] = 0;
  }
}
