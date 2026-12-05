# MinIO Deployment and PDF Storage Audit

**Date:** 2026-12-03  
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`  
**Scope:** Existing MinIO/Compose configuration, S3 contract in the application, and runtime availability.  
**Mode:** Read-only inspection. No application code, Compose file, environment file, container, volume, or persistent data was modified. No commit or push was performed.

---

## 1. Executive Summary

ResearchFlow **already defines a complete MinIO deployment in both Compose files**. The production definition includes a private `minio` service, a persistent named volume, internal-only networking, a one-shot bucket initializer, and environment-driven root credentials. The application's S3 adapter can use that deployment **without code changes**.

However, two separate facts prevent a clean "configured and running" conclusion:

1. **The current `.env` is incomplete.** It contains no `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET`, or `S3_FORCE_PATH_STYLE`. The running host-side Next.js process also has none of those variables. Consequently `getS3Config()` returns `null`, and private PDF storage is disabled in the current runtime.
2. **Docker is unavailable on this host.** There is no Docker CLI, no Docker socket, no active Docker service, and no MinIO process or listener on port `9000`. Container health, volume contents, and network membership therefore cannot be verified at runtime.

The prior runtime investigation was not wrong about the host-run process: that process really had no storage backend. It simply did not inspect the Compose definitions, and a `localhost:9000` probe would be the wrong check for the production Compose stack because production MinIO intentionally publishes no host ports.

---

## 2. Verdict

| Verdict label | Applies? | Basis |
|---|---|---|
| **CONFIGURED AND RUNNING** | **No** | No MinIO container, process, or listener was observed. Docker is unavailable, so a running state cannot be claimed. |
| **CONFIGURED BUT NOT RUNNING** | **Not established** | The static Compose definition is present, but the current `.env` lacks the values required to start `docker-compose.prod.yml`. |
| **CONFIGURATION INCOMPLETE** | **Yes, for the current deployable state** | `.env` has no `MINIO_*` or `S3_*` values. Production Compose would fail its required-variable interpolation, and the app has no configured storage backend. |
| **RUNTIME VERIFICATION BLOCKED** | **Yes** | Docker CLI/socket/systemd access is unavailable; no containers or health checks could be inspected. |

**Primary verdict: `CONFIGURATION INCOMPLETE` for the current environment, with `RUNTIME VERIFICATION BLOCKED`.**

**Static Compose definition: `CONFIGURED`.** The MinIO service, volume, network topology, bucket initializer, and credential references are all present and internally consistent. Once the missing environment values are supplied and Docker is available, the definition is expected to reach `CONFIGURED AND RUNNING`, subject to a real runtime check.

---

## 3. Method and Constraints

### 3.1 Evidence inspected

- `docker-compose.prod.yml`
- `docker-compose.yml`
- `.env.example`
- `.env` key names only (values were not read or printed)
- `packages/storage/src/pdf-storage.ts`
- `packages/storage/src/object-storage.ts`
- `apps/web/lib/env.ts`
- `apps/web/lib/private-storage.ts`
- `docs/DEPLOYMENT.md`
- `README.md`
- Prior investigations in `docs/architecture/`
- Host process table, listening sockets, Docker/Podman availability, and Docker socket paths
- The environment-variable names of the running Next.js process (names only, never values)
- MinIO source for the pinned release, to confirm S3 API behavior used by the app

### 3.2 Runtime constraints

- `docker` is not installed (`docker: command not found`).
- No `/var/run/docker.sock` or `/run/docker.sock`.
- `systemctl is-active docker` reports `inactive`.
- No `podman`, `nerdctl`, `dockerd`, `containerd`, or `ctr` executable was found.
- No host `minio` or `mc` binary was found.
- No service was restarted, recreated, or otherwise touched.

### 3.3 Working-tree note

The repository has uncommitted changes in storage-related application files (including `apps/web/lib/private-storage.ts` and related tests/routes). This audit reflects the working tree as inspected, not only `HEAD`. Those changes were pre-existing and were not made by this audit.

---

## 4. Static Compose Configuration

### 4.1 Files present

Only two Compose files exist:

- `docker-compose.yml` — local development stack.
- `docker-compose.prod.yml` — production self-hosting stack.

There are no override files such as `docker-compose.override.yml`. There is no second production Compose file.

### 4.2 Production stack (`docker-compose.prod.yml`)

Top-level project name: `researchflow`.

| Item | Configuration |
|---|---|
| MinIO service name | `minio` |
| Image | `minio/minio:RELEASE.2025-04-22T22-12-26Z` |
| Command | `server /data --console-address ":9001"` |
| S3 API port | `9000` (internal only) |
| Console port | `9001` (internal only) |
| Host-published ports | **None** for MinIO |
| Persistent volume | `minio_data:/data` |
| Root credentials | `${MINIO_ROOT_USER:?set MINIO_ROOT_USER in .env}` and `${MINIO_ROOT_PASSWORD:?set MINIO_ROOT_PASSWORD in .env}` |
| Healthcheck | `curl -f http://localhost:9000/minio/health/ready` |
| Restart policy | `unless-stopped` |
| Bucket initializer | `create-bucket` |
| Bucket initializer image | `minio/mc:RELEASE.2025-04-22T22-12-26Z` |
| Bucket initializer dependency | `minio` must be `service_healthy` |
| Bucket initializer command | `mc mb --ignore-existing local/${S3_BUCKET:-paper-pdfs}` |
| Bucket initializer alias | `MC_HOST_local` built from `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`, and `minio:9000` |
| Bucket initializer restart | `"no"` (one-shot) |
| App service | `app`, image `researchflow-app:local`, loopback port `127.0.0.1:3000:3000` |
| Worker service | `worker`, no published ports |
| App/worker S3 endpoint override | `S3_ENDPOINT: http://minio:9000` |
| Named volumes | `postgres_data`, `minio_data` |
| Explicit networks | None declared; all services join the Compose default network |

