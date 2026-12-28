"""Beta 分享赞踩读写与聚合。"""
from __future__ import annotations

from typing import Literal, Optional
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import case, delete, func, select
from sqlalchemy.orm import Session

from app.models import RouteUserInteraction
from app.models.beta_share_vote import BetaShareVote, BetaVoteValue
from app.services import beta_media_service as beta_media_svc
from app.services.beta_stats import is_visible_beta_share

BetaVoteChoice = Literal["like", "dislike"]
ViewerVote = Optional[BetaVoteChoice]


def _choice_to_value(choice: BetaVoteChoice) -> int:
    return BetaVoteValue.like.value if choice == "like" else BetaVoteValue.dislike.value


def _value_to_choice(value: int) -> BetaVoteChoice:
    return "like" if value == BetaVoteValue.like.value else "dislike"


def author_has_visible_beta(db: Session, *, route_id: UUID, author_user_id: UUID) -> bool:
    rui = db.get(RouteUserInteraction, (author_user_id, route_id))
    if rui is None:
        return False
    media_count = len(
        beta_media_svc.list_ready_media(db, user_id=author_user_id, route_id=route_id)
    )
    return is_visible_beta_share(comment=rui.comment, has_ready_media=media_count > 0)


def delete_votes_for_beta_author(
    db: Session, *, route_id: UUID, author_user_id: UUID, commit: bool = True
) -> None:
    db.execute(
        delete(BetaShareVote).where(
            BetaShareVote.route_id == route_id,
            BetaShareVote.beta_author_user_id == author_user_id,
        )
    )
    if commit:
        db.commit()


def delete_votes_by_voter_on_route(
    db: Session, *, route_id: UUID, voter_user_id: UUID, commit: bool = True
) -> None:
    db.execute(
        delete(BetaShareVote).where(
            BetaShareVote.route_id == route_id,
            BetaShareVote.voter_user_id == voter_user_id,
        )
    )
    if commit:
        db.commit()


def upsert_beta_vote(
    db: Session,
    *,
    route_id: UUID,
    beta_author_user_id: UUID,
    voter_user_id: UUID,
    vote: Optional[BetaVoteChoice],
) -> tuple[int, int, ViewerVote]:
    if voter_user_id == beta_author_user_id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "不能给自己的 Beta 投票")
    if not author_has_visible_beta(db, route_id=route_id, author_user_id=beta_author_user_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Beta not found")

    row = db.get(
        BetaShareVote, (route_id, beta_author_user_id, voter_user_id)
    )
    if vote is None:
        if row is not None:
            db.delete(row)
    elif row is None:
        db.add(
            BetaShareVote(
                route_id=route_id,
                beta_author_user_id=beta_author_user_id,
                voter_user_id=voter_user_id,
                vote=_choice_to_value(vote),
            )
        )
    else:
        row.vote = _choice_to_value(vote)

    db.flush()
    like_count, dislike_count = get_vote_counts(
        db, route_id=route_id, beta_author_user_id=beta_author_user_id
    )
    viewer_vote: ViewerVote = None
    if vote is not None:
        viewer_vote = vote
    return like_count, dislike_count, viewer_vote


def get_vote_counts(
    db: Session, *, route_id: UUID, beta_author_user_id: UUID
) -> tuple[int, int]:
    row = db.execute(
        select(
            func.coalesce(
                func.sum(case((BetaShareVote.vote == BetaVoteValue.like.value, 1), else_=0)),
                0,
            ),
            func.coalesce(
                func.sum(
                    case((BetaShareVote.vote == BetaVoteValue.dislike.value, 1), else_=0)
                ),
                0,
            ),
        ).where(
            BetaShareVote.route_id == route_id,
            BetaShareVote.beta_author_user_id == beta_author_user_id,
        )
    ).one()
    return int(row[0] or 0), int(row[1] or 0)


def vote_stats_subquery(route_id: UUID):
    """按 Beta 作者聚合赞踩，供 list_comments 排序与计数。"""
    return (
        select(
            BetaShareVote.beta_author_user_id.label("beta_author_user_id"),
            func.coalesce(
                func.sum(case((BetaShareVote.vote == BetaVoteValue.like.value, 1), else_=0)),
                0,
            ).label("like_count"),
            func.coalesce(
                func.sum(
                    case((BetaShareVote.vote == BetaVoteValue.dislike.value, 1), else_=0)
                ),
                0,
            ).label("dislike_count"),
        )
        .where(BetaShareVote.route_id == route_id)
        .group_by(BetaShareVote.beta_author_user_id)
        .subquery()
    )


def beta_score_order_exprs(vote_stats):
    like_count = func.coalesce(vote_stats.c.like_count, 0)
    dislike_count = func.coalesce(vote_stats.c.dislike_count, 0)
    score = like_count - dislike_count
    return score, like_count, dislike_count


def comment_sort_clauses(*, sort: str, score_expr, updated_at_col):
    """`top`：净赞优先；`latest`：更新时间优先。"""
    from sqlalchemy import desc

    if sort == "latest":
        return [desc(updated_at_col), desc(score_expr)]
    return [desc(score_expr), desc(updated_at_col)]


def list_viewer_votes_for_route(
    db: Session, *, route_id: UUID, voter_user_id: UUID, author_user_ids: list[UUID]
) -> dict[UUID, BetaVoteChoice]:
    if not author_user_ids:
        return {}
    rows = db.execute(
        select(BetaShareVote.beta_author_user_id, BetaShareVote.vote).where(
            BetaShareVote.route_id == route_id,
            BetaShareVote.voter_user_id == voter_user_id,
            BetaShareVote.beta_author_user_id.in_(author_user_ids),
        )
    ).all()
    return {author_id: _value_to_choice(int(vote)) for author_id, vote in rows}
