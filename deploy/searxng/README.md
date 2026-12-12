# SearXNG deployment assets (M10-B)

This directory contains **configuration only**. ResearchFlow does not vendor,
modify or re-license SearXNG source code.

## Pinned upstream

| Item | Value |
|---|---|
| Project | SearXNG — <https://github.com/searxng/searxng> |
| Version tag | `2026.12.12-24d2ed53d` |
| Source commit | `24d2ed53d4df3d2693700beae5c2db3a610e67e3` |
| Image | `ghcr.io/searxng/searxng:2026.12.12-24d2ed53d@sha256:2c7656ab9a5f6d50783c9345174d126c070de859ac784045b603b90db7effcd0` |
| License | AGPL-3.0-or-later |

The image is referenced by **tag and multi-architecture index digest** in
`docker-compose.prod.yml`. The digest is the immutable deployment identity; the
tag exists only for operator readability.

## Files

| File | Purpose |
|---|---|
| `settings.yml` | Minimal engine set, JSON output, private-instance settings |
| `limiter.toml` | Upstream limiter schema; limiter is disabled because the instance is private |
| `entrypoint.sh` | Rejects a missing/weak `SEARXNG_SECRET` before delegating to the upstream entrypoint |

## License and distribution

SearXNG is licensed under AGPL-3.0-or-later. This deployment runs the unmodified
upstream image as a separate process and communicates with it over HTTP. No
SearXNG source is copied into ResearchFlow.

The image contains its own `LICENSE` and upstream notices. If ResearchFlow is
distributed as a combined appliance that includes this SearXNG image, the
distribution obligations of AGPL-3.0 should be reviewed by counsel before
distribution. This repository does not make a legal conclusion.

## Configuration notes

- The instance must never publish a host port or be attached to the public
  network. Only the internal `researchflow-external-search` service may reach
  it.
- `SEARXNG_SECRET` is required and must be at least 32 characters.
- `SEARXNG_CONTACT_URL` is required for the Wikipedia engine. Without it,
  Wikipedia does not register and the adapter simply reports a smaller engine
  set.
- The enabled engines are a starting point, not a claim of academic coverage.
  Engine availability varies by network and provider policy; the adapter
  returns failed engine names in `degradedEngines` and never invents results.
- SearXNG itself has no authentication. Network isolation plus the
  authenticated internal service boundary is the control. Do not expose the
  instance to a browser, a reverse proxy or a public interface.
