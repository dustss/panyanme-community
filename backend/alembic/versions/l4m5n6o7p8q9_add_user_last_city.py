"""add user last_city presence fields

Revision ID: l4m5n6o7p8q9
Revises: k3l4m5n6o7p8
Create Date: 2026-07-15

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "l4m5n6o7p8q9"
down_revision: Union[str, None] = "k3l4m5n6o7p8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("users", sa.Column("last_city", sa.String(length=64), nullable=True))
    op.add_column(
        "users",
        sa.Column("last_city_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_users_last_city", "users", ["last_city"], unique=False)
    op.create_index(
        "ix_users_last_city_at",
        "users",
        ["last_city", "last_city_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_users_last_city_at", table_name="users")
    op.drop_index("ix_users_last_city", table_name="users")
    op.drop_column("users", "last_city_at")
    op.drop_column("users", "last_city")
