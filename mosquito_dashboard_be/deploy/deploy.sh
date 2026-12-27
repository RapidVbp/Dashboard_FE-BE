#!/bin/bash
# Deploys one commit of main (or of test, see below) to this server: pull, back up the database,
# rebuild the API (its container runs `alembic upgrade head` on start), wait
# for it, then rebuild the frontend and wait for it. Exits non-zero on any
# failure, so the GitHub deploy job goes red.
#
#   mosquito-deploy deploy [<sha>]   # the commit CI passed; default: origin/main
#   mosquito-deploy rollback <sha>   # an older commit of main, by hand
#
# Runs as root (Docker); git runs as REPO_USER, who holds the GitHub key.
# Installed root-owned at /usr/local/sbin/mosquito-deploy and reached from
# GitHub only through a forced-command SSH key that always passes `deploy`:
# see README.md, "Automatic deploy".
#
# Installed a second time as /usr/local/sbin/mosquito-deploy-test, it deploys
# the test branch instead: its own checkout, docker-compose.test.yml, ports
# 8001/3001. The name decides, not an argument or env var, so the forced-command
# key for test can never reach the live stack.
# ponytail: no automatic rollback on failure; run `rollback` by hand.
set -euo pipefail

if [[ "$(basename "$0")" == *-test ]]; then
  BRANCH=test NAME=mosquito_test COMPOSE_FILE=docker-compose.test.yml
  DB=mosquito_dashboard_test API_PORT=8001 FE_PORT=3001
  REPO="${REPO:-/srv/Dashboard/dashboard-test}"
else
  BRANCH=main NAME=mosquito COMPOSE_FILE=docker-compose.yml
  DB=mosquito_dashboard API_PORT=8000 FE_PORT=3000
  REPO="${REPO:-/srv/Dashboard/dashboard}"
fi
REPO_USER="${REPO_USER:-kelvin}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/mosquito}"
KEEP_PREDEPLOY="${KEEP_PREDEPLOY:-5}"
LOCK="${LOCK:-/run/$NAME-deploy.lock}"
LOG_FILE="${LOG_FILE:-/var/log/$NAME-deploy.log}"

[ "$(id -u)" -eq 0 ] || { echo "run as root" >&2; exit 1; }

mode="${1:-deploy}"
target="${2:-}"
case "$mode" in
  deploy) [ -z "$target" ] || [[ "$target" =~ ^[0-9a-f]{40}$ ]] || { echo "not a commit sha: $target" >&2; exit 2; } ;;
  rollback) [[ "$target" =~ ^[0-9a-f]{40}$ ]] || { echo "usage: $0 rollback <40-char sha>" >&2; exit 2; } ;;
  *) echo "usage: $0 deploy [<sha>] | rollback <sha>" >&2; exit 2 ;;
esac

# Run detached from the SSH session, so a dropped connection or a cancelled
# GitHub job cannot kill a deploy halfway through `compose up`. The caller
# takes the lock (one deploy at a time), the detached copy inherits it, and
# the caller follows the log and returns the real exit code.
if [ -z "${DEPLOY_DETACHED:-}" ]; then
  exec 9>"$LOCK"
  flock -n 9 || { echo "another deploy is running" >&2; exit 1; }
  : > "$LOG_FILE"
  DEPLOY_DETACHED=1 setsid "$0" "$@" >> "$LOG_FILE" 2>&1 < /dev/null &
  pid=$!
  tail -n +1 -f --pid="$pid" "$LOG_FILE" &
  rc=0; wait "$pid" || rc=$?
  wait
  exit "$rc"
fi

git_() { sudo -u "$REPO_USER" -H git -C "$REPO" "$@"; }

# Root runs Docker in this checkout, which REPO_USER can write to. Anything
# here that is not exactly a commit of $BRANCH (hand edits, untracked files such
# as a docker-compose.override.yml, local commits) would run as root: refuse.
if [ -n "$(git_ status --porcelain)" ]; then
  echo "the checkout has changes or untracked files; not deploying:" >&2
  git_ status --short >&2
  exit 1
fi
git_ fetch --quiet origin "$BRANCH"
git_ merge-base --is-ancestor HEAD "origin/$BRANCH" ||
  { echo "the checkout has commits that are not on origin/$BRANCH; not deploying" >&2; exit 1; }

old=$(git_ rev-parse HEAD)
target=$(git_ rev-parse "${target:-origin/$BRANCH}^{commit}")
git_ merge-base --is-ancestor "$target" "origin/$BRANCH" ||
  { echo "$target is not on $BRANCH; not deploying" >&2; exit 1; }

if [ "$mode" = deploy ]; then
  # A queued older run must never move production backwards.
  if [ "$old" != "$target" ] && git_ merge-base --is-ancestor "$target" "$old"; then
    echo "already at $old, which is newer than $target; nothing to do"
    exit 0
  fi
  git_ merge --ff-only --quiet "$target"
else
  git_ reset --quiet --hard "$target"
fi
[ "$(git_ rev-parse HEAD)" = "$target" ] || { echo "checkout is not at $target" >&2; exit 1; }
echo "$mode: $old -> $target"

wait_for() {  # url, name
  for _ in $(seq 1 60); do
    curl -fsS -o /dev/null --max-time 5 "$1" && { echo "$2 is up"; return 0; }
    sleep 3
  done
  echo "$2 did not come up at $1" >&2
  return 1
}

# Only the committed compose file: an override file or COMPOSE_FILE in .env
# must not change what root runs.
compose() { docker compose -f "$COMPOSE_FILE" "$@"; }

cd "$REPO/mosquito_dashboard_be"

# Migrations run on API start, so take a dump first. Named like backup.sh's
# nightly dumps, so its KEEP_LOCAL_DAYS pruning also applies; we keep only the
# newest few of our own besides.
umask 077
mkdir -p "$BACKUP_DIR"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
dump="$BACKUP_DIR/${NAME}_predeploy_$stamp.sql.gz"
tmp=$(mktemp "$BACKUP_DIR/.partial.XXXXXX")
trap 'rm -f "$tmp"' EXIT
# On a stack's first deploy (or after a reboot that left it down) the database
# is not running yet and `exec` would fail; start it and wait for its
# healthcheck. A no-op when it is already up.
compose up -d --wait db
compose exec -T db pg_dump -U mosquito "$DB" | gzip > "$tmp"
mv "$tmp" "$dump"
echo "database backed up to $dump"
ls -1t "$BACKUP_DIR"/"${NAME}"_predeploy_*.sql.gz | tail -n +"$((KEEP_PREDEPLOY + 1))" | xargs -r rm -f

compose up -d --build
wait_for "http://127.0.0.1:$API_PORT/" "API"

cd "$REPO/mosquito_dashboard_fe"
compose up -d --build
wait_for "http://127.0.0.1:$FE_PORT/login" "frontend"

docker image prune -f >/dev/null
echo "deployed $target"
