# ResearchFlow Production Deployment Guide (M9-B.6)

> **2026-12-19 scope note — host-native/Agent topology guide.** This M9-B.6 guide documents the host-native systemd application plane and conditional OCI Agent prerequisites; its validated baseline shown below is historical (M1 candidate `f94316a`). For the current v0.1.0 supported production deployment (Compose Profile A, non-Agent default, 83 migrations, current release boundary) use [`docs/deployment/SELF-HOSTED-INSTALLATION.md`](../deployment/SELF-HOSTED-INSTALLATION.md), [`docs/deployment/PRODUCTION-DEPLOYMENT.md`](../deployment/PRODUCTION-DEPLOYMENT.md) and [`docs/deployment/PUBLIC-DEPLOYMENT-READINESS-CHECKLIST.md`](../deployment/PUBLIC-DEPLOYMENT-READINESS-CHECKLIST.md). The Agent remains **conditionally qualified, not universally production-qualified**, host-native OCI only, `AGENT_ENABLED=false` by default; see [`AI-AND-AGENT-QUALIFICATION.md`](../reports/real-world-qualification/AI-AND-AGENT-QUALIFICATION.md) and [`V0.1.0-RELEASE-DECISION.md`](../release/V0.1.0-RELEASE-DECISION.md).

This guide describes the supported production topology for ResearchFlow,
including the Research Copilot (Hermes) runtime. It is derived from the
controls and procedures actually executed for M9-B.6; every command below was
run on the validation host unless a row is explicitly marked as a deployment
prerequisite.

**Validated release**

| Item | Value |
|---|---|
| Application | `main` @ `f94316aaa232cdd917182b211509acb603f787a1` (M1 final integrated candidate; no release tag) |
| Hermes image | `researchflow/hermes-agent:1.0.0-rf.4` |
| Image digest | `sha256:fe013fdb29379de463149e2bcffcf8c25d74d0c0f46167e170ac6756d6514bc0` |
| Hermes | v1.0.0 @ `2e0157dd930767521e3f9ed1a7f61a7b59a0576d` |
| Plugin | `researchflow_hermes` 1.4.0, 36 tools |
| Embedding | `BAAI/bge-m3` @ `5617a9f61b028005a4858fdac845db406aefb181`, 1024 dims, Cosine, L2, `m5-v1` |

---

## 1. Supported topology

ResearchFlow has two planes with different runtime requirements.

| Plane | Components | Runtime |
|---|---|---|
| Data plane | PostgreSQL, MinIO/S3, Qdrant, BGE-M3 embedding service | Containers with persistent volumes (Compose) or native services |
| Application plane | Next.js app, task worker + Hermes OCI supervisor | **Host services under systemd** |

The application plane is host-native because the validated OCI driver
provisions each user's Hermes sandbox with:

```text
systemd-run --user --scope   → memory/PID limits and deterministic stop
unshare -Ur                  → single-ID user namespace
crun                         → OCI container with seccomp + Landlock
```

Running that driver inside a container would require a privileged nested
runtime and host namespace access. That is explicitly rejected. The Compose
`app` and `worker` services are therefore supported only with
`AGENT_ENABLED=false`; with the Agent enabled, use `deploy/systemd/`.

> **No insecure fallback.** When the OCI runtime, image, seccomp profile,
> Landlock domain or CPU ceiling cannot be established, provisioning fails with
> `UNAVAILABLE`. The development process driver is refused in production.

```text
                    TLS reverse proxy (80/443)
                             │
                    127.0.0.1:3000
                             │
        ┌────────────────────┴─────────────────────┐
        │  researchflow-app.service (Next.js)      │
        │  researchflow-worker.service             │
        │    └─ per-user rf-hermes-*.scope         │
        └───────┬──────────────┬──────────────┬────┘
                │              │              │
          PostgreSQL        MinIO/S3        Qdrant ── embedding
          (canonical)      (documents)     (derived)
```

---

## 2. Host prerequisites

