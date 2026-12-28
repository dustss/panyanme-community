"""gym route_reset_cycle_days: add 45

Revision ID: m5n6o7p8q9r0
Revises: l4m5n6o7p8q9
Create Date: 2026-07-20

"""
from typing import Sequence, Union

from alembic import op

revision: str = "m5n6o7p8q9r0"
down_revision: Union[str, None] = "l4m5n6o7p8q9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE gyms DROP CONSTRAINT IF EXISTS ck_gyms_route_reset_cycle_days"
    )
    op.create_check_constraint(
        "ck_gyms_route_reset_cycle_days",
        "gyms",
        "route_reset_cycle_days IN (15, 30, 45, 60, 90)",
    )


def downgrade() -> None:
    op.execute(
        "UPDATE gyms SET route_reset_cycle_days = 30 WHERE route_reset_cycle_days = 45"
    )
    op.execute(
        "ALTER TABLE gyms DROP CONSTRAINT IF EXISTS ck_gyms_route_reset_cycle_days"
    )
    op.create_check_constraint(
        "ck_gyms_route_reset_cycle_days",
        "gyms",
        "route_reset_cycle_days IN (15, 30, 60, 90)",
    )
