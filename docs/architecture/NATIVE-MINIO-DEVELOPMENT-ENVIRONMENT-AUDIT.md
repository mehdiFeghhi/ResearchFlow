# Native MinIO Development Environment — Audit and Implementation Plan

**Date:** 2026-12-03  
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer`  
**Branch:** `feat/llm-api-key-encryption`  
**HEAD:** `c04eccd01e73af0bb7373f029dc62e6912795c57`  
**Status:** Audit and plan only. Nothing was installed, started, stopped, created, or configured.

**Final verdict:** **READY WITH PREREQUISITES**

The host is technically suitable for a loopback-only, systemd-managed native MinIO. The remaining prerequisites are operational/trust decisions: a trusted MinIO binary (the official community download path was unavailable at audit time), interactive sudo access for a system service, generated development credentials, bucket bootstrap, and a runtime compatibility check of the existing `GetObjectAcl` privacy probe.

---

## 1. Current Environment Findings

| Item | Finding |
|---|---|
| OS | Pop!_OS 22.04 LTS (Ubuntu/Debian `jammy`) |
| Kernel | Linux `6.17.9-76061709-generic` |
| Architecture | `x86_64` |
| CPU | Intel Core 5 210H, 12 logical CPUs |
| Memory | 30 GiB total, ~13 GiB available |
| Current user | `uid=1000(mehd)`, groups include `sudo` |
| sudo | Available, but **requires a password** (`sudo -n` failed) |
| systemd | PID 1 is `systemd`; system state is `degraded` but systemd is operational |
| User systemd | User manager is `running`; linger is **disabled** (`Linger=no`) |
| Root filesystem | `/dev/nvme0n1p6`, ext4, 79 GB total, 28 GB free (63% used) |
| `/home` | `/dev/nvme0n1p8`, ext4, 114 GB total, **8.2 GB free** (93% used) |
| Ports 9000/9001 | **Both free**; no process is listening |
| Other S3-compatible service | None found on 9000/9001 |
| Existing MinIO service | None in systemd unit files or running processes |
| Existing MinIO data directory | None under `/var/lib/minio`, `/srv/minio`, `/home/mehd/minio-data`, or `~/.local/share/minio` |
| Existing MinIO config | `/home/mehd/.minio/` exists but contains only empty `certs/` and `certs/CAs/` directories |
| Existing MinIO binary | `/home/mehd/ai/DatabaseFlow/minio` — ELF x86-64, 106 MB, statically linked |
| `mc` / `aws` CLI | Not installed |
| Available tools | `curl`, `wget`, `sha256sum`, `gpg`, `systemctl`, `journalctl`, `ufw`, `iptables`, Go 1.24 toolchain |
| Firewall | `ufw` present; status requires sudo. No firewall changes are proposed because MinIO will bind to loopback only |

### Existing binary provenance

Read-only inspection only; the binary was **not executed**.

- Path: `/home/mehd/ai/DatabaseFlow/minio`
- Type: ELF 64-bit LSB executable, x86-64, statically linked, stripped
- Size: 106 MB (`110,989,496` bytes)
- SHA-256: `7c5bd8512c6e966455b1d198209358b2d191c77a83ab377c4073281065fb855f`
- Go build metadata:
  - `path github.com/minio/minio`
  - module version `v0.0.0-20250907161309-07c3a429bfed+dirty`
  - version string embedded: `RELEASE.2025-09-07T16-13-09Z`
  - built with Go `1.24.6`
- The `+dirty` marker means it was built from a modified working tree, not necessarily a pristine official release.

It is an existing candidate, but it belongs to another project and must not be treated as a trusted managed installation without an explicit provenance decision.

### Official MinIO availability at audit time

- The canonical community binary directory `https://dl.min.io/server/minio/release/linux-amd64/` returned **HTTP 410 Gone** during this audit.
- Current MinIO documentation has moved toward **MinIO AIStor**; the community binary distribution path is no longer a safe assumption.
- The repository already pins the Docker image `minio/minio:RELEASE.2025-04-22T22-12-26Z` in `docker-compose.yml` / `docker-compose.prod.yml`.

