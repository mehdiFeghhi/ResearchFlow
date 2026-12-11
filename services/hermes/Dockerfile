# ResearchFlow Hermes runtime image (M9-A)
#
# One image per Hermes version. The deployment provisions one isolated container
# per ResearchFlow user with its own HERMES_HOME volume. This image does not
# contain ResearchFlow source, database credentials or workspace provider keys.
#
# Build (requires Docker/Podman, not available in the M9-A authoring
# environment; the artifact is provided for the deployment pipeline):
#
#   docker build \
#     --build-arg HERMES_COMMIT=2e0157dd930767521e3f9ed1a7f61a7b59a0576d \
#     -t researchflow/hermes-agent:1.0.0-rf.1 services/hermes
#
# The commit is pinned; do not use a floating branch.

FROM python:3.12-slim AS build

ARG HERMES_REPO=https://github.com/NousResearch/hermes-agent
ARG HERMES_COMMIT=2e0157dd930767521e3f9ed1a7f61a7b59a0576d

ENV PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PYTHONDONTWRITEBYTECODE=1

RUN apt-get update \
    && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Exact pinned upstream source. No local patch, no fork.
RUN pip install --no-cache-dir "git+${HERMES_REPO}@${HERMES_COMMIT}"

COPY hermes-plugin /opt/researchflow/hermes-plugin
RUN pip install --no-cache-dir /opt/researchflow/hermes-plugin

# Reproducible dependency record for the SBOM / NOTICE review.
RUN pip freeze > /opt/researchflow/sbom.txt

FROM python:3.12-slim

ENV PIP_NO_CACHE_DIR=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HERMES_HOME=/home/hermes/.hermes \
    API_SERVER_ENABLED=true \
    API_SERVER_HOST=0.0.0.0

RUN groupadd --system --gid 10001 hermes \
    && useradd --system --uid 10001 --gid hermes --create-home hermes

COPY --from=build /usr/local/lib/python3.12/site-packages /usr/local/lib/python3.12/site-packages
COPY --from=build /usr/local/bin /usr/local/bin
COPY --from=build /opt/researchflow /opt/researchflow

# Preserve the upstream MIT notice. The build fails if the license is missing
# so a redistribution cannot silently drop it.
RUN python - <<'PY'
import pathlib, sys
roots = [pathlib.Path('/usr/local/lib/python3.12/site-packages')]
found = None
for root in roots:
    for candidate in root.glob('hermes_agent*/LICENSE*'):
        found = candidate
        break
if not found:
    print('Hermes LICENSE not found in the installed distribution', file=sys.stderr)
    sys.exit(1)
pathlib.Path('/opt/researchflow/HERMES-LICENSE').write_text(found.read_text())
PY

RUN mkdir -p /home/hermes/.hermes \
    && chown -R hermes:hermes /home/hermes

USER hermes
WORKDIR /home/hermes

# The API server is reachable only on the deployment's private supervisor
# network. Do not publish this port to the public internet.
EXPOSE 8080

ENTRYPOINT ["hermes", "gateway"]
