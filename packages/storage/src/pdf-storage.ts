import {
  DeleteObjectCommand,
  GetObjectAclCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client
} from "@aws-sdk/client-s3";
import type { ObjectStorageConfig, StoredObject } from "./object-storage";

export type PdfObjectKeyInput = {
  workspaceId: string;
  paperId: string;
  sha256: string;
};

export function createPdfObjectKey(input: PdfObjectKeyInput): string {
  return `workspaces/${input.workspaceId}/papers/${input.paperId}/files/${input.sha256}.pdf`;
}

export function createS3Client(config: ObjectStorageConfig): S3Client {
  return new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    forcePathStyle: config.forcePathStyle,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey
    }
  });
}

export async function putPdfObject(params: {
  client: S3Client;
  bucket: string;
  key: string;
  body: Uint8Array;
  contentType: string;
}): Promise<StoredObject> {
  await params.client.send(
    new PutObjectCommand({
      Bucket: params.bucket,
      Key: params.key,
      Body: params.body,
      ContentType: params.contentType
    })
  );

  return {
    key: params.key,
    contentType: params.contentType,
    byteLength: params.body.byteLength
  };
}

/**
 * M7 — read an object, optionally only one inclusive byte range. S3/MinIO
 * answers a satisfiable `Range` with `206 Partial Content` plus `ContentRange`;
 * the caller validates the range against canonical metadata before calling, so
 * an invalid range never reaches the provider.
 */
export async function getPdfObject(params: {
  client: S3Client;
  bucket: string;
  key: string;
  range?: string;
}) {
  return params.client.send(
    new GetObjectCommand({
      Bucket: params.bucket,
      Key: params.key,
      ...(params.range ? { Range: params.range } : {})
    })
  );
}

/** P1-T10-C: confirm a private object actually exists after a write. */
/** Connectivity probe used by Admin health without reading or writing objects. */
export async function headPdfBucket(params: { client: S3Client; bucket: string; abortSignal?: AbortSignal }) {
  return params.client.send(
    new HeadBucketCommand({ Bucket: params.bucket }),
    params.abortSignal ? { abortSignal: params.abortSignal } : undefined
  );
}

export async function headPdfObject(params: { client: S3Client; bucket: string; key: string }) {
  return params.client.send(new HeadObjectCommand({ Bucket: params.bucket, Key: params.key }));
}

/**
 * P1-T10-C: read the object ACL so a public grant can be detected. Some S3
 *-compatible stores do not implement ACLs; callers must treat a thrown error
 * as "indeterminate" and never as "private".
 */
export async function getPdfObjectAcl(params: { client: S3Client; bucket: string; key: string }) {
  return params.client.send(new GetObjectAclCommand({ Bucket: params.bucket, Key: params.key }));
}

/** P1/D-06: used when a private object is replaced or its owning workspace is purged. */
export async function deletePdfObject(params: { client: S3Client; bucket: string; key: string }) {
  await params.client.send(
    new DeleteObjectCommand({
      Bucket: params.bucket,
      Key: params.key
    })
  );
}

/** P1/D-06c: enumerate objects under a workspace prefix for the legacy migration. */
export async function listPdfObjects(params: {
  client: S3Client;
  bucket: string;
  prefix: string;
}): Promise<string[]> {
  const keys: string[] = [];
  let continuationToken: string | undefined;
  do {
    const page = await params.client.send(
      new ListObjectsV2Command({
        Bucket: params.bucket,
        Prefix: params.prefix,
        ContinuationToken: continuationToken
      })
    );
    for (const object of page.Contents ?? []) {
      if (object.Key) {
        keys.push(object.Key);
      }
    }
    continuationToken = page.IsTruncated ? (page.NextContinuationToken ?? undefined) : undefined;
  } while (continuationToken);
  return keys;
}
