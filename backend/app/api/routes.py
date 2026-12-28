"""Route endpoints: list (filters/search/sort) / create / detail / update / delete."""
import math
import time
from datetime import datetime
from typing import List, Optional, Tuple
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import (
    Float,
    String,
    and_,
    case,
    cast,
    desc,
    exists,
    func,
    or_,
    select,
    update,
)
from sqlalchemy.orm import Session, joinedload

from app.config import settings
from app.db import get_db
from app.deps import get_current_user, get_current_user_optional
from app.gym_permissions import user_eligible_for_gym_admin_membership, user_is_gym_admin
from app.models import (
    Difficulty,
    Gym,
    GymAdminMembership,
    HoldsColor,
    Route,
    RouteStatus,
    RouteUserInteraction,
    User,
    UserRole,
)
from app.quota import apply_create_route_quotas
from app.upload_url import validate_route_image_urls
from app.ratelimit import limiter, user_or_ip
from app.api.interactions import _interaction_out, _visible_beta_filter
from app.services.beta_stats import interaction_has_visible_beta
from app.services import beta_post_service as beta_post_svc
from app.services.route_holds import (
    BRAIN_PUZZLE_MIN_HOLDS,
    count_route_holds,
    hold_counts_for_routes,
)
from app.schemas.interaction import InteractionOut
from app.schemas.route import (
    BatchRouteStatusUpdateRequest,
    BatchRouteStatusUpdateResponse,
    RouteCreate,
    RouteDetail,
    RouteListItem,
    RouteListResponse,
    RouteSearchRequest,
    RouteUpdate,
)
from app.storage import make_default_storage

router = APIRouter()

_GUEST_COLOR_SHOWCASE_TTL_SEC = 60
_guest_color_showcase_cache: tuple[float, list[UUID]] | None = None

# 与 frontend/src/types.ts HOLDS_COLOR_LABELS 一致，用于中文岩点色关键词命中英文枚举存值。
_HOLD_COLOR_ZH: dict[HoldsColor, str] = {
    HoldsColor.red: "红",
    HoldsColor.yellow: "黄",
    HoldsColor.blue: "蓝",
    HoldsColor.light_blue: "浅蓝",
    HoldsColor.dark_blue: "深蓝",
    HoldsColor.green: "绿",
    HoldsColor.black: "黑",
    HoldsColor.white: "白",
    HoldsColor.purple: "紫",
    HoldsColor.orange: "橙",
    HoldsColor.pink: "粉",
    HoldsColor.gray: "灰",
}

# 多字短语先匹配，避免「浅蓝」再命中单字「蓝」
_HOLD_COLOR_ZH_PHRASES: list[tuple[HoldsColor, str]] = [
    (HoldsColor.light_blue, "浅蓝"),
    (HoldsColor.dark_blue, "深蓝"),
]


def _clear_guest_color_showcase_cache() -> None:
    global _guest_color_showcase_cache
    _guest_color_showcase_cache = None


def _holds_colors_matching_chinese_query(q_raw: str) -> list[HoldsColor]:
    """用户输入中文颜色名（如 红、粉色）时映射到枚举，供 holds_color IN (...) 使用。"""
    q = q_raw.strip()
    if not q:
        return []
    matched: list[HoldsColor] = []
    q_rest = q
    for hc, zh in _HOLD_COLOR_ZH_PHRASES:
        if zh in q:
            matched.append(hc)
            q_rest = q_rest.replace(zh, "\u0000")
    for hc, zh in _HOLD_COLOR_ZH.items():
        if zh and zh in q_rest and hc not in matched:
            matched.append(hc)
    return matched


def _to_list_item(
    route: Route,
    try_count: int,
    comment_count: int,
    completed_count: int,
    *,
    my_completed: Optional[bool] = None,
    my_try_count: Optional[int] = None,
    hold_count: int = 0,
) -> RouteListItem:
    return RouteListItem(
        id=route.id,
        gym={"id": route.gym.id, "name": route.gym.name, "city": route.gym.city},
        title=route.title,
        difficulty=route.difficulty,
        setter_name=route.setter_name,
        holds_color=route.holds_color,
        status=route.status,
        is_beginner_friendly=bool(route.is_beginner_friendly),
        image_review_score=route.image_review_score,
        image_review_model_version=route.image_review_model_version,
        image_url=route.image_url,
        image_thumb_url=route.image_thumb_url or route.image_url,
        created_at=route.created_at,
        created_by={
            "id": route.created_by.id,
            "username": route.created_by.username,
            "nickname": route.created_by.nickname,
            "avatar_url": route.created_by.avatar_url,
            "level": route.created_by.level,
            "equipped_avatar_frame_key": route.created_by.equipped_avatar_frame_key,
            "equipped_title_prefix_key": route.created_by.equipped_title_prefix_key,
        },
        try_count=int(try_count or 0),
        comment_count=int(comment_count or 0),
        completed_count=int(completed_count or 0),
        my_completed=my_completed,
        my_try_count=my_try_count,
        hold_count=int(hold_count or 0),
        has_brain_puzzle=int(hold_count or 0) >= BRAIN_PUZZLE_MIN_HOLDS,
    )


