#!/bin/sh
# Lint, format check, strict type check and tests for the AI engine, inside the Linux dev
# container (docker-compose.yml, service ai-engine-dev).
#
# Why a container: on Windows with Smart App Control, some compiled dependencies (ormsgpack,
# used by LangGraph checkpoints; mypy's librt) are blocked from loading. The setting stays on.
# CI runs the same checks natively on Linux.
#
# Usage (from the repository root or services/ai-engine):  sh services/ai-engine/scripts/check.sh
#   Extra arguments go to pytest, e.g.  sh services/ai-engine/scripts/check.sh -k plan
set -eu
cd "$(dirname "$0")/../../.."
# MSYS_NO_PATHCONV stops Git Bash from rewriting the container paths below.
MSYS_NO_PATHCONV=1 docker compose --profile dev run --rm --no-deps \
  -e MONGODB_TEST_URI=mongodb://mongo:27017 \
  -e QDRANT_TEST_URL=http://qdrant:6333 \
  ai-engine-dev sh -c "set -e
    ruff check --no-cache .
    ruff format --check --no-cache .
    mypy --cache-dir=/tmp/mypy app tests evaluation
    pytest -p no:cacheprovider $*"
