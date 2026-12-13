# MinIO server image built from the official versioned binary.
#
# MinIO stopped publishing prebuilt community container images for current
# releases; its release notes instruct operators to build the container. This
# image pins the server version and downloads only that binary over HTTPS.
FROM debian:bookworm-slim

ARG MINIO_VERSION=RELEASE.2025-10-15T17-29-55Z
ENV MINIO_VERSION=${MINIO_VERSION}

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl \
 && curl -fsSL "https://dl.min.io/server/minio/release/linux-amd64/archive/minio.${MINIO_VERSION}" \
      -o /usr/local/bin/minio \
 && chmod 0755 /usr/local/bin/minio \
 && rm -rf /var/lib/apt/lists/*

EXPOSE 9000 9001
ENTRYPOINT ["minio"]