def _apply_completion_filter(
    stmt,
    *,
    completion: Optional[str],
    viewer: Optional[User],
):
    if completion is None:
        return stmt
    if viewer is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    completed_for_viewer = exists(
        select(1)
        .select_from(RouteUserInteraction)
        .where(
            RouteUserInteraction.route_id == Route.id,
            RouteUserInteraction.user_id == viewer.id,
            RouteUserInteraction.completed.is_(True),
        )
    )
    if completion == "completed":
        return stmt.where(completed_for_viewer)
    if completion == "not_completed":
        return stmt.where(~completed_for_viewer)
    raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid completion filter")


def _apply_tried_filter(
    stmt,
    *,
    tried: Optional[bool],
    viewer: Optional[User],
):
    if not tried:
        return stmt
    if viewer is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    tried_for_viewer = exists(
        select(1)
        .select_from(RouteUserInteraction)
        .where(
            RouteUserInteraction.route_id == Route.id,
            RouteUserInteraction.user_id == viewer.id,
            RouteUserInteraction.try_count > 0,
        )
    )
    return stmt.where(tried_for_viewer)


def _apply_filters(
    stmt,
    *,
    status_: Optional[str],
    city: Optional[str],
    gym_id: Optional[UUID],
    created_by_me: bool,
    my_manage_scope: bool = False,
    viewer: Optional[User],
    is_beginner_friendly: Optional[bool],
    difficulty: Optional[List[Difficulty]],
    holds_color: Optional[List[HoldsColor]] = None,
    q: Optional[str],
    completion: Optional[str] = None,
    tried: Optional[bool] = None,
):
    """把 list/search 共用的筛选条件统一加到 SELECT/COUNT 上。

    全部走 SQLAlchemy 表达式 -> 最终都是绑定参数，不会拼接进 SQL，
    天然抗 SQL 注入；上层不需要再做字符串转义。
    """
    if status_ is None or status_ == "active":
        stmt = stmt.where(Route.status == RouteStatus.active)
    elif status_ == "retired":
        stmt = stmt.where(Route.status == RouteStatus.retired)
    elif status_ == "all":
        pass
    else:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid status filter")

    if city:
        stmt = stmt.where(Gym.city == city)
    if gym_id:
        stmt = stmt.where(Route.gym_id == gym_id)
    if my_manage_scope:
        if viewer is None:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")

        admin_gym_ids = (
            select(GymAdminMembership.gym_id)
            .where(GymAdminMembership.user_id == viewer.id)
            .scalar_subquery()
        )
        stmt = stmt.where(
            or_(
                Route.created_by_user_id == viewer.id,
                Route.gym_id.in_(admin_gym_ids),
            )
        )
    elif created_by_me:
        if viewer is None:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
        stmt = stmt.where(Route.created_by_user_id == viewer.id)
    if is_beginner_friendly is not None:
        stmt = stmt.where(Route.is_beginner_friendly.is_(is_beginner_friendly))
    if difficulty:
        stmt = stmt.where(Route.difficulty.in_(difficulty))
    if holds_color:
        stmt = stmt.where(Route.holds_color.in_(holds_color))
    q_eff = (q or "").strip()
    if q_eff:
        like = f"%{q_eff}%"
        text_clauses = [
            Route.title.ilike(like),
            Route.description.ilike(like),
            Gym.name.ilike(like),
            Gym.city.ilike(like),
            Gym.address.ilike(like),
            Gym.description.ilike(like),
            Route.setter_name.ilike(like),
            cast(Route.holds_color, String).ilike(like),
            cast(Route.difficulty, String).ilike(like),
        ]
        zh_colors = _holds_colors_matching_chinese_query(q_eff)
        if zh_colors:
            text_clauses.append(Route.holds_color.in_(zh_colors))
        creator_exists = exists(
            select(1)
            .select_from(User)
            .where(
                User.id == Route.created_by_user_id,
                or_(User.username.ilike(like), User.nickname.ilike(like)),
            )
        )
        text_clauses.append(creator_exists)
        stmt = stmt.where(or_(*text_clauses))
    stmt = _apply_completion_filter(stmt, completion=completion, viewer=viewer)
    stmt = _apply_tried_filter(stmt, tried=tried, viewer=viewer)
    return stmt


def _nearest_gym_ordering(user_latitude: float, user_longitude: float):
    """用用户坐标到岩馆坐标的近似平面距离排序；无坐标岩馆排最后。"""
    lat = cast(Gym.latitude, Float)
    lon = cast(Gym.longitude, Float)
    lat_delta = lat - user_latitude
    lon_scale = math.cos(math.radians(user_latitude))
    lon_delta = (lon - user_longitude) * lon_scale
    distance_expr = lat_delta * lat_delta + lon_delta * lon_delta
    missing_coordinates = case(
        (Gym.latitude.is_(None), 1),
        (Gym.longitude.is_(None), 1),
        else_=0,
    )
    return missing_coordinates, distance_expr


