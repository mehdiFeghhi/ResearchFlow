# Galaxy Scholarly Providers — Licensing, Attribution and Configuration

ResearchFlow's Literature Discovery Galaxy is **self-hosted-first**. Every
installation resolves its own provider configuration, uses its own credentials,
and can disable every external provider while retaining internal Library
exploration. There is no centralized ResearchFlow API key, proxy or proprietary
service.

> This document records the implementation's technical constraints and the
> operator responsibilities we can state confidently. It is not legal advice.
> Operators enabling a provider are responsible for reviewing that provider's
> current terms and license agreement.

## Provider summary

| Provider | Default | Credentials | Attribution | Licensing / redistribution notes | Persistent cache |
| --- | --- | --- | --- | --- | --- |
| **Internal Library** (`INTERNAL`) | Always enabled | None | ResearchFlow Library | Canonical metadata already owned by the workspace Library. No external redistribution. | Not applicable |
| **OpenAlex** (`OPENALEX`) | Enabled | Optional operator API key (`GALAXY_OPENALEX_API_KEY`); optional polite `mailto` | “OpenAlex (OurResearch)” | OpenAlex data is CC0. API access is subject to OpenAlex authentication/rate-limit terms and a keyed budget. Never redistribute full text; metadata provenance is retained. | Allowed, workspace-controllable, default 24h |
| **Crossref** (`CROSSREF`) | Enabled | Optional polite `mailto` | “Crossref” | Bibliographic metadata and reference lists from the public REST API under Crossref's terms. Full text is never fetched or redistributed. | Allowed, workspace-controllable, default 24h |
| **arXiv** (`ARXIV`) | Enabled | None | “arXiv (Cornell University)” | Metadata from the official arXiv API under the arXiv API Terms of Use. No bulk harvesting, no PDF mirroring or redistribution; PDF links point to arXiv. | Allowed, workspace-controllable, default 24h |
| **Semantic Scholar** (`SEMANTIC_SCHOLAR`) | **Disabled** | Optional operator API key (`GALAXY_SEMANTIC_SCHOLAR_API_KEY`) sent only in the server-side `x-api-key` header | “Semantic Scholar Academic Graph API (Allen Institute for AI)” | Governed by the separate Semantic Scholar API License Agreement (`https://api.semanticscholar.org/license/`). Ordinary API access is **not** an unrestricted redistribution or commercial-use grant. Review the agreement before enabling. | **Restricted**: memory-only unless the operator explicitly sets `GALAXY_SEMANTIC_SCHOLAR_ALLOW_PERSISTENT_CACHE=true` |

## Semantic Scholar licensing constraint

The Semantic Scholar agreement distinguishes ordinary API access from expanded
permissions and restricts certain redistribution and commercial uses. The
implementation therefore fails closed:

1. `GALAXY_SEMANTIC_SCHOLAR_ENABLED` defaults to `false`.
2. Even with `GALAXY_SEMANTIC_SCHOLAR_ENABLED=true`, Semantic Scholar remains
   disabled until either:
   - the operator sets `GALAXY_SEMANTIC_SCHOLAR_LICENSE_ACKNOWLEDGED=true`, or
   - a workspace OWNER/ADMIN explicitly acknowledges the license in the Galaxy
     provider settings (stored as `GalaxyProviderConfig.licenseAcknowledgedAt`).
3. Persistent PostgreSQL caching (`ScholarlyRecordCache`) is **disabled** by
   default for Semantic Scholar. Without
   `GALAXY_SEMANTIC_SCHOLAR_ALLOW_PERSISTENT_CACHE=true`, responses are only
   held in bounded short-lived server memory (5 minutes) for in-flight
   usability, and nothing is written to disk/database.
4. No Semantic Scholar credential or bulk result export is exposed to the
   browser. Provider credentials never appear in responses, task payloads or
   logs.
5. Because the exact scope of permitted caching/derivative use depends on the
   operator's agreement with Semantic Scholar, **persistent caching and any
   redistribution beyond displaying cited metadata in ResearchFlow remain an
   operator responsibility**. This is an unresolved licensing requirement that
   must be reviewed before enabling persistent cache, commercial deployment or
   data export.

If an operator is unsure about their rights, leave Semantic Scholar disabled.
All other Galaxy features, including the internal Library, local relationship
derivations, OpenAlex, Crossref and arXiv, continue to work independently.

