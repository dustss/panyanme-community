"""add brain solution feasibility/stability/intensity scores

Revision ID: q1r2s3t4u5v6
Revises: p0q1r2s3t4u5
Create Date: 2026-08-02 10:20:00.000000

手写迁移：给 route_solutions 增加三项估算分，供揭晓页排序。
旧解法分数可空，读取时懒计算回填。
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "q1r2s3t4u5v6"
down_revision: Union[str, None] = "p0q1r2s3t4u5"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "route_solutions",
        sa.Column("feasibility_score", sa.Integer(), nullable=True),
    )
    op.add_column(
        "route_solutions",
        sa.Column("stability_score", sa.Integer(), nullable=True),
    )
    op.add_column(
        "route_solutions",
        sa.Column("intensity_score", sa.Integer(), nullable=True),
    )
    op.create_index(
        "ix_route_solutions_route_feasibility",
        "route_solutions",
        ["route_id", "feasibility_score"],
        unique=False,
    )
    op.create_index(
        "ix_route_solutions_route_stability",
        "route_solutions",
        ["route_id", "stability_score"],
        unique=False,
    )
    op.create_index(
        "ix_route_solutions_route_intensity",
        "route_solutions",
        ["route_id", "intensity_score"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_route_solutions_route_intensity", table_name="route_solutions")
    op.drop_index("ix_route_solutions_route_stability", table_name="route_solutions")
    op.drop_index("ix_route_solutions_route_feasibility", table_name="route_solutions")
    op.drop_column("route_solutions", "intensity_score")
    op.drop_column("route_solutions", "stability_score")
    op.drop_column("route_solutions", "feasibility_score")
