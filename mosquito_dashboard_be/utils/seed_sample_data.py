"""Fill the database with realistic sample telemetry so the dashboard has data.

Generates ~13 months of sensor readings and mosquito detections for a fleet of
traps spread across Ghana, shaped so every chart window (year / month / week /
day / hour) has something sensible in it:

  * seasonal mosquito abundance following Ghana's two rainy seasons
  * nightly biting peaks (Anopheles) and dawn/dusk peaks (Aedes)
  * diurnal temperature/humidity/light cycles with harmattan and rainy periods
  * solar battery charge/discharge cycles, with the odd flat trap
  * genus/sex mix weighted the way a real catch looks

Every value follows MQTT_Schema_Reference.pdf, so the pages show what a real
trap produces, gaps included:

  * genus is lowercase anopheles / aedes / culex, plus "mixed" and "unsure";
    species is the placeholder "<Genus> sp."; age_group is always ""
  * every detection carries p_mosq, binary_decision (p_mosq >= 0.5),
    taxon_probs / sex_probs (only the reported key holds a value) and
    inference_ms; some events are the model's own "not a mosquito"
  * detection_timestamp is when the event started, the event time when it ended
  * esp1_link_alive drops for a few hours now and then: the Listener Unit's
    internal readings go null and no detections arrive while it's down
  * battery is voltage AND battery_pct; light and rainfall are never sent
  * received_at is a few seconds after the device time, the odd upload late

    uv run python -m utils.seed_sample_data            # add data (refuses if already seeded)
    uv run python -m utils.seed_sample_data --reset    # wipe telemetry first, then seed
    uv run python -m utils.seed_sample_data --days 90  # shorter history (faster)

Devices, clusters and users are never deleted — only the two telemetry tables
are touched, and only with --reset.
"""
import argparse
import math
import random
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, func, insert, select

from app.core.database import SessionLocal
from app.device.enums import Status
from app.device.models import (
    Device,
    DeviceCluster,
    MosquitoEvent,
    MosquitoIndividualReading,
    SensorDeviceReading,
)
from app.authentication.models import User, ResearcherRequest  # noqa: F401  (mapper registry)
from app.trap_counts.models import ManualTrapCount
from app.trap_counts.routes import _ai_counts

# Deterministic output, so re-seeding gives the same dashboard.
RNG = random.Random(20260730)

# Existing rows are only ~11 test records; anything above this means the
# database has already been seeded and re-running would double every chart.
ALREADY_SEEDED_THRESHOLD = 1_000

# ── The fleet ────────────────────────────────────────────────────────────────
# (uuid, name, region, community, lat, lon, cluster, abundance multiplier)
# The uuids are fixed uuid4s, deliberately NOT a readable ESP32_NNN series.
# A device_uuid is what the MQTT topic is keyed on and anonymous publishes are
# accepted, so a guessable identifier is the whole authentication story for
# ingestion. This file is in a public repository: a readable convention here
# tells a reader what to try against the real broker. Keep them opaque until
# the firmware carries real credentials and the uuid stops being a secret.
# The multiplier captures how mosquito-heavy a site is: coastal/forest wetlands
# swarm, the northern savannah is drier outside the single rainy season.
FLEET = [
    ("3746f8ed-f34b-4cf8-859c-4d7af074cb17", "Teshie Trap A",   "Greater Accra Region", "Teshie Nungua Estates",  5.605948, -0.102990, "Greater Accra Surveillance", 1.15),
    ("c50ffdfe-4c2b-4545-9e07-32210dafc98a", "East Legon Trap", "Greater Accra Region", "East Legon Extension",   5.647256, -0.168572, "Greater Accra Surveillance", 0.85),
    ("835322ab-ff75-4c13-bcec-a2d3bd80878b", "Ashaiman Trap",   "Greater Accra Region", "Ashaiman Lebanon",       5.694400, -0.033100, "Greater Accra Surveillance", 1.30),
    ("a8515572-6205-4e34-a81b-67746516da6c", "Ayigya Trap",     "Ashanti Region",       "Ayigya, Kumasi",         6.683600, -1.558600, "Ashanti Field Network",      1.20),
    ("9d02a38e-f433-4487-99a5-d6ad1f6e73a5", "Ejisu Trap",      "Ashanti Region",       "Ejisu",                  6.739200, -1.362800, "Ashanti Field Network",      1.00),
    ("ced9d468-58d3-471f-a183-0c840be0c55c", "Cape Coast Trap", "Central Region",       "Pedu, Cape Coast",       5.131500, -1.279500, "Coastal Belt Study",         1.10),
    ("a91f9a05-2c5d-4872-b359-919e486e4b21", "Takoradi Trap",   "Western Region",       "Effiakuma, Takoradi",    4.901600, -1.783100, "Coastal Belt Study",         1.25),
    ("f331690a-d685-4e8b-a0cb-ab5f3db21298", "Ho Trap",         "Volta Region",         "Bankoe, Ho",             6.600800,  0.471300, "Volta Basin Study",          0.95),
    ("50d39c4b-64ba-4176-a5b6-ec8808c75756", "Tamale Trap",     "Northern Region",      "Sagnarigu, Tamale",      9.400800, -0.839300, "Northern Belt Study",        0.70),
    ("3b63d83c-3553-4b25-b8e1-33057cddc089", "Bolgatanga Trap", "Upper East Region",    "Bolgatanga",            10.785600, -0.851400, "Northern Belt Study",        0.60),
]

