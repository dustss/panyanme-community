"""add route_holds and route_solutions for brain-climbing

Revision ID: c2e67da46cff
Revises: n6o7p8q9r0s1
Create Date: 2026-08-01 16:05:01.823908

手写而非 autogenerate：本地库与迁移链存在历史漂移，autogenerate 会误判并删除
`uq_gyms_name`、trigram 搜索索引等由裸 SQL 建立、模型中未声明的对象。此处只保留本次改动。
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "c2e67da46cff"
down_revision: Union[str, None] = "n6o7p8q9r0s1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    hold_role = postgresql.ENUM(
        "normal", "start", "finish", name="hold_role_enum", create_type=False
    )
    hold_source = postgresql.ENUM(
        "sam", "recovered", "manual", name="hold_source_enum", create_type=False
    )
    hold_role.create(op.get_bind(), checkfirst=True)
    hold_source.create(op.get_bind(), checkfirst=True)

    op.create_table(
        "route_holds",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("route_id", sa.UUID(), nullable=False),
        sa.Column("ordinal", sa.Integer(), nullable=False),
        sa.Column("polygon", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("cx", sa.Float(), nullable=False),
        sa.Column("cy", sa.Float(), nullable=False),
        sa.Column("bbox_x", sa.Float(), nullable=False),
        sa.Column("bbox_y", sa.Float(), nullable=False),
        sa.Column("bbox_w", sa.Float(), nullable=False),
        sa.Column("bbox_h", sa.Float(), nullable=False),
        sa.Column("area_frac", sa.Float(), nullable=False),
        sa.Column("role", hold_role, server_default="normal", nullable=False),
        sa.Column("source", hold_source, server_default="sam", nullable=False),
        sa.Column("rle", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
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
        sa.ForeignKeyConstraint(["route_id"], ["routes.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("route_id", "ordinal", name="uq_route_holds_route_ordinal"),
    )
    op.create_index(
        op.f("ix_route_holds_route_id"), "route_holds", ["route_id"], unique=False
    )

    op.create_table(
        "route_solutions",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("route_id", sa.UUID(), nullable=False),
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column("moves", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("move_count", sa.Integer(), nullable=False),
        sa.Column("duration_ms", sa.Integer(), nullable=True),
        sa.Column(
            "from_completer", sa.Boolean(), server_default="false", nullable=False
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
        sa.ForeignKeyConstraint(["route_id"], ["routes.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("route_id", "user_id", name="uq_route_solutions_route_user"),
    )
    op.create_index(
        op.f("ix_route_solutions_route_id"), "route_solutions", ["route_id"], unique=False
    )
    op.create_index(
        op.f("ix_route_solutions_user_id"), "route_solutions", ["user_id"], unique=False
    )

    op.add_column(
        "routes",
        sa.Column("holds_reviewed_at", sa.DateTime(timezone=True), nullable=True),
    )
    # 题库列表只取「已复核且有岩点」的线路，这里给该过滤条件一个部分索引
    op.create_index(
        "ix_routes_holds_reviewed_at",
        "routes",
        ["holds_reviewed_at"],
        unique=False,
        postgresql_where=sa.text("holds_reviewed_at IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("ix_routes_holds_reviewed_at", table_name="routes")
    op.drop_column("routes", "holds_reviewed_at")

    op.drop_index(op.f("ix_route_solutions_user_id"), table_name="route_solutions")
    op.drop_index(op.f("ix_route_solutions_route_id"), table_name="route_solutions")
    op.drop_table("route_solutions")

    op.drop_index(op.f("ix_route_holds_route_id"), table_name="route_holds")
    op.drop_table("route_holds")

    postgresql.ENUM(name="hold_source_enum").drop(op.get_bind(), checkfirst=True)
    postgresql.ENUM(name="hold_role_enum").drop(op.get_bind(), checkfirst=True)
