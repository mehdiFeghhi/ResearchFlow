# ResearchFlow v0.1.0 — Security Risk Acceptance Register

**Date:** 2026-12-19
**Milestone:** Release Governance & Controlled Launch Preparation
**Verified main baseline:** `bf882f92a7a3f74af0d99d9f588cdf43f3b95227`
**Document status:** **ACCEPTED — release-owner acceptance recorded 2026-12-20 (§5); tag/GitHub Release/GHCR publication authorized; public production deployment not performed**

> **Authority boundary:** this register is an evidence-based recommendation prepared by a technical agent. It does **not** accept security risks on behalf of the project owner, release manager, security reviewer or operator. No finding was suppressed, downgraded, hidden or removed from policy. No security policy, exception file or scanner rule was modified. All dispositions below require explicit human signature in §5 before any accompanying public-release authorization is valid.

---

## 1. Status legend

- **VERIFIED** — checked against current repository state, CI artifacts or dated rehearsal evidence.
- **IMPLEMENTED — NOT EXTERNALLY PROVISIONED** — code/script exists and is locally verified, but the external production service/config is not provisioned.
- **PENDING HUMAN APPROVAL** — requires named human decision/signature; technical agent cannot approve.
- **NOT VERIFIED** — no execution evidence exists.
- **DEFERRED TO FUTURE RELEASE** — planned follow-up, not part of v0.1.0.

---

## 2. Current verified security baseline

| Check | Observation on `bf882f92a7a3f74af0d99d9f588cdf43f3b95227` | Status |
|---|---|---|
| Local/remote `main` | Clean working tree; local = `origin/main` = remote `main`; no open PRs | **VERIFIED** |
| Required CI checks | All 9 ruleset contexts green: CI run `50514889652`, Deployment smoke run `50514889642`, CodeQL run `50514889702` | **VERIFIED** |
| Container scan artifact | Deployment smoke run `50514889642` `image-scan` artifact: policy **PASS**, **0 CRITICAL / 10 HIGH**, 10 accepted exceptions, **0 blocking**; image ID `sha256:d80c465e07d36e3a84289ec277915ec681ccff001ccc426b64602b191e82b9ae`; Debian 12.15; SPDX SBOM + Trivy JSON + summary + image ID present | **VERIFIED** |
| Exceptions file | `deploy/security/image-scan-exceptions.json` blob `b8b34f3456f9a635edb487fe5cef52e99ebc69c0` unchanged; 10 entries; owner `release-manager`; `reviewBy: 2027-03-31` | **VERIFIED (unchanged)** |
| Policy unit tests | `python3 deploy/scripts/test_check_image_vulns.py -v` → 6/6 OK (critical never excepted, mismatch rejected, expired/invalid rejected, unexcepted HIGH blocks, clean passes, valid exception accepted) | **VERIFIED** |
| Production dependency audit | `pnpm audit --prod --audit-level high` → `No known vulnerabilities found` | **VERIFIED** |
| GitHub alert APIs | 0 open code-scanning alerts; 0 open Dependabot alerts; 0 open secret-scanning alerts | **VERIFIED** |
| Repository security controls | Public repo; secret scanning enabled; push protection enabled; Dependabot security updates enabled; private vulnerability reporting enabled; non-provider patterns and validity checks disabled (documented governance limitation, not changed) | **VERIFIED** |
| Ruleset | `main-protection` (`29466749`) active; required checks (9), strict up-to-date, PR required, deletion/non-fast-forward blocked; unchanged | **VERIFIED** |
| Rehearsal security controls | Prior dated isolated rehearsal verified fail-closed config validation, session revocation, email verification, workspace isolation 404s, private PDF authorization, service auth (Qdrant/embedding 401), metrics bearer boundary, Agent disabled 404, no secret leakage in logs/evidence | **VERIFIED (dated rehearsal; no behavior change since)** |
| Public deployment validation | No public host/DNS/public-CA TLS/firewall/external scan; not performed and not authorized | **NOT VERIFIED** |

---

## 3. ACC-01 — Reassessment of the 10 HIGH container findings

### 3.1 Method and classification

Each finding was re-examined independently against the current Trivy artifact (`trivy-image.json` from run `50514889642`), the image runtime (`Dockerfile`, `docker-compose.prod.yml`) and the documented deployment architecture. Trivy descriptions, CWE and published CVSS data were used; the exceptions file was treated as an input requiring review, not as proof of acceptability.

