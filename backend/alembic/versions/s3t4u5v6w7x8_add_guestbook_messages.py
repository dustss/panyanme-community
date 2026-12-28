"""add guestbook_messages for the public wall

Revision ID: s3t4u5v6w7x8
Revises: r2s3t4u5v6w7
Create Date: 2026-08-24
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect
from sqlalchemy.dialects import postgresql


revision: str = "s3t4u5v6w7x8"
down_revision: Union[str, None] = "r2s3t4u5v6w7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = inspect(bind)
    if "guestbook_messages" in insp.get_table_names():
        return

    op.create_table(
        "guestbook_messages",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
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
    op.create_index("ix_guestbook_messages_user_id", "guestbook_messages", ["user_id"])
    op.create_index(
        "ix_guestbook_messages_created_at",
        "guestbook_messages",
        ["created_at"],
    )


def downgrade() -> None:
    bind = op.get_bind()
    insp = inspect(bind)
    if "guestbook_messages" not in insp.get_table_names():
        return
    op.drop_index("ix_guestbook_messages_created_at", table_name="guestbook_messages")
    op.drop_index("ix_guestbook_messages_user_id", table_name="guestbook_messages")
    op.drop_table("guestbook_messages")
