# Mosquito Surveillance Dashboard

Software for a network of field mosquito traps. Each trap runs an on-device
model that classifies insects it catches and reports them, along with
environmental sensor readings, over MQTT. This repository holds the service
that ingests and stores that data and the web dashboard that public-health
staff use to read it.

It exists because manual trap counts are slow: someone collects a trap, counts
and identifies the mosquitoes by hand, and the result arrives days later. The
traps report continuously instead, and the dashboard shows what is being
caught, where, and how that is changing.

## How it fits together

```
field traps ──MQTT──▶ Mosquitto ──▶ FastAPI ingester ──▶ PostgreSQL
                                          │
                                          ├──▶ Next.js dashboard (web UI)
                                          └──▶ read-only public API (API key)
```

- **`mosquito_dashboard_be/`** — FastAPI service. Subscribes to the broker,
  validates and stores readings and detections, serves the dashboard's API,
  runs scheduled jobs (offline-device detection, digests, alerting), and
  exposes a read-only public API for external consumers.
  Python 3.13, SQLAlchemy 2 + Alembic, PostgreSQL 16.
- **`mosquito_dashboard_fe/`** — Next.js 16 dashboard: map, historical and
  sensor data, device and cluster management, surveillance reports, model
  performance, notifications, users and system health.
  React 19, TypeScript, Tailwind 4, TanStack Query, Leaflet, Recharts.

Each directory has its own README covering setup, environment variables and
operations. Start there:

- [Backend README](mosquito_dashboard_be/README.md) — running the stack,
  migrations, backups and restores, MQTT topics
- [Frontend README](mosquito_dashboard_fe/README.md) — local development,
  environment, notifications
- [Public API](mosquito_dashboard_be/docs/public_api.md) — the API-key
  endpoints for external data consumers

## Running it

The backend brings up PostgreSQL, Mosquitto and the API with Docker Compose;
the frontend runs against it with `npm run dev`. Both need an `.env` file —
the backend README lists every variable and what it is for.

```bash
cd mosquito_dashboard_be && docker compose up -d --build   # API on :8000
cd ../mosquito_dashboard_fe && npm ci && npm run dev       # UI on :3000
```

## What the data means

Two points matter when reading anything this system produces:

- **Nothing is estimated or filled in.** A device that reported nothing for a
  period shows as no data, never as zero. A zero is a measurement; silence is
  not, and the difference changes what a surveillance figure means.
- **Model confidence is not accuracy.** The dashboard reports what the
  on-device model was sure of, and separately compares device counts against
  manual trap counts where staff have made them. It does not claim an accuracy
  figure nobody has measured.

## Licence

MIT — see [LICENSE](LICENSE). That covers this project's own code;
dependencies keep their own licences. Note that `react-leaflet`, used for the
map, is Hippocratic-2.1 rather than an OSI-approved licence, and its
ethical-use terms bind anyone redistributing the frontend.
