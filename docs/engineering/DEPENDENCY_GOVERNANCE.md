# Dependency Governance

**Status:** Active policy
**Owner:** Repository maintainers
**Last audited:** 2026-12-13
**Baseline:** `main` @ `b085c72df9a044977643726d9e5e498432d80ade`
**Audit tooling:** `pnpm audit` against the configured npm registry; manual
manifest and lockfile inspection. No Python or container scanner was available
in the audit environment.

Dependencies are governed by evidence, not by the hope that a lockfile is
current. This document records what is installed, what is exposed, and what may
change — and it separates remediation from inventory. **No dependency upgrade
was performed in this milestone.**

> **Currency note (M12.2, 2026-12-14).** The inventory and advisory tables below
> are the pre-M12 audit snapshot and are retained as historical evidence. On
> `main` @ `2dd0eeb`, the verified resolved versions are:
> `next 15.5.29`, `sharp 0.35.6`, `zod 4.6.7` (direct) plus `zod 4.1.11`
> (transitive via `@vercel/blob → @vercel/oidc → @vercel/cli-config`),
> `@prisma/client` / `prisma 6.19.3`, and `pnpm 10.30.3`. The override set in the
> root `package.json` (`undici@6 6.29.2`, `postcss 8.5.35`, `cross-spawn 7.1.2`,
> `nanoid@3 3.3.20`, etc.) supersedes the older rows. Authoritative current state:
> `pnpm-lock.yaml` and
> `docs/audits/M12.2-FINAL-GOVERNANCE-AND-CONSOLIDATION-REPORT.md`.

---

## 1. Inventory

### Node.js / pnpm workspace

| Manifest | Role | Locked by |
|---|---|---|
| `package.json` | Root workspace tooling and scripts | `pnpm-lock.yaml` |
| `apps/web/package.json` | Application runtime and UI | `pnpm-lock.yaml` |
| `packages/core/package.json` | Shared domain logic | `pnpm-lock.yaml` |
| `packages/db/package.json` | Prisma client, migrations, scripts | `pnpm-lock.yaml` |
| `packages/storage/package.json` | S3-compatible object storage | `pnpm-lock.yaml` |
| `pnpm-workspace.yaml` | Workspace roots (`apps/*`, `packages/*`) | — |
| `pnpm-lock.yaml` | Single lockfile, `lockfileVersion: '9.0'` | — |

Package manager is pinned as `pnpm@10.30.3` in root `package.json`.
`pnpm install --frozen-lockfile` succeeded from a clean `origin/main` checkout
during the audit.

Resolved versions of governance-critical packages:

| Package | Resolved | Direct? | Used by |
|---|---|---|---|
| `next` | `15.5.19` | yes (root + `apps/web`) | App runtime |
| `react` / `react-dom` | `19.2.7` | yes | UI |
| `@prisma/client` / `prisma` | `6.19.3` | yes | DB |
| `sharp` | `0.34.5` | transitive of `next` | Image handling |
| `zod` | `3.25.76` (direct), `4.1.11` (transitive) | mixed | Validation |
| `undici` | `6.28.0` (prod, via `@vercel/blob`), `8.14.0` (dev, via `jsdom`) | transitive | HTTP |
| `tar` | `6.2.1` (via `canvas` → `@mapbox/node-pre-gyp` → `pdfjs-dist`) | transitive | PDF tooling |
| `postcss` | `8.5.15` (dev), `8.4.31` (via `next`) | mixed | Build/CSS |
| `nanoid` | `3.3.12` | transitive | ID generation |
| `cross-spawn` | `7.0.6` | transitive | CLI tooling |
| `esbuild` | `0.21.5` (via `vite`), `0.28.1` (via `tsx`) | transitive | Build/test |
| `vitest` | `2.1.9` | dev | Tests |
| `playwright` | `1.61.0` | dev | E2E |
| `pdfjs-dist` / `react-pdf-highlighter` | `4.4.168` / `8.0.0-rc.0` | yes (pinned) | PDF rendering |

`pdfjs-dist` and `react-pdf-highlighter` are intentionally pinned to exact
versions, which is appropriate for a viewer with tight rendering contracts.

### Python

