"""GET /dashboard/sites — community comparison: filters, scope/guest, the
"Community not set" group, measured 0 vs no data, trap-days rule, per-trap-day
maths, genus normalisation, default selection and frozen-clock window edges."""
from datetime import datetime, timedelta

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.authentication.enums import UserRole
from app.authentication.schema import UserResponse
from app.core.database import get_db
from app.device.models import MosquitoEvent, MosquitoIndividualReading, SensorDeviceReading
from utils.protected_route import get_current_user_or_guest, guest_user

NOW = datetime(2026, 6, 15, 12, 0, 0)


@pytest.fixture(autouse=True)
def frozen(monkeypatch):
    import app.dashboard.sites as sites

    class Frozen(datetime):
        @classmethod
        def utcnow(cls):
            return NOW

    monkeypatch.setattr(sites, "datetime", Frozen)


@pytest.fixture
def mk(make_device):
    # created_at defaults to the real clock, which is after the frozen NOW.
    def _mk(cluster=None, **kw):
        kw.setdefault("created_at", NOW - timedelta(days=60))
        return make_device(cluster, **kw)
    return _mk


@pytest.fixture
def app(db_session):
    from app.dashboard.sites import router

    application = FastAPI()
    application.include_router(router, prefix="/dashboard")
    application.dependency_overrides[get_db] = lambda: db_session
    return application


@pytest.fixture
def get(app):
    client = TestClient(app)

    def _get(user=None, status=200, **params):
        principal = UserResponse.model_validate(user) if user else guest_user()
        app.dependency_overrides[get_current_user_or_guest] = lambda: principal
        r = client.get("/dashboard/sites", params=params)
        assert r.status_code == status, r.text
        return r.json()
    return _get


def sites(body):
    return {s["label"]: s for s in body["sites"]}


def _event(db, device, ts, count, genus=None, sex=None, **kw):
    e = MosquitoEvent(device_id=device.id, timestamp=ts, count=count, **kw)
    db.add(e)
    db.flush()
    if genus is not None or sex is not None:
        db.add(MosquitoIndividualReading(batch_id=e.id, detection_timestamp=ts, genus=genus,
                                         sex=sex or "", age_group=""))
    db.commit()


def _reading(db, device, ts, **kw):
    db.add(SensorDeviceReading(device_id=device.id, timestamp=ts, **kw))
    db.commit()


def test_counts_trap_days_and_filters(db_session, make_cluster, mk, make_user, get):
    c = make_cluster()
    a1, a2, a3 = (mk(c, community="Ashaiman") for _ in range(3))
    day = NOW - timedelta(days=1)
    _event(db_session, a1, day, 6, genus="Aedes ", sex="Female")
    _event(db_session, a1, day - timedelta(days=1), 4, genus="aedes", sex="male")
    _event(db_session, a1, day, 100, genus="culex", is_test=True)
    _event(db_session, a1, day, 50, genus="culex", excluded_at=NOW)
    _event(db_session, a1, day, 2)                                     # no classification row
    _reading(db_session, a2, day, external_temperature=30.0, internal_temperature=99.0, internal_humidity=70.0)
    _reading(db_session, a2, day, internal_temperature=28.0, esp1_link_alive=True)
    _reading(db_session, a3, day, external_temperature=10.0, esp1_link_alive=False)  # detector down
    _reading(db_session, a3, day, external_temperature=50.0, is_test=True)

    s = sites(get(make_user(cluster_id=c.id), days=7))["Ashaiman"]
    assert s["traps"] == 3
    assert s["traps_reporting"] == 2                  # a3 only had a detector-down heartbeat
    assert s["trap_days"] == 3                        # a1 × 2 days + a2 × 1 day
    assert s["mosquitoes"] == 12
    assert s["per_trap_day"] == 4.0
    assert s["days_with_data"] == 2
    assert {g["name"]: g["count"] for g in s["genus"]} == {"Aedes": 10, "Not identified": 2}
    assert {g["name"]: g["count"] for g in s["sex"]} == {"Female": 6, "Male": 4, "Not identified": 2}
    assert s["genus"][0]["pct"] == 83.3
    # Environment uses every included reading (detector link irrelevant), external first.
    assert s["mean_temperature"] == round((30 + 28 + 10) / 3, 2)
    assert s["mean_humidity"] == 70.0


