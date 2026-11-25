"""add data_imports.label

An optional name the importer types when uploading, so a batch is
recognisable in the imports list without reading a filename and a
timestamp. Additive only: existing rows keep NULL (no backfill) — batches
imported before this column existed were never named, and the list falls
back to the filename for those.

Revision ID: 7a8b9c0d1e2f
Revises: 6f7a8b9c0d1e
Create Date: 2026-11-25 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '7a8b9c0d1e2f'
down_revision: Union[str, Sequence[str], None] = '6f7a8b9c0d1e'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLE = 'data_imports'


def upgrade() -> None:
    op.add_column(TABLE, sa.Column('label', sa.String(length=120), nullable=True))


def downgrade() -> None:
    op.drop_column(TABLE, 'label')
