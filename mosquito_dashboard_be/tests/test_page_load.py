"""POST /metrics/page-load (members only, route allowlist with [id], 401/403,
rate limit) and the "Page load time" measure (median, p90, no_data, period
edges, per-page rows for admins only)."""
from datetime import datetime, timedelta
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api_access import auth as api_auth
from app.authentication.schema import UserResponse
from app.core.database import get_db
from app.monitoring.page_load import RATE_LIMIT_PER_MIN, ROUTES, PageLoad, router
from app.monitoring.system_performance import _load_time, build_measures
from utils.protected_route import get_current_user, guest_user

PAGES = Path(__file__).resolve().parents[2] / "mosquito_dashboard_fe" / "app" / "(dashboard)"


@pytest.fixture
def app(db_session):
    application = FastAPI()
    application.include_router(router, prefix="/metrics")
    application.dependency_overrides[get_db] = lambda: db_session
    return application


@pytest.fixture
def client(app):
    return TestClient(app, raise_server_exceptions=False)


@pytest.fixture
def as_user(app):
    def _as(user):
        response_user = UserResponse.model_validate(user)
        app.dependency_overrides[get_current_user] = lambda: response_user
    return _as


@pytest.fixture(autouse=True)
def _reset_rate_limit():
    api_auth._windows.clear()
    yield
    api_auth._windows.clear()


def _post(client, path="/map", load_ms=1200, **kw):
    return client.post("/metrics/page-load", json={"path": path, "load_ms": load_ms}, **kw)


@pytest.mark.skipif(not PAGES.is_dir(), reason="frontend not checked out next to the backend")
def test_every_dashboard_page_is_in_the_allowlist():
    found = {"/" + str(p.parent.relative_to(PAGES)).replace("\\", "/") for p in PAGES.rglob("page.tsx")}
    assert {"/" if f == "/." else f for f in found} == set(ROUTES)


def test_member_records_route_templates(client, as_user, db_session, make_user):
    as_user(make_user())
    sent = {
        "/": "/", "/map": "/map", "/map/": "/map", "/devices/42": "/devices/[id]",
        "/devices/abc123": "/devices/[id]", "/devices/3f2b8c1e-1a2b-4c3d-8e9f-0123456789ab/edit": "/devices/[id]/edit",
        "/devices/add": "/devices/add", "/map/sensor/x": "/map/sensor/[id]",
    }
    for path in sent:
        assert _post(client, path).status_code == 204, path
    rows = db_session.query(PageLoad).order_by(PageLoad.id).all()
    assert [r.path for r in rows] == list(sent.values())
    assert all(r.load_ms == 1200 and r.recorded_at is not None for r in rows)


def test_guest_and_bad_token_rejected(client, db_session):
    assert _post(client).status_code == 401  # no token (a guest)
    assert _post(client, headers={"Authorization": "Bearer nope"}).status_code == 401
    assert db_session.query(PageLoad).count() == 0


def test_guest_principal_forbidden(client, app):
    app.dependency_overrides[get_current_user] = guest_user
    assert _post(client).status_code == 403


@pytest.mark.parametrize("body", [
    {"path": "/map?x=1", "load_ms": 100},           # query string
    {"path": "/devices/42?x=1", "load_ms": 100},    # query string in a dynamic position
    {"path": "/map#top", "load_ms": 100},
    {"path": "map", "load_ms": 100},
    {"path": "/login", "load_ms": 100},             # not a dashboard page
    {"path": "/42abc", "load_ms": 100},             # id-like text in a static position
    {"path": "/devices/42/42abc", "load_ms": 100},
    {"path": "/devices//edit", "load_ms": 100},     # empty id
    {"path": "/map/" + "a" * 200, "load_ms": 100},  # too long
    {"path": "/map", "load_ms": 0},
    {"path": "/map", "load_ms": 600_001},
    {"path": "/map"},
])
def test_rejects_bad_input(client, as_user, make_user, db_session, body):
    as_user(make_user())
    assert client.post("/metrics/page-load", json=body).status_code == 422
    assert db_session.query(PageLoad).count() == 0


def test_edges_accepted(client, as_user, make_user):
    as_user(make_user())
    assert _post(client, load_ms=1).status_code == 204
    assert _post(client, load_ms=600_000).status_code == 204


def test_rate_limit_per_user(client, as_user, make_user):
    assert RATE_LIMIT_PER_MIN == 10  # the agreed limit
    a, b = make_user(), make_user()
    as_user(a)
    for _ in range(RATE_LIMIT_PER_MIN):
        assert _post(client).status_code == 204
    r = _post(client)
    assert r.status_code == 429 and r.headers["Retry-After"]
    as_user(b)  # own bucket
    assert _post(client).status_code == 204


S = datetime(2026, 1, 1)
E = S + timedelta(days=1)


def _add(db, path, ms, at=S + timedelta(hours=1)):
    db.add(PageLoad(path=path, load_ms=ms, recorded_at=at))
    db.commit()


def test_measure_no_data(db_session):
    m = _load_time(db_session, S, E, "Last 1 days", per_path=True)
    assert (m.status, m.value, m.rows) == ("no_data", None, [])
    assert "No page loads were recorded" in m.how and "started opening the page" in m.how


def test_measure_median_p90_rows_and_period_edges(db_session):
    t = S + timedelta(hours=1)
    # Inserted newest path-name first and interleaved in time, so time order ≠ path order.
    for i, ms in enumerate([1234, 1001, 9999, 1500, 1100, 1300, 1200, 1400, 1250]):  # /map: 9 loads
        _add(db_session, "/map", ms, at=t + timedelta(minutes=2 * i))
    for i, ms in enumerate([1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10_000]):  # /devices: 10
        _add(db_session, "/devices", ms, at=t + timedelta(minutes=2 * i + 1))
    _add(db_session, "/", 501, at=S)    # exactly at start: in
    _add(db_session, "/", 1502, at=E)   # exactly at end: in
    _add(db_session, "/", 99_000, at=S - timedelta(microseconds=1))  # just outside
    _add(db_session, "/", 99_000, at=E + timedelta(microseconds=1))  # just outside
    m = _load_time(db_session, S, E, "Last 1 days", per_path=True)
    assert m.status == "measured" and m.unit == "s"
    # 21 loads → the 11th smallest: 501, 1000, 1001, 1100, 1200, 1234, 1250, 1300, 1400, 1500, 1502 → 1.502 s
    assert m.value == 1.5
    assert [(r.label, r.value, r.detail) for r in m.rows] == [
        ("/", 1.0, "2 load(s)"),                                       # (501 + 1502) / 2 = 1001.5 ms
        ("/devices", 5.5, "10 load(s), slowest 10% over 9.1 s"),
        ("/map", 1.25, "9 load(s)"),                                   # median 1250, mean would be ~2.2
    ]
    assert _load_time(db_session, S, E, "x", per_path=False).rows == []


def test_build_measures_rows_only_for_admins(db_session):
    _add(db_session, "/map", 1234)
    for admin in (False, True):
        m = {x.key: x for x in build_measures(db_session, None, admin, S, E, 1, [], [], {})}["load_time"]
        assert m.value == 1.23
        assert [r.label for r in m.rows] == (["/map"] if admin else [])
