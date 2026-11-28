import { TOPIC_RELATION_TYPES, type TopicRelationType } from "@paper-viewer/core/topic-graph";
import type { TopicRelationDirection } from "./topic-service";

/** Shared query/response helpers for the P2-T03 Topic APIs. */

export function validationError(message = "Validation failed"): Response {
  return Response.json({ error: message, code: "INVALID_INPUT" }, { status: 400 });
}

export function forbiddenError(): Response {
  return Response.json({ error: "Forbidden" }, { status: 403 });
}

export function booleanParam(
  url: URL,
  name: string,
  defaultValue = false
): boolean {
  const raw = url.searchParams.get(name);
  if (raw === null) {
    return defaultValue;
  }
  return raw === "true" || raw === "1";
}

export function integerParam(
  url: URL,
  name: string,
  defaultValue: number | undefined
): number | undefined {
  const raw = url.searchParams.get(name);
  if (raw === null || raw.trim() === "") {
    return defaultValue;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : defaultValue;
}

export function relationTypesParam(url: URL): TopicRelationType[] | undefined {
  const raw = url.searchParams.get("types");
  if (raw === null || raw.trim() === "") {
    return undefined;
  }
  const values = raw
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const invalid = values.filter(
    (value) => !(TOPIC_RELATION_TYPES as readonly string[]).includes(value)
  );
  if (invalid.length > 0) {
    throw new Error(`Unknown topic relation type: ${invalid.join(", ")}`);
  }
  return values as TopicRelationType[];
}

export function relationDirectionParam(
  url: URL,
  defaultValue: TopicRelationDirection = "both"
): TopicRelationDirection {
  const raw = url.searchParams.get("direction");
  if (raw === null) {
    return defaultValue;
  }
  if (raw === "incoming" || raw === "outgoing" || raw === "both") {
    return raw;
  }
  throw new Error(`Unknown relation direction: ${raw}`);
}

export function topicIdParam(url: URL): string | undefined {
  const raw = url.searchParams.get("topicId");
  return raw === null || raw.trim() === "" ? undefined : raw.trim();
}