def _query_routes_page(
    db: Session,
    *,
    viewer: Optional[User],
    q: Optional[str],
    city: Optional[str],
    gym_id: Optional[UUID],
    created_by_me: bool,
    my_manage_scope: bool = False,
    is_beginner_friendly: Optional[bool],
    difficulty: Optional[List[Difficulty]],
    holds_color: Optional[List[HoldsColor]] = None,
    status_: Optional[str],
    completion: Optional[str],
    tried: Optional[bool],
    sort: str,
    user_latitude: Optional[float],
    user_longitude: Optional[float],
    user_coord_type: str = "wgs84",
    page: int,
    page_size: int,
) -> Tuple[List[RouteListItem], int]:
    """返回 (本页 items, 总数)。

    关键优化：
    - sort=latest 走「主键 + (status, created_at) 复合索引」，主查询不 join 任何
      RouteUserInteraction，避免对该表做整表 group by；只对当页 ≤9 个
      route_id 单独聚合 like / comment 数。
    - sort=heat 才需要按 like+comment 总数排序，此时把统计子查询限制在
      「过滤后的 route 集合」上（不是整表），并仍然只返回当页。
    - 服务端只回 9 条数据，避免一次性返回大量行（前端配套 page_size=9 + 翻页时再请求）。
    """
    base = select(Route.id).join(Gym, Gym.id == Route.gym_id)
    base = _apply_filters(
        base,
        status_=status_,
        city=city,
        gym_id=gym_id,
        created_by_me=created_by_me,
        my_manage_scope=my_manage_scope,
        viewer=viewer,
        is_beginner_friendly=is_beginner_friendly,
        difficulty=difficulty,
        holds_color=holds_color,
        q=q,
        completion=completion,
        tried=tried,
    )

    # ---------- COUNT ---------- #
    # 用相同 from 子树 + 过滤条件做总数。COUNT 本身没法绕开「扫到所有命中行」，
    # 但走索引时只需要 index-only scan，不会拉数据列。
    count_stmt = select(func.count()).select_from(base.subquery())
    total = int(db.execute(count_stmt).scalar_one() or 0)

    if total == 0:
        return [], 0

    # ---------- 第一阶段：选出本页的 route_id ---------- #
    if sort == "nearest" and (user_latitude is None or user_longitude is None):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "sort=nearest requires user_latitude and user_longitude",
        )

    if sort == "heat":
        # 仅在「过滤后命中的 routes」范围内统计互动 -> 不会扫到无关 route 的互动行
        filtered_ids = base.subquery()
        stats = (
            select(
                RouteUserInteraction.route_id.label("route_id"),
                func.coalesce(
                    func.sum(RouteUserInteraction.try_count),
                    0,
                ).label("try_count"),
                func.coalesce(
                    func.sum(
                        case((interaction_has_visible_beta(), 1), else_=0)
                    ),
                    0,
                ).label("comment_count"),
            )
            .where(RouteUserInteraction.route_id.in_(select(filtered_ids.c.id)))
            .group_by(RouteUserInteraction.route_id)
            .subquery()
        )
        heat_expr = (
            func.coalesce(stats.c.try_count, 0)
            + func.coalesce(stats.c.comment_count, 0)
        )
        id_stmt = (
            select(Route.id)
            .select_from(Route)
            .join(Gym, Gym.id == Route.gym_id)
            .outerjoin(stats, stats.c.route_id == Route.id)
        )
        id_stmt = _apply_filters(
            id_stmt,
            status_=status_,
            city=city,
            gym_id=gym_id,
            created_by_me=created_by_me,
            my_manage_scope=my_manage_scope,
            viewer=viewer,
            is_beginner_friendly=is_beginner_friendly,
            difficulty=difficulty,
            holds_color=holds_color,
            q=q,
            completion=completion,
            tried=tried,
        )
        id_stmt = id_stmt.order_by(desc(heat_expr), desc(Route.created_at))
    else:
        # latest：直接按 created_at desc，命中复合索引 (status, created_at desc)
        id_stmt = (
            select(Route.id)
            .select_from(Route)
            .join(Gym, Gym.id == Route.gym_id)
        )
        id_stmt = _apply_filters(
            id_stmt,
            status_=status_,
            city=city,
            gym_id=gym_id,
            created_by_me=created_by_me,
            my_manage_scope=my_manage_scope,
            viewer=viewer,
            is_beginner_friendly=is_beginner_friendly,
            difficulty=difficulty,
            holds_color=holds_color,
            q=q,
            completion=completion,
            tried=tried,
        )
        if sort == "nearest":
            nearest_lat = user_latitude
            nearest_lon = user_longitude
            if nearest_lat is not None and nearest_lon is not None:
                from app.geo_coords import user_coords_to_bd09

                aligned = user_coords_to_bd09(
                    nearest_lat, nearest_lon, user_coord_type
                )
                if aligned is not None:
                    nearest_lat, nearest_lon = aligned
            missing_coordinates, distance_expr = _nearest_gym_ordering(
                user_latitude=nearest_lat,
                user_longitude=nearest_lon,
            )
            id_stmt = id_stmt.order_by(
                missing_coordinates,
                distance_expr,
                desc(Route.created_at),
                desc(Route.id),
            )
        else:
            id_stmt = id_stmt.order_by(desc(Route.created_at), desc(Route.id))

    id_stmt = id_stmt.offset((page - 1) * page_size).limit(page_size)
    page_ids: List[UUID] = [row[0] for row in db.execute(id_stmt).all()]
    if not page_ids:
        return [], total

    items = _list_items_for_route_ids(db, page_ids, viewer=viewer)
    return items, total


