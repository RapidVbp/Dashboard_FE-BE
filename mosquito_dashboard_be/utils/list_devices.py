"""Print every device with its creation date, oldest first, as CSV.

    uv run python -m utils.list_devices
    uv run python -m utils.list_devices > devices.csv
"""
import csv
import sys

from sqlalchemy import select

from app.core.database import SessionLocal
from app.device.models import Device


def main():
    with SessionLocal() as session:
        rows = session.execute(
            select(Device.id, Device.device_uuid, Device.name, Device.created_at)
            .order_by(Device.created_at)
        ).all()
    w = csv.writer(sys.stdout)
    w.writerow(["id", "device_uuid", "name", "created_at"])
    w.writerows(rows)


if __name__ == "__main__":
    main()
