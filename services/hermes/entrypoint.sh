#!/bin/sh
set -eu
python /opt/researchflow/runtime_init.py
exec "$@"