Relevant source locations:

- `docker-compose.prod.yml:33-59` — `minio` and `create-bucket`.
- `docker-compose.prod.yml:86-107` — `app`, including `S3_ENDPOINT` override.
- `docker-compose.prod.yml:112-135` — `worker`, including `S3_ENDPOINT` override.
- `docker-compose.prod.yml:137-139` — named volumes.

### 4.3 Local development stack (`docker-compose.yml`)

| Item | Configuration |
|---|---|
| MinIO service name | `minio` |
| Image | `minio/minio:RELEASE.2025-04-22T22-12-26Z` |
| Command | `server /data --console-address ":9001"` |
| Host-published ports | `9000:9000` and `9001:9001` |
| Persistent volume | `paper_viewer_minio:/data` |
| Root credentials | Fixed development-only values in the service definition (not reproduced here) |
| Healthcheck | `curl -f http://localhost:9000/minio/health/ready` |
| Bucket initializer | `minio-client` |
| Bucket initializer image | `minio/mc` (floating tag) |
| Bucket initializer command | `mc alias set local http://minio:9000 <dev-user> <dev-password> && mc mb --ignore-existing local/paper-pdfs` |
| Other services | `postgres`, `redis` |
| Named volumes | `paper_viewer_postgres`, `paper_viewer_redis`, `paper_viewer_minio` |
| Explicit networks | None declared; all services join the Compose default network |

Relevant source locations:

- `docker-compose.yml:32-58` — `minio` and `minio-client`.
- `docker-compose.yml:60-63` — named volumes.

The local stack has no `app` service. The application runs on the host via `pnpm dev` and therefore reaches MinIO through the published host port `localhost:9000`.

### 4.4 Network topology

Neither Compose file declares a `networks:` section. Under Docker Compose semantics, every service in a project joins the same default network. For the production file, the project name is `researchflow`, so the default network is expected to be `researchflow_default`.

Therefore, statically:

