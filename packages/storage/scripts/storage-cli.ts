/**
 * M9-B.6 — S3/MinIO bucket and object backup/restore CLI.
 *
 * Used by `deploy/scripts/backup.sh` and `deploy/scripts/restore-verify.sh`.
 * It reuses the application's pinned S3 client dependency and never prints
 * credentials. All object bytes are hashed so a restore is verified, not
 * assumed.
 *
 *   Storage config comes from S3_ENDPOINT, S3_REGION, S3_ACCESS_KEY_ID,
 *   S3_SECRET_ACCESS_KEY, S3_BUCKET, S3_FORCE_PATH_STYLE (or explicit flags).
 *
 * Commands:
 *   ensure-bucket                 create the bucket when absent
 *   backup --dir <dir>            download every object + write manifest.json
 *   restore --dir <dir> [--bucket <name>]
 *                                 create the bucket and upload every object
 *   verify --dir <dir>            compare the live bucket with the manifest
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  PutObjectCommand
} from "@aws-sdk/client-s3";
import { createS3Client } from "../src/pdf-storage";

type ManifestObject = {
  key: string;
  file: string;
  byteLength: number;
  sha256: string;
  contentType: string;
};

type Manifest = {
  createdAt: string;
  bucket: string;
  endpoint: string;
  objectCount: number;
  totalBytes: number;
  objects: ManifestObject[];
};

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function requireEnv(name: string): string {
  const value = (process.env[name] ?? "").trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function storageConfig() {
  const bucket = arg("bucket") ?? requireEnv("S3_BUCKET");
  return {
    bucket,
    config: {
      endpoint: requireEnv("S3_ENDPOINT"),
      region: (process.env.S3_REGION ?? "us-east-1").trim(),
      accessKeyId: requireEnv("S3_ACCESS_KEY_ID"),
      secretAccessKey: requireEnv("S3_SECRET_ACCESS_KEY"),
      bucket,
      forcePathStyle: (process.env.S3_FORCE_PATH_STYLE ?? "true") === "true"
    }
  };
}

function safeFileName(key: string): string {
  return Buffer.from(key, "utf8").toString("base64url") + ".bin";
}

async function readBody(body: unknown): Promise<Uint8Array> {
  if (!body) return new Uint8Array();
  const candidate = body as { transformToByteArray?: () => Promise<Uint8Array> };
  if (typeof candidate.transformToByteArray === "function") {
    return candidate.transformToByteArray();
  }
  throw new Error("S3 object body is not a byte stream");
}

async function ensureBucket(client: ReturnType<typeof createS3Client>, bucket: string): Promise<void> {
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
    return;
  } catch {
    await client.send(new CreateBucketCommand({ Bucket: bucket }));
  }
}

async function listKeys(client: ReturnType<typeof createS3Client>, bucket: string): Promise<string[]> {
  const keys: string[] = [];
  let token: string | undefined;
  do {
    const page = await client.send(
      new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: token, MaxKeys: 1000 })
    );
    for (const item of page.Contents ?? []) {
      if (item.Key) keys.push(item.Key);
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return keys;
}

async function main(): Promise<void> {
  const command = process.argv[2];
  const { bucket, config } = storageConfig();
  const client = createS3Client(config);

  if (command === "ensure-bucket") {
    await ensureBucket(client, bucket);
    console.log(JSON.stringify({ ok: true, bucket }));
    return;
  }

  if (command === "backup") {
    const dir = resolve(arg("dir") ?? "");
    if (!arg("dir")) throw new Error("--dir is required");
    await mkdir(join(dir, "objects"), { recursive: true });
    const keys = await listKeys(client, bucket);
    const objects: ManifestObject[] = [];
    for (const key of keys) {
      const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      const bytes = await readBody(object.Body);
      const file = join("objects", safeFileName(key));
      await mkdir(dirname(join(dir, file)), { recursive: true });
      await writeFile(join(dir, file), bytes);
      objects.push({
        key,
        file,
        byteLength: bytes.byteLength,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        contentType: object.ContentType ?? "application/octet-stream"
      });
    }
    const manifest: Manifest = {
      createdAt: new Date().toISOString(),
      bucket,
      endpoint: config.endpoint,
      objectCount: objects.length,
      totalBytes: objects.reduce((total, object) => total + object.byteLength, 0),
      objects
    };
    await writeFile(join(dir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
    console.log(
      JSON.stringify({ ok: true, bucket, objectCount: manifest.objectCount, totalBytes: manifest.totalBytes })
    );
    return;
  }

  if (command === "restore" || command === "verify") {
    const dir = resolve(arg("dir") ?? "");
    if (!arg("dir")) throw new Error("--dir is required");
    const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")) as Manifest;
    if (command === "restore") await ensureBucket(client, bucket);
    const liveKeys = command === "verify" ? new Set(await listKeys(client, bucket)) : null;
    let verified = 0;
    let failed = 0;
    for (const object of manifest.objects) {
      if (command === "restore") {
        const bytes = await readFile(join(dir, object.file));
        await client.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: object.key,
            Body: bytes,
            ContentType: object.contentType
          })
        );
      }
      if (command === "verify" && !liveKeys?.has(object.key)) {
        failed += 1;
        continue;
      }
      const live = await client.send(new GetObjectCommand({ Bucket: bucket, Key: object.key }));
      const liveBytes = await readBody(live.Body);
      const digest = createHash("sha256").update(liveBytes).digest("hex");
      if (digest === object.sha256 && liveBytes.byteLength === object.byteLength) verified += 1;
      else failed += 1;
    }
    console.log(
      JSON.stringify({
        ok: failed === 0,
        command,
        bucket,
        expected: manifest.objectCount,
        verified,
        failed,
        totalBytes: manifest.totalBytes
      })
    );
    if (failed > 0) process.exitCode = 1;
    return;
  }

  throw new Error("usage: storage-cli.ts <ensure-bucket|backup|restore|verify> [--dir <dir>] [--bucket <name>]");
}

main().catch((error: unknown) => {
  console.error(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));
  process.exitCode = 1;
});
