"""Gym endpoints: list / create / detail / update / delete."""
from typing import List, Optional, Set
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.config import settings
from app.db import get_db
from app.deps import get_current_user, get_current_user_optional, require_admin
from app.gym_permissions import (
    user_can_delete_gym,
    user_can_edit_gym_metadata,
    user_eligible_for_gym_admin_membership,
    user_is_gym_admin,
)
from app.models import Gym, GymAdminMembership, Route, RouteStatus, User, UserRole, UserGymFavorite
from app.quota import apply_create_gym_quotas
from app.ratelimit import limiter, user_or_ip
from app.schemas.checkin import CheckInCoordinates, CheckInOut, GymCheckInStatsOut, ImHereOut
from app.schemas.gym import (
    GymAdminAddBody,
    GymCreate,
    GymFollowActionOut,
    GymMapPin,
    GymOut,
    GymUpdate,
)
from app.services.gym_map import (
    MAP_DEFAULT_LIMIT,
    MAP_MAX_LIMIT,
    list_all_gyms_for_map,
    list_gyms_in_map_bounds,
)
from app.services.gym_follow import (
    follow_gym,
    gym_follower_count,
    is_following_gym,
    require_gym,
    unfollow_gym,
)
from app.services.gym_popularity import apply_gym_heat_order
from app.services.gym_uniqueness import ensure_gym_location_fields
from app.services.checkin import get_gym_check_in_stats, perform_check_in, perform_im_here
from app.services.climbing_plan import to_plan_out
from app.schemas.user import UserBrief

router = APIRouter()


def _viewer_can_staff_gym(
    db: Session,
    viewer: Optional[User],
    gym: Gym,
    *,
    viewer_admin_gym_ids: Optional[Set[UUID]] = None,
) -> bool:
    if viewer is None:
        return False
    if gym.created_by_user_id == viewer.id:
        return True
    if viewer_admin_gym_ids is not None:
        return gym.id in viewer_admin_gym_ids
    return user_is_gym_admin(db, viewer.id, gym.id)


def _gym_out_from_orm(
    gym: Gym,
    db: Session,
    viewer: Optional[User],
    *,
    include_gym_admins_list: bool = False,
    viewer_admin_gym_ids: Optional[Set[UUID]] = None,
    follower_count: Optional[int] = None,
    viewer_is_following: Optional[bool] = None,
) -> GymOut:
    base = GymOut.model_validate(gym)
    admins: list[UserBrief] = []
    if include_gym_admins_list:
        memberships = gym.admin_memberships or []
        users_sorted = sorted(
            (m.user for m in memberships if m.user is not None),
            key=lambda u: (u.nickname.lower(), u.username),
        )
        admins = [UserBrief.model_validate(u) for u in users_sorted]
    vi = _viewer_can_staff_gym(db, viewer, gym, viewer_admin_gym_ids=viewer_admin_gym_ids)
    viewer_following: Optional[bool] = viewer_is_following
    if viewer is not None and viewer_following is None:
        viewer_following = is_following_gym(db, viewer.id, gym.id)
    return base.model_copy(
        update={
            "gym_admins": admins,
            "viewer_is_gym_admin": vi,
            "follower_count": follower_count if follower_count is not None else gym_follower_count(db, gym.id),
            "viewer_is_following": viewer_following,
        }
    )


@router.get("/cities", response_model=List[str])
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def list_cities(request: Request, db: Session = Depends(get_db)):
    """筛选下拉用城市列表：按活跃线路数、岩馆数降序，同分按城市名升序。"""
    rows = db.execute(
        select(Gym.city)
        .outerjoin(
            Route,
            and_(Route.gym_id == Gym.id, Route.status == RouteStatus.active),
        )
        .group_by(Gym.city)
        .order_by(
            func.count(Route.id).desc(),
            func.count(Gym.id).desc(),
            Gym.city.asc(),
        )
    ).all()
    return [r[0] for r in rows]


