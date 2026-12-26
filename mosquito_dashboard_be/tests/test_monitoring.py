"""System Health / MQTT monitoring: ingest instrumentation (traffic counters,
error log, broker state), the /monitoring endpoints (SUPER_ADMIN only), the
fleet-silence watchdog and the retention cleanup."""
import asyncio
import json
from datetime import datetime, timedelta

import pytest

import app.core.mqtt_client as mqtt_client
import app.jobs.cleanup as cleanup_module
import app.jobs.pipeline_watchdog as watchdog_module
from app.authentication.enums import UserRole
from app.core.mqtt_client import on_message
from app.jobs.cleanup import run_monitoring_cleanup
from app.jobs.pipeline_watchdog import run_pipeline_watchdog
from app.monitoring import recorder
from app.monitoring.models import MqttIngestError, MqttTrafficHourly
from app.monitoring.recorder import record_error, record_message
from app.notification.enums import NotificationType
from app.notification.models import Notification


@pytest.fixture(autouse=True)
def no_geocoding(monkeypatch):
    monkeypatch.setattr(
        mqtt_client, "apply_reported_position", lambda db, device, lat, lon: None
    )


@pytest.fixture(autouse=True)
def fresh_broker_state():
    saved = dict(recorder.broker_state)
    yield
    recorder.broker_state.update(saved)


@pytest.fixture
def super_admin(make_user):
    return make_user(role=UserRole.SUPER_ADMIN)


def _sensor_payload():
    return {"timestamp": 1786270740, "temp_internal": 25.0, "temp_external": 26.0,
            "humidity_internal": 50.0, "humidity_external": 60.0,
            "pressure_internal": 1010.0, "battery": 3.9, "trap_status": "OFF"}


def _publish(topic, payload):
    if isinstance(payload, dict):
        payload = json.dumps(payload).encode()
    asyncio.run(on_message(None, topic, payload, 0, None))


# ── Recorder ─────────────────────────────────────────────────────────────────

class TestRecorder:
    def test_record_message_upserts_same_bucket(self, db_session, make_device):
        device = make_device()
        record_message(db_session, device.id, "sensor_data", False)
        record_message(db_session, device.id, "sensor_data", False)
        rows = db_session.query(MqttTrafficHourly).all()
        assert len(rows) == 1
        assert rows[0].message_count == 2
        assert rows[0].bucket_start.minute == 0

    def test_separate_rows_per_type_and_mode(self, db_session, make_device):
        device = make_device()
        record_message(db_session, device.id, "sensor_data", False)
        record_message(db_session, device.id, "mosquito_data", False)
        record_message(db_session, device.id, "sensor_data", True)
        assert db_session.query(MqttTrafficHourly).count() == 3

    def test_byte_count_adds_up_and_unknown_stays_unknown(self, db_session, make_device):
        device = make_device()
        record_message(db_session, device.id, "sensor_data", False, nbytes=100)
        record_message(db_session, device.id, "sensor_data", False, nbytes=50)
        assert db_session.query(MqttTrafficHourly).one().byte_count == 150
        # One unmeasured message makes the bucket's bytes unknown, for good:
        # a later measured message must not turn it into an undercount.
        record_message(db_session, device.id, "sensor_data", False)
        record_message(db_session, device.id, "sensor_data", False, nbytes=10)
        row = db_session.query(MqttTrafficHourly).one()
        assert (row.message_count, row.byte_count) == (4, None)

    def test_byte_count_on_concurrent_insert_retry(self, db_session, make_device, monkeypatch):
        """The IntegrityError retry (another writer created the bucket between our
        select and insert) adds bytes, and keeps an unmeasured bucket unknown."""
        from sqlalchemy.orm import Query
        from app.monitoring.recorder import _hour_bucket
        device = make_device()
        for event_type, existing in (("sensor_data", 100), ("mosquito_data", None)):
            db_session.add(MqttTrafficHourly(bucket_start=_hour_bucket(), device_id=device.id,
                                             event_type=event_type, is_test=False,
                                             message_count=1, byte_count=existing))
        db_session.commit()
        # Make the recorder miss the existing row, so its insert collides.
        monkeypatch.setattr(Query, "first", lambda self: None)
        record_message(db_session, device.id, "sensor_data", False, nbytes=40)
        record_message(db_session, device.id, "mosquito_data", False, nbytes=40)
        monkeypatch.undo()
        rows = {r.event_type: r for r in db_session.query(MqttTrafficHourly).all()}
        assert (rows["sensor_data"].message_count, rows["sensor_data"].byte_count) == (2, 140)
        assert (rows["mosquito_data"].message_count, rows["mosquito_data"].byte_count) == (2, None)

    def test_record_error_truncates_and_stores(self, db_session):
        record_error(db_session, "invalid_payload", topic="t" * 300, detail="d" * 600)
        row = db_session.query(MqttIngestError).one()
        assert row.error_type == "invalid_payload"
        assert len(row.topic) == 255
        assert len(row.detail) == 500


