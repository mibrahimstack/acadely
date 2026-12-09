#!/usr/bin/env sh
# Restore a backup written by backup.sh. REPLACES the current data (mongorestore --drop).
# Usage, from infrastructure/deploy:  sh ../scripts/restore.sh <backup-dir>
set -eu
here=$(cd "$(dirname "$0")" && pwd)
dir="${1:?usage: restore.sh <backup-dir>}"
compose="docker compose -f docker-compose.prod.yml"
test -f "$dir/mongo.archive.gz" && test -f "$dir/qdrant.tar"

# Stop writers so nothing changes while data is replaced; start them again even if a step fails.
$compose stop web worker
trap '$compose start web worker' EXIT

$compose exec -T mongo sh -c 'mongorestore --quiet --drop --archive --gzip --uri "mongodb://$MONGO_INITDB_ROOT_USERNAME:$MONGO_INITDB_ROOT_PASSWORD@localhost:27017/?authSource=admin"' <"$dir/mongo.archive.gz"

$compose cp "$here/qdrant-snapshots.py" ai-engine:/tmp/qdrant-snapshots.py
$compose exec -T ai-engine sh -c 'python /tmp/qdrant-snapshots.py restore' <"$dir/qdrant.tar"

echo "restored from $dir"
