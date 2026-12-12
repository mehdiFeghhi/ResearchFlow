# M9-B.5 — Host Security, Resource Governance & Supply Chain Closure — Execution Log

**Date:** 2026-12-12
**Baseline:** `main` at `1cb78157222e201079b6206858a45098cfc59966` (clean)
**Branch:** `feat/m9b5-host-security`
**Scope:** M9-B.5 only. M9-C and later were not started.

---

## 0. Safety baseline

| Item | Observed |
|---|---|
| Branch / HEAD | `main` / `1cb78157222e201079b6206858a45098cfc59966` |
| Upstream | `origin/main`, same SHA |
| Worktree | clean |
| Unrelated worktrees | `paper-viewer` (`ff0436b`, 14 changes) and `m5…m8` preserved |
| Forbidden operations | none used (no reset/clean/broad restore/stash/force push/`git add .`) |

## 1. Host audit

| Item | Observation | Consequence |
|---|---|---|
| AppArmor | enabled, but `apparmor_parser` refuses unprivileged; `.load` write denied in a userns; systemd 249 rejects `AppArmorProfile=` | AppArmor cannot be enforced here |
| SELinux | absent | not an option |
| Landlock | ABI **7**, in the LSM stack, `restrict_self` works unprivileged | chosen MAC mechanism |
| cgroup v2 | user slice delegates `memory` and `pids` only | memory/PID limits enforceable; CPU quota not |
| `CPUQuota` | `systemd-run -p CPUQuota=50%` accepted, scope has **no `cpu.max`** | configuration is inert; must not be reported as enforcement |
| `newuidmap` | absent | single-ID userns only (sufficient for this model) |
| OCI runtime | static `crun 1.31` bundle re-fetched (previous temp dir was cleaned) | real OCI execution |
| Trivy DB | `ghcr.io` blocked; `public.ecr.aws/aquasecurity/trivy-db` reachable | OS scanning possible |
| OSV | batch requests intermittently 403; single requests 200 | scanner made per-package |

## 2. Implementation

### 2.1 Landlock confinement

`services/hermes/sandbox/landlock-confine.c`:

1. applies `sched_setaffinity` (CPU ceiling) — before any untrusted code;
2. sets `no_new_privs`, builds an ABI-aware ruleset, adds filesystem, TCP port
   and scope rules, calls `landlock_restrict_self`;
3. writes `runtime-facts.json` (UID, ABI, enforcement, CPU mask, cgroup values,
   seccomp) from inside the confined domain;
4. `exec`s the target.

The entrypoint wraps both socket bridges and Hermes with
`capsdrop → landlock-confine`, so the probe observes the same domain.

### 2.2 Driver fail-closed verification

`OciSandboxDriver.provision` now:

- passes `RESEARCHFLOW_CPU_CORES` and `CPUQuota=` (declarative);
- reads and validates `runtime-facts.json` (`validateRuntimeFacts`);
- cross-checks `/proc/<pid>/status` (`verifyHostPosture`: all capability sets
  zero, `NoNewPrivs=1`, `Seccomp=2`, host CPU mask within the ceiling, not host
  UID 0);
- applies/verifies `cpu.max` when the controller exists (`applyCpuQuota`);
- writes `runtime-verification.json` and tears the sandbox down with
  `UNAVAILABLE` on any violation.

New settings: `AGENT_OCI_CPU_CORES`, `AGENT_OCI_CPU_QUOTA_MICROS`,
`AGENT_OCI_REQUIRE_LANDLOCK`.

### 2.3 Supply chain

- `/etc/os-release` and a real `/var/lib/dpkg/status` are generated from the
  dpkg ownership of the files actually copied into the image (25 packages).
- `services/hermes/security-updates.json` pins two signed Ubuntu security
  packages with SHA-256; `fetch-security-updates.py` verifies and extracts them;
  the builder overlays only files the image already ships.
- `pip` removed (build-time only), stale `hermes_agent.egg-info` removed, and
  the editable dist-info version corrected from `0.0.0` to `1.0.0`.
- SBOM now includes 25 `operating-system` components (104 total).
- OSV scanner queries one package per request and reports `PARTIAL` honestly if
  a chunk fails.

## 3. Image iterations (why the digest changed)

