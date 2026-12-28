"""岩馆挑战 API。"""
from datetime import datetime, timezone
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.deps import get_current_user, get_current_user_optional
from app.gym_permissions import user_is_gym_admin
from app.models import (
    ChallengeStatus,
    ChallengeType,
    Gym,
    GymChallenge,
    GymChallengeParticipation,
    Route,
    RouteStatus,
    RouteUserInteraction,
    User,
    UserRole,
)
from app.models.gym_check_in import GymCheckIn
from app.ratelimit import limiter, user_or_ip
from app.schemas.gym_challenge import (
    GymChallengeCreate,
    GymChallengeListResponse,
    GymChallengeOut,
    GymChallengeUpdate,
    GymOpsStatsOut,
    ChallengeParticipationOut,
)
from app.services.challenge_progress import (
    ensure_participation,
    refresh_participation,
    sync_user_gym_challenges,
)

router = APIRouter()


def _can_manage_gym_challenges(db: Session, user: User, gym_id: UUID) -> bool:
    if user.role == UserRole.admin:
        return True
    return user_is_gym_admin(db, user.id, gym_id)


def _to_participation_out(
    p: Optional[GymChallengeParticipation],
) -> Optional[ChallengeParticipationOut]:
    if p is None:
        return None
    target = max(1, int(p.target_value or 1))
    cur = int(p.current_value or 0)
    pct = min(100.0, round(100.0 * cur / target, 1))
    return ChallengeParticipationOut(
        challenge_id=p.challenge_id,
        current_value=cur,
        target_value=target,
        progress_json=dict(p.progress_json or {}),
        completed_at=p.completed_at,
        joined_at=p.joined_at,
        percent=pct,
    )


def _to_challenge_out(
    ch: GymChallenge,
    *,
    participation: Optional[GymChallengeParticipation] = None,
    participant_count: int = 0,
) -> GymChallengeOut:
    return GymChallengeOut(
        id=ch.id,
        gym_id=ch.gym_id,
        title=ch.title,
        description=ch.description,
        challenge_type=ch.challenge_type,
        rules_json=dict(ch.rules_json or {}),
        status=ch.status,
        starts_at=ch.starts_at,
        ends_at=ch.ends_at,
        xp_reward=int(ch.xp_reward or 0),
        created_by_user_id=ch.created_by_user_id,
        created_at=ch.created_at,
        participation=_to_participation_out(participation),
        participant_count=participant_count,
    )


@router.get("/gyms/{gym_id}/challenges", response_model=GymChallengeListResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def list_gym_challenges(
    request: Request,
    gym_id: UUID,
    status_filter: Optional[str] = Query(default="active", alias="status"),
    viewer: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    gym = db.get(Gym, gym_id)
    if gym is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "岩馆不存在")
    now = datetime.now(timezone.utc)
    q = select(GymChallenge).where(GymChallenge.gym_id == gym_id)
    if status_filter == "active":
        q = q.where(
            GymChallenge.status == ChallengeStatus.active.value,
            GymChallenge.starts_at <= now,
            GymChallenge.ends_at >= now,
        )
    elif status_filter:
        q = q.where(GymChallenge.status == status_filter)
    q = q.order_by(GymChallenge.ends_at.asc())
    challenges = db.execute(q).scalars().all()
    items: list[GymChallengeOut] = []
    for ch in challenges:
        pcount = db.execute(
            select(func.count())
            .select_from(GymChallengeParticipation)
            .where(GymChallengeParticipation.challenge_id == ch.id)
        ).scalar_one()
        part = None
        if viewer:
            part = db.execute(
                select(GymChallengeParticipation).where(
                    GymChallengeParticipation.user_id == viewer.id,
                    GymChallengeParticipation.challenge_id == ch.id,
                )
            ).scalar_one_or_none()
        items.append(
            _to_challenge_out(ch, participation=part, participant_count=int(pcount or 0))
        )
    return GymChallengeListResponse(items=items)


@router.post("/gyms/{gym_id}/challenges", response_model=GymChallengeOut)
@limiter.limit(lambda: settings.ratelimit_content_create, key_func=user_or_ip)
def create_gym_challenge(
    request: Request,
    gym_id: UUID,
    payload: GymChallengeCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    gym = db.get(Gym, gym_id)
    if gym is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "岩馆不存在")
    if not _can_manage_gym_challenges(db, user, gym_id):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "需要岩馆管理员或站点管理员权限")
    try:
        ChallengeType(payload.challenge_type)
    except ValueError:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "无效的挑战类型")
    if payload.ends_at <= payload.starts_at:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "结束时间须晚于开始时间")
    ch = GymChallenge(
        gym_id=gym_id,
        title=payload.title.strip(),
        description=(payload.description or "").strip() or None,
        challenge_type=payload.challenge_type,
        rules_json=payload.rules.model_dump(),
        status=ChallengeStatus.active.value,
        starts_at=payload.starts_at,
        ends_at=payload.ends_at,
        xp_reward=payload.xp_reward,
        created_by_user_id=user.id,
    )
    db.add(ch)
    db.commit()
    db.refresh(ch)
    return _to_challenge_out(ch, participant_count=0)