def _list_items_for_route_ids(
    db: Session,
    page_ids: List[UUID],
    *,
    viewer: Optional[User],
) -> List[RouteListItem]:
    if not page_ids:
        return []
    routes_rows = (
        db.execute(
            select(Route)
            .where(Route.id.in_(page_ids))
            .options(joinedload(Route.gym), joinedload(Route.created_by))
        )
        .scalars()
        .unique()
        .all()
    )
    by_id = {r.id: r for r in routes_rows}

    stats_rows = db.execute(
        select(
            RouteUserInteraction.route_id,
            func.coalesce(
                func.sum(RouteUserInteraction.try_count),
                0,
            ).label("try_count"),
            func.coalesce(
                func.sum(case((RouteUserInteraction.completed.is_(True), 1), else_=0)),
                0,
            ).label("completed_count"),
        )
        .where(RouteUserInteraction.route_id.in_(page_ids))
        .group_by(RouteUserInteraction.route_id)
    ).all()
    stats_by_id = {
        row[0]: (int(row[1] or 0), int(row[2] or 0)) for row in stats_rows
    }
    post_counts = beta_post_svc.post_counts_for_routes(db, list(page_ids))

    viewer_completed_by_id: dict[UUID, bool] = {}
    viewer_try_by_id: dict[UUID, int] = {}
    if viewer is not None:
        viewer_rows = db.execute(
            select(
                RouteUserInteraction.route_id,
                RouteUserInteraction.completed,
                RouteUserInteraction.try_count,
            ).where(
                RouteUserInteraction.user_id == viewer.id,
                RouteUserInteraction.route_id.in_(page_ids),
            )
        ).all()
        viewer_completed_by_id = {row[0]: bool(row[1]) for row in viewer_rows}
        viewer_try_by_id = {row[0]: int(row[2] or 0) for row in viewer_rows}

    hold_counts = hold_counts_for_routes(db, list(page_ids))

    items: List[RouteListItem] = []
    for rid in page_ids:
        r = by_id.get(rid)
        if r is None:
            continue
        lc, completed_count = stats_by_id.get(rid, (0, 0))
        cc = post_counts.get(rid, 0)
        my_completed = bool(viewer_completed_by_id.get(rid, False)) if viewer else None
        my_try_count = int(viewer_try_by_id.get(rid, 0)) if viewer else None
        items.append(
            _to_list_item(
                r,
                lc,
                cc,
                completed_count,
                my_completed=my_completed,
                my_try_count=my_try_count,
                hold_count=hold_counts.get(rid, 0),
            )
        )
    return items


def _query_guest_color_showcase(
    db: Session,
    *,
    viewer: Optional[User],
) -> Tuple[List[RouteListItem], int]:
    """每种岩点颜色取 1 条 active 线路，短 TTL 缓存避免首页高并发反复扫库。"""
    global _guest_color_showcase_cache
    now = time.monotonic()
    if (
        _guest_color_showcase_cache is not None
        and _guest_color_showcase_cache[0] > now
    ):
        page_ids = list(_guest_color_showcase_cache[1])
    else:
        ranked = (
            select(
                Route.id.label("route_id"),
                Route.holds_color.label("holds_color"),
                func.row_number()
                .over(
                    partition_by=Route.holds_color,
                    order_by=[desc(Route.created_at), desc(Route.id)],
                )
                .label("rn"),
            )
            .where(
                Route.status == RouteStatus.active,
                Route.holds_color.isnot(None),
            )
        ).subquery()
        rows = db.execute(
            select(ranked.c.route_id)
            .where(ranked.c.rn == 1)
            .order_by(ranked.c.holds_color)
        ).scalars().all()
        page_ids = list(rows)
        _guest_color_showcase_cache = (
            now + _GUEST_COLOR_SHOWCASE_TTL_SEC,
            page_ids,
        )
    items = _list_items_for_route_ids(db, page_ids, viewer=viewer)
    return items, len(items)


def _search_request_is_unfiltered(
    *,
    q: Optional[str],
    city: Optional[str],
    gym_id: Optional[UUID],
    difficulty: Optional[List[Difficulty]],
    holds_color: Optional[List[HoldsColor]] = None,
    is_beginner_friendly: Optional[bool],
    status_: Optional[str],
    completion: Optional[str],
    tried: Optional[bool],
    sort: str,
    page: int,
    created_by_me: bool,
    my_manage_scope: bool,
) -> bool:
    """浏览页未选任何筛选时不做全量列表查询（由各色预览代替）。"""
    if created_by_me or my_manage_scope:
        return False
    if (q or "").strip() or (city or "").strip() or gym_id or difficulty or holds_color:
        return False
    if is_beginner_friendly is not None:
        return False
    if completion:
        return False
    if tried:
        return False
    if sort != "latest":
        return False
    if status_ not in (None, "active"):
        return False
    if page != 1:
        return False
    return True


