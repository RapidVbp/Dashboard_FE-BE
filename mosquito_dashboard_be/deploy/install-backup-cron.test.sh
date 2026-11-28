#!/bin/bash
# Checks the one thing install-backup-cron.sh can get wrong: rewriting the
# crontab. Runs only --dry-run, with a fake `crontab` on PATH, so it never
# touches the real one.  Usage: deploy/install-backup-cron.test.sh
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

cat > "$tmp/crontab" <<'EOF'
#!/bin/bash
cat "$FAKE_CRONTAB"
EOF
chmod +x "$tmp/crontab"
export PATH="$tmp:$PATH"

run() { FAKE_CRONTAB="$tmp/current" "$here/install-backup-cron.sh" --dry-run; }

# 1. An unrelated line survives, and ours is added once.
printf '30 4 * * * /usr/bin/other-job\n' > "$tmp/current"
out=$(run)
grep -qF '/usr/bin/other-job' <<<"$out"
[ "$(grep -cF 'backup.sh' <<<"$out")" -eq 1 ]

# 2. Re-running over our own line replaces it instead of adding a second.
printf '%s\n' "$out" > "$tmp/current"
out=$(HOUR=5 run)
[ "$(grep -cF 'backup.sh' <<<"$out")" -eq 1 ]
grep -qE '^0 5 \* \* \* ' <<<"$out"
grep -qF '/usr/bin/other-job' <<<"$out"

# 3. An empty crontab ("no crontab for root" on stderr, exit 1) is not an error.
: > "$tmp/current"
[ "$(HEALTHCHECK_URL=https://hc-ping.com/x run)" = \
  "0 2 * * * HEALTHCHECK_URL=https://hc-ping.com/x $here/backup.sh >> /var/log/mosquito-backup.log 2>&1" ]

echo "ok"
