"""脑攀题库 API。

注意：本模块不能加 `from __future__ import annotations`。`@limiter.limit` 会包装
处理函数，注解字符串化后 FastAPI 解析不出 UUID 路径参数，请求期报 PydanticUserError。
其余带限流的 API 模块同理。
"""
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.deps import get_current_user, get_current_user_optional
from app.models import User
from app.ratelimit import limiter, user_or_ip
from app.schemas.brain_climbing import (
    ChordIn,
    ConsensusOut,
    ContributorStatsOut,
    MoveIn,
    PuzzleDetail,
    PuzzleListResponse,
    SolutionListResponse,
    SolutionSubmit,
    TurnIn,
)
from app.schemas.interaction import BetaVoteOut, BetaVoteUpsert
from app.services import brain_climbing_service as svc
from app.services import brain_solution_vote as solution_vote_svc

router = APIRouter()


@router.get("/puzzles", response_model=PuzzleListResponse)
def list_puzzles(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=60),
    city: Optional[str] = None,
    gym_id: Optional[UUID] = None,
    difficulty: Optional[str] = None,
    unsolved_only: bool = False,
    retired_only: bool = False,
    viewer: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    items, total = svc.list_puzzles(
        db,
        viewer_id=viewer.id if viewer else None,
        page=page,
        page_size=page_size,
        city=city,
        gym_id=gym_id,
        difficulty=difficulty,
        unsolved_only=unsolved_only,
        retired_only=retired_only,
    )
    return PuzzleListResponse(
        items=items, total=total, page=page, page_size=page_size
    )


@router.get("/puzzles/daily", response_model=PuzzleDetail)
def get_daily_puzzle(
    viewer: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    data = svc.daily_puzzle(db, viewer.id if viewer else None)
    if not data:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "今日暂无题目")
    return data


@router.get("/puzzles/my-contributions", response_model=ContributorStatsOut)
def my_contributions(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return svc.contributor_stats(db, user.id)


@router.get("/puzzles/{route_id}", response_model=PuzzleDetail)
def get_puzzle(
    route_id: UUID,
    viewer: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    data = svc.get_puzzle(db, route_id, viewer.id if viewer else None)
    if not data:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "题目不存在或岩点数据不足")
    return data


@router.post(
    "/puzzles/{route_id}/solutions",
    response_model=ConsensusOut,
    status_code=status.HTTP_201_CREATED,
)
@limiter.limit(lambda: settings.ratelimit_brain_solution, key_func=user_or_ip)
def submit_solution(
    request: Request,
    route_id: UUID,
    payload: SolutionSubmit,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """提交解法，同时返回揭晓页所需的共识数据。

    一次往返完成「交卷 + 看答案」：解法不揭晓就没有反馈闭环，分两次请求只会让
    揭晓动画卡在网络延迟上。
    """
    # 只落库该接触类型用得到的字段，JSONB 里不留一堆 null；组合步内按肢体序固化
    _limb_order = ("LH", "RH", "LF", "RF")

    def _atom(m: MoveIn) -> dict:
        return {
            "limb": m.limb.value,
            "kind": m.kind,
            **({"hold": m.hold} if m.kind == "hold" else {}),
            **({"x": m.x, "y": m.y} if m.kind == "wall" else {}),
        }

    moves = []
    for step in payload.moves:
        if isinstance(step, TurnIn):
            moves.append({"turn": "around"})
        elif isinstance(step, ChordIn):
            atoms = sorted(
                step.simultaneous,
                key=lambda m: _limb_order.index(m.limb.value)
                if m.limb.value in _limb_order
                else 99,
            )
            moves.append({"simultaneous": [_atom(m) for m in atoms]})
        else:
            moves.append(_atom(step))
    try:
        svc.submit_solution(
            db,
            route_id=route_id,
            user_id=user.id,
            moves=moves,
            duration_ms=payload.duration_ms,
            replace_solution_id=payload.replace_solution_id,
        )
    except svc.SolutionSlotsFullError as e:
        db.rollback()
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            {
                "code": "slots_full",
                "message": str(e),
                "slots": [
                    {
                        "id": str(s.id),
                        "move_count": s.move_count,
                        "created_at": s.created_at.isoformat() if s.created_at else None,
                    }
                    for s in e.slots
                ],
            },
        )
    except ValueError as e:
        db.rollback()
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(e))
    db.commit()
    consensus = svc.build_consensus(db, route_id, user.id)
    db.commit()  # 持久化旧解法评分回填
    return consensus


@router.get("/puzzles/{route_id}/solutions", response_model=SolutionListResponse)
def list_solutions(
    route_id: UUID,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=60),
    sort: str = Query(
        "recent",
        description="recent|feasibility|stability|intensity|intensity_asc|moves",
    ),
    viewer: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    """线路详情时间线 / 揭晓页：可按评分排序列出脑攀解法。"""
    items, total = svc.list_solutions_for_route(
        db,
        route_id,
        page=page,
        page_size=page_size,
        sort=sort,
        viewer_id=viewer.id if viewer else None,
    )
    db.commit()  # 持久化评分回填
    return SolutionListResponse(
        items=items, total=total, page=page, page_size=page_size
    )


@router.put(
    "/puzzles/{route_id}/solutions/{solution_id}/vote",
    response_model=BetaVoteOut,
)
@limiter.limit(lambda: settings.ratelimit_brain_vote, key_func=user_or_ip)
def vote_solution(
    request: Request,
    route_id: UUID,
    solution_id: UUID,
    payload: BetaVoteUpsert,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """脑攀解法赞踩；`vote=null` 取消。"""
    like_count, dislike_count, viewer_vote = solution_vote_svc.upsert_solution_vote(
        db,
        route_id=route_id,
        solution_id=solution_id,
        voter_user_id=user.id,
        vote=payload.vote,
    )
    return BetaVoteOut(
        like_count=like_count,
        dislike_count=dislike_count,
        viewer_vote=viewer_vote,
    )


@router.get("/puzzles/{route_id}/consensus", response_model=ConsensusOut)
def get_consensus(
    route_id: UUID,
    viewer: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    """已解过的人重看揭晓页；未解过的人也能看，但看不到「我的解法」对比。"""
    data = svc.build_consensus(db, route_id, viewer.id if viewer else None)
    db.commit()  # 持久化旧解法评分回填
    return data