| Manifest | Role | Pinning |
|---|---|---|
| `services/embedding-service/requirements.txt` | BGE-M3 serving wrapper | **Unpinned ranges**: `sentence-transformers>=5.0`, `torch>=2.0`, `numpy>=1.26` |
| `services/hermes-plugin/pyproject.toml` | Hermes plugin | No runtime dependencies declared |
| `services/hermes` | Hermes runtime image | Pinned upstream commit `2e0157dd…` and its `uv.lock`; `uv pip freeze` recorded in the image |

The embedding service is the clearest reproducibility gap: the same Dockerfile
can install different library versions on different days, including a different
torch build. It must be pinned and validated before the image can be called
reproducible.

### Docker and external images

See [`CONTAINER_GOVERNANCE.md`](./CONTAINER_GOVERNANCE.md) for the full table.
Summary: SearXNG is pinned by tag **and digest**; most other images use tags
without digests; the development `minio/mc` image is untagged.

### GitHub Actions

Three Actions are used, all in `.github/workflows/ci.yml`:

| Action | Audit state | This milestone |
|---|---|---|
| `actions/checkout` | `@v4` tag | Pinned to `11d5960a…` (`v4`) |
| `actions/setup-node` | `@v4` tag | Pinned to `49933ea5…` (`v4`) |
| `pnpm/action-setup` | `@v4` tag | Pinned to `b906affc…` (`v4`) |

The `digest-trigger.yml` workflow uses no Actions. Pinning these three Actions
is a governance correction with no runtime behaviour change.

### External services and models

These are dependencies, but not package-manager dependencies. They are
independently versioned and must not be upgraded as part of a dependency sweep:

- Hermes Agent `v1.0.0` @ `2e0157dd930767521e3f9ed1a7f61a7b59a0576d`;
- SearXNG `2026.12.12-24d2ed53d` @ `sha256:2c7656…ffcd0`;
- BGE-M3 revision `5617a9f6…`, 1024 dimensions, `m5-v1`;
- shared vLLM / Qwen deployment (operator-owned, not changed here);
- VisionFlow (no reference in `main` at audit).

## 2. Vulnerability audit

Command:

```bash
pnpm audit --json
pnpm audit --prod --json
```

### Totals (2026-12-13)

| Scope | Dependency count | Advisory records | Package instances by severity (pnpm metadata) |
|---|---|---|---|
| All | 622 | 91 | 8 critical, 49 high, 34 moderate, 3 low |
| Production | 395 | 69 | 5 critical, 45 high, 21 moderate, 2 low |

The counts are advisory records, not unique CVEs: one advisory can cover
several ranges and one package can have several advisories. Do not report a
single number as "91 vulnerabilities" in release notes.

### Production-relevant findings

| Package | Installed | Required by advisory data | Direct/transitive | Exposure |
|---|---|---|---|---|
| `next` | `15.5.19` | `>=15.5.29` for the latest set; critical fixes at `>=15.5.24` / `>=15.5.28` | Direct | **Production runtime.** Image optimisation, Server Actions, cache handling, SSRF, RCE advisories. Highest priority. |
| `sharp` | `0.34.5` | `>=0.35.5` | Transitive of `next` | **Production runtime.** libvips/libheif/librsvg issues reachable through image processing. |
| `zod` | `3.25.76` | `>=4.6.6` | Direct | **Production runtime.** Memory-exhaustion advisory on oversized constrained collections. Upgrade is a major-version change. |
| `undici` | `6.28.0` | `>=6.29.1` | Transitive via `@vercel/blob` | **Production runtime.** TLS validation bypass, DoS, response splitting. |
| `tar` | `6.2.1` | `>=8.0.2` for the newest set | Transitive via PDF tooling | Build/PDF tooling; extraction is not a user-facing endpoint, but the dependency is on the production install path. |
| `postcss` | `8.5.15` | `>=8.5.23` | Direct dev + Next transitive | Build tooling; arbitrary file read via source maps. |
| `nanoid` | `3.3.12` | `>=3.3.18` | Transitive | ID generation; DoS only with attacker-controlled generator options. |
| `cross-spawn` | `7.0.6` | `>=7.1.1` | Transitive (CLI/Vercel) | Windows-only command injection; low exposure on Linux production. |
| `esbuild` | `0.21.5` / `0.28.1` | `>=0.25.0` for the affected `0.21.x` range | Dev only | Development server request forwarding; `0.28.1` is above the affected range and is not exposed in production. |
| `vite` / `vitest` | `5.4.21` / `2.1.9` | `>=6.4.4` / `>=3.2.6` (or `>=4.1.12`) | Dev only | Test/dev server file read/execution; CI risk, not production. |

