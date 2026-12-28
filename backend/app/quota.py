"""Per-role quotas for user-generated content（admin 不计配额）。

注：站点已不再做线路 / 岩馆的人工审核，所有投稿落盘后即对全站可见；
本模块含角色「每日新建条数」及岩馆管理员在**所管岩馆内**新建线路的「每月条数」配额
（在所管岩馆新建线路时不消耗角色每日额度，仅计月度；在其他岩馆仍计角色每日额度）。
"""

from dataclasses import dataclass
from typing import Any, Optional
from uuid import UUID

from datetime import datetime, timezone

from fastapi import HTTPException, status
from sqlalchemy import exists, func, not_, select
from sqlalchemy.orm import Session

from app.gym_permissions import user_is_gym_admin
from app.models import Gym, GymAdminMembership, Route, User, UserRole


def _utc_day_start() -> datetime:
    now = datetime.now(timezone.utc)
    return now.replace(hour=0, minute=0, second=0, microsecond=0)


def _utc_month_start() -> datetime:
    now = datetime.now(timezone.utc)
    return now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)


def count_routes_created_today(db: Session, user_id: UUID) -> int:
    """今日（UTC）该用户创建的全部线路条数（统计用）。"""
    n = db.execute(
        select(func.count())
        .select_from(Route)
        .where(
            Route.created_by_user_id == user_id,
            Route.created_at >= _utc_day_start(),
        )
    ).scalar_one()
    return int(n or 0)


def count_routes_created_today_for_role_daily_quota(db: Session, user_id: UUID) -> int:
    """今日（UTC）计入「角色每日新建线路」的条数：排除所管岩馆内的创建。

    在所管岩馆上传的线路不占 normal/uploader 的每日条数；仅在其他岩馆上传会计入。
    """
    n = db.execute(
        select(func.count())
        .select_from(Route)
        .where(
            Route.created_by_user_id == user_id,
            Route.created_at >= _utc_day_start(),
            not_(
                exists(
                    select(1)
                    .select_from(GymAdminMembership)
                    .where(
                        GymAdminMembership.user_id == user_id,
                        GymAdminMembership.gym_id == Route.gym_id,
                    )
                )
            ),
        )
    ).scalar_one()
    return int(n or 0)


@dataclass(frozen=True)
class RouteCreateQuota:
    """新建线路配额（与 `apply_create_route_quotas` 判定一致）。"""

    used_today: int
    daily_limit: Optional[int]
    can_create_more: bool
    gym_admin_month_used: Optional[int] = None
    gym_admin_month_limit: Optional[int] = None


def count_routes_created_this_month_in_gym(
    db: Session, user_id: UUID, gym_id: UUID
) -> int:
    n = db.execute(
        select(func.count())
        .select_from(Route)
        .where(
            Route.created_by_user_id == user_id,
            Route.gym_id == gym_id,
            Route.created_at >= _utc_month_start(),
        )
    ).scalar_one()
    return int(n or 0)


def get_route_create_quota(
    db: Session,
    user: User,
    settings: Any,
    *,
    target_gym_id: Optional[UUID] = None,
) -> RouteCreateQuota:
    used_for_daily = count_routes_created_today_for_role_daily_quota(db, user.id)
    if user.role == UserRole.admin:
        return RouteCreateQuota(
            used_today=count_routes_created_today(db, user.id),
            daily_limit=None,
            can_create_more=True,
        )

    is_gym_admin_here = (
        target_gym_id is not None and user_is_gym_admin(db, user.id, target_gym_id)
    )

    from app.services.xp import user_route_quota_bonus

    route_bonus = user_route_quota_bonus(db, user)

    if is_gym_admin_here:
        daily_limit = None
        daily_ok = True
    else:
        if user.role == UserRole.normal:
            lim = int(settings.normal_daily_route_quota)
        else:
            lim = int(settings.uploader_daily_route_quota)

        if lim <= 0:
            daily_ok = True
            daily_limit = None
        else:
            daily_limit = lim + route_bonus
            daily_ok = used_for_daily < daily_limit

    month_used: Optional[int] = None
    month_lim: Optional[int] = None
    month_ok = True
    mlim = int(settings.gym_admin_monthly_route_quota)
    if (
        target_gym_id is not None
        and mlim > 0
        and user_is_gym_admin(db, user.id, target_gym_id)
    ):
        month_used = count_routes_created_this_month_in_gym(db, user.id, target_gym_id)
        month_lim = mlim
        month_ok = month_used < mlim

    can_more = daily_ok and month_ok
    return RouteCreateQuota(
        used_today=used_for_daily,
        daily_limit=daily_limit,
        can_create_more=can_more,
        gym_admin_month_used=month_used,
        gym_admin_month_limit=month_lim,
    )


