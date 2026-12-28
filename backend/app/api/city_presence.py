"""同城出现：上报城市 + 列出近一周同城攀友。"""
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.deps import get_current_user, get_current_user_optional
from app.models import User
from app.ratelimit import limiter, user_or_ip
from app.schemas.city_presence import (
    CityActiveUsersResponse,
    CityPresenceOut,
    CityPresenceRequest,
)
from app.services.city_presence import (
    CITY_PRESENCE_DAYS,
    CITY_PRESENCE_LIST_LIMIT,
    city_exists,
    list_city_active_users,
    touch_last_city,
    users_to_briefs,
)

router = APIRouter()


@router.post("/me/city-presence", response_model=CityPresenceOut)
@limiter.limit(lambda: settings.ratelimit_profile_update, key_func=user_or_ip)
def report_city_presence(
    request: Request,
    payload: CityPresenceRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """登录用户上报当前城市；一周内可被同城约爬页看见。"""
    city = payload.city.strip()
    if not city_exists(db, city):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "城市不在可选列表中")
    saved = touch_last_city(db, user.id, city)
    if saved is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "城市不在可选列表中")
    return CityPresenceOut(city=saved, visible_days=CITY_PRESENCE_DAYS)


@router.get("/cities/{city}/active-users", response_model=CityActiveUsersResponse)
@limiter.limit(lambda: settings.ratelimit_read, key_func=user_or_ip)
def list_city_active_users_endpoint(
    request: Request,
    city: str,
    limit: int = Query(default=CITY_PRESENCE_LIST_LIMIT, ge=1, le=CITY_PRESENCE_LIST_LIMIT),
    viewer: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    """同城近一周出现过的用户（约爬头像墙；含自己，便于单人验收）。"""
    normalized = city.strip()
    if not normalized or not city_exists(db, normalized):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "城市不存在")

    users, total = list_city_active_users(
        db,
        city=normalized,
        exclude_user_id=None,
        within_days=CITY_PRESENCE_DAYS,
        limit=limit,
    )
    viewer_city = None
    if viewer is not None and viewer.last_city and viewer.last_city_at:
        cutoff = datetime.now(timezone.utc) - timedelta(days=CITY_PRESENCE_DAYS)
        at = viewer.last_city_at
        if at.tzinfo is None:
            at = at.replace(tzinfo=timezone.utc)
        if at >= cutoff:
            viewer_city = viewer.last_city

    return CityActiveUsersResponse(
        city=normalized,
        visible_days=CITY_PRESENCE_DAYS,
        total=total,
        items=users_to_briefs(users),
        viewer_city=viewer_city,
    )