This is a supply-chain prerequisite, not a host-capability blocker.

---

## 2. Current Next.js Execution Model

The application runs **directly on the host**, not in Docker:

- Root command: `pnpm dev`
- Root `package.json` uses `dotenv -e .env -- corepack pnpm --filter @paper-viewer/web dev`
- Active processes:
  - `pnpm dev`
  - `next dev -H 0.0.0.0`
  - `next-server (v15.5.19)`
- Working directory of the Next processes: `/home/mehd/Researcher_Lab/paper-viewer/apps/web`
- Listening address: `0.0.0.0:3000`

### Environment files

- `/home/mehd/Researcher_Lab/paper-viewer/.env` is the only active env file.
- `/home/mehd/Researcher_Lab/paper-viewer/.env.example` is the template.
- No `apps/web/.env` or `.env.local` is present.

Current `.env` keys (values not printed):

- `DATABASE_URL`
- `DIRECT_URL`
- `AUTH_SECRET`
- `INGEST_API_KEY`
- `APP_URL`
- `NEXT_PUBLIC_AUTO_GENERATE_INTRO`

The running Next process environment contains no `S3_*` variables and no `BLOB_READ_WRITE_TOKEN`. Therefore PDF persistence is currently unconfigured, matching the earlier RCA.

### Connectivity implication

Because Next.js and MinIO would both run on the host, `http://127.0.0.1:9000` is reachable without exposing MinIO to the LAN. The app currently binds port 3000 to all interfaces, but MinIO will be bound only to loopback.

---

## 3. Existing Storage Implementation Requirements

### Backend selection

`apps/web/lib/private-storage.ts` selects S3 when `getS3Config()` returns a config; otherwise it falls back to Vercel Blob if `BLOB_READ_WRITE_TOKEN` is set. If neither exists, `assertPrivateStorageConfigured()` throws `PrivateStorageNotConfiguredError`.

`getS3Config()` in `apps/web/lib/env.ts` requires:

```ts
if (!env.S3_ENDPOINT || !env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY) {
  return null;
}
```

### Exact configuration contract

| Variable | Required? | Default | Purpose |
|---|---|---|---|
| `S3_ENDPOINT` | **Yes for S3** | none | S3-compatible endpoint; proposed `http://127.0.0.1:9000` |
| `S3_ACCESS_KEY_ID` | **Yes for S3** | none | Dev MinIO access key |
| `S3_SECRET_ACCESS_KEY` | **Yes for S3** | none | Dev MinIO secret key |
| `S3_REGION` | No | `us-east-1` | Signing region; MinIO accepts `us-east-1` |
| `S3_BUCKET` | No | `paper-pdfs` | Bucket name; must remain `paper-pdfs` |
| `S3_FORCE_PATH_STYLE` | No | `true` | Required for MinIO/path-style access |
| `MAX_PDF_UPLOAD_MB` | No | `50` | Upload limit; not storage-specific |

