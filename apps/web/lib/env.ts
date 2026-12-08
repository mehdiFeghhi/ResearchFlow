import { z } from "zod";

/**
 * Empty string counts as "unconfigured" for every optional or defaulted
 * variable: dashboards (Vercel) and .env templates make it far too easy to
 * ship `VAR=""`, and one such value must not take the whole app down at the
 * first getEnv() call.
 */
function blankAsUndefined<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess((value) => (value === "" ? undefined : value), schema);
}

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  AUTH_SECRET: z.string().min(16),
  APP_URL: blankAsUndefined(z.string().url().default("http://localhost:3000")),
  S3_ENDPOINT: blankAsUndefined(z.string().url().optional()),
  S3_REGION: blankAsUndefined(z.string().min(1).default("us-east-1")),
  S3_ACCESS_KEY_ID: blankAsUndefined(z.string().min(1).optional()),
  S3_SECRET_ACCESS_KEY: blankAsUndefined(z.string().min(1).optional()),
  S3_BUCKET: blankAsUndefined(z.string().min(1).default("paper-pdfs")),
  S3_FORCE_PATH_STYLE: blankAsUndefined(z.enum(["true", "false"]).default("true")),
  BLOB_READ_WRITE_TOKEN: blankAsUndefined(z.string().min(1).optional()),
  // P1-T10-C: set to "true" for the duration of a legacy storage migration.
  // The snapshot pruner walks the same legacy `papers/` prefix and must not be
  // allowed to delete an object before it has been copied to private storage.
  P1_LEGACY_MIGRATION_CUTOVER: blankAsUndefined(z.enum(["true", "false"]).default("false")),
  MAX_PDF_UPLOAD_MB: blankAsUndefined(z.coerce.number().int().positive().default(50)),
  INGEST_API_KEY: z.string().min(16),
  // P1: binds the deployment-wide ingest credential to one workspace. When
  // multiple workspaces exist this MUST be set; a client-supplied workspaceId
  // is never used to choose the tenant.
  INGEST_WORKSPACE_ID: blankAsUndefined(z.string().min(1).optional()),
  // Vercel Cron authentication. When unconfigured, /api/cron/* simply 404s; it
  // is off by default locally so the endpoint is never left exposed.
  CRON_SECRET: blankAsUndefined(z.string().min(16).optional()),
  RESEND_API_KEY: blankAsUndefined(z.string().min(1).optional()),
  // Who invitation and password-reset mail comes from. Resend's shared
  // onboarding@resend.dev needs no verified domain but will only deliver to
  // the Resend account's own address, so a deployment that invites anyone
  // else has to verify a domain and set this to an address under it.
  EMAIL_FROM: blankAsUndefined(z.string().min(1).default("Paper Viewer <onboarding@resend.dev>")),
  LLM_API_KEY: blankAsUndefined(z.string().min(1).optional()),
  LLM_BASE_URL: blankAsUndefined(z.string().url().default("https://api.deepseek.com")),
  LLM_MODEL: blankAsUndefined(z.string().default("deepseek-v4-pro")),
  // Key-encryption key for envelope encryption of stored secrets (ADR-013).
  // Optional here so unrelated deployments keep working; `getActiveEncryptionKey()`
  // in lib/encryption.ts enforces presence and strength before any use. There is
  // deliberately no default secret.
  LLM_KEY_ENCRYPTION_SECRET: blankAsUndefined(z.string().min(32).optional()),
  // Active key version written to new envelopes; historical keys are supplied
  // to `decryptSecret` via a lookup when rotating.
  LLM_KEY_ENCRYPTION_VERSION: blankAsUndefined(z.coerce.number().int().positive().optional()),
  // T3-4a — explicit extraction strategy. FAST_TEXT keeps the local unpdf path
  // and needs no external infrastructure. STRUCTURED uses the Docling sidecar.
  // STRUCTURED_WITH_OCR uses Docling's VLM pipeline against a self-hosted
  // OpenAI-compatible inference endpoint (for example vLLM).
  DOCUMENT_EXTRACTION_STRATEGY: blankAsUndefined(
    z.enum(["FAST_TEXT", "STRUCTURED", "STRUCTURED_WITH_OCR"]).default("FAST_TEXT").catch("FAST_TEXT")
  ),
  // Docling sidecar. The URL is validated (HTTPS, or an explicitly trusted
  // internal host) immediately before use, so an invalid value fails the
  // selected STRUCTURED run rather than unrelated app startup.
  DOCLING_SERVICE_URL: blankAsUndefined(z.string().optional()),
  DOCLING_API_KEY: blankAsUndefined(z.string().min(1).optional()),
  DOCLING_TIMEOUT_MS: blankAsUndefined(
    z.coerce.number().int().min(1_000).max(600_000).default(120_000).catch(120_000)
  ),
  DOCLING_MAX_RETRIES: blankAsUndefined(z.coerce.number().int().min(0).max(5).default(1).catch(1)),
  DOCLING_ALLOW_PRIVATE_NETWORK: blankAsUndefined(
    z.enum(["true", "false"]).default("false").catch("false")
  ),
  /** Comma-separated exact hostnames; works only with ALLOW_PRIVATE_NETWORK. */
  DOCLING_TRUSTED_HOSTS: blankAsUndefined(z.string().optional()),
  // T3-4a OCR extension — optional self-hosted OCR/VLM inference backend used
  // by the Docling VLM pipeline. No browser-visible or member-configurable
  // settings exist. Invalid configuration disables OCR instead of failing the
  // direct/FAST_TEXT path.
  OCR_ENABLED: blankAsUndefined(z.enum(["true", "false"]).default("false").catch("false")),
  OCR_SERVICE_URL: blankAsUndefined(z.string().optional()),
  OCR_API_KEY: blankAsUndefined(z.string().min(1).optional()),
  OCR_TIMEOUT_MS: blankAsUndefined(
    z.coerce.number().int().min(1_000).max(600_000).default(120_000).catch(120_000)
  ),
  OCR_MAX_RETRIES: blankAsUndefined(z.coerce.number().int().min(0).max(5).default(1).catch(1)),
  OCR_PROVIDER: blankAsUndefined(z.string().min(1).default("vllm")),
  /** Docling VLM preset, e.g. granite_docling, smoldocling, chandra. */
  OCR_PRESET: blankAsUndefined(z.string().min(1).default("granite_docling")),
  OCR_MODEL: blankAsUndefined(z.string().min(1).default("ibm-granite/granite-docling-258M")),
  OCR_MODEL_REVISION: blankAsUndefined(z.string().min(1).optional()),
  OCR_ALLOW_PRIVATE_NETWORK: blankAsUndefined(
    z.enum(["true", "false"]).default("false").catch("false")
  ),
  /** Comma-separated exact hostnames; works only with ALLOW_PRIVATE_NETWORK. */
  OCR_TRUSTED_HOSTS: blankAsUndefined(z.string().optional())
});

type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

export function getEnv(): Env {
  if (!cached) {
    cached = envSchema.parse(process.env);
  }
  return cached;
}

export function getS3Config() {
  const env = getEnv();
  if (!env.S3_ENDPOINT || !env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY) {
    return null;
  }
  return {
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    bucket: env.S3_BUCKET,
    forcePathStyle: env.S3_FORCE_PATH_STYLE === "true"
  };
}

export { type Env };
