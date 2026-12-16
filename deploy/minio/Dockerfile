# MinIO server image built from the pinned upstream source tag.
#
# MinIO's current community releases do not publish prebuilt container images;
# the release notes instruct operators to build the container. Building from the
# tagged source through the Go module proxy avoids depending on a mutable
# binary CDN or a non-existent registry tag.
#
# M12 adds `mc` to the same image so the one-shot provisioning service can
# create a bucket-scoped application identity. Root credentials never reach the
# app or worker containers.
FROM public.ecr.aws/docker/library/golang:1.24-bookworm AS build
ARG MINIO_VERSION=RELEASE.2025-10-15T17-29-55Z
# `mc` has no semver/release tags in the module proxy; this pseudo-version is an
# immutable commit (77f82e18b5401a65958f1619df6ebb994634bd88).
ARG MC_VERSION=v0.0.0-20251106162529-77f82e18b540
ENV CGO_ENABLED=0
RUN go install github.com/minio/minio@${MINIO_VERSION} \
 && go install github.com/minio/mc@${MC_VERSION}

FROM public.ecr.aws/docker/library/debian:bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*
COPY --from=build /go/bin/minio /usr/local/bin/minio
COPY --from=build /go/bin/mc /usr/local/bin/mc
COPY provision.sh /usr/local/bin/researchflow-minio-provision
RUN chmod 0555 /usr/local/bin/researchflow-minio-provision
EXPOSE 9000 9001
ENTRYPOINT ["minio"]
