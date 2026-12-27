# Mosquito Dashboard — Backend

REST API and MQTT ingester for the Mosquito Surveillance Dashboard. Field
traps publish environmental sensor readings and mosquito detections over MQTT;
this service stores them in PostgreSQL and serves them to the dashboard
frontend ([mosquito_dashboard_fe](../mosquito_dashboard_fe))
and to external consumers through a read-only, API-key-protected public API.

## Stack

- Python 3.13, FastAPI, Uvicorn
- SQLAlchemy 2 + Alembic, PostgreSQL 16
- MQTT via `fastapi-mqtt` (gmqtt), Eclipse Mosquitto 2 broker
- JWT auth (PyJWT, bcrypt), email via Resend, browser push via `pywebpush`
- Dependencies managed with [uv](https://docs.astral.sh/uv/) (`pyproject.toml`, `uv.lock`)
- Tests: pytest on in-memory SQLite

## Running locally

### With Docker Compose

```bash
# create .env first (see "Environment variables" below)
docker compose up -d --build
```

This starts PostgreSQL (port 5432), Mosquitto (port 1883, anonymous access)
and the API on http://localhost:8000. The API container runs
`alembic upgrade head` and then Uvicorn. Compose overrides `DATABASE_URL`,
`MQTT_BROKER` and `MQTT_PORT` to point at its own containers.

`docker-compose.test.yml` runs a separate test stack (API on 8001, Postgres on
5433, Mosquitto on 1884) and reads `.env.test`.

### Without Docker

Needs Python 3.13, uv, a PostgreSQL database and an MQTT broker.

```bash
uv sync                                   # installs app + dev dependencies into .venv
uv run alembic upgrade head               # apply migrations
uv run uvicorn app.core.main:app --reload --port 8000
```

On startup the app connects to the database and the MQTT broker, then starts its
background jobs scheduler. If the database or the broker can't be reached, the app
exits; if the jobs scheduler fails, the error is printed and the API keeps running.

## Environment variables

Read from the environment or a `.env` file in the repo root. Never commit
`.env` (it is gitignored). Names and purpose only:

**Required** (`app/core/config.py`, the app will not start without them):

| Name | Purpose |
|---|---|
| `POSTGRES_PASSWORD` | Password for the `mosquito` database role. Compose refuses to start without it, and builds both the database's password and `DATABASE_URL` from it |
| `DATABASE_URL` | SQLAlchemy URL of the PostgreSQL database (also used by Alembic). Compose overrides this; set it yourself only when running without Docker |
| `JWT_SECRET_KEY` | Secret for signing access/refresh tokens |
| `JWT_ALGORITHM` | JWT signing algorithm (e.g. `HS256`) |
| `JWT_EXPIRATION_TIME` | Required by `Settings` (integer); not currently read elsewhere |
| `JWT_REFRESH_TOKEN_EXPIRE_SECONDS` | Refresh token lifetime |
| `RESEND_API_KEY` | Resend API key for outgoing email |
| `EMAIL_FROM` | Sender address for outgoing email |
| `MQTT_BROKER` | MQTT broker host |
| `MQTT_PORT` | MQTT broker port |
| `TOPIC_SENSOR_DATA` | MQTT subscription for sensor readings (see below) |
| `TOPIC_MOSQUITO_COUNT` | MQTT subscription for mosquito detections (see below) |
| `MQTT_CLIENT_ID` | MQTT client id of this service |

**Optional** (have defaults):

| Name | Purpose |
|---|---|
| `MQTT_USERNAME`, `MQTT_PASSWORD` | Broker credentials. Empty = connect anonymously; both must be set once the broker has a `password_file`, or the ACL denies every subscription. See "MQTT broker access" |
| `CORS_ORIGINS` | Comma-separated allowed origins (default includes `http://localhost:3000`) |
| `SQL_ECHO` | Log every SQL statement |
| `JWT_ACCESS_TOKEN_EXPIRE_SECONDS` | Access token lifetime (default 1800) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_CLAIMS_EMAIL` | Web push (VAPID) keys; browser push is only configured when all three are set |
| `DASHBOARD_BASE_URL` | Frontend URL used for links in emails |
| `NOTIFY_*`, `MONITOR_*`, `AUDIT_RETENTION_DAYS` | Alert thresholds, job intervals and retention periods |
| `NOMINATIM_URL`, `NOMINATIM_USER_AGENT`, `NOMINATIM_TIMEOUT`, `NOMINATIM_MIN_INTERVAL` | Reverse geocoding of device positions |
| `DEVICE_MIN_MOVE_METRES`, `DEVICE_GEOCODE_RETRY_SECONDS` | Device relocation / geocode retry tuning |

The notification-related variables are documented in
[docs/notifications/DEPLOYMENT.md](docs/notifications/DEPLOYMENT.md).

## Tests

```bash
uv run pytest -q
```

Tests use in-memory SQLite and `tests/conftest.py` sets defaults for every
required setting, so no `.env`, database or broker is needed. CI
(`.github/workflows/ci.yml`) runs the same command on every push and pull
request.

## Database migrations

Migrations live in `alembic/versions/`. Alembic reads `DATABASE_URL` from the
environment / `.env`.

```bash
uv run alembic upgrade head                              # apply
uv run alembic revision --autogenerate -m "describe change"  # create
```

The Docker image applies `alembic upgrade head` on every container start.

## Rotating the database password

`POSTGRES_PASSWORD` only initialises a *new* data volume. On an existing
database, changing it in `.env` does nothing until the role itself is altered,
and the API will then fail to connect with the old one. Do both, in this
order, as root on the server:

```bash
cd /path/to/mosquito_dashboard_be
deploy/backup.sh                                     # take a backup first
NEW=$(openssl rand -base64 24 | tr -d '/+=')         # no URL-unsafe characters
docker compose exec -T db psql -U mosquito -d mosquito_dashboard \
  -c "ALTER USER mosquito WITH PASSWORD '$NEW';"
sed -i '/^POSTGRES_PASSWORD=/d' .env                  # delete the old line: appending
printf 'POSTGRES_PASSWORD=%s\n' "$NEW" >> .env       # alone leaves it in the file
docker compose up -d                                 # recreates api with the new URL
docker compose logs --tail 20 api                    # confirm it connected
```

The `sed` matters. Compose reads the *last* `POSTGRES_PASSWORD` line, so merely
appending works — and silently keeps the old password in `.env`, where the
nightly config archive then copies it offsite every night from now on.

Store the new value in the password manager. `deploy/backup.sh` keeps working
throughout: it runs `pg_dump` inside the container over the local socket and
never uses the password.

If you are rotating because a secret *leaked*, changing it is not enough: the
old value stays readable in the config archives for `KEEP_REMOTE_DAYS` (30) on
Drive and `KEEP_LOCAL_DAYS` (14) locally. Prune those too, or accept that the
exposure window is the retention period rather than the moment of rotation.

## Backups

`deploy/backup.sh` makes a gzipped `pg_dump` of the production database and
keeps two copies: one on the server in `/var/backups/mosquito` (14 days) and
one in Google Drive, encrypted, through rclone (30 days).

Each run also writes `mosquito-config_<date>.tar.gz` beside the dump, on the
same schedule and with the same retention. A dump restores the data; this
restores the stack's ability to run. It holds `.env` and
`mosquitto/config/passwd` (both untracked, and unrecoverable if the server is
lost), `mosquitto/config/acl` (tracked, included because the server's copy can
diverge) and root's crontab.

It does **not** hold `rclone.conf`: that is what decrypts these archives, so
shipping it inside one would be circular. It lives in the password manager
(setup step 3). Treat that entry as root-equivalent for this system — it is the
crypt keys plus write access to the backup destination.

Be clear about what the archive is worth to an attacker. The dump alone holds
emails and password hashes; the config archive holds `JWT_SECRET_KEY`,
`RESEND_API_KEY`, `POSTGRES_PASSWORD` and the MQTT credentials in usable form.
Excluding `rclone.conf` protects someone who obtains an archive, not someone
who obtains the passphrase — and the latter now gets a working credential set
rather than just data. That is an accepted trade for being able to rebuild.

If a run prints a `WARNING: ... missing` line, one of the two required secrets
is gone from the server. It still writes the archive with whatever remains,
names it `...PARTIAL.tar.gz` so it can never be mistaken for a good one, sends
a `/fail` ping and exits non-zero.

Run everything below as root on the server (`sudo -i`): cron, Docker and the
rclone config must all belong to the same user.

### One-time setup

1. Install rclone: `curl https://rclone.org/install.sh | bash`
2. Connect Google Drive. Run `rclone config` and choose: `n` (new remote),
   name `gdrive`, storage `drive`, leave client id and secret blank, scope
   `drive.file` (rclone only sees files it created), then answer `n` to
   "Use web browser to automatically authenticate". It prints an
   `rclone authorize "drive" ...` command: run that on a computer with a
   browser and rclone installed, sign in with the project's Google account,
   and paste the token it prints back into the server.
3. Add encryption on top. Run `rclone config` again: `n`, name
   `mosquito-backup`, storage `crypt`, remote `gdrive:mosquito-backups`,
   filename encryption `standard`, and let rclone generate both passwords
   (the password and the "password2" salt). Then run
   `rclone config show mosquito-backup` and **store its whole output in the
   project's password manager**: it holds both passwords and the settings.
   Without them the Drive copies cannot be read, and nobody can recover them.
4. Test: `/path/to/mosquito_dashboard_be/deploy/backup.sh`, then
   `ls -l /var/backups/mosquito` and `rclone ls mosquito-backup:`.
5. Schedule it nightly at 02:00:

   ```bash
   /path/to/mosquito_dashboard_be/deploy/install-backup-cron.sh
   ```

   It checks rclone is configured, writes the cron line with absolute paths,
   and creates `/var/log/mosquito-backup.log`. Re-running it replaces that one
   line and leaves the rest of the crontab alone, so it is safe to run again
   after a redeploy or to change the hour (`HOUR=3 deploy/install-backup-cron.sh`).
   `--dry-run` prints the crontab it would install without touching anything.

Check `/var/log/mosquito-backup.log` after the first night. A good run ends with
a `copied to mosquito-backup:` line and nothing after it. That line is not on
its own proof of success — an incomplete run prints it too, then a
`config backup incomplete` line. Absence of any `WARNING`/`incomplete` line is
the actual marker. Retention and paths can be changed with
the `KEEP_LOCAL_DAYS`, `KEEP_REMOTE_DAYS`, `BACKUP_DIR` and `RCLONE_REMOTE`
variables at the top of the script.

A failed run only writes to that log, so nobody notices on their own. To be
alerted, create a free check at [healthchecks.io](https://healthchecks.io)
(period 1 day, grace 2 hours) and pass its URL when scheduling:

```bash
HEALTHCHECK_URL=https://hc-ping.com/<uuid> deploy/install-backup-cron.sh
```

The script pings it only after a fully successful run; if a night is missed,
healthchecks.io emails you.

### Restore drill (safe, touches nothing live)

Restore a backup into a throwaway database next to the real one and check it:

```bash
cd /path/to/mosquito_dashboard_be
FILE=/var/backups/mosquito/mosquito_2026-11-24_0200.sql.gz   # or: rclone copy mosquito-backup:<name> /tmp/
docker compose exec -T db createdb -U mosquito restore_check
gunzip -c "$FILE" | docker compose exec -T db psql -q -v ON_ERROR_STOP=1 --single-transaction -U mosquito -d restore_check
docker compose exec -T db psql -U mosquito -d restore_check -c "select count(*) from devices;"
docker compose exec -T db dropdb -U mosquito restore_check
```

The restore line must end without an error; any error stops it and rolls it
back. Note the date and the counts each time you run the drill.

### Real restore (replaces the live database)

Only after confirming the backup with the drill above. Run it as one block:
it stops at the first error, and it backs up the current database first, so
the restore itself can be undone.

```bash
( set -e                           # brackets: an error stops the block, not your SSH session
cd /path/to/mosquito_dashboard_be
FILE=/var/backups/mosquito/mosquito_2026-11-24_0200.sql.gz   # the backup to restore
test -s "$FILE"                    # stop here if the file is missing or empty
deploy/backup.sh                   # safety copy of the database being replaced
docker compose stop api
docker compose exec -T db dropdb --force -U mosquito mosquito_dashboard
docker compose exec -T db createdb -U mosquito mosquito_dashboard
gunzip -c "$FILE" | docker compose exec -T db psql -q -v ON_ERROR_STOP=1 --single-transaction -U mosquito -d mosquito_dashboard
docker compose start api
)
```

### Restoring the config archive

Needed when rebuilding the stack on a new server, where the repo is a fresh
checkout and `.env` and `mosquitto/config/passwd` do not exist. Unpack it over
the checkout *before* the first `docker compose up`, then restore the database
as above.

On a new server `/var/backups/mosquito` is empty — the backups are in Drive, and
reaching them needs rclone rebuilt from the password manager first. That is the
one step this whole arrangement depends on, and it only ever runs on the worst
day, so it is spelled out here rather than cross-referenced:

```bash
curl https://rclone.org/install.sh | bash              # 1. rclone
rclone config file                                     # 2. path it expects
# Paste the stored `rclone config show mosquito-backup` output (setup step 3)
# into that file, including the [mosquito-backup] header and both passwords,
# plus the [gdrive] section it depends on.
rclone ls mosquito-backup:                             # 3. names and sizes
```

A name ending `.PARTIAL.tar.gz` was written with a secret already missing. Take
the newest archive without it.

```bash
cd /path/to/mosquito_dashboard_be
rclone copy mosquito-backup:mosquito-config_2026-11-24_0200.tar.gz /tmp/
CFG=/tmp/mosquito-config_2026-11-24_0200.tar.gz   # or a local path if the server lived
tar tzf "$CFG"                     # look before you overwrite anything
tar xzf "$CFG" --exclude crontab.root   # .env, passwd and acl land in place
tar xzf "$CFG" -C /tmp crontab.root     # the crontab is for reading, not piping blindly
```

`mosquitto.conf` is not in the archive — it is tracked, so the checkout already
has it. Run as root so `tar` restores the archived modes: `.env` and `passwd`
come back `0600` rather than whatever the umask would have given them.

Check `/tmp/crontab.root` and reinstall the backup line with
`deploy/install-backup-cron.sh` rather than `crontab /tmp/crontab.root`: the
old crontab may reference paths that no longer exist on the new server.

## Automatic deploy

Every push to `main` runs `.github/workflows/deploy.yml`: backend tests and the
frontend build first, then, only if both pass, an SSH call to the VPS that runs
`deploy/deploy.sh` for **that exact commit**. The script:

1. refuses if the checkout is not exactly a commit of `main`: edited or
   untracked files (for example a `docker-compose.override.yml`) or local
   commits. Root runs Docker there, so anything else would run as root;
2. does nothing if production is already on a newer commit, so a queued older
   run never moves it back;
3. fast-forwards the checkout to the commit (as `kelvin`);
4. dumps the database to `/var/backups/mosquito/mosquito_predeploy_<stamp>.sql.gz`
   (it keeps the newest 5);
5. rebuilds the API with only the committed `docker-compose.yml`, which runs
   `alembic upgrade head` on start, and waits for it;
6. rebuilds the frontend the same way and waits for it.

It runs detached on the server, so a dropped connection or a cancelled job
cannot stop it halfway. Its output is in `/var/log/mosquito-deploy.log`.

**If a deploy fails** the job goes red and the new code stays checked out. A
failed build leaves the old container running. A failed migration leaves the
API down. Fix forward with a new commit, or go back to the last good commit:

```bash
sudo /usr/local/sbin/mosquito-deploy rollback <full sha of the good commit>
```

Rollback does not undo a migration that already ran. For that, restore the
pre-deploy dump (see "Backups"). The next push to `main` deploys normally again.
You can also redeploy the current `main` from GitHub: Actions > Deploy > Run
workflow.

`deploy/deploy.test.sh` checks the script against a scratch repo with fake
Docker; it never touches a server.

### One-time setup

The deploy job is skipped until this is done. First make sure the server
checkout is clean: `sudo -u kelvin -H git -C /srv/Dashboard/dashboard status`
must show nothing. A file edited by hand on the server (for example
`mosquitto/config/acl`) has to be committed or reverted, or every deploy refuses.

On the server, as root (`sudo -i`):

```bash
# 1. A root-owned copy of the script. It never updates itself from the
#    checkout. Re-run this line whenever deploy/deploy.sh changes.
install -o root -g root -m 755 /srv/Dashboard/dashboard/mosquito_dashboard_be/deploy/deploy.sh /usr/local/sbin/mosquito-deploy

# 2. Let kelvin run exactly that, and nothing else, as root without a password.
echo 'kelvin ALL=(root) NOPASSWD: /usr/local/sbin/mosquito-deploy' > /etc/sudoers.d/mosquito-deploy
chmod 440 /etc/sudoers.d/mosquito-deploy
visudo -cf /etc/sudoers.d/mosquito-deploy
```

On your own computer, make a key used only for this:

```bash
ssh-keygen -t ed25519 -N '' -C github-deploy -f ./github_deploy_key
```

Append one line to `/home/kelvin/.ssh/authorized_keys` on the server. Because of
`restrict` and `command=`, this key can only ever run `mosquito-deploy deploy
<sha>`, with no shell and no forwarding. Whatever the client asks for is passed
as the single `<sha>` argument, and the script rejects anything that is not a
40-character commit of `main`:

```
restrict,command="sudo /usr/local/sbin/mosquito-deploy deploy \"$SSH_ORIGINAL_COMMAND\"" ssh-ed25519 AAAA...(contents of github_deploy_key.pub) github-deploy
```

Then, in GitHub (repo Settings):

1. **Environments > New environment** called `production`.
   - Under **Deployment branches and tags**, choose **Selected branches** and add
     `main`, so a workflow on any other branch cannot read the key.
   - Add these environment secrets:
     - `DEPLOY_SSH_KEY`: the whole of `github_deploy_key` (the private key).
     - `DEPLOY_HOST`: the server's address.
     - `DEPLOY_USER`: `kelvin`.
     - `DEPLOY_KNOWN_HOSTS`: the output of `ssh-keyscan -t ed25519 <server address>`.
       Check that its fingerprint matches `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`
       run on the server.
   - Optionally, add yourself under **Required reviewers**. Each deploy then
     waits for your click.
2. **Secrets and variables > Actions > Variables**: add `DEPLOY_ENABLED` = `true`.

Delete `github_deploy_key` from your computer once it is in GitHub. To revoke
access, remove its line from `authorized_keys`.

### Test deploy

Every push to the `test` branch goes through the same CI and the same script to
the test stack (`docker-compose.test.yml` in both apps, API on 8001, frontend on
3001, behind `deploy/nginx-test.conf`). The script deploys `test` when it is
installed under the name `mosquito-deploy-test`, from its own checkout at
`/srv/Dashboard/dashboard-test`, so it never touches the live checkout. Its log
is `/var/log/mosquito_test-deploy.log`, and its dumps are named
`mosquito_test_predeploy_*`. The test stack has login codes turned off
(`TWO_FACTOR_DISABLED`).

One-time setup, on the server as root:

```bash
sudo -u kelvin -H git clone -b test git@github.com:RapidVbp/Dashboard_FE-BE.git /srv/Dashboard/dashboard-test
cd /srv/Dashboard/dashboard-test
# Gitignored files the test stack needs. The test broker shares the live
# broker's passwd/acl, and compose reads MQTT_USERNAME/MQTT_PASSWORD from .env.
cp /srv/Dashboard/dashboard/mosquito_dashboard_be/.env mosquito_dashboard_be/.env
cp /srv/Dashboard/dashboard/mosquito_dashboard_be/mosquitto/config/passwd mosquito_dashboard_be/mosquitto/config/
chown 1883:1883 mosquito_dashboard_be/mosquitto/config/passwd; chmod 640 mosquito_dashboard_be/mosquitto/config/passwd
chmod o+x mosquito_dashboard_be/mosquitto/config
# and mosquito_dashboard_be/.env.test + mosquito_dashboard_fe/.env.test
# (the test API URL), copied from wherever the test stack ran before.

install -o root -g root -m 755 mosquito_dashboard_be/deploy/deploy.sh /usr/local/sbin/mosquito-deploy-test
echo 'kelvin ALL=(root) NOPASSWD: /usr/local/sbin/mosquito-deploy-test' > /etc/sudoers.d/mosquito-deploy-test
chmod 440 /etc/sudoers.d/mosquito-deploy-test && visudo -cf /etc/sudoers.d/mosquito-deploy-test
```

If the test stack already runs from the live checkout, stop it there first
(`docker compose -f docker-compose.test.yml down` in each app, no `-v`). The
compose project names stay the same, so the test database volume carries over.

Make a **second** key (`ssh-keygen -t ed25519 -N '' -C github-deploy-test -f ./github_deploy_test_key`)
and add it to `authorized_keys` with the test command:

```
restrict,command="sudo /usr/local/sbin/mosquito-deploy-test deploy \"$SSH_ORIGINAL_COMMAND\"" ssh-ed25519 AAAA...(github_deploy_test_key.pub) github-deploy-test
```

In GitHub, create an environment called `test`, restricted to the `test`
branch, with the same four secrets (`DEPLOY_SSH_KEY` = the test key). Then
add the variable `DEPLOY_TEST_ENABLED` = `true`.

If `test` is force-pushed, the script refuses, because the checkout's commit
is no longer on `origin/test`. Reset it by hand:
`sudo -u kelvin -H git -C /srv/Dashboard/dashboard-test reset --hard origin/test`
after a fetch.

**What this trusts:** anyone who can push to `main` can already run code as
root through the Dockerfiles, and anyone with a shell as `kelvin` can now run
the deploy as root. Protect `main` (pull requests and passing checks required)
and the `kelvin` account accordingly. The same goes for `test`: a push there
also runs as root on the same server, so protect it like `main`.

## API documentation

- Interactive Swagger UI: `http://localhost:8000/docs` (FastAPI default)
- Public data API (API-key access, `/api/v1/...`): [docs/public_api.md](docs/public_api.md)
- Notification system: [docs/notifications/README.md](docs/notifications/README.md)

## MQTT broker access

The broker listens on 1883 and still accepts anonymous connections, because
the field devices have no credentials in their firmware. `mosquitto/config/acl`
makes anonymous access **publish-only**: a device can send its own readings,
but no anonymous client can subscribe, so nobody can connect from the internet
and harvest the network's data. The API subscribes, so it needs a real account.

`mosquitto/config/passwd` holds a password hash and is gitignored — create it
on the server. **Mosquitto will not start if the file is missing**, so do this
before deploying a config that references it:

```bash
cd /path/to/mosquito_dashboard_be
MQTT_PW=$(openssl rand -base64 24 | tr -d '/+=')
docker compose exec -T mosquitto mosquitto_passwd -c -b /mosquitto/config/passwd api "$MQTT_PW"
chown 1883:1883 mosquitto/config/passwd    # the uid mosquitto runs as
chmod 640 mosquitto/config/passwd
chmod o+x mosquitto/config                 # see below — without this it cannot
                                           # reach the file and refuses to start
printf 'MQTT_USERNAME=api\nMQTT_PASSWORD=%s\n' "$MQTT_PW" >> .env
docker compose up -d --force-recreate mosquitto   # a plain restart re-reads
                                                  # nothing: the config is a mount
docker compose logs --tail 20 api          # must show "Connected to MQTT broker"
```

`chmod o+x` on the *directory* is the part that is easy to miss. The broker
runs as uid 1883, which usually owns neither the checkout nor its group, so
without the execute bit it cannot traverse into `mosquitto/config` to open a
file it does own — and mosquitto exits with
`Error: Unable to open pwfile`, taking ingestion down with it. `o+x` grants
traversal, not listing; `passwd` stays `0640` and readable only by the broker.
If it fails to start, `docker logs <container>` names the file; comment out
`password_file` and `acl_file` and recreate to restore service while you fix it.

Store `MQTT_PW` in the password manager. Then verify both halves of the rule:

```bash
docker compose exec -T mosquitto sh -c \
 'mosquitto_sub -h localhost -t "mosquito_dashboard/#" -C 1 -W 5 > /tmp/o 2>&1 & sleep 1; \
  mosquitto_pub -h localhost -t mosquito_dashboard/acl-test/sensor_data -m LEAK; wait; cat /tmp/o'
```

`Timed out` is the pass: the publish was accepted (what devices do) and the
anonymous subscriber never received it. `LEAK` means the ACL is not in force.

Don't test the subscribe on its own — mosquitto grants a wildcard subscription
and filters per message on delivery, so a bare `mosquitto_sub` prints
`Granted QoS 0` and times out whether or not the ACL is working.

If a device stops reporting after this change, it is publishing to a topic the
ACL does not list — check `docker compose logs mosquitto` for denied topics
rather than reverting blind.

**What this does not fix:** anyone can still publish *as* a device, since
publishing needs no credentials. Closing that means per-device usernames and
TLS, which is a firmware rollout across the fleet, not a config change.

## MQTT topics

The service subscribes to `TOPIC_SENSOR_DATA` and `TOPIC_MOSQUITO_COUNT`, plus
the same two with a `_test` suffix. Topics are parsed as
`mosquito_dashboard/<device_uuid>/<event_type>`, so the expected values are:

| Topic | Payload |
|---|---|
| `mosquito_dashboard/+/sensor_data` | Environmental reading (temperature, humidity, pressure, battery, trap status, optional GPS fix) |
| `mosquito_dashboard/+/mosquito_data` | Batch of mosquito detections (species, genus, sex, model confidence, ...) |
| `mosquito_dashboard/+/sensor_data_test`, `mosquito_dashboard/+/mosquito_data_test` | Same payloads from a device in Test mode: stored and marked as test; they do not trigger notifications or add to the device's mosquito total |

The `<device_uuid>` must belong to a registered device. Messages from unknown
devices are not stored as readings; they are recorded as sightings so the
dashboard can offer to register the device. Payload handling is in
`app/core/mqtt_client.py`.

## Frontend connection

The frontend calls this API over HTTP using `NEXT_PUBLIC_BACKEND_API_URL`
(e.g. `http://localhost:8000` locally) with a JWT bearer token. The
frontend's origin must be listed in `CORS_ORIGINS`.

## Licence

MIT — see [LICENSE](../LICENSE) at the repository root.
