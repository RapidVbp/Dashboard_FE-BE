"""add feedback — member feedback, admin triage status and the public
"You said, we did" change note; plus the FEEDBACK_SUBMITTED / FEEDBACK_UPDATED
notification types.

Sender/cluster FKs are ON DELETE SET NULL: deleting a user keeps the row
(and its change-log entry) and only forgets who sent it.

Revision ID: d5e6f7a8b9c0
Revises: c4d5e6f7a8b9
Create Date: 2026-12-25 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'd5e6f7a8b9c0'
down_revision: Union[str, Sequence[str], None] = 'c4d5e6f7a8b9'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    # The app's create_all may already have made the table on a fresh DB.
    if 'feedback' not in sa.inspect(bind).get_table_names():
        op.create_table(
            'feedback',
            sa.Column('id', sa.Integer(), primary_key=True, index=True),
            sa.Column('created_at', sa.DateTime(), nullable=False, index=True),
            sa.Column('sender_user_id', sa.Integer(),
                      sa.ForeignKey('users.id', ondelete='SET NULL'), nullable=True, index=True),
            sa.Column('cluster_id', sa.Integer(),
                      sa.ForeignKey('device_clusters.id', ondelete='SET NULL'), nullable=True, index=True),
            sa.Column('type', sa.String(20), nullable=False),
            sa.Column('message', sa.String(2000), nullable=False),
            sa.Column('page', sa.String(300), nullable=True),
            sa.Column('status', sa.String(20), nullable=False, index=True),
            sa.Column('status_updated_at', sa.DateTime(), nullable=True),
            sa.Column('status_updated_by_user_id', sa.Integer(),
                      sa.ForeignKey('users.id', ondelete='SET NULL'), nullable=True),
            sa.Column('change_note', sa.String(500), nullable=True),
            sa.Column('change_version', sa.String(50), nullable=True),
            sa.Column('changed_at', sa.DateTime(), nullable=True, index=True),
        )

    # PG only — SQLite dev DBs store enums as VARCHAR and need nothing here.
    if bind.dialect.name == 'postgresql':
        op.execute("ALTER TYPE notificationtype ADD VALUE IF NOT EXISTS 'FEEDBACK_SUBMITTED'")
        op.execute("ALTER TYPE notificationtype ADD VALUE IF NOT EXISTS 'FEEDBACK_UPDATED'")


def downgrade() -> None:
    op.drop_table('feedback')
    # PG enum values can't be removed without rebuilding the type; the extra
    # values are harmless, so downgrade leaves them in place.