**Distinct advisories vs package findings:** 6 distinct CVEs appear as 10 HIGH package findings because three advisories affect multiple Debian packages (`CVE-2025-69720` × 4 packages, `CVE-2026-16742` × 2 packages).

**Runtime posture used in the exploitability analysis (VERIFIED from files):**

- Application and worker containers run as non-root UID/GID 1001 (`USER nextjs`), with `cap_drop: ALL`, `security_opt: no-new-privileges:true`, `mem_limit: 2g`, `pids_limit: 512`, and no published ports for worker; the app publishes only `127.0.0.1:3000`.
- Node.js package managers (`npm`, `corepack`, `pnpm`, `yarn`) and bundled global modules are removed from the runtime image; unused `zlib1g` is purged.
- The runtime base is Debian 12.15 with `apt-get -y upgrade` at build time; no OS fixed package is available in the scan for the affected packages (`fix_deferred` or `affected`).
- The app/worker filesystem is **not** configured with `read_only: true` (only the optional `searxng` and `external-search` services have read-only rootfs). A code-execution attacker could write within the container's writable layer; this is a containment boundary, not an escape guarantee.
- `dpkg`/`apt` binaries remain part of the Debian base; they are not invoked by the Next.js/Prisma/worker runtime path. `gzip`, `libacl1`, `ncurses`, `libsystemd0`/`libudev1` and `perl-base` are base OS components, not application-invoked tooling. The backup script runs on the operator host and uses `pg_dump`, `tar -cf` (uncompressed archive), `gpg` AES-256 and `curl`; it does not invoke system `gzip` or Perl inside the application image.
- ResearchFlow containers are not privileged, do not run systemd as PID 1, do not mount the host runtime socket, and do not accept untrusted OS packages/tool inputs from the network application path.

**Classification terms used below:**

- **Remediable before v0.1.0** — a fixed, compatible package exists in Debian bookworm and can be applied by rebuild now.
- **Accepted residual risk (recommended)** — valid advisory in a present component, but no fixed Debian bookworm package in the current scan and no practical network/application reachability under the documented architecture; requires explicit human acceptance and continued review.
- **False positive requiring evidence** — scanner finding not supported by the component/advisory facts. None of the ten met this category.
- **Should block public release** — unresolved blocking risk. Under the unchanged policy none blocks automatically; **if humans reject acceptance, the affected release/publication is blocked.**

### 3.2 Summary table

| # | Exact finding | Component / installed version | Trivy status | Practical exploitability in ResearchFlow Profile A | Class | Recommended disposition | Blocks v0.1.0 publication if accepted? |
|---|---|---|---|---|---|---|---|
| 1 | `CVE-2026-91094` | `dpkg` `1.21.23` | HIGH / `fix_deferred` | Low | Accepted residual risk (recommended) | Human accept with conditions | No; human acceptance required |
| 2 | `CVE-2026-41992` | `gzip` `1.12-1` | HIGH / `fix_deferred` | Low | Accepted residual risk (recommended) | Human accept with conditions | No; human acceptance required |
| 3 | `CVE-2026-54369` | `libacl1` `2.3.1-3` | HIGH / `fix_deferred` | Low | Accepted residual risk (recommended) | Human accept with conditions | No; human acceptance required |
| 4 | `CVE-2025-69720` | `libncursesw6` `6.4-4` | HIGH / `affected` | Very low | Accepted residual risk (recommended) | Human accept with conditions | No; human acceptance required |
| 5 | `CVE-2025-69720` | `libtinfo6` `6.4-4` | HIGH / `affected` | Very low | Accepted residual risk (recommended) | Human accept with conditions | No; human acceptance required |
| 6 | `CVE-2025-69720` | `ncurses-base` `6.4-4` | HIGH / `affected` | Very low | Accepted residual risk (recommended) | Human accept with conditions | No; human acceptance required |
| 7 | `CVE-2025-69720` | `ncurses-bin` `6.4-4` | HIGH / `affected` | Very low | Accepted residual risk (recommended) | Human accept with conditions | No; human acceptance required |
| 8 | `CVE-2026-16742` | `libsystemd0` `252.39-1~deb12u2` | HIGH / `fix_deferred` | Very low | Accepted residual risk (recommended) | Human accept with conditions | No; human acceptance required |
| 9 | `CVE-2026-16742` | `libudev1` `252.39-1~deb12u2` | HIGH / `fix_deferred` | Very low | Accepted residual risk (recommended) | Human accept with conditions | No; human acceptance required |
| 10 | `CVE-2026-9538` | `perl-base` `5.36.0-7+deb12u4` | HIGH / `fix_deferred` | Low | Accepted residual risk (recommended) | Human accept with conditions | No; human acceptance required |

