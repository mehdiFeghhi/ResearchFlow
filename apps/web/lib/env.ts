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
  EMAIL_FROM: blankAsUndefined(z.string().min(1).default("ResearchFlow <onboarding@resend.dev>")),
  // Transactional email adapter: resend (production), file (local capture into
  // EMAIL_OUTBOX_DIR outside production), or inferred when unset.
  EMAIL_PROVIDER: blankAsUndefined(z.enum(["resend", "smtp", "file"]).optional()),
  EMAIL_OUTBOX_DIR: blankAsUndefined(z.string().min(1).optional()),
  // Generic SMTP submission adapter (STARTTLS on 587 or implicit TLS on 465).
  SMTP_HOST: blankAsUndefined(z.string().min(1).optional()),
  SMTP_PORT: blankAsUndefined(z.coerce.number().int().min(1).max(65535).optional()),
  SMTP_SECURE: blankAsUndefined(z.enum(["true", "false"]).optional()),
  SMTP_USER: blankAsUndefined(z.string().min(1).optional()),
  SMTP_PASSWORD: blankAsUndefined(z.string().min(1).optional()),
  // Only for an isolated loopback test SMTP server; production validation rejects it.
  SMTP_ALLOW_INSECURE: blankAsUndefined(z.enum(["true", "false"]).default("false")),
  // Svix-signed Resend delivery/bounce webhook verification secret.
  RESEND_WEBHOOK_SECRET: blankAsUndefined(z.string().min(1).optional()),
  // Optional isolated JS website capture. All browser network requests still
  // pass through safeFetchUrl; "require" fails the snapshot when unavailable.
  WEBSITE_BROWSER_RENDERING: blankAsUndefined(z.enum(["off", "auto", "require"]).default("off")),
  WEBSITE_BROWSER_EXECUTABLE_PATH: blankAsUndefined(z.string().min(1).optional()),
  WEBSITE_BROWSER_TIMEOUT_MS: blankAsUndefined(
    z.coerce.number().int().min(1_000).max(120_000).default(20_000).catch(20_000)
  ),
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
  // and needs no external infrastructure. STRUCTURED uses the Docling sidecar
  // with OCR disabled. Document Intelligence V1 is direct-text only; OCR is not
  // a supported strategy or fallback.
  DOCUMENT_EXTRACTION_STRATEGY: blankAsUndefined(
    z.enum(["FAST_TEXT", "STRUCTURED"]).default("FAST_TEXT")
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
  // Document Intelligence V1 is direct-text only. OCR/VLM endpoint settings are
  // deliberately absent; a scanned/image-only document is unsupported.

  // --- Deployment-time service credentials -------------------------------
  // These are optional for a bare local run, but when the corresponding
  // service is enabled they must be present and strong. `validateDeployment
  // Secrets` (below) enforces that at startup in a production deployment.
  EMBEDDING_SERVICE_URL: blankAsUndefined(z.string().optional()),
  EMBEDDING_SERVICE_API_KEY: blankAsUndefined(z.string().min(16).optional()),
  EXTERNAL_SEARCH_INTERNAL_TOKEN: blankAsUndefined(z.string().min(32).optional()),
  QDRANT_API_KEY: blankAsUndefined(z.string().min(8).optional()),
  AGENT_INTERNAL_SECRET: blankAsUndefined(z.string().min(16).optional()),
  // Trust `X-Forwarded-For` only when a reverse proxy really sets it.
  TRUST_PROXY: blankAsUndefined(z.enum(["true", "false"]).default("false")),
  MAX_JSON_BODY_BYTES: blankAsUndefined(
    z.coerce.number().int().min(1024).max(64 * 1024 * 1024).optional()
  )
});

type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

export function isProductionDeployment(): boolean {
  return (
    process.env.NODE_ENV === "production" ||
    process.env.RESEARCHFLOW_DEPLOYMENT_MODE === "production"
  );
}

export function getEnv(): Env {
  if (!cached) {
    cached = envSchema.parse(process.env);
  }
  return cached;
}

/**
 * Values that appear in `.env.example` and documentation. A deployment that
 * starts with one of these is using a publicly known credential.
 */