- `app` and `worker` share the default network with `minio`.
- `create-bucket` shares the default network with `minio` and can resolve the DNS name `minio`.
- The internal S3 endpoint is `http://minio:9000`.
- Production publishes no MinIO host ports, so `localhost:9000` is **not** a valid production health check from the host.

### 4.5 Static Compose parse result

A YAML parse of both files confirmed:

```text
docker-compose.yml
  services: postgres, redis, minio, minio-client
  volumes: paper_viewer_postgres, paper_viewer_redis, paper_viewer_minio
  networks: none declared -> default
  minio: ports 9000:9000, 9001:9001

docker-compose.prod.yml
  name: researchflow
  services: postgres, minio, create-bucket, migrate, app, worker
  volumes: postgres_data, minio_data
  networks: none declared -> default
  minio: no published ports
  create-bucket: no published ports
  app: 127.0.0.1:3000:3000
  worker: no published ports
```

---

## 5. Findings by Task

### 5.1 Exact MinIO service name

**`minio`** in both Compose files.

### 5.2 Internal endpoint and port

**`http://minio:9000`** is the internal S3 API endpoint.

- Port `9000` is the MinIO S3 API.
- Port `9001` is the MinIO console, also internal-only in production.
- The production Compose file injects `S3_ENDPOINT=http://minio:9000` into both `app` and `worker`.
- The `create-bucket` service reaches MinIO at `minio:9000` through `MC_HOST_local`.

### 5.3 Bucket name and initialization mechanism

- Default bucket: **`paper-pdfs`**.
- Production: one-shot service **`create-bucket`** runs after `minio` is healthy and executes `mc mb --ignore-existing local/${S3_BUCKET:-paper-pdfs}`.
- Local development: one-shot service **`minio-client`** sets an `mc` alias and runs `mc mb --ignore-existing local/paper-pdfs`.
- No separate bucket-policy command is present. `mc mb` creates a private bucket by default.
- The bucket name is overridable with `S3_BUCKET`; if unset, both the initializer and the app schema default to `paper-pdfs`.

### 5.4 Environment variable references and example configuration

`.env.example` documents:

- `MINIO_ROOT_USER` and `MINIO_ROOT_PASSWORD` under “Self-hosted containers”.
- A comment requiring `MINIO_ROOT_USER` to match `S3_ACCESS_KEY_ID` and `MINIO_ROOT_PASSWORD` to match `S3_SECRET_ACCESS_KEY`.
- `S3_ENDPOINT="http://localhost:9000"` as the development default.
- `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET`, and `S3_FORCE_PATH_STYLE`.

Relevant source locations:

- `.env.example:42-51` — self-hosted container credentials.
- `.env.example:53-59` — S3/PDF storage variables.
- `.env.example:49-51` — explicit requirement that MinIO root credentials match the S3 credentials.

The actual `.env` currently contains only seven keys. None begin with `MINIO_`, `S3_`, or `BLOB_`. Values were not read.

This means:

- `docker-compose.prod.yml` cannot start the `minio` service because `MINIO_ROOT_USER` and `MINIO_ROOT_PASSWORD` use required-variable interpolation (`:?`).
- Even if MinIO were started separately, `app`/`worker` would receive no `S3_ACCESS_KEY_ID` or `S3_SECRET_ACCESS_KEY` from `env_file`, so `getS3Config()` would return `null`.

### 5.5 Application and MinIO network sharing

**Yes, statically they share the appropriate network.**

Because neither file declares explicit networks, Compose attaches all services to the same project-default network. The app reaches MinIO by service DNS name `minio`, not by loopback. The `create-bucket` service also joins that network and initializes the bucket before the app starts.

Production dependency chain:

```text
postgres healthy
  -> minio healthy
    -> create-bucket completes successfully
      -> app starts
```

`worker` waits for `postgres` and `migrate`, but not for `create-bucket` (see §9.4).

### 5.6 Exact S3_* contract required by the storage code

`packages/storage/src/pdf-storage.ts` does not read environment variables directly. It consumes an `ObjectStorageConfig` object:

