#!/bin/sh
# ResearchFlow Hermes OCI entrypoint.
#
# 1. Bring container loopback up (the process starts with CAP_NET_ADMIN).
# 2. Start the two per-sandbox socket bridges as unprivileged processes.
# 3. Drop every capability and exec Hermes.
#
# The container has no IP route: the bridges are the only network paths, and
# the host egress relay only forwards the LLM Proxy and Tool Gateway paths.
set -eu

: "${API_SERVER_PORT:?API_SERVER_PORT is required}"

/usr/local/bin/netup lo

/usr/local/bin/capsdrop /opt/hermes/.venv/bin/python \
  /usr/local/bin/socket-bridge.py tcp-to-unix 127.0.0.1 3000 /run/rf/egress.sock &

/usr/local/bin/capsdrop /opt/hermes/.venv/bin/python \
  /usr/local/bin/socket-bridge.py unix-to-tcp /run/rf/api.sock 127.0.0.1 "${API_SERVER_PORT}" &

# Optional operational self-check: records the real kernel posture and the
# egress allow/deny result. It runs with the same dropped privileges as Hermes.
if [ "${RESEARCHFLOW_SECURITY_PROBE:-0}" = "1" ]; then
  /usr/local/bin/capsdrop /usr/local/bin/sandbox-probe /home/hermes/security.json || true
fi

exec /usr/local/bin/capsdrop /opt/hermes/.venv/bin/hermes gateway
