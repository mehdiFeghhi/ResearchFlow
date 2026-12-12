# M9-B.4 — Production Runtime Security & Deployment Validation — Final Report

**Verdict:** `PASS WITH DOCUMENTED LIMITATIONS`
**Date:** 2026-12-12
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m4`
**Baseline:** `main` at `5ac0bf375f059522c0ad5afa8df8f5802064563a` (M9-B.3)
**Pinned Hermes:** v1.0.0, commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`
**Plugin:** `researchflow_hermes` 1.1.0 (13 read-only tools, 0 hooks)
**Image:** `researchflow/hermes-agent:1.0.0-rf.2`
**Image digest:** `sha256:a02d5463753f95e980a6a4e8402649a4cd66574f5044092e7ca841e0a57edfa8`

---

## 1. Executive summary

M9-B.4 built the final Hermes image, validated it independently with Podman,
and executed it under a real OCI runtime (`crun` 1.31) with the hardened seccomp
profile, non-root UID 10001, zero capabilities, `NoNewPrivs`, a read-only root
filesystem, memory/PID cgroup limits and a **default-deny network** in which the
only paths are two per-sandbox UNIX sockets.

The complete functional path was re-proven inside that runtime with the real
pinned Hermes, the ResearchFlow plugin, the LLM Proxy, the Tool Gateway, the
canonical PostgreSQL/Qdrant retrieval and local Qwen3:

```text
Browser → Agent API → PostgreSQL → worker → supervisor → systemd scope
        → user namespace → crun OCI container (seccomp, no caps, RO root)
        → UNIX-socket egress broker → LLM Proxy → Ollama qwen3:8b
        → Tool Gateway → canonical retrieval → event bridge → SSE → Browser
```

English and Persian research runs, the insufficient-evidence scenario, a second
user, 15/15 cross-user isolation checks, SSE replay, cancellation, kill/recover
and the four browser scenarios all passed.

**Not closed on this host:** AppArmor/equivalent mandatory access control
(the kernel denies unprivileged profile loading), CPU cgroup quota (not
delegated), an OS-package CVE scan (no distro DB; the Trivy DB host is blocked),
and the hosted-provider smoke test (no credential). These are isolated,
documented production gates; the functional path is genuinely demonstrated,
hence `PASS WITH DOCUMENTED LIMITATIONS`, not `PASS`.

## 2. What was implemented

| Area | Change |
|---|---|
| OCI driver | New `OciSandboxDriver` implementing the existing `SandboxDriver` contract; fail-closed, no process fallback |
| Runtime config | New `AGENT_OCI_*` settings; `AGENT_SANDBOX_DRIVER=oci`; enum value `OCI` + additive migration |
| Sandbox image | Reproducible `build-oci-image.py`, minimal rootfs, BusyBox, static `netup`/`capsdrop`/`sandbox-probe`, socket bridges, entrypoint |
| Security | `services/hermes/seccomp.json` (default-deny + 56 EPERM denials); egress broker with an exact path allowlist |
| Supervisor | Persists the configured driver on provision and health reuse |
| UI | Initial conversation load is once per workspace and never overrides an active selection |
| Retrieval tool | The server-pinned paper/project scope now also ignores model-supplied `paperIds` |
| Tests | OCI spec/egress/fail-closed unit tests; pinned-scope DB regression; deterministic browser suite |
| Evidence | SBOM, OSV scan, provenance, security evidence, execution log |

## 3. Build environment