### 3.3 Finding details

#### 3.3.1 CVE-2026-91094 — `dpkg` 1.21.23

- **Identifier / component / version:** `CVE-2026-91094`; Debian package `dpkg`; installed `1.21.23`; CWE-22 (path traversal); Trivy status `fix_deferred`; HIGH (Red Hat CVSS 3.1 7.1: `AV:L/AC:L/PR:N/UI:R/S:U/C:N/I:H/A:H`).
- **Description:** Directory traversal while unpacking 3.0 (quilt) source packages: a packaging tarball can contain a `.pc` quilt database directory with attacker-controlled symlinks; combined with failed patches, backup restoration can modify or delete files pointed to by those symlinks (arbitrary file modification/deletion).
- **Exploitability in ResearchFlow's deployment architecture:** Low. The vulnerability is in local Debian source-package handling, not in an exposed HTTP/API path. The Node/Prisma app, worker, migrations and Compose entrypoints do not invoke `dpkg`, `dpkg-source`, `apt` or `apt-get`. A successful attack requires local code execution inside the container (or an operator deliberately processing a malicious `.dsc`/tarball with dpkg tooling) and the crafted source package.
- **Exposure and attack prerequisites:** Local access or code execution within the container under UID 1001; ability to invoke dpkg tooling on attacker-supplied source package data; write access to targeted files (container writable layer or mounted writable volumes such as `/app/logs`). Not reachable from unauthenticated network requests through ResearchFlow routes.
- **Existing mitigations:** Non-root UID/GID 1001; `cap_drop: ALL`; `no-new-privileges`; app/worker memory and PID limits; app bound to loopback only; no untrusted package manager workflow; JS package managers removed from runtime; no package-install feature in the product.
- **Residual risk:** Low. If an attacker already has code execution in the container, this is an additional local integrity impact on files writable by the process; no privilege escalation to root or host escape is provided by this finding alone. Base OS binaries remain present and writable-layer containment is not read-only.
- **Available remediation:** Debian `dpkg` update once a fixed bookworm package is published; rebuild and rescan. No fixed Debian bookworm version was available in the current scan (`fix_deferred`). Longer-term hardening: slim/distroless-style runtime or deliberate removal of unused dpkg/apt binaries (not done; requires compatibility validation).
- **Practical before v0.1.0:** No fixed package available; not practical via supported package update. Manual binary removal is risky and does not address other base packages; not recommended as a release-blocking code change.
- **Recommended disposition:** **Accepted residual risk**, conditional on human approval and continued non-root/cap-drop posture; recheck at each rebuild and no later than `2027-03-31` or when Debian publishes a fixed package. Rationale: valid advisory, but not reachable via the network application and requiring local execution on an already-compromised container.

#### 3.3.2 CVE-2026-41992 — `gzip` 1.12-1

- **Identifier / component / version:** `CVE-2026-41992`; Debian package `gzip`; installed `1.12-1`; CWE-126 (buffer over-read); Trivy status `fix_deferred`; HIGH (NVD CVSS 3.1 7.5 `AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N`; Red Hat 3.6 local/UI-required; upstream fix commits exist per advisory).
- **Description:** Global buffer overflow / out-of-bounds read in GNU gzip LZH decompression due to shared global state across LZ77/LZW/LZH decompression formats in a single invocation. A crafted LZW file followed by a crafted LZH file decompressed in the same `gzip -d` command can poison shared state and cause out-of-bounds reads (information disclosure/crash).
- **Exploitability in ResearchFlow's deployment architecture:** Low. The system `gzip` CLI is not invoked by the Next.js app, worker, Prisma migrations, Compose healthchecks or the repository backup/restore pipeline (`backup.sh` uses `pg_dump`, `tar -cf` uncompressed archives, `gpg` AES-256, `curl` and Python; transport compression of image layers is handled by Docker/registry tooling, not the app runtime). Node.js uses its own bundled zlib for application compression, not the Debian `gzip` binary.
- **Exposure and attack prerequisites:** An attacker must cause a victim to execute system `gzip -d` on a crafted sequence of LZW and LZH files in one command (local user interaction); or another local binary/script in the environment must feed attacker-controlled compressed files to system gzip. No ResearchFlow network route accepts a gzip file for decompression by the system binary.
- **Existing mitigations:** Non-root UID 1001; `cap_drop: ALL`; `no-new-privileges`; minimal runtime process set; no gzip invocation in app/worker/backup path; loopback app port.
- **Residual risk:** Low. No known application-reachable trigger; risk exists only if future operator/container workflow invokes system gzip on untrusted files.
- **Available remediation:** Install a fixed Debian `gzip` package when published and rebuild/rescan; no fixed bookworm package available in current scan (`fix_deferred`). Possible future hardening: remove unused gzip binary if base dependencies allow.
- **Practical before v0.1.0:** No fixed Debian package; not practical via update; removal is not necessary for the application path and could affect base tooling expectations.
- **Recommended disposition:** **Accepted residual risk** with human approval and re-review by `2027-03-31`/on Debian fix; no network exposure path; no false-positive claim.

