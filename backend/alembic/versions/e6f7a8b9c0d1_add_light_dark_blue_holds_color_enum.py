"""add light_blue / dark_blue to holds_color_enum

Revision ID: e6f7a8b9c0d1
Revises: c8e1f4d29a17
Create Date: 2026-05-11
"""

from typing import Sequence, Union

from alembic import op


revision: str = "e6f7a8b9c0d1"
down_revision: Union[str, None] = "c8e1f4d29a17"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # PostgreSQL：枚举值只能追加；Alembic 只执行一次，勿重复跑本 revision
    op.execute("ALTER TYPE holds_color_enum ADD VALUE 'light_blue'")
    op.execute("ALTER TYPE holds_color_enum ADD VALUE 'dark_blue'")


def downgrade() -> None:
    pass
