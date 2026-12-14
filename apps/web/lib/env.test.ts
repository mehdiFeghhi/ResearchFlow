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

  it("rejects placeholder service tokens and MinIO container credentials", () => {
    process.env.MINIO_ROOT_PASSWORD = "minioadmin";
    const problems = validateDeploymentSecrets({
      ...base,
      EMBEDDING_SERVICE_API_KEY: "CHANGE_ME_EMBEDDING",
      EXTERNAL_SEARCH_INTERNAL_TOKEN: "replace-with-a-token"
    });
    const variables = problems.map((p) => p.variable);
    expect(variables).toContain("EMBEDDING_SERVICE_API_KEY");
    expect(variables).toContain("EXTERNAL_SEARCH_INTERNAL_TOKEN");
    expect(variables).toContain("MINIO_ROOT_PASSWORD");
  });

  it("does not include secret values in the problem text", () => {
    const secret = "change-me-this-is-a-placeholder";
    const problems = validateDeploymentSecrets({ ...base, AUTH_SECRET: secret });
    expect(JSON.stringify(problems)).not.toContain(secret);
  });
});
