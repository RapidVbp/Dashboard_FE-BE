#!/bin/bash
# Nightly Postgres backup, two copies:
#   1. a dated, gzipped pg_dump on this server, kept KEEP_LOCAL_DAYS (fast restore)
#   2. the same file in Google Drive through the encrypted rclone remote
#      RCLONE_REMOTE, kept KEEP_REMOTE_DAYS (survives losing the server)
# Setup, schedule and restore: README.md, "Backups".
set -euo pipefail   # pipefail: a failed pg_dump must not leave a "good" empty file

BACKUP_DIR="${BACKUP_DIR:-/var/backups/mosquito}"
RCLONE_REMOTE="${RCLONE_REMOTE:-mosquito-backup:}"
KEEP_LOCAL_DAYS="${KEEP_LOCAL_DAYS:-14}"
KEEP_REMOTE_DAYS="${KEEP_REMOTE_DAYS:-30}"
# Optional: a URL pinged after every successful run (e.g. a healthchecks.io
# check), which alerts when the ping stops arriving. Unset = no ping.
HEALTHCHECK_URL="${HEALTHCHECK_URL:-}"

cd "$(dirname "$0")/.."   # repo root: docker-compose.yml pins the prod project name
umask 077                 # dumps hold emails and password hashes: owner-only files
mkdir -p "$BACKUP_DIR"

file="$BACKUP_DIR/mosquito_$(date +%Y-%m-%d_%H%M).sql.gz"
tmp=$(mktemp "$BACKUP_DIR/.partial.XXXXXX")   # own temp file: overlapping runs can't share one
trap 'rm -f "$tmp"' EXIT                      # never leave a half-written dump behind

docker compose exec -T db pg_dump -U mosquito mosquito_dashboard | gzip > "$tmp"
mv "$tmp" "$file"               # only a complete dump gets the real name
echo "$(date "+%F %T") saved $file ($(du -h "$file" | cut -f1))"

find "$BACKUP_DIR" -name 'mosquito_*.sql.gz' -mtime +"$KEEP_LOCAL_DAYS" -delete

rclone copy "$file" "$RCLONE_REMOTE"
rclone delete --min-age "${KEEP_REMOTE_DAYS}d" "$RCLONE_REMOTE"
echo "$(date "+%F %T") copied to $RCLONE_REMOTE"

if [ -n "$HEALTHCHECK_URL" ]; then
  curl -fsS -m 10 --retry 3 "$HEALTHCHECK_URL" > /dev/null
fi