| Item | Value |
|---|---|
| Host | Pop!_OS 22.04, kernel `6.17.9-76061709-generic`, 30 GB RAM, 26 GB free |
| Container runtimes on host | none (`docker`/`podman`/`buildah`/`runc`/`crun` absent) |
| OCI runtime used | `crun 1.31` from the verified `mgoltzsche/podman-static` v6.2.1 bundle |
| Image validation | `podman 6.2.1` `load` + `inspect` (rootless single-ID userns) |
| `newuidmap`/`newgidmap` | absent (single-ID mapping only) |
| AppArmor | enabled; unprivileged profile load denied |
| Cgroups | cgroup v2; user slice delegates memory and pids, not cpu |
| Python / uv | 3.14.0 / 0.9.4 |
| Model | Ollama 0.40.21, `qwen3:8b` |
| Registry | `ghcr.io` blocked (403); Docker Hub not used |

## 4. OCI runtime and image

- **Runtime:** `crun 1.31`, OCI runtime spec 1.0.2, launched inside
  `unshare -Ur` under `systemd-run --user --scope` for cgroup accounting and
  deterministic stop.
- **Image:** no registry base layer; assembled from the pinned source, the
  locked venv, the plugin, a 62-library glibc/libssl closure and BusyBox.
- **User:** `10001:10001`; the container UID maps to unprivileged host UID 1000.
- **Root:** read-only image layer; `/home/hermes` is the only writable state;
  `/tmp` is a private 64 MiB tmpfs.
- **Entrypoint:** `/usr/local/bin/hermes-entrypoint.sh` (loopback up, two socket
  bridges, capability drop, optional security probe, `hermes gateway`).
- **Digest:** `sha256:a02d5463753f95e980a6a4e8402649a4cd66574f5044092e7ca841e0a57edfa8`
  (Podman reports the same digest; config ID `e6388f89…`; layer
  `9647a966…`, 419,860,480 bytes; OCI archive SHA-256 `eb7aeed0…`).

## 5. SBOM and vulnerability scan

- **SBOM:** `docs/architecture/audits/M9-B4-SBOM.cdx.json`, CycloneDX 1.5,
  79 components (76 Python packages + Hermes + plugin + Python), image digest
  and layer hash in the metadata component.
- **Vulnerability scan:** `docs/architecture/audits/M9-B4-VULNERABILITY-SCAN.json`,
  a real OSV.dev `querybatch` + detail scan of all Python packages:
  **76 packages, 0 findings, clean**.
- **Limitation:** OSV covers the Python packages, not the glibc/libssl closure.
  The image has no distro package database, and the Trivy 0.77.0 binary could
  not download its DB from `ghcr.io` (HTTP 403). An OS-package CVE scan remains
  an open production gate; no clean result is claimed for it.
- **Dependency consistency:** `uv pip check` reports one upstream inconsistency:
  `browser-harness 0.1.13` declares `pillow==12.3.0` while the pinned lock
  installs `pillow 13.0.0`. The browser toolset is disabled and the pinned
  runtime was not altered.

## 6. Seccomp enforcement

The profile (`services/hermes/seccomp.json`) starts from the OCI default-deny
allowlist (`SCMP_ACT_ERRNO`, errno 38) and adds 56 explicit `EPERM` denials.

Measured inside the live sandbox and a probe container using the same profile:

| Check | Observed |
|---|---|
| Filter active | `Seccomp: 2`, `Seccomp_filters: 1` |
| `mount`, `ptrace`, `bpf`, `keyctl`, `unshare`, `setns`, `chroot`, `pivot_root` | `EPERM` |
| `process_vm_readv`, `perf_event_open`, `init_module`, `reboot`, `open_by_handle_at`, `personality` | `EPERM` |
| Normal Hermes operation (Python 3.14, asyncio, httpx, the plugin, retrieval) | passes |

A configuration file alone is not the evidence: the filter is reported by the
kernel from `/proc/self/status` inside the running container.

## 7. AppArmor / mandatory access control

**BLOCKED.** The host kernel has AppArmor enabled, but:

- `apparmor_parser -r` refuses as non-root;
- inside a user namespace the parser fails on the policy cache, and a direct
  write to `/sys/kernel/security/apparmor/.load` is denied by the kernel;
- the process therefore remains `unconfined`.