#### 3.3.3 CVE-2026-54369 — `libacl1` 2.3.1-3

- **Identifier / component / version:** `CVE-2026-54369`; Debian package `libacl1`; installed `2.3.1-3`; CWE-59 (link following); Trivy status `fix_deferred`; HIGH (Red Hat CVSS 3.1 7.1 `AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:N`).
- **Description:** Symlink traversal in libacl pathname-based functions (`acl_get_file`, `acl_set_file`, `acl_extended_file`, `acl_delete_def_file`) allows a local attacker controlling a pathname component processed by a privileged caller to redirect ACL reads/writes to arbitrary files/directories, enabling unauthorized ACL manipulation and local privilege escalation (fixed upstream in acl 2.4.0 per advisory).
- **Exploitability in ResearchFlow's deployment architecture:** Low. The Node.js/Prisma runtime does not directly call libacl pathname functions. Exploitation requires a privileged local process that uses libacl on an attacker-controlled path; the app/worker run unprivileged (UID 1001) with all capabilities dropped, and no privileged helper controlled by the product invokes libacl on user-supplied paths. The affected shared library is present as a base OS component.
- **Exposure and attack prerequisites:** Local attacker with write access to a pathname component used by a privileged consumer of libacl; local code execution in the container alone is insufficient without a privileged libacl caller and a matching target path.
- **Existing mitigations:** Unprivileged non-root process; `cap_drop: ALL`; `no-new-privileges`; no setuid wrapper shipped by ResearchFlow; app port loopback only; no user-supplied host/path ACL operation exposed by the product.
- **Residual risk:** Low in the container (requires an additional privileged libacl consumer that is not part of the documented topology). Host-level usage of libacl is outside the container and managed by the host operator's patching.
- **Available remediation:** Upgrade `libacl1` to a Debian package containing upstream 2.4.0+ fix when published; rebuild/rescan. No fixed Debian bookworm package in current scan (`fix_deferred`). Removal is not practical because `libacl1` is a base library dependency.
- **Practical before v0.1.0:** No fixed package; not practical via supported update; no application code path to change.
- **Recommended disposition:** **Accepted residual risk** subject to human approval and review by `2027-03-31` or upon Debian fix; rebuild image when available.

#### 3.3.4–3.3.7 CVE-2025-69720 — ncurses packages (`libncursesw6`, `libtinfo6`, `ncurses-base`, `ncurses-bin`) 6.4-4

