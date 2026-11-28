import { readTopicApiFailure, type TopicApiFailure } from "./topic-ui";

export type TopicMutationResult<T> =
  | { ok: true; data: T }
  | { ok: false; failure: TopicApiFailure };

/** Small fetch wrapper used by every Topic client mutation. */
export async function sendTopicJson<T>(
  url: string,
  method: "POST" | "PATCH" | "DELETE",
  body?: unknown
): Promise<TopicMutationResult<T>> {
  try {
    const init: RequestInit =
      body === undefined
        ? { method }
        : {
            method,
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body)
          };
    const response = await fetch(url, init);
    if (!response.ok) {
      return { ok: false, failure: await readTopicApiFailure(response, "Request failed") };
    }
    if (response.status === 204) return { ok: true, data: undefined as T };
    const data = (await response.json().catch(() => null)) as T;
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      failure: { message: "Network request failed", status: 0 }
    };
  }
}
