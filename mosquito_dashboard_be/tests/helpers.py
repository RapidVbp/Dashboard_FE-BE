"""Small shared test helpers."""
from datetime import datetime, timedelta

from app.device.models import SensorDeviceReading


def cover(db, device, start: datetime, end: datetime, every: timedelta = timedelta(minutes=20)) -> None:
    """Live sensor readings across [start, end), so a manual collection there
    counts as 'trap reported throughout'."""
    t = start
    while t < end:
        db.add(SensorDeviceReading(device_id=device.id, timestamp=t))
        t += every
