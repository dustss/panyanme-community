"""add users.bio (140-char self-introduction)

- 给 users 表新增 bio 字段，长度上限 140 字（VARCHAR 140 在 PG 下按字符计算）
- 老数据保持 NULL，前端显示时会回退为空字符串

Revision ID: b2e4a9c1f7d0
Revises: c3d9e7a04611
Create Date: 2026-05-08 22:50:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "b2e4a9c1f7d0"
down_revision: Union[str, None] = "c3d9e7a04611"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("bio", sa.String(length=140), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("users", "bio")
