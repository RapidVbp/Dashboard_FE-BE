"""Data-quality report — per-device completeness, range and silence figures.

Separate router from app/monitoring/routes.py on purpose: System Health is
SUPER_ADMIN-only at router level, while this report is also for cluster
ADMINs, scoped to their own cluster (users.cluster_id). Read-only: it flags,
it never alters or fills a value.

Every figure is a handful of GROUP BY queries over the whole scope (no
per-device queries). Only live rows count (LIVE_SENSOR_READING /
LIVE_MOSQUITO_EVENT); test-mode readings are reported separately. Rows an
admin excluded from analysis DO count here — this reports what the device
sent — and are also counted separately (excluded_readings/_detections).
"""
from datetime import date, datetime, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import and_, case, extract, func, or_
from sqlalchemy.orm import Session

from app.authentication.schema import UserResponse
from app.core.database import get_db
from app.core.security.permissions import is_super_admin, require_admin
from app.device.models import (
    LIVE_MOSQUITO_EVENT,
    LIVE_SENSOR_READING,
    Device,
    MosquitoEvent,
    MosquitoIndividualReading,
    SensorDeviceReading,
)
from app.device.schema import OFFLINE_AFTER_MIN
from app.jobs.cleanup import MONITOR_ERROR_RETENTION_DAYS
from app.monitoring.models import MqttIngestError, MqttTrafficHourly
from app.monitoring.schema import DataQualityDevice, DataQualityReport
from app.notification.alert_settings import get_thresholds

router = APIRouter()

# A reading stamped more than this after its server receive time counts as
# clock_ahead (device clock running fast; ingest and import keep its time).
CLOCK_AHEAD_TOLERANCE = timedelta(minutes=5)

# Clock behind: a trap with signal delivers its quickest readings within
# seconds, so the SMALLEST delay in the window bounds how far its clock lags.
# If even that is over 10 minutes, the clock is behind (or the trap never
# uploads live). Needs a few measured readings so one late batch can't decide.
CLOCK_BEHIND_AFTER = timedelta(minutes=10)
CLOCK_MIN_READINGS = 10


def clock_status(measured: int, min_delay_s, ahead_count: int) -> str:
    """ok | ahead | behind | not_measured, from the window's delay figures."""
    if ahead_count > 0:
        return "ahead"        # a reading dated after it arrived can't be right
    if measured < CLOCK_MIN_READINGS or min_delay_s is None:
        return "not_measured"
    return "behind" if min_delay_s > CLOCK_BEHIND_AFTER.total_seconds() else "ok"

# Sensor columns reported in null_pct, keyed by the name the API returns.
# Only fields the trap actually sends (MQTT_Schema_Reference.pdf): light and
# rainfall aren't in the schema, so their absence is not a data problem.
NULL_FIELDS = {
    "external_temperature": SensorDeviceReading.external_temperature,
    "internal_temperature": SensorDeviceReading.internal_temperature,
    "external_humidity": SensorDeviceReading.external_humidity,
    "internal_humidity": SensorDeviceReading.internal_humidity,
    "external_pressure": SensorDeviceReading.external_pressure,
    "internal_pressure": SensorDeviceReading.internal_pressure,
    "battery_voltage": SensorDeviceReading.battery_voltage,
    "battery_pct": SensorDeviceReading.battery_pct,
    "esp1_link_alive": SensorDeviceReading.esp1_link_alive,
}


def _count_if(condition):
    return func.coalesce(func.sum(case((condition, 1), else_=0)), 0)


def report_scope(user: UserResponse) -> Optional[set[int]]:
    """None = every cluster (super admin). A cluster admin sees only their own
    cluster — not public clusters: data quality is a management view, not
    shared surveillance data."""
    if is_super_admin(user):
        return None
    return {user.cluster_id} if user.cluster_id is not None else set()