```ts
type ObjectStorageConfig = {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  forcePathStyle: boolean;
};
```

The environment-to-config mapping is in `apps/web/lib/env.ts:67-80`:

| Environment variable | Config field | Required? | Default / behavior |
|---|---|---|---|
| `S3_ENDPOINT` | `endpoint` | **Yes** for S3 | Must be a valid URL. No default. |
| `S3_REGION` | `region` | No | Default `us-east-1`. |
| `S3_ACCESS_KEY_ID` | `accessKeyId` | **Yes** for S3 | No default. |
| `S3_SECRET_ACCESS_KEY` | `secretAccessKey` | **Yes** for S3 | No default. |
| `S3_BUCKET` | `bucket` | No | Default `paper-pdfs`. |
| `S3_FORCE_PATH_STYLE` | `forcePathStyle` | No | Default `true`; compared as the string `"true"`. |

`getS3Config()` returns `null` unless **all three** of `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, and `S3_SECRET_ACCESS_KEY` are non-empty. Consequently, setting only `MINIO_ROOT_*` is insufficient for the application; the `S3_*` aliases must also be present.

The S3 client is constructed with:

- custom endpoint,
- explicit credentials,
- `forcePathStyle` from configuration.

Relevant source locations:

- `packages/storage/src/object-storage.ts:1-9` — config type.
- `packages/storage/src/pdf-storage.ts:22-32` — S3 client construction.
- `apps/web/lib/env.ts:13-22` — env schema.
- `apps/web/lib/env.ts:67-80` — `getS3Config()`.

### 5.7 Can the existing MinIO configuration satisfy the code without changes?

**Yes, functionally, once the missing environment values are supplied.** No application code or Compose change is required.

The application uses these S3 operations:

- `PutObject`
- `GetObject`
- `HeadObject`
- `DeleteObject`
- `ListObjectsV2`
- `GetObjectAcl`

All are supported by MinIO. Two details matter:

1. **Path-style addressing is required.** `S3_FORCE_PATH_STYLE=true` is the documented default and matches MinIO.
2. **`GetObjectAcl` is a dummy endpoint in MinIO.** In the pinned release, MinIO implements `GetObjectACLHandler` as a compatibility stub. It validates that the object exists, requires the caller to have the bucket-policy action, and returns a single `FULL_CONTROL` grant with a `CanonicalUser` grantee and no `AllUsers`/`AuthenticatedUsers` URI. The app's privacy check only treats `AllUsers` or `AuthenticatedUsers` grants as public, so the dummy response passes the check. This is why uploads can succeed without application changes.

   Security caveat: because MinIO's ACL endpoint is a stub, it **cannot detect a public MinIO bucket policy**. Privacy on MinIO therefore depends on the bucket remaining private (the default) and on operators not running `mc anonymous set ...`. See §9.3.

   Permission caveat: the app authenticates with the MinIO root credentials in the current design. A restricted service account would need the bucket-policy permission used by the ACL stub in addition to object read/write permissions. Root credentials satisfy this.

### 5.8 Local development vs production

MinIO is configured for **both**, with different exposure:

| Aspect | Local development (`docker-compose.yml`) | Production (`docker-compose.prod.yml`) |
|---|---|---|
| MinIO service | `minio` | `minio` |
| Host ports | `9000`, `9001` published | **None** |
| Credentials | Fixed development values in Compose | Required from `.env` |
| Bucket initializer | `minio-client` | `create-bucket` |
| Bucket name | `paper-pdfs` hard-coded | `${S3_BUCKET:-paper-pdfs}` |
| App location | Host process (`pnpm dev`) | `app` container |
| App endpoint | `http://localhost:9000` | `http://minio:9000` (Compose override) |
| Persistent volume | `paper_viewer_minio` | `minio_data` |

The local Compose stack and the production Compose stack are mutually distinct deployments. Neither was running during this audit.

### 5.9 Why the previous runtime investigation did not detect MinIO

The prior investigations correctly observed that the **host-run** deployment had no private storage backend:

