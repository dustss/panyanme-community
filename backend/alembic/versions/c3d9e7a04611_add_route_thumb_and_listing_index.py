"""add image_thumb_url + composite listing index

- 给 routes 表新增 image_thumb_url（列表页缩略图 URL，上传时生成）
- 老数据 image_thumb_url 暂回填为 image_url，前端不再因为缺字段而崩
- 增加复合索引 (status, created_at DESC) 服务最常见的「仅 active 按时间倒序」首页查询，
  避免在分页时退化为整表 sort

Revision ID: c3d9e7a04611
Revises: f2c4f8a91d3e
Create Date: 2026-05-08 21:30:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "c3d9e7a04611"
down_revision: Union[str, None] = "f2c4f8a91d3e"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "routes",
        sa.Column("image_thumb_url", sa.String(length=512), nullable=True),
    )
    # 老数据没有缩略图 -> 兜底回填，前端再视为「与原图相同」即可
    op.execute("UPDATE routes SET image_thumb_url = image_url WHERE image_thumb_url IS NULL")

    # 首页最常见的查询：WHERE status='active' ORDER BY created_at DESC LIMIT n
    # 复合索引可以让 status 过滤 + 排序一次性走索引，避免 routes 整表扫描后再排序。
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_routes_status_created_at "
        "ON routes (status, created_at DESC)"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_routes_status_created_at")
    op.drop_column("routes", "image_thumb_url")
