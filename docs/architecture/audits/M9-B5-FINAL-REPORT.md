# M9-B.5 — Host Security, Resource Governance & Supply Chain Closure — Final Report

**Verdict:** `PASS WITH DOCUMENTED LIMITATIONS`
**Date:** 2026-12-12
**Repository:** `/home/mehd/Researcher_Lab/paper-viewer-m4`
**Baseline:** `main` at `1cb78157222e201079b6206858a45098cfc59966` (M9-B.4)
**Pinned Hermes:** v1.0.0, commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`
**Plugin:** `researchflow_hermes` 1.1.0 (13 read-only tools, 0 hooks)
**Image:** `researchflow/hermes-agent:1.0.0-rf.3`
**Image digest:** `sha256:23c30af4feb3fe75277dbf0f9ee0f2a7e7d148fbf6fea0699c1dc9b072d8f882`

---

## 1. Executive summary

M9-B.4 proved the functional Agent inside a real OCI container with seccomp,
non-root, zero capabilities, a read-only root and default-deny egress, but left
four production gates open. M9-B.5 closes or precisely scopes each one:

| Gate | M9-B.4 | M9-B.5 result |
|---|---|---|
| Mandatory access control | blocked (AppArmor unloadable) | **Landlock enforced and verified** (kernel ABI 7); AppArmor remains unavailable and is documented |
| CPU governance | blocked (no cgroup quota) | **Hard one-core ceiling enforced** by `sched_setaffinity`, verified in-sandbox and from the host; cgroup quota still blocked by controller delegation |
| OS-package vulnerability scanning | not run | **Completed** against the final image with Trivy 0.77.0 + Ubuntu DB; 2 HIGH findings fixed by shipping signed security updates |
| UID mapping requirements | unresolved | **Resolved:** single-UID user namespace needs no `newuidmap`; reasoning and isolation properties documented |
| Deployment / rollback documentation | partial | **Complete** in `HERMES-OCI-OPERATIONS.md` |

The new image was rebuilt, rescanned, and revalidated end to end: real OCI
execution, real Hermes v1.0.0, real Qwen3, real PostgreSQL/Qdrant retrieval,
canonical citations, SSE replay, cancellation, kill/recovery, two-user
isolation (15/15) and four Chromium scenarios (4/4).

The verdict is not a plain `PASS` because two controls are enforced by a
different mechanism than the ideal target: Landlock rather than AppArmor, and a
CPU affinity ceiling rather than a cgroup quota. Both are genuinely enforced
and measured; neither is claimed as more than it is.

## 2. What changed

| Area | Change |
|---|---|
| MAC | New `services/hermes/sandbox/landlock-confine.c`: least-privilege filesystem, TCP bind/connect and signal/abstract-socket scoping, CPU affinity, runtime self-attestation |
| Entrypoint | Bridges and Hermes run through `capsdrop → landlock-confine`; the local probe observes the same domain |
| CPU | `AGENT_OCI_CPU_CORES`, `AGENT_OCI_CPU_QUOTA_MICROS`, `AGENT_OCI_REQUIRE_LANDLOCK`; driver applies/verifies quota when delegated, otherwise verifies affinity |
| Fail-closed | The driver reads `runtime-facts.json` and independently validates `/proc/<pid>`; an unconfined or wrongly limited sandbox is torn down with `UNAVAILABLE` |
| Supply chain | Real `/etc/os-release` + `/var/lib/dpkg/status` provenance, signed security-update overlay, `pip` removed, Hermes metadata corrected to 1.0.0 |
| Scanning | Trivy 0.77.0 with the Ubuntu database from `public.ecr.aws`; OSV Python scan made packet-size tolerant |
| Provenance | SBOM extended to 25 OS components; security evidence, vulnerability report and provenance updated |
| Verification | New `services/hermes/verify-runtime.py` and `sandbox/cpu-bench.py` reproduce the MAC and CPU evidence |
| Reproducibility | Fixed an output-path-dependent library closure; two builds into different `--out` directories now produce the identical digest |

## 3. Host audit (observed, not assumed)

| Item | Observation |
|---|---|
| Kernel | 6.17.9; LSM stack `lockdown,capability,landlock,yama,apparmor,ima,evm` |
| AppArmor | enabled; `apparmor_parser` refuses as non-root; a user namespace cannot write `.load`; systemd 249 user manager rejects `AppArmorProfile=` |
| SELinux | absent |
| Landlock | **ABI 7**, unprivileged `restrict_self` works |
| Cgroups | cgroup v2; user slice delegates `memory` and `pids` only |
| `CPUQuota` | accepted by systemd (`CPUQuotaPerSecUSec=500ms`) but **no `cpu.max` file is created** → the quota is inert |
| `newuidmap`/`newgidmap` | absent; single-ID user namespace works |
| OCI runtime | `crun 1.31` from the verified static bundle; Podman 6.2.1 validates the image |
| Scanners | Trivy DB via `public.ecr.aws` reachable; `ghcr.io` blocked; OSV reachable per-request |

## 4. Workstream A — mandatory access control

**Enforced mechanism: Landlock LSM.** Landlock is a stackable Linux LSM that a
process can apply to itself after `no_new_privs`. It cannot be relaxed by the
confined process and is inherited across `exec`.

Policy (applied before Hermes executes):

| Scope | Rule |
|---|---|
| Execute + read | `/usr`, `/bin`, `/lib`, `/lib64`, `/opt` |
| Read only | `/etc`, `/proc`, `/sys`, `/dev` |
| Read/write | `/home/hermes`, `/tmp`, `/run/rf` |
| Device R/W | `/dev/null`, `/dev/zero`, `/dev/full`, `/dev/random`, `/dev/urandom`, `/dev/tty` |
| TCP bind | port 0 (kernel-assigned ephemeral only), 3000, the sandbox API port |
| TCP connect | 3000, the sandbox API port |
| Scopes | `SIGNAL`, `ABSTRACT_UNIX_SOCKET` (ABI ≥ 6) |

Measured in the live sandbox (same image, same profile):

| Probe | Result |
|---|---|
| Kernel ABI reported by the sandbox | **7** |
| `landlockEnforced` | **true** |
| Execute a copy of a trusted binary placed in the writable home | **EACCES (13)** — filesystem/execute mediation |
| TCP connect to 11434 (Ollama) | **EACCES (13)** from the LSM, not `ECONNREFUSED` |
| TCP connect to 5432 / 443 | **EACCES (13)** |
| Approved port 3000 | reachable (bridge), not blocked by Landlock |
| Normal Hermes operation | healthy, tool calls and streaming work |

**Why not AppArmor:** the kernel denies an unprivileged profile load, the user
manager cannot attach a profile, and no root is available. An unconfined
process is not treated as protected. AppArmor-grade mediation (mount, capability
and finer path rules) remains a deployment gate for a host where a profile can
be loaded; the operations guide gives the procedure.

**Driver enforcement:** `landlock-confine` writes `/home/hermes/runtime-facts.json`
inside the confined domain. The driver validates it (UID, ABI ≥ 4, enforced
flag, memory/pids limits, affinity, API port, seccomp mode) and independently
checks `/proc/<pid>` (all capability sets zero, `NoNewPrivs=1`, `Seccomp=2`,
host CPU mask). Any mismatch tears the sandbox down with `UNAVAILABLE`.

## 5. Workstream B — CPU governance

Two mechanisms were evaluated; both are implemented, one is effective here.

| Mechanism | Status on this host |
|---|---|
| cgroup v2 `cpu.max` quota | **Not enforceable**: the cpu controller is not delegated. `CPUQuota=` is accepted by systemd but produces no `cpu.max`, so it is treated as inert, never as proof. |
| `sched_setaffinity` core ceiling | **Enforced**: `AGENT_OCI_CPU_CORES` (default 1) is applied before Hermes starts and inherited by all children |

Reproducible benchmark (`services/hermes/verify-runtime.py`, 8 CPU-bound
children, 5 s, real OCI container with seccomp + Landlock):

| Run | `cpusAllowed` | CPU-seconds | Cores used |
|---|---|---|---|
| Governed (`RESEARCHFLOW_CPU_CORES=1`) | **1** | 5.0 | **1.00** |
| Control (64 requested, 12 available) | 12 | 39.97 | 7.99 |

The governed sandbox cannot exceed one core no matter how many processes it
forks, and the host `/proc/<pid>/status` reports `Cpus_allowed_list: 0` for every
sandbox. Memory (1 GiB) and PIDs (512) are enforced by the systemd scope and
verified from both sides. The ceiling survives restart and recovery because it
is reapplied by the entrypoint on every start and validated at provision time.

When a deployment host delegates `cpu`, the driver writes
`AGENT_OCI_CPU_QUOTA_MICROS` into `cpu.max` and verifies the read-back; a
configured-but-ineffective quota is a hard failure there.

## 6. Workstream C — OS-package vulnerability assessment

Scanner: **Trivy 0.77.0**, database from
`public.ecr.aws/aquasecurity/trivy-db`, snapshot `UpdatedAt
2026-12-12T13:08:19Z`, `Version 2`. Image scanned: the final
`sha256:23c30af4…` rootfs (not a base image).

Coverage and results:

| Target | Packages | Findings |
|---|---|---|
| Ubuntu 22.04 OS packages (bundled files) | 25 | 64 (0 critical, 0 high, 62 medium, 2 low) |
| Python packages | 77 | 0 |
| Node package manifests | 3 | 0 |

Independent Python confirmation: OSV.dev, 76 packages, **0 findings**.

Fixes applied in this milestone (rebuild + rescan):

| Finding | Before | After |
|---|---|---|
| `CVE-2026-111497` brotli OOB write | `libbrotli1 1.0.9-2build6` (HIGH) | `1.0.9-2ubuntu0.1` (HIGH gone) |
| `CVE-2026-136270` glibc AT_SECURE escalation | `libc6 2.35-0ubuntu3.13` (HIGH) | `2.35-0ubuntu3.19` (HIGH gone) |
| 6 `pip` advisories | `pip 25.2` bundled | `pip` removed (never used by the locked runtime) |
| Stale `hermes-agent 0.0.0` metadata | mis-ranked 20 advisories, one HIGH | metadata corrected to `1.0.0`; egg-info removed; **no Hermes advisory matches** |

`CVE-2026-53869` (Hermes WebSocket DNS rebinding) was investigated rather than
suppressed: GitHub compare reports both fix commits
(`3c231eb…`, `d9ec905…`) as ancestors of the pinned `2e0157d` with
`behind_by=0`, and 1.0.0 is newer than the listed 0.16.0 fix.

**Residual risk:** 64 medium/low OS findings remain, most in libraries that are
not reachable in the sandbox (no setuid binaries, no host route, non-root, zero
capabilities, and no untrusted document parsing inside the container). The full
list, fixed versions and rationale are in `M9-B5-VULNERABILITY-SCAN.json`. No
finding was hidden or auto-suppressed.

## 7. Workstream D — UID mapping and deployment model

**Supported model:** one untrusted UID per sandbox in a single-ID user
namespace, container UID 10001 mapped to the unprivileged host account that runs
the worker.

**`newuidmap`/`newgidmap` are not required**, because:

- the image is a single-UID runtime; it does not chown layers across many UIDs;
- the driver passes `uidMappings`/`gidMappings` directly to `crun` inside the
  outer `unshare -Ur` namespace;
- isolation does not depend on subordinate ranges: each sandbox has its own
  user, mount, PID, IPC, UTS and network namespaces, its own home, token, ports
  and systemd scope.

**Prerequisites are unchanged:** unprivileged user namespaces enabled, a
per-user writable home, and either a rootless service account (this model) or a
rootful deployment that still drops all capabilities before Hermes. Multi-UID
mapping is only needed for Podman-style multi-UID rootless containers, which
this design does not use.

## 8. Security regression (final image)

| Check | Result |
|---|---|
| Non-root | `uid=10001 gid=10001`; host UID 1000 |
| Capabilities | `CapInh/Prm/Eff/Bnd/Amb = 0` |
| `NoNewPrivs` | 1 |
| Seccomp | `Seccomp: 2`, 1 filter; 56 explicit EPERM denials |
| Landlock | ABI 7, enforced, exec and port denials EACCES |
| Read-only root | `/` ro (`EROFS` 30); only home, `/tmp`, `/run/rf` writable |
| Memory / PIDs | `memory.max=1073741824`, `pids.max=512` |
| CPU | host and sandbox affinity = 1 CPU; benchmark 1.00 vs 7.99 cores |
| Egress | proxy/gateway paths 401; `/login` 403; Ollama/Postgres/443 EACCES; internet unreachable |
| Secrets | no DB/provider keys; `/etc/shadow` absent; no host repository |
| Two-user isolation | **15/15** |
| Host posture cross-check | all three sandboxes: zero caps, NNP 1, seccomp 2, one CPU |

## 9. Functional regression (final image)

| Scenario | Result |
|---|---|
| English | `SUCCEEDED`, 2 `research.search_evidence` calls, 79 events, canonical `E1` |
| Persian paper-scoped | `SUCCEEDED`, 1 tool call, 88 events, Persian answer (106 Persian chars), canonical `E1` |
| Insufficient evidence | `SUCCEEDED`, 42 events, explicit "not found in your workspace evidence", **0 citations** |
| Second user | `SUCCEEDED`, 60 events, no workspace-A data |
| SSE replay | 42 events, resume from 5 → 36 events, **0 duplicates**, contiguous |
| Cancellation | RUNNING → `POST /cancel` 200 → **CANCELLED** |
| Kill / recovery | container SIGKILLed → **PAUSED**; next run new pid 147132, new endpoint `:42555` → **SUCCEEDED** |
| Browser E2E | **4/4 in 4.9 min** |

**Environment limitation:** the dense index lived in a Qdrant volume that was
removed with the previous session's temporary tooling. Retrieval therefore ran
on the lexical channel plus canonical revalidation (the English answer says so
explicitly). Retrieval code was not changed; the dense channel is still covered
by the live-Qdrant suite (39/39). This affects validation fidelity, not the
security controls.

## 10. Tests

| Suite | Result |
|---|---|
| Web unit/component/route | **1493 passed**, 491 skipped (179 files) |
| Core | **233 passed** |
| DB package | **110 passed**, 205 DB-gated skipped |
| Storage | **2 passed** |
| Agent DB + unit (incl. OCI/MAC/CPU validators) | **77 passed** |
| Retrieval V2 + live Qdrant | **39 / 39** |
| Plugin | 8 tests, 1 skipped |
| Runtime initializer | 2 passed |
| Browser E2E | **4 / 4** |
| Typecheck / production build / Prisma validate+migrate / `git diff --check` | passed |

## 11. Production gate matrix

| Gate | Status |
|---|---|
| Pinned source, reproducible image, immutable digest | PASS |
| SBOM (104 components incl. 25 OS packages) | PASS |
| OS-package + Python vulnerability scan with DB provenance | PASS |
| Non-root, zero caps, NoNewPrivs, read-only root | PASS |
| Seccomp enforced | PASS |
| Landlock MAC enforced (FS, exec, TCP, scopes) | **PASS (equivalent mechanism)** |
| AppArmor profile enforced | **BLOCKED** (kernel/user-manager limitation) |
| Memory / PID limits | PASS |
| CPU ceiling | **PASS (affinity)** |
| Cgroup CPU quota (`cpu.max`) | **BLOCKED** (cpu controller not delegated) |
| Default-deny egress | PASS |
| Two-user isolation | PASS |
| Functional English/Persian/insufficient/citations | PASS |
| Deployment, upgrade, rollback documentation | PASS |
| Multi-UID subordinate mapping | NOT REQUIRED (documented) |

## 12. Production readiness

The Agent is dependable inside an actually enforced OCI sandbox, and the
remaining gaps are precisely identified with reproducible procedures. The
deployment is ready for a host that meets the prerequisites in
`HERMES-OCI-OPERATIONS.md`; on this development host, AppArmor-grade MAC and a
weighted cgroup CPU quota still require host-level changes. ResearchFlow is
therefore **not unconditionally production-ready**, and this report does not
claim otherwise.

## 13. Git delivery

| Item | SHA |
|---|---|
| Feature branch | `feat/m9b5-host-security` |
| Feature commit | `1aaa6299b68df5a44b90cc28bc565e0b9cfa1f82` |
| Remote feature | `1aaa6299b68df5a44b90cc28bc565e0b9cfa1f82` |
| Merge commit (`--no-ff`) | `89a70c4c441fa68e8f6cf93d1a9522abb7fdefb0` |
| Post-merge tree equality | `25dd0be98351adbe8b6ce4587c6c57bdb62d6118` (feature = main) |
| Final remote `main` | docs-only metadata commit containing this table; exact SHA in the delivery response |

Post-merge verification: web **1500 passed / 491 skipped**, core **233 passed**,
agent sandbox/DB **41 passed**, `git diff --check` clean.

## 14. Recommendation

Before M9-C:

1. Run the image on a host where an AppArmor profile can be loaded (or a
   SELinux policy compiled) and repeat `verify-runtime.py` plus the isolation
   suite; keep Landlock as defence in depth.
2. Delegate the `cpu` controller to the service slice and set
   `AGENT_OCI_CPU_QUOTA_MICROS`; the driver will verify `cpu.max` and fail
   closed if it is ineffective.
3. Provision the dense index volume (Qdrant) for the evaluation workspace so
   the full hybrid retrieval baseline is present in future milestones.
4. Add a hosted-provider run when a credential exists; Qwen3 remains the
   required primary model.

Details: `M9-B5-EXECUTION-LOG.md`, `M9-B5-SECURITY-EVIDENCE.json`,
`M9-B5-RUNTIME-PROVENANCE.json`, `M9-B5-VULNERABILITY-SCAN.json`,
`M9-B5-SBOM.cdx.json`, `HERMES-OCI-OPERATIONS.md`.
