"""add mqtt_traffic_hourly.byte_count

Total MQTT payload bytes per device, message type and hour, for the per-device
data rate (bitrate) on the Data Quality report. Additive only: existing
buckets keep NULL (not measured, no backfill). Payload bytes only, not the
MQTT/TCP overhead or the radio link's own bitrate.

Revision ID: c4d5e6f7a8b9
Revises: 7a8b9c0d1e2f
Create Date: 2026-12-23 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'c4d5e6f7a8b9'
down_revision: Union[str, Sequence[str], None] = '7a8b9c0d1e2f'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLE = 'mqtt_traffic_hourly'


def upgrade() -> None:
    # The app's create_all may already have made the column on a fresh DB.
    columns = {c['name'] for c in sa.inspect(op.get_bind()).get_columns(TABLE)}
    if 'byte_count' not in columns:
        op.add_column(TABLE, sa.Column('byte_count', sa.BigInteger(), nullable=True))


def downgrade() -> None:
    op.drop_column(TABLE, 'byte_count')