| Attempt | Outcome | Fix |
|---|---|---|
| rf.3 initial | Hermes unhealthy: `PermissionError` binding its internal listener | Hermes binds an **ephemeral** port when its optional Webapp is off; added a Landlock rule for port 0 (bind only), which permits kernel-assigned ports but not a specific service port |
| second | `pkg_num=1` in Trivy | dpkg records were joined with a single newline; fixed to a blank line between stanzas |
| third | `hermes-agent 0.0.0` still reported | a source `hermes_agent.egg-info/PKG-INFO` carried the stale version; removed the artifact |
| fourth | two HIGH OS findings | shipped `libc6 2.35-0ubuntu3.19` and `libbrotli1 1.0.9-2ubuntu0.1`; removed pip |
| final | healthy, 0 HIGH/CRITICAL | `sha256:23c30af4…` |

A final reproducibility defect was found and fixed: `ldd` ran against the image copy of the venv, so `$ORIGIN` dependencies resolved inside `--out` and were copied again into a nested `var/tmp/<out>/rootfs` tree. The closure now excludes paths already inside the image; two builds into different output directories produce the identical digest, and the layer shrank by 41.6 MB.

A separate failure was environmental: rebuilding the rootfs while an earlier
`--keep` sandbox was still running removed files under the live container,
producing misleading `/home` errors. The scope was stopped and the run repeated
cleanly; no product defect.

## 4. Verification results

| Check | Result |
|---|---|
| Landlock ABI / enforced | 7 / true |
| Exec outside allowed trees | `EACCES` (13) |
| TCP 11434 / 5432 / 443 | `EACCES` (13) from the LSM |
| Allowed proxy/gateway paths | 401 (reached the app) |
| Non-allowlisted path | 403 |
| Capabilities / NNP / seccomp | zero / 1 / 2 |
| Root write | `EROFS` (30) |
| Memory / PIDs | 1 GiB / 512 |
| CPU ceiling | 1 CPU (host and sandbox); benchmark 1.00 vs 7.99 cores |
| Isolation | 15/15 |
| Replay | 42 events, resume 5 → 36, 0 duplicates |
| Cancellation | `CANCELLED` |
| Kill / recovery | `PAUSED` → new pid 147132 → `SUCCEEDED` |
| English | `SUCCEEDED`, 2 tools, 79 events, `E1` |
| Persian | `SUCCEEDED`, 1 tool, 88 events, 106 Persian chars, `E1` |
| Insufficient | `SUCCEEDED`, 42 events, explicit statement, 0 citations |
| Second user | `SUCCEEDED`, 60 events, no cross-user data |
| Browser E2E | 4/4 in 4.9 min |

## 5. Vulnerability scan

- Trivy 0.77.0, DB `public.ecr.aws/aquasecurity/trivy-db`, `UpdatedAt
  2026-12-12T13:08:19Z`, schema 2.
- OS: 25 packages, 64 findings (0 critical, 0 high, 62 medium, 2 low).
- Python: 77 packages, 0 findings; OSV independently 76 packages, 0 findings.
- Two HIGH findings were fixed by shipping signed updates and rescanning; pip
  and stale Hermes metadata were removed/corrected.
- `CVE-2026-53869` was shown not to affect the pinned commit using GitHub
  compare (`behind_by=0` for both fix commits).

## 6. Remaining limitations

1. AppArmor-grade MAC (kernel/user-manager limitation); Landlock is enforced.
2. cgroup CPU quota (cpu controller not delegated); affinity ceiling enforced.
3. Dense retrieval index is environment state and was not restored after the
   temporary tooling was cleaned; lexical + canonical revalidation used.
4. Multi-UID mapping is not validated because it is not part of the supported
   single-UID deployment model.
5. Hosted provider: not run (no credential); Qwen3 remains the primary model.

## 7. Regression suites

Web 1493 passed / 491 skipped; core 233; DB 110 / 205 skipped; storage 2;
agent DB+unit 77; retrieval V2 + live Qdrant 39; plugin 8 (1 skip); runtime 2;
browser 4/4; typecheck, production build, Prisma validate/migrate and
`git diff --check` all pass.

## 8. Git delivery

| Item | SHA |
|---|---|
| Feature branch | `feat/m9b5-host-security` |
| Feature commit | `1aaa6299b68df5a44b90cc28bc565e0b9cfa1f82` |
| Remote feature | `1aaa6299b68df5a44b90cc28bc565e0b9cfa1f82` |
| Merge commit (`--no-ff`) | `89a70c4c441fa68e8f6cf93d1a9522abb7fdefb0` |
| Post-merge tree equality | `25dd0be98351adbe8b6ce4587c6c57bdb62d6118` |
| Final remote `main` | docs-only metadata commit; exact SHA in the delivery response |

Post-merge: web 1500 passed / 491 skipped, core 233, agent sandbox/DB 41,
`git diff --check` clean.
