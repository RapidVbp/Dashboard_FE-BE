"""GET /reports/surveillance — section math from seeded rows, previous-period
comparison (incl. zero previous), test-mode excluded, scope, guest rejection,
alert de-duplication, empty period."""
import re
from datetime import date, datetime, timedelta

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from tests.helpers import cover
from app.authentication.enums import UserRole
from app.authentication.schema import UserResponse
from app.core.database import get_db
from app.device.models import MosquitoEvent, MosquitoIndividualReading, SensorDeviceReading
from app.notification.enums import NotificationType
from app.reports.routes import period_bounds, previous_bounds
from app.trap_counts.models import ManualTrapCount
from utils.protected_route import get_current_user, get_current_user_or_guest, guest_user

END = date(2026, 3, 11)                 # weekly period = [Mar 5, Mar 12)
IN = datetime(2026, 3, 8, 10)           # inside the period
PREV = datetime(2026, 3, 1, 10)         # inside the previous week
BEFORE = datetime(2026, 1, 1)           # devices registered before every test period


@pytest.fixture
def app(db_session):
    from app.reports.routes import router

    application = FastAPI()
    application.include_router(router, prefix="/reports")
    application.dependency_overrides[get_db] = lambda: db_session
    return application


@pytest.fixture
def client(app):
    return TestClient(app, raise_server_exceptions=False)


@pytest.fixture
def as_user(app):
    def _as(user):
        r = UserResponse.model_validate(user)
        app.dependency_overrides[get_current_user] = lambda: r
        app.dependency_overrides[get_current_user_or_guest] = lambda: r
    return _as


@pytest.fixture
def world(make_cluster, make_device, make_user):
    c1, c2 = make_cluster(), make_cluster()
    return {
        "c1": c1, "c2": c2,
        "d1": make_device(c1, name="A trap", region="Ashanti", community="Kumasi", created_at=BEFORE),
        "d2": make_device(c1, name="B trap", region="Volta", community="Ho", created_at=BEFORE),
        "other": make_device(c2, name="Other trap", region="Ashanti", created_at=BEFORE),
        "user": make_user(cluster_id=c1.id),
        "super": make_user(role=UserRole.SUPER_ADMIN),
    }


def _event(db, device, ts, *, count=1, is_test=False, genus="aedes", sex="female", species=None):
    e = MosquitoEvent(device_id=device.id, timestamp=ts, count=count, is_test=is_test)
    db.add(e)
    db.flush()
    db.add(MosquitoIndividualReading(batch_id=e.id, detection_timestamp=ts, genus=genus, sex=sex,
                                     species=species, age_group=""))
    db.commit()


def _reading(db, device, ts, *, is_test=False, **fields):
    db.add(SensorDeviceReading(device_id=device.id, timestamp=ts, is_test=is_test, **fields))
    db.commit()


def _get(client, **params):
    params.setdefault("end", END.isoformat())
    r = client.get("/reports/surveillance", params=params)
    assert r.status_code == 200, r.text
    return r.json()


def test_period_bounds():
    assert period_bounds("weekly", END) == (datetime(2026, 3, 5), datetime(2026, 3, 12))
    # A month back from the end day, not the calendar month containing it.
    assert period_bounds("monthly", END) == (datetime(2026, 2, 12), datetime(2026, 3, 12))
    assert period_bounds("monthly", date(2025, 12, 31)) == (datetime(2025, 12, 1), datetime(2026, 1, 1))
    assert period_bounds("monthly", date(2026, 1, 10)) == (datetime(2025, 12, 11), datetime(2026, 1, 11))
    # No 31 Feb: clamped, leap year included.
    assert period_bounds("monthly", date(2026, 3, 30)) == (datetime(2026, 2, 28), datetime(2026, 3, 31))
    assert period_bounds("monthly", date(2028, 3, 30)) == (datetime(2028, 2, 29), datetime(2028, 3, 31))