| Requirement | Minimum / tested | Why | Check |
|---|---|---|---|
| Linux kernel | 6.10+ for TCP/scoping Landlock; tested 6.17.9 (ABI 7) | filesystem and network MAC | `python3 -c` Landlock ABI probe below |
| Unprivileged user namespaces | enabled; tested `max_user_namespaces=125736` | `unshare -Ur` per sandbox | `cat /proc/sys/user/max_user_namespaces` |
| cgroup v2 | mounted at `/sys/fs/cgroup` | memory/PID limits; CPU quota when delegated | `stat -fc %T /sys/fs/cgroup` |
| systemd | user manager available; tested 249 | `systemd-run --user --scope` | `systemctl --user is-system-running` |
| OCI runtime | `crun` ≥ 1.14; tested 1.31 | real container isolation | `crun --version` |
| Seccomp | kernel `CONFIG_SECCOMP=y` | syscall filter | `grep CONFIG_SECCOMP /boot/config-$(uname -r)` |
| Landlock | kernel `CONFIG_SECURITY_LANDLOCK=y` | enforced MAC | ABI probe |
| CPU (recommended) | ≥ 4 cores, 8 GB RAM | 1 core per sandbox + inference | `nproc; free -g` |
| Disk | ≥ 20 GB for image, model, database, backups | image layer 373 MB; BGE-M3 ~2.2 GB | `df -h` |
| Network | host reaches PostgreSQL/MinIO/Qdrant/embedding/LLM; sandboxes cannot | egress is brokered | section 5 |

Landlock ABI probe:

```bash
python3 - <<'PY'
import ctypes
libc = ctypes.CDLL(None, use_errno=True)
abi = libc.syscall(444, None, 0, 1)
print("landlock ABI", abi)
PY
# expected: 4 or higher; 7 on the validated host
```

### 2.1 Mandatory access control

Landlock is applied inside every sandbox after `no_new_privs`. AppArmor is
supported only when a **root-owned** pipeline can load a profile and attach it
to the sandbox process. On the validation host `apparmor_parser` refuses as
non-root and the systemd 249 user manager cannot attach `AppArmorProfile=`, so
AppArmor is **not enforced** there. This is a documented limitation, not a
silent downgrade: see `HERMES-OCI-OPERATIONS.md` §3.3 for the root procedure.

### 2.2 CPU quota

The effective enforced CPU ceiling is `sched_setaffinity` (`AGENT_OCI_CPU_CORES`,
default 1), applied before Hermes starts and inherited by all children.
cgroup `cpu.max` is applied and verified only when the `cpu` controller is
delegated. The validation host delegates `memory pids` only; a `CPUQuota=50%`
scope was observed to have **no `cpu.max` file**, so the quota is inert and is
never reported as active.

To enable the quota on a deployment host (root):

```bash
# Delegate the cpu controller to the service account's slice, then re-login.
sudo mkdir -p /etc/systemd/system/user@.service.d
printf '[Service]\nDelegate=cpu memory pids\n' | \
  sudo tee /etc/systemd/system/user@.service.d/delegate.conf
sudo systemctl daemon-reload
systemctl --user show-environment >/dev/null
```

Verify after provisioning: `runtime-verification.json` must report
`cpu.controllerAvailable: true` and a numeric `cpu.max`.

---

## 3. Ports, paths and volumes

| Component | Address | Persistent path (default) |
|---|---|---|
| Next.js app | `127.0.0.1:3000` | logs only |
| Worker | no listener | logs; sandbox roots |
| PostgreSQL | `127.0.0.1:5432` | database data directory |
| MinIO API | `127.0.0.1:9000` | `/var/lib/researchflow/minio/data` |
| MinIO console | `127.0.0.1:9001` | — |
| Qdrant REST/gRPC | `127.0.0.1:6333/6334` | `/var/lib/researchflow/qdrant` |
| Embedding | `127.0.0.1:8001` | model directory, read-only |
| Hermes sandboxes | loopback ephemeral ports | `/var/lib/researchflow/hermes/{rootfs,state,bundles,sandboxes}` |

`/var/lib/researchflow` must be owned by the unprivileged service account,
mode `0750`, except `config/` (`0700`) and each sandbox home (`0700`).

Directory layout:

```text
/var/lib/researchflow/
├── config/                 # production.env, minio.env, embedding.env, seccomp.json (0700)
├── hermes/
│   ├── rootfs/             # extracted verified image rootfs (read-only use)
│   ├── state/              # crun state (crun --root)
│   ├── bundles/            # per-sandbox OCI bundles
│   └── sandboxes/<user>/   # per-user Hermes home, 0700
├── minio/data/
├── qdrant/{config.yaml,storage,snapshots}/
├── logs/
├── backups/
└── run/
```

---

## 4. Installation

### 4.1 Build the application

```bash
git clone <repository> /opt/researchflow
cd /opt/researchflow
corepack enable
pnpm install --frozen-lockfile
pnpm --filter @paper-viewer/db prisma:generate
pnpm --filter @paper-viewer/web build
```

