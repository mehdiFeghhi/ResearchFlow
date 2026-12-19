# Hermes OCI Sandbox — Production Operations Guide (M9-B.5)

> **2026-12-19 scope note:** this guide covers the **conditional host-native OCI Agent profile (Profile B)** only. The Agent is not universally production-qualified, is disabled by default (`AGENT_ENABLED=false`), is not supported in Compose, and requires a capable tool-calling model plus provider-specific validation before real-user enablement. Public/Agent production enablement requires separate explicit authorization; see [`AI-AND-AGENT-QUALIFICATION.md`](../reports/real-world-qualification/AI-AND-AGENT-QUALIFICATION.md) and [`V0.1.0-RELEASE-DECISION.md`](../release/V0.1.0-RELEASE-DECISION.md). For the supported v0.1.0 core deployment use [`docs/deployment/PRODUCTION-DEPLOYMENT.md`](../deployment/PRODUCTION-DEPLOYMENT.md).

This guide covers the supported deployment model for the ResearchFlow Hermes
sandbox, the exact controls it enforces, and the procedures that were run and
verified for M9-B.5. All commands are English-only and were exercised on the
build host unless marked as a deployment prerequisite.

**Runtime image**

```text
researchflow/hermes-agent:1.0.0-rf.4
manifest  sha256:fe013fdb29379de463149e2bcffcf8c25d74d0c0f46167e170ac6756d6514bc0
index     sha256:bf4b8e55e0e8343af9f9d2fc5c14d457ed3d38efbff17186bc07fb5450282198
config    sha256:515237f3870a4b5312ca236220a429fd7969f340d53f075c27398216715f4813
layer     sha256:51dffee8ac9116a57268922211e4a1bd90d5ed3c12c3edd74470ff90b7209353
size      613,928,960 bytes (uncompressed deterministic layer)
archive   26bec831f585088e1fae3f22d64328f144b6465029fce134a04ad28a04595543 (deterministic OCI archive)
user      10001:10001
entrypoint /usr/local/bin/hermes-entrypoint.sh
Hermes    v1.0.0 @ 2e0157dd930767521e3f9ed1a7f61a7b59a0576d
plugin    researchflow_hermes 1.4.0 (36 tools)
Python    3.14.0

Canonical pin: services/hermes/runtime-manifest.json
Build provenance: services/hermes/runtime-image.lock.json
```

---

## 1. Supported host requirements

| Requirement | Minimum | Notes |
|---|---|---|
| Linux kernel | 6.10 for full TCP/scoping Landlock (ABI ≥ 6); 6.1 gives filesystem-only MAC | Verified here on 6.17.9 with Landlock ABI 7 |
| Unprivileged user namespaces | enabled | `sysctl kernel.unprivileged_userns_clone=1`; `max_user_namespaces > 0` |
| cgroup v2 | mounted at `/sys/fs/cgroup` | `memory` and `pids` delegated to the service slice; `cpu` strongly recommended |
| OCI runtime | `crun` ≥ 1.14 (tested 1.31) | `runc` also works; `crun` is what was validated |
| systemd | user manager for the service account | `systemd-run --user --scope` provides the memory/PID limits and deterministic stop |
| Disk | ~2 GB for image + per-user homes | layer is 614 MB uncompressed |
| Network | host can reach PostgreSQL/Qdrant/Ollama; the sandbox cannot | egress is brokered |

### 1.1 Why single-UID (no `newuidmap`)

The supported model runs **one untrusted UID per sandbox** inside a single-ID
user namespace (container `10001` → the unprivileged host account). Isolation
comes from separate user, mount, PID, IPC, UTS and network namespaces plus a
per-user home, token, port and systemd scope. Subordinate UID/GID ranges are
not required because nothing in the image chowns across multiple UIDs and the
driver passes the mapping directly to `crun`. `newuidmap`/`newgidmap` are
therefore **not** deployment prerequisites for this model.

