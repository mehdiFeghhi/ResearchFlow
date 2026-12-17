# M1 — Dependency Security Report

**Report date:** 2026-12-17
**Final integrated code candidate:** `f94316aaa232cdd917182b211509acb603f787a1`
**Scope:** production Node.js dependency audit, Prisma tooling advisory disposition, locked override versions, runtime dependency surface and remaining dependency/supply-chain gaps.

## 1. Production dependency audit

Command executed on the final code tree:

```bash
pnpm audit --prod --audit-level high
pnpm audit --prod --json
```

Result:

- `pnpm audit --prod --audit-level high`: exit code **0**, output `No known vulnerabilities found`.
- `pnpm audit --prod --json` metadata: **353** total production dependencies (`devDependencies: 0` in the production query), vulnerabilities: `info: 0, low: 0, moderate: 0, high: 0, critical: 0`, **0 advisories**.
- CI enforces the same production audit in the `Static checks and standard tests` required job.

## 2. Prisma advisory disposition

Prior audit evidence (recorded in the M1 plan and dependency governance) identified two High advisories in Prisma CLI/tooling transitive dependencies:

- `deepmerge-ts` **7.1.5** — CVE-2026-40345
- `effect` **3.21.0** — CVE-2026-121707

Both entered through Prisma 6.19.3 tooling (`@prisma/config` / `@prisma/client` / `prisma` underneath `@prisma/client` consumers), not through direct application imports.

**Remediation (merged in PR #36):** root `package.json` pnpm overrides pin patched versions. The **actual merged override and lockfile versions** were verified in `package.json` and `pnpm-lock.yaml`:

```json
"overrides": {
  "deepmerge-ts": "8.0.2",
  "effect": "3.22.1"
}
```

`effect` resolves to **3.22.1** in the merged lockfile (not 3.22.2); `deepmerge-ts` resolves to **8.0.2**. Both are the patched versions used by the final image and audit; no package in the production graph resolves to the older vulnerable versions.

### Dependency paths

`pnpm why --prod` on the final tree:

```text
deepmerge-ts@8.0.2
└─┬ @prisma/config@6.19.3
  └─┬ prisma@6.19.3
    ├── @paper-viewer/db (dependencies)
    └─┬ @prisma/client@6.19.3
      ├── @paper-viewer/db (dependencies)
      └── @paper-viewer/web (dependencies)

effect@3.22.1
└─┬ @prisma/config@6.19.3
  └─┬ prisma@6.19.3
    ├── @paper-viewer/db (dependencies)
    └─┬ @prisma/client@6.19.3
      ├── @paper-viewer/db (dependencies)
      └── @paper-viewer/web (dependencies)
```

`prisma` and `tsx` are production dependencies because the hardened shared runtime image invokes Prisma CLI and the worker directly with Node (no npm/corepack/pnpm in the runtime). The multi-stage build installs only production dependencies in the runtime stage.

### Compatibility verification on the final candidate

- `pnpm install --frozen-lockfile`: PASS.
- `pnpm db:generate`: PASS.
- `prisma validate --schema prisma/schema.prisma`: schema valid.
- Fresh disposable PostgreSQL 16 migration deploy: **82 migrations applied, 0 failed, no schema drift**.
- Upgrade rehearsal from baseline 80 migrations to 82: **fixture preserved, 0 failed, drift none**.
- Full DB-gated suites: `packages/db` **33 files / 315 tests passed**; `apps/web` **266 files passed / 6 skipped, 2,359 tests passed / 21 skipped**.
- Production Next.js build: PASS.
- Application image build/scan/SBOM policy: PASS (0 CRITICAL; 10 owned HIGH base-OS exceptions in the separate container report).
- `pnpm audit --prod --audit-level high`: clean (0 advisories).

## 3. Runtime dependency surface and supply chain

- **Node.js runtime:** Node 22 in CI/production image; local validation used Node v24.13.0; pnpm 10.30.3 for builds only. Frozen lockfile in CI/build.
- **Production image:** multi-stage build removes devDependencies and package managers from the final runtime; scans show no npm/corepack/pnpm tooling finding.
- **Python plugin:** `services/hermes-plugin` 1.4.0 has no third-party runtime dependencies (stdlib only); contract tests 11 OK (1 skipped).
- **Hermes runtime:** upstream v1.0.0 pinned to commit `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`; offline deterministic OCI build locks Python 3.14.0, plugin/tool metadata and image digests; manifest/lock tests 8 passed and first/second/committed build locks are byte-identical.
- **GitHub Actions:** pinned to immutable commit SHAs; checkouts disable persisted credentials.
- **External service images:** Qdrant v1.20.3 is built from the official static musl release asset with SHA-256 `3d0dc4b50492afa37fb4657a605211e86c8e4c9ba53f31161f72ed5c60fc24a2` verified from release metadata (PR #40). The application base Node image is digest-pinned. SearXNG is tag+digest pinned.
- **Repository security controls (verified via GitHub API in this milestone):** Dependabot security updates, secret scanning/push protection, private vulnerability reporting and CodeQL are enabled; no open code-scanning alerts were reported. A committed `.github/dependabot.yml` is not present.

## 4. Remaining accepted risks / gaps

These are documented limitations, not claimed resolved:

1. **Embedding service Python requirements** remain version ranges rather than a full hash-pinned lock; real BGE-M3 inference is opt-in and not exercised live in CI (fake-embedder contract tests 25 OK / 4 skipped).
2. **Service base-image digest gaps:** embedding Python base, MinIO builder bases and PostgreSQL tag are pinned by tag/release but not all by immutable digest. Qdrant uses a SHA-256-pinned release asset built on a Debian point-release tag; Hermes image is deterministic/lock-pinned.
3. **Optional integration coverage:** paid hosted LLM providers, live email delivery, SearXNG/external search and real embedding inference remain operator/environment-dependent and were not live-validated in M1. Local Ollama was live-validated through the production OCI path with `num_ctx=16384` (and truthfully failed with `empty_final_answer` at 4096).
4. **Dependency automation:** no committed `dependabot.yml`; server-side Dependabot security updates are enabled. Secret-scanning non-provider patterns/validity checks remain optional future hardening.
5. **Container base HIGH advisories:** ten unfixed Debian package HIGH findings remain accepted risks with owner/expiry (`2027-03-31`) in `deploy/security/image-scan-exceptions.json`; see `docs/security/M1-CONTAINER-SECURITY-REPORT.md`.

## 5. Evidence references

- `package.json`, `pnpm-lock.yaml`
- `.github/workflows/ci.yml` (`pnpm audit --prod --audit-level high`)
- `docs/engineering/DEPENDENCY_GOVERNANCE.md`
- `docs/release/M1-FINAL-REGRESSION-REPORT.md`, `docs/security/M1-CONTAINER-SECURITY-REPORT.md`
- Final `main` CI run `49934194602` (Static checks and standard tests: success)
- Local final-candidate logs in `/home/mehd/.cache/m1-finalmain-audit.log` (audit), `m1-final2-db-packages.log`, `m1-final2-db-web.log`, `m1-final2-upgrade.log`