`pnpm build` while `pnpm dev` is running corrupts `.next`; stop dev first.

### 4.2 Provision configuration

```bash
sudo install -d -o researchflow -g researchflow -m 0750 /var/lib/researchflow
sudo -u researchflow install -d -m 0700 /var/lib/researchflow/config
sudo -u researchflow install -m 0600 deploy/env/production.env.example \
  /var/lib/researchflow/config/production.env
```

Set every required value. Generate secrets with `openssl rand`. **Back up
`LLM_KEY_ENCRYPTION_SECRET` out of band**; losing it makes stored provider keys
unrecoverable. Never commit the filled file.

`deploy/scripts/install-systemd.sh` (below) materializes missing `minio.env`, `embedding.env`, `external-search.env` and `qdrant/config.yaml` from committed templates without overwriting existing files; review and replace placeholders in each template before starting units.

Install the seccomp profile and the Hermes image rootfs:

```bash
install -m 0644 services/hermes/seccomp.json /etc/researchflow/seccomp.json
install -d -m 0755 /var/lib/researchflow/hermes/rootfs
tar -C /var/lib/researchflow/hermes/rootfs -xf <verified-image-rootfs.tar>
```

### 4.3 Start the data plane

If using Compose:

```bash
docker compose -f docker-compose.prod.yml up -d postgres minio qdrant
docker compose -f docker-compose.prod.yml up minio-provision
docker compose -f docker-compose.prod.yml --profile embedding up -d embedding
```

The embedding model must be present in the `embedding_model` volume (or a bind
mount) at `/models/bge-m3`. The service validates the model revision and
dimensions from `/v1/models`; a missing or mismatched model fails closed.

Native alternative (validated on the build host): run PostgreSQL, MinIO,
Qdrant and the embedding service with the same endpoints and persistent paths,
under `deploy/systemd/researchflow-{minio,qdrant,embedding}.service`.

### 4.4 Initialize the database and buckets

```bash
set -a; . /var/lib/researchflow/config/production.env; set +a
pnpm --filter @paper-viewer/db exec prisma migrate deploy --schema prisma/schema.prisma

# Create the document bucket through the storage bootstrap script (no mc dependency).
node packages/storage/scripts/create-bucket.mjs
```

Open `https://<host>/bootstrap` and create the first owner (password ≥ 12
characters). The route disables itself once an owner exists.

### 4.5 Install and start the application units

```bash
deploy/scripts/install-systemd.sh \
  --repo /opt/researchflow \
  --data-root /var/lib/researchflow \
  --crun /usr/local/bin/crun \
  --pnpm /usr/local/bin/pnpm \
  --python /opt/researchflow-embedding/bin/python \
  --minio /usr/local/bin/minio \
  --qdrant /usr/local/bin/qdrant

systemctl --user start researchflow-app.service researchflow-worker.service
systemctl --user enable researchflow-app.service researchflow-worker.service
```

The installer installs `researchflow-external-search.service` and generates its config template; add `--with-external-search` only after configuring SearXNG and replacing the external-search token placeholder. Service config templates contain placeholder secrets and must be edited (mode 0600) before starting optional units.

For a service account that is not logged in, enable lingering once as root:
`loginctl enable-linger researchflow`.

---

## 5. Agent runtime setup

Required settings (see `deploy/env/production.env.example`):

```text
AGENT_ENABLED=true
AGENT_SANDBOX_DRIVER=oci
AGENT_ALLOW_INSECURE_LOCAL_SANDBOX=false
AGENT_OCI_RUNTIME=/usr/local/bin/crun
AGENT_OCI_ROOTFS=/var/lib/researchflow/hermes/rootfs
AGENT_OCI_STATE_ROOT=/var/lib/researchflow/hermes/state
AGENT_OCI_BUNDLE_ROOT=/var/lib/researchflow/hermes/bundles
AGENT_OCI_SECCOMP=/etc/researchflow/seccomp.json
AGENT_OCI_IMAGE_DIGEST=sha256:fe013fdb29379de463149e2bcffcf8c25d74d0c0f46167e170ac6756d6514bc0
AGENT_OCI_CPU_CORES=1
AGENT_OCI_REQUIRE_LANDLOCK=true
AGENT_HERMES_PLUGIN_PATH=/opt/researchflow/services/hermes-plugin/researchflow_hermes
```

The worker provisions one sandbox per user on demand. Each sandbox has its own
user/mount/PID/IPC/UTS/network namespaces, home, token, loopback port and
systemd scope. Egress is limited to the exact LLM Proxy and Tool Gateway paths;
everything else is `403`, denied by Landlock, or has no route.