A rootful deployment may instead run `crun` as root, but must still drop all
capabilities and `NoNewPrivs` before Hermes; the OCI spec already does.

## 2. Host preparation

```bash
# 1. Unprivileged user namespaces
sysctl kernel.unprivileged_userns_clone          # expected: 1
cat /proc/sys/user/max_user_namespaces           # expected: > 0

# 2. cgroup delegation for the service account's slice
cat /sys/fs/cgroup/user.slice/user-<UID>.slice/cgroup.controllers
# expected to include: memory pids  (cpu for weighted quotas)

# 3. OCI runtime
crun --version                                   # tested: 1.31

# 4. Landlock availability
cat /sys/kernel/security/lsm                     # expected to include: landlock
python3 - <<'PY'
import ctypes
libc = ctypes.CDLL(None, use_errno=True)
abi = libc.syscall(444, None, 0, 1)              # landlock_create_ruleset(VERSION)
print("landlock ABI", abi)
PY
```

Every sandbox control is verified again at provision time; a host that cannot
provide Landlock (or the configured CPU ceiling) causes an explicit
`UNAVAILABLE`, never a silent fallback.

## 3. Mandatory access control

### 3.1 Enforced mechanism

Landlock is applied by `landlock-confine` after `no_new_privs` and after all
capabilities are dropped. Policy:

| Access | Paths |
|---|---|
| execute + read | `/usr`, `/bin`, `/lib`, `/lib64`, `/opt` |
| read only | `/etc`, `/proc`, `/sys`, `/dev` |
| read/write | `/home/hermes`, `/tmp`, `/run/rf` |
| device R/W | `/dev/null`, `/dev/zero`, `/dev/full`, `/dev/random`, `/dev/urandom`, `/dev/tty` |
| TCP bind | 0 (ephemeral only), 3000, the sandbox API port |
| TCP connect | 3000, the sandbox API port |
| scopes | `SIGNAL`, `ABSTRACT_UNIX_SOCKET` |

### 3.2 Verification

```bash
# Inside a sandbox provisioned with RESEARCHFLOW_SECURITY_PROBE=1
cat "$AGENT_SANDBOX_ROOT/<user>/security.json" | jq '{
  landlockAbi, landlockEnforced, landlockExecDetail, landlockPortDetail,
  cpusAllowed, capEff, noNewPrivs, seccomp }'
```

Expected: `landlockAbi >= 4`, `landlockEnforced: true`,
`landlockExecDetail: "denied-by-landlock"`,
`landlockPortDetail: "denied-by-landlock"`, `cpusAllowed` within the ceiling,
`capEff: "0000000000000000"`, `noNewPrivs: "1"`, `seccomp: "2"`.

Reproducible standalone verification (real OCI, no application):

```bash
python3 services/hermes/verify-runtime.py \
  --crun "$(command -v crun)" \
  --rootfs /var/lib/researchflow/hermes/runtime-rootfs \
  --seccomp services/hermes/seccomp.json
```

### 3.3 AppArmor deployment option

AppArmor cannot be loaded unprivileged. Where a root-owned deployment pipeline
exists:

1. Write a profile that grants read/execute to `/usr`, `/bin`, `/lib*`, `/opt`,
   read to `/etc`, `/proc`, `/sys`, `/dev`, read/write to `/home/hermes`,
   `/tmp`, `/run/rf`, and `network inet stream` only for the helper port.
2. Load it once: `apparmor_parser -r /etc/apparmor.d/researchflow-hermes`.
3. Attach it to the container process (container runtime `--apparmor`, or
   `crun --apparmor=researchflow-hermes`, or a systemd unit with
   `AppArmorProfile=`).
4. Re-run the verification above; `cat /proc/<pid>/attr/current` must show the
   profile, not `unconfined`.

Until that is done, treat AppArmor as **not enforced** and rely on Landlock,
seccomp, namespaces and the filesystem controls.

