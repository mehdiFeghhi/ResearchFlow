# ResearchFlow Hermes runtime image (M9-A.1)
#
# One image per Hermes version. The deployment provisions one isolated container
# per ResearchFlow user with its own HERMES_HOME volume. This image does not
# contain ResearchFlow source, database credentials or workspace provider keys.
#
# Build from the repository root (the plugin is a sibling build input):
#
#   docker build -f services/hermes/Dockerfile \
#     --build-arg HERMES_SOURCE_SHA256=<sha256-of-source-archive> \
#     -t researchflow/hermes-agent:1.0.0-rf.1 .
#
# The upstream commit is pinned in the default source URL. Do not use a floating
# branch. Builds are reproduced from that commit and its `uv.lock`; a
# source-archive checksum is optional but recommended in CI.

ARG PYTHON_IMAGE=docker.io/library/python:3.14-slim

FROM ${PYTHON_IMAGE} AS build

ARG HERMES_COMMIT=2e0157dd930767521e3f9ed1a7f61a7b59a0576d
ARG HERMES_SOURCE_URL=https://codeload.github.com/NousResearch/hermes-agent/tar.gz/2e0157dd930767521e3f9ed1a7f61a7b59a0576d
ARG HERMES_SOURCE_SHA256=""

ENV PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PIP_DEFAULT_TIMEOUT=120 \
    PYTHONDONTWRITEBYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_HTTP_TIMEOUT=600 \
    UV_CONCURRENT_DOWNLOADS=4

COPY services/hermes/fetch_source.py /opt/researchflow/fetch_source.py

# Upstream v1.0.0 supports Python 3.14 in its lock (`supported-markers`) and
# must be installed with uv so its lockfile overrides are honored. pip cannot
# resolve the pinned browser-harness/Pillow conflict.
RUN python -m pip install --no-cache-dir --retries 5 --timeout 120 uv==0.13.14 \
    && python /opt/researchflow/fetch_source.py \
    && test -f /opt/hermes/pyproject.toml \
    && test -f /opt/hermes/uv.lock

# Explicit build user avoids inheriting supplementary GIDs that an
# unprivileged build sandbox cannot map.
USER 0:0
RUN cd /opt/hermes \
    && uv sync --frozen --no-dev --python /usr/local/bin/python

COPY services/hermes-plugin /opt/researchflow/hermes-plugin
RUN uv pip install --python /opt/hermes/.venv/bin/python --no-cache /opt/researchflow/hermes-plugin

# Reproducible dependency record for the SBOM / NOTICE review.
RUN uv pip freeze --python /opt/hermes/.venv/bin/python > /opt/researchflow/sbom.txt

FROM ${PYTHON_IMAGE}

ARG HERMES_COMMIT=2e0157dd930767521e3f9ed1a7f61a7b59a0576d

ENV PIP_NO_CACHE_DIR=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HERMES_HOME=/home/hermes/.hermes \
    API_SERVER_ENABLED=true \
    API_SERVER_HOST=0.0.0.0 \
    PATH=/opt/hermes/.venv/bin:/usr/local/bin:/usr/bin:/bin

COPY --from=build /opt/researchflow /opt/researchflow
COPY --from=build /opt/hermes /opt/hermes
COPY services/hermes/runtime_init.py services/hermes/verify_license.py services/hermes/entrypoint.sh services/hermes/create_user.py /opt/researchflow/
RUN chmod 0755 /opt/researchflow/entrypoint.sh \
    && python /opt/researchflow/create_user.py

# Preserve the upstream MIT notice. The build fails if the license is missing
# so a redistribution cannot silently drop it.
RUN python /opt/researchflow/verify_license.py

USER hermes
WORKDIR /home/hermes

# The API server is reachable only on the deployment's private supervisor
# network. Do not publish this port to the public internet.
EXPOSE 8080

ENTRYPOINT ["/opt/researchflow/entrypoint.sh"]
CMD ["hermes", "gateway"]
