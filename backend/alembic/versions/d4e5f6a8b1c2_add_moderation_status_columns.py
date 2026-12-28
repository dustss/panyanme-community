"""add moderation_status to gyms and routes (idempotent)

Revision ID: d4e5f6a8b1c2
Revises: d4e8b2c3a091
Create Date: 2026-05-09 12:00:00

若数据库已由其他分支迁移过相应列，本脚本跳过（适配回档后 alembic 与库不一致）。
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision: str = "d4e5f6a8b1c2"
down_revision: Union[str, None] = "d4e8b2c3a091"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = inspect(bind)
    gym_cols = {c["name"] for c in insp.get_columns("gyms")}
    route_cols = {c["name"] for c in insp.get_columns("routes")}
    if "moderation_status" in gym_cols and "moderation_status" in route_cols:
        op.execute(
            "CREATE INDEX IF NOT EXISTS ix_gyms_moderation_status "
            "ON gyms (moderation_status)"
        )
        op.execute(
            "CREATE INDEX IF NOT EXISTS ix_routes_moderation_status "
            "ON routes (moderation_status)"
        )
        return

    moderation_enum = sa.Enum(
        "approved",
        "pending",
        "rejected",
        name="moderation_status_enum",
    )
    moderation_enum.create(bind, checkfirst=True)

    if "moderation_status" not in gym_cols:
        op.add_column(
            "gyms",
            sa.Column(
                "moderation_status",
                moderation_enum,
                nullable=False,
                server_default="approved",
            ),
        )
        op.alter_column("gyms", "moderation_status", server_default=None)
    if "moderation_status" not in route_cols:
        op.add_column(
            "routes",
            sa.Column(
                "moderation_status",
                moderation_enum,
                nullable=False,
                server_default="approved",
            ),
        )
        op.alter_column("routes", "moderation_status", server_default=None)

    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_gyms_moderation_status "
        "ON gyms (moderation_status)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_routes_moderation_status "
        "ON routes (moderation_status)"
    )


def downgrade() -> None:
    bind = op.get_bind()
    insp = inspect(bind)
    op.execute("DROP INDEX IF EXISTS ix_gyms_moderation_status")
    op.execute("DROP INDEX IF EXISTS ix_routes_moderation_status")
    route_cols = {c["name"] for c in insp.get_columns("routes")}
    gym_cols = {c["name"] for c in insp.get_columns("gyms")}
    if "moderation_status" in route_cols:
        op.drop_column("routes", "moderation_status")
    if "moderation_status" in gym_cols:
        op.drop_column("gyms", "moderation_status")
    sa.Enum(name="moderation_status_enum").drop(bind, checkfirst=True)
