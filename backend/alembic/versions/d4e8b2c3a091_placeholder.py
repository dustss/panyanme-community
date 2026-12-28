"""Placeholder for revision present in DB but dropped from repo history.

数据库可能仍记录此 revision（回档代码后脚本丢失）。空操作以保持 Alembic 链连续。
"""

from typing import Sequence, Union

from alembic import op


revision: str = "d4e8b2c3a091"
down_revision: Union[str, None] = "b2e4a9c1f7d0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