# ── on_message instrumentation ───────────────────────────────────────────────

class TestIngestInstrumentation:
    @pytest.fixture(autouse=True)
    def patched_session_local(self, monkeypatch, TestingSessionLocal):
        monkeypatch.setattr(mqtt_client, "SessionLocal", TestingSessionLocal)

    def test_stored_message_counts_traffic_and_marks_state(self, db_session,
                                                           super_admin, make_device):
        device = make_device()
        _publish(f"mosquito_dashboard/{device.device_uuid}/sensor_data", _sensor_payload())
        row = db_session.query(MqttTrafficHourly).one()
        assert row.device_id == device.id
        assert row.event_type == "sensor_data"
        assert row.message_count == 1
        assert row.byte_count == len(json.dumps(_sensor_payload()).encode())
        assert recorder.broker_state["last_message_at"] is not None
        assert db_session.query(MqttIngestError).count() == 0

    def test_test_topic_counts_as_test_traffic(self, db_session, super_admin,
                                               make_device):
        device = make_device()
        _publish(f"mosquito_dashboard/{device.device_uuid}/sensor_data_test",
                 _sensor_payload())
        row = db_session.query(MqttTrafficHourly).one()
        assert row.is_test is True

    def test_unknown_device_logged_as_error(self, db_session, super_admin):
        _publish("mosquito_dashboard/ghost-uuid/sensor_data", _sensor_payload())
        row = db_session.query(MqttIngestError).one()
        assert row.error_type == "unknown_device"
        assert row.device_uuid == "ghost-uuid"
        assert db_session.query(MqttTrafficHourly).count() == 0

    def test_invalid_json_logged_as_error(self, db_session, super_admin):
        _publish("mosquito_dashboard/x/sensor_data", b"{broken")
        assert db_session.query(MqttIngestError).one().error_type == "invalid_payload"

    def test_malformed_topic_logged_as_error(self, db_session, super_admin):
        _publish("nope", _sensor_payload())
        assert db_session.query(MqttIngestError).one().error_type == "malformed_topic"

    def test_all_null_reading_captures_raw_payload(self, db_session, super_admin,
                                                   make_device):
        """A payload whose keys match nothing produces an all-NULL reading —
        the raw JSON must land in the error feed so it can be diagnosed
        (the 02-Aug AI4PEP all-dash rows scenario)."""
        device = make_device()
        _publish(f"mosquito_dashboard/{device.device_uuid}/sensor_data",
                 {"temperature_c": 27.5, "hum": 60, "batt_mv": 3900})
        row = db_session.query(MqttIngestError).filter(
            MqttIngestError.error_type == "empty_reading").one()
        assert row.device_uuid == device.device_uuid
        assert "temperature_c" in row.detail  # the offending payload is kept
        # The empty reading itself is still stored (nulls preserved).
        from app.device.models import SensorDeviceReading
        assert db_session.query(SensorDeviceReading).count() == 1

    def test_normal_reading_not_flagged_empty(self, db_session, super_admin,
                                              make_device):
        device = make_device()
        _publish(f"mosquito_dashboard/{device.device_uuid}/sensor_data",
                 _sensor_payload())
        assert db_session.query(MqttIngestError).filter(
            MqttIngestError.error_type == "empty_reading").count() == 0

    def test_empty_reading_captured_in_test_mode_too(self, db_session,
                                                     super_admin, make_device):
        device = make_device()
        _publish(f"mosquito_dashboard/{device.device_uuid}/sensor_data_test",
                 {"foo": 1})
        assert db_session.query(MqttIngestError).filter(
            MqttIngestError.error_type == "empty_reading").count() == 1

    def test_handler_crash_logged_not_raised(self, db_session, super_admin,
                                             make_device, monkeypatch):
        device = make_device()

        def boom(db, dev, data, is_test=False):
            raise RuntimeError("kaboom")

        monkeypatch.setattr(mqtt_client, "handle_sensor_data", boom)
        _publish(f"mosquito_dashboard/{device.device_uuid}/sensor_data", _sensor_payload())
        row = db_session.query(MqttIngestError).one()
        assert row.error_type == "handler_error"
        assert "kaboom" in row.detail
        assert db_session.query(MqttTrafficHourly).count() == 0  # not counted as stored


