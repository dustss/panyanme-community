"""脑攀解法赞踩。"""
from __future__ import annotations

from typing import Literal, Optional
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.models.beta_share_vote import BetaVoteValue
from app.models.route_solution import RouteSolution
from app.models.route_solution_vote import RouteSolutionVote

ViewerVote = Optional[Literal["like", "dislike"]]


def vote_counts(db: Session, solution_ids: list[UUID]) -> dict[UUID, tuple[int, int]]:
    if not solution_ids:
        return {}
    rows = db.execute(
        select(
            RouteSolutionVote.solution_id,
            func.coalesce(
                func.sum(
                    case((RouteSolutionVote.vote == BetaVoteValue.like.value, 1), else_=0)
                ),
                0,
            ),
            func.coalesce(
                func.sum(
                    case(
                        (RouteSolutionVote.vote == BetaVoteValue.dislike.value, 1),
                        else_=0,
                    )
                ),
                0,
            ),
        )
        .where(RouteSolutionVote.solution_id.in_(solution_ids))
        .group_by(RouteSolutionVote.solution_id)
    ).all()
    return {row[0]: (int(row[1]), int(row[2])) for row in rows}


def viewer_votes(
    db: Session, solution_ids: list[UUID], voter_id: UUID
) -> dict[UUID, str]:
    rows = db.execute(
        select(RouteSolutionVote.solution_id, RouteSolutionVote.vote).where(
            RouteSolutionVote.solution_id.in_(solution_ids),
            RouteSolutionVote.voter_user_id == voter_id,
        )
    ).all()
    out: dict[UUID, str] = {}
    for sid, vote in rows:
        out[sid] = "like" if vote == BetaVoteValue.like.value else "dislike"
    return out


def upsert_solution_vote(
    db: Session,
    *,
    route_id: UUID,
    solution_id: UUID,
    voter_user_id: UUID,
    vote: Optional[str],
) -> tuple[int, int, ViewerVote]:
    sol = db.get(RouteSolution, solution_id)
    if sol is None or sol.route_id != route_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "解法不存在")
    if sol.user_id == voter_user_id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "不能给自己的解法投票")

    row = db.get(RouteSolutionVote, (solution_id, voter_user_id))
    if vote is None:
        if row is not None:
            db.delete(row)
            db.commit()
    else:
        if vote not in ("like", "dislike"):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid vote")
        value = (
            BetaVoteValue.like.value if vote == "like" else BetaVoteValue.dislike.value
        )
        if row is None:
            db.add(
                RouteSolutionVote(
                    solution_id=solution_id,
                    voter_user_id=voter_user_id,
                    vote=value,
                )
            )
        else:
            row.vote = value
        db.commit()

    counts = vote_counts(db, [solution_id]).get(solution_id, (0, 0))
    viewer = viewer_votes(db, [solution_id], voter_user_id).get(solution_id)
    return counts[0], counts[1], viewer
