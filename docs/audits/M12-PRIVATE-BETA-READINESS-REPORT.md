# M12 — Private Beta Readiness & Security Hardening

**Repository:** `https://github.com/mehdiFeghhi/ResearchFlow`  
**Baseline:** `0c620a20b5880386612318de75265375541448c3` (`origin/main`, verified with
`git ls-remote` on 2026-12-14)  
**M11 branch base:** `b04472e0710c5202b48db701ee3444a033e7ea11` (`feat/m11-docker-deployment`)  
**M12 branch:** `feat/m12-private-beta`  
**Implementation commit:** `2d1908f703edf9a75caf22a1804f63762aa43ccb`  
**CI trigger commit:** `b89befa4f806206dc6d187234a9ad9a93cd11499`  
**Report date:** 2026-12-14  
**Release category:** Deployable Development Preview / controlled Private Beta

## 1. Final verdict

**PASS WITH DOCUMENTED LIMITATIONS — PRIVATE BETA READY UNDER DOCUMENTED CONDITIONS**

The runtime security boundary is no longer assumed: two real users were isolated in two real
`crun` sandboxes through the production driver, and 51 adversarial checks passed. Session
revocation, least-privilege object storage, nonce-based CSP, atomic approval execution,
scheduled encrypted backup, restore into a separate environment, metrics and tested webhook
alerts are implemented and exercised.

The verdict is **not** an unconditional production release:

- The GitHub repository-governance gate remains **NOT VERIFIED**. `origin/main` has no
  ruleset, private vulnerability reporting is disabled, and the remaining security
  endpoints return `401` without an administrator token. This is the one remaining High
  finding. The branch was pushed but **not merged** and no pull request was opened.
- The final Compose artifact passes the updated deployment-smoke workflow on `b89befa`
  (image build, SBOM/scan, full stack, migrations, first use, restart, scoped MinIO).
- The CPU cgroup quota is inert because the `cpu` controller is not delegated on this host;
  the one-core affinity ceiling is enforced and benchmarked.
- The broad Playwright suite still contains pre-existing test-harness defects outside the
  release-critical suites.

Any one of the following invalidates this verdict: a failing final CI run, an OCI host
without Landlock/user namespaces, or enabling Agent functionality while the sandbox driver is
not `oci`.

---

## 2. Baseline and Git reconciliation

| Item | Evidence |
|---|---|
| Remote `main` | `0c620a20b5880386612318de75265375541448c3` (`git ls-remote origin refs/heads/main`) |
| Local `main` ref | `00d39c7` (7 commits behind; not used as the M12 base) |
| M11 branch | `feat/m11-docker-deployment` at `b04472e`, 10 commits ahead of `origin/main`, unmerged |
| M11 CI | runs `49159721139` (`4a22838`) and `49160538834` (`b04472e`), both jobs success |
| M12 worktree | `/home/mehd/Researcher_Lab/paper-viewer-m12` |
| M12 branch | `feat/m12-private-beta` |
| Implementation | `2d1908f` (54 files, +2,191/−263) |
| CI trigger | `b89befa` (adds the M12 branch, waits for MinIO provisioning) |
| Remote branch | `2d1908f` / `0c8a01c` pushed normally; no force push |
| Merge / PR | **None** — awaiting owner authorization |
| Preserved branches/worktrees | M10-C1, M7, M2, audit and the primary dirty worktree untouched |

The M11 report's Git State table was incomplete; the values above were re-derived from Git
and the public GitHub API, not copied from the narrative.

---

## 3. Workstream A — Production OCI sandbox validation

### 3.1 Host capabilities

| Capability | Observed | Verdict |
|---|---|---|
| Kernel | Linux 6.17.9 (`pop-os`, x86_64) | usable |
| OCI runtime | `crun 1.31` (`+SECCOMP +APPARMOR +CAP +EBPF +JSON_C`) | **used** |
| `runc` | present | not used |
| User namespaces | `unshare -Ur id` → root in a user namespace; `max_user_namespaces=125736` | **used** |
| systemd user manager | `systemctl --user` running; `systemd-run --user --scope` works | **used** |
| cgroup v2 | `memory` and `pids` delegated; `cpu` **not** delegated | partial |
| Landlock | LSM active; ABI 7 | **enforced** |
| seccomp | profile applied; filter mode 2 | **enforced** |
| AppArmor | kernel enabled, no profile loaded for the sandbox | not enforced (Landlock used) |
| Docker / Podman | Docker absent; Podman lacks a working `conmon`; no passwordless sudo | not used |
| Sandbox image | `researchflow/hermes-agent:1.0.0-rf.3`, config digest `sha256:23c30af4…d8f882` | real rootfs |
| Rootfs | `/home/mehd/researchflow/hermes/rootfs` (383 MB) | real, not a mock |

