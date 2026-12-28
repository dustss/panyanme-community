"""用户坐标与站内岩馆（BD09LL）对齐。"""
from __future__ import annotations

from typing import Optional, Tuple

from app.baidu_driving import wgs84_to_bd09ll

_COORD_BD09LL = "bd09ll"


def normalize_coord_type(coord_type: str) -> str:
    return coord_type.strip().lower()


def user_coords_to_bd09(
    latitude: float,
    longitude: float,
    coord_type: str = "wgs84",
) -> Optional[Tuple[float, float]]:
    """将用户坐标对齐到 BD09LL；已是 bd09ll 时不再调用 geoconv。"""
    if normalize_coord_type(coord_type) == _COORD_BD09LL:
        return latitude, longitude
    return wgs84_to_bd09ll(latitude, longitude)
