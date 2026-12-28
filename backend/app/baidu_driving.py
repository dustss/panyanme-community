"""百度地图驾车批量算路与坐标转换（服务端 AK）。"""
from __future__ import annotations

import json
import logging
import threading
import time
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Sequence, Tuple

from app.baidu_quota import try_consume_baidu_api
from app.config import settings

logger = logging.getLogger(__name__)

_ROUTE_MATRIX_BATCH = 50
_GEOCONV_CACHE_TTL_SEC = 3600
_geoconv_lock = threading.Lock()
_geoconv_cache: Dict[str, Tuple[float, Tuple[float, float]]] = {}


@dataclass(frozen=True)
class DrivingRouteLeg:
    duration_s: int
    duration_text: str
    distance_m: int
    distance_text: str


def _fetch_json(url: str, *, timeout_s: float) -> dict[str, Any]:
    req = urllib.request.Request(url, headers={"User-Agent": "indoorclimbing-web/0.1"})
    with urllib.request.urlopen(req, timeout=timeout_s) as resp:
        body = resp.read(256 * 1024)
    return json.loads(body.decode("utf-8"))


def parse_geoconv_result(data: dict[str, Any]) -> Optional[Tuple[float, float]]:
    """解析 geoconv v2：成功返回 (lat, lon) bd09ll。"""
    if data.get("status") != 0:
        return None
    rows = data.get("result")
    if not isinstance(rows, list) or not rows:
        return None
    row = rows[0]
    if not isinstance(row, dict):
        return None
    try:
        lng = float(row["x"])
        lat = float(row["y"])
    except (KeyError, TypeError, ValueError):
        return None
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        return None
    return lat, lng


def _geoconv_cache_key(latitude: float, longitude: float) -> str:
    return f"{round(latitude, 5)}:{round(longitude, 5)}"


def _get_cached_geoconv(
    latitude: float, longitude: float
) -> Optional[Tuple[float, float]]:
    key = _geoconv_cache_key(latitude, longitude)
    now = time.monotonic()
    with _geoconv_lock:
        row = _geoconv_cache.get(key)
        if row is None:
            return None
        expires_at, coords = row
        if now >= expires_at:
            _geoconv_cache.pop(key, None)
            return None
        return coords


def _set_cached_geoconv(
    latitude: float, longitude: float, coords: Tuple[float, float]
) -> None:
    key = _geoconv_cache_key(latitude, longitude)
    expires_at = time.monotonic() + _GEOCONV_CACHE_TTL_SEC
    with _geoconv_lock:
        _geoconv_cache[key] = (expires_at, coords)


def wgs84_to_bd09ll(latitude: float, longitude: float) -> Optional[Tuple[float, float]]:
    """浏览器 GPS (WGS84) → 百度 BD09LL，与站内岩馆坐标系一致。"""
    cached = _get_cached_geoconv(latitude, longitude)
    if cached is not None:
        return cached

    ak = settings.baidu_map_server_ak.strip()
    if not ak:
        return None
    # geoconv：经度,纬度；model=1 为 wgs84 → bd09ll
    coords = f"{longitude},{latitude}"
    params = {
        "coords": coords,
        "model": "1",
        "ak": ak,
    }
    if not try_consume_baidu_api(1):
        return None
    url = "https://api.map.baidu.com/geoconv/v2/?" + urllib.parse.urlencode(params)
    try:
        data = _fetch_json(url, timeout_s=settings.ip_geo_timeout_ms / 1000)
    except Exception as exc:
        logger.warning("baidu geoconv failed: %s", exc)
        return None
    parsed = parse_geoconv_result(data)
    if parsed is not None:
        _set_cached_geoconv(latitude, longitude, parsed)
    return parsed


def parse_routematrix_driving_result(
    data: dict[str, Any],
    *,
    expected_legs: int,
) -> Optional[List[DrivingRouteLeg]]:
    if data.get("status") != 0:
        return None
    rows = data.get("result")
    if not isinstance(rows, list) or len(rows) != expected_legs:
        return None
    legs: List[DrivingRouteLeg] = []
    for row in rows:
        if not isinstance(row, dict):
            return None
        duration = row.get("duration")
        distance = row.get("distance")
        if not isinstance(duration, dict) or not isinstance(distance, dict):
            return None
        try:
            duration_s = int(duration["value"])
            distance_m = int(distance["value"])
            duration_text = str(duration.get("text") or "")
            distance_text = str(distance.get("text") or "")
        except (KeyError, TypeError, ValueError):
            return None
        legs.append(
            DrivingRouteLeg(
                duration_s=max(0, duration_s),
                duration_text=duration_text,
                distance_m=max(0, distance_m),
                distance_text=distance_text,
            )
        )
    return legs


def _format_lat_lng(lat: float, lon: float) -> str:
    return f"{lat:.6f},{lon:.6f}"


def fetch_driving_legs(
    origin_lat: float,
    origin_lon: float,
    destinations: Sequence[Tuple[float, float]],
    *,
    coord_type: str = "bd09ll",
) -> Optional[List[DrivingRouteLeg]]:
    """单起点、多终点驾车算路；destinations 为 (lat, lon)。"""
    ak = settings.baidu_map_server_ak.strip()
    if not ak or not destinations:
        return [] if not destinations else None

    dest_str = "|".join(_format_lat_lng(lat, lon) for lat, lon in destinations)
    params = {
        "origins": _format_lat_lng(origin_lat, origin_lon),
        "destinations": dest_str,
        "coord_type": coord_type,
        "tactics": "11",
        "ak": ak,
    }
    if not try_consume_baidu_api(1):
        return None
    url = "https://api.map.baidu.com/routematrix/v2/driving?" + urllib.parse.urlencode(
        params
    )
    try:
        data = _fetch_json(url, timeout_s=max(5.0, settings.ip_geo_timeout_ms / 1000))
    except Exception as exc:
        logger.warning("baidu routematrix driving failed: %s", exc)
        return None
    return parse_routematrix_driving_result(data, expected_legs=len(destinations))


def fetch_driving_legs_batched(
    origin_lat: float,
    origin_lon: float,
    destinations: Sequence[Tuple[float, float]],
) -> Optional[List[DrivingRouteLeg]]:
    """分批请求，避免超过百度单次 100 条路线限制。"""
    if not destinations:
        return []
    all_legs: List[DrivingRouteLeg] = []
    for i in range(0, len(destinations), _ROUTE_MATRIX_BATCH):
        batch = destinations[i : i + _ROUTE_MATRIX_BATCH]
        legs = fetch_driving_legs(origin_lat, origin_lon, batch)
        if legs is None:
            return None
        all_legs.extend(legs)
    return all_legs