Verification:

```bash
python3 services/hermes/verify-runtime.py \
  --crun /usr/local/bin/crun \
  --rootfs /var/lib/researchflow/hermes/rootfs \
  --seccomp /etc/researchflow/seccomp.json

curl -s http://127.0.0.1:3000/api/health
python3 deploy/scripts/healthcheck.py \
  --env-file /var/lib/researchflow/config/production.env
```

Expected: Landlock ABI ≥ 4 (`7` tested), `landlockEnforced: true`, governed
≈1.0 core vs control ≥4 cores, `problems: []` in every
`runtime-verification.json`.

### 5.1 Worker restart behavior

Sandbox relays are owned by the worker process. After a worker restart the
container may still be alive while its host relay is gone; the next run
health-checks the stored endpoint, tears down the stale sandbox and
re-provisions it on the persistent roots. This was exercised in M9-B.6
(`PAUSED` → new PID/endpoint → `SUCCEEDED`). Do not treat a stale row as
healthy: run one Agent request or restart the worker before isolation checks.

### 5.2 Native personal memory and skills (M9-C)

Hermes v1.0.0 provides `MEMORY.md` / `USER.md` and the `SKILL.md` system
natively. ResearchFlow enables both in the generated sandbox config and keeps
them in the same per-user persistent home (`$AGENT_SANDBOX_ROOT/<user>`).
Nothing is mirrored into PostgreSQL.

```text
AGENT_MEMORY_ENABLED=true
AGENT_MEMORY_WRITE_APPROVAL=true
AGENT_SKILLS_ENABLED=true
AGENT_SKILLS_WRITE_APPROVAL=true
AGENT_BUNDLED_SKILLS_PATH=/opt/researchflow/deploy/hermes-skills
AGENT_HERMES_ADMIN_PATH=/opt/researchflow/deploy/hermes-admin
```

- The curated skills directory is mounted read-only at
  `/opt/researchflow-skills`; user-created skills live in the user's home.
- Native write approval stages every memory/skill write. The owner reviews and
  approves it in the Agent page; ResearchFlow applies it by running Hermes' own
  applier in a one-shot, unprivileged OCI container over the same rootfs/home.
- The model cannot approve its own writes. Credential-shaped content is refused
  and redacted.
- Existing M9-B homes have no ownership marker and memory disabled. On upgrade,
  stop each `rf-hermes-<id>.scope` and run one Agent request per user so the
  supervisor re-provisions with the M9-C config; `memories/`, `skills/` and
  `pending/` are preserved.
- `healthcheck.py` reports bound homes and pending writes. Full design and
  troubleshooting: `M9-C-MEMORY-SKILLS.md`.

---

## 6. Retrieval index

PostgreSQL is canonical. Qdrant is derived and rebuildable.

### 6.1 Initial / recovery build

```bash
pnpm --filter @paper-viewer/db exec tsx --tsconfig ../../apps/web/tsconfig.json \
  ../../apps/web/scripts/m9b6-reindex.ts \
  [--workspace <id>] [--dry-run]
```

The command reads canonical chunks, verifies that the embedding generation
identity matches the active configuration, re-embeds through the pinned
service and upserts deterministic point IDs. It refuses a model, revision,
dimension, metric or normalization mismatch.

### 6.2 Verification

```bash
pnpm --filter @paper-viewer/db exec tsx --tsconfig ../../apps/web/tsconfig.json \
  ../../apps/web/scripts/m9b6-retrieval-check.ts \
  --base http://127.0.0.1:3000 \
  --email <owner@example.test> --password <password> \
  --workspace <workspace-id> --other-workspace <other-id> \
  --out /var/lib/researchflow/logs/retrieval-check.json
```

The check requires `mode: hybrid`, a non-zero dense candidate/validated count,
full or partial dense coverage, canonical citation revalidation, disjoint
keyset pages and a denied cross-workspace request.

### 6.3 Snapshot / restore

Qdrant snapshots are taken by `deploy/scripts/backup.sh` and restored by
`deploy/scripts/restore-verify.sh`. A snapshot is a convenience; the
authoritative recovery path is `m9b6-reindex.ts` from PostgreSQL.

---

## 7. Backup and restore

### 7.1 What is backed up

