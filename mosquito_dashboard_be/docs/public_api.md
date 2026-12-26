# Mosquito Dashboard — Public Data API (v1)

Read-only HTTP API for researchers and external systems. The reference for
consumers is the dashboard's `/api-reference.html` (linked from API Access).
Swagger (`<BASE_URL>/docs`) is for local development only: docker-compose
sets `API_DOCS=false`. The backend test `TestDocsMatchApi` fails when a column
or query parameter is missing from `/api-reference.html`.

`BASE_URL` is the dashboard backend, e.g. `https://api.example.org`.

## Authentication

Create an API key in the dashboard under **API Access** (any signed-in,
approved account). The raw key (`mk_…`) is shown **once** at creation — store
it securely; only a hash is kept server-side.

Send it on every request:

```
X-API-Key: mk_your_key_here
```

A key reads exactly the data its owner can see in the dashboard:

| Owner role | Key's data scope |
|---|---|
| Super admin | All clusters |
| Cluster admin / user | Their cluster + public clusters |

A key can also be limited to some of the clusters its owner sees
(`cluster_ids` when creating it); it never sees more than the owner.

Scope is evaluated live per request — revoking the key, deactivating the
owner, or changing their cluster takes effect immediately.

## Endpoints

| Endpoint | Data | Pagination |
|---|---|---|
| `GET /api/v1/sensor-readings` | Environmental sensor readings incl. `battery_pct` (0-100) (with device context) and the `excluded` flag | Cursor |
| `GET /api/v1/mosquito-events` | Mosquito events incl. species/genus/sex/age, the trap model's output (`p_mosq`, `binary_decision`, probabilities), `is_mosquito` and the `excluded` flag | Cursor |
| `GET /api/v1/devices` | Device metadata & location | Page |
| `GET /api/v1/clusters` | Clusters visible to your key | Page |
| `GET /api/v1/export` | Full filtered dataset as CSV / JSONL stream | — (streams) |

## Common parameters

