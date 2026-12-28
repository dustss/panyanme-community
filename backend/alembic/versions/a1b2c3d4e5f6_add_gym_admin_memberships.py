"""add gym_admin_memberships (岩馆管理员)

Revision ID: a1b2c3d4e5f6
Revises: e6f7a8b9c0d1
Create Date: 2026-05-13 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "a1b2c3d4e5f6"
down_revision: Union[str, None] = "e6f7a8b9c0d1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "gym_admin_memberships",
        sa.Column("gym_id", sa.UUID(), nullable=False),
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.ForeignKeyConstraint(["gym_id"], ["gyms.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("gym_id", "user_id"),
    )
    op.create_index(
        "ix_gym_admin_memberships_user_id",
        "gym_admin_memberships",
        ["user_id"],
        unique=False,
    )
    op.execute(
        """
        INSERT INTO gym_admin_memberships (gym_id, user_id)
        SELECT id, created_by_user_id FROM gyms
        ON CONFLICT DO NOTHING
        """
    )


def downgrade() -> None:
    op.drop_index("ix_gym_admin_memberships_user_id", table_name="gym_admin_memberships")
    op.drop_table("gym_admin_memberships")
