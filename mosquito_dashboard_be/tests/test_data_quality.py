"""GET /monitoring/data-quality — scoping, every metric from seeded rows,
test-mode rows excluded, silence (gap) counting."""
from datetime import datetime, timedelta

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.authentication.enums import UserRole
from app.core.database import get_db
from app.device.models import MosquitoEvent, MosquitoIndividualReading, SensorDeviceReading
from app.monitoring.models import MqttTrafficHourly
from utils.protected_route import get_current_user, get_current_user_or_guest


@pytest.fixture
def app(db_session):
    from app.monitoring.data_quality import router

    application = FastAPI()
    application.include_router(router, prefix="/monitoring")
    application.dependency_overrides[get_db] = lambda: db_session
    return application


@pytest.fixture
def client(app):
    return TestClient(app, raise_server_exceptions=False)


def _as(app, user):
    from app.authentication.schema import UserResponse
    response_user = UserResponse.model_validate(user)
    app.dependency_overrides[get_current_user] = lambda: response_user
    app.dependency_overrides[get_current_user_or_guest] = lambda: response_user


def _reading(db, device, ts, *, is_test=False, **fields):
    db.add(SensorDeviceReading(device_id=device.id, timestamp=ts, is_test=is_test, **fields))


def _detection(db, device, ts, *, is_test=False, reading=True, **fields):
    event = MosquitoEvent(device_id=device.id, timestamp=ts, count=1, is_test=is_test)
    db.add(event)
    db.flush()
    if reading:
        db.add(MosquitoIndividualReading(batch_id=event.id, detection_timestamp=ts,
                                         age_group="", sex="female", **fields))


@pytest.fixture
def world(db_session, make_cluster, make_device, make_user):
    c1, c2 = make_cluster(), make_cluster()
    d1 = make_device(c1, name="A trap")   # the fully-seeded device
    d3 = make_device(c1, name="B trap")   # a single reading
    d2 = make_device(c2, name="C trap")   # nothing at all

    t0 = datetime.utcnow() - timedelta(hours=3)
    m = lambda minutes: t0 + timedelta(minutes=minutes)  # noqa: E731
    # Live readings at 0, 5, 25, 30, 60 min → gaps 5, 20, 5, 30.
    _reading(db_session, d1, m(0), external_temperature=25.0, external_humidity=99.0, battery_pct=101)
    _reading(db_session, d1, m(5), external_temperature=50.0, external_humidity=70.0, battery_pct=-1)
    # External wins over internal (100 °C internal is NOT counted).
    _reading(db_session, d1, m(25), external_temperature=25.0, internal_temperature=100.0,
             external_humidity=70.0, battery_pct=50)
    _reading(db_session, d1, m(30), external_temperature=25.0, external_humidity=70.0, battery_pct=50)
    # No external → falls back to internal 2 °C, which is out of range.
    _reading(db_session, d1, m(60), internal_temperature=2.0, external_humidity=70.0, battery_pct=50)
    # Test reading inside the 30-min gap: would split it into 15+15 and add
    # an out-of-range temperature if it leaked in.
    _reading(db_session, d1, m(45), is_test=True, external_temperature=99.0, external_humidity=70.0)
    # Outside the 7-day window.
    _reading(db_session, d1, datetime.utcnow() - timedelta(days=10), external_temperature=99.0)

    _reading(db_session, d3, m(0), external_temperature=20.0)

    _detection(db_session, d1, m(1), p_mosq=0.9, genus="aedes")
    _detection(db_session, d1, m(2), p_mosq=None, genus=None)
    _detection(db_session, d1, m(3), p_mosq=1.5, genus="  ")
    _detection(db_session, d1, m(4), reading=False)  # event with no reading row
    _detection(db_session, d1, m(6), is_test=True, p_mosq=None, genus=None)
    db_session.commit()

    return {
        "d1": d1, "d2": d2, "d3": d3,
        "admin": make_user(role=UserRole.ADMIN, cluster_id=c1.id),
        "user": make_user(role=UserRole.USER, cluster_id=c1.id),
        "super": make_user(role=UserRole.SUPER_ADMIN),
    }