| Parameter | Applies to | Description |
|---|---|---|
| `device_id` | readings, events, export | Integer `Device.id` (the `id` column of `/devices`). Repeatable: `?device_id=1&device_id=2` |
| `cluster_id` | all | Repeatable; intersected with your scope (out-of-scope ids yield nothing) |
| `region` | all | Repeatable region name filter |
| `start_date` / `end_date` | readings, events, export | Inclusive bounds on the trap's `timestamp`, ISO-8601. No offset = UTC; `Z` or `+01:00` are converted to UTC |
| `updated_since` | readings, events, export | Rows that reached the server, or that an admin changed (excluded, included, corrected), at or after this time (see [Keeping a copy in sync](#keeping-a-copy-in-sync)) |
| `fields` | all | Comma-separated column subset, e.g. `fields=timestamp,species` |
| `order` | readings, events | `asc` or `desc` by timestamp (default `desc`) |
| `limit` | readings, events | Rows per page, 1–500 (default 100) |
| `cursor` | readings, events | Opaque `next_cursor` from the previous page |
| `page`, `page_size` | devices, clusters | Standard page pagination, `page_size` ≤ 500 |
| `sort` | devices | `created_at`, `name`, `last_activity`, `total_mosquito_count` |
| `species`, `genus` | events, export | Case-insensitive substring match |
| `sex`, `age_group` | events, export | Exact match |
| `search` | devices | Matches name, region, community |

All timestamps in responses are UTC with an explicit `Z` suffix.

## Pagination

**Cursor endpoints** (`sensor-readings`, `mosquito-events`) return:

```json
{ "items": [ … ], "next_cursor": "MjAyNi0wMy0wMVQwMDowNTowMHwxMg==" }
```

Pass `next_cursor` back as `cursor=` to fetch the next page; `null` means you
have everything. Cursors are stable under concurrent inserts — you will never
see a row twice or skip one while walking.

**Page endpoints** (`devices`, `clusters`) return the standard envelope:

```json
{ "items": [ … ], "total": 42, "page": 1, "page_size": 100, "total_pages": 1 }
```

## Keeping a copy in sync

Traps store data while offline and upload it later, sometimes days later,
and admins can exclude or correct stored rows. A pull that asks for
"`timestamp` after my last pull" misses both. Use `updated_since`, which
matches rows that arrived (`received_at`) or were changed (`changed_at`,
internal) at or after the given time:

1. **Backfill once** with `start_date`/`end_date` (or `/export`). This is
   also the only way to get rows without an arrival time (`received_at`
   null: CSV imports and rows stored before arrival was recorded) until an
   admin changes them.
2. **Each run**, note the current UTC time *before* you start, request
   `updated_since=<the time you noted last run>`, and walk every page.
   Save the noted time for next run.
3. **Upsert by `id`**: the windows overlap slightly, so a row can come twice.

**Counting mosquitoes:** the trap's model can report an event and still
decide it was not a mosquito (`binary_decision` false). The dashboard counts
only rows with `is_mosquito` true and `excluded` not true. Apply the same
two filters and your totals match the dashboard.

## Examples

Walk a month of readings for two devices, temperature only:

```bash
curl -H "X-API-Key: $KEY" \
  "$BASE/api/v1/sensor-readings?device_id=1&device_id=2&start_date=2026-06-01T00:00:00&end_date=2026-07-01T00:00:00&fields=timestamp,device_id,external_temperature&order=asc&limit=500"
```

Female Aedes detections:

```bash
curl -H "X-API-Key: $KEY" \
  "$BASE/api/v1/mosquito-events?genus=aedes&sex=female"
```

Download a full year of events as CSV (streams — works for millions of rows):

```bash
curl -H "X-API-Key: $KEY" -o events_2026.csv \
  "$BASE/api/v1/export?dataset=mosquito-events&format=csv&start_date=2026-01-01T00:00:00&end_date=2027-01-01T00:00:00"
```

Python, walking every page:

```python
import requests

BASE, KEY = "https://api.example.org", "mk_..."
rows, cursor = [], None
while True:
    params = {"limit": 500, "order": "asc"}
    if cursor:
        params["cursor"] = cursor
    r = requests.get(f"{BASE}/api/v1/sensor-readings", params=params,
                     headers={"X-API-Key": KEY})
    r.raise_for_status()
    body = r.json()
    rows += body["items"]
    cursor = body["next_cursor"]
    if cursor is None:
        break
```

## Export details

- `dataset`: `sensor-readings` | `mosquito-events` | `devices`
- `format`: `csv` (default) | `jsonl` (one JSON object per line)
- Accepts the same filters as the matching list endpoint; `fields=` trims columns.
- Rows stream oldest-first; the response is chunked, so arbitrarily large
  ranges download in constant memory. `Content-Disposition` carries a
  filename with the dataset and date range.
- CSV columns are in a fixed, documented order (the `fields=` order of the
  dataset). Empty cells are NULLs. Text cells beginning with `= + - @` are
  prefixed with `'` to disarm spreadsheet formula injection.
- `battery_pct` (sensor-readings) and `p_mosq` (mosquito-events) were
  appended later, so files exported before them lack them. The dashboard's
  CSV import accepts files with or without these two columns.
- Devices are identified by the integer `device_id` (`Device.id`) in every
  dataset and filter. The UUID printed on the trap hardware is not exposed by
  this API: it is what the traps authenticate their uplinks with. The
  dashboard's CSV import reads `device_id`, and still accepts a `device_uuid`
  column from files exported before this change.
- `excluded` and `exclusion_reason` follow the original columns of
  sensor-readings and mosquito-events (in the list endpoints too). An admin
  may exclude a bad reading or detection from analysis: the row is still
  returned unchanged, with `excluded` = `True` (CSV) / `true` (JSON) and the
  admin's reason; for an included row both are blank / `null`. Excluded rows
  are left out of every dashboard chart, total, report and comparison, so
  drop them before your own analysis (e.g. `excluded != True`). The CSV
  import accepts these columns but ignores them: imported rows are always
  included, and files without them still import.
- `received_at` and `upload` follow the exclusion pair in sensor-readings and
  mosquito-events (in the list endpoints too). Devices store readings while
  offline and upload them later: `received_at` is the server UTC time the row
  arrived, and `upload` is `on time`, `late` (arrived more than 1 hour after
  its `timestamp`) or `over 30 days` (more than 30 days after; also late).
  Late data is kept and counted like any other. Both are blank / `null` when
  the arrival time was not measured (CSV imports, rows stored before this was
  recorded, messages without a device timestamp). The CSV import accepts these
  columns but ignores them.
- mosquito-events then ends with the trap model's output:
  `binary_decision` (true/false, blank on older firmware), `is_mosquito`
  (the dashboard's counting rule: `binary_decision`, else `p_mosq` ≥ 0.5,
  else true), `taxon_probs` and `sex_probs` (JSON objects of class →
  probability; JSON text in CSV) and `inference_ms`. The CSV import reads
  `binary_decision` and ignores the other four.
- `external_light` is always blank: the trap has no light sensor. The column
  stays so existing CSV readers keep their column positions.

## Rate limits

Limits are per account (owner of the key — additional keys don't add budget):

| Bucket | Limit |
|---|---|
| Query endpoints | 120 requests/min |
| Export | 5 exports/min, max 2 running at once |

Every response carries `X-RateLimit-Limit`, `X-RateLimit-Remaining` and
`X-RateLimit-Reset` (seconds until the minute resets). Over the limit:
`429 rate_limited` with `Retry-After` (seconds).

## Errors

Every `/api/v1` error has the same body. Branch on `error.code`; show
`message` and `hint` to a person; quote `request_id` (also the
`X-Request-ID` header) when asking for help. `detail` repeats the message
for clients written for the old `{ "detail": "..." }` shape.

```json
{
  "detail": "Invalid, revoked or expired API key",
  "error": {
    "status": 401,
    "code": "invalid_api_key",
    "message": "Invalid, revoked or expired API key",
    "hint": "Check the key was copied whole. If it was revoked or expired, create a new one under API Access.",
    "docs": "https://<dashboard>/api-reference.html#auth",
    "request_id": "3f9c0d6e2b7a41c8"
  }
}
```

| Status | Code | When |
|---|---|---|
| 401 | `missing_api_key` | No `X-API-Key` header |
| 401 | `malformed_api_key` | Header isn't an `mk_…` key |
| 401 | `invalid_api_key` | Unknown, revoked or expired key |
| 401 | `owner_not_authorized` | Key owner deactivated or not approved |
| 404 | `not_found` | No such endpoint |
| 405 | `method_not_allowed` | Anything but GET |
| 422 | `invalid_parameter` | Bad type/range; `error.errors` lists `{parameter, message, value}` (the key is never echoed) |
| 422 | `unknown_field` | `fields` names a column that doesn't exist |
| 422 | `invalid_cursor` | Cursor changed or truncated |
| 429 | `rate_limited` | Per-minute limit hit (see `Retry-After`) |
| 429 | `export_busy` | Two exports already running |
| 500 | `internal_error` | Server fault; logged with the `request_id` |

Other paths (the dashboard's own API) keep FastAPI's default error bodies.

Requesting an out-of-scope `cluster_id` is **not** an error — it simply
yields no rows (the API never confirms whether such a cluster exists).

## Versioning

The API is versioned in the path (`/api/v1/…`). Backwards-incompatible
changes will ship as `/api/v2` with a deprecation window for v1. Additive
changes (new optional parameters, new response fields) may occur within v1 —
parse leniently.