@router.patch("/gyms/{gym_id}/challenges/{challenge_id}", response_model=GymChallengeOut)
@limiter.limit(lambda: settings.ratelimit_content_create, key_func=user_or_ip)
def update_gym_challenge(
    request: Request,
    gym_id: UUID,
    challenge_id: UUID,
    payload: GymChallengeUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ch = db.get(GymChallenge, challenge_id)
    if ch is None or ch.gym_id != gym_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "挑战不存在")
    if not _can_manage_gym_challenges(db, user, gym_id):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "需要岩馆管理员或站点管理员权限")
    data = payload.model_dump(exclude_unset=True)
    if "title" in data and data["title"]:
        ch.title = data["title"].strip()
    if "description" in data:
        ch.description = (data["description"] or "").strip() or None
    if "status" in data and data["status"]:
        ch.status = data["status"]
    if "ends_at" in data and data["ends_at"]:
        ch.ends_at = data["ends_at"]
    if "xp_reward" in data and data["xp_reward"] is not None:
        ch.xp_reward = data["xp_reward"]
    db.commit()
    db.refresh(ch)
    pcount = db.execute(
        select(func.count())
        .select_from(GymChallengeParticipation)
        .where(GymChallengeParticipation.challenge_id == ch.id)
    ).scalar_one()
    return _to_challenge_out(ch, participant_count=int(pcount or 0))


@router.post(
    "/gyms/{gym_id}/challenges/{challenge_id}/join",
    response_model=GymChallengeOut,
)
@limiter.limit(lambda: settings.ratelimit_profile_update, key_func=user_or_ip)
def join_gym_challenge(
    request: Request,
    gym_id: UUID,
    challenge_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ch = db.get(GymChallenge, challenge_id)
    if ch is None or ch.gym_id != gym_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "挑战不存在")
    now = datetime.now(timezone.utc)
    if ch.status != ChallengeStatus.active.value or ch.starts_at > now or ch.ends_at < now:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "挑战未在进行中")
    part = ensure_participation(db, user_id=user.id, challenge=ch)
    refresh_participation(db, participation=part, challenge=ch)
    db.commit()
    db.refresh(ch)
    db.refresh(part)
    pcount = db.execute(
        select(func.count())
        .select_from(GymChallengeParticipation)
        .where(GymChallengeParticipation.challenge_id == ch.id)
    ).scalar_one()
    return _to_challenge_out(ch, participation=part, participant_count=int(pcount or 0))


@router.get("/me/challenges", response_model=GymChallengeListResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def list_my_challenges(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = db.execute(
        select(GymChallenge, GymChallengeParticipation)
        .join(
            GymChallengeParticipation,
            GymChallengeParticipation.challenge_id == GymChallenge.id,
        )
        .where(GymChallengeParticipation.user_id == user.id)
        .order_by(GymChallengeParticipation.completed_at.is_(None).desc(), GymChallenge.ends_at.asc())
    ).all()
    items = []
    for ch, part in rows:
        pcount = db.execute(
            select(func.count())
            .select_from(GymChallengeParticipation)
            .where(GymChallengeParticipation.challenge_id == ch.id)
        ).scalar_one()
        items.append(
            _to_challenge_out(ch, participation=part, participant_count=int(pcount or 0))
        )
    return GymChallengeListResponse(items=items)


@router.get("/gyms/{gym_id}/ops-stats", response_model=GymOpsStatsOut)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def gym_ops_stats(
    request: Request,
    gym_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not _can_manage_gym_challenges(db, user, gym_id):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "需要岩馆管理员或站点管理员权限")
    from datetime import timedelta

    seven = datetime.now(timezone.utc) - timedelta(days=7)
    check_ins = db.execute(
        select(func.count())
        .select_from(GymCheckIn)
        .where(GymCheckIn.gym_id == gym_id, GymCheckIn.checked_in_at >= seven)
    ).scalar_one()
    unique_ci = db.execute(
        select(func.count(func.distinct(GymCheckIn.user_id))).where(
            GymCheckIn.gym_id == gym_id, GymCheckIn.checked_in_at >= seven
        )
    ).scalar_one()
    active_routes = db.execute(
        select(func.count())
        .select_from(Route)
        .where(Route.gym_id == gym_id, Route.status == RouteStatus.active)
    ).scalar_one()
    completions = db.execute(
        select(func.count())
        .select_from(RouteUserInteraction)
        .join(Route, Route.id == RouteUserInteraction.route_id)
        .where(
            Route.gym_id == gym_id,
            RouteUserInteraction.completed.is_(True),
            RouteUserInteraction.updated_at >= seven,
        )
    ).scalar_one()
    betas = db.execute(
        select(func.count())
        .select_from(RouteUserInteraction)
        .join(Route, Route.id == RouteUserInteraction.route_id)
        .where(
            Route.gym_id == gym_id,
            RouteUserInteraction.comment.isnot(None),
            RouteUserInteraction.updated_at >= seven,
        )
    ).scalar_one()
    now = datetime.now(timezone.utc)
    ch_ids = db.execute(
        select(GymChallenge.id).where(
            GymChallenge.gym_id == gym_id,
            GymChallenge.status == ChallengeStatus.active.value,
            GymChallenge.starts_at <= now,
            GymChallenge.ends_at >= now,
        )
    ).scalars().all()
    participants = 0
    if ch_ids:
        participants = db.execute(
            select(func.count(func.distinct(GymChallengeParticipation.user_id))).where(
                GymChallengeParticipation.challenge_id.in_(ch_ids)
            )
        ).scalar_one()
    return GymOpsStatsOut(
        check_ins_last_7d=int(check_ins or 0),
        unique_check_ins_last_7d=int(unique_ci or 0),
        active_routes=int(active_routes or 0),
        completions_last_7d=int(completions or 0),
        betas_last_7d=int(betas or 0),
        challenge_participants_active=int(participants or 0),
    )
