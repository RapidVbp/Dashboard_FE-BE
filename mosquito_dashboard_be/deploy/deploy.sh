#!/bin/bash
# Deploys the latest origin/main to this server: pull, back up the database,
# rebuild the API (its container runs `alembic upgrade head` on start), wait
# for it, then rebuild the frontend and wait for it. Exits non-zero on any
# failure, so the GitHub deploy job goes red.
#
# Runs as root (Docker); git runs as REPO_USER, who holds the GitHub key.
# Installed root-owned at /usr/local/sbin/mosquito-deploy and reached only
# through a forced-command SSH key: see README.md, "Automatic deploy".
# ponytail: no automatic rollback; a failed deploy leaves the new code checked
#   out. Fix forward, or `git reset --hard <old sha>` and re-run this script.
set -euo pipefail

REPO="${REPO:-/srv/Dashboard/dashboard}"
REPO_USER="${REPO_USER:-kelvin}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/mosquito}"
KEEP_PREDEPLOY="${KEEP_PREDEPLOY:-5}"
LOCK="${LOCK:-/run/mosquito-deploy.lock}"

[ "$(id -u)" -eq 0 ] || { echo "run as root" >&2; exit 1; }

# One deploy at a time, even if two pushes land close together.
exec 9>"$LOCK"
flock -n 9 || { echo "another deploy is running" >&2; exit 1; }

git_() { sudo -u "$REPO_USER" -H git -C "$REPO" "$@"; }

# Hand edits to tracked files on the server would be silently overwritten or
# block the pull: stop and let a person look.
if [ -n "$(git_ status --porcelain --untracked-files=no)" ]; then
  echo "tracked files are modified on the server; not deploying:" >&2
  git_ status --short --untracked-files=no >&2
  exit 1
fi

old=$(git_ rev-parse HEAD)
git_ fetch --quiet origin main
git_ merge --ff-only --quiet origin/main
new=$(git_ rev-parse HEAD)
echo "deploying $old -> $new"

wait_for() {  # url, name
  for _ in $(seq 1 60); do
    curl -fsS -o /dev/null --max-time 5 "$1" && { echo "$2 is up"; return 0; }
    sleep 3
  done
  echo "$2 did not come up at $1" >&2
  return 1
}

cd "$REPO/mosquito_dashboard_be"

# Migrations run on API start, so take a dump first. Named like backup.sh's
# nightly dumps, so its KEEP_LOCAL_DAYS pruning also applies; we keep only the
# newest few of our own besides.
umask 077
mkdir -p "$BACKUP_DIR"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
dump="$BACKUP_DIR/mosquito_predeploy_$stamp.sql.gz"
tmp=$(mktemp "$BACKUP_DIR/.partial.XXXXXX")
docker compose exec -T db pg_dump -U mosquito mosquito_dashboard | gzip > "$tmp"
mv "$tmp" "$dump"
echo "database backed up to $dump"
ls -1t "$BACKUP_DIR"/mosquito_predeploy_*.sql.gz | tail -n +"$((KEEP_PREDEPLOY + 1))" | xargs -r rm -f

docker compose up -d --build
wait_for http://127.0.0.1:8000/ "API"

cd "$REPO/mosquito_dashboard_fe"
docker compose up -d --build
wait_for http://127.0.0.1:3000/login "frontend"

docker image prune -f >/dev/null
echo "deployed $new"
