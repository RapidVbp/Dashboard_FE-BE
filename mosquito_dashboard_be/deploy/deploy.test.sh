#!/bin/bash
# Checks deploy.sh's control flow against a scratch git repo, with fake
# docker / sudo / curl / flock / id on PATH: never touches Docker or a server.
# Usage: deploy/deploy.test.sh
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
bin="$tmp/bin"; mkdir "$bin"
export LOG="$tmp/calls"

fake() { printf '#!/bin/bash\n%s\n' "$2" > "$bin/$1"; chmod +x "$bin/$1"; }
fake id     'echo 0'
fake flock  'exit 0'
fake sleep  'exit 0'
fake sudo   'shift 3; exec "$@"'                      # sudo -u USER -H cmd...
fake docker 'echo "$(basename "$PWD") docker $*" >> "$LOG"; [[ "$*" == *pg_dump* ]] && echo dump; exit 0'
fake curl   'for a; do u=$a; done; echo "curl $u" >> "$LOG"; [[ "$u" != *"${CURL_FAIL:-none}"* ]]'
export PATH="$bin:$PATH"

# origin with one commit, the "server" checkout of it, then a new commit on origin.
git init -q --bare -b main "$tmp/origin.git"
git clone -q "$tmp/origin.git" "$tmp/work" 2>/dev/null
mkdir -p "$tmp/work/mosquito_dashboard_be" "$tmp/work/mosquito_dashboard_fe"
echo 1 > "$tmp/work/mosquito_dashboard_be/f"; echo 1 > "$tmp/work/mosquito_dashboard_fe/f"
git -C "$tmp/work" add -A; git -C "$tmp/work" -c user.name=t -c user.email=t@t commit -qm one
git -C "$tmp/work" push -q origin main
git clone -q "$tmp/origin.git" "$tmp/server"
echo 2 > "$tmp/work/mosquito_dashboard_be/f"
git -C "$tmp/work" -c user.name=t -c user.email=t@t commit -qam two
git -C "$tmp/work" push -q origin main
new=$(git -C "$tmp/work" rev-parse HEAD)

run() { REPO="$tmp/server" BACKUP_DIR="$tmp/backups" LOCK="$tmp/lock" KEEP_PREDEPLOY=2 "$here/deploy.sh"; }

# 1. A tracked file edited on the server: refuse, touch nothing.
echo hand-edit > "$tmp/server/mosquito_dashboard_fe/f"
if run 2>/dev/null; then echo "FAIL: deployed over a hand edit"; exit 1; fi
[ ! -s "$LOG" ]
git -C "$tmp/server" checkout -q -- .

# 2. API never comes up: fail before the frontend is rebuilt.
if CURL_FAIL=8000 run >/dev/null 2>&1; then echo "FAIL: deployed with the API down"; exit 1; fi
[ "$(git -C "$tmp/server" rev-parse HEAD)" = "$new" ]   # pulled
! grep -q '^mosquito_dashboard_fe docker' "$LOG"
: > "$LOG"

# 3. Happy path: dump, then backend, then frontend, in that order.
out=$(run)
grep -qx "deployed $new" <<<"$out"
diff <(grep docker "$LOG" | cut -d' ' -f1,3-) - <<'X'
mosquito_dashboard_be compose exec -T db pg_dump -U mosquito mosquito_dashboard
mosquito_dashboard_be compose up -d --build
mosquito_dashboard_fe compose up -d --build
mosquito_dashboard_fe image prune -f
X

# 4. Only the newest KEEP_PREDEPLOY pre-deploy dumps are kept.
touch -t 202001010000 "$tmp/backups/mosquito_predeploy_A.sql.gz" "$tmp/backups/mosquito_predeploy_B.sql.gz"
run >/dev/null
[ "$(ls "$tmp/backups"/mosquito_predeploy_*.sql.gz | wc -l)" -eq 2 ]

echo "ok"
