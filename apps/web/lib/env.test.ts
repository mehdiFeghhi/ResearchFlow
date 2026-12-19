import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  validateDeploymentSecrets,
  type Env
} from "./env";

const base = {
  DATABASE_URL: "postgresql://user:pass@localhost:5432/db",
  AUTH_SECRET: "nL4q9v2sR8xT1yB6mC3kD7pF5hJ0wZ8aQeUiOgSdKcVb",
  APP_URL: "http://localhost:3000",
  S3_REGION: "us-east-1",
  S3_BUCKET: "paper-pdfs",
  S3_FORCE_PATH_STYLE: "true",
  P1_LEGACY_MIGRATION_CUTOVER: "false",
  MAX_PDF_UPLOAD_MB: 50,
  INGEST_API_KEY: "z8Yv3Ns6Qp1Rt4Wx7Kb2Mc5Hd9Fg0LjAeUiOrSdKcVb",
  EMAIL_FROM: "ResearchFlow <no-reply@example.org>",
  LLM_BASE_URL: "https://api.example.com",
  LLM_MODEL: "model",
  DOCUMENT_EXTRACTION_STRATEGY: "FAST_TEXT" as const,
  DOCLING_TIMEOUT_MS: 120000,
  DOCLING_MAX_RETRIES: 1,
  DOCLING_ALLOW_PRIVATE_NETWORK: "false" as const,
  TRUST_PROXY: "false" as const
} as unknown as Env;

afterEach(() => {
  delete process.env.MINIO_ROOT_USER;
  delete process.env.MINIO_ROOT_PASSWORD;
});