### Interpretation rules

1. A scanner finding is a **candidate**, not a confirmed exploit. Confirm the
   vulnerable code path before assigning severity.
2. Production runtime findings (`next`, `sharp`, `zod`, `undici`) block a stable
   release unless a written risk acceptance exists.
3. Dev-only findings matter for CI integrity, especially when CI runs untrusted
   pull requests. They do not automatically block a runtime release.
4. Do not "fix" a transitive finding by removing a dependency solely because a
   static import scan does not see it. `canvas`, `pdfjs-dist`, `tsx`, and
   Tailwind all load code dynamically or through tooling.

## 3. Duplicates and manifest hygiene

| Finding | Evidence | Assessment |
|---|---|---|
| `next` declared in root and `apps/web` | `package.json`, `apps/web/package.json` | Same resolved version. Root declaration is likely unnecessary tooling residue; removing it requires a build check. Not changed. |
| Two `zod` majors in the lockfile | `3.25.76` and `4.1.11` | Expected while direct code stays on v3 and a transitive consumer uses v4. Consolidation requires a v3→v4 migration. |
| Two `undici` majors | `6.28.0` (prod), `8.14.0` (dev) | Different consumers; acceptable. |
| Two `postcss` versions | `8.4.31` (Next), `8.5.15` (workspace) | Acceptable, but both need patching. |
| Two `esbuild` versions | `0.21.5` (Vite), `0.28.1` (tsx) | Dev-only; consolidate by upgrading Vite/Vitest. |
| Python ranges | `requirements.txt` | Genuine reproducibility defect; pin before release. |
| Docker tags without digest | Compose files | Partial pinning; see container policy. |
| Actions by tag | CI workflow | Corrected in this milestone. |

## 4. Remediation plan (separate milestones)

No item below is applied by this governance milestone. Each requires its own
branch, tests, and release notes.

| Priority | Item | Current → target | Risk | Required evidence |
|---|---|---|---|---|
| P0 | Next.js security patch | `15.5.19` → `15.5.29` | Moderate: framework patch within v15, but touches routing, caching, image optimisation, Server Actions | Full unit + DB + build suites; production smoke test; review Next release notes; verify no config/API break |
| P0 | sharp | `0.34.5` → `0.35.5` | Low–moderate: native image library; verify Next image pipeline and PDF thumbnail paths | Build, image rendering tests, container scan |
| P1 | zod | `3.25.76` → `4.6.6` | **High**: major API change across core/web/db validation | Dedicated migration; schema/parser tests; error-shape review |
| P1 | undici | `6.28.0` → `6.29.1` | Low: patch within v6; dependency of `@vercel/blob` | Blob/PDF storage tests; TLS behaviour review |
| P1 | tar | `6.2.1` → `8.0.2` | **High**: major jump in a PDF toolchain transitive | Verify `canvas`/`node-pre-gyp` compatibility; PDF ingestion tests |
| P2 | postcss | `8.5.15` → `8.5.23` | Low: build tool patch | Production build; CSS output diff |
| P2 | nanoid | `3.3.12` → `3.3.18` | Low: transitive patch | Build/test |
| P2 | cross-spawn | `7.0.6` → `7.1.1` | Low; Windows-only exposure | CLI tooling smoke test |
| P2 | vitest / vite / esbuild | `2.1.9` / `5.4.21` / `0.21.5` → current majors | Moderate: test tooling | Full suite in CI; no runtime change |
| P2 | Embedding requirements | ranges → exact pins + hashes | Moderate: must prove the model still loads and produces the same dimension/normalisation | Image build; embedding health and vector test |
| P3 | Base image digests | tags → tag + digest | Low process risk, high reproducibility gain | Pull by digest; build and scan |
| P3 | Root `next` duplicate | remove if unused | Low | `pnpm install --frozen-lockfile` + build |

## 5. Upgrade rules

1. **One dependency family per change.** Do not combine Next, sharp, and zod in
   one PR.