def test_custom_period_bounds_and_previous_window():
    """A custom range covers both end days, and compares against the same
    number of days immediately before it."""
    start, stop = period_bounds("custom", date(2026, 3, 10), date(2026, 3, 1))
    assert (start, stop) == (datetime(2026, 3, 1), datetime(2026, 3, 11))  # 10 days
    assert previous_bounds("custom", start, stop) == (datetime(2026, 2, 19), datetime(2026, 3, 1))

    # A single day is a valid range.
    one = period_bounds("custom", date(2026, 3, 5), date(2026, 3, 5))
    assert one == (datetime(2026, 3, 5), datetime(2026, 3, 6))

    with pytest.raises(HTTPException):  # start after end
        period_bounds("custom", date(2026, 3, 1), date(2026, 3, 10))
    with pytest.raises(HTTPException):  # start missing
        period_bounds("custom", date(2026, 3, 10))


def test_custom_period_endpoint(client, as_user, world, db_session):
    as_user(world["user"])
    r = client.get("/reports/surveillance",
                   params={"period": "custom", "start": "2026-03-01", "end": "2026-03-10"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["period_start"].startswith("2026-03-01")
    assert body["period_end"].startswith("2026-03-11")      # exclusive
    assert body["previous_start"].startswith("2026-02-19")  # same length, immediately before

    # start is required for a custom period.
    assert client.get("/reports/surveillance", params={"period": "custom", "end": "2026-03-10"}
                      ).status_code == 422


def test_section_math_and_test_mode_excluded(client, as_user, world, db_session):
    d1, d2, other = world["d1"], world["d2"], world["other"]
    _event(db_session, d1, IN, count=2, species="Aedes aegypti")
    _event(db_session, d1, IN + timedelta(days=1), genus="anopheles", sex="male")
    _event(db_session, d2, IN, genus="culex")
    _event(db_session, d1, IN, count=50, is_test=True)              # test mode: ignored
    _event(db_session, other, IN, count=30)                          # other cluster: ignored
    _event(db_session, d1, datetime(2026, 3, 12), count=9)           # exactly at period end: next period
    _event(db_session, d1, PREV)                                     # previous period: 1
    _reading(db_session, d1, IN, external_temperature=20.0, internal_temperature=99.0, external_humidity=60.0)
    _reading(db_session, d1, IN + timedelta(hours=1), internal_temperature=30.0, internal_humidity=80.0)
    _reading(db_session, d1, IN, is_test=True, external_temperature=-40.0)  # test mode: ignored
    _reading(db_session, other, IN, external_temperature=50.0)              # other cluster

    as_user(world["user"])
    body = _get(client)
    s = body["summary"]
    assert (s["detections"], s["detection_events"], s["previous_detections"]) == (4, 3, 1)
    assert (s["no_device_reported"], s["previous_devices_reporting"]) == (False, 1)
    assert (s["change"], s["change_pct"]) == (3, 300.0)
    assert s["top_species"] == "Aedes aegypti"
    assert (s["devices_reporting"], s["devices_total"]) == (2, 2)
    assert s["regions_covered"] == ["Ashanti", "Volta"]
    assert body["period_complete"] is True and body["period_end"] == "2026-03-12T00:00:00"

    det = body["detections"]
    assert {g["name"]: g["count"] for g in det["by_genus"]} == {"Aedes": 2, "Anopheles": 1, "Culex": 1}
    assert {g["name"]: g["count"] for g in det["by_sex"]} == {"female": 3, "male": 1}
    assert {g["name"]: g["count"] for g in det["by_species"]} == {"Aedes aegypti": 2, "Unknown": 2}
    assert {r["region"]: r["count"] for r in det["by_region"]} == {"Ashanti": 3, "Volta": 1}
    assert len(det["daily"]) == 7
    by_day = {p["date"]: (p["count"], p["devices_reporting"]) for p in det["daily"]}
    assert by_day["2026-03-08"] == (3, 2) and by_day["2026-03-09"] == (1, 1)
    assert by_day["2026-03-05"] == (None, 0)  # nobody reported: no value, not 0
    assert det["unclassified"] == 0

    env = body["environment"]
    assert env["readings"] == 2
    t, h = env["temperature"], env["humidity"]
    assert (t["readings"], t["mean"], t["min"], t["max"]) == (2, 25.0, 20.0, 30.0)  # external, else internal
    assert (h["readings"], h["mean"], h["min"], h["max"]) == (2, 70.0, 60.0, 80.0)

    dq = body["data_quality"]
    assert dq["devices_checked"] == 2
    assert [d["name"] for d in dq["no_readings"]] == ["B trap"]


def test_unmeasured_previous_period_has_no_change(client, as_user, world, db_session):
    """No device reported in the previous week, so there is nothing to compare.

    Previously this returned change=+1: previous_detections is 0 because no
    trap reported, not because no mosquitoes were caught, and subtracting it
    manufactures a trend. It is the live case the moment traps come back after
    an outage — the first report would claim a rise against a silent window.
    """
    _event(db_session, world["d1"], IN)
    as_user(world["user"])
    s = _get(client)["summary"]
    assert (s["detections"], s["previous_devices_reporting"]) == (1, 0)
    assert s["change"] is None and s["change_pct"] is None


def test_measured_zero_previous_period_does_give_a_change(client, as_user, world, db_session):
    """A trap that reported and caught nothing IS a measured zero.

    The guard above must key off whether the previous period was measured, not
    off previous_detections being 0 — otherwise a genuine "we looked and found
    none" week stops producing a comparison, which is the opposite error.
    """
    _event(db_session, world["d1"], IN)
    _reading(db_session, world["d1"], PREV)      # reported, detected nothing
    as_user(world["user"])
    s = _get(client)["summary"]
    assert (s["detections"], s["previous_detections"], s["previous_devices_reporting"]) == (1, 0, 1)
    assert s["change"] == 1 and s["change_pct"] is None   # no pct against a 0 base



def test_no_report_this_period_gives_no_change(client, as_user, world, db_session):
    """The mirror case: the previous period was measured but no trap reported
    in this one. Its 0 is "not measured", so no fall may be claimed."""
    _event(db_session, world["d1"], PREV, count=5)
    as_user(world["user"])
    s = _get(client)["summary"]
    assert (s["no_device_reported"], s["previous_detections"]) == (True, 5)
    assert s["change"] is None and s["change_pct"] is None


def test_genus_case_variants_are_one_genus(client, as_user, world, db_session):
    """MQTT stores "aedes", a CSV import "Aedes ": one genus, shown capitalised."""
    _event(db_session, world["d1"], IN, genus="aedes")
    _event(db_session, world["d1"], IN, genus="Aedes ")
    _event(db_session, world["d1"], IN, genus="")
    _event(db_session, world["d1"], IN, genus=None)
    as_user(world["user"])
    det = _get(client)["detections"]
    assert {g["name"]: g["count"] for g in det["by_genus"]} == {"Aedes": 2, "Unknown": 2}


def test_genus_heatmap_merges_case_variants_like_the_breakdown(db_session, world):
    """The home page's breakdown and heatmap sit side by side: both must show
    one "Aedes" row for "aedes" (MQTT) and "Aedes " (CSV)."""
    from app.service.dashboard_service import DashboardService
    now = datetime.utcnow()
    _event(db_session, world["d1"], now - timedelta(hours=2), genus="aedes")
    _event(db_session, world["d1"], now - timedelta(hours=1), genus="Aedes ")
    gb = {k: "day" for k in (
        "totals_group_by", "chart_group_by", "gender_group_by", "region_group_by",
        "sensor_status_group_by", "breakdown_group_by", "correlation_group_by",
        "genus_heatmap_group_by", "hourly_group_by")}
    res = DashboardService(db_session).get_dashboard(**gb)
    assert res.genus_heatmap.genera == ["Aedes"]
    assert [(i.name, i.count) for i in res.breakdown.genus] == [("Aedes", 2)]

def test_monthly_compares_the_month_before(client, as_user, world, db_session):
    _event(db_session, world["d1"], datetime(2026, 2, 12), count=1)          # first instant in
    _event(db_session, world["d1"], datetime(2026, 3, 11, 23), count=2)
    _event(db_session, world["d1"], datetime(2026, 2, 11, 23), count=6)      # previous month
    _event(db_session, world["d1"], datetime(2026, 3, 12), count=100)        # after
    _event(db_session, world["d1"], datetime(2026, 1, 11, 23), count=100)    # before both
    as_user(world["user"])
    body = _get(client, period="monthly")
    assert body["previous_start"] == "2026-01-12T00:00:00" and body["previous_end"] == "2026-02-12T00:00:00"
    s = body["summary"]
    assert (s["detections"], s["previous_detections"], s["change_pct"]) == (3, 6, -50.0)
    assert len(body["detections"]["daily"]) == 28


def test_scope_and_filters(client, as_user, world, db_session):
    _event(db_session, world["d1"], IN)
    _event(db_session, world["other"], IN, count=5)
    as_user(world["user"])
    assert client.get("/reports/surveillance", params={"cluster_id": world["c2"].id}).status_code == 404
    assert _get(client, region="volta")["summary"]["devices_total"] == 1  # case-insensitive exact
    assert _get(client, region="volta")["summary"]["detections"] == 0

    as_user(world["super"])
    assert _get(client)["summary"]["detections"] == 6
    assert _get(client)["scope"] == "All clusters"
    body = _get(client, cluster_id=world["c2"].id, region="Ashanti")
    assert body["summary"]["detections"] == 5
    assert body["scope"].endswith("· Region: Ashanti")


def test_guest_and_anonymous_rejected(client, app):
    assert client.get("/reports/surveillance").status_code == 401
    app.dependency_overrides[get_current_user] = guest_user
    assert client.get("/reports/surveillance").status_code == 403


def test_future_end_rejected(client, as_user, world):
    as_user(world["user"])
    future = (datetime.utcnow() + timedelta(days=2)).date().isoformat()
    assert client.get("/reports/surveillance", params={"end": future}).status_code == 422


def test_alerts_deduplicated_per_group(client, as_user, world, make_notification, make_user):
    u, u2 = world["user"], make_user(cluster_id=world["c1"].id)
    d1 = world["d1"]
    kw = dict(device_id=d1.id, created_at=IN)
    # One emission to two recipients, handled once → 1 alert, handled.
    make_notification(u, notification_type=NotificationType.LOW_BATTERY, alert_group="g1", handled_at=IN, **kw)
    make_notification(u2, notification_type=NotificationType.LOW_BATTERY, alert_group="g1", handled_at=IN, **kw)
    make_notification(u, notification_type=NotificationType.LOW_BATTERY, alert_group="g2", **kw)
    make_notification(u, notification_type=NotificationType.DEVICE_OFFLINE, alert_group=None, **kw)  # legacy
    make_notification(u, notification_type=NotificationType.DAILY_SUMMARY, alert_group="g3", **kw)   # not an alert
    make_notification(u, notification_type=NotificationType.LOW_BATTERY, alert_group="g4",
                      device_id=world["other"].id, created_at=IN)                                      # out of scope
    make_notification(u, notification_type=NotificationType.LOW_BATTERY, alert_group="g5",
                      device_id=d1.id, created_at=PREV)                                                # other period
    as_user(u)
    a = _get(client)["alerts"]
    assert (a["total"], a["handled"], a["ungrouped_rows"]) == (3, 1, 1)
    assert a["by_type"] == [{"type": "LOW_BATTERY", "count": 2, "handled": 1},
                            {"type": "DEVICE_OFFLINE", "count": 1, "handled": 0}]


def test_manual_vs_ai(client, as_user, world, db_session):
    d1 = world["d1"]
    cover(db_session, d1, datetime(2026, 3, 6), datetime(2026, 3, 10))
    _event(db_session, d1, IN, genus="aedes", sex="female")
    _event(db_session, d1, IN, genus="aedes", sex="female")
    db_session.add(ManualTrapCount(device_id=d1.id, period_start=datetime(2026, 3, 6),
                                   period_end=datetime(2026, 3, 10), genus="aedes", sex="female",
                                   count=3, entered_by_user_id=world["user"].id))
    db_session.commit()
    as_user(world["user"])
    m = _get(client)["manual_vs_ai"]
    assert (m["collections"], m["manual_total"], m["ai_total"], m["abs_difference"]) == (1, 3, 2, 1)
    assert m["message"] is None


def test_empty_period(client, as_user, world):
    as_user(world["user"])
    body = _get(client)
    s = body["summary"]
    assert (s["detections"], s["change_pct"], s["devices_reporting"], s["regions_covered"]) == (0, None, 0, [])
    assert s["no_device_reported"] is True
    assert all(p["count"] is None for p in body["detections"]["daily"])
    assert body["detections"]["by_genus"] == [] and body["detections"]["by_species"] == []
    assert body["environment"]["temperature"] == {"readings": 0, "mean": None, "min": None, "max": None}
    assert body["alerts"]["total"] == 0 and body["alerts"]["by_type"] == []
    assert body["manual_vs_ai"]["message"] == "No manual trap counts this period"
    assert len(body["data_quality"]["no_readings"]) == 2


def test_incomplete_period_has_no_comparison(client, as_user, world, db_session):
    today = datetime.utcnow().date()
    _event(db_session, world["d1"], datetime.combine(today, datetime.min.time()))
    _event(db_session, world["d1"], datetime.combine(today, datetime.min.time()) - timedelta(days=10))
    as_user(world["user"])
    body = _get(client, end=today.isoformat())
    assert body["period_complete"] is False
    assert (body["summary"]["change"], body["summary"]["change_pct"]) == (None, None)
    assert body["detections"]["daily"][-1]["date"] == today.isoformat()  # no future days


def test_device_created_after_period_excluded(client, as_user, world, make_device):
    make_device(world["c1"], name="New trap", created_at=datetime(2026, 3, 12))
    as_user(world["user"])
    body = _get(client)
    assert body["summary"]["devices_total"] == 2
    assert "New trap" not in [d["name"] for d in body["data_quality"]["no_readings"]]


def test_device_registered_later_but_reporting_counts(client, as_user, world, db_session, make_device):
    late = make_device(world["c1"], name="Imported trap", created_at=datetime(2026, 3, 12))
    _reading(db_session, late, IN, external_temperature=20.0)  # older data imported after registration
    as_user(world["user"])
    s = _get(client)["summary"]
    assert (s["devices_reporting"], s["devices_total"]) == (1, 3)


def test_test_mode_only_device_is_not_reporting(client, as_user, world, db_session):
    _reading(db_session, world["d1"], IN, is_test=True, external_temperature=20.0)
    _event(db_session, world["d1"], IN, is_test=True)
    as_user(world["user"])
    s = _get(client)["summary"]
    assert (s["devices_reporting"], s["no_device_reported"]) == (0, True)


def test_external_humidity_wins_over_internal(client, as_user, world, db_session):
    _reading(db_session, world["d1"], IN, external_humidity=40.0, internal_humidity=90.0)
    as_user(world["user"])
    h = _get(client)["environment"]["humidity"]
    assert (h["readings"], h["mean"]) == (1, 40.0)


def test_alerts_and_data_quality_use_own_cluster_only(client, as_user, make_cluster, make_device,
                                                     make_user, make_notification):
    own, pub = make_cluster(), make_cluster(public=True)
    d_own = make_device(own, name="Own trap", created_at=BEFORE)
    d_pub = make_device(pub, name="Public trap", created_at=BEFORE)
    user = make_user(cluster_id=own.id)
    for d in (d_own, d_pub):
        make_notification(user, notification_type=NotificationType.LOW_BATTERY,
                          alert_group=f"g{d.id}", device_id=d.id, created_at=IN)
    as_user(user)
    body = _get(client)
    assert body["summary"]["devices_total"] == 2              # public cluster is visible data
    assert body["alerts"]["total"] == 1                       # ...but not its alerts
    assert [d["name"] for d in body["data_quality"]["no_readings"]] == ["Own trap"]
    assert body["management_scope"].startswith("Your own cluster")

    as_user(make_user(role=UserRole.SUPER_ADMIN))
    body = _get(client)
    assert body["alerts"]["total"] == 2 and body["management_scope"] == "All clusters"


def test_region_scope_text_when_no_devices(client, as_user, world):
    as_user(world["user"])
    assert "No devices in region 'Nowhere'" in _get(client, region="Nowhere")["scope"]


# ── PDF output (GET /reports/surveillance.pdf) ───────────────────────────────

from app.dashboard.schema import BreakdownItem  # noqa: E402
from app.reports.pdf import DASH, NO_ROWS, filename, render_report_pdf, report_blocks  # noqa: E402
from app.reports.routes import (  # noqa: E402
    Alerts, DailyPoint, DataQuality, Detections, DeviceIssue, Environment, ManualVsAi, Measure,
    Summary, SurveillanceReport,
)


def _texts(report):
    """Every text cell and line the PDF shows, flattened."""
    out = []
    for block in report_blocks(report):
        if block[0] == "table":
            out += list(block[1]) + [c for row in block[2] for c in row]
        elif block[0] in ("kv", "kpis"):
            out += [c for row in block[1] for c in row]
        elif block[0] == "chart":
            out.append(block[1])
        else:
            out.append(block[1])
    return out


def _pdf(client, **params):
    params.setdefault("end", END.isoformat())
    r = client.get("/reports/surveillance.pdf", params=params)
    assert r.status_code == 200, r.text
    return r


def _blank_report(**over) -> SurveillanceReport:
    """A report with nothing measured — today's normal case."""
    base = dict(
        generated_at=datetime(2026, 12, 1, 9, 30), period="weekly",
        period_start=datetime(2026, 11, 24), period_end=datetime(2026, 12, 1),
        period_complete=True, previous_start=datetime(2026, 11, 17),
        previous_end=datetime(2026, 11, 24), scope="Clusters: Greater Accra",
        management_scope="Your own cluster only (public clusters excluded)",
        summary=Summary(detections=0, detection_events=0, no_device_reported=True,
                        previous_detections=0, previous_devices_reporting=0, devices_reporting=0,
                        devices_total=3, regions_covered=[]),
        detections=Detections(by_genus=[], by_sex=[], by_species=[], by_region=[], daily=[],
                              unclassified=0),
        environment=Environment(readings=0, temperature=Measure(readings=0), humidity=Measure(readings=0)),
        alerts=Alerts(total=0, handled=0, by_type=[], ungrouped_rows=0, note="Delivered alerts: ..."),
        data_quality=DataQuality(offline_threshold_min=60, devices_checked=0, no_readings=[],
                                 long_silences=[]),
        manual_vs_ai=ManualVsAi(collections=0, collections_compared=0, collections_not_reporting=0,
                                manual_total=0, ai_total=0, abs_difference=0, rule="rule",
                                message="No manual trap counts this period"),
    )
    return SurveillanceReport(**{**base, **over})


def test_pdf_never_claims_a_trend_against_an_unmeasured_period():
    """The renderer must not turn an unmeasured previous period into "+N".

    This is the sentence a health official reads. With data this period and a
    silent previous one, the Change row has to say there is nothing to compare,
    and "Previous period detections" has to be an em dash rather than a 0 that
    reads as "we trapped none".
    """
    report = _blank_report(
        summary=Summary(detections=12, detection_events=4, no_device_reported=False,
                        previous_detections=0, previous_devices_reporting=0,
                        devices_reporting=2, devices_total=3, regions_covered=["Volta"]),
    )
    texts = _texts(report)
    change = next(t for t in texts if "compare" in t)
    assert "No device reported in the previous period" in change
    assert not any(t.startswith("+") for t in texts), [t for t in texts if t.startswith("+")]
    rows = {r[0]: r[1] for b in report_blocks(report) if b[0] == "table" for r in b[2]}
    assert rows["Previous period detections"] == DASH
    assert rows["Mosquitoes detected"] == "12"          # real measurement still shown


def test_pdf_data_quality_does_not_all_clear_an_empty_check_set():
    """"Sent no readings: none." from 0 devices checked is a false all-clear."""
    texts = _texts(_blank_report())
    assert any("No device was checked" in t for t in texts)
    assert not any("none." in t for t in texts), [t for t in texts if "none." in t]


def test_pdf_download_headers(client, as_user, world, db_session):
    _event(db_session, world["d1"], IN)
    as_user(world["user"])
    r = _pdf(client)
    assert r.headers["content-type"] == "application/pdf"
    assert r.content.startswith(b"%PDF") and len(r.content) > 2000
    assert r.headers["content-disposition"] == \
        'attachment; filename="surveillance-all-2026-03-05-to-2026-03-11.pdf"'


def test_pdf_filename_sanitises_user_text(client, as_user, make_cluster, make_device, make_user):
    """Region names are user text: nothing that could break a header survives."""
    nasty = 'Vol"ta/../x\nY'
    cluster = make_cluster()
    make_device(cluster, name="T", region=nasty, created_at=BEFORE)
    as_user(make_user(cluster_id=cluster.id))
    r = _pdf(client, region=nasty)
    disposition = r.headers["content-disposition"]
    assert disposition == 'attachment; filename="surveillance-vol-ta-x-y-2026-03-05-to-2026-03-11.pdf"'
    inner = disposition.split('filename="', 1)[1][:-1]       # the quoted name itself
    assert not set('";\n\r/\\') & set(inner)

    # The sanitiser is pure, so pin the nastier shapes on it directly.
    assert filename(_blank_report(region="../../etc/passwd")) == \
        "surveillance-etc-passwd-2026-11-24-to-2026-11-30.pdf"
    assert filename(_blank_report(cluster_id=7)) == \
        "surveillance-cluster-7-2026-11-24-to-2026-11-30.pdf"


def test_pdf_and_json_agree(client, as_user, world, db_session):
    """Strongest guard: the PDF text carries the JSON's figures, not its own."""
    d1 = world["d1"]
    _event(db_session, d1, IN, count=2, species="Aedes aegypti")
    _event(db_session, d1, IN + timedelta(days=1), genus="culex", sex="male")
    _reading(db_session, d1, IN, external_temperature=20.0, external_humidity=60.0)
    as_user(world["user"])
    body = _get(client)
    texts = _texts(SurveillanceReport.model_validate(body))
    assert str(body["summary"]["detections"]) in texts
    assert body["summary"]["top_species"] in texts
    assert body["scope"] in " ".join(texts)
    assert f"{body['environment']['temperature']['mean']:,.1f}".rstrip("0").rstrip(".") in texts
    # And the PDF route itself serves bytes for the same parameters.
    assert _pdf(client).content.startswith(b"%PDF")


def test_pdf_scoping_matches_json(client, app, as_user, world, db_session):
    _event(db_session, world["other"], IN, count=5)
    # Anonymous and guest are rejected exactly as on the JSON path.
    assert client.get("/reports/surveillance.pdf").status_code == 401
    app.dependency_overrides[get_current_user] = guest_user
    assert client.get("/reports/surveillance.pdf").status_code == 403

    as_user(world["user"])  # scoped to c1: c2's report is not theirs to download
    assert client.get("/reports/surveillance.pdf",
                      params={"cluster_id": world["c2"].id}).status_code == 404
    # Nothing of the other cluster leaks into the PDF they can get.
    own = SurveillanceReport.model_validate(_get(client))
    assert own.summary.detections == 0 and "Other trap" not in " ".join(_texts(own))
    assert client.get("/reports/surveillance.pdf",
                      params={"end": (datetime.utcnow() + timedelta(days=2)).date().isoformat()}
                      ).status_code == 422


def test_pdf_renders_a_no_data_period_without_zero_filling(client, as_user, world, db_session):
    """No device has reported: the PDF must say so, not print a page of zeros."""
    as_user(world["user"])
    body = _get(client)
    assert body["summary"]["no_device_reported"] is True
    report = SurveillanceReport.model_validate(body)
    texts = _texts(report)
    joined = " ".join(texts)
    assert "No device reported" in joined
    assert NO_ROWS in joined
    # Every one of the 7 days is unmeasured: em dash, never "0".
    daily = next(b for b in report_blocks(report) if b[0] == "table" and b[1][0] == "Day")
    assert [row[2] for row in daily[2]] == [DASH] * 7
    assert all(row[1] == "0" for row in daily[2])  # devices reporting IS a measured 0
    # Nothing measured in either period: no "+0" change.
    assert "nothing to compare" in joined and "+0" not in joined
    assert render_report_pdf(report).startswith(b"%PDF")



def test_pdf_says_no_comparison_when_this_period_had_no_report():
    report = _blank_report(summary=Summary(
        detections=0, detection_events=0, no_device_reported=True, previous_detections=5,
        previous_devices_reporting=1, devices_reporting=0, devices_total=2, regions_covered=[]))
    joined = " ".join(_texts(report))
    assert "No device reported in this period, so there is nothing to compare" in joined
    assert "-5" not in joined

def test_renderer_is_pure_and_distinguishes_null_from_zero():
    report = _blank_report(
        period_complete=False,
        summary=Summary(detections=0, detection_events=0, no_device_reported=False,
                        previous_detections=0, previous_devices_reporting=1, devices_reporting=2,
                        devices_total=2, regions_covered=["Ashanti"]),   # a real measured 0
        detections=Detections(
            by_genus=[BreakdownItem(name="aedes", count=4)], by_sex=[], by_species=[],
            by_region=[], unclassified=0,
            daily=[DailyPoint(date=date(2026, 11, 24), devices_reporting=1, count=0),   # real 0
                   DailyPoint(date=date(2026, 11, 25), devices_reporting=0, count=None)],  # null
        ),
        environment=Environment(readings=1, temperature=Measure(readings=1, mean=0.0, min=0.0, max=0.0),
                                humidity=Measure(readings=0)),          # null mean/min/max
        data_quality=DataQuality(offline_threshold_min=60, devices_checked=1, no_readings=[],
                                 long_silences=[DeviceIssue(device_id=1, name="A trap",
                                                            silences_over_threshold=2)]),
    )
    blocks = report_blocks(report)
    table = lambda head: next(b[2] for b in blocks if b[0] == "table" and b[1][0] == head)  # noqa: E731

    daily = table("Day")
    assert [r[2] for r in daily] == ["0", DASH]          # measured 0 vs not measured
    env = {r[0]: r[1:] for r in table("Measure")}
    assert env["Temperature (°C)"] == ["1", "0", "0", "0"]    # a real 0 C reading
    assert env["Humidity (%)"] == ["0", DASH, DASH, DASH]    # nothing measured
    silence = table("Device")[0]
    assert silence[1] == "2" and silence[2] == DASH          # longest silence not measured
    joined = " ".join(_texts(report))
    assert "still in progress" in joined                     # incomplete period caveat
    assert "No comparison" in joined                          # change is None: no fake 0%
    assert not re.search(r"(?<![\d.])[+-]?0(\.0)?%", joined)  # "100%" share is fine
    # Pure: no DB, same bytes-worthy output twice.
    assert report_blocks(report) == blocks
    assert len(render_report_pdf(report)) > 2000
