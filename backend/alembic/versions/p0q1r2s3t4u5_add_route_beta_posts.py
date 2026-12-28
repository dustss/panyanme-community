"""add route_beta_posts for multi-beta-per-user

Revision ID: p0q1r2s3t4u5
Revises: c2e67da46cff
Create Date: 2026-08-01

一人可在同一线路发多条 Beta（文字 / 视频 / 挑战）；脑攀解法取消每人一解唯一约束。
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "p0q1r2s3t4u5"
down_revision: Union[str, None] = "c2e67da46cff"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "route_beta_posts",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("route_id", sa.UUID(), nullable=False),
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column("source", sa.String(length=16), nullable=False),
        sa.Column("body_text", sa.Text(), nullable=True),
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
    )
    op.create_index("ix_route_beta_posts_route_id", "route_beta_posts", ["route_id"])
    op.create_index("ix_route_beta_posts_user_id", "route_beta_posts", ["user_id"])
    op.create_index(
        "ix_route_beta_posts_route_created",
        "route_beta_posts",
        ["route_id", "created_at"],
    )

    op.add_column(
        "beta_media_assets",
        sa.Column("beta_post_id", sa.UUID(), nullable=True),
    )
    op.create_foreign_key(
        "fk_beta_media_assets_beta_post_id",
        "beta_media_assets",
        "route_beta_posts",
        ["beta_post_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_index(
        "ix_beta_media_assets_beta_post_id", "beta_media_assets", ["beta_post_id"]
    )

    op.create_table(
        "beta_post_votes",
        sa.Column("beta_post_id", sa.UUID(), nullable=False),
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
        sa.ForeignKeyConstraint(
            ["beta_post_id"], ["route_beta_posts.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["voter_user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("beta_post_id", "voter_user_id"),
    )
    op.create_index(
        "ix_beta_post_votes_voter_user_id", "beta_post_votes", ["voter_user_id"]
    )

    # 回填：旧 interaction 上「可见 Beta」各落成一条帖，并把媒体挂过去
    op.execute(
        sa.text(
            """
            WITH visible AS (
              SELECT rui.user_id, rui.route_id, rui.comment, rui.updated_at,
                     EXISTS (
                       SELECT 1 FROM beta_media_assets m
                       WHERE m.user_id = rui.user_id
                         AND m.route_id = rui.route_id
                         AND m.status = 'ready'
                         AND m.kind = 'video'
                     ) AS has_video,
                     EXISTS (
                       SELECT 1 FROM beta_media_assets m
                       WHERE m.user_id = rui.user_id
                         AND m.route_id = rui.route_id
                         AND m.status = 'ready'
                     ) AS has_media
              FROM route_user_interactions rui
              WHERE (
                (rui.comment IS NOT NULL AND length(trim(rui.comment)) > 0)
                OR EXISTS (
                  SELECT 1 FROM beta_media_assets m
                  WHERE m.user_id = rui.user_id
                    AND m.route_id = rui.route_id
                    AND m.status = 'ready'
                )
              )
            ),
            inserted AS (
              INSERT INTO route_beta_posts (id, route_id, user_id, source, body_text, created_at, updated_at)
              SELECT gen_random_uuid(),
                     v.route_id,
                     v.user_id,
                     CASE
                       WHEN v.has_video THEN 'video'
                       WHEN v.comment IS NOT NULL AND v.comment LIKE '%【4分钟挑战】%' THEN 'challenge'
                       ELSE 'text'
                     END,
                     NULLIF(trim(v.comment), ''),
                     v.updated_at,
                     v.updated_at
              FROM visible v
              RETURNING id, route_id, user_id
            )
            UPDATE beta_media_assets m
            SET beta_post_id = i.id
            FROM inserted i
            WHERE m.route_id = i.route_id
              AND m.user_id = i.user_id
              AND m.status = 'ready'
            """
        )
    )

    # 旧作者维度赞踩 → 挂到该作者回填出的帖上（每人每线路回填最多一帖）
    op.execute(
        sa.text(
            """
            INSERT INTO beta_post_votes (beta_post_id, voter_user_id, vote, created_at, updated_at)
            SELECT p.id, v.voter_user_id, v.vote, v.created_at, v.updated_at
            FROM beta_share_votes v
            JOIN route_beta_posts p
              ON p.route_id = v.route_id AND p.user_id = v.beta_author_user_id
            ON CONFLICT DO NOTHING
            """
        )
    )

    op.drop_constraint(
        "uq_route_solutions_route_user", "route_solutions", type_="unique"
    )
    op.create_index(
        "ix_route_solutions_route_user",
        "route_solutions",
        ["route_id", "user_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_route_solutions_route_user", table_name="route_solutions")
    op.create_unique_constraint(
        "uq_route_solutions_route_user",
        "route_solutions",
        ["route_id", "user_id"],
    )
    op.drop_table("beta_post_votes")
    op.drop_index("ix_beta_media_assets_beta_post_id", table_name="beta_media_assets")
    op.drop_constraint(
        "fk_beta_media_assets_beta_post_id", "beta_media_assets", type_="foreignkey"
    )
    op.drop_column("beta_media_assets", "beta_post_id")
    op.drop_index("ix_route_beta_posts_route_created", table_name="route_beta_posts")
    op.drop_index("ix_route_beta_posts_user_id", table_name="route_beta_posts")
    op.drop_index("ix_route_beta_posts_route_id", table_name="route_beta_posts")
    op.drop_table("route_beta_posts")
