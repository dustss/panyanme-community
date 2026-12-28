"""User-public endpoints: profile by username + their interaction list.

设计要点：
- 用 `username` 作为 URL 资源（已有 unique 索引），URL 比 UUID 更可读；
- 互动列表保留 `completed/try_count/comment/updated_at`，因为评论本身已经在
  `/routes/{id}/comments` 暴露过；为公开主页提供一致的"互动记录"视角；
- 所有响应都不含 email / 密码 / role 切换权限字段，避免泄漏敏感信息。
"""
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session, joinedload

from app.config import settings
from app.db import get_db
from app.deps import get_current_user, get_current_user_optional
from app.models import (
    Gym,
    GymAdminMembership,
    GymCheckIn,
    Route,
    RouteUserInteraction,
    User,
    UserFollow,
)
from app.ratelimit import limiter, user_or_ip
from app.schemas.activity import ActivityListResponse
from app.schemas.checkin import UserGymVisitItem, UserGymVisitsOut
from app.schemas.common import GymBrief
from app.schemas.follow import FollowActionOut, FollowListResponse, FollowUserItem
from app.schemas.interaction import MyFeedListResponse
from app.schemas.user import UserBrief, UserProfile
from app.services.activity import list_activities_for_user
from app.services.my_feed import list_user_feed
from app.services.user_profile_stats import (
    build_completion_activity_calendar,
    count_beta_shares,
    count_routes_uploaded,
)
from app.services.follow import (
    follow_user,
    follower_count,
    following_count,
    is_following,
    unfollow_user,
)
from app.services.cosmetics_reconcile import reconcile_user_cosmetics
from app.xp_config import xp_progress_segment

router = APIRouter()


def _to_route_mini(route: Route) -> dict:
    return {
        "id": str(route.id),
        "gym": {
            "id": route.gym.id,
            "name": route.gym.name,
            "city": route.gym.city,
        },
        "title": route.title,
        "difficulty": route.difficulty,
        "setter_name": route.setter_name,
        "holds_color": route.holds_color,
        "status": route.status,
        "image_url": route.image_url,
        "image_thumb_url": route.image_thumb_url or route.image_url,
        "created_at": route.created_at,
    }


def _resolve_user_by_username(db: Session, username: str) -> User:
    user = db.execute(
        select(User).where(User.username == username)
    ).scalar_one_or_none()
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "用户不存在")
    return user


def _profile_counts(db: Session, user: User) -> dict:
    total_check_ins = db.execute(
        select(func.count())
        .select_from(GymCheckIn)
        .where(GymCheckIn.user_id == user.id)
    ).scalar_one()
    unique_gyms = db.execute(
        select(func.count(func.distinct(GymCheckIn.gym_id))).where(
            GymCheckIn.user_id == user.id
        )
    ).scalar_one()
    return {
        "total_check_ins": int(total_check_ins or 0),
        "unique_gyms_visited": int(unique_gyms or 0),
        "follower_count": follower_count(db, user.id),
        "following_count": following_count(db, user.id),
    }


