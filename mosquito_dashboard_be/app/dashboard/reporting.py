"""The "measuring" rule shared by analysis views (site comparison and the map
density layer's get_density).

A trap was measuring on a UTC day if it sent >= 1 included event that day, or
>= 1 included reading whose detector link was not reported down. A heartbeat
with the detector unplugged (esp1_link_alive False) is no data, never a
measured 0. NULL = older firmware that never reported the link: counts.
"""
from datetime import datetime

from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.device.models import (
    ANALYSIS_MOSQUITO_EVENT, ANALYSIS_SENSOR_READING, MosquitoEvent, SensorDeviceReading,
)

DETECTOR_NOT_DOWN = or_(SensorDeviceReading.esp1_link_alive.is_(None),
                        SensorDeviceReading.esp1_link_alive.is_(True))


def measuring_days(session: Session, ids: list[int], start: datetime,
                   stop: datetime) -> set[tuple[int, str]]:
    """Distinct (device_id, 'YYYY-MM-DD') pairs on which the trap was measuring
    within [start, stop). Distinct device ids = traps reporting."""
    if not ids:
        return set()
    eday, sday = func.date(MosquitoEvent.timestamp), func.date(SensorDeviceReading.timestamp)
    events = session.query(MosquitoEvent.device_id, eday).filter(
        MosquitoEvent.device_id.in_(ids), MosquitoEvent.timestamp >= start,
        MosquitoEvent.timestamp < stop, ANALYSIS_MOSQUITO_EVENT).distinct()
    readings = session.query(SensorDeviceReading.device_id, sday).filter(
        SensorDeviceReading.device_id.in_(ids), SensorDeviceReading.timestamp >= start,
        SensorDeviceReading.timestamp < stop, ANALYSIS_SENSOR_READING, DETECTOR_NOT_DOWN).distinct()
    # SQLite returns the date as a string, Postgres as a date: normalise.
    return {(d, str(day)) for d, day in events.union(readings).all()}
