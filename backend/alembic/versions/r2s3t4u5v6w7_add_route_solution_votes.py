"""add route_solution_votes for brain solution like/dislike

Revision ID: r2s3t4u5v6w7
Revises: q1r2s3t4u5v6
Create Date: 2026-08-02 10:30:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "r2s3t4u5v6w7"
down_revision: Union[str, None] = "q1r2s3t4u5v6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "route_solution_votes",
        sa.Column("solution_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("voter_user_id", postgresql.UUID(as_uuid=True), nullable=False),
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
        sa.ForeignKeyConstraint(
            ["solution_id"], ["route_solutions.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["voter_user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("solution_id", "voter_user_id"),
    )
    op.create_index(
        "ix_route_solution_votes_voter_user_id",
        "route_solution_votes",
        ["voter_user_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(
        "ix_route_solution_votes_voter_user_id", table_name="route_solution_votes"
    )
    op.drop_table("route_solution_votes")
