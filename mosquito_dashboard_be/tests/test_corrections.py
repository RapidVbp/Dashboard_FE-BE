"""Authorised correction of sensor values: original kept, history, revert,
who may correct (same rule as exclusion), validation, audit, and the reading
listing showing the corrected value plus its original."""
import pytest

from app.audit.models import AuditAction, AuditLog
from app.device.models import SensorReadingCorrection
from tests.test_exclusion import _reading, app, as_user, client, export_plumbing, world  # noqa: F401


def correct(client, device, reading_id, changes=None, reason="sensor recalibrated", revert=None):
    body = {"reason": reason}
    if changes is not None:
        body["changes"] = changes
    if revert is not None:
        body["revert"] = revert
    return client.post(f"/devices/uuid/{device.device_uuid}/sensor-readings/{reading_id}/corrections", json=body)


def history(client, device, reading_id):
    return client.get(f"/devices/uuid/{device.device_uuid}/sensor-readings/{reading_id}/corrections")


def test_who_may_correct(client, as_user, world, db_session):
    d, bad = world["d"], world["bad"]
    for who, code in [("admin2", 404), ("clusterless", 404), ("user", 403)]:
        as_user(world[who])
        assert correct(client, d, bad.id, {"external_temperature": 30}).status_code == code, who
        assert history(client, d, bad.id).status_code == code, who
    as_user(world["admin"])
    assert correct(client, d, bad.id, {"external_temperature": 30}).status_code == 200
    pub = _reading(db_session, world["dpub"], external_temperature=20.0)
    assert correct(client, world["dpub"], pub.id, {"external_temperature": 21}).status_code == 404
    as_user(world["super"])
    assert correct(client, world["dpub"], pub.id, {"external_temperature": 21}).status_code == 200
    # Another device's reading / a test row: 404, like exclusion.
    assert correct(client, world["dpub"], bad.id, {"external_temperature": 1}).status_code == 404
    test_row = _reading(db_session, d, is_test=True, external_temperature=5.0)
    assert correct(client, d, test_row.id, {"external_temperature": 1}).status_code == 404
    db_session.refresh(bad)
    assert bad.external_temperature == 30.0


def test_original_kept_across_corrections_then_revert(client, as_user, world, db_session):
    d, bad = world["d"], world["bad"]
    as_user(world["admin"])
    res = correct(client, d, bad.id, {"external_temperature": 30, "external_humidity": None}, "stuck sensor")
    assert res.status_code == 200
    body = res.json()
    assert body["external_temperature"] == 30.0 and body["external_humidity"] is None
    assert body["original_values"] == {"external_temperature": 99.0, "external_humidity": 1.0}
    res = correct(client, d, bad.id, {"external_temperature": 31.5}, "second look")
    assert res.json()["original_values"]["external_temperature"] == 99.0

    h = history(client, d, bad.id).json()
    assert [(c["field"], c["original_value"], c["corrected_value"], c["reason"]) for c in h] == [
        ("external_temperature", 99.0, 30.0, "stuck sensor"),
        ("external_humidity", 1.0, None, "stuck sensor"),
        ("external_temperature", 30.0, 31.5, "second look"),
    ]
    assert h[0]["corrected_by_name"] == "Test User" and h[0]["corrected_at"]

    res = correct(client, d, bad.id, revert=["external_temperature"], reason="was right after all")
    assert res.status_code == 200
    assert res.json()["external_temperature"] == 99.0
    assert res.json()["original_values"] == {"external_humidity": 1.0}
    assert history(client, d, bad.id).json()[-1]["corrected_value"] == 99.0
    db_session.refresh(bad)
    assert bad.external_temperature == 99.0
    # Reverting again / same value: nothing changes -> 409, nothing written.
    n = db_session.query(SensorReadingCorrection).count()
    assert correct(client, d, bad.id, revert=["external_temperature"]).status_code == 409
    assert correct(client, d, bad.id, {"battery_voltage": 0.5}).status_code == 409
    res = correct(client, d, bad.id, revert=["battery_voltage"])  # never corrected
    assert res.status_code == 422 and "battery_voltage" in res.json()["detail"]
    assert db_session.query(SensorReadingCorrection).count() == n