@router.get("/map/pins", response_model=List[GymMapPin])
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def list_gym_map_pins(
    request: Request,
    db: Session = Depends(get_db),
):
    """全部岩馆坐标（轻量），供地图客户端缓存并按视野过滤。"""
    return list_all_gyms_for_map(db)


@router.get("/map", response_model=List[GymMapPin])
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def list_gyms_map(
    request: Request,
    sw_lat: float = Query(..., ge=-90, le=90, description="视野西南角纬度（BD09）"),
    sw_lon: float = Query(..., ge=-180, le=180, description="视野西南角经度（BD09）"),
    ne_lat: float = Query(..., ge=-90, le=90, description="视野东北角纬度（BD09）"),
    ne_lon: float = Query(..., ge=-180, le=180, description="视野东北角经度（BD09）"),
    limit: int = Query(
        MAP_DEFAULT_LIMIT,
        ge=1,
        le=MAP_MAX_LIMIT,
        description="返回数量上限，按热度排序截断",
    ),
    db: Session = Depends(get_db),
):
    try:
        return list_gyms_in_map_bounds(
            db,
            sw_lat=sw_lat,
            sw_lon=sw_lon,
            ne_lat=ne_lat,
            ne_lon=ne_lon,
            limit=limit,
        )
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc


@router.get("", response_model=List[GymOut])
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def list_gyms(
    request: Request,
    city: Optional[str] = None,
    created_by_me: bool = False,
    managed_by_me: bool = False,
    sort: str = Query(
        "latest",
        pattern="^(latest|heat)$",
        description="latest=创建时间降序；heat=关注+打卡+活跃线路综合热度",
    ),
    user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    q = db.query(Gym).options(joinedload(Gym.created_by))
    if city:
        q = q.filter(Gym.city == city)
    if created_by_me and managed_by_me:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "created_by_me 与 managed_by_me 不能同时为 true",
        )
    if created_by_me:
        if user is None:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
        q = q.filter(Gym.created_by_user_id == user.id)
    elif managed_by_me:
        if user is None:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
        subq = select(GymAdminMembership.gym_id).where(
            GymAdminMembership.user_id == user.id
        )
        q = q.filter(or_(Gym.created_by_user_id == user.id, Gym.id.in_(subq)))
    if sort.strip().lower() == "heat":
        q = apply_gym_heat_order(q)
    else:
        q = q.order_by(Gym.created_at.desc())
    rows = q.all()
    gym_ids = [g.id for g in rows]
    follower_counts: dict[UUID, int] = {}
    viewer_following_ids: Set[UUID] = set()
    if gym_ids:
        follower_counts = {
            gym_id: int(count or 0)
            for gym_id, count in db.execute(
                select(UserGymFavorite.gym_id, func.count(UserGymFavorite.id))
                .where(UserGymFavorite.gym_id.in_(gym_ids))
                .group_by(UserGymFavorite.gym_id)
            ).all()
        }
        if user is not None:
            viewer_following_ids = set(
                db.execute(
                    select(UserGymFavorite.gym_id).where(
                        UserGymFavorite.user_id == user.id,
                        UserGymFavorite.gym_id.in_(gym_ids),
                    )
                ).scalars().all()
            )
    admin_ids: Optional[Set[UUID]] = None
    if user is not None:
        admin_ids = set(
            db.execute(
                select(GymAdminMembership.gym_id).where(
                    GymAdminMembership.user_id == user.id
                )
            ).scalars().all()
        )
    return [
        _gym_out_from_orm(
            g,
            db,
            viewer=user,
            include_gym_admins_list=False,
            viewer_admin_gym_ids=admin_ids,
            follower_count=follower_counts.get(g.id, 0),
            viewer_is_following=(g.id in viewer_following_ids) if user is not None else None,
        )
        for g in rows
    ]


