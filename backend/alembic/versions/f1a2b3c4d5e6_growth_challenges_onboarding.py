"""growth: challenges, favorites, onboarding, achievements, password reset

Revision ID: f1a2b3c4d5e6
Revises: b2c3d4e5f6a7
Create Date: 2026-05-19
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "f1a2b3c4d5e6"
down_revision: Union[str, None] = "b2c3d4e5f6a7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("onboarding_step", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column(
        "users",
        sa.Column("onboarding_completed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "users",
        sa.Column("check_in_streak_days", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column(
        "users",
        sa.Column("last_check_in_utc_date", sa.Date(), nullable=True),
    )

    op.add_column(
        "routes",
        sa.Column("is_beginner_friendly", sa.Boolean(), nullable=False, server_default="false"),
    )
    op.add_column(
        "routes",
        sa.Column(
            "extra_image_urls",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
    )

    op.create_table(
        "user_gym_favorites",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("gym_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["gym_id"], ["gyms.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "gym_id", name="uq_user_gym_favorites_user_gym"),
    )
    op.create_index("ix_user_gym_favorites_user_id", "user_gym_favorites", ["user_id"])
    op.create_index("ix_user_gym_favorites_gym_id", "user_gym_favorites", ["gym_id"])

    op.create_table(
        "gym_challenges",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("gym_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("title", sa.String(length=128), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("challenge_type", sa.String(length=64), nullable=False),
        sa.Column(
            "rules_json",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column("status", sa.String(length=32), nullable=False, server_default="active"),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("xp_reward", sa.Integer(), nullable=False, server_default="50"),
        sa.Column("created_by_user_id", postgresql.UUID(as_uuid=True), nullable=False),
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
        sa.ForeignKeyConstraint(["created_by_user_id"], ["users.id"], ondelete="RESTRICT"),
        sa.ForeignKeyConstraint(["gym_id"], ["gyms.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_gym_challenges_gym_id", "gym_challenges", ["gym_id"])
    op.create_index("ix_gym_challenges_status", "gym_challenges", ["status"])

    op.create_table(
        "gym_challenge_participations",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("challenge_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "progress_json",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column("current_value", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("target_value", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "joined_at",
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
        sa.ForeignKeyConstraint(["challenge_id"], ["gym_challenges.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "user_id",
            "challenge_id",
            name="uq_gym_challenge_participations_user_challenge",
        ),
    )
    op.create_index(
        "ix_gym_challenge_participations_user_id",
        "gym_challenge_participations",
        ["user_id"],
    )
    op.create_index(
        "ix_gym_challenge_participations_challenge_id",
        "gym_challenge_participations",
        ["challenge_id"],
    )

    op.create_table(
        "user_achievements",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("achievement_key", sa.String(length=64), nullable=False),
        sa.Column("title", sa.String(length=128), nullable=False),
        sa.Column("description", sa.String(length=255), nullable=True),
        sa.Column(
            "earned_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "user_id", "achievement_key", name="uq_user_achievements_user_key"
        ),
    )
    op.create_index("ix_user_achievements_user_id", "user_achievements", ["user_id"])

    op.create_table(
        "password_reset_tokens",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("token_hash", sa.String(length=128), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("token_hash"),
    )
    op.create_index(
        "ix_password_reset_tokens_user_id", "password_reset_tokens", ["user_id"]
    )

    for col in (
        "allow_challenge_progress",
        "allow_challenge_ending",
        "allow_challenge_completed",
        "allow_follow_activity",
        "allow_new_follower",
        "allow_check_in_streak",
        "allow_achievement_earned",
    ):
        op.add_column(
            "user_notification_preferences",
            sa.Column(col, sa.Boolean(), nullable=False, server_default="true"),
        )


def downgrade() -> None:
    for col in (
        "allow_achievement_earned",
        "allow_check_in_streak",
        "allow_new_follower",
        "allow_follow_activity",
        "allow_challenge_completed",
        "allow_challenge_ending",
        "allow_challenge_progress",
    ):
        op.drop_column("user_notification_preferences", col)
    op.drop_index("ix_password_reset_tokens_user_id", table_name="password_reset_tokens")
    op.drop_table("password_reset_tokens")
    op.drop_index("ix_user_achievements_user_id", table_name="user_achievements")
    op.drop_table("user_achievements")
    op.drop_index(
        "ix_gym_challenge_participations_challenge_id",
        table_name="gym_challenge_participations",
    )
    op.drop_index(
        "ix_gym_challenge_participations_user_id",
        table_name="gym_challenge_participations",
    )
    op.drop_table("gym_challenge_participations")
    op.drop_index("ix_gym_challenges_status", table_name="gym_challenges")
    op.drop_index("ix_gym_challenges_gym_id", table_name="gym_challenges")
    op.drop_table("gym_challenges")
    op.drop_index("ix_user_gym_favorites_gym_id", table_name="user_gym_favorites")
    op.drop_index("ix_user_gym_favorites_user_id", table_name="user_gym_favorites")
    op.drop_table("user_gym_favorites")
    op.drop_column("routes", "extra_image_urls")
    op.drop_column("routes", "is_beginner_friendly")
    op.drop_column("users", "last_check_in_utc_date")
    op.drop_column("users", "check_in_streak_days")
    op.drop_column("users", "onboarding_completed_at")
    op.drop_column("users", "onboarding_step")