def _by_id(body):
    return {d["device_id"]: d for d in body["devices"]}


class TestAccess:
    def test_super_admin_sees_every_device(self, app, client, world):
        _as(app, world["super"])
        res = client.get("/monitoring/data-quality")
        assert res.status_code == 200
        assert set(_by_id(res.json())) == {world["d1"].id, world["d2"].id, world["d3"].id}

    def test_admin_sees_only_own_cluster(self, app, client, world):
        _as(app, world["admin"])
        res = client.get("/monitoring/data-quality")
        assert res.status_code == 200
        assert set(_by_id(res.json())) == {world["d1"].id, world["d3"].id}

    def test_admin_does_not_see_public_clusters(self, app, client, world, make_cluster, make_device):
        make_device(make_cluster(public=True))
        _as(app, world["admin"])
        assert set(_by_id(client.get("/monitoring/data-quality").json())) == {world["d1"].id, world["d3"].id}

    def test_admin_without_cluster_sees_nothing(self, app, client, world, make_user):
        _as(app, make_user(role=UserRole.ADMIN))
        assert client.get("/monitoring/data-quality").json()["devices"] == []

    @pytest.mark.parametrize("role", [UserRole.USER, UserRole.GUEST])
    def test_non_admins_forbidden(self, app, client, world, make_user, role):
        _as(app, make_user(role=role))
        assert client.get("/monitoring/data-quality").status_code == 403

    @pytest.mark.parametrize("days", [0, 91])
    def test_days_bounded(self, app, client, world, days):
        _as(app, world["super"])
        assert client.get(f"/monitoring/data-quality?days={days}").status_code == 422


class TestMetrics:
    @pytest.fixture
    def report(self, app, client, world):
        _as(app, world["super"])
        body = client.get("/monitoring/data-quality").json()
        return body, _by_id(body)

    def test_window_and_thresholds_echoed(self, report):
        body, _ = report
        assert body["days"] == 7
        assert body["offline_threshold_min"] == 10
        assert body["error_retention_days"] == 7
        assert (body["temp_min"], body["temp_max"]) == (5.0, 45.0)
        assert (body["humidity_min"], body["humidity_max"]) == (10.0, 98.0)

    def test_counts_exclude_test_and_out_of_window_rows(self, report, world):
        d1 = report[1][world["d1"].id]
        assert d1["total_readings"] == 5
        assert d1["test_readings"] == 1

    def test_null_percentages(self, report, world):
        null = report[1][world["d1"].id]["null_pct"]
        assert null["external_temperature"] == 20.0
        assert null["internal_temperature"] == 60.0
        assert null["external_humidity"] == 0.0
        assert null["battery_pct"] == 0.0
        assert "external_light" not in null   # not sent by the trap: never "missing"
        assert null["esp1_link_alive"] == 100.0

    def test_out_of_range_counts(self, report, world):
        d1 = report[1][world["d1"].id]
        assert d1["temperature_out_of_range"] == 2   # 50 °C external, 2 °C internal fallback
        assert d1["humidity_out_of_range"] == 1      # 99 %
        assert d1["battery_pct_out_of_range"] == 2   # 101 and -1

    def test_silences(self, report, world):
        d1 = report[1][world["d1"].id]
        # 20 and 30 min gaps, the ongoing ~120 min since the last reading, and
        # the silence from the reading 10 days ago into the window: counted
        # from the window start (7 days back) to the first reading 3 h ago.
        assert d1["longest_silence_min"] == pytest.approx(7 * 24 * 60 - 180, abs=1)
        assert d1["silences_over_threshold"] == 4

    def test_detections(self, report, world):
        d1 = report[1][world["d1"].id]
        assert d1["detections"] == 4
        assert d1["detections_missing_p_mosq"] == 2      # null + no reading row
        assert d1["detections_missing_genus"] == 3       # null, blank, no reading row
        assert d1["detections_p_mosq_out_of_range"] == 1

    def test_single_reading_counts_only_the_ongoing_silence(self, report, world):
        d3 = report[1][world["d3"].id]
        assert d3["total_readings"] == 1
        assert d3["longest_silence_min"] == pytest.approx(180.0, abs=0.5)
        assert d3["silences_over_threshold"] == 1
        assert d3["null_pct"]["external_temperature"] == 0.0

    def test_device_without_data_reports_nulls_not_zeros(self, report, world):
        d2 = report[1][world["d2"].id]
        assert d2["total_readings"] == 0
        assert d2["last_reading_at"] is None
        assert set(d2["null_pct"].values()) == {None}
        assert d2["longest_silence_min"] is None
        assert d2["silences_over_threshold"] is None
        assert d2["detections"] == 0



