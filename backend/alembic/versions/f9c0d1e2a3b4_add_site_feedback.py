"""add site_feedback table for user issue reports

Revision ID: f9c0d1e2a3b4
Revises: e5a7b1c92f04
Create Date: 2026-05-09 12:00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect
from sqlalchemy.dialects import postgresql


revision: str = "f9c0d1e2a3b4"
down_revision: Union[str, None] = "e5a7b1c92f04"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = inspect(bind)
    if "site_feedback" in insp.get_table_names():
        return

    # 先创建 PostgreSQL ENUM；表里必须用 create_type=False，否则 SQLAlchemy 在建表时再跑一遍 CREATE TYPE 会报错。
    fb_status_named = postgresql.ENUM(
        "open",
        "resolved",
        name="site_feedback_status_enum",
        create_type=True,
    )
    fb_status_named.create(bind, checkfirst=True)

    fb_status_column = postgresql.ENUM(
        "open",
        "resolved",
        name="site_feedback_status_enum",
        create_type=False,
    )

    op.create_table(
        "site_feedback",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("category", sa.String(length=32), nullable=True),
        sa.Column("subject", sa.String(length=200), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column(
            "status",
            fb_status_column,
            nullable=False,
            server_default="open",
        ),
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
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_site_feedback_user_id", "site_feedback", ["user_id"])
    op.create_index("ix_site_feedback_status", "site_feedback", ["status"])
    op.alter_column("site_feedback", "status", server_default=None)


def downgrade() -> None:
    bind = op.get_bind()
    insp = inspect(bind)
    if "site_feedback" not in insp.get_table_names():
        return
    op.drop_index("ix_site_feedback_status", table_name="site_feedback")
    op.drop_index("ix_site_feedback_user_id", table_name="site_feedback")
    op.drop_table("site_feedback")
    sa.Enum(name="site_feedback_status_enum").drop(bind, checkfirst=True)
