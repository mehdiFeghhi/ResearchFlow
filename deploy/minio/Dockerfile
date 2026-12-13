# MinIO server image built from the pinned upstream source tag.
#
# MinIO's current community releases do not publish prebuilt container images;
# the release notes instruct operators to build the container. Building from
# the tagged source through the Go module proxy avoids depending on a mutable
# binary CDN or a non-existent registry tag.
FROM golang:1.24-bookworm AS build
ARG MINIO_VERSION=RELEASE.2025-10-15T17-29-55Z
ENV CGO_ENABLED=0
RUN go install github.com/minio/minio@${MINIO_VERSION}

FROM debian:bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*
COPY --from=build /go/bin/minio /usr/local/bin/minio
EXPOSE 9000 9001
ENTRYPOINT ["minio"]
