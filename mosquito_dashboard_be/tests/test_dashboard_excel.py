"""POST /dashboard/export.xlsx — the dashboard as an Excel workbook: one sheet
per card with a native chart, signed-in users only, no formula injection."""
import re
import zipfile
from datetime import datetime, timedelta
from io import BytesIO

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.authentication.enums import UserRole
from app.core.database import get_db
from app.device.models import MosquitoEvent, SensorDeviceReading
from utils.protected_route import get_current_user, get_current_user_or_guest


@pytest.fixture
def app(db_session):
    from app.dashboard.routes import router as dashboard_router

    application = FastAPI()
    application.include_router(dashboard_router, prefix="/dashboard")
    application.dependency_overrides[get_db] = lambda: db_session
    return application


@pytest.fixture
def client(app):
    return TestClient(app, raise_server_exceptions=False)


def _as(app, user):
    from app.authentication.schema import UserResponse

    u = UserResponse.model_validate(user)
    app.dependency_overrides[get_current_user] = lambda: u
    app.dependency_overrides[get_current_user_or_guest] = lambda: u


def _xlsx(content: bytes) -> dict[str, str]:
    with zipfile.ZipFile(BytesIO(content)) as z:
        return {n: z.read(n).decode("utf-8", "replace") for n in z.namelist() if n.endswith(".xml")}


@pytest.fixture
def dashboard(app, client, make_cluster, make_device, make_user, db_session):
    """A real /dashboard response, the same payload the client posts back."""
    d = make_device(make_cluster())
    now = datetime.utcnow()
    db_session.add(MosquitoEvent(device_id=d.id, timestamp=now - timedelta(hours=2), count=5))
    db_session.add(SensorDeviceReading(device_id=d.id, timestamp=now, battery_voltage=3.9))
    db_session.commit()
    _as(app, make_user(role=UserRole.SUPER_ADMIN))
    return client.get("/dashboard").json()


def test_workbook_has_a_sheet_and_chart_per_card(client, dashboard):
    # The seeded event carries no genus/sex/detection hour, so fill those
    # sections in to exercise every chart.
    dashboard["breakdown"]["genus"] = [{"name": "Anopheles", "count": 3}, {"name": "Culex", "count": 2}]
    dashboard["gender_distribution"].update(female=3, male=2)
    h = dashboard["hourly_activity"]
    h.update(genera=["Anopheles"], total=3, peak_hour=6)
    h["data"][6].update(total=3, by_genus={"Anopheles": 3})
    res = client.post("/dashboard/export.xlsx", json={**dashboard, "scope": "Clusters: All clusters"})
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("application/vnd.openxmlformats")
    files = _xlsx(res.content)
    sheets = re.findall(r'<sheet name="([^"]+)"', files["xl/workbook.xml"])
    assert sheets[:3] == ["Summary", "Monitoring", "Breakdown"]
    assert {"Gender", "Sensor Status", "Time of Day", "Regions", "Genus Heatmap"} <= set(sheets)
    charts = [n for n in files if n.startswith("xl/charts/chart")]
    assert len(charts) == 6  # monitoring, genus bar, gender, sensor, time of day, regions


def test_text_is_never_written_as_a_formula(client, dashboard):
    # A community/region name is user-controlled; "=..." must stay text.
    evil = "=HYPERLINK(\"http://x\",\"y\")"
    dashboard["region_chart"]["data"] = [{"region": evil, "count": 1, "communities": [{"community": evil, "count": 1}]}]
    res = client.post("/dashboard/export.xlsx", json=dashboard)
    assert res.status_code == 200
    sheet_xml = "".join(v for k, v in _xlsx(res.content).items() if k.startswith("xl/worksheets/"))
    assert "<f>" not in sheet_xml


def test_unmeasured_averages_show_a_dash_not_zero(client, dashboard):
    dashboard["totals"]["average_humidity"] = None
    res = client.post("/dashboard/export.xlsx", json={"totals": dashboard["totals"]})
    assert res.status_code == 200
    assert "—" in _xlsx(res.content)["xl/sharedStrings.xml"]


def test_empty_payload_still_gives_a_summary_sheet(app, client, make_user):
    _as(app, make_user(role=UserRole.ADMIN))
    res = client.post("/dashboard/export.xlsx", json={})
    assert res.status_code == 200
    assert re.findall(r'<sheet name="([^"]+)"', _xlsx(res.content)["xl/workbook.xml"]) == ["Summary"]


def test_guests_cannot_export(app):
    # Real auth dependency, no token: refused.
    app.dependency_overrides.pop(get_current_user, None)
    res = TestClient(app, raise_server_exceptions=False).post("/dashboard/export.xlsx", json={})
    assert res.status_code in (401, 403)