No AppArmor enforcement is claimed. This is a mandatory production gate for a
host where a profile can be loaded (root or a privileged deployment pipeline).

## 8. Egress enforcement (default deny)

The container has a private network namespace with an empty route table. Two
per-sandbox UNIX sockets are the only paths, and the host broker enforces the
exact LLM Proxy and Tool Gateway prefixes.

In-sandbox probe against the live sandbox:

| Destination | Result |
|---|---|
| `POST /api/internal/agent/llm/v1/chat/completions` | `HTTP/1.1 401 Unauthorized` (reached the proxy; no token) |
| `POST /api/internal/agent/tools/research.get_run_context` | `HTTP/1.1 401 Unauthorized` (reached the gateway) |
| `GET /login` | `HTTP/1.1 403 Forbidden` (broker denied the path) |
| `127.0.0.1:11434` (Ollama) | connection refused |
| `127.0.0.1:5432` (PostgreSQL) | connection refused |
| `1.1.1.1:443` (internet) | network unreachable |
| `10.0.2.2:3000` (host gateway) | network unreachable |
| `/` write | `EROFS` (30) |
| `/etc/shadow` | absent (2) |
| host repository | absent (2) |

The Agent continues to function because the approved proxy and gateway paths
are reachable through the broker.

## 9. Secrets

- The sandbox environment contains only the scoped sandbox token, the LLM Proxy
  and Tool Gateway URLs, and non-secret runtime settings.
- No database URL, provider key, `AUTH_SECRET`, Qdrant key or MinIO credential
  is passed to the container.
- `/etc/shadow` is absent; the image has no host repository; the home, config
  and spec are mode 0600 inside a 0700 per-user directory.
- The LLM Proxy still decrypts the workspace key server-side only.

## 10. Two-user OCI isolation (15/15)

Two independent users ran in separate OCI containers with separate homes,
ports, tokens, socket directories, network namespaces and systemd scopes.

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

## 11. Qwen3 end-to-end

| Scenario | Result |
|---|---|
| English research | `SUCCEEDED`, 2 `research.search_evidence` calls, 194 events, 3 canonical citations (`E1`,`E2`,`E4`) |
| Persian paper-scoped | `SUCCEEDED`, 1 tool call, 65 events, Persian answer (78 Persian chars), 1 canonical citation from «بازیابی ترکیبی متون علمی فارسی» |
| Insufficient evidence | `SUCCEEDED`, 1 tool call, 56 events, explicit statement; one run cited the unrelated retrieved evidence (E1) while labelling it unrelated — no fabricated citation |
| Second user | `SUCCEEDED`, 140 events, one bad tool argument, 0 citations, no cross-user data |

The model remains nondeterministic: it sometimes chooses a non-evidence tool or
a poor query. The Agent stays bounded, ledger-validated and honest.

## 12. English and Persian browser results

`apps/web/tests/agent-m9b3-runtime.spec.ts`, Chromium, real app + worker + OCI
sandboxes + Qwen3: **4/4 passed in 4.5 minutes**.

1. English: real run, citations rendered, `SUCCEEDED`, reload persistence.
2. Persian: real paper-scoped run, `<html dir="rtl">`, Persian heading and
   answer, canonical citation, reload persistence.
3. Insufficient: explicit statement, no fabricated citation.
4. Cross-user: `/no-access`.

The production build also passed the English UI-send scenario. The full browser
suite ran against `next dev` because the production session cookie is `Secure`
and Playwright's API request context will not send it over plain HTTP on
localhost; that is a harness limitation, not a product defect (production
expects HTTPS).

## 13. Persistence, streaming, cancellation, recovery

