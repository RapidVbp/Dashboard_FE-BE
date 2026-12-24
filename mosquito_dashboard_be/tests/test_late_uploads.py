"""Late uploads (app/device/late_upload.py): rows stored offline and sent later
are flagged, never rejected. late = received_at - timestamp > 1 h; over_30_days
= > 30 days (also late). received_at NULL = unknown (null flags); negative
delay (device clock ahead) is not late. Shown on the listing APIs and in the
public export, and an export with these columns re-imports."""
import csv
import io
from datetime import datetime, timedelta

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import app.api_access.auth as api_auth
import app.device.imports as imports
from app.api_access.models import ApiKey
from app.authentication.enums import UserRole
from app.authentication.schema import UserResponse
from app.core.database import get_db
from app.device.late_upload import upload_status
from app.device.models import MosquitoEvent, MosquitoIndividualReading, SensorDeviceReading
from utils.protected_route import get_current_user, get_current_user_or_guest

T = datetime(2026, 3, 1, 12, 0, 0)
H, D, S = timedelta(hours=1), timedelta(days=30), timedelta(seconds=1)
# delay → (late, over_30_days, export "upload" label)
CASES = {
    "exactly_1h": (H, False, False, "on time"),
    "1h_1s": (H + S, True, False, "late"),
    "exactly_30d": (D, True, False, "late"),
    "30d_1s": (D + S, True, True, "over 30 days"),
    "unknown": (None, None, None, ""),
    "clock_ahead": (-2 * H, False, False, "on time"),
}


@pytest.mark.parametrize("delay,late,over,label", CASES.values(), ids=CASES.keys())
def test_upload_status(delay, late, over, label):
    status = upload_status(T, None if delay is None else T + delay)
    assert (status or "") == label


@pytest.fixture
def app(db_session, monkeypatch, TestingSessionLocal):
    import app.api_access.public_routes as public_routes
    from app.device.routes import router as device_router
    from app.mosquito.routes import router as mosquito_router

    monkeypatch.setattr(public_routes, "SessionLocal", TestingSessionLocal)
    api_auth._windows.clear()
    application = FastAPI()
    application.include_router(device_router, prefix="/devices")
    application.include_router(mosquito_router, prefix="/mosquito")
    application.include_router(imports.router, prefix="/imports")
    application.include_router(public_routes.router, prefix="/api/v1")
    application.dependency_overrides[get_db] = lambda: db_session
    yield application
    api_auth._windows.clear()


@pytest.fixture
def world(app, db_session, make_cluster, make_device, make_user):
    device = make_device(make_cluster())
    # One reading + one event per case, timestamps 1 min apart, id order = CASES order.
    for i, (delay, *_rest) in enumerate(CASES.values()):
        ts = T + timedelta(minutes=i)
        received = None if delay is None else ts + delay
        db_session.add(SensorDeviceReading(device_id=device.id, timestamp=ts, received_at=received,
                                           external_temperature=20.0))
        e = MosquitoEvent(device_id=device.id, timestamp=ts, count=1, received_at=received)
        db_session.add(e)
        db_session.flush()
        db_session.add(MosquitoIndividualReading(batch_id=e.id, # detection time differs from capture time on purpose: lateness uses the event timestamp
                                                 detection_timestamp=ts - timedelta(hours=2), genus="aedes",
                                                 sex="female", age_group=""))
    db_session.commit()
    user = UserResponse.model_validate(make_user(role=UserRole.SUPER_ADMIN))
    app.dependency_overrides[get_current_user] = lambda: user
    app.dependency_overrides[get_current_user_or_guest] = lambda: user
    return {"device": device, "user": user, "client": TestClient(app, raise_server_exceptions=False)}


def _by_timestamp(items):
    return [(i["late"], i["over_30_days"]) for i in sorted(items, key=lambda i: i["timestamp"])]


EXPECTED_FLAGS = [(late, over) for _d, late, over, _l in CASES.values()]


@pytest.mark.parametrize("path", [
    "/devices/sensor-readings",
    "/devices/uuid/{uuid}/sensor-readings",
    "/devices/uuid/{uuid}/mosquito-events",
    "/mosquito",
])
def test_listing_apis_carry_flags_and_received_at(world, path):
    device = world["device"]
    res = world["client"].get(path.format(uuid=device.device_uuid), params={"page_size": 100})
    assert res.status_code == 200, res.text
    items = res.json()["items"]
    assert len(items) == len(CASES)
    assert all("received_at" in i for i in items)
    assert _by_timestamp(items) == EXPECTED_FLAGS
    unknown = sorted(items, key=lambda i: i["timestamp"])[list(CASES).index("unknown")]
    assert unknown["received_at"] is None


def _export(world, db_session, dataset):
    raw, prefix, key_hash = ApiKey.generate()
    db_session.add(ApiKey(name="k", key_prefix=prefix, key_hash=key_hash, user_id=world["user"].id))
    db_session.commit()
    res = world["client"].get(f"/api/v1/export?dataset={dataset}&format=csv", headers={"X-API-Key": raw})
    assert res.status_code == 200, res.text
    return res.text


@pytest.mark.parametrize("dataset,model", [("sensor-readings", SensorDeviceReading),
                                           ("mosquito-events", MosquitoEvent)])
def test_export_columns_and_reimport(world, db_session, dataset, model):
    text = _export(world, db_session, dataset)
    rows = list(csv.DictReader(io.StringIO(text)))
    assert [r["upload"] for r in rows] == [label for *_x, label in CASES.values()]
    assert rows[0]["received_at"] == (T + H).isoformat() + "Z"
    assert rows[list(CASES).index("unknown")]["received_at"] == ""

    # The export (new columns filled in) re-imports; received_at is not imported.
    if model is MosquitoEvent:
        db_session.query(MosquitoIndividualReading).delete()
    db_session.query(model).delete()
    db_session.commit()
    res = world["client"].post(f"/imports/{dataset}", content=text.encode(), headers={"Content-Type": "text/csv"})
    assert res.status_code == 200, res.text
    assert res.json()["rows_skipped"] == 0 and res.json()["error_count"] == 0
    assert db_session.query(model).count() == len(CASES)
    assert db_session.query(model).filter(model.received_at.isnot(None)).count() == 0