CLUSTERS = {
    "Greater Accra Surveillance": "Urban coastal traps across the Accra metropolitan area.",
    "Ashanti Field Network":      "Forest-zone traps around Kumasi and its peri-urban belt.",
    "Coastal Belt Study":         "Central and Western coastal surveillance sites.",
    "Volta Basin Study":          "Traps along the Volta basin and its irrigated farmland.",
    "Northern Belt Study":        "Savannah-zone traps in the Northern and Upper East regions.",
}

# Genus as the model reports it (lowercase), weighted the way a Ghanaian catch
# looks, plus the model's own "mixed" (several genera in one event) and
# "unsure". Species is only ever the genus + " sp." placeholder.
GENERA = [("anopheles", 0.46), ("culex", 0.29), ("aedes", 0.15), ("mixed", 0.03), ("unsure", 0.07)]
_GENUS_WEIGHTS = [w for _, w in GENERA]
CLASSIFIED_GENERA = ("anopheles", "aedes", "culex")   # the taxon_probs keys

# Share of events the model calls "not a mosquito" (p_mosq < 0.5).
NOT_A_MOSQUITO_SHARE = 0.08


def _species(genus: str) -> str:
    return f"{genus.capitalize()} sp." if genus in CLASSIFIED_GENERA else "unsure sp."


def _detection(genus: str) -> dict:
    """Model output for one event, shaped exactly like the MQTT payload."""
    rejected = RNG.random() < NOT_A_MOSQUITO_SHARE
    # Not-a-mosquito events are mostly ones the model couldn't place either.
    if rejected and RNG.random() < 0.6:
        genus = "unsure"
    p_mosq = RNG.uniform(0.12, 0.49) if rejected else min(0.99, max(0.5, RNG.gauss(0.86, 0.08)))
    sex = "female" if RNG.random() < 0.66 else "male"
    if genus in ("mixed", "unsure") or RNG.random() < 0.05:
        sex = RNG.choice(["mixed", "unsure"]) if genus == "mixed" else "unsure"
    taxon = {g: 0 for g in CLASSIFIED_GENERA}
    if genus in CLASSIFIED_GENERA:
        taxon[genus] = round(min(0.99, max(0.35, RNG.gauss(0.82, 0.1))), 2)
    sex_probs = {"male": 0, "female": 0}
    if sex in sex_probs:
        sex_probs[sex] = round(min(0.99, max(0.4, RNG.gauss(0.8, 0.1))), 2)
    return {
        "species": _species(genus),
        "genus": genus,
        "age_group": "",          # not tracked by the pipeline
        "sex": sex,
        "p_mosq": round(p_mosq, 2),
        "binary_decision": p_mosq >= 0.5,
        "taxon_probs": taxon,
        "sex_probs": sex_probs,
        "inference_ms": int(min(400, max(90, RNG.gauss(215, 40)))),
    }


