"""add gym route_reset_cycle_days for auto route retirement

Revision ID: b7a1c2d3e4f5
Revises: f9c0d1e2a3b4
Create Date: 2026-05-09 16:20:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision: str = "b7a1c2d3e4f5"
down_revision: Union[str, None] = "f9c0d1e2a3b4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = inspect(bind)
    cols = {c["name"] for c in insp.get_columns("gyms")}

    if "route_reset_cycle_days" not in cols:
        op.add_column(
            "gyms",
            sa.Column(
                "route_reset_cycle_days",
                sa.Integer(),
                nullable=False,
                server_default="90",
            ),
        )

    op.execute(
        "ALTER TABLE gyms DROP CONSTRAINT IF EXISTS ck_gyms_route_reset_cycle_days"
    )
    op.create_check_constraint(
        "ck_gyms_route_reset_cycle_days",
        "gyms",
        "route_reset_cycle_days IN (30, 60, 90, 120)",
    )


def downgrade() -> None:
    bind = op.get_bind()
    insp = inspect(bind)
    cols = {c["name"] for c in insp.get_columns("gyms")}
    op.execute(
        "ALTER TABLE gyms DROP CONSTRAINT IF EXISTS ck_gyms_route_reset_cycle_days"
    )
    if "route_reset_cycle_days" in cols:
        op.drop_column("gyms", "route_reset_cycle_days")