If `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, or `S3_SECRET_ACCESS_KEY` is blank, the S3 backend is considered unconfigured even if the other two are present.

### S3 adapter

- `packages/storage/src/pdf-storage.ts`
- Uses `@aws-sdk/client-s3`
- Creates a path-style client when `S3_FORCE_PATH_STYLE=true`
- Object key: `workspaces/{workspaceId}/papers/{paperId}/files/{sha256}.pdf`
- Operations used: `PutObject`, `GetObject`, `HeadObject`, `GetObjectAcl`, `DeleteObject`, `ListObjectsV2`
- No new storage implementation is needed.

### Privacy verification caveat — important

`verifyStoredPdfPrivacy()` calls `GetObjectAcl` and treats any thrown error as **indeterminate failure**. MinIO documents object ACLs as unsupported, but the pinned MinIO source path (`RELEASE.2025-09-07T16-13-09Z`, commit `07c3a429bfed`) implements `GetObjectACL` as a **dummy call** returning a `CanonicalUser` grant with `FULL_CONTROL` and no public URI. The application checks only for `AllUsers` / `AuthenticatedUsers` URIs, so a dummy response with no URI should pass.

There is a second constraint: MinIO's dummy `GetObjectACL` authorizes the request using the bucket-policy read action (`s3:GetBucketPolicy`). Therefore:

- Using MinIO root credentials (as the existing Docker Compose does) satisfies this.
- A restricted app user must be granted the equivalent of `s3:GetBucketPolicy` as well as object read/write/delete permissions, or the app will treat the ACL check as indeterminate and fail PDF storage.

This must be verified against the chosen binary during the authorized implementation task. It is the main runtime compatibility gate.

---

## 4. Native MinIO Feasibility

### Binary/architecture

- Host architecture `x86_64` matches `linux-amd64`.
- An existing `linux-amd64` MinIO binary is present, but its provenance is unverified (`+dirty`).
- An official community binary is not currently available at the canonical download URL (HTTP 410).
- Go 1.24 is installed, so building a pinned MinIO source commit is technically possible, but that is a separate supply-chain decision and would create a custom build.

### Data directory

Preferred: `/var/lib/minio` on `/` (28 GB free).

Why not `/home`:

- `/home` has only 8.2 GB free and is 93% used.
- A development PDF store with 50 MB uploads and snapshot copies can exhaust that quickly.
- `/var/lib/minio` is on the root ext4 filesystem with 28 GB free and is the conventional service-data location.

### Service management

- systemd is PID 1 and available.
- The current user is in `sudo`, but sudo requires a password.
- A **system-level** service is preferred over a user service because:
  - the service must start before login;
  - user linger is disabled;
  - a dedicated `minio-user` gives clear ownership of the data directory.
- A user-level `systemctl --user` service would stop at logout unless lingering is enabled (which itself requires sudo).

### Ports

- `9000` and `9001` are free.
- Bind both to `127.0.0.1` explicitly:
  - API: `127.0.0.1:9000`
  - Console: `127.0.0.1:9001`
- No firewall changes are required for loopback-only binding.
- Do not bind `0.0.0.0` for this development setup.

### Dedicated non-root operation

MinIO can run as a dedicated system user. The executable itself does not need root after the data directory and env file are prepared.

### Host reachability

Next.js runs on the same host. `http://127.0.0.1:9000` is directly reachable; no Docker network, port publishing, or service discovery is involved.

### Feasibility conclusion

Native MinIO is feasible on this host. It is not yet installed or trusted, and the ACL/dummy-response behavior must be validated at runtime.

---

## 5. Recommended Installation and Service Architecture

Target:

```
Next.js (host, 0.0.0.0:3000)
        │
        │ S3 API, path-style
        ▼
MinIO (host, 127.0.0.1:9000; console 127.0.0.1:9001)
        │
        ▼
/var/lib/minio (ext4, root filesystem)
```

### Service user

- System user/group: `minio-user`
- No login shell
- Home/data: `/var/lib/minio`
- Owns only the data directory and has read access to its environment file

### Proposed systemd unit

The following is a proposal only; it was **not created** during this audit.

```ini
[Unit]
Description=MinIO object storage (ResearchFlow development)
Documentation=https://min.io/docs/
After=network-online.target
Wants=network-online.target

[Service]
Type=notify
User=minio-user
Group=minio-user
EnvironmentFile=/etc/minio/minio.env
ExecStart=/usr/local/bin/minio server /var/lib/minio \
  --address 127.0.0.1:9000 \
  --console-address 127.0.0.1:9001
Restart=always
RestartSec=5
LimitNOFILE=65536
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ProtectHome=true
ReadWritePaths=/var/lib/minio

[Install]
WantedBy=multi-user.target
```

Notes:

- `Type=notify` is used by the official MinIO systemd examples; verify the chosen binary supports it. If not, use `Type=simple`.
- `ProtectHome=true` is appropriate because the data directory is under `/var/lib/minio`, not `/home`.
- `ProtectSystem=full` leaves `/var/lib/minio` writable via `ReadWritePaths`.
- Do not add `--certs-dir` or TLS flags for loopback development.
- The console must also remain loopback-only.