## 4. Resource governance

| Resource | Configuration | Enforcement |
|---|---|---|
| Memory | `AGENT_OCI_MEMORY_MAX_BYTES` (default 1 GiB) | systemd scope → `memory.max` |
| PIDs | `AGENT_OCI_TASKS_MAX` (default 512) | systemd scope → `pids.max` |
| CPU ceiling | `AGENT_OCI_CPU_CORES` (default 1) | `sched_setaffinity` before Hermes; inherited |
| CPU quota | `AGENT_OCI_CPU_QUOTA_MICROS` (default 100000/100ms) | cgroup `cpu.max` **only if the cpu controller is delegated** |
| File descriptors | 4096 | OCI `RLIMIT_NOFILE` |
| Core dumps | 0 | OCI `RLIMIT_CORE` |
| Readiness timeout | `AGENT_SANDBOX_READY_TIMEOUT_MS` | driver health gate |

Verification:

```bash
PID=$(systemctl --user show -p MainPID --value rf-hermes-<sandbox>.scope)
grep -E 'Cap|NoNewPrivs|Seccomp|Cpus_allowed_list' /proc/$PID/status
CG=$(cut -d: -f3 /proc/$PID/cgroup)
cat /sys/fs/cgroup$CG/memory.max /sys/fs/cgroup$CG/pids.max
cat /sys/fs/cgroup$CG/cpu.max 2>/dev/null || echo "cpu controller not delegated"
```

If `cpu.max` does not exist, `CPUQuota` is inert. The affinity ceiling is still
enforced and verified; do not report the quota as active.

## 5. Network policy

The sandbox has a private network namespace with **no IP route**. Two
per-sandbox UNIX sockets are the only paths:

```text
app ──TCP :published──▶ api.sock ──▶ container relay ──▶ Hermes 127.0.0.1:<port>
Hermes ──127.0.0.1:3000──▶ container relay ──▶ egress.sock ──▶ host relay
```

The host relay forwards only the exact LLM Proxy and Tool Gateway path
prefixes. Non-allowlisted paths receive `403`; there is no path to the internet,
Ollama, PostgreSQL, Qdrant or other host services.

Verify from the host:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:<sandbox-port>/v1/runs/x
# 401 without a token; 404 with the correct token for an unknown run
```

In-sandbox evidence lives in `security.json` (`toolGatewayPath` 401,
`nonAllowlistedPath` 403, Ollama/Postgres `Permission denied`, internet
unreachable).

## 6. Build and verify the image

```bash
# Build (offline inputs: pinned Hermes source, locked venv, plugin).
# The tag comes from services/hermes/runtime-manifest.json; the build script
# validates plugin pyproject/plugin.yaml/schema tool counts and fails on drift.
python3 services/hermes/build-oci-image.py \
  --source /var/lib/researchflow/hermes-src \
  --python /path/to/cpython-3.14.0 \
  --plugin services/hermes-plugin \
  --sandbox-dir services/hermes/sandbox \
  --seccomp services/hermes/seccomp.json \
  --out /var/lib/researchflow/hermes/image \
  --lock-out services/hermes/runtime-image.lock.json \
  --extract

# Validate the digest independently (optional container tooling)
podman load -i /var/lib/researchflow/hermes/image/researchflow-hermes-agent-1.0.0-rf.4.oci.tar
podman inspect researchflow/hermes-agent:1.0.0-rf.4 \
  --format '{{.Digest}} {{.Config.User}} {{.Config.Entrypoint}}'

# SBOM and vulnerability scan against the extracted runtime rootfs
python3 services/hermes/generate-sbom.py \
  --dependencies docs/architecture/audits/M9-B3-DEPENDENCIES.txt \
  --meta /var/lib/researchflow/hermes/image/image-meta.json \
  --packages /var/lib/researchflow/hermes/image/runtime-rootfs/opt/researchflow/packages.json \
  --out docs/architecture/audits/M9-B5-SBOM.cdx.json