def test_silence_threshold_boundary(app, client, db_session, make_cluster, make_device, make_user):
    """Exactly the threshold is not a silence (strict >, like offline
    detection); just over is. A recent last reading adds no ongoing silence."""
    device = make_device(make_cluster())
    base = datetime.utcnow().replace(microsecond=0) - timedelta(minutes=27)
    for minute in (0, 10, 22, 24, 26):   # gaps 10, 12, 2, 2 min
        _reading(db_session, device, base + timedelta(minutes=minute), external_temperature=20.0)
    db_session.commit()
    _as(app, make_user(role=UserRole.SUPER_ADMIN))
    row = _by_id(client.get("/monitoring/data-quality").json())[device.id]
    assert row["silences_over_threshold"] == 1
    assert row["longest_silence_min"] == pytest.approx(12.0, abs=0.05)


def test_delivery_delay(app, client, db_session, make_cluster, make_device, make_user):
    """Delay = received_at - timestamp over live readings that have
    received_at. NULL rows are not measured (not 0), negative delays (device
    clock ahead) are kept, the threshold is strict >, test rows excluded.
    clock_ahead_count = delay below -5 min (2 min ahead is tolerated)."""
    cluster = make_cluster()
    device, quiet, old = make_device(cluster), make_device(cluster), make_device(cluster)
    base = datetime.utcnow().replace(microsecond=0) - timedelta(hours=1)
    at = lambda s: base + timedelta(seconds=s)  # noqa: E731
    _reading(db_session, device, base, received_at=at(600))        # exactly 10 min: not over
    _reading(db_session, device, base, received_at=at(601))        # just over
    _reading(db_session, device, base, received_at=at(-30))        # device clock ahead
    _reading(db_session, device, base, received_at=at(-120))       # 2 min ahead: within tolerance
    _reading(db_session, device, base, received_at=at(-600))       # 10 min ahead: clock_ahead
    _reading(db_session, device, base)                             # not measured
    _reading(db_session, device, base, is_test=True, received_at=at(99_999))
    _reading(db_session, device, base, is_test=True, received_at=at(-99_999))
    _reading(db_session, old, base)                                # only pre-feature rows
    # Received 1h ago, stamped a year ahead: outside the timestamp window, so
    # only clock_ahead_count (windowed by receive time) sees it.
    _reading(db_session, quiet, base + timedelta(days=365), received_at=base)
    db_session.commit()
    _as(app, make_user(role=UserRole.SUPER_ADMIN))
    rows = _by_id(client.get("/monitoring/data-quality").json())

    d = rows[device.id]
    assert d["delay_measured"] == 5
    assert d["avg_delay_s"] == pytest.approx((600 + 601 - 30 - 120 - 600) / 5, abs=0.1)
    assert (d["min_delay_s"], d["max_delay_s"]) == (-600.0, 601.0)
    assert d["delayed_over_threshold"] == 1
    # All five share one timestamp, so send order is by id (insert order).
    assert d["jitter_s"] == pytest.approx((1 + 631 + 90 + 480) / 4, abs=0.1)
    assert d["clock_ahead_count"] == 1
    assert rows[quiet.id]["clock_ahead_count"] == 1
    assert rows[old.id]["clock_ahead_count"] == 0
    for r in (rows[quiet.id], rows[old.id]):
        assert r["delay_measured"] == 0 and r["delayed_over_threshold"] == 0
        assert r["avg_delay_s"] is r["min_delay_s"] is r["max_delay_s"] is r["jitter_s"] is None


