"""dedupe climbing plans and add active slot unique index

Revision ID: e8f9a0b1c2d3
Revises: e7f8a9b0c1d3
Create Date: 2026-05-30
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "e8f9a0b1c2d3"
down_revision: Union[str, None] = "e7f8a9b0c1d3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        sa.text(
            """
            DELETE FROM climbing_plans
            WHERE id IN (
                SELECT id FROM (
                    SELECT id,
                           ROW_NUMBER() OVER (
                               PARTITION BY user_id, gym_id, plan_date, time_slot
                               ORDER BY created_at ASC, id ASC
                           ) AS rn
                    FROM climbing_plans
                    WHERE status = 'active' AND time_slot != 'custom'
                ) ranked
                WHERE rn > 1
            )
            """
        )
    )
    op.create_index(
        "uq_climbing_plans_user_gym_date_slot_active",
        "climbing_plans",
        ["user_id", "gym_id", "plan_date", "time_slot"],
        unique=True,
        postgresql_where=sa.text("status = 'active' AND time_slot != 'custom'"),
    )


def downgrade() -> None:
    op.drop_index(
        "uq_climbing_plans_user_gym_date_slot_active",
        table_name="climbing_plans",
    )
