# MinIO client image built from the official versioned binary; used by the
# one-shot bucket bootstrap. Pinned like the server image.
FROM debian:bookworm-slim

ARG MC_VERSION=RELEASE.2025-08-13T08-35-41Z
ENV MC_VERSION=${MC_VERSION}

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl \
 && curl -fsSL "https://dl.min.io/client/mc/release/linux-amd64/archive/mc.${MC_VERSION}" \
      -o /usr/local/bin/mc \
 && chmod 0755 /usr/local/bin/mc \
 && rm -rf /var/lib/apt/lists/*

ENTRYPOINT ["mc"]