- `.env` declared no `S3_*` or `BLOB_READ_WRITE_TOKEN`.
- The running Next.js process had none of those variables.
- `getS3Config()` therefore returned `null`.
- No MinIO process was listening on port `9000`.

That conclusion was accurate for the process being investigated, but it did not establish that the repository lacked MinIO configuration. The gap was methodological:

1. The investigation treated `.env` and the running host process as the source of truth.
2. It did not inspect `docker-compose.prod.yml` or `docker-compose.yml`.
3. Docker was not installed, so no Compose stack could have been running.
4. A `localhost:9000` probe is invalid for the production stack because production MinIO publishes no host ports. Even a healthy production MinIO would be invisible to that probe from the host.
5. The local development stack publishes `9000`, but it was not running; only host PostgreSQL, Redis, and Next.js were listening.

In short: **MinIO was absent at runtime, not absent from the architecture.** Static Compose configuration and runtime availability were conflated.

### 5.10 The `localhost:9000` assumption

Do **not** assume `localhost:9000` must be reachable in production.

- In production, MinIO is intentionally internal-only. The app reaches it at `http://minio:9000` over the Compose default network.
- In local development, the host-run app reaches the published port at `http://localhost:9000`.
- A failed `curl http://localhost:9000` on the production host is expected and is not evidence that MinIO is down.
- The correct production checks are container health, service DNS resolution from the app container, and bucket access through `mc` inside the Compose network.

---

## 6. Runtime Verification

### 6.1 Docker availability

| Check | Result |
|---|---|
| `docker version` | `command not found` |
| `docker compose version` | `command not found` |
| `/var/run/docker.sock` | absent |
| `/run/docker.sock` | absent |
| `systemctl is-active docker` | `inactive` |
| `podman`, `nerdctl`, `dockerd`, `containerd`, `ctr` | not found |
| `minio`, `mc` host binaries | not found |

### 6.2 Host listeners

Observed listeners relevant to the stack:

| Address | Process | Relevance |
|---|---|---|
| `0.0.0.0:3000` | `next-server` | Host-run development app |
| `127.0.0.1:5432` | `postgres` | Host PostgreSQL |
| `127.0.0.1:6379` | Redis | Host Redis |
| `:9000` | **none** | No MinIO S3 API |
| `:9001` | **none** | No MinIO console |

### 6.3 Running app environment

The environment-variable **names** of the running Next.js process were inspected. None matched `S3_*`, `MINIO_*`, or `BLOB_*`. Values were not read or printed.

This confirms the app currently has no private storage backend, consistent with `getS3Config()` returning `null`.

### 6.4 What could not be verified

Because Docker is unavailable, this audit could not verify:

- whether the MinIO image is pulled,
- whether `minio` is healthy,
- whether `create-bucket` completed,
- whether `minio_data` contains objects,
- whether `app`/`worker` are attached to the same network as `minio`,
- bucket privacy/policy state,
- end-to-end upload, read-back, and delete behavior.

These are runtime checks for a Docker-capable host. They are not conclusions of this audit.

---

## 7. Exact Deployment Configuration Needed

No application code or Compose change is required. The missing piece is environment configuration.

### 7.1 Variable mapping

| Variable | Production Compose effective value | Local host-run dev effective value | Consumer |
|---|---|---|---|
| `MINIO_ROOT_USER` | Operator-supplied URL-safe access key | Must match the fixed credentials in `docker-compose.yml` | MinIO server, `create-bucket` alias |
| `MINIO_ROOT_PASSWORD` | Operator-supplied URL-safe strong secret | Must match the fixed credentials in `docker-compose.yml` | MinIO server, `create-bucket` alias |
| `S3_ENDPOINT` | `http://minio:9000` is injected into `app`/`worker` by Compose; `.env` may keep `http://localhost:9000` for host-side tools | `http://localhost:9000` | App, worker |
| `S3_REGION` | `us-east-1` | `us-east-1` | App, worker |
| `S3_ACCESS_KEY_ID` | **Same value as `MINIO_ROOT_USER`** | Same as the development MinIO user | App, worker |
| `S3_SECRET_ACCESS_KEY` | **Same value as `MINIO_ROOT_PASSWORD`** | Same as the development MinIO password | App, worker |
| `S3_BUCKET` | `paper-pdfs` | `paper-pdfs` | `create-bucket`, app, worker |
| `S3_FORCE_PATH_STYLE` | `true` | `true` | App, worker |