def test_measured_zero_vs_no_data_and_not_set(db_session, make_cluster, mk, make_user, get):
    c = make_cluster()
    quiet = mk(c, community="Quiet")
    mk(c, community="Silent")
    down = mk(c, community="Down")
    blank = mk(c, community="  ")
    unset = mk(c)
    _reading(db_session, quiet, NOW - timedelta(hours=1))
    _reading(db_session, down, NOW - timedelta(hours=1), esp1_link_alive=False, internal_temperature=25.0)
    _event(db_session, unset, NOW - timedelta(hours=1), 3)
    _event(db_session, blank, NOW - timedelta(hours=1), 1)

    out = sites(get(make_user(cluster_id=c.id), days=7))
    assert out["Quiet"]["mosquitoes"] == 0 and out["Quiet"]["per_trap_day"] == 0.0
    assert out["Quiet"]["genus"] == [] and out["Quiet"]["mean_temperature"] is None
    for name in ("Silent", "Down"):
        assert out[name]["traps_reporting"] == 0
        assert out[name]["mosquitoes"] is None and out[name]["per_trap_day"] is None
        assert out[name]["genus"] is None and out[name]["trap_days"] == 0
    assert out["Down"]["mean_temperature"] == 25.0    # the reading is real, the trap wasn't measuring
    ns = out["Community not set"]
    assert ns["community"] is None and ns["traps"] == 2 and ns["mosquitoes"] == 4
    # Select only the not-set group with an empty value.
    assert list(sites(get(make_user(cluster_id=c.id), community=[""]))) == ["Community not set"]


def test_scope_and_guest(db_session, make_cluster, mk, make_user, get):
    own, other, public = make_cluster(), make_cluster(), make_cluster(public=True)
    mk(own, community="Own")
    mk(other, community="Other")
    mk(public, community="Public")
    labels = lambda body: {o["label"] for o in body["communities"]}  # noqa: E731
    assert labels(get(make_user(cluster_id=own.id))) == {"Own", "Public"}
    assert labels(get(None)) == {"Public"}
    assert labels(get(make_user(role=UserRole.SUPER_ADMIN))) == {"Own", "Other", "Public"}
    # Asking for an out-of-scope site returns nothing for it.
    assert get(None, community=["Other"])["sites"] == []


def test_default_selection_and_limit(db_session, make_cluster, mk, make_user, get):
    c = make_cluster()
    user = make_user(cluster_id=c.id)
    for i in range(6):
        for _ in range(i + 1):
            mk(c, community=f"S{i}")
    assert len(get(user)["sites"]) == 6               # six or fewer: all
    for _ in range(9):
        mk(c)                                # biggest group, but not a site
    body = get(user)
    assert [s["label"] for s in body["sites"]] == ["S5", "S4", "S3", "S2", "S1"]
    assert body["communities"][-1]["label"] == "Community not set"
    get(user, status=422, community=[f"S{i}" for i in range(6)] + ["x", "y", "z"])


def test_window_edges(db_session, make_cluster, mk, make_user, get):
    c = make_cluster()
    d = mk(c, community="Edge")
    first = datetime(2026, 6, 9)                      # days=7 → 9–15 June
    _event(db_session, d, first, 2)                   # midnight of the first day: in
    _event(db_session, d, first - timedelta(seconds=1), 4)  # out
    _event(db_session, d, NOW, 16)                    # exactly now: out (half-open)
    user = make_user(cluster_id=c.id)
    body = get(user, days=7)
    assert body["days_in_period"] == 7 and body["period_complete"] is False
    s = sites(body)["Edge"]
    assert (s["mosquitoes"], s["trap_days"]) == (2, 1)
    body = get(user, start="2026-06-08", end="2026-06-08")
    assert body["period_complete"] is True and body["days_in_period"] == 1
    assert sites(body)["Edge"]["mosquitoes"] == 4
    get(user, status=422, start="2026-06-10", end="2026-06-09")
    get(user, status=422, start="2026-06-10", end="2026-06-16")
    get(user, status=422, start="2026-06-10")
    get(user, status=422, days=0)


def test_only_filtered_events_is_no_data(db_session, make_cluster, mk, make_user, get):
    c = make_cluster()
    d = mk(c, community="Filtered")
    _event(db_session, d, NOW - timedelta(hours=2), 5, is_test=True)
    _event(db_session, d, NOW - timedelta(hours=2), 7, excluded_at=NOW)
    s = sites(get(make_user(cluster_id=c.id), days=7))["Filtered"]
    assert s["traps_reporting"] == 0 and s["mosquitoes"] is None and s["per_trap_day"] is None


