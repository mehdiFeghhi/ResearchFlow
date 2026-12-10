import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { createPdfObjectKey } from "@paper-viewer/storage/pdf-storage";
import {
  deletePrivatePdf,
  openWorkspacePdf,
  resolveWorkspacePdfSource,
  storePrivatePdf
} from "./private-storage";

/**
 * M7 — real MinIO/S3 integration for private PDF storage and ranged delivery.
 *
 * Skipped unless a disposable database and a real S3-compatible endpoint are
 * supplied. It writes only uniquely named test objects and deletes them.
 *
 *   T3_5_TEST_DATABASE_URL=... \
 *   S3_TEST_ENDPOINT=http://127.0.0.1:9000 \
 *   S3_TEST_ACCESS_KEY_ID=... S3_TEST_SECRET_ACCESS_KEY=... \
 *   S3_TEST_BUCKET=paper-pdfs \
 *   vitest run lib/private-storage.minio.db.test.ts
 */

const databaseUrl = process.env.T3_5_TEST_DATABASE_URL;
const s3Endpoint = process.env.S3_TEST_ENDPOINT;

if (databaseUrl) process.env.DATABASE_URL = databaseUrl;
if (s3Endpoint) {
  process.env.S3_ENDPOINT = s3Endpoint;
  process.env.S3_REGION = process.env.S3_TEST_REGION ?? "us-east-1";
  process.env.S3_ACCESS_KEY_ID = process.env.S3_TEST_ACCESS_KEY_ID ?? "";
  process.env.S3_SECRET_ACCESS_KEY = process.env.S3_TEST_SECRET_ACCESS_KEY ?? "";
  process.env.S3_BUCKET = process.env.S3_TEST_BUCKET ?? "paper-pdfs";
  process.env.S3_FORCE_PATH_STYLE = "true";
}

const describeReal = databaseUrl && s3Endpoint ? describe : describe.skip;
const fixture = readFileSync(join(__dirname, "../tests/fixtures/sample-paper.pdf"));
const run = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

let prisma: PrismaClient;
let workspaceId: string;
let userId: string;
let paperId: string;
let objectKey: string;

async function readAll(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(value);
  }
  return Buffer.concat(chunks);
}

beforeAll(async () => {
  if (!databaseUrl || !s3Endpoint) return;
  prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  await prisma.$connect();

  const user = await prisma.user.create({
    data: { email: `m7-storage-${run}@example.com`, passwordHash: "test" }
  });
  userId = user.id;
  const workspace = await prisma.workspace.create({
    data: { name: `M7 storage ${run}`, createdById: user.id }
  });
  workspaceId = workspace.id;
  await prisma.workspaceMembership.create({
    data: { workspaceId, userId, role: "owner" }
  });
  const paper = await prisma.paper.create({
    data: {
      title: `M7 storage fixture ${run}`,
      authors: [],
      source: "test",
      sourceId: `m7-storage-${run}`
    }
  });
  paperId = paper.id;
  await prisma.workspacePaper.create({
    data: { workspaceId, paperId, state: "visible" }
  });
  await prisma.libraryResource.create({
    data: {
      workspaceId,
      paperId,
      category: "PAPER",
      title: paper.title,
      ownerId: userId,
      ownerNameSnapshot: "Owner",
      accessScope: "WORKSPACE",
      state: "ACTIVE"
    }
  });
});

afterAll(async () => {
  if (!databaseUrl || !s3Endpoint) return;
  if (objectKey) {
    await deletePrivatePdf({ backend: "s3", objectKey }).catch(() => undefined);
  }
  if (workspaceId) {
    await prisma.workspace.delete({ where: { id: workspaceId } }).catch(() => undefined);
  }
  if (userId) {
    await prisma.user.delete({ where: { id: userId } }).catch(() => undefined);
  }
  await prisma?.$disconnect();
});

describeReal("M7 real MinIO private PDF storage", () => {
  it("persists real bytes, links canonical metadata and serves full + ranged reads", async () => {
    const sha256 = createHash("sha256").update(fixture).digest("hex");
    objectKey = createPdfObjectKey({ workspaceId, paperId, sha256 });

    const stored = await storePrivatePdf({
      workspaceId,
      paperId,
      sha256,
      bytes: new Uint8Array(fixture)
    });
    expect(stored).toEqual({ backend: "s3", objectKey });

    await prisma.paperFile.create({
      data: {
        paperId,
        ownerWorkspaceId: workspaceId,
        objectKey,
        fileName: "sample-paper.pdf",
        contentType: "application/pdf",
        byteLength: fixture.byteLength,
        sha256,
        status: "ready"
      }
    });

    const source = await resolveWorkspacePdfSource({ workspaceId, paperId }, prisma);
    expect(source).toEqual({
      backend: "s3",
      fileName: "sample-paper.pdf",
      byteLength: fixture.byteLength,
      sha256,
      objectKey
    });

    // Full read.
    const full = await openWorkspacePdf({ workspaceId, paperId, source: source! });
    expect(full).not.toBeNull();
    const fullBytes = await readAll(full!.stream);
    expect(fullBytes.byteLength).toBe(fixture.byteLength);
    expect(createHash("sha256").update(fullBytes).digest("hex")).toBe(sha256);

    // Inclusive range.
    const ranged = await openWorkspacePdf({
      workspaceId,
      paperId,
      source: source!,
      range: { start: 0, end: 99 }
    });
    const rangedBytes = await readAll(ranged!.stream);
    expect(rangedBytes.byteLength).toBe(100);
    expect(Buffer.from(rangedBytes)).toEqual(fixture.subarray(0, 100));

    // Suffix range.
    const suffix = await openWorkspacePdf({
      workspaceId,
      paperId,
      source: source!,
      range: { start: fixture.byteLength - 16, end: fixture.byteLength - 1 }
    });
    const suffixBytes = await readAll(suffix!.stream);
    expect(Buffer.from(suffixBytes)).toEqual(fixture.subarray(fixture.byteLength - 16));
  });

  it("does not expose the private object through an anonymous bucket URL", async () => {
    const url = `${s3Endpoint}/${process.env.S3_BUCKET}/${objectKey}`;
    const response = await fetch(url, { redirect: "manual" });
    expect([403, 404]).toContain(response.status);
  });

  it("returns no source for a workspace that does not own the file", async () => {
    const other = await prisma.workspace.create({
      data: { name: `M7 storage other ${run}` }
    });
    try {
      const source = await resolveWorkspacePdfSource(
        { workspaceId: other.id, paperId },
        prisma
      );
      expect(source).toBeNull();
    } finally {
      await prisma.workspace.delete({ where: { id: other.id } }).catch(() => undefined);
    }
  });

  it("reports a missing object rather than inventing bytes", async () => {
    const source = await resolveWorkspacePdfSource({ workspaceId, paperId }, prisma);
    expect(source).not.toBeNull();
    await deletePrivatePdf({ backend: "s3", objectKey });
    await expect(
      openWorkspacePdf({ workspaceId, paperId, source: source! })
    ).rejects.toMatchObject({ name: "NoSuchKey" });
  });
});
