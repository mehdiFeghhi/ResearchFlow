/**
 * Client-safe contract for the contextual inspector.
 *
 * The server owns authorization and canonical reads; the client only renders
 * this normalized view. Field values are either display-ready strings/numbers
 * or domain codes paired with a `format` discriminator so the interface can
 * localize them with the same message catalogs used elsewhere.
 */
export const INSPECTOR_TYPES = [
  "PAPER",
  "TASK",
  "PROJECT",
  "REPORT",
  "FINDING",
  "WEBSITE",
  "AGENT_RUN"
] as const;

export type InspectorType = (typeof INSPECTOR_TYPES)[number];

export type InspectorValueFormat =
  | "text"
  | "date"
  | "datetime"
  | "number"
  | "percent"
  | "duration"
  | "taskStatus"
  | "taskPriority"
  | "outputStatus"
  | "visibility"
  | "provenance"
  | "claimKind"
  | "agentRunStatus"
  | "paperStatus";

export type InspectorField = {
  /** Message key under `inspector.fields`. */
  key: string;
  value: string | number | null;
  format?: InspectorValueFormat;
  href?: string;
  tone?: "default" | "accent" | "warning" | "danger" | "success";
};

export type InspectorRelationItem = {
  type: InspectorType | "TOPIC";
  id: string;
  title: string;
  meta?: string;
  href?: string;
};

export type InspectorRelationGroup = {
  /** Message key under `inspector.relations`. */
  key: string;
  total: number;
  items: InspectorRelationItem[];
};

export type InspectorResult = {
  type: InspectorType;
  id: string;
  title: string;
  subtitle: string | null;
  description: string | null;
  href: string;
  /** Optional accent label shown above the title (e.g. a type name). */
  eyebrow: string;
  fields: InspectorField[];
  relations: InspectorRelationGroup[];
  /** Canonical update timestamp, when the entity exposes one. */
  updatedAt: string | null;
};

export function isInspectorType(value: string | null): value is InspectorType {
  return typeof value === "string" && (INSPECTOR_TYPES as readonly string[]).includes(value);
}

export type CommandResult = {
  type: InspectorType | "TOPIC";
  id: string;
  title: string;
  subtitle: string | null;
  href: string;
  /** Canonical entity id used by the inspector, when it differs from `id`. */
  entityId?: string;
};

export type CommandResponse = {
  query: string;
  results: CommandResult[];
};
