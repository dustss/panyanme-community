"""add route source images for ML training pairs

- source_image_url / source_image_thumb_url：裁切后的岩壁参考图（岩点标注前，无高亮叠图）
- image_url / image_thumb_url：岩点高亮后的线路主图（展示用）
- 老数据两列均为 NULL，不影响现有列表与详情展示。

Revision ID: f7e8a9b0c1d2
Revises: c3d4e5f6a7b8
Create Date: 2026-05-15
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision: str = "f7e8a9b0c1d2"
down_revision: Union[str, None] = "c3d4e5f6a7b8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = inspect(bind)
    cols = {c["name"] for c in insp.get_columns("routes")}
    if "source_image_url" not in cols:
        op.add_column(
            "routes",
            sa.Column("source_image_url", sa.String(length=512), nullable=True),
        )
    if "source_image_thumb_url" not in cols:
        op.add_column(
            "routes",
            sa.Column("source_image_thumb_url", sa.String(length=512), nullable=True),
        )


def downgrade() -> None:
    bind = op.get_bind()
    insp = inspect(bind)
    cols = {c["name"] for c in insp.get_columns("routes")}
    if "source_image_thumb_url" in cols:
        op.drop_column("routes", "source_image_thumb_url")
    if "source_image_url" in cols:
        op.drop_column("routes", "source_image_url")
