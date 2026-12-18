#
# Production image for ResearchFlow.
# Build:  docker build -t researchflow-app:local .
# Run:    use docker-compose.prod.yml — it supplies all runtime secrets.
#
# Multi-stage hardening (M1):
# - `builder` installs devDependencies, generates Prisma Client and builds Next.js.
# - `prod-deps` installs ONLY production dependencies and generates Prisma Client.
# - `runtime` starts from a fresh Node base, removes npm/corepack/pnpm (the app,
#   worker and migration step invoke Node/Next/Prisma/tsx directly), applies OS
#   security updates, and copies only production dependencies + built app.
# No credentials are baked into the image: build-time DATABASE_URL/DIRECT_URL
# are syntactically valid placeholders required by `prisma generate`. Real
# values arrive at runtime.

# Pinned by digest (resolved from the official library manifest; the digest is
# identical on the Docker Hub and public ECR mirrors). Update deliberately.
FROM public.ecr.aws/docker/library/node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS base

ENV NEXT_TELEMETRY_DISABLED=1

ARG DATABASE_URL="postgresql://build:build@127.0.0.1:5432/build"
ARG DIRECT_URL="postgresql://build:build@127.0.0.1:5432/build"
ENV DATABASE_URL=${DATABASE_URL} \
    DIRECT_URL=${DIRECT_URL}

# ---------------------------------------------------------------------------
# Builder: full dependency tree + Next.js production build + source archive.
# ---------------------------------------------------------------------------
FROM base AS builder

ENV PNPM_HOME=/pnpm \
    COREPACK_HOME=/opt/corepack \
    PATH=/pnpm:$PATH

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates openssl python3 \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /opt/corepack \
 && corepack enable \
 && corepack prepare pnpm@10.30.3 --activate

WORKDIR /app

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/web/package.json apps/web/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/storage/package.json packages/storage/package.json
RUN pnpm install --frozen-lockfile

COPY . .

# Keep .next/node_modules in the source archive: Next.js 16 Turbopack writes
# external-package alias symlinks there (e.g. @prisma/client-<hash>) that
# server chunks require at runtime. Exclude only installed workspace deps.
RUN pnpm --filter @paper-viewer/db prisma:generate \
 && pnpm --filter @paper-viewer/web build \
 && tar --exclude='./node_modules' --exclude='./apps/web/node_modules' \
        --exclude='./packages/*/node_modules' \
        --exclude='./apps/web/.next/cache' \
        -cf /tmp/app-src.tar .

# ---------------------------------------------------------------------------
# Production dependencies only (no devDependencies, no test/build tooling).
# Prisma CLI and tsx are production dependencies because the Compose migrate
# and worker services execute them from the same immutable image.
# ---------------------------------------------------------------------------
FROM base AS prod-deps

ENV PNPM_HOME=/pnpm \
    COREPACK_HOME=/opt/corepack \
    PATH=/pnpm:$PATH

# Prisma detects the OpenSSL ABI at generate time. Install OpenSSL before
# `prisma generate` so the production client receives the Debian OpenSSL 3
# query engine that the runtime base actually loads (a missing OpenSSL makes
# Prisma fall back to the OpenSSL 1.1 engine and database health checks fail).
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates openssl \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /opt/corepack \
 && corepack enable \
 && corepack prepare pnpm@10.30.3 --activate

WORKDIR /app

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/web/package.json apps/web/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/storage/package.json packages/storage/package.json
RUN pnpm install --prod --frozen-lockfile

COPY packages/db/prisma packages/db/prisma
RUN pnpm --filter @paper-viewer/db prisma:generate

# ---------------------------------------------------------------------------
# Runtime: minimal base + OS security updates + Node only.
# ---------------------------------------------------------------------------
FROM public.ecr.aws/docker/library/node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS runtime

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

# Refresh Debian packages in the base layer and install only runtime needs:
# openssl/ca-certificates for Prisma engines and outbound TLS; procps for the
# Compose worker `pgrep` healthcheck.
RUN apt-get update \
 && apt-get -y -o APT::Install-Recommends=false upgrade \
 && apt-get install -y --no-install-recommends ca-certificates openssl procps \
 && rm -rf /var/lib/apt/lists/* \
 # The runtime invokes Node/Next/Prisma/tsx directly. Removing npm, corepack
 # and pnpm eliminates their bundled dependency surface (and historic Trivy
 # CRITICAL/HIGH findings) from the shipped image.
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/corepack /pnpm /opt/yarn-v1.22.22 \
 && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/pnpm \
           /usr/local/bin/yarn /usr/local/bin/yarnpkg \
 # CVE-2023-45853 is reported against Debian zlib1g as will_not_fix (the
 # MiniZip code is not built in Debian's zlib package). The Node binary and
 # Prisma query/schema engines do not link libz, and the runtime never invokes
 # dpkg/apt/util-linux/gpgv, so purge the unused library rather than
 # suppressing the critical finding.
 && dpkg --purge --force-depends zlib1g \
 && groupadd --gid 1001 nodejs \
 && useradd --uid 1001 --gid nodejs --create-home nextjs

LABEL org.opencontainers.image.title="ResearchFlow" \
      org.opencontainers.image.description="Collaborative research workstation" \
      org.opencontainers.image.source="https://github.com/mehdiFeghhi/ResearchFlow" \
      org.opencontainers.image.licenses="AGPL-3.0"

WORKDIR /app

# Production node_modules (root + every workspace link tree) and generated
# Prisma Client, then the source/build tree from the builder.
COPY --from=prod-deps /app /app
COPY --from=builder /tmp/app-src.tar /tmp/app-src.tar
RUN tar -xf /tmp/app-src.tar -C /app \
 && rm -f /tmp/app-src.tar \
 # Create the log directory in the image before the named volume is mounted.
 # Docker copies ownership from an existing image directory; without this the
 # mounted `app_logs` volume can be root-owned and the unprivileged app cannot
 # write its logs or the audit spool.
 && mkdir -p /app/logs/audit-spool \
 && chown -R nextjs:nodejs /app

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Exec Next directly rather than through pnpm: PID 1 must receive SIGTERM so
# the server can drain in-flight requests within the Compose grace period.
CMD ["node", "apps/web/node_modules/next/dist/bin/next", "start", "apps/web", "-p", "3000", "-H", "0.0.0.0"]
