#!/bin/sh
# Run mypy (strict) inside a Linux container.
#
# Why: on Windows with Smart App Control, mypy's compiled dependency (librt) is blocked
# from loading. Running the check in Linux avoids weakening an OS security setting.
# CI runs mypy natively on Linux; this script is for local Windows development.
#
# Usage (from services/ai-engine): sh scripts/typecheck.sh
set -eu

IMAGE="python:3.13-slim"
UV_VERSION="0.13.10"

# MSYS_NO_PATHCONV stops Git Bash from rewriting the container paths below.
MSYS_NO_PATHCONV=1 docker run --rm \
  -v "$(pwd):/src:ro" \
  -v acadely-ai-engine-typecheck:/cache \
  -e UV_CACHE_DIR=/cache/uv \
  -e UV_PROJECT_ENVIRONMENT=/cache/venv \
  -w /src \
  "$IMAGE" \
  sh -c "set -e
    # uv is installed once into the cache volume, so later runs skip the download.
    [ -x /cache/uv-$UV_VERSION/bin/uv ] || pip install -q --root-user-action=ignore --target /cache/uv-$UV_VERSION uv==$UV_VERSION
    /cache/uv-$UV_VERSION/bin/uv sync --frozen -q
    /cache/venv/bin/mypy --cache-dir=/cache/mypy app tests evaluation"
