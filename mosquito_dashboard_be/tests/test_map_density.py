"""GET /dashboard/density — per-trap counts for the map density layer:
analysis filters (test + admin-excluded), scope/guest, measured 0 vs no data,
window boundaries."""
from datetime import datetime, timedelta

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.authentication.enums import UserRole
from app.authentication.schema import UserResponse
from app.core.database import get_db
from app.device.models import DataImport, MosquitoEvent, SensorDeviceReading
from utils.protected_route import get_current_user_or_guest, guest_user


@pytest.fixture
def app(db_session):
    from app.dashboard.routes import router

    application = FastAPI()
    application.include_router(router, prefix="/dashboard")
    application.dependency_overrides[get_db] = lambda: db_session
    return application


@pytest.fixture
def get(app):
    client = TestClient(app)

    def _get(user=None, **params):
        principal = UserResponse.model_validate(user) if user else guest_user()
        app.dependency_overrides[get_current_user_or_guest] = lambda: principal
        r = client.get("/dashboard/density", params=params)
        assert r.status_code == 200, r.text
        return {d["device_id"]: (d["count"], d["events"]) for d in r.json()["devices"]}
    return _get


def _event(db, device, ts, count, **kw):
    db.add(MosquitoEvent(device_id=device.id, timestamp=ts, count=count, **kw))
    db.commit()


def _reading(db, device, ts, **kw):
    db.add(SensorDeviceReading(device_id=device.id, timestamp=ts, **kw))
    db.commit()


def test_counts_filters_zero_and_no_data(db_session, make_cluster, make_device, make_user, get):
    c = make_cluster()
    busy, quiet, silent, filtered = (make_device(c) for _ in range(4))
    now = datetime.utcnow()
    _event(db_session, busy, now - timedelta(days=1), 5)
    _event(db_session, busy, now - timedelta(days=2), 3)
    _event(db_session, busy, now - timedelta(days=1), 100, is_test=True)
    _event(db_session, busy, now - timedelta(days=1), 50, excluded_at=now)
    batch = DataImport(kind="mosquito-events", rows_total=1, rows_imported=1, rows_skipped=0,
                       imported_by_user_id=make_user(cluster_id=c.id).id)
    db_session.add(batch)
    db_session.commit()
    _event(db_session, busy, now - timedelta(days=3), 4, import_batch_id=batch.id)  # CSV-imported rows count
    _reading(db_session, quiet, now - timedelta(hours=3))            # reported, caught nothing
    _reading(db_session, filtered, now - timedelta(hours=3), is_test=True)
    _event(db_session, filtered, now - timedelta(hours=3), 9, excluded_at=now)

    out = get(make_user(cluster_id=c.id), days=7)
    assert out[busy.id] == (12, 3)
    assert out[quiet.id] == (0, 0)          # measured 0
    assert silent.id not in out             # sent nothing: absent, not 0
    assert filtered.id not in out           # only test/excluded rows = no data


def test_window_boundaries(db_session, make_cluster, make_device, make_user, get, monkeypatch):
    import app.dashboard.routes as routes
    now = datetime(2026, 6, 15, 12, 0, 0)

    class Frozen(datetime):
        @classmethod
        def utcnow(cls):
            return now

    monkeypatch.setattr(routes, "datetime", Frozen)
    c = make_cluster()
    d = make_device(c)
    _event(db_session, d, now - timedelta(days=7), 2)                  # exactly at the start: in
    _event(db_session, d, now - timedelta(days=7, seconds=1), 4)       # 1 s before the start: out
    _event(db_session, d, now, 16)                                     # exactly now: out (half-open)
    edge_only = make_device(c)
    _event(db_session, edge_only, now, 1)                              # its only row is at the end edge
    reading_edge_only = make_device(c)
    _reading(db_session, reading_edge_only, now)                       # same, a reading
    reading_at_start = make_device(c)
    _reading(db_session, reading_at_start, now - timedelta(days=7))    # only a reading, exactly at the start: in
    user = make_user(cluster_id=c.id)
    week = get(user, days=7)
    assert week[d.id] == (2, 1)
    assert week[reading_at_start.id] == (0, 0)
    out = get(user, days=30)
    assert out[d.id] == (6, 2)
    assert edge_only.id not in out
    assert reading_edge_only.id not in out


def test_detector_down_is_no_data(db_session, make_cluster, make_device, make_user, get):
    c = make_cluster()
    down, old_fw, up = make_device(c), make_device(c), make_device(c)
    ts = datetime.utcnow() - timedelta(hours=2)
    _reading(db_session, down, ts, esp1_link_alive=False)   # heartbeat, detector unplugged
    _reading(db_session, old_fw, ts)                        # link never reported (NULL)
    _reading(db_session, up, ts, esp1_link_alive=True)
    out = get(make_user(cluster_id=c.id), days=7)
    assert down.id not in out                               # no data, not a measured 0
    assert out[old_fw.id] == (0, 0)
    assert out[up.id] == (0, 0)


def test_scope_and_guest(db_session, make_cluster, make_device, make_user, get):
    own, other, public = make_cluster(), make_cluster(), make_cluster(public=True)
    d_own, d_other, d_public = make_device(own), make_device(other), make_device(public)
    ts = datetime.utcnow() - timedelta(days=1)
    for d in (d_own, d_other, d_public):
        _event(db_session, d, ts, 1)

    assert set(get(make_user(cluster_id=own.id))) == {d_own.id, d_public.id}
    assert set(get(None)) == {d_public.id}
    assert set(get(make_user(role=UserRole.SUPER_ADMIN))) == {d_own.id, d_other.id, d_public.id}


def test_days_validated(app):
    app.dependency_overrides[get_current_user_or_guest] = guest_user
    client = TestClient(app)
    assert client.get("/dashboard/density", params={"days": 0}).status_code == 422
    assert client.get("/dashboard/density", params={"days": 400}).status_code == 422
