#!/bin/bash
# Schedules deploy/backup.sh in root's crontab, nightly at 02:00.
# Idempotent: re-running replaces our line instead of adding a second one, and
# leaves every other crontab line alone. --dry-run prints the crontab it would
# install and changes nothing.
#
# rclone must already be configured — README.md, "Backups", steps 1-3.
set -euo pipefail

HOUR="${HOUR:-2}"
LOG="${LOG:-/var/log/mosquito-backup.log}"
RCLONE_REMOTE="${RCLONE_REMOTE:-mosquito-backup:}"
# Optional healthchecks.io ping URL; it is baked into the cron line so a failed
# or missed night alerts someone instead of only writing to $LOG.
HEALTHCHECK_URL="${HEALTHCHECK_URL:-}"

dry_run=false
[ "${1:-}" = "--dry-run" ] && dry_run=true

script="$(cd "$(dirname "$0")" && pwd)/backup.sh"
[ -x "$script" ] || { echo "not executable: $script" >&2; exit 1; }

if ! $dry_run; then
  [ "$(id -u)" -eq 0 ] ||
    { echo "run as root (sudo -i): cron, Docker and the rclone config must be the same user" >&2; exit 1; }
  command -v rclone >/dev/null ||
    { echo "rclone is not installed — see README.md, \"Backups\", step 1" >&2; exit 1; }
  rclone listremotes | grep -qxF "$RCLONE_REMOTE" ||
    { echo "rclone remote $RCLONE_REMOTE is not configured — see README.md, \"Backups\", steps 2-3" >&2; exit 1; }
fi

line="0 $HOUR * * * ${HEALTHCHECK_URL:+HEALTHCHECK_URL=$HEALTHCHECK_URL }$script >> $LOG 2>&1"

# Our line is identified by the absolute script path, so an earlier install at
# a different hour or without a healthcheck URL is replaced, not duplicated.
new=$({ crontab -l 2>/dev/null | grep -vF "$script" || true; echo "$line"; })

if $dry_run; then
  echo "$new"
  exit 0
fi

printf '%s\n' "$new" | crontab -
touch "$LOG"
chmod 600 "$LOG"   # the log names dump files and their sizes: not world-readable
echo "scheduled: $line"
echo "run it once now to confirm:  $script"
