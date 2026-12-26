"""recount device totals without the model's "not a mosquito" events

Events whose reading says binary_decision = false (or, with no decision,
p_mosq < 0.5) are no longer counted as detections. Recompute every device's
stored total_mosquito_count from the rows, with the same rule as
ANALYSIS_MOSQUITO_EVENT: live, not excluded, not rejected. Data only.

Revision ID: d5e6f7a8b9c0
Revises: c4d5e6f7a8b9
Create Date: 2026-12-25 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op


revision: str = 'd5e6f7a8b9c0'
down_revision: Union[str, Sequence[str], None] = 'c4d5e6f7a8b9'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _recount(rejected_rule: str) -> None:
    op.execute(f"""
        UPDATE devices SET total_mosquito_count = (
            SELECT COUNT(r.id)
            FROM mosquito_events e
            JOIN mosquito_individual_readings r ON r.batch_id = e.id
            WHERE e.device_id = devices.id
              AND e.is_test = false
              AND e.excluded_at IS NULL
              AND NOT ({rejected_rule})
        )
    """)


def upgrade() -> None:
    _recount("r.binary_decision IS false OR (r.binary_decision IS NULL AND r.p_mosq IS NOT NULL AND r.p_mosq < 0.5)")


def downgrade() -> None:
    _recount("false")