| Check | Result |
|---|---|
| Persistence | user/assistant messages, runs, tool calls, events and citations persisted |
| SSE replay | 56 events; resume from `Last-Event-ID: 5` → 50 events, **0 duplicates**, contiguous |
| Cancellation | RUNNING → `POST /cancel` 200 → **CANCELLED**; late events cannot flip the terminal state |
| Runtime kill | container PID SIGKILLed while RUNNING → **PAUSED** (never SUCCEEDED) |
| Recovery | next run re-provisioned a new container (pid 281295, endpoint `:39381`) → **SUCCEEDED**; history intact |
| Idempotency | one live run per conversation; event ingestion unique on `(runId, source, seq)` (re-run DB suites) |

## 14. Test counts

| Suite | Result |
|---|---|
| Web unit/component/route | **1493 passed**, 491 skipped (179 files) |
| Core | **233 passed** |
| DB package | **110 passed**, 205 DB-gated skipped |
| Storage | **2 passed** |
| Agent DB + unit (incl. OCI driver) | **77 passed** |
| Retrieval V2 + live Qdrant | **39 / 39** |
| Plugin | 8 tests, 1 skipped |
| Runtime initializer | 2 passed |
| Browser E2E | **4 / 4** |
| Typecheck (all packages) | passed |
| Production build | passed |
| Prisma validate / migrate status | passed / up to date |
| `git diff --check` | passed |

## 15. Real versus mocked

| Area | Real | Not real / not run |
|---|---|---|
| PostgreSQL, Qdrant, BGE-M3 | yes | — |
| Pinned Hermes source + plugin | yes (7,213 blobs verified) | — |
| OCI image + digest + Podman validation | yes | — |
| OCI execution (crun, seccomp, userns, cgroups) | yes | — |
| LLM Proxy → Ollama qwen3:8b | yes | — |
| Tool Gateway + canonical retrieval | yes | — |
| SSE, replay, cancellation, recovery | yes | — |
| Browser E2E | yes (Chromium) | — |
| AppArmor enforcement | — | **blocked** |
| CPU cgroup quota | — | **blocked** |
| OS-package CVE scan | — | **blocked** |
| Hosted provider | — | **no credential** |

## 16. Production security gate matrix

| Gate | Status | Prerequisite |
|---|---|---|
| Pinned source + image | PASS | — |
| Immutable digest + Podman validation | PASS | — |
| SBOM | PASS | — |
| Python dependency vulnerability scan | PASS (OSV, clean) | — |
| Non-root UID / zero caps / NoNewPrivs | PASS | — |
| Read-only rootfs / restricted mounts | PASS | — |
| Seccomp enforced | PASS | — |
| Default-deny egress | PASS | — |
| Two-user isolation | PASS | — |
| Memory / PID limits | PASS | — |
| AppArmor/equivalent MAC | **BLOCKED** | root or a privileged profile loader |
| CPU quota | **BLOCKED** | cpu controller delegation |
| OS-package CVE scan | **BLOCKED** | distro scanner + DB access |
| Hosted provider | **BLOCKED** | credential |
| Multi-UID user namespace | **BLOCKED** | `newuidmap`/`newgidmap` |

## 17. Production readiness assessment

The **functional** Agent is dependable inside an actually enforced OCI
container: real model, real tools, canonical persistence, citations, streaming,
replay, cancellation, recovery and two-user isolation are demonstrated. The
**production security** posture is strong but not complete: AppArmor/equivalent
MAC, CPU quota, an OS-package CVE scan and a hosted-provider run remain open.
ResearchFlow is therefore **not production-ready** and this report does not
claim otherwise.

## 18. Exact Git delivery

| Item | SHA |
|---|---|
| Feature branch | `feat/m9b4-oci-security` |
| Feature commit | `fb25565474e576d2035e57f30083c256ddc5bab0` |
| Remote feature | `fb25565474e576d2035e57f30083c256ddc5bab0` |
| Merge commit (`--no-ff`) | `6f6012246f9eec1619152b1691e6d1a36852fcfa` |
| Post-merge tree equality | `beaa951853c8871a1bd6b7527249070d918fd20a` (feature = main) |
| Final remote `main` | docs-only metadata commit containing this table; exact SHA in the delivery response |