def _route_list_response(
    db: Session,
    *,
    viewer: Optional[User],
    items: List[RouteListItem],
    total: int,
    page: int,
    page_size: int,
    include_empty_fallback: bool,
) -> RouteListResponse:
    fallback_items: List[RouteListItem] = []
    if include_empty_fallback and total == 0:
        fallback_items, _ = _query_guest_color_showcase(db, viewer=viewer)
    return RouteListResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
        fallback_items=fallback_items,
    )


@router.get("", response_model=RouteListResponse)
@limiter.limit(lambda: settings.ratelimit_browse, key_func=user_or_ip)
def list_routes(
    request: Request,
    db: Session = Depends(get_db),
    viewer: Optional[User] = Depends(get_current_user_optional),
    q: Optional[str] = Query(
        None,
        description="模糊搜索：线路名/简介/难度/岩馆与地址/定线员/岩点颜色(中英)/上传者",
        max_length=64,
    ),
    city: Optional[str] = Query(None, max_length=64),
    gym_id: Optional[UUID] = None,
    created_by_me: bool = Query(False, description="true 时仅返回当前登录用户上传的线路"),
    is_beginner_friendly: Optional[bool] = Query(
        None, description="true 时仅返回新手友好线路；false 时排除新手友好线路"
    ),
    difficulty: Optional[List[Difficulty]] = Query(None),
    holds_color: Optional[List[HoldsColor]] = Query(None, description="岩点颜色多选筛选"),
    status_: Optional[str] = Query(
        None,
        alias="status",
        pattern="^(all|active|retired)$",
        description="all | active | retired；缺省视为 active",
    ),
    completion: Optional[str] = Query(
        None,
        pattern="^(completed|not_completed)$",
        description="登录用户按本人完成状态筛选",
    ),
    tried: Optional[bool] = Query(
        None,
        description="true 时仅返回当前登录用户已尝试过的线路",
    ),
    sort: str = Query("latest", pattern="^(latest|heat|nearest)$"),
    user_latitude: Optional[float] = Query(None, ge=-90, le=90),
    user_longitude: Optional[float] = Query(None, ge=-180, le=180),
    user_coord_type: str = Query(
        "wgs84",
        description="用户坐标系：wgs84=浏览器定位；bd09ll=与站内岩馆一致的百度坐标",
    ),
    page: int = Query(1, ge=1),
    page_size: int = Query(9, ge=1, le=60),
):
    """GET 版本保留以兼容 smoke 脚本与其他外部调用。

    建议浏览器端走 POST /api/routes/search，把筛选条件放在 body 里，
    避免在 URL / Referer / 反代日志里泄漏用户搜索词。两个端点共享同一段查询逻辑，
    所以行为完全一致。
    """
    if _search_request_is_unfiltered(
        q=q,
        city=city,
        gym_id=gym_id,
        is_beginner_friendly=is_beginner_friendly,
        difficulty=difficulty,
        holds_color=holds_color,
        status_=status_,
        completion=completion,
        tried=tried,
        sort=sort,
        page=page,
        created_by_me=created_by_me,
        my_manage_scope=False,
    ):
        preview, _ = _query_guest_color_showcase(db, viewer=viewer)
        page_size = max(len(preview), 1)
        return RouteListResponse(
            items=preview,
            total=len(preview),
            page=1,
            page_size=page_size,
            fallback_items=[],
        )
    items, total = _query_routes_page(
        db,
        viewer=viewer,
        q=q,
        city=city,
        gym_id=gym_id,
        created_by_me=created_by_me,
        is_beginner_friendly=is_beginner_friendly,
        difficulty=difficulty,
        holds_color=holds_color,
        status_=status_,
        completion=completion,
        tried=tried,
        sort=sort,
        user_latitude=user_latitude,
        user_longitude=user_longitude,
        user_coord_type=user_coord_type,
        page=page,
        page_size=page_size,
    )
    return _route_list_response(
        db,
        viewer=viewer,
        items=items,
        total=total,
        page=page,
        page_size=page_size,
        include_empty_fallback=not created_by_me,
    )