def _received(ts: datetime) -> datetime:
    """Server arrival: seconds after the device time, the odd buffered upload hours late."""
    if RNG.random() < 0.01:
        return ts + timedelta(hours=RNG.uniform(1.5, 8))
    return ts + timedelta(seconds=RNG.uniform(1, 12))


def _battery_pct(volts: float) -> int:
    """Single-cell lithium profile (3.0-4.2 V), clamped like the firmware."""
    return max(0, min(100, round((volts - 3.0) / 1.2 * 100)))


# Anopheles bite deep at night; Aedes at dawn and dusk; Culex through the
# evening. Index = hour of day, value = relative catch rate.
_NIGHT_BITERS = {"anopheles", "culex"}


def _hour_weight(genus: str, hour: int) -> float:
    if genus in _NIGHT_BITERS or genus in ("mixed", "unsure"):
        # Peak around 01:00, trough at midday.
        return 0.12 + 0.88 * (0.5 * (1 + math.cos((hour - 1) * math.pi / 12)))
    # Aedes: twin peaks near 06:00 and 18:00.
    dawn = math.exp(-((hour - 6) ** 2) / 6)
    dusk = math.exp(-((hour - 18) ** 2) / 6)
    return 0.08 + 0.92 * max(dawn, dusk)


def _season(day_of_year: int) -> float:
    """Relative mosquito abundance across Ghana's bimodal rainy seasons.

    Major rains peak around mid-June (day 165), minor rains around early
    October (day 280); the harmattan trough sits in January.
    """
    major = math.exp(-((day_of_year - 165) ** 2) / 2200)
    minor = 0.62 * math.exp(-((day_of_year - 280) ** 2) / 1100)
    return 0.18 + 1.25 * max(major, minor)


def _rain_factor(day_of_year: int) -> float:
    """0 in the dry harmattan, 1 at the height of the rains — drives humidity."""
    return min(1.0, _season(day_of_year) / 1.2)


def _environment(ts: datetime, lat: float) -> dict:
    """Plausible sensor readings for an instant at a given latitude.

    The north (higher latitude) runs hotter and drier than the coast.
    """
    doy = ts.timetuple().tm_yday
    hour = ts.hour + ts.minute / 60
    northness = (lat - 4.9) / 6.0  # 0 at the coast, ~1 in the Upper East
    rain = _rain_factor(doy)

    # Daily temperature cycle: coolest ~05:00, hottest ~15:00.
    daily = math.cos((hour - 15) * math.pi / 12)
    base_temp = 27.0 + 3.4 * northness - 3.2 * rain
    swing = 3.6 + 3.4 * northness * (1 - rain)
    external_temp = base_temp + swing * daily + RNG.gauss(0, 0.55)

    # The trap housing lags the outside air and runs warmer in the sun.
    solar = max(0.0, math.sin((hour - 6) * math.pi / 12))
    internal_temp = external_temp + 0.8 + 2.4 * solar + RNG.gauss(0, 0.35)

    # Humidity is the inverse of the daily heat, lifted by the rains.
    external_hum = 62 + 26 * rain - 14 * northness * (1 - rain) - 11 * daily + RNG.gauss(0, 2.6)
    external_hum = max(18.0, min(99.0, external_hum))
    internal_hum = max(15.0, min(99.0, external_hum - 4.5 + RNG.gauss(0, 1.4)))

    # Pressure: gentle semidiurnal tide plus weather noise, thinner up north.
    pressure_ext = (
        1011.5 - 1.1 * northness
        + 0.9 * math.cos((hour - 10) * math.pi / 6)
        + RNG.gauss(0, 0.7)
    )
    pressure_int = pressure_ext + RNG.gauss(0.4, 0.3)

    return {
        "external_temperature": round(external_temp, 2),
        "internal_temperature": round(internal_temp, 2),
        "external_humidity": round(external_hum, 2),
        "internal_humidity": round(internal_hum, 2),
        "external_pressure": round(pressure_ext, 2),
        "internal_pressure": round(pressure_int, 2),
        "external_light": None,   # not in the MQTT schema: traps never send it
    }