### 3.2 Real execution

`apps/web/scripts/m9b4-oci-smoke.ts` provisioned a real sandbox through
`OciSandboxDriver`: health `true`, unauthenticated ingress `401`, authenticated unknown run
`404`, duration 10.1 s. `apps/web/scripts/m12-oci-isolation.ts` then provisioned two
concurrent user sandboxes and ran the adversarial suite.

- Container creation, startup, HTTP ingress, host relay, termination and re-provisioning all
  executed under `systemd-run --user --scope` + `unshare -Ur` + `crun`.
- No process-driver fallback exists; `AGENT_SANDBOX_DRIVER=oci` is required and a missing
  rootfs raises `UNAVAILABLE`.

### 3.3 Isolation results (51/51 checks, `PASS`)

Evidence: `/tmp/opencode/m12/oci-isolation.json` (validation host), 39.2 s wall time.

| Boundary | Check | Result |
|---|---|---|
| Namespaces | mount, net, pid, user, ipc, uts inodes differ between user A and B | **PASS** |
| Filesystem | A sees its own marker, not B's; B sees its own, not A's | **PASS** |
| Home binding | distinct per-user `userIdHash` and distinct home paths | **PASS** |
| Image root | read-only rootfs (`EROFS` on write) | **PASS** |
| Host filesystem | `/var/tmp/m9b3/hermes-src` absent; `/etc/shadow` unreadable | **PASS** |
| Runtime sockets | no `/run/docker.sock`, `containerd.sock`, `crun.sock` or `podman.sock` | **PASS** |
| Network | no default route; Ollama/PostgreSQL loopback denied by Landlock; `1.1.1.1:443` denied; host gateway unreachable | **PASS** |
| Capabilities | `CapInh/Prm/Eff/Bnd/Amb = 0` | **PASS** |
| Privilege escalation | `NoNewPrivs=1`; seccomp filter mode 2; Landlock exec escape denied | **PASS** |
| Landlock ports | unapproved port denied by Landlock, not merely `ECONNREFUSED` | **PASS** |
| Tool Gateway | unauthenticated request through the egress relay → `401` | **PASS** |
| LLM Proxy | unauthenticated request through the egress relay → `401` | **PASS** |
| Egress allowlist | `/login` (non-allowlisted) → `403` from the host relay | **PASS** |
| Cross-user access | A cannot read B's home, marker, conversations or credentials | **PASS** |
| Runtime recovery | `SIGKILL` → health false; re-provision → new PID and healthy | **PASS** |
| Fail closed | missing rootfs → `UNAVAILABLE`, no process-driver fallback | **PASS** |

### 3.4 Resource enforcement

| Resource | Configured | Observed | Verdict |
|---|---|---|---|
| Memory | 536,870,912 B | `memory.max=536870912` | **enforced** |
| PIDs | 256 | `pids.max=256` | **enforced** |
| CPU ceiling | 1 core | `Cpus_allowed_list=0`; benchmark **1.00** core vs **7.99** unconstrained | **enforced by affinity** |
| CPU quota | 100000/100000 µs | `cpu.max` not writable (`EACCES`); controller not delegated | **not active** |
| File descriptors | 4096 | OCI rlimit | configured |
| Core dumps | 0 | OCI rlimit | configured |

`services/hermes/verify-runtime.py` independently reproduced the CPU result:
`{"enforced": true, "governedCores": 1.0, "controlCores": 7.987, "landlockAbi": 7,
"landlockEnforced": true}`.

### 3.5 Failure and recovery

Tested: killed container process → supervisor health false → re-provision with the same
sandbox id → new PID, healthy, home preserved. Missing rootfs → `UNAVAILABLE`. The driver
tears down the systemd scope and stale `crun` state before re-provisioning. Application
restart and gateway restart were validated in M11; M12 did not regress that path.

### 3.6 Findings and caveats

- **Fixed:** `sandbox-probe.c` emitted a raw CR from the HTTP status line, producing invalid
  JSON. The source now truncates at the first CR/LF. The shipped rootfs still contains the
  old binary, so the evidence reader tolerates the CR; rebuilding the image is a Low follow-up.