| Data | Method | Encryption |
|---|---|---|
| PostgreSQL | `pg_dump --format=custom` + `pg_dumpall --globals-only` | GPG AES-256 |
| Documents | every S3 object, SHA-256 verified | GPG AES-256 |
| Qdrant | collection snapshots | GPG AES-256 |
| Hermes homes | per-user `memories/`, `skills/`, `pending/`, config and ownership marker | GPG AES-256 |
| Config / KEKs | `config/` bundle | GPG AES-256 |

The passphrase file is **not** included. Store it separately from the backup
media. The manifest contains only ciphertext hashes and non-secret counts.

### 7.2 Schedule and retention

Recommended baseline: nightly full backup, 14 daily + 8 weekly + 6 monthly
retained, plus one copy off-host. Example timer:

```text
OnCalendar=*-*-* 02:30:00
Persistent=true
```

Retention is implemented by `backup.sh --retain-days N` (and the wrapper's
default retention): after a successful backup it deletes only timestamp-named
backup directories older than N days. Use `--retain-days 0` to keep every
backup. Prune only after a verified restore, and retain at least one copy
off-host.

### 7.3 Run a backup

```bash
RESEARCHFLOW_BACKUP_PASSPHRASE_FILE=/secure/researchflow-backup.pass \
deploy/scripts/backup.sh \
  --env-file /var/lib/researchflow/config/production.env \
  --out /var/backups/researchflow
```

### 7.4 Restore drill (isolated target)

```bash
RESEARCHFLOW_BACKUP_PASSPHRASE_FILE=/secure/researchflow-backup.pass \
deploy/scripts/restore-verify.sh \
  --env-file /var/lib/researchflow/config/production.env \
  --backup /var/backups/researchflow/<timestamp> \
  --target-db researchflow_restore_verify \
  --target-bucket paper-pdfs-restore \
  --target-qdrant-url http://127.0.0.1:6340 \
  --target-qdrant-api-key "$QDRANT_RESTORE_KEY" \
  --target-hermes-root /var/lib/researchflow-restore/hermes/sandboxes \
  --recreate
```

The script refuses a target database/bucket equal to the live values from the
env file (`DATABASE_URL`/`S3_BUCKET`) and requires `--target-db` to contain an
isolation marker such as `restore`, `verify`, `test`, `drill`, `scratch` or
`tmp` unless `--allow-nonstandard-target` is passed explicitly. It also refuses
encrypted backups when no passphrase file is configured. `globals.sql` is
extracted for inspection and applied only with `--restore-globals` unless the
operator has already provisioned matching cluster roles. The script compares
canonical row counts, object hashes and every Hermes-home file hash with the
manifest and writes `restore-report.json`. Then start a second app instance
against the restored database/bucket/Qdrant and run the retrieval check. **A
backup is not accepted until this drill has passed.**

### 7.5 KEK recovery

The stored LLM/embedding keys are envelopes encrypted with
`LLM_KEY_ENCRYPTION_SECRET`. If the KEK is lost, the envelopes cannot be
recovered; re-enter provider keys through `PUT /api/settings/llm` with the new
KEK. If the old KEK still exists, rotate instead (see `DEPLOYMENT.md`). Back up
every KEK version and its version number.

---

## 8. Health and observability

| Signal | Command / file |
|---|---|
| App liveness + DB + log sink | `GET /api/health` |
| Full matrix | `python3 deploy/scripts/healthcheck.py --env-file ...` |
| Worker | `systemctl --user status researchflow-worker.service` |
| Sandbox facts | `hermes/sandboxes/<user>/runtime-facts.json` |
| Sandbox verification | `hermes/sandboxes/<user>/runtime-verification.json` (`problems` must be `[]`) |
| Sandbox lifecycle | `systemctl --user list-units 'rf-hermes-*' --all` |
| Qdrant | `GET /collections` with the API key |
| MinIO | `GET /minio/health/ready` |
| Embedding | `GET /health` (`ready: true`) |
| Durable logs | `LOG_DIR` JSONL + audit spool; worker/app stdout is appended by systemd |

Structured events include retrieval degradation codes (`dense-config-error`,
`dense-timeout`, `dense-collection-missing`), sandbox provisioning failures and
worker job start/completion. No log line contains credentials or document text.

---

## 9. Restart, upgrade, rollback

### Restart

```bash
systemctl --user restart researchflow-app researchflow-worker
# data plane, in dependency order:
systemctl --user restart researchflow-qdrant researchflow-minio
```

Restarting the worker invalidates in-process sandbox relays; the next run
re-provisions. Restarting the app does not lose runs: events are canonical in
PostgreSQL and SSE resumes from `Last-Event-ID`.

