# syntax=docker/dockerfile:1
#
# Production image for ResearchFlow.
# Build:  docker build -t researchflow-app:local .
# Run:    use docker-compose.prod.yml — it supplies all runtime secrets.
#
# No credentials are baked into the image: the build only needs syntactically
# valid DATABASE_URL/DIRECT_URL placeholders because Prisma validates the
# datasource env() at `prisma generate` time. Real values arrive at runtime.

# Pinned by digest (resolved from the official library manifest; the digest is
# identical on the Docker Hub and public ECR mirrors). Update deliberately.
FROM node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070

ENV PNPM_HOME=/pnpm \
    COREPACK_HOME=/opt/corepack \
    PATH=/pnpm:$PATH \
    NEXT_TELEMETRY_DISABLED=1

# openssl/ca-certificates are required by Prisma engines and outbound TLS;
# procps provides `pgrep`, which the Compose worker healthcheck uses.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates openssl procps \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /opt/corepack \
 && corepack enable \
 && corepack prepare pnpm@10.30.3 --activate \
 && chmod -R a+rX /opt/corepack \
 && groupadd --gid 1001 nodejs \
 && useradd --uid 1001 --gid nodejs --create-home nextjs

LABEL org.opencontainers.image.title="ResearchFlow" \
      org.opencontainers.image.description="Collaborative research workstation" \
      org.opencontainers.image.source="https://github.com/mehdiFeghhi/ResearchFlow" \
      org.opencontainers.image.licenses="AGPL-3.0"

WORKDIR /app

# Non-secret build-time placeholders. Overridden by the runtime environment.
ARG DATABASE_URL="postgresql://build:build@127.0.0.1:5432/build"
ARG DIRECT_URL="postgresql://build:build@127.0.0.1:5432/build"
ENV DATABASE_URL=${DATABASE_URL} \
    DIRECT_URL=${DIRECT_URL}

# Install with devDependencies: the Next build needs TypeScript and the
# workspace packages. `.env` is deliberately NOT copied (see .dockerignore).
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/web/package.json apps/web/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/storage/package.json packages/storage/package.json
RUN pnpm install --frozen-lockfile

COPY . .

# Same generation path as CI; no postinstall hook exists in this repo.
RUN pnpm --filter @paper-viewer/db prisma:generate \
 && pnpm --filter @paper-viewer/web build

# Run unprivileged. NODE_ENV is set only now so install/build see dev deps and
# Next compiles a production bundle, while the running server uses strict
# production behavior (secure session cookies, test seams disabled).
ENV NODE_ENV=production
# Create the log directory in the image before the named volume is mounted.
# Docker copies ownership from an existing image directory; without this the
# mounted `app_logs` volume can be root-owned and the unprivileged app cannot
# write its logs or the audit spool.
RUN mkdir -p /app/logs/audit-spool \
 && chown -R nextjs:nodejs /app
USER nextjs

ENV PORT=3000 HOSTNAME=0.0.0.0
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Exec Next directly rather than through pnpm: PID 1 must receive SIGTERM so
# the server can drain in-flight requests within the Compose grace period.
CMD ["node", "apps/web/node_modules/next/dist/bin/next", "start", "apps/web", "-p", "3000", "-H", "0.0.0.0"]