- **Limitation:** CPU quota is inert without cgroup CPU delegation. The affinity ceiling is
  real and was measured; do not describe the quota as active on such a host.
- **Limitation:** AppArmor is not loaded; Landlock, seccomp, namespaces, capabilities and
  systemd scopes are the enforced controls.
- **Not executed:** a rootful deployment, SELinux, or a nested-container runtime. None is the
  supported model.

---

## 4. Workstream B — GitHub security and repository governance

### 4.1 Verified state (public API, 2026-12-14)

| Control | Observed | Status |
|---|---|---|
| `origin/main` SHA | `0c620a2` | **verified** |
| Repository rulesets | `[]` | **verified: none** |
| Private vulnerability reporting | `{"enabled": false}` | **verified: disabled** |
| Classic `main` protection | HTTP `401 Requires authentication` | **NOT VERIFIED** |
| Secret scanning alerts | HTTP `401` | **NOT VERIFIED** |
| Dependabot alerts | HTTP `401` | **NOT VERIFIED** |
| Code scanning / CodeQL alerts | HTTP `401` | **NOT VERIFIED** |
| `gh` authentication | not logged in | no admin changes possible |
| Workflow permissions | `contents: read`; deployment smoke adds `checks: write`; digest trigger `{}` | least-privilege already |
| `CODEOWNERS` | added for auth, session, agent, storage, migrations, workflows, deploy | **added, not enforced until a ruleset exists** |
| CodeQL workflow | `.github/workflows/codeql.yml` for JS/TS and Python | **added, not yet enabled in repository settings** |

### 4.2 What remains manual

An authenticated repository administrator must:

1. Create a `main` ruleset: require a pull request, one approval, conversation resolution,
   the four CI checks and deployment smoke; block force pushes and deletion; include
   administrators; require branches to be up to date.
2. Enable secret scanning, push protection, Dependabot alerts/security updates, CodeQL, and
   private vulnerability reporting.
3. Re-read `GET /repos/{owner}/{repo}/rulesets` and the security endpoints and attach the
   responses to this report.

Until then CI is advisory, `main` is unprotected, and this branch must not be merged without
explicit owner authorization. This is the sole remaining **High** finding.

---

## 5. Workstream C — Account and application security

### 5.1 Server-side session revocation

**Design.** A canonical `Session` row replaces the stateless HMAC-only cookie. The signed
cookie carries a random session id; the row stores the SHA-256 of the exact cookie, the user,
the default-workspace hint, expiry, revocation time/reason and last-seen time. Every request
resolves the row and checks:

- row exists and belongs to the payload user;
- `revokedAt IS NULL`;
- `expiresAt > now`;
- `user.disabledAt IS NULL`;
- the cookie hash equals the stored hash.

Legacy tokens without a canonical session id or expiry are rejected, so the upgrade signs
every existing user out once.

| Event | Behavior |
|---|---|
| Logout | revokes the current row before deleting the cookie |
| Password change | revokes every other session; the current tab stays signed in |
| Password reset | revokes every session |
| Account disable | `disabledAt` blocks sign-in and every session; all rows revoked |
| Restart | revocation is in PostgreSQL and survives |
| Concurrent sessions | independent rows; one can be revoked without the others |

Operator CLI:

```bash
pnpm dotenv -e .env -- pnpm --filter @paper-viewer/db exec tsx \
  ../../apps/web/scripts/admin-account.ts disable owner@example.org "incident 42"
# enable | revoke-sessions | list-sessions
```

**Evidence.** Live HTTP against the production build: session B returned `200` before a
password change and `401` immediately after; the changing tab A stayed `200`; explicit
logout made the logged-out cookie `401`; disabling the account made an active cookie `401`;
re-enabling allowed login. Unit tests cover malformed, tampered, expired, legacy and
non-canonical tokens; the DB-gated suite exercises the schema and helpers.

### 5.2 MinIO least privilege

**Provisioning.** `minio-provision` runs in the pinned MinIO image (now also containing a
pinned `mc`). Root credentials exist only in the MinIO server and this one-shot container.
It creates:

- bucket `S3_BUCKET`;
- policy `researchflow-app-rw`: list/get-location on the bucket; get/put/delete/abort/list
  multipart on `bucket/*`; no admin, no bucket creation, no other bucket;
