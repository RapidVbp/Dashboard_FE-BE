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

old=$(git -C "$tmp/server" rev-parse HEAD)

# DEPLOY_DETACHED: skip the setsid/tail wrapper (Linux-only; not tested here).
run() { DEPLOY_DETACHED=1 REPO="$tmp/server" BACKUP_DIR="$tmp/backups" LOCK="$tmp/lock" KEEP_PREDEPLOY=2 "$here/deploy.sh" "$@"; }
refuses() { if run "$@" >/dev/null 2>&1; then echo "FAIL: deployed: $*"; exit 1; fi; }

# 1. Bad arguments never reach git.
refuses deploy 'HEAD;rm -rf /'
refuses rollback
[ ! -s "$LOG" ]

# 2. Anything in the checkout that is not a commit of main: refuse, touch nothing.
echo hand-edit > "$tmp/server/mosquito_dashboard_fe/f"
refuses deploy "$new"
git -C "$tmp/server" checkout -q -- .
echo 'services: {}' > "$tmp/server/mosquito_dashboard_be/docker-compose.override.yml"
refuses deploy "$new"
rm "$tmp/server/mosquito_dashboard_be/docker-compose.override.yml"
git -C "$tmp/server" -c user.name=t -c user.email=t@t commit -q --allow-empty -m local
refuses deploy "$new"
git -C "$tmp/server" reset -q --hard "$old"
refuses deploy 0123456789012345678901234567890123456789   # not on main
[ ! -s "$LOG" ]

# 3. API never comes up: fail before the frontend is rebuilt.
CURL_FAIL=8000 refuses deploy "$new"
[ "$(git -C "$tmp/server" rev-parse HEAD)" = "$new" ]
! grep -q '^mosquito_dashboard_fe docker' "$LOG"
: > "$LOG"

# 4. Happy path: dump, then backend, then frontend, only the committed compose file.
out=$(run deploy "$new")
grep -qx "deployed $new" <<<"$out"
diff <(grep docker "$LOG" | cut -d' ' -f1,3-) - <<'X'
mosquito_dashboard_be compose -f docker-compose.yml up -d --wait db
mosquito_dashboard_be compose -f docker-compose.yml exec -T db pg_dump -U mosquito mosquito_dashboard
mosquito_dashboard_be compose -f docker-compose.yml up -d --build
mosquito_dashboard_fe compose -f docker-compose.yml up -d --build
mosquito_dashboard_fe image prune -f
X
: > "$LOG"

# 5. A queued run for an older commit does not move production back.
out=$(run deploy "$old")
grep -q "nothing to do" <<<"$out"
[ "$(git -C "$tmp/server" rev-parse HEAD)" = "$new" ]
[ ! -s "$LOG" ]

# 6. Rollback goes back on purpose, and rebuilds.
run rollback "$old" >/dev/null
[ "$(git -C "$tmp/server" rev-parse HEAD)" = "$old" ]
grep -q 'up -d --build' "$LOG"

# 7. Only the newest KEEP_PREDEPLOY pre-deploy dumps are kept, and no .partial left.
touch -t 202001010000 "$tmp/backups/mosquito_predeploy_A.sql.gz" "$tmp/backups/mosquito_predeploy_B.sql.gz"
run deploy >/dev/null   # no sha: origin/main
[ "$(ls "$tmp/backups"/mosquito_predeploy_*.sql.gz | wc -l)" -eq 2 ]
[ -z "$(ls -A "$tmp/backups" | grep partial || true)" ]

# 8. Installed as mosquito-deploy-test: the test branch, the test compose
#    files and database, ports 8001/3001; a commit only on main is refused.
git -C "$tmp/work" checkout -q -b test
git -C "$tmp/work" -c user.name=t -c user.email=t@t commit -q --allow-empty -m t1
git -C "$tmp/work" push -q origin test
git clone -q -b test "$tmp/origin.git" "$tmp/server-test"
git -C "$tmp/work" -c user.name=t -c user.email=t@t commit -q --allow-empty -m t2
git -C "$tmp/work" push -q origin test
tnew=$(git -C "$tmp/work" rev-parse HEAD)
ln -s "$here/deploy.sh" "$tmp/mosquito-deploy-test"
runt() { DEPLOY_DETACHED=1 REPO="$tmp/server-test" BACKUP_DIR="$tmp/backups" LOCK="$tmp/lock" "$tmp/mosquito-deploy-test" "$@"; }
git -C "$tmp/work" checkout -q main
git -C "$tmp/work" -c user.name=t -c user.email=t@t commit -q --allow-empty -m main-only
git -C "$tmp/work" push -q origin main
if runt deploy "$(git -C "$tmp/work" rev-parse HEAD)" >/dev/null 2>&1; then echo "FAIL: test deployed a main-only commit"; exit 1; fi
: > "$LOG"
out=$(runt deploy "$tnew")
grep -qx "deployed $tnew" <<<"$out"
[ "$(git -C "$tmp/server-test" rev-parse HEAD)" = "$tnew" ]
diff <(grep -v '^curl' "$LOG" | cut -d' ' -f1,3-) - <<'X'
mosquito_dashboard_be compose -f docker-compose.test.yml up -d --wait db
mosquito_dashboard_be compose -f docker-compose.test.yml exec -T db pg_dump -U mosquito mosquito_dashboard_test
mosquito_dashboard_be compose -f docker-compose.test.yml up -d --build
mosquito_dashboard_fe compose -f docker-compose.test.yml up -d --build
mosquito_dashboard_fe image prune -f
X
grep -q 'curl http://127.0.0.1:8001/' "$LOG" && grep -q 'curl http://127.0.0.1:3001/login' "$LOG"
ls "$tmp/backups"/mosquito_test_predeploy_*.sql.gz >/dev/null

echo "ok"