def check_normal_user_gym_quota(
    db: Session, user: User, daily_limit: int, *, quota_bonus: int = 0
) -> None:
    if user.role != UserRole.normal or daily_limit <= 0:
        return
    cap = daily_limit + max(0, int(quota_bonus))
    n = db.execute(
        select(func.count())
        .select_from(Gym)
        .where(
            Gym.created_by_user_id == user.id,
            Gym.created_at >= _utc_day_start(),
        )
    ).scalar_one()
    if int(n or 0) >= cap:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            f"普通用户每日最多创建 {cap} 个岩馆",
        )


def check_uploader_user_gym_quota(
    db: Session, user: User, daily_limit: int, *, quota_bonus: int = 0
) -> None:
    if user.role != UserRole.uploader or daily_limit <= 0:
        return
    cap = daily_limit + max(0, int(quota_bonus))
    n = db.execute(
        select(func.count())
        .select_from(Gym)
        .where(
            Gym.created_by_user_id == user.id,
            Gym.created_at >= _utc_day_start(),
        )
    ).scalar_one()
    if int(n or 0) >= cap:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            f"上传者每日最多创建 {cap} 个岩馆",
        )


def check_normal_user_route_quota(
    db: Session, user: User, daily_limit: int, *, quota_bonus: int = 0
) -> None:
    if user.role != UserRole.normal or daily_limit <= 0:
        return
    cap = daily_limit + max(0, int(quota_bonus))
    n = count_routes_created_today_for_role_daily_quota(db, user.id)
    if n >= cap:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            f"普通用户每日最多创建 {cap} 条线路（不含在所管岩馆内的创建）",
        )


def check_uploader_user_route_quota(
    db: Session, user: User, daily_limit: int, *, quota_bonus: int = 0
) -> None:
    if user.role != UserRole.uploader or daily_limit <= 0:
        return
    cap = daily_limit + max(0, int(quota_bonus))
    n = count_routes_created_today_for_role_daily_quota(db, user.id)
    if n >= cap:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            f"上传者每日最多创建 {cap} 条线路（不含在所管岩馆内的创建）",
        )


def apply_create_gym_quotas(db: Session, user: User, settings: Any) -> None:
    """创建岩馆前的配额检查（admin 跳过）。"""
    if user.role == UserRole.admin:
        return
    from app.services.xp import user_gym_quota_bonus

    gym_bonus = user_gym_quota_bonus(db, user)
    if user.role == UserRole.normal:
        check_normal_user_gym_quota(
            db, user, settings.normal_daily_gym_quota, quota_bonus=gym_bonus
        )
    elif user.role == UserRole.uploader:
        check_uploader_user_gym_quota(
            db, user, settings.uploader_daily_gym_quota, quota_bonus=gym_bonus
        )


def _check_gym_admin_route_monthly_quota(
    db: Session, user: User, gym_id: UUID, settings: Any
) -> None:
    if user.role == UserRole.admin:
        return
    lim = int(settings.gym_admin_monthly_route_quota)
    if lim <= 0:
        return
    if not user_is_gym_admin(db, user.id, gym_id):
        return
    n = count_routes_created_this_month_in_gym(db, user.id, gym_id)
    if n >= lim:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            f"岩馆管理员在当前岩馆每自然月（UTC）最多新建 {lim} 条线路，本月额度已用完",
        )


def apply_create_route_quotas(
    db: Session, user: User, settings: Any, gym_id: UUID
) -> None:
    """创建线路前的配额检查（admin 跳过）。

    若目标馆为当前用户所管岩馆：仅校验岩馆管理员月度配额，不校验角色每日配额。
    否则：仅校验 normal/uploader 的每日配额（当日计数不含所管岩馆内已创建条数）。
    """
    if user.role == UserRole.admin:
        return
    if user_is_gym_admin(db, user.id, gym_id):
        _check_gym_admin_route_monthly_quota(db, user, gym_id, settings)
        return
    from app.services.xp import user_route_quota_bonus

    route_bonus = user_route_quota_bonus(db, user)
    if user.role == UserRole.normal:
        check_normal_user_route_quota(
            db, user, settings.normal_daily_route_quota, quota_bonus=route_bonus
        )
    elif user.role == UserRole.uploader:
        check_uploader_user_route_quota(
            db, user, settings.uploader_daily_route_quota, quota_bonus=route_bonus
        )
