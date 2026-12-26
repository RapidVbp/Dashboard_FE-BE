from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.security import HTTPBearer
from fastapi import status
from sqlalchemy.orm import Session
from typing import List, Optional, Literal
from datetime import datetime, timedelta

from sqlalchemy import func

from app.core.database import get_db
from utils.protected_route import get_current_user, get_current_user_or_guest
from app.service.dashboard_service import DashboardService
from app.dashboard.schema import DashboardResponse, DensityDevice, DensityResponse
from app.device.models import ANALYSIS_MOSQUITO_EVENT, ANALYSIS_SENSOR_READING, Device, MosquitoEvent, SensorDeviceReading
from app.dashboard.excel import DashboardExportRequest, build_dashboard_workbook

XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
from app.authentication.schema import UserResponse
from app.core.security.permissions import visible_cluster_ids
from app.dashboard.reporting import DETECTOR_NOT_DOWN


security = HTTPBearer()

router = APIRouter(tags=["dashboard"])

_GROUP_BY_DESC = (
    "Rolling time window: "
    "day = last 24 h | "
    "month = last 30 days | "
    "year = last 360 days (12 × 30-day buckets)"
)


@router.get(
    "",
    status_code=status.HTTP_200_OK,
    response_model=DashboardResponse,
    summary="Get all dashboard data",
    description="""
Returns all dashboard data in one call. **Totals and the bar chart each have their own
independent `group_by` filter**, so you can mix windows freely.

### group_by options
| Value | Window | Chart bucket |
|---|---|---|
| `day` | last 24 hours | 1-hour buckets |
| `month` *(default)* | last 30 days | 1-day buckets |
| `year` | last 360 days | 30-day buckets |

### Examples
```
# Totals from last year, chart for last month
GET /dashboard?totals_group_by=year&chart_group_by=month

# Both over the last day, filtered to a region
GET /dashboard?totals_group_by=day&chart_group_by=day&region=accra

# Zoom the chart into the last day while keeping yearly totals
GET /dashboard?totals_group_by=year&chart_group_by=day&cluster_id=2

# Custom date range — overrides every group_by; all sections share the window
# and echo group_by="custom" (buckets auto-scale to the span)
GET /dashboard?start_date=2026-01-01T00:00:00&end_date=2026-03-31T23:59:59
```
""",
)
def get_dashboard(
    session: Session = Depends(get_db),
    totals_group_by: Literal["day", "month", "year"] = Query(
        default="month",
        description=f"Window for summary card totals. {_GROUP_BY_DESC}",
    ),
    chart_group_by: Literal["day", "month", "year"] = Query(
        default="month",
        description=f"Window + bucket granularity for the bar chart. {_GROUP_BY_DESC}",
    ),
    gender_group_by: Literal["day", "month", "year"] = Query(
        default="month",
        description=f"Window for gender distribution pie chart. {_GROUP_BY_DESC}",
    ),
    region_group_by: Literal["day", "month", "year"] = Query(
        default="month",
        description=f"Window for mosquito count by region chart. {_GROUP_BY_DESC}",
    ),
    sensor_status_group_by: Literal["day", "month", "year"] = Query(
        default="month",
        description=f"Window + bucket granularity for the sensor status chart. {_GROUP_BY_DESC}",
    ),
    breakdown_group_by: Literal["day", "month", "year"] = Query(
        default="month",
        description=f"Window for mosquito breakdown. {_GROUP_BY_DESC}",
    ),
    correlation_group_by: Literal["day", "month", "year"] = Query(
        default="month",
        description=f"Window + bucket granularity for the mosquito vs temperature/humidity correlation chart. {_GROUP_BY_DESC}",
    ),
    hourly_group_by: Literal["day", "month", "year"] = Query(
        default="month",
        description="Window for the hourly-activity (time-of-day) chart.",
    ),
    genus_heatmap_group_by: Literal["day", "month", "year"] = Query(
        default="month",
        description=f"Window + bucket granularity for the genus distribution heatmap. {_GROUP_BY_DESC}",
    ),
    start_date: Optional[datetime] = Query(
        default=None,
        description="Custom window start (ISO 8601). Must be paired with end_date; overrides every group_by.",
    ),
    end_date: Optional[datetime] = Query(
        default=None,
        description="Custom window end (ISO 8601). Must be paired with start_date; overrides every group_by.",
    ),
    region: Optional[str] = Query(
        default=None,
        description="Filter devices by region (case-insensitive partial match).",
    ),
    cluster_id: Optional[List[int]] = Query(
        default=None,
        description="Repeatable: filter devices belonging to any of the given clusters.",
    ),
    device_id: Optional[int] = Query(
        default=None,
        description="Scope the entire dashboard to a single device.",
    ),
    # Guests (no auth header) get the dashboard scoped to public clusters only.
    current_user: UserResponse = Depends(get_current_user_or_guest),
):
    if (start_date is None) != (end_date is None):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="start_date and end_date must be provided together.",
        )
    if start_date is not None and end_date is not None and start_date >= end_date:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="start_date must be before end_date.",
        )
    try:
        # Restrict the whole dashboard to the caller's visible clusters
        # (None for a super admin = every cluster).
        allowed = visible_cluster_ids(session, current_user)
        return DashboardService(session).get_dashboard(
            totals_group_by=totals_group_by,
            chart_group_by=chart_group_by,
            gender_group_by=gender_group_by,
            region_group_by=region_group_by,
            sensor_status_group_by=sensor_status_group_by,
            breakdown_group_by=breakdown_group_by,
            correlation_group_by=correlation_group_by,
            genus_heatmap_group_by=genus_heatmap_group_by,
            hourly_group_by=hourly_group_by,
            region=region,
            cluster_id=cluster_id,
            device_id=device_id,
            allowed_cluster_ids=allowed,
            start_date=start_date,
            end_date=end_date,
        )
    except Exception as e:
        raise e