### Upgrade

1. Build the new app image/release and Hermes image with the same pinned source.
2. Run `prisma migrate deploy` (idempotent) against a copy first.
3. Run `verify-runtime.py`, `m9b6-reindex.ts --dry-run`, the retrieval check,
   the isolation suite and the browser E2E.
4. Stop the worker, update `AGENT_OCI_ROOTFS` and `AGENT_OCI_IMAGE_DIGEST`,
   start the worker. Drain old scopes after the queue is idle.
5. Keep the previous rootfs and release available for rollback.

### Rollback

1. Restore the previous `AGENT_OCI_ROOTFS` / `AGENT_OCI_IMAGE_DIGEST` and app
   release; restart the worker.
2. Stop new-version scopes; the next run re-provisions the previous image.
3. Database migrations are additive; if a rollback requires a schema reversal,
   restore the verified backup instead of editing data in place.
4. If the previous image is unavailable, leave the Agent `UNAVAILABLE`; never
   fall back to the process driver.

---

## 10. Troubleshooting

| Symptom | Likely cause | Action |
|---|---|---|
| App 503 `/api/health` | DB unreachable or invalid env | check `DATABASE_URL`, PostgreSQL health, `journalctl --user -u researchflow-app` |
| `dense-config-error` | Qdrant URL/key/private-host policy | set `QDRANT_API_KEY`, `QDRANT_ALLOW_PRIVATE_NETWORK=true`, `QDRANT_TRUSTED_HOSTS` |
| Dense coverage `none` | collection lost or not rebuilt | run `m9b6-reindex.ts`; verify collection dimensions |
| `dense-incompatible` | wrong collection/model space | do not reuse; rebuild into the fingerprint collection |
| `UNAVAILABLE: posture is invalid` | Landlock/CPU/cgroup mismatch | read `runtime-facts.json` and `runtime-verification.json`; check ABI and `AGENT_OCI_CPU_CORES` |
| Sandbox endpoint connection refused | worker restarted, stale relay | run one Agent request to re-provision, or restart the worker |
| `did not become healthy` | Hermes failed to bind | inspect `container.log`; a bind outside the allowlist is `EACCES` |
| `cpu.max is not writable` | cpu controller not delegated | affinity still enforced; delegate `cpu` for quota |
| MinIO upload 403 | bucket/credentials mismatch | re-run `node packages/storage/scripts/create-bucket.mjs` (or Compose `minio-provision`); check `S3_*` |
| Worker idle but jobs pending | worker not running or DB claim failure | `systemctl --user status researchflow-worker`; check `worker.log` |
| Backup restore count mismatch | restored over a live DB or partial dump | restore into a fresh database; re-run the drill |

---

## 11. Known limitations (M9-B.6 / M9-C)

- **AppArmor** is not enforced on the validation host; Landlock is the enforced
  MAC. A root-owned deployment can add AppArmor for finer mediation.
- **cgroup CPU quota** requires root delegation of the `cpu` controller; the
  affinity ceiling is enforced instead. The quota is never reported as active
  when inert.
- **Docker Compose was not executed on the validation host** (no container
  engine). The Compose file is provided for the data plane and non-Agent app
  plane. The host-native data plane and systemd application plane were executed
  end to end.
- **TLS/browser E2E**: production session cookies are `Secure`; a browser E2E
  against plain HTTP is rejected by design. Terminate TLS and run the browser
  suite against the HTTPS host. The M9-B.5 browser evidence remains valid for
  the same application build.
- The Compose pin `researchflow-qdrant:v1.20.3` is built from the official static musl release asset (SHA-256 verified) with a health/`readyz` gate in CI Deployment smoke; the older host-native M9 validation ran against Qdrant 1.19.2. Confirm the deployed minor version on your host.
- Residual OS-package findings are unchanged from M9-B.5: 64 medium/low, no
  reachable path in the sandbox; see `M9-B5-VULNERABILITY-SCAN.json`.
- **Native memory/skills approval** is a per-user native file queue, not a
  multi-approver workflow. Secret detection is pattern-based; the owner still
  reviews the diff. See `M9-C-MEMORY-SKILLS.md` §10.
- The local Qwen3 model is inconsistent about which native tool it chooses and
  sometimes invents dotted tool names. The tools are exposed and functional;
  model-selection quality is a separate concern.

---

## 12. Deployment checklist

Use `PRODUCTION-READINESS-CHECKLIST.md` for the actionable pre-flight, rollout
and acceptance list.