def test_jitter_ignores_clock_offset(app, client, db_session, make_cluster, make_device, make_user):
    """Jitter = mean |change in delay| between consecutive readings (send
    order). A steady clock offset gives 0; a one-off clock reset counts once;
    a single measured reading gives null, not 0."""
    cluster = make_cluster()
    offset, reset, single = make_device(cluster), make_device(cluster), make_device(cluster)
    base = datetime.utcnow().replace(microsecond=0) - timedelta(hours=2)
    year = 365 * 86400
    for i in range(4):  # clock a year behind, steady 5 s network delay
        t = base + timedelta(minutes=15 * i)
        _reading(db_session, offset, t, received_at=t + timedelta(seconds=year + 5))
    # delays 10, 10, 10, then the device clock is set back 600 s: 610, 610
    for i, delay in enumerate([10, 10, 10, 610, 610]):
        t = base + timedelta(minutes=15 * i)
        _reading(db_session, reset, t, received_at=t + timedelta(seconds=delay))
    _reading(db_session, single, base, received_at=base + timedelta(seconds=7))
    db_session.commit()
    _as(app, make_user(role=UserRole.SUPER_ADMIN))
    rows = _by_id(client.get("/monitoring/data-quality").json())

    assert rows[offset.id]["jitter_s"] == 0.0
    assert rows[reset.id]["jitter_s"] == pytest.approx(600 / 4, abs=0.1)
    assert rows[single.id]["delay_measured"] == 1 and rows[single.id]["jitter_s"] is None



def test_jitter_follows_send_order_and_skips_unmeasured(app, client, db_session, make_cluster, make_device, make_user):
    """Steps run in timestamp (send) order, not insert order, and skip
    readings with no received_at (CSV / pre-feature) and test rows."""
    device = make_device(make_cluster())
    base = datetime.utcnow().replace(microsecond=0) - timedelta(hours=2)
    at = lambda m: base + timedelta(minutes=m)  # noqa: E731
    # Inserted out of order (a buffered backlog arriving late); send-order delays 10, 20, 50.
    _reading(db_session, device, at(20), received_at=at(20) + timedelta(seconds=50))
    _reading(db_session, device, at(0), received_at=at(0) + timedelta(seconds=10))
    _reading(db_session, device, at(10), received_at=at(10) + timedelta(seconds=20))
    _reading(db_session, device, at(5))                                   # not measured
    _reading(db_session, device, at(15), is_test=True, received_at=at(15) + timedelta(seconds=999))
    db_session.commit()
    _as(app, make_user(role=UserRole.SUPER_ADMIN))
    row = _by_id(client.get("/monitoring/data-quality").json())[device.id]
    assert row["delay_measured"] == 3
    assert row["jitter_s"] == 20.0   # (|20-10| + |50-20|) / 2


def _bucket(db, device, start, nbytes, *, is_test=False, event_type="sensor_data"):
    db.add(MqttTrafficHourly(bucket_start=start, device_id=device.id, event_type=event_type,
                             is_test=is_test, message_count=1, byte_count=nbytes))


def test_data_rate_unmeasured_is_null(app, client, db_session, make_cluster, make_device, make_user):
    """No bucket has a byte count (all from before counting began): bytes and
    bitrate are null, never 0."""
    device = make_device(make_cluster())
    hour = datetime.utcnow().replace(minute=0, second=0, microsecond=0) - timedelta(hours=3)
    _bucket(db_session, device, hour, None)
    db_session.commit()
    _as(app, make_user(role=UserRole.SUPER_ADMIN))
    body = client.get("/monitoring/data-quality").json()
    assert body["rate_measured_since"] is None
    row = _by_id(body)[device.id]
    assert row["bytes_received"] is None and row["avg_bitrate_bps"] is None


