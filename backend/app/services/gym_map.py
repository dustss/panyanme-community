"""岩馆地图视野查询。"""
from __future__ import annotations

from typing import List

from sqlalchemy.orm import Session

from app.geo_distance import parse_gym_coordinates
from app.models import Gym
from app.schemas.gym import GymMapPin


MAP_BBOX_MAX_SPAN_DEG = 15.0
MAP_DEFAULT_LIMIT = 500
MAP_MAX_LIMIT = 5000


def list_all_gyms_for_map(db: Session) -> List[GymMapPin]:
    """返回库内全部有坐标的岩馆（供地图一次性加载）。"""
    rows = (
        db.query(Gym)
        .filter(
            Gym.latitude.isnot(None),
            Gym.longitude.isnot(None),
        )
        .order_by(Gym.name)
        .all()
    )
    out: List[GymMapPin] = []
    for gym in rows:
        coords = parse_gym_coordinates(gym.latitude, gym.longitude)
        if coords is None:
            continue
        out.append(
            GymMapPin(
                id=gym.id,
                name=gym.name,
                latitude=coords[0],
                longitude=coords[1],
            )
        )
    return out


def validate_map_bbox(
    *,
    sw_lat: float,
    sw_lon: float,
    ne_lat: float,
    ne_lon: float,
) -> None:
    """校验 BD09 视野框；不合法时抛 ValueError。"""
    if sw_lat > ne_lat:
        raise ValueError("sw_lat 不能大于 ne_lat")
    if sw_lon > ne_lon:
        raise ValueError("sw_lon 不能大于 ne_lon")
    if ne_lat - sw_lat > MAP_BBOX_MAX_SPAN_DEG:
        raise ValueError(f"纬度跨度不能超过 {MAP_BBOX_MAX_SPAN_DEG}°")
    if ne_lon - sw_lon > MAP_BBOX_MAX_SPAN_DEG:
        raise ValueError(f"经度跨度不能超过 {MAP_BBOX_MAX_SPAN_DEG}°")


def clamp_map_limit(limit: int) -> int:
    return max(1, min(limit, MAP_MAX_LIMIT))


def list_gyms_in_map_bounds(
    db: Session,
    *,
    sw_lat: float,
    sw_lon: float,
    ne_lat: float,
    ne_lon: float,
    limit: int = MAP_DEFAULT_LIMIT,
) -> List[GymMapPin]:
    validate_map_bbox(sw_lat=sw_lat, sw_lon=sw_lon, ne_lat=ne_lat, ne_lon=ne_lon)
    capped = clamp_map_limit(limit)

    q = (
        db.query(Gym)
        .filter(
            Gym.latitude.isnot(None),
            Gym.longitude.isnot(None),
            Gym.latitude >= sw_lat,
            Gym.latitude <= ne_lat,
            Gym.longitude >= sw_lon,
            Gym.longitude <= ne_lon,
        )
        .order_by(Gym.name)
    )
    rows = q.limit(capped).all()

    out: List[GymMapPin] = []
    for gym in rows:
        coords = parse_gym_coordinates(gym.latitude, gym.longitude)
        if coords is None:
            continue
        out.append(
            GymMapPin(
                id=gym.id,
                name=gym.name,
                latitude=coords[0],
                longitude=coords[1],
            )
        )
    return out