# ── Endpoints ────────────────────────────────────────────────────────────────

class TestMonitoringEndpoints:
    def test_super_admin_only(self, client, login_as, make_user):
        for role in (UserRole.USER, UserRole.ADMIN):
            login_as(make_user(role=role))
            assert client.get("/monitoring/mqtt/status").status_code == 403
        login_as(make_user(role=UserRole.SUPER_ADMIN))
        assert client.get("/monitoring/mqtt/status").status_code == 200

    def test_status_payload(self, client, login_as, super_admin, make_device,
                            db_session):
        login_as(super_admin)
        fresh = make_device(name="Fresh")
        stale = make_device(name="Stale",
                            last_activity=datetime.utcnow() - timedelta(hours=3))
        never = make_device(name="Never", last_sensor_data_at=None)
        record_message(db_session, fresh.id, "sensor_data", False)
        record_error(db_session, "unknown_device", device_uuid="ghost")

        body = client.get("/monitoring/mqtt/status").json()
        assert body["devices_total"] == 3
        assert body["devices_reporting"] == 1
        assert body["messages_24h"] == 1
        assert body["errors_24h"] == 1
        silent_names = {d["name"] for d in body["silent_devices"]}
        assert silent_names == {"Stale", "Never"}
        assert body["offline_threshold_min"] > 0
        # In-memory state empty in tests -> falls back to fleet last_activity.
        assert body["last_message_at"] is not None

    def test_invalid_values_counted_apart_from_errors(self, client, login_as, super_admin,
                                                      db_session):
        login_as(super_admin)
        record_error(db_session, "invalid_value", device_uuid="d1", detail="battery=99")
        record_error(db_session, "invalid_payload", topic="t")
        # Older than 24h: counted in neither.
        for error_type in ("invalid_value", "unknown_device"):
            db_session.add(MqttIngestError(error_type=error_type,
                                           occurred_at=datetime.utcnow() - timedelta(hours=25)))
        db_session.commit()

        body = client.get("/monitoring/mqtt/status").json()
        assert body["errors_24h"] == 1
        assert body["invalid_values_24h"] == 1
        # The error feed still lists invalid_value rows.
        assert client.get("/monitoring/mqtt/errors?error_type=invalid_value").json()["total"] == 2

    def test_traffic_buckets_zero_filled(self, client, login_as, super_admin,
                                         make_device, db_session):
        login_as(super_admin)
        device = make_device()
        record_message(db_session, device.id, "sensor_data", False)
        record_message(db_session, device.id, "mosquito_data", False)
        record_message(db_session, device.id, "sensor_data", True)

        buckets = client.get("/monitoring/mqtt/traffic?hours=6").json()
        assert len(buckets) == 6
        latest = buckets[-1]
        assert latest["sensor_count"] == 1
        assert latest["mosquito_count"] == 1
        assert latest["test_count"] == 1
        assert all(b["sensor_count"] == 0 for b in buckets[:-1])

    def test_status_messages_match_24h_chart(self, client, login_as, super_admin,
                                             make_device, db_session):
        login_as(super_admin)
        device = make_device()
        hour = datetime.utcnow().replace(minute=0, second=0, microsecond=0)
        for back, n in ((23, 3), (24, 100)):  # oldest chart bar counts; the one before doesn't
            db_session.add(MqttTrafficHourly(bucket_start=hour - timedelta(hours=back),
                                             device_id=device.id, event_type="sensor_data",
                                             is_test=False, message_count=n))
        db_session.commit()
        status = client.get("/monitoring/mqtt/status").json()
        chart = client.get("/monitoring/mqtt/traffic?hours=24").json()
        assert status["messages_24h"] == 3
        assert sum(b["sensor_count"] for b in chart) == status["messages_24h"]

    def test_traffic_custom_range(self, client, login_as, super_admin,
                                  make_device, db_session):
        login_as(super_admin)
        device = make_device()
        day = datetime.utcnow().date() - timedelta(days=3)
        inside = datetime.combine(day, datetime.min.time()) + timedelta(hours=5)
        for when in (inside, inside + timedelta(days=1), inside - timedelta(days=1)):
            db_session.add(MqttTrafficHourly(bucket_start=when, device_id=device.id,
                                             event_type="sensor_data", is_test=False,
                                             message_count=2))
        db_session.commit()

        r = client.get(f"/monitoring/mqtt/traffic?start_date={day}&end_date={day}")
        assert r.status_code == 200
        buckets = r.json()
        assert len(buckets) == 24  # whole UTC day, hour by hour
        assert sum(b["sensor_count"] for b in buckets) == 2  # neighbours left out
        assert buckets[5]["sensor_count"] == 2
        assert client.get(f"/monitoring/mqtt/traffic?start_date={day}").status_code == 422
        assert client.get(f"/monitoring/mqtt/traffic?start_date={day}&end_date={day - timedelta(days=1)}").status_code == 422

    def test_device_timeline_scoped_and_404(self, client, login_as, super_admin,
                                            make_device, db_session):
        login_as(super_admin)
        d1, d2 = make_device(), make_device()
        record_message(db_session, d1.id, "sensor_data", False)
        record_message(db_session, d2.id, "sensor_data", False)

        mine = client.get(f"/monitoring/mqtt/devices/{d1.id}/timeline?hours=2").json()
        assert mine[-1]["sensor_count"] == 1  # only d1's message
        assert client.get("/monitoring/mqtt/devices/999999/timeline").status_code == 404

    def test_errors_paginated_and_filterable(self, client, login_as, super_admin,
                                             db_session):
        login_as(super_admin)
        for i in range(3):
            record_error(db_session, "unknown_device", device_uuid=f"u{i}")
        record_error(db_session, "invalid_payload", topic="t")

        body = client.get("/monitoring/mqtt/errors?page=1&page_size=2").json()
        assert body["total"] == 4
        assert len(body["items"]) == 2
        assert body["total_pages"] == 2

        only = client.get("/monitoring/mqtt/errors?error_type=invalid_payload").json()
        assert only["total"] == 1
        assert only["items"][0]["topic"] == "t"


    def test_errors_grouped(self, client, login_as, super_admin, db_session):
        login_as(super_admin)
        now = datetime.utcnow()
        for minutes in (30, 20, 10):
            db_session.add(MqttIngestError(error_type="broker_disconnected", occurred_at=now - timedelta(minutes=minutes)))
        db_session.add(MqttIngestError(error_type="unknown_device", device_uuid="ghost", occurred_at=now - timedelta(minutes=40)))
        db_session.add(MqttIngestError(error_type="unknown_device", device_uuid="other", occurred_at=now - timedelta(minutes=5)))
        db_session.commit()

        body = client.get("/monitoring/mqtt/errors/grouped").json()
        assert body["total"] == 3
        first, second, third = body["items"]
        # Latest group first; a different device is its own group.
        assert (first["error_type"], first["device_uuid"], first["count"]) == ("unknown_device", "other", 1)
        assert (second["error_type"], second["count"]) == ("broker_disconnected", 3)
        assert second["recent"][0]["occurred_at"] > second["recent"][-1]["occurred_at"] and len(second["recent"]) == 3
        assert second["first_at"] < second["last_at"]
        assert third["device_uuid"] == "ghost"
        only = client.get("/monitoring/mqtt/errors/grouped?error_type=broker_disconnected").json()
        assert only["total"] == 1 and only["items"][0]["count"] == 3

    def test_grouped_folds_differing_details_and_caps_recent(self, client, login_as, super_admin, db_session):
        login_as(super_admin)
        now = datetime.utcnow()
        for m in range(12):
            db_session.add(MqttIngestError(error_type="invalid_value", device_uuid="d", detail=f"battery={150 + m}",
                                           occurred_at=now - timedelta(minutes=m)))
        db_session.add(MqttIngestError(error_type="invalid_value", device_uuid="e", detail="battery=150",
                                       occurred_at=now - timedelta(hours=1)))
        db_session.commit()
        body = client.get("/monitoring/mqtt/errors/grouped").json()
        assert body["total"] == 2  # one per device, not one per raw value
        d, e = body["items"]
        assert (d["device_uuid"], d["count"], len(d["recent"])) == ("d", 12, 10)
        assert d["detail"] == "battery=150" and d["recent"][1]["detail"] == "battery=151"
        assert (e["device_uuid"], e["count"]) == ("e", 1)

    def test_status_counts_errors_by_type_and_all_silent(self, client, login_as, super_admin,
                                                         make_device, db_session):
        login_as(super_admin)
        for _ in range(12):
            make_device(last_sensor_data_at=None)
        record_error(db_session, "broker_disconnected")
        record_error(db_session, "broker_disconnected")
        record_error(db_session, "invalid_value", device_uuid="d", detail="x")
        body = client.get("/monitoring/mqtt/status").json()
        assert body["errors_by_type_24h"] == {"broker_disconnected": 2, "invalid_value": 1}
        assert body["silent_total"] == 12 and len(body["silent_devices"]) == 10