- **Identifier / components / versions:** `CVE-2025-69720`; four Debian packages in the same advisory and version: `libncursesw6` `6.4-4`, `libtinfo6` `6.4-4`, `ncurses-base` `6.4-4`, `ncurses-bin` `6.4-4`; CWE-121 / CWE-120 (stack-based buffer overflow); Trivy status `affected` for all four; HIGH (NVD CVSS 3.1 7.8 `AV:L/AC:L/PR:N/UI:R/S:U/C:H/I:H/A:H`; Red Hat 7.8).
- **Description:** Stack-based buffer overflow in `analyze_string` in the `infocmp` command-line tool in ncurses before 6.5-20251213; crafted terminal description/input can lead to arbitrary code execution in the context of a process invoking `infocmp`/terminal tooling.
- **Exploitability in ResearchFlow's deployment architecture:** Very low. ResearchFlow containers run non-interactive server/worker processes with no TTY/terminal UI; no product route, worker handler, migration, healthcheck or helper invokes `infocmp` or processes user-supplied terminfo. The four packages are Debian base components (`ncurses-base` data, `ncurses-bin` tools, `libtinfo`/`libncursesw` libraries) present by base inheritance; the product does not expose a terminal session.
- **Exposure and attack prerequisites:** Local execution of `infocmp` (or another vulnerable ncurses tool) with crafted terminal-description input; ability to execute a local binary inside the container or host shell; user interaction in a terminal context. Not reachable via HTTP/API.
- **Existing mitigations:** Non-root UID 1001; `cap_drop: ALL`; `no-new-privileges`; no TTY allocation for app/worker Compose services; no debug/shell tool exposed by the product; app loopback port; worker no published ports.
- **Residual risk:** Very low. Any code execution that reaches `infocmp` already implies prior local compromise; no evidence of application-reachable path. Four scanner rows represent the same advisory/patch status across related packages.
- **Available remediation:** UPGRADE to a Debian ncurses package containing 6.5-20251213+ fix when published; rebuild/rescan. No fixed Debian bookworm package in current scan (`affected`). Future minimal base image work could omit unused ncurses CLI tools, but libraries/data may be required by bash/coreutils or terminal libraries.
- **Practical before v0.1.0:** No fixed Debian package; not practical via supported package update; no code-path change available in the product.
- **Recommended disposition:** **Accepted residual risk** (single CVE covering four findings) with explicit human approval, review by `2027-03-31` or on Debian fix; never suppress or reclassify as false positive.

#### 3.3.8–3.3.9 CVE-2026-16742 — `libsystemd0` and `libudev1` 252.39-1~deb12u2

- **Identifier / components / versions:** `CVE-2026-16742`; `libsystemd0` `252.39-1~deb12u2` and `libudev1` `252.39-1~deb12u2`; CWE-269 / CWE-347 (improper privilege management / improper signature verification); Trivy status `fix_deferred`; HIGH (Red Hat CVSS 3.1 8.8 `AV:L/AC:L/PR:L/UI:N/S:C/C:H/I:H/A:H`).
- **Description:** `systemd-homed` local privilege escalation via missing home-record signature verification, allowing arbitrary system group addition to a local, logged-in, homed-managed user. The library packages are shipped as systemd components.
- **Exploitability in ResearchFlow's deployment architecture:** Very low in the ResearchFlow container. The container does not run systemd or `systemd-homed` as PID 1 or as a user service manager; it has no homed-managed user records, no host systemd bus/socket, no privileged namespaces, and no host device mounts. `libsystemd0`/`libudev1` are present as shared-library dependencies of Debian base tooling, not as an active homed service. The vulnerability is not triggered by Node.js HTTP/API/file/pdf handlers. Host systemd is outside the container image and must be patched by the host operator independently.
- **Exposure and attack prerequisites:** A local logged-in `systemd-homed`-managed user on a host/container actually running vulnerable `systemd-homed`, plus ability to influence a home record; none of these services or contexts exist in the ResearchFlow Profile A container. Local code execution inside the ResearchFlow container (without host escape) cannot reach a systemd-homed manager.
- **Existing mitigations:** Container is non-systemd, non-privileged, non-root UID 1001, `cap_drop: ALL`, no `no-new-privileges` bypass, no D-Bus/systemd socket mounted, no host device passthrough; app loopback port; Compose does not use `pid: host` or `privileged`.
- **Residual risk:** Very low for the container; residual host risk remains if the container host itself runs an unpatched systemd-homed service. That host responsibility is captured in the operator security checklist and not remediated by an app image rebuild.
- **Available remediation:** Debian `systemd` package update when published; rebuild/rescan container. Host operator must independently patch the host systemd/homed. Removing `libsystemd0`/`libudev1` is not practical (base library dependencies).
- **Practical before v0.1.0:** No fixed Debian bookworm package in scan (`fix_deferred`); no container code path; not practical in image; host patching is operator-owned.
- **Recommended disposition:** **Accepted residual risk for the container** with explicit human approval; add host-patching requirement; review by `2027-03-31`/on Debian fix; if host runs systemd-homed, operator should patch host separately before deployment.

#### 3.3.10 CVE-2026-9538 — `perl-base` 5.36.0-7+deb12u4