def _battery(ts: datetime, day_index: int, dead_days: set[int]) -> float:
    """Solar trap: charges through the day, drains overnight."""
    if day_index in dead_days:
        return round(RNG.uniform(3.28, 3.42), 2)
    hour = ts.hour + ts.minute / 60
    # Full by late afternoon, lowest just before dawn.
    charge = 0.5 * (1 + math.cos((hour - 16) * math.pi / 12))
    volts = 3.62 + 0.55 * charge - 0.06 * math.sin(day_index / 29) + RNG.gauss(0, 0.02)
    return round(max(3.35, min(4.20, volts)), 2)


def _reading_times(start: datetime, end: datetime) -> list[datetime]:
    """A live trap reports every few minutes, so Data Quality's windows (up to
    90 days) must never show a gap longer than the 10-minute offline threshold
    unless the trap was really down. Every 5 min for the last 30 days, every
    10 min back to 90 days (exactly the threshold: not a silence), then coarse
    3-hourly history for the year-scale charts."""
    times: list[datetime] = []
    edges = [start, end - timedelta(days=90), end - timedelta(days=30), end + timedelta(seconds=1)]
    steps = [timedelta(hours=3), timedelta(minutes=10), timedelta(minutes=5)]
    for seg_start, seg_end, step in zip(edges, edges[1:], steps):
        # Each segment starts exactly at its edge, so no gap opens at the switch.
        cursor = seg_start
        while cursor < seg_end:
            times.append(cursor)
            cursor += step
    return times


def _ensure_clusters(session) -> dict[str, int]:
    """Create the sample clusters if they are missing; return name -> id."""
    ids: dict[str, int] = {}
    for name, description in CLUSTERS.items():
        cluster = session.execute(
            select(DeviceCluster).where(DeviceCluster.name == name)
        ).scalar_one_or_none()
        if cluster is None:
            cluster = DeviceCluster(
                name=name,
                description=description,
                public=True,
                status=Status.APPROVED,
            )
            session.add(cluster)
            session.flush()
        ids[name] = cluster.id
    return ids


def _ensure_devices(session, cluster_ids: dict[str, int], now: datetime) -> list[Device]:
    """Create any missing traps and refresh the location of the existing ones."""
    devices: list[Device] = []
    for uuid, name, region, community, lat, lon, cluster_name, _ in FLEET:
        device = session.execute(
            select(Device).where(Device.device_uuid == uuid)
        ).scalar_one_or_none()
        if device is None:
            device = Device(device_uuid=uuid, name=name)
            session.add(device)
        device.name = name
        device.description = f"Sample surveillance trap at {community}."
        device.latitude = lat
        device.longitude = lon
        device.region = region
        device.community = community
        device.location_updated_at = now
        device.gmap_link = f"https://www.google.com/maps/search/?api=1&query={lat},{lon}"
        device.cluster_id = cluster_ids[cluster_name]
        session.flush()
        devices.append(device)
    return devices


def _wipe_telemetry(session) -> tuple[int, int]:
    readings = session.execute(select(func.count()).select_from(SensorDeviceReading)).scalar_one()
    events = session.execute(select(func.count()).select_from(MosquitoEvent)).scalar_one()
    # Individual readings cascade off the events, but delete explicitly so the
    # count is right even if a row was ever orphaned.
    session.execute(delete(MosquitoIndividualReading))
    session.execute(delete(MosquitoEvent))
    session.execute(delete(SensorDeviceReading))
    session.commit()
    return readings, events


SAMPLE_NOTE = "Sample data"  # marks seeded manual counts so a reseed only replaces its own