trivy rootfs \
  --db-repository public.ecr.aws/aquasecurity/trivy-db \
  --scanners vuln --format json -o scan.json \
  /var/tmp/m9b5/image/runtime-rootfs
```

A rebuild must reproduce the same manifest digest for identical inputs; the
layer tar is written with sorted entries, zeroed mtimes/ownership. This was
verified by building into two different `--out` directories and comparing the
manifest digest (`fe013fdb…` in both).

### 6.4 Native memory and skills (M9-C)

The sandbox configuration enables Hermes' native `MEMORY.md` / `USER.md` and
`SKILL.md` subsystems. They live in the per-user persistent home
(`/home/hermes`), not in the image layer, and survive container replacement.
Curated ResearchFlow skills are mounted read-only at `/opt/researchflow-skills`;
user skills are written under `/home/hermes/skills`. Both memory and skill
writes are staged by Hermes' native approval gate and applied only after the
owner approves them through the ResearchFlow API. The applier runs in a
one-shot, unprivileged container over the same rootfs and home; it has no
capabilities, no host route and a read-only root.

The home is bound to the server-resolved ResearchFlow user by
`.researchflow-home.json` (SHA-256 of the user id), mode 0700, ownership and a
no-symlink check. A missing or mismatched binding is `UNAVAILABLE`; there is no
ephemeral fallback. Full design: `M9-C-MEMORY-SKILLS.md`.

## 7. Deployment

```bash
# Required application settings (see apps/web/lib/agent/config.ts)
AGENT_ENABLED=true
AGENT_SANDBOX_DRIVER=oci
AGENT_ALLOW_INSECURE_LOCAL_SANDBOX=false
AGENT_EGRESS_ALLOWLIST=127.0.0.1,localhost
AGENT_OCI_RUNTIME=/usr/local/bin/crun
AGENT_OCI_UNSHARE=unshare
AGENT_OCI_SYSTEMD_RUN=systemd-run
AGENT_OCI_ROOTFS=/var/lib/researchflow/hermes/runtime-rootfs
AGENT_OCI_STATE_ROOT=/var/lib/researchflow/hermes/oci-state
AGENT_OCI_BUNDLE_ROOT=/var/lib/researchflow/hermes/oci-bundles
AGENT_OCI_SECCOMP=/etc/researchflow/seccomp.json
AGENT_OCI_IMAGE_DIGEST=sha256:fe013fdb29379de463149e2bcffcf8c25d74d0c0f46167e170ac6756d6514bc0
AGENT_OCI_MEMORY_MAX_BYTES=1073741824
AGENT_OCI_TASKS_MAX=512
AGENT_OCI_CPU_CORES=1
AGENT_OCI_CPU_QUOTA_MICROS=100000
AGENT_OCI_REQUIRE_LANDLOCK=true
```

Start the web app and the task worker as the service account. The worker
provisions one sandbox per user on demand; provisioning is idempotent and
fail-closed.

**M9-B.6 deployment note.** The supported production layout is the host-native
application plane (systemd units in `deploy/systemd/`) plus the data plane
(PostgreSQL, MinIO, Qdrant, embedding). The full procedure, paths, backup and
restore drill are in `docs/architecture/PRODUCTION-DEPLOYMENT.md`. A worker
restart leaves running containers alive but invalidates their in-process host
relays; the next run health-checks the endpoint, tears down the stale sandbox
and re-provisions it on the persistent roots. Run one Agent request before an
isolation check rather than trusting a `READY` row.

**Health checks**

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:<port>/healthz
systemctl --user list-units 'rf-hermes-*' --all
cat "$AGENT_SANDBOX_ROOT/<user>/runtime-verification.json" | jq '.problems'
```

`problems` must be `[]`. A non-empty list means the sandbox was torn down and
the run is `UNAVAILABLE`/`PAUSED`; inspect `container.log` and
`runtime-facts.json`.