def build_report(session: Session, scope: Optional[set[int]], days: int,
                 now: Optional[datetime] = None,
                 start: Optional[datetime] = None,
                 device_id: Optional[int] = None) -> DataQualityReport:
    """`start` overrides now - days (used by /reports for a calendar period).
    `device_id` narrows the scope to one device (/monitoring/device-health)."""
    window_end = now or datetime.utcnow()
    window_start = start or window_end - timedelta(days=days)
    limits = get_thresholds(session)

    device_q = session.query(Device)
    if scope is not None:
        device_q = device_q.filter(Device.cluster_id.in_(scope))
    if device_id is not None:
        device_q = device_q.filter(Device.id == device_id)
    devices = device_q.order_by(Device.name, Device.id).all()

    report = DataQualityReport(
        days=days, window_start=window_start, window_end=window_end,
        offline_threshold_min=OFFLINE_AFTER_MIN,
        error_retention_days=MONITOR_ERROR_RETENTION_DAYS,
        temp_min=limits.temp_min, temp_max=limits.temp_max,
        humidity_min=limits.humidity_min, humidity_max=limits.humidity_max,
    )
    if not devices:
        return report
    ids = [d.id for d in devices]

    in_window = and_(
        SensorDeviceReading.device_id.in_(ids),
        SensorDeviceReading.timestamp >= window_start,
        SensorDeviceReading.timestamp <= window_end,
    )

    # 1. Completeness + range (same external→internal fallback as events.py).
    temperature = func.coalesce(SensorDeviceReading.external_temperature,
                                SensorDeviceReading.internal_temperature)
    humidity = func.coalesce(SensorDeviceReading.external_humidity,
                             SensorDeviceReading.internal_humidity)
    sensor_rows = (
        session.query(
            SensorDeviceReading.device_id,
            func.count(SensorDeviceReading.id),
            func.max(SensorDeviceReading.timestamp),
            func.min(SensorDeviceReading.timestamp),
            _count_if(or_(temperature < limits.temp_min, temperature > limits.temp_max)),
            _count_if(or_(humidity < limits.humidity_min, humidity > limits.humidity_max)),
            _count_if(or_(SensorDeviceReading.battery_pct < 0, SensorDeviceReading.battery_pct > 100)),
            _count_if(SensorDeviceReading.excluded_at.isnot(None)),
            *[func.count(col) for col in NULL_FIELDS.values()],
        )
        .filter(in_window, LIVE_SENSOR_READING)
        .group_by(SensorDeviceReading.device_id)
        .all()
    )
    sensor = {row[0]: row[1:] for row in sensor_rows}

    # 2. Test-mode readings, reported but never mixed into the figures above.
    test_counts = dict(
        session.query(SensorDeviceReading.device_id, func.count(SensorDeviceReading.id))
        .filter(in_window, SensorDeviceReading.is_test.is_(True))
        .group_by(SensorDeviceReading.device_id)
        .all()
    )

    # 3. Silences between consecutive live readings. LAG works on both
    # Postgres and SQLite >= 3.25. Uses the device-supplied timestamp, so a
    # skewed device clock skews this too. Silence before the first reading in
    # the window is not counted; the ongoing silence after the last one is
    # added per device below.
    ts = extract("epoch", SensorDeviceReading.timestamp)
    lagged = (
        session.query(
            SensorDeviceReading.device_id.label("device_id"),
            (ts - func.lag(ts).over(
                partition_by=SensorDeviceReading.device_id,
                order_by=(SensorDeviceReading.timestamp, SensorDeviceReading.id),
            )).label("gap"),
        )
        .filter(in_window, LIVE_SENSOR_READING)
        .subquery()
    )
    threshold_s = OFFLINE_AFTER_MIN * 60
    # 3a. Last live reading BEFORE the window: a silence that started before
    # the period and ran into it (or through all of it) still counts, clipped
    # to the window. Uses the (device_id, timestamp) index.
    before = dict(
        session.query(SensorDeviceReading.device_id, func.max(SensorDeviceReading.timestamp))
        .filter(
            SensorDeviceReading.device_id.in_(ids),
            SensorDeviceReading.timestamp < window_start,
            LIVE_SENSOR_READING,
        )
        .group_by(SensorDeviceReading.device_id)
        .all()
    )
    gaps = {
        device_id: (longest, over)
        for device_id, longest, over in session.query(
            lagged.c.device_id,
            func.max(lagged.c.gap),
            _count_if(lagged.c.gap > threshold_s),
        )
        .filter(lagged.c.gap.isnot(None))
        .group_by(lagged.c.device_id)
        .all()
    }

    # 3b. Delivery delay: server receive time minus device timestamp, over
    # live readings that have received_at (NULL = before the column existed,
    # or CSV-imported: not measured, never 0). Negative = device clock ahead.
    delay = extract("epoch", SensorDeviceReading.received_at) - ts
    delays = {
        row[0]: row[1:]
        for row in session.query(
            SensorDeviceReading.device_id,
            func.count(SensorDeviceReading.id),
            func.avg(delay), func.min(delay), func.max(delay),
            _count_if(delay > threshold_s),
        )
        .filter(in_window, LIVE_SENSOR_READING, SensorDeviceReading.received_at.isnot(None))
        .group_by(SensorDeviceReading.device_id)
        .all()
    }
    # 3b'. Jitter, as in RFC 3550 (without its smoothing): mean |change in
    # delay| between consecutive measured readings, in send order. A steady
    # clock offset cancels, slow drift adds next to nothing, and a one-off
    # clock reset adds one step instead of dominating (a plain standard
    # deviation of the delay would count both as jitter).
    delay_steps = (
        session.query(
            SensorDeviceReading.device_id.label("device_id"),
            (delay - func.lag(delay).over(
                partition_by=SensorDeviceReading.device_id,
                order_by=(SensorDeviceReading.timestamp, SensorDeviceReading.id),
            )).label("step"),
        )
        .filter(in_window, LIVE_SENSOR_READING, SensorDeviceReading.received_at.isnot(None))
        .subquery()
    )
    jitters = dict(
        session.query(delay_steps.c.device_id, func.avg(func.abs(delay_steps.c.step)))
        .filter(delay_steps.c.step.isnot(None))
        .group_by(delay_steps.c.device_id)
        .all()
    )
    # 3d. Data rate from MQTT payload bytes per hourly traffic bucket (server
    # receive time). Measured only from the first whole hour after the last
    # unmeasured bucket (the deploy hour mixes both, and an unmeasured bucket
    # stays NULL for its hour): before that, the figures stay null.
    # Fleet-wide on purpose; a device silent since then really sent 0 bytes.
    first_measured, last_unmeasured = session.query(
        func.min(case((MqttTrafficHourly.byte_count.isnot(None), MqttTrafficHourly.bucket_start))),
        func.max(case((MqttTrafficHourly.byte_count.is_(None), MqttTrafficHourly.bucket_start))),
    ).one()
    measured_since = first_measured
    if first_measured is not None and last_unmeasured is not None:
        measured_since = max(first_measured, last_unmeasured + timedelta(hours=1))
    rate_start = (max(window_start.replace(minute=0, second=0, microsecond=0), measured_since)
                  if measured_since is not None and measured_since < window_end else None)
    payload_bytes = {}
    if rate_start is not None:
        payload_bytes = dict(
            session.query(MqttTrafficHourly.device_id, func.sum(MqttTrafficHourly.byte_count))
            .filter(
                MqttTrafficHourly.device_id.in_(ids),
                MqttTrafficHourly.is_test.is_(False),
                MqttTrafficHourly.byte_count.isnot(None),
                MqttTrafficHourly.bucket_start >= rate_start,
                MqttTrafficHourly.bucket_start < window_end,
            )
            .group_by(MqttTrafficHourly.device_id)
            .all()
        )
    rate_seconds = (window_end - rate_start).total_seconds() if rate_start is not None else None
    report.rate_measured_since = rate_start

    # 3c. Clock ahead, windowed by RECEIVE time: a device stamping far in
    # the future (even years) is outside the timestamp window and would never
    # be counted otherwise.
    clock_ahead = dict(
        session.query(SensorDeviceReading.device_id, func.count(SensorDeviceReading.id))
        .filter(
            SensorDeviceReading.device_id.in_(ids),
            SensorDeviceReading.received_at >= window_start,
            SensorDeviceReading.received_at <= window_end,
            # Implied by clock-ahead (timestamp > received_at + 5 min >= window_start);
            # lets the (device_id, timestamp) index narrow the scan.
            SensorDeviceReading.timestamp > window_start,
            LIVE_SENSOR_READING,
            delay < -CLOCK_AHEAD_TOLERANCE.total_seconds(),
        )
        .group_by(SensorDeviceReading.device_id)
        .all()
    )

    # 4. Detections. Outer join: an event without its reading row counts as
    # missing p_mosq and genus.
    genus_missing = or_(MosquitoIndividualReading.genus.is_(None),
                        func.trim(MosquitoIndividualReading.genus) == "")
    p = MosquitoIndividualReading.p_mosq
    detection_rows = (
        session.query(
            MosquitoEvent.device_id,
            func.count(MosquitoEvent.id),
            _count_if(p.is_(None)),
            _count_if(genus_missing),
            _count_if(or_(p < 0, p > 1)),
            _count_if(MosquitoEvent.excluded_at.isnot(None)),
        )
        .outerjoin(MosquitoIndividualReading, MosquitoIndividualReading.batch_id == MosquitoEvent.id)
        .filter(
            MosquitoEvent.device_id.in_(ids),
            MosquitoEvent.timestamp >= window_start,
            MosquitoEvent.timestamp <= window_end,
            LIVE_MOSQUITO_EVENT,
        )
        .group_by(MosquitoEvent.device_id)
        .all()
    )
    detections = {row[0]: row[1:] for row in detection_rows}

    # 5. Values ingest received but stored blank (impossible, or rejected by
    # the CSV import / the DB), logged as "invalid_value" ingest errors — by server receive
    # time, matched on device_uuid (error rows have no device_id).
    invalid_received = dict(
        session.query(MqttIngestError.device_uuid, func.count(MqttIngestError.id))
        .filter(
            MqttIngestError.error_type == "invalid_value",
            MqttIngestError.device_uuid.in_([d.device_uuid for d in devices]),
            MqttIngestError.occurred_at >= window_start,
            MqttIngestError.occurred_at <= window_end,
        )
        .group_by(MqttIngestError.device_uuid)
        .all()
    )

    for d in devices:
        total, last_at, first_at, temp_oor, hum_oor, batt_oor, excl, *non_null = sensor.get(
            d.id, (0, None, None, 0, 0, 0, 0))
        longest, over = gaps.get(d.id, (None, None))
        if longest is not None:
            longest = float(longest)  # Postgres EXTRACT returns numeric
        # Silence running into the window from before it: judged on its full
        # length (prev reading → first reading in the window, or → window end
        # if none), measured only inside the window.
        prev = before.get(d.id)
        if prev is not None:
            gap_end = first_at or window_end
            if (gap_end - prev).total_seconds() > threshold_s:
                over = (over or 0) + 1
                longest = max(longest or 0.0, (gap_end - window_start).total_seconds())
        # A device that has gone quiet is still in a silence right now.
        ongoing = (window_end - last_at).total_seconds() if last_at else None
        if ongoing is not None and ongoing > threshold_s:
            over = (over or 0) + 1
            longest = max(longest or 0.0, ongoing)
        measured, avg_d, min_d, max_d, delayed = delays.get(d.id, (0, None, None, None, 0))
        delay_s = lambda v: round(float(v), 1) if v is not None else None  # noqa: E731
        det_total, det_no_p, det_no_genus, det_p_oor, det_excl = detections.get(d.id, (0, 0, 0, 0, 0))
        report.devices.append(DataQualityDevice(
            device_id=d.id, device_uuid=d.device_uuid, name=d.name,
            cluster_id=d.cluster_id, region=d.region,
            total_readings=total,
            test_readings=test_counts.get(d.id, 0),
            excluded_readings=excl,
            last_reading_at=last_at,
            null_pct=(
                {name: round(100 * (total - present) / total, 1)
                 for name, present in zip(NULL_FIELDS, non_null)}
                if total else dict.fromkeys(NULL_FIELDS)
            ),
            temperature_out_of_range=temp_oor,
            humidity_out_of_range=hum_oor,
            battery_pct_out_of_range=batt_oor,
            longest_silence_min=round(longest / 60, 1) if longest is not None else None,
            silences_over_threshold=over,
            delay_measured=measured,
            avg_delay_s=delay_s(avg_d),
            min_delay_s=delay_s(min_d),
            max_delay_s=delay_s(max_d),
            jitter_s=delay_s(jitters.get(d.id)),
            bytes_received=int(payload_bytes.get(d.id) or 0) if rate_start is not None else None,
            avg_bitrate_bps=(round(int(payload_bytes.get(d.id) or 0) * 8 / rate_seconds, 2)
                             if rate_seconds else None),
            delayed_over_threshold=delayed,
            clock_ahead_count=clock_ahead.get(d.id, 0),
            clock_status=clock_status(measured, min_d, clock_ahead.get(d.id, 0)),
            detections=det_total,
            detections_missing_p_mosq=det_no_p,
            detections_missing_genus=det_no_genus,
            detections_p_mosq_out_of_range=det_p_oor,
            excluded_detections=det_excl,
            invalid_values_received=invalid_received.get(d.device_uuid, 0),
        ))
    return report