@router.get("/{username}/activities", response_model=ActivityListResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def list_user_activities(
    request: Request,
    username: str,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
):
    user = _resolve_user_by_username(db, username)
    return list_activities_for_user(db, user.id, page, page_size)


@router.get("/{username}/gym-visits", response_model=UserGymVisitsOut)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def list_user_gym_visits(
    request: Request,
    username: str,
    db: Session = Depends(get_db),
):
    user = _resolve_user_by_username(db, username)
    rows = db.execute(
        select(
            GymCheckIn.gym_id,
            func.count().label("visit_count"),
            func.max(GymCheckIn.checked_in_at).label("last_checked_in_at"),
        )
        .where(GymCheckIn.user_id == user.id)
        .group_by(GymCheckIn.gym_id)
        .order_by(desc(func.max(GymCheckIn.checked_in_at)))
    ).all()

    items: list[UserGymVisitItem] = []
    total_check_ins = 0
    for gym_id, visit_count, last_at in rows:
        gym = db.get(Gym, gym_id)
        if gym is None:
            continue
        vc = int(visit_count or 0)
        total_check_ins += vc
        items.append(
            UserGymVisitItem(
                gym=GymBrief.model_validate(gym),
                visit_count=vc,
                last_checked_in_at=last_at,
            )
        )
    return UserGymVisitsOut(
        total_check_ins=total_check_ins,
        unique_gyms_visited=len(items),
        items=items,
    )


@router.get("/{username}/followers", response_model=FollowListResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def list_followers(
    request: Request,
    username: str,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
):
    user = _resolve_user_by_username(db, username)
    base = (
        select(UserFollow)
        .where(UserFollow.following_id == user.id)
        .order_by(desc(UserFollow.created_at))
    )
    total = db.execute(
        select(func.count())
        .select_from(UserFollow)
        .where(UserFollow.following_id == user.id)
    ).scalar_one()
    rows = (
        db.execute(
            base.options(joinedload(UserFollow.follower))
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        .scalars()
        .all()
    )
    items = [
        FollowUserItem(
            user=UserBrief.model_validate(r.follower),
            followed_at=r.created_at,
        )
        for r in rows
        if r.follower is not None
    ]
    return FollowListResponse(
        items=items, total=int(total), page=page, page_size=page_size
    )


@router.get("/{username}/following", response_model=FollowListResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def list_following(
    request: Request,
    username: str,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
):
    user = _resolve_user_by_username(db, username)
    base = (
        select(UserFollow)
        .where(UserFollow.follower_id == user.id)
        .order_by(desc(UserFollow.created_at))
    )
    total = db.execute(
        select(func.count())
        .select_from(UserFollow)
        .where(UserFollow.follower_id == user.id)
    ).scalar_one()
    rows = (
        db.execute(
            base.options(joinedload(UserFollow.following))
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        .scalars()
        .all()
    )
    items = [
        FollowUserItem(
            user=UserBrief.model_validate(r.following),
            followed_at=r.created_at,
        )
        for r in rows
        if r.following is not None
    ]
    return FollowListResponse(
        items=items, total=int(total), page=page, page_size=page_size
    )


@router.post("/{username}/follow", response_model=FollowActionOut)
@limiter.limit(lambda: settings.ratelimit_profile_update, key_func=user_or_ip)
def follow(
    request: Request,
    username: str,
    viewer: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    target = _resolve_user_by_username(db, username)
    follow_user(db, viewer, target)
    db.commit()
    return FollowActionOut(
        following=True,
        follower_count=follower_count(db, target.id),
        following_count=following_count(db, target.id),
    )


@router.delete("/{username}/follow", response_model=FollowActionOut)
@limiter.limit(lambda: settings.ratelimit_profile_update, key_func=user_or_ip)
def unfollow(
    request: Request,
    username: str,
    viewer: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    target = _resolve_user_by_username(db, username)
    unfollow_user(db, viewer, target)
    db.commit()
    return FollowActionOut(
        following=False,
        follower_count=follower_count(db, target.id),
        following_count=following_count(db, target.id),
    )


@router.get("/{username}/interactions", response_model=MyFeedListResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def list_user_interactions(
    request: Request,
    username: str,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
):
    """该用户公开活动流：线路互动 + 岩馆打卡（按时间倒序）。"""
    user = _resolve_user_by_username(db, username)
    return list_user_feed(
        db,
        user.id,
        page,
        page_size,
        to_route_mini=_to_route_mini,
    )


@router.get("/{username}", response_model=UserProfile)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def get_profile(
    request: Request,
    username: str,
    viewer: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    user = _resolve_user_by_username(db, username)
    reconcile_user_cosmetics(db, user)

    routes_completed_count = db.execute(
        select(func.count())
        .select_from(RouteUserInteraction)
        .where(
            RouteUserInteraction.user_id == user.id,
            RouteUserInteraction.completed.is_(True),
        )
    ).scalar_one()

    routes_tried_count = db.execute(
        select(func.count())
        .select_from(RouteUserInteraction)
        .where(
            RouteUserInteraction.user_id == user.id,
            RouteUserInteraction.try_count > 0,
        )
    ).scalar_one()

    upload_likes_received_count = db.execute(
        select(func.coalesce(func.sum(RouteUserInteraction.try_count), 0))
        .select_from(RouteUserInteraction)
        .join(Route, Route.id == RouteUserInteraction.route_id)
        .where(
            Route.created_by_user_id == user.id,
            RouteUserInteraction.user_id != user.id,
        )
    ).scalar_one()

    administered_rows = (
        db.execute(
            select(Gym)
            .join(GymAdminMembership, GymAdminMembership.gym_id == Gym.id)
            .where(GymAdminMembership.user_id == user.id)
            .order_by(Gym.name.asc())
        )
        .scalars()
        .all()
    )
    administered_gyms = [GymBrief.model_validate(g) for g in administered_rows]

    counts = _profile_counts(db, user)
    viewer_following: Optional[bool] = None
    if viewer is not None and viewer.id != user.id:
        viewer_following = is_following(db, viewer.id, user.id)

    lv, seg, need = xp_progress_segment(int(user.xp_total or 0))
    return UserProfile(
        id=user.id,
        username=user.username,
        nickname=user.nickname,
        avatar_url=user.avatar_url,
        bio=user.bio,
        created_at=user.created_at,
        routes_completed_count=int(routes_completed_count or 0),
        routes_tried_count=int(routes_tried_count or 0),
        upload_likes_received_count=int(upload_likes_received_count or 0),
        routes_uploaded_count=count_routes_uploaded(db, user.id),
        beta_shares_count=count_beta_shares(db, user.id),
        completion_activity=build_completion_activity_calendar(db, user.id),
        administered_gyms=administered_gyms,
        level=lv,
        xp_total=int(user.xp_total or 0),
        xp_in_current_level=seg,
        xp_needed_to_next_level=need,
        unlocked_cosmetic_keys=list(user.unlocked_cosmetic_keys or []),
        equipped_avatar_frame_key=user.equipped_avatar_frame_key,
        equipped_title_prefix_key=user.equipped_title_prefix_key,
        total_check_ins=counts["total_check_ins"],
        unique_gyms_visited=counts["unique_gyms_visited"],
        follower_count=counts["follower_count"],
        following_count=counts["following_count"],
        viewer_is_following=viewer_following,
    )