### 7.2 Recommended `.env` template (placeholders only)

Use URL-safe credentials because `MC_HOST_local` interpolates them directly into a URL; reserved characters would need percent-encoding.

```dotenv
# MinIO server credentials (do not commit real values)
MINIO_ROOT_USER=<url-safe-access-key>
MINIO_ROOT_PASSWORD=<url-safe-strong-secret>

# Application S3 aliases — must match the MinIO root credentials above
S3_ACCESS_KEY_ID=<same-value-as-MINIO_ROOT_USER>
S3_SECRET_ACCESS_KEY=<same-value-as-MINIO_ROOT_PASSWORD>

# Bucket and client behavior
S3_BUCKET=paper-pdfs
S3_REGION=us-east-1
S3_FORCE_PATH_STYLE=true

# Production Compose overrides this to http://minio:9000 for app/worker.
# Keep a host-reachable value here for host-side tools and local development.
S3_ENDPOINT=http://localhost:9000
```

Notes:

- Put all values in `.env`, not only in the invoking shell. `app` and `worker` read `.env` through `env_file`; `create-bucket` uses Compose interpolation. A value supplied only in the shell can produce a bucket/credential mismatch between services.
- `S3_ENDPOINT` is overridden by Compose for `app` and `worker`. The value in `.env` is still useful for host-side scripts and for the local development workflow.
- If `S3_BUCKET` is omitted, both the initializer and the app default to `paper-pdfs`. Keep it explicit to avoid drift.
- `MINIO_ROOT_USER`/`S3_ACCESS_KEY_ID` and `MINIO_ROOT_PASSWORD`/`S3_SECRET_ACCESS_KEY` are not automatically synchronized. A mismatch produces authentication/signature errors at upload time.

### 7.3 Start command (operator action, not performed here)

```bash
docker compose -f docker-compose.prod.yml up -d --build
```

Expected startup order:

```text
postgres healthy -> minio healthy -> create-bucket exits 0 -> migrate exits 0 -> app starts
```

The `worker` starts after PostgreSQL and migrations. It does not wait for `create-bucket` (see §9.4).

### 7.4 Verification commands for a Docker-capable host

These commands do not print credentials.

```bash
# 1. Service and health state
docker compose -f docker-compose.prod.yml ps

# 2. Confirm all relevant containers share the default network
docker network inspect researchflow_default \
  --format '{{range .Containers}}{{.Name}} {{end}}'

# 3. Confirm the bucket exists (uses MC_HOST_local already configured in the service)
docker compose -f docker-compose.prod.yml run --rm \
  --entrypoint /bin/sh create-bucket -c 'mc ls local/'

# 4. Confirm the app can see all required S3 variables without printing values
docker compose -f docker-compose.prod.yml exec -T app node -e '
for (const k of ["S3_ENDPOINT","S3_REGION","S3_ACCESS_KEY_ID","S3_SECRET_ACCESS_KEY","S3_BUCKET","S3_FORCE_PATH_STYLE"]) {
  console.log(k, Boolean(process.env[k]));
}'

# 5. Confirm application health
curl -i http://127.0.0.1:3000/api/health
```

A real end-to-end check still requires uploading a PDF and verifying that a `PaperFile` row and a private object exist, then reading the PDF back through the authenticated route.

---

## 8. Why the Existing Configuration Is Sufficient, With Caveats

### 8.1 Functional compatibility