# Longest window one report may cover (preset or custom).
MAX_DAYS = 90


@router.get("/data-quality", response_model=DataQualityReport)
def data_quality(
    days: int = Query(default=7, ge=1, le=MAX_DAYS),
    start_date: Optional[date] = Query(None, description="Custom range, first day (UTC). Pair with end_date; overrides days."),
    end_date: Optional[date] = Query(None, description="Custom range, last day included (UTC)."),
    session: Session = Depends(get_db),
    current_user: UserResponse = Depends(require_admin),
):
    scope = report_scope(current_user)
    if start_date is None and end_date is None:
        return build_report(session, scope, days)
    start, end = custom_window(start_date, end_date, datetime.utcnow())
    return build_report(session, scope, max(1, (end - start).days), now=end, start=start)


def custom_window(start_date: Optional[date], end_date: Optional[date],
                  now: datetime, max_days: int = MAX_DAYS) -> tuple[datetime, datetime]:
    """Whole UTC days start_date..end_date (end included), clipped at now."""
    if start_date is None or end_date is None:
        raise HTTPException(422, "start_date and end_date must be provided together.")
    if start_date > end_date:
        raise HTTPException(422, "start_date must not be after end_date.")
    if (end_date - start_date).days + 1 > max_days:
        raise HTTPException(422, f"A custom range can cover at most {max_days} days.")
    start = datetime.combine(start_date, datetime.min.time())
    if start >= now:
        raise HTTPException(422, "start_date is in the future.")
    end = min(datetime.combine(end_date + timedelta(days=1), datetime.min.time()), now)
    return start, end
