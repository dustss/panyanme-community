"""add gym check-ins, user activity events, user follows

Revision ID: b2c3d4e5f6a7
Revises: a1b2c3d90001
Create Date: 2026-05-18
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB, UUID


revision: str = "b2c3d4e5f6a7"
down_revision: Union[str, None] = "a1b2c3d90001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "gym_check_ins",
        sa.Column("id", UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", UUID(as_uuid=True), nullable=False),
        sa.Column("gym_id", UUID(as_uuid=True), nullable=False),
        sa.Column(
            "checked_in_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column("utc_date", sa.Date(), nullable=False),
        sa.Column("client_latitude", sa.Numeric(9, 6), nullable=True),
        sa.Column("client_longitude", sa.Numeric(9, 6), nullable=True),
        sa.Column("distance_m", sa.Numeric(8, 2), nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["gym_id"], ["gyms.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "user_id",
            "gym_id",
            "utc_date",
            name="uq_gym_check_ins_user_gym_utc_date",
        ),
    )
    op.create_index("ix_gym_check_ins_user_id", "gym_check_ins", ["user_id"])
    op.create_index("ix_gym_check_ins_gym_id", "gym_check_ins", ["gym_id"])
    op.create_index("ix_gym_check_ins_utc_date", "gym_check_ins", ["utc_date"])
    op.create_index(
        "ix_gym_check_ins_gym_checked_in_at",
        "gym_check_ins",
        ["gym_id", "checked_in_at"],
    )

    op.create_table(
        "user_activity_events",
        sa.Column("id", UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", UUID(as_uuid=True), nullable=False),
        sa.Column("kind", sa.String(length=32), nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("payload", JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("dedupe_key", sa.String(length=256), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "user_id",
            "dedupe_key",
            name="uq_user_activity_events_user_dedupe",
        ),
    )
    op.create_index(
        "ix_user_activity_events_user_id", "user_activity_events", ["user_id"]
    )
    op.create_index("ix_user_activity_events_kind", "user_activity_events", ["kind"])
    op.create_index(
        "ix_user_activity_events_occurred_at",
        "user_activity_events",
        ["occurred_at"],
    )

    op.create_table(
        "user_follows",
        sa.Column("follower_id", UUID(as_uuid=True), nullable=False),
        sa.Column("following_id", UUID(as_uuid=True), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "follower_id != following_id",
            name="ck_user_follows_not_self",
        ),
        sa.ForeignKeyConstraint(["follower_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["following_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("follower_id", "following_id"),
    )
    op.create_index(
        "ix_user_follows_following_id", "user_follows", ["following_id"]
    )

    # 历史互动回填活动时间轴
    op.execute(
        sa.text(
            """
            INSERT INTO user_activity_events (id, user_id, kind, occurred_at, payload, dedupe_key)
            SELECT
                gen_random_uuid(),
                rui.user_id,
                'route_completed',
                rui.updated_at,
                jsonb_build_object(
                    'route_id', rui.route_id::text,
                    'route_title', r.title,
                    'gym_id', r.gym_id::text,
                    'gym_name', g.name,
                    'gym_city', g.city
                ),
                'route_completed:' || rui.route_id::text
            FROM route_user_interactions rui
            JOIN routes r ON r.id = rui.route_id
            JOIN gyms g ON g.id = r.gym_id
            WHERE rui.completed = true
            ON CONFLICT ON CONSTRAINT uq_user_activity_events_user_dedupe DO NOTHING
            """
        )
    )
    op.execute(
        sa.text(
            """
            INSERT INTO user_activity_events (id, user_id, kind, occurred_at, payload, dedupe_key)
            SELECT
                gen_random_uuid(),
                rui.user_id,
                'route_liked',
                rui.updated_at,
                jsonb_build_object(
                    'route_id', rui.route_id::text,
                    'route_title', r.title,
                    'gym_id', r.gym_id::text,
                    'gym_name', g.name,
                    'gym_city', g.city
                ),
                'route_liked:' || rui.route_id::text
            FROM route_user_interactions rui
            JOIN routes r ON r.id = rui.route_id
            JOIN gyms g ON g.id = r.gym_id
            WHERE rui.liked = true
              AND r.created_by_user_id != rui.user_id
            ON CONFLICT ON CONSTRAINT uq_user_activity_events_user_dedupe DO NOTHING
            """
        )
    )
    op.execute(
        sa.text(
            """
            INSERT INTO user_activity_events (id, user_id, kind, occurred_at, payload, dedupe_key)
            SELECT
                gen_random_uuid(),
                rui.user_id,
                'route_beta',
                rui.updated_at,
                jsonb_build_object(
                    'route_id', rui.route_id::text,
                    'route_title', r.title,
                    'gym_id', r.gym_id::text,
                    'gym_name', g.name,
                    'gym_city', g.city
                ),
                'route_beta:' || rui.route_id::text
            FROM route_user_interactions rui
            JOIN routes r ON r.id = rui.route_id
            JOIN gyms g ON g.id = r.gym_id
            WHERE rui.comment IS NOT NULL
              AND length(trim(rui.comment)) > 0
              AND r.created_by_user_id != rui.user_id
            ON CONFLICT ON CONSTRAINT uq_user_activity_events_user_dedupe DO NOTHING
            """
        )
    )


def downgrade() -> None:
    op.drop_index("ix_user_follows_following_id", table_name="user_follows")
    op.drop_table("user_follows")
    op.drop_index("ix_user_activity_events_occurred_at", table_name="user_activity_events")
    op.drop_index("ix_user_activity_events_kind", table_name="user_activity_events")
    op.drop_index("ix_user_activity_events_user_id", table_name="user_activity_events")
    op.drop_table("user_activity_events")
    op.drop_index("ix_gym_check_ins_gym_checked_in_at", table_name="gym_check_ins")
    op.drop_index("ix_gym_check_ins_utc_date", table_name="gym_check_ins")
    op.drop_index("ix_gym_check_ins_gym_id", table_name="gym_check_ins")
    op.drop_index("ix_gym_check_ins_user_id", table_name="gym_check_ins")
    op.drop_table("gym_check_ins")
