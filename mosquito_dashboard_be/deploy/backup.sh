#!/bin/bash
# Nightly Postgres backup, two copies:
#   1. a dated, gzipped pg_dump on this server, kept KEEP_LOCAL_DAYS (fast restore)
#   2. the same file in Google Drive through the encrypted rclone remote
#      RCLONE_REMOTE, kept KEEP_REMOTE_DAYS (survives losing the server)
# Plus a second artifact per run: a tar of the server-side config that is not in
# git (.env, the mosquitto password file, root's crontab). A dump alone does not
# rebuild the stack; those files do.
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

stamp=$(date +%Y-%m-%d_%H%M)    # one stamp: both artifacts of a run share a name
file="$BACKUP_DIR/mosquito_$stamp.sql.gz"
tmp=$(mktemp "$BACKUP_DIR/.partial.XXXXXX")       # own temp file: overlapping runs can't share one
tmpcfg=$(mktemp "$BACKUP_DIR/.partial.XXXXXX")
work=$(mktemp -d "$BACKUP_DIR/.work.XXXXXX")      # somewhere to stage the crontab for tar
trap 'rm -rf "$tmp" "$tmpcfg" "$work"' EXIT       # one trap: a second would replace this one

# SIGKILL (OOM killer, power loss) skips the trap above, so sweep what earlier
# runs leaked. -mtime +1 leaves a concurrent run's temps alone. Without this an
# interrupted pg_dump leaves a part-written dump here forever and /var fills up
# until the thing that breaks is the backup itself.
find "$BACKUP_DIR" \( -name '.partial.*' -o -name '.work.*' \) -mtime +1 -exec rm -rf {} + 2>/dev/null || :

docker compose exec -T db pg_dump -U mosquito mosquito_dashboard | gzip > "$tmp"
mv "$tmp" "$file"               # only a complete dump gets the real name
echo "$(date "+%F %T") saved $file ($(du -h "$file" | cut -f1))"

# Offsite the dump FIRST. It is the artifact that matters, and everything below
# is secondary: under `set -e` a hiccup in the config archive must never leave
# the night's dump sitting local-only on the box this exists to survive losing.
rclone copy "$file" "$RCLONE_REMOTE"

# Deliberately NOT included: /root/.config/rclone/rclone.conf. Its passphrase is
# what decrypts these archives, so shipping it inside one is circular and buys
# nothing when the server is gone. It belongs in the password manager. Leave it
# out. Note this does not make the archive safe to leak: whoever holds the
# passphrase now gets live credentials, not just data. See README.
crontab -l > "$work/crontab.root" || :   # non-zero on an empty crontab; an empty file says the same

# Required = untracked and unrecoverable if lost, so absence pages someone.
# mosquitto/config/{acl,mosquitto.conf} are in git and are restored by the
# checkout, so they are added below when present but are not worth an alert.
incomplete=
paths=()
for p in .env mosquitto/config/passwd; do
  if [ -e "$p" ]; then
    paths+=("$p")
  else
    # Archive the rest anyway — getting .env back beats getting nothing — but
    # the run is not a success: no healthcheck ping, non-zero exit, and the
    # archive is named .PARTIAL so this night is never mistaken for a good one.
    echo "$(date "+%F %T") WARNING: $p missing, NOT in this archive"
    incomplete=1
  fi
done
[ -e mosquitto/config/acl ] && paths+=(mosquitto/config/acl) || :

# A partial archive is byte-indistinguishable from a complete one, and the
# prune below expires by age alone — so without this name, 30 days of a broken
# .env would silently delete the last archive that still had it.
cfg="$BACKUP_DIR/mosquito-config_$stamp${incomplete:+.PARTIAL}.tar.gz"
# ${paths[@]+...}: an empty array under `set -u` aborts on bash < 4.4 (a dev Mac
# ships 3.2); production is bash 5, but this costs one token.
# Never add -h/--dereference here. mosquitto/config is bind-mounted writable
# into a container reachable on 0.0.0.0:1883, so a symlink planted as passwd
# would pull /root/.config/rclone/rclone.conf — the key to every offsite
# backup — into the archive it exists to protect. Without -h, tar stores the
# link, not the target, and the archive still restores fine either way: the
# failure is silent.
tar czf "$tmpcfg" ${paths[@]+"${paths[@]}"} -C "$work" crontab.root   # umask 077 + mktemp: tar truncates, keeps 0600
mv "$tmpcfg" "$cfg"
echo "$(date "+%F %T") saved $cfg ($(du -h "$cfg" | cut -f1))"

find "$BACKUP_DIR" -name 'mosquito_*.sql.gz' -mtime +"$KEEP_LOCAL_DAYS" -delete
# Own -name: the line above only matches dumps, and widening it would reach
# whatever else happens to live in BACKUP_DIR. This one also catches .PARTIAL.
find "$BACKUP_DIR" -name 'mosquito-config_*.tar.gz' -mtime +"$KEEP_LOCAL_DAYS" -delete

rclone copy "$cfg" "$RCLONE_REMOTE"
rclone delete --min-age "${KEEP_REMOTE_DAYS}d" "$RCLONE_REMOTE"   # whole remote: covers both names
echo "$(date "+%F %T") copied to $RCLONE_REMOTE"

if [ -n "$incomplete" ]; then
  echo "$(date "+%F %T") config backup incomplete: $cfg"
  # /fail says "ran and failed", which a missed ping cannot: otherwise this and
  # a dead server both arrive as the same silence after the grace period.
  [ -n "$HEALTHCHECK_URL" ] && curl -fsS -m 10 "$HEALTHCHECK_URL/fail" > /dev/null || :
  exit 1
fi

if [ -n "$HEALTHCHECK_URL" ]; then
  curl -fsS -m 10 --retry 3 "$HEALTHCHECK_URL" > /dev/null
fi