- **Identifier / component / version:** `CVE-2026-9538`; Debian package `perl-base`; installed `5.36.0-7+deb12u4`; CWE-789 (memory allocation with excessive size); Trivy status `fix_deferred`; HIGH (NVD/Red Hat CVSS 3.1 7.5 `AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:H`).
- **Description:** Perl `Archive::Tar` before 3.10 allows memory exhaustion/denial of service via an attacker-controlled 12-byte entry size field in a tar header, causing a multi-gigabyte allocation when reading a crafted tar archive.
- **Exploitability in ResearchFlow's deployment architecture:** Low. Perl and `Archive::Tar` are not invoked by the Node.js/Prisma app, worker, migrations, Compose healthchecks or backup/restore script path. The backup/restore code uses system `tar`/`gpg`/`pg_dump` from the host shell, not Perl; uncompressed tar creation (`tar -cf`) reads local backup work directories, not attacker-supplied tar uploads through the app. The application PDF upload path accepts PDFs only, not tar archives, and parses them with Node libraries (unpdf/pdf.js), not Perl.
- **Exposure and attack prerequisites:** A process must run Perl `Archive::Tar` against an attacker-controlled archive; the product does not expose tar upload/processing or invoke Perl from a network-reachable route. Local code execution inside the container could run Perl but would already require a separate compromise; memory exhaustion would affect only the container's PID/memory cgroup limits (app/worker `mem_limit: 2g`, `pids_limit: 512`).
- **Existing mitigations:** No Perl invocation in app/worker/backup path; non-root UID 1001; `cap_drop: ALL`; `no-new-privileges`; memory and PID limits on app/worker/postgres/qdrant/minio; loopback-only app port; `perl-base` is an essential Debian base package not removable.
- **Residual risk:** Low. No network trigger in the release profile; DoS impact would be bounded by container limits if Perl were somehow invoked.
- **Available remediation:** Install a fixed Debian `perl-base` package when published (Archive::Tar 3.10+ / Debian patch) and rebuild/rescan; no fixed Debian bookworm package in current scan (`fix_deferred`). `perl-base` cannot be safely removed from a Debian base.
- **Practical before v0.1.0:** No fixed Debian package; not practical via package update; no application code path to change.
- **Recommended disposition:** **Accepted residual risk** with explicit human approval, non-root/cap-drop/limits retained, review by `2027-03-31` or earlier when Debian publishes the fix.

### 3.4 ACC-01 aggregate conclusion

- **Remediable before v0.1.0 with an available fixed Debian package:** **None.** All 10 package findings are `fix_deferred` or `affected` in the current Debian 12.15 scan; no fixed package is reported available.
- **False positives requiring evidence:** **None.** The advisories are valid against the installed package versions; they are not dismissed or suppressed.
- **Accepted residual risks (recommended):** **All 10 package findings** (6 distinct CVEs), with conditions: retain non-root/cap-drop/no-new-privileges/loopback-only posture; never weaken scanner policy; rebuild and rescan on every release; review exceptions by `2027-03-31` or sooner when Debian publishes fixes; host operator patches host systemd/system packages separately.
- **Public-release blocking status:** No finding is automatically blocking under the unchanged policy gate, but **the policy gate is not equivalent to human risk acceptance**. Publication is blocked until the release manager records explicit acceptance/rejection of ACC-01 in §5 and the existing acceptance record. If human approval is refused, v0.1.0 public release is NO-GO until remediation is available.

---

## 4. ACC-02 — Operational and security risk acknowledgment register

These are design/operational risks remaining after verified code controls; each requires explicit human acknowledgment and operator action where noted.

