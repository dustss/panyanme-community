"""add site_runtime_settings singleton

Revision ID: k3l4m5n6o7p8
Revises: j2k3l4m5n6o7
Create Date: 2026-07-06

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "k3l4m5n6o7p8"
down_revision: Union[str, None] = "j2k3l4m5n6o7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "site_runtime_settings",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column(
            "image_guard_enabled",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
        sa.CheckConstraint("id = 1", name="ck_site_runtime_settings_singleton"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.execute(
        sa.text(
            "INSERT INTO site_runtime_settings (id, image_guard_enabled) VALUES (1, true)"
        )
    )


def downgrade() -> None:
    op.drop_table("site_runtime_settings")