def test_data_rate_counts_live_measured_bytes_since_counting_began(
        app, client, db_session, make_cluster, make_device, make_user):
    """Bytes = live, measured buckets from when counting began; bitrate =
    bytes x 8 / seconds since then. Test-mode and unmeasured buckets are left
    out; a device that sent nothing gets a true 0."""
    cluster = make_cluster()
    busy, silent = make_device(cluster), make_device(cluster)
    now = datetime.utcnow()
    began = now.replace(minute=0, second=0, microsecond=0) - timedelta(hours=10)
    _bucket(db_session, busy, began - timedelta(hours=5), None)            # before counting
    _bucket(db_session, busy, began, 3000)
    _bucket(db_session, busy, began + timedelta(hours=2), 1000, event_type="mosquito_data")
    _bucket(db_session, busy, began + timedelta(hours=3), 99_999, is_test=True)
    db_session.commit()
    _as(app, make_user(role=UserRole.SUPER_ADMIN))
    body = client.get("/monitoring/data-quality").json()
    assert body["rate_measured_since"].startswith(began.isoformat()[:13])
    seconds = (datetime.fromisoformat(body["window_end"]) - began).total_seconds()
    rows = _by_id(body)
    assert rows[busy.id]["bytes_received"] == 4000
    assert rows[busy.id]["avg_bitrate_bps"] == pytest.approx(4000 * 8 / seconds, abs=0.01)
    assert rows[silent.id]["bytes_received"] == 0 and rows[silent.id]["avg_bitrate_bps"] == 0.0



def test_data_rate_starts_after_the_mixed_deploy_hour(
        app, client, db_session, make_cluster, make_device, make_user):
    """Deploy hour: one device's bucket was opened before byte counting
    (NULL for the hour), another's after. That hour is not measured; the
    period starts at the next hour, so the first device is not shown 0."""
    cluster = make_cluster()
    old, new = make_device(cluster), make_device(cluster)
    deploy = datetime.utcnow().replace(minute=0, second=0, microsecond=0) - timedelta(hours=5)
    _bucket(db_session, old, deploy, None)
    _bucket(db_session, new, deploy, 500)
    _bucket(db_session, new, deploy + timedelta(hours=1), 200)
    _bucket(db_session, old, deploy + timedelta(hours=2), 300)
    db_session.commit()
    _as(app, make_user(role=UserRole.SUPER_ADMIN))
    body = client.get("/monitoring/data-quality").json()
    assert body["rate_measured_since"].startswith((deploy + timedelta(hours=1)).isoformat()[:13])
    rows = _by_id(body)
    assert rows[new.id]["bytes_received"] == 200 and rows[old.id]["bytes_received"] == 300

def test_clock_ahead_window_and_boundary(app, client, db_session, make_cluster, make_device, make_user):
    """Exactly 5 min ahead is not counted ("more than"); readings received
    before or after the 7-day window are not counted either."""
    device = make_device(make_cluster())
    now = datetime.utcnow().replace(microsecond=0)
    for received, ahead in ((now - timedelta(hours=1), 300),     # exactly 5 min: tolerated
                            (now - timedelta(days=8), 600),      # received before the window
                            (now + timedelta(hours=1), 600)):    # received after the window
        _reading(db_session, device, received + timedelta(seconds=ahead), received_at=received)
    db_session.commit()
    _as(app, make_user(role=UserRole.SUPER_ADMIN))
    assert _by_id(client.get("/monitoring/data-quality").json())[device.id]["clock_ahead_count"] == 0


