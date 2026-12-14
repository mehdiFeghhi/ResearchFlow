#!/bin/sh
# M12 — one-shot MinIO provisioning.
#
# Runs in the MinIO image (which now includes `mc`) as a separate service. The
# root credentials exist only in this container. The application receives a
# bucket-scoped identity and a backup identity receives read-only access.
#
# Idempotent: re-running keeps the bucket and policy, does not silently rotate a
# secret, and verifies the application credential actually works before the app
# starts. If S3_SECRET_ACCESS_KEY was changed, remove the user explicitly and
# re-run (documented in README).
set -eu

: "${S3_ENDPOINT:?S3_ENDPOINT is required}"
: "${MINIO_ROOT_USER:?MINIO_ROOT_USER is required}"
: "${MINIO_ROOT_PASSWORD:?MINIO_ROOT_PASSWORD is required}"
: "${S3_BUCKET:?S3_BUCKET is required}"
: "${S3_ACCESS_KEY_ID:?S3_ACCESS_KEY_ID is required}"
: "${S3_SECRET_ACCESS_KEY:?S3_SECRET_ACCESS_KEY is required}"

if [ "$S3_ACCESS_KEY_ID" = "$MINIO_ROOT_USER" ]; then
  echo "provision: refusing to give the application the MinIO root identity" >&2
  exit 2
fi
case "$MINIO_ROOT_USER$MINIO_ROOT_PASSWORD$S3_ACCESS_KEY_ID$S3_SECRET_ACCESS_KEY" in
  *CHANGE_ME*|*minioadmin*)
    echo "provision: refusing placeholder MinIO credentials; generate every value in .env" >&2
    exit 2
    ;;
esac

export HOME=/tmp
export MC_CONFIG_DIR=/tmp/.mc
umask 077
rm -rf "$MC_CONFIG_DIR"
mkdir -p "$MC_CONFIG_DIR"

mc alias set rf "$S3_ENDPOINT" "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null

# Wait for the server even if the Compose health check raced.
attempt=0
until mc ls rf >/dev/null 2>&1; do
  attempt=$((attempt + 1))
  if [ "$attempt" -ge 30 ]; then
    echo "provision: MinIO did not become ready" >&2
    exit 1
  fi
  sleep 1
done

mc mb --ignore-existing "rf/$S3_BUCKET" >/dev/null

cat > /tmp/app-policy.json <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:GetBucketLocation", "s3:ListBucket", "s3:ListBucketMultipartUploads"],
      "Resource": ["arn:aws:s3:::$S3_BUCKET"]
    },
    {
      "Effect": "Allow",
      "Action": [
        "s3:GetObject",
        "s3:PutObject",
        "s3:DeleteObject",
        "s3:AbortMultipartUpload",
        "s3:ListMultipartUploadParts"
      ],
      "Resource": ["arn:aws:s3:::$S3_BUCKET/*"]
    }
  ]
}
EOF

# Recreate the policy so a deployment upgrade cannot leave stale grants.
mc admin policy remove rf researchflow-app-rw >/dev/null 2>&1 || true
mc admin policy create rf researchflow-app-rw /tmp/app-policy.json >/dev/null

if mc admin user info rf "$S3_ACCESS_KEY_ID" >/dev/null 2>&1; then
  echo "provision: application identity already exists; keeping its stored secret"
else
  mc admin user add rf "$S3_ACCESS_KEY_ID" "$S3_SECRET_ACCESS_KEY" >/dev/null
fi
mc admin policy attach rf researchflow-app-rw --user "$S3_ACCESS_KEY_ID" >/dev/null

# Prove the app identity can use only the configured bucket.
mc alias set app "$S3_ENDPOINT" "$S3_ACCESS_KEY_ID" "$S3_SECRET_ACCESS_KEY" >/dev/null
if ! mc ls "app/$S3_BUCKET" >/dev/null 2>&1; then
  echo "provision: the application identity cannot access $S3_BUCKET (secret rotated? remove the user and re-run)" >&2
  exit 1
fi

# Optional read-only backup identity. A backup must never need delete/write.
if [ -n "${BACKUP_ACCESS_KEY_ID:-}" ] && [ -n "${BACKUP_SECRET_ACCESS_KEY:-}" ]; then
  cat > /tmp/backup-policy.json <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:GetBucketLocation", "s3:ListBucket"],
      "Resource": ["arn:aws:s3:::$S3_BUCKET"]
    },
    {
      "Effect": "Allow",
      "Action": ["s3:GetObject"],
      "Resource": ["arn:aws:s3:::$S3_BUCKET/*"]
    }
  ]
}
EOF
  mc admin policy remove rf researchflow-backup-ro >/dev/null 2>&1 || true
  mc admin policy create rf researchflow-backup-ro /tmp/backup-policy.json >/dev/null
  if mc admin user info rf "$BACKUP_ACCESS_KEY_ID" >/dev/null 2>&1; then
    echo "provision: backup identity already exists; keeping its stored secret"
  else
    mc admin user add rf "$BACKUP_ACCESS_KEY_ID" "$BACKUP_SECRET_ACCESS_KEY" >/dev/null
  fi
  mc admin policy attach rf researchflow-backup-ro --user "$BACKUP_ACCESS_KEY_ID" >/dev/null
  mc alias set backup "$S3_ENDPOINT" "$BACKUP_ACCESS_KEY_ID" "$BACKUP_SECRET_ACCESS_KEY" >/dev/null
  if ! mc ls "backup/$S3_BUCKET" >/dev/null 2>&1; then
    echo "provision: the backup identity cannot read $S3_BUCKET" >&2
    exit 1
  fi
fi

echo "provision: bucket $S3_BUCKET and scoped identities are ready"
