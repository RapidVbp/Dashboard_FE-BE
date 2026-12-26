"""public API: updated_since sync columns and per-key cluster limit

- sensor_device_readings / mosquito_events: changed_at (exclusion or value
  correction time) and indexes on received_at / changed_at, which the
  public API's updated_since filter reads.
- api_keys.cluster_ids: optional list of clusters a key is limited to.

Nullable columns only; nothing is backfilled.

Revision ID: b2c3d4e5f6a7
Revises: a1c2e3f4b5d6
Create Date: 2026-12-26 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'b2c3d4e5f6a7'
down_revision: Union[str, Sequence[str], None] = 'a1c2e3f4b5d6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

ROW_TABLES = ('sensor_device_readings', 'mosquito_events')


def _columns(table):
    return {c['name'] for c in sa.inspect(op.get_bind()).get_columns(table)}


def _indexes(table):
    return {i['name'] for i in sa.inspect(op.get_bind()).get_indexes(table)}


def upgrade() -> None:
    for table in ROW_TABLES:
        if 'changed_at' not in _columns(table):
            op.add_column(table, sa.Column('changed_at', sa.DateTime(), nullable=True))
        for col in ('received_at', 'changed_at'):
            name = f'ix_{table}_{col}'
            if name not in _indexes(table):
                op.create_index(name, table, [col])
    if 'cluster_ids' not in _columns('api_keys'):
        op.add_column('api_keys', sa.Column('cluster_ids', sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column('api_keys', 'cluster_ids')
    for table in ROW_TABLES:
        for col in ('received_at', 'changed_at'):
            op.drop_index(f'ix_{table}_{col}', table_name=table)
        op.drop_column(table, 'changed_at')