@router.post(
    "/export.xlsx",
    summary="Download the dashboard as an Excel workbook",
    description="Renders the dashboard sections the client is showing into an .xlsx file: "
    "a Summary sheet, then one sheet per card with its data as an Excel table and a native chart. "
    "Signed-in users only (guests cannot export).",
    response_class=Response,
    responses={200: {"content": {XLSX_MIME: {}}}},
)
def export_dashboard_xlsx(
    body: DashboardExportRequest,
    current_user: UserResponse = Depends(get_current_user),
):
    return Response(
        content=build_dashboard_workbook(body),
        media_type=XLSX_MIME,
        headers={"Content-Disposition": f'attachment; filename="dashboard-{datetime.utcnow():%Y%m%d-%H%M}.xlsx"'},
    )


@router.get("/density", response_model=DensityResponse, summary="Per-trap mosquito counts for the map density layer")
def get_density(
    days: int = Query(default=30, ge=1, le=366, description="Rolling window: the last N days up to now"),
    session: Session = Depends(get_db),
    # Same scope as GET /devices (the map's device list): guests see public clusters only.
    current_user: UserResponse = Depends(get_current_user_or_guest),
):
    stop = datetime.utcnow()
    start = stop - timedelta(days=days)
    allowed = visible_cluster_ids(session, current_user)
    device_q = session.query(Device.id)
    if allowed is not None:
        device_q = device_q.filter(Device.cluster_id.in_(allowed))
    ids = [i for (i,) in device_q.all()]
    # A trap was measuring if it sent >= 1 included event, or >= 1 included
    # reading whose detector link was not reported down. A heartbeat with the
    # detector unplugged (esp1_link_alive False) is no data, never a measured 0.
    # (NULL = older firmware that never reported the link: counts, as elsewhere.)
    reporting: set[int] = set()
    if ids:
        events = session.query(MosquitoEvent.device_id).filter(
            MosquitoEvent.device_id.in_(ids), MosquitoEvent.timestamp >= start,
            MosquitoEvent.timestamp < stop, ANALYSIS_MOSQUITO_EVENT).distinct()
        readings = session.query(SensorDeviceReading.device_id).filter(
            SensorDeviceReading.device_id.in_(ids), SensorDeviceReading.timestamp >= start,
            SensorDeviceReading.timestamp < stop, ANALYSIS_SENSOR_READING,
            DETECTOR_NOT_DOWN,
        ).distinct()
        reporting = {i for (i,) in events.union(readings).all()}
    totals = dict.fromkeys(reporting, (0, 0))
    if reporting:
        rows = session.query(MosquitoEvent.device_id, func.coalesce(func.sum(MosquitoEvent.count), 0),
                             func.count(MosquitoEvent.id)).filter(
            MosquitoEvent.device_id.in_(reporting), MosquitoEvent.timestamp >= start,
            MosquitoEvent.timestamp < stop, ANALYSIS_MOSQUITO_EVENT,
        ).group_by(MosquitoEvent.device_id).all()
        totals.update({d: (int(c), int(n)) for d, c, n in rows})
    return DensityResponse(
        days=days, window_start=start, window_end=stop,
        devices=[DensityDevice(device_id=d, count=c, events=n) for d, (c, n) in sorted(totals.items())],
    )
