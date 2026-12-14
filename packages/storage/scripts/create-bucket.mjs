/**
 * Idempotent bucket bootstrap used by the Compose `create-bucket` service.
 * Runs from the app image with the storage package as the working directory,
 * so the same AWS SDK and S3 semantics as the application are exercised.
 */
import { S3Client, CreateBucketCommand, HeadBucketCommand } from "@aws-sdk/client-s3";

const endpoint = process.env.S3_ENDPOINT;
const bucket = process.env.S3_BUCKET || "paper-pdfs";
const accessKeyId = process.env.S3_ACCESS_KEY_ID;
const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY;

if (!endpoint || !accessKeyId || !secretAccessKey) {
  console.error("create-bucket: S3_ENDPOINT, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY are required");
  process.exit(2);
}

const client = new S3Client({
  endpoint,
  region: process.env.S3_REGION || "us-east-1",
  forcePathStyle: (process.env.S3_FORCE_PATH_STYLE || "true") !== "false",
  credentials: { accessKeyId, secretAccessKey }
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

for (let attempt = 1; attempt <= 30; attempt += 1) {
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
    console.log(`create-bucket: ${bucket} already exists`);
    process.exit(0);
  } catch {
    try {
      await client.send(new CreateBucketCommand({ Bucket: bucket }));
      console.log(`create-bucket: created ${bucket}`);
      process.exit(0);
    } catch (error) {
      if (attempt === 30) {
        console.error("create-bucket: failed after retries", error?.name ?? "unknown");
        process.exit(1);
      }
      await sleep(1000);
    }
  }
}
