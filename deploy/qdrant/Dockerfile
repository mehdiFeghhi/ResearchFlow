# Qdrant server image built from the pinned upstream release asset.
#
# The upstream project publishes its server image on Docker Hub, which is
# subject to anonymous pull rate limiting on hosted CI runners and does not
# provide a digest-pinned local build path. This image downloads the pinned
# x86_64 musl release tarball from the same pinned GitHub release, verifies its
# SHA-256 (GitHub release asset digest), and runs the static-pie binary as an
# unprivileged user. The musl asset is required for Debian bookworm's glibc
# 2.36: the gnu release asset is linked against glibc 2.43 and fails at
# startup on bookworm. Build from the repository root via Compose:
#
#   docker compose -f docker-compose.prod.yml build qdrant
FROM public.ecr.aws/docker/library/debian:bookworm-slim

ARG QDRANT_VERSION=v1.20.3
ARG QDRANT_SHA256=3d0dc4b50492afa37fb4657a605211e86c8e4c9ba53f31161f72ed5c60fc24a2

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl tzdata \
 && rm -rf /var/lib/apt/lists/* \
 && curl -fsSL --retry 4 --retry-delay 2 \
      -o /tmp/qdrant.tar.gz \
      "https://github.com/qdrant/qdrant/releases/download/${QDRANT_VERSION}/qdrant-x86_64-unknown-linux-musl.tar.gz" \
 && echo "${QDRANT_SHA256}  /tmp/qdrant.tar.gz" | sha256sum -c - \
 && tar -xzf /tmp/qdrant.tar.gz -C /usr/local/bin \
 && chmod 0755 /usr/local/bin/qdrant \
 && rm -f /tmp/qdrant.tar.gz \
 && groupadd --gid 10001 qdrant \
 && useradd --uid 10001 --gid qdrant --create-home --shell /usr/sbin/nologin qdrant \
 && mkdir -p /qdrant/storage /qdrant/snapshots \
 && touch /qdrant/storage/.keep /qdrant/snapshots/.keep \
 && chown -R qdrant:qdrant /qdrant

USER qdrant
WORKDIR /qdrant

EXPOSE 6333 6334

ENTRYPOINT ["/usr/local/bin/qdrant"]
