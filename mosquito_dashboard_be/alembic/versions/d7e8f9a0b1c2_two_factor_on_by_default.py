"""2FA on by default: every existing account is switched on, and new accounts
start with it on. Each user can still turn it off in their profile, and a super
admin can still switch 2FA off for the whole app.

Revision ID: d7e8f9a0b1c2
Revises: 0dacfbd3afb3
Create Date: 2026-12-27 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'd7e8f9a0b1c2'
down_revision: Union[str, Sequence[str], None] = '0dacfbd3afb3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.alter_column('users', 'two_factor_enabled', server_default=sa.text('true'))
    op.execute("UPDATE users SET two_factor_enabled = true")


def downgrade() -> None:
    # Only the default goes back; who had it on before is not recoverable.
    op.alter_column('users', 'two_factor_enabled', server_default=sa.text('false'))