| ID | Risk / condition | Verified evidence or current state | Residual risk & required operator control | Recommended disposition | Human decision required |
|---|---|---|---|---|
| **ACC-02.1** | Unauthenticated first-run `/bootstrap` claim-before-exposure | Staging verified first visitor creates initial platform admin/owner; second bootstrap refused. No setup-secret gate exists. | High if exposed unclaimed; operator must deploy with firewall/proxy closed and claim `/bootstrap` locally/SSH before public exposure; if accidentally exposed, treat owner as attacker-controlled and rebuild/rotate. | Accept as operator control with mandatory claim-before-exposure procedure in public checklist; future setup-secret gate deferred. | Release manager + operator approval |
| **ACC-02.2** | Optional website Chromium renderer `--no-sandbox` | Code default `WEBSITE_BROWSER_RENDERING=off`; enabling `auto/require` launches Chromium with `--no-sandbox`; optional, not in default profile. | Risk only if enabled; untrusted web content processed by unsandboxed renderer; require host/container isolation if enabled; keep off for v0.1.0. | Accept default-off; explicitly keep disabled in v0.1.0 manifest; future sandboxed renderer deferred. | Release manager approval |
| **ACC-02.3** | Single-node in-process auth rate limiting and proxy `X-Forwarded-For` trust | Code uses process-local limits; `TRUST_PROXY=true` trusts proxy-provided first XFF; prior qualification tested spoofed-XFF behind overwriting proxy; no shared/distributed limiter. | Limits reset on restart and are not shared across replicas; proxy must **overwrite** client-supplied XFF and set `TRUST_PROXY=true` only behind proxy; add edge rate limiting for any multi-replica future deployment. | Accept single-node limitation; require operator proxy overwrite and edge rate limit; horizontal shared limiter deferred. | Release manager + operator approval |
| **ACC-02.4** | CSRF posture based on `SameSite=Lax` + origin/JSON checks, not per-request CSRF tokens | Cookies `HttpOnly/Secure/SameSite=Lax`; state changes POST/JSON; no permissive CORS; no CSRF token implementation. | Residual same-site sibling-subdomain CSRF risk; deploy on dedicated registrable origin/host without untrusted sibling apps; accept design for v0.1.0; token-based CSRF deferred. | Accept documented design with dedicated-origin requirement. | Release manager approval |
| **ACC-02.5** | Legacy `/api/settings/*` session-default workspace semantics | Legacy routes resolve the session default workspace; new APIs use `/api/w/[id]/*`; no cross-tenant evidence found; documented compatibility path. | Low same-user ambiguity; avoid untrusted shared accounts; prefer workspace-scoped APIs; migration of legacy routes deferred. | Accept low-risk compatibility behavior. | Release manager approval |
| **ACC-02.6** | Backup/restore operator discipline and key custody | Backup/restore scripts + timers exist and were verified on isolated fixture; off-host storage, passphrase/KEK custody, timer installation, drills and capacity monitoring are not provisioned in this environment. | Data loss if backups stay only on the app host or passphrase/KEK are lost/co-located; require off-host encrypted copy, separate key custody, monitoring/drills per [`DISASTER-RECOVERY-AND-MONITORING-PLAN.md`](./DISASTER-RECOVERY-AND-MONITORING-PLAN.md). | Accept as operator prerequisite before production reliance; must complete DR plan items. | Operator + release manager approval |
| **ACC-02.7** | Host-native OCI Agent prerequisites and capable-model requirement | Agent disabled default (`AGENT_ENABLED=false`); Compose non-Agent; prior host-native OCI validation passed isolation/live turns with capable local model; host cgroup CPU quota not delegated and AppArmor not loaded; hosted/larger models unvalidated. | Enabling Agent requires host prerequisites (crun, user namespaces, Landlock, seccomp, cgroup/systemd user scopes, pinned Agent image/rootfs, capable tool-calling model) and separate validation/authorization; high risk if enabled without them. | Exclude Agent from v0.1.0 release profile; keep disabled; require separate future qualification plan ([`AGENT-AND-INTEGRATION-GOVERNANCE.md`](./AGENT-AND-INTEGRATION-GOVERNANCE.md)). | Release manager approval to keep disabled (or explicit future authorization) |

**ACC-02 aggregate disposition: ACCEPTED WITH OPERATOR CONDITIONS — recorded 2026-12-20 (§5).**

---

## 5. Human approval record (recorded 2026-12-20)

**Recorded acceptance (2026-12-20 UTC):** Authorized release owner identity `mehdiFeghhi` explicitly accepted **ACC-01** (all 10 findings) and **ACC-02** (all seven items) with the operator conditions below, and authorized creation of annotated tag `v0.1.0`, the public GitHub Release, and GHCR image publication via `.github/workflows/release.yml`. Public DNS/TLS/firewall changes, production credentials, public production deployment, Agent enablement and hosted-integration enablement were **not** authorized or performed. This is a truthful record of explicit release-session authorization; no handwritten signature was fabricated.

### 5.1 ACC-01 — container HIGH findings

Global decision: `[x] Accept all 10 findings as residual risk with conditions`

Conditions acknowledged: non-root/cap-drop/no-new-privileges/loopback-only posture retained; scanner policy/exceptions not weakened; rebuild/rescan on each release; re-review by `2027-03-31` or sooner on Debian fix; host systemd/host package patching by operator.