# ── Watchdog + cleanup jobs ──────────────────────────────────────────────────

class TestPipelineWatchdog:
    @pytest.fixture(autouse=True)
    def patched_sessions(self, monkeypatch, TestingSessionLocal):
        monkeypatch.setattr(watchdog_module, "SessionLocal", TestingSessionLocal)

    def _alerts(self, db_session):
        return db_session.query(Notification).filter(
            Notification.notification_type == NotificationType.PIPELINE_SILENT
        ).all()

    def test_silent_fleet_alerts_super_admins_once(self, db_session, super_admin,
                                                   make_device):
        make_device(last_activity=datetime.utcnow() - timedelta(hours=2))
        make_device(last_activity=datetime.utcnow() - timedelta(hours=5))
        run_pipeline_watchdog()
        rows = self._alerts(db_session)
        assert len(rows) == 1
        assert rows[0].user_id == super_admin.id
        # Second sweep inside the 60-min dedupe window: no repeat.
        run_pipeline_watchdog()
        assert len(self._alerts(db_session)) == 1

    def test_active_fleet_never_alerts(self, db_session, super_admin, make_device):
        make_device(last_activity=datetime.utcnow() - timedelta(hours=2))
        make_device(last_activity=datetime.utcnow())  # one device is enough
        run_pipeline_watchdog()
        assert self._alerts(db_session) == []

    def test_empty_fleet_never_alerts(self, db_session, super_admin):
        run_pipeline_watchdog()
        assert self._alerts(db_session) == []


