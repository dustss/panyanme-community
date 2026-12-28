"""remove gym_admin_memberships for site admin users

Revision ID: f1a2b3c4d5e7
Revises: f1a2b3c4d5e6
Create Date: 2026-05-22

"""
from typing import Sequence, Union

from alembic import op

revision: str = "f1a2b3c4d5e7"
down_revision: Union[str, None] = "f1a2b3c4d5e6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        DELETE FROM gym_admin_memberships m
        USING users u
        WHERE m.user_id = u.id AND u.role = 'admin'
        """
    )


def downgrade() -> None:
    pass