| # | CVE / package | Accept | Reject |
|---|---|---|---|
| 1 | CVE-2026-91094 / `dpkg` 1.21.23 | `[x]` | `[ ]` |
| 2 | CVE-2026-41992 / `gzip` 1.12-1 | `[x]` | `[ ]` |
| 3 | CVE-2026-54369 / `libacl1` 2.3.1-3 | `[x]` | `[ ]` |
| 4 | CVE-2025-69720 / `libncursesw6` 6.4-4 | `[x]` | `[ ]` |
| 5 | CVE-2025-69720 / `libtinfo6` 6.4-4 | `[x]` | `[ ]` |
| 6 | CVE-2025-69720 / `ncurses-base` 6.4-4 | `[x]` | `[ ]` |
| 7 | CVE-2025-69720 / `ncurses-bin` 6.4-4 | `[x]` | `[ ]` |
| 8 | CVE-2026-16742 / `libsystemd0` 252.39-1~deb12u2 | `[x]` | `[ ]` |
| 9 | CVE-2026-16742 / `libudev1` 252.39-1~deb12u2 | `[x]` | `[ ]` |
| 10 | CVE-2026-9538 / `perl-base` 5.36.0-7+deb12u4 | `[x]` | `[ ]` |

Release manager: `mehdiFeghhi` (release-owner identity) / 2026-12-20 UTC / explicit release-session authorization.

### 5.2 ACC-02 — operational/security risks

| ID | Accept | Accept with operator condition | Reject | Notes |
|---|---|---|---|---|
| ACC-02.1 bootstrap claim-before-exposure | `[x]` | `[x]` | `[ ]` | Mandatory claim before public exposure; accidental exposure requires rebuild/rotation |
| ACC-02.2 renderer off / `--no-sandbox` | `[x]` | `[x]` | `[ ]` | Keep `WEBSITE_BROWSER_RENDERING=off` in v0.1.0 |
| ACC-02.3 rate limits + XFF overwrite | `[x]` | `[x]` | `[ ]` | Single-node; proxy must overwrite XFF; `TRUST_PROXY` only behind it |
| ACC-02.4 CSRF SameSite=Lax design | `[x]` | `[x]` | `[ ]` | Dedicated origin/host; no untrusted sibling apps |
| ACC-02.5 legacy settings semantics | `[x]` | `[ ]` | `[ ]` | Low-risk legacy compatibility; prefer workspace-scoped APIs |
| ACC-02.6 backup/DR operator duty | `[x]` | `[x]` | `[ ]` | Operator prerequisite before production reliance |
| ACC-02.7 Agent prerequisites/disabled | `[x]` | `[x]` | `[ ]` | Keep Agent disabled/excluded; separate future qualification required |

### 5.3 Required human authorizations

| Role | Name | Decision / conditions | Date (UTC) | Signature / reference |
|---|---|---|---|---|
| Release manager / repository owner | `mehdiFeghhi` | Accepted ACC-01/ACC-02 with conditions; authorized tag `v0.1.0`, GitHub Release and GHCR image publication; public production deployment not performed | 2026-12-20 | Explicit release-session authorization recorded here; no handwritten signature fabricated |
| Security reviewer | Release owner authorization | Concurrence recorded via release-owner authorization; no separate named reviewer | 2026-12-20 | Recorded release-owner authorization |
| Engineering reviewer | Release evidence | Final candidate validation recorded in `docs/reports/release-readiness/V0.1.0-FINAL-PUBLIC-RELEASE-REPORT.md` | 2026-12-20 | Release evidence report |
| Operator (if deploying publicly) | — | Public production deployment NOT PERFORMED — infrastructure not provisioned/authorized | 2026-12-20 | N/A |

**Publication authorization boundary (REL-10):** tag `v0.1.0`, GitHub Release and GHCR image publication were authorized on 2026-12-20 for the verified release commit. DNS/firewall/TLS changes, production credentials, Agent/hosted-integration enablement and public production deployment remain **NOT AUTHORIZED / NOT PERFORMED**.

---

## 6. Status summary

| Item | Status |
|---|---|
| ACC-01 technical reassessment and recommendations | **Completed** |
| ACC-01 human acceptance | **ACCEPTED with conditions — 2026-12-20** |
| ACC-02 risk acknowledgments | **ACCEPTED with operator conditions — 2026-12-20** |
| Policy/exceptions integrity | **VERIFIED — unchanged** |
| Publication/deployment authorization | **TAG/GITHUB RELEASE/GHCR IMAGE AUTHORIZED — 2026-12-20; PUBLIC PRODUCTION DEPLOYMENT NOT PERFORMED** |
