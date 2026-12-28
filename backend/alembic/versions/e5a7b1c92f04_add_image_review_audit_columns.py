"""add image review audit columns to routes

- 给 routes 表新增 image_review_score (float?) + image_review_model_version (varchar(64)?)
- 这两列由 bouldering.dusts.me 的 CLIP 评分接口写入，仅作审计回溯，不参与列表查询；
  路线的可见性 / pending 队列继续由现有的 moderation_status 决定。
- 索引：(moderation_status, created_at DESC) 服务 admin 「待审核线路」分页。
  老 moderation_status 的单列索引仍在 (d4e5f6a8b1c2) — 保留，不删。
- 完全幂等：若列 / 索引已存在则跳过。

Revision ID: e5a7b1c92f04
Revises: d4e5f6a8b1c2
Create Date: 2026-05-09 09:30:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision: str = "e5a7b1c92f04"
down_revision: Union[str, None] = "d4e5f6a8b1c2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = inspect(bind)
    cols = {c["name"] for c in insp.get_columns("routes")}
    if "image_review_score" not in cols:
        op.add_column(
            "routes",
            sa.Column("image_review_score", sa.Float(), nullable=True),
        )
    if "image_review_model_version" not in cols:
        op.add_column(
            "routes",
            sa.Column("image_review_model_version", sa.String(length=64), nullable=True),
        )

    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_routes_moderation_created_at "
        "ON routes (moderation_status, created_at DESC)"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_routes_moderation_created_at")
    bind = op.get_bind()
    insp = inspect(bind)
    cols = {c["name"] for c in insp.get_columns("routes")}
    if "image_review_model_version" in cols:
        op.drop_column("routes", "image_review_model_version")
    if "image_review_score" in cols:
        op.drop_column("routes", "image_review_score")