| Requirement | MinIO support | Status |
|---|---|---|
| S3 API endpoint over HTTP | Yes | Satisfied |
| Path-style addressing | Yes, with `forcePathStyle=true` | Satisfied |
| `PutObject` / `GetObject` / `HeadObject` | Yes | Satisfied |
| `DeleteObject` / `ListObjectsV2` | Yes | Satisfied |
| `GetObjectAcl` | Dummy compatibility implementation | Satisfied for the app's current check |
| Private bucket by default | Yes, `mc mb` creates a private bucket | Satisfied if no public policy is added |
| Persistent storage | Named volume `minio_data` | Satisfied |
| Internal-only networking | No published production ports | Satisfied |
| Bucket bootstrap | `create-bucket` one-shot service | Satisfied |

### 8.2 Healthcheck compatibility

The production healthcheck uses `curl` inside the MinIO container. The pinned MinIO release image includes a static `curl` binary (`Dockerfile.release` copies it into the runtime image), so this healthcheck is compatible with the pinned image.

### 8.3 Credential scope

The documented production setup uses the MinIO root credentials as the app's S3 credentials. That is sufficient for every operation the app performs, including the ACL stub. A future least-privilege service account would need object read/write/delete/list permissions **and** the bucket-policy permission used by MinIO's `GetObjectAcl` stub. That hardening is optional and outside this audit's scope.

---

## 9. Risks and Observations

### 9.1 Current `.env` is the blocking gap

The Compose files are complete. The environment file is not. Without `MINIO_ROOT_*`, the production stack fails at Compose interpolation. Without `S3_ACCESS_KEY_ID`/`S3_SECRET_ACCESS_KEY`, the app has no storage backend even if MinIO is running.

### 9.2 Credential mismatch is silent until upload

`MINIO_ROOT_USER`/`MINIO_ROOT_PASSWORD` and `S3_ACCESS_KEY_ID`/`S3_SECRET_ACCESS_KEY` are separate variables. Nothing enforces equality. A mismatch lets MinIO start and the app boot, but uploads fail with an S3 authentication error.

### 9.3 MinIO's ACL endpoint cannot detect a public bucket policy

The app's privacy verification calls `GetObjectAcl` and looks for `AllUsers` or `AuthenticatedUsers` grants. MinIO returns a static non-public `FULL_CONTROL` grant even if a bucket policy grants anonymous access. Therefore:

- The default private bucket is safe.
- The app's ACL check is not a reliable guard against an operator later making the bucket public via `mc anonymous set ...`.
- Operational policy should explicitly prohibit anonymous bucket policies on `paper-pdfs`.

This does not block functional use, but it weakens the privacy assertion on MinIO compared with AWS S3.

### 9.4 Worker does not depend on `create-bucket`

`app` depends on `create-bucket` completing successfully. `worker` does not. On a first boot, the worker could theoretically claim a task before the bucket exists and fail its first storage operation. This is a startup race, not a steady-state failure. Adding the dependency would be a Compose hardening change, not an application-code change; it was not made here.

### 9.5 One-shot bucket creation is not a continuous reconciler

`create-bucket` runs once and exits. If the bucket is deleted manually while the stack remains up, it is not recreated until the service is recreated. The named volume preserves normal data across restarts.

### 9.6 Local `mc` image is not pinned

Production pins `minio/mc:RELEASE.2025-04-22T22-12-26Z`; local development uses the floating `minio/mc` tag. This is a development-only drift risk.

### 9.7 Production MinIO console is intentionally unreachable from the host

Port `9001` is not published. That is correct for the security model. Administrative access should use `docker compose exec` or a temporary, explicit port-forward, not a permanent host port.

### 9.8 No TLS on the internal MinIO connection

The app-to-MinIO leg is plain HTTP inside the Compose network. That is acceptable for a same-host Docker network. If MinIO is moved to a different host or an untrusted network, TLS and a different endpoint would be required.

---

## 10. Conclusion and Recommended Next Steps

### 10.1 Conclusion

