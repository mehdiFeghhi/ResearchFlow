# M1 — Container Security Report

> **Historical M1 report (2026-12-17).** Current-main scan evidence (run `50417764413`, image ID `sha256:1063a5c3…fb910`, 0 CRITICAL/10 unchanged owned HIGH exceptions/0 blocking) and pending explicit acceptance are in [`V0.1.0-RELEASE-VALIDATION-REPORT.md`](../release/V0.1.0-RELEASE-VALIDATION-REPORT.md) and [`V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md`](../release/V0.1.0-RELEASE-MANAGER-ACCEPTANCE.md). Historical evidence below is preserved.

**Report date:** 2026-12-17
**Final integrated code candidate:** `f94316aaa232cdd917182b211509acb603f787a1` (`main` after PR #40; application code identical to `062aae44af4a05e8c7eda91f6d234eb656378bdb`, PR #40 changed only the Qdrant image and Deployment smoke workflow)
**Scope:** production application image (`Dockerfile`), Compose service images and the enforceable vulnerability policy gate. No `v0.1.0` tag, GHCR publication or production deployment was created in M1.

## 1. Tested image identity

| Item | Value |
|---|---|
| Local/Compose RC tag | `researchflow-app:0.1.0-rc.1` |
| Built image ID | `sha256:0a411d7581a89d5d36c36a73c16b56dece024c2b298e281fe2fc430055c106d9` |
| Local RepoDigest recorded by Trivy | `researchflow-app@sha256:0a411d7581a89d5d36c36a73c16b56dece024c2b298e281fe2fc430055c106d9` |
| Publication image/digest | **Not published in M1.** The prepared release workflow targets `ghcr.io/<owner>/researchflow-app:0.1.0` and records the actual GHCR `RepoDigest` only when a future release is explicitly authorised and published. |
| CI run / job | Final `main` Deployment smoke run `49934194604`, job `Build, SBOM and scan the application image` (success) |
| Retained artifacts | `image-scan` artifact `17062956085`: `trivy-image.json`, `image-scan-summary.txt`, `image-id.txt`, `researchflow-app.spdx.json`; SBOM artifact `17061059157` |
| OS | Debian 12.15 (bookworm) |
| Image verification | CI verifies `docker image inspect --format '{{.Id}}' researchflow-app:0.1.0-rc.1` equals `image-id.txt`; the Trivy `Metadata.ImageID` matches the recorded image ID |

A clean rerun in this phase also verified the same policy result on PR #40 (`49931730520`, image ID `sha256:5927ad400cafe28975ebabea8944bf11d4a13f2f9d56c32b7c06e9d5bb97ad82`); the final `main` run above is the authoritative artifact for the integrated candidate.

## 2. Scanner and scan scope

| Item | Value |
|---|---|
| Scanner | Trivy `0.70.0`, invoked by `aquasecurity/trivy-action@ed142fd0673e97e23eac54620cfb913e5ce36c25` (v0.36.0) |
| Severity scope | `CRITICAL,HIGH` |
| Unfixed findings | Included (`ignore-unfixed: false`) |
| Scan timestamp | `2026-12-16T23:46:52.222519978Z` (Trivy JSON `CreatedAt`) |
| Vulnerability database | Refreshed by the Trivy action at scan time; the CI log records the cache key `trivy-2026-12-16`. The action/JSON does not emit the exact vulnerability-DB semver/tag into the retained artifact — that metadata gap is recorded here rather than fabricated. |
| Policy input | `deploy/security/image-scan-exceptions.json` (`schemaVersion: 1`, 10 finding-specific entries) |
| Policy evaluator | `deploy/scripts/check_image_vulns.py` |

**Severity counts (CRITICAL/HIGH scan scope):** CRITICAL **0**, HIGH **10**. MEDIUM and LOW findings were not collected by this CI scan (severity filter is CRITICAL,HIGH); no MEDIUM/LOW count is claimed.

**Policy result:** `PASS` — findings `CRITICAL=0 HIGH=10`, accepted HIGH exceptions `10`, blocking findings `0`.

## 3. Finding disposition

Critical findings are zero; every remaining HIGH finding is matched by exactly one active, finding-specific exception. Each entry below is accepted risk (not resolved), has owner `release-manager`, justification, and `reviewBy: 2027-03-31`.

| CVE / advisory | Package | Installed version | Debian status | Owner | Review by | Justification / runtime reachability |
|---|---|---|---|---|---|---|
| CVE-2026-91094 | `dpkg` | `1.21.23` | `fix_deferred` | release-manager | 2027-03-31 | Debian bookworm has no fixed dpkg release; runtime image does not invoke dpkg/apt after build; app runs non-root with `cap_drop: ALL`. |
| CVE-2026-41992 | `gzip` | `1.12-1` | `fix_deferred` | release-manager | 2027-03-31 | No fixed gzip release; gzip is not invoked by the Node/Prisma app or worker runtime path; non-root with `cap_drop: ALL`. |
| CVE-2026-54369 | `libacl1` | `2.3.1-3` | `fix_deferred` | release-manager | 2027-03-31 | No fixed libacl1 release; Node/Prisma runtime does not call libacl APIs directly; non-root with `cap_drop: ALL`. |
| CVE-2025-69720 | `libncursesw6` | `6.4-4` | `affected` | release-manager | 2027-03-31 | Bookworm marks ncurses affected with no fixed release; server/worker uses no interactive terminal UI; non-root with `cap_drop: ALL`. |
| CVE-2025-69720 | `libtinfo6` | `6.4-4` | `affected` | release-manager | 2027-03-31 | Same ncurses/no-interactive-terminal rationale; non-root with `cap_drop: ALL`. |
| CVE-2025-69720 | `ncurses-base` | `6.4-4` | `affected` | release-manager | 2027-03-31 | Same ncurses/no-interactive-terminal rationale; non-root with `cap_drop: ALL`. |
| CVE-2025-69720 | `ncurses-bin` | `6.4-4` | `affected` | release-manager | 2027-03-31 | Same ncurses/no-interactive-terminal rationale; non-root with `cap_drop: ALL`. |
| CVE-2026-16742 | `libsystemd0` | `252.39-1~deb12u2` | `fix_deferred` | release-manager | 2027-03-31 | No fixed systemd release; systemd-homed/AppArmor surface is outside this non-systemd container runtime; non-root with `cap_drop: ALL`. |
| CVE-2026-16742 | `libudev1` | `252.39-1~deb12u2` | `fix_deferred` | release-manager | 2027-03-31 | Same non-systemd/non-root rationale; `cap_drop: ALL`. |
| CVE-2026-9538 | `perl-base` | `5.36.0-7+deb12u4` | `fix_deferred` | release-manager | 2027-03-31 | No fixed perl-base release; Perl `Archive::Tar` is not reachable from the Node/Prisma app/worker path; non-root with `cap_drop: ALL`. |

No exception is expired at the report date (all `2027-03-31`), no exception is ownerless, and no exception targets a CRITICAL finding. The policy evaluator also reports unused exceptions (none in this scan).

## 4. Image hardening implemented

- **Multi-stage runtime image:** builder (full dependencies + Next.js production build), `prod-deps` (production-only dependencies + Prisma Client generation with OpenSSL), and minimal runtime copying only production node_modules/build output.
- **Package managers removed from runtime:** no `npm`, `corepack`, `pnpm` or `yarn` in the final runtime; Compose invokes Prisma CLI and the worker through Node directly. `prisma` and `tsx` are production dependencies because they execute in the shared runtime image.
- **OS patching/minimization:** runtime runs `apt-get upgrade` and installs only the needed runtime packages (`ca-certificates`, `openssl`, `procps`); the unused `zlib1g` package (CVE-2023-45853 `will_not_fix`) is purged rather than suppressed. Fixed Debian HIGH findings from the baseline scan are eliminated.
- **Runtime privileges:** non-root UID/GID `1001`, Compose `cap_drop: ALL`, `no-new-privileges:true`, memory/PID limits, app bound to `127.0.0.1:3000` only, worker has no published ports, healthcheck defined.
- **Base image:** runtime from the digest-pinned official Node 22 bookworm-slim image via the public ECR mirror (`public.ecr.aws/docker/library/node:22-bookworm-slim@sha256:bb1bfa8e…04e27070`).

## 5. Enforceable gate and CI blocking behavior

`deploy/scripts/check_image_vulns.py` is enforced in both `deploy-smoke.yml` and the prepared `release.yml`:

- **CRITICAL findings always fail** the job and cannot be excepted (the policy rejects CRITICAL exceptions).
- **HIGH findings block** unless an exception exactly matches vulnerability ID + package (optional installed version) and contains a non-empty owner, justification, and unexpired `reviewBy` date; invalid/expired/ownerless input fails closed.
- CI records the built image ID, generates the SPDX SBOM with Syft/Anchore action, scans with unfixed findings included, verifies the scanned tag resolves to the built image ID, and uploads the SBOM, Trivy JSON, policy summary and image ID on success or failure.
- Policy evaluator unit tests: `python3 -m unittest discover -s deploy/scripts -p 'test_*.py' -v` — **6 tests passed**.
- Re-running the policy locally against the final `main` artifact returned exit 0 with the same `0 CRITICAL / 10 accepted HIGH / 0 blocking` disposition.

## 6. Compose / Qdrant companion fix

PR #40 corrected the pinned-source Qdrant image used by Compose and Deployment smoke: the v1.20.3 GNU release asset requires glibc 2.43 while Debian bookworm ships glibc 2.36, so the initial workaround exited at startup. The image now uses the official **static-pie musl** release asset (`qdrant-x86_64-unknown-linux-musl.tar.gz`) with SHA-256 `3d0dc4b50492afa37fb4657a605211e86c8e4c9ba53f31161f72ed5c60fc24a2` verified against GitHub release metadata, ECR Debian base, non-root UID 10001, owned `/qdrant/storage` and `/qdrant/snapshots`, `cap_drop: ALL` and `no-new-privileges`. Deployment smoke now waits for Qdrant health and probes authenticated `/readyz` before applying migrations. PR #40 run `49931730520` logged `attempt 4: qdrant healthy` and `all shards are ready`; the final `main` run `49934194604` passed the same gate.

The app-image Trivy policy does not scan Qdrant/MinIO/embedding/Hermes service images; that remains a documented CI coverage limitation (`docs/engineering/CI_CD_POLICY.md`).

## 7. Limitations and accepted risks

- **Accepted:** the 10 Debian HIGH findings above remain accepted risks until Debian publishes fixes or the exception review date (`2027-03-31`); they are not claimed resolved.
- **Scan scope:** CI scans only CRITICAL/HIGH; MEDIUM/LOW counts are not produced or claimed.
- **DB version provenance:** the exact Trivy vulnerability-DB tag is not emitted into the retained artifact/log; refresh date/cache key (`2026-12-16`) and scan timestamp are recorded.
- **Publication digest:** no GHCR image or immutable publication digest exists in M1; the image ID is the locally built and scanned identity for `researchflow-app:0.1.0-rc.1`.
- **Local Docker:** Docker was unavailable on the validation host; Compose build/scan/smoke were executed by required CI workflows.

## 8. Evidence references

- `Dockerfile`, `.dockerignore`, `docker-compose.prod.yml`, `deploy/qdrant/Dockerfile`
- `deploy/scripts/check_image_vulns.py`, `deploy/scripts/test_check_image_vulns.py`, `deploy/security/image-scan-exceptions.json`
- `.github/workflows/deploy-smoke.yml`, `.github/workflows/release.yml`
- GitHub Actions: final `main` CI `49934194602`, CodeQL `49934194520`, Deployment smoke `49934194604`; PR #40 runs `49931730385` / `49931730624` / `49931730520`
- `docs/engineering/CONTAINER_GOVERNANCE.md`, `docs/security/M1-DEPENDENCY-SECURITY-REPORT.md`, `docs/release/M1-FINAL-REGRESSION-REPORT.md`