## Configuration

Deployment-level environment variables (see `.env.example`):

| Variable | Default | Purpose |
| --- | --- | --- |
| `GALAXY_OPENALEX_ENABLED` | `true` | Operator master enable |
| `GALAXY_OPENALEX_API_KEY` | unset | Optional operator-owned OpenAlex key |
| `GALAXY_OPENALEX_MAILTO` | unset | Optional polite-pool contact |
| `GALAXY_OPENALEX_BASE_URL` | `https://api.openalex.org` | Self-hosted proxy override |
| `GALAXY_OPENALEX_MIN_INTERVAL_MS` | `100` | Provider request spacing |
| `GALAXY_CROSSREF_ENABLED` | `true` | Operator master enable |
| `GALAXY_CROSSREF_MAILTO` | falls back to OpenAlex mailto | Polite-pool header/query |
| `GALAXY_CROSSREF_BASE_URL` | `https://api.crossref.org` | Self-hosted proxy override |
| `GALAXY_CROSSREF_MIN_INTERVAL_MS` | `100` | Provider request spacing |
| `GALAXY_ARXIV_ENABLED` | `true` | Operator master enable |
| `GALAXY_ARXIV_BASE_URL` | `https://export.arxiv.org` | Self-hosted proxy override |
| `GALAXY_ARXIV_MIN_INTERVAL_MS` | `1000` | Respectful API spacing |
| `GALAXY_SEMANTIC_SCHOLAR_ENABLED` | `false` | Must be explicitly enabled |
| `GALAXY_SEMANTIC_SCHOLAR_LICENSE_ACKNOWLEDGED` | `false` | Required acknowledgement |
| `GALAXY_SEMANTIC_SCHOLAR_API_KEY` | unset | Optional operator-owned key |
| `GALAXY_SEMANTIC_SCHOLAR_ALLOW_PERSISTENT_CACHE` | `false` | Restricted cache opt-in |
| `GALAXY_SEMANTIC_SCHOLAR_BASE_URL` | `https://api.semanticscholar.org` | Self-hosted proxy override |
| `GALAXY_SEMANTIC_SCHOLAR_MIN_INTERVAL_MS` | `1000` | Provider request spacing |
| `GALAXY_PROVIDER_TIMEOUT_MS` | `8000` (max 30000) | Per-request timeout |
| `GALAXY_PROVIDER_MAX_RETRIES` | `2` (max 5) | Retry budget for retryable failures |
| `GALAXY_PROVIDER_CACHE_TTL_HOURS` | `24` (1–720) | Default cache TTL |

Workspace settings (OWNER/ADMIN at `PUT /api/w/[workspaceId]/galaxy/providers/[provider]`):

- enable/disable non-internal providers for the workspace;
- control persistent cache on/off and TTL (1–720 hours) where the provider
  policy permits persistent caching;
- acknowledge the Semantic Scholar license;
- store an optional provider API key.

Workspace API keys are stored using the existing AES-256-GCM credential
envelope (`lib/encryption.ts` / `lib/llm-key-store.ts`) and bound to the exact
configured provider destination. If the destination does not match, or the
deployment has no `LLM_KEY_ENCRYPTION_SECRET`, the credential is never used and
the provider reports a credential-unavailable reason. The key is write-only and
never returned by any API.

## Attribution requirements

The Galaxy UI and API preserve attribution without exposing credentials:

- The Sources drawer lists each provider's attribution, license summary,
  homepage and terms URL, configuration source, credential presence and cache
  policy.
- Search results carry their provider badge/attribution.
- Paper provenance and inspector metadata list every provider identifier and
  match method/confidence.
- Relationship explanations include the source provider or derived method.
- Removing attribution text requires editing the source; no user setting hides
  provider attribution.

## Cache and provenance rules

- Every relationship records `sourceProvider`, `derivationMethod`, `evidence`,
  `lastUpdatedAt` and `score` (when meaningful). No scores are fabricated.
- Provider JSON cache is written only when `persistentCacheAllowed` (provider
  policy) **and** `persistentCacheEnabled` (workspace preference) are both true.
- Provider credentials are never placed in task payloads, cache rows, logs,
  search results or client state.
- Disabling a provider does not remove already-persisted canonical Paper
  identities or provenance; it stops new outbound calls and hides the provider
  from provider status as disabled/unavailable.
