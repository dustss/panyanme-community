"""gyms: unique name and unique latitude+longitude

Revision ID: h9i0j1k2l3m4
Revises: g8h9i0j1k2l3
Create Date: 2026-06-03

"""
from typing import Sequence, Union

from alembic import op

revision: str = "h9i0j1k2l3m4"
down_revision: Union[str, None] = "g8h9i0j1k2l3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_index("uq_gyms_name", "gyms", ["name"], unique=True)
    op.create_index(
        "uq_gyms_latitude_longitude",
        "gyms",
        ["latitude", "longitude"],
        unique=True,
        postgresql_where="latitude IS NOT NULL AND longitude IS NOT NULL",
    )


def downgrade() -> None:
    op.drop_index("uq_gyms_latitude_longitude", table_name="gyms")
    op.drop_index("uq_gyms_name", table_name="gyms")