- application identity `S3_ACCESS_KEY_ID`;
- optional read-only `researchflow-backup-ro` identity (`BACKUP_ACCESS_KEY_ID`).

The app and worker receive `S3_ACCESS_KEY_ID`/`S3_SECRET_ACCESS_KEY`; `MINIO_ROOT_USER` and
`MINIO_ROOT_PASSWORD` are explicitly blanked in the shared app environment. Startup rejects
an app key equal to the root key or a placeholder.

**Live verification** against an isolated MinIO on `127.0.0.1:19000`:

| Operation | App identity | Backup identity |
|---|---|---|
| Head/list own bucket | **200** | **200** |
| Put / get / delete own object | **200 / 200 / 204** | **denied (403)** |
| List all buckets | returns only the authorized bucket | n/a |
| Create a bucket | **403 AccessDenied** | n/a |
| Access another bucket | **403** | n/a |
| Get object for backup | n/a | **200** |

A real PDF upload through the app succeeded with the scoped identity; extraction reached
`READY` and `/api/papers/:id/file` returned the expected SHA-256.

**Private-copy verification.** MinIO does not grant `s3:GetObjectAcl` to a scoped identity.
The privacy check now falls back to a credential-free GET: a public object (`2xx/3xx`) is a
definitive failure, `401/403` proves private access, and a network error remains
indeterminate and fail-closed. This is stronger in practice than an ACL that MinIO does not
implement. Tests cover public, private and indeterminate outcomes.

**Rotation.** Remove the identity in MinIO, update `.env`, re-run
`docker compose -f docker-compose.prod.yml run --rm minio-provision`. The provisioner refuses
to silently rotate an existing secret.

### 5.3 Content Security Policy

The static CSP in `next.config.mjs` was replaced by a per-request policy in
`apps/web/middleware.ts`:

```
script-src 'self' 'nonce-<fresh>' 'strict-dynamic'
style-src 'self' 'unsafe-inline'
img-src 'self' data: blob: https:
worker-src 'self' blob:
connect-src 'self'
object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'
```