### Health endpoints

- Liveness: `http://127.0.0.1:9000/minio/health/live`
- Readiness: `http://127.0.0.1:9000/minio/health/ready`
- Expected: HTTP 200 once the bucket service is ready.

---

## 6. Proposed Environment Variable Mapping

### MinIO service environment (`/etc/minio/minio.env`, mode `0640`, owner `root:minio-user`)

```dotenv
MINIO_ROOT_USER=<dev-minio-access-key-placeholder>
MINIO_ROOT_PASSWORD=<dev-minio-secret-key-placeholder>
MINIO_BROWSER_REDIRECT_URL=http://127.0.0.1:9001
```

Generate new random development-only values. Do not reuse production credentials. Do not print them into logs, shell history, reports, or Git.

### ResearchFlow root `.env` additions (to be done only in the authorized implementation task)

```dotenv
S3_ENDPOINT="http://127.0.0.1:9000"
S3_REGION="us-east-1"
S3_ACCESS_KEY_ID="<dev-minio-access-key-placeholder>"
S3_SECRET_ACCESS_KEY="<dev-minio-secret-key-placeholder>"
S3_BUCKET="paper-pdfs"
S3_FORCE_PATH_STYLE="true"
```

Also ensure:

```dotenv
BLOB_READ_WRITE_TOKEN=""
```

so the S3 backend is selected unambiguously. `MAX_PDF_UPLOAD_MB` may remain at its default or existing value.

**Mapping:**

- `MINIO_ROOT_USER` → `S3_ACCESS_KEY_ID`
- `MINIO_ROOT_PASSWORD` → `S3_SECRET_ACCESS_KEY`
- MinIO API → `S3_ENDPOINT=http://127.0.0.1:9000`
- Bucket → `S3_BUCKET=paper-pdfs`
- Path style → `S3_FORCE_PATH_STYLE=true`
- Region → `S3_REGION=us-east-1`

The values shown are placeholders only. No credentials were generated or stored.

---

## 7. Persistent Storage and Backup Strategy

### Data layout

- Data root: `/var/lib/minio`
- Bucket: `paper-pdfs`
- Object keys remain `workspaces/{workspaceId}/papers/{paperId}/files/{sha256}.pdf`
- Ownership: `minio-user:minio-user`
- Directory mode: `0750` recommended

### Capacity

- Root filesystem free: ~28 GB
- `/home` free: ~8.2 GB
- Use `/var/lib/minio` on `/`, not `/home`.

### Backup for development

Recommended simple backup:

1. Stop MinIO during backup or accept a point-in-time inconsistency.
2. Archive `/var/lib/minio` with `tar` or `restic`/`rsync` to an external location.
3. Alternatively mirror bucket objects with the MinIO client or the existing AWS SDK.

Because this is development data, a stopped-service filesystem archive is sufficient and simpler than online snapshot orchestration. Do not store backups inside the same `/var/lib/minio` tree.

### Restore

1. Stop MinIO.
2. Restore `/var/lib/minio` with the original ownership.
3. Start MinIO.
4. Verify `/minio/health/ready` and a known object hash.

---

## 8. Security Considerations

- **Loopback only:** bind API and console to `127.0.0.1`; do not publish either publicly.
- **No TLS locally:** acceptable for loopback-only development; do not expose to LAN.
- **Credentials:** generate fresh development-only credentials; never reuse production values.
- **File permissions:** `/etc/minio/minio.env` should be root-owned and readable only by `root` and `minio-user`; `/var/lib/minio` owned by `minio-user`.
- **Root credentials:** if using MinIO root credentials as the app credentials, they have full admin power. A dedicated app user is preferable, but it must be granted `s3:GetBucketPolicy` (see §3) in addition to object read/write/delete, or the app's ACL probe will fail.
- **Bucket policy:** new MinIO buckets have no anonymous policy by default. Keep it private; never run `mc anonymous set download/public`. Verify an unauthenticated GET returns 403.
- **Console:** loopback-only; do not expose 9001 through a reverse proxy in this phase.
- **Data directory:** do not place it under a world-readable path or in the repository.
- **Backups:** protect backup archives; they contain private PDFs.
- **Supply chain:** do not execute the unverified local binary without an explicit provenance decision.