## 8. Recovery

| Event | Behaviour |
|---|---|
| Container process killed | run becomes `PAUSED` (never SUCCEEDED) |
| Worker restart | supervisor health-checks the endpoint; a stale sandbox is re-provisioned |
| App restart | runs resume from canonical events; SSE replays from `Last-Event-ID` |
| Cancellation | `POST .../runs/<id>/cancel` → `CANCELLED`; late events cannot flip it |

Manual recovery:

```bash
systemctl --user stop rf-hermes-<sandbox>.scope
systemctl --user reset-failed rf-hermes-<sandbox>.scope
unshare -Ur crun --root "$AGENT_OCI_STATE_ROOT" delete --force rf-<sandbox>
# The next run re-provisions automatically; or restart the worker.
```

## 9. Backup and restore

- **Application data**: PostgreSQL (runs, messages, tool calls, events,
  evidence, citations) is the canonical state. Back it up normally.
- **Sandbox homes** (`$AGENT_SANDBOX_ROOT/<user>`) hold Hermes' SQLite state and
  config. They are reproducible from the workspace and may be backed up for
  continuity but are not the source of truth.
- **Qdrant** is a derived index. A lost volume degrades dense retrieval to the
  lexical channel; rebuild it from canonical chunks and the embedding service.
- **Image**: back up the OCI archive and `image-meta.json`; the digest is the
  identity. Rebuilding from the pinned inputs must reproduce it.

## 10. Upgrade procedure

1. Build the new image with the same pinned Hermes source and a new tag.
2. Run `verify-runtime.py`, the isolation suite and the browser E2E.
3. Scan the new rootfs; review any new HIGH/CRITICAL finding before rollout.
4. Update `AGENT_OCI_ROOTFS` and `AGENT_OCI_IMAGE_DIGEST`, then restart the
   worker. Existing sandboxes keep running until they are stopped or fail; the
   supervisor re-provisions with the new rootfs on the next run.
5. Drain old sandboxes: `systemctl --user stop rf-hermes-*` after the queue is
   idle.

## 11. Rollback procedure

1. Restore the previous `AGENT_OCI_ROOTFS` and `AGENT_OCI_IMAGE_DIGEST`.
2. Restart the worker.
3. Stop the new-version scopes; the next run re-provisions the previous image.
4. If the previous image is unavailable, keep the service `UNAVAILABLE` rather
   than falling back to the process driver.

No database migration is required for an image-only rollback; the M9-B.4
`OCI` enum migration is additive and forward-compatible.

## 12. Troubleshooting

| Symptom | Cause | Action |
|---|---|---|
| `UNAVAILABLE: posture is invalid` | Landlock/CPU/cgroup mismatch | read `runtime-facts.json` and `runtime-verification.json`; check `AGENT_OCI_CPU_CORES` and kernel Landlock |
| `did not become healthy` | Hermes failed to bind or start | inspect `container.log`; a bind outside the allowlist is `EACCES` |
| `cpu.max is not writable` | cpu controller not delegated | affinity is still enforced; delegate `cpu` for weighted quota |
| `Permission denied` connecting to 11434/5432 | expected Landlock denial | not a defect |
| `EADDRNOTAVAIL` / devpts errors | missing `newuidmap` with a multi-ID runtime | this model is single-UID; do not switch to multi-ID |
| Image digest mismatch on load | tampered or different build inputs | rebuild and compare `image-meta.json` |

## 13. Known limitations

- **AppArmor** is not enforceable on this host; Landlock is the enforced MAC.
- **Cgroup CPU quota** is inert without controller delegation; the affinity
  ceiling is the effective limit.
- The dense retrieval index is environment state and must be provisioned for
  full hybrid retrieval.
- 64 medium/low OS-package findings remain with no reachable exploit path in
  the sandbox; see `M9-B5-VULNERABILITY-SCAN.json`.
