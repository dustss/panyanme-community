"""增长功能：新手引导、关注馆、成就、关注动态。"""
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.deps import get_current_user
from app.models import Gym, User, UserAchievement, UserGymFavorite
from app.ratelimit import limiter, user_or_ip
from app.schemas.following_feed import FollowingFeedResponse
from app.schemas.gym_challenge import (
    OnboardingAdvanceRequest,
    OnboardingStatusOut,
    UserAchievementOut,
)
from app.schemas.common import GymBrief
from app.services.following_feed import build_following_feed
from app.services.onboarding import (
    advance_onboarding,
    onboarding_status,
    suggest_beginner_route_id,
    sync_onboarding_from_db,
)

router = APIRouter()


@router.get("/me/onboarding", response_model=OnboardingStatusOut)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def get_onboarding(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sync_result = sync_onboarding_from_db(db, user)
    if sync_result:
        db.commit()
        db.refresh(user)
    st = onboarding_status(user)
    fav_gym_id = db.execute(
        select(UserGymFavorite.gym_id)
        .where(UserGymFavorite.user_id == user.id)
        .order_by(UserGymFavorite.created_at.desc())
        .limit(1)
    ).scalar_one_or_none()
    suggested = None
    if fav_gym_id:
        suggested = suggest_beginner_route_id(db, gym_id=fav_gym_id)
    return OnboardingStatusOut(
        completed=st["completed"],
        ready_to_claim=st["ready_to_claim"],
        step=st["step"],
        total_steps=st["total_steps"],
        next_step=st["next_step"],
        tasks=st["tasks"],
        suggested_route_id=suggested,
        favorite_gym_id=fav_gym_id,
        xp_award=sync_result.get("xp_award") if sync_result else None,
    )


@router.post("/me/onboarding")
@limiter.limit(lambda: settings.ratelimit_profile_update, key_func=user_or_ip)
def post_onboarding(
    request: Request,
    payload: OnboardingAdvanceRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    result = advance_onboarding(
        db,
        user=user,
        action=payload.action,
        gym_id=payload.gym_id,
        route_id=payload.route_id,
    )
    db.commit()
    db.refresh(user)
    return result


@router.get("/me/achievements", response_model=list[UserAchievementOut])
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def my_achievements(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = (
        db.execute(
            select(UserAchievement)
            .where(UserAchievement.user_id == user.id)
            .order_by(desc(UserAchievement.earned_at))
        )
        .scalars()
        .all()
    )
    return [UserAchievementOut.model_validate(r) for r in rows]


@router.get("/me/favorite-gyms", response_model=list[GymBrief])
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def my_favorite_gyms(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    gyms = (
        db.execute(
            select(Gym)
            .join(UserGymFavorite, UserGymFavorite.gym_id == Gym.id)
            .where(UserGymFavorite.user_id == user.id)
            .order_by(UserGymFavorite.created_at.desc())
        )
        .scalars()
        .all()
    )
    return [GymBrief.model_validate(g) for g in gyms]


@router.get("/me/following-feed", response_model=FollowingFeedResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def following_feed(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=50),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return build_following_feed(db, user_id=user.id, page=page, page_size=page_size)
