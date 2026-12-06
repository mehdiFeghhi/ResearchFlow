/**
 * ResearchFlow canonical logging contract (Observability v1).
 *
 * A log record is a structured fact about the system. It is not a free-form
 * string, and it is deliberately independent of the sink: the same record can
 * be written to stdout, a rotating JSONL file, Loki, OpenSearch or an
 * OpenTelemetry collector without changing call sites.
 */

export const LOG_LEVELS = ["DEBUG", "INFO", "WARN", "ERROR", "CRITICAL"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export const LOG_CATEGORIES = [
  "APPLICATION",
  "HTTP_API",
  "AUTHENTICATION",
  "AUTHORIZATION_SECURITY",
  "USER_ACTIVITY_AUDIT",
  "DATABASE",
  "FILE_STORAGE",
  "DOCUMENT_INGESTION",
  "DOCUMENT_EXTRACTION",
  "AI_AND_LLM",
  "TASKS_AND_BACKGROUND_JOBS",
  "EXTERNAL_INTEGRATIONS",
  "PERFORMANCE_AND_HEALTH"
] as const;
export type LogCategory = (typeof LOG_CATEGORIES)[number];

export const LOG_SUBSYSTEMS = [
  "SYSTEM",
  "API",
  "AUTH",
  "AUTHORIZATION",
  "DATABASE",
  "PDF_STORAGE",
  "OBJECT_STORAGE",
  "INGESTION",
  "EXTRACTION",
  "LLM",
  "WORKER",
  "INTEGRATIONS",
  "AUDIT"
] as const;
export type LogSubsystem = (typeof LOG_SUBSYSTEMS)[number];

export const LOG_OUTCOMES = ["SUCCESS", "FAILURE", "DENIED", "PARTIAL", "UNKNOWN"] as const;
export type LogOutcome = (typeof LOG_OUTCOMES)[number];

export const ERROR_CATEGORIES = [
  "BUSINESS",
  "VALIDATION",
  "AUTHORIZATION",
  "INFRASTRUCTURE",
  "EXTERNAL_PROVIDER",
  "UNEXPECTED"
] as const;
export type ErrorCategory = (typeof ERROR_CATEGORIES)[number];

export const RETRYABILITY = ["NONE", "RETRYABLE", "UNKNOWN"] as const;
export type Retryability = (typeof RETRYABILITY)[number];

/** Correlation identifiers propagated through AsyncLocalStorage. */
export type LogContext = {
  requestId?: string | undefined;
  traceId?: string | undefined;
  spanId?: string | undefined;
  jobId?: string | undefined;
  userId?: string | undefined;
  workspaceId?: string | undefined;
  resourceType?: string | undefined;
  resourceId?: string | undefined;
  operation?: string | undefined;
};

export type SerializedError = {
  code: string;
  type: string;
  category: ErrorCategory;
  message: string;
  retryable: Retryability;
  /** Present only when LOG_INCLUDE_STACKS=true. Always redacted. */
  stack?: string;
  cause?: SerializedError;
};

export type LogMetadata = Record<string, unknown>;

export type LogInput = LogContext & {
  event: string;
  message?: string;
  level?: LogLevel;
  category?: LogCategory;
  subsystem?: LogSubsystem;
  outcome?: LogOutcome;
  durationMs?: number;
  error?: unknown;
  metadata?: LogMetadata;
  /** Rare overrides; normally derived from environment. */
  service?: string;
  version?: string;
};

export type LogRecord = {
  timestamp: string;
  level: LogLevel;
  category: LogCategory;
  subsystem: LogSubsystem;
  event: string;
  message: string;
  environment: string;
  service: string;
  version: string;
  outcome?: LogOutcome;
  requestId?: string;
  traceId?: string;
  spanId?: string;
  jobId?: string;
  userId?: string;
  workspaceId?: string;
  resourceType?: string;
  resourceId?: string;
  operation?: string;
  durationMs?: number;
  error?: SerializedError;
  metadata?: LogMetadata;
};

/**
 * Stable event identifiers. Call sites use these constants rather than ad-hoc
 * strings so a dashboard, alert or documentation link never depends on a typo.
 * New identifiers are additive; existing ones are never renamed.
 */
export const LOG_EVENTS = {
  // A. Application
  APPLICATION_STARTED: "APPLICATION_STARTED",
  APPLICATION_STOPPING: "APPLICATION_STOPPING",
  APPLICATION_CONFIGURATION_INVALID: "APPLICATION_CONFIGURATION_INVALID",
  APPLICATION_INITIALIZATION_FAILED: "APPLICATION_INITIALIZATION_FAILED",
  APPLICATION_UNEXPECTED_EXCEPTION: "APPLICATION_UNEXPECTED_EXCEPTION",
  APPLICATION_UNHANDLED_REJECTION: "APPLICATION_UNHANDLED_REJECTION",
  APPLICATION_LOGGING_SINK_DEGRADED: "APPLICATION_LOGGING_SINK_DEGRADED",

  // B. HTTP API
  HTTP_REQUEST_STARTED: "HTTP_REQUEST_STARTED",
  HTTP_REQUEST_COMPLETED: "HTTP_REQUEST_COMPLETED",
  HTTP_REQUEST_FAILED: "HTTP_REQUEST_FAILED",
  HTTP_VALIDATION_FAILED: "HTTP_VALIDATION_FAILED",
  HTTP_RATE_LIMITED: "HTTP_RATE_LIMITED",

  // C. Authentication
  AUTH_LOGIN_SUCCEEDED: "AUTH_LOGIN_SUCCEEDED",
  AUTH_LOGIN_FAILED: "AUTH_LOGIN_FAILED",
  AUTH_LOGOUT: "AUTH_LOGOUT",
  AUTH_SESSION_CREATED: "AUTH_SESSION_CREATED",
  AUTH_TOKEN_INVALID: "AUTH_TOKEN_INVALID",
  AUTH_PROVIDER_FAILED: "AUTH_PROVIDER_FAILED",

  // D. Authorization & security
  AUTHZ_ACCESS_DENIED: "AUTHZ_ACCESS_DENIED",
  AUTHZ_WORKSPACE_ISOLATION_VIOLATION: "AUTHZ_WORKSPACE_ISOLATION_VIOLATION",
  AUTHZ_PERMISSION_CHANGED: "AUTHZ_PERMISSION_CHANGED",
  AUTHZ_REPEATED_DENIAL: "AUTHZ_REPEATED_DENIAL",
  AUDIT_LOG_VIEWED: "AUDIT_LOG_VIEWED",

  // E. Audit delivery
  AUDIT_EVENT_WRITTEN: "AUDIT_EVENT_WRITTEN",
  AUDIT_EVENT_WRITE_FAILED: "AUDIT_EVENT_WRITE_FAILED",
  AUDIT_EVENT_SPOOLED: "AUDIT_EVENT_SPOOLED",
  AUDIT_SPOOL_DRAINED: "AUDIT_SPOOL_DRAINED",
  AUDIT_SPOOL_DRAIN_FAILED: "AUDIT_SPOOL_DRAIN_FAILED",

  // F. Database
  DB_CONNECTION_FAILED: "DB_CONNECTION_FAILED",
  DB_QUERY_FAILED: "DB_QUERY_FAILED",
  DB_SLOW_QUERY: "DB_SLOW_QUERY",
  DB_TRANSACTION_FAILED: "DB_TRANSACTION_FAILED",
  DB_CONSTRAINT_VIOLATION: "DB_CONSTRAINT_VIOLATION",

  // G. File storage
  STORAGE_UPLOAD_STARTED: "STORAGE_UPLOAD_STARTED",
  STORAGE_UPLOAD_COMPLETED: "STORAGE_UPLOAD_COMPLETED",
  STORAGE_UPLOAD_FAILED: "STORAGE_UPLOAD_FAILED",
  STORAGE_DOWNLOAD_COMPLETED: "STORAGE_DOWNLOAD_COMPLETED",
  STORAGE_DOWNLOAD_FAILED: "STORAGE_DOWNLOAD_FAILED",
  STORAGE_OBJECT_DELETED: "STORAGE_OBJECT_DELETED",
  STORAGE_CONFIGURATION_MISSING: "STORAGE_CONFIGURATION_MISSING",
  STORAGE_CONNECTIVITY_FAILED: "STORAGE_CONNECTIVITY_FAILED",
  STORAGE_METADATA_PERSISTENCE_FAILED: "STORAGE_METADATA_PERSISTENCE_FAILED",
  PRIVATE_PDF_STORAGE_FAILED: "PRIVATE_PDF_STORAGE_FAILED",

  // H. Document ingestion
  INGESTION_STARTED: "INGESTION_STARTED",
  INGESTION_SOURCE_VALIDATED: "INGESTION_SOURCE_VALIDATED",
  INGESTION_DOWNLOAD_COMPLETED: "INGESTION_DOWNLOAD_COMPLETED",
  INGESTION_PDF_VALIDATED: "INGESTION_PDF_VALIDATED",
  INGESTION_STORAGE_PERSISTED: "INGESTION_STORAGE_PERSISTED",
  INGESTION_COMPLETED: "INGESTION_COMPLETED",
  INGESTION_FAILED: "INGESTION_FAILED",

  // I. Document extraction
  EXTRACTION_STARTED: "EXTRACTION_STARTED",
  EXTRACTION_COMPLETED: "EXTRACTION_COMPLETED",
  EXTRACTION_PARSER_SELECTED: "EXTRACTION_PARSER_SELECTED",
  EXTRACTION_OCR_REQUIRED: "EXTRACTION_OCR_REQUIRED",
  EXTRACTION_FAILED: "EXTRACTION_FAILED",
  // T3-2 — extraction-run persistence/lifecycle events. Additive identifiers;
  // none of these records contains extracted text or document payloads.
  EXTRACTION_RUN_CREATED: "EXTRACTION_RUN_CREATED",
  EXTRACTION_ACTIVATED: "EXTRACTION_ACTIVATED",
  DOCUMENT_VERSION_ACTIVATED: "DOCUMENT_VERSION_ACTIVATED",
  // T3-3 — chunk-set generation/activation events. Identifiers, states and
  // counts only; chunk text and page text are never logged.
  CHUNK_SET_CREATED: "CHUNK_SET_CREATED",
  CHUNK_SET_READY: "CHUNK_SET_READY",
  CHUNK_SET_FAILED: "CHUNK_SET_FAILED",
  CHUNK_SET_ACTIVATED: "CHUNK_SET_ACTIVATED",

  // J. AI & LLM
  LLM_PROVIDER_SELECTED: "LLM_PROVIDER_SELECTED",
  LLM_MODEL_SELECTED: "LLM_MODEL_SELECTED",
  LLM_REQUEST_STARTED: "LLM_REQUEST_STARTED",
  LLM_REQUEST_COMPLETED: "LLM_REQUEST_COMPLETED",
  LLM_REQUEST_FAILED: "LLM_REQUEST_FAILED",
  LLM_RATE_LIMITED: "LLM_RATE_LIMITED",
  LLM_RETRY: "LLM_RETRY",
  LLM_TIMEOUT: "LLM_TIMEOUT",
  LLM_TOOL_INVOKED: "LLM_TOOL_INVOKED",
  LLM_OUTPUT_VALIDATION_FAILED: "LLM_OUTPUT_VALIDATION_FAILED",

  // K. Tasks & background jobs
  JOB_CREATED: "JOB_CREATED",
  JOB_STARTED: "JOB_STARTED",
  JOB_COMPLETED: "JOB_COMPLETED",
  JOB_FAILED: "JOB_FAILED",
  JOB_RETRIED: "JOB_RETRIED",
  JOB_CANCELLED: "JOB_CANCELLED",
  JOB_TIMEOUT: "JOB_TIMEOUT",

  // L. External integrations
  INTEGRATION_REQUEST_STARTED: "INTEGRATION_REQUEST_STARTED",
  INTEGRATION_REQUEST_COMPLETED: "INTEGRATION_REQUEST_COMPLETED",
  INTEGRATION_REQUEST_FAILED: "INTEGRATION_REQUEST_FAILED",
  INTEGRATION_TIMEOUT: "INTEGRATION_TIMEOUT",
  INTEGRATION_RATE_LIMITED: "INTEGRATION_RATE_LIMITED",
  INTEGRATION_BLOCKED_REQUEST: "INTEGRATION_BLOCKED_REQUEST",
  INTEGRATION_CONFIGURATION_FAILED: "INTEGRATION_CONFIGURATION_FAILED",

  // M. Performance & health
  HEALTH_CHECK_COMPLETED: "HEALTH_CHECK_COMPLETED",
  PERFORMANCE_SLOW_OPERATION: "PERFORMANCE_SLOW_OPERATION"
} as const;

export type LogEvent = (typeof LOG_EVENTS)[keyof typeof LOG_EVENTS] | (string & {});