@router.post("/search", response_model=RouteListResponse)
@limiter.limit(lambda: settings.ratelimit_browse, key_func=user_or_ip)
def search_routes(
    request: Request,
    payload: RouteSearchRequest,
    db: Session = Depends(get_db),
    viewer: Optional[User] = Depends(get_current_user_optional),
):
    """POST 版本：筛选 / 搜索条件走 JSON body，URL 上不再暴露任何参数。

    - 单次最多返回 page_size 条（默认 9 = 浏览器端 1 页），翻页时再次发起请求；
    - 配合前端 sessionStorage 持久化筛选状态，刷新 / 路由切回时仍能恢复；
    - 限速维度：登录用户按 user_id，路人按 IP。短窗口 20/5s + 长窗口 120/分钟 双重保护，
      可以扛住百人并发翻页，又把脚本式连续抓取压在 4 req/s 以下；
      多实例部署时把 RATELIMIT_STORAGE_URI 改成 Redis 即可跨进程共享计数。
    - 所有过滤条件走 SQLAlchemy 绑定参数，与 GET 行为完全一致。
    """
    if payload.guest_color_showcase:
        items, total = _query_guest_color_showcase(db, viewer=viewer)
        page_size = max(len(items), 1)
        return RouteListResponse(
            items=items,
            total=total,
            page=1,
            page_size=page_size,
            fallback_items=[],
        )
    if _search_request_is_unfiltered(
        q=payload.q,
        city=payload.city,
        gym_id=payload.gym_id,
        is_beginner_friendly=payload.is_beginner_friendly,
        difficulty=payload.difficulty,
        holds_color=payload.holds_color,
        status_=payload.status,
        completion=payload.completion,
        tried=(payload.tried if payload.tried is not None else payload.liked),
        sort=payload.sort,
        page=payload.page,
        created_by_me=payload.created_by_me,
        my_manage_scope=payload.my_manage_scope,
    ):
        preview, _ = _query_guest_color_showcase(db, viewer=viewer)
        page_size = max(len(preview), 1)
        return RouteListResponse(
            items=preview,
            total=len(preview),
            page=1,
            page_size=page_size,
            fallback_items=[],
        )
    items, total = _query_routes_page(
        db,
        viewer=viewer,
        q=payload.q,
        city=payload.city,
        gym_id=payload.gym_id,
        created_by_me=payload.created_by_me,
        my_manage_scope=payload.my_manage_scope,
        is_beginner_friendly=payload.is_beginner_friendly,
        difficulty=payload.difficulty,
        holds_color=payload.holds_color,
        status_=payload.status,
        completion=payload.completion,
        tried=(payload.tried if payload.tried is not None else payload.liked),
        sort=payload.sort,
        user_latitude=payload.user_latitude,
        user_longitude=payload.user_longitude,
        user_coord_type=payload.user_coord_type,
        page=payload.page,
        page_size=payload.page_size,
    )
    return _route_list_response(
        db,
        viewer=viewer,
        items=items,
        total=total,
        page=payload.page,
        page_size=payload.page_size,
        include_empty_fallback=not payload.created_by_me and not payload.my_manage_scope,
    )


@router.post("", response_model=RouteDetail, status_code=status.HTTP_201_CREATED)
@limiter.limit(lambda: settings.ratelimit_content_create, key_func=user_or_ip)
def create_route(
    request: Request,
    payload: RouteCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    from app.services.route_holds import replace_route_holds
    from app.models import HoldSource

    gym_id = payload.gym_id
    route_status = payload.status
    if payload.puzzle_submission:
        # 题目投稿也必须挂真实岩馆；默认进归档题库，不挤占在架浏览
        if gym_id is None:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "投稿题目请选择城市和岩馆")
        gym = db.get(Gym, gym_id)
        if not gym:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "gym_id does not exist")
        route_status = RouteStatus.retired
    else:
        if gym_id is None:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "gym_id is required")
        apply_create_route_quotas(db, user, settings, gym_id)
        gym = db.get(Gym, gym_id)
        if not gym:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "gym_id does not exist")

    is_first_route_for_gym = (
        db.query(Route.id).filter(Route.gym_id == gym_id).first() is None
    )

    images = validate_route_image_urls(
        image_url=payload.image_url,
        image_thumb_url=payload.image_thumb_url,
        source_image_url=payload.source_image_url,
        source_image_thumb_url=payload.source_image_thumb_url,
        extra_image_urls=payload.extra_image_urls,
    )

    route = Route(
        gym_id=gym_id,
        title=payload.title,
        description=payload.description,
        difficulty=payload.difficulty,
        setter_name=payload.setter_name,
        holds_color=payload.holds_color,
        status=route_status,
        image_url=images["image_url"],
        image_thumb_url=images["image_thumb_url"],
        source_image_url=images["source_image_url"],
        source_image_thumb_url=images["source_image_thumb_url"],
        is_beginner_friendly=bool(payload.is_beginner_friendly),
        extra_image_urls=images["extra_image_urls"],
        created_by_user_id=user.id,
    )
    db.add(route)
    db.flush()

    if payload.holds:
        replace_route_holds(
            db,
            route,
            [h.model_dump() for h in payload.holds],
            source=HoldSource.sam,
        )
        # Session 配置关闭了 autoflush；这里显式 flush，确保本次响应里的脑攀标记立即准确。
        db.flush()
    from app.services.xp import grant_xp, merge_xp_award_results
    from app.xp_config import XP_ROUTE_CREATED, route_created_daily_dedupe_key

    xp_row = grant_xp(
        db,
        user_id=user.id,
        action="route_created",
        dedupe_key=route_created_daily_dedupe_key(user.id),
        xp_delta=XP_ROUTE_CREATED,
        ref_route_id=route.id,
    )
    if (
        not payload.puzzle_submission
        and is_first_route_for_gym
        and user_eligible_for_gym_admin_membership(user)
        and db.get(GymAdminMembership, (gym_id, user.id)) is None
    ):
        db.add(GymAdminMembership(gym_id=gym_id, user_id=user.id))
        from app.services.notification_dispatch import notify_gym_admin_promoted

        notify_gym_admin_promoted(db, recipient_id=user.id, gym=gym)
    route_full = (
        db.query(Route)
        .options(joinedload(Route.gym), joinedload(Route.created_by))
        .filter(Route.id == route.id)
        .one()
    )
    from app.services.notification_dispatch import (
        notify_gym_admins_new_route,
        notify_gym_followers_route_event,
    )

    if not payload.puzzle_submission:
        notify_gym_admins_new_route(
            db, route=route_full, uploader=user, gym=route_full.gym
        )
        notify_gym_followers_route_event(
            db,
            route=route_full,
            gym=route_full.gym,
            event="created",
            actor=user,
            extra_body=f"@{user.username} 在「{route_full.gym.name}」上传了线路「{route.title}」。",
        )
    from app.models.user_activity_event import ActivityKind
    from app.services.activity import record_activity

    record_activity(
        db,
        user_id=user.id,
        kind=ActivityKind.route_created.value,
        dedupe_key=f"route_created:{route_full.id}",
        payload={
            "route_id": str(route_full.id),
            "route_title": route_full.title or "",
            "gym_id": str(route_full.gym_id),
            "gym_name": route_full.gym.name,
            "difficulty": route_full.difficulty,
            "image_thumb_url": route_full.image_thumb_url or route_full.image_url,
        },
    )
    from app.services.onboarding import advance_onboarding

    xp_rows = [xp_row]
    if user.onboarding_completed_at is None:
        ob = advance_onboarding(db, user=user, action="create_route", route_id=route_full.id)
        xp_rows.extend(ob.get("xp_results") or [])
    xp_award = merge_xp_award_results(xp_rows)
    db.commit()
    _clear_guest_color_showcase_cache()
    db.refresh(route)
    detail = _hydrate_detail(route_full, db, viewer=user)
    if xp_award is not None:
        detail = detail.model_copy(update={"xp_award": xp_award})
    return detail