def _seed_manual_counts(session, devices: list[Device], now: datetime) -> int:
    """Weekly 24-hour collections (07:00 → 07:00) on half the fleet over the
    last 8 weeks. Staff counts follow the device's own counts for the night with
    realistic disagreement: ±15% per group, the odd missed or extra mosquito."""
    session.execute(delete(ManualTrapCount).where(ManualTrapCount.notes == SAMPLE_NOTE))
    user_id = session.execute(select(User.id).order_by(User.id)).scalars().first()
    if user_id is None:
        print("No user to attribute manual counts to; skipping them.")
        return 0
    rows = []
    for device in devices[::2]:
        for week in range(1, 9):
            day = (now - timedelta(days=7 * week + RNG.randint(0, 2))).replace(minute=0, second=0, microsecond=0)
            period_start = day.replace(hour=7)
            period_end = period_start + timedelta(hours=24)
            ai_counts = _ai_counts(session, device.id, period_start, period_end)
            ai_counts.setdefault(("anopheles", "female"), 0)  # always counted, even when none were caught
            if unsure := ai_counts.pop(None, 0):
                ai_counts[("other", "unknown")] = unsure  # staff file what the AI can't name here
            for (genus, sex), ai in ai_counts.items():
                if sex == "unknown" and RNG.random() < 0.5:
                    continue  # staff don't always record unsexed specimens
                manual = max(0, round(ai * RNG.gauss(1.0, 0.15)) + RNG.choice((0, 0, 0, 1, -1)))
                rows.append({"device_id": device.id, "period_start": period_start, "period_end": period_end,
                             "genus": genus, "sex": sex, "count": manual, "notes": SAMPLE_NOTE,
                             "entered_by_user_id": user_id, "created_at": now, "updated_at": now})
    _bulk_insert(session, ManualTrapCount.__table__, rows)
    return len(rows)


