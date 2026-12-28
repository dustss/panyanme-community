"""route try_count replaces liked; activity/notify kind rename

Revision ID: n6o7p8q9r0s1
Revises: m5n6o7p8q9r0
Create Date: 2026-07-20

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "n6o7p8q9r0s1"
down_revision: Union[str, None] = "m5n6o7p8q9r0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "route_user_interactions",
        sa.Column("try_count", sa.Integer(), nullable=False, server_default="0"),
    )
    op.execute(
        "UPDATE route_user_interactions SET try_count = 1 WHERE liked IS TRUE"
    )
    op.drop_column("route_user_interactions", "liked")
    op.create_check_constraint(
        "ck_route_user_interactions_try_count_nonneg",
        "route_user_interactions",
        "try_count >= 0",
    )

    op.execute(
        "UPDATE user_activity_events SET kind = 'route_tried' WHERE kind = 'route_liked'"
    )
    op.execute(
        "UPDATE user_activity_events SET dedupe_key = "
        "replace(dedupe_key, 'route_liked:', 'route_tried:') "
        "WHERE dedupe_key LIKE 'route_liked:%'"
    )

    op.execute(
        "UPDATE user_notifications SET kind = 'route_tried' WHERE kind = 'route_liked'"
    )
    op.alter_column(
        "user_notification_preferences",
        "allow_route_liked",
        new_column_name="allow_route_tried",
    )


def downgrade() -> None:
    op.alter_column(
        "user_notification_preferences",
        "allow_route_tried",
        new_column_name="allow_route_liked",
    )
    op.execute(
        "UPDATE user_notifications SET kind = 'route_liked' WHERE kind = 'route_tried'"
    )
    op.execute(
        "UPDATE user_activity_events SET dedupe_key = "
        "replace(dedupe_key, 'route_tried:', 'route_liked:') "
        "WHERE dedupe_key LIKE 'route_tried:%'"
    )
    op.execute(
        "UPDATE user_activity_events SET kind = 'route_liked' WHERE kind = 'route_tried'"
    )

    op.drop_constraint(
        "ck_route_user_interactions_try_count_nonneg",
        "route_user_interactions",
        type_="check",
    )
    op.add_column(
        "route_user_interactions",
        sa.Column("liked", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )
    op.execute(
        "UPDATE route_user_interactions SET liked = TRUE WHERE try_count > 0"
    )
    op.drop_column("route_user_interactions", "try_count")