class TestMonitoringCleanup:
    def test_prunes_only_beyond_retention(self, db_session, make_device,
                                          monkeypatch, TestingSessionLocal):
        monkeypatch.setattr(cleanup_module, "SessionLocal", TestingSessionLocal)
        device = make_device()
        now = datetime.utcnow()
        db_session.add_all([
            MqttTrafficHourly(bucket_start=now - timedelta(days=31),
                              device_id=device.id, event_type="sensor_data",
                              is_test=False, message_count=5),
            MqttTrafficHourly(bucket_start=now, device_id=device.id,
                              event_type="sensor_data", is_test=False, message_count=1),
            MqttIngestError(occurred_at=now - timedelta(days=8),
                            error_type="invalid_payload"),
            MqttIngestError(occurred_at=now, error_type="invalid_payload"),
        ])
        db_session.commit()

        run_monitoring_cleanup()
        db_session.expire_all()
        assert db_session.query(MqttTrafficHourly).count() == 1
        assert db_session.query(MqttIngestError).count() == 1


class TestBrokerDisconnect:
    """A real drop is logged; our own shutdown (restart, deploy, reload) isn't."""

    @pytest.fixture(autouse=True)
    def patched_session(self, monkeypatch, TestingSessionLocal):
        monkeypatch.setattr(mqtt_client, "SessionLocal", TestingSessionLocal)

    def test_real_drop_is_recorded(self, db_session):
        recorder.broker_state["shutting_down"] = False
        mqtt_client.on_disconnect(None, None, exc=ConnectionError("broker went away"))
        rows = db_session.query(MqttIngestError).filter_by(error_type="broker_disconnected").all()
        assert len(rows) == 1 and "broker went away" in rows[0].detail
        assert recorder.broker_state["connected"] is False

    @pytest.fixture(autouse=True)
    def not_shutting_down(self):
        recorder.broker_state["shutting_down"] = False
        yield
        recorder.broker_state["shutting_down"] = False

    def test_shutdown_disconnect_is_not_a_problem(self, db_session):
        recorder.mark_shutting_down()
        mqtt_client.on_disconnect(None, None)
        assert db_session.query(MqttIngestError).count() == 0
        assert recorder.broker_state["connected"] is False
