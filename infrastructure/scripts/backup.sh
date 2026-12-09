#!/usr/bin/env sh
# Back up the production stack: MongoDB (all application data) and Qdrant (search index).
# Usage, from infrastructure/deploy:  sh ../scripts/backup.sh [output-dir]
# Writes <output-dir>/<UTC timestamp>/{mongo.archive.gz,qdrant.tar}. Copy that folder off the
# server (docs/deployment.md, "Backups"). Redis holds only queue state and is not backed up.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out="${1:-./backups}/$(date -u +%Y%m%dT%H%M%SZ)"
compose="docker compose -f docker-compose.prod.yml"
mkdir -p "$out"

# Credentials come from the container's own environment, never from this shell's arguments.
$compose exec -T mongo sh -c 'mongodump --quiet --archive --gzip --uri "mongodb://$MONGO_INITDB_ROOT_USERNAME:$MONGO_INITDB_ROOT_PASSWORD@localhost:27017/?authSource=admin"' >"$out/mongo.archive.gz"

$compose cp "$here/qdrant-snapshots.py" ai-engine:/tmp/qdrant-snapshots.py
$compose exec -T ai-engine sh -c 'python /tmp/qdrant-snapshots.py backup' >"$out/qdrant.tar"

# A backup that cannot be read is not a backup: list both archives before reporting success.
$compose exec -T mongo sh -c 'mongorestore --dryRun --quiet --archive --gzip --uri "mongodb://$MONGO_INITDB_ROOT_USERNAME:$MONGO_INITDB_ROOT_PASSWORD@localhost:27017/?authSource=admin"' <"$out/mongo.archive.gz"
tar -tf - <"$out/qdrant.tar" >/dev/null
echo "backup written to $out"
ls -l "$out"
