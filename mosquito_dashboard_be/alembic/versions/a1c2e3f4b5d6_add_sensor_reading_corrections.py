"""add sensor_reading_corrections

Authorised corrections of sensor values: the reading row holds the current
value, each change (with the value before it, who, when and why) is a row
here. New table only; no backfill.

Revision ID: a1c2e3f4b5d6
Revises: 2c3d4e5f6071
Create Date: 2026-12-26 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'a1c2e3f4b5d6'
down_revision: Union[str, Sequence[str], None] = '2c3d4e5f6071'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLE = 'sensor_reading_corrections'


def upgrade() -> None:
    # create_tables() at app startup may already have created the table.
    if TABLE in sa.inspect(op.get_bind()).get_table_names():
        return
    op.create_table(
        TABLE,
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('reading_id', sa.Integer(), nullable=False),
        sa.Column('field', sa.String(length=40), nullable=False),
        sa.Column('original_value', sa.Float(), nullable=True),
        sa.Column('corrected_value', sa.Float(), nullable=True),
        sa.Column('reason', sa.String(length=500), nullable=False),
        sa.Column('corrected_by_user_id', sa.Integer(), nullable=True),
        sa.Column('corrected_by_email', sa.String(length=120), nullable=True),
        sa.Column('corrected_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['reading_id'], ['sensor_device_readings.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['corrected_by_user_id'], ['users.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_sensor_reading_corrections_id'), TABLE, ['id'], unique=False)
    op.create_index(op.f('ix_sensor_reading_corrections_reading_id'), TABLE, ['reading_id'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_sensor_reading_corrections_reading_id'), table_name=TABLE)
    op.drop_index(op.f('ix_sensor_reading_corrections_id'), table_name=TABLE)
    op.drop_table(TABLE)
