import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { prisma } from "@paper-viewer/db";
import {
  createPdfObjectKey,
  createS3Client,
  deletePdfObject,
  putPdfObject
} from "@paper-viewer/storage/pdf-storage";

/**
 * M12 — secure browser fixture for annotation specs.
 *
 * The old specs served `sample-paper.pdf` over cleartext HTTP from a throwaway
 * listener. Production correctly rejects that scheme (`DISALLOWED_SCHEME`), so
 * the fixture only tested the rejection path. This helper writes the exact same
 * bytes to the private S3/MinIO bucket under the owning workspace prefix and
 * creates the canonical PaperFile row the authenticated reader resolves.
 *
 * No public URL is created, no SSRF exception is added, and the production
 * storage contract is exercised by the browser suite.
 */
export const pdfFixtureBytes = readFileSync(join(__dirname, "..", "fixtures", "sample-paper.pdf"));
export const pdfFixtureSha256 = createHash("sha256").update(pdfFixtureBytes).digest("hex");

export function readPdfFixture(fileName: string): { bytes: Buffer; sha256: string } {
  const bytes = readFileSync(join(__dirname, "..", "fixtures", fileName));
  return { bytes, sha256: createHash("sha256").update(bytes).digest("hex") };
}

export type PrivatePdfFixture = { objectKey: string; fileId: string };

function s3Config() {
  const endpoint = process.env.S3_ENDPOINT ?? "";
  const accessKeyId = process.env.S3_ACCESS_KEY_ID ?? "";
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY ?? "";
  if (!endpoint || !accessKeyId || !secretAccessKey) {
    throw new Error(
      "Annotation fixtures require S3_ENDPOINT, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY"
    );
  }
  return {
    endpoint,
    accessKeyId,
    secretAccessKey,
    region: process.env.S3_REGION ?? "us-east-1",
    bucket: process.env.S3_BUCKET ?? "paper-pdfs",
    forcePathStyle: true
  };
}

/** Attach the fixture bytes to an existing workspace-owned Paper row. */
export async function attachPrivatePdfFixture(input: {
  workspaceId: string;
  paperId: string;
  fileName?: string;
  bytes?: Uint8Array;
  sha256?: string;
  pageCount?: number;
}): Promise<PrivatePdfFixture> {
  const config = s3Config();
  const bytes = input.bytes ?? pdfFixtureBytes;
  const sha256 = input.sha256 ?? createHash("sha256").update(bytes).digest("hex");
  const objectKey = createPdfObjectKey({
    workspaceId: input.workspaceId,
    paperId: input.paperId,
    sha256: `${sha256}-${randomUUID().slice(0, 8)}`
  });
  const client = createS3Client(config);
  await putPdfObject({
    client,
    bucket: config.bucket,
    key: objectKey,
    body: bytes,
    contentType: "application/pdf"
  });
  const file = await prisma.paperFile.create({
    data: {
      paperId: input.paperId,
      ownerWorkspaceId: input.workspaceId,
      objectKey,
      fileName: input.fileName ?? "sample-paper.pdf",
      contentType: "application/pdf",
      byteLength: bytes.byteLength,
      sha256,
      status: "ready",
      pageCount: input.pageCount ?? 2
    },
    select: { id: true }
  });
  return { objectKey, fileId: file.id };
}

/** Remove the private object; the PaperFile row cascades with its Paper. */
export async function removePrivatePdfFixture(fixture: PrivatePdfFixture | null): Promise<void> {
  if (!fixture) return;
  try {
    const config = s3Config();
    await deletePdfObject({
      client: createS3Client(config),
      bucket: config.bucket,
      key: fixture.objectKey
    });
  } catch {
    // Cleanup is best-effort; a leaked test object is reported by the bucket
    // inventory, never by hiding a product failure.
  }
}
