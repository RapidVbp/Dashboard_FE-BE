"""add page_load — browser page load timings for the "Page load time" measure.

No user id is stored.

Revision ID: e6f7a8b9c0d1
Revises: d5e6f7a8b9c0
Create Date: 2026-12-25 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'e6f7a8b9c0d1'
down_revision: Union[str, Sequence[str], None] = 'd5e6f7a8b9c0'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # The app's create_all may already have made the table on a fresh DB.
    if 'page_load' not in sa.inspect(op.get_bind()).get_table_names():
        op.create_table(
            'page_load',
            sa.Column('id', sa.Integer(), primary_key=True),
            sa.Column('path', sa.String(200), nullable=False),
            sa.Column('load_ms', sa.Integer(), nullable=False),
            sa.Column('recorded_at', sa.DateTime(), nullable=False, index=True),
        )


def downgrade() -> None:
    op.drop_table('page_load')
