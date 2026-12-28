"""岩馆热度：关注、打卡、活跃线路数综合排序。"""
from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Query

from app.models import Gym, GymCheckIn, Route, RouteStatus, UserGymFavorite

# 综合分 = 关注×2 + 打卡×1 + 活跃线路×3（线路为内容核心，关注反映长期兴趣）
WEIGHT_FOLLOWERS = 2
WEIGHT_CHECK_INS = 1
WEIGHT_ACTIVE_ROUTES = 3


def gym_heat_score(
    *,
    follower_count: int,
    check_in_count: int,
    active_route_count: int,
) -> int:
    return (
        follower_count * WEIGHT_FOLLOWERS
        + check_in_count * WEIGHT_CHECK_INS
        + active_route_count * WEIGHT_ACTIVE_ROUTES
    )


def apply_gym_heat_order(q: Query) -> Query:
    """在已有 Gym 过滤条件上，按热度降序；同分或全 0 分时按创建时间降序，再按馆名。"""
    follower_stats = (
        select(
            UserGymFavorite.gym_id.label("gym_id"),
            func.count().label("follower_cnt"),
        )
        .group_by(UserGymFavorite.gym_id)
        .subquery()
    )
    checkin_stats = (
        select(
            GymCheckIn.gym_id.label("gym_id"),
            func.count().label("checkin_cnt"),
        )
        .group_by(GymCheckIn.gym_id)
        .subquery()
    )
    route_stats = (
        select(
            Route.gym_id.label("gym_id"),
            func.count().label("route_cnt"),
        )
        .where(Route.status == RouteStatus.active)
        .group_by(Route.gym_id)
        .subquery()
    )
    heat_expr = (
        func.coalesce(follower_stats.c.follower_cnt, 0) * WEIGHT_FOLLOWERS
        + func.coalesce(checkin_stats.c.checkin_cnt, 0) * WEIGHT_CHECK_INS
        + func.coalesce(route_stats.c.route_cnt, 0) * WEIGHT_ACTIVE_ROUTES
    )
    return (
        q.outerjoin(follower_stats, follower_stats.c.gym_id == Gym.id)
        .outerjoin(checkin_stats, checkin_stats.c.gym_id == Gym.id)
        .outerjoin(route_stats, route_stats.c.gym_id == Gym.id)
        .order_by(heat_expr.desc(), Gym.created_at.desc(), Gym.name.asc())
    )