No force push, reset, clean, broad restore, unsafe stash, `git add .` or
`git add -A` was used.

## 19. Final worktree

`paper-viewer-m4` is clean after delivery. The unrelated `paper-viewer`
worktree remains at `ff0436b` with its 14 changes; `paper-viewer-m5…m8` are
untouched.

## 20. Operational commands (tested)

```bash
# Build (offline, from the verified inputs)
python3 services/hermes/build-oci-image.py \
  --source /var/tmp/m9b3/hermes-src \
  --python /home/mehd/.local/share/uv/python/cpython-3.14.0-linux-x86_64-gnu \
  --plugin services/hermes-plugin \
  --sandbox-dir services/hermes/sandbox \
  --seccomp services/hermes/seccomp.json \
  --out /var/tmp/m9b4/image --tag 1.0.0-rf.2 --extract

# Validate the image independently
podman load -i /var/tmp/m9b4/image/researchflow-hermes-agent-1.0.0-rf.2.oci.tar
podman inspect researchflow/hermes-agent:1.0.0-rf.2 \
  --format '{{.Digest}} {{.Config.User}} {{.Config.Entrypoint}}'

# SBOM + vulnerability scan
python3 services/hermes/generate-sbom.py \
  --dependencies docs/architecture/audits/M9-B3-DEPENDENCIES.txt \
  --meta /var/tmp/m9b4/image/image-meta.json \
  --out docs/architecture/audits/M9-B4-SBOM.cdx.json
python3 services/hermes/osv-scan.py \
  --dependencies docs/architecture/audits/M9-B3-DEPENDENCIES.txt \
  --out docs/architecture/audits/M9-B4-VULNERABILITY-SCAN.json

# Run through the application (the driver provisions the container)
AGENT_SANDBOX_DRIVER=oci \
AGENT_OCI_RUNTIME=/path/to/crun \
AGENT_OCI_ROOTFS=/var/tmp/m9b4/image/runtime-rootfs \
AGENT_OCI_SECCOMP=$PWD/services/hermes/seccomp.json \
AGENT_OCI_IMAGE_DIGEST=sha256:a02d5463… \
pnpm --filter @paper-viewer/web dev
pnpm --filter @paper-viewer/db exec tsx ../../apps/web/scripts/task-worker.ts

# Inspect a live sandbox
systemctl --user list-units 'rf-hermes-*' --all
cat /proc/<container-pid>/status | grep -E 'Cap|NoNewPrivs|Seccomp'
cat /sys/fs/cgroup$(cat /proc/<container-pid>/cgroup | cut -d: -f3)/memory.max
cat /home/hermes/security.json   # when RESEARCHFLOW_SECURITY_PROBE=1

# Stop / recover
systemctl --user stop rf-hermes-<sandbox-id>.scope
# Killing the container PID makes the run PAUSED; the next run re-provisions.
```

## 21. Remaining blockers and next milestone

Do not start M9-C on this host. First:

1. Load an AppArmor (or equivalent) profile as root and re-verify the sandbox.
2. Enable the cpu controller for the user slice (or run under a delegated
   cgroup) and set `CPUQuota`.
3. Run a distro/OS-package CVE scanner (Trivy/Grype) with DB access.
4. Add a hosted-provider run through the same LLM Proxy.
5. Install `newuidmap`/`newgidmap` for multi-UID mapping.
6. Keep `M9-B2-EVALUATION.json`, the M9-B.3 scripts and this report as the
   regression baseline.

Full details: `M9-B4-EXECUTION-LOG.md`, `M9-B4-RUNTIME-PROVENANCE.json`,
`M9-B4-SECURITY-EVIDENCE.json`, `M9-B4-SBOM.cdx.json`,
`M9-B4-VULNERABILITY-SCAN.json`.
