"""add climbing_plans table and plan notification prefs

Revision ID: c4d5e6f7a8b9
Revises: b1c2d3e4f5a6
Create Date: 2026-05-29
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "c4d5e6f7a8b9"
down_revision: Union[str, None] = "b1c2d3e4f5a6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "climbing_plans",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column("gym_id", sa.UUID(), nullable=False),
        sa.Column("plan_date", sa.Date(), nullable=False),
        sa.Column("time_slot", sa.String(length=16), nullable=False),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("note", sa.String(length=140), nullable=True),
        sa.Column("visibility", sa.String(length=16), nullable=False, server_default="public"),
        sa.Column("share_token", sa.String(length=64), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False, server_default="active"),
        sa.Column("plan_group_id", sa.UUID(), nullable=True),
        sa.Column("reminder_sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["gym_id"], ["gyms.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("share_token", name="uq_climbing_plans_share_token"),
    )
    op.create_index("ix_climbing_plans_user_id", "climbing_plans", ["user_id"])
    op.create_index("ix_climbing_plans_gym_id", "climbing_plans", ["gym_id"])
    op.create_index("ix_climbing_plans_plan_date", "climbing_plans", ["plan_date"])
    op.create_index("ix_climbing_plans_time_slot", "climbing_plans", ["time_slot"])
    op.create_index("ix_climbing_plans_visibility", "climbing_plans", ["visibility"])
    op.create_index("ix_climbing_plans_status", "climbing_plans", ["status"])
    op.create_index("ix_climbing_plans_plan_group_id", "climbing_plans", ["plan_group_id"])
    op.create_index(
        "ix_climbing_plans_gym_date_slot_status",
        "climbing_plans",
        ["gym_id", "plan_date", "time_slot", "status"],
    )

    op.add_column(
        "user_notification_preferences",
        sa.Column(
            "allow_plan_overlap",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
    )
    op.add_column(
        "user_notification_preferences",
        sa.Column(
            "allow_plan_reminder",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
    )


def downgrade() -> None:
    op.drop_column("user_notification_preferences", "allow_plan_reminder")
    op.drop_column("user_notification_preferences", "allow_plan_overlap")
    op.drop_index("ix_climbing_plans_gym_date_slot_status", table_name="climbing_plans")
    op.drop_index("ix_climbing_plans_plan_group_id", table_name="climbing_plans")
    op.drop_index("ix_climbing_plans_status", table_name="climbing_plans")
    op.drop_index("ix_climbing_plans_visibility", table_name="climbing_plans")
    op.drop_index("ix_climbing_plans_time_slot", table_name="climbing_plans")
    op.drop_index("ix_climbing_plans_plan_date", table_name="climbing_plans")
    op.drop_index("ix_climbing_plans_gym_id", table_name="climbing_plans")
    op.drop_index("ix_climbing_plans_user_id", table_name="climbing_plans")
    op.drop_table("climbing_plans")
