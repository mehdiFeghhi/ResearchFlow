#!/bin/sh
# ResearchFlow — fail-closed SearXNG entrypoint wrapper (M10-B).
#
# The pinned SearXNG image ships `ultrasecretkey` as a default. This wrapper
# refuses to start unless the deployment supplied a strong SEARXNG_SECRET.
# It then delegates to the upstream entrypoint unchanged.

set -eu

if [ -z "${SEARXNG_SECRET:-}" ]; then
  echo "searxng: SEARXNG_SECRET is required" >&2
  exit 1
fi

# POSIX sh has no ${#var} in every BusyBox build; use wc for portability.
secret_length=$(printf '%s' "$SEARXNG_SECRET" | wc -c | tr -d ' ')
if [ "$secret_length" -lt 32 ]; then
  echo "searxng: SEARXNG_SECRET must be at least 32 characters" >&2
  exit 1
fi

exec /usr/local/searxng/entrypoint.sh "$@"