@router.get("/{route_id}", response_model=RouteDetail)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def get_route(
    request: Request,
    route_id: UUID,
    viewer: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    route = (
        db.query(Route)
        .options(joinedload(Route.gym), joinedload(Route.created_by))
        .filter(Route.id == route_id)
        .first()
    )
    if not route:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Route not found")
    return _hydrate_detail(route, db, viewer=viewer)


def _hydrate_detail(route: Route, db: Session, viewer: Optional[User]) -> RouteDetail:
    completed_count = db.execute(
        select(func.count())
        .select_from(RouteUserInteraction)
        .where(
            RouteUserInteraction.route_id == route.id,
            RouteUserInteraction.completed.is_(True),
        )
    ).scalar_one()
    try_count = db.execute(
        select(func.coalesce(func.sum(RouteUserInteraction.try_count), 0))
        .select_from(RouteUserInteraction)
        .where(RouteUserInteraction.route_id == route.id)
    ).scalar_one()
    comment_count = beta_post_svc.count_posts_for_route(db, route.id)

    my_interaction: Optional[InteractionOut] = None
    my_completed: Optional[bool] = None
    my_try_count: Optional[int] = None
    if viewer is not None:
        rui = db.get(RouteUserInteraction, (viewer.id, route.id))
        if rui is not None:
            my_interaction = _interaction_out(db, rui)
            my_completed = bool(rui.completed)
            my_try_count = int(rui.try_count or 0)
        else:
            my_completed = False
            my_try_count = 0

    viewer_is_gym_admin = False
    if viewer is not None:
        viewer_is_gym_admin = user_is_gym_admin(db, viewer.id, route.gym_id)

    hold_count = count_route_holds(db, route.id)
    has_brain_puzzle = hold_count >= BRAIN_PUZZLE_MIN_HOLDS

    return RouteDetail(
        id=route.id,
        gym={"id": route.gym.id, "name": route.gym.name, "city": route.gym.city},
        title=route.title,
        description=route.description,
        difficulty=route.difficulty,
        setter_name=route.setter_name,
        holds_color=route.holds_color,
        status=route.status,
        image_review_score=route.image_review_score,
        image_review_model_version=route.image_review_model_version,
        image_url=route.image_url,
        image_thumb_url=route.image_thumb_url or route.image_url,
        source_image_url=route.source_image_url,
        source_image_thumb_url=route.source_image_thumb_url
        or route.source_image_url,
        created_at=route.created_at,
        updated_at=route.updated_at,
        created_by={
            "id": route.created_by.id,
            "username": route.created_by.username,
            "nickname": route.created_by.nickname,
            "avatar_url": route.created_by.avatar_url,
            "level": route.created_by.level,
            "equipped_avatar_frame_key": route.created_by.equipped_avatar_frame_key,
            "equipped_title_prefix_key": route.created_by.equipped_title_prefix_key,
        },
        completed_count=int(completed_count or 0),
        try_count=int(try_count or 0),
        comment_count=int(comment_count or 0),
        my_completed=my_completed,
        my_try_count=my_try_count,
        my_interaction=my_interaction,
        viewer_is_gym_admin=viewer_is_gym_admin,
        is_beginner_friendly=bool(route.is_beginner_friendly),
        extra_image_urls=list(route.extra_image_urls or []),
        hold_count=hold_count,
        has_brain_puzzle=has_brain_puzzle,
    )


def _ensure_can_edit_route(route: Route, user: User, db: Session) -> None:
    if user.role == UserRole.admin:
        return
    if route.created_by_user_id == user.id:
        return
    if user_is_gym_admin(db, user.id, route.gym_id):
        return
    raise HTTPException(
        status.HTTP_403_FORBIDDEN,
        "Only the route creator, gym admin, or site admin can edit/delete this route",
    )


def _build_batch_route_status_conditions(
    *,
    gym_id: UUID,
    from_status: Optional[RouteStatus],
    uploaded_before: Optional[datetime],
    user: User,
    db: Session,
):
    conditions = [Route.gym_id == gym_id]
    if from_status is not None:
        conditions.append(Route.status == from_status)
    if uploaded_before is not None:
        conditions.append(Route.created_at < uploaded_before)
    if user.role != UserRole.admin and not user_is_gym_admin(db, user.id, gym_id):
        conditions.append(Route.created_by_user_id == user.id)
    return conditions


@router.patch("/{route_id}", response_model=RouteDetail)
@limiter.limit(lambda: settings.ratelimit_content_create, key_func=user_or_ip)
def update_route(
    request: Request,
    route_id: UUID,
    payload: RouteUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    route = db.get(Route, route_id)
    if not route:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Route not found")
    _ensure_can_edit_route(route, user, db)

    data = payload.model_dump(exclude_unset=True)
    if "gym_id" in data and data["gym_id"] is not None:
        gym = db.get(Gym, data["gym_id"])
        if not gym:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "gym_id does not exist")

    old_image = route.image_url
    old_thumb = route.image_thumb_url
    notify_fields = {
        "title",
        "description",
        "difficulty",
        "setter_name",
        "holds_color",
        "status",
        "is_beginner_friendly",
        "extra_image_urls",
    }
    should_notify_followers = bool(notify_fields.intersection(data.keys()))

    if "image_url" in data and data["image_url"] != old_image:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Route main image cannot be changed; create a new route instead",
        )
    current_thumb = old_thumb or old_image
    if "image_thumb_url" in data and (data["image_thumb_url"] or old_image) != current_thumb:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Route main image cannot be changed; create a new route instead",
        )
    data.pop("image_url", None)
    data.pop("image_thumb_url", None)

    for k, v in data.items():
        setattr(route, k, v)
    if should_notify_followers:
        gym = db.get(Gym, route.gym_id)
        if gym is not None:
            from app.services.notification_dispatch import notify_gym_followers_route_event

            notify_gym_followers_route_event(
                db,
                route=route,
                gym=gym,
                event="updated",
                actor=user,
            )
    db.commit()
    _clear_guest_color_showcase_cache()
    db.refresh(route)

    return _hydrate_detail(route, db, viewer=user)


