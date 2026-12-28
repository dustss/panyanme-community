"""add pg_trgm indexes

Revision ID: f2c4f8a91d3e
Revises: a11a761d0670
Create Date: 2026-05-08 15:34:00

"""
from typing import Sequence, Union

from alembic import op


revision: str = "f2c4f8a91d3e"
down_revision: Union[str, None] = "a11a761d0670"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Enable trigram extension for ILIKE/search acceleration.
    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")

    # Query pattern from /api/routes search: title/gym name/setter/holds_color.
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_routes_title_trgm ON routes USING gin (title gin_trgm_ops)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_routes_setter_name_trgm ON routes USING gin (setter_name gin_trgm_ops)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_gyms_name_trgm ON gyms USING gin (name gin_trgm_ops)"
    )
    # NOTE: holds_color is an enum with small cardinality (see holds_color_enum);
    # a trigram index on enum::text cannot be created due immutability rules,
    # and the practical benefit here is minimal, so we skip it.


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_gyms_name_trgm")
    op.execute("DROP INDEX IF EXISTS ix_routes_setter_name_trgm")
    op.execute("DROP INDEX IF EXISTS ix_routes_title_trgm")
    # Keep extension to avoid impacting other objects that may rely on it.
