"""add DETECTION_LINK_DOWN / DETECTION_LINK_RESTORED notification types
(gateway can't reach the listening unit: esp1_link_alive false).

Revision ID: 2c3d4e5f6071
Revises: 1b2c3d4e5f60
Create Date: 2026-12-26 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op


revision: str = '2c3d4e5f6071'
down_revision: Union[str, Sequence[str], None] = '1b2c3d4e5f60'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # PG only — SQLite stores the enum as VARCHAR and needs nothing here.
    if op.get_bind().dialect.name == 'postgresql':
        op.execute("ALTER TYPE notificationtype ADD VALUE IF NOT EXISTS 'DETECTION_LINK_DOWN'")
        op.execute("ALTER TYPE notificationtype ADD VALUE IF NOT EXISTS 'DETECTION_LINK_RESTORED'")


def downgrade() -> None:
    # Postgres can't drop enum values; harmless to leave them.
    pass
