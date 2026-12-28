"""gym route_reset_cycle_days: add 15, remove 120, default 30

Revision ID: g8h9i0j1k2l3
Revises: e8f9a0b1c2d3
Create Date: 2026-06-03

"""
from typing import Sequence, Union

from alembic import op

revision: str = "g8h9i0j1k2l3"
down_revision: Union[str, None] = "e8f9a0b1c2d3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        "UPDATE gyms SET route_reset_cycle_days = 90 WHERE route_reset_cycle_days = 120"
    )
    op.execute(
        "ALTER TABLE gyms DROP CONSTRAINT IF EXISTS ck_gyms_route_reset_cycle_days"
    )
    op.execute(
        "ALTER TABLE gyms ALTER COLUMN route_reset_cycle_days SET DEFAULT 30"
    )
    op.create_check_constraint(
        "ck_gyms_route_reset_cycle_days",
        "gyms",
        "route_reset_cycle_days IN (15, 30, 60, 90)",
    )


def downgrade() -> None:
    op.execute(
        "UPDATE gyms SET route_reset_cycle_days = 30 WHERE route_reset_cycle_days = 15"
    )
    op.execute(
        "ALTER TABLE gyms DROP CONSTRAINT IF EXISTS ck_gyms_route_reset_cycle_days"
    )
    op.execute(
        "ALTER TABLE gyms ALTER COLUMN route_reset_cycle_days SET DEFAULT 90"
    )
    op.create_check_constraint(
        "ck_gyms_route_reset_cycle_days",
        "gyms",
        "route_reset_cycle_days IN (30, 60, 90, 120)",
    )