@router.post("", response_model=GymOut, status_code=status.HTTP_201_CREATED)
@limiter.limit(lambda: settings.ratelimit_content_create, key_func=user_or_ip)
def create_gym(
    request: Request,
    payload: GymCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    apply_create_gym_quotas(db, user, settings)
    city = payload.city.strip()
    if payload.latitude is None or payload.longitude is None:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "创建岩馆须提供地图选点的经纬度（请使用站内百度地图选点）",
        )
    name, latitude, longitude = ensure_gym_location_fields(
        db,
        name=payload.name,
        latitude=payload.latitude,
        longitude=payload.longitude,
    )
    gym = Gym(
        name=name,
        city=city,
        description=payload.description,
        latitude=latitude,
        longitude=longitude,
        address=payload.address,
        route_reset_cycle_days=payload.route_reset_cycle_days,
        created_by_user_id=user.id,
    )
    db.add(gym)
    db.flush()
    if user_eligible_for_gym_admin_membership(user):
        db.add(GymAdminMembership(gym_id=gym.id, user_id=user.id))
    from app.services.xp import grant_xp, merge_xp_award_results
    from app.xp_config import XP_GYM_CREATED, gym_created_daily_dedupe_key

    xp_row = grant_xp(
        db,
        user_id=user.id,
        action="gym_created",
        dedupe_key=gym_created_daily_dedupe_key(user.id),
        xp_delta=XP_GYM_CREATED,
        ref_gym_id=gym.id,
    )
    from app.models.user_activity_event import ActivityKind
    from app.services.activity import record_activity

    record_activity(
        db,
        user_id=user.id,
        kind=ActivityKind.gym_created.value,
        dedupe_key=f"gym_created:{gym.id}",
        payload={
            "gym_id": str(gym.id),
            "gym_name": gym.name,
            "city": gym.city,
        },
    )
    xp_rows = [xp_row]
    from app.services.onboarding import advance_onboarding

    if user.onboarding_completed_at is None:
        ob = advance_onboarding(db, user=user, action="create_gym", gym_id=gym.id)
        xp_rows.extend(ob.get("xp_results") or [])
    xp_award = merge_xp_award_results(xp_rows)
    db.commit()
    gym = (
        db.query(Gym)
        .options(
            joinedload(Gym.created_by),
            joinedload(Gym.admin_memberships).joinedload(GymAdminMembership.user),
        )
        .filter(Gym.id == gym.id)
        .one()
    )
    out = _gym_out_from_orm(
        gym, db, viewer=user, include_gym_admins_list=True, viewer_admin_gym_ids=None
    )
    if xp_award is not None:
        out = out.model_copy(update={"xp_award": xp_award})
    return out


@router.get("/{gym_id}/check-in-stats")
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def gym_check_in_stats(
    request: Request,
    gym_id: UUID,
    db: Session = Depends(get_db),
):
    gym = db.get(Gym, gym_id)
    if not gym:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Gym not found")
    return GymCheckInStatsOut(**get_gym_check_in_stats(db, gym_id))