---

## 9. Production Docker Compatibility

The native development setup preserves production compatibility because it uses the same S3 contract:

| Concern | Native dev | Production Docker Compose |
|---|---|---|
| Backend | MinIO native | MinIO container |
| API | `127.0.0.1:9000` | internal `http://minio:9000` |
| Bucket | `paper-pdfs` | `paper-pdfs` |
| Region | `us-east-1` | `us-east-1` |
| Path style | `true` | `true` |
| Credentials | fresh dev values | `${MINIO_ROOT_USER}` / `${MINIO_ROOT_PASSWORD}` |
| App code | unchanged | unchanged |
| Docker Compose | only env values change | only env values change |

The production Compose file already overrides `S3_ENDPOINT` to `http://minio:9000` for app and worker services. Switching between native MinIO and Docker MinIO therefore requires environment changes only, not application code changes.

The production Compose file must **not** be modified. The existing Docker image pin is `minio/minio:RELEASE.2025-04-22T22-12-26Z`.

**Documentation inconsistency noted:** `docs/DEPLOYMENT.md` line 80 describes `S3_*` as “Local development only; production uses Vercel Blob,” while `docker-compose.prod.yml` uses MinIO and `S3_ENDPOINT` for the app. This audit does not modify that documentation; it should be reconciled separately.

---

## 10. Step-by-Step Implementation Plan (Separate Authorized Task)

1. **Approve binary provenance.**
   - Prefer a trusted official/archived MinIO release matching or near the Compose image.
   - If official download remains unavailable, explicitly approve or reject the existing `/home/mehd/ai/DatabaseFlow/minio` binary after checksum/provenance review.
   - Do not build from unpinned source unless separately approved.
2. **Acquire sudo.**
   - The current user is in `sudo`; an interactive password is required for system-level installation.
3. **Create dedicated service account.**
   - `minio-user` system user/group, no login shell.
4. **Create persistent storage.**
   - `/var/lib/minio`, owner `minio-user:minio-user`, mode `0750`.
5. **Install the binary.**
   - Place the approved binary at `/usr/local/bin/minio`, root-owned, mode `0755`.
6. **Create service environment.**
   - `/etc/minio/minio.env`, root-owned, mode `0640`, group `minio-user`.
   - Generate fresh dev-only credentials; do not reuse production values.
7. **Create systemd unit.**
   - `/etc/systemd/system/minio.service` using the proposal in §5.
8. **Enable and start MinIO** (authorized task only).
   - `systemctl daemon-reload`
   - `systemctl enable --now minio`
   - Verify service state and journal.
9. **Verify health.**
   - `curl -f http://127.0.0.1:9000/minio/health/live`
   - `curl -f http://127.0.0.1:9000/minio/health/ready`
10. **Create the bucket.**
    - Preferred: a one-off Node script using the already-installed `@aws-sdk/client-s3` `CreateBucketCommand`.
    - Alternative: install/use `mc` only if an approved binary is available.
    - Bucket name: `paper-pdfs`.
11. **Verify private access.**
    - Unauthenticated `GET`/`HEAD` against a test object must return 403.
    - Do not apply a public/anonymous bucket policy.