@router.delete("/{route_id}", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit(lambda: settings.ratelimit_content_create, key_func=user_or_ip)
def delete_route(
    request: Request,
    route_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    route = db.get(Route, route_id)
    if not route:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Route not found")
    _ensure_can_edit_route(route, user, db)
    image_url = route.image_url
    thumb_url = route.image_thumb_url
    source_url = route.source_image_url
    source_thumb = route.source_image_thumb_url
    db.delete(route)
    db.commit()
    _clear_guest_color_showcase_cache()
    storage = make_default_storage()
    for u in (image_url, thumb_url, source_url, source_thumb):
        if not u:
            continue
        try:
            storage.delete(u)
        except Exception:
            pass
    return None


@router.post("/batch-status", response_model=BatchRouteStatusUpdateResponse)
@limiter.limit(lambda: settings.ratelimit_content_create, key_func=user_or_ip)
def batch_update_route_status(
    request: Request,
    payload: BatchRouteStatusUpdateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    gym = db.get(Gym, payload.gym_id)
    if gym is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Gym not found")

    conditions = _build_batch_route_status_conditions(
        gym_id=payload.gym_id,
        from_status=payload.from_status,
        uploaded_before=payload.uploaded_before,
        user=user,
        db=db,
    )

    stmt = (
        update(Route)
        .where(*conditions)
        .values(status=payload.target_status)
    )
    result = db.execute(stmt)
    updated_count = int(result.rowcount or 0)
    if updated_count > 0:
        from app.services.notification_dispatch import notify_gym_followers_route_event

        sample = (
            db.query(Route)
            .filter(Route.gym_id == payload.gym_id)
            .order_by(Route.updated_at.desc())
            .first()
        )
        if sample is not None:
            status_label = str(payload.target_status.value)
            notify_gym_followers_route_event(
                db,
                route=sample,
                gym=gym,
                event="updated",
                actor=user,
                extra_body=(
                    f"「{gym.name}」有 {updated_count} 条线路状态已更新为「{status_label}」。"
                ),
            )
    db.commit()
    if updated_count > 0:
        _clear_guest_color_showcase_cache()

    return BatchRouteStatusUpdateResponse(
        updated_count=updated_count,
        gym_id=payload.gym_id,
        target_status=payload.target_status,
        from_status=payload.from_status,
        uploaded_before=payload.uploaded_before,
    )
