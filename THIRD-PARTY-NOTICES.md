# Third-Party Notices

ResearchFlow itself is licensed under the **GNU Affero General Public License v3.0** — see [`LICENSE`](./LICENSE).

This file summarizes the principal third-party software and service components used by the
v0.1.0 source release. It is an informational inventory, not a legal opinion. The authoritative
per-package dependency metadata is in the workspace `package.json` files and `pnpm-lock.yaml`;
each published release also includes an SPDX JSON SBOM generated from the production
application image (`researchflow-app.spdx.json`) as a release asset.

## Production dependency license summary

Generated from the installed production dependency tree on 2026-12-20 (`pnpm licenses list
--prod`): 267 production packages across the following license families:

| License | Packages |
|---|---:|
| MIT | 201 |
| Apache-2.0 | 50 |
| ISC | 6 |
| BSD-3-Clause | 3 |
| BSD-2-Clause | 1 |
| Apache-2.0 AND MIT | 1 |
| LGPL-3.0-or-later | 1 |
| CC-BY-4.0 | 1 |
| MIT-0 | 1 |
| 0BSD | 1 |
| Unlicense | 1 |

## Principal application dependencies

| Component | Version in lockfile | License |
|---|---|---|
| Next.js / React / React DOM | 16.5.3 / 19.2.7 | MIT |
| Prisma CLI / Client | 6.19.3 | Apache-2.0 |
| TypeScript | 5.9.3 | Apache-2.0 |
| pdfjs-dist | 4.4.168 | Apache-2.0 |
| @vercel/blob | 2.9.0 | Apache-2.0 |
| @aws-sdk/client-s3 | 3.1189.0 | Apache-2.0 |
| Playwright / playwright-core | 1.61.0 | Apache-2.0 |
| bcryptjs | 2.4.3 | MIT |
| next-intl | 4.13.6 | MIT |
| react-markdown | 10.1.0 | MIT |
| react-pdf-highlighter | 8.0.0-rc.0 | MIT |
| remark-gfm | 4.0.1 | MIT |
| resend | 6.12.4 | MIT |
| three | 0.180.0 | MIT |
| tsx | 4.22.4 | MIT |
| unpdf | 1.6.2 | MIT |
| zod | 4.6.7 | MIT |

## Service and runtime components

| Component | Use in ResearchFlow | License / source |
|---|---|---|
| Node.js 24 LTS | Application and worker runtime | Node.js license (MIT-style) |
| PostgreSQL 16 | Canonical database | PostgreSQL License |
| MinIO | Private S3-compatible object storage (built from pinned upstream release) | AGPL-3.0 |
| Qdrant v1.20.3 | Optional derived vector index (pinned official static release) | Apache-2.0 |
| SearXNG (optional profile) | Optional metasearch backend | AGPL-3.0 |
| Hermes Agent `1.0.0-rf.4` | Optional host-native Agent runtime (disabled by default) | MIT |
| BAAI/bge-m3 embedding model (optional profile) | Optional embedding model files supplied by operator | Model card/license published by BAAI; operator must review before use |

External scholarly providers (OpenAlex, Crossref, arXiv, Semantic Scholar) and optional hosted
LLM/embedding/email providers are third-party services subject to their own terms and licensing;
ResearchFlow does not bundle their content or credentials. Operators enabling optional
integrations are responsible for reviewing those terms.
