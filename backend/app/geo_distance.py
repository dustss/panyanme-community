"""Haversine 距离（米）与粗筛边界框。"""
from __future__ import annotations

import math
from typing import Optional, Tuple

_EARTH_RADIUS_M = 6_371_000


def haversine_distance_m(
    lat1: float,
    lon1: float,
    lat2: float,
    lon2: float,
) -> float:
    """两点球面距离（米）。"""
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = (
        math.sin(dphi / 2) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    )
    return 2 * _EARTH_RADIUS_M * math.asin(math.sqrt(min(1.0, a)))


def bounding_box_degrees(
    latitude: float,
    longitude: float,
    radius_m: float,
) -> Tuple[float, float, float, float]:
    """返回 (min_lat, max_lat, min_lon, max_lon) 粗筛框。"""
    lat_delta = radius_m / _EARTH_RADIUS_M * (180 / math.pi)
    cos_lat = math.cos(math.radians(latitude)) or 1e-9
    lon_delta = radius_m / (_EARTH_RADIUS_M * cos_lat) * (180 / math.pi)
    return (
        latitude - lat_delta,
        latitude + lat_delta,
        longitude - lon_delta,
        longitude + lon_delta,
    )


def parse_gym_coordinates(
    latitude: Optional[object],
    longitude: Optional[object],
) -> Optional[Tuple[float, float]]:
    if latitude is None or longitude is None:
        return None
    try:
        lat, lon = float(latitude), float(longitude)
    except (TypeError, ValueError):
        return None
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        return None
    return lat, lon