describe("validateDeploymentSecrets", () => {
  it("accepts a strong generated configuration", () => {
    expect(validateDeploymentSecrets(base)).toEqual([]);
  });

  it("rejects placeholder and short AUTH_SECRET values", () => {
    expect(
      validateDeploymentSecrets({ ...base, AUTH_SECRET: "change-me" }).map((p) => p.variable)
    ).toContain("AUTH_SECRET");
    expect(
      validateDeploymentSecrets({ ...base, AUTH_SECRET: "short-secret" }).map((p) => p.variable)
    ).toContain("AUTH_SECRET");
    expect(
      validateDeploymentSecrets({ ...base, AUTH_SECRET: "a".repeat(40) }).map((p) => p.variable)
    ).toContain("AUTH_SECRET");
  });

  it("rejects the well-known MinIO default in S3 credentials", () => {
    const problems = validateDeploymentSecrets({
      ...base,
      S3_ENDPOINT: "http://minio:9000",
      S3_ACCESS_KEY_ID: "minioadmin",
      S3_SECRET_ACCESS_KEY: "minioadmin"
    });
    expect(problems.map((p) => p.variable)).toContain("S3_ACCESS_KEY_ID");
    expect(problems.map((p) => p.variable)).toContain("S3_SECRET_ACCESS_KEY");
  });

  it("rejects an application identity equal to the MinIO root identity", () => {
    process.env.MINIO_ROOT_USER = "root-account";
    const problems = validateDeploymentSecrets({
      ...base,
      S3_ENDPOINT: "http://minio:9000",
      S3_ACCESS_KEY_ID: "root-account",
      S3_SECRET_ACCESS_KEY: "nL4q9v2sR8xT1yB6mC3kD7pF5hJ0wZ8aQeUiOgSdKcVb"
    });
    expect(problems).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          variable: "S3_ACCESS_KEY_ID",
          reason: expect.stringContaining("root identity")
        })
      ])
    );
  });

  it("requires S3 credentials when an endpoint is configured", () => {
    const problems = validateDeploymentSecrets({ ...base, S3_ENDPOINT: "http://minio:9000" });
    expect(problems.map((p) => p.variable)).toContain("S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY");
  });

  it("rejects placeholder service tokens when their integration is enabled", () => {
    process.env.MINIO_ROOT_PASSWORD = "minioadmin";
    process.env.EXTERNAL_SEARCH_ENABLED = "true";
    process.env.AGENT_ENABLED = "true";
    const problems = validateDeploymentSecrets({
      ...base,
      EMBEDDING_SERVICE_URL: "http://127.0.0.1:8001/v1",
      EMBEDDING_SERVICE_API_KEY: "CHANGE_ME_EMBEDDING",
      EXTERNAL_SEARCH_INTERNAL_TOKEN: "replace-with-a-token",
      AGENT_INTERNAL_SECRET: "CHANGE_ME_32_BYTES"
    });
    delete process.env.EXTERNAL_SEARCH_ENABLED;
    delete process.env.AGENT_ENABLED;
    const variables = problems.map((p) => p.variable);
    expect(variables).toContain("EMBEDDING_SERVICE_API_KEY");
    expect(variables).toContain("EXTERNAL_SEARCH_INTERNAL_TOKEN");
    expect(variables).toContain("AGENT_INTERNAL_SECRET");
    expect(variables).toContain("MINIO_ROOT_PASSWORD");
  });

  it("ignores optional-service placeholders while those integrations are disabled", () => {
    delete process.env.EXTERNAL_SEARCH_ENABLED;
    delete process.env.AGENT_ENABLED;
    const problems = validateDeploymentSecrets({
      ...base,
      EMBEDDING_SERVICE_API_KEY: "CHANGE_ME_EMBEDDING",
      EXTERNAL_SEARCH_INTERNAL_TOKEN: "CHANGE_ME_EXTERNAL",
      AGENT_INTERNAL_SECRET: "CHANGE_ME_AGENT"
    });
    expect(problems).toEqual([]);
  });

  it("requires an embedding key when an embedding endpoint is configured", () => {
    const problems = validateDeploymentSecrets({
      ...base,
      EMBEDDING_SERVICE_URL: "http://127.0.0.1:8001/v1",
      EMBEDDING_SERVICE_API_KEY: undefined
    });
    expect(problems.map((p) => p.variable)).toContain("EMBEDDING_SERVICE_API_KEY");
  });

  it("rejects placeholder cron secrets while allowing an unset cron secret", () => {
    expect(validateDeploymentSecrets({ ...base, CRON_SECRET: "CHANGE_ME_24_BYTES" })).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ variable: "CRON_SECRET" })
      ])
    );
    expect(validateDeploymentSecrets({ ...base, CRON_SECRET: "short" })).toEqual(
      expect.arrayContaining([expect.objectContaining({ variable: "CRON_SECRET" })])
    );
    expect(
      validateDeploymentSecrets({ ...base, CRON_SECRET: "kR7mQ2xV9pL4sN8wT3yB6cF1hJ5zD0aE" })
    ).toEqual([]);
    expect(validateDeploymentSecrets(base)).toEqual([]);
  });

  it("does not include secret values in the problem text", () => {
    const secret = "change-me-this-is-a-placeholder";
    const problems = validateDeploymentSecrets({ ...base, AUTH_SECRET: secret });
    expect(JSON.stringify(problems)).not.toContain(secret);
  });

  it("keeps optional embedding disabled in the host-native production template", () => {
    const template = readFileSync(
      fileURLToPath(new URL("../../../deploy/env/production.env.example", import.meta.url)),
      "utf8"
    );
    const values = new Map<string, string>();
    for (const line of template.split("\n")) {
      const match = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line.trim());
      if (match) values.set(match[1]!, match[2]!.replace(/^"|"$/g, ""));
    }
    const embeddingUrl = values.get("EMBEDDING_SERVICE_URL") ?? "";
    const embeddingKey = values.get("EMBEDDING_SERVICE_API_KEY") ?? "";
    if (embeddingUrl !== "") {
      expect(embeddingKey, "template must not configure embedding without an API key").not.toBe("");
    }
    for (const key of [
      "EMAIL_PROVIDER",
      "EMAIL_FROM",
      "RESEND_API_KEY",
      "RESEND_WEBHOOK_SECRET",
      "SMTP_HOST",
      "SMTP_PORT",
      "SMTP_SECURE",
      "SMTP_USER",
      "SMTP_PASSWORD",
      "SMTP_ALLOW_INSECURE",
      "TRUST_PROXY"
    ]) {
      expect(values.has(key), `production template missing ${key}`).toBe(true);
    }
  });
});