2. **Read the advisory and the upstream release notes.** A patched-version range
   is not proof that the project is compatible.
3. **Prefer the smallest safe step.** Patch within the current major before
   jumping majors.
4. **Run the full matrix.** Typecheck, unit, DB-gated, build, and the relevant
   integration tests. For native packages, run a container build.
5. **Record the result.** Update the lockfile, note the resolved version, and
   add a changelog entry.
6. **Do not use `pnpm update --latest`** for a broad sweep.
7. **Do not remove a dependency because a static scan reports no import.**
   Check scripts, plugins, build tools, and dynamic imports first.
8. **Do not upgrade external services under this policy.** Hermes, SearXNG,
   vLLM, Qwen, and VisionFlow have their own compatibility processes.

## 6. Verification commands

```bash
pnpm install --frozen-lockfile
pnpm audit --json
pnpm audit --prod --json
pnpm why -r <package>
pnpm list -r --depth 0
git diff -- pnpm-lock.yaml
python3 -c "import yaml; yaml.safe_load(open('services/embedding-service/requirements.txt'))"  # syntax only
```

A lockfile change without a manifest change is suspicious. A manifest change
without a lockfile change is a broken build. Both must be explained.

## 7. Dependabot and automation

M11 trialled a `.github/dependabot.yml` (weekly npm/Actions/Docker/pip updates,
no auto-merge). GitHub immediately opened seven simultaneous major-version PRs
(Node 26, Actions v7, torch/numpy/sentence-transformers majors) that cannot be
merged safely without review, so the config was removed in the same milestone
to preserve the one-long-lived-branch policy. Dependabot remains a documented
owner action: enable alerts/security updates and, if version PRs are wanted,
add a config that ignores major updates. Follow
[`SECURITY_POSTURE.md`](./SECURITY_POSTURE.md). Configure it conservatively:

- weekly schedule, not daily;
- grouped patch/minor updates per ecosystem;
- separate PRs for major versions;
- ignore external service images that have their own compatibility process
  (Hermes, SearXNG, vLLM, Qwen);
- never auto-merge.

Dependabot opening a PR is not an upgrade. The same review and test rules apply.

## 8. M11 remediation record (2026-12-13)

The M11 audit re-ran `pnpm audit` on `main` at `00d39c7`:

| Scope | Before | After M11 |
|---|---|---|
| Advisory records | 91 (8 critical, 49 high, 34 moderate, 3 low) | 4 (0 critical, 3 high, 1 moderate, 0 low) |
| Production critical/high | Present via `next`, `sharp`, `undici`, `tar`, `zod` paths | No critical; `zod` high remains |

Changes were selective and regression-tested (`pnpm lint`, unit, DB-gated, and
`next build`):

- `next` 15.5.19 → 15.5.29 (within the existing major);
- `vitest` 2.1.9 → 4.1.12 and `vite` 7.3.8 (test-only; Vitest 4 mock types
  required two test typings to be made explicit);
- `@vercel/blob` 2.9.0 and `@aws-sdk/client-s3` 3.1189.0;
- exact overrides for `postcss` 8.5.35, `sharp` 0.35.6, `cross-spawn` 7.1.2,
  `browserslist` 4.29.6, `nanoid@3` 3.3.20, `source-map-js` 1.3.0, and
  `undici@6` 6.29.2;
- `canvas` is now an ignored optional dependency. The server path uses
  browser/`unpdf` rendering and never imports `canvas`; this removes the
  install-time `tar`/`node-pre-gyp` chain without changing runtime behaviour.

Remaining accepted findings:

| Finding | Scope | Reason / follow-up |
|---|---|---|
| `zod < 4.6.6` | Runtime (direct `zod@3.25.76`; transitive `4.1.11` via `@vercel/blob`) | Memory-exhaustion advisory on oversized constrained collections. All request bodies are size-bounded and schemas are strict. A Zod 4 migration is a separate, reviewed change; do not mix it with M11. |
| `deepmerge-ts` / `effect` | `prisma` CLI → `@prisma/config` (development tooling) | Not shipped in the application runtime. Track with the next Prisma minor/major upgrade. |

This was not a blanket `pnpm update --latest`; every change is explained above
and constrained by the lockfile.