class TestInvalidValuesReceived:
    """invalid_values_received = "invalid_value" ingest-error rows for the
    device (by device_uuid) inside the window, scoped like the rest."""

    @pytest.fixture
    def errors(self, db_session, world):
        from app.monitoring.models import MqttIngestError
        now = datetime.utcnow()
        d1, d2 = world["d1"], world["d2"]
        db_session.add_all([
            MqttIngestError(error_type="invalid_value", device_uuid=d1.device_uuid,
                            detail="battery_pct=255", occurred_at=now - timedelta(hours=1)),
            MqttIngestError(error_type="invalid_value", device_uuid=d1.device_uuid,
                            detail="p_mosq=1.3", occurred_at=now - timedelta(days=2)),
            # After window_end (clock skew / a past-dated report).
            MqttIngestError(error_type="invalid_value", device_uuid=d1.device_uuid,
                            detail="p_mosq=7", occurred_at=now + timedelta(days=1)),
            # Outside the 7-day window.
            MqttIngestError(error_type="invalid_value", device_uuid=d1.device_uuid,
                            detail="p_mosq=9", occurred_at=now - timedelta(days=8)),
            # Other error types don't count.
            MqttIngestError(error_type="empty_reading", device_uuid=d1.device_uuid, detail="{}"),
            MqttIngestError(error_type="invalid_value", device_uuid=d2.device_uuid,
                            detail="battery_pct=-1", occurred_at=now - timedelta(hours=1)),
            # Unregistered uuid: matches no device.
            MqttIngestError(error_type="invalid_value", device_uuid="ghost", detail="p_mosq=2"),
        ])
        db_session.commit()

    def test_counted_per_device_in_window(self, app, client, world, errors):
        _as(app, world["super"])
        by_id = _by_id(client.get("/monitoring/data-quality").json())
        assert {i: d["invalid_values_received"] for i, d in by_id.items()} == {
            world["d1"].id: 2, world["d2"].id: 1, world["d3"].id: 0}
        _as(app, world["super"])
        by_id = _by_id(client.get("/monitoring/data-quality?days=30").json())
        assert by_id[world["d1"].id]["invalid_values_received"] == 3

    def test_scoped_to_admin_cluster(self, app, client, world, errors):
        _as(app, world["admin"])
        by_id = _by_id(client.get("/monitoring/data-quality").json())
        assert {i: d["invalid_values_received"] for i, d in by_id.items()} == {
            world["d1"].id: 2, world["d3"].id: 0}

    def test_old_out_of_range_rows_still_counted(self, app, client, world, errors):
        _as(app, world["super"])
        d1 = _by_id(client.get("/monitoring/data-quality").json())[world["d1"].id]
        assert (d1["battery_pct_out_of_range"], d1["detections_p_mosq_out_of_range"]) == (2, 1)


class TestCustomRange:
    """start_date/end_date: whole UTC days, end day included, clipped at now."""

    def _get(self, app, client, world, qs):
        _as(app, world["super"])
        return client.get(f"/monitoring/data-quality?{qs}")

    def test_covers_whole_days_and_stops_at_now(self, app, client, world):
        today = datetime.utcnow().date()
        res = self._get(app, client, world, f"start_date={today - timedelta(days=1)}&end_date={today}")
        assert res.status_code == 200
        body = res.json()
        assert body["window_start"].startswith(f"{today - timedelta(days=1)}T00:00:00")
        assert datetime.fromisoformat(body["window_end"]) <= datetime.utcnow()
        # The 5 live readings from 3 h ago are in; the one 10 days back is not.
        assert _by_id(body)[world["d1"].id]["total_readings"] == 5

    def test_old_range_leaves_out_recent_rows(self, app, client, world):
        old = datetime.utcnow().date() - timedelta(days=10)
        body = self._get(app, client, world, f"start_date={old}&end_date={old}").json()
        assert body["window_end"].startswith(f"{old + timedelta(days=1)}T00:00:00")
        assert _by_id(body)[world["d1"].id]["total_readings"] == 1

    @pytest.mark.parametrize("qs", [
        "start_date=2026-01-01",                          # end missing
        "start_date=2026-02-01&end_date=2026-01-01",      # reversed
        "start_date=2026-01-01&end_date=2026-04-01",      # 91 days
        "start_date=2999-01-01&end_date=2999-01-02",      # future
    ])
    def test_rejects_bad_ranges(self, app, client, world, qs):
        assert self._get(app, client, world, qs).status_code == 422