const PLACEHOLDER_PATTERN =
  /^(change|replace|your)[-_ ]?|^(secret$|password$|minioadmin$|admin$|test[-_ ]|dev(elopment)?[-_ ]|example$|placeholder|dummy|todo)|^<.*>$|^\$\{.*\}/i;

function looksLikePlaceholder(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length === 0) return true;
  if (PLACEHOLDER_PATTERN.test(trimmed)) return true;
  // `aaaaaaaa...`, `000000...`, and `xxxx...` are common copy-paste values.
  if (new Set(trimmed).size < 8) return true;
  if (/x{8,}/i.test(trimmed)) return true;
  return false;
}

function hasEnoughEntropy(value: string, minLength: number): boolean {
  return value.length >= minLength && new Set(value).size >= 10;
}

export type DeploymentSecretProblem = { variable: string; reason: string };

/**
 * Validate the configuration that a real deployment must not get wrong.
 *
 * Returns problems instead of throwing so tests can assert each rule without
 * capturing a stack trace, and so the startup caller can format one actionable
 * message. Values are never included in a problem or a log line.
 */
export function validateDeploymentSecrets(env: Env): DeploymentSecretProblem[] {
  const problems: DeploymentSecretProblem[] = [];

  if (!hasEnoughEntropy(env.AUTH_SECRET, 32)) {
    problems.push({
      variable: "AUTH_SECRET",
      reason: "must be at least 32 characters and contain at least 10 distinct characters"
    });
  } else if (looksLikePlaceholder(env.AUTH_SECRET)) {
    problems.push({ variable: "AUTH_SECRET", reason: "is a known placeholder value" });
  }

  if (!hasEnoughEntropy(env.INGEST_API_KEY, 32)) {
    problems.push({
      variable: "INGEST_API_KEY",
      reason: "must be at least 32 characters and contain at least 10 distinct characters"
    });
  } else if (looksLikePlaceholder(env.INGEST_API_KEY)) {
    problems.push({ variable: "INGEST_API_KEY", reason: "is a known placeholder value" });
  }

  const s3Configured = Boolean(env.S3_ENDPOINT);
  if (s3Configured) {
    if (!env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY) {
      problems.push({
        variable: "S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY",
        reason: "are required when S3_ENDPOINT is set"
      });
    }
    if (env.S3_ACCESS_KEY_ID && /^minioadmin$/i.test(env.S3_ACCESS_KEY_ID)) {
      problems.push({
        variable: "S3_ACCESS_KEY_ID",
        reason: "uses the well-known MinIO root user; create a scoped service account"
      });
    }
    if (env.S3_SECRET_ACCESS_KEY) {
      if (!hasEnoughEntropy(env.S3_SECRET_ACCESS_KEY, 16)) {
        problems.push({
          variable: "S3_SECRET_ACCESS_KEY",
          reason: "must be at least 16 characters with at least 10 distinct characters"
        });
      } else if (looksLikePlaceholder(env.S3_SECRET_ACCESS_KEY)) {
        problems.push({
          variable: "S3_SECRET_ACCESS_KEY",
          reason: "is a known placeholder value"
        });
      }
    }
  }

  // Optional service secrets are validated only when the corresponding
  // integration is actually configured/enabled. A template placeholder for a
  // disabled widget must not stop the core workstation from booting.
  const embeddingServiceEnabled = Boolean(env.EMBEDDING_SERVICE_URL);
  if (
    embeddingServiceEnabled &&
    env.EMBEDDING_SERVICE_API_KEY &&
    looksLikePlaceholder(env.EMBEDDING_SERVICE_API_KEY)
  ) {
    problems.push({
      variable: "EMBEDDING_SERVICE_API_KEY",
      reason: "is a known placeholder value"
    });
  }
  if (embeddingServiceEnabled && !env.EMBEDDING_SERVICE_API_KEY) {
    problems.push({
      variable: "EMBEDDING_SERVICE_API_KEY",
      reason: "is required when EMBEDDING_SERVICE_URL is configured"
    });
  }
  if (
    process.env.EXTERNAL_SEARCH_ENABLED === "true" &&
    env.EXTERNAL_SEARCH_INTERNAL_TOKEN &&
    looksLikePlaceholder(env.EXTERNAL_SEARCH_INTERNAL_TOKEN)
  ) {
    problems.push({
      variable: "EXTERNAL_SEARCH_INTERNAL_TOKEN",
      reason: "is a known placeholder value"
    });
  }
  if (
    process.env.AGENT_ENABLED === "true" &&
    env.AGENT_INTERNAL_SECRET &&
    looksLikePlaceholder(env.AGENT_INTERNAL_SECRET)
  ) {
    problems.push({ variable: "AGENT_INTERNAL_SECRET", reason: "is a known placeholder value" });
  }
  if (env.QDRANT_API_KEY && looksLikePlaceholder(env.QDRANT_API_KEY)) {
    problems.push({ variable: "QDRANT_API_KEY", reason: "is a known placeholder value" });
  }
  if (env.SMTP_ALLOW_INSECURE === "true" && isProductionDeployment()) {
    problems.push({
      variable: "SMTP_ALLOW_INSECURE",
      reason: "must not be enabled in a production deployment; use SMTP over TLS"
    });
  }
  if (env.LLM_KEY_ENCRYPTION_SECRET) {
    if (!hasEnoughEntropy(env.LLM_KEY_ENCRYPTION_SECRET, 32)) {
      problems.push({
        variable: "LLM_KEY_ENCRYPTION_SECRET",
        reason: "must be at least 32 characters with at least 10 distinct characters"
      });
    } else if (looksLikePlaceholder(env.LLM_KEY_ENCRYPTION_SECRET)) {
      problems.push({
        variable: "LLM_KEY_ENCRYPTION_SECRET",
        reason: "is a known placeholder value"
      });
    }
  }
  // CRON_SECRET is optional (cron routes 404 without it), but a known
  // placeholder from a template would expose /api/cron/* with a public value.
  if (env.CRON_SECRET) {
    if (!hasEnoughEntropy(env.CRON_SECRET, 16)) {
      problems.push({
        variable: "CRON_SECRET",
        reason: "must be at least 16 characters with at least 10 distinct characters"
      });
    } else if (looksLikePlaceholder(env.CRON_SECRET)) {
      problems.push({ variable: "CRON_SECRET", reason: "is a known placeholder value" });
    }
  }

  // Compose passes object-store credentials through these names rather than
  // through the app's S3_* fields. Validate them when present so a copied
  // `.env.example` cannot boot a stack with `minioadmin`.
  for (const variable of ["MINIO_ROOT_USER", "MINIO_ROOT_PASSWORD"] as const) {
    const value = process.env[variable];
    if (value && looksLikePlaceholder(value)) {
      problems.push({ variable, reason: "is a known placeholder or insecure default" });
    }
  }

  // M12 — the app identity must never be the MinIO root identity.
  if (env.S3_ACCESS_KEY_ID && looksLikePlaceholder(env.S3_ACCESS_KEY_ID)) {
    problems.push({
      variable: "S3_ACCESS_KEY_ID",
      reason: "is a known placeholder; generate the bucket-scoped application identity"
    });
  }
  if (
    env.S3_ACCESS_KEY_ID &&
    process.env.MINIO_ROOT_USER &&
    env.S3_ACCESS_KEY_ID === process.env.MINIO_ROOT_USER
  ) {
    problems.push({
      variable: "S3_ACCESS_KEY_ID",
      reason: "must not be the MinIO root identity"
    });
  }

  return problems;
}

/**
 * Fail fast at server start. The message names variables, never values, and
 * tells the operator exactly how to generate a replacement.
 */
export function assertDeploymentSecrets(env: Env): void {
  if (!isProductionDeployment()) return;
  const problems = validateDeploymentSecrets(env);
  if (problems.length === 0) return;
  const detail = problems.map((problem) => `  - ${problem.variable} ${problem.reason}`).join("\n");
  throw new Error(
    `ResearchFlow refuses to start with an insecure deployment configuration:\n${detail}\n` +
      "Generate secrets with `openssl rand -base64 48` and update .env. " +
      "Set RESEARCHFLOW_DEPLOYMENT_MODE=development only for a local, non-production run."
  );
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
