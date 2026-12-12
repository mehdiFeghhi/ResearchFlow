# M9-B.4 — Production Runtime Security & Deployment Validation — Execution Log

**Date:** 2026-12-12
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m4`
**Baseline:** `main` at `5ac0bf375f059522c0ad5afa8df8f5802064563a` (M9-B.3)
**Feature branch:** `feat/m9b4-oci-security`
**Scope:** M9-B.4 only. M9-C/C2, M9-D, M10 and External Research were not started.

---

## 0. Safety baseline

| Item | Observed |
|---|---|
| Branch before work | `main` |
| HEAD before work | `5ac0bf375f059522c0ad5afa8df8f5802064563a` |
| Upstream | `origin/main`, same SHA |
| Worktree | clean |
| Unrelated worktrees | `paper-viewer` (`ff0436b`, 14 changes) and `paper-viewer-m5…m8` preserved |
| Concurrent work | none inside `paper-viewer-m4` |

No reset, clean, broad restore, unsafe stash, force push, `git add .` or
`git add -A` was used. Every file was staged explicitly.

## 1. Environment audit (Phase 0)

| Item | Value |
|---|---|
| OS / kernel | Pop!_OS 22.04 LTS, `6.17.9-76061709-generic` x86_64 |
| Container runtimes | `docker`, `podman`, `buildah`, `nerdctl`, `ctr`, `runc`, `crun` **absent from the host** |
| bubblewrap | 0.6.1 |
| `newuidmap` / `newgidmap` | **absent** (`/etc/subuid` has `mehd:100000:65536`, unusable) |
| User namespaces | `max_user_namespaces=125736`; unprivileged creation works |
| Cgroups | cgroup2fs; the user slice delegates **memory and pids**, not cpu |
| AppArmor | kernel enabled; `apparmor_parser`/`aa-exec` present; profile load denied without root |
| Disk / memory | `/` 26 GB free; 30 GB RAM |
| Python | uv-managed 3.14.0 |
| Ollama | 0.40.21, `qwen3:8b` |
| Qdrant / embedding | 1.20.3; BGE-M3 revision `5617a9f6…` |
| PostgreSQL | 16 |
| Hosted provider credential | none |
| Network | GitHub/raw/jsdelivr reachable; PyPI flaky; `ghcr.io` and the OSV GCS export blocked (403); `api.osv.dev` reachable via `curl -4` |

### 1.1 OCI runtime decision

Rootless Podman 6.2.1 (from the `mgoltzsche/podman-static` bundle) can load and
inspect the image, but **cannot run a container** on this host:

- without `newuidmap` it refuses multi-ID mapping;
- with a single-ID user namespace, `crun` cannot mount `devpts` (GID 5 is
  unmapped) or create a cgroup.

`crun` 1.31 (also from the bundle) **can** run an OCI container when driven by a
hand-authored OCI 1.0.2 spec inside `unshare -Ur`. That is the runtime used for
the functional and security validation. Podman remains the independent image
validator (`load` + `inspect`).

## 2. Phase A — final image

Built with `services/hermes/build-oci-image.py` from the verified inputs:

- Hermes v1.0.0 source at `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`
  (7,213/7,214 git blob SHAs verified; only the local `uv.lock` install metadata
  differs).
- uv-managed CPython 3.14.0 and the locked venv (77 packages; `uv sync
  --frozen`; 40 wheels fetched with `curl -4`, zip-verified, lock URLs
  redirected to identical local artifacts; versions and hashes unchanged).
- ResearchFlow plugin 1.1.0 (13 tools, 0 hooks).
- A minimal glibc/libssl closure (62 libraries), BusyBox, CA certificates, and
  the sandbox helpers.

Image:

```text
researchflow/hermes-agent:1.0.0-rf.2
manifest  sha256:a02d5463753f95e980a6a4e8402649a4cd66574f5044092e7ca841e0a57edfa8
index     sha256:6c8718c89af3c4026117ce104739f6509bc4936ce671e188517f650fe12f82da
config    sha256:e6388f89fe8b054aaf95fe7485d80016faef964def1e53d6daf35d0c488eb5d0
layer     sha256:9647a9663e0a7ac79af3d288eb3d9fdd8d331cdc194a089905eba54c34965ba8
size      419,860,480 bytes
archive   eb7aeed0c0d0db9faf00e647e52d9ace080ae55713acf0734de79b008be9be81
user      10001:10001
entrypoint /usr/local/bin/hermes-entrypoint.sh
```

Podman independently confirms the digest and labels:

```text
podman load -i researchflow-hermes-agent-1.0.0-rf.2.oci.tar
podman inspect researchflow/hermes-agent:1.0.0-rf.2
  Digest=sha256:a02d5463…
  User=10001:10001
  Hermes=2e0157dd930767521e3f9ed1a7f61a7b59a0576d
  Plugin=1.1.0  Python=3.14.0