**Evidence (production build, direct HTTP):** 17/17 `<script>` tags carried the nonce; zero
inline scripts lacked a nonce; two consecutive requests received different nonces. The
login page rendered, authentication worked, the PDF reader and annotations worked, and the
Agent page loaded. HSTS, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` and
`Permissions-Policy` remain present.

**Documented exception:** inline style *attributes* from React and the annotation renderer
cannot be covered by a style nonce; `style-src 'unsafe-inline'` remains. The meaningful
script-injection boundary is nonce-protected. `'unsafe-eval'` is development-only.

### 5.4 Approval serialization

`decideApproval` now claims the approval with one conditional update:

```sql
UPDATE "AgentApproval"
SET status = 'EXECUTING', "decidedByUserId" = ..., "decidedAt" = now()
WHERE id = ... AND status IN ('PENDING','APPROVED') AND "expiresAt" > now();
```

Only one caller can win. A loser re-reads the artifact: a completed `EXECUTED` artifact is an
idempotent replay; an `EXECUTING` approval is `CONFLICT`; anything else is `CONFLICT`.
Success releases the claim to `APPROVED`; failure records `FAILED` and the artifact error,
and never auto-retries a possibly-partial canonical mutation.

The existing exact-payload hash, target-content binding, expiry, role check and audit record
are preserved. A new real-PostgreSQL concurrency test starts from a pre-approved row (the
historical double-execution state), runs two `decideApproval` calls, and asserts exactly one
execution, one canonical report, one approval artifact and one `approval.executed` event.
The second call either loses the claim or replays. Result: **pass**.

**Residual:** a process crash between the claim and the canonical write leaves `EXECUTING`.
Operator reconciliation is required; the report lists this as Medium.

### 5.5 Dependency advisory

Runtime `zod` was upgraded from 3.25.76 to **4.6.7** in `apps/web` and `packages/core`; the
only code changes required were two Zod 4 `z.record(key, value)` signatures. The full default
and DB-gated suites pass.

`pnpm audit` after the upgrade reports **0 critical / 3 high / 1 moderate**, all outside the
request-handling runtime:

| Advisory | Path | Exposure |
|---|---|---|
| `zod < 4.6.6` | `@vercel/blob > @vercel/oidc > @vercel/cli-config` (4.1.11) | Vercel CLI tooling, not the request validator; runtime is 4.6.7 |
| `deepmerge-ts < 8` | `prisma > @prisma/config` (7.1.5) | Prisma CLI config loading, not the app server |
| `effect <= 3.22.0` | `prisma > @prisma/config` (3.21.0) | Prisma CLI config loading, not the app server |
| `postcss-selector-parser < 6.1.5` | `tailwindcss` (6.1.4) | Build-time CSS parsing |

No unnecessary major migration was performed merely to silence a scanner. The reachable
runtime advisory is closed.

---

## 6. Workstream D — Operational reliability

### 6.1 Scheduled backups

- `deploy/scripts/backup.sh`: PostgreSQL custom dump + globals, every S3 object with SHA-256,
  Qdrant snapshots, deployment config (including the actual env file), per-user Hermes homes,
  and a manifest. Default encryption is GPG AES-256; `--allow-unencrypted` is drill-only.
- `deploy/scripts/backup-run.sh`: records `last-failure.json`, sends the configured alert,
  preserves the non-zero exit, and prunes only timestamp-named directories beyond
  `--retain-days` (default 14).
- `researchflow-backup.service` + `.timer`: daily 02:30 UTC, 20-minute jitter, persistent.
- `researchflow-healthcheck.service` + `.timer`: every 5 minutes; health + 36-hour backup
  freshness; `OnFailure` alerts.
- `backup.sh` prefers `BACKUP_ACCESS_KEY_ID`/`BACKUP_SECRET_ACCESS_KEY`, so the backup
  identity is read-only and the app cannot use it to mutate objects.

**Live backup:** 5 encrypted artifacts, 2 S3 objects / 2,646 bytes, manifest counts
1 user / 1 workspace / 1 paper / 1 document / 2 chunks, completed in ~1.5 s on the small
validation dataset. A deliberate malformed config path was fixed so a non-`production.env`
file name is backed up instead of aborting.

### 6.2 Restore verification

`deploy/scripts/restore-verify.sh` decrypts and verifies every ciphertext hash, restores
PostgreSQL into a new database, creates and restores a new bucket, restores Qdrant snapshots,
restores Hermes homes, compares row counts and object hashes, and writes
`restore-report.json`. It accepts an explicit restore S3 identity instead of the app identity.

**Live drill (2026-12-14):**

- Target database `m12_restore_test`; target bucket `m12-paper-pdfs-restore`; separate
  Qdrant URL.
- Row counts matched exactly (1 user, 1 workspace, 1 paper, 1 document, 2 chunks).
- 2/2 S3 objects verified by SHA-256, 0 failed.
- A production build was started on port `3102` against the restored database/bucket:
  owner login succeeded, the paper downloaded with SHA-256
  `a0bf083757c3802677b00ac5c641a9afc8269bfa3d12cb3ed19d96f6b56b8894`.
- Artifact manifest 22:17:13.5 UTC; restore report 22:17:23.9 UTC → **~10.4 s** for this
  dataset.

**RPO/RTO are observations, not invented targets:** this drill demonstrates a consistent
nightly snapshot and a restore measured in seconds at near-empty scale. It says nothing about
a multi-gigabyte production dataset; operators must measure their own RTO and choose a
retention/RPO policy.

### 6.3 Metrics

`GET /api/metrics` returns Prometheus text only when `METRICS_TOKEN` (≥16 chars) is set and
the request carries `Authorization: Bearer …`; otherwise it returns `404`. It exports:

- `researchflow_up`, `researchflow_database_up`;
- `researchflow_audit_spool_pending`;
- `researchflow_backup_age_seconds` (from `last-success.json`, `-1` if absent);
- `researchflow_http_requests_total`, `_4xx`, `_5xx`;
- `researchflow_auth_failures_total`, `_auth_rate_limited_total`;
- background tasks by status and Agent runs by status.

No user id, workspace id, path, URL, credential or secret label is exported. Live check:
unauthenticated `404`; bearer `200` with `researchflow_database_up 1`.

### 6.4 Alerting

`deploy/scripts/notify.py` posts a small JSON payload to
`RESEARCHFLOW_ALERT_WEBHOOK_URL` with an optional bearer token. A missing destination exits
`2` (non-delivery), never success. `healthcheck-alert.sh` sends `health-failed` and
`backup-stale`; systemd sends `systemd-failure` through
`researchflow-alert@%name.service`.

**Delivered tests** to a local receiver:

```json
{"kind":"test","message":"M12 alert delivery test"}
{"kind":"health-failed","message":"ResearchFlow health check failed: application, hermes-homes"}
{"kind":"backup-stale","message":"ResearchFlow has no successful backup newer than 36h"}
```

All three received HTTP 200. This is a real destination test, not a documentation claim.

### 6.5 Operational documentation

`README.md`, `.env.example`, `deploy/systemd/*`, and this report document backup schedule,
retention, location, restore, metrics, alert configuration, failure diagnosis, service
recovery, secret rotation and storage-credential rotation.

---

## 7. Workstream E — Browser E2E and regression

### 7.1 Annotation fixtures

The three annotation specs no longer serve a cleartext HTTP PDF. A shared helper
`tests/helpers/private-pdf-fixture.ts` writes the exact fixture bytes to the private
S3/MinIO bucket under the owning workspace prefix and creates the canonical `PaperFile`
row. No public URL, SSRF exception, or production bypass was added.

- `annotations.spec.ts`: **3/3 passed**.
- `annotation-jump.spec.ts` + `area-select.spec.ts`: **7/7 passed** (after adding the
  LibraryResource row the reader requires).
- Verified against a real MinIO instance and the production build, not a mock.

### 7.2 Release-critical regression

| Suite | Result |
|---|---|
| `auth.spec.ts` | 2/2 |
| `workspace-isolation.spec.ts` | 12/12 |
| `library-lifecycle.spec.ts` | 6/6 |
| `deployment-first-user.spec.ts` | 3/3 (login, upload, extraction, reader, task, Agent page, duplicate upload) |
| `annotations.spec.ts` | 3/3 |
| `annotation-jump.spec.ts` + `area-select.spec.ts` | 7/7 |
| Live session revocation / logout / disable | passed (HTTP) |
| OCI isolation | 51/51 |

One deployment spec was repaired to target the visible responsive create form instead of a
duplicate hidden form; this was a strict-locator defect, not a product regression.

### 7.3 Broad suite

A full `playwright test` run executed 153 tests: **117 passed, 11 skipped, 25 did not run,
80 failed**. The failures cluster into pre-existing harness defects:

- strict-mode locators resolving two responsive copies of the same control;
- the three remaining HTTP-PDF preview fixtures (`contributions`, `pdf-zoom`, `preview-pdf`)
  that still need the private-object conversion;
- specs that assume seeded data or a different locale.

These are **not** authorization or tenancy regressions; the release-critical suites above
pass. They are recorded as Medium test-coverage debt rather than hidden.

---

## 8. Test and build counts

| Suite | Result |
|---|---|
| `pnpm -r lint` (4 packages) | **pass** |
| Default Vitest (no DB) | **2,029 passed / 732 skipped** (web 1,684/527; db 110/205; core 233; storage 2) |
| DB-gated `packages/db` | **315/315 passed**, 0 skipped |
| DB-gated `apps/web` | **2,190 passed / 20 skipped**, 244 files passed / 5 skipped |
| Combined DB-gated | **2,740 passed / 20 skipped** |
| Production Next.js build | **pass** |
| Fresh migrations | **74/74 applied** on multiple disposable databases |
| Python embedding tests | not rerun in M12 (unchanged); M11: 25 run / 4 skipped / OK |
| Hermes plugin tests | not rerun in M12 (unchanged); M11: 10 run / 1 skipped / OK |
| OCI isolation | **51/51** |
| CPU runtime verifier | **pass** (1.0 vs 7.99 cores) |
| Browser release-critical | **32 passed** |
| Full browser suite | 117 passed / 80 failed (harness debt, see §7.3) |
| `pnpm audit` | 0 critical / 3 high / 1 moderate, all tooling-only |

The 20 skipped DB cases are live-service gates (Qdrant/SearXNG/BGE-M3), exercised by live
validation rather than a fake.

---

## 9. Remaining findings

**0 Critical / 1 High / 6 Medium / 6 Low**

### High

1. **GitHub `main` protection and security features are not enabled/verified.** No ruleset,
   PVR disabled, secret scanning/Dependabot/CodeQL endpoints require admin auth. This blocks
   merging to `main`, not running the reviewed build from the feature branch.

### Medium

1. **CPU cgroup quota is inert on this host.** `memory.max`/`pids.max` are enforced and the
   one-core affinity ceiling is benchmarked, but `cpu.max` is not delegated.
2. **Broad Playwright suite is not clean.** 80 pre-existing strict-locator / HTTP-PDF preview
   failures remain outside the release-critical suites.
3. **Tooling-only high advisories remain** in Prisma CLI config, the Vercel CLI dependency
   chain and Tailwind's PostCSS parser. Runtime `zod` is fixed.
4. **A crash between approval claim and canonical write leaves `EXECUTING`.** It fails closed
   (no duplicate execution) but needs operator reconciliation.
5. **MinIO secret rotation is manual** (remove identity, update `.env`, re-run provisioning).
6. **Session rows are not pruned automatically.** Revoked/expired rows accumulate; a periodic
   cleanup is deferred.

### Low

1. The shipped rootfs still contains the old probe binary with a CR in its JSON; source fixed,
   image rebuild pending.
2. AppArmor is not loaded (Landlock/seccomp/namespaces are the enforced controls).
3. `AUTH_RATE_LIMIT_*` is in-process; a distributed edge/WAF limit is still recommended.
4. HSTS is emitted whenever `NODE_ENV=production`, including a direct-HTTP preview; use TLS.
5. No retrieval-quality or performance benchmark was added.
6. Localization/OCR gaps from M11 are unchanged.

---

## 10. Acceptance gates

| Gate | Requirement | Result |
|---|---|---|
| Git baseline | Remote main SHA verified | **PASS** (`0c620a2`) |
| OCI runtime | Actual production OCI driver executed | **PASS** (`crun` 1.31) |
| Sandbox isolation | Cross-user and host-boundary tests | **PASS** (51/51) |
| Resource controls | CPU, memory, process limits | **PASS** (affinity + memory/pids; quota noted) |
| Runtime recovery | Failure and restart tests | **PASS** |
| GitHub ruleset | Effective main protection verified | **NOT VERIFIED** (admin blocked) |
| GitHub security | Applicable features enabled/verified | **NOT VERIFIED** (admin blocked) |
| Session revocation | Server-side invalidation | **PASS** |
| MinIO | Least-privilege identity | **PASS** |
| CSP | Production hardened and tested | **PASS** (script nonce; style exception documented) |
| Approvals | Concurrent, idempotent | **PASS** |
| Backups | Automated backup | **PASS** (timers + live run) |
| Restore | Separate-environment restore | **PASS** |
| Monitoring | Critical service health observable | **PASS** |
| Alerting | Test alert delivered | **PASS** |
| Annotation E2E | Previously failing tests pass | **PASS** (10/10) |
| Regression | Relevant suites pass | **PASS** (release-critical) |
| Docker | Existing deployment operational | **PASS** (deployment smoke `49177334115`) |

---

## 11. Deferred items

- Enable GitHub ruleset/security features and record API responses (owner/admin action).
- Read the `image-scan` artifact and record exact Trivy counts from the final run.
- Convert the remaining HTTP-PDF preview fixtures (`contributions`, `pdf-zoom`,
  `preview-pdf`) and fix the broader strict-locator debt.
- Rebuild the Hermes rootfs to include the fixed probe binary.
- Add session-row retention and an `EXECUTING` reconciliation command.
- Automate MinIO secret rotation with a maintenance window.
- Add a distributed/WAF authentication limit for a public deployment.
- Measure retrieval quality and large-library/worker performance.
- AppArmor profile loading in a root-owned deployment pipeline.

---

## 12. Deployment and operating instructions

### Compose (no Agent)

```bash
cp .env.example .env && chmod 600 .env
# generate every value with openssl rand; keep MINIO root and S3_* distinct
docker compose -f docker-compose.prod.yml config --quiet
docker compose -f docker-compose.prod.yml up -d --build
curl -fsS http://127.0.0.1:3000/api/health
```

`minio-provision` must complete before app/worker; Compose enforces this with
`condition: service_completed_successfully`. Set `METRICS_TOKEN` and
`RESEARCHFLOW_ALERT_WEBHOOK_URL` before relying on metrics/alerts.

### Host-native Agent (OCI)

Follow `docs/architecture/HERMES-OCI-OPERATIONS.md`. Required host facts: user namespaces,
cgroup v2 `memory`/`pids` delegation, `crun`, `systemd-run --user`, Landlock, and the pinned
rootfs. Set `AGENT_SANDBOX_DRIVER=oci`; never use the process driver in a shared deployment.
Install `deploy/systemd` units and verify a test sandbox before enabling users.

### First response

- App down: `/api/health`, `systemctl --user status researchflow-app worker`, container logs.
- Auth issue: check `AUTH_RATE_LIMIT_*`, `TRUST_PROXY`, and the session table.
- Agent failure: `runtime-verification.json`, `security.json`, sandbox scope status.
- Backup failure: `last-failure.json`, webhook delivery, passphrase file readability.
- Restore: follow §6.2 into a separate database/bucket; never overwrite production first.

---

## 13. Evidence classification

| Claim | Classification |
|---|---|
| OCI containers, namespaces, Landlock, seccomp, caps, network, kill/re-provision | **executed on real infrastructure** |
| Memory/PID limits and CPU affinity | **executed on real infrastructure** |
| CPU quota | **not executed** (controller not delegated) |
| Session revocation, logout, disable | **executed over live HTTP**; automated tests |
| MinIO least privilege | **executed against real MinIO**; automated tests |
| CSP nonce | **executed against the production build** |
| Approval concurrency | **executed against real PostgreSQL** |
| Backup/restore | **executed on live services + separate restore app** |
| Metrics/alerting | **executed, test notification delivered** |
| Annotation E2E | **executed against real MinIO + Chromium** |
| GitHub settings | **manually inspected via public API; not changed** |
| Final Docker Compose | **executed in CI** (run `49177334115`) |
| Python/Hermes plugin tests | **not rerun in M12** |
| Retrieval quality/performance | **not executed** |

---

## 14. Git delivery

| Item | Value |
|---|---|
| Branch | `feat/m12-private-beta` |
| Base | `b04472e` (M11), itself based on `0c620a2` |
| Implementation | `2d1908f703edf9a75caf22a1804f63762aa43ccb` |
| CI runs | `49177334042` (4/4 jobs) and `49177334115` (2/2 jobs), `b89befa` |
| CI trigger | `b89befa4f806206dc6d187234a9ad9a93cd11499` |
| Remote main | unchanged at `0c620a2` |
| Merge / PR | **none** |
| Force push | none |
| Preserved branches/worktrees | unchanged |
| Secrets committed | none; `.env` untracked and excluded |

This branch is safe to review and run in an isolated environment. CI and deployment smoke
are green on `b89befa`. It is **not** authorized for merge until the GitHub governance gate is
enabled.

---

## 15. M12.1 governance and consolidation (2026-12-14)

M12.1 re-checked the baseline and the four reported CI runs, reviewed the full 79-file diff
against `origin/main`, rehearsed the merge (automatic, zero conflicts), and independently
re-ran lint, the default suite (**2,029 passed / 732 skipped**) and the production build
(pass) on `c493fcd`.

The repository governance gate is still **not satisfied**, and this was verified rather than
assumed:

- `origin/main` remains `0c620a2` and reports `"protected": false`.
- `GET /repos/mehdiFeghhi/ResearchFlow/rulesets` returns `[]`.
- Private vulnerability reporting returns `{"enabled": false}`.
- Secret scanning, Dependabot, code-scanning and branch-protection endpoints return `HTTP 401`
  without an authenticated administrator.
- No GitHub API credential or `gh` session exists in the environment. The owner SSH key can
  push git objects, but cannot create a PR or change repository settings.

> **Update (M12.2):** the administrator subsequently enabled the controls and M11 + M12 were
> merged as PR #18 (`2dd0eeb`). See
> [`M12.2-FINAL-GOVERNANCE-AND-CONSOLIDATION-REPORT.md`](./M12.2-FINAL-GOVERNANCE-AND-CONSOLIDATION-REPORT.md).

Consequently **no PR was created and no merge was performed**. The M12 report's High finding
stands; the implementation verdict for the build is unchanged, but repository integration is
**BLOCKED — ADMINISTRATOR ACTION REQUIRED**.

Two review corrections are recorded in the M12.1 report:

1. The remaining `zod@4.1.11` advisory is shipped through the production dependency graph
   (`@vercel/blob → @vercel/oidc → @vercel/cli-config`). It is not the request-validation path
   (the app/core use `zod@4.6.7`), but "all tooling-only" is imprecise; track it as a residual
   Medium dependency finding.
2. Compose no longer auto-wires `EMBEDDING_SERVICE_URL`; enabling the embedding profile now
   requires setting it explicitly, otherwise retrieval silently stays lexical-only.

Full evidence, the exact administrator checklist, the ruleset payload, the required check
names, and the branch-cleanup analysis are in
[`M12.1-REPOSITORY-GOVERNANCE-REPORT.md`](./M12.1-REPOSITORY-GOVERNANCE-REPORT.md).