def _bulk_insert(session, table, rows: list[dict], chunk: int = 5_000) -> None:
    for i in range(0, len(rows), chunk):
        session.execute(insert(table), rows[i : i + chunk])
    session.commit()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reset", action="store_true",
                        help="delete all existing sensor readings and mosquito events first")
    parser.add_argument("--days", type=int, default=400,
                        help="how many days of history to generate (default: 400)")
    parser.add_argument("--intensity", type=float, default=1.0,
                        help="scales how many mosquitoes are caught (default: 1.0)")
    args = parser.parse_args()

    # Naive UTC, matching how the rest of the backend stores timestamps.
    now = datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0)
    start = now - timedelta(days=args.days)

    with SessionLocal() as session:
        existing = session.execute(
            select(func.count()).select_from(SensorDeviceReading)
        ).scalar_one()

        if args.reset:
            readings, events = _wipe_telemetry(session)
            print(f"Cleared {readings:,} sensor readings and {events:,} mosquito events.")
        elif existing > ALREADY_SEEDED_THRESHOLD:
            raise SystemExit(
                f"Database already holds {existing:,} sensor readings — it looks seeded.\n"
                "Re-run with --reset to wipe the telemetry tables and regenerate."
            )

        cluster_ids = _ensure_clusters(session)
        devices = _ensure_devices(session, cluster_ids, now)
        session.commit()
        print(f"Fleet ready: {len(devices)} devices across {len(cluster_ids)} clusters.")

        reading_rows: list[dict] = []
        event_rows: list[dict] = []
        # Individual readings need their event's id, so hold the descriptive
        # half here and pair it up after the events are inserted.
        individual_rows: list[dict] = []
        totals: dict[int, int] = {}

        for device, spec in zip(devices, FLEET):
            abundance = spec[7]
            lat = spec[4]

            # A couple of multi-day outages per device, so the status and
            # battery charts have something to show besides a flat line.
            span_days = max(1, args.days)
            dead_days: set[int] = set()
            for _ in range(RNG.randint(1, 3)):
                begin = RNG.randint(0, span_days - 1)
                dead_days.update(range(begin, min(span_days, begin + RNG.randint(2, 5))))
            # Never let the outage reach today — the trap must look alive now.
            dead_days.discard(span_days - 1)
            dead_days.discard(span_days - 2)

            # Gateway <-> Listener link drops (esp1_link_alive false): a few
            # windows of hours, none in the last two days.
            link_down: list[tuple[datetime, datetime]] = []
            for _ in range(RNG.randint(2, 4)):
                begin = start + timedelta(hours=RNG.uniform(0, max(1, span_days - 2) * 24))
                link_down.append((begin, begin + timedelta(hours=RNG.uniform(2, 12))))

            def link_alive(ts: datetime) -> bool:
                return not any(b <= ts < e for b, e in link_down)

            # ── Sensor readings ──────────────────────────────────────────────
            for ts in _reading_times(start, now):
                day_index = (ts - start).days
                if day_index in dead_days:
                    continue  # trap offline: it reports nothing at all
                volts = _battery(ts, day_index, dead_days)
                alive = link_alive(ts)
                row = {
                    "device_id": device.id,
                    "timestamp": ts,
                    "received_at": _received(ts),
                    "battery_voltage": volts,
                    "battery_pct": _battery_pct(volts),
                    "esp1_link_alive": alive,
                    # Traps run at night and are serviced during the day; the
                    # odd daytime reading stays on after a late shutdown.
                    "trap_status": (ts.hour >= 17 or ts.hour < 7) or RNG.random() < 0.05,
                    **_environment(ts, lat),
                }
                if not alive:
                    # Internal readings come from the Listener Unit over that link.
                    row.update(internal_temperature=None, internal_humidity=None, internal_pressure=None)
                reading_rows.append(row)

            # ── Mosquito detections ──────────────────────────────────────────
            device_total = 0
            for day_index in range(span_days):
                day = start + timedelta(days=day_index)
                if day_index in dead_days:
                    continue
                doy = day.timetuple().tm_yday
                expected = 17.0 * abundance * _season(doy) * args.intensity
                caught = max(0, int(RNG.gauss(expected, expected * 0.28)))

                for _ in range(caught):
                    genus = RNG.choices(GENERA, weights=_GENUS_WEIGHTS, k=1)[0][0]
                    # Draw an hour from that genus's biting profile.
                    hours = range(24)
                    hour = RNG.choices(
                        list(hours), weights=[_hour_weight(genus, h) for h in hours], k=1
                    )[0]
                    ts = day.replace(
                        hour=hour,
                        minute=RNG.randrange(60),
                        second=RNG.randrange(60),
                        microsecond=0,
                    )
                    # Event timestamp = when it ENDED; detection_timestamp = started.
                    ended = ts + timedelta(seconds=RNG.randint(15, 120))
                    if ended > now or not link_alive(ts):
                        continue  # no detections while the Listener link is down

                    detection = _detection(genus)
                    event_rows.append({
                        "device_id": device.id,
                        "timestamp": ended,
                        "received_at": _received(ended),
                        "count": 1,
                    })
                    individual_rows.append({"detection_timestamp": ts, **detection})
                    # The model's "not a mosquito" events are stored, never counted.
                    if detection["binary_decision"]:
                        device_total += 1

            totals[device.id] = device_total
            print(f"  {device.name}: {device_total:,} mosquitoes counted")

        print(f"Inserting {len(reading_rows):,} sensor readings …")
        _bulk_insert(session, SensorDeviceReading.__table__, reading_rows)

        print(f"Inserting {len(event_rows):,} mosquito events …")
        _bulk_insert(session, MosquitoEvent.__table__, event_rows)

        # Pair each individual reading with the event that was inserted for it.
        # Events were written in list order, so ordering by id restores it.
        event_ids = session.execute(
            select(MosquitoEvent.id).order_by(MosquitoEvent.id)
        ).scalars().all()
        if len(event_ids) != len(individual_rows):
            raise SystemExit(
                f"Event/reading mismatch ({len(event_ids)} vs {len(individual_rows)}) — "
                "the mosquito_events table was not empty. Re-run with --reset."
            )
        for batch_id, row in zip(event_ids, individual_rows):
            row["batch_id"] = batch_id

        print(f"Inserting {len(individual_rows):,} individual readings …")
        _bulk_insert(session, MosquitoIndividualReading.__table__, individual_rows)

        # Keep the denormalised counters on Device consistent with what we wrote.
        for device in devices:
            device.total_mosquito_count = totals.get(device.id, 0)
            last = session.execute(
                select(func.max(SensorDeviceReading.timestamp))
                .where(SensorDeviceReading.device_id == device.id)
            ).scalar_one_or_none()
            device.last_activity = last or now
            # Liveness heartbeat mirrors the newest sensor reading, else the
            # whole seeded fleet shows offline in the UI.
            device.last_sensor_data_at = last or now
        session.commit()

        n = _seed_manual_counts(session, devices, now)
        session.commit()
        print(f"Inserted {n:,} manual trap count rows.")

        print(
            "\nDone. "
            f"{len(reading_rows):,} readings, {len(event_rows):,} detections "
            f"across {len(devices)} devices, "
            f"{start.date()} → {now.date()}."
        )


if __name__ == "__main__":
    main()
