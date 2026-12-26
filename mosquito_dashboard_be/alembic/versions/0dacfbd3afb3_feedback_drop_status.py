"""feedback: drop status and change-log columns — feedback is now send-and-read
only (no statuses, no "You said, we did").

Revision ID: 0dacfbd3afb3
Revises: b2c3d4e5f6a7
Create Date: 2026-12-26 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '0dacfbd3afb3'
down_revision: Union[str, Sequence[str], None] = 'b2c3d4e5f6a7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

COLUMNS = ('status', 'status_updated_at', 'status_updated_by_user_id',
           'change_note', 'change_version', 'changed_at')


def upgrade() -> None:
    existing = {c['name'] for c in sa.inspect(op.get_bind()).get_columns('feedback')}
    for name in COLUMNS:
        if name in existing:  # a fresh DB built by create_all never had them
            op.drop_column('feedback', name)


def downgrade() -> None:
    # Statuses dropped on upgrade are not recoverable: every row comes back NEW.
    op.add_column('feedback', sa.Column('status', sa.String(20), nullable=False,
                                        server_default='NEW'))
    op.create_index('ix_feedback_status', 'feedback', ['status'])
    op.add_column('feedback', sa.Column('status_updated_at', sa.DateTime(), nullable=True))
    op.add_column('feedback', sa.Column('status_updated_by_user_id', sa.Integer(),
                                        sa.ForeignKey('users.id', ondelete='SET NULL'), nullable=True))
    op.add_column('feedback', sa.Column('change_note', sa.String(500), nullable=True))
    op.add_column('feedback', sa.Column('change_version', sa.String(50), nullable=True))
    op.add_column('feedback', sa.Column('changed_at', sa.DateTime(), nullable=True))
    op.create_index('ix_feedback_changed_at', 'feedback', ['changed_at'])