class TestSilenceIntoWindow:
    """A silence that began before the period still counts, clipped to it."""

    def _report(self, app, client, user):
        _as(app, user)
        return _by_id(client.get("/monitoring/data-quality?days=1").json())

    def test_dead_at_start_then_back(self, app, client, db_session, make_cluster, make_device, make_user):
        device = make_device(make_cluster())
        now = datetime.utcnow()
        _reading(db_session, device, now - timedelta(days=3))     # before the 1-day window
        _reading(db_session, device, now - timedelta(hours=2))    # back 22 h into it
        _reading(db_session, device, now - timedelta(minutes=1))
        db_session.commit()
        d = self._report(app, client, make_user(role=UserRole.SUPER_ADMIN))[device.id]
        assert d["longest_silence_min"] == pytest.approx(22 * 60, abs=1)
        assert d["silences_over_threshold"] == 2   # the start gap + the 2 h gap

    def test_silent_for_the_whole_window(self, app, client, db_session, make_cluster, make_device, make_user):
        device = make_device(make_cluster())
        _reading(db_session, device, datetime.utcnow() - timedelta(days=3))
        db_session.commit()
        d = self._report(app, client, make_user(role=UserRole.SUPER_ADMIN))[device.id]
        assert d["total_readings"] == 0
        assert d["longest_silence_min"] == pytest.approx(24 * 60, abs=1)
        assert d["silences_over_threshold"] == 1

    def test_short_gap_across_start_is_not_a_silence(self, app, client, db_session, make_cluster, make_device, make_user):
        device = make_device(make_cluster())
        start = datetime.utcnow() - timedelta(days=1)
        _reading(db_session, device, start - timedelta(minutes=3))
        _reading(db_session, device, start + timedelta(minutes=3))   # 6 min gap < 10
        _reading(db_session, device, datetime.utcnow() - timedelta(minutes=1))
        db_session.commit()
        d = self._report(app, client, make_user(role=UserRole.SUPER_ADMIN))[device.id]
        assert d["silences_over_threshold"] == 1   # only the long gap after it


def test_clock_status(app, client, db_session, make_cluster, make_device, make_user):
    """ok: quick deliveries. behind: even the quickest reading is over 10 min
    late (one late batch doesn't count). ahead: any reading dated over 5 min
    after it arrived. not_measured: fewer than 10 readings with a receive time."""
    cluster = make_cluster()
    ok, behind, ahead, few, late_batch = (make_device(cluster) for _ in range(5))
    base = datetime.utcnow().replace(microsecond=0) - timedelta(hours=4)
    for i in range(12):
        t = base + timedelta(minutes=10 * i)
        _reading(db_session, ok, t, received_at=t + timedelta(seconds=4))
        _reading(db_session, behind, t, received_at=t + timedelta(minutes=45, seconds=3))
        _reading(db_session, ahead, t, received_at=t + timedelta(seconds=4 if i else -900))
        # a trap that buffered 6 readings for 3 h, then delivered live again
        _reading(db_session, late_batch, t, received_at=t + timedelta(hours=3 if i < 6 else 0, seconds=5))
    for i in range(3):
        t = base + timedelta(minutes=10 * i)
        _reading(db_session, few, t, received_at=t + timedelta(hours=2))
    db_session.commit()
    _as(app, make_user(role=UserRole.SUPER_ADMIN))
    rows = _by_id(client.get("/monitoring/data-quality").json())

    assert rows[ok.id]["clock_status"] == "ok"
    assert rows[behind.id]["clock_status"] == "behind"
    assert rows[behind.id]["min_delay_s"] == pytest.approx(45 * 60 + 3, abs=1)
    assert rows[ahead.id]["clock_status"] == "ahead"
    assert rows[few.id]["clock_status"] == "not_measured"
    assert rows[late_batch.id]["clock_status"] == "ok"