def test_per_trap_day_divides_by_trap_days_unrounded(db_session, make_cluster, mk, make_user, get):
    c = make_cluster()
    a, _ = mk(c, community="Rate"), mk(c, community="Rate")
    _event(db_session, a, NOW - timedelta(days=1), 6)
    _event(db_session, a, NOW - timedelta(days=2), 3)
    _reading(db_session, a, NOW - timedelta(days=3))
    s = sites(get(make_user(cluster_id=c.id), days=7))["Rate"]
    assert (s["traps"], s["traps_reporting"], s["trap_days"]) == (2, 1, 3)
    assert s["per_trap_day"] == 3.0                        # 9 / 3 trap-days, not 9 / 2 traps


def test_tiny_rate_is_not_zero(db_session, make_cluster, mk, make_user, get):
    c = make_cluster()
    d = mk(c, community="Tiny")
    for i in range(300):
        _reading(db_session, d, NOW - timedelta(days=i, hours=1))
    _event(db_session, d, NOW - timedelta(hours=1), 1)
    s = sites(get(make_user(cluster_id=c.id), days=366))["Tiny"]
    assert s["trap_days"] == 300 and s["per_trap_day"] == 0.003333


def test_reading_edges_for_measuring_and_env(db_session, make_cluster, mk, make_user, get):
    c = make_cluster()
    first = datetime(2026, 6, 9)                           # days=7 → 9–15 June
    at_start, before, at_now = mk(c, community="AtStart"), mk(c, community="Before"), mk(c, community="AtNow")
    _reading(db_session, at_start, first, external_temperature=20.0)
    _reading(db_session, before, first - timedelta(seconds=1), external_temperature=99.0)
    _reading(db_session, at_now, NOW, external_temperature=77.0)
    out = sites(get(make_user(cluster_id=c.id), days=7))
    assert out["AtStart"]["traps_reporting"] == 1 and out["AtStart"]["mean_temperature"] == 20.0
    assert out["AtStart"]["mosquitoes"] == 0
    for name in ("Before", "AtNow"):
        assert out[name]["traps_reporting"] == 0 and out[name]["mean_temperature"] is None


def test_trap_created_after_period_counts_if_it_has_data(db_session, make_cluster, mk, make_user, get):
    c = make_cluster()
    late = mk(c, community="Late", created_at=datetime(2026, 6, 12))
    mk(c, community="Late", created_at=datetime(2026, 6, 12))   # no data in the period: not a trap in it
    mk(c, community="Never", created_at=datetime(2026, 6, 12))
    _event(db_session, late, datetime(2026, 6, 5, 8), 4)        # e.g. CSV-imported history
    body = get(make_user(cluster_id=c.id), start="2026-06-01", end="2026-06-10")
    assert "Never" not in {o["label"] for o in body["communities"]}
    s = sites(body)["Late"]
    assert (s["traps"], s["traps_reporting"], s["mosquitoes"]) == (1, 1, 4)


def test_community_grouping_and_params(db_session, make_cluster, mk, make_user, get):
    c, other = make_cluster(), make_cluster()
    for name in ("Tema", "Tema", "tema", " TEMA "):
        mk(c, community=name)
    mk(c, community="New  Town")
    mk(c, community="new town")
    mk(other, community="Tema")                                  # out of scope: never counted
    user = make_user(cluster_id=c.id)
    body = get(user)
    assert {o["label"]: o["traps"] for o in body["communities"]} == {"Tema": 4, "New Town": 2}
    picked = get(user, community=["tema", "TEMA"])
    assert [(s["label"], s["community"], s["traps"]) for s in picked["sites"]] == [("Tema", "Tema", 4)]
    for i in range(7):
        mk(c, community=f"X{i}")
    # 8 distinct sites, one asked for twice in different spellings: allowed.
    get(user, community=["Tema", "tema"] + [f"X{i}" for i in range(7)])


def test_range_limit(make_user, get):
    get(make_user(), status=422, start="2025-06-14", end="2026-06-15")   # 367 days
    assert get(make_user(), start="2025-06-15", end="2026-06-15")["days_in_period"] == 366
