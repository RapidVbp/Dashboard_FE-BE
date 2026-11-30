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
printf 'POSTGRES_PASSWORD=%s\n' "$NEW" >> .env       # remove any earlier line first
docker compose up -d                                 # recreates api with the new URL
docker compose logs --tail 20 api                    # confirm it connected
```

Store the new value in the password manager. `deploy/backup.sh` keeps working
throughout: it runs `pg_dump` inside the container over the local socket and
never uses the password.

## Backups

`deploy/backup.sh` makes a gzipped `pg_dump` of the production database and
keeps two copies: one on the server in `/var/backups/mosquito` (14 days) and
one in Google Drive, encrypted, through rclone (30 days). Run everything below
as root on the server (`sudo -i`): cron, Docker and the rclone config must all
belong to the same user.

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

Check `/var/log/mosquito-backup.log` after the first night: every run ends with
a `copied to mosquito-backup:` line. Retention and paths can be changed with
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
