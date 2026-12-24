"""Late uploads: rows a device stored offline and sent later.

Delay = received_at (server arrival) - timestamp (device capture). Late when
the delay is over LATE_AFTER; also over_30_days when it is over
OVER_30_DAYS_AFTER. Data of any age is accepted — these only flag it.
received_at NULL (CSV imports, HTTP posts, rows from before the column,
MQTT without a device timestamp) = unknown: flags are None, never guessed.
A negative delay (device clock ahead) is not late.
"""
from datetime import datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import case, extract

LATE_AFTER = timedelta(hours=1)
OVER_30_DAYS_AFTER = timedelta(days=30)

ON_TIME, LATE, OVER_30_DAYS = "on time", "late", "over 30 days"


def _naive_utc(value: datetime) -> datetime:
    # DB values are naive UTC; an aware one (HTTP-posted) is converted.
    return value.astimezone(timezone.utc).replace(tzinfo=None) if value.tzinfo else value


def upload_delay(timestamp: Optional[datetime], received_at: Optional[datetime]) -> Optional[timedelta]:
    if timestamp is None or received_at is None:
        return None
    return _naive_utc(received_at) - _naive_utc(timestamp)


def upload_status(timestamp: Optional[datetime], received_at: Optional[datetime]) -> Optional[str]:
    delay = upload_delay(timestamp, received_at)
    if delay is None:
        return None
    if delay > OVER_30_DAYS_AFTER:
        return OVER_30_DAYS
    return LATE if delay > LATE_AFTER else ON_TIME


def upload_status_sql(timestamp_col, received_at_col):
    """The same label as a SQL expression (for the column-tuple exports).
    NULL when received_at is NULL. Whole seconds on SQLite (strftime('%s'));
    exact on Postgres."""
    delay = extract("epoch", received_at_col) - extract("epoch", timestamp_col)
    return case(
        (received_at_col.is_(None), None),
        (delay > OVER_30_DAYS_AFTER.total_seconds(), OVER_30_DAYS),
        (delay > LATE_AFTER.total_seconds(), LATE),
        else_=ON_TIME,
    )
