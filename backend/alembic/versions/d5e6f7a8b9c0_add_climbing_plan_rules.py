"""add climbing_plan_rules and plan rule_id

Revision ID: d5e6f7a8b9c0
Revises: c4d5e6f7a8b9
Create Date: 2026-05-29
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "d5e6f7a8b9c0"
down_revision: Union[str, None] = "c4d5e6f7a8b9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "climbing_plan_rules",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column("gym_id", sa.UUID(), nullable=False),
        sa.Column("weekday", sa.Integer(), nullable=False),
        sa.Column("time_slot", sa.String(length=32), nullable=False),
        sa.Column("note", sa.String(length=140), nullable=True),
        sa.Column("visibility", sa.String(length=16), nullable=False, server_default="public"),
        sa.Column("weeks_ahead", sa.Integer(), nullable=False, server_default="4"),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("last_generated_through", sa.Date(), nullable=True),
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
    )
    op.create_index("ix_climbing_plan_rules_user_id", "climbing_plan_rules", ["user_id"])
    op.create_index("ix_climbing_plan_rules_gym_id", "climbing_plan_rules", ["gym_id"])
    op.create_index("ix_climbing_plan_rules_weekday", "climbing_plan_rules", ["weekday"])

    op.add_column(
        "climbing_plans",
        sa.Column("rule_id", sa.UUID(), nullable=True),
    )
    op.create_foreign_key(
        "fk_climbing_plans_rule_id",
        "climbing_plans",
        "climbing_plan_rules",
        ["rule_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_index("ix_climbing_plans_rule_id", "climbing_plans", ["rule_id"])
    op.create_index(
        "uq_climbing_plans_rule_date",
        "climbing_plans",
        ["rule_id", "plan_date"],
        unique=True,
        postgresql_where=sa.text("rule_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("uq_climbing_plans_rule_date", table_name="climbing_plans")
    op.drop_index("ix_climbing_plans_rule_id", table_name="climbing_plans")
    op.drop_constraint("fk_climbing_plans_rule_id", "climbing_plans", type_="foreignkey")
    op.drop_column("climbing_plans", "rule_id")
    op.drop_index("ix_climbing_plan_rules_weekday", table_name="climbing_plan_rules")
    op.drop_index("ix_climbing_plan_rules_gym_id", table_name="climbing_plan_rules")
    op.drop_index("ix_climbing_plan_rules_user_id", table_name="climbing_plan_rules")
    op.drop_table("climbing_plan_rules")
