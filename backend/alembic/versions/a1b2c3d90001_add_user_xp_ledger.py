"""add user xp_total cosmetics and user_xp_events ledger

Revision ID: a1b2c3d90001
Revises: f7e8a9b0c1d2
Create Date: 2026-05-16
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB, UUID


revision: str = "a1b2c3d90001"
down_revision: Union[str, None] = "f7e8a9b0c1d2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("xp_total", sa.BigInteger(), nullable=False, server_default="0"),
    )
    op.add_column(
        "users",
        sa.Column("equipped_avatar_frame_key", sa.String(length=64), nullable=True),
    )
    op.add_column(
        "users",
        sa.Column("equipped_title_prefix_key", sa.String(length=64), nullable=True),
    )
    op.add_column(
        "users",
        sa.Column(
            "unlocked_cosmetic_keys",
            JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
    )
    op.create_check_constraint("ck_users_xp_total_non_negative", "users", "xp_total >= 0")

    op.create_table(
        "user_xp_events",
        sa.Column("id", UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", UUID(as_uuid=True), nullable=False),
        sa.Column("action", sa.String(length=64), nullable=False),
        sa.Column("dedupe_key", sa.String(length=256), nullable=False),
        sa.Column("xp_delta", sa.Integer(), nullable=False),
        sa.Column("ref_route_id", UUID(as_uuid=True), nullable=True),
        sa.Column("ref_gym_id", UUID(as_uuid=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["ref_route_id"], ["routes.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["ref_gym_id"], ["gyms.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "dedupe_key", name="uq_user_xp_events_user_dedupe"),
    )
    op.create_index(
        op.f("ix_user_xp_events_user_id"), "user_xp_events", ["user_id"], unique=False
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_user_xp_events_user_id"), table_name="user_xp_events")
    op.drop_table("user_xp_events")
    op.drop_constraint("ck_users_xp_total_non_negative", "users", type_="check")
    op.drop_column("users", "unlocked_cosmetic_keys")
    op.drop_column("users", "equipped_title_prefix_key")
    op.drop_column("users", "equipped_avatar_frame_key")
    op.drop_column("users", "xp_total")