12. **Verify the app ACL probe.**
    - With the dev credentials, confirm `GetObjectAcl` returns a response the app accepts (MinIO's dummy ACL has no public URI).
    - If using a non-root app user, confirm it has the bucket-policy read permission needed by MinIO's dummy `GetObjectAcl`.
13. **Configure the app.**
    - Add the `S3_*` values to the root `.env`.
    - Keep `BLOB_READ_WRITE_TOKEN` empty.
    - Restart the host `pnpm dev` process so `getEnv()` is re-evaluated.
14. **Run real upload acceptance.**
    - Use the exact RCA PDFs (`FlashAttention-2`, PagedAttention) if available.
    - Verify upload returns success, a `PaperFile` exists, the object is readable, SHA-256 matches, workspace ownership is correct, and `/api/papers/:id/file` serves it.
15. **Simulate storage failure.**
    - Use invalid credentials in an isolated check; verify the upload fails without a false success.
16. **Back up and document.**
    - Back up `/var/lib/minio` and store the service/env/unit files outside the repository in a secure location.

---

## 11. Risks, Blockers, and Unresolved Questions

| Item | Status | Impact |
|---|---|---|
| Official community binary URL returns 410 | **Prerequisite / supply-chain risk** | Need a trusted binary or explicit approval of the existing local build |
| Existing binary has `+dirty` Go build metadata | **Prerequisite** | Provenance is not guaranteed; do not assume it matches an official release |
| sudo password required | **Operational prerequisite** | System-level install/service requires interactive authorization |
| MinIO `GetObjectAcl` dummy behavior | **Must verify at runtime** | Source at the matching commit returns a non-public dummy ACL; a restricted user also needs bucket-policy read permission |
| Dev credentials absent | **Prerequisite** | Must generate new random dev-only credentials |
| `/home` low free space | Resolved by design | Use `/var/lib/minio` on `/` (28 GB free) |
| systemd state `degraded` | **Unresolved but non-blocking** | systemd is running; identify the degraded unit separately if it affects boot |
| `mc` / `aws` CLI absent | Non-blocking | Bucket creation can use the existing Node AWS SDK |
| Documentation inconsistency (`S3_*` local-only vs Compose MinIO) | **Unresolved** | Documentation should be reconciled in a separate task |
| No real storage test performed | **Expected** | This audit intentionally did not install or run MinIO |
| Existing `/home/mehd/.minio` empty cert dirs | Non-blocking | Not a data directory; no service configuration found |

### Verdict rationale

The host itself is ready: correct architecture, systemd, free ports, sufficient root-filesystem space, loopback reachability, and a compatible S3 storage abstraction.

It is **READY WITH PREREQUISITES**, not unconditionally ready, because the implementation task still needs:

1. a trusted MinIO binary or an explicit decision to use the existing unverified local build;
2. sudo access for a dedicated system user, data directory, and systemd service;
3. freshly generated development credentials;
4. bucket bootstrap and a privacy check;
5. runtime verification of MinIO's dummy `GetObjectAcl` / permission behavior against the chosen binary.

No application code change is required for the native MinIO path, and the production Docker contract remains intact.

---

## Audit Integrity

### Files inspected

- `packages/storage/src/pdf-storage.ts`
- `packages/storage/src/object-storage.ts`
- `apps/web/lib/private-storage.ts`
- `apps/web/lib/env.ts`
- `apps/web/app/api/papers/route.ts`
- `apps/web/app/api/papers/[paperId]/file/route.ts`
- `docker-compose.yml`
- `docker-compose.prod.yml`
- `.env.example`
- `.env` (key names only; values not printed)
- `docs/DEPLOYMENT.md`
- Host/runtime state: OS, kernel, CPU, memory, disk, user, sudo, systemd, ports, processes, env files, existing MinIO paths/binary metadata

### Report created

- `docs/architecture/NATIVE-MINIO-DEVELOPMENT-ENVIRONMENT-AUDIT.md`

### Modifications

- No application source code was modified.
- No `.env` or environment file was modified.
- No Docker Compose file was modified.
- No database record was modified.
- No directory, user, group, permission, or firewall rule was created or changed.
- No MinIO binary was downloaded or executed.
- No service was started or stopped.
- The only deliberate filesystem change from this task is the new report above.

### Git state

- Branch: `feat/llm-api-key-encryption`
- HEAD: `c04eccd01e73af0bb7373f029dc62e6912795c57`
- No commit or push.
- The working tree already contained concurrent unrelated changes (observability work and prior PDF reliability work); those were preserved untouched.
- This task adds only the new audit report.