def test_listing_shows_corrected_value_and_original(client, as_user, world):
    d, bad = world["d"], world["bad"]
    as_user(world["admin"])
    correct(client, d, bad.id, {"battery_pct": 80})
    for url in [f"/devices/uuid/{d.device_uuid}/sensor-readings", "/devices/sensor-readings"]:
        rows = {r["id"]: r for r in client.get(url).json()["items"]}
        assert rows[bad.id]["battery_pct"] == 80
        assert rows[bad.id]["original_values"] == {"battery_pct": None}
        assert rows[world["good"].id]["original_values"] == {}


@pytest.mark.parametrize("body", [
    {"changes": {"external_temperature": 1}},                       # no reason
    {"changes": {"external_temperature": 1}, "reason": "   "},
    {"changes": {"external_temperature": 1}, "reason": "x" * 501},
    {"reason": "r"},                                                # nothing to change
    {"changes": {"trap_status": 1}, "reason": "r"},                 # not correctable
    {"changes": {"timestamp": 1}, "reason": "r"},
    {"changes": {"esp1_link_alive": 1}, "reason": "r"},
    {"changes": {"battery_pct": 101}, "reason": "r"},
    {"changes": {"battery_pct": 50.5}, "reason": "r"},
    {"changes": {"external_temperature": "hot"}, "reason": "r"},
    {"changes": {"external_temperature": 1}, "revert": ["external_temperature"], "reason": "r"},
])
def test_validation(client, as_user, world, db_session, body):
    as_user(world["admin"])
    res = client.post(f"/devices/uuid/{world['d'].device_uuid}/sensor-readings/{world['bad'].id}/corrections", json=body)
    assert res.status_code == 422
    assert db_session.query(SensorReadingCorrection).count() == 0


def test_audit(client, as_user, world, db_session):
    d, bad = world["d"], world["bad"]
    as_user(world["admin"])
    correct(client, d, bad.id, {"external_temperature": 30}, "fault")
    correct(client, d, bad.id, revert=["external_temperature"], reason="undo")
    logs = db_session.query(AuditLog).order_by(AuditLog.id).all()
    assert [log.action for log in logs] == [AuditAction.SENSOR_READING_CORRECTED] * 2
    assert logs[0].detail == {"device_uuid": d.device_uuid, "reason": "fault",
                              "changes": {"external_temperature": [99.0, 30.0]}}
    assert logs[1].detail["reverted"] == ["external_temperature"]
    assert (logs[0].actor_user_id, logs[0].target_type, logs[0].target_id) == (
        world["admin"].id, "sensor_reading", str(bad.id))
    row = db_session.query(SensorReadingCorrection).first()
    assert (row.corrected_by_user_id, row.corrected_by_email) == (world["admin"].id, world["admin"].email)


def test_non_finite_value_rejected(client, as_user, world, db_session):
    # Starlette's JSON parser accepts NaN/Infinity literals; they must not land.
    # (Today the 422 body echoes the NaN input and fails to serialise -> 500;
    # either way nothing is stored.)
    as_user(world["admin"])
    url = f"/devices/uuid/{world['d'].device_uuid}/sensor-readings/{world['bad'].id}/corrections"
    for lit in ("NaN", "Infinity"):
        res = client.post(url, content='{"reason": "r", "changes": {"external_temperature": %s}}' % lit,
                          headers={"content-type": "application/json"})
        assert res.status_code != 200, lit
    assert db_session.query(SensorReadingCorrection).count() == 0
    db_session.refresh(world["bad"])
    assert world["bad"].external_temperature == 99.0


def test_exclude_response_carries_original_values(client, as_user, world):
    d, bad = world["d"], world["bad"]
    as_user(world["admin"])
    correct(client, d, bad.id, {"external_temperature": 30})
    res = client.patch(f"/devices/uuid/{d.device_uuid}/sensor-readings/{bad.id}/exclude", json={"reason": "x"})
    assert res.json()["original_values"] == {"external_temperature": 99.0}


def test_history_names_deleted_corrector_by_email(client, as_user, world, db_session):
    d, bad = world["d"], world["bad"]
    as_user(world["admin"])
    correct(client, d, bad.id, {"external_temperature": 30})
    db_session.query(SensorReadingCorrection).update({"corrected_by_user_id": None})  # user gone (SET NULL)
    db_session.commit()
    assert history(client, d, bad.id).json()[0]["corrected_by_name"] == world["admin"].email
