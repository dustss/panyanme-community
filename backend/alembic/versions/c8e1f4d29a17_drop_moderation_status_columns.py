"""drop moderation_status columns/indexes/enum (审核流程下线)

- 站点不再做线路 / 岩馆的人工审核：所有投稿落盘后即对全站可见。
- 移除 gyms.moderation_status 与 routes.moderation_status 两列、关联索引以及枚举类型。
- 完全幂等：列 / 索引 / 枚举不存在时跳过。
- downgrade 反向重建为 NOT NULL DEFAULT 'approved'，并补回原 d4e5f6a8b1c2 / e5a7b1c92f04 创建过的索引。

Revision ID: c8e1f4d29a17
Revises: b7a1c2d3e4f5
Create Date: 2026-05-10 11:30:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision: str = "c8e1f4d29a17"
down_revision: Union[str, None] = "b7a1c2d3e4f5"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = inspect(bind)

    # 索引：先删，避免 drop 列时存在依赖
    op.execute("DROP INDEX IF EXISTS ix_gyms_moderation_status")
    op.execute("DROP INDEX IF EXISTS ix_routes_moderation_status")
    op.execute("DROP INDEX IF EXISTS ix_routes_moderation_created_at")

    route_cols = {c["name"] for c in insp.get_columns("routes")}
    gym_cols = {c["name"] for c in insp.get_columns("gyms")}
    if "moderation_status" in route_cols:
        op.drop_column("routes", "moderation_status")
    if "moderation_status" in gym_cols:
        op.drop_column("gyms", "moderation_status")

    # 枚举类型最后删；上面两列已经不再引用它
    sa.Enum(name="moderation_status_enum").drop(bind, checkfirst=True)


def downgrade() -> None:
    bind = op.get_bind()
    insp = inspect(bind)

    moderation_enum = sa.Enum(
        "approved",
        "pending",
        "rejected",
        name="moderation_status_enum",
    )
    moderation_enum.create(bind, checkfirst=True)

    gym_cols = {c["name"] for c in insp.get_columns("gyms")}
    route_cols = {c["name"] for c in insp.get_columns("routes")}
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
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_routes_moderation_created_at "
        "ON routes (moderation_status, created_at DESC)"
    )
