"""add beta_share_votes

Revision ID: i0j1k2l3m4n5
Revises: h9i0j1k2l3m4
Create Date: 2026-06-05

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "i0j1k2l3m4n5"
down_revision: Union[str, None] = "h9i0j1k2l3m4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "beta_share_votes",
        sa.Column("route_id", sa.UUID(), nullable=False),
        sa.Column("beta_author_user_id", sa.UUID(), nullable=False),
        sa.Column("voter_user_id", sa.UUID(), nullable=False),
        sa.Column("vote", sa.SmallInteger(), nullable=False),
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
        sa.ForeignKeyConstraint(["beta_author_user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["route_id"], ["routes.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["voter_user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint(
            "route_id", "beta_author_user_id", "voter_user_id", name="pk_beta_share_votes"
        ),
        sa.CheckConstraint("vote IN (-1, 1)", name="ck_beta_share_votes_vote"),
    )
    op.create_index(
        "ix_beta_share_votes_route_author",
        "beta_share_votes",
        ["route_id", "beta_author_user_id"],
        unique=False,
    )
    op.create_index(
        "ix_beta_share_votes_voter_user_id",
        "beta_share_votes",
        ["voter_user_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_beta_share_votes_voter_user_id", table_name="beta_share_votes")
    op.drop_index("ix_beta_share_votes_route_author", table_name="beta_share_votes")
    op.drop_table("beta_share_votes")