- ResearchFlow **already has** a MinIO service, persistent volume, internal Docker networking, a one-shot bucket initializer, root-credential configuration, and an S3-compatible private PDF storage path.
- The production service name is **`minio`**; the internal endpoint is **`http://minio:9000`**; the default bucket is **`paper-pdfs`**.
- The application expects six `S3_*` variables; the three required for S3 mode are `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, and `S3_SECRET_ACCESS_KEY`.
- The existing Compose definition can satisfy the storage code **without application code changes**, provided the `.env` values are supplied and the bucket remains private.
- The current `.env` does not supply them, and Docker is unavailable, so the deployment is **not** `CONFIGURED AND RUNNING`.

### 10.2 Operator actions

1. Add the variables in §7.2 to `.env` (do not commit them).
2. Ensure `S3_ACCESS_KEY_ID`/`S3_SECRET_ACCESS_KEY` exactly match `MINIO_ROOT_USER`/`MINIO_ROOT_PASSWORD`.
3. On a Docker-capable host, run `docker compose -f docker-compose.prod.yml up -d --build`.
4. Run the checks in §7.4.
5. Upload a known PDF and verify the `PaperFile` row, the private object, and authenticated read-back.
6. Re-upload the two orphaned manual PDFs identified in the prior RCA once storage is confirmed.
7. Do not expose MinIO ports `9000`/`9001` on the production host; keep the internal-only network model.
8. Do not add a second MinIO instance or an alternative storage backend.

### 10.3 What this audit did not do

- Did not modify `.env`, Compose files, application code, or persistent data.
- Did not install Docker, MinIO, or any storage backend.
- Did not start, restart, or recreate any service.
- Did not read or print credential values.
- Did not commit or push.

---

## Appendix A — Evidence Index

| Evidence | Location |
|---|---|
| Production MinIO and bucket initializer | `docker-compose.prod.yml:33-59` |
| Production app S3 endpoint override | `docker-compose.prod.yml:86-107` |
| Production worker S3 endpoint override | `docker-compose.prod.yml:112-135` |
| Production named volumes | `docker-compose.prod.yml:137-139` |
| Local MinIO and bucket initializer | `docker-compose.yml:32-58` |
| Local named volumes | `docker-compose.yml:60-63` |
| MinIO/S3 example variables | `.env.example:42-59` |
| Credential matching requirement | `.env.example:49-51` |
| Environment schema | `apps/web/lib/env.ts:13-22` |
| `getS3Config()` | `apps/web/lib/env.ts:67-80` |
| S3 client construction | `packages/storage/src/pdf-storage.ts:22-32` |
| S3 operations | `packages/storage/src/pdf-storage.ts:34-113` |
| Private-storage preflight | `apps/web/lib/private-storage.ts:49-54` |
| Privacy verification / ACL check | `apps/web/lib/private-storage.ts:117-139` |
| Upload + verification flow | `apps/web/lib/private-storage.ts:239-309` |
| Production self-hosting guide | `docs/DEPLOYMENT.md` § A |
| Bare-metal S3 note | `docs/DEPLOYMENT.md` § B |
| Local development instructions | `README.md` § Local development |
| Prior runtime RCA | `docs/architecture/PDF-READABILITY-ROOT-CAUSE-INVESTIGATION.md` § 9.1, § 10 |
| Prior storage implementation audit | `docs/architecture/PDF-STORAGE-RELIABILITY-IMPLEMENTATION.md` § 2, § 11 |

## Appendix B — Runtime Checks Performed

| Check | Result |
|---|---|
| Docker CLI | absent |
| Docker Compose CLI | absent |
| Docker socket | absent |
| Docker systemd service | inactive |
| Alternative container runtimes | absent |
| Host `minio`/`mc` binaries | absent |
| Host listener on `:9000` | none |
| Host listener on `:9001` | none |
| Host `:3000` | Next.js development server |
| Host `:5432` | PostgreSQL |
| Host `:6379` | Redis |
| Running Next process `S3_*`/`MINIO_*`/`BLOB_*` names | none present |

No container, volume, healthcheck, or bucket state could be inspected because no container runtime is available.