```

The image contains no registry base layer, no host repository, no database or
provider credentials, and no development tools.

## 3. Phase B — OCI integration

New `OciSandboxDriver` (`apps/web/lib/agent/sandbox/oci-driver.ts`) implements
the existing `SandboxDriver` contract:

- `provision` writes the per-user home, config, plugin and provider, builds the
  OCI spec, starts the two per-sandbox UNIX-socket brokers, launches
  `systemd-run --user --scope … unshare -Ur crun …`, waits for health and
  records the container PID.
- `stop` stops the systemd scope, deletes the crun state and closes the brokers.
- `health` uses the existing `HermesClient`.
- Missing runtime, rootfs, seccomp, image digest or egress allowlist raises
  `UNAVAILABLE`. There is **no fallback** to the process driver.

The supervisor persists `OCI` in `AgentSandbox.driver`; a new enum value and
additive migration were added.

Runtime configuration: read-only image root, per-user writable
`/home/hermes`, private tmpfs `/tmp`, `/proc`, read-only `/dev` and `/sys`,
private user/pid/ipc/uts/mount/network namespaces, UID 10001, no capabilities
for the final process, `NoNewPrivs`, rlimits (NOFILE 4096, NPROC 512, CORE 0),
and a 1 GiB / 512-task systemd scope.

### 3.1 Network design (default deny)

The container has **no IP route**. Two per-sandbox UNIX sockets are the only
paths:

```text
app ──TCP :published──▶ api.sock ──▶ container relay ──▶ Hermes 127.0.0.1:port
Hermes ──127.0.0.1:3000──▶ container relay ──▶ egress.sock ──▶ host relay
```

The host egress relay only forwards the exact LLM Proxy and Tool Gateway path
prefixes. A non-allowlisted path receives `403`; a compromised sandbox cannot
reach the internet, a provider directly, PostgreSQL, Qdrant, Ollama or any
other host service.

## 4. Phase C — mandatory controls (measured)

| Control | Intended | Actual runtime | Result |
|---|---|---|---|
| Non-root | UID 10001 | `uid=10001 gid=10001` in the container; host UID 1000 | PASS |
| Capabilities | none | `CapInh/Prm/Eff/Bnd/Amb = 0` | PASS |
| Privilege gain | blocked | `NoNewPrivs: 1` | PASS |
| Seccomp | default-deny allowlist | `Seccomp: 2`, `Seccomp_filters: 1`; 41 rules, 56 EPERM denials | PASS |
| Root filesystem | read-only | `/` `ro`; write returns `EROFS` (30) | PASS |
| Writable state | only the user home | `/home/hermes` and `/tmp` writable; `/run/rf` sockets | PASS |
| Host secrets | none | `/etc/shadow` absent (2); no host repo (2) | PASS |
| Namespaces | user/pid/ipc/uts/mount/net | verified via the OCI spec and `/proc/<pid>` | PASS |
| Memory / PIDs | 1 GiB / 512 | `memory.max=1073741824`, `pids.max=512` | PASS |
| CPU quota | optional | cpu controller not delegated | **BLOCKED** |
| Egress | default deny | allowlisted paths `401`; `/login` `403`; Ollama/Postgres refused; internet/host gateway unreachable | PASS |
| AppArmor | enforced profile | profile load denied without root; `unconfined` | **BLOCKED** |

Denied syscalls (EPERM): `mount`, `ptrace`, `bpf`, `keyctl`, `unshare`,
`setns`, `chroot`, `pivot_root`, `process_vm_readv`, `perf_event_open`,
`init_module`, `reboot`, `open_by_handle_at`, `personality`.

## 5. Phase D — two-user isolation (15/15)

| Check | Result |
|---|---|
| A data endpoint with A token | 200 |
| A data endpoint with B / forged / no token | 401 / 401 / 401 |
| B data endpoint with A token | 401 |
| A cannot read B's Hermes run; B cannot read A's | 404 / 404 |
| A token with B session at the Tool Gateway | 404 `Session not found` |
| B cannot read/create in A workspace | 404 |
| B cannot read A conversation/run | 404 |
| B workspace corpus | 0 chunks; A has 48 |

Each sandbox has a separate home, port, token, socket directory, network
namespace and systemd scope.

## 6. Phase E — functional regression under OCI

| Scenario | Result |
|---|---|
| English research | `SUCCEEDED`, 2 `research.search_evidence` calls, 194 events, 3 canonical citations |
| Persian paper-scoped | `SUCCEEDED`, 1 tool call, 65 events, Persian answer (78 Persian chars), 1 citation from «بازیابی ترکیبی متون علمی فارسی» |
| Insufficient evidence | `SUCCEEDED`, 1 tool call, 56 events, explicit statement; one run cited the unrelated retrieved evidence (E1) while labelling it unrelated — no fabricated citation |
| Second user | `SUCCEEDED`, 140 events, one bad tool argument, 0 citations, no cross-user data |
| Browser E2E | **4/4 in 4.5 minutes** (English citations, Persian RTL + citation, insufficient, cross-user `/no-access`) |

### 6.1 Lifecycle

| Scenario | Result |
|---|---|
| SSE replay | 56 events; resume from `Last-Event-ID: 5` → 50 events, **0 duplicates**, contiguous |
| Cancellation | observed RUNNING → `POST /cancel` 200 → **CANCELLED** |
| Runtime kill | container PID SIGKILLed while RUNNING → **PAUSED** (never SUCCEEDED) |
| Recovery | next run re-provisioned a new container (pid 281295, endpoint `:39381`) → **SUCCEEDED**; history intact |

## 7. Defects found and fixed

1. **Podman cannot run rootless without `newuidmap`.** `crun` with a
   hand-authored OCI spec is used; Podman validates the image.
2. **Ambient capabilities were empty.** The OCI spec's `inheritable` set was
   empty; ambient capabilities require it. `netup` then brought loopback up and
   `capsdrop` removed every capability before Hermes.
3. **`crun exec` cannot cross the userns boundary.** Added a startup
   `sandbox-probe` that records the real posture and egress result inside the
   live sandbox.
4. **The probe raced the socket bridge.** Added a bounded connect retry.
5. **The probe's status line included the wire CR.** The committed evidence
   normalizes it; the tested image is unchanged.
6. **The DB enum lacked `OCI`.** Additive migration + apply to the eval and test
   databases.
7. **The supervisor did not persist the driver.** It now writes `OCI` on
   provision and reuses it on health checks.
8. **The console re-selected the first conversation.** The initial-load effect
   is now once per workspace and only auto-selects when nothing is active.
9. **The model sent a paper title as `paperIds`.** The pinned conversation scope
   now ignores model `paperIds`; regression test added.
10. **Browser tests raced conversation selection.** The suite creates the
    conversation and run through the authenticated API, then verifies the UI.
11. **Production Secure cookie vs. Playwright HTTP.** The full browser suite
    runs against `next dev`; the production build is validated separately and
    the English UI-send scenario passed against it.

## 8. Phase G — regression

| Suite | Result |
|---|---|
| Web | **1493 passed**, 491 skipped (179 files) |
| Core | **233 passed** |
| DB package | **110 passed**, 205 DB-gated skipped |
| Storage | **2 passed** |
| Agent DB + unit (incl. OCI driver) | **77 passed** |
| Retrieval V2 + live Qdrant | **39 / 39** |
| Plugin | 8 tests, 1 skipped |
| Runtime initializer | 2 passed |
| Browser E2E | **4 / 4** |
| Typecheck / production build / Prisma validate / migrate status / `git diff --check` | all passed |

`uv pip check` reports one upstream inconsistency: `browser-harness 0.1.13`
declares `pillow==12.3.0`, while the pinned lock installs `pillow 13.0.0`. The
browser toolset is disabled; the pinned runtime was not altered.

## 9. Blocked items

1. **AppArmor/equivalent MAC** — kernel denies profile load without root.
2. **CPU cgroup quota** — cpu controller not delegated (memory and pids are).
3. **OS-package CVE scan** — the image has no distro package database; the
   Trivy DB host (`ghcr.io`) is blocked. OSV covers the Python packages.
4. **Hosted provider** — no credential.
5. **Multi-UID user namespace** — `newuidmap`/`newgidmap` absent.
6. **`pillow`/`browser-harness` lock inconsistency** — upstream, disabled
   toolset.

## 10. Git delivery

| Item | SHA |
|---|---|
| Feature commit | `fb25565474e576d2035e57f30083c256ddc5bab0` |
| Remote feature | `fb25565474e576d2035e57f30083c256ddc5bab0` |
| Merge commit (`--no-ff`) | `6f6012246f9eec1619152b1691e6d1a36852fcfa` |
| Post-merge tree equality | `beaa951853c8871a1bd6b7527249070d918fd20a` |
| Final remote `main` | docs-only metadata commit; exact SHA in the delivery response |

Post-merge verification: web **1493 passed / 491 skipped**, core **233 passed**,
`git diff --check` clean, worktree clean.