@router.post("/{gym_id}/check-in")
@limiter.limit(lambda: settings.ratelimit_gym_checkin, key_func=user_or_ip)
def gym_check_in(
    request: Request,
    gym_id: UUID,
    payload: CheckInCoordinates,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    gym = db.get(Gym, gym_id)
    if not gym:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Gym not found")

    result = perform_check_in(
        db,
        user=user,
        gym=gym,
        client_latitude=payload.latitude,
        client_longitude=payload.longitude,
        coord_type=payload.coord_type,
    )
    db.commit()
    db.refresh(result.check_in)
    return CheckInOut(
        id=result.check_in.id,
        gym_id=result.check_in.gym_id,
        checked_in_at=result.check_in.checked_in_at,
        utc_date=result.check_in.utc_date,
        created=result.created,
        distance_m=float(result.check_in.distance_m)
        if result.check_in.distance_m is not None
        else None,
        xp_award=result.xp_award,
    )


@router.post("/{gym_id}/im-here", response_model=ImHereOut)
@limiter.limit(lambda: settings.ratelimit_gym_checkin, key_func=user_or_ip)
def gym_im_here(
    request: Request,
    gym_id: UUID,
    payload: CheckInCoordinates,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    gym = db.get(Gym, gym_id)
    if not gym:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Gym not found")
    if payload.latitude is None or payload.longitude is None:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "「我在这儿」需要开启定位并授权位置",
        )
    try:
        result = perform_im_here(
            db,
            user=user,
            gym=gym,
            client_latitude=payload.latitude,
            client_longitude=payload.longitude,
            coord_type=payload.coord_type,
            request=request,
        )
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc
    db.commit()
    db.refresh(result.check_in.check_in)
    check_in_out = CheckInOut(
        id=result.check_in.check_in.id,
        gym_id=result.check_in.check_in.gym_id,
        checked_in_at=result.check_in.check_in.checked_in_at,
        utc_date=result.check_in.check_in.utc_date,
        created=result.check_in.created,
        distance_m=float(result.check_in.check_in.distance_m)
        if result.check_in.check_in.distance_m is not None
        else None,
        xp_award=result.check_in.xp_award,
    )
    plan_out = None
    if result.plan is not None:
        db.refresh(result.plan, attribute_names=["user", "gym"])
        plan_out = to_plan_out(result.plan, viewer_id=user.id, include_share=True)
    return ImHereOut(
        check_in=check_in_out,
        plan=plan_out,
        plan_created=result.plan_created,
    )


@router.post("/{gym_id}/follow", response_model=GymFollowActionOut)
@limiter.limit(lambda: settings.ratelimit_profile_update, key_func=user_or_ip)
def follow_gym_endpoint(
    request: Request,
    gym_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    gym = require_gym(db, gym_id)
    follow_gym(db, user, gym)
    from app.services.onboarding import advance_onboarding
    from app.services.xp import merge_xp_award_results

    xp_award = None
    if user.onboarding_completed_at is None:
        ob = advance_onboarding(db, user=user, action="follow_gym", gym_id=gym.id)
        xp_award = merge_xp_award_results(ob.get("xp_results") or [])
    db.commit()
    return GymFollowActionOut(
        following=True,
        follower_count=gym_follower_count(db, gym.id),
        xp_award=xp_award,
    )


@router.delete("/{gym_id}/follow", response_model=GymFollowActionOut)
@limiter.limit(lambda: settings.ratelimit_profile_update, key_func=user_or_ip)
def unfollow_gym_endpoint(
    request: Request,
    gym_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    gym = require_gym(db, gym_id)
    unfollow_gym(db, user, gym)
    db.commit()
    return GymFollowActionOut(
        following=False,
        follower_count=gym_follower_count(db, gym.id),
    )


@router.get("/{gym_id}", response_model=GymOut)
def get_gym(
    gym_id: UUID,
    viewer: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    gym = (
        db.query(Gym)
        .options(
            joinedload(Gym.created_by),
            joinedload(Gym.admin_memberships).joinedload(GymAdminMembership.user),
        )
        .filter(Gym.id == gym_id)
        .first()
    )
    if not gym:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Gym not found")
    return _gym_out_from_orm(
        gym, db, viewer=viewer, include_gym_admins_list=True, viewer_admin_gym_ids=None
    )


@router.post("/{gym_id}/admins", response_model=GymOut, status_code=status.HTTP_201_CREATED)
@limiter.limit(lambda: settings.ratelimit_content_create, key_func=user_or_ip)
def add_gym_admin(
    request: Request,
    gym_id: UUID,
    payload: GymAdminAddBody,
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    gym = (
        db.query(Gym)
        .options(
            joinedload(Gym.created_by),
            joinedload(Gym.admin_memberships).joinedload(GymAdminMembership.user),
        )
        .filter(Gym.id == gym_id)
        .first()
    )
    if not gym:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Gym not found")
    target = db.get(User, payload.user_id)
    if target is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "用户不存在")
    if not user_eligible_for_gym_admin_membership(target):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "站点管理员账号不能担任岩馆馆务",
        )
    exists_row = db.get(GymAdminMembership, (gym_id, payload.user_id))
    if exists_row is None:
        db.add(GymAdminMembership(gym_id=gym_id, user_id=payload.user_id))
        from app.services.notification_dispatch import notify_gym_admin_promoted

        notify_gym_admin_promoted(db, recipient_id=payload.user_id, gym=gym)
        db.commit()
        db.refresh(gym)
    gym = (
        db.query(Gym)
        .options(
            joinedload(Gym.created_by),
            joinedload(Gym.admin_memberships).joinedload(GymAdminMembership.user),
        )
        .filter(Gym.id == gym_id)
        .one()
    )
    return _gym_out_from_orm(
        gym, db, viewer=None, include_gym_admins_list=True, viewer_admin_gym_ids=None
    )


@router.delete("/{gym_id}/admins/{user_id}", response_model=GymOut)
@limiter.limit(lambda: settings.ratelimit_content_create, key_func=user_or_ip)
def remove_gym_admin(
    request: Request,
    gym_id: UUID,
    user_id: UUID,
    _: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    gym = db.get(Gym, gym_id)
    if not gym:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Gym not found")
    row = db.get(GymAdminMembership, (gym_id, user_id))
    if row is not None:
        db.delete(row)
        db.commit()
    gym = (
        db.query(Gym)
        .options(
            joinedload(Gym.created_by),
            joinedload(Gym.admin_memberships).joinedload(GymAdminMembership.user),
        )
        .filter(Gym.id == gym_id)
        .one()
    )
    return _gym_out_from_orm(
        gym, db, viewer=None, include_gym_admins_list=True, viewer_admin_gym_ids=None
    )


@router.patch("/{gym_id}", response_model=GymOut)
def update_gym(
    gym_id: UUID,
    payload: GymUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    gym = db.get(Gym, gym_id)
    if not gym:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Gym not found")
    if not user_can_edit_gym_metadata(gym, user, db):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Only gym admins, the gym creator, or site admin can edit this gym",
        )
    data = payload.model_dump(exclude_unset=True)
    if "city" in data:
        data["city"] = data["city"].strip()
    next_name = data.get("name", gym.name)
    next_lat = data.get("latitude", gym.latitude)
    next_lon = data.get("longitude", gym.longitude)
    name_or_coords_changed = (
        ("name" in data and next_name != gym.name)
        or ("latitude" in data and next_lat != gym.latitude)
        or ("longitude" in data and next_lon != gym.longitude)
    )
    if name_or_coords_changed:
        if next_lat is None or next_lon is None:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                "岩馆须提供地图选点的经纬度",
            )
        normalized_name, lat, lon = ensure_gym_location_fields(
            db,
            name=str(next_name),
            latitude=next_lat,
            longitude=next_lon,
            exclude_gym_id=gym.id,
        )
        data["name"] = normalized_name
        data["latitude"] = lat
        data["longitude"] = lon
    for field, value in data.items():
        setattr(gym, field, value)
    db.commit()
    db.refresh(gym)
    gym = (
        db.query(Gym)
        .options(
            joinedload(Gym.created_by),
            joinedload(Gym.admin_memberships).joinedload(GymAdminMembership.user),
        )
        .filter(Gym.id == gym.id)
        .one()
    )
    return _gym_out_from_orm(
        gym, db, viewer=user, include_gym_admins_list=True, viewer_admin_gym_ids=None
    )


@router.delete("/{gym_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_gym(
    gym_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    gym = db.get(Gym, gym_id)
    if not gym:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Gym not found")
    if not user_can_delete_gym(gym, user):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Only the gym creator or site admin can delete this gym",
        )
    has_routes = db.query(Route.id).filter(Route.gym_id == gym_id).first() is not None
    if has_routes:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Cannot delete a gym that still has routes; remove or reassign them first.",
        )
    db.delete(gym)
    db.commit()
    return None
