"""岩馆打卡：附近岩馆、打卡状态。"""
from typing import Optional, Set
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy.orm import Session

from app.checkin_config import (
    NEARBY_DEFAULT_RADIUS_M,
    NEARBY_DRIVING_MAX_DURATION_S,
    NEARBY_DRIVING_MAX_GYMS,
    NEARBY_MAX_RADIUS_M,
)
from app.config import settings
from app.db import get_db
from app.deps import get_current_user, get_current_user_optional
from app.geo_distance import haversine_distance_m, parse_gym_coordinates
from app.models import Gym, User
from app.ratelimit import limiter, user_or_ip
from app.schemas.checkin import (
    CheckInStatusOut,
    NearbyGymItem,
    NearbyGymsResponse,
)
from app.schemas.common import GymBrief
from app.services.activity import list_activities_for_user
from app.services.checkin import (
    list_nearby_gyms,
    list_nearby_gyms_by_driving,
    is_within_im_here_range,
    resolve_im_here_proximity,
    user_checked_in_today,
    user_checked_in_today_gym_ids,
)
from app.schemas.activity import ActivityListResponse

router = APIRouter()


@router.get("/activities", response_model=ActivityListResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def my_activities(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return list_activities_for_user(db, user.id, page, page_size)



@router.get("/nearby-gyms", response_model=NearbyGymsResponse)
@limiter.limit(lambda: settings.ratelimit_gym_checkin, key_func=user_or_ip)
def nearby_gyms(
    request: Request,
    latitude: float = Query(..., ge=-90, le=90),
    longitude: float = Query(..., ge=-180, le=180),
    radius_m: float = Query(NEARBY_DEFAULT_RADIUS_M, ge=50, le=NEARBY_MAX_RADIUS_M),
    sort: str = Query(
        "driving",
        description="driving=百度驾车耗时（默认，1 小时内）；distance=直线距离",
    ),
    max_driving_duration_s: int = Query(
        NEARBY_DRIVING_MAX_DURATION_S,
        ge=60,
        le=NEARBY_DRIVING_MAX_DURATION_S,
        description="驾车排序时最长耗时（秒），默认 3600",
    ),
    coord_type: str = Query(
        "wgs84",
        description="用户坐标系：wgs84=浏览器定位；bd09ll=百度地图地名选点",
    ),
    recalculate: bool = Query(
        False,
        description="true=跳过服务端网格缓存并重新请求百度驾车算路（地名搜索等）",
    ),
    user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    sort_mode = "driving" if sort.strip().lower() == "driving" else "distance"

    if sort_mode == "driving":
        rows, driving_ok = list_nearby_gyms_by_driving(
            db,
            latitude=latitude,
            longitude=longitude,
            max_duration_s=max_driving_duration_s,
            coord_type=coord_type,
            recalculate=recalculate,
            request=request,
        )
        checked_in_gym_ids: Set[UUID] = set()
        if user is not None:
            checked_in_gym_ids = user_checked_in_today_gym_ids(
                db,
                user.id,
                [row.gym.id for row in rows],
            )
        items = [
            NearbyGymItem(
                gym=GymBrief.model_validate(row.gym),
                distance_m=round(row.distance_m, 1),
                checked_in_today=row.gym.id in checked_in_gym_ids,
                driving_duration_s=row.driving_duration_s if driving_ok else None,
                driving_duration_text=row.driving_duration_text or None,
                driving_distance_m=row.driving_distance_m or None,
                within_im_here_range=is_within_im_here_range(
                    distance_m=row.distance_m,
                    driving_duration_s=row.driving_duration_s if driving_ok else None,
                ),
            )
            for row in rows
        ]
        return NearbyGymsResponse(
            items=items,
            sort="driving" if driving_ok else "distance",
        )

    pairs = list_nearby_gyms(
        db,
        latitude=latitude,
        longitude=longitude,
        radius_m=radius_m,
        coord_type=coord_type,
    )
    pairs = pairs[:NEARBY_DRIVING_MAX_GYMS]
    checked_in_gym_ids = set()
    if user is not None:
        checked_in_gym_ids = user_checked_in_today_gym_ids(
            db,
            user.id,
            [gym.id for gym, _dist in pairs],
        )
    items = [
        NearbyGymItem(
            gym=GymBrief.model_validate(gym),
            distance_m=round(dist, 1),
            checked_in_today=gym.id in checked_in_gym_ids,
            within_im_here_range=is_within_im_here_range(distance_m=dist),
        )
        for gym, dist in pairs
    ]
    return NearbyGymsResponse(items=items, sort="distance")


@router.get("/check-in-status", response_model=CheckInStatusOut)
@limiter.limit(lambda: settings.ratelimit_gym_checkin, key_func=user_or_ip)
def check_in_status(
    request: Request,
    gym_id: UUID = Query(...),
    latitude: Optional[float] = Query(None, ge=-90, le=90),
    longitude: Optional[float] = Query(None, ge=-180, le=180),
    coord_type: str = Query(
        "wgs84",
        description="用户坐标系：wgs84=浏览器定位；bd09ll=百度地图或前端已转换坐标",
    ),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    gym = db.get(Gym, gym_id)
    if gym is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "岩馆不存在")

    dist_m: Optional[float] = None
    within = False
    within_im_here = False
    if latitude is not None and longitude is not None:
        from app.checkin_config import CHECKIN_ONSITE_BONUS_DISTANCE_M

        dist_m, within_im_here = resolve_im_here_proximity(
            gym,
            latitude=latitude,
            longitude=longitude,
            coord_type=coord_type,
            request=request,
        )
        within = dist_m <= CHECKIN_ONSITE_BONUS_DISTANCE_M

    return CheckInStatusOut(
        gym_id=gym_id,
        checked_in_today=user_checked_in_today(db, user.id, gym_id),
        distance_m=round(dist_m, 1) if dist_m is not None else None,
        within_check_in_range=within,
        within_im_here_range=within_im_here,
    )
