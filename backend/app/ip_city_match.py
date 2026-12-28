"""将 IP 定位结果映射到站内已有岩馆城市（优先坐标，校验省份）。"""
from __future__ import annotations

import math
from typing import Optional

from sqlalchemy import Float, cast, func, select
from sqlalchemy.orm import Session

from app.gym_city_province import city_matches_province, normalize_province_hint
from app.models import Gym


def _normalize_city_name(city: str) -> list[str]:
    c = city.strip()
    if not c:
        return []
    variants = [c]
    for suffix in ("市", "县"):
        if c.endswith(suffix):
            variants.append(c[: -len(suffix)])
    return list(dict.fromkeys(variants))


def _city_centroids(db: Session) -> dict[str, tuple[float, float]]:
    rows = db.execute(
        select(
            Gym.city,
            func.avg(cast(Gym.latitude, Float)).label("lat"),
            func.avg(cast(Gym.longitude, Float)).label("lon"),
        )
        .where(Gym.latitude.isnot(None), Gym.longitude.isnot(None))
        .group_by(Gym.city)
    ).all()
    out: dict[str, tuple[float, float]] = {}
    for city, lat, lon in rows:
        if city and lat is not None and lon is not None:
            out[city] = (float(lat), float(lon))
    return out


def _distance_sq(
    latitude: float,
    longitude: float,
    city_lat: float,
    city_lon: float,
) -> float:
    lat_scale = math.cos(math.radians(latitude))
    d_lat = city_lat - latitude
    d_lon = (city_lon - longitude) * lat_scale
    return d_lat * d_lat + d_lon * d_lon


def _nearest_city(
    centroids: dict[str, tuple[float, float]],
    *,
    latitude: float,
    longitude: float,
    candidates: Optional[frozenset[str]] = None,
) -> Optional[str]:
    nearest: Optional[str] = None
    nearest_distance: Optional[float] = None
    for city, (city_lat, city_lon) in centroids.items():
        if candidates is not None and city not in candidates:
            continue
        distance = _distance_sq(latitude, longitude, city_lat, city_lon)
        if nearest_distance is None or distance < nearest_distance:
            nearest = city
            nearest_distance = distance
    return nearest


def match_city_from_geo(
    db: Session,
    *,
    estimated_city: str,
    region: str,
    latitude: Optional[float],
    longitude: Optional[float],
) -> tuple[Optional[str], str]:
    """返回 (站内城市名, matched_by)。"""
    available = [
        row[0]
        for row in db.execute(select(Gym.city).distinct().order_by(Gym.city.asc())).all()
        if row[0]
    ]
    if not available:
        return None, "none"

    allowed = set(available)
    province_hint = normalize_province_hint(region)
    centroids = _city_centroids(db) if latitude is not None and longitude is not None else {}

    nearest: Optional[str] = None
    if latitude is not None and longitude is not None and centroids:
        # 不按省份缩小候选：IP 的「省份」常与「城市」同样不准（如苏州 IP 标成上海市）
        nearest = _nearest_city(
            centroids,
            latitude=latitude,
            longitude=longitude,
            candidates=None,
        )

    exact_candidate: Optional[str] = None
    for v in _normalize_city_name(estimated_city):
        if v not in allowed:
            continue
        if not city_matches_province(v, province_hint):
            continue
        exact_candidate = v
        break

    if exact_candidate and nearest and exact_candidate != nearest:
        est = centroids.get(exact_candidate)
        near = centroids.get(nearest)
        if est and near:
            d_est = _distance_sq(latitude, longitude, est[0], est[1])
            d_near = _distance_sq(latitude, longitude, near[0], near[1])
            # 坐标明显更接近另一城市时，不信 IP 文本城市名（如苏州 IP 标成上海）
            if d_near < d_est * 0.85:
                return nearest, "nearest_coordinates"
        elif nearest:
            return nearest, "nearest_coordinates"

    if nearest:
        return nearest, "nearest_coordinates"

    if exact_candidate:
        return exact_candidate, "exact_city"

    return None, "none"
